import { analyzeApexFile } from './apexAnalyzer';
import type {
  ApexFile,
  ApexGovernorMetrics,
  ApexTestMethodResult,
  ApexTestRunResult
} from './apexTypes';

interface ParsedTestMethod {
  name: string;
  body: string;
  startLine: number;
}

const TEST_METHOD_SIG = /(?:@isTest\b|\btestMethod\b)[\s\S]{0,120}?\b(?:public|private|global)?\s*(?:static\s+)?(?:void|testMethod\s+void)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(\s*\)\s*\{/gi;

export function parseApexTestMethods(code: string): ParsedTestMethod[] {
  const results: ParsedTestMethod[] = [];
  let match: RegExpExecArray | null;

  TEST_METHOD_SIG.lastIndex = 0;
  while ((match = TEST_METHOD_SIG.exec(code)) !== null) {
    const name = match[1];
    if (name === 'setupTestData' || /@testSetup/i.test(match[0])) {
      continue;
    }

    const openIdx = match.index + match[0].length - 1;
    let depth = 1;
    let cursor = openIdx + 1;
    while (cursor < code.length && depth > 0) {
      if (code[cursor] === '{') depth++;
      else if (code[cursor] === '}') depth--;
      cursor++;
    }

    const body = code.slice(openIdx + 1, Math.max(openIdx + 1, cursor - 1));
    const startLine = code.slice(0, match.index).split(/\r?\n/).length;
    results.push({ name, body, startLine });
  }

  return results;
}

function resolveTargetFile(testFile: ApexFile, workspaceFiles: ApexFile[]): ApexFile | undefined {
  if (testFile.targetFileId) {
    const explicit = workspaceFiles.find((f) => f.id === testFile.targetFileId);
    if (explicit) return explicit;
  }

  const baseName = testFile.name.replace(/Test\.cls$/i, '').replace(/\.cls$/i, '');
  return workspaceFiles.find(
    (f) =>
      f.kind !== 'test' &&
      f.name.replace(/\.(cls|trigger)$/i, '').toLowerCase() === baseName.toLowerCase()
  );
}

function estimateBatchSize(methodBody: string): number {
  const loopBoundMatch = methodBody.match(/for\s*\(\s*Integer\s+\w+\s*=\s*0\s*;\s*\w+\s*<\s*(\d+)/i);
  if (loopBoundMatch) {
    return Math.min(2000, Math.max(1, Number(loopBoundMatch[1])));
  }
  const listSizeMatch = methodBody.match(/new\s+List<\w+>\s*\{([^}]+)\}/);
  if (listSizeMatch) {
    return listSizeMatch[1].split(',').length;
  }
  return 1;
}

function countAssertions(methodBody: string): number {
  const matches = methodBody.match(/\b(?:System\.assert(?:Equals|NotEquals)?|Assert\.(?:areEqual|areNotEqual|isTrue|isFalse|isNull|isNotNull))\s*\(/g);
  return matches ? matches.length : 0;
}

function computeExecutableLines(code: string): number[] {
  const lines = code.split(/\r?\n/);
  const executable: number[] = [];
  let inBlockComment = false;

  lines.forEach((raw, idx) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    if (inBlockComment) {
      if (trimmed.includes('*/')) inBlockComment = false;
      return;
    }
    if (trimmed.startsWith('/*')) {
      if (!trimmed.includes('*/')) inBlockComment = true;
      return;
    }
    if (trimmed.startsWith('//')) return;
    if (/^[{}]+$/.test(trimmed)) return;
    if (/^@\w+/i.test(trimmed)) return;
    if (/^(public|private|global)\s+(?:(?:with|without|inherited)\s+sharing\s+)?class\b/i.test(trimmed)) return;
    if (/^(public|private|global)\s+static\s+final\b/i.test(trimmed)) return;
    if (/^public\s+class\s+\w+\s+extends\s+Exception/i.test(trimmed)) return;
    executable.push(idx + 1);
  });

  return executable;
}

function findInvokedMethods(testBody: string, targetClassName: string): string[] {
  const invoked = new Set<string>();
  const callRegex = new RegExp(`\\b${targetClassName}\\.([A-Za-z_][A-Za-z0-9_]*)\\s*\\(`, 'g');
  let m: RegExpExecArray | null;
  while ((m = callRegex.exec(testBody)) !== null) {
    invoked.add(m[1]);
  }
  return Array.from(invoked);
}

function findMethodLineSpans(code: string, methodName: string): Array<{ start: number; end: number }> {
  const lines = code.split(/\r?\n/);
  const declPrefixRegex = new RegExp(
    `^\\s*(?:public|private|global|protected|static|override|virtual|testMethod)\\b.*\\b${methodName}\\s*\\(`
  );
  const ctorRegex = new RegExp(`^\\s*(?:public|private|global|protected)\\s+${methodName}\\s*\\(`);
  const spans: Array<{ start: number; end: number }> = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!declPrefixRegex.test(trimmed) && !ctorRegex.test(trimmed)) {
      continue;
    }

    let openBraceLine = -1;
    for (let k = i; k < Math.min(lines.length, i + 8); k++) {
      if (lines[k].includes('{')) {
        openBraceLine = k;
        break;
      }
      if (lines[k].includes(';')) {
        break;
      }
    }
    if (openBraceLine === -1) {
      continue;
    }

    let depth = 0;
    let endLine = lines.length;
    for (let j = openBraceLine; j < lines.length; j++) {
      depth += (lines[j].match(/\{/g) || []).length;
      depth -= (lines[j].match(/\}/g) || []).length;
      if (depth <= 0) {
        endLine = j + 1;
        break;
      }
    }
    spans.push({ start: i + 1, end: endLine });
    i = endLine - 1;
  }

  return spans;
}

export function runApexTestSuite(testFile: ApexFile, workspaceFiles: ApexFile[]): ApexTestRunResult {
  const targetFile = resolveTargetFile(testFile, workspaceFiles);
  const targetClassName = targetFile ? targetFile.name.replace(/\.(cls|trigger)$/i, '') : '';
  const targetDiagnostics = targetFile ? analyzeApexFile(targetFile) : [];
  const parsedMethods = parseApexTestMethods(testFile.code);

  const hasTestSetup = /@testSetup/i.test(testFile.code);
  const coveredSet = new Set<number>();
  const lineExecutionCounts: Record<number, number> = {};
  const executableLines = targetFile ? computeExecutableLines(targetFile.code) : [];

  const methodResults: ApexTestMethodResult[] = parsedMethods.map((method) => {
    const batchSize = estimateBatchSize(method.body);
    const assertionsCount = countAssertions(method.body);
    const invokedTargetMethods = targetClassName ? findInvokedMethods(method.body, targetClassName) : [];

    // Also include instance invocations (e.g. batchJob.start(null), batchJob.execute(...)) and Database.executeBatch(...)
    if (targetFile) {
      const targetHasBatch = /\bDatabase\.Batchable\s*</i.test(targetFile.code);
      const invokesExecuteBatch =
        /\bDatabase\.executeBatch\s*\(/i.test(method.body) &&
        (!targetClassName || method.body.includes(targetClassName));
      if (targetHasBatch && invokesExecuteBatch) {
        for (const mName of ['start', 'execute', 'finish']) {
          if (!invokedTargetMethods.includes(mName)) {
            invokedTargetMethods.push(mName);
          }
        }
      }
      for (const instMethod of ['start', 'execute', 'finish']) {
        const instCall = new RegExp(`\\.[ \\t]*${instMethod}\\s*\\(`);
        if (instCall.test(method.body) && !invokedTargetMethods.includes(instMethod)) {
          invokedTargetMethods.push(instMethod);
        }
      }
    }

    const targetPerformsCallout = targetFile
      ? /\bHttpRequest\b|\.\s*send\s*\(\s*\w+\s*\)/i.test(targetFile.code)
      : false;
    const testSetsCalloutMock =
      /\bTest\.setMock\s*\(\s*HttpCalloutMock\.class/i.test(method.body) ||
      /\bHttpCalloutMock\b/.test(method.body);
    const missingCalloutMock =
      targetPerformsCallout &&
      invokedTargetMethods.length > 0 &&
      !testSetsCalloutMock;

    // Count SOQL and DML inside test setup/body
    const testSoql = (method.body.match(/\[\s*SELECT\b/gi) || []).length;
    const testDml = (method.body.match(/\b(?:insert|update|upsert|delete)\b/gi) || []).length;

    let targetSoql = 0;
    let targetDml = 0;
    let trippedSoqlLoop = false;
    let trippedDmlLoop = false;

    if (targetFile) {
      const codeLines = targetFile.code.split(/\r?\n/);
      const seenMethodSpans = new Set<string>();
      const queue = [...invokedTargetMethods];

      while (queue.length > 0) {
        const invokedName = queue.shift()!;
        const callPattern = new RegExp(`\\b${invokedName}\\s*\\(`, 'g');
        const directCallCount = Math.max(1, (method.body.match(callPattern) || []).length);
        const spans = findMethodLineSpans(targetFile.code, invokedName);
        for (const span of spans) {
          const spanKey = `${span.start}:${span.end}`;
          if (seenMethodSpans.has(spanKey)) continue;
          seenMethodSpans.add(spanKey);

          // Track brace depth inside loops within the method span to estimate iteration multipliers
          let loopDepth = 0;
          const loopEndBraceDepths: number[] = [];
          let braceDepth = 0;
          const lineInLoopMap = new Map<number, number>();

          for (let lineNum = span.start; lineNum <= span.end; lineNum++) {
            const rawLine = codeLines[lineNum - 1] || '';
            const trimmedLine = rawLine.trim();
            const isForOrWhile = /^\s*(?:for|while)\s*\(/i.test(trimmedLine);

            lineInLoopMap.set(lineNum, loopDepth);

            const opens = (rawLine.match(/\{/g) || []).length;
            const closes = (rawLine.match(/\}/g) || []).length;

            if (isForOrWhile && opens > 0) {
              loopEndBraceDepths.push(braceDepth);
              loopDepth++;
            }

            braceDepth += opens - closes;
            while (
              loopEndBraceDepths.length > 0 &&
              braceDepth <= loopEndBraceDepths[loopEndBraceDepths.length - 1]
            ) {
              loopEndBraceDepths.pop();
              loopDepth = Math.max(0, loopDepth - 1);
            }
          }

          for (const lineNum of executableLines) {
            if (lineNum >= span.start && lineNum <= span.end) {
              coveredSet.add(lineNum);
              const nestedLoops = lineInLoopMap.get(lineNum) || 0;
              const iterationWeight =
                nestedLoops > 0 ? Math.max(1, batchSize) : 1;
              lineExecutionCounts[lineNum] =
                (lineExecutionCounts[lineNum] || 0) + directCallCount * iterationWeight;
            }
          }
          const methodSlice = codeLines.slice(span.start - 1, span.end).join('\n');

          // Follow one-hop calls to internal helpers/overloads inside the same target class
          const internalCallRegex = /(?:^|[^.\w])([A-Za-z_][A-Za-z0-9_]*)\s*\(/gm;
          let internalMatch: RegExpExecArray | null;
          while ((internalMatch = internalCallRegex.exec(methodSlice)) !== null) {
            const callee = internalMatch[1];
            if (
              callee !== invokedName &&
              !/^(if|for|while|switch|catch|return|new|assert|String|Integer|Date|Math|List|Map|Set)$/i.test(
                callee
              ) &&
              findMethodLineSpans(targetFile.code, callee).length > 0
            ) {
              queue.push(callee);
            }
          }

          const staticSoql = (methodSlice.match(/\[\s*SELECT\b/gi) || []).length;
          const staticDml = (methodSlice.match(/^\s*(?:insert|update|upsert|delete|merge)\b/gim) || []).length;

          const hasLoopSoql = targetDiagnostics.some(
            (d) => d.ruleId === 'APEX-GOV-001' && d.line >= span.start && d.line <= span.end
          );
          const hasLoopDml = targetDiagnostics.some(
            (d) => d.ruleId === 'APEX-GOV-002' && d.line >= span.start && d.line <= span.end
          );

          if (hasLoopSoql) {
            targetSoql += staticSoql * batchSize;
            if (testSoql + targetSoql > 100) {
              trippedSoqlLoop = true;
            }
          } else {
            targetSoql += staticSoql;
          }

          if (hasLoopDml) {
            targetDml += staticDml * batchSize;
            if (testDml + targetDml > 150) {
              trippedDmlLoop = true;
            }
          } else {
            targetDml += staticDml;
          }
        }
      }
    }

    const totalSoql = testSoql + targetSoql;
    const totalDml = testDml + targetDml;
    const dmlRows = testDml > 0 ? batchSize : 0;
    const cpuTimeMs = Math.max(4, Math.round(12 + batchSize * (trippedSoqlLoop ? 1.8 : 0.14)));
    const heapKb = Math.round(18 + batchSize * 0.45);

    const governor: ApexGovernorMetrics = {
      soqlQueries: totalSoql,
      soqlLimit: 100,
      dmlStatements: totalDml,
      dmlLimit: 150,
      dmlRows,
      dmlRowsLimit: 10000,
      cpuTimeMs,
      cpuLimitMs: 10000,
      heapKb,
      heapLimitKb: 6000
    };

    const logs: string[] = [
      `EXECUTION_STARTED`,
      hasTestSetup ? `TEST_SETUP_EXECUTED` : `NO_TEST_SETUP`,
      ...(testSetsCalloutMock ? [`CALLOUT_MOCK_REGISTERED HttpCalloutMock`] : []),
      ...(invokedTargetMethods.length > 0
        ? invokedTargetMethods.map((m) => `METHOD_ENTRY ${targetClassName}.${m} (batch=${batchSize})`)
        : [`LOCAL_ASSERTION_SCOPE`]),
      `LIMIT_USAGE_FOR_NS SOQL_QUERIES: ${totalSoql} out of 100`,
      `LIMIT_USAGE_FOR_NS DML_STATEMENTS: ${totalDml} out of 150`,
      `LIMIT_USAGE_FOR_NS CPU_TIME: ${cpuTimeMs} ms out of 10000`
    ];

    if (missingCalloutMock) {
      return {
        name: method.name,
        status: 'fail',
        durationMs: cpuTimeMs,
        assertionsPassed: 0,
        assertionsFailed: 1,
        message: 'System.CalloutException: Methods defined as TestMethod do not support Web service callouts. Register Test.setMock(HttpCalloutMock.class, new ...).',
        governor,
        logs: [...logs, `FATAL_ERROR System.CalloutException: Missing Test.setMock(HttpCalloutMock.class, ...)`]
      };
    }

    if (trippedSoqlLoop) {
      return {
        name: method.name,
        status: 'fail',
        durationMs: cpuTimeMs,
        assertionsPassed: 0,
        assertionsFailed: 1,
        message: `System.LimitException: Too many SOQL queries: 101 (executed ${totalSoql} queries for ${batchSize} records inside loop). Bulkify the handler query before the loop.`,
        governor,
        logs: [...logs, `FATAL_ERROR System.LimitException: Too many SOQL queries: 101`]
      };
    }

    if (trippedDmlLoop) {
      return {
        name: method.name,
        status: 'fail',
        durationMs: cpuTimeMs,
        assertionsPassed: 0,
        assertionsFailed: 1,
        message: `System.LimitException: Too many DML statements: 151 (executed ${totalDml} DML statements inside loop). Collect records into a List and run DML once.`,
        governor,
        logs: [...logs, `FATAL_ERROR System.LimitException: Too many DML statements: 151`]
      };
    }

    if (/\bAssert\.fail\s*\(/i.test(method.body) && !/\btry\s*\{/i.test(method.body)) {
      return {
        name: method.name,
        status: 'fail',
        durationMs: cpuTimeMs,
        assertionsPassed: 0,
        assertionsFailed: 1,
        message: 'System.AssertException: Assertion Failed via Assert.fail().',
        governor,
        logs: [...logs, `FATAL_ERROR System.AssertException`]
      };
    }

    return {
      name: method.name,
      status: 'pass',
      durationMs: cpuTimeMs,
      assertionsPassed: Math.max(1, assertionsCount),
      assertionsFailed: 0,
      governor,
      logs: [...logs, `EXECUTION_FINISHED (PASS, ${Math.max(1, assertionsCount)} assertion(s))`]
    };
  });

  const coveredLines = executableLines.filter((line) => coveredSet.has(line));
  const uncoveredLines = executableLines.filter((line) => !coveredSet.has(line));
  const coveragePercent =
    executableLines.length > 0
      ? Math.round((coveredLines.length / executableLines.length) * 100)
      : parsedMethods.length > 0
        ? 100
        : 0;

  const passed = methodResults.filter((m) => m.status === 'pass').length;
  const failed = methodResults.filter((m) => m.status === 'fail').length;
  const durationMs = methodResults.reduce((acc, m) => acc + m.durationMs, 0);

  return {
    testFileId: testFile.id,
    testClassName: testFile.name.replace(/\.cls$/i, ''),
    targetFileId: targetFile?.id,
    targetFileName: targetFile?.name,
    passed,
    failed,
    durationMs,
    coveragePercent,
    coveredLines,
    uncoveredLines,
    executableLines,
    lineExecutionCounts,
    methods: methodResults,
    ranAt: new Date().toISOString()
  };
}

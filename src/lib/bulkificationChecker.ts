import { createFileAnalysisCache } from './fileAnalysisCache';
import type {
  ApexFile,
  BulkFileStatus,
  BulkificationFinding,
  FileBulkificationReport,
  WorkspaceBulkificationSummary,
} from './apexTypes';

const bulkificationCache = createFileAnalysisCache<FileBulkificationReport>();

const LOOP_START_PATTERN = /\b(for|while)\s*\(/i;
const DO_LOOP_PATTERN = /\bdo\s*\{/i;
const DML_IN_LINE_PATTERN = /^\s*(insert|update|upsert|delete|undelete|merge)\b/i;
const DATABASE_DML_PATTERN = /\bDatabase\.(insert|update|upsert|delete|undelete|merge)\s*\(/i;
const SOQL_OR_SOSL_PATTERN = /\[\s*(?:SELECT|FIND)\b/i;
const DYNAMIC_SOQL_PATTERN = /\bDatabase\.query\s*\(/i;
const ASYNC_OR_CALLOUT_PATTERN = /\b(?:System\.enqueueJob|Database\.executeBatch|Messaging\.sendEmail)\s*\(/i;
const HTTP_SEND_PATTERN = /\.\s*send\s*\(\s*[A-Za-z_][A-Za-z0-9_]*\s*\)/;
const TRIGGER_ZERO_INDEX_PATTERN = /\bTrigger\.(?:new|old|newMap|oldMap)\s*(?:\[\s*0\s*\]|\.get\s*\(\s*0\s*\))/i;
const LIST_CONTAINS_PATTERN = /\b[A-Za-z_][A-Za-z0-9_]*List\s*\.\s*contains\s*\(/i;
const SINGLE_SOBJECT_METHOD_PATTERN =
  /\b(?:public|private|global)\s+(?:static\s+)?[A-Za-z0-9_<>,\s]+\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(\s*(?:Account|Opportunity|Contact|Lead|Case|Task|Event|SObject|[A-Za-z0-9_]+__c)\s+[A-Za-z_][A-Za-z0-9_]*\s*\)/;

function stripCommentsAndStrings(
  line: string,
  inBlockComment: boolean
): { cleaned: string; inBlockComment: boolean } {
  let out = '';
  let i = 0;
  let block = inBlockComment;
  let inString = false;

  while (i < line.length) {
    const ch = line[i];
    const next = line[i + 1];

    if (block) {
      if (ch === '*' && next === '/') {
        block = false;
        i += 2;
        continue;
      }
      i += 1;
      continue;
    }

    if (inString) {
      if (ch === '\\' && next) {
        i += 2;
        continue;
      }
      if (ch === "'") {
        inString = false;
      }
      i += 1;
      continue;
    }

    if (ch === '/' && next === '*') {
      block = true;
      i += 2;
      continue;
    }

    if (ch === '/' && next === '/') {
      break;
    }

    if (ch === "'") {
      inString = true;
      out += "''";
      i += 1;
      continue;
    }

    out += ch;
    i += 1;
  }

  return { cleaned: out, inBlockComment: block };
}

export function checkFileBulkification(file: ApexFile): FileBulkificationReport {
  return bulkificationCache.getOrCompute(file, computeFileBulkification);
}

function computeFileBulkification(file: ApexFile): FileBulkificationReport {
  const findings: BulkificationFinding[] = [];
  const lines = file.code.split(/\r?\n/);
  const isTestFile = file.kind === 'test' || /@isTest/i.test(file.code);

  let braceDepth = 0;
  const loopDepthStack: Array<{ depth: number; loopLine: number; isCollectionLoop: boolean }> = [];
  let inBlockComment = false;
  let pendingLoop: { line: number; isCollectionLoop: boolean } | null = null;
  let pendingBracketLine: number | null = null;
  let pendingBracketInLoop = false;

  const listVars = new Set<string>();

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const rawLine = lines[i];
    const { cleaned, inBlockComment: nextBlock } = stripCommentsAndStrings(rawLine, inBlockComment);
    inBlockComment = nextBlock;

    if (!cleaned.trim()) {
      continue;
    }

    // Track declared List variables to detect O(N) List.contains() inside loops
    const listDeclMatch = cleaned.match(/\bList\s*<[^>]+>\s+([A-Za-z_][A-Za-z0-9_]*)\b/);
    if (listDeclMatch) {
      listVars.add(listDeclMatch[1]);
    }

    const openBraces = (cleaned.match(/\{/g) || []).length;
    const closeBraces = (cleaned.match(/\}/g) || []).length;

    // Trigger.new[0] non-bulkified first-element indexing
    if (TRIGGER_ZERO_INDEX_PATTERN.test(cleaned)) {
      findings.push({
        id: `${file.id}-trig-zero-${lineNum}`,
        fileId: file.id,
        fileName: file.name,
        line: lineNum,
        ruleId: 'BULK-COLL-001',
        category: 'non-bulkified-collection',
        severity: 'error',
        codeSnippet: rawLine.trim(),
        message: 'Trigger accesses index [0] directly, ignoring records 2–200 in bulk DML batches.',
        fixPattern: 'Iterate over Trigger.new (or Trigger.newMap.values()) using a for-each loop.',
      });
    }

    // Single SObject parameter method in non-test helper/handler
    if (!isTestFile && SINGLE_SOBJECT_METHOD_PATTERN.test(cleaned)) {
      const m = cleaned.match(SINGLE_SOBJECT_METHOD_PATTERN);
      const methodName = m ? m[1] : 'method';
      // Flag handler/service entry points (not small pure getters unless named handle/process/apply/update)
      if (!/^(calculate|get|is|has|format|build)/i.test(methodName)) {
        findings.push({
          id: `${file.id}-single-sobj-${lineNum}`,
          fileId: file.id,
          fileName: file.name,
          line: lineNum,
          ruleId: 'BULK-COLL-002',
          category: 'non-bulkified-collection',
          severity: 'warning',
          codeSnippet: rawLine.trim(),
          message: `Method "${methodName}" accepts a single SObject instead of a List<SObject> collection.`,
          fixPattern: 'Accept List<SObject> (or Set<Id>) so callers and triggers can process up to 200 records in one call.',
        });
      }
    }

    // Loop entry detection
    const isForOrWhile = LOOP_START_PATTERN.test(cleaned);
    const isDoLoop = DO_LOOP_PATTERN.test(cleaned);

    if (isForOrWhile || isDoLoop) {
      const isCollectionLoop = /\bfor\s*\([^:]+:[^)]+\)/i.test(cleaned);

      // Nested collection loop detection (O(N*M) list-on-list scan)
      if (isCollectionLoop && loopDepthStack.some((l) => l.isCollectionLoop) && !isTestFile) {
        findings.push({
          id: `${file.id}-nested-loop-${lineNum}`,
          fileId: file.id,
          fileName: file.name,
          line: lineNum,
          ruleId: 'BULK-COLL-003',
          category: 'non-bulkified-collection',
          severity: 'warning',
          codeSnippet: rawLine.trim(),
          message: 'Nested collection loop causes O(N × M) iteration and risks Apex CPU time limit (10,000ms).',
          fixPattern: 'Index the inner collection into a Map<Id, SObject> or Map<Id, List<SObject>> before the outer loop.',
        });
      }

      if (openBraces > 0) {
        loopDepthStack.push({
          depth: braceDepth + openBraces,
          loopLine: lineNum,
          isCollectionLoop,
        });
      } else {
        pendingLoop = { line: lineNum, isCollectionLoop };
      }
    } else if (pendingLoop && openBraces > 0) {
      loopDepthStack.push({
        depth: braceDepth + openBraces,
        loopLine: pendingLoop.line,
        isCollectionLoop: pendingLoop.isCollectionLoop,
      });
      pendingLoop = null;
    }

    const insideLoop = loopDepthStack.length > 0;

    if (insideLoop) {
      // 1. DML inside loop
      if (DML_IN_LINE_PATTERN.test(cleaned) || DATABASE_DML_PATTERN.test(cleaned)) {
        findings.push({
          id: `${file.id}-dml-loop-${lineNum}`,
          fileId: file.id,
          fileName: file.name,
          line: lineNum,
          ruleId: 'BULK-DML-001',
          category: 'dml-in-loop',
          severity: isTestFile ? 'warning' : 'error',
          codeSnippet: rawLine.trim(),
          message: 'DML statement executed inside a loop (hits the 150 DML statement governor limit).',
          fixPattern: 'Accumulate SObjects into a List<SObject> and execute a single DML statement after the loop.',
        });
      }

      // 2. SOQL / SOSL / Database.query inside loop
      const startsMultiLineSoql = pendingBracketLine !== null && /^\s*(?:SELECT|FIND)\b/i.test(cleaned);
      if (
        SOQL_OR_SOSL_PATTERN.test(cleaned) ||
        DYNAMIC_SOQL_PATTERN.test(cleaned) ||
        startsMultiLineSoql
      ) {
        const effectiveLine =
          startsMultiLineSoql && pendingBracketLine !== null ? pendingBracketLine : lineNum;
        if (!isTestFile) {
          const snippet =
            startsMultiLineSoql && pendingBracketLine !== null
              ? `${lines[pendingBracketLine - 1].trim()} ${rawLine.trim()}`
              : rawLine.trim();
          findings.push({
            id: `${file.id}-soql-loop-${effectiveLine}`,
            fileId: file.id,
            fileName: file.name,
            line: effectiveLine,
            ruleId: 'BULK-SOQL-001',
            category: 'soql-in-loop',
            severity: 'error',
            codeSnippet: snippet,
            message: 'SOQL/SOSL query executed inside a loop (hits the 100 SOQL query limit).',
            fixPattern: 'Collect filter IDs into a Set<Id> before the loop, query once, and look up via Map<Id, SObject>.',
          });
        }
        pendingBracketLine = null;
      }

      // 3. List.contains() inside loop (non-bulkified linear lookup)
      const containsMatch = cleaned.match(/\b([A-Za-z_][A-Za-z0-9_]*)\s*\.\s*contains\s*\(/);
      if (
        !isTestFile &&
        (LIST_CONTAINS_PATTERN.test(cleaned) || (containsMatch && listVars.has(containsMatch[1])))
      ) {
        findings.push({
          id: `${file.id}-list-contains-${lineNum}`,
          fileId: file.id,
          fileName: file.name,
          line: lineNum,
          ruleId: 'BULK-COLL-004',
          category: 'non-bulkified-collection',
          severity: 'warning',
          codeSnippet: rawLine.trim(),
          message: 'List.contains() called inside a loop performs O(N) linear scans per iteration.',
          fixPattern: 'Convert the lookup List to a Set<T> before the loop for O(1) membership checks.',
        });
      }

      // 4. Async / Email / HTTP Callout inside loop
      if (
        !isTestFile &&
        (ASYNC_OR_CALLOUT_PATTERN.test(cleaned) || HTTP_SEND_PATTERN.test(cleaned))
      ) {
        findings.push({
          id: `${file.id}-async-loop-${lineNum}`,
          fileId: file.id,
          fileName: file.name,
          line: lineNum,
          ruleId: 'BULK-GOV-003',
          category: 'async-or-callout-in-loop',
          severity: 'error',
          codeSnippet: rawLine.trim(),
          message: 'Async job, email send, or HTTP callout invoked inside a loop.',
          fixPattern: 'Batch payloads into a single Queueable, Messaging.sendEmail(List), or bulk callout outside the loop.',
        });
      }
    }

    if (/\[\s*$/.test(cleaned)) {
      pendingBracketLine = lineNum;
      pendingBracketInLoop = insideLoop;
    } else if (!/^\s*(?:SELECT|FIND)\b/i.test(cleaned)) {
      pendingBracketLine = null;
      pendingBracketInLoop = false;
    } else if (pendingBracketInLoop && pendingBracketLine !== null && isTestFile) {
      pendingBracketLine = null;
      pendingBracketInLoop = false;
    }

    braceDepth = Math.max(0, braceDepth + openBraces - closeBraces);
    while (
      loopDepthStack.length > 0 &&
      braceDepth < loopDepthStack[loopDepthStack.length - 1].depth
    ) {
      loopDepthStack.pop();
    }
  }

  const dmlInLoopCount = findings.filter((f) => f.category === 'dml-in-loop').length;
  const soqlInLoopCount = findings.filter((f) => f.category === 'soql-in-loop').length;
  const collectionAntiPatternCount = findings.filter(
    (f) => f.category === 'non-bulkified-collection'
  ).length;
  const asyncInLoopCount = findings.filter(
    (f) => f.category === 'async-or-callout-in-loop'
  ).length;

  const hasError = findings.some((f) => f.severity === 'error');
  const status: BulkFileStatus = hasError
    ? 'Non-Bulkified'
    : findings.length > 0
      ? 'Needs Review'
      : 'Bulk-Safe';

  return {
    fileId: file.id,
    fileName: file.name,
    kind: file.kind,
    status,
    dmlInLoopCount,
    soqlInLoopCount,
    collectionAntiPatternCount,
    asyncInLoopCount,
    findings,
  };
}

export function checkWorkspaceBulkification(files: ApexFile[]): WorkspaceBulkificationSummary {
  const fileReports = files.map((file) => checkFileBulkification(file));
  const findings = fileReports.flatMap((r) => r.findings);

  const bulkSafeFiles = fileReports.filter((r) => r.status === 'Bulk-Safe').length;
  const filesWithIssues = fileReports.length - bulkSafeFiles;

  return {
    totalFilesScanned: fileReports.length,
    bulkSafeFiles,
    filesWithIssues,
    totalFindings: findings.length,
    dmlInLoopCount: fileReports.reduce((acc, r) => acc + r.dmlInLoopCount, 0),
    soqlInLoopCount: fileReports.reduce((acc, r) => acc + r.soqlInLoopCount, 0),
    collectionAntiPatternCount: fileReports.reduce(
      (acc, r) => acc + r.collectionAntiPatternCount,
      0
    ),
    asyncInLoopCount: fileReports.reduce((acc, r) => acc + r.asyncInLoopCount, 0),
    fileReports,
    findings,
  };
}

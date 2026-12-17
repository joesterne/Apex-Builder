import { createFileAnalysisCache } from './fileAnalysisCache';
import type { ApexDiagnostic, ApexFile, ApexSymbol } from './apexTypes';

const diagnosticsCache = createFileAnalysisCache<ApexDiagnostic[]>();
const symbolsCache = createFileAnalysisCache<ApexSymbol[]>();

const LOOP_PATTERN = /\b(for|while)\s*\(/i;
const DO_LOOP_PATTERN = /\bdo\s*\{/i;
const SOQL_INLINE_PATTERN = /\[\s*SELECT\b/i;
const DML_STMT_PATTERN = /^\s*(insert|update|upsert|delete|undelete|merge)\b/i;
const DATABASE_DML_PATTERN = /\bDatabase\.(insert|update|upsert|delete|undelete|merge)\s*\(/i;
const HARDCODED_ID_PATTERN = /'(?:001|003|005|006|00D|00Q|012|500)[a-zA-Z0-9]{12,15}'/;
const SHARING_MODIFIER_PATTERN = /\b(with\s+sharing|without\s+sharing|inherited\s+sharing)\b/i;
const CLASS_DECL_PATTERN = /\b(public|private|global)\s+(?:(with|without|inherited)\s+sharing\s+)?(?:virtual\s+|abstract\s+)?class\s+([A-Za-z_][A-Za-z0-9_]*)/i;
const TRIGGER_DECL_PATTERN = /\btrigger\s+([A-Za-z_][A-Za-z0-9_]*)\s+on\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]+)\)/i;
const METHOD_DECL_PATTERN = /^\s*(?:@[A-Za-z0-9_]+(?:\([^)]*\))?\s*)*(?:(public|private|protected|global)\s+)?(?:(static|override|virtual|abstract)\s+)*([A-Za-z_][A-Za-z0-9_<>,\s\[\]]*?)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*\{/;
const ASSERT_PATTERN = /\b(System\.assert(?:Equals|NotEquals)?|Assert\.(?:areEqual|areNotEqual|isTrue|isFalse|isNull|isNotNull|fail))\s*\(/;

function stripCommentsAndStrings(line: string, inBlockComment: boolean): { cleaned: string; inBlockComment: boolean } {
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

export function analyzeApexFile(file: ApexFile): ApexDiagnostic[] {
  return diagnosticsCache.getOrCompute(file, computeApexDiagnostics);
}

function computeApexDiagnostics(file: ApexFile): ApexDiagnostic[] {
  const diagnostics: ApexDiagnostic[] = [];
  const lines = file.code.split(/\r?\n/);

  let braceDepth = 0;
  const loopDepthStack: number[] = [];
  let inBlockComment = false;
  let pendingLoopHeader = false;

  const isTestFile = file.kind === 'test' || /@isTest/i.test(file.code);

  // Track class sharing declaration
  if (file.kind === 'class' && !isTestFile) {
    const hasClassDecl = CLASS_DECL_PATTERN.test(file.code);
    if (hasClassDecl && !SHARING_MODIFIER_PATTERN.test(file.code)) {
      const classLineIndex = lines.findIndex((l) => CLASS_DECL_PATTERN.test(l));
      diagnostics.push({
        id: `${file.id}-sharing`,
        fileId: file.id,
        line: classLineIndex >= 0 ? classLineIndex + 1 : 1,
        ruleId: 'APEX-SEC-001',
        severity: 'warning',
        message: 'Apex class is missing an explicit sharing declaration (with sharing / inherited sharing).',
        suggestion: 'Add "with sharing" or "inherited sharing" to enforce organization sharing rules.'
      });
    }
  }

  // Track SeeAllData=true
  lines.forEach((rawLine, idx) => {
    if (/@isTest\s*\(\s*SeeAllData\s*=\s*true\s*\)/i.test(rawLine)) {
      diagnostics.push({
        id: `${file.id}-seealldata-${idx + 1}`,
        fileId: file.id,
        line: idx + 1,
        ruleId: 'APEX-TEST-001',
        severity: 'warning',
        message: '@isTest(SeeAllData=true) couples tests to org data and breaks deployment isolation.',
        suggestion: 'Remove SeeAllData=true and create test records in @testSetup.'
      });
    }
  });

  // Track per-line AST/heuristic scan
  let currentTestMethod: { name: string; startLine: number; depth: number; hasAssert: boolean } | null = null;
  let pendingBracketLine: number | null = null;
  let pendingBracketInsideLoop = false;
  let inSoqlBracket = false;
  let soqlStartLine = 0;
  let soqlBuffer = '';

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const rawLine = lines[i];

    // Check hardcoded IDs on raw line before stripping strings
    if (!isTestFile && HARDCODED_ID_PATTERN.test(rawLine)) {
      diagnostics.push({
        id: `${file.id}-hardcoded-id-${lineNum}`,
        fileId: file.id,
        line: lineNum,
        ruleId: 'APEX-CODE-001',
        severity: 'info',
        message: 'Hardcoded Salesforce Record ID detected.',
        suggestion: 'Replace hardcoded IDs with Custom Metadata Types, Custom Labels, or dynamic SOQL queries.'
      });
    }

    const { cleaned, inBlockComment: nextBlock } = stripCommentsAndStrings(rawLine, inBlockComment);
    inBlockComment = nextBlock;

    if (!cleaned.trim()) {
      continue;
    }

    const openBraces = (cleaned.match(/\{/g) || []).length;
    const closeBraces = (cleaned.match(/\}/g) || []).length;

    // Detect start of a test method
    if (isTestFile && !currentTestMethod) {
      const methodMatch = cleaned.match(METHOD_DECL_PATTERN);
      if (methodMatch) {
        const prevLines = lines.slice(Math.max(0, i - 2), i + 1).join('\n');
        if (/@isTest\b|\btestMethod\b/i.test(prevLines) && !/@testSetup\b/i.test(prevLines)) {
          currentTestMethod = {
            name: methodMatch[4],
            startLine: lineNum,
            depth: braceDepth + openBraces,
            hasAssert: false
          };
        }
      }
    }

    if (currentTestMethod && ASSERT_PATTERN.test(rawLine)) {
      currentTestMethod.hasAssert = true;
    }

    // Detect loop start
    if (LOOP_PATTERN.test(cleaned) || DO_LOOP_PATTERN.test(cleaned)) {
      if (openBraces > 0) {
        loopDepthStack.push(braceDepth + openBraces);
      } else {
        pendingLoopHeader = true;
      }
    } else if (pendingLoopHeader && openBraces > 0) {
      loopDepthStack.push(braceDepth + openBraces);
      pendingLoopHeader = false;
    }

    const insideLoop = loopDepthStack.length > 0;

    const startsMultiLineSoql =
      pendingBracketLine !== null && /^\s*SELECT\b/i.test(cleaned);
    const startsSingleLineSoql = SOQL_INLINE_PATTERN.test(cleaned);

    // SOQL check (handles both inline [SELECT ...] and multi-line [\n SELECT ...])
    if (startsSingleLineSoql || startsMultiLineSoql) {
      inSoqlBracket = true;
      soqlStartLine = startsMultiLineSoql && pendingBracketLine ? pendingBracketLine : lineNum;
      const effectiveInsideLoop = startsMultiLineSoql ? pendingBracketInsideLoop : insideLoop;
      soqlBuffer = startsMultiLineSoql ? '[' + cleaned : cleaned;
      pendingBracketLine = null;

      if (effectiveInsideLoop && !isTestFile) {
        diagnostics.push({
          id: `${file.id}-soql-loop-${soqlStartLine}`,
          fileId: file.id,
          line: soqlStartLine,
          ruleId: 'APEX-GOV-001',
          severity: 'error',
          message: 'SOQL query executed inside a loop (risks System.LimitException: Too many SOQL queries: 101).',
          suggestion: 'Collect filter IDs in a Set before the loop, run one SOQL query, and store results in a Map.'
        });
      }

      if (file.kind === 'trigger') {
        diagnostics.push({
          id: `${file.id}-trig-soql-${soqlStartLine}`,
          fileId: file.id,
          line: soqlStartLine,
          ruleId: 'APEX-TRIG-001',
          severity: 'warning',
          message: 'Direct SOQL query inside a trigger body reduces testability and reuse.',
          suggestion: 'Move query and business logic into a dedicated Trigger Handler class.'
        });
      }
    } else if (inSoqlBracket) {
      soqlBuffer += ' ' + cleaned;
    }

    // Track trailing '[' that might open a multi-line SOQL query on the next line
    if (!inSoqlBracket && /\[\s*$/.test(cleaned)) {
      pendingBracketLine = lineNum;
      pendingBracketInsideLoop = insideLoop;
    } else if (!startsMultiLineSoql) {
      pendingBracketLine = null;
    }

    if (inSoqlBracket && cleaned.includes(']')) {
      if (!isTestFile && !/\bWITH\s+(?:USER_MODE|SYSTEM_MODE|SECURITY_ENFORCED)\b/i.test(soqlBuffer)) {
        diagnostics.push({
          id: `${file.id}-soql-mode-${soqlStartLine}`,
          fileId: file.id,
          line: soqlStartLine,
          ruleId: 'APEX-SEC-002',
          severity: 'warning',
          message: 'SOQL query omits WITH USER_MODE or WITH SECURITY_ENFORCED.',
          suggestion: 'Append WITH USER_MODE to enforce object and field-level permissions.'
        });
      }
      inSoqlBracket = false;
      soqlBuffer = '';
    }

    // DML check inside loops or triggers
    if (DML_STMT_PATTERN.test(cleaned) || DATABASE_DML_PATTERN.test(cleaned)) {
      if (insideLoop && !isTestFile) {
        diagnostics.push({
          id: `${file.id}-dml-loop-${lineNum}`,
          fileId: file.id,
          line: lineNum,
          ruleId: 'APEX-GOV-002',
          severity: 'error',
          message: 'DML statement inside a loop (risks System.LimitException: Too many DML statements: 151).',
          suggestion: 'Accumulate SObjects in a List and execute a single DML operation outside the loop.'
        });
      }
      if (file.kind === 'trigger') {
        diagnostics.push({
          id: `${file.id}-trig-dml-${lineNum}`,
          fileId: file.id,
          line: lineNum,
          ruleId: 'APEX-TRIG-001',
          severity: 'warning',
          message: 'Direct DML inside trigger body.',
          suggestion: 'Delegate DML operations to a handler or service class.'
        });
      }
    }

    // Update brace depth and pop loop/test scopes
    braceDepth = Math.max(0, braceDepth + openBraces - closeBraces);

    while (loopDepthStack.length > 0 && braceDepth < loopDepthStack[loopDepthStack.length - 1]) {
      loopDepthStack.pop();
    }

    if (currentTestMethod && braceDepth < currentTestMethod.depth) {
      if (!currentTestMethod.hasAssert) {
        diagnostics.push({
          id: `${file.id}-no-assert-${currentTestMethod.startLine}`,
          fileId: file.id,
          line: currentTestMethod.startLine,
          ruleId: 'APEX-TEST-002',
          severity: 'warning',
          message: `Test method "${currentTestMethod.name}" does not contain any Assert or System.assert statements.`,
          suggestion: 'Add Assert.areEqual(...) or Assert.isTrue(...) checks to verify expected behavior.'
        });
      }
      currentTestMethod = null;
    }
  }

  return diagnostics;
}

export function extractApexSymbols(file: ApexFile): ApexSymbol[] {
  return symbolsCache.getOrCompute(file, computeApexSymbols);
}

function computeApexSymbols(file: ApexFile): ApexSymbol[] {
  const symbols: ApexSymbol[] = [];
  const lines = file.code.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNum = i + 1;

    const triggerMatch = line.match(TRIGGER_DECL_PATTERN);
    if (triggerMatch) {
      symbols.push({
        name: triggerMatch[1],
        kind: 'trigger',
        line: lineNum,
        signature: `trigger ${triggerMatch[1]} on ${triggerMatch[2]} (${triggerMatch[3].trim()})`
      });
      continue;
    }

    const classMatch = line.match(CLASS_DECL_PATTERN);
    if (classMatch) {
      symbols.push({
        name: classMatch[3],
        kind: 'class',
        line: lineNum,
        signature: `${classMatch[1]} class ${classMatch[3]}`
      });
      continue;
    }

    const methodMatch = line.match(METHOD_DECL_PATTERN);
    if (methodMatch) {
      const returnType = methodMatch[3].trim();
      const methodName = methodMatch[4];
      const params = methodMatch[5].trim();
      // Skip control-flow keywords misread as methods
      if (['if', 'for', 'while', 'switch', 'catch', 'else'].includes(methodName.toLowerCase())) {
        continue;
      }
      const prevContext = lines.slice(Math.max(0, i - 2), i + 1).join('\n');
      const isTest = /@isTest\b|\btestMethod\b/i.test(prevContext);
      symbols.push({
        name: methodName,
        kind: 'method',
        line: lineNum,
        signature: `${returnType} ${methodName}(${params})`,
        isTest
      });
    }
  }

  return symbols;
}

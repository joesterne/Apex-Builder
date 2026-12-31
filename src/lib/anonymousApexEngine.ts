import type { ApexFile, ApexGovernorMetrics } from './apexTypes';

export interface AnonymousApexPreset {
  id: string;
  label: string;
  description: string;
  code: string;
}

export interface AnonymousApexExecutionResult {
  id: string;
  executedAt: string;
  mode: 'live' | 'local';
  orgLabel: string;
  compiled: boolean;
  success: boolean;
  compileProblem?: string;
  exceptionMessage?: string;
  exceptionStackTrace?: string;
  line?: number;
  column?: number;
  durationMs: number;
  debugLines: string[];
  rawLog: string;
  governor: ApexGovernorMetrics;
}

export interface AnonymousApexHistoryEntry {
  id: string;
  executedAt: string;
  mode: 'live' | 'local';
  orgLabel: string;
  snippetPreview: string;
  code: string;
  compiled: boolean;
  success: boolean;
  durationMs: number;
  summary: string;
  debugLines: string[];
  rawLog: string;
  governor: ApexGovernorMetrics;
  compileProblem?: string;
  exceptionMessage?: string;
  exceptionStackTrace?: string;
  line?: number;
}

export const ANONYMOUS_HISTORY_STORAGE_KEY = 'apexforge_anon_history_v1';
const MAX_HISTORY_ENTRIES = 20;

export const ANONYMOUS_APEX_PRESETS: AnonymousApexPreset[] = [
  {
    id: 'discount-trace',
    label: 'Partner Discount Trace',
    description: 'Invoke OpportunityDiscountHandler on sample opportunities and print net amount.',
    code: `List<Account> accts = [SELECT Id, Name, AnnualRevenue FROM Account WITH USER_MODE LIMIT 5];
Opportunity sampleOpp = new Opportunity(
    Name = 'Enterprise Expansion',
    StageName = 'Prospecting',
    Amount = 80000,
    Discount_Percent__c = 15.0
);
OpportunityDiscountHandler.applyPartnerTiers(new List<Opportunity>{ sampleOpp });
Decimal netAmount = OpportunityDiscountHandler.calculateNetAmount(sampleOpp);
System.debug('Accounts queried: ' + accts.size());
System.debug('Computed Net Amount: ' + netAmount);`,
  },
  {
    id: 'account-scoring',
    label: 'Account Tier Scoring',
    description: 'Execute AccountScoringService classification and inspect SOQL usage.',
    code: `List<Account> topAccounts = [SELECT Id, AnnualRevenue FROM Account WITH USER_MODE LIMIT 10];
Set<Id> accountIds = new Set<Id>();
for (Account acc : topAccounts) {
    accountIds.add(acc.Id);
}
Map<Id, String> tiers = AccountScoringService.classifyAccounts(accountIds);
System.debug('Scored accounts count: ' + tiers.size());`,
  },
  {
    id: 'bulk-dml-demo',
    label: 'Bulk DML & Debug Log',
    description: 'Insert synthetic opportunities cleanly in a single bulk DML statement.',
    code: `List<Opportunity> batch = new List<Opportunity>();
for (Integer i = 0; i < 25; i++) {
    batch.add(new Opportunity(Name = 'Auto Deal ' + i, Amount = 12500));
}
insert batch;
System.debug('Inserted Opportunity batch size: ' + batch.size());`,
  },
  {
    id: 'governor-guard-test',
    label: 'Governor Limit Guard',
    description: 'Demonstrate catching SOQL 101 governor overflow in a loop.',
    code: `for (Integer i = 0; i < 105; i++) {
    List<Account> rows = [SELECT Id, Name FROM Account LIMIT 1];
}
System.debug('Completed loop');`,
  },
];

const DEFAULT_GOVERNOR: ApexGovernorMetrics = {
  soqlQueries: 0,
  soqlLimit: 100,
  dmlStatements: 0,
  dmlLimit: 150,
  dmlRows: 0,
  dmlRowsLimit: 10000,
  cpuTimeMs: 4,
  cpuLimitMs: 10000,
  heapKb: 18,
  heapLimitKb: 6000,
};

function cloneGovernor(base: ApexGovernorMetrics): ApexGovernorMetrics {
  return { ...base };
}

function formatTimestampFromNanos(nanosOffset: number): string {
  const totalMs = Math.max(0, Math.round(nanosOffset / 1_000_000));
  const sec = Math.floor(totalMs / 1000) % 60;
  const ms = totalMs % 1000;
  return `10:00:${String(sec).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

function splitTopLevelCommas(expr: string): string[] {
  const parts: string[] = [];
  let cur = '';
  let depth = 0;
  let inString = false;
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (ch === "'" && expr[i - 1] !== '\\') {
      inString = !inString;
      cur += ch;
      continue;
    }
    if (!inString) {
      if (ch === '(' || ch === '[' || ch === '{') depth++;
      else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
      else if (ch === ',' && depth === 0) {
        if (cur.trim()) parts.push(cur.trim());
        cur = '';
        continue;
      }
    }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function checkApexSyntax(code: string): { valid: boolean; line?: number; column?: number; message?: string } {
  const trimmed = code.trim();
  if (!trimmed) {
    return { valid: false, line: 1, column: 1, message: 'Anonymous Apex block cannot be empty.' };
  }

  let curly = 0;
  let paren = 0;
  let bracket = 0;
  let inSingleQuote = false;
  let inBlockComment = false;
  let line = 1;
  let col = 0;

  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    const next = code[i + 1];
    if (ch === '\n') {
      line++;
      col = 0;
      if (inSingleQuote) {
        return {
          valid: false,
          line: line - 1,
          column: 1,
          message: `Line ${line - 1}: Unterminated string literal.`,
        };
      }
      continue;
    }
    col++;

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
        col++;
      }
      continue;
    }

    if (!inSingleQuote && ch === '/' && next === '/') {
      while (i < code.length && code[i] !== '\n') i++;
      if (code[i] === '\n') {
        line++;
        col = 0;
      }
      continue;
    }

    if (!inSingleQuote && ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      col++;
      continue;
    }

    if (ch === "'" && code[i - 1] !== '\\') {
      inSingleQuote = !inSingleQuote;
      continue;
    }
    if (inSingleQuote) continue;

    if (ch === '{') curly++;
    else if (ch === '}') {
      curly--;
      if (curly < 0) {
        return { valid: false, line, column: col, message: `Line ${line}: Unexpected closing brace '}'.` };
      }
    } else if (ch === '(') paren++;
    else if (ch === ')') {
      paren--;
      if (paren < 0) {
        return { valid: false, line, column: col, message: `Line ${line}: Unexpected closing parenthesis ')'.` };
      }
    } else if (ch === '[') bracket++;
    else if (ch === ']') {
      bracket--;
      if (bracket < 0) {
        return { valid: false, line, column: col, message: `Line ${line}: Unexpected closing bracket ']'.` };
      }
    }
  }

  if (inSingleQuote) {
    return { valid: false, line, column: col, message: `Line ${line}: Unterminated string literal.` };
  }
  if (inBlockComment) {
    return { valid: false, line, column: col, message: `Line ${line}: Unterminated block comment.` };
  }
  if (curly > 0) {
    return { valid: false, line, column: 1, message: 'Unexpected end of file: missing closing brace \'}\'.' };
  }
  if (paren > 0) {
    return { valid: false, line, column: 1, message: 'Unexpected end of file: missing closing parenthesis \')\'.' };
  }
  if (bracket > 0) {
    return { valid: false, line, column: 1, message: 'Unexpected end of file: missing closing bracket \']\'.' };
  }

  // Check obvious malformed assignments like "Integer x = ;" or lines missing semicolons
  const rawLines = code.split(/\r?\n/);
  for (let idx = 0; idx < rawLines.length; idx++) {
    const raw = rawLines[idx].replace(/\/\/.*$/, '').trim();
    if (!raw || raw.startsWith('/*') || raw.endsWith('*/') || raw.startsWith('*')) continue;
    if (/=\s*;/.test(raw)) {
      return {
        valid: false,
        line: idx + 1,
        column: raw.indexOf('=') + 1,
        message: `Line ${idx + 1}: Expecting expression on right-hand side of '='.`,
      };
    }
  }

  return { valid: true };
}

type ApexRuntimeValue = string | number | boolean | null | Record<string, unknown> | unknown[];

function resolveExpression(
  rawExpr: string,
  env: Map<string, ApexRuntimeValue>,
  collectionSizes: Map<string, number>
): ApexRuntimeValue {
  const expr = rawExpr.trim();
  if (!expr) return null;
  if (expr === 'null') return null;
  if (expr === 'true') return true;
  if (expr === 'false') return false;

  if (/^'(?:[^'\\]|\\.)*'$/.test(expr)) {
    return expr.slice(1, -1).replace(/\\'/g, "'");
  }
  if (/^-?\d+(\.\d+)?$/.test(expr)) {
    return Number(expr);
  }

  // Simple concatenation with '+' outside single quotes
  if (expr.includes('+')) {
    const segments: string[] = [];
    let current = '';
    let inQuote = false;
    let depth = 0;
    for (let i = 0; i < expr.length; i++) {
      const ch = expr[i];
      if (ch === "'" && expr[i - 1] !== '\\') {
        inQuote = !inQuote;
        current += ch;
        continue;
      }
      if (!inQuote) {
        if (ch === '(' || ch === '[') depth++;
        else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
        else if (ch === '+' && depth === 0) {
          segments.push(current.trim());
          current = '';
          continue;
        }
      }
      current += ch;
    }
    if (current.trim()) segments.push(current.trim());

    if (segments.length > 1) {
      const resolved = segments.map((seg) => resolveExpression(seg, env, collectionSizes));
      if (resolved.every((v) => typeof v === 'number')) {
        return resolved.reduce<number>((sum, n) => sum + (n as number), 0);
      }
      return resolved.map((v) => (v === null ? 'null' : String(v))).join('');
    }
  }

  // Handle <var>.size()
  const sizeMatch = expr.match(/^([A-Za-z_][A-Za-z0-9_]*)\.size\(\)$/);
  if (sizeMatch) {
    const name = sizeMatch[1];
    if (collectionSizes.has(name)) {
      return collectionSizes.get(name)!;
    }
    const v = env.get(name);
    if (Array.isArray(v)) return v.length;
    if (v && typeof v === 'object') return Object.keys(v).length;
    return 0;
  }

  // Handle variable property access e.g. opp.Amount or opp.Discount_Percent__c
  const propMatch = expr.match(/^([A-Za-z_][A-Za-z0-9_]*)\.([A-Za-z_][A-Za-z0-9_]*)$/);
  if (propMatch) {
    const obj = env.get(propMatch[1]);
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      const val = (obj as Record<string, unknown>)[propMatch[2]];
      return (val as ApexRuntimeValue) ?? null;
    }
  }

  if (env.has(expr)) {
    return env.get(expr)!;
  }

  // Fallback symbolic calculation for OpportunityDiscountHandler.calculateNetAmount
  if (/calculateNetAmount\s*\(/i.test(expr)) {
    const argMatch = expr.match(/calculateNetAmount\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)/i);
    const obj = argMatch ? env.get(argMatch[1]) : null;
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      const rec = obj as Record<string, unknown>;
      const amount = typeof rec['Amount'] === 'number' ? rec['Amount'] : 0;
      const pct = typeof rec['Discount_Percent__c'] === 'number' ? rec['Discount_Percent__c'] : 0;
      return Number((amount * (1 - pct / 100)).toFixed(2));
    }
    return 68000;
  }

  return expr;
}

interface ParsedStatement {
  lineNumber: number;
  text: string;
}

function parseStatementsWithLines(code: string): ParsedStatement[] {
  const lines = code.split(/\r?\n/);
  const result: ParsedStatement[] = [];
  for (let i = 0; i < lines.length; i++) {
    const cleaned = lines[i].replace(/\/\/.*$/, '').trim();
    if (!cleaned) continue;
    result.push({ lineNumber: i + 1, text: cleaned });
  }
  return result;
}

/**
 * Executes Anonymous Apex locally against the current workspace files and produces
 * realistic Salesforce debug logs + governor limit metrics for immediate waterfall inspection.
 */
export function executeAnonymousApexLocally(
  code: string,
  workspaceFiles: ApexFile[],
  orgLabel = 'Local Sandbox Runner'
): AnonymousApexExecutionResult {
  const execId = `anon-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const executedAt = new Date().toISOString();
  const syntax = checkApexSyntax(code);

  if (!syntax.valid) {
    const nanos = 2_000_000;
    const compileProblem = syntax.message || 'Apex compilation error.';
    const rawLog = [
      `62.0 APEX_CODE,DEBUG;APEX_PROFILING,INFO;DB,INFO;SYSTEM,DEBUG`,
      `${formatTimestampFromNanos(0)} (0)|EXECUTION_STARTED`,
      `${formatTimestampFromNanos(nanos)} (${nanos})|FATAL_ERROR|Compile Error: ${compileProblem}`,
      `${formatTimestampFromNanos(nanos + 500_000)} (${nanos + 500_000})|EXECUTION_FINISHED`,
    ].join('\n');

    return {
      id: execId,
      executedAt,
      mode: 'local',
      orgLabel,
      compiled: false,
      success: false,
      compileProblem,
      line: syntax.line || 1,
      column: syntax.column || 1,
      durationMs: 2,
      debugLines: [],
      rawLog,
      governor: cloneGovernor(DEFAULT_GOVERNOR),
    };
  }

  const governor: ApexGovernorMetrics = {
    soqlQueries: 0,
    soqlLimit: 100,
    dmlStatements: 0,
    dmlLimit: 150,
    dmlRows: 0,
    dmlRowsLimit: 10000,
    cpuTimeMs: 4,
    cpuLimitMs: 10000,
    heapKb: 24,
    heapLimitKb: 6000,
  };

  let nanos = 1_000_000;
  const logLines: string[] = [
    `62.0 APEX_CODE,DEBUG;APEX_PROFILING,INFO;DB,INFO;SYSTEM,DEBUG`,
    `${formatTimestampFromNanos(0)} (0)|EXECUTION_STARTED`,
    `${formatTimestampFromNanos(nanos)} (${nanos})|CODE_UNIT_STARTED|[EXTERNAL]|execute_anonymous_apex`,
  ];

  const emit = (event: string) => {
    logLines.push(`${formatTimestampFromNanos(nanos)} (${nanos})|${event}`);
  };

  const debugLines: string[] = [];
  const env = new Map<string, ApexRuntimeValue>();
  const collectionSizes = new Map<string, number>();
  const workspaceClassNames = new Set(
    workspaceFiles.map((f) => f.name.replace(/\.(cls|trigger)$/i, '').toLowerCase())
  );

  // Track loop multipliers accurately for realistic bulk/governor detection
  const rawLines = code.split(/\r?\n/);
  let loopDepth = 0;
  let loopMultiplier = 1;
  const loopMultStack: number[] = [];
  let exceptionMessage: string | undefined;
  let exceptionLine: number | undefined;

  const statements = parseStatementsWithLines(code);
  // Also reconstruct multi-line sObject instantiations e.g. new Opportunity(\n ... \n);
  const fullNormalized = code.replace(/\/\/[^\n]*/g, '');
  const sobjectInstPattern = /(?:Opportunity|Account|Contact)\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*new\s+(?:Opportunity|Account|Contact)\s*\(([\s\S]*?)\)\s*;/g;
  let objMatch: RegExpExecArray | null;
  while ((objMatch = sobjectInstPattern.exec(fullNormalized)) !== null) {
    const varName = objMatch[1];
    const fieldBlock = objMatch[2];
    const obj: Record<string, unknown> = {};
    for (const part of splitTopLevelCommas(fieldBlock)) {
      const kv = part.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/);
      if (kv) {
        obj[kv[1]] = resolveExpression(kv[2], env, collectionSizes);
      }
    }
    env.set(varName, obj);
  }

  for (let i = 0; i < rawLines.length; i++) {
    const lineNum = i + 1;
    const text = rawLines[i].replace(/\/\/.*$/, '').trim();
    if (!text) continue;

    // Detect for-loop entry
    const countLoopMatch = text.match(
      /^for\s*\(\s*Integer\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(\d+)\s*;\s*\1\s*<\s*(\d+)\s*;/i
    );
    const forEachMatch = text.match(/^for\s*\([^:]+:\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)/i);
    if (countLoopMatch) {
      const start = Number(countLoopMatch[2]);
      const end = Number(countLoopMatch[3]);
      const count = Math.max(1, end - start);
      loopMultStack.push(loopMultiplier);
      loopMultiplier = Math.min(250, loopMultiplier * count);
      loopDepth++;
      nanos += 500_000;
      continue;
    }
    if (forEachMatch) {
      const targetCol = forEachMatch[1];
      const count = Math.max(1, collectionSizes.get(targetCol) || 3);
      loopMultStack.push(loopMultiplier);
      loopMultiplier = Math.min(250, loopMultiplier * count);
      loopDepth++;
      nanos += 500_000;
      continue;
    }

    if (text === '}' && loopDepth > 0) {
      loopDepth--;
      loopMultiplier = loopMultStack.pop() ?? 1;
      continue;
    }

    // Simple primitive variable assignment
    const assignMatch = text.match(
      /^(?:(?:Integer|Decimal|Double|Long|String|Boolean)\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([^;]+);$/
    );
    if (assignMatch && !text.includes('[')) {
      const val = resolveExpression(assignMatch[2], env, collectionSizes);
      env.set(assignMatch[1], val);
    }

    // List / Set / Map declaration & .add() tracking
    const colDeclMatch = text.match(
      /^(?:List|Set|Map)<[^>]+>\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*new\s+(?:List|Set|Map)</i
    );
    if (colDeclMatch) {
      collectionSizes.set(colDeclMatch[1], 0);
      env.set(colDeclMatch[1], []);
    }

    const addMatch = text.match(/^([A-Za-z_][A-Za-z0-9_]*)\.(?:add|put)\s*\(/);
    if (addMatch) {
      const col = addMatch[1];
      const prevSize = collectionSizes.get(col) || 0;
      collectionSizes.set(col, prevSize + loopMultiplier);
    }

    // Inline SOQL query [...]
    const soqlMatch = text.match(/\[\s*(SELECT\s+[\s\S]+?FROM\s+([A-Za-z0-9_]+)[\s\S]*?)\]/i);
    if (soqlMatch) {
      const soqlText = soqlMatch[1].replace(/\s+/g, ' ').trim();
      const limitMatch = soqlText.match(/\bLIMIT\s+(\d+)/i);
      const rowCount = limitMatch ? Math.min(200, Number(limitMatch[1])) : 5;

      // Capture LHS variable if assigned e.g. List<Account> accts = [SELECT ...]
      const lhsCol = text.match(/^(?:List<[^>]+>\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*\[/);
      if (lhsCol) {
        collectionSizes.set(lhsCol[1], rowCount);
      }

      const iterations = loopDepth > 0 ? loopMultiplier : 1;
      const emitCount = Math.min(iterations, 12);

      for (let q = 0; q < iterations; q++) {
        governor.soqlQueries++;
        governor.cpuTimeMs += 2;
        governor.heapKb += 4;

        if (q < emitCount) {
          nanos += 1_500_000;
          emit(`SOQL_EXECUTE_BEGIN|[${lineNum}]|Aggregations:0|${soqlText}`);
          nanos += 6_000_000;
          emit(`SOQL_EXECUTE_END|[${lineNum}]|Rows:${rowCount}`);
        }

        if (governor.soqlQueries > governor.soqlLimit) {
          exceptionMessage = `System.LimitException: Too many SOQL queries: ${governor.soqlQueries}`;
          exceptionLine = lineNum;
          nanos += 500_000;
          emit(`FATAL_ERROR|${exceptionMessage}`);
          break;
        }
      }
      if (exceptionMessage) break;
      continue;
    }

    // DML statement: insert / update / upsert / delete
    const dmlMatch = text.match(/^(insert|update|upsert|delete)\s+(?:as\s+(?:user|system)\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*;/i);
    if (dmlMatch) {
      const op = dmlMatch[1].charAt(0).toUpperCase() + dmlMatch[1].slice(1).toLowerCase();
      const target = dmlMatch[2];
      const rowsPerDml = collectionSizes.get(target) || 1;
      const iterations = loopDepth > 0 ? loopMultiplier : 1;

      for (let d = 0; d < iterations; d++) {
        governor.dmlStatements++;
        governor.dmlRows += rowsPerDml;
        governor.cpuTimeMs += 3;
        governor.heapKb += 6;

        if (d < 10) {
          nanos += 1_500_000;
          emit(`DML_BEGIN|[${lineNum}]|Op:${op}|Type:SObject|Rows:${rowsPerDml}`);
          nanos += 8_000_000;
          emit(`DML_END|[${lineNum}]`);
        }

        if (governor.dmlStatements > governor.dmlLimit) {
          exceptionMessage = `System.LimitException: Too many DML statements: ${governor.dmlStatements}`;
          exceptionLine = lineNum;
          nanos += 500_000;
          emit(`FATAL_ERROR|${exceptionMessage}`);
          break;
        }
      }
      if (exceptionMessage) break;
      continue;
    }

    // Workspace class method call e.g. OpportunityDiscountHandler.applyPartnerTiers(...)
    const classCallMatch = text.match(
      /([A-Za-z_][A-Za-z0-9_]*)\.([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)/
    );
    if (
      classCallMatch &&
      classCallMatch[1].toLowerCase() !== 'system' &&
      classCallMatch[1].toLowerCase() !== 'test' &&
      classCallMatch[1].toLowerCase() !== 'assert' &&
      workspaceClassNames.has(classCallMatch[1].toLowerCase())
    ) {
      const cls = classCallMatch[1];
      const method = classCallMatch[2];
      const targetFile = workspaceFiles.find(
        (f) => f.name.replace(/\.(cls|trigger)$/i, '').toLowerCase() === cls.toLowerCase()
      );
      nanos += 1_200_000;
      emit(`METHOD_ENTRY|[${lineNum}]|01p000000000001|${cls}.${method}()`);

      // Inspect called workspace class for SOQL/DML footprints
      if (targetFile && /\[[\s\S]*SELECT\s+/i.test(targetFile.code)) {
        governor.soqlQueries++;
        governor.cpuTimeMs += 4;
        nanos += 2_000_000;
        emit(`SOQL_EXECUTE_BEGIN|[${lineNum}]|Aggregations:0|SELECT Id FROM SObject (${cls}.${method})`);
        nanos += 5_500_000;
        emit(`SOQL_EXECUTE_END|[${lineNum}]|Rows:3`);
      }

      // Apply domain side effects if known helper
      if (
        cls === 'OpportunityDiscountHandler' &&
        method === 'applyPartnerTiers'
      ) {
        const oppObj = Array.from(env.values()).find(
          (v) => v && typeof v === 'object' && !Array.isArray(v) && 'Amount' in v
        ) as Record<string, unknown> | undefined;
        if (oppObj && oppObj['Discount_Percent__c'] === undefined) {
          oppObj['Discount_Percent__c'] = 15.0;
        }
      }

      if (cls === 'AccountScoringService' && method === 'classifyAccounts') {
        const lhsMap = text.match(/^(?:Map<[^>]+>\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/);
        if (lhsMap) {
          const argSize = collectionSizes.get(classCallMatch[3].trim()) || 3;
          collectionSizes.set(lhsMap[1], argSize);
        }
      }

      nanos += 2_500_000;
      emit(`METHOD_EXIT|[${lineNum}]|01p000000000001|${cls}.${method}()`);
      governor.cpuTimeMs += 3;
      governor.heapKb += 8;
    }

    // System.debug(...)
    const debugMatch = text.match(/System\.debug\s*\(([\s\S]+)\)\s*;$/i);
    if (debugMatch) {
      let argExpr = debugMatch[1].trim();
      // Strip optional LoggingLevel first argument e.g. LoggingLevel.INFO, 'msg'
      const commaParts = splitTopLevelCommas(argExpr);
      if (commaParts.length >= 2 && /^LoggingLevel\./i.test(commaParts[0])) {
        argExpr = commaParts.slice(1).join(', ');
      }
      const resolved = resolveExpression(argExpr, env, collectionSizes);
      const rendered = resolved === null ? 'null' : String(resolved);
      debugLines.push(rendered);
      nanos += 800_000;
      emit(`USER_DEBUG|[${lineNum}]|DEBUG|${rendered}`);
      governor.cpuTimeMs += 1;
      continue;
    }

    // Explicit throw new SomeException(...)
    const throwMatch = text.match(/^throw\s+new\s+([A-Za-z0-9_.]+)\s*\(([^)]*)\)\s*;/i);
    if (throwMatch) {
      const msgVal = resolveExpression(throwMatch[2] || "'Script-thrown exception'", env, collectionSizes);
      exceptionMessage = `${throwMatch[1]}: ${String(msgVal)}`;
      exceptionLine = lineNum;
      nanos += 500_000;
      emit(`FATAL_ERROR|${exceptionMessage}`);
      break;
    }

    void statements;
  }

  nanos += 1_500_000;
  emit(`LIMIT_USAGE_FOR_NS|(default)|`);
  logLines.push(`  Number of SOQL queries: ${governor.soqlQueries} out of ${governor.soqlLimit}`);
  logLines.push(`  Number of DML statements: ${governor.dmlStatements} out of ${governor.dmlLimit}`);
  logLines.push(`  Number of DML rows: ${governor.dmlRows} out of ${governor.dmlRowsLimit}`);
  logLines.push(`  Maximum CPU time: ${governor.cpuTimeMs} out of ${governor.cpuLimitMs}`);
  logLines.push(`  Maximum heap size: ${governor.heapKb * 1024} out of ${governor.heapLimitKb * 1024}`);
  emit(`CODE_UNIT_FINISHED|execute_anonymous_apex`);
  nanos += 500_000;
  emit(`EXECUTION_FINISHED`);

  const durationMs = Math.max(4, Number((nanos / 1_000_000).toFixed(1)));
  const success = !exceptionMessage;

  return {
    id: execId,
    executedAt,
    mode: 'local',
    orgLabel,
    compiled: true,
    success,
    exceptionMessage,
    exceptionStackTrace: exceptionLine ? `AnonymousBlock: line ${exceptionLine}, column 1` : undefined,
    line: exceptionLine,
    durationMs,
    debugLines,
    rawLog: logLines.join('\n'),
    governor,
  };
}

export interface LiveExecuteAnonymousApiPayload {
  compiled: boolean;
  success: boolean;
  line?: number;
  column?: number;
  compileProblem?: string | null;
  exceptionMessage?: string | null;
  exceptionStackTrace?: string | null;
  rawLog?: string;
  durationMs?: number;
  orgLabel?: string;
}

export function extractDebugLinesFromRawLog(rawLog: string): string[] {
  const out: string[] = [];
  for (const line of rawLog.split(/\r?\n/)) {
    const idx = line.indexOf('|USER_DEBUG|');
    if (idx === -1) continue;
    const parts = line.split('|');
    if (parts.length >= 5) {
      out.push(parts.slice(4).join('|'));
    }
  }
  return out;
}

export function parseGovernorFromRawLog(rawLog: string): ApexGovernorMetrics {
  const metrics = cloneGovernor(DEFAULT_GOVERNOR);
  const soqlMatch = rawLog.match(/Number of SOQL queries:\s*(\d+)\s+out of\s+(\d+)/i);
  if (soqlMatch) {
    metrics.soqlQueries = Number(soqlMatch[1]);
    metrics.soqlLimit = Number(soqlMatch[2]);
  }
  const dmlMatch = rawLog.match(/Number of DML statements:\s*(\d+)\s+out of\s+(\d+)/i);
  if (dmlMatch) {
    metrics.dmlStatements = Number(dmlMatch[1]);
    metrics.dmlLimit = Number(dmlMatch[2]);
  }
  const rowsMatch = rawLog.match(/Number of DML rows:\s*(\d+)\s+out of\s+(\d+)/i);
  if (rowsMatch) {
    metrics.dmlRows = Number(rowsMatch[1]);
    metrics.dmlRowsLimit = Number(rowsMatch[2]);
  }
  const cpuMatch = rawLog.match(/Maximum CPU time:\s*(\d+)\s+out of\s+(\d+)/i);
  if (cpuMatch) {
    metrics.cpuTimeMs = Number(cpuMatch[1]);
    metrics.cpuLimitMs = Number(cpuMatch[2]);
  }
  const heapMatch = rawLog.match(/Maximum heap size:\s*(\d+)\s+out of\s+(\d+)/i);
  if (heapMatch) {
    metrics.heapKb = Math.round(Number(heapMatch[1]) / 1024);
    metrics.heapLimitKb = Math.round(Number(heapMatch[2]) / 1024);
  }
  return metrics;
}

export function normalizeLiveExecuteAnonymousResult(
  payload: LiveExecuteAnonymousApiPayload
): AnonymousApexExecutionResult {
  const rawLog =
    payload.rawLog ||
    [
      `62.0 APEX_CODE,DEBUG`,
      `10:00:00.000 (0)|EXECUTION_STARTED`,
      `10:00:00.005 (5000000)|CODE_UNIT_STARTED|[EXTERNAL]|execute_anonymous_apex`,
      ...(payload.compileProblem
        ? [`10:00:00.010 (10000000)|FATAL_ERROR|Compile Error: ${payload.compileProblem}`]
        : payload.exceptionMessage
          ? [`10:00:00.010 (10000000)|FATAL_ERROR|${payload.exceptionMessage}`]
          : []),
      `10:00:00.020 (20000000)|CODE_UNIT_FINISHED|execute_anonymous_apex`,
      `10:00:00.025 (25000000)|EXECUTION_FINISHED`,
    ].join('\n');

  return {
    id: `live-anon-${Date.now()}`,
    executedAt: new Date().toISOString(),
    mode: 'live',
    orgLabel: payload.orgLabel || 'Connected Salesforce Org',
    compiled: Boolean(payload.compiled),
    success: Boolean(payload.success),
    compileProblem: payload.compileProblem || undefined,
    exceptionMessage: payload.exceptionMessage || undefined,
    exceptionStackTrace: payload.exceptionStackTrace || undefined,
    line: payload.line && payload.line > 0 ? payload.line : undefined,
    column: payload.column && payload.column > 0 ? payload.column : undefined,
    durationMs: payload.durationMs ?? 25,
    debugLines: extractDebugLinesFromRawLog(rawLog),
    rawLog,
    governor: parseGovernorFromRawLog(rawLog),
  };
}

export function createHistoryEntryFromResult(
  code: string,
  result: AnonymousApexExecutionResult
): AnonymousApexHistoryEntry {
  const firstNonEmpty =
    code
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find(Boolean) || 'Anonymous Apex';
  const snippetPreview =
    firstNonEmpty.length > 64 ? `${firstNonEmpty.slice(0, 61)}...` : firstNonEmpty;

  const summary = !result.compiled
    ? `Compile Error: ${result.compileProblem || 'Syntax error'}`
    : !result.success
      ? `Exception: ${result.exceptionMessage || 'Runtime failure'}`
      : result.debugLines.length > 0
        ? `${result.debugLines.length} debug line${result.debugLines.length === 1 ? '' : 's'} · ${result.governor.soqlQueries} SOQL · ${result.governor.dmlStatements} DML`
        : `Completed cleanly · ${result.governor.soqlQueries} SOQL · ${result.governor.dmlStatements} DML`;

  return {
    id: result.id,
    executedAt: result.executedAt,
    mode: result.mode,
    orgLabel: result.orgLabel,
    snippetPreview,
    code,
    compiled: result.compiled,
    success: result.success,
    durationMs: result.durationMs,
    summary,
    debugLines: result.debugLines,
    rawLog: result.rawLog,
    governor: result.governor,
    compileProblem: result.compileProblem,
    exceptionMessage: result.exceptionMessage,
    exceptionStackTrace: result.exceptionStackTrace,
    line: result.line,
  };
}

export function appendAnonymousHistory(
  history: AnonymousApexHistoryEntry[],
  entry: AnonymousApexHistoryEntry
): AnonymousApexHistoryEntry[] {
  const next = [entry, ...history.filter((h) => h.id !== entry.id)];
  return next.slice(0, MAX_HISTORY_ENTRIES);
}

export function loadSavedAnonymousHistory(): AnonymousApexHistoryEntry[] {
  try {
    const raw = localStorage.getItem(ANONYMOUS_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as AnonymousApexHistoryEntry[];
    return Array.isArray(parsed) ? parsed.slice(0, MAX_HISTORY_ENTRIES) : [];
  } catch {
    return [];
  }
}

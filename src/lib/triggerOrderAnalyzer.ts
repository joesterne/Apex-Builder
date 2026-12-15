import type { ApexFile } from './apexTypes';

export type TriggerContextKey =
  | 'before insert'
  | 'after insert'
  | 'before update'
  | 'after update'
  | 'before delete'
  | 'after delete'
  | 'after undelete';

export const ORDERED_TRIGGER_CONTEXTS: TriggerContextKey[] = [
  'before insert',
  'after insert',
  'before update',
  'after update',
  'before delete',
  'after delete',
];

export type TriggerDmlOp = 'insert' | 'update' | 'upsert' | 'delete' | 'undelete';

export interface TriggerHandlerCallRef {
  className: string;
  methodName: string;
  line: number;
  contexts: TriggerContextKey[];
}

export interface ParsedTriggerInfo {
  fileId: string;
  fileName: string;
  triggerName: string;
  sobject: string;
  line: number;
  declaredContexts: TriggerContextKey[];
  handlerCalls: TriggerHandlerCallRef[];
  inlineDml: Array<{
    operation: TriggerDmlOp;
    targetSObject: string;
    line: number;
    contexts: TriggerContextKey[];
  }>;
  hasRecursionGuard: boolean;
  guardEvidence?: string;
}

export interface ClassMethodCallRef {
  className: string;
  methodName: string;
  line: number;
}

export interface ClassDmlMutation {
  operation: TriggerDmlOp;
  targetSObject: string;
  line: number;
}

export interface ParsedClassMethod {
  id: string;
  fileId: string;
  fileName: string;
  className: string;
  methodName: string;
  line: number;
  calls: ClassMethodCallRef[];
  dmlMutations: ClassDmlMutation[];
  soqlCount: number;
  hasRecursionGuard: boolean;
  guardEvidence?: string;
}

export interface DiagramNode {
  id: string;
  kind: 'context' | 'trigger' | 'handler' | 'dml';
  label: string;
  sublabel: string;
  sobject?: string;
  context?: TriggerContextKey;
  fileId?: string;
  line?: number;
  hasRecursionGuard?: boolean;
  guardEvidence?: string;
  isRecursiveTarget?: boolean;
  soqlCount?: number;
  dmlOp?: TriggerDmlOp;
  column: 0 | 1 | 2 | 3;
  orderIndex: number;
}

export interface DiagramEdge {
  id: string;
  fromId: string;
  toId: string;
  kind: 'context-to-trigger' | 'trigger-to-handler' | 'handler-to-handler' | 'handler-to-dml' | 'recursive-loop';
  label: string;
  contexts: TriggerContextKey[];
  isRecursive: boolean;
  hasGuard?: boolean;
  line?: number;
}

export interface RecursiveChain {
  id: string;
  severity: 'unguarded' | 'guarded';
  kind: 'self-recursion' | 'cross-object-cycle';
  originTriggerId: string;
  originTriggerName: string;
  originSObject: string;
  targetTriggerId: string;
  targetTriggerName: string;
  targetSObject: string;
  dmlOperation: TriggerDmlOp;
  firedContext: TriggerContextKey;
  hasRecursionGuard: boolean;
  guardEvidence?: string;
  hopNodeIds: string[];
  hopEdgeIds: string[];
  stepLabels: string[];
  sourceFileId: string;
  sourceLine: number;
}

export interface TriggerExecutionGraph {
  triggers: ParsedTriggerInfo[];
  methods: ParsedClassMethod[];
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  recursiveChains: RecursiveChain[];
  sobjects: string[];
  activeContexts: TriggerContextKey[];
}

export interface SalesforceExecutionStage {
  step: number;
  title: string;
  phase: 'Before Save' | 'Database' | 'After Save' | 'Re-Entrant';
  description: string;
  appliesTo: Array<'insert' | 'update' | 'delete'>;
  workspaceHook?: 'before' | 'after' | 'recursion';
}

export const SALESFORCE_ORDER_OF_EXECUTION: SalesforceExecutionStage[] = [
  {
    step: 1,
    title: 'Load Original Record & Normalize Inputs',
    phase: 'Before Save',
    description: 'Loads original record from DB (updates) and initializes new field values.',
    appliesTo: ['insert', 'update', 'delete'],
  },
  {
    step: 2,
    title: 'Before-Save Record-Triggered Flows',
    phase: 'Before Save',
    description: 'Fast field updates run prior to Apex Before triggers.',
    appliesTo: ['insert', 'update'],
  },
  {
    step: 3,
    title: 'Apex Before Triggers',
    phase: 'Before Save',
    description: 'Executes all workspace before insert / before update / before delete Apex triggers.',
    appliesTo: ['insert', 'update', 'delete'],
    workspaceHook: 'before',
  },
  {
    step: 4,
    title: 'System & Custom Validation Rules',
    phase: 'Before Save',
    description: 'Verifies required fields, max lengths, and custom validation formulas.',
    appliesTo: ['insert', 'update'],
  },
  {
    step: 5,
    title: 'Duplicate Rules Evaluation',
    phase: 'Before Save',
    description: 'Runs matching rules before writing the record to database.',
    appliesTo: ['insert', 'update'],
  },
  {
    step: 6,
    title: 'Save Record to Database (No Commit)',
    phase: 'Database',
    description: 'Persists record temporarily and assigns record Id on insert.',
    appliesTo: ['insert', 'update', 'delete'],
  },
  {
    step: 7,
    title: 'Apex After Triggers',
    phase: 'After Save',
    description: 'Executes after insert / after update / after delete triggers. DML here triggers recursive re-entry.',
    appliesTo: ['insert', 'update', 'delete'],
    workspaceHook: 'after',
  },
  {
    step: 8,
    title: 'Assignment, Auto-Response & Workflow Rules',
    phase: 'After Save',
    description: 'Legacy field updates may fire one additional before/after trigger cycle.',
    appliesTo: ['insert', 'update'],
  },
  {
    step: 9,
    title: 'After-Save Flows & Roll-Up Summaries',
    phase: 'After Save',
    description: 'Executes record-triggered after flows and recalculates parent roll-up summaries.',
    appliesTo: ['insert', 'update', 'delete'],
    workspaceHook: 'recursion',
  },
  {
    step: 10,
    title: 'Commit Transaction & Post-Commit Logic',
    phase: 'Database',
    description: 'Commits all DML to database and queues Queueable / @future / Platform Events.',
    appliesTo: ['insert', 'update', 'delete'],
  },
];

const CONTEXT_LOOKUP: Record<string, TriggerContextKey> = {
  'before insert': 'before insert',
  'after insert': 'after insert',
  'before update': 'before update',
  'after update': 'after update',
  'before delete': 'before delete',
  'after delete': 'after delete',
  'after undelete': 'after undelete',
};

const GUARD_PATTERN =
  /\b(?:static\s+Set\s*<\s*Id\s*>|static\s+Boolean\s+(?:isExecuting|hasRun|alreadyRan|skipTrigger|recursionGuard|isFirstRun)|processedIds|visitedIds|executedIds|TriggerRecursion|RecursionGuard)\b/i;

const APEX_BUILTINS = new Set([
  'system',
  'trigger',
  'database',
  'test',
  'assert',
  'math',
  'date',
  'datetime',
  'string',
  'integer',
  'decimal',
  'double',
  'boolean',
  'id',
  'sobject',
  'schema',
  'limits',
  'userinfo',
  'json',
  'http',
  'callout',
  'list',
  'set',
  'map',
]);

function stripCommentsPreserveLines(code: string): string {
  let out = '';
  let i = 0;
  let inSingleQuote = false;
  let inBlockComment = false;
  let inLineComment = false;

  while (i < code.length) {
    const ch = code[i];
    const next = code[i + 1];

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        out += '  ';
        i += 2;
        continue;
      }
      out += ch === '\n' ? '\n' : ' ';
      i += 1;
      continue;
    }

    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
        out += '\n';
      } else {
        out += ' ';
      }
      i += 1;
      continue;
    }

    if (inSingleQuote) {
      out += ch === '\n' ? '\n' : ' ';
      if (ch === '\\' && i + 1 < code.length) {
        out += ' ';
        i += 2;
        continue;
      }
      if (ch === "'") {
        inSingleQuote = false;
      }
      i += 1;
      continue;
    }

    if (ch === '/' && next === '*') {
      inBlockComment = true;
      out += '  ';
      i += 2;
      continue;
    }

    if (ch === '/' && next === '/') {
      inLineComment = true;
      out += '  ';
      i += 2;
      continue;
    }

    if (ch === "'") {
      inSingleQuote = true;
      out += ' ';
      i += 1;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

function inferContextsFromCondition(condition: string, declaredContexts: TriggerContextKey[]): TriggerContextKey[] {
  const hasBefore = /\bTrigger\.isBefore\b/.test(condition);
  const hasAfter = /\bTrigger\.isAfter\b/.test(condition);
  const hasInsert = /\bTrigger\.isInsert\b/.test(condition);
  const hasUpdate = /\bTrigger\.isUpdate\b/.test(condition);
  const hasDelete = /\bTrigger\.isDelete\b/.test(condition);
  const hasUndelete = /\bTrigger\.isUndelete\b/.test(condition);

  const timings: Array<'before' | 'after'> =
    hasBefore && !hasAfter
      ? ['before']
      : hasAfter && !hasBefore
        ? ['after']
        : ['before', 'after'];

  const ops: Array<'insert' | 'update' | 'delete' | 'undelete'> = [];
  if (hasInsert) ops.push('insert');
  if (hasUpdate) ops.push('update');
  if (hasDelete) ops.push('delete');
  if (hasUndelete) ops.push('undelete');

  if (!hasBefore && !hasAfter && ops.length === 0) {
    return declaredContexts;
  }

  const matched = new Set<TriggerContextKey>();
  for (const ctx of declaredContexts) {
    const [timing, op] = ctx.split(' ') as ['before' | 'after', 'insert' | 'update' | 'delete' | 'undelete'];
    if (!timings.includes(timing)) continue;
    if (ops.length > 0 && !ops.includes(op)) continue;
    matched.add(ctx);
  }

  return matched.size > 0 ? Array.from(matched) : declaredContexts;
}

function normalizeSObjectName(raw: string): string {
  const cleaned = raw.trim().replace(/^List\s*<\s*|\s*>$/gi, '');
  if (!cleaned) return 'SObject';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function inferVariableTypes(lines: string[]): Map<string, string> {
  const types = new Map<string, string>();
  for (const line of lines) {
    const listDecl = line.match(/\bList\s*<\s*([A-Za-z_][A-Za-z0-9_]*)\s*>\s+([A-Za-z_][A-Za-z0-9_]*)\b/);
    if (listDecl) {
      types.set(listDecl[2].toLowerCase(), normalizeSObjectName(listDecl[1]));
    }
    const mapDecl = line.match(/\bMap\s*<[^,]+,\s*([A-Za-z_][A-Za-z0-9_]*)\s*>\s+([A-Za-z_][A-Za-z0-9_]*)\b/);
    if (mapDecl) {
      types.set(mapDecl[2].toLowerCase(), normalizeSObjectName(mapDecl[1]));
    }
    const singleDecl = line.match(/\b([A-Z][A-Za-z0-9_]*(?:__c)?)\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:=|;|,|\))/);
    if (singleDecl && !APEX_BUILTINS.has(singleDecl[1].toLowerCase())) {
      types.set(singleDecl[2].toLowerCase(), normalizeSObjectName(singleDecl[1]));
    }
  }
  return types;
}

function inferDmlTargetSObject(
  expr: string,
  varTypes: Map<string, string>,
  fallbackSObject?: string
): string {
  const newTyped = expr.match(/\bnew\s+(?:List\s*<\s*([A-Za-z_][A-Za-z0-9_]*)\s*>|([A-Z][A-Za-z0-9_]*(?:__c)?))/);
  if (newTyped) {
    return normalizeSObjectName(newTyped[1] || newTyped[2]);
  }
  const identMatch = expr.trim().match(/^([A-Za-z_][A-Za-z0-9_]*)/);
  if (identMatch) {
    const varName = identMatch[1].toLowerCase();
    const mapped = varTypes.get(varName);
    if (mapped) return mapped;
    if (varName.includes('opp')) return 'Opportunity';
    if (varName.includes('acc')) return 'Account';
    if (varName.includes('con')) return 'Contact';
    if (varName.includes('case')) return 'Case';
    if (varName.includes('task')) return 'Task';
    if (varName.includes('lead')) return 'Lead';
  }
  return fallbackSObject || 'SObject';
}

function extractDmlFromLine(
  lineText: string,
  lineNum: number,
  varTypes: Map<string, string>,
  fallbackSObject?: string
): ClassDmlMutation | null {
  const dbMatch = lineText.match(/\bDatabase\.(insert|update|upsert|delete|undelete)\s*\(([^,)]+)/i);
  if (dbMatch) {
    const operation = dbMatch[1].toLowerCase() as TriggerDmlOp;
    return {
      operation,
      targetSObject: inferDmlTargetSObject(dbMatch[2], varTypes, fallbackSObject),
      line: lineNum,
    };
  }

  const stmtMatch = lineText.match(/^\s*(insert|update|upsert|delete|undelete)\s+(?:as\s+(?:user|system)\s+)?([^;]+)/i);
  if (stmtMatch) {
    const operation = stmtMatch[1].toLowerCase() as TriggerDmlOp;
    return {
      operation,
      targetSObject: inferDmlTargetSObject(stmtMatch[2], varTypes, fallbackSObject),
      line: lineNum,
    };
  }

  return null;
}

export function parseTriggerFile(file: ApexFile): ParsedTriggerInfo | null {
  if (file.kind !== 'trigger') return null;
  const clean = stripCommentsPreserveLines(file.code);
  const headerMatch = clean.match(/\btrigger\s+([A-Za-z_][A-Za-z0-9_]*)\s+on\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]+)\)/i);
  if (!headerMatch) return null;

  const triggerName = headerMatch[1];
  const sobject = normalizeSObjectName(headerMatch[2]);
  const declaredContexts: TriggerContextKey[] = [];
  for (const part of headerMatch[3].split(',')) {
    const norm = part.trim().toLowerCase().replace(/\s+/g, ' ');
    const mapped = CONTEXT_LOOKUP[norm];
    if (mapped && !declaredContexts.includes(mapped)) {
      declaredContexts.push(mapped);
    }
  }

  const lines = clean.split(/\r?\n/);
  const headerLine = clean.slice(0, headerMatch.index ?? 0).split(/\r?\n/).length;
  const varTypes = inferVariableTypes(lines);

  const handlerCalls: TriggerHandlerCallRef[] = [];
  const inlineDml: ParsedTriggerInfo['inlineDml'] = [];

  const guardMatch = file.code.match(GUARD_PATTERN);
  let braceDepth = 0;
  const contextStack: Array<{ depth: number; contexts: TriggerContextKey[] }> = [];

  for (let idx = 0; idx < lines.length; idx += 1) {
    const lineNum = idx + 1;
    const rawLine = lines[idx];
    const trimmed = rawLine.trim();

    if (/^trigger\s+/i.test(trimmed)) {
      for (const ch of rawLine) {
        if (ch === '{') braceDepth += 1;
        else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);
      }
      continue;
    }

    // Track `if (...)` containing Trigger.is* flags
    const ifMatch = trimmed.match(/^(?:}\s*else\s+)?if\s*\((.+)\)\s*\{?\s*$/);
    if (ifMatch && /\bTrigger\.is/i.test(ifMatch[1])) {
      const inferred = inferContextsFromCondition(ifMatch[1], declaredContexts);
      const openingDepth = braceDepth + (rawLine.includes('{') ? 1 : 0);
      contextStack.push({ depth: openingDepth, contexts: inferred });
    }

    const activeContexts =
      contextStack.length > 0 ? contextStack[contextStack.length - 1].contexts : declaredContexts;

    // Detect `ClassName.methodName(...)` calls
    const callRegex = /\b([A-Z][A-Za-z0-9_]*)\s*\.\s*([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
    let cm: RegExpExecArray | null;
    while ((cm = callRegex.exec(rawLine)) !== null) {
      const cls = cm[1];
      const method = cm[2];
      if (APEX_BUILTINS.has(cls.toLowerCase())) continue;
      if (
        !handlerCalls.some(
          (h) =>
            h.className === cls &&
            h.methodName === method &&
            h.line === lineNum
        )
      ) {
        handlerCalls.push({
          className: cls,
          methodName: method,
          line: lineNum,
          contexts: [...activeContexts],
        });
      }
    }

    // Detect inline DML inside the trigger
    const dml = extractDmlFromLine(rawLine, lineNum, varTypes, sobject);
    if (dml) {
      inlineDml.push({
        ...dml,
        contexts: [...activeContexts],
      });
    }

    for (const ch of rawLine) {
      if (ch === '{') {
        braceDepth += 1;
      } else if (ch === '}') {
        while (contextStack.length > 0 && contextStack[contextStack.length - 1].depth >= braceDepth) {
          contextStack.pop();
        }
        braceDepth = Math.max(0, braceDepth - 1);
      }
    }
  }

  return {
    fileId: file.id,
    fileName: file.name,
    triggerName,
    sobject,
    line: headerLine,
    declaredContexts,
    handlerCalls,
    inlineDml,
    hasRecursionGuard: Boolean(guardMatch),
    guardEvidence: guardMatch ? guardMatch[0] : undefined,
  };
}

export function parseClassMethods(file: ApexFile): ParsedClassMethod[] {
  if (file.kind !== 'class') return [];
  const clean = stripCommentsPreserveLines(file.code);
  if (/@istest\b/i.test(clean)) return [];

  const classMatch = clean.match(/\bclass\s+([A-Za-z_][A-Za-z0-9_]*)\b/i);
  if (!classMatch) return [];
  const className = classMatch[1];

  const lines = clean.split(/\r?\n/);
  const varTypes = inferVariableTypes(lines);
  const classGuardMatch = file.code.match(GUARD_PATTERN);
  const results: ParsedClassMethod[] = [];

  const methodSigRegex =
    /^\s*(?:(?:public|private|global|protected|static|virtual|override|@future[^\s]*)\s+)*[A-Za-z_][A-Za-z0-9_<>,\s]*\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*\{/;

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const sig = line.match(methodSigRegex);
    if (sig && !/\b(if|for|while|switch|catch|class|interface|trigger)\b/i.test(sig[1])) {
      const methodName = sig[1];
      if (methodName === className) {
        i += 1;
        continue;
      }
      const startLine = i + 1;
      let depth = 0;
      const bodyLines: Array<{ lineNum: number; text: string }> = [];

      for (let j = i; j < lines.length; j += 1) {
        const cur = lines[j];
        bodyLines.push({ lineNum: j + 1, text: cur });
        for (const ch of cur) {
          if (ch === '{') depth += 1;
          else if (ch === '}') depth -= 1;
        }
        if (depth <= 0 && j > i) {
          i = j;
          break;
        }
        if (j === lines.length - 1) {
          i = j;
        }
      }

      const methodVarTypes = new Map(varTypes);
      const paramTypes = inferVariableTypes([sig[2]]);
      paramTypes.forEach((v, k) => methodVarTypes.set(k, v));
      for (const b of bodyLines) {
        const localTypes = inferVariableTypes([b.text]);
        localTypes.forEach((v, k) => methodVarTypes.set(k, v));
      }

      const calls: ClassMethodCallRef[] = [];
      const dmlMutations: ClassDmlMutation[] = [];
      let soqlCount = 0;

      for (const b of bodyLines) {
        if (/\[\s*SELECT\b/i.test(b.text)) {
          soqlCount += 1;
        }
        const callRegex = /\b([A-Z][A-Za-z0-9_]*)\s*\.\s*([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
        let cm: RegExpExecArray | null;
        while ((cm = callRegex.exec(b.text)) !== null) {
          const targetCls = cm[1];
          const targetMethod = cm[2];
          if (APEX_BUILTINS.has(targetCls.toLowerCase())) continue;
          if (!calls.some((c) => c.className === targetCls && c.methodName === targetMethod)) {
            calls.push({
              className: targetCls,
              methodName: targetMethod,
              line: b.lineNum,
            });
          }
        }

        const dml = extractDmlFromLine(b.text, b.lineNum, methodVarTypes);
        if (dml) {
          dmlMutations.push(dml);
        }
      }

      const bodySource = file.code
        .split(/\r?\n/)
        .slice(startLine - 1, startLine - 1 + bodyLines.length)
        .join('\n');
      const localGuardMatch = bodySource.match(GUARD_PATTERN) || classGuardMatch;

      results.push({
        id: `${className}.${methodName}`,
        fileId: file.id,
        fileName: file.name,
        className,
        methodName,
        line: startLine,
        calls,
        dmlMutations,
        soqlCount,
        hasRecursionGuard: Boolean(localGuardMatch),
        guardEvidence: localGuardMatch ? localGuardMatch[0] : undefined,
      });
    }
    i += 1;
  }

  return results;
}

function dmlMatchesContext(dmlOp: TriggerDmlOp, triggerCtx: TriggerContextKey): boolean {
  const [, ctxOp] = triggerCtx.split(' ') as [string, string];
  if (dmlOp === 'upsert') {
    return ctxOp === 'insert' || ctxOp === 'update';
  }
  return dmlOp === ctxOp;
}

export function buildTriggerExecutionGraph(files: ApexFile[]): TriggerExecutionGraph {
  const triggers = files
    .map(parseTriggerFile)
    .filter((t): t is ParsedTriggerInfo => t !== null);

  const methods = files.flatMap(parseClassMethods);
  const methodById = new Map<string, ParsedClassMethod>();
  for (const m of methods) {
    methodById.set(m.id.toLowerCase(), m);
  }

  const nodes: DiagramNode[] = [];
  const edges: DiagramEdge[] = [];
  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();

  const addNode = (node: DiagramNode) => {
    if (!nodeIds.has(node.id)) {
      nodeIds.add(node.id);
      nodes.push(node);
    }
  };

  const addEdge = (edge: DiagramEdge) => {
    if (!edgeIds.has(edge.id)) {
      edgeIds.add(edge.id);
      edges.push(edge);
    }
  };

  // Determine active contexts across workspace triggers
  const activeContextSet = new Set<TriggerContextKey>();
  for (const trig of triggers) {
    for (const ctx of trig.declaredContexts) {
      activeContextSet.add(ctx);
    }
  }
  const activeContexts = ORDERED_TRIGGER_CONTEXTS.filter((c) => activeContextSet.has(c));

  // Column 0: Context nodes
  activeContexts.forEach((ctx, idx) => {
    addNode({
      id: `ctx:${ctx}`,
      kind: 'context',
      label: ctx.replace(/\b\w/g, (m) => m.toUpperCase()),
      sublabel: ctx.startsWith('before') ? 'Stage 3 · Pre-Save' : 'Stage 7 · Post-Save',
      context: ctx,
      column: 0,
      orderIndex: idx,
    });
  });

  // Column 1: Trigger nodes
  triggers.forEach((trig, idx) => {
    const trigNodeId = `trig:${trig.triggerName}`;
    addNode({
      id: trigNodeId,
      kind: 'trigger',
      label: trig.triggerName,
      sublabel: `on ${trig.sobject}`,
      sobject: trig.sobject,
      fileId: trig.fileId,
      line: trig.line,
      hasRecursionGuard: trig.hasRecursionGuard,
      guardEvidence: trig.guardEvidence,
      column: 1,
      orderIndex: idx,
    });

    for (const ctx of trig.declaredContexts) {
      addEdge({
        id: `edge:ctx:${ctx}->${trigNodeId}`,
        fromId: `ctx:${ctx}`,
        toId: trigNodeId,
        kind: 'context-to-trigger',
        label: ctx.startsWith('before') ? 'before' : 'after',
        contexts: [ctx],
        isRecursive: false,
        line: trig.line,
      });
    }
  });

  // Column 2 & 3: Traverse handler calls & DML side-effects from each trigger
  let handlerOrder = 0;
  let dmlOrder = 0;
  const dmlNodesMeta: Array<{
    dmlNodeId: string;
    operation: TriggerDmlOp;
    targetSObject: string;
    originTrigger: ParsedTriggerInfo;
    contexts: TriggerContextKey[];
    hasGuard: boolean;
    guardEvidence?: string;
    pathNodeIds: string[];
    pathEdgeIds: string[];
    stepLabels: string[];
    sourceFileId: string;
    sourceLine: number;
  }> = [];

  const exploreMethodChain = (
    methodKey: string,
    originTrigger: ParsedTriggerInfo,
    fromNodeId: string,
    viaContexts: TriggerContextKey[],
    visitedMethods: Set<string>,
    chainHasGuard: boolean,
    chainGuardEvidence: string | undefined,
    pathNodes: string[],
    pathEdges: string[],
    stepLabels: string[]
  ) => {
    const parsedMethod = methodById.get(methodKey.toLowerCase());
    const handlerNodeId = `handler:${parsedMethod ? parsedMethod.id : methodKey}`;
    const hasGuardHere = chainHasGuard || Boolean(parsedMethod?.hasRecursionGuard);
    const guardEvidenceHere = chainGuardEvidence || parsedMethod?.guardEvidence;

    if (!nodeIds.has(handlerNodeId)) {
      addNode({
        id: handlerNodeId,
        kind: 'handler',
        label: parsedMethod ? `${parsedMethod.methodName}()` : `${methodKey}()`,
        sublabel: parsedMethod
          ? `${parsedMethod.className} :${parsedMethod.line}`
          : 'Workspace Handler Call',
        fileId: parsedMethod?.fileId,
        line: parsedMethod?.line,
        hasRecursionGuard: hasGuardHere,
        guardEvidence: guardEvidenceHere,
        soqlCount: parsedMethod?.soqlCount ?? 0,
        column: 2,
        orderIndex: handlerOrder++,
      });
    }

    const edgeKind = fromNodeId.startsWith('trig:') ? 'trigger-to-handler' : 'handler-to-handler';
    const edgeId = `edge:${fromNodeId}->${handlerNodeId}`;
    addEdge({
      id: edgeId,
      fromId: fromNodeId,
      toId: handlerNodeId,
      kind: edgeKind,
      label: edgeKind === 'trigger-to-handler' ? 'dispatches' : 'invokes',
      contexts: viaContexts,
      isRecursive: false,
    });

    const nextNodes = [...pathNodes, handlerNodeId];
    const nextEdges = [...pathEdges, edgeId];
    const nextSteps = [...stepLabels, parsedMethod ? `${parsedMethod.className}.${parsedMethod.methodName}()` : methodKey];

    if (!parsedMethod || visitedMethods.has(methodKey.toLowerCase())) {
      return;
    }

    const nextVisited = new Set(visitedMethods);
    nextVisited.add(methodKey.toLowerCase());

    for (const dml of parsedMethod.dmlMutations) {
      const dmlNodeId = `dml:${parsedMethod.id}:${dml.operation}:${dml.targetSObject}:${dml.line}`;
      if (!nodeIds.has(dmlNodeId)) {
        addNode({
          id: dmlNodeId,
          kind: 'dml',
          label: `${dml.operation} ${dml.targetSObject}`,
          sublabel: `${parsedMethod.fileName} :${dml.line}`,
          sobject: dml.targetSObject,
          dmlOp: dml.operation,
          fileId: parsedMethod.fileId,
          line: dml.line,
          hasRecursionGuard: hasGuardHere,
          guardEvidence: guardEvidenceHere,
          column: 3,
          orderIndex: dmlOrder++,
        });
      }

      const dmlEdgeId = `edge:${handlerNodeId}->${dmlNodeId}`;
      addEdge({
        id: dmlEdgeId,
        fromId: handlerNodeId,
        toId: dmlNodeId,
        kind: 'handler-to-dml',
        label: `DML ${dml.operation}`,
        contexts: viaContexts,
        isRecursive: false,
        line: dml.line,
      });

      dmlNodesMeta.push({
        dmlNodeId,
        operation: dml.operation,
        targetSObject: dml.targetSObject,
        originTrigger,
        contexts: viaContexts,
        hasGuard: hasGuardHere,
        guardEvidence: guardEvidenceHere,
        pathNodeIds: [...nextNodes, dmlNodeId],
        pathEdgeIds: [...nextEdges, dmlEdgeId],
        stepLabels: [...nextSteps, `${dml.operation} ${dml.targetSObject}`],
        sourceFileId: parsedMethod.fileId,
        sourceLine: dml.line,
      });
    }

    for (const subCall of parsedMethod.calls) {
      exploreMethodChain(
        `${subCall.className}.${subCall.methodName}`,
        originTrigger,
        handlerNodeId,
        viaContexts,
        nextVisited,
        hasGuardHere,
        guardEvidenceHere,
        nextNodes,
        nextEdges,
        nextSteps
      );
    }
  };

  for (const trig of triggers) {
    const trigNodeId = `trig:${trig.triggerName}`;
    for (const hCall of trig.handlerCalls) {
      exploreMethodChain(
        `${hCall.className}.${hCall.methodName}`,
        trig,
        trigNodeId,
        hCall.contexts,
        new Set(),
        trig.hasRecursionGuard,
        trig.guardEvidence,
        [trigNodeId],
        [],
        [trig.triggerName]
      );
    }

    for (const inline of trig.inlineDml) {
      const dmlNodeId = `dml:${trig.triggerName}:${inline.operation}:${inline.targetSObject}:${inline.line}`;
      addNode({
        id: dmlNodeId,
        kind: 'dml',
        label: `${inline.operation} ${inline.targetSObject}`,
        sublabel: `${trig.fileName} :${inline.line}`,
        sobject: inline.targetSObject,
        dmlOp: inline.operation,
        fileId: trig.fileId,
        line: inline.line,
        hasRecursionGuard: trig.hasRecursionGuard,
        guardEvidence: trig.guardEvidence,
        column: 3,
        orderIndex: dmlOrder++,
      });

      const dmlEdgeId = `edge:${trigNodeId}->${dmlNodeId}`;
      addEdge({
        id: dmlEdgeId,
        fromId: trigNodeId,
        toId: dmlNodeId,
        kind: 'handler-to-dml',
        label: `inline ${inline.operation}`,
        contexts: inline.contexts,
        isRecursive: false,
        line: inline.line,
      });

      dmlNodesMeta.push({
        dmlNodeId,
        operation: inline.operation,
        targetSObject: inline.targetSObject,
        originTrigger: trig,
        contexts: inline.contexts,
        hasGuard: trig.hasRecursionGuard,
        guardEvidence: trig.guardEvidence,
        pathNodeIds: [trigNodeId, dmlNodeId],
        pathEdgeIds: [dmlEdgeId],
        stepLabels: [trig.triggerName, `${inline.operation} ${inline.targetSObject}`],
        sourceFileId: trig.fileId,
        sourceLine: inline.line,
      });
    }
  }

  // Detect Recursive Re-Entry & Cross-Object Cycles
  const recursiveChains: RecursiveChain[] = [];
  const dmlEdgesByTrigger = new Map<string, typeof dmlNodesMeta>();
  for (const meta of dmlNodesMeta) {
    const list = dmlEdgesByTrigger.get(meta.originTrigger.triggerName) ?? [];
    list.push(meta);
    dmlEdgesByTrigger.set(meta.originTrigger.triggerName, list);
  }

  for (const meta of dmlNodesMeta) {
    const matchingTargets = triggers.filter(
      (targetTrig) =>
        targetTrig.sobject.toLowerCase() === meta.targetSObject.toLowerCase() &&
        targetTrig.declaredContexts.some((ctx) => dmlMatchesContext(meta.operation, ctx))
    );

    for (const targetTrig of matchingTargets) {
      const targetTriggerNodeId = `trig:${targetTrig.triggerName}`;
      const firedContexts = targetTrig.declaredContexts.filter((ctx) =>
        dmlMatchesContext(meta.operation, ctx)
      );
      const primaryFiredCtx = firedContexts[0] || targetTrig.declaredContexts[0];

      const isSelfRecursion = targetTrig.triggerName === meta.originTrigger.triggerName;
      // Check if cross-object trigger loops back to originTrigger
      const targetDmls = dmlEdgesByTrigger.get(targetTrig.triggerName) ?? [];
      const loopsBackToOrigin = targetDmls.some(
        (td) =>
          td.targetSObject.toLowerCase() === meta.originTrigger.sobject.toLowerCase() &&
          meta.originTrigger.declaredContexts.some((c) => dmlMatchesContext(td.operation, c))
      );

      if (!isSelfRecursion && !loopsBackToOrigin) {
        // Still connect DML node to target cross-object trigger as cascade edge!
        addEdge({
          id: `edge:cascade:${meta.dmlNodeId}->${targetTriggerNodeId}`,
          fromId: meta.dmlNodeId,
          toId: targetTriggerNodeId,
          kind: 'recursive-loop',
          label: `fires ${primaryFiredCtx}`,
          contexts: meta.contexts,
          isRecursive: false,
          hasGuard: meta.hasGuard || targetTrig.hasRecursionGuard,
          line: meta.sourceLine,
        });
        continue;
      }

      const hasGuard = meta.hasGuard || targetTrig.hasRecursionGuard;
      const guardEvidence = meta.guardEvidence || targetTrig.guardEvidence;
      const loopEdgeId = `edge:recurse:${meta.dmlNodeId}->${targetTriggerNodeId}`;

      addEdge({
        id: loopEdgeId,
        fromId: meta.dmlNodeId,
        toId: targetTriggerNodeId,
        kind: 'recursive-loop',
        label: isSelfRecursion ? `re-enters (${primaryFiredCtx})` : `cycle -> ${targetTrig.triggerName}`,
        contexts: meta.contexts,
        isRecursive: true,
        hasGuard,
        line: meta.sourceLine,
      });

      const targetNode = nodes.find((n) => n.id === targetTriggerNodeId);
      if (targetNode) {
        targetNode.isRecursiveTarget = true;
      }

      const chainId = `chain:${meta.originTrigger.triggerName}->${meta.operation}:${meta.targetSObject}->${targetTrig.triggerName}`;
      if (!recursiveChains.some((c) => c.id === chainId)) {
        recursiveChains.push({
          id: chainId,
          severity: hasGuard ? 'guarded' : 'unguarded',
          kind: isSelfRecursion ? 'self-recursion' : 'cross-object-cycle',
          originTriggerId: `trig:${meta.originTrigger.triggerName}`,
          originTriggerName: meta.originTrigger.triggerName,
          originSObject: meta.originTrigger.sobject,
          targetTriggerId: targetTriggerNodeId,
          targetTriggerName: targetTrig.triggerName,
          targetSObject: targetTrig.sobject,
          dmlOperation: meta.operation,
          firedContext: primaryFiredCtx,
          hasRecursionGuard: hasGuard,
          guardEvidence,
          hopNodeIds: [...meta.pathNodeIds, targetTriggerNodeId],
          hopEdgeIds: [...meta.pathEdgeIds, loopEdgeId],
          stepLabels: [
            ...meta.stepLabels,
            `${targetTrig.triggerName} (${primaryFiredCtx})`,
          ],
          sourceFileId: meta.sourceFileId,
          sourceLine: meta.sourceLine,
        });
      }
    }
  }

  const sobjects = Array.from(new Set(triggers.map((t) => t.sobject)));

  return {
    triggers,
    methods,
    nodes,
    edges,
    recursiveChains,
    sobjects,
    activeContexts,
  };
}

export const TRIGGER_RECURSION_SAMPLE_FILES: ApexFile[] = [
  {
    id: 'opp-cascade-trigger',
    name: 'OpportunityCascadeTrigger.trigger',
    kind: 'trigger',
    apiVersion: '62.0',
    updatedAt: '2026-12-15T09:40:00Z',
    code: `trigger OpportunityCascadeTrigger on Opportunity (before insert, after insert, after update, before delete) {
    if (Trigger.isBefore && Trigger.isInsert) {
        OpportunityDiscountHandler.applyPartnerTiers(Trigger.new);
    } else if (Trigger.isAfter && (Trigger.isInsert || Trigger.isUpdate)) {
        OpportunityCascadeHandler.syncAccountRollup(Trigger.new);
    } else if (Trigger.isBefore && Trigger.isDelete) {
        OpportunityCascadeHandler.auditClosedDeletes(Trigger.old);
    }
}`,
  },
  {
    id: 'opp-cascade-handler',
    name: 'OpportunityCascadeHandler.cls',
    kind: 'class',
    apiVersion: '62.0',
    updatedAt: '2026-12-15T09:40:00Z',
    code: `public with sharing class OpportunityCascadeHandler {
    public static void syncAccountRollup(List<Opportunity> opps) {
        Set<Id> accountIds = new Set<Id>();
        for (Opportunity opp : opps) {
            if (opp.AccountId != null) {
                accountIds.add(opp.AccountId);
            }
        }
        if (accountIds.isEmpty()) return;

        List<Account> accountsToUpdate = [
            SELECT Id, AnnualRevenue
            FROM Account
            WHERE Id IN :accountIds
            WITH USER_MODE
        ];
        update as user accountsToUpdate;
    }

    public static void auditClosedDeletes(List<Opportunity> oldOpps) {
        List<Task> tasks = new List<Task>();
        for (Opportunity opp : oldOpps) {
            if (opp.StageName == 'Closed Won') {
                tasks.add(new Task(Subject = 'Deleted Closed Opp: ' + opp.Name));
            }
        }
        if (!tasks.isEmpty()) {
            insert as user tasks;
        }
    }
}`,
  },
  {
    id: 'account-rollup-trigger',
    name: 'AccountRollupTrigger.trigger',
    kind: 'trigger',
    apiVersion: '62.0',
    updatedAt: '2026-12-15T09:40:00Z',
    code: `trigger AccountRollupTrigger on Account (after update, after delete) {
    if (Trigger.isAfter && Trigger.isUpdate) {
        AccountCascadeHandler.recalculateChildDeals(Trigger.new);
    } else if (Trigger.isAfter && Trigger.isDelete) {
        AccountCascadeHandler.cleanupOrphanNotes(Trigger.old);
    }
}`,
  },
  {
    id: 'account-cascade-handler',
    name: 'AccountCascadeHandler.cls',
    kind: 'class',
    apiVersion: '62.0',
    updatedAt: '2026-12-15T09:40:00Z',
    code: `public with sharing class AccountCascadeHandler {
    private static Set<Id> processedIds = new Set<Id>();

    public static void recalculateChildDeals(List<Account> updatedAccounts) {
        List<Opportunity> childOpps = [
            SELECT Id, Amount, AccountId
            FROM Opportunity
            WHERE AccountId IN :updatedAccounts
            WITH USER_MODE
        ];
        if (!childOpps.isEmpty()) {
            update as user childOpps;
        }
    }

    public static void cleanupOrphanNotes(List<Account> deletedAccounts) {
        List<Task> openTasks = [
            SELECT Id
            FROM Task
            WHERE WhatId IN :deletedAccounts
            WITH USER_MODE
        ];
        if (!openTasks.isEmpty()) {
            delete as user openTasks;
        }
    }
}`,
  },
];

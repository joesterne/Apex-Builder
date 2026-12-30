import { analyzeApexFile } from './apexAnalyzer';
import type { ApexFile, ApexTestMethodResult, ApexTestRunResult } from './apexTypes';

export type DebugLogFrameKind =
  | 'execution'
  | 'unit'
  | 'method'
  | 'soql'
  | 'dml'
  | 'debug'
  | 'error';

export type DebugLogCategoryFilter = 'all' | 'methods' | 'soql-dml' | 'debug-errors';

export interface DebugLogNode {
  id: string;
  kind: DebugLogFrameKind;
  label: string;
  detail: string;
  startMs: number;
  durationMs: number;
  selfMs: number;
  depth: number;
  soqlCount: number;
  dmlCount: number;
  dmlRows: number;
  fileName?: string;
  lineNumber?: number;
  children: DebugLogNode[];
}

export interface FlattenedDebugLogRow {
  node: DebugLogNode;
  hasChildren: boolean;
  isExpanded: boolean;
}

export interface DebugLogTraceSummary {
  title: string;
  source: 'test-run' | 'raw-log';
  status: 'pass' | 'fail';
  totalDurationMs: number;
  totalSoql: number;
  totalDml: number;
  totalDmlRows: number;
  methodCount: number;
  debugCount: number;
  fatalError: string | null;
  rawLogText: string;
  root: DebugLogNode;
}

function finalizeNodeMetrics(node: DebugLogNode, depth = 0): DebugLogNode {
  node.depth = depth;
  if (node.children.length === 0) {
    node.durationMs = Math.max(0.2, Number(node.durationMs.toFixed(2)));
    node.selfMs = node.durationMs;
    return node;
  }

  let childTime = 0;
  let maxEnd = node.startMs + node.durationMs;
  let childSoql = 0;
  let childDml = 0;
  let childRows = 0;

  for (const child of node.children) {
    finalizeNodeMetrics(child, depth + 1);
    childTime += child.durationMs;
    maxEnd = Math.max(maxEnd, child.startMs + child.durationMs);
    childSoql += child.soqlCount;
    childDml += child.dmlCount;
    childRows += child.dmlRows;
  }

  if (node.kind === 'execution' || node.kind === 'unit' || node.kind === 'method') {
    node.soqlCount = Math.max(node.soqlCount, childSoql);
    node.dmlCount = Math.max(node.dmlCount, childDml);
    node.dmlRows = Math.max(node.dmlRows, childRows);
  }

  const computedDuration = Math.max(node.durationMs, maxEnd - node.startMs, 0.4);
  node.durationMs = Number(computedDuration.toFixed(2));
  node.selfMs = Number(Math.max(0.1, node.durationMs - childTime).toFixed(2));
  return node;
}

function countAllNodes(node: DebugLogNode): {
  methods: number;
  debugs: number;
  fatalError: string | null;
} {
  let methods = node.kind === 'method' || node.kind === 'unit' ? 1 : 0;
  let debugs = node.kind === 'debug' ? 1 : 0;
  let fatalError = node.kind === 'error' ? `${node.label}: ${node.detail}` : null;

  for (const child of node.children) {
    const sub = countAllNodes(child);
    methods += sub.methods;
    debugs += sub.debugs;
    if (!fatalError && sub.fatalError) fatalError = sub.fatalError;
  }
  return { methods, debugs, fatalError };
}

function matchesCategoryFilter(
  node: DebugLogNode,
  filter: DebugLogCategoryFilter
): boolean {
  if (filter === 'all') return true;
  if (filter === 'methods') {
    return node.kind === 'execution' || node.kind === 'unit' || node.kind === 'method';
  }
  if (filter === 'soql-dml') {
    return (
      node.kind === 'execution' ||
      node.kind === 'soql' ||
      node.kind === 'dml' ||
      node.soqlCount > 0 ||
      node.dmlCount > 0
    );
  }
  return node.kind === 'execution' || node.kind === 'debug' || node.kind === 'error';
}

function subtreeHasMatch(
  node: DebugLogNode,
  filter: DebugLogCategoryFilter
): boolean {
  if (filter === 'all') return true;
  if (node.kind !== 'execution' && matchesCategoryFilter(node, filter)) return true;
  return node.children.some((c) => subtreeHasMatch(c, filter));
}

export function flattenCallTree(
  root: DebugLogNode,
  expandedIds: Set<string>,
  filter: DebugLogCategoryFilter = 'all'
): FlattenedDebugLogRow[] {
  const rows: FlattenedDebugLogRow[] = [];

  const visit = (node: DebugLogNode) => {
    if (filter !== 'all' && node.kind !== 'execution' && !subtreeHasMatch(node, filter)) {
      return;
    }
    const visibleChildren =
      filter === 'all'
        ? node.children
        : node.children.filter((c) => subtreeHasMatch(c, filter));
    const hasChildren = visibleChildren.length > 0;
    const isExpanded = filter !== 'all' ? true : expandedIds.has(node.id);
    rows.push({ node, hasChildren, isExpanded });
    if (hasChildren && isExpanded) {
      for (const child of visibleChildren) {
        visit(child);
      }
    }
  };

  visit(root);
  return rows;
}

export function collectExpandableNodeIds(root: DebugLogNode): string[] {
  const ids: string[] = [];
  const walk = (n: DebugLogNode) => {
    if (n.children.length > 0) {
      ids.push(n.id);
      for (const c of n.children) walk(c);
    }
  };
  walk(root);
  return ids;
}

/**
 * Parses a standard Salesforce Apex debug log into a hierarchical call tree & waterfall timeline.
 * Supports lines formatted as `HH:MM:SS.SSS (nanoseconds)|EVENT_TYPE|...`.
 */
export function parseRawApexDebugLog(rawLog: string, title = 'Imported Apex Log'): DebugLogTraceSummary {
  const lines = rawLog
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let baseNanos: number | null = null;
  let seq = 0;

  const root: DebugLogNode = {
    id: `log-root`,
    kind: 'execution',
    label: title,
    detail: 'Apex Transaction Execution',
    startMs: 0,
    durationMs: 1,
    selfMs: 1,
    depth: 0,
    soqlCount: 0,
    dmlCount: 0,
    dmlRows: 0,
    children: [],
  };

  const stack: DebugLogNode[] = [root];
  let openSoql: DebugLogNode | null = null;
  let openDml: DebugLogNode | null = null;
  let totalSoqlFromLimits = 0;
  let totalDmlFromLimits = 0;
  let totalRowsFromLimits = 0;
  let lastRelMs = 0;

  const parseTimestampMs = (line: string, fallbackIndex: number): number => {
    const nanoMatch = line.match(/\((\d+)\)\|/);
    if (nanoMatch) {
      const nanos = Number(nanoMatch[1]);
      if (baseNanos === null) baseNanos = nanos;
      const ms = Math.max(0, (nanos - baseNanos) / 1_000_000);
      lastRelMs = Math.max(lastRelMs, ms);
      return Number(ms.toFixed(2));
    }
    const msMatch = line.match(/^(\d{2}):(\d{2}):(\d{2})\.(\d{3})/);
    if (msMatch) {
      const total =
        Number(msMatch[1]) * 3600000 +
        Number(msMatch[2]) * 60000 +
        Number(msMatch[3]) * 1000 +
        Number(msMatch[4]);
      if (baseNanos === null) baseNanos = total * 1_000_000;
      const ms = Math.max(0, total - baseNanos / 1_000_000);
      lastRelMs = Math.max(lastRelMs, ms);
      return Number(ms.toFixed(2));
    }
    lastRelMs = Number((fallbackIndex * 1.4).toFixed(2));
    return lastRelMs;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const ts = parseTimestampMs(line, i + 1);
    const pipeParts = line.split('|');
    const eventType = (pipeParts[1] || pipeParts[0] || '').trim().toUpperCase();

    if (eventType === 'CODE_UNIT_STARTED' || eventType === 'METHOD_ENTRY') {
      const lineNumMatch = pipeParts[2]?.match(/^\[(\d+)\]$/);
      const parsedLine = lineNumMatch ? Number(lineNumMatch[1]) : undefined;
      const rawName = pipeParts[pipeParts.length - 1] || pipeParts[3] || pipeParts[2] || 'ApexMethod';
      const cleanLabel = rawName.replace(/^__sfdc_trigger\//i, 'Trigger: ');
      const filePart = cleanLabel.includes('.') ? `${cleanLabel.split('.')[0]}.cls` : undefined;
      const node: DebugLogNode = {
        id: `log-node-${++seq}`,
        kind: eventType === 'CODE_UNIT_STARTED' ? 'unit' : 'method',
        label: cleanLabel,
        detail: parsedLine ? `Entered at line ${parsedLine}` : 'Execution frame',
        startMs: ts,
        durationMs: 0.5,
        selfMs: 0.5,
        depth: stack.length,
        soqlCount: 0,
        dmlCount: 0,
        dmlRows: 0,
        fileName: filePart,
        lineNumber: parsedLine,
        children: [],
      };
      stack[stack.length - 1].children.push(node);
      stack.push(node);
      continue;
    }

    if (eventType === 'CODE_UNIT_FINISHED' || eventType === 'METHOD_EXIT') {
      if (stack.length > 1) {
        const frame = stack.pop()!;
        frame.durationMs = Math.max(0.3, Number((ts - frame.startMs).toFixed(2)));
      }
      continue;
    }

    if (eventType === 'SOQL_EXECUTE_BEGIN') {
      const lineMatch = pipeParts[2]?.match(/^\[(\d+)\]$/);
      const aggMatch = line.match(/Aggregations:(\d+)/i);
      const queryText = pipeParts.slice(3).join(' | ').replace(/Aggregations:\d+\|/i, '').trim() || 'SOQL Query';
      const node: DebugLogNode = {
        id: `log-soql-${++seq}`,
        kind: 'soql',
        label: queryText.length > 72 ? `${queryText.slice(0, 72)}...` : queryText,
        detail: aggMatch ? `Aggregations: ${aggMatch[1]}` : 'SOQL Execute',
        startMs: ts,
        durationMs: 1.5,
        selfMs: 1.5,
        depth: stack.length,
        soqlCount: 1,
        dmlCount: 0,
        dmlRows: 0,
        fileName: stack[stack.length - 1].fileName,
        lineNumber: lineMatch ? Number(lineMatch[1]) : undefined,
        children: [],
      };
      stack[stack.length - 1].children.push(node);
      openSoql = node;
      continue;
    }

    if (eventType === 'SOQL_EXECUTE_END' && openSoql) {
      const rowsMatch = line.match(/Rows:(\d+)/i);
      openSoql.durationMs = Math.max(0.4, Number((ts - openSoql.startMs).toFixed(2)));
      if (rowsMatch) {
        openSoql.detail = `${openSoql.detail} · ${rowsMatch[1]} row(s)`;
      }
      openSoql = null;
      continue;
    }

    if (eventType === 'DML_BEGIN') {
      const lineMatch = pipeParts[2]?.match(/^\[(\d+)\]$/);
      const opMatch = line.match(/Op:([^|]+)/i);
      const typeMatch = line.match(/Type:([^|]+)/i);
      const rowsMatch = line.match(/Rows:(\d+)/i);
      const rows = rowsMatch ? Number(rowsMatch[1]) : 0;
      const opLabel = opMatch ? opMatch[1].trim() : 'DML';
      const sobjectLabel = typeMatch ? typeMatch[1].trim() : 'SObject';
      const node: DebugLogNode = {
        id: `log-dml-${++seq}`,
        kind: 'dml',
        label: `${opLabel} ${sobjectLabel}`,
        detail: `DML statement · ${rows} row(s)`,
        startMs: ts,
        durationMs: 2.0,
        selfMs: 2.0,
        depth: stack.length,
        soqlCount: 0,
        dmlCount: 1,
        dmlRows: rows,
        fileName: stack[stack.length - 1].fileName,
        lineNumber: lineMatch ? Number(lineMatch[1]) : undefined,
        children: [],
      };
      stack[stack.length - 1].children.push(node);
      openDml = node;
      continue;
    }

    if (eventType === 'DML_END' && openDml) {
      openDml.durationMs = Math.max(0.5, Number((ts - openDml.startMs).toFixed(2)));
      openDml = null;
      continue;
    }

    if (eventType === 'USER_DEBUG') {
      const lineMatch = pipeParts[2]?.match(/^\[(\d+)\]$/);
      const level = pipeParts[3] || 'DEBUG';
      const msg = pipeParts.slice(4).join('|').trim() || pipeParts[3] || 'USER_DEBUG';
      stack[stack.length - 1].children.push({
        id: `log-dbg-${++seq}`,
        kind: 'debug',
        label: `USER_DEBUG (${level})`,
        detail: msg,
        startMs: ts,
        durationMs: 0.2,
        selfMs: 0.2,
        depth: stack.length,
        soqlCount: 0,
        dmlCount: 0,
        dmlRows: 0,
        fileName: stack[stack.length - 1].fileName,
        lineNumber: lineMatch ? Number(lineMatch[1]) : undefined,
        children: [],
      });
      continue;
    }

    if (eventType === 'FATAL_ERROR' || line.startsWith('FATAL_ERROR')) {
      const msg = pipeParts.slice(2).join(' | ').trim() || line.replace(/^FATAL_ERROR\s*/i, '');
      stack[stack.length - 1].children.push({
        id: `log-err-${++seq}`,
        kind: 'error',
        label: 'FATAL_ERROR',
        detail: msg,
        startMs: ts,
        durationMs: 0.5,
        selfMs: 0.5,
        depth: stack.length,
        soqlCount: 0,
        dmlCount: 0,
        dmlRows: 0,
        fileName: stack[stack.length - 1].fileName,
        children: [],
      });
      continue;
    }

    if (line.includes('Number of SOQL queries:')) {
      const m = line.match(/Number of SOQL queries:\s*(\d+)/i);
      if (m) totalSoqlFromLimits = Math.max(totalSoqlFromLimits, Number(m[1]));
    } else if (line.includes('Number of DML statements:')) {
      const m = line.match(/Number of DML statements:\s*(\d+)/i);
      if (m) totalDmlFromLimits = Math.max(totalDmlFromLimits, Number(m[1]));
    } else if (line.includes('Number of DML rows:')) {
      const m = line.match(/Number of DML rows:\s*(\d+)/i);
      if (m) totalRowsFromLimits = Math.max(totalRowsFromLimits, Number(m[1]));
    }
  }

  // Close any unclosed frames safely
  while (stack.length > 1) {
    const frame = stack.pop()!;
    frame.durationMs = Math.max(frame.durationMs, Number((lastRelMs - frame.startMs).toFixed(2)));
  }

  root.durationMs = Math.max(1, lastRelMs);
  finalizeNodeMetrics(root, 0);
  root.soqlCount = Math.max(root.soqlCount, totalSoqlFromLimits);
  root.dmlCount = Math.max(root.dmlCount, totalDmlFromLimits);
  root.dmlRows = Math.max(root.dmlRows, totalRowsFromLimits);

  const counts = countAllNodes(root);
  return {
    title,
    source: 'raw-log',
    status: counts.fatalError ? 'fail' : 'pass',
    totalDurationMs: root.durationMs,
    totalSoql: root.soqlCount,
    totalDml: root.dmlCount,
    totalDmlRows: root.dmlRows,
    methodCount: counts.methods,
    debugCount: counts.debugs,
    fatalError: counts.fatalError,
    rawLogText: rawLog,
    root,
  };
}

/**
 * Generates an interactive waterfall & call tree for a workspace Apex test method
 * by inspecting the invoked target Apex class, SOQL queries, DML statements, and governor findings.
 */
export function buildTestMethodDebugTrace(
  run: ApexTestRunResult,
  method: ApexTestMethodResult,
  workspaceFiles: ApexFile[]
): DebugLogTraceSummary {
  const testFile = workspaceFiles.find((f) => f.id === run.testFileId);
  const targetFile =
    workspaceFiles.find((f) => f.id === run.targetFileId) ||
    workspaceFiles.find(
      (f) => run.targetFileName && f.name.toLowerCase() === run.targetFileName.toLowerCase()
    );

  const totalMs = Math.max(8, method.durationMs || 12);
  let cursor = 0;
  let seq = 0;
  const rawLines: string[] = [];
  const stamp = (ms: number) => {
    const s = Math.floor(ms / 1000)
      .toString()
      .padStart(2, '0');
    const rem = Math.round(ms % 1000)
      .toString()
      .padStart(3, '0');
    const nanos = Math.round(ms * 1_000_000);
    return `08:30:${s}.${rem} (${nanos})`;
  };

  const root: DebugLogNode = {
    id: `trace-root-${run.testFileId}-${method.name}`,
    kind: 'execution',
    label: `${run.testClassName}.${method.name}()`,
    detail:
      method.status === 'pass'
        ? `Passed · ${method.assertionsPassed} assertion(s)`
        : method.message || 'Execution failed',
    startMs: 0,
    durationMs: totalMs,
    selfMs: 1,
    depth: 0,
    soqlCount: method.governor.soqlQueries,
    dmlCount: method.governor.dmlStatements,
    dmlRows: method.governor.dmlRows,
    fileName: testFile?.name,
    lineNumber: 1,
    children: [],
  };

  rawLines.push(`${stamp(0)}|EXECUTION_STARTED`);
  rawLines.push(`${stamp(0)}|CODE_UNIT_STARTED|[EXTERNAL]|${run.testClassName}.${method.name}`);

  cursor = Number((totalMs * 0.06).toFixed(2));
  if (method.logs.some((l) => l.includes('TEST_SETUP_EXECUTED'))) {
    const setupDur = Number((totalMs * 0.14).toFixed(2));
    root.children.push({
      id: `trace-setup-${++seq}`,
      kind: 'unit',
      label: `${run.testClassName}.setupTestData()`,
      detail: '@testSetup fixture initialization',
      startMs: cursor,
      durationMs: setupDur,
      selfMs: setupDur,
      depth: 1,
      soqlCount: 0,
      dmlCount: Math.min(1, method.governor.dmlStatements),
      dmlRows: method.governor.dmlRows,
      fileName: testFile?.name,
      lineNumber: 6,
      children: [],
    });
    rawLines.push(`${stamp(cursor)}|METHOD_ENTRY|[6]|${run.testClassName}.setupTestData`);
    rawLines.push(`${stamp(cursor + setupDur)}|METHOD_EXIT|[6]|${run.testClassName}.setupTestData`);
    cursor = Number((cursor + setupDur + totalMs * 0.03).toFixed(2));
  }

  const enteredMethods = method.logs.filter((l) => l.startsWith('METHOD_ENTRY '));
  const targetLines = targetFile ? targetFile.code.split(/\r?\n/) : [];
  const targetDiags = targetFile ? analyzeApexFile(targetFile) : [];

  const remainingWindow = Math.max(4, totalMs - cursor - totalMs * 0.08);
  const perCallBudget =
    enteredMethods.length > 0 ? remainingWindow / enteredMethods.length : remainingWindow;

  if (enteredMethods.length > 0 && targetFile) {
    enteredMethods.forEach((entryLine, idx) => {
      const mMatch = entryLine.match(/^METHOD_ENTRY\s+([^\s(]+)(?:\s+\(batch=(\d+)\))?/);
      const qualified = mMatch?.[1] || `${targetFile.name.replace(/\.\w+$/, '')}.execute`;
      const methodName = qualified.split('.').pop() || qualified;
      const declLineIdx = targetLines.findIndex((l) =>
        new RegExp(`\\b${methodName}\\s*\\(`).test(l)
      );
      const declLine = declLineIdx >= 0 ? declLineIdx + 1 : 1;
      const callStart = Number((cursor + idx * perCallBudget).toFixed(2));
      const callDur = Number(Math.max(1.5, perCallBudget * 0.92).toFixed(2));

      const frame: DebugLogNode = {
        id: `trace-method-${++seq}`,
        kind: 'method',
        label: `${qualified}()`,
        detail: mMatch?.[2] ? `Batch context · ${mMatch[2]} record(s)` : 'Target method frame',
        startMs: callStart,
        durationMs: callDur,
        selfMs: callDur,
        depth: 1,
        soqlCount: 0,
        dmlCount: 0,
        dmlRows: 0,
        fileName: targetFile.name,
        lineNumber: declLine,
        children: [],
      };

      rawLines.push(`${stamp(callStart)}|METHOD_ENTRY|[${declLine}]|${qualified}`);

      // Inspect SOQL, DML, and System.debug statements inside target file
      let innerCursor = callStart + callDur * 0.1;
      const isLoopRisk = targetDiags.some(
        (d) => d.ruleId === 'APEX-GOV-001' || d.ruleId === 'APEX-GOV-002'
      );

      let opIdx = 0;
      targetLines.forEach((rawLine, lineIdx) => {
        const lineNum = lineIdx + 1;
        const trimmed = rawLine.trim();
        if (/\[\s*SELECT\b/i.test(trimmed)) {
          opIdx++;
          const queryCount = isLoopRisk ? Math.max(1, method.governor.soqlQueries) : 1;
          const qDur = Number(Math.max(0.8, callDur * 0.28).toFixed(2));
          const soqlStart = Number(Math.min(callStart + callDur - qDur, innerCursor).toFixed(2));
          frame.children.push({
            id: `trace-soql-${++seq}`,
            kind: 'soql',
            label: trimmed.length > 64 ? `${trimmed.slice(0, 64)}...` : trimmed,
            detail:
              queryCount > 1
                ? `${queryCount}x SOQL executions (inside loop)`
                : 'Single SOQL query execution',
            startMs: soqlStart,
            durationMs: qDur,
            selfMs: qDur,
            depth: 2,
            soqlCount: queryCount,
            dmlCount: 0,
            dmlRows: 0,
            fileName: targetFile.name,
            lineNumber: lineNum,
            children: [],
          });
          rawLines.push(
            `${stamp(soqlStart)}|SOQL_EXECUTE_BEGIN|[${lineNum}]|Aggregations:0|${trimmed}`
          );
          rawLines.push(`${stamp(soqlStart + qDur)}|SOQL_EXECUTE_END|[${lineNum}]|Rows:${Math.max(1, Math.min(200, queryCount))}`);
          innerCursor = soqlStart + qDur + 0.3;
        } else if (/^\s*(?:insert|update|upsert|delete|merge)\b/i.test(trimmed)) {
          opIdx++;
          const dDur = Number(Math.max(1.0, callDur * 0.26).toFixed(2));
          const dmlStart = Number(Math.min(callStart + callDur - dDur, innerCursor).toFixed(2));
          frame.children.push({
            id: `trace-dml-${++seq}`,
            kind: 'dml',
            label: trimmed.length > 56 ? `${trimmed.slice(0, 56)}...` : trimmed,
            detail: `DML statement (${Math.max(1, method.governor.dmlRows)} rows)`,
            startMs: dmlStart,
            durationMs: dDur,
            selfMs: dDur,
            depth: 2,
            soqlCount: 0,
            dmlCount: Math.max(1, method.governor.dmlStatements),
            dmlRows: method.governor.dmlRows,
            fileName: targetFile.name,
            lineNumber: lineNum,
            children: [],
          });
          rawLines.push(
            `${stamp(dmlStart)}|DML_BEGIN|[${lineNum}]|Op:${trimmed.split(/\s+/)[0]}|Type:SObject|Rows:${Math.max(1, method.governor.dmlRows)}`
          );
          rawLines.push(`${stamp(dmlStart + dDur)}|DML_END|[${lineNum}]`);
          innerCursor = dmlStart + dDur + 0.3;
        } else if (/\bSystem\.debug\s*\(/i.test(trimmed)) {
          const dbgStart = Number(Math.min(callStart + callDur - 0.3, innerCursor).toFixed(2));
          frame.children.push({
            id: `trace-dbg-${++seq}`,
            kind: 'debug',
            label: 'USER_DEBUG (DEBUG)',
            detail: trimmed,
            startMs: dbgStart,
            durationMs: 0.25,
            selfMs: 0.25,
            depth: 2,
            soqlCount: 0,
            dmlCount: 0,
            dmlRows: 0,
            fileName: targetFile.name,
            lineNumber: lineNum,
            children: [],
          });
          rawLines.push(`${stamp(dbgStart)}|USER_DEBUG|[${lineNum}]|DEBUG|${trimmed}`);
          innerCursor = dbgStart + 0.3;
        }
      });

      if (opIdx === 0 && method.governor.soqlQueries > 0) {
        frame.soqlCount = method.governor.soqlQueries;
      }

      rawLines.push(`${stamp(callStart + callDur)}|METHOD_EXIT|[${declLine}]|${qualified}`);
      root.children.push(frame);
    });
  } else {
    root.children.push({
      id: `trace-assert-${++seq}`,
      kind: 'debug',
      label: 'USER_DEBUG (INFO)',
      detail: `${run.testClassName}.${method.name} evaluated ${method.assertionsPassed} assertion(s)`,
      startMs: cursor,
      durationMs: Math.max(0.5, totalMs * 0.4),
      selfMs: Math.max(0.5, totalMs * 0.4),
      depth: 1,
      soqlCount: method.governor.soqlQueries,
      dmlCount: method.governor.dmlStatements,
      dmlRows: method.governor.dmlRows,
      fileName: testFile?.name,
      lineNumber: 1,
      children: [],
    });
  }

  if (method.status === 'fail' && method.message) {
    const errStart = Number(Math.max(0.5, totalMs - 0.8).toFixed(2));
    root.children.push({
      id: `trace-err-${++seq}`,
      kind: 'error',
      label: 'FATAL_ERROR',
      detail: method.message,
      startMs: errStart,
      durationMs: 0.6,
      selfMs: 0.6,
      depth: 1,
      soqlCount: 0,
      dmlCount: 0,
      dmlRows: 0,
      fileName: targetFile?.name || testFile?.name,
      lineNumber: targetDiags[0]?.line || 1,
      children: [],
    });
    rawLines.push(`${stamp(errStart)}|FATAL_ERROR|${method.message}`);
  }

  rawLines.push(
    `${stamp(totalMs)}|LIMIT_USAGE_FOR_NS|(default)|Number of SOQL queries: ${method.governor.soqlQueries} out of ${method.governor.soqlLimit}`
  );
  rawLines.push(
    `${stamp(totalMs)}|LIMIT_USAGE_FOR_NS|(default)|Number of DML statements: ${method.governor.dmlStatements} out of ${method.governor.dmlLimit}`
  );
  rawLines.push(`${stamp(totalMs)}|CODE_UNIT_FINISHED|${run.testClassName}.${method.name}`);
  rawLines.push(`${stamp(totalMs)}|EXECUTION_FINISHED`);

  finalizeNodeMetrics(root, 0);
  root.soqlCount = Math.max(root.soqlCount, method.governor.soqlQueries);
  root.dmlCount = Math.max(root.dmlCount, method.governor.dmlStatements);
  root.dmlRows = Math.max(root.dmlRows, method.governor.dmlRows);

  const counts = countAllNodes(root);
  return {
    title: `${run.testClassName}.${method.name}()`,
    source: 'test-run',
    status: method.status,
    totalDurationMs: root.durationMs,
    totalSoql: root.soqlCount,
    totalDml: root.dmlCount,
    totalDmlRows: root.dmlRows,
    methodCount: counts.methods,
    debugCount: counts.debugs,
    fatalError: counts.fatalError,
    rawLogText: rawLines.join('\n'),
    root,
  };
}

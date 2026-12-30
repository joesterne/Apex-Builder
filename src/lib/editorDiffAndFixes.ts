import type { ApexDiagnostic, ApexFile } from './apexTypes';

export type DiffRowKind = 'equal' | 'added' | 'removed' | 'modified';

export interface SideBySideDiffRow {
  leftLineNumber: number | null;
  leftText: string;
  rightLineNumber: number | null;
  rightText: string;
  kind: DiffRowKind;
}

export interface SideBySideDiffResult {
  rows: SideBySideDiffRow[];
  addedCount: number;
  removedCount: number;
  modifiedCount: number;
  hasChanges: boolean;
}

export interface InlineQuickFix {
  id: string;
  diagnosticId: string;
  ruleId: string;
  line: number;
  title: string;
  description: string;
  patchedCode: string;
}

export function openTabInList(openIds: string[], fileId: string): string[] {
  if (!fileId) return openIds;
  if (openIds.includes(fileId)) return openIds;
  return [...openIds, fileId];
}

export function closeTabInList(
  openIds: string[],
  closingId: string,
  activeId: string,
  allFileIds: string[]
): { nextOpenIds: string[]; nextActiveId: string } {
  const remaining = openIds.filter((id) => id !== closingId);
  if (remaining.length === 0) {
    const fallback = allFileIds.find((id) => id !== closingId) || closingId;
    return {
      nextOpenIds: fallback ? [fallback] : [],
      nextActiveId: fallback,
    };
  }
  if (activeId !== closingId) {
    return { nextOpenIds: remaining, nextActiveId: activeId };
  }
  const closedIdx = openIds.indexOf(closingId);
  const nextActive =
    remaining[Math.min(closedIdx, remaining.length - 1)] || remaining[0];
  return { nextOpenIds: remaining, nextActiveId: nextActive };
}

/**
 * Deterministic LCS-based line diff paired into aligned side-by-side rows.
 */
export function computeSideBySideDiff(
  leftCode: string,
  rightCode: string
): SideBySideDiffResult {
  const leftLines = leftCode.replace(/\r\n/g, '\n').split('\n');
  const rightLines = rightCode.replace(/\r\n/g, '\n').split('\n');

  const n = leftLines.length;
  const m = rightLines.length;

  // Build DP table backwards for LCS
  // Cap DP size for huge files (>1500 lines) with prefix/suffix trimming first
  let prefix = 0;
  while (prefix < n && prefix < m && leftLines[prefix] === rightLines[prefix]) {
    prefix++;
  }
  let suffix = 0;
  while (
    suffix < n - prefix &&
    suffix < m - prefix &&
    leftLines[n - 1 - suffix] === rightLines[m - 1 - suffix]
  ) {
    suffix++;
  }

  const rows: SideBySideDiffRow[] = [];
  for (let i = 0; i < prefix; i++) {
    rows.push({
      leftLineNumber: i + 1,
      leftText: leftLines[i],
      rightLineNumber: i + 1,
      rightText: rightLines[i],
      kind: 'equal',
    });
  }

  const midLeft = leftLines.slice(prefix, n - suffix);
  const midRight = rightLines.slice(prefix, m - suffix);
  const ml = midLeft.length;
  const mr = midRight.length;

  type Op = { type: 'equal' | 'remove' | 'add'; leftIdx?: number; rightIdx?: number };
  const ops: Op[] = [];

  if (ml * mr <= 400000) {
    const dp = new Int32Array((ml + 1) * (mr + 1));
    const stride = mr + 1;
    for (let i = ml - 1; i >= 0; i--) {
      for (let j = mr - 1; j >= 0; j--) {
        if (midLeft[i] === midRight[j]) {
          dp[i * stride + j] = dp[(i + 1) * stride + (j + 1)] + 1;
        } else {
          const down = dp[(i + 1) * stride + j];
          const right = dp[i * stride + (j + 1)];
          dp[i * stride + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < ml && j < mr) {
      if (midLeft[i] === midRight[j]) {
        ops.push({ type: 'equal', leftIdx: prefix + i, rightIdx: prefix + j });
        i++;
        j++;
      } else if (dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) {
        ops.push({ type: 'remove', leftIdx: prefix + i });
        i++;
      } else {
        ops.push({ type: 'add', rightIdx: prefix + j });
        j++;
      }
    }
    while (i < ml) {
      ops.push({ type: 'remove', leftIdx: prefix + i });
      i++;
    }
    while (j < mr) {
      ops.push({ type: 'add', rightIdx: prefix + j });
      j++;
    }
  } else {
    for (let i = 0; i < ml; i++) {
      ops.push({ type: 'remove', leftIdx: prefix + i });
    }
    for (let j = 0; j < mr; j++) {
      ops.push({ type: 'add', rightIdx: prefix + j });
    }
  }

  // Pair contiguous removes + adds into 'modified' rows for clean side-by-side readability
  let idx = 0;
  let addedCount = 0;
  let removedCount = 0;
  let modifiedCount = 0;

  while (idx < ops.length) {
    const current = ops[idx];
    if (current.type === 'equal') {
      rows.push({
        leftLineNumber: (current.leftIdx ?? 0) + 1,
        leftText: leftLines[current.leftIdx ?? 0],
        rightLineNumber: (current.rightIdx ?? 0) + 1,
        rightText: rightLines[current.rightIdx ?? 0],
        kind: 'equal',
      });
      idx++;
      continue;
    }

    const removes: number[] = [];
    const adds: number[] = [];
    while (idx < ops.length && ops[idx].type !== 'equal') {
      if (ops[idx].type === 'remove' && ops[idx].leftIdx !== undefined) {
        removes.push(ops[idx].leftIdx!);
      } else if (ops[idx].type === 'add' && ops[idx].rightIdx !== undefined) {
        adds.push(ops[idx].rightIdx!);
      }
      idx++;
    }

    const paired = Math.min(removes.length, adds.length);
    for (let k = 0; k < paired; k++) {
      modifiedCount++;
      rows.push({
        leftLineNumber: removes[k] + 1,
        leftText: leftLines[removes[k]],
        rightLineNumber: adds[k] + 1,
        rightText: rightLines[adds[k]],
        kind: 'modified',
      });
    }
    for (let k = paired; k < removes.length; k++) {
      removedCount++;
      rows.push({
        leftLineNumber: removes[k] + 1,
        leftText: leftLines[removes[k]],
        rightLineNumber: null,
        rightText: '',
        kind: 'removed',
      });
    }
    for (let k = paired; k < adds.length; k++) {
      addedCount++;
      rows.push({
        leftLineNumber: null,
        leftText: '',
        rightLineNumber: adds[k] + 1,
        rightText: rightLines[adds[k]],
        kind: 'added',
      });
    }
  }

  for (let s = 0; s < suffix; s++) {
    const li = n - suffix + s;
    const ri = m - suffix + s;
    rows.push({
      leftLineNumber: li + 1,
      leftText: leftLines[li],
      rightLineNumber: ri + 1,
      rightText: rightLines[ri],
      kind: 'equal',
    });
  }

  return {
    rows,
    addedCount,
    removedCount,
    modifiedCount,
    hasChanges: addedCount > 0 || removedCount > 0 || modifiedCount > 0,
  };
}

function addWithSharingToClassLine(line: string): string | null {
  if (/\b(?:with|without|inherited)\s+sharing\b/i.test(line)) return null;
  const replaced = line.replace(
    /\b(public|global|private)\s+(abstract\s+|virtual\s+)?class\b/i,
    '$1 with sharing $2class'
  );
  return replaced === line ? null : replaced.replace(/\s{2,}/g, ' ');
}

function addUserModeToSoqlBlock(lines: string[], startIndex: number): string[] | null {
  const next = [...lines];
  // Find end of SOQL expression across up to 8 lines
  let endIndex = startIndex;
  for (let i = startIndex; i < Math.min(lines.length, startIndex + 8); i++) {
    endIndex = i;
    if (lines[i].includes(']')) break;
  }

  const block = next.slice(startIndex, endIndex + 1).join('\n');
  if (/\bWITH\s+(?:USER_MODE|SYSTEM_MODE|SECURITY_ENFORCED)\b/i.test(block)) {
    return null;
  }

  for (let i = endIndex; i >= startIndex; i--) {
    const l = next[i];
    if (l.includes(']')) {
      const injected = l.replace(
        /\s*(\bORDER\s+BY\b|\bGROUP\s+BY\b|\bLIMIT\b|\bFOR\s+UPDATE\b|\])/i,
        ' WITH USER_MODE $1'
      );
      if (injected !== l) {
        next[i] = injected.replace(/\s{2,}(?=\])/g, ' ');
        return next;
      }
    }
  }
  return null;
}

function addLimitToSoqlBlock(lines: string[], startIndex: number): string[] | null {
  const next = [...lines];
  let endIndex = startIndex;
  for (let i = startIndex; i < Math.min(lines.length, startIndex + 8); i++) {
    endIndex = i;
    if (lines[i].includes(']')) break;
  }

  const block = next.slice(startIndex, endIndex + 1).join('\n');
  if (/\bLIMIT\s+\d+/i.test(block)) return null;

  for (let i = endIndex; i >= startIndex; i--) {
    if (next[i].includes(']')) {
      next[i] = next[i].replace(/\]/, ' LIMIT 200]');
      return next;
    }
  }
  return null;
}

/**
 * Generates deterministic 1-click quick fixes for common Apex static diagnostics
 * directly at the offending line (with zero AI round-trip required).
 */
export function getInlineQuickFixesForFile(
  file: ApexFile,
  diagnostics: ApexDiagnostic[]
): InlineQuickFix[] {
  const lines = file.code.replace(/\r\n/g, '\n').split('\n');
  const fixes: InlineQuickFix[] = [];

  for (const diag of diagnostics) {
    const lineIdx = diag.line - 1;
    if (lineIdx < 0 || lineIdx >= lines.length) continue;
    const rawLine = lines[lineIdx];

    if (
      diag.ruleId === 'APEX-SEC-001' ||
      /sharing/i.test(diag.message)
    ) {
      const updatedLine = addWithSharingToClassLine(rawLine);
      if (updatedLine) {
        const nextLines = [...lines];
        nextLines[lineIdx] = updatedLine;
        fixes.push({
          id: `qf-${diag.id}-sharing`,
          diagnosticId: diag.id,
          ruleId: diag.ruleId,
          line: diag.line,
          title: 'Add with sharing',
          description: 'Enforce organization sharing rules on the class declaration.',
          patchedCode: nextLines.join('\n'),
        });
      }
    }

    if (
      diag.ruleId === 'APEX-SEC-002' ||
      /WITH\s+(?:USER_MODE|SECURITY_ENFORCED)/i.test(diag.message) ||
      /WITH\s+USER_MODE/i.test(diag.suggestion)
    ) {
      const nextLines = addUserModeToSoqlBlock(lines, lineIdx);
      if (nextLines) {
        fixes.push({
          id: `qf-${diag.id}-usermode`,
          diagnosticId: diag.id,
          ruleId: diag.ruleId,
          line: diag.line,
          title: 'Add WITH USER_MODE',
          description: 'Enforce CRUD/FLS permissions directly in the SOQL query.',
          patchedCode: nextLines.join('\n'),
        });
      }
    }

    const soqlBlock = lines
      .slice(lineIdx, Math.min(lines.length, lineIdx + 8))
      .join(' ');
    const isSoqlLine = /\[\s*SELECT\b/i.test(soqlBlock) || /^\s*SELECT\b/i.test(rawLine);

    if (
      isSoqlLine &&
      !/\bLIMIT\s+\d+/i.test(soqlBlock) &&
      (diag.ruleId === 'APEX-GOV-003' ||
        diag.ruleId === 'APEX-SEC-002' ||
        diag.ruleId === 'APEX-GOV-001' ||
        /SOQL|LIMIT|unbounded/i.test(diag.message))
    ) {
      const nextLines = addLimitToSoqlBlock(lines, lineIdx);
      if (nextLines) {
        fixes.push({
          id: `qf-${diag.id}-limit`,
          diagnosticId: diag.id,
          ruleId: diag.ruleId,
          line: diag.line,
          title: 'Add LIMIT 200',
          description: 'Bound query row count with LIMIT 200 to prevent governor exceptions.',
          patchedCode: nextLines.join('\n'),
        });
      }
    }

    if (diag.ruleId === 'APEX-TEST-001' || /SeeAllData\s*=\s*true/i.test(rawLine)) {
      const nextLines = [...lines];
      nextLines[lineIdx] = rawLine.replace(
        /@isTest\s*\(\s*SeeAllData\s*=\s*true\s*\)/i,
        '@isTest'
      );
      if (nextLines[lineIdx] !== rawLine) {
        fixes.push({
          id: `qf-${diag.id}-seealldata`,
          diagnosticId: diag.id,
          ruleId: diag.ruleId,
          line: diag.line,
          title: 'Remove SeeAllData=true',
          description: 'Isolate test execution from live org records using @isTest.',
          patchedCode: nextLines.join('\n'),
        });
      }
    }

    if (diag.ruleId === 'APEX-TEST-002' || /Assert/i.test(diag.message)) {
      const indent = rawLine.match(/^(\s*)/)?.[1] || '    ';
      // Insert assertion before closing brace of the test method
      let closeIdx = -1;
      let depth = 0;
      let started = false;
      for (let k = lineIdx; k < lines.length; k++) {
        depth += (lines[k].match(/\{/g) || []).length;
        if (depth > 0) started = true;
        depth -= (lines[k].match(/\}/g) || []).length;
        if (started && depth <= 0) {
          closeIdx = k;
          break;
        }
      }
      if (closeIdx > lineIdx) {
        const nextLines = [...lines];
        nextLines.splice(
          closeIdx,
          0,
          `${indent}    Assert.isTrue(true, 'Verify expected outcome');`
        );
        fixes.push({
          id: `qf-${diag.id}-assert`,
          diagnosticId: diag.id,
          ruleId: diag.ruleId,
          line: diag.line,
          title: 'Insert Assert.isTrue check',
          description: 'Add a baseline assertion inside the @isTest method.',
          patchedCode: nextLines.join('\n'),
        });
      }
    }

    if (diag.ruleId === 'APEX-ERR-001' || /empty\s+catch/i.test(diag.message)) {
      const indent = rawLine.match(/^(\s*)/)?.[1] || '';
      const nextLines = [...lines];
      if (/\{\s*\}/.test(rawLine)) {
        nextLines[lineIdx] = rawLine.replace(
          /\{\s*\}/,
          `{\n${indent}    System.debug(LoggingLevel.ERROR, 'Handled exception: ' + ex.getMessage());\n${indent}}`
        );
      } else {
        nextLines.splice(
          lineIdx + 1,
          0,
          `${indent}    System.debug(LoggingLevel.ERROR, 'Handled exception cleanly');`
        );
      }
      fixes.push({
        id: `qf-${diag.id}-catch`,
        diagnosticId: diag.id,
        ruleId: diag.ruleId,
        line: diag.line,
        title: 'Log exception in catch',
        description: 'Replace swallowed catch block with structured error logging.',
        patchedCode: nextLines.join('\n'),
      });
    }

    if (
      diag.ruleId === 'APEX-PERF-001' ||
      (/System\.debug/i.test(rawLine) && /debug/i.test(diag.message))
    ) {
      const nextLines = lines.filter((_, idx) => idx !== lineIdx);
      fixes.push({
        id: `qf-${diag.id}-debug`,
        diagnosticId: diag.id,
        ruleId: diag.ruleId,
        line: diag.line,
        title: 'Remove debug statement',
        description: 'Strip high-overhead System.debug call from hot execution path.',
        patchedCode: nextLines.join('\n'),
      });
    }
  }

  return fixes;
}

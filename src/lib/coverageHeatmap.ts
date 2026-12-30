import type { ApexTestRunResult } from './apexTypes';

export type CoverageLineStatus = 'covered' | 'uncovered' | 'non-executable';
export type CoverageHeatLevel = 'none' | 'uncovered' | 'cold' | 'warm' | 'hot';
export type HeatmapFilterMode = 'all' | 'covered' | 'uncovered' | 'hot';

export interface CoverageHeatmapLine {
  lineNumber: number;
  text: string;
  status: CoverageLineStatus;
  executionCount: number;
  heatLevel: CoverageHeatLevel;
  intensityNormalized: number;
}

export interface CoverageHeatmapSummary {
  hasCoverageData: boolean;
  testClassName: string | null;
  coveragePercent: number;
  coveredCount: number;
  uncoveredCount: number;
  executableCount: number;
  totalExecutions: number;
  maxHits: number;
  hotLineCount: number;
  lines: CoverageHeatmapLine[];
  hotspots: CoverageHeatmapLine[];
}

export function classifyHeatLevel(
  status: CoverageLineStatus,
  executionCount: number,
  maxHits: number
): CoverageHeatLevel {
  if (status === 'non-executable') return 'none';
  if (status === 'uncovered' || executionCount <= 0) return 'uncovered';
  if (executionCount >= 20 || (maxHits >= 6 && executionCount >= maxHits * 0.65)) {
    return 'hot';
  }
  if (executionCount >= 3 || (maxHits >= 4 && executionCount >= maxHits * 0.3)) {
    return 'warm';
  }
  return 'cold';
}

function computeFallbackExecutionCounts(
  codeLines: string[],
  coveredSet: Set<number>,
  methodCount: number
): Record<number, number> {
  const counts: Record<number, number> = {};
  const baseCalls = Math.max(1, methodCount);
  let loopDepth = 0;
  const loopEndDepths: number[] = [];
  let braceDepth = 0;

  for (let i = 0; i < codeLines.length; i++) {
    const lineNum = i + 1;
    const rawLine = codeLines[i] || '';
    const trimmed = rawLine.trim();
    const startsLoop = /^\s*(?:for|while)\s*\(/i.test(trimmed);

    if (coveredSet.has(lineNum)) {
      counts[lineNum] = loopDepth > 0 ? Math.max(baseCalls, 10 * loopDepth) : baseCalls;
    }

    const opens = (rawLine.match(/\{/g) || []).length;
    const closes = (rawLine.match(/\}/g) || []).length;
    if (startsLoop && opens > 0) {
      loopEndDepths.push(braceDepth);
      loopDepth++;
    }
    braceDepth += opens - closes;
    while (loopEndDepths.length > 0 && braceDepth <= loopEndDepths[loopEndDepths.length - 1]) {
      loopEndDepths.pop();
      loopDepth = Math.max(0, loopDepth - 1);
    }
  }

  return counts;
}

export function buildLineCoverageHeatmap(
  code: string,
  coveredLines: number[],
  uncoveredLines: number[],
  lineExecutionCounts?: Record<number, number>,
  testRun?: Pick<ApexTestRunResult, 'testClassName' | 'coveragePercent' | 'methods'> | null
): CoverageHeatmapSummary {
  const rawLines = code.split(/\r?\n/);
  const coveredSet = new Set(coveredLines);
  const uncoveredSet = new Set(uncoveredLines);
  const executableCount = coveredSet.size + uncoveredSet.size;
  const hasCoverageData = executableCount > 0 || Boolean(testRun);

  const hasExplicitCounts =
    lineExecutionCounts !== undefined && Object.keys(lineExecutionCounts).length > 0;

  const resolvedCounts = hasExplicitCounts
    ? lineExecutionCounts!
    : computeFallbackExecutionCounts(rawLines, coveredSet, testRun?.methods.length || 1);

  let maxHits = 0;
  let totalExecutions = 0;

  for (const lineNum of coveredSet) {
    const hits = Math.max(1, resolvedCounts[lineNum] ?? 1);
    totalExecutions += hits;
    if (hits > maxHits) maxHits = hits;
  }

  const logDenom = maxHits > 0 ? Math.log10(maxHits + 1) : 1;

  const lines: CoverageHeatmapLine[] = rawLines.map((text, idx) => {
    const lineNumber = idx + 1;
    const isCovered = coveredSet.has(lineNumber);
    const isUncovered = !isCovered && uncoveredSet.has(lineNumber);
    const status: CoverageLineStatus = isCovered
      ? 'covered'
      : isUncovered
        ? 'uncovered'
        : 'non-executable';
    const executionCount = isCovered ? Math.max(1, resolvedCounts[lineNumber] ?? 1) : 0;
    const heatLevel = classifyHeatLevel(status, executionCount, maxHits);
    const intensityNormalized =
      status === 'covered' && maxHits > 0
        ? Math.min(1, Math.max(0.15, Math.log10(executionCount + 1) / logDenom))
        : 0;

    return {
      lineNumber,
      text,
      status,
      executionCount,
      heatLevel,
      intensityNormalized,
    };
  });

  const hotLineCount = lines.filter((l) => l.heatLevel === 'hot').length;
  const hotspots = lines
    .filter((l) => l.status === 'covered' && l.executionCount > 0)
    .slice()
    .sort((a, b) => b.executionCount - a.executionCount || a.lineNumber - b.lineNumber)
    .slice(0, 5);

  const coveragePercent =
    testRun?.coveragePercent ??
    (executableCount > 0 ? Math.round((coveredSet.size / executableCount) * 100) : 0);

  return {
    hasCoverageData,
    testClassName: testRun?.testClassName ?? null,
    coveragePercent,
    coveredCount: coveredSet.size,
    uncoveredCount: uncoveredSet.size,
    executableCount,
    totalExecutions,
    maxHits,
    hotLineCount,
    lines,
    hotspots,
  };
}

export function filterHeatmapLines(
  lines: CoverageHeatmapLine[],
  filter: HeatmapFilterMode
): CoverageHeatmapLine[] {
  if (filter === 'all') return lines;
  if (filter === 'covered') return lines.filter((l) => l.status === 'covered');
  if (filter === 'uncovered') return lines.filter((l) => l.status === 'uncovered');
  return lines.filter((l) => l.heatLevel === 'hot' || l.heatLevel === 'warm');
}

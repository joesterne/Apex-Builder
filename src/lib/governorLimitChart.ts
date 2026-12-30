import type { ApexTestRunResult } from './apexTypes';

export const SOQL_GOVERNOR_LIMIT = 100;
export const DML_GOVERNOR_LIMIT = 150;

export interface CumulativeGovernorStepPoint {
  id: string;
  stepIndex: number;
  label: string;
  compactLabel: string;
  testClassName: string;
  methodName: string;
  stepSoql: number;
  stepDml: number;
  cumulativeSoql: number;
  cumulativeDml: number;
  soqlLimit: number;
  dmlLimit: number;
  soqlBreached: boolean;
  dmlBreached: boolean;
}

export interface GovernorTotalComparisonPoint {
  id: 'soql' | 'dml';
  metric: string;
  shortMetric: string;
  cumulativeUsed: number;
  peakSingleMethod: number;
  governorLimit: number;
  utilizationPercent: number;
  breached: boolean;
  warning: boolean;
}

export interface CumulativeGovernorChartSummary {
  steps: CumulativeGovernorStepPoint[];
  totalsComparison: GovernorTotalComparisonPoint[];
  cumulativeSoql: number;
  cumulativeDml: number;
  peakSoql: number;
  peakDml: number;
  soqlLimit: number;
  dmlLimit: number;
  soqlPercent: number;
  dmlPercent: number;
  hasAnyBreach: boolean;
  yAxisMax: number;
}

function truncateLabel(value: string, maxLen: number): string {
  if (value.length <= maxLen) return value;
  return `${value.slice(0, Math.max(1, maxLen - 1))}…`;
}

export function buildCumulativeGovernorChartData(
  testResults: ApexTestRunResult[]
): CumulativeGovernorChartSummary {
  const steps: CumulativeGovernorStepPoint[] = [];
  let runningSoql = 0;
  let runningDml = 0;
  let peakSoql = 0;
  let peakDml = 0;
  let soqlLimit = SOQL_GOVERNOR_LIMIT;
  let dmlLimit = DML_GOVERNOR_LIMIT;
  let stepIndex = 0;

  for (const suite of testResults) {
    for (const method of suite.methods) {
      stepIndex += 1;
      const stepSoql = Math.max(0, Number(method.governor?.soqlQueries ?? 0));
      const stepDml = Math.max(0, Number(method.governor?.dmlStatements ?? 0));
      if (method.governor?.soqlLimit && method.governor.soqlLimit > 0) {
        soqlLimit = method.governor.soqlLimit;
      }
      if (method.governor?.dmlLimit && method.governor.dmlLimit > 0) {
        dmlLimit = method.governor.dmlLimit;
      }

      runningSoql += stepSoql;
      runningDml += stepDml;
      peakSoql = Math.max(peakSoql, stepSoql);
      peakDml = Math.max(peakDml, stepDml);

      const methodDisplay = `${method.name}()`;
      steps.push({
        id: `${suite.testFileId}:${method.name}:${stepIndex}`,
        stepIndex,
        label: truncateLabel(methodDisplay, 13),
        compactLabel: `#${stepIndex}`,
        testClassName: suite.testClassName,
        methodName: method.name,
        stepSoql,
        stepDml,
        cumulativeSoql: runningSoql,
        cumulativeDml: runningDml,
        soqlLimit,
        dmlLimit,
        soqlBreached: runningSoql > soqlLimit,
        dmlBreached: runningDml > dmlLimit,
      });
    }
  }

  const soqlPercent = soqlLimit > 0 ? Math.round((runningSoql / soqlLimit) * 100) : 0;
  const dmlPercent = dmlLimit > 0 ? Math.round((runningDml / dmlLimit) * 100) : 0;

  const totalsComparison: GovernorTotalComparisonPoint[] = [
    {
      id: 'soql',
      metric: 'SOQL Queries',
      shortMetric: 'SOQL',
      cumulativeUsed: runningSoql,
      peakSingleMethod: peakSoql,
      governorLimit: soqlLimit,
      utilizationPercent: soqlPercent,
      breached: runningSoql > soqlLimit,
      warning: runningSoql <= soqlLimit && soqlPercent >= 70,
    },
    {
      id: 'dml',
      metric: 'DML Statements',
      shortMetric: 'DML',
      cumulativeUsed: runningDml,
      peakSingleMethod: peakDml,
      governorLimit: dmlLimit,
      utilizationPercent: dmlPercent,
      breached: runningDml > dmlLimit,
      warning: runningDml <= dmlLimit && dmlPercent >= 70,
    },
  ];

  const maxData = Math.max(runningSoql, runningDml, soqlLimit, dmlLimit);
  const yAxisMax = Math.ceil(maxData / 25) * 25 + 25;

  return {
    steps,
    totalsComparison,
    cumulativeSoql: runningSoql,
    cumulativeDml: runningDml,
    peakSoql,
    peakDml,
    soqlLimit,
    dmlLimit,
    soqlPercent,
    dmlPercent,
    hasAnyBreach: runningSoql > soqlLimit || runningDml > dmlLimit,
    yAxisMax,
  };
}

export interface GovernorHeadroomInfo {
  statusLabel: 'Breached' | 'Warning' | 'Nominal';
  deltaText: string;
}

export function formatGovernorHeadroom(used: number, limit: number): GovernorHeadroomInfo {
  const safeUsed = Math.max(0, Math.round(used));
  const safeLimit = Math.max(0, Math.round(limit));

  if (safeUsed > safeLimit) {
    return {
      statusLabel: 'Breached',
      deltaText: `+${safeUsed - safeLimit} over limit`,
    };
  }

  const pct = safeLimit > 0 ? Math.round((safeUsed / safeLimit) * 100) : 0;
  return {
    statusLabel: pct >= 70 ? 'Warning' : 'Nominal',
    deltaText: `${Math.max(0, safeLimit - safeUsed)} remaining`,
  };
}

export interface GovernorAnimationConfig {
  enabled: boolean;
  durationMs: number;
  primaryBeginMs: number;
  secondaryBeginMs: number;
  easing: 'ease-out';
}

export function getGovernorAnimationConfig(prefersReducedMotion: boolean): GovernorAnimationConfig {
  if (prefersReducedMotion) {
    return {
      enabled: false,
      durationMs: 0,
      primaryBeginMs: 0,
      secondaryBeginMs: 0,
      easing: 'ease-out',
    };
  }

  return {
    enabled: true,
    durationMs: 420,
    primaryBeginMs: 0,
    secondaryBeginMs: 90,
    easing: 'ease-out',
  };
}

export const DEFAULT_MIN_VISIBLE_STEPS = 2;

export interface GovernorZoomPanWindow {
  startIndex: number;
  endIndex: number;
  visibleCount: number;
  totalSteps: number;
  maxStartIndex: number;
  zoomPercent: number;
  isZoomed: boolean;
  canZoomIn: boolean;
  canZoomOut: boolean;
  canPanLeft: boolean;
  canPanRight: boolean;
  rangeLabel: string;
}

export function clampZoomWindow(
  totalSteps: number,
  startIndex: number,
  visibleCount: number,
  minVisible: number = DEFAULT_MIN_VISIBLE_STEPS
): GovernorZoomPanWindow {
  const safeTotal = Math.max(0, Math.floor(totalSteps));
  if (safeTotal === 0) {
    return {
      startIndex: 0,
      endIndex: 0,
      visibleCount: 0,
      totalSteps: 0,
      maxStartIndex: 0,
      zoomPercent: 100,
      isZoomed: false,
      canZoomIn: false,
      canZoomOut: false,
      canPanLeft: false,
      canPanRight: false,
      rangeLabel: '0 steps',
    };
  }

  const effectiveMin = Math.min(Math.max(1, Math.floor(minVisible)), safeTotal);
  const clampedVisible = Math.min(safeTotal, Math.max(effectiveMin, Math.floor(visibleCount || safeTotal)));
  const maxStartIndex = Math.max(0, safeTotal - clampedVisible);
  const clampedStart = Math.min(maxStartIndex, Math.max(0, Math.floor(startIndex)));
  const endIndex = clampedStart + clampedVisible - 1;
  const zoomPercent = Math.round((clampedVisible / safeTotal) * 100);
  const isZoomed = clampedVisible < safeTotal;

  return {
    startIndex: clampedStart,
    endIndex,
    visibleCount: clampedVisible,
    totalSteps: safeTotal,
    maxStartIndex,
    zoomPercent,
    isZoomed,
    canZoomIn: clampedVisible > effectiveMin,
    canZoomOut: clampedVisible < safeTotal,
    canPanLeft: clampedStart > 0,
    canPanRight: clampedStart < maxStartIndex,
    rangeLabel: `${clampedStart + 1}–${endIndex + 1} of ${safeTotal}`,
  };
}

export function zoomInWindow(
  totalSteps: number,
  startIndex: number,
  visibleCount: number,
  minVisible: number = DEFAULT_MIN_VISIBLE_STEPS
): GovernorZoomPanWindow {
  const current = clampZoomWindow(totalSteps, startIndex, visibleCount, minVisible);
  if (!current.canZoomIn) return current;

  const effectiveMin = Math.min(Math.max(1, Math.floor(minVisible)), current.totalSteps);
  const nextVisible =
    current.visibleCount > 6
      ? Math.max(effectiveMin, Math.round(current.visibleCount * 0.65))
      : Math.max(effectiveMin, current.visibleCount - 1);

  const centerOffset = Math.floor((current.visibleCount - nextVisible) / 2);
  return clampZoomWindow(
    current.totalSteps,
    current.startIndex + centerOffset,
    nextVisible,
    minVisible
  );
}

export function zoomOutWindow(
  totalSteps: number,
  startIndex: number,
  visibleCount: number,
  minVisible: number = DEFAULT_MIN_VISIBLE_STEPS
): GovernorZoomPanWindow {
  const current = clampZoomWindow(totalSteps, startIndex, visibleCount, minVisible);
  if (!current.canZoomOut) return current;

  const nextVisible = Math.min(
    current.totalSteps,
    Math.max(current.visibleCount + 1, Math.ceil(current.visibleCount * 1.5))
  );
  const centerOffset = Math.floor((nextVisible - current.visibleCount) / 2);
  return clampZoomWindow(
    current.totalSteps,
    current.startIndex - centerOffset,
    nextVisible,
    minVisible
  );
}

export function panWindow(
  totalSteps: number,
  startIndex: number,
  visibleCount: number,
  direction: 'left' | 'right' | 'start' | 'end',
  minVisible: number = DEFAULT_MIN_VISIBLE_STEPS
): GovernorZoomPanWindow {
  const current = clampZoomWindow(totalSteps, startIndex, visibleCount, minVisible);
  if (current.totalSteps === 0 || current.maxStartIndex === 0) return current;

  const stepSize = current.visibleCount <= 3 ? 1 : Math.max(1, Math.floor(current.visibleCount / 2));

  if (direction === 'start') {
    return clampZoomWindow(current.totalSteps, 0, current.visibleCount, minVisible);
  }
  if (direction === 'end') {
    return clampZoomWindow(current.totalSteps, current.maxStartIndex, current.visibleCount, minVisible);
  }
  if (direction === 'left') {
    return clampZoomWindow(current.totalSteps, current.startIndex - stepSize, current.visibleCount, minVisible);
  }
  return clampZoomWindow(current.totalSteps, current.startIndex + stepSize, current.visibleCount, minVisible);
}

export function computeSliceYAxisMax(
  visibleSteps: CumulativeGovernorStepPoint[],
  soqlLimit: number,
  dmlLimit: number,
  fitToVisible: boolean
): number {
  const maxStepVal = visibleSteps.reduce(
    (max, s) => Math.max(max, s.cumulativeSoql, s.cumulativeDml),
    0
  );

  if (fitToVisible) {
    const base = Math.max(5, maxStepVal);
    const increment = base <= 25 ? 5 : 25;
    return Math.ceil(base / increment) * increment + increment;
  }

  const maxWithLimits = Math.max(maxStepVal, soqlLimit, dmlLimit);
  return Math.ceil(maxWithLimits / 25) * 25 + 25;
}

import type { ApexTestRunResult, TestExecutionProgress } from './apexTypes';

export interface SuiteProgressMetrics {
  executionPercent: number;
  totalMethods: number;
  passedMethods: number;
  failedMethods: number;
  passRatePercent: number;
  averageCoveragePercent: number;
  meetsSalesforceDeployThreshold: boolean;
}

export function computeSuiteProgressMetrics(
  progress: TestExecutionProgress,
  results: ApexTestRunResult[]
): SuiteProgressMetrics {
  const executionPercent = progress.isRunning
    ? progress.totalClasses > 0
      ? Math.min(99, Math.round((progress.completedClasses / progress.totalClasses) * 100))
      : 0
    : results.length > 0
      ? 100
      : 0;

  const passedMethods = results.reduce((sum, r) => sum + r.passed, 0);
  const failedMethods = results.reduce((sum, r) => sum + r.failed, 0);
  const totalMethods = passedMethods + failedMethods;

  const passRatePercent =
    totalMethods > 0 ? Math.round((passedMethods / totalMethods) * 100) : 0;

  const averageCoveragePercent =
    results.length > 0
      ? Math.round(
          results.reduce((sum, r) => sum + r.coveragePercent, 0) / results.length
        )
      : 0;

  return {
    executionPercent,
    totalMethods,
    passedMethods,
    failedMethods,
    passRatePercent,
    averageCoveragePercent,
    meetsSalesforceDeployThreshold: averageCoveragePercent >= 75,
  };
}

export type CoverageTier = 'optimal' | 'warning' | 'critical';

export interface CoverageVisualState {
  tier: CoverageTier;
  clampedPercent: number;
  meetsThreshold: boolean;
  statusLabel: string;
  barFillClass: string;
  sweepGradientClass: string;
  pulseClass: string;
  burstRingClass: string;
  textColorClass: string;
  dotColorClass: string;
  dotPingClass: string;
  pulseDurationSec: number;
}

export function clampCoveragePercent(percent: number): number {
  if (!Number.isFinite(percent)) return 0;
  return Math.max(0, Math.min(100, Math.round(percent)));
}

export function getCoverageVisualState(
  coveragePercent: number,
  threshold = 75
): CoverageVisualState {
  const clampedPercent = clampCoveragePercent(coveragePercent);
  const meetsThreshold = clampedPercent >= threshold;

  if (clampedPercent >= Math.max(threshold + 10, 85)) {
    return {
      tier: 'optimal',
      clampedPercent,
      meetsThreshold,
      statusLabel: 'Deploy Ready',
      barFillClass: 'bg-emerald-500 dark:bg-emerald-400',
      sweepGradientClass: 'from-transparent via-emerald-100/75 to-transparent',
      pulseClass: 'coverage-pulse-optimal',
      burstRingClass: 'ring-2 ring-emerald-400/55 dark:ring-emerald-400/45',
      textColorClass: 'text-emerald-700 dark:text-emerald-400',
      dotColorClass: 'bg-emerald-500 dark:bg-emerald-400',
      dotPingClass: 'bg-emerald-400',
      pulseDurationSec: 2.6,
    };
  }

  if (meetsThreshold) {
    return {
      tier: 'warning',
      clampedPercent,
      meetsThreshold,
      statusLabel: 'Near 75% Floor',
      barFillClass: 'bg-amber-500 dark:bg-amber-400',
      sweepGradientClass: 'from-transparent via-amber-100/80 to-transparent',
      pulseClass: 'coverage-pulse-warning',
      burstRingClass: 'ring-2 ring-amber-400/65 dark:ring-amber-400/50',
      textColorClass: 'text-amber-700 dark:text-amber-400',
      dotColorClass: 'bg-amber-500 dark:bg-amber-400',
      dotPingClass: 'bg-amber-400',
      pulseDurationSec: 1.9,
    };
  }

  return {
    tier: 'critical',
    clampedPercent,
    meetsThreshold,
    statusLabel: 'Below 75% Min',
    barFillClass: 'bg-rose-500 dark:bg-rose-500',
    sweepGradientClass: 'from-transparent via-rose-100/80 to-transparent',
    pulseClass: 'coverage-pulse-critical',
    burstRingClass: 'ring-2 ring-rose-500/65 dark:ring-rose-400/55',
    textColorClass: 'text-rose-600 dark:text-rose-400',
    dotColorClass: 'bg-rose-500 dark:bg-rose-400',
    dotPingClass: 'bg-rose-400',
    pulseDurationSec: 1.3,
  };
}


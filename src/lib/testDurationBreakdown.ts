import type { ApexTestRunResult } from './apexTypes';

export type DurationBottleneckTier = 'slowest' | 'moderate' | 'fast';

export interface TestClassDurationEntry {
  rank: number;
  testFileId: string;
  testClassName: string;
  shortName: string;
  compactName: string;
  durationMs: number;
  sharePercent: number;
  methodCount: number;
  passed: number;
  failed: number;
  slowestMethodName: string | null;
  slowestMethodMs: number;
  tier: DurationBottleneckTier;
  barColor: string;
}

export interface TestExecutionBreakdownSummary {
  entries: TestClassDurationEntry[];
  totalDurationMs: number;
  averageDurationMs: number;
  slowestClass: TestClassDurationEntry | null;
  bottleneckCount: number;
}

export const TIER_COLORS: Record<DurationBottleneckTier, string> = {
  slowest: '#ef4444',
  moderate: '#f59e0b',
  fast: '#0ea5e9',
};

function shortenTestClassName(name: string, maxLen = 34): string {
  if (name.length <= maxLen) return name;
  return `${name.slice(0, maxLen - 1)}…`;
}

export function buildTestExecutionBreakdown(
  testResults: ApexTestRunResult[]
): TestExecutionBreakdownSummary {
  if (testResults.length === 0) {
    return {
      entries: [],
      totalDurationMs: 0,
      averageDurationMs: 0,
      slowestClass: null,
      bottleneckCount: 0,
    };
  }

  const sorted = [...testResults].sort((a, b) => {
    if (b.durationMs !== a.durationMs) return b.durationMs - a.durationMs;
    return a.testClassName.localeCompare(b.testClassName);
  });

  const totalDurationMs = sorted.reduce((sum, r) => sum + Math.max(0, r.durationMs), 0);
  const averageDurationMs = Math.round(totalDurationMs / sorted.length);
  const maxDurationMs = Math.max(0, sorted[0]?.durationMs ?? 0);

  const entries: TestClassDurationEntry[] = sorted.map((run, idx) => {
    const durationMs = Math.max(0, run.durationMs);
    const sharePercent =
      totalDurationMs > 0 ? Math.round((durationMs / totalDurationMs) * 100) : 0;

    let slowestMethodName: string | null = null;
    let slowestMethodMs = 0;
    for (const m of run.methods) {
      if (m.durationMs >= slowestMethodMs) {
        slowestMethodMs = m.durationMs;
        slowestMethodName = m.name;
      }
    }

    const isAbsoluteSlow = durationMs >= 250;
    const isTopOutlier =
      idx === 0 &&
      durationMs > 0 &&
      (sorted.length === 1
        ? durationMs >= 150
        : durationMs >= averageDurationMs * 1.5 || sharePercent >= 50);

    let tier: DurationBottleneckTier = 'fast';
    if (isAbsoluteSlow || isTopOutlier) {
      tier = 'slowest';
    } else if (durationMs >= 100 || (maxDurationMs > 0 && durationMs >= maxDurationMs * 0.4 && durationMs >= 50)) {
      tier = 'moderate';
    }

    return {
      rank: idx + 1,
      testFileId: run.testFileId,
      testClassName: run.testClassName,
      shortName: shortenTestClassName(run.testClassName),
      compactName: shortenTestClassName(run.testClassName, 19),
      durationMs,
      sharePercent,
      methodCount: run.methods.length,
      passed: run.passed,
      failed: run.failed,
      slowestMethodName,
      slowestMethodMs,
      tier,
      barColor: TIER_COLORS[tier],
    };
  });

  const bottleneckCount = entries.filter((e) => e.tier === 'slowest').length;

  return {
    entries,
    totalDurationMs,
    averageDurationMs,
    slowestClass: entries[0] ?? null,
    bottleneckCount,
  };
}

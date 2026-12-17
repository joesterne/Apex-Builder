import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTestExecutionBreakdown } from './testDurationBreakdown';
import type { ApexTestRunResult } from './apexTypes';

function makeRun(
  id: string,
  name: string,
  methods: Array<{ name: string; durationMs: number; status?: 'pass' | 'fail' }>
): ApexTestRunResult {
  const durationMs = methods.reduce((s, m) => s + m.durationMs, 0);
  const passed = methods.filter((m) => (m.status ?? 'pass') === 'pass').length;
  const failed = methods.length - passed;
  return {
    testFileId: id,
    testClassName: name,
    passed,
    failed,
    durationMs,
    coveragePercent: 88,
    coveredLines: [1, 2],
    uncoveredLines: [],
    executableLines: [1, 2],
    ranAt: '2026-12-17T06:00:00Z',
    methods: methods.map((m) => ({
      name: m.name,
      status: m.status ?? 'pass',
      durationMs: m.durationMs,
      assertionsPassed: 1,
      assertionsFailed: 0,
      governor: {
        soqlQueries: 1,
        soqlLimit: 100,
        dmlStatements: 1,
        dmlLimit: 150,
        dmlRows: 10,
        dmlRowsLimit: 10000,
        cpuTimeMs: m.durationMs,
        cpuLimitMs: 10000,
        heapKb: 24,
        heapLimitKb: 6000,
      },
      logs: [],
    })),
  };
}

test('returns empty summary cleanly when no test results exist', () => {
  const summary = buildTestExecutionBreakdown([]);
  assert.equal(summary.entries.length, 0);
  assert.equal(summary.totalDurationMs, 0);
  assert.equal(summary.averageDurationMs, 0);
  assert.equal(summary.slowestClass, null);
  assert.equal(summary.bottleneckCount, 0);
});

test('sorts test classes descending by duration and highlights slowest bottleneck', () => {
  const fastRun = makeRun('fast-1', 'AccountScoringServiceTest', [
    { name: 'testClassifyAccountsTiers', durationMs: 14 },
    { name: 'testEmptySetThrowsException', durationMs: 12 },
  ]);
  const slowRun = makeRun('slow-1', 'OpportunityDiscountHandlerTest', [
    { name: 'testEnterpriseDiscountApplied', durationMs: 12 },
    { name: 'testBulkOpportunitiesWithinLimits', durationMs: 372, status: 'fail' },
    { name: 'testNullAndEmptyHandling', durationMs: 12 },
  ]);
  const midRun = makeRun('mid-1', 'OrderIntegrationBatchTest', [
    { name: 'testBatchChunkExecution', durationMs: 135 },
  ]);

  const summary = buildTestExecutionBreakdown([fastRun, midRun, slowRun]);

  assert.equal(summary.totalDurationMs, 26 + 396 + 135);
  assert.equal(summary.slowestClass?.testClassName, 'OpportunityDiscountHandlerTest');
  assert.ok((summary.slowestClass?.compactName.length ?? 0) <= 19);
  assert.equal(summary.slowestClass?.tier, 'slowest');
  assert.equal(summary.slowestClass?.slowestMethodName, 'testBulkOpportunitiesWithinLimits');
  assert.equal(summary.slowestClass?.slowestMethodMs, 372);
  assert.equal(summary.bottleneckCount, 1);

  assert.deepEqual(
    summary.entries.map((e) => [e.rank, e.testClassName, e.tier]),
    [
      [1, 'OpportunityDiscountHandlerTest', 'slowest'],
      [2, 'OrderIntegrationBatchTest', 'moderate'],
      [3, 'AccountScoringServiceTest', 'fast'],
    ]
  );
  assert.equal(summary.entries[0].sharePercent, Math.round((396 / 557) * 100));
});

test('identifies top outlier cleanly even when all suites run under 250ms', () => {
  const a = makeRun('a', 'AlphaHelperTest', [{ name: 'testA', durationMs: 18 }]);
  const b = makeRun('b', 'BetaSyncTest', [{ name: 'testB', durationMs: 160 }]);
  const c = makeRun('c', 'GammaUtilTest', [{ name: 'testC', durationMs: 22 }]);

  const summary = buildTestExecutionBreakdown([a, b, c]);
  assert.equal(summary.entries[0].testClassName, 'BetaSyncTest');
  assert.equal(summary.entries[0].tier, 'slowest');
  assert.equal(summary.entries[1].tier, 'fast');
  assert.equal(summary.entries[2].tier, 'fast');
});

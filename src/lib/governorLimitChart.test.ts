import assert from 'node:assert/strict';
import test from 'node:test';
import { SEED_APEX_FILES } from './apexSeeds.ts';
import { runApexTestSuite } from './apexTestEngine.ts';
import type { ApexTestRunResult } from './apexTypes.ts';
import {
  buildCumulativeGovernorChartData,
  clampZoomWindow,
  computeSliceYAxisMax,
  DML_GOVERNOR_LIMIT,
  formatGovernorHeadroom,
  getGovernorAnimationConfig,
  panWindow,
  SOQL_GOVERNOR_LIMIT,
  zoomInWindow,
  zoomOutWindow,
} from './governorLimitChart.ts';

test('returns empty steps and zero cumulative totals when no test results exist', () => {
  const summary = buildCumulativeGovernorChartData([]);
  assert.equal(summary.steps.length, 0);
  assert.equal(summary.cumulativeSoql, 0);
  assert.equal(summary.cumulativeDml, 0);
  assert.equal(summary.soqlLimit, SOQL_GOVERNOR_LIMIT);
  assert.equal(summary.dmlLimit, DML_GOVERNOR_LIMIT);
  assert.equal(summary.hasAnyBreach, false);
  assert.equal(summary.totalsComparison.length, 2);
});

test('computes running cumulative SOQL and DML counts across executed seed test suites', () => {
  const testFiles = SEED_APEX_FILES.filter((f) => f.kind === 'test');
  const results = testFiles.map((tf) => runApexTestSuite(tf, SEED_APEX_FILES));

  const summary = buildCumulativeGovernorChartData(results);
  assert.ok(summary.steps.length >= 5);

  let prevSoql = 0;
  let prevDml = 0;
  for (const step of summary.steps) {
    assert.equal(step.cumulativeSoql, prevSoql + step.stepSoql);
    assert.equal(step.cumulativeDml, prevDml + step.stepDml);
    prevSoql = step.cumulativeSoql;
    prevDml = step.cumulativeDml;
  }

  assert.equal(summary.cumulativeSoql, prevSoql);
  assert.equal(summary.cumulativeDml, prevDml);
  assert.ok(summary.cumulativeSoql > SOQL_GOVERNOR_LIMIT);
  assert.equal(summary.hasAnyBreach, true);
});

test('flags DML governor limit breach accurately when cumulative DML exceeds 150', () => {
  const mockResults: ApexTestRunResult[] = [
    {
      testFileId: 't1',
      testClassName: 'BulkDmlTest',
      targetFileId: 'c1',
      targetFileName: 'BulkDmlService.cls',
      passed: 2,
      failed: 0,
      coveragePercent: 90,
      coveredLines: [1, 2],
      uncoveredLines: [],
      executableLines: [1, 2],
      lineExecutionCounts: { 1: 1, 2: 1 },
      durationMs: 42,
      ranAt: '2026-12-28T00:00:00Z',
      methods: [
        {
          name: 'testBatchOne',
          status: 'pass',
          durationMs: 20,
          assertionsPassed: 1,
          assertionsFailed: 0,
          logs: [],
          governor: {
            soqlQueries: 12,
            soqlLimit: 100,
            dmlStatements: 80,
            dmlLimit: 150,
            dmlRows: 200,
            dmlRowsLimit: 10000,
            cpuTimeMs: 40,
            cpuLimitMs: 10000,
            heapKb: 120,
            heapLimitKb: 6000,
          },
        },
        {
          name: 'testBatchTwo',
          status: 'pass',
          durationMs: 22,
          assertionsPassed: 1,
          assertionsFailed: 0,
          logs: [],
          governor: {
            soqlQueries: 8,
            soqlLimit: 100,
            dmlStatements: 95,
            dmlLimit: 150,
            dmlRows: 200,
            dmlRowsLimit: 10000,
            cpuTimeMs: 45,
            cpuLimitMs: 10000,
            heapKb: 130,
            heapLimitKb: 6000,
          },
        },
      ],
    },
  ];

  const summary = buildCumulativeGovernorChartData(mockResults);
  assert.equal(summary.cumulativeSoql, 20);
  assert.equal(summary.cumulativeDml, 175);
  assert.equal(summary.peakDml, 95);
  assert.equal(summary.steps[0].dmlBreached, false);
  assert.equal(summary.steps[1].dmlBreached, true);
  assert.equal(summary.totalsComparison[0].breached, false);
  assert.equal(summary.totalsComparison[1].breached, true);
  assert.ok(summary.yAxisMax >= 175);
});

test('formats governor headroom status and overage/remaining deltas accurately', () => {
  assert.deepEqual(formatGovernorHeadroom(20, 100), {
    statusLabel: 'Nominal',
    deltaText: '80 remaining',
  });
  assert.deepEqual(formatGovernorHeadroom(75, 100), {
    statusLabel: 'Warning',
    deltaText: '25 remaining',
  });
  assert.deepEqual(formatGovernorHeadroom(206, 100), {
    statusLabel: 'Breached',
    deltaText: '+106 over limit',
  });
});

test('returns staggered bar entrance timings when motion is allowed and disables under reduced motion', () => {
  const animated = getGovernorAnimationConfig(false);
  assert.equal(animated.enabled, true);
  assert.ok(animated.durationMs > 0);
  assert.ok(animated.secondaryBeginMs > animated.primaryBeginMs);

  const reduced = getGovernorAnimationConfig(true);
  assert.equal(reduced.enabled, false);
  assert.equal(reduced.durationMs, 0);
});

test('zoomInWindow, zoomOutWindow, and panWindow slice high-volume step arrays accurately', () => {
  const full = clampZoomWindow(20, 0, 20);
  assert.equal(full.isZoomed, false);
  assert.equal(full.canZoomOut, false);
  assert.equal(full.canZoomIn, true);
  assert.equal(full.rangeLabel, '1–20 of 20');

  const zoomed = zoomInWindow(20, full.startIndex, full.visibleCount);
  assert.equal(zoomed.isZoomed, true);
  assert.equal(zoomed.visibleCount, 13);
  assert.equal(zoomed.canZoomOut, true);
  assert.equal(zoomed.canPanLeft, true);
  assert.equal(zoomed.canPanRight, true);

  const pannedEnd = panWindow(20, zoomed.startIndex, zoomed.visibleCount, 'end');
  assert.equal(pannedEnd.endIndex, 19);
  assert.equal(pannedEnd.canPanRight, false);
  assert.equal(pannedEnd.canPanLeft, true);

  const pannedStart = panWindow(20, pannedEnd.startIndex, pannedEnd.visibleCount, 'start');
  assert.equal(pannedStart.startIndex, 0);
  assert.equal(pannedStart.canPanLeft, false);

  const backOut = zoomOutWindow(20, pannedStart.startIndex, pannedStart.visibleCount);
  assert.equal(backOut.visibleCount, 20);
  assert.equal(backOut.isZoomed, false);
});

test('computeSliceYAxisMax tightens Y domain for low-volume slices when fitToVisible is enabled', () => {
  const testFiles = SEED_APEX_FILES.filter((f) => f.kind === 'test');
  const results = testFiles.map((tf) => runApexTestSuite(tf, SEED_APEX_FILES));
  const summary = buildCumulativeGovernorChartData(results);

  const firstStepSlice = summary.steps.slice(0, 1);
  const tightY = computeSliceYAxisMax(firstStepSlice, 100, 150, true);
  const limitY = computeSliceYAxisMax(firstStepSlice, 100, 150, false);
  assert.ok(tightY <= 25);
  assert.ok(limitY >= 175);
});

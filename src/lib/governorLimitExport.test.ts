import assert from 'node:assert/strict';
import test from 'node:test';
import { SEED_APEX_FILES } from './apexSeeds.ts';
import { runApexTestSuite } from './apexTestEngine.ts';
import { buildCumulativeGovernorChartData } from './governorLimitChart.ts';
import {
  buildGovernorExportFilename,
  buildGovernorLimitExportPayload,
  formatGovernorExportJson,
} from './governorLimitExport.ts';

test('buildGovernorExportFilename formats deterministic view-scoped png and json names', () => {
  const fixedDate = new Date('2026-12-29T17:52:00.000Z');
  assert.equal(
    buildGovernorExportFilename('cumulative', 'json', fixedDate),
    'apexforge-governor-limits-cumulative-2026-12-29.json'
  );
  assert.equal(
    buildGovernorExportFilename('comparison', 'png', fixedDate),
    'apexforge-governor-limits-comparison-2026-12-29.png'
  );
});

test('buildGovernorLimitExportPayload serializes cumulative steps, totals comparison, and peak metrics', () => {
  const testFiles = SEED_APEX_FILES.filter((f) => f.kind === 'test');
  const results = testFiles.map((tf) => runApexTestSuite(tf, SEED_APEX_FILES));
  const summary = buildCumulativeGovernorChartData(results);

  const payload = buildGovernorLimitExportPayload({
    summary,
    viewMode: 'cumulative',
    activeFileName: 'OpportunityDiscountHandler.cls',
    exportedAt: '2026-12-29T17:52:00.000Z',
    peakGovernor: {
      soqlQueries: 201,
      soqlLimit: 100,
      dmlStatements: 1,
      dmlLimit: 150,
      dmlRows: 3,
      dmlRowsLimit: 10000,
      cpuTimeMs: 42,
      cpuLimitMs: 10000,
      heapKb: 180,
      heapLimitKb: 6000,
    },
  });

  assert.equal(payload.schemaVersion, '1.0');
  assert.equal(payload.exportedAt, '2026-12-29T17:52:00.000Z');
  assert.equal(payload.activeFile, 'OpportunityDiscountHandler.cls');
  assert.equal(payload.viewMode, 'cumulative');
  assert.equal(payload.cumulativeSummary.cumulativeSoql, summary.cumulativeSoql);
  assert.equal(payload.cumulativeSummary.soqlStatus, 'Breached');
  assert.equal(payload.cumulativeSummary.hasAnyBreach, true);
  assert.equal(payload.peakSingleTestMetrics?.soqlQueries, 201);
  assert.equal(payload.cumulativeSteps.length, summary.steps.length);
  assert.equal(payload.totalsComparison.length, 2);

  const parsed = JSON.parse(formatGovernorExportJson(payload));
  assert.equal(parsed.cumulativeSummary.cumulativeSoql, summary.cumulativeSoql);
  assert.equal(parsed.limits.dmlRows, 10000);
});

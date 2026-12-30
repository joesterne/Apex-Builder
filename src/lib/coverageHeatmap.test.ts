import test from 'node:test';
import assert from 'node:assert/strict';
import { SEED_APEX_FILES } from './apexSeeds';
import { runApexTestSuite } from './apexTestEngine';
import {
  buildLineCoverageHeatmap,
  classifyHeatLevel,
  filterHeatmapLines,
} from './coverageHeatmap';

test('runApexTestSuite tracks per-line execution counts with loop amplification', () => {
  const handler = SEED_APEX_FILES.find((f) => f.id === 'opp-discount-handler')!;
  const testFile = SEED_APEX_FILES.find((f) => f.id === 'opp-discount-handler-test')!;

  const runResult = runApexTestSuite(testFile, SEED_APEX_FILES);
  assert.ok(runResult.lineExecutionCounts, 'Expected lineExecutionCounts to be populated');

  const counts = runResult.lineExecutionCounts!;
  const lines = handler.code.split(/\r?\n/);
  const outerGuardLine = lines.findIndex((l) => l.includes('newOpps == null')) + 1;
  const innerLoopLine = lines.findIndex((l) => l.includes('Account parentAcc = [')) + 1;

  const innerLoopHits = counts[innerLoopLine] || 0;
  const outerGuardHits = counts[outerGuardLine] || 0;

  assert.ok(
    innerLoopHits >= 200,
    `Expected inner loop line (${innerLoopLine}) to record >= 200 executions, got ${innerLoopHits}`
  );
  assert.ok(
    innerLoopHits > outerGuardHits,
    `Expected loop body hits (${innerLoopHits}) to exceed outer method guard hits (${outerGuardHits})`
  );
});

test('buildLineCoverageHeatmap computes intensity, hotspots, and uncovered misses', () => {
  const code = [
    'public with sharing class DemoService {',
    '    // Comment line',
    '    public static void process(List<Account> accs) {',
    '        if (accs == null) return;',
    '        for (Account a : accs) {',
    '            a.Name = a.Name.trim();',
    '        }',
    '    }',
    '    public static void unusedBranch() {',
    '        System.debug(1);',
    '    }',
    '}',
  ].join('\n');

  const heatmap = buildLineCoverageHeatmap(
    code,
    [3, 4, 5, 6],
    [9, 10],
    { 3: 2, 4: 2, 5: 2, 6: 25 },
    { testClassName: 'DemoServiceTest', coveragePercent: 67, methods: [] }
  );

  assert.equal(heatmap.hasCoverageData, true);
  assert.equal(heatmap.coveredCount, 4);
  assert.equal(heatmap.uncoveredCount, 2);
  assert.equal(heatmap.maxHits, 25);
  assert.equal(heatmap.totalExecutions, 31);
  assert.equal(heatmap.hotLineCount, 1);
  assert.equal(heatmap.hotspots[0].lineNumber, 6);
  assert.equal(heatmap.hotspots[0].heatLevel, 'hot');

  const commentLine = heatmap.lines.find((l) => l.lineNumber === 2)!;
  assert.equal(commentLine.status, 'non-executable');
  assert.equal(commentLine.heatLevel, 'none');

  const missedLine = heatmap.lines.find((l) => l.lineNumber === 10)!;
  assert.equal(missedLine.status, 'uncovered');
  assert.equal(missedLine.executionCount, 0);
  assert.equal(missedLine.heatLevel, 'uncovered');

  assert.equal(filterHeatmapLines(heatmap.lines, 'uncovered').length, 2);
  assert.equal(filterHeatmapLines(heatmap.lines, 'covered').length, 4);
  assert.equal(filterHeatmapLines(heatmap.lines, 'hot').length, 1);
});

test('buildLineCoverageHeatmap synthesizes fallback counts when cached run lacks explicit map', () => {
  const sampleCode = [
    'public class Sample {',
    '    public static void run(List<Account> items) {',
    '        for (Account acc : items) {',
    '            acc.Description = \'x\';',
    '        }',
    '    }',
    '}',
  ].join('\n');

  const heatmap = buildLineCoverageHeatmap(sampleCode, [2, 3, 4], [], undefined, {
    testClassName: 'SampleTest',
    coveragePercent: 100,
    methods: [
      {
        name: 'testRun',
        status: 'pass',
        durationMs: 12,
        assertionsPassed: 1,
        assertionsFailed: 0,
        governor: {
          soqlQueries: 0,
          soqlLimit: 100,
          dmlStatements: 0,
          dmlLimit: 150,
          dmlRows: 0,
          dmlRowsLimit: 10000,
          cpuTimeMs: 12,
          cpuLimitMs: 10000,
          heapKb: 20,
          heapLimitKb: 6000,
        },
        logs: [],
      },
    ],
  });

  const loopBody = heatmap.lines.find((l) => l.lineNumber === 4)!;
  const methodHeader = heatmap.lines.find((l) => l.lineNumber === 2)!;
  assert.ok(loopBody.executionCount >= 10);
  assert.ok(loopBody.executionCount > methodHeader.executionCount);
  assert.equal(classifyHeatLevel('covered', 1, 200), 'cold');
  assert.equal(classifyHeatLevel('covered', 4, 200), 'warm');
  assert.equal(classifyHeatLevel('covered', 200, 200), 'hot');
});

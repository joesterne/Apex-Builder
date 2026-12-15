import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSuiteProgressMetrics } from './testRunnerProgress';
import type { ApexTestRunResult, TestExecutionProgress } from './apexTypes';

function makeMockRun(id: string, passed: number, failed: number, coverage: number): ApexTestRunResult {
  return {
    testFileId: id,
    testClassName: id,
    passed,
    failed,
    durationMs: 12,
    coveragePercent: coverage,
    coveredLines: [],
    uncoveredLines: [],
    executableLines: [],
    methods: [],
    ranAt: '2026-12-14T17:00:00Z',
  };
}

test('computes progressive execution percentage while running multi-class suite', () => {
  const progress: TestExecutionProgress = {
    isRunning: true,
    mode: 'all',
    totalClasses: 4,
    completedClasses: 2,
    currentClassName: 'BillingCalloutServiceTest.cls',
    runningTestFileIds: ['b', 'c'],
    lastRunSeq: 1,
  };

  const metrics = computeSuiteProgressMetrics(progress, [
    makeMockRun('a', 3, 0, 90),
    makeMockRun('d', 1, 1, 70),
  ]);

  assert.equal(metrics.executionPercent, 50);
  assert.equal(metrics.totalMethods, 5);
  assert.equal(metrics.passedMethods, 4);
  assert.equal(metrics.failedMethods, 1);
  assert.equal(metrics.passRatePercent, 80);
  assert.equal(metrics.averageCoveragePercent, 80);
  assert.equal(metrics.meetsSalesforceDeployThreshold, true);
});

test('marks 100% complete when idle with results and checks 75% Salesforce coverage threshold', () => {
  const idleProgress: TestExecutionProgress = {
    isRunning: false,
    mode: 'single',
    totalClasses: 1,
    completedClasses: 1,
    currentClassName: null,
    runningTestFileIds: [],
    lastRunSeq: 2,
  };

  const lowCovMetrics = computeSuiteProgressMetrics(idleProgress, [
    makeMockRun('a', 2, 0, 62),
  ]);

  assert.equal(lowCovMetrics.executionPercent, 100);
  assert.equal(lowCovMetrics.meetsSalesforceDeployThreshold, false);
});

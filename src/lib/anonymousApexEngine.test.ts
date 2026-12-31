import test from 'node:test';
import assert from 'node:assert/strict';
import { SEED_APEX_FILES } from './apexSeeds';
import { parseRawApexDebugLog } from './debugLogWaterfall';
import {
  ANONYMOUS_APEX_PRESETS,
  appendAnonymousHistory,
  createHistoryEntryFromResult,
  executeAnonymousApexLocally,
  normalizeLiveExecuteAnonymousResult,
} from './anonymousApexEngine';

test('executes default discount trace script locally and produces parseable debug waterfall log', () => {
  const preset = ANONYMOUS_APEX_PRESETS[0];
  const result = executeAnonymousApexLocally(preset.code, SEED_APEX_FILES);

  assert.equal(result.compiled, true);
  assert.equal(result.success, true);
  assert.equal(result.mode, 'local');
  assert.ok(result.governor.soqlQueries >= 1, 'should track SOQL query count');
  assert.equal(result.debugLines.length, 2);
  assert.ok(result.debugLines[0].includes('Accounts queried: 5'));
  assert.ok(result.debugLines[1].includes('Computed Net Amount: 68000'));

  const parsedTrace = parseRawApexDebugLog(result.rawLog, 'Anonymous Apex');
  assert.ok(parsedTrace.totalSoql >= 1);
  assert.equal(parsedTrace.debugCount, 2);
  assert.equal(parsedTrace.fatalError, null);
});

test('flags compile syntax errors cleanly without throwing', () => {
  const badCode = `Integer x = ;
System.debug('never runs');`;
  const result = executeAnonymousApexLocally(badCode, SEED_APEX_FILES);

  assert.equal(result.compiled, false);
  assert.equal(result.success, false);
  assert.equal(result.line, 1);
  assert.ok(result.compileProblem?.includes('Line 1'));
});

test('detects unbalanced braces as compile error', () => {
  const result = executeAnonymousApexLocally(`if (true) {\n  System.debug('open');`, SEED_APEX_FILES);
  assert.equal(result.compiled, false);
  assert.equal(result.success, false);
  assert.ok(result.compileProblem?.includes('closing brace'));
});

test('triggers System.LimitException when SOQL loop exceeds 100 queries', () => {
  const overflowPreset = ANONYMOUS_APEX_PRESETS.find((p) => p.id === 'governor-guard-test')!;
  const result = executeAnonymousApexLocally(overflowPreset.code, SEED_APEX_FILES);

  assert.equal(result.compiled, true);
  assert.equal(result.success, false);
  assert.ok(result.exceptionMessage?.includes('Too many SOQL queries: 101'));
  assert.equal(result.governor.soqlQueries, 101);

  const parsed = parseRawApexDebugLog(result.rawLog, 'Overflow Trace');
  assert.ok(parsed.fatalError?.includes('Too many SOQL queries: 101'));
});

test('tracks bulk DML statements and row counts accurately', () => {
  const bulkPreset = ANONYMOUS_APEX_PRESETS.find((p) => p.id === 'bulk-dml-demo')!;
  const result = executeAnonymousApexLocally(bulkPreset.code, SEED_APEX_FILES);

  assert.equal(result.compiled, true);
  assert.equal(result.success, true);
  assert.equal(result.governor.dmlStatements, 1);
  assert.equal(result.governor.dmlRows, 25);
  assert.ok(result.debugLines.some((l) => l.includes('Inserted Opportunity batch size: 25')));
});

test('normalizes live Salesforce Tooling executeAnonymous response with raw log extraction', () => {
  const liveRawLog = [
    '62.0 APEX_CODE,DEBUG',
    '10:00:00.000 (0)|EXECUTION_STARTED',
    '10:00:00.002 (2000000)|CODE_UNIT_STARTED|[EXTERNAL]|execute_anonymous_apex',
    '10:00:00.005 (5000000)|USER_DEBUG|[1]|DEBUG|Live Hello World',
    '10:00:00.010 (10000000)|LIMIT_USAGE_FOR_NS|(default)|',
    '  Number of SOQL queries: 3 out of 100',
    '  Number of DML statements: 1 out of 150',
    '  Number of DML rows: 4 out of 10000',
    '  Maximum CPU time: 42 out of 10000',
    '  Maximum heap size: 32768 out of 6144000',
    '10:00:00.012 (12000000)|CODE_UNIT_FINISHED|execute_anonymous_apex',
    '10:00:00.015 (15000000)|EXECUTION_FINISHED',
  ].join('\n');

  const normalized = normalizeLiveExecuteAnonymousResult({
    compiled: true,
    success: true,
    rawLog: liveRawLog,
    orgLabel: 'Sandbox QA',
    durationMs: 15,
  });

  assert.equal(normalized.mode, 'live');
  assert.equal(normalized.success, true);
  assert.deepEqual(normalized.debugLines, ['Live Hello World']);
  assert.equal(normalized.governor.soqlQueries, 3);
  assert.equal(normalized.governor.dmlStatements, 1);
  assert.equal(normalized.governor.dmlRows, 4);
  assert.equal(normalized.governor.cpuTimeMs, 42);
  assert.equal(normalized.governor.heapKb, 32);
});

test('caps execution history at 20 entries and keeps newest first', () => {
  let history = [] as ReturnType<typeof createHistoryEntryFromResult>[];
  for (let i = 0; i < 25; i++) {
    const res = executeAnonymousApexLocally(`System.debug('run ${i}');`, SEED_APEX_FILES);
    res.id = `run-${i}`;
    history = appendAnonymousHistory(history, createHistoryEntryFromResult(`System.debug('run ${i}');`, res));
  }
  assert.equal(history.length, 20);
  assert.equal(history[0].id, 'run-24');
});

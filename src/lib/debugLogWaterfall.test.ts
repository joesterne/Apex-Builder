import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTestMethodDebugTrace,
  collectExpandableNodeIds,
  flattenCallTree,
  parseRawApexDebugLog,
} from './debugLogWaterfall';
import { SEED_APEX_FILES } from './apexSeeds';
import { runApexTestSuite } from './apexTestEngine';

test('parseRawApexDebugLog parses nested units, methods, SOQL, DML, USER_DEBUG, and FATAL_ERROR', () => {
  const sampleLog = [
    '09:12:00.000 (1000000)|EXECUTION_STARTED',
    '09:12:00.001 (2000000)|CODE_UNIT_STARTED|[EXTERNAL]|OpportunityDiscountTrigger on Opportunity',
    '09:12:00.002 (3000000)|METHOD_ENTRY|[12]|OpportunityDiscountHandler.applyPartnerTiers',
    '09:12:00.005 (6000000)|SOQL_EXECUTE_BEGIN|[14]|Aggregations:0|SELECT Id, Rating FROM Account WHERE Id = :opp.AccountId',
    '09:12:00.012 (13000000)|SOQL_EXECUTE_END|[14]|Rows:1',
    '09:12:00.015 (16000000)|DML_BEGIN|[22]|Op:Update|Type:Opportunity|Rows:200',
    '09:12:00.024 (25000000)|DML_END|[22]',
    '09:12:00.025 (26000000)|USER_DEBUG|[24]|DEBUG|Processed batch successfully',
    '09:12:00.026 (27000000)|FATAL_ERROR|System.LimitException: Too many SOQL queries: 101',
    '09:12:00.027 (28000000)|METHOD_EXIT|[12]|OpportunityDiscountHandler.applyPartnerTiers',
    '09:12:00.028 (29000000)|CODE_UNIT_FINISHED|OpportunityDiscountTrigger on Opportunity',
    '09:12:00.029 (30000000)|LIMIT_USAGE_FOR_NS|(default)|Number of SOQL queries: 101 out of 100',
    '09:12:00.030 (31000000)|EXECUTION_FINISHED',
  ].join('\n');

  const summary = parseRawApexDebugLog(sampleLog, 'Batch Debug Log');
  assert.equal(summary.source, 'raw-log');
  assert.equal(summary.status, 'fail');
  assert.equal(summary.totalSoql, 101);
  assert.equal(summary.totalDml, 1);
  assert.equal(summary.totalDmlRows, 200);
  assert.equal(summary.debugCount, 1);
  assert.match(summary.fatalError || '', /LimitException/);

  const allExpandable = new Set(collectExpandableNodeIds(summary.root));
  const fullRows = flattenCallTree(summary.root, allExpandable, 'all');
  assert.ok(fullRows.length >= 6);

  const soqlDmlRows = flattenCallTree(summary.root, allExpandable, 'soql-dml');
  assert.ok(soqlDmlRows.some((r) => r.node.kind === 'soql'));
  assert.ok(soqlDmlRows.some((r) => r.node.kind === 'dml'));
  assert.equal(
    soqlDmlRows.some((r) => r.node.kind === 'debug'),
    false
  );
});

test('buildTestMethodDebugTrace builds structured waterfall and raw log text from test execution', () => {
  const testFile = SEED_APEX_FILES.find((f) => f.kind === 'test')!;
  const run = runApexTestSuite(testFile, SEED_APEX_FILES);
  const failingMethod = run.methods.find((m) => m.status === 'fail') || run.methods[0];

  const trace = buildTestMethodDebugTrace(run, failingMethod, SEED_APEX_FILES);
  assert.equal(trace.source, 'test-run');
  assert.ok(trace.totalDurationMs > 0);
  assert.ok(trace.root.children.length >= 1);
  assert.match(trace.rawLogText, /EXECUTION_STARTED/);
  assert.match(trace.rawLogText, /EXECUTION_FINISHED/);
});

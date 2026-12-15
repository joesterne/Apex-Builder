import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeDmlChunkPlan,
  DEFAULT_DML_CHUNK_CONFIG,
  generateDmlChunkingApex,
  generateDmlChunkingTestApex,
  recommendSafeDmlChunkConfig,
  type DmlChunkConfig,
} from './dmlChunking';

test('analyzeDmlChunkPlan flags synchronous governor limit violations on 25,000 records', () => {
  const plan = analyzeDmlChunkPlan(DEFAULT_DML_CHUNK_CONFIG);
  assert.equal(plan.risk, 'Limit Exceeded');
  assert.equal(plan.totalChunks, 125);
  assert.equal(plan.rowsPerTx, 25000);
  assert.ok(plan.warnings.some((w) => w.includes('10,000')));
});

test('recommendSafeDmlChunkConfig auto-tunes large volume DML to Queueable Chain with Safe status', () => {
  const safeConfig = recommendSafeDmlChunkConfig(DEFAULT_DML_CHUNK_CONFIG);
  assert.equal(safeConfig.txExecutionMode, 'queueable-chain');
  const plan = analyzeDmlChunkPlan(safeConfig);
  assert.equal(plan.risk, 'Safe');
  assert.ok(plan.rowsPerTx <= 10000);
  assert.ok(plan.dmlStatementsPerTx <= 150);
});

test('analyzeDmlChunkPlan clamps Batch Apex scope size at 2000 and warns clearly', () => {
  const batchConfig: DmlChunkConfig = {
    ...DEFAULT_DML_CHUNK_CONFIG,
    txExecutionMode: 'batch-apex',
    chunkSize: 5000,
  };
  const plan = analyzeDmlChunkPlan(batchConfig);
  assert.equal(plan.effectiveChunkSize, 2000);
  assert.ok(plan.warnings.some((w) => w.includes('2000')));
});

test('generateDmlChunkingApex emits mode-specific Apex with AccessLevel and partial-success handling', () => {
  const syncCode = generateDmlChunkingApex({
    ...DEFAULT_DML_CHUNK_CONFIG,
    totalRecords: 1000,
    operation: 'upsert',
    externalIdField: 'ERP_Id__c',
    accessLevel: 'USER_MODE',
  });
  assert.ok(syncCode.includes('public with sharing class DmlBatchChunker'));
  assert.ok(syncCode.includes('Database.upsert(chunk, Account.ERP_Id__c, false, AccessLevel.USER_MODE)'));
  assert.ok(syncCode.includes('Limits.getLimitDmlRows()'));

  const queueableCode = generateDmlChunkingApex({
    ...DEFAULT_DML_CHUNK_CONFIG,
    txExecutionMode: 'queueable-chain',
  });
  assert.ok(queueableCode.includes('implements Queueable'));
  assert.ok(queueableCode.includes('System.enqueueJob(new DmlBatchChunker('));

  const batchCode = generateDmlChunkingApex({
    ...DEFAULT_DML_CHUNK_CONFIG,
    txExecutionMode: 'batch-apex',
  });
  assert.ok(batchCode.includes('implements Database.Batchable<Account>, Database.Stateful'));
  assert.ok(batchCode.includes('Database.executeBatch(new DmlBatchChunker(records), safeScope)'));

  const testCode = generateDmlChunkingTestApex({
    ...DEFAULT_DML_CHUNK_CONFIG,
    txExecutionMode: 'queueable-chain',
  });
  assert.ok(testCode.includes('@isTest'));
  assert.ok(testCode.includes('DmlBatchChunkerTest'));
});

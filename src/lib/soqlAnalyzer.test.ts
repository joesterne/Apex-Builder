import test from 'node:test';
import assert from 'node:assert/strict';
import { SEED_APEX_FILES } from './apexSeeds';
import { analyzeSoqlStatic, extractAllWorkspaceSoql } from './soqlAnalyzer';

test('extracts SOQL queries across workspace files', () => {
  const queries = extractAllWorkspaceSoql(SEED_APEX_FILES);
  assert.ok(queries.length >= 2);
  assert.ok(queries.some((q) => q.fileName === 'OpportunityDiscountHandler.cls' && q.sobject === 'Account'));
  assert.ok(queries.some((q) => q.fileName === 'AccountScoringService.cls' && q.hasUserMode));
});

test('flags non-selective query with leading wildcard and missing WHERE/LIMIT', () => {
  const noWhere = analyzeSoqlStatic('SELECT Id, Name FROM Account');
  assert.equal(noWhere.selectivity, 'Non-Selective');
  assert.equal(noWhere.tableScanRisk, 'High');
  assert.ok(noWhere.findings.some((f) => f.id === 'missing-where'));

  const wildcard = analyzeSoqlStatic("SELECT Id, Name FROM Lead WHERE Email LIKE '%@gmail.com' AND Status != 'Closed'");
  assert.equal(wildcard.selectivity, 'Non-Selective');
  assert.equal(wildcard.tableScanRisk, 'High');
  assert.equal(wildcard.relationshipDepth, 0);
  assert.equal(wildcard.relationships.length, 0);
  assert.ok(wildcard.nonSelectiveFilters.length >= 2);
});

test('recognizes selective indexed query with WITH USER_MODE and LIMIT', () => {
  const selective = analyzeSoqlStatic(
    'SELECT Id, AnnualRevenue FROM Account WHERE Id IN :accountIds WITH USER_MODE LIMIT 200'
  );
  assert.equal(selective.selectivity, 'Selective');
  assert.equal(selective.tableScanRisk, 'Low');
  assert.equal(selective.hasUserMode, true);
  assert.equal(selective.limitValue, 200);
  assert.equal(selective.indexedFilters.length, 1);
});

test('inspects parent-to-child subqueries and child-to-parent dot relationships', () => {
  const relQuery = analyzeSoqlStatic(
    `SELECT Id, Name, Account.Owner.Name, (SELECT Id, Subject FROM Tasks)
     FROM Opportunity
     WHERE AccountId IN :accIds
     WITH USER_MODE
     LIMIT 100`
  );
  assert.equal(relQuery.subqueryCount, 1);
  assert.equal(relQuery.relationshipDepth, 2);
  assert.ok(relQuery.relationships.some((r) => r.kind === 'child-subquery' && r.path === 'Tasks'));
  assert.ok(relQuery.relationships.some((r) => r.kind === 'parent-lookup' && r.path === 'Account.Owner'));
});

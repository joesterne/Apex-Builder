import test from 'node:test';
import assert from 'node:assert/strict';
import { SEED_APEX_FILES } from './apexSeeds';
import {
  analyzeSoqlStatic,
  auditWorkspaceSoqlIndexes,
  extractAllWorkspaceSoql,
  recommendSoqlIndexes,
} from './soqlAnalyzer';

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

test('generates single-column and External ID custom index DDL for unindexed custom WHERE fields', () => {
  const report = recommendSoqlIndexes(
    "SELECT Id, Name FROM Case WHERE Region_Code__c = 'EMEA' LIMIT 200",
    { estimatedVolume: '2M+ records (Large Data Volume / LDV)' }
  );

  assert.equal(report.sobject, 'Case');
  assert.equal(report.volumeTier, 'ldv');
  assert.equal(report.overallPriority, 'Critical');
  assert.equal(report.unindexedPredicateCount, 1);
  assert.equal(report.recommendations.length, 1);

  const rec = report.recommendations[0];
  assert.equal(rec.targetSObject, 'Case');
  assert.deepEqual(rec.fields, ['Region_Code__c']);
  assert.equal(rec.externalIdEligible, true);
  assert.equal(rec.sqlDdl, 'CREATE INDEX idx_Case_Region_Code__c ON Case (Region_Code__c);');
  assert.match(rec.metadataXml, /<externalId>true<\/externalId>/);
  assert.match(report.combinedSqlDdl, /CREATE INDEX idx_Case_Region_Code__c ON Case \(Region_Code__c\);/);
});

test('suggests composite two-column custom index DDL for multiple unindexed AND predicates', () => {
  const report = recommendSoqlIndexes(
    "SELECT Id, Subject FROM Case WHERE Status__c = 'Open' AND Priority_Tier__c = 'P1' AND Region__c = 'NA'",
    { estimatedVolume: '500k+ records (Large Object)' }
  );

  assert.equal(report.unindexedPredicateCount, 3);
  const composite = report.recommendations.find((r) => r.eligibility === 'composite');
  assert.ok(composite, 'Expected a composite index recommendation');
  assert.deepEqual(composite.fields, ['Status__c', 'Priority_Tier__c']);
  assert.equal(
    composite.sqlDdl,
    'CREATE INDEX idx_Case_Status__c_Priority_Tier__c ON Case (Status__c, Priority_Tier__c);'
  );
  assert.match(composite.metadataXml, /TwoColumnDeterministicCustomIndex/);
});

test('returns zero custom index recommendations when WHERE already uses standard indexed fields', () => {
  const report = recommendSoqlIndexes(
    'SELECT Id, Name FROM Account WHERE Id IN :accountIds AND CreatedDate >= LAST_N_DAYS:90 LIMIT 200',
    { estimatedVolume: '2M+ records (Large Data Volume / LDV)' }
  );

  assert.equal(report.overallPriority, 'None');
  assert.equal(report.unindexedPredicateCount, 0);
  assert.equal(report.indexedPredicateCount, 2);
  assert.equal(report.recommendations.length, 0);
  assert.match(report.combinedSqlDdl, /No custom index DDL statements needed/i);
});

test('flags rewrite prerequisites for non-indexable operators and targets parent SObject for dot paths', () => {
  const report = recommendSoqlIndexes(
    "SELECT Id FROM Opportunity WHERE Email LIKE '%@gmail.com' AND Status != 'Closed' AND Account.Industry = 'Technology'",
    { estimatedVolume: '< 100k records (Standard Object)' }
  );

  const emailRec = report.recommendations.find((r) => r.fields[0] === 'Email');
  assert.ok(emailRec);
  assert.equal(emailRec.eligibility, 'rewrite-required');
  assert.match(emailRec.remediationNote || '', /trailing wildcard/i);

  const statusRec = report.recommendations.find((r) => r.fields[0] === 'Status');
  assert.ok(statusRec);
  assert.equal(statusRec.eligibility, 'rewrite-required');
  assert.match(statusRec.remediationNote || '', /positive IN/i);

  const parentRec = report.recommendations.find((r) => r.fields[0] === 'Industry');
  assert.ok(parentRec);
  assert.equal(parentRec.eligibility, 'parent-object');
  assert.equal(parentRec.targetSObject, 'Account');
  assert.equal(parentRec.sqlDdl, 'CREATE INDEX idx_Account_Industry ON Account (Industry);');
});

test('handles missing WHERE clause gracefully without invalid CREATE INDEX statements', () => {
  const report = recommendSoqlIndexes('SELECT Id, Name FROM Account');
  assert.equal(report.hasWhereClause, false);
  assert.equal(report.recommendations.length, 0);
  assert.match(report.summaryNote, /no WHERE clause/i);
  assert.doesNotMatch(report.combinedSqlDdl, /CREATE INDEX/);
});

test('audits workspace Apex files for unindexed SOQL queries', () => {
  const files = [
    ...SEED_APEX_FILES,
    {
      id: 'unindexed-test-cls',
      name: 'UnindexedBillingService.cls',
      kind: 'class' as const,
      apiVersion: '61.0',
      updatedAt: '2026-01-01T00:00:00Z',
      code: `public with sharing class UnindexedBillingService {
        public static List<Invoice__c> findOverdue() {
          return [SELECT Id, Name FROM Invoice__c WHERE Billing_Status__c = 'Overdue' WITH USER_MODE LIMIT 50];
        }
      }`,
    },
  ];

  const audit = auditWorkspaceSoqlIndexes(files, {
    estimatedVolume: '500k+ records (Large Object)',
  });
  const flagged = audit.filter((item) => item.report.recommendations.length > 0);
  assert.equal(flagged.length, 1);
  assert.equal(flagged[0].query.fileName, 'UnindexedBillingService.cls');
  assert.equal(
    flagged[0].report.recommendations[0].sqlDdl,
    'CREATE INDEX idx_Invoice__c_Billing_Status__c ON Invoice__c (Billing_Status__c);'
  );
});


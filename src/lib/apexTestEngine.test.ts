import test from 'node:test';
import assert from 'node:assert/strict';
import { runApexTestSuite } from './apexTestEngine';
import { SEED_APEX_FILES } from './apexSeeds';
import type { ApexFile } from './apexTypes';

test('trips governor limit on unbulkified OpportunityDiscountHandler bulk test', () => {
  const testFile = SEED_APEX_FILES.find((f) => f.id === 'opp-discount-handler-test');
  assert.ok(testFile);
  const result = runApexTestSuite(testFile, SEED_APEX_FILES);
  assert.equal(result.methods.length, 3);
  const bulkMethod = result.methods.find((m) => m.name === 'testBulkOpportunitiesWithinLimits');
  assert.ok(bulkMethod);
  assert.equal(bulkMethod.status, 'fail');
  assert.match(bulkMethod.message || '', /Too many SOQL queries/);
  assert.ok(bulkMethod.governor.soqlQueries > 100);
});

test('passes all tests once OpportunityDiscountHandler is bulkified', () => {
  const bulkifiedHandler: ApexFile = {
    id: 'opp-discount-handler',
    name: 'OpportunityDiscountHandler.cls',
    kind: 'class',
    apiVersion: '62.0',
    updatedAt: '2026-12-14T10:30:00Z',
    code: `public with sharing class OpportunityDiscountHandler {
    private static final Decimal ENTERPRISE_THRESHOLD = 100000;
    private static final Decimal ENTERPRISE_DISCOUNT = 15.0;
    private static final Decimal STANDARD_DISCOUNT = 5.0;

    public static void applyPartnerTiers(List<Opportunity> newOpps) {
        if (newOpps == null || newOpps.isEmpty()) {
            return;
        }
        Set<Id> accountIds = new Set<Id>();
        for (Opportunity opp : newOpps) {
            if (opp.AccountId != null) {
                accountIds.add(opp.AccountId);
            }
        }
        Map<Id, Account> accountMap = new Map<Id, Account>([
            SELECT Id, Industry, AnnualRevenue
            FROM Account
            WHERE Id IN :accountIds
            WITH USER_MODE
        ]);
        for (Opportunity opp : newOpps) {
            Account parentAcc = accountMap.get(opp.AccountId);
            if (parentAcc != null && parentAcc.AnnualRevenue != null && parentAcc.AnnualRevenue >= ENTERPRISE_THRESHOLD) {
                opp.Discount_Percent__c = ENTERPRISE_DISCOUNT;
            } else if (parentAcc != null) {
                opp.Discount_Percent__c = STANDARD_DISCOUNT;
            }
        }
    }

    public static Decimal calculateNetAmount(Opportunity opp) {
        if (opp == null || opp.Amount == null) {
            return 0;
        }
        Decimal discountPct = opp.Discount_Percent__c != null ? opp.Discount_Percent__c : 0;
        return opp.Amount * (1 - (discountPct / 100));
    }
}`
  };

  const files = SEED_APEX_FILES.map((f) => (f.id === 'opp-discount-handler' ? bulkifiedHandler : f));
  const testFile = files.find((f) => f.id === 'opp-discount-handler-test')!;
  const result = runApexTestSuite(testFile, files);
  assert.equal(result.failed, 0);
  assert.equal(result.passed, 3);
  assert.ok(result.coveragePercent >= 90);
});

test('passes AccountScoringServiceTest with high coverage', () => {
  const testFile = SEED_APEX_FILES.find((f) => f.id === 'account-scoring-service-test');
  assert.ok(testFile);
  const result = runApexTestSuite(testFile, SEED_APEX_FILES);
  assert.equal(result.failed, 0);
  assert.equal(result.passed, 2);
  assert.ok(result.coveragePercent >= 75);
});

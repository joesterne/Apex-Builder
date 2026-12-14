import type { ApexFile } from './apexTypes';

export const SEED_APEX_FILES: ApexFile[] = [
  {
    id: 'opp-discount-handler',
    name: 'OpportunityDiscountHandler.cls',
    kind: 'class',
    apiVersion: '62.0',
    updatedAt: '2026-12-14T10:15:00Z',
    code: `public with sharing class OpportunityDiscountHandler {
    private static final Decimal ENTERPRISE_THRESHOLD = 100000;
    private static final Decimal ENTERPRISE_DISCOUNT = 15.0;
    private static final Decimal STANDARD_DISCOUNT = 5.0;

    public static void applyPartnerTiers(List<Opportunity> newOpps) {
        if (newOpps == null || newOpps.isEmpty()) {
            return;
        }

        // Anti-pattern: SOQL inside a loop will hit the 100 SOQL limit in bulk runs
        for (Opportunity opp : newOpps) {
            if (opp.AccountId != null) {
                Account parentAcc = [
                    SELECT Id, Industry, AnnualRevenue
                    FROM Account
                    WHERE Id = :opp.AccountId
                    LIMIT 1
                ];
                if (parentAcc.AnnualRevenue != null && parentAcc.AnnualRevenue >= ENTERPRISE_THRESHOLD) {
                    opp.Discount_Percent__c = ENTERPRISE_DISCOUNT;
                } else {
                    opp.Discount_Percent__c = STANDARD_DISCOUNT;
                }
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
  },
  {
    id: 'opp-discount-trigger',
    name: 'OpportunityDiscountTrigger.trigger',
    kind: 'trigger',
    apiVersion: '62.0',
    updatedAt: '2026-12-14T10:10:00Z',
    code: `trigger OpportunityDiscountTrigger on Opportunity (before insert, before update) {
    if (Trigger.isBefore && (Trigger.isInsert || Trigger.isUpdate)) {
        OpportunityDiscountHandler.applyPartnerTiers(Trigger.new);
    }
}`
  },
  {
    id: 'opp-discount-handler-test',
    name: 'OpportunityDiscountHandlerTest.cls',
    kind: 'test',
    apiVersion: '62.0',
    targetFileId: 'opp-discount-handler',
    updatedAt: '2026-12-14T10:20:00Z',
    code: `@isTest
private class OpportunityDiscountHandlerTest {
    @testSetup
    static void setupTestData() {
        Account enterpriseAcc = new Account(
            Name = 'Acme Global Holdings',
            Industry = 'Technology',
            AnnualRevenue = 250000
        );
        Account smbAcc = new Account(
            Name = 'Summit Retail LLC',
            Industry = 'Retail',
            AnnualRevenue = 45000
        );
        insert new List<Account>{ enterpriseAcc, smbAcc };
    }

    @isTest
    static void testEnterpriseDiscountApplied() {
        Account enterpriseAcc = [SELECT Id FROM Account WHERE Name = 'Acme Global Holdings' LIMIT 1];
        Opportunity opp = new Opportunity(
            Name = 'Enterprise Renewal',
            StageName = 'Prospecting',
            CloseDate = Date.today().addDays(30),
            Amount = 50000,
            AccountId = enterpriseAcc.Id
        );

        Test.startTest();
        OpportunityDiscountHandler.applyPartnerTiers(new List<Opportunity>{ opp });
        Decimal netAmount = OpportunityDiscountHandler.calculateNetAmount(opp);
        Test.stopTest();

        Assert.areEqual(15.0, opp.Discount_Percent__c, 'Enterprise account should receive 15% discount');
        Assert.areEqual(42500.0, netAmount, 'Net amount should reflect 15% discount');
    }

    @isTest
    static void testBulkOpportunitiesWithinLimits() {
        Account smbAcc = [SELECT Id FROM Account WHERE Name = 'Summit Retail LLC' LIMIT 1];
        List<Opportunity> bulkOpps = new List<Opportunity>();
        for (Integer i = 0; i < 200; i++) {
            bulkOpps.add(new Opportunity(
                Name = 'Bulk Deal ' + i,
                StageName = 'Qualification',
                CloseDate = Date.today().addDays(15),
                Amount = 10000,
                AccountId = smbAcc.Id
            ));
        }

        Test.startTest();
        OpportunityDiscountHandler.applyPartnerTiers(bulkOpps);
        Test.stopTest();

        Assert.areEqual(5.0, bulkOpps[0].Discount_Percent__c, 'SMB bulk opportunities should receive 5% discount');
        Assert.areEqual(5.0, bulkOpps[199].Discount_Percent__c, 'Last record in batch should be updated');
    }

    @isTest
    static void testNullAndEmptyHandling() {
        Test.startTest();
        OpportunityDiscountHandler.applyPartnerTiers(null);
        OpportunityDiscountHandler.applyPartnerTiers(new List<Opportunity>());
        Decimal zeroNet = OpportunityDiscountHandler.calculateNetAmount(null);
        Test.stopTest();

        Assert.areEqual(0, zeroNet, 'Null opportunity should return 0 net amount');
    }
}`
  },
  {
    id: 'account-scoring-service',
    name: 'AccountScoringService.cls',
    kind: 'class',
    apiVersion: '62.0',
    updatedAt: '2026-12-14T09:50:00Z',
    code: `public with sharing class AccountScoringService {
    public class ScoringException extends Exception {}

    public static Map<Id, String> classifyAccounts(Set<Id> accountIds) {
        if (accountIds == null || accountIds.isEmpty()) {
            throw new ScoringException('Account ID set cannot be empty.');
        }

        Map<Id, String> tierMap = new Map<Id, String>();
        List<Account> accounts = [
            SELECT Id, AnnualRevenue, NumberOfEmployees
            FROM Account
            WHERE Id IN :accountIds
            WITH USER_MODE
        ];

        for (Account acc : accounts) {
            if (acc.AnnualRevenue != null && acc.AnnualRevenue >= 500000) {
                tierMap.put(acc.Id, 'Strategic');
            } else if (acc.NumberOfEmployees != null && acc.NumberOfEmployees >= 100) {
                tierMap.put(acc.Id, 'Mid-Market');
            } else {
                tierMap.put(acc.Id, 'Growth');
            }
        }
        return tierMap;
    }
}`
  },
  {
    id: 'account-scoring-service-test',
    name: 'AccountScoringServiceTest.cls',
    kind: 'test',
    apiVersion: '62.0',
    targetFileId: 'account-scoring-service',
    updatedAt: '2026-12-14T09:55:00Z',
    code: `@isTest
private class AccountScoringServiceTest {
    @isTest
    static void testClassifyAccountsTiers() {
        Account strategic = new Account(Name = 'Global Corp', AnnualRevenue = 1000000, NumberOfEmployees = 50);
        Account midMarket = new Account(Name = 'Regional Co', AnnualRevenue = 100000, NumberOfEmployees = 250);
        Account growth = new Account(Name = 'Startup Inc', AnnualRevenue = 25000, NumberOfEmployees = 12);
        insert new List<Account>{ strategic, midMarket, growth };

        Set<Id> ids = new Set<Id>{ strategic.Id, midMarket.Id, growth.Id };

        Test.startTest();
        Map<Id, String> tiers = AccountScoringService.classifyAccounts(ids);
        Test.stopTest();

        Assert.areEqual('Strategic', tiers.get(strategic.Id), 'High revenue classifies as Strategic');
        Assert.areEqual('Mid-Market', tiers.get(midMarket.Id), 'Employee count classifies as Mid-Market');
        Assert.areEqual('Growth', tiers.get(growth.Id), 'Default tier should be Growth');
    }

    @isTest
    static void testEmptySetThrowsException() {
        Boolean exceptionThrown = false;
        Test.startTest();
        try {
            AccountScoringService.classifyAccounts(new Set<Id>());
        } catch (AccountScoringService.ScoringException ex) {
            exceptionThrown = true;
        }
        Test.stopTest();

        Assert.isTrue(exceptionThrown, 'Expected ScoringException for empty ID set');
    }
}`
  }
];

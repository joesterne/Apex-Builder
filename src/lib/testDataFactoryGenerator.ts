import { validateApexIdentifier } from './apexFormatter';
import type { ApexFile } from './apexTypes';

export interface TestDataFactoryOptions {
  className: string;
  defaultBulkSize: number;
  defaultIndustry: string;
  defaultOpportunityStage: string;
  closeDateDaysOffset: number;
  enforceUserMode: boolean;
  includeFieldOverrides: boolean;
  includeHierarchyHelper: boolean;
}

export interface GeneratedTestDataFactoryResult {
  className: string;
  factoryFileName: string;
  testClassName: string;
  testFileName: string;
  factoryCode: string;
  testCode: string;
}

export const DEFAULT_TEST_DATA_FACTORY_OPTIONS: TestDataFactoryOptions = {
  className: 'TestDataFactory',
  defaultBulkSize: 200,
  defaultIndustry: 'Technology',
  defaultOpportunityStage: 'Prospecting',
  closeDateDaysOffset: 30,
  enforceUserMode: false,
  includeFieldOverrides: true,
  includeHierarchyHelper: true,
};

function sanitizeApexStringLiteral(value: string, fallback: string): string {
  const cleaned = value.replace(/['\\\r\n]/g, '').trim();
  return cleaned || fallback;
}

function sanitizeClassIdentifier(rawName: string): string {
  const stripped = rawName.replace(/\.cls$/i, '').trim();
  const check = validateApexIdentifier(stripped);
  return check.valid ? stripped : 'TestDataFactory';
}

export function generateApexTestDataFactory(
  options: TestDataFactoryOptions
): GeneratedTestDataFactoryResult {
  const className = sanitizeClassIdentifier(options.className);
  const testClassName = `${className}Test`;
  const bulkSize = Math.min(2000, Math.max(1, Math.round(options.defaultBulkSize || 200)));
  const closeDays = Math.min(3650, Math.max(1, Math.round(options.closeDateDaysOffset || 30)));
  const industry = sanitizeApexStringLiteral(options.defaultIndustry, 'Technology');
  const stageName = sanitizeApexStringLiteral(options.defaultOpportunityStage, 'Prospecting');

  const dmlInsertLine = (varName: string) =>
    options.enforceUserMode
      ? `Database.insert(${varName}, AccessLevel.USER_MODE);`
      : `insert ${varName};`;

  const applyOverridesHelper = options.includeFieldOverrides
    ? `
    private static void applyOverrides(SObject record, Map<Schema.SObjectField, Object> fieldOverrides) {
        if (fieldOverrides == null || fieldOverrides.isEmpty()) {
            return;
        }
        for (Schema.SObjectField fieldToken : fieldOverrides.keySet()) {
            record.put(fieldToken, fieldOverrides.get(fieldToken));
        }
    }
`
    : '';

  const accountOverrideOverload = options.includeFieldOverrides
    ? `
    public static List<Account> createAccounts(
        Integer recordCount,
        Map<Schema.SObjectField, Object> fieldOverrides,
        Boolean doInsert
    ) {
        Integer safeCount = recordCount != null && recordCount > 0 ? recordCount : DEFAULT_BULK_SIZE;
        List<Account> accounts = new List<Account>();
        for (Integer i = 0; i < safeCount; i++) {
            Account acc = new Account(
                Name = 'Test Account ' + String.valueOf(i + 1),
                Industry = DEFAULT_INDUSTRY,
                AnnualRevenue = 100000 + (i * 1000),
                NumberOfEmployees = 50 + i
            );
            applyOverrides(acc, fieldOverrides);
            accounts.add(acc);
        }
        if (doInsert && !accounts.isEmpty()) {
            ${dmlInsertLine('accounts')}
        }
        return accounts;
    }
`
    : '';

  const accountBody = options.includeFieldOverrides
    ? `return createAccounts(recordCount, null, doInsert);`
    : `Integer safeCount = recordCount != null && recordCount > 0 ? recordCount : DEFAULT_BULK_SIZE;
        List<Account> accounts = new List<Account>();
        for (Integer i = 0; i < safeCount; i++) {
            accounts.add(new Account(
                Name = 'Test Account ' + String.valueOf(i + 1),
                Industry = DEFAULT_INDUSTRY,
                AnnualRevenue = 100000 + (i * 1000),
                NumberOfEmployees = 50 + i
            ));
        }
        if (doInsert && !accounts.isEmpty()) {
            ${dmlInsertLine('accounts')}
        }
        return accounts;`;

  const contactOverrideOverload = options.includeFieldOverrides
    ? `
    public static List<Contact> createContacts(
        Integer recordCount,
        Id accountId,
        Map<Schema.SObjectField, Object> fieldOverrides,
        Boolean doInsert
    ) {
        Integer safeCount = recordCount != null && recordCount > 0 ? recordCount : DEFAULT_BULK_SIZE;
        List<Contact> contacts = new List<Contact>();
        for (Integer i = 0; i < safeCount; i++) {
            Contact con = new Contact(
                FirstName = 'Test',
                LastName = 'Contact ' + String.valueOf(i + 1),
                Email = 'test.contact.' + String.valueOf(i + 1) + '@example.test',
                Phone = '415-555-' + String.valueOf(1000 + Math.mod(i, 9000)),
                AccountId = accountId
            );
            applyOverrides(con, fieldOverrides);
            contacts.add(con);
        }
        if (doInsert && !contacts.isEmpty()) {
            ${dmlInsertLine('contacts')}
        }
        return contacts;
    }
`
    : '';

  const contactBody = options.includeFieldOverrides
    ? `return createContacts(recordCount, accountId, null, doInsert);`
    : `Integer safeCount = recordCount != null && recordCount > 0 ? recordCount : DEFAULT_BULK_SIZE;
        List<Contact> contacts = new List<Contact>();
        for (Integer i = 0; i < safeCount; i++) {
            contacts.add(new Contact(
                FirstName = 'Test',
                LastName = 'Contact ' + String.valueOf(i + 1),
                Email = 'test.contact.' + String.valueOf(i + 1) + '@example.test',
                Phone = '415-555-' + String.valueOf(1000 + Math.mod(i, 9000)),
                AccountId = accountId
            ));
        }
        if (doInsert && !contacts.isEmpty()) {
            ${dmlInsertLine('contacts')}
        }
        return contacts;`;

  const oppOverrideOverload = options.includeFieldOverrides
    ? `
    public static List<Opportunity> createOpportunities(
        Integer recordCount,
        Id accountId,
        Map<Schema.SObjectField, Object> fieldOverrides,
        Boolean doInsert
    ) {
        Integer safeCount = recordCount != null && recordCount > 0 ? recordCount : DEFAULT_BULK_SIZE;
        List<Opportunity> opportunities = new List<Opportunity>();
        Date defaultClose = Date.today().addDays(DEFAULT_CLOSE_OFFSET_DAYS);
        for (Integer i = 0; i < safeCount; i++) {
            Opportunity opp = new Opportunity(
                Name = 'Test Opportunity ' + String.valueOf(i + 1),
                StageName = DEFAULT_STAGE_NAME,
                CloseDate = defaultClose,
                Amount = 25000 + (i * 500),
                AccountId = accountId
            );
            applyOverrides(opp, fieldOverrides);
            opportunities.add(opp);
        }
        if (doInsert && !opportunities.isEmpty()) {
            ${dmlInsertLine('opportunities')}
        }
        return opportunities;
    }
`
    : '';

  const oppBody = options.includeFieldOverrides
    ? `return createOpportunities(recordCount, accountId, null, doInsert);`
    : `Integer safeCount = recordCount != null && recordCount > 0 ? recordCount : DEFAULT_BULK_SIZE;
        List<Opportunity> opportunities = new List<Opportunity>();
        Date defaultClose = Date.today().addDays(DEFAULT_CLOSE_OFFSET_DAYS);
        for (Integer i = 0; i < safeCount; i++) {
            opportunities.add(new Opportunity(
                Name = 'Test Opportunity ' + String.valueOf(i + 1),
                StageName = DEFAULT_STAGE_NAME,
                CloseDate = defaultClose,
                Amount = 25000 + (i * 500),
                AccountId = accountId
            ));
        }
        if (doInsert && !opportunities.isEmpty()) {
            ${dmlInsertLine('opportunities')}
        }
        return opportunities;`;

  const hierarchySection = options.includeHierarchyHelper
    ? `
    public class AccountBundle {
        public List<Account> accounts { get; private set; }
        public List<Contact> contacts { get; private set; }
        public List<Opportunity> opportunities { get; private set; }

        public AccountBundle(
            List<Account> accounts,
            List<Contact> contacts,
            List<Opportunity> opportunities
        ) {
            this.accounts = accounts;
            this.contacts = contacts;
            this.opportunities = opportunities;
        }
    }

    public static AccountBundle createAccountHierarchy(
        Integer accountCount,
        Integer contactsPerAccount,
        Integer oppsPerAccount,
        Boolean doInsert
    ) {
        List<Account> accounts = createAccounts(accountCount, true);
        List<Contact> contacts = createContactsForAccounts(accounts, contactsPerAccount, false);
        List<Opportunity> opportunities = createOpportunitiesForAccounts(accounts, oppsPerAccount, false);

        if (doInsert) {
            if (!contacts.isEmpty()) {
                ${dmlInsertLine('contacts')}
            }
            if (!opportunities.isEmpty()) {
                ${dmlInsertLine('opportunities')}
            }
        }
        return new AccountBundle(accounts, contacts, opportunities);
    }
`
    : '';

  const factoryCode = `@isTest
public class ${className} {
    public static final Integer DEFAULT_BULK_SIZE = ${bulkSize};
    public static final String DEFAULT_INDUSTRY = '${industry}';
    public static final String DEFAULT_STAGE_NAME = '${stageName}';
    public static final Integer DEFAULT_CLOSE_OFFSET_DAYS = ${closeDays};
${hierarchySection}
    public static Account createAccount(Boolean doInsert) {
        return createAccounts(1, doInsert)[0];
    }

    public static List<Account> createAccounts(Integer recordCount, Boolean doInsert) {
        ${accountBody}
    }
${accountOverrideOverload}
    public static Contact createContact(Id accountId, Boolean doInsert) {
        return createContacts(1, accountId, doInsert)[0];
    }

    public static List<Contact> createContacts(
        Integer recordCount,
        Id accountId,
        Boolean doInsert
    ) {
        ${contactBody}
    }
${contactOverrideOverload}
    public static List<Contact> createContactsForAccounts(
        List<Account> accounts,
        Integer contactsPerAccount,
        Boolean doInsert
    ) {
        List<Contact> allContacts = new List<Contact>();
        if (accounts == null || accounts.isEmpty()) {
            return allContacts;
        }
        Integer perAcc = contactsPerAccount != null && contactsPerAccount > 0 ? contactsPerAccount : 1;
        Integer seq = 0;
        for (Account acc : accounts) {
            for (Integer i = 0; i < perAcc; i++) {
                seq++;
                allContacts.add(new Contact(
                    FirstName = 'Bulk',
                    LastName = 'Contact ' + String.valueOf(seq),
                    Email = 'bulk.contact.' + String.valueOf(seq) + '@example.test',
                    AccountId = acc.Id
                ));
            }
        }
        if (doInsert && !allContacts.isEmpty()) {
            ${dmlInsertLine('allContacts')}
        }
        return allContacts;
    }

    public static Opportunity createOpportunity(Id accountId, Boolean doInsert) {
        return createOpportunities(1, accountId, doInsert)[0];
    }

    public static List<Opportunity> createOpportunities(
        Integer recordCount,
        Id accountId,
        Boolean doInsert
    ) {
        ${oppBody}
    }
${oppOverrideOverload}
    public static List<Opportunity> createOpportunitiesForAccounts(
        List<Account> accounts,
        Integer oppsPerAccount,
        Boolean doInsert
    ) {
        List<Opportunity> allOpps = new List<Opportunity>();
        if (accounts == null || accounts.isEmpty()) {
            return allOpps;
        }
        Integer perAcc = oppsPerAccount != null && oppsPerAccount > 0 ? oppsPerAccount : 1;
        Date defaultClose = Date.today().addDays(DEFAULT_CLOSE_OFFSET_DAYS);
        Integer seq = 0;
        for (Account acc : accounts) {
            for (Integer i = 0; i < perAcc; i++) {
                seq++;
                allOpps.add(new Opportunity(
                    Name = acc.Name + ' Deal ' + String.valueOf(i + 1),
                    StageName = DEFAULT_STAGE_NAME,
                    CloseDate = defaultClose,
                    Amount = 15000 + (seq * 250),
                    AccountId = acc.Id
                ));
            }
        }
        if (doInsert && !allOpps.isEmpty()) {
            ${dmlInsertLine('allOpps')}
        }
        return allOpps;
    }
${applyOverridesHelper}}`;

  const overrideTestMethod = options.includeFieldOverrides
    ? `
    @isTest
    static void testFieldOverridesCustomizeRecords() {
        Map<Schema.SObjectField, Object> accountOverrides = new Map<Schema.SObjectField, Object>{
            Account.Industry => 'Financial Services',
            Account.AnnualRevenue => 950000
        };
        Map<Schema.SObjectField, Object> contactOverrides = new Map<Schema.SObjectField, Object>{
            Contact.Department => 'Engineering'
        };
        Map<Schema.SObjectField, Object> oppOverrides = new Map<Schema.SObjectField, Object>{
            Opportunity.StageName => 'Qualification'
        };

        Test.startTest();
        List<Account> customAccounts = ${className}.createAccounts(5, accountOverrides, true);
        List<Contact> customContacts = ${className}.createContacts(5, customAccounts[0].Id, contactOverrides, true);
        List<Opportunity> customOpps = ${className}.createOpportunities(5, customAccounts[0].Id, oppOverrides, true);
        Test.stopTest();

        Assert.areEqual(5, customAccounts.size(), 'Should create 5 customized Accounts');
        Assert.areEqual('Financial Services', customAccounts[0].Industry, 'Custom Industry override should apply');
        Assert.areEqual(5, customContacts.size(), 'Should create 5 customized Contacts');
        Assert.areEqual(5, customOpps.size(), 'Should create 5 customized Opportunities');
    }
`
    : '';

  const hierarchyTestMethod = options.includeHierarchyHelper
    ? `
    @isTest
    static void testCreateAccountHierarchyBulk() {
        Test.startTest();
        ${className}.AccountBundle bundle = ${className}.createAccountHierarchy(25, 2, 2, true);
        Test.stopTest();

        Assert.areEqual(25, bundle.accounts.size(), 'Should create 25 Accounts');
        Assert.areEqual(50, bundle.contacts.size(), 'Should create 50 related Contacts');
        Assert.areEqual(50, bundle.opportunities.size(), 'Should create 50 related Opportunities');
    }
`
    : '';

  const testCode = `@isTest
private class ${testClassName} {
    @isTest
    static void testBulkAccountContactOpportunityCreation() {
        Test.startTest();
        List<Account> accounts = ${className}.createAccounts(${bulkSize}, true);
        List<Contact> contacts = ${className}.createContactsForAccounts(accounts, 1, true);
        List<Opportunity> opportunities = ${className}.createOpportunitiesForAccounts(accounts, 1, true);
        Test.stopTest();

        Assert.areEqual(${bulkSize}, accounts.size(), 'Should bulk insert ${bulkSize} Accounts');
        Assert.areEqual(${bulkSize}, contacts.size(), 'Should bulk insert related Contacts');
        Assert.areEqual(${bulkSize}, opportunities.size(), 'Should bulk insert related Opportunities');
        Assert.isTrue(Limits.getDmlStatements() <= 10, 'Factory methods must remain bulkified');
    }

    @isTest
    static void testInMemoryConstructionWithoutDml() {
        Test.startTest();
        Account unsavedAcc = ${className}.createAccount(false);
        Contact unsavedContact = ${className}.createContact(null, false);
        Opportunity unsavedOpp = ${className}.createOpportunity(null, false);
        List<Contact> unsavedContacts = ${className}.createContacts(20, null, false);
        List<Opportunity> unsavedOpps = ${className}.createOpportunities(20, null, false);
        Test.stopTest();

        Assert.isNull(unsavedAcc.Id, 'doInsert=false must not assign an Account Id');
        Assert.isNull(unsavedContact.Id, 'doInsert=false must not assign a Contact Id');
        Assert.isNull(unsavedOpp.Id, 'doInsert=false must not assign an Opportunity Id');
        Assert.areEqual(20, unsavedContacts.size(), 'Should build 20 in-memory Contacts');
        Assert.areEqual(20, unsavedOpps.size(), 'Should build 20 in-memory Opportunities');
    }
${overrideTestMethod}${hierarchyTestMethod}}`;

  return {
    className,
    factoryFileName: `${className}.cls`,
    testClassName,
    testFileName: `${testClassName}.cls`,
    factoryCode,
    testCode,
  };
}

export function buildTestDataFactoryApexFiles(
  options: TestDataFactoryOptions,
  timestamp = new Date().toISOString()
): { factoryFile: ApexFile; testFile: ApexFile } {
  const generated = generateApexTestDataFactory(options);
  const idSlug = generated.className.toLowerCase();

  const factoryFile: ApexFile = {
    id: `factory-${idSlug}`,
    name: generated.factoryFileName,
    kind: 'class',
    apiVersion: '62.0',
    updatedAt: timestamp,
    code: generated.factoryCode,
  };

  const testFile: ApexFile = {
    id: `factory-${idSlug}-test`,
    name: generated.testFileName,
    kind: 'test',
    targetFileId: factoryFile.id,
    apiVersion: '62.0',
    updatedAt: timestamp,
    code: generated.testCode,
  };

  return { factoryFile, testFile };
}

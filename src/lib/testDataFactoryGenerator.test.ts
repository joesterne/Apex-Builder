import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeApexFile } from './apexAnalyzer';
import { runApexTestSuite } from './apexTestEngine';
import { checkFileBulkification } from './bulkificationChecker';
import {
  buildTestDataFactoryApexFiles,
  DEFAULT_TEST_DATA_FACTORY_OPTIONS,
  generateApexTestDataFactory,
} from './testDataFactoryGenerator';

test('generates TestDataFactory.cls with bulk Account, Contact, and Opportunity methods', () => {
  const generated = generateApexTestDataFactory(DEFAULT_TEST_DATA_FACTORY_OPTIONS);
  assert.equal(generated.factoryFileName, 'TestDataFactory.cls');
  assert.equal(generated.testFileName, 'TestDataFactoryTest.cls');

  assert.match(generated.factoryCode, /@isTest\s+public class TestDataFactory/);
  assert.match(generated.factoryCode, /createAccount\s*\(/);
  assert.match(generated.factoryCode, /createAccounts\s*\(\s*Integer recordCount/);
  assert.match(generated.factoryCode, /createContact\s*\(/);
  assert.match(generated.factoryCode, /createContacts\s*\(/);
  assert.match(generated.factoryCode, /createContactsForAccounts\s*\(/);
  assert.match(generated.factoryCode, /createOpportunity\s*\(/);
  assert.match(generated.factoryCode, /createOpportunities\s*\(/);
  assert.match(generated.factoryCode, /createOpportunitiesForAccounts\s*\(/);
  assert.match(generated.factoryCode, /createAccountHierarchy\s*\(/);
  assert.match(generated.factoryCode, /Map<Schema\.SObjectField,\s*Object>/);
});

test('supports AccessLevel.USER_MODE DML, custom class names, and optional helpers', () => {
  const generated = generateApexTestDataFactory({
    ...DEFAULT_TEST_DATA_FACTORY_OPTIONS,
    className: 'CrmTestFactory.cls',
    defaultBulkSize: 500,
    defaultIndustry: 'Healthcare',
    defaultOpportunityStage: 'Qualification',
    closeDateDaysOffset: 45,
    enforceUserMode: true,
    includeFieldOverrides: false,
    includeHierarchyHelper: false,
  });

  assert.equal(generated.className, 'CrmTestFactory');
  assert.equal(generated.factoryFileName, 'CrmTestFactory.cls');
  assert.equal(generated.testFileName, 'CrmTestFactoryTest.cls');
  assert.match(generated.factoryCode, /DEFAULT_BULK_SIZE = 500/);
  assert.match(generated.factoryCode, /DEFAULT_INDUSTRY = 'Healthcare'/);
  assert.match(generated.factoryCode, /DEFAULT_STAGE_NAME = 'Qualification'/);
  assert.match(generated.factoryCode, /DEFAULT_CLOSE_OFFSET_DAYS = 45/);
  assert.match(generated.factoryCode, /Database\.insert\([^,]+,\s*AccessLevel\.USER_MODE\)/);
  assert.equal(generated.factoryCode.includes('AccountBundle'), false);
  assert.equal(generated.factoryCode.includes('applyOverrides'), false);
});

test('generated TestDataFactory passes static diagnostics, bulkification checks, and Apex test suite', () => {
  const { factoryFile, testFile } = buildTestDataFactoryApexFiles(
    DEFAULT_TEST_DATA_FACTORY_OPTIONS,
    '2026-12-17T07:00:00Z'
  );

  const staticDiags = analyzeApexFile(factoryFile);
  assert.equal(
    staticDiags.filter((d) => d.severity === 'error').length,
    0,
    'Factory utility must not trigger static analyzer errors'
  );

  const bulkReport = checkFileBulkification(factoryFile);
  assert.equal(
    bulkReport.findings.filter((f) => f.severity === 'error').length,
    0,
    'Factory utility must remain free of DML/SOQL inside loops'
  );

  const runResult = runApexTestSuite(testFile, [factoryFile, testFile]);
  assert.equal(runResult.failed, 0);
  assert.ok(runResult.passed >= 4);
});

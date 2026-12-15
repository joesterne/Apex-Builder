import test from 'node:test';
import assert from 'node:assert/strict';
import { runApexTestSuite } from './apexTestEngine';
import {
  detectIntegrationPatterns,
  generateTestStubForTarget,
  INTEGRATION_SAMPLE_TEMPLATES,
} from './testStubGenerator';
import type { ApexFile } from './apexTypes';

test('detects HTTP callout endpoints and methods in BillingCalloutService sample', () => {
  const billingSample = INTEGRATION_SAMPLE_TEMPLATES.find(
    (s) => s.id === 'billing-callout-sample'
  )!;
  const detection = detectIntegrationPatterns(billingSample.file);

  assert.equal(detection.hasHttpCallout, true);
  assert.equal(detection.hasQueryLocator, false);
  assert.equal(detection.detectedClassName, 'BillingCalloutService');
  assert.equal(detection.recommendedStubKind, 'http-callout');
  assert.deepEqual(detection.detectedEndpoints, ['callout:Billing_Gateway/v2/invoices']);
  assert.deepEqual(detection.detectedHttpMethods, ['POST']);
  assert.ok(detection.detectedPublicMethods.includes('syncInvoice'));
});

test('detects Database.QueryLocator and Database.AllowsCallouts on Batchable class', () => {
  const batchSample = INTEGRATION_SAMPLE_TEMPLATES.find(
    (s) => s.id === 'account-batch-callout-sample'
  )!;
  const detection = detectIntegrationPatterns(batchSample.file);

  assert.equal(detection.isBatchable, true);
  assert.equal(detection.hasQueryLocator, true);
  assert.equal(detection.allowsCallouts, true);
  assert.equal(detection.hasHttpCallout, true);
  assert.equal(detection.detectedQueryLocatorSObject, 'Account');
  assert.equal(detection.recommendedStubKind, 'batch-with-callout');
  assert.ok(detection.detectedQueryLocatorQuery?.includes('FROM Account'));
});

test('generates compilable HttpCalloutMock stub with Test.setMock and failure test', () => {
  const stub = generateTestStubForTarget({
    targetClassName: 'WebhookNotifierService',
    stubKind: 'http-callout',
    httpMethod: 'PUT',
    endpointPattern: 'callout:ERP_API/hooks',
    httpStatusCode: 201,
    httpResponseBody: '{"accepted":true}',
    includeNegativeCase: true,
  });

  assert.equal(stub.testClassName, 'WebhookNotifierServiceTest');
  assert.equal(stub.mockClassName, 'WebhookNotifierServiceHttpMock');
  assert.ok(stub.stubCode.includes('implements HttpCalloutMock'));
  assert.ok(stub.stubCode.includes('Test.setMock('));
  assert.ok(stub.stubCode.includes("'PUT'"));
  assert.ok(stub.stubCode.includes('testCalloutFailureHandling'));
});

test('generates Database.QueryLocator batch stub with @testSetup and 200-record chunk guard', () => {
  const stub = generateTestStubForTarget({
    targetClassName: 'ContactCleanupBatch',
    stubKind: 'query-locator',
    queryLocatorSObject: 'Contact',
    queryLocatorWhere: 'Email != null',
    batchSize: 200,
    includeNegativeCase: true,
  });

  assert.equal(stub.testClassName, 'ContactCleanupBatchTest');
  assert.ok(stub.stubCode.includes('@testSetup'));
  assert.ok(stub.stubCode.includes('Database.QueryLocator locator = batchJob.start(null);'));
  assert.ok(stub.stubCode.includes('Database.QueryLocatorIterator it = locator.iterator();'));
  assert.ok(stub.stubCode.includes('Database.executeBatch(batchJob, 200);'));
  assert.ok(stub.stubCode.includes('new Contact('));
  assert.ok(stub.stubCode.includes('testEmptyScopeGuard'));
});

test('runApexTestSuite validates HttpCalloutMock presence and tracks Batchable QueryLocator coverage', () => {
  const batchSample = INTEGRATION_SAMPLE_TEMPLATES.find(
    (s) => s.id === 'account-batch-callout-sample'
  )!.file;

  const detection = detectIntegrationPatterns(batchSample);
  const generated = generateTestStubForTarget({
    targetClassName: detection.detectedClassName,
    stubKind: 'batch-with-callout',
    detection,
    batchSize: 200,
    includeNegativeCase: true,
  });

  const generatedTestFile: ApexFile = {
    id: 'account-sync-batch-test',
    name: `${generated.testClassName}.cls`,
    kind: 'test',
    apiVersion: '62.0',
    targetFileId: batchSample.id,
    updatedAt: '2026-12-14T17:00:00Z',
    code: generated.stubCode,
  };

  const passRun = runApexTestSuite(generatedTestFile, [batchSample, generatedTestFile]);
  assert.equal(passRun.failed, 0);
  assert.ok(passRun.passed >= 2);
  assert.ok(passRun.coveragePercent >= 70);

  const unmockedTestFile: ApexFile = {
    ...generatedTestFile,
    id: 'unmocked-test',
    code: `@isTest
private class AccountSyncBatchTest {
    @isTest
    static void testMissingMockFails() {
        AccountSyncBatch batchJob = new AccountSyncBatch();
        Test.startTest();
        Database.executeBatch(batchJob, 200);
        Test.stopTest();
    }
}`,
  };

  const failRun = runApexTestSuite(unmockedTestFile, [batchSample, unmockedTestFile]);
  assert.equal(failRun.failed, 1);
  assert.ok(failRun.methods[0].message?.includes('System.CalloutException'));
});

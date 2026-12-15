import type {
  ApexFile,
  GeneratedStubResult,
  IntegrationDetection,
  StubGeneratorOptions,
  StubKind,
} from './apexTypes';

export const INTEGRATION_SAMPLE_TEMPLATES: Array<{
  id: string;
  label: string;
  kind: StubKind;
  file: ApexFile;
}> = [
  {
    id: 'billing-callout-sample',
    label: 'HTTP Callout Service (BillingCalloutService.cls)',
    kind: 'http-callout',
    file: {
      id: 'billing-callout-service',
      name: 'BillingCalloutService.cls',
      kind: 'class',
      apiVersion: '62.0',
      updatedAt: '2026-12-14T16:30:00Z',
      code: `public with sharing class BillingCalloutService {
    public class CalloutSyncException extends Exception {}

    public static String syncInvoice(Id accountId, Decimal amount) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Billing_Gateway/v2/invoices');
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(new Map<String, Object>{
            'accountId' => accountId,
            'amount' => amount
        }));

        Http http = new Http();
        HttpResponse res = http.send(req);
        if (res.getStatusCode() >= 200 && res.getStatusCode() < 300) {
            Map<String, Object> payload = (Map<String, Object>) JSON.deserializeUntyped(res.getBody());
            return String.valueOf(payload.get('invoiceId'));
        }
        throw new CalloutSyncException('Billing sync failed: HTTP ' + res.getStatusCode());
    }
}`,
    },
  },
  {
    id: 'account-batch-callout-sample',
    label: 'Batchable QueryLocator + Callout (AccountSyncBatch.cls)',
    kind: 'batch-with-callout',
    file: {
      id: 'account-sync-batch',
      name: 'AccountSyncBatch.cls',
      kind: 'class',
      apiVersion: '62.0',
      updatedAt: '2026-12-14T16:35:00Z',
      code: `public with sharing class AccountSyncBatch implements Database.Batchable<SObject>, Database.AllowsCallouts, Database.Stateful {
    public Integer processedCount = 0;

    public Database.QueryLocator start(Database.BatchableContext bc) {
        return Database.getQueryLocator([
            SELECT Id, Name, AnnualRevenue, Sync_Status__c
            FROM Account
            WHERE AnnualRevenue != null
            WITH USER_MODE
        ]);
    }

    public void execute(Database.BatchableContext bc, List<Account> scope) {
        if (scope == null || scope.isEmpty()) {
            return;
        }
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:CRM_Enrichment/v1/accounts/batch');
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setBody(JSON.serialize(scope));

        Http http = new Http();
        HttpResponse res = http.send(req);
        if (res.getStatusCode() == 200) {
            for (Account acc : scope) {
                acc.Sync_Status__c = 'Synced';
                processedCount++;
            }
            update as user scope;
        }
    }

    public void finish(Database.BatchableContext bc) {
        // Post-batch completion telemetry hook
    }
}`,
    },
  },
];

function stripApexComments(code: string): string {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\r\n]*/g, ' ');
}

export function detectIntegrationPatterns(
  fileOrCode: ApexFile | string,
  fallbackName = 'IntegrationService'
): IntegrationDetection {
  const rawCode = typeof fileOrCode === 'string' ? fileOrCode : fileOrCode.code;
  const rawFileName = typeof fileOrCode === 'string' ? fallbackName : fileOrCode.name;
  const cleanCode = stripApexComments(rawCode);

  const classMatch = cleanCode.match(/\bclass\s+([A-Za-z_][A-Za-z0-9_]*)\b/);
  const detectedClassName = classMatch
    ? classMatch[1]
    : rawFileName.replace(/\.(cls|trigger)$/i, '') || 'IntegrationService';

  const hasHttpCallout =
    /\bHttp(?:Request|Response)?\b/.test(cleanCode) ||
    /\.\s*setEndpoint\s*\(/.test(cleanCode) ||
    /@future\s*\(\s*callout\s*=\s*true\s*\)/i.test(cleanCode) ||
    /\bHttpCalloutMock\b/.test(cleanCode);

  const isBatchable = /\bDatabase\.Batchable\s*</i.test(cleanCode);
  const hasQueryLocator =
    /\bDatabase\.(?:QueryLocator|getQueryLocator)\b/i.test(cleanCode) || isBatchable;
  const allowsCallouts = /\bDatabase\.AllowsCallouts\b/i.test(cleanCode);

  // Extract setEndpoint literals
  const endpointMatches = [...cleanCode.matchAll(/\.\s*setEndpoint\s*\(\s*'([^']+)'/g)].map(
    (m) => m[1].trim()
  );
  const detectedEndpoints = Array.from(new Set(endpointMatches));

  // Extract setMethod literals
  const methodMatches = [...cleanCode.matchAll(/\.\s*setMethod\s*\(\s*'([A-Za-z]+)'/g)].map(
    (m) => m[1].toUpperCase()
  );
  const detectedHttpMethods = Array.from(new Set(methodMatches));

  // Extract QueryLocator SOQL query (inline [...] or string literal)
  let detectedQueryLocatorQuery: string | null = null;
  const inlineQlMatch = cleanCode.match(
    /Database\.getQueryLocator\s*\(\s*\[([\s\S]*?)\]\s*\)/i
  );
  if (inlineQlMatch) {
    detectedQueryLocatorQuery = inlineQlMatch[1].replace(/\s+/g, ' ').trim();
  } else {
    const stringQlMatch = cleanCode.match(
      /Database\.getQueryLocator\s*\(\s*'([^']+)'\s*\)/i
    );
    if (stringQlMatch) {
      detectedQueryLocatorQuery = stringQlMatch[1].replace(/\s+/g, ' ').trim();
    }
  }

  let detectedQueryLocatorSObject = 'Account';
  if (detectedQueryLocatorQuery) {
    const fromMatch = detectedQueryLocatorQuery.match(/\bFROM\s+([A-Za-z0-9_]+)\b/i);
    if (fromMatch) {
      detectedQueryLocatorSObject = fromMatch[1];
    }
  } else {
    const anyFromMatch = cleanCode.match(/\bFROM\s+([A-Za-z0-9_]+)\b/i);
    if (anyFromMatch && hasQueryLocator) {
      detectedQueryLocatorSObject = anyFromMatch[1];
    }
  }

  // Extract public/global method names (excluding constructors matching class name or start/execute/finish boilerplate if non-batch)
  const methodSigRegex =
    /\b(?:public|global)\s+(?:static\s+)?(?!class\b)[A-Za-z0-9_<>,\s.\[\]]+\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
  const detectedPublicMethods: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = methodSigRegex.exec(cleanCode)) !== null) {
    const name = m[1];
    if (name !== detectedClassName && !detectedPublicMethods.includes(name)) {
      detectedPublicMethods.push(name);
    }
  }

  let recommendedStubKind: StubKind | null = null;
  if (hasQueryLocator && (allowsCallouts || hasHttpCallout)) {
    recommendedStubKind = 'batch-with-callout';
  } else if (hasQueryLocator) {
    recommendedStubKind = 'query-locator';
  } else if (hasHttpCallout) {
    recommendedStubKind = 'http-callout';
  }

  return {
    hasHttpCallout,
    hasQueryLocator,
    isBatchable,
    allowsCallouts,
    detectedClassName,
    detectedEndpoints,
    detectedHttpMethods,
    detectedQueryLocatorSObject,
    detectedQueryLocatorQuery,
    detectedPublicMethods,
    recommendedStubKind,
  };
}

function escapeApexSingleQuotes(raw: string): string {
  return raw.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function buildSObjectFixtureBlock(sobject: string, countVar: string, batchSize: number): string {
  const safeSObj = sobject.trim() || 'Account';
  const clamped = Math.max(1, Math.min(200, batchSize));

  if (/^Account$/i.test(safeSObj)) {
    return `        List<Account> records = new List<Account>();
        for (Integer ${countVar} = 0; ${countVar} < ${clamped}; ${countVar}++) {
            records.add(new Account(
                Name = 'Stub Test Account ' + ${countVar},
                AnnualRevenue = 100000
            ));
        }
        insert records;`;
  }

  if (/^Contact$/i.test(safeSObj)) {
    return `        Account parentAcc = new Account(Name = 'Stub Parent Account');
        insert parentAcc;
        List<Contact> records = new List<Contact>();
        for (Integer ${countVar} = 0; ${countVar} < ${clamped}; ${countVar}++) {
            records.add(new Contact(
                FirstName = 'Test',
                LastName = 'Contact ' + ${countVar},
                Email = 'stub' + ${countVar} + '@example.com',
                AccountId = parentAcc.Id
            ));
        }
        insert records;`;
  }

  if (/^Opportunity$/i.test(safeSObj)) {
    return `        Account parentAcc = new Account(Name = 'Stub Parent Account');
        insert parentAcc;
        List<Opportunity> records = new List<Opportunity>();
        for (Integer ${countVar} = 0; ${countVar} < ${clamped}; ${countVar}++) {
            records.add(new Opportunity(
                Name = 'Stub Opportunity ' + ${countVar},
                StageName = 'Prospecting',
                CloseDate = Date.today().addDays(30),
                Amount = 50000,
                AccountId = parentAcc.Id
            ));
        }
        insert records;`;
  }

  if (/^Lead$/i.test(safeSObj)) {
    return `        List<Lead> records = new List<Lead>();
        for (Integer ${countVar} = 0; ${countVar} < ${clamped}; ${countVar}++) {
            records.add(new Lead(
                FirstName = 'Test',
                LastName = 'Lead ' + ${countVar},
                Company = 'Stub Company ' + ${countVar},
                Status = 'Open - Not Contacted'
            ));
        }
        insert records;`;
  }

  if (/^Case$/i.test(safeSObj)) {
    return `        List<Case> records = new List<Case>();
        for (Integer ${countVar} = 0; ${countVar} < ${clamped}; ${countVar}++) {
            records.add(new Case(
                Subject = 'Stub Support Case ' + ${countVar},
                Status = 'New',
                Origin = 'Web'
            ));
        }
        insert records;`;
  }

  return `        List<${safeSObj}> records = new List<${safeSObj}>();
        for (Integer ${countVar} = 0; ${countVar} < ${clamped}; ${countVar}++) {
            records.add(new ${safeSObj}(
                Name = 'Stub ${safeSObj} ' + ${countVar}
            ));
        }
        insert records;`;
}

function buildMockCalloutInnerClass(
  mockClassName: string,
  endpointPattern: string,
  httpMethod: string,
  statusCode: number,
  responseBody: string
): string {
  const escapedEndpoint = escapeApexSingleQuotes(endpointPattern || 'callout:External_API');
  const escapedBody = escapeApexSingleQuotes(responseBody || '{"status":"ok"}');
  const normalizedMethod = (httpMethod || 'POST').toUpperCase();

  return `    @isTest
    public class ${mockClassName} implements HttpCalloutMock {
        private Integer statusCode;
        private String responseBody;
        private String expectedMethod;

        public ${mockClassName}(Integer statusCode, String responseBody, String expectedMethod) {
            this.statusCode = statusCode;
            this.responseBody = responseBody;
            this.expectedMethod = expectedMethod;
        }

        public HTTPResponse respond(HTTPRequest req) {
            Assert.isNotNull(req.getEndpoint(), 'Outgoing HttpRequest must specify an endpoint');
            Assert.isTrue(
                req.getEndpoint().contains('${escapedEndpoint}') || '${escapedEndpoint}' == '*',
                'Unexpected endpoint invoked: ' + req.getEndpoint()
            );
            Assert.areEqual(this.expectedMethod, req.getMethod(), 'HTTP method mismatch');

            HttpResponse res = new HttpResponse();
            res.setHeader('Content-Type', 'application/json');
            res.setStatusCode(this.statusCode);
            res.setBody(this.responseBody);
            return res;
        }
    }`;
}

export function generateTestStubForTarget(options: StubGeneratorOptions): GeneratedStubResult {
  const targetClass =
    options.targetClassName.replace(/\.(cls|trigger)$/i, '').trim() || 'IntegrationService';
  const testClassName = targetClass.endsWith('Test') ? targetClass : `${targetClass}Test`;
  const mockClassName = `${targetClass}HttpMock`;

  const endpointPattern =
    options.endpointPattern?.trim() ||
    options.detection?.detectedEndpoints[0] ||
    'callout:External_API/v1/sync';
  const httpMethod = (
    options.httpMethod?.trim() ||
    options.detection?.detectedHttpMethods[0] ||
    'POST'
  ).toUpperCase();
  const statusCode = options.httpStatusCode ?? 200;
  const responseBody =
    options.httpResponseBody?.trim() ||
    (options.stubKind === 'http-callout'
      ? '{"invoiceId":"INV-9001","status":"synced"}'
      : '{"status":"ok","processed":true}');

  const sobject =
    options.queryLocatorSObject?.trim() ||
    options.detection?.detectedQueryLocatorSObject ||
    'Account';
  const batchSize = Math.max(1, Math.min(200, options.batchSize ?? 200));
  const includeNegativeCase = options.includeNegativeCase ?? true;

  const primaryMethod =
    options.detection?.detectedPublicMethods.find(
      (name) => !['start', 'execute', 'finish'].includes(name.toLowerCase())
    ) || 'invokeIntegration';

  if (options.stubKind === 'http-callout') {
    const mockBlock = buildMockCalloutInnerClass(
      mockClassName,
      endpointPattern,
      httpMethod,
      statusCode,
      responseBody
    );

    const negativeMethodBlock = includeNegativeCase
      ? `

    @isTest
    static void testCalloutFailureHandling() {
        Test.setMock(
            HttpCalloutMock.class,
            new ${mockClassName}(500, '{"error":"Upstream unavailable"}', '${httpMethod}')
        );

        Boolean errorHandled = false;
        Test.startTest();
        try {
            // Replace arguments with the target signature for ${targetClass}.${primaryMethod}
            ${targetClass}.${primaryMethod}(null, 0);
        } catch (Exception ex) {
            errorHandled = true;
        }
        Test.stopTest();

        Assert.isTrue(errorHandled, 'HTTP 500 error response should be caught or thrown cleanly');
    }`
      : '';

    const stubCode = `@isTest
private class ${testClassName} {
${mockBlock}

    @isTest
    static void testCalloutSuccessResponse() {
        Test.setMock(
            HttpCalloutMock.class,
            new ${mockClassName}(${statusCode}, '${escapeApexSingleQuotes(responseBody)}', '${httpMethod}')
        );

        Account testAcc = new Account(Name = 'Stub Callout Account');
        insert testAcc;

        Test.startTest();
        // Verify ${targetClass}.${primaryMethod} executes with HttpCalloutMock registered
        String result = String.valueOf(${targetClass}.${primaryMethod}(testAcc.Id, 250.00));
        Test.stopTest();

        Assert.isNotNull(result, 'Callout response payload should not be null');
    }${negativeMethodBlock}
}`;

    return {
      stubKind: 'http-callout',
      mockClassName,
      testClassName,
      stubCode,
      notes: [
        `Implements HttpCalloutMock (${mockClassName}) asserting endpoint contains "${endpointPattern}" and HTTP method "${httpMethod}".`,
        `Registers mock via Test.setMock(HttpCalloutMock.class, ...) before Test.startTest() / Test.stopTest().`,
        ...(includeNegativeCase
          ? ['Includes HTTP 500 failure-path test method to cover non-2xx exception branches.']
          : []),
      ],
    };
  }

  const fixtureBlock = buildSObjectFixtureBlock(sobject, 'i', batchSize);
  const queryPreviewComment = options.queryLocatorWhere?.trim()
    ? `        // Seeded ${batchSize} ${sobject} records satisfying: WHERE ${options.queryLocatorWhere.trim()}`
    : `        // Seeded ${batchSize} ${sobject} records for single-chunk batch execution`;

  if (options.stubKind === 'query-locator') {
    const emptyScopeBlock = includeNegativeCase
      ? `

    @isTest
    static void testEmptyScopeGuard() {
        ${targetClass} batchJob = new ${targetClass}();

        Test.startTest();
        batchJob.execute(null, new List<${sobject}>());
        Test.stopTest();

        Assert.isTrue(true, 'Empty batch scope should exit cleanly without throwing');
    }`
      : '';

    const stubCode = `@isTest
private class ${testClassName} {
    @testSetup
    static void setupTestData() {
${queryPreviewComment}
${fixtureBlock}
    }

    @isTest
    static void testQueryLocatorAndBatchExecution() {
        ${targetClass} batchJob = new ${targetClass}();

        Test.startTest();
        Database.QueryLocator locator = batchJob.start(null);
        Database.QueryLocatorIterator it = locator.iterator();
        Assert.isTrue(it.hasNext(), 'QueryLocator must yield seeded ${sobject} test records');

        Id jobId = Database.executeBatch(batchJob, ${batchSize});
        Test.stopTest();

        AsyncApexJob jobRecord = [
            SELECT Id, Status, NumberOfErrors
            FROM AsyncApexJob
            WHERE Id = :jobId
            LIMIT 1
        ];
        Assert.areEqual('Completed', jobRecord.Status, 'Batch job must complete cleanly');
        Assert.areEqual(0, jobRecord.NumberOfErrors, 'Batch execution should have zero errors');
    }${emptyScopeBlock}
}`;

    return {
      stubKind: 'query-locator',
      mockClassName: `${targetClass}QueryLocatorStub`,
      testClassName,
      stubCode,
      notes: [
        `Seeds ${batchSize} ${sobject} records in @testSetup so Database.executeBatch(batchJob, ${batchSize}) runs in a single batch chunk inside Test.stopTest().`,
        'Asserts both Database.QueryLocatorIterator.hasNext() on start() and AsyncApexJob completion status.',
        ...(includeNegativeCase
          ? ['Includes empty-scope guard test invoking execute(null, new List<SObject>()).']
          : []),
      ],
    };
  }

  // Combined Database.Batchable (Database.QueryLocator) + Database.AllowsCallouts (HttpCalloutMock)
  const mockBlock = buildMockCalloutInnerClass(
    mockClassName,
    endpointPattern,
    httpMethod,
    statusCode,
    responseBody
  );

  const negativeBlock = includeNegativeCase
    ? `

    @isTest
    static void testBatchCalloutErrorGracefulHandling() {
        Test.setMock(
            HttpCalloutMock.class,
            new ${mockClassName}(500, '{"error":"Gateway timeout"}', '${httpMethod}')
        );
        ${targetClass} batchJob = new ${targetClass}();

        Test.startTest();
        Database.executeBatch(batchJob, ${batchSize});
        Test.stopTest();

        Assert.isTrue(true, 'Batchable AllowsCallouts job must survive non-2xx callout responses');
    }`
    : '';

  const stubCode = `@isTest
private class ${testClassName} {
${mockBlock}

    @testSetup
    static void setupTestData() {
${queryPreviewComment}
${fixtureBlock}
    }

    @isTest
    static void testBatchQueryLocatorWithHttpCalloutMock() {
        Test.setMock(
            HttpCalloutMock.class,
            new ${mockClassName}(${statusCode}, '${escapeApexSingleQuotes(responseBody)}', '${httpMethod}')
        );

        ${targetClass} batchJob = new ${targetClass}();

        Test.startTest();
        Database.QueryLocator locator = batchJob.start(null);
        Database.QueryLocatorIterator it = locator.iterator();
        Assert.isTrue(it.hasNext(), 'QueryLocator must return seeded ${sobject} rows before batch execution');

        Id jobId = Database.executeBatch(batchJob, ${batchSize});
        Test.stopTest();

        AsyncApexJob jobRecord = [
            SELECT Id, Status, NumberOfErrors
            FROM AsyncApexJob
            WHERE Id = :jobId
            LIMIT 1
        ];
        Assert.areEqual('Completed', jobRecord.Status, 'Batch + AllowsCallouts job should complete');
        Assert.areEqual(0, jobRecord.NumberOfErrors, 'Zero batch chunk errors expected');
    }${negativeBlock}
}`;

  return {
    stubKind: 'batch-with-callout',
    mockClassName,
    testClassName,
    stubCode,
    notes: [
      `Combines HttpCalloutMock (${mockClassName}) with Database.QueryLocator single-chunk testing (${batchSize} ${sobject} rows).`,
      'Registers Test.setMock(HttpCalloutMock.class, ...) prior to Test.startTest() and verifies Database.executeBatch completion.',
      ...(includeNegativeCase
        ? ['Includes HTTP 500 batch callout fallback test method.']
        : []),
    ],
  };
}

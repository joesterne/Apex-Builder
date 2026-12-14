import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeApexFile, extractApexSymbols } from './apexAnalyzer';
import { formatApexCode, generateMetadataXml, validateApexIdentifier } from './apexFormatter';
import { SEED_APEX_FILES } from './apexSeeds';
import type { ApexFile } from './apexTypes';

test('detects SOQL inside a for loop in OpportunityDiscountHandler', () => {
  const handler = SEED_APEX_FILES.find((f) => f.id === 'opp-discount-handler');
  assert.ok(handler);
  const diags = analyzeApexFile(handler);
  const soqlLoop = diags.find((d) => d.ruleId === 'APEX-GOV-001');
  assert.ok(soqlLoop, 'Expected APEX-GOV-001 diagnostic for SOQL in loop');
  assert.equal(soqlLoop.severity, 'error');
});

test('passes clean bulkified Apex class without governor errors', () => {
  const service = SEED_APEX_FILES.find((f) => f.id === 'account-scoring-service');
  assert.ok(service);
  const diags = analyzeApexFile(service);
  const errors = diags.filter((d) => d.severity === 'error');
  assert.equal(errors.length, 0);
});

test('detects DML inside loop and missing sharing declaration', () => {
  const badClass: ApexFile = {
    id: 'bad-dml',
    name: 'BadDmlClass.cls',
    kind: 'class',
    apiVersion: '62.0',
    updatedAt: '2026-12-14T00:00:00Z',
    code: `public class BadDmlClass {
    public static void updateAccounts(List<Account> accs) {
        for (Account a : accs) {
            a.Name = a.Name + ' Updated';
            update a;
        }
    }
}`
  };
  const diags = analyzeApexFile(badClass);
  assert.ok(diags.some((d) => d.ruleId === 'APEX-GOV-002'), 'Expected DML inside loop error');
  assert.ok(diags.some((d) => d.ruleId === 'APEX-SEC-001'), 'Expected missing sharing warning');
});

test('extracts class and method symbols accurately', () => {
  const service = SEED_APEX_FILES.find((f) => f.id === 'account-scoring-service');
  assert.ok(service);
  const symbols = extractApexSymbols(service);
  assert.ok(symbols.some((s) => s.kind === 'class' && s.name === 'AccountScoringService'));
  assert.ok(symbols.some((s) => s.kind === 'method' && s.name === 'classifyAccounts'));
});

test('formats Apex code and validates identifiers', () => {
  const messy = `public with sharing class Foo {\npublic static void bar() {\nSystem.debug('hi');\n}\n}`;
  const formatted = formatApexCode(messy);
  assert.match(formatted, /^public with sharing class Foo \{\n    public static void bar\(\) \{\n        System\.debug\('hi'\);\n    \}\n\}$/);
  assert.equal(validateApexIdentifier('AccountHandler').valid, true);
  assert.equal(validateApexIdentifier('123Invalid').valid, false);
  const xml = generateMetadataXml(SEED_APEX_FILES[0]);
  assert.match(xml, /<ApexClass xmlns="http:\/\/soap\.sforce\.com\/2006\/04\/metadata">/);
});

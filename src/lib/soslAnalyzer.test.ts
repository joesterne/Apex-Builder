import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeSoslStatic,
  extractSoslFromFile,
  SAMPLE_SOSL_SERVICE_FILE,
} from './soslAnalyzer';

test('extracts both static inline [FIND] blocks and dynamic Search.query() calls from Apex', () => {
  const fileQueries = extractSoslFromFile({
    id: 'search-cls',
    name: 'SearchUtil.cls',
    kind: 'class',
    apiVersion: '62.0',
    updatedAt: '2026-12-16T00:00:00Z',
    code: `public with sharing class SearchUtil {
      public static List<List<SObject>> findContacts(String term) {
        return [FIND :term IN NAME FIELDS RETURNING Contact(Id, Name LIMIT 25) WITH USER_MODE];
      }
      public static List<List<SObject>> findDynamic(String q) {
        String sosl = 'FIND {' + q + '} IN ALL FIELDS RETURNING Account(Id, Name)';
        return Search.query(sosl);
      }
    }`,
  });

  assert.equal(fileQueries.length, 2);
  assert.equal(fileQueries[0].isDynamic, false);
  assert.equal(fileQueries[0].searchGroup, 'NAME FIELDS');
  assert.equal(fileQueries[0].hasUserMode, true);
  assert.deepEqual(fileQueries[0].returningObjects, ['Contact']);

  assert.equal(fileQueries[1].isDynamic, true);
  assert.equal(fileQueries[1].searchGroup, 'ALL FIELDS');
  assert.deepEqual(fileQueries[1].returningObjects, ['Account']);
});

test('detects high Cartesian join risk on multi-object unbounded RETURNING and nested Apex loops', () => {
  const analysis = analyzeSoslStatic(SAMPLE_SOSL_SERVICE_FILE.code);

  assert.equal(analysis.cartesianRisk, 'High');
  assert.ok(
    analysis.cartesianFindings.some((f) => f.id === 'sosl-cartesian-nested-loop'),
    'Expected nested loop Cartesian finding'
  );
  assert.ok(
    analysis.cartesianFindings.some((f) => f.id === 'sosl-cartesian-multi-returning'),
    'Expected unbounded multi-object RETURNING fan-out finding'
  );
});

test('detects expensive IN ALL FIELDS + leading wildcard + short token text searches', () => {
  const analysis = analyzeSoslStatic(
    `[FIND '*a*' IN ALL FIELDS RETURNING Case(Id, Subject) WITH SPELL_CORRECTION = true]`
  );

  assert.equal(analysis.searchCostTier, 'Expensive');
  assert.ok(analysis.expensiveSearchFindings.some((f) => f.id === 'sosl-cost-all-fields'));
  assert.ok(analysis.expensiveSearchFindings.some((f) => f.id === 'sosl-cost-leading-wildcard'));
  assert.ok(analysis.expensiveSearchFindings.some((f) => f.id === 'sosl-cost-short-term'));
  assert.ok(analysis.expensiveSearchFindings.some((f) => f.id === 'sosl-cost-spell-correction'));
});

test('flags raw string concatenation as Critical High SOSL injection and distinguishes partial escaping', () => {
  const rawConcat = analyzeSoslStatic(
    `Search.query('FIND \\'' + userInput + '*\\' IN ALL FIELDS RETURNING Account(Id, Name)')`
  );
  assert.equal(rawConcat.bindingMode, 'string-concatenation');
  assert.equal(rawConcat.injectionRisk, 'High');
  assert.ok(rawConcat.bindingFindings.some((f) => f.id === 'sosl-bind-raw-concat'));

  const partialEscape = analyzeSoslStatic(
    `String safeQ = String.escapeSingleQuotes(userInput);
     Search.query('FIND {' + safeQ + '} IN NAME FIELDS RETURNING Account(Id, Name LIMIT 25) WITH USER_MODE')`
  );
  assert.equal(partialEscape.bindingMode, 'partial-escape-only');
  assert.ok(partialEscape.bindingFindings.some((f) => f.id === 'sosl-bind-partial-escape'));
});

test('passes well-scoped sanitized static bind SOSL with Optimal search cost and Low Cartesian/Injection risk', () => {
  const cleanCode = `public with sharing class SafeSearchService {
    public static List<List<SObject>> lookup(String rawInput) {
      String clean = rawInput.trim().replaceAll('[?&|!{}\\[\\]()^~*:\\"\\'+\\-\\\\]', '');
      String wildcard = clean + '*';
      return [
        FIND :wildcard
        IN NAME FIELDS
        RETURNING Account(Id, Name WHERE IsDeleted = false LIMIT 50)
        WITH USER_MODE
        LIMIT 50
      ];
    }
  }`;

  const analysis = analyzeSoslStatic(cleanCode, cleanCode);
  assert.equal(analysis.searchGroup, 'NAME FIELDS');
  assert.equal(analysis.cartesianRisk, 'Low');
  assert.equal(analysis.searchCostTier, 'Optimal');
  assert.equal(analysis.injectionRisk, 'Low');
  assert.equal(analysis.findings.length, 0);
});

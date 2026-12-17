import test from 'node:test';
import assert from 'node:assert/strict';
import { countLinesBefore, createFileAnalysisCache } from './fileAnalysisCache';
import { tokenizeApexLine } from './apexHighlighter';
import type { ApexFile } from './apexTypes';

function makeFile(overrides: Partial<ApexFile> = {}): ApexFile {
  return {
    id: 'f1',
    name: 'Demo.cls',
    kind: 'class',
    apiVersion: '62.0',
    updatedAt: '2026-01-01T00:00:00Z',
    code: 'public with sharing class Demo {\n  public static void run() {}\n}',
    ...overrides,
  };
}

test('createFileAnalysisCache hits on identical ref and equivalent cloned files, invalidates on edit', () => {
  const cache = createFileAnalysisCache<string[]>();
  let computeCount = 0;
  const compute = (f: ApexFile) => {
    computeCount += 1;
    return [f.name, String(f.code.length)];
  };

  const f1 = makeFile();
  const r1 = cache.getOrCompute(f1, compute);
  const r2 = cache.getOrCompute(f1, compute);
  assert.strictEqual(r1, r2);
  assert.equal(computeCount, 1);

  // Cloned object with identical code/kind/name also hits
  const f1Clone = makeFile();
  const r3 = cache.getOrCompute(f1Clone, compute);
  assert.strictEqual(r1, r3);
  assert.equal(computeCount, 1);

  // Modified code recomputes
  const f1Edited = makeFile({ code: 'public with sharing class Demo {\n  // changed\n}' });
  const r4 = cache.getOrCompute(f1Edited, compute);
  assert.notStrictEqual(r1, r4);
  assert.equal(computeCount, 2);
});

test('countLinesBefore matches split newline counting for LF and CRLF inputs', () => {
  const sample = 'line1\nline2\r\nline3\nSELECT Id FROM Account';
  const targetIdx = sample.indexOf('SELECT');
  assert.equal(countLinesBefore(sample, targetIdx), 4);
  assert.equal(countLinesBefore(sample, 0), 1);
  assert.equal(countLinesBefore(sample, 5), 1);
  assert.equal(countLinesBefore(sample, 6), 2);
});

test('tokenizeApexLine preserves exact token output across cached and cold calls', () => {
  const line = "    List<Account> accs = [SELECT Id, Name FROM Account WHERE Name = 'Acme']; // note";
  const first = tokenizeApexLine(line);
  const second = tokenizeApexLine(line);
  assert.deepEqual(first, second);
  assert.strictEqual(first, second);
  assert.equal(first.some((t) => t.type === 'soql' && t.text === 'SELECT'), true);
  assert.equal(first.some((t) => t.type === 'string' && t.text === "'Acme'"), true);
  assert.equal(first.some((t) => t.type === 'comment' && t.text.includes('note')), true);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  closeTabInList,
  computeSideBySideDiff,
  getInlineQuickFixesForFile,
  openTabInList,
} from './editorDiffAndFixes';
import { analyzeApexFile } from './apexAnalyzer';
import type { ApexFile } from './apexTypes';

test('openTabInList and closeTabInList preserve tab order and valid fallback selection', () => {
  const step1 = openTabInList(['a', 'b'], 'c');
  assert.deepEqual(step1, ['a', 'b', 'c']);
  assert.deepEqual(openTabInList(step1, 'b'), ['a', 'b', 'c']);

  const closedInactive = closeTabInList(step1, 'b', 'a', ['a', 'b', 'c']);
  assert.deepEqual(closedInactive.nextOpenIds, ['a', 'c']);
  assert.equal(closedInactive.nextActiveId, 'a');

  const closedActive = closeTabInList(step1, 'c', 'c', ['a', 'b', 'c']);
  assert.deepEqual(closedActive.nextOpenIds, ['a', 'b']);
  assert.equal(closedActive.nextActiveId, 'b');

  const closedLast = closeTabInList(['a'], 'a', 'a', ['a', 'b']);
  assert.deepEqual(closedLast.nextOpenIds, ['b']);
  assert.equal(closedLast.nextActiveId, 'b');
});

test('computeSideBySideDiff pairs modified, added, and removed lines accurately', () => {
  const left = [
    'public class Demo {',
    '    for (Account a : accts) {',
    '        update a;',
    '    }',
    '}',
  ].join('\n');

  const right = [
    'public with sharing class Demo {',
    '    List<Account> toUpdate = new List<Account>();',
    '    for (Account a : accts) {',
    '        toUpdate.add(a);',
    '    }',
    '    update toUpdate;',
    '}',
  ].join('\n');

  const diff = computeSideBySideDiff(left, right);
  assert.equal(diff.hasChanges, true);
  assert.ok(diff.modifiedCount >= 1);
  assert.ok(diff.addedCount >= 1);
  assert.equal(diff.rows[0].kind, 'modified');
  assert.equal(diff.rows[diff.rows.length - 1].kind, 'equal');

  const identical = computeSideBySideDiff(left, left);
  assert.equal(identical.hasChanges, false);
  assert.equal(identical.addedCount, 0);
  assert.equal(identical.removedCount, 0);
  assert.equal(identical.modifiedCount, 0);
});

test('getInlineQuickFixesForFile synthesizes deterministic fixes for sharing, USER_MODE, and LIMIT', () => {
  const file: ApexFile = {
    id: 'unsafe-cls',
    name: 'UnsafeService.cls',
    kind: 'class',
    apiVersion: '62.0',
    updatedAt: '2026-12-30T00:00:00Z',
    code: [
      'public class UnsafeService {',
      '    public static List<Account> fetchAll() {',
      '        return [SELECT Id, Name FROM Account];',
      '    }',
      '}',
    ].join('\n'),
  };

  const diagnostics = analyzeApexFile(file);
  const fixes = getInlineQuickFixesForFile(file, diagnostics);

  const sharingFix = fixes.find((f) => f.title === 'Add with sharing');
  assert.ok(sharingFix, 'expected with sharing quick fix');
  assert.match(sharingFix.patchedCode, /public with sharing class UnsafeService/);

  const userModeFix = fixes.find((f) => f.title === 'Add WITH USER_MODE');
  assert.ok(userModeFix, 'expected WITH USER_MODE quick fix');
  assert.match(userModeFix.patchedCode, /WITH USER_MODE/);

  const limitFix = fixes.find((f) => f.title === 'Add LIMIT 200');
  assert.ok(limitFix, 'expected LIMIT 200 quick fix');
  assert.match(limitFix.patchedCode, /LIMIT 200/);
});

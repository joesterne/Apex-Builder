import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_NAV_SECTIONS,
  getPrimaryDesktopNavSections,
  getSectionBadgeText,
} from './navigationMenu';

test('lists all 9 workbench sections with unique IDs and non-empty labels', () => {
  assert.equal(ALL_NAV_SECTIONS.length, 9);
  const ids = new Set(ALL_NAV_SECTIONS.map((item) => item.id));
  assert.equal(ids.size, 9);
  assert.ok(ids.has('sosl'));
  for (const item of ALL_NAV_SECTIONS) {
    assert.ok(item.label.trim().length > 0);
    assert.ok(item.description.trim().length > 0);
  }
});

test('filters primary desktop top-bar items to 5 core views', () => {
  const primary = getPrimaryDesktopNavSections();
  assert.deepEqual(
    primary.map((item) => item.id),
    ['workbench', 'tests', 'soql', 'docs', 'vscode']
  );
});

test('computes dynamic section badge strings cleanly', () => {
  assert.equal(
    getSectionBadgeText('workbench', { problemCount: 3, bulkifyCount: 1, enabledRuleCount: 4 }),
    '3'
  );
  assert.equal(
    getSectionBadgeText('workbench', { problemCount: 0, bulkifyCount: 1, enabledRuleCount: 4 }),
    null
  );
  assert.equal(
    getSectionBadgeText('bulkify', { problemCount: 2, bulkifyCount: 5, enabledRuleCount: 4 }),
    '5'
  );
  assert.equal(
    getSectionBadgeText('rules', { problemCount: 2, bulkifyCount: 0, enabledRuleCount: 3 }),
    '3'
  );
  assert.equal(
    getSectionBadgeText('triggers', { problemCount: 2, bulkifyCount: 1, enabledRuleCount: 3 }),
    null
  );
});

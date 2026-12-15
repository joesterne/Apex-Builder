import test from 'node:test';
import assert from 'node:assert/strict';
import { checkFileBulkification, checkWorkspaceBulkification } from './bulkificationChecker';
import { SEED_APEX_FILES } from './apexSeeds';
import type { ApexFile } from './apexTypes';

test('detects DML inside loop and Trigger.new[0] indexing', () => {
  const triggerFile: ApexFile = {
    id: 'bad-trigger',
    name: 'LeadBulkTrigger.trigger',
    kind: 'trigger',
    apiVersion: '62.0',
    updatedAt: '2026-12-14T00:00:00Z',
    code: `trigger LeadBulkTrigger on Lead (after insert) {
    Lead firstLead = Trigger.new[0];
    for (Lead l : Trigger.new) {
        Task t = new Task(Subject = 'Follow up', WhoId = l.Id);
        insert t;
    }
}`,
  };

  const report = checkFileBulkification(triggerFile);
  assert.equal(report.status, 'Non-Bulkified');
  assert.equal(report.dmlInLoopCount, 1);
  assert.ok(report.findings.some((f) => f.ruleId === 'BULK-COLL-001'));
  assert.ok(report.findings.some((f) => f.ruleId === 'BULK-DML-001'));
});

test('detects non-bulkified nested collection loops and List.contains inside loop', () => {
  const nestedClass: ApexFile = {
    id: 'nested-coll',
    name: 'AccountMatchService.cls',
    kind: 'class',
    apiVersion: '62.0',
    updatedAt: '2026-12-14T00:00:00Z',
    code: `public with sharing class AccountMatchService {
    public static void matchContacts(List<Account> accs, List<Contact> contacts, List<Id> vipIds) {
        List<Id> seenList = new List<Id>();
        for (Account acc : accs) {
            if (seenList.contains(acc.Id)) {
                continue;
            }
            for (Contact con : contacts) {
                if (con.AccountId == acc.Id) {
                    con.Description = 'Matched';
                }
            }
        }
    }
}`,
  };

  const report = checkFileBulkification(nestedClass);
  assert.equal(report.status, 'Needs Review');
  assert.ok(report.collectionAntiPatternCount >= 2);
  assert.ok(report.findings.some((f) => f.ruleId === 'BULK-COLL-003'));
  assert.ok(report.findings.some((f) => f.ruleId === 'BULK-COLL-004'));
});

test('detects async/callout invocation inside a loop', () => {
  const asyncClass: ApexFile = {
    id: 'async-loop',
    name: 'SyncDispatcher.cls',
    kind: 'class',
    apiVersion: '62.0',
    updatedAt: '2026-12-14T00:00:00Z',
    code: `public with sharing class SyncDispatcher {
    public static void dispatch(List<Account> accs) {
        for (Account a : accs) {
            System.enqueueJob(new AccountSyncJob(a.Id));
        }
    }
}`,
  };

  const report = checkFileBulkification(asyncClass);
  assert.equal(report.status, 'Non-Bulkified');
  assert.equal(report.asyncInLoopCount, 1);
  assert.ok(report.findings.some((f) => f.ruleId === 'BULK-GOV-003'));
});

test('scans workspace seed files accurately', () => {
  const summary = checkWorkspaceBulkification(SEED_APEX_FILES);
  assert.equal(summary.totalFilesScanned, SEED_APEX_FILES.length);
  assert.ok(summary.soqlInLoopCount >= 1);
  const scoringReport = summary.fileReports.find((r) => r.fileId === 'account-scoring-service');
  assert.ok(scoringReport);
  assert.equal(scoringReport.status, 'Bulk-Safe');
});

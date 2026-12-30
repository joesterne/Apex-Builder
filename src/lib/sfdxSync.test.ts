import test from 'node:test';
import assert from 'node:assert/strict';
import { SEED_APEX_FILES } from './apexSeeds';
import {
  applyPullToWorkspace,
  applyPushToSyncState,
  computeWorkspaceSyncSummary,
  createInitialSfdxSyncState,
  hashApexSource,
  reconcileLiveRemoteFiles,
} from './sfdxSync';

test('initial SFDX sync state detects local modified seed file and pending remote class', () => {
  const syncState = createInitialSfdxSyncState(SEED_APEX_FILES);
  const summary = computeWorkspaceSyncSummary(SEED_APEX_FILES, syncState);

  assert.equal(summary.overallState, 'diverged');
  assert.equal(summary.pushItems.length, 1);
  assert.equal(summary.pushItems[0].fileName, 'OpportunityDiscountHandler.cls');
  assert.equal(summary.pushItems[0].status, 'local-modified');
  assert.equal(summary.pullItems.length, 1);
  assert.equal(summary.pullItems[0].fileName, 'CaseRoutingHelper.cls');
  assert.equal(summary.pullItems[0].status, 'remote-new');
  assert.equal(summary.syncedCount, SEED_APEX_FILES.length - 1);
});

test('editing a synced file marks it local-modified and adding a new file marks it local-new', () => {
  const syncState = createInitialSfdxSyncState(SEED_APEX_FILES);
  const updatedFiles = [
    ...SEED_APEX_FILES.map((f) =>
      f.id === 'account-scoring-service'
        ? { ...f, code: f.code + '\n// Modified locally' }
        : f
    ),
    {
      id: 'new-lead-service',
      name: 'LeadService.cls',
      kind: 'class' as const,
      apiVersion: '62.0',
      code: 'public with sharing class LeadService {}',
      updatedAt: '2026-12-15T08:30:00Z',
    },
  ];

  const summary = computeWorkspaceSyncSummary(updatedFiles, syncState);
  assert.equal(summary.statusByFileId['account-scoring-service'], 'local-modified');
  assert.equal(summary.statusByFileId['new-lead-service'], 'local-new');
  assert.equal(summary.pushItems.length, 3);
});

test('applyPushToSyncState clears pending push items and records baseline hashes', () => {
  const syncState = createInitialSfdxSyncState(SEED_APEX_FILES);
  const pushedState = applyPushToSyncState(
    SEED_APEX_FILES,
    syncState,
    '2026-12-15T08:40:00Z'
  );

  const summary = computeWorkspaceSyncSummary(SEED_APEX_FILES, pushedState);
  assert.equal(summary.pushItems.length, 0);
  assert.equal(summary.pullItems.length, 1);
  assert.equal(summary.overallState, 'pull-needed');
  assert.equal(
    pushedState.baselines['opp-discount-handler'].codeHash,
    hashApexSource(SEED_APEX_FILES[0].code)
  );
});

test('applyPullToWorkspace imports remote Apex class and reaches synced state after push + pull', () => {
  const syncState = createInitialSfdxSyncState(SEED_APEX_FILES);
  const pushedState = applyPushToSyncState(
    SEED_APEX_FILES,
    syncState,
    '2026-12-15T08:40:00Z'
  );
  const { nextFiles, nextSyncState, pulledCount } = applyPullToWorkspace(
    SEED_APEX_FILES,
    pushedState,
    '2026-12-15T08:41:00Z'
  );

  assert.equal(pulledCount, 1);
  assert.equal(nextFiles.length, SEED_APEX_FILES.length + 1);
  assert.ok(nextFiles.some((f) => f.name === 'CaseRoutingHelper.cls'));

  const finalSummary = computeWorkspaceSyncSummary(nextFiles, nextSyncState);
  assert.equal(finalSummary.overallState, 'synced');
  assert.equal(finalSummary.pushItems.length, 0);
  assert.equal(finalSummary.pullItems.length, 0);
  assert.equal(finalSummary.syncedCount, nextFiles.length);
});

test('reconcileLiveRemoteFiles compares live org classes with local workspace', () => {
  const syncState = createInitialSfdxSyncState(SEED_APEX_FILES);
  const firstSeed = SEED_APEX_FILES[0];

  const { nextSyncState, pullCandidateCount } = reconcileLiveRemoteFiles(
    SEED_APEX_FILES,
    syncState,
    [
      {
        id: '01p000000000001AAA',
        name: firstSeed.name,
        kind: 'class',
        apiVersion: '62.0',
        code: firstSeed.code,
        lastModifiedDate: '2026-12-15T10:30:00Z',
        lastModifiedBy: 'Admin User',
      },
      {
        id: '01p000000000002AAA',
        name: 'LiveSandboxService.cls',
        kind: 'class',
        apiVersion: '62.0',
        code: 'public with sharing class LiveSandboxService {}',
        lastModifiedDate: '2026-12-15T10:35:00Z',
        lastModifiedBy: 'Admin User',
      },
    ],
    {
      alias: 'admin@acme.com.uat',
      orgId: '00Dxx0000001111EAA',
      instanceUrl: 'https://acme--uat.sandbox.my.salesforce.com',
    }
  );

  assert.equal(pullCandidateCount, 1);
  const summary = computeWorkspaceSyncSummary(SEED_APEX_FILES, nextSyncState);
  assert.equal(summary.statusByFileId[firstSeed.id], 'synced');
  assert.ok(summary.pullItems.some((p) => p.fileName === 'LiveSandboxService.cls'));
  assert.ok(summary.pushItems.length >= 1);
});

test('selective push and pull only apply checked metadata files', async () => {
  const { applySelectivePullToWorkspace, applySelectivePushToSyncState } = await import('./sfdxSync');
  const syncState = createInitialSfdxSyncState(SEED_APEX_FILES);
  const extraFiles = [
    ...SEED_APEX_FILES,
    {
      id: 'extra-service',
      name: 'ExtraService.cls',
      kind: 'class' as const,
      apiVersion: '62.0',
      code: 'public with sharing class ExtraService {}',
      updatedAt: '2026-12-30T00:00:00Z',
    },
  ];

  // Push only ExtraService.cls; OpportunityDiscountHandler.cls remains local-modified
  const afterPartialPush = applySelectivePushToSyncState(
    extraFiles,
    syncState,
    ['ExtraService.cls'],
    '2026-12-30T01:00:00Z'
  );
  const pushSummary = computeWorkspaceSyncSummary(extraFiles, afterPartialPush);
  assert.equal(pushSummary.pushItems.length, 1);
  assert.equal(pushSummary.pushItems[0].fileName, 'OpportunityDiscountHandler.cls');

  // Pull none of the non-matching file names; CaseRoutingHelper.cls stays queued
  const skipPull = applySelectivePullToWorkspace(extraFiles, afterPartialPush, ['NonExistent.cls']);
  assert.equal(skipPull.pulledCount, 0);
  assert.equal(skipPull.nextSyncState.remotePending.length, 1);
});



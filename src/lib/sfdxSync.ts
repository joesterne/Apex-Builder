import { getSfdxPath } from './apexFormatter';
import type {
  ApexFile,
  SfdxFileSyncStatus,
  SfdxRemotePendingItem,
  SfdxSyncSnapshotEntry,
  SfdxSyncState,
  SfdxTrackedChangeItem,
  SfdxWorkspaceSyncSummary,
} from './apexTypes';

export const SFDX_SYNC_STORAGE_KEY = 'apexforge_sfdx_sync_v1';

export const SCRATCH_ORG_PROFILES = [
  {
    alias: 'dev-scratch-01',
    orgId: '00Dxx0000008aK1EAI',
    instanceUrl: 'https://momentum-dev-24.scratch.my.salesforce.com',
    expiresInDays: 6,
  },
  {
    alias: 'qa-feature-org',
    orgId: '00Dxx0000009pQ7EAI',
    instanceUrl: 'https://velocity-qa-09.scratch.my.salesforce.com',
    expiresInDays: 14,
  },
  {
    alias: 'ci-packaging-03',
    orgId: '00Dxx0000004mL2EAI',
    instanceUrl: 'https://pipeline-ci-03.scratch.my.salesforce.com',
    expiresInDays: 2,
  },
] as const;

export const SEED_REMOTE_CASE_ROUTING: SfdxRemotePendingItem = {
  id: 'case-routing-helper',
  fileName: 'CaseRoutingHelper.cls',
  kind: 'class',
  apiVersion: '62.0',
  changeType: 'add',
  author: 'org-flow-builder',
  remoteUpdatedAt: '2026-12-15T08:15:00Z',
  code: `public with sharing class CaseRoutingHelper {
    public static void assignPriorityQueues(List<Case> incomingCases) {
        if (incomingCases == null || incomingCases.isEmpty()) {
            return;
        }
        for (Case c : incomingCases) {
            if (c.Priority == 'High' && String.isBlank(c.Reason)) {
                c.Reason = 'Escalated SLA';
            }
        }
    }
}`,
};

export function hashApexSource(code: string): string {
  const normalized = code.replace(/\r\n/g, '\n');
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function createInitialSfdxSyncState(seedFiles: ApexFile[]): SfdxSyncState {
  const baselines: Record<string, SfdxSyncSnapshotEntry> = {};

  for (const file of seedFiles) {
    // Keep OpportunityDiscountHandler.cls visibly modified locally relative to scratch org
    // so developers immediately see both push and pull tracking in action.
    const isLocallyEditedSeed = file.id === 'opp-discount-handler';
    baselines[file.id] = {
      fileId: file.id,
      fileName: file.name,
      kind: file.kind,
      codeHash: isLocallyEditedSeed ? '00000000' : hashApexSource(file.code),
      syncedAt: '2026-12-15T08:00:00Z',
    };
  }

  return {
    scratchOrgAlias: SCRATCH_ORG_PROFILES[0].alias,
    scratchOrgId: SCRATCH_ORG_PROFILES[0].orgId,
    instanceUrl: SCRATCH_ORG_PROFILES[0].instanceUrl,
    apiVersion: '62.0',
    expiresInDays: SCRATCH_ORG_PROFILES[0].expiresInDays,
    baselines,
    remotePending: [SEED_REMOTE_CASE_ROUTING],
    lastPushAt: '2026-12-15T08:00:00Z',
    lastPullAt: '2026-12-15T07:45:00Z',
    lastCheckedAt: '2026-12-15T08:15:00Z',
    lastActionSummary: '1 local edit queued to push · 1 remote class ready to pull',
  };
}

export function computeWorkspaceSyncSummary(
  files: ApexFile[],
  syncState: SfdxSyncState,
  activeOperation: 'idle' | 'pushing' | 'pulling' | 'checking' = 'idle'
): SfdxWorkspaceSyncSummary {
  const statusByFileId: Record<string, SfdxFileSyncStatus> = {};
  const pushItems: SfdxTrackedChangeItem[] = [];
  const pullItems: SfdxTrackedChangeItem[] = [];
  const conflictItems: SfdxTrackedChangeItem[] = [];
  let syncedCount = 0;

  const remoteByName = new Map<string, SfdxRemotePendingItem>();
  for (const item of syncState.remotePending) {
    remoteByName.set(item.fileName.toLowerCase(), item);
  }

  for (const file of files) {
    const baseline = syncState.baselines[file.id];
    const currentHash = hashApexSource(file.code);
    const remoteMatch = remoteByName.get(file.name.toLowerCase());
    const sfdxPath = getSfdxPath(file);

    const isLocallyDirty = !baseline || baseline.codeHash !== currentHash;

    if (remoteMatch && isLocallyDirty) {
      statusByFileId[file.id] = 'conflict';
      conflictItems.push({
        fileId: file.id,
        fileName: file.name,
        sfdxPath,
        status: 'conflict',
        direction: 'conflict',
        detail: `Modified locally & in ${syncState.scratchOrgAlias}`,
      });
      continue;
    }

    if (remoteMatch) {
      statusByFileId[file.id] = 'remote-modified';
      pullItems.push({
        fileId: file.id,
        fileName: file.name,
        sfdxPath,
        status: 'remote-modified',
        direction: 'pull',
        detail: `Updated remotely by ${remoteMatch.author}`,
      });
      continue;
    }

    if (!baseline) {
      statusByFileId[file.id] = 'local-new';
      pushItems.push({
        fileId: file.id,
        fileName: file.name,
        sfdxPath,
        status: 'local-new',
        direction: 'push',
        detail: 'New local Apex metadata',
      });
      continue;
    }

    if (baseline.codeHash !== currentHash) {
      statusByFileId[file.id] = 'local-modified';
      pushItems.push({
        fileId: file.id,
        fileName: file.name,
        sfdxPath,
        status: 'local-modified',
        direction: 'push',
        detail: 'Modified locally since last deploy',
      });
      continue;
    }

    statusByFileId[file.id] = 'synced';
    syncedCount += 1;
  }

  // Add remote-only additions not yet in local workspace files
  const localNames = new Set(files.map((f) => f.name.toLowerCase()));
  for (const remote of syncState.remotePending) {
    if (!localNames.has(remote.fileName.toLowerCase())) {
      const folder = remote.kind === 'trigger' ? 'triggers' : 'classes';
      pullItems.push({
        fileId: remote.id,
        fileName: remote.fileName,
        sfdxPath: `force-app/main/default/${folder}/${remote.fileName}`,
        status: 'remote-new',
        direction: 'pull',
        detail: `New in ${syncState.scratchOrgAlias}`,
      });
    }
  }

  let overallState: SfdxWorkspaceSyncSummary['overallState'] = 'synced';
  if (activeOperation !== 'idle') {
    overallState = activeOperation;
  } else if (conflictItems.length > 0) {
    overallState = 'conflict';
  } else if (pushItems.length > 0 && pullItems.length > 0) {
    overallState = 'diverged';
  } else if (pushItems.length > 0) {
    overallState = 'push-needed';
  } else if (pullItems.length > 0) {
    overallState = 'pull-needed';
  }

  return {
    overallState,
    statusByFileId,
    pushItems,
    pullItems,
    conflictItems,
    syncedCount,
    totalTrackedCount: files.length + pullItems.filter((p) => p.status === 'remote-new').length,
  };
}

export function applyPushToSyncState(
  files: ApexFile[],
  syncState: SfdxSyncState,
  nowIso: string = new Date().toISOString()
): SfdxSyncState {
  const summary = computeWorkspaceSyncSummary(files, syncState);
  const nextBaselines: Record<string, SfdxSyncSnapshotEntry> = { ...syncState.baselines };
  const pushedNames = new Set<string>();

  for (const file of files) {
    const status = summary.statusByFileId[file.id];
    if (status === 'local-modified' || status === 'local-new' || status === 'conflict') {
      pushedNames.add(file.name.toLowerCase());
      nextBaselines[file.id] = {
        fileId: file.id,
        fileName: file.name,
        kind: file.kind,
        codeHash: hashApexSource(file.code),
        syncedAt: nowIso,
      };
    } else if (!nextBaselines[file.id]) {
      nextBaselines[file.id] = {
        fileId: file.id,
        fileName: file.name,
        kind: file.kind,
        codeHash: hashApexSource(file.code),
        syncedAt: nowIso,
      };
    }
  }

  const remainingRemote = syncState.remotePending.filter(
    (r) => !pushedNames.has(r.fileName.toLowerCase())
  );

  const count = pushedNames.size;
  return {
    ...syncState,
    baselines: nextBaselines,
    remotePending: remainingRemote,
    lastPushAt: nowIso,
    lastActionSummary:
      count > 0
        ? `Pushed ${count} metadata file${count === 1 ? '' : 's'} to ${syncState.scratchOrgAlias}`
        : `Scratch org ${syncState.scratchOrgAlias} already matches local source`,
  };
}

export function applyPullToWorkspace(
  files: ApexFile[],
  syncState: SfdxSyncState,
  nowIso: string = new Date().toISOString()
): { nextFiles: ApexFile[]; nextSyncState: SfdxSyncState; pulledCount: number } {
  if (syncState.remotePending.length === 0) {
    return {
      nextFiles: files,
      nextSyncState: {
        ...syncState,
        lastPullAt: nowIso,
        lastActionSummary: `No remote metadata changes found in ${syncState.scratchOrgAlias}`,
      },
      pulledCount: 0,
    };
  }

  const nextFiles = [...files];
  const nextBaselines = { ...syncState.baselines };
  let pulledCount = 0;

  for (const remote of syncState.remotePending) {
    const existingIdx = nextFiles.findIndex(
      (f) => f.name.toLowerCase() === remote.fileName.toLowerCase()
    );
    if (existingIdx >= 0) {
      const existing = nextFiles[existingIdx];
      const updatedFile: ApexFile = {
        ...existing,
        code: remote.code,
        updatedAt: nowIso,
      };
      nextFiles[existingIdx] = updatedFile;
      nextBaselines[updatedFile.id] = {
        fileId: updatedFile.id,
        fileName: updatedFile.name,
        kind: updatedFile.kind,
        codeHash: hashApexSource(updatedFile.code),
        syncedAt: nowIso,
      };
    } else {
      const createdFile: ApexFile = {
        id: remote.id,
        name: remote.fileName,
        kind: remote.kind,
        apiVersion: remote.apiVersion,
        code: remote.code,
        updatedAt: nowIso,
      };
      nextFiles.push(createdFile);
      nextBaselines[createdFile.id] = {
        fileId: createdFile.id,
        fileName: createdFile.name,
        kind: createdFile.kind,
        codeHash: hashApexSource(createdFile.code),
        syncedAt: nowIso,
      };
    }
    pulledCount += 1;
  }

  return {
    nextFiles,
    nextSyncState: {
      ...syncState,
      baselines: nextBaselines,
      remotePending: [],
      lastPullAt: nowIso,
      lastActionSummary: `Pulled ${pulledCount} metadata component${pulledCount === 1 ? '' : 's'} from ${syncState.scratchOrgAlias}`,
    },
    pulledCount,
  };
}

export function loadSavedSfdxSyncState(seedFiles: ApexFile[]): SfdxSyncState {
  try {
    const raw = localStorage.getItem(SFDX_SYNC_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SfdxSyncState;
      if (parsed && typeof parsed.scratchOrgAlias === 'string' && parsed.baselines) {
        return parsed;
      }
    }
  } catch {
    // Fallback to clean initial state
  }
  return createInitialSfdxSyncState(seedFiles);
}

export function formatRelativeSyncTime(iso: string | null): string {
  if (!iso) return 'Never';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return 'Just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 15) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

export function reconcileLiveRemoteFiles(
  localFiles: ApexFile[],
  syncState: SfdxSyncState,
  remoteFiles: Array<{
    id: string;
    name: string;
    kind: 'class' | 'trigger';
    apiVersion: string;
    code: string;
    lastModifiedDate: string;
    lastModifiedBy: string;
  }>,
  orgInfo: {
    alias: string;
    orgId?: string;
    instanceUrl: string;
  },
  nowIso: string = new Date().toISOString()
): { nextSyncState: SfdxSyncState; pullCandidateCount: number } {
  const localByName = new Map<string, ApexFile>();
  for (const file of localFiles) {
    localByName.set(file.name.toLowerCase(), file);
  }

  const nextBaselines: Record<string, SfdxSyncSnapshotEntry> = {};
  const remotePending: SfdxRemotePendingItem[] = [];

  // Re-baseline matching files and queue diffs for files differing remotely
  for (const remote of remoteFiles) {
    const localMatch = localByName.get(remote.name.toLowerCase());
    const remoteHash = hashApexSource(remote.code);

    if (localMatch) {
      const localHash = hashApexSource(localMatch.code);
      if (localHash === remoteHash) {
        nextBaselines[localMatch.id] = {
          fileId: localMatch.id,
          fileName: localMatch.name,
          kind: localMatch.kind,
          codeHash: localHash,
          syncedAt: nowIso,
        };
      } else {
        // Keep any existing baseline if present; otherwise baseline to remote hash so local-modified vs remote-modified can be resolved
        const prevBase = syncState.baselines[localMatch.id];
        nextBaselines[localMatch.id] = prevBase ?? {
          fileId: localMatch.id,
          fileName: localMatch.name,
          kind: localMatch.kind,
          codeHash: localHash,
          syncedAt: nowIso,
        };
        remotePending.push({
          id: remote.id,
          fileName: remote.name,
          kind: remote.kind,
          apiVersion: remote.apiVersion,
          changeType: 'modify',
          code: remote.code,
          remoteUpdatedAt: remote.lastModifiedDate,
          author: remote.lastModifiedBy,
        });
      }
    } else {
      remotePending.push({
        id: remote.id,
        fileName: remote.name,
        kind: remote.kind,
        apiVersion: remote.apiVersion,
        changeType: 'add',
        code: remote.code,
        remoteUpdatedAt: remote.lastModifiedDate,
        author: remote.lastModifiedBy,
      });
    }
  }

  // Local files not present in the org remain without a remote baseline -> flagged as local-new for push
  const updatedState: SfdxSyncState = {
    ...syncState,
    scratchOrgAlias: orgInfo.alias,
    scratchOrgId: orgInfo.orgId || syncState.scratchOrgId,
    instanceUrl: orgInfo.instanceUrl,
    baselines: nextBaselines,
    remotePending,
    lastCheckedAt: nowIso,
    lastActionSummary: `Live scan on ${orgInfo.alias}: ${remotePending.length} remote difference${remotePending.length === 1 ? '' : 's'} detected`,
  };

  return {
    nextSyncState: updatedState,
    pullCandidateCount: remotePending.length,
  };
}


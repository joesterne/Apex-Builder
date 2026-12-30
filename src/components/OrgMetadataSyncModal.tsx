import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Cloud,
  GitCompare,
  Loader2,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import type {
  ApexFile,
  SfdxSyncState,
  SfdxTrackedChangeItem,
  SfdxWorkspaceSyncSummary,
} from '../lib/apexTypes';
import type { SalesforceConnectionStatus } from '../lib/salesforceOAuth';

interface OrgMetadataSyncModalProps {
  isOpen: boolean;
  files: ApexFile[];
  syncState: SfdxSyncState;
  summary: SfdxWorkspaceSyncSummary;
  operation: 'idle' | 'pushing' | 'pulling' | 'checking';
  liveStatus: SalesforceConnectionStatus | null;
  onClose: () => void;
  onSelectivePush: (fileNames: string[], checkOnly: boolean) => Promise<void> | void;
  onSelectivePull: (fileNames: string[]) => Promise<void> | void;
  onRefreshMetadata: (search?: string, type?: 'all' | 'classes' | 'triggers') => Promise<void> | void;
  onOpenDiffForItem: (item: SfdxTrackedChangeItem) => void;
}

export function OrgMetadataSyncModal({
  isOpen,
  files,
  syncState,
  summary,
  operation,
  liveStatus,
  onClose,
  onSelectivePush,
  onSelectivePull,
  onRefreshMetadata,
  onOpenDiffForItem,
}: OrgMetadataSyncModalProps) {
  const [filterKind, setFilterKind] = useState<'all' | 'push' | 'pull' | 'conflict'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [metaType, setMetaType] = useState<'all' | 'classes' | 'triggers'>('all');
  const [checkOnly, setCheckOnly] = useState(false);

  const allPending = useMemo(
    () => [...summary.conflictItems, ...summary.pushItems, ...summary.pullItems],
    [summary]
  );

  const [selectedNames, setSelectedNames] = useState<Set<string>>(
    () => new Set(allPending.map((i) => i.fileName))
  );

  useEffect(() => {
    if (!isOpen) return;
    setSelectedNames(new Set(allPending.map((i) => i.fileName)));
  }, [isOpen, allPending.length]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isLiveConnected = Boolean(liveStatus?.connected);
  const isBusy = operation !== 'idle';

  const visibleItems = allPending.filter((item) => {
    if (filterKind === 'push' && item.direction !== 'push' && item.direction !== 'conflict') {
      return false;
    }
    if (filterKind === 'pull' && item.direction !== 'pull' && item.direction !== 'conflict') {
      return false;
    }
    if (filterKind === 'conflict' && item.status !== 'conflict') {
      return false;
    }
    if (metaType === 'classes' && !item.fileName.toLowerCase().endsWith('.cls')) {
      return false;
    }
    if (metaType === 'triggers' && !item.fileName.toLowerCase().endsWith('.trigger')) {
      return false;
    }
    if (
      searchTerm.trim() &&
      !item.fileName.toLowerCase().includes(searchTerm.trim().toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  const selectedPushNames = summary.pushItems
    .concat(summary.conflictItems)
    .filter((i) => selectedNames.has(i.fileName))
    .map((i) => i.fileName);

  const selectedPullNames = summary.pullItems
    .concat(summary.conflictItems)
    .filter((i) => selectedNames.has(i.fileName))
    .map((i) => i.fileName);

  const toggleItem = (fileName: string) => {
    setSelectedNames((prev) => {
      const next = new Set(prev);
      if (next.has(fileName)) next.delete(fileName);
      else next.add(fileName);
      return next;
    });
  };

  const toggleAllVisible = () => {
    const allSelected =
      visibleItems.length > 0 && visibleItems.every((i) => selectedNames.has(i.fileName));
    setSelectedNames((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        visibleItems.forEach((i) => next.delete(i.fileName));
      } else {
        visibleItems.forEach((i) => next.add(i.fileName));
      }
      return next;
    });
  };

  const canDiffItem = (item: SfdxTrackedChangeItem) => {
    if (item.status === 'remote-new' || item.status === 'remote-modified' || item.status === 'conflict') {
      return true;
    }
    const base = syncState.baselines[item.fileId];
    return Boolean(base?.baselineCode);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="org-sync-modal-title"
        data-testid="org-metadata-sync-modal"
        className="w-full max-w-3xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-3.5 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <h2
              id="org-sync-modal-title"
              className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              <Cloud className="w-4 h-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>Selective Metadata Sync & Diff Review</span>
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 truncate">
              Target: <span className="font-mono">{syncState.scratchOrgAlias}</span> ·{' '}
              {files.length} local files · {syncState.baselines ? Object.keys(syncState.baselines).length : 0} tracked baselines
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close metadata sync review"
            className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Filter & Search Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Filter Apex class or trigger..."
                aria-label="Filter metadata files"
                className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
            </div>

            <select
              aria-label="Metadata component type"
              value={metaType}
              onChange={(e) => setMetaType(e.target.value as 'all' | 'classes' | 'triggers')}
              className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-200"
            >
              <option value="all">Classes & Triggers</option>
              <option value="classes">Apex Classes (.cls)</option>
              <option value="triggers">Apex Triggers (.trigger)</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            {(
              [
                { id: 'all', label: `All (${allPending.length})` },
                { id: 'push', label: `Push (${summary.pushItems.length})` },
                { id: 'pull', label: `Pull (${summary.pullItems.length})` },
                { id: 'conflict', label: `Conflicts (${summary.conflictItems.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-pressed={filterKind === tab.id}
                onClick={() => setFilterKind(tab.id)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap ${
                  filterKind === tab.id
                    ? 'bg-sky-50 dark:bg-sky-950/60 border-sky-400 dark:border-sky-700 text-sky-700 dark:text-sky-300'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}

            <button
              type="button"
              disabled={isBusy}
              onClick={() => onRefreshMetadata(searchTerm, metaType)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md"
            >
              <RefreshCw
                className={`w-3 h-3 ${operation === 'checking' ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Scan Org</span>
            </button>
          </div>
        </div>

        {/* File Selection List */}
        <div className="flex-1 overflow-y-auto px-5 py-3 space-y-2">
          {visibleItems.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                No pending metadata changes match the current filter.
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {summary.syncedCount} metadata files are currently in sync with {syncState.scratchOrgAlias}.
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 pb-1">
                <button
                  type="button"
                  onClick={toggleAllVisible}
                  className="font-medium text-sky-700 dark:text-sky-400 hover:underline"
                >
                  {visibleItems.every((i) => selectedNames.has(i.fileName))
                    ? 'Deselect visible items'
                    : 'Select all visible items'}
                </button>
                <span className="font-mono tabular-nums">
                  {selectedNames.size} selected
                </span>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                {visibleItems.map((item) => {
                  const checked = selectedNames.has(item.fileName);
                  const statusLabel =
                    item.status === 'conflict'
                      ? 'Conflict'
                      : item.status === 'local-new'
                        ? 'Local New'
                        : item.status === 'local-modified'
                          ? 'Local Edit'
                          : item.status === 'remote-new'
                            ? 'Org New'
                            : 'Org Edit';

                  const statusClass =
                    item.status === 'conflict'
                      ? 'text-rose-700 dark:text-rose-400'
                      : item.direction === 'push'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-sky-700 dark:text-sky-400';

                  return (
                    <div
                      key={`${item.direction}-${item.fileName}`}
                      className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-900/50"
                    >
                      <label className="flex items-start gap-2.5 min-w-0 flex-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleItem(item.fileName)}
                          className="mt-0.5 rounded border-slate-300 dark:border-slate-700 text-sky-600 focus:ring-sky-600"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {item.fileName}
                            </span>
                            <span className={`font-mono text-[11px] font-semibold ${statusClass}`}>
                              {statusLabel}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                            {item.sfdxPath} · {item.detail}
                          </div>
                        </div>
                      </label>

                      {canDiffItem(item) && (
                        <button
                          type="button"
                          onClick={() => {
                            onOpenDiffForItem(item);
                            onClose();
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-colors shrink-0"
                        >
                          <GitCompare className="w-3 h-3 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                          <span>Compare Diff</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800">
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={checkOnly}
              onChange={(e) => setCheckOnly(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-700 text-sky-600 focus:ring-sky-600"
            />
            <span>
              {isLiveConnected
                ? 'Validate Only (Salesforce IsCheckOnly dry run)'
                : 'Dry-run Validation Check'}
            </span>
          </label>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Close
            </button>

            <button
              type="button"
              disabled={isBusy || selectedPullNames.length === 0}
              onClick={async () => {
                await onSelectivePull(selectedPullNames);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 rounded-md"
            >
              {operation === 'pulling' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span className="tabular-nums">Pull Selected ({selectedPullNames.length})</span>
            </button>

            <button
              type="button"
              disabled={isBusy || selectedPushNames.length === 0}
              onClick={async () => {
                await onSelectivePush(selectedPushNames, checkOnly);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-md"
            >
              {operation === 'pushing' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : checkOnly ? (
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span className="tabular-nums">
                {checkOnly
                  ? `Validate Selected (${selectedPushNames.length})`
                  : `Deploy Selected (${selectedPushNames.length})`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

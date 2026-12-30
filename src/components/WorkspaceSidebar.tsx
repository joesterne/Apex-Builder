import { FileCode2, FlaskConical, FolderOpen, Plus, Trash2, Zap } from 'lucide-react';
import { SfdxSyncWidget } from './SfdxSyncWidget';
import { StatusBarProblemBadge } from './StatusBarProblemBadge';
import type {
  ApexDiagnostic,
  ApexFile,
  ApexSymbol,
  SfdxSyncState,
  SfdxWorkspaceSyncSummary,
} from '../lib/apexTypes';

import type { SalesforceConnectionStatus, SalesforceEnvironment } from '../lib/salesforceOAuth';

interface WorkspaceSidebarProps {
  files: ApexFile[];
  activeFileId: string;
  diagnosticsByFile: Record<string, ApexDiagnostic[]>;
  symbols: ApexSymbol[];
  sfdxSyncState: SfdxSyncState;
  sfdxSyncSummary: SfdxWorkspaceSyncSummary;
  sfdxSyncOperation: 'idle' | 'pushing' | 'pulling' | 'checking';
  sfLiveStatus: SalesforceConnectionStatus | null;
  sfAuthLoading: boolean;
  sfAuthError: string | null;
  sfSelectedEnv: SalesforceEnvironment;
  sfCustomDomain: string;
  onChangeSfEnv: (env: SalesforceEnvironment) => void;
  onChangeSfCustomDomain: (value: string) => void;
  onConnectSfLive: () => void;
  onDisconnectSfLive: () => void;
  onOpenSfSetup: () => void;
  onOpenSyncReview: () => void;
  onCompareTrackedDiff: (item: import('../lib/apexTypes').SfdxTrackedChangeItem) => void;
  onSfdxPush: () => void;
  onSfdxPull: () => void;
  onSfdxCheckStatus: () => void;
  onSelectScratchOrg: (alias: string) => void;
  onSelectFile: (fileId: string) => void;
  onDeleteFile: (fileId: string) => void;
  onOpenNewFile: () => void;
  onJumpToLine: (line: number) => void;
}

export function WorkspaceSidebar({
  files,
  activeFileId,
  diagnosticsByFile,
  symbols,
  sfdxSyncState,
  sfdxSyncSummary,
  sfdxSyncOperation,
  sfLiveStatus,
  sfAuthLoading,
  sfAuthError,
  sfSelectedEnv,
  sfCustomDomain,
  onChangeSfEnv,
  onChangeSfCustomDomain,
  onConnectSfLive,
  onDisconnectSfLive,
  onOpenSfSetup,
  onOpenSyncReview,
  onCompareTrackedDiff,
  onSfdxPush,
  onSfdxPull,
  onSfdxCheckStatus,
  onSelectScratchOrg,
  onSelectFile,
  onDeleteFile,
  onOpenNewFile,
  onJumpToLine,
}: WorkspaceSidebarProps) {
  return (
    <aside
      aria-label="Project Explorer"
      className="w-full lg:w-72 shrink-0 bg-slate-50 dark:bg-slate-900 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden"
    >
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
          <FolderOpen className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
          <span>force-app / default</span>
        </div>
        <button
          type="button"
          onClick={onOpenNewFile}
          aria-label="Create new Apex file"
          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-sky-700 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/50 rounded transition-colors whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>New</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
        {/* Files list */}
        <div className="p-2 space-y-0.5" role="list" aria-label="Apex workspace files">
          {files.map((file) => {
            const isActive = file.id === activeFileId;
            const diags = diagnosticsByFile[file.id] || [];
            const errorCount = diags.filter((d) => d.severity === 'error').length;
            const warnCount = diags.filter((d) => d.severity === 'warning').length;
            const syncStatus = sfdxSyncSummary.statusByFileId[file.id] || 'synced';

            const Icon =
              file.kind === 'trigger' ? Zap : file.kind === 'test' ? FlaskConical : FileCode2;

            return (
              <div
                key={file.id}
                role="listitem"
                className={`group flex items-center justify-between gap-1 rounded-md px-2.5 py-2 transition-colors ${
                  isActive
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60 border border-transparent'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectFile(file.id)}
                  className="flex items-center gap-2 min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 rounded"
                >
                  <Icon
                    className={`w-3.5 h-3.5 shrink-0 ${
                      file.kind === 'trigger'
                        ? 'text-amber-600 dark:text-amber-400'
                        : file.kind === 'test'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-sky-600 dark:text-sky-400'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="text-xs font-mono truncate">{file.name}</span>
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  {syncStatus !== 'synced' && (
                    <span
                      title={
                        syncStatus === 'conflict'
                          ? 'SFDX conflict'
                          : syncStatus === 'local-new'
                            ? 'New local metadata (pending push)'
                            : syncStatus === 'local-modified'
                              ? 'Modified locally (pending push)'
                              : 'Remote update pending pull'
                      }
                      className={`text-[11px] font-mono font-bold ${
                        syncStatus === 'conflict'
                          ? 'text-rose-600 dark:text-rose-400'
                          : syncStatus === 'local-new'
                            ? 'text-sky-600 dark:text-sky-400'
                            : syncStatus === 'local-modified'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-sky-600 dark:text-sky-400'
                      }`}
                    >
                      {syncStatus === 'conflict'
                        ? '!'
                        : syncStatus === 'local-new'
                          ? 'A'
                          : syncStatus === 'local-modified'
                            ? 'M'
                            : '↓'}
                    </span>
                  )}

                  {(errorCount > 0 || warnCount > 0) && (
                    <span className="inline-flex items-center gap-1">
                      {errorCount > 0 && (
                        <StatusBarProblemBadge severity="error" count={errorCount} compact />
                      )}
                      {warnCount > 0 && (
                        <StatusBarProblemBadge severity="warning" count={warnCount} compact />
                      )}
                    </span>
                  )}
                  {files.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onDeleteFile(file.id)}
                      aria-label={`Delete ${file.name}`}
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded transition-opacity"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Symbol Outline */}
        <div className="p-3">
          <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-400 mb-2">
            Symbol Outline
          </h3>
          {symbols.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-500">
              No classes or methods parsed.
            </p>
          ) : (
            <ul className="space-y-1">
              {symbols.map((sym, idx) => (
                <li key={`${sym.name}-${sym.line}-${idx}`}>
                  <button
                    type="button"
                    onClick={() => onJumpToLine(sym.line)}
                    className="w-full flex items-center justify-between gap-2 px-2 py-1 text-left text-xs rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 transition-colors"
                  >
                    <span className="font-mono truncate">
                      {sym.kind === 'class' || sym.kind === 'trigger' ? sym.name : `  ${sym.name}()`}
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                      :{sym.line}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* SFDX Scratch Org / Live Org Push/Pull Synchronization Widget */}
      <SfdxSyncWidget
        syncState={sfdxSyncState}
        summary={sfdxSyncSummary}
        operation={sfdxSyncOperation}
        liveStatus={sfLiveStatus}
        authLoading={sfAuthLoading}
        authError={sfAuthError}
        selectedEnv={sfSelectedEnv}
        customDomain={sfCustomDomain}
        onChangeEnv={onChangeSfEnv}
        onChangeCustomDomain={onChangeSfCustomDomain}
        onConnectLive={onConnectSfLive}
        onDisconnectLive={onDisconnectSfLive}
        onOpenSetup={onOpenSfSetup}
        onOpenSyncReview={onOpenSyncReview}
        onCompareTrackedDiff={onCompareTrackedDiff}
        onPush={onSfdxPush}
        onPull={onSfdxPull}
        onCheckStatus={onSfdxCheckStatus}
        onSelectScratchOrg={onSelectScratchOrg}
        onSelectFile={onSelectFile}
      />
    </aside>
  );
}


import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  Copy,
  Link2,
  Loader2,
  LogOut,
  RefreshCw,
  Settings2,
} from 'lucide-react';
import { formatRelativeSyncTime, SCRATCH_ORG_PROFILES } from '../lib/sfdxSync';
import type { SfdxSyncState, SfdxWorkspaceSyncSummary } from '../lib/apexTypes';
import type { SalesforceConnectionStatus, SalesforceEnvironment } from '../lib/salesforceOAuth';

interface SfdxSyncWidgetProps {
  syncState: SfdxSyncState;
  summary: SfdxWorkspaceSyncSummary;
  operation: 'idle' | 'pushing' | 'pulling' | 'checking';
  liveStatus: SalesforceConnectionStatus | null;
  authLoading: boolean;
  authError: string | null;
  selectedEnv: SalesforceEnvironment;
  customDomain: string;
  onChangeEnv: (env: SalesforceEnvironment) => void;
  onChangeCustomDomain: (value: string) => void;
  onConnectLive: () => void;
  onDisconnectLive: () => void;
  onOpenSetup: () => void;
  onOpenSyncReview: () => void;
  onCompareTrackedDiff: (item: import('../lib/apexTypes').SfdxTrackedChangeItem) => void;
  onPush: () => void;
  onPull: () => void;
  onCheckStatus: () => void;
  onSelectScratchOrg: (alias: string) => void;
  onSelectFile: (fileId: string) => void;
}

export function SfdxSyncWidget({
  syncState,
  summary,
  operation,
  liveStatus,
  authLoading,
  authError,
  selectedEnv,
  customDomain,
  onChangeEnv,
  onChangeCustomDomain,
  onConnectLive,
  onDisconnectLive,
  onOpenSetup,
  onOpenSyncReview,
  onCompareTrackedDiff,
  onPush,
  onPull,
  onCheckStatus,
  onSelectScratchOrg,
  onSelectFile,
}: SfdxSyncWidgetProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const isBusy = operation !== 'idle';
  const isLiveConnected = Boolean(liveStatus?.connected);
  const pushCount = summary.pushItems.length;
  const pullCount = summary.pullItems.length;
  const conflictCount = summary.conflictItems.length;
  const totalPending = pushCount + pullCount + conflictCount;

  const callbackUrl =
    liveStatus?.callbackUrls?.current ||
    (typeof window !== 'undefined' ? `${window.location.origin}/auth/callback` : '/auth/callback');

  const copyTextSafe = async (text: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return;
      }
    } catch {
      // Fallback below when clipboard write permission is denied
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    } catch {
      // Ignore if environment blocks clipboard writes
    }
  };

  const statusMeta = (() => {
    switch (summary.overallState) {
      case 'pushing':
        return {
          label: isLiveConnected ? 'Deploying...' : 'Pushing...',
          textClass: 'text-sky-700 dark:text-sky-300',
          dotClass: 'bg-sky-500 animate-ping',
        };
      case 'pulling':
        return {
          label: isLiveConnected ? 'Retrieving...' : 'Pulling...',
          textClass: 'text-sky-700 dark:text-sky-300',
          dotClass: 'bg-sky-500 animate-ping',
        };
      case 'checking':
        return {
          label: 'Checking...',
          textClass: 'text-sky-700 dark:text-sky-300',
          dotClass: 'bg-sky-500 animate-ping',
        };
      case 'conflict':
        return {
          label: `${conflictCount} Conflict`,
          textClass: 'text-rose-600 dark:text-rose-400',
          dotClass: 'bg-rose-500',
        };
      case 'diverged':
        return {
          label: 'Sync Needed',
          textClass: 'text-amber-700 dark:text-amber-400',
          dotClass: 'bg-amber-500',
        };
      case 'push-needed':
        return {
          label: 'Push Ready',
          textClass: 'text-amber-700 dark:text-amber-400',
          dotClass: 'bg-amber-500',
        };
      case 'pull-needed':
        return {
          label: 'Pull Ready',
          textClass: 'text-sky-700 dark:text-sky-400',
          dotClass: 'bg-sky-500',
        };
      default:
        return {
          label: 'In Sync',
          textClass: 'text-emerald-700 dark:text-emerald-400',
          dotClass: 'bg-emerald-500',
        };
    }
  })();

  const cliCommand =
    pullCount > 0 && pushCount === 0
      ? `sf project retrieve start --target-org ${syncState.scratchOrgAlias}`
      : `sf project deploy start --target-org ${syncState.scratchOrgAlias}`;

  const handleCopyCli = () => {
    void copyTextSafe(cliCommand);
    setCopiedCmd(true);
    window.setTimeout(() => setCopiedCmd(false), 1500);
  };

  const pendingItems = [...summary.conflictItems, ...summary.pushItems, ...summary.pullItems];

  return (
    <section
      aria-label="SFDX Scratch Org Sync"
      data-sfdx-sync-state={summary.overallState}
      data-sf-live-connected={isLiveConnected ? 'true' : 'false'}
      className="shrink-0 border-t border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-950/60 p-3 space-y-2.5"
    >
      {/* Header & Overall Sync Status */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Cloud
            className={`w-3.5 h-3.5 shrink-0 ${
              isLiveConnected
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-sky-600 dark:text-sky-400'
            }`}
            aria-hidden="true"
          />
          <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
            SFDX Org Sync
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${statusMeta.textClass}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} aria-hidden="true" />
            <span>{statusMeta.label}</span>
          </span>
          <button
            type="button"
            disabled={isBusy}
            onClick={onCheckStatus}
            aria-label="Check scratch org source tracking status"
            title={isLiveConnected ? 'Refresh live Apex metadata diff from org' : 'Check scratch org status'}
            className="p-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-50 rounded transition-colors"
          >
            <RefreshCw
              className={`w-3 h-3 ${operation === 'checking' ? 'animate-spin text-sky-600 dark:text-sky-400' : ''}`}
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            onClick={onOpenSetup}
            aria-label="Configure Salesforce OAuth connection"
            title="Configure Salesforce OAuth connection"
            className="p-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded transition-colors"
          >
            <Settings2 className="w-3 h-3" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Live Salesforce Org Connection Controls (Sandbox / Production / Custom) */}
      {isLiveConnected && liveStatus ? (
        <div className="p-2 rounded-md border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 truncate">
                Live · {liveStatus.env === 'production' ? 'Production' : liveStatus.env === 'custom' ? 'Custom Org' : 'Sandbox'}
              </div>
              <div
                title={liveStatus.instanceUrl}
                className="text-[10px] font-mono text-slate-600 dark:text-slate-300 truncate"
              >
                {liveStatus.username || liveStatus.orgName || liveStatus.instanceUrl}
              </div>
            </div>
            <button
              type="button"
              onClick={onDisconnectLive}
              aria-label="Disconnect live Salesforce org"
              className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded shrink-0"
            >
              <LogOut className="w-2.5 h-2.5" aria-hidden="true" />
              <span>Disconnect</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-1.5">
          {/* Scratch Org Target Selector (Local Workspace Tracking) */}
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="sfdx-scratch-org-select" className="sr-only">
              Target Scratch Org
            </label>
            <select
              id="sfdx-scratch-org-select"
              value={syncState.scratchOrgAlias}
              disabled={isBusy}
              onChange={(e) => onSelectScratchOrg(e.target.value)}
              className="min-w-0 flex-1 px-2 py-1 text-[11px] font-mono bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded focus:outline-none focus:ring-2 focus:ring-sky-600"
            >
              {SCRATCH_ORG_PROFILES.map((org) => (
                <option key={org.alias} value={org.alias}>
                  {org.alias}
                </option>
              ))}
            </select>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
              {syncState.expiresInDays}d · v{syncState.apiVersion}
            </span>
          </div>

          {/* Live Sandbox / Production Connect Bar */}
          <div className="flex items-center gap-1.5">
            <label htmlFor="sf-live-env-select" className="sr-only">
              Salesforce Live Environment
            </label>
            <select
              id="sf-live-env-select"
              value={selectedEnv}
              disabled={authLoading || isBusy}
              onChange={(e) => onChangeEnv(e.target.value as SalesforceEnvironment)}
              className="min-w-0 flex-1 px-2 py-1 text-[11px] bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded focus:outline-none focus:ring-2 focus:ring-sky-600"
            >
              <option value="sandbox">Sandbox (test.salesforce.com)</option>
              <option value="production">Production (login.salesforce.com)</option>
              <option value="custom">Custom My Domain</option>
            </select>
            <button
              type="button"
              onClick={onConnectLive}
              disabled={authLoading || isBusy}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 hover:bg-sky-100 dark:hover:bg-sky-900/60 disabled:opacity-60 rounded whitespace-nowrap transition-colors"
            >
              {authLoading ? (
                <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
              ) : (
                <Link2 className="w-3 h-3" aria-hidden="true" />
              )}
              <span>{authLoading ? 'Connecting' : 'Connect Live'}</span>
            </button>
          </div>

          {selectedEnv === 'custom' && (
            <div>
              <label htmlFor="sf-custom-domain-input" className="sr-only">
                Salesforce My Domain URL
              </label>
              <input
                id="sf-custom-domain-input"
                type="text"
                value={customDomain}
                onChange={(e) => onChangeCustomDomain(e.target.value)}
                placeholder="acme--qa.sandbox.my.salesforce.com"
                className="w-full px-2 py-1 text-[11px] font-mono bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
            </div>
          )}

          {(authError || (liveStatus && !liveStatus.configured)) && (
            <div className="space-y-1">
              {authError && (
                <p role="alert" className="text-[10px] text-amber-700 dark:text-amber-300 leading-snug">
                  {authError}
                </p>
              )}
              <button
                type="button"
                onClick={onOpenSetup}
                className="text-[10px] font-medium text-sky-700 dark:text-sky-400 hover:underline"
              >
                {liveStatus?.configured
                  ? 'Manage OAuth connection settings'
                  : 'Configure Connected App credentials'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Push / Pull Actions */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={isBusy || (pushCount === 0 && conflictCount === 0)}
          onClick={onPush}
          aria-label="Push local metadata changes to org"
          className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap bg-sky-600 hover:bg-sky-700 text-white disabled:bg-slate-200 disabled:text-slate-500 dark:disabled:bg-slate-800 dark:disabled:text-slate-500"
        >
          {operation === 'pushing' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span className="tabular-nums">
            {operation === 'pushing'
              ? isLiveConnected
                ? 'Deploying'
                : 'Pushing'
              : pushCount + conflictCount > 0
                ? `Push (${pushCount + conflictCount})`
                : 'Push (0)'}
          </span>
        </button>

        <button
          type="button"
          disabled={isBusy || (!isLiveConnected && pullCount === 0)}
          onClick={onPull}
          aria-label="Pull remote metadata changes from org"
          className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
        >
          {operation === 'pulling' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-600 dark:text-sky-400" aria-hidden="true" />
          ) : (
            <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span className="tabular-nums">
            {operation === 'pulling' ? (isLiveConnected ? 'Retrieving' : 'Pulling') : `Pull (${pullCount})`}
          </span>
        </button>
      </div>

      <button
        type="button"
        onClick={onOpenSyncReview}
        className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors"
      >
        <span>Review Selective Pull / Deploy ({totalPending})</span>
      </button>

      {/* Sync Summary & Expandable Queue */}
      <div className="space-y-1.5">
        <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
          {syncState.lastActionSummary}
        </p>

        <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
          <button
            type="button"
            aria-expanded={isExpanded}
            onClick={() => setIsExpanded((v) => !v)}
            className="inline-flex items-center gap-1 font-sans font-medium text-slate-700 dark:text-slate-300 hover:text-sky-600 dark:hover:text-sky-400 transition-colors"
          >
            {isExpanded ? (
              <ChevronDown className="w-3 h-3" aria-hidden="true" />
            ) : (
              <ChevronRight className="w-3 h-3" aria-hidden="true" />
            )}
            <span>
              {totalPending > 0
                ? `Tracked Diff (${totalPending})`
                : `All Synced (${summary.syncedCount})`}
            </span>
          </button>
          <span>Push: {formatRelativeSyncTime(syncState.lastPushAt)}</span>
        </div>

        <AnimatePresence initial={false}>
          {isExpanded && (
            <motion.div
              key="sfdx-diff-drawer"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden"
            >
              <div className="mt-1.5 pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                {pendingItems.length === 0 ? (
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                    All {summary.syncedCount} metadata files match {syncState.scratchOrgAlias}.
                  </p>
                ) : (
                  <ul className="max-h-36 overflow-y-auto space-y-1">
                    {pendingItems.map((item) => {
                      const badge =
                        item.status === 'conflict'
                          ? { text: '!', cls: 'text-rose-600 dark:text-rose-400' }
                          : item.status === 'local-new'
                            ? { text: 'A', cls: 'text-sky-600 dark:text-sky-400' }
                            : item.status === 'local-modified'
                              ? { text: 'M', cls: 'text-amber-600 dark:text-amber-400' }
                              : { text: '↓', cls: 'text-sky-600 dark:text-sky-400' };

                      const canSelectLocal = item.status !== 'remote-new';
                      return (
                        <li
                          key={`${item.direction}-${item.fileId}`}
                          className="flex items-center justify-between gap-1 px-1.5 py-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
                        >
                          {canSelectLocal ? (
                            <button
                              type="button"
                              onClick={() => onSelectFile(item.fileId)}
                              className="flex-1 flex items-center justify-between gap-2 text-left min-w-0"
                            >
                              <span className="font-mono text-[11px] text-slate-800 dark:text-slate-200 truncate">
                                {item.fileName}
                              </span>
                              <span className={`font-mono text-[11px] font-bold shrink-0 ${badge.cls}`}>
                                {badge.text}
                              </span>
                            </button>
                          ) : (
                            <div className="flex-1 flex items-center justify-between gap-2 min-w-0">
                              <span className="font-mono text-[11px] text-slate-600 dark:text-slate-400 truncate">
                                {item.fileName}
                              </span>
                              <span className={`font-mono text-[11px] font-bold shrink-0 ${badge.cls}`}>
                                {badge.text}
                              </span>
                            </div>
                          )}

                          <button
                            type="button"
                            onClick={() => onCompareTrackedDiff(item)}
                            className="px-1.5 py-0.5 text-[10px] font-medium text-sky-700 dark:text-sky-300 hover:underline shrink-0"
                          >
                            Diff
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}

                <div className="flex items-center justify-between gap-1.5 px-2 py-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded">
                  <code className="text-[10px] font-mono text-slate-700 dark:text-slate-300 truncate">
                    {cliCommand}
                  </code>
                  <button
                    type="button"
                    onClick={handleCopyCli}
                    aria-label="Copy SFDX CLI command"
                    className="p-0.5 text-slate-500 hover:text-sky-600 dark:text-slate-400 dark:hover:text-sky-400 shrink-0"
                  >
                    {copiedCmd ? (
                      <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
}

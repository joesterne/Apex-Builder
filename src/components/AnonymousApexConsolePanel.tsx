import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FolderTree,
  History,
  Loader2,
  Play,
  RotateCcw,
  TerminalSquare,
  Trash2,
} from 'lucide-react';
import {
  ANONYMOUS_APEX_PRESETS,
  ANONYMOUS_HISTORY_STORAGE_KEY,
  appendAnonymousHistory,
  createHistoryEntryFromResult,
  executeAnonymousApexLocally,
  loadSavedAnonymousHistory,
  normalizeLiveExecuteAnonymousResult,
  type AnonymousApexExecutionResult,
  type AnonymousApexHistoryEntry,
  type LiveExecuteAnonymousApiPayload,
} from '../lib/anonymousApexEngine';
import type { ApexFile } from '../lib/apexTypes';

interface AnonymousApexConsolePanelProps {
  workspaceFiles: ApexFile[];
  sfConnected: boolean;
  sfOrgLabel?: string;
  onInspectInWaterfall: (title: string, rawLog: string) => void;
}

type LeftView = 'editor' | 'history';
type OutputTab = 'debug' | 'governor' | 'raw';

const DRAFT_STORAGE_KEY = 'apexforge_anon_draft_v1';

function loadInitialDraft(): string {
  try {
    const saved = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (saved && saved.trim()) return saved;
  } catch {
    // Ignore storage access failure
  }
  return ANONYMOUS_APEX_PRESETS[0].code;
}

export function AnonymousApexConsolePanel({
  workspaceFiles,
  sfConnected,
  sfOrgLabel,
  onInspectInWaterfall,
}: AnonymousApexConsolePanelProps) {
  const [scriptCode, setScriptCode] = useState<string>(loadInitialDraft);
  const [selectedPresetId, setSelectedPresetId] = useState<string>(ANONYMOUS_APEX_PRESETS[0].id);
  const [leftView, setLeftView] = useState<LeftView>('editor');
  const [outputTab, setOutputTab] = useState<OutputTab>('debug');
  const [isRunning, setIsRunning] = useState(false);
  const [executionError, setExecutionError] = useState<string | null>(null);
  const [latestResult, setLatestResult] = useState<AnonymousApexExecutionResult | null>(null);
  const [history, setHistory] = useState<AnonymousApexHistoryEntry[]>(loadSavedAnonymousHistory);
  const [copiedLog, setCopiedLog] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_STORAGE_KEY, scriptCode);
    } catch {
      // Ignore
    }
  }, [scriptCode]);

  useEffect(() => {
    try {
      localStorage.setItem(ANONYMOUS_HISTORY_STORAGE_KEY, JSON.stringify(history));
    } catch {
      // Ignore
    }
  }, [history]);

  const recordResult = (codeToRecord: string, result: AnonymousApexExecutionResult) => {
    setLatestResult(result);
    const entry = createHistoryEntryFromResult(codeToRecord, result);
    setHistory((prev) => appendAnonymousHistory(prev, entry));
    setOutputTab('debug');
  };

  const handleRunExecute = async (overrideCode?: string) => {
    const codeToRun = overrideCode ?? scriptCode;
    if (!codeToRun.trim() || isRunning) return;

    setExecutionError(null);

    if (sfConnected) {
      setIsRunning(true);
      try {
        const res = await fetch('/api/salesforce/execute-anonymous', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: codeToRun }),
        });
        const data = (await res.json()) as LiveExecuteAnonymousApiPayload & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Live Salesforce Execute Anonymous request failed.');
        }
        const normalized = normalizeLiveExecuteAnonymousResult({
          ...data,
          orgLabel: data.orgLabel || sfOrgLabel || 'Connected Salesforce Org',
        });
        recordResult(codeToRun, normalized);
      } catch (err) {
        setExecutionError(err instanceof Error ? err.message : 'Live execution failed.');
      } finally {
        setIsRunning(false);
      }
      return;
    }

    const localResult = executeAnonymousApexLocally(
      codeToRun,
      workspaceFiles,
      'Local Sandbox Runner'
    );
    recordResult(codeToRun, localResult);
  };

  const handlePresetChange = (presetId: string) => {
    setSelectedPresetId(presetId);
    const found = ANONYMOUS_APEX_PRESETS.find((p) => p.id === presetId);
    if (found) {
      setScriptCode(found.code);
      setLeftView('editor');
    }
  };

  const handleLoadHistoryEntry = (entry: AnonymousApexHistoryEntry) => {
    setScriptCode(entry.code);
    setLatestResult({
      id: entry.id,
      executedAt: entry.executedAt,
      mode: entry.mode,
      orgLabel: entry.orgLabel,
      compiled: entry.compiled,
      success: entry.success,
      compileProblem: entry.compileProblem,
      exceptionMessage: entry.exceptionMessage,
      exceptionStackTrace: entry.exceptionStackTrace,
      line: entry.line,
      durationMs: entry.durationMs,
      debugLines: entry.debugLines,
      rawLog: entry.rawLog,
      governor: entry.governor,
    });
    setLeftView('editor');
    setOutputTab('debug');
  };

  const handleCopyRawLog = () => {
    if (!latestResult?.rawLog) return;
    navigator.clipboard?.writeText(latestResult.rawLog);
    setCopiedLog(true);
    setTimeout(() => setCopiedLog(false), 1500);
  };

  const lineCount = scriptCode.split(/\r?\n/).length;

  return (
    <div data-testid="anonymous-apex-console" className="space-y-2">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100 shrink-0">
            <TerminalSquare className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <span>Anonymous Apex</span>
          </div>

          <span className="text-[11px] font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap">
            {sfConnected ? `Live: ${sfOrgLabel || 'Salesforce'}` : 'Local Runner'}
          </span>

          <div
            role="group"
            aria-label="Anonymous console view"
            className="inline-flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
          >
            <button
              type="button"
              aria-pressed={leftView === 'editor'}
              onClick={() => setLeftView('editor')}
              className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                leftView === 'editor'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Script Editor
            </button>
            <button
              type="button"
              aria-pressed={leftView === 'history'}
              onClick={() => setLeftView('history')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                leftView === 'history'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <History className="w-3 h-3" aria-hidden="true" />
              <span className="tabular-nums">History ({history.length})</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <label htmlFor="anon-preset-select" className="sr-only">
            Load anonymous Apex preset
          </label>
          <select
            id="anon-preset-select"
            value={selectedPresetId}
            onChange={(e) => handlePresetChange(e.target.value)}
            className="max-w-[160px] px-2 py-1 text-[11px] font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded text-slate-800 dark:text-slate-200"
          >
            {ANONYMOUS_APEX_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setScriptCode('')}
            aria-label="Clear anonymous Apex editor"
            title="Clear script"
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded whitespace-nowrap"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            <span>Clear</span>
          </button>

          {latestResult && (
            <button
              type="button"
              data-testid="inspect-in-waterfall-btn"
              onClick={() =>
                onInspectInWaterfall(
                  `Anonymous Apex (${latestResult.mode === 'live' ? 'Live Org' : 'Local'})`,
                  latestResult.rawLog
                )
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 border border-sky-300 dark:border-sky-800 hover:bg-sky-100 dark:hover:bg-sky-900/60 rounded transition-colors whitespace-nowrap"
            >
              <FolderTree className="w-3 h-3" aria-hidden="true" />
              <span>Inspect in Waterfall</span>
            </button>
          )}

          <button
            type="button"
            data-testid="run-anonymous-apex-btn"
            disabled={isRunning || !scriptCode.trim()}
            onClick={() => void handleRunExecute()}
            className="inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded transition-colors whitespace-nowrap"
          >
            {isRunning ? (
              <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
            ) : (
              <Play className="w-3 h-3 fill-current" aria-hidden="true" />
            )}
            <span>{isRunning ? 'Executing...' : 'Execute Anonymous'}</span>
          </button>
        </div>
      </div>

      {executionError && (
        <div
          role="alert"
          className="flex items-center gap-2 px-3 py-1.5 text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{executionError}</span>
        </div>
      )}

      {/* Split Workspace: Editor / History (left) + Output / Waterfall Handoff (right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5">
        {/* Left Pane */}
        <div className="lg:col-span-6 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-slate-50/40 dark:bg-slate-900/40 flex flex-col h-[212px]">
          {leftView === 'editor' ? (
            <>
              <textarea
                aria-label="Anonymous Apex script editor"
                data-testid="anonymous-apex-textarea"
                value={scriptCode}
                onChange={(e) => setScriptCode(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    void handleRunExecute();
                    return;
                  }
                  if (e.key === 'Tab') {
                    e.preventDefault();
                    const el = e.currentTarget;
                    const start = el.selectionStart;
                    const end = el.selectionEnd;
                    const updated = scriptCode.slice(0, start) + '    ' + scriptCode.slice(end);
                    setScriptCode(updated);
                    requestAnimationFrame(() => {
                      el.selectionStart = el.selectionEnd = start + 4;
                    });
                  }
                }}
                spellCheck={false}
                placeholder="Write Anonymous Apex statements (e.g., System.debug('Hello');) and press Ctrl+Enter / Cmd+Enter..."
                className="flex-1 w-full p-2.5 font-mono text-xs leading-5 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 resize-none focus:outline-none focus:ring-2 focus:ring-inset focus:ring-sky-600"
              />
              <div className="flex items-center justify-between px-3 py-1 bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                <span>{lineCount} line{lineCount === 1 ? '' : 's'}</span>
                <span>Shortcut: Ctrl/Cmd + Enter to execute</span>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col min-h-0 bg-white dark:bg-slate-950">
              <div className="flex items-center justify-between px-3 py-1.5 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-[11px]">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Execution History ({history.length})
                </span>
                {history.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setHistory([])}
                    className="inline-flex items-center gap-1 text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
                  >
                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                    <span>Clear History</span>
                  </button>
                )}
              </div>

              {history.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center p-4 text-center text-xs text-slate-500 dark:text-slate-400">
                  <Clock className="w-4 h-4 mb-1.5 text-slate-400" aria-hidden="true" />
                  <span>No Anonymous Apex runs recorded yet. Execute a script to save it here.</span>
                </div>
              ) : (
                <div
                  data-testid="anonymous-history-list"
                  className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-900"
                >
                  {history.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-900/60"
                    >
                      <button
                        type="button"
                        onClick={() => handleLoadHistoryEntry(item)}
                        className="flex-1 min-w-0 text-left"
                      >
                        <div className="flex items-center gap-1.5 text-[11px]">
                          <span
                            className={`font-mono font-semibold ${
                              item.success
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-rose-700 dark:text-rose-400'
                            }`}
                          >
                            {item.success ? 'SUCCESS' : item.compiled ? 'EXCEPTION' : 'COMPILE ERR'}
                          </span>
                          <span className="text-slate-400" aria-hidden="true">·</span>
                          <span className="font-mono text-slate-700 dark:text-slate-300 truncate">
                            {item.snippetPreview}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {item.mode === 'live' ? 'Live' : 'Local'} · {item.durationMs}ms · {item.summary}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          onInspectInWaterfall(
                            `History Trace (${item.mode === 'live' ? 'Live' : 'Local'})`,
                            item.rawLog
                          )
                        }
                        aria-label={`Inspect trace for ${item.snippetPreview}`}
                        className="px-2 py-1 text-[11px] font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/60 rounded shrink-0 whitespace-nowrap"
                      >
                        Trace
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Pane: Output, Debug Statements, Governor Summary, Raw Log */}
        <div className="lg:col-span-6 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-white dark:bg-slate-950 flex flex-col h-[212px]">
          {!latestResult ? (
            <div className="flex-1 flex flex-col items-center justify-center p-5 text-center space-y-2">
              <p className="text-xs text-slate-600 dark:text-slate-400 max-w-sm">
                Execute Anonymous Apex to inspect <code className="font-mono">System.debug</code> output, check governor consumption, and jump into the call waterfall.
              </p>
              <button
                type="button"
                onClick={() => void handleRunExecute()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded"
              >
                <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                <span>Run Current Script</span>
              </button>
            </div>
          ) : (
            <>
              {/* Execution Result Status Strip & Output Sub-Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-[11px] shrink-0">
                <div className="flex items-center gap-2 font-mono tabular-nums min-w-0">
                  {latestResult.success ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Success</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 font-semibold text-rose-700 dark:text-rose-400">
                      <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{latestResult.compiled ? 'Runtime Exception' : 'Compile Error'}</span>
                    </span>
                  )}
                  <span className="text-slate-400" aria-hidden="true">·</span>
                  <span className="text-slate-600 dark:text-slate-400">{latestResult.durationMs}ms</span>
                  <span className="text-slate-400" aria-hidden="true">·</span>
                  <span className="text-slate-600 dark:text-slate-400">
                    SOQL {latestResult.governor.soqlQueries}/{latestResult.governor.soqlLimit}
                  </span>
                  <span className="text-slate-400" aria-hidden="true">·</span>
                  <span className="text-slate-600 dark:text-slate-400">
                    DML {latestResult.governor.dmlStatements}/{latestResult.governor.dmlLimit}
                  </span>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {(
                    [
                      { id: 'debug', label: `Debug (${latestResult.debugLines.length})` },
                      { id: 'governor', label: 'Limits' },
                      { id: 'raw', label: 'Raw Log' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      aria-pressed={outputTab === tab.id}
                      onClick={() => setOutputTab(tab.id)}
                      className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                        outputTab === tab.id
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Output Body */}
              <div className="flex-1 overflow-y-auto p-2.5 font-mono text-xs">
                {outputTab === 'debug' && (
                  <div className="space-y-2">
                    {latestResult.compileProblem && (
                      <div className="p-2 rounded bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200">
                        <div className="font-semibold">Compile Error{latestResult.line ? ` (Line ${latestResult.line})` : ''}</div>
                        <div className="mt-0.5 text-[11px]">{latestResult.compileProblem}</div>
                      </div>
                    )}

                    {latestResult.exceptionMessage && (
                      <div className="p-2 rounded bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200">
                        <div className="font-semibold">{latestResult.exceptionMessage}</div>
                        {latestResult.exceptionStackTrace && (
                          <div className="mt-0.5 text-[11px] opacity-90">{latestResult.exceptionStackTrace}</div>
                        )}
                      </div>
                    )}

                    {latestResult.debugLines.length === 0 && latestResult.success ? (
                      <p className="text-slate-500 dark:text-slate-400 font-sans py-3 text-center">
                        Execution succeeded with 0 <code className="font-mono">System.debug</code> statements.
                      </p>
                    ) : (
                      <ul className="divide-y divide-slate-100 dark:divide-slate-900">
                        {latestResult.debugLines.map((line, idx) => (
                          <li key={idx} className="py-1.5 flex items-start gap-2 text-slate-800 dark:text-slate-200">
                            <span className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold shrink-0 select-none">
                              USER_DEBUG
                            </span>
                            <span className="break-all">{line}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {outputTab === 'governor' && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 font-sans">
                    {[
                      { label: 'SOQL Queries', used: latestResult.governor.soqlQueries, limit: latestResult.governor.soqlLimit, unit: '' },
                      { label: 'DML Statements', used: latestResult.governor.dmlStatements, limit: latestResult.governor.dmlLimit, unit: '' },
                      { label: 'DML Rows', used: latestResult.governor.dmlRows, limit: latestResult.governor.dmlRowsLimit, unit: '' },
                      { label: 'CPU Time', used: latestResult.governor.cpuTimeMs, limit: latestResult.governor.cpuLimitMs, unit: 'ms' },
                      { label: 'Heap Size', used: latestResult.governor.heapKb, limit: latestResult.governor.heapLimitKb, unit: 'KB' },
                    ].map((metric) => {
                      const pct = Math.min(100, Math.round((metric.used / metric.limit) * 100));
                      return (
                        <div
                          key={metric.label}
                          className="p-2 border border-slate-200 dark:border-slate-800 rounded bg-slate-50/50 dark:bg-slate-900/40"
                        >
                          <div className="text-[11px] text-slate-600 dark:text-slate-400">{metric.label}</div>
                          <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                            {metric.used} / {metric.limit} {metric.unit}
                          </div>
                          <div className="mt-1 h-1 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                            <div
                              className={`h-full ${metric.used > metric.limit ? 'bg-rose-600' : pct >= 70 ? 'bg-amber-500' : 'bg-sky-600'}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {outputTab === 'raw' && (
                  <div className="space-y-1.5">
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={handleCopyRawLog}
                        className="inline-flex items-center gap-1 font-sans text-[11px] text-sky-700 dark:text-sky-300 hover:underline"
                      >
                        {copiedLog ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedLog ? 'Copied Log' : 'Copy Log'}</span>
                      </button>
                    </div>
                    <pre className="whitespace-pre-wrap break-all text-[11px] leading-5 text-slate-700 dark:text-slate-300">
                      {latestResult.rawLog}
                    </pre>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

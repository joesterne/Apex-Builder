import { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  CloudDownload,
  FileText,
  FolderTree,
} from 'lucide-react';
import {
  buildTestMethodDebugTrace,
  collectExpandableNodeIds,
  flattenCallTree,
  parseRawApexDebugLog,
  type DebugLogCategoryFilter,
  type DebugLogFrameKind,
  type DebugLogNode,
  type DebugLogTraceSummary,
} from '../lib/debugLogWaterfall';
import type { ApexFile, ApexTestMethodResult, ApexTestRunResult } from '../lib/apexTypes';

interface DebugLogWaterfallPanelProps {
  workspaceFiles: ApexFile[];
  latestTestResults: ApexTestRunResult[];
  importedRawLog?: { title: string; rawLog: string } | null;
  sfConnected?: boolean;
  onFetchLiveLogs?: () => Promise<Array<{ id: string; logLength: number; operation: string; status: string; startTime: string; rawLog?: string }>>;
  onJumpToFileLine?: (fileName: string, line: number) => void;
}

interface MethodTraceOption {
  id: string;
  label: string;
  run: ApexTestRunResult;
  method: ApexTestMethodResult;
}

const KIND_STYLES: Record<
  DebugLogFrameKind,
  { tag: string; tagClass: string; barClass: string }
> = {
  execution: {
    tag: 'EXEC',
    tagClass: 'text-slate-700 dark:text-slate-200',
    barClass: 'bg-slate-600 dark:bg-slate-400',
  },
  unit: {
    tag: 'UNIT',
    tagClass: 'text-sky-700 dark:text-sky-300',
    barClass: 'bg-sky-600 dark:bg-sky-500',
  },
  method: {
    tag: 'FN',
    tagClass: 'text-sky-700 dark:text-sky-400',
    barClass: 'bg-sky-500 dark:bg-sky-400',
  },
  soql: {
    tag: 'SOQL',
    tagClass: 'text-indigo-700 dark:text-indigo-300',
    barClass: 'bg-indigo-600 dark:bg-indigo-500',
  },
  dml: {
    tag: 'DML',
    tagClass: 'text-emerald-700 dark:text-emerald-300',
    barClass: 'bg-emerald-600 dark:bg-emerald-500',
  },
  debug: {
    tag: 'DBG',
    tagClass: 'text-amber-700 dark:text-amber-300',
    barClass: 'bg-amber-500 dark:bg-amber-400',
  },
  error: {
    tag: 'ERR',
    tagClass: 'text-rose-700 dark:text-rose-400',
    barClass: 'bg-rose-600 dark:bg-rose-500',
  },
};

export function DebugLogWaterfallPanel({
  workspaceFiles,
  latestTestResults,
  importedRawLog = null,
  sfConnected = false,
  onFetchLiveLogs,
  onJumpToFileLine,
}: DebugLogWaterfallPanelProps) {
  const methodOptions: MethodTraceOption[] = useMemo(() => {
    const items: MethodTraceOption[] = [];
    for (const run of latestTestResults) {
      for (const method of run.methods) {
        items.push({
          id: `${run.testFileId}::${method.name}`,
          label: `${run.testClassName}.${method.name}() [${method.status.toUpperCase()} · ${method.durationMs}ms]`,
          run,
          method,
        });
      }
    }
    return items;
  }, [latestTestResults]);

  const initialCustomTrace = useMemo(
    () =>
      importedRawLog?.rawLog
        ? parseRawApexDebugLog(importedRawLog.rawLog, importedRawLog.title)
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const [selectedOptionId, setSelectedOptionId] = useState<string>(
    () => (initialCustomTrace ? '__custom__' : methodOptions[0]?.id || '')
  );
  const [categoryFilter, setCategoryFilter] = useState<DebugLogCategoryFilter>('all');
  const [isPasteOpen, setIsPasteOpen] = useState(false);
  const [pastedLogText, setPastedLogText] = useState('');
  const [customParsedTrace, setCustomParsedTrace] = useState<DebugLogTraceSummary | null>(
    initialCustomTrace
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    () => initialCustomTrace?.root.id || null
  );
  const [fetchingLogs, setFetchingLogs] = useState(false);
  const [fetchLogError, setFetchLogError] = useState<string | null>(null);

  useEffect(() => {
    if (importedRawLog?.rawLog) {
      const parsed = parseRawApexDebugLog(importedRawLog.rawLog, importedRawLog.title);
      setCustomParsedTrace(parsed);
      setSelectedOptionId('__custom__');
      setExpandedIds(new Set(collectExpandableNodeIds(parsed.root)));
      setSelectedNodeId(parsed.root.id);
    }
  }, [importedRawLog]);

  useEffect(() => {
    if (selectedOptionId === '__custom__' && customParsedTrace) {
      return;
    }
    if (!methodOptions.some((o) => o.id === selectedOptionId) && methodOptions.length > 0) {
      setSelectedOptionId(methodOptions[0].id);
    }
  }, [customParsedTrace, methodOptions, selectedOptionId]);

  const activeTrace: DebugLogTraceSummary | null = useMemo(() => {
    if (customParsedTrace && selectedOptionId === '__custom__') {
      return customParsedTrace;
    }
    if (customParsedTrace && methodOptions.length === 0) {
      return customParsedTrace;
    }
    const found =
      methodOptions.find((o) => o.id === selectedOptionId) || methodOptions[0];
    if (!found) return null;
    return buildTestMethodDebugTrace(found.run, found.method, workspaceFiles);
  }, [customParsedTrace, methodOptions, selectedOptionId, workspaceFiles]);

  const [expandedIds, setExpandedIds] = useState<Set<string>>(() =>
    activeTrace ? new Set(collectExpandableNodeIds(activeTrace.root)) : new Set()
  );

  useEffect(() => {
    if (activeTrace) {
      setExpandedIds(new Set(collectExpandableNodeIds(activeTrace.root)));
      setSelectedNodeId(activeTrace.root.id);
    }
  }, [activeTrace]);

  const rows = useMemo(() => {
    if (!activeTrace) return [];
    return flattenCallTree(activeTrace.root, expandedIds, categoryFilter);
  }, [activeTrace, expandedIds, categoryFilter]);

  const selectedNode: DebugLogNode | null = useMemo(() => {
    if (!activeTrace) return null;
    const match = rows.find((r) => r.node.id === selectedNodeId);
    return match ? match.node : activeTrace.root;
  }, [activeTrace, rows, selectedNodeId]);

  const handleToggleNode = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleParsePasted = () => {
    if (!pastedLogText.trim()) return;
    const parsed = parseRawApexDebugLog(pastedLogText, 'Imported Apex Debug Log');
    setCustomParsedTrace(parsed);
    setSelectedOptionId('__custom__');
    setExpandedIds(new Set(collectExpandableNodeIds(parsed.root)));
    setSelectedNodeId(parsed.root.id);
    setIsPasteOpen(false);
  };

  const handleFetchFromOrg = async () => {
    if (!onFetchLiveLogs) return;
    setFetchingLogs(true);
    setFetchLogError(null);
    try {
      const logs = await onFetchLiveLogs();
      const firstWithBody = logs.find((l) => l.rawLog);
      if (!firstWithBody?.rawLog) {
        setFetchLogError('No recent ApexLog traces returned by connected Salesforce org.');
        return;
      }
      const parsed = parseRawApexDebugLog(
        firstWithBody.rawLog,
        `${firstWithBody.operation || 'Live Org Log'} (${firstWithBody.status})`
      );
      setCustomParsedTrace(parsed);
      setSelectedOptionId('__custom__');
      setExpandedIds(new Set(collectExpandableNodeIds(parsed.root)));
      setSelectedNodeId(parsed.root.id);
    } catch (err) {
      setFetchLogError(err instanceof Error ? err.message : 'Failed to load live Apex logs.');
    } finally {
      setFetchingLogs(false);
    }
  };

  if (!activeTrace) {
    return (
      <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
        Run Apex tests or import a Salesforce `.log` trace to inspect the execution waterfall and method call tree.
      </div>
    );
  }

  const totalDur = Math.max(0.5, activeTrace.totalDurationMs);

  return (
    <div data-testid="debug-log-waterfall-panel" className="space-y-2.5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100 shrink-0">
            <FolderTree className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <span>Debug Log Waterfall</span>
          </div>

          <label htmlFor="debug-trace-select" className="sr-only">
            Execution Trace
          </label>
          <select
            id="debug-trace-select"
            value={selectedOptionId}
            onChange={(e) => setSelectedOptionId(e.target.value)}
            className="max-w-[290px] px-2 py-1 text-[11px] font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded text-slate-800 dark:text-slate-200"
          >
            {customParsedTrace && (
              <option value="__custom__">
                [Imported] {customParsedTrace.title} ({customParsedTrace.totalDurationMs}ms)
              </option>
            )}
            {methodOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-2 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-400">
            <span>{activeTrace.totalDurationMs}ms</span>
            <span aria-hidden="true">·</span>
            <span>SOQL {activeTrace.totalSoql}</span>
            <span aria-hidden="true">·</span>
            <span>DML {activeTrace.totalDml}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {/* Category Filters */}
          <div
            role="group"
            aria-label="Filter debug log frames"
            className="inline-flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
          >
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'methods', label: 'Methods' },
                { id: 'soql-dml', label: 'SOQL / DML' },
                { id: 'debug-errors', label: 'Debug / Errors' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={categoryFilter === f.id}
                onClick={() => setCategoryFilter(f.id)}
                className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                  categoryFilter === f.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setExpandedIds(new Set(collectExpandableNodeIds(activeTrace.root)))}
            aria-label="Expand all call tree frames"
            title="Expand all frames"
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded"
          >
            <ChevronsUpDown className="w-3 h-3" aria-hidden="true" />
            <span className="hidden sm:inline">Expand</span>
          </button>

          <button
            type="button"
            onClick={() => setExpandedIds(new Set())}
            aria-label="Collapse all call tree frames"
            title="Collapse all frames"
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded"
          >
            <ChevronsDownUp className="w-3 h-3" aria-hidden="true" />
            <span className="hidden sm:inline">Collapse</span>
          </button>

          {sfConnected && onFetchLiveLogs && (
            <button
              type="button"
              disabled={fetchingLogs}
              onClick={handleFetchFromOrg}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 hover:bg-sky-100 dark:hover:bg-sky-900/60 rounded whitespace-nowrap"
            >
              <CloudDownload className="w-3 h-3" aria-hidden="true" />
              <span>{fetchingLogs ? 'Fetching...' : 'Live Org Logs'}</span>
            </button>
          )}

          <button
            type="button"
            data-testid="debug-log-import-toggle"
            aria-expanded={isPasteOpen}
            onClick={() => setIsPasteOpen((v) => !v)}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded whitespace-nowrap"
          >
            <FileText className="w-3 h-3" aria-hidden="true" />
            <span>{isPasteOpen ? 'Close Import' : 'Paste .log'}</span>
          </button>
        </div>
      </div>

      {fetchLogError && (
        <p role="alert" className="text-[11px] text-amber-700 dark:text-amber-300">
          {fetchLogError}
        </p>
      )}

      {/* Paste Raw Salesforce .log Form */}
      {isPasteOpen && (
        <div className="p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg space-y-2">
          <label
            htmlFor="raw-apex-log-input"
            className="block text-[11px] font-medium text-slate-700 dark:text-slate-300"
          >
            Paste Salesforce Apex Debug Log (CODE_UNIT_STARTED, METHOD_ENTRY, SOQL_EXECUTE_BEGIN, DML_BEGIN, USER_DEBUG)
          </label>
          <textarea
            id="raw-apex-log-input"
            rows={4}
            value={pastedLogText}
            onChange={(e) => setPastedLogText(e.target.value)}
            placeholder="09:12:00.000 (1000000)|EXECUTION_STARTED&#10;09:12:00.002 (3000000)|METHOD_ENTRY|[12]|MyHandler.run&#10;09:12:00.005 (6000000)|SOQL_EXECUTE_BEGIN|[14]|Aggregations:0|SELECT Id FROM Account"
            className="w-full p-2 text-[11px] font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:ring-2 focus:ring-sky-600"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsPasteOpen(false)}
              className="px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleParsePasted}
              disabled={!pastedLogText.trim()}
              className="px-3 py-1 text-[11px] font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded"
            >
              Parse Waterfall
            </button>
          </div>
        </div>
      )}

      {/* Synchronized Call Tree + Waterfall Timeline */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-white dark:bg-slate-950">
        {/* Timeline Header */}
        <div className="grid grid-cols-12 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-[11px] font-mono text-slate-500 dark:text-slate-400">
          <div className="col-span-6 px-3 py-1.5 border-r border-slate-200 dark:border-slate-800 font-sans font-medium text-slate-700 dark:text-slate-300">
            Call Tree & Frame
          </div>
          <div className="col-span-4 px-3 py-1.5 border-r border-slate-200 dark:border-slate-800 flex items-center justify-between tabular-nums">
            <span>0ms</span>
            <span>{Math.round(totalDur * 0.5 * 10) / 10}ms</span>
            <span>{totalDur}ms</span>
          </div>
          <div className="col-span-2 px-3 py-1.5 text-right font-sans font-medium text-slate-700 dark:text-slate-300">
            Self / Limits
          </div>
        </div>

        {/* Rows */}
        <div className="divide-y divide-slate-100 dark:divide-slate-900 max-h-[168px] overflow-y-auto">
          {rows.map(({ node, hasChildren, isExpanded }) => {
            const meta = KIND_STYLES[node.kind];
            const leftPct = Math.max(0, Math.min(96, (node.startMs / totalDur) * 100));
            const widthPct = Math.max(
              2,
              Math.min(100 - leftPct, (node.durationMs / totalDur) * 100)
            );
            const isSelected = selectedNode?.id === node.id;

            return (
              <div
                key={node.id}
                data-testid={`waterfall-row-${node.kind}`}
                className={`grid grid-cols-12 items-center text-xs transition-colors ${
                  isSelected
                    ? 'bg-sky-50/90 dark:bg-sky-950/35'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-900/50'
                }`}
              >
                {/* Method Call Tree Cell */}
                <div
                  className="col-span-6 flex items-center gap-1 py-1.5 pr-2 border-r border-slate-100 dark:border-slate-800/80 min-w-0"
                  style={{ paddingLeft: `${8 + node.depth * 14}px` }}
                >
                  {hasChildren ? (
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${node.label}`}
                      onClick={() => handleToggleNode(node.id)}
                      className="p-0.5 text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 rounded shrink-0"
                    >
                      {isExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                  ) : (
                    <span className="w-4 shrink-0" aria-hidden="true" />
                  )}

                  <span
                    className={`font-mono text-[10px] font-bold shrink-0 w-9 ${meta.tagClass}`}
                  >
                    {meta.tag}
                  </span>

                  <button
                    type="button"
                    onClick={() => setSelectedNodeId(node.id)}
                    className="flex-1 text-left font-mono text-[11px] text-slate-900 dark:text-slate-100 truncate focus-visible:outline-none focus-visible:underline"
                    title={`${node.label} — ${node.detail}`}
                  >
                    {node.label}
                  </button>
                </div>

                {/* Waterfall Span Bar Cell */}
                <div className="col-span-4 px-3 py-1.5 border-r border-slate-100 dark:border-slate-800/80">
                  <div className="relative h-3.5 w-full bg-slate-100 dark:bg-slate-900 rounded-xs overflow-hidden">
                    <div
                      className={`absolute top-0.5 bottom-0.5 rounded-xs ${meta.barClass}`}
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      title={`${node.label}: +${node.startMs}ms, duration ${node.durationMs}ms`}
                    />
                  </div>
                </div>

                {/* Duration & SOQL/DML Cell */}
                <div className="col-span-2 px-3 py-1.5 text-right font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-400 truncate">
                  <span>{node.durationMs}ms</span>
                  {node.soqlCount > 0 && (
                    <span className="ml-1.5 text-indigo-700 dark:text-indigo-300">
                      Q:{node.soqlCount}
                    </span>
                  )}
                  {node.dmlCount > 0 && (
                    <span className="ml-1 text-emerald-700 dark:text-emerald-300">
                      D:{node.dmlCount}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Selected Frame Inspector */}
      {selectedNode && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50/80 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-lg text-[11px]">
          <div className="flex items-center gap-2 min-w-0">
            {selectedNode.kind === 'error' && (
              <AlertOctagon className="w-3.5 h-3.5 text-rose-600 shrink-0" aria-hidden="true" />
            )}
            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
              {selectedNode.label}
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-slate-600 dark:text-slate-400 truncate">
              {selectedNode.detail}
            </span>
          </div>

          <div className="flex items-center gap-3 font-mono tabular-nums text-slate-600 dark:text-slate-400 shrink-0">
            <span>Start +{selectedNode.startMs}ms</span>
            <span>Total {selectedNode.durationMs}ms</span>
            <span>Self {selectedNode.selfMs}ms</span>
            {selectedNode.fileName && selectedNode.lineNumber && onJumpToFileLine && (
              <button
                type="button"
                onClick={() => onJumpToFileLine(selectedNode.fileName!, selectedNode.lineNumber!)}
                className="font-sans font-semibold text-sky-700 dark:text-sky-300 hover:underline"
              >
                Jump to {selectedNode.fileName}:{selectedNode.lineNumber}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, AlertTriangle, ArrowUpRight, Check, Copy, Info, Loader2, Terminal } from 'lucide-react';
import { AnonymousApexConsolePanel } from './AnonymousApexConsolePanel';
import { CoverageProgressBar, CoveragePulseIndicator } from './CoverageProgressBar';
import { DebugLogWaterfallPanel } from './DebugLogWaterfallPanel';
import { DiagnosticsTabBadge } from './DiagnosticsTabBadge';
import { GovernorLimitChart } from './GovernorLimitChart';
import { buildSfdxCommands, generateMetadataXml } from '../lib/apexFormatter';
import { summarizeDiagnosticsTabSignals } from '../lib/diagnosticsSignals';
import { computeSuiteProgressMetrics, getCoverageVisualState } from '../lib/testRunnerProgress';
import type {
  ApexDiagnostic,
  ApexFile,
  ApexTestRunResult,
  BulkificationFinding,
  TestExecutionProgress,
  WorkspaceBulkificationSummary,
} from '../lib/apexTypes';

export type BottomTab =
  | 'problems'
  | 'tests'
  | 'governor'
  | 'debuglog'
  | 'anonymous'
  | 'bulkification'
  | 'sfdx';

interface BottomDiagnosticsPanelProps {
  activeTab: BottomTab;
  onChangeTab: (tab: BottomTab) => void;
  activeFile: ApexFile;
  workspaceFiles?: ApexFile[];
  diagnostics: ApexDiagnostic[];
  latestTestResults: ApexTestRunResult[];
  executionProgress: TestExecutionProgress;
  workspaceBulkification: WorkspaceBulkificationSummary;
  importedRawLog?: { title: string; rawLog: string } | null;
  sfConnected?: boolean;
  sfOrgLabel?: string;
  onInspectDebugLog?: (title: string, rawLog: string) => void;
  onFetchLiveLogs?: () => Promise<Array<{ id: string; logLength: number; operation: string; status: string; startTime: string; rawLog?: string }>>;
  onJumpToLine: (line: number) => void;
  onJumpToFileLine: (fileId: string, line: number) => void;
  onOpenFullBulkificationView: () => void;
  onOpenCustomRules?: () => void;
  onBulkifyFinding: (finding: BulkificationFinding) => void;
  onFixWithAi: (diagnostic: ApexDiagnostic) => void;
}

export function BottomDiagnosticsPanel({
  activeTab,
  onChangeTab,
  activeFile,
  workspaceFiles = [],
  diagnostics,
  latestTestResults,
  executionProgress,
  workspaceBulkification,
  importedRawLog = null,
  sfConnected = false,
  sfOrgLabel,
  onInspectDebugLog,
  onFetchLiveLogs,
  onJumpToLine,
  onJumpToFileLine,
  onOpenFullBulkificationView,
  onOpenCustomRules,
  onBulkifyFinding,
  onFixWithAi,
}: BottomDiagnosticsPanelProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const metaXml = generateMetadataXml(activeFile);
  const commands = buildSfdxCommands(activeFile);
  const progressMetrics = computeSuiteProgressMetrics(executionProgress, latestTestResults);

  const totalPassed = latestTestResults.reduce((acc, r) => acc + r.passed, 0);
  const totalFailed = latestTestResults.reduce((acc, r) => acc + r.failed, 0);

  // Peak governor metrics across latest test run
  const peakGovernor = latestTestResults
    .flatMap((r) => r.methods)
    .reduce(
      (peak, m) => ({
        soqlQueries: Math.max(peak.soqlQueries, m.governor.soqlQueries),
        soqlLimit: m.governor.soqlLimit,
        dmlStatements: Math.max(peak.dmlStatements, m.governor.dmlStatements),
        dmlLimit: m.governor.dmlLimit,
        dmlRows: Math.max(peak.dmlRows, m.governor.dmlRows),
        dmlRowsLimit: m.governor.dmlRowsLimit,
        cpuTimeMs: Math.max(peak.cpuTimeMs, m.governor.cpuTimeMs),
        cpuLimitMs: m.governor.cpuLimitMs,
        heapKb: Math.max(peak.heapKb, m.governor.heapKb),
        heapLimitKb: m.governor.heapLimitKb,
      }),
      {
        soqlQueries: 0,
        soqlLimit: 100,
        dmlStatements: 0,
        dmlLimit: 150,
        dmlRows: 0,
        dmlRowsLimit: 10000,
        cpuTimeMs: 0,
        cpuLimitMs: 10000,
        heapKb: 0,
        heapLimitKb: 6000,
      }
    );

  const tabSignals = useMemo(
    () =>
      summarizeDiagnosticsTabSignals({
        activeFileId: activeFile.id,
        activeFileName: activeFile.name,
        diagnostics,
        workspaceBulkification,
        peakGovernor,
        latestTestResults,
      }),
    [activeFile.id, activeFile.name, diagnostics, workspaceBulkification, peakGovernor, latestTestResults]
  );

  const copyText = (key: string, value: string) => {
    navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  return (
    <section
      aria-label="Diagnostics and Test Output"
      className={`relative z-10 ${
        activeTab === 'governor' || activeTab === 'debuglog' || activeTab === 'anonymous'
          ? 'min-h-[340px] lg:h-[388px]'
          : 'h-64'
      } shrink-0 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 flex flex-col`}
    >
      {/* Panel Tabs */}
      <div className="flex items-center justify-between gap-2 px-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 overflow-x-auto shrink-0">
        <div role="tablist" aria-label="Bottom panel views" className="flex items-center gap-3">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'problems'}
            onClick={() => onChangeTab('problems')}
            className={`inline-flex items-center gap-1 py-2 text-[11px] font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'problems'
                ? 'border-sky-600 text-slate-900 dark:text-slate-100'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <span>Problems</span>
            <DiagnosticsTabBadge
              count={tabSignals.problemsCount}
              tone={
                tabSignals.problemsErrorCount > 0 || tabSignals.problemsHasGovernorWarning
                  ? 'error'
                  : tabSignals.problemsCount > 0
                    ? 'warning'
                    : 'neutral'
              }
              pulse={tabSignals.problemsHasGovernorWarning}
            />
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'tests'}
            onClick={() => onChangeTab('tests')}
            className={`inline-flex items-center gap-1 py-2 text-[11px] font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'tests'
                ? 'border-sky-600 text-slate-900 dark:text-slate-100'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <span>Test Results</span>
            <DiagnosticsTabBadge
              count={
                tabSignals.failedTestCount > 0
                  ? tabSignals.failedTestCount
                  : tabSignals.passedTestCount
              }
              label={
                tabSignals.failedTestCount > 0
                  ? `${tabSignals.passedTestCount} Pass · ${tabSignals.failedTestCount} Fail`
                  : `${tabSignals.passedTestCount} Pass`
              }
              tone={tabSignals.failedTestCount > 0 ? 'error' : 'success'}
              showZero={latestTestResults.length > 0}
            />
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'governor'}
            onClick={() => onChangeTab('governor')}
            className={`inline-flex items-center gap-1 py-2 text-[11px] font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'governor'
                ? 'border-sky-600 text-slate-900 dark:text-slate-100'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <span>Governor Limits</span>
            <DiagnosticsTabBadge
              count={tabSignals.governorBadgeCount}
              tone={tabSignals.governorMaxSeverity === 'error' ? 'error' : 'warning'}
              pulse={tabSignals.governorHasWarning}
            />
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'debuglog'}
            onClick={() => onChangeTab('debuglog')}
            className={`inline-flex items-center gap-1 py-2 text-[11px] font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'debuglog'
                ? 'border-sky-600 text-slate-900 dark:text-slate-100'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <span>Debug Log</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'anonymous'}
            onClick={() => onChangeTab('anonymous')}
            className={`inline-flex items-center gap-1 py-2 text-[11px] font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'anonymous'
                ? 'border-sky-600 text-slate-900 dark:text-slate-100'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <span>Anonymous Apex</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'bulkification'}
            onClick={() => onChangeTab('bulkification')}
            className={`inline-flex items-center gap-1 py-2 text-[11px] font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'bulkification'
                ? 'border-sky-600 text-slate-900 dark:text-slate-100'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <span>Bulkification</span>
            <DiagnosticsTabBadge
              count={tabSignals.bulkificationCount}
              tone={tabSignals.bulkificationHasGovernorWarning ? 'error' : 'warning'}
              pulse={tabSignals.bulkificationHasGovernorWarning}
            />
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'sfdx'}
            onClick={() => onChangeTab('sfdx')}
            className={`py-2 text-[11px] font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'sfdx'
                ? 'border-sky-600 text-slate-900 dark:text-slate-100'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            SFDX & Meta
          </button>
        </div>
      </div>

      {/* Panel Body */}
      <div className="flex-1 overflow-y-auto p-3">
        {activeTab === 'problems' && (
          <div className="space-y-2">
            {onOpenCustomRules && (
              <div className="flex items-center justify-between gap-2 px-2 py-1 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-[11px]">
                <span className="text-slate-600 dark:text-slate-400">
                  Built-in Apex governor & security checks plus custom AST policy rules
                </span>
                <button
                  type="button"
                  onClick={onOpenCustomRules}
                  className="inline-flex items-center gap-1 font-medium text-sky-700 dark:text-sky-300 hover:underline whitespace-nowrap shrink-0"
                >
                  <span>Custom AST Rules</span>
                  <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                </button>
              </div>
            )}

            {diagnostics.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                No governor limit or security diagnostics detected in {activeFile.name}.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {diagnostics.map((diag) => {
                  const SevIcon =
                    diag.severity === 'error'
                      ? AlertCircle
                      : diag.severity === 'warning'
                        ? AlertTriangle
                        : Info;

                  return (
                    <div
                      key={diag.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-2 px-2 hover:bg-slate-50 dark:hover:bg-slate-900/50 rounded"
                    >
                      <button
                        type="button"
                        onClick={() => onJumpToLine(diag.line)}
                        className="flex items-start gap-2.5 text-left min-w-0 flex-1"
                      >
                        <SevIcon
                          className={`w-4 h-4 mt-0.5 shrink-0 ${
                            diag.severity === 'error'
                              ? 'text-red-600 dark:text-red-400'
                              : diag.severity === 'warning'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-sky-600 dark:text-sky-400'
                          }`}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <div className="text-xs text-slate-900 dark:text-slate-100 font-medium">
                            {diag.message}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            <span className="font-mono tabular-nums">Line {diag.line}</span>
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            <span className="font-mono">{diag.ruleId}</span>
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            <span>{diag.suggestion}</span>
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => onFixWithAi(diag)}
                        className="px-2.5 py-1 text-xs font-medium text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 hover:bg-sky-50 dark:hover:bg-sky-950/60 rounded transition-colors whitespace-nowrap shrink-0"
                      >
                        Fix with AI
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'tests' && (
          <div className="space-y-3">
            <AnimatePresence initial={false}>
              {executionProgress.isRunning && (
                <motion.div
                  key="bottom-runner-progress"
                  initial={{ opacity: 0, height: 0, y: -4 }}
                  animate={{ opacity: 1, height: 'auto', y: 0 }}
                  exit={{ opacity: 0, height: 0, y: -4 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <div className="p-2.5 bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/80 rounded-lg space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 text-slate-800 dark:text-slate-200 font-medium min-w-0">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
                        <span className="truncate font-mono">
                          Running {executionProgress.currentClassName || 'Apex tests'}...
                        </span>
                      </div>
                      <span className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-400 shrink-0">
                        {executionProgress.completedClasses}/{executionProgress.totalClasses} · {progressMetrics.executionPercent}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                      <motion.div
                        className="h-full bg-sky-600 dark:bg-sky-500 rounded-full"
                        initial={{ width: '0%' }}
                        animate={{ width: `${Math.max(8, progressMetrics.executionPercent)}%` }}
                        transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                      />
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {latestTestResults.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                Run tests from the top bar to inspect Apex method assertions and execution logs.
              </p>
            ) : (
              <div className="space-y-3">
                {latestTestResults.map((run, idx) => (
                  <motion.div
                    key={run.testFileId}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.22,
                      delay: idx * 0.04,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                    className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden"
                  >
                    <div className="px-3 py-2 bg-slate-50 dark:bg-slate-900 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {run.testClassName}
                        </span>
                        <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                          <span className={run.failed > 0 ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-emerald-600 dark:text-emerald-400 font-semibold'}>
                            {run.passed}/{run.methods.length} Passed
                          </span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`inline-flex items-center gap-1.5 font-semibold ${
                              getCoverageVisualState(run.coveragePercent).textColorClass
                            }`}
                          >
                            <CoveragePulseIndicator percent={run.coveragePercent} showLabel={false} />
                            {run.coveragePercent}% Coverage
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{run.durationMs}ms</span>
                        </div>
                      </div>
                      <CoverageProgressBar
                        percent={run.coveragePercent}
                        label={`${run.testClassName} line coverage`}
                        heightClass="h-1.5"
                        runSeq={executionProgress.lastRunSeq}
                        isRunning={executionProgress.runningTestFileIds.includes(run.testFileId)}
                      />
                    </div>

                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {run.methods.map((m) => (
                        <div key={m.name} className="px-3 py-2 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`font-mono font-semibold ${
                                  m.status === 'pass'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-red-600 dark:text-red-400'
                                }`}
                              >
                                {m.status === 'pass' ? 'PASS' : 'FAIL'}
                              </span>
                              <span className="font-mono text-slate-800 dark:text-slate-200 truncate">
                                {m.name}()
                              </span>
                            </div>
                            <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                              SOQL {m.governor.soqlQueries}/100 · {m.durationMs}ms
                            </span>
                          </div>
                          {m.message && (
                            <p className="mt-1 font-mono text-[11px] text-red-600 dark:text-red-400">
                              {m.message}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </motion.div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'governor' && (
          <div className="space-y-3">
            <GovernorLimitChart
              latestTestResults={latestTestResults}
              peakGovernor={peakGovernor}
              activeFileName={activeFile.name}
            />

            {tabSignals.staticGovernorFindings.length > 0 && (
              <div className="p-2.5 rounded-lg border border-rose-200 dark:border-rose-900/70 bg-rose-50/70 dark:bg-rose-950/30 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
                  <span className="inline-flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      Static Analysis Governor Warnings ({tabSignals.staticGovernorFindings.length})
                    </span>
                  </span>
                </div>
                <div className="space-y-1">
                  {tabSignals.staticGovernorFindings.map((finding) => (
                    <button
                      key={finding.id}
                      type="button"
                      onClick={() => onJumpToFileLine(finding.fileId, finding.line)}
                      className="w-full flex items-center justify-between gap-2 px-2 py-1 text-left text-[11px] rounded hover:bg-rose-100/80 dark:hover:bg-rose-900/40 transition-colors"
                    >
                      <span className="text-slate-800 dark:text-slate-200 truncate">
                        <span className="font-mono font-semibold text-rose-700 dark:text-rose-300">
                          {finding.fileName}:{finding.line}
                        </span>{' '}
                        · {finding.message}
                      </span>
                      <span className="font-mono text-[10px] text-rose-700 dark:text-rose-300 shrink-0">
                        {finding.ruleId}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {[
                {
                  label: 'SOQL Queries',
                  used: peakGovernor.soqlQueries,
                  limit: peakGovernor.soqlLimit,
                  unit: '',
                },
                {
                  label: 'DML Statements',
                  used: peakGovernor.dmlStatements,
                  limit: peakGovernor.dmlLimit,
                  unit: '',
                },
                {
                  label: 'DML Rows',
                  used: peakGovernor.dmlRows,
                  limit: peakGovernor.dmlRowsLimit,
                  unit: '',
                },
                {
                  label: 'CPU Time',
                  used: peakGovernor.cpuTimeMs,
                  limit: peakGovernor.cpuLimitMs,
                  unit: 'ms',
                },
                {
                  label: 'Heap Size',
                  used: peakGovernor.heapKb,
                  limit: peakGovernor.heapLimitKb,
                  unit: 'KB',
                },
              ].map((item) => {
                const pct = Math.min(100, Math.round((item.used / item.limit) * 100));
                const isOver = item.used > item.limit;
                const isWarn = !isOver && pct >= 70;
                return (
                  <div
                    key={item.label}
                    className="p-3 border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50/50 dark:bg-slate-900/40"
                  >
                    <div className="text-xs text-slate-600 dark:text-slate-400">{item.label}</div>
                    <div
                      className={`mt-1 font-mono text-sm font-semibold tabular-nums ${
                        isOver
                          ? 'text-red-600 dark:text-red-400'
                          : isWarn
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {item.used} / {item.limit} {item.unit}
                    </div>
                    <div className="mt-2 h-1.5 w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                      <motion.div
                        className={`h-full rounded-full ${
                          isOver
                            ? 'bg-red-600'
                            : isWarn
                              ? 'bg-amber-500'
                              : 'bg-sky-600'
                        }`}
                        initial={{ width: '0%' }}
                        animate={{ width: `${pct}%` }}
                        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {activeTab === 'debuglog' && (
          <DebugLogWaterfallPanel
            workspaceFiles={workspaceFiles}
            latestTestResults={latestTestResults}
            importedRawLog={importedRawLog}
            sfConnected={sfConnected}
            onFetchLiveLogs={onFetchLiveLogs}
            onJumpToFileLine={(fileName, line) => {
              const target = workspaceFiles.find(
                (f) => f.name.toLowerCase() === fileName.toLowerCase()
              );
              if (target) {
                onJumpToFileLine(target.id, line);
              } else {
                onJumpToLine(line);
              }
            }}
          />
        )}

        {activeTab === 'anonymous' && (
          <AnonymousApexConsolePanel
            workspaceFiles={workspaceFiles}
            sfConnected={sfConnected}
            sfOrgLabel={sfOrgLabel}
            onInspectInWaterfall={(title, rawLog) => {
              onInspectDebugLog?.(title, rawLog);
            }}
          />
        )}

        {activeTab === 'bulkification' && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 px-2 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs">
              <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                <span>{workspaceBulkification.totalFilesScanned} files scanned</span>
                <span aria-hidden="true">·</span>
                <span className={workspaceBulkification.dmlInLoopCount > 0 ? 'text-red-600 dark:text-red-400 font-semibold' : ''}>
                  {workspaceBulkification.dmlInLoopCount} DML in loops
                </span>
                <span aria-hidden="true">·</span>
                <span className={workspaceBulkification.soqlInLoopCount > 0 ? 'text-red-600 dark:text-red-400 font-semibold' : ''}>
                  {workspaceBulkification.soqlInLoopCount} SOQL in loops
                </span>
                <span aria-hidden="true">·</span>
                <span className={workspaceBulkification.collectionAntiPatternCount > 0 ? 'text-amber-600 dark:text-amber-400 font-semibold' : ''}>
                  {workspaceBulkification.collectionAntiPatternCount} collection anti-patterns
                </span>
              </div>

              <button
                type="button"
                onClick={onOpenFullBulkificationView}
                className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 dark:text-sky-300 hover:underline whitespace-nowrap shrink-0"
              >
                <span>Open Full Checker</span>
                <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            {workspaceBulkification.findings.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-3 text-center">
                All workspace Apex classes and triggers pass bulkification checks.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {workspaceBulkification.findings.map((finding) => (
                  <div
                    key={finding.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-2 px-2 hover:bg-slate-50 dark:hover:bg-slate-900/50 rounded"
                  >
                    <button
                      type="button"
                      onClick={() => onJumpToFileLine(finding.fileId, finding.line)}
                      className="flex items-start gap-2.5 text-left min-w-0 flex-1"
                    >
                      {finding.severity === 'error' ? (
                        <AlertCircle
                          className="w-4 h-4 mt-0.5 shrink-0 text-red-600 dark:text-red-400"
                          aria-hidden="true"
                        />
                      ) : (
                        <AlertTriangle
                          className="w-4 h-4 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400"
                          aria-hidden="true"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs text-slate-900 dark:text-slate-100 font-medium">
                          {finding.message}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                            {finding.fileName}:{finding.line}
                          </span>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span className="font-mono">{finding.ruleId}</span>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span>{finding.fixPattern}</span>
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => onBulkifyFinding(finding)}
                      className="px-2.5 py-1 text-xs font-medium text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 hover:bg-sky-50 dark:hover:bg-sky-950/60 rounded transition-colors whitespace-nowrap shrink-0"
                    >
                      Bulkify with AI
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'sfdx' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {activeFile.name}-meta.xml
                </span>
                <button
                  type="button"
                  onClick={() => copyText('meta', metaXml)}
                  className="inline-flex items-center gap-1 text-xs text-sky-600 dark:text-sky-400 hover:underline"
                >
                  {copiedKey === 'meta' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedKey === 'meta' ? 'Copied' : 'Copy XML'}</span>
                </button>
              </div>
              <pre className="p-2.5 text-[11px] font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 overflow-x-auto">
                {metaXml}
              </pre>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <Terminal className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Salesforce CLI Commands</span>
              </div>
              {[
                { key: 'deploy', label: 'Deploy to Org', cmd: commands.deploy },
                { key: 'test', label: 'Run Apex Test', cmd: commands.test },
              ].map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between gap-2 p-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                >
                  <code className="text-[11px] font-mono text-slate-800 dark:text-slate-200 truncate">
                    {item.cmd}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyText(item.key, item.cmd)}
                    className="px-2 py-1 text-[11px] font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/50 rounded shrink-0"
                  >
                    {copiedKey === item.key ? 'Copied' : 'Copy'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

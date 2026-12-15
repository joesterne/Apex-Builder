import { useMemo, useState } from 'react';
import { Check, Copy, Download, FileSpreadsheet, X } from 'lucide-react';
import {
  buildTestCoverageSummaryCsv,
  buildWorkspaceMetricsCsv,
  computeWorkspaceFileMetrics,
  computeWorkspaceReportSummary,
  triggerCsvDownload,
} from '../lib/csvReport';
import type { ApexDiagnostic, ApexFile, ApexTestRunResult } from '../lib/apexTypes';

interface CsvReportModalProps {
  isOpen: boolean;
  files: ApexFile[];
  diagnosticsByFile: Record<string, ApexDiagnostic[]>;
  testResults: ApexTestRunResult[];
  initialMode?: 'workspace' | 'coverage';
  onClose: () => void;
}

type ReportFormatMode = 'workspace' | 'coverage';

export function CsvReportModal({
  isOpen,
  files,
  diagnosticsByFile,
  testResults,
  initialMode = 'workspace',
  onClose,
}: CsvReportModalProps) {
  const [reportMode, setReportMode] = useState<ReportFormatMode>(initialMode);
  const [copiedCsv, setCopiedCsv] = useState(false);
  const [downloadedCsv, setDownloadedCsv] = useState(false);

  const fileRows = useMemo(
    () => computeWorkspaceFileMetrics(files, diagnosticsByFile, testResults),
    [files, diagnosticsByFile, testResults]
  );

  const summary = useMemo(
    () => computeWorkspaceReportSummary(fileRows, testResults),
    [fileRows, testResults]
  );

  const csvPayload = useMemo(() => {
    if (reportMode === 'coverage') {
      return buildTestCoverageSummaryCsv(testResults);
    }
    return buildWorkspaceMetricsCsv(files, diagnosticsByFile, testResults);
  }, [reportMode, files, diagnosticsByFile, testResults]);

  if (!isOpen) return null;

  const dateStamp = new Date().toISOString().slice(0, 10);
  const fileName =
    reportMode === 'coverage'
      ? `apexforge-test-coverage-${dateStamp}.csv`
      : `apexforge-workspace-metrics-${dateStamp}.csv`;

  const handleDownload = () => {
    triggerCsvDownload(fileName, csvPayload);
    setDownloadedCsv(true);
    window.setTimeout(() => setDownloadedCsv(false), 1800);
  };

  const handleCopy = () => {
    navigator.clipboard?.writeText(csvPayload);
    setCopiedCsv(true);
    window.setTimeout(() => setCopiedCsv(false), 1800);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="csv-report-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
    >
      <div className="w-full max-w-5xl max-h-[88vh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2
              id="csv-report-dialog-title"
              className="font-display text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2"
            >
              <FileSpreadsheet className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
              <span>Workspace Code Metrics & Coverage CSV Report</span>
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Inspect Apex code metrics, cyclomatic complexity, static/custom diagnostics, and test coverage before downloading as CSV.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close CSV report dialog"
            className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Summary Metrics + Mode Switcher */}
        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Workspace Files
              </div>
              <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {summary.totalFiles}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {summary.sourceFilesCount} source · {summary.testFilesCount} test
              </div>
            </div>

            <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Apex Code Lines
              </div>
              <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {summary.totalCodeLines}
              </div>
              <div className="text-[10px] sm:text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {summary.totalMethods} {summary.totalMethods === 1 ? 'method' : 'methods'} · Max CC {summary.maxComplexity}
              </div>
            </div>

            <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Linter Diagnostics
              </div>
              <div
                className={`mt-1 font-mono text-lg font-bold tabular-nums ${
                  summary.totalErrors > 0
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {summary.totalDiagnostics}
              </div>
              <div className="text-[10px] sm:text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {summary.totalErrors} {summary.totalErrors === 1 ? 'error' : 'errors'} ·{' '}
                {summary.totalWarnings} {summary.totalWarnings === 1 ? 'warning' : 'warnings'}
              </div>
            </div>

            <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Weighted Line Coverage
              </div>
              <div
                className={`mt-1 font-mono text-lg font-bold tabular-nums ${
                  summary.weightedCoveragePercent >= 75
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {summary.weightedCoveragePercent}%
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {summary.totalTestsPassed} pass · {summary.totalTestsFailed} fail
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="CSV report format"
              className="flex items-center gap-4 border-b border-slate-200 dark:border-slate-800 overflow-x-auto max-w-full"
            >
              <button
                type="button"
                role="tab"
                aria-selected={reportMode === 'workspace'}
                onClick={() => setReportMode('workspace')}
                className={`pb-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
                  reportMode === 'workspace'
                    ? 'border-sky-600 text-slate-900 dark:text-slate-100'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Workspace Code Metrics & Coverage
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={reportMode === 'coverage'}
                onClick={() => setReportMode('coverage')}
                className={`pb-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
                  reportMode === 'coverage'
                    ? 'border-sky-600 text-slate-900 dark:text-slate-100'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Test Method Coverage Matrix
              </button>
            </div>

            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
              {fileName}
            </span>
          </div>

          {/* Preview Table */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
            {reportMode === 'workspace' ? (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                  <tr>
                    <th className="py-2 px-3 font-medium">File</th>
                    <th className="py-2 px-2.5 font-medium">Kind</th>
                    <th className="py-2 px-2.5 font-medium text-right">Code Lines</th>
                    <th className="py-2 px-2.5 font-medium text-right">Methods</th>
                    <th className="py-2 px-2.5 font-medium text-right">Max CC</th>
                    <th className="py-2 px-2.5 font-medium text-right">SOQL / DML</th>
                    <th className="py-2 px-2.5 font-medium text-right">Issues (E/W)</th>
                    <th className="py-2 px-2.5 font-medium text-right">Coverage</th>
                    <th className="py-2 px-3 font-medium text-right">Tests</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                  {fileRows.map((row) => (
                    <tr key={row.fileId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100">
                        {row.fileName}
                      </td>
                      <td className="py-2 px-2.5 text-slate-600 dark:text-slate-400">
                        {row.kind}
                      </td>
                      <td className="py-2 px-2.5 text-right text-slate-700 dark:text-slate-300">
                        {row.codeLines}
                      </td>
                      <td className="py-2 px-2.5 text-right text-slate-700 dark:text-slate-300">
                        {row.methodCount}
                      </td>
                      <td className="py-2 px-2.5 text-right text-slate-700 dark:text-slate-300">
                        {row.maxCyclomaticComplexity}
                      </td>
                      <td className="py-2 px-2.5 text-right text-slate-700 dark:text-slate-300">
                        {row.soqlCount} / {row.dmlCount}
                      </td>
                      <td className="py-2 px-2.5 text-right">
                        <span className={row.errorCount > 0 ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-slate-600 dark:text-slate-400'}>
                          {row.errorCount}
                        </span>
                        <span className="text-slate-400 mx-0.5">/</span>
                        <span className={row.warningCount > 0 ? 'text-amber-600 dark:text-amber-400 font-semibold' : 'text-slate-600 dark:text-slate-400'}>
                          {row.warningCount}
                        </span>
                      </td>
                      <td className="py-2 px-2.5 text-right">
                        {row.coveragePercent !== null ? (
                          <span
                            className={`font-semibold ${
                              row.coveragePercent >= 75
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {row.coveragePercent}%
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-right text-slate-600 dark:text-slate-400">
                        {row.testsPassed !== null
                          ? `${row.testsPassed}P / ${row.testsFailed}F`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-slate-50 dark:bg-slate-950 font-semibold text-slate-900 dark:text-slate-100">
                    <td className="py-2 px-3">WORKSPACE SUMMARY</td>
                    <td className="py-2 px-2.5">{summary.totalFiles} files</td>
                    <td className="py-2 px-2.5 text-right">{summary.totalCodeLines}</td>
                    <td className="py-2 px-2.5 text-right">{summary.totalMethods}</td>
                    <td className="py-2 px-2.5 text-right">{summary.maxComplexity}</td>
                    <td className="py-2 px-2.5 text-right">
                      {fileRows.reduce((s, r) => s + r.soqlCount, 0)} / {fileRows.reduce((s, r) => s + r.dmlCount, 0)}
                    </td>
                    <td className="py-2 px-2.5 text-right">
                      {summary.totalErrors} / {summary.totalWarnings}
                    </td>
                    <td className="py-2 px-2.5 text-right">{summary.weightedCoveragePercent}%</td>
                    <td className="py-2 px-3 text-right">
                      {summary.totalTestsPassed}P / {summary.totalTestsFailed}F
                    </td>
                  </tr>
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                  <tr>
                    <th className="py-2 px-3 font-medium">Test Class</th>
                    <th className="py-2 px-2.5 font-medium">Target Source</th>
                    <th className="py-2 px-2.5 font-medium">Method</th>
                    <th className="py-2 px-2.5 font-medium">Status</th>
                    <th className="py-2 px-2.5 font-medium text-right">Coverage</th>
                    <th className="py-2 px-2.5 font-medium text-right">SOQL</th>
                    <th className="py-2 px-2.5 font-medium text-right">DML</th>
                    <th className="py-2 px-3 font-medium text-right">Duration</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                  {testResults.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-6 text-center text-slate-500 dark:text-slate-400 font-sans">
                        No test results recorded yet. Execute tests to populate coverage rows.
                      </td>
                    </tr>
                  ) : (
                    testResults.flatMap((run) =>
                      run.methods.map((m) => (
                        <tr key={`${run.testFileId}-${m.name}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="py-2 px-3 text-slate-900 dark:text-slate-100 font-medium">
                            {run.testClassName}
                          </td>
                          <td className="py-2 px-2.5 text-slate-600 dark:text-slate-400">
                            {run.targetFileName || 'N/A'}
                          </td>
                          <td className="py-2 px-2.5 text-slate-800 dark:text-slate-200">
                            {m.name}()
                          </td>
                          <td className="py-2 px-2.5">
                            <span
                              className={`font-semibold ${
                                m.status === 'pass'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-red-600 dark:text-red-400'
                              }`}
                            >
                              {m.status === 'pass' ? 'PASS' : 'FAIL'}
                            </span>
                          </td>
                          <td className="py-2 px-2.5 text-right text-slate-700 dark:text-slate-300">
                            {run.coveragePercent}%
                          </td>
                          <td className="py-2 px-2.5 text-right text-slate-700 dark:text-slate-300">
                            {m.governor.soqlQueries}/{m.governor.soqlLimit}
                          </td>
                          <td className="py-2 px-2.5 text-right text-slate-700 dark:text-slate-300">
                            {m.governor.dmlStatements}/{m.governor.dmlLimit}
                          </td>
                          <td className="py-2 px-3 text-right text-slate-600 dark:text-slate-400">
                            {m.durationMs}ms
                          </td>
                        </tr>
                      ))
                    )
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            UTF-8 CSV with RFC 4180 escaping · Includes SFDX path, complexity, diagnostics, and governor telemetry
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
            >
              {copiedCsv ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{copiedCsv ? 'Copied CSV' : 'Copy CSV'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors"
            >
              {downloadedCsv ? (
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{downloadedCsv ? 'CSV Downloaded' : 'Download CSV Report'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

import { useState } from 'react';
import { FlaskConical, Play, Wand2 } from 'lucide-react';
import type { ApexFile, ApexTestRunResult } from '../lib/apexTypes';

interface TestSuiteViewProps {
  files: ApexFile[];
  testResults: ApexTestRunResult[];
  isGeneratingTests: boolean;
  onRunSingleTest: (testFileId: string) => void;
  onRunAllTests: () => void;
  onOpenInEditor: (fileId: string) => void;
  onGenerateTestsForTarget: (targetFileId: string) => void;
}

export function TestSuiteView({
  files,
  testResults,
  isGeneratingTests,
  onRunSingleTest,
  onRunAllTests,
  onOpenInEditor,
  onGenerateTestsForTarget,
}: TestSuiteViewProps) {
  const testFiles = files.filter((f) => f.kind === 'test');
  const sourceFiles = files.filter((f) => f.kind !== 'test');
  const [selectedRunId, setSelectedRunId] = useState<string>(
    testResults[0]?.testFileId || testFiles[0]?.id || ''
  );

  const activeRun =
    testResults.find((r) => r.testFileId === selectedRunId) || testResults[0] || null;
  const activeTargetFile = activeRun?.targetFileId
    ? files.find((f) => f.id === activeRun.targetFileId)
    : undefined;

  const totalPassed = testResults.reduce((sum, r) => sum + r.passed, 0);
  const totalFailed = testResults.reduce((sum, r) => sum + r.failed, 0);
  const avgCoverage =
    testResults.length > 0
      ? Math.round(
          testResults.reduce((sum, r) => sum + r.coveragePercent, 0) / testResults.length
        )
      : 0;

  return (
    <main className="flex-1 overflow-y-auto p-6 bg-slate-50 dark:bg-slate-950">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Summary Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
              Automated Apex Test Suite
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
              <span>{testFiles.length} Test Classes</span>
              <span aria-hidden="true">·</span>
              <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                {totalPassed} Passed
              </span>
              <span aria-hidden="true">·</span>
              <span className={totalFailed > 0 ? 'text-red-600 dark:text-red-400 font-semibold' : ''}>
                {totalFailed} Failed
              </span>
              <span aria-hidden="true">·</span>
              <span>{avgCoverage}% Avg Coverage</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onRunAllTests}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Execute All Suites</span>
          </button>
        </div>

        {/* Test Classes & Target Generator Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Test Classes (@isTest)
                </h2>
              </div>

              {testFiles.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  No @isTest classes yet. Generate a test suite from any Apex class below.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {testFiles.map((tf) => {
                    const run = testResults.find((r) => r.testFileId === tf.id);
                    const isSelected = (activeRun?.testFileId || selectedRunId) === tf.id;
                    return (
                      <div
                        key={tf.id}
                        className={`p-3 flex items-center justify-between gap-3 ${
                          isSelected ? 'bg-sky-50/70 dark:bg-sky-950/30' : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedRunId(tf.id)}
                          className="text-left min-w-0 flex-1"
                        >
                          <div className="flex items-center gap-2">
                            <FlaskConical
                              className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0"
                              aria-hidden="true"
                            />
                            <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {tf.name}
                            </span>
                          </div>
                          {run && (
                            <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              {run.passed}/{run.methods.length} Passed · {run.coveragePercent}% Coverage · {run.durationMs}ms
                            </div>
                          )}
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => onOpenInEditor(tf.id)}
                            className="px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedRunId(tf.id);
                              onRunSingleTest(tf.id);
                            }}
                            className="px-2.5 py-1 text-xs font-semibold text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 hover:bg-sky-50 dark:hover:bg-sky-950/60 rounded"
                          >
                            Run
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Source Classes needing AI Test Generation */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Source Classes & Triggers
                </h2>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {sourceFiles.map((sf) => (
                  <div key={sf.id} className="p-3 flex items-center justify-between gap-3">
                    <span className="font-mono text-xs text-slate-800 dark:text-slate-200 truncate">
                      {sf.name}
                    </span>
                    <button
                      type="button"
                      disabled={isGeneratingTests}
                      onClick={() => onGenerateTestsForTarget(sf.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-60 rounded-md whitespace-nowrap shrink-0"
                    >
                      <Wand2 className="w-3 h-3" aria-hidden="true" />
                      <span>{isGeneratingTests ? 'Generating...' : 'AI Generate Tests'}</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right Detail: Method Breakdown + Line Coverage Matrix */}
          <div className="lg:col-span-7 space-y-4">
            {!activeRun ? (
              <div className="p-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-center text-sm text-slate-500 dark:text-slate-400">
                Select or execute a test suite to inspect method assertions, governor telemetry, and
                line coverage.
              </div>
            ) : (
              <>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {activeRun.testClassName}
                      </h2>
                      {activeRun.targetFileName && (
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          Target: <span className="font-mono">{activeRun.targetFileName}</span>
                        </div>
                      )}
                    </div>
                    <div className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {activeRun.coveragePercent}% Line Coverage
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                        <tr>
                          <th className="py-2.5 px-4 font-medium">Method</th>
                          <th className="py-2.5 px-3 font-medium">Status</th>
                          <th className="py-2.5 px-3 font-medium text-right">SOQL</th>
                          <th className="py-2.5 px-3 font-medium text-right">DML</th>
                          <th className="py-2.5 px-4 font-medium text-right">Duration</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {activeRun.methods.map((m) => (
                          <tr key={m.name} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="py-2.5 px-4">
                              <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                                {m.name}()
                              </div>
                              {m.message && (
                                <div className="mt-1 font-mono text-[11px] text-red-600 dark:text-red-400">
                                  {m.message}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              <span
                                className={`font-mono font-semibold ${
                                  m.status === 'pass'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-red-600 dark:text-red-400'
                                }`}
                              >
                                {m.status === 'pass' ? 'PASS' : 'FAIL'}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700 dark:text-slate-300">
                              {m.governor.soqlQueries}/{m.governor.soqlLimit}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700 dark:text-slate-300">
                              {m.governor.dmlStatements}/{m.governor.dmlLimit}
                            </td>
                            <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-600 dark:text-slate-400">
                              {m.durationMs}ms
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Line-by-line Coverage Matrix */}
                {activeTargetFile && (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Coverage Inspector · {activeTargetFile.name}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {activeRun.coveredLines.length} / {activeRun.executableLines.length} executable lines covered
                      </span>
                    </div>
                    <div className="max-h-72 overflow-auto font-mono text-xs divide-y divide-slate-100 dark:divide-slate-800/50">
                      {activeTargetFile.code.split(/\r?\n/).map((lineText, idx) => {
                        const lineNum = idx + 1;
                        const isCov = activeRun.coveredLines.includes(lineNum);
                        const isUncov = activeRun.uncoveredLines.includes(lineNum);
                        return (
                          <div
                            key={lineNum}
                            className={`flex items-center px-3 py-0.5 min-w-max ${
                              isCov
                                ? 'bg-emerald-50/70 dark:bg-emerald-950/30'
                                : isUncov
                                  ? 'bg-rose-50/70 dark:bg-rose-950/30'
                                  : ''
                            }`}
                          >
                            <span className="w-8 shrink-0 text-right pr-3 text-slate-400 tabular-nums select-none">
                              {lineNum}
                            </span>
                            <span className="w-12 shrink-0 text-[10px] font-semibold select-none">
                              {isCov ? (
                                <span className="text-emerald-700 dark:text-emerald-400">COV</span>
                              ) : isUncov ? (
                                <span className="text-rose-700 dark:text-rose-400">MISS</span>
                              ) : (
                                ''
                              )}
                            </span>
                            <span className="whitespace-pre text-slate-800 dark:text-slate-200">
                              {lineText || ' '}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

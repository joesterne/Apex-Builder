import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Download, FlaskConical, Loader2, Play, ShieldCheck, Wand2 } from 'lucide-react';
import { CoverageProgressBar, CoveragePulseIndicator } from './CoverageProgressBar';
import { TestDataFactoryPanel } from './TestDataFactoryPanel';
import { TestDurationChart } from './TestDurationChart';
import { TestStubGeneratorPanel } from './TestStubGeneratorPanel';
import { computeSuiteProgressMetrics, getCoverageVisualState } from '../lib/testRunnerProgress';
import { detectIntegrationPatterns } from '../lib/testStubGenerator';
import type { ApexFile, ApexTestRunResult, TestExecutionProgress } from '../lib/apexTypes';

interface TestSuiteViewProps {
  files: ApexFile[];
  testResults: ApexTestRunResult[];
  executionProgress: TestExecutionProgress;
  isGeneratingTests: boolean;
  onRunSingleTest: (testFileId: string) => void;
  onRunAllTests: () => void;
  onOpenInEditor: (fileId: string) => void;
  onGenerateTestsForTarget: (targetFileId: string) => void;
  onSaveStubAndRun: (stubFile: ApexFile, optionalTargetFile?: ApexFile) => string | void;
  onSaveFactoryFiles: (
    factoryFile: ApexFile,
    testFile?: ApexFile,
    openInEditor?: boolean
  ) => string | void;
  onEnhanceStubWithAi: (targetFile: ApexFile, focusPrompt: string) => void;
  onExportCsvReport: () => void;
}

type TestSuiteTab = 'runs' | 'stubs' | 'factory';

export function TestSuiteView({
  files,
  testResults,
  executionProgress,
  isGeneratingTests,
  onRunSingleTest,
  onRunAllTests,
  onOpenInEditor,
  onGenerateTestsForTarget,
  onSaveStubAndRun,
  onSaveFactoryFiles,
  onEnhanceStubWithAi,
  onExportCsvReport,
}: TestSuiteViewProps) {
  const testFiles = files.filter((f) => f.kind === 'test');
  const sourceFiles = files.filter((f) => f.kind !== 'test');
  const [activeTab, setActiveTab] = useState<TestSuiteTab>('runs');
  const [preselectedStubTargetId, setPreselectedStubTargetId] = useState<string | null>(null);
  const [exportedFeedback, setExportedFeedback] = useState(false);
  const [selectedRunId, setSelectedRunId] = useState<string>(
    testResults[0]?.testFileId || testFiles[0]?.id || ''
  );

  const integrationCount = useMemo(
    () =>
      sourceFiles.filter((sf) => detectIntegrationPatterns(sf).recommendedStubKind !== null)
        .length,
    [sourceFiles]
  );

  const activeRun =
    testResults.find((r) => r.testFileId === selectedRunId) || testResults[0] || null;
  const activeTargetFile = activeRun?.targetFileId
    ? files.find((f) => f.id === activeRun.targetFileId)
    : undefined;

  const metrics = useMemo(
    () => computeSuiteProgressMetrics(executionProgress, testResults),
    [executionProgress, testResults]
  );

  return (
    <main className="flex-1 overflow-y-auto p-6 bg-slate-50 dark:bg-slate-950">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Summary Header */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
                Automated Apex Test Suite
              </h1>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                <span>{testFiles.length} Test Classes</span>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                  {metrics.passedMethods} Passed
                </span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    metrics.failedMethods > 0 ? 'text-red-600 dark:text-red-400 font-semibold' : ''
                  }
                >
                  {metrics.failedMethods} Failed
                </span>
                <span aria-hidden="true">·</span>
                <span>{metrics.averageCoveragePercent}% Avg Coverage</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onExportCsvReport();
                  setExportedFeedback(true);
                  window.setTimeout(() => setExportedFeedback(false), 1800);
                }}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
              >
                {exportedFeedback ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                ) : (
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{exportedFeedback ? 'Exported CSV' : 'Export CSV'}</span>
              </button>

              <button
                type="button"
                disabled={executionProgress.isRunning || testFiles.length === 0}
                onClick={onRunAllTests}
                className="inline-flex items-center justify-center gap-2 min-w-[162px] px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-70 rounded-lg transition-colors whitespace-nowrap"
              >
                {executionProgress.isRunning ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>
                  {executionProgress.isRunning
                    ? `Running (${executionProgress.completedClasses}/${executionProgress.totalClasses})...`
                    : 'Execute All Suites'}
                </span>
              </button>
            </div>
          </div>

          {/* Live Execution Progress Bar (Smooth Entrance / Exit) */}
          <AnimatePresence initial={false}>
            {executionProgress.isRunning && (
              <motion.div
                key="suite-live-progress"
                initial={{ opacity: 0, height: 0, y: -6 }}
                animate={{ opacity: 1, height: 'auto', y: 0 }}
                exit={{ opacity: 0, height: 0, y: -6 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className="overflow-hidden"
              >
                <div className="p-3.5 bg-white dark:bg-slate-900 border border-sky-200 dark:border-sky-800/80 rounded-xl space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 font-medium text-slate-900 dark:text-slate-100">
                      <Loader2
                        className="w-4 h-4 animate-spin text-sky-600 dark:text-sky-400 shrink-0"
                        aria-hidden="true"
                      />
                      <span>
                        Executing{' '}
                        <span className="font-mono font-semibold">
                          {executionProgress.currentClassName || 'Apex test suite'}
                        </span>
                      </span>
                    </div>
                    <div className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {executionProgress.completedClasses}/{executionProgress.totalClasses} classes ·{' '}
                      <span className="font-semibold text-sky-700 dark:text-sky-300">
                        {metrics.executionPercent}%
                      </span>
                    </div>
                  </div>
                  <div
                    role="progressbar"
                    aria-label="Test suite execution progress"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={metrics.executionPercent}
                    className="relative h-2 w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden"
                  >
                    <motion.div
                      className="relative h-full bg-sky-600 dark:bg-sky-500 rounded-full overflow-hidden"
                      initial={{ width: '0%' }}
                      animate={{ width: `${Math.max(8, metrics.executionPercent)}%` }}
                      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                    >
                      <motion.div
                        className="absolute inset-0 bg-gradient-to-r from-transparent via-white/30 to-transparent"
                        initial={{ x: '-100%' }}
                        animate={{ x: '200%' }}
                        transition={{ duration: 1.1, repeat: Infinity, ease: 'linear' }}
                      />
                    </motion.div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Compact Animated Pass-Rate & Org Coverage Summary Bars */}
          {testResults.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-600 dark:text-slate-400 font-medium">
                    Method Pass Rate
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {metrics.passRatePercent}% ({metrics.passedMethods}/{metrics.totalMethods})
                  </span>
                </div>
                <div className="h-1.5 w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                  <motion.div
                    className={`h-full rounded-full ${
                      metrics.failedMethods > 0 ? 'bg-amber-500' : 'bg-emerald-500'
                    }`}
                    initial={{ width: '0%' }}
                    animate={{ width: `${metrics.passRatePercent}%` }}
                    transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                  />
                </div>
              </div>

              <div className="p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-600 dark:text-slate-400 font-medium">
                    Org Coverage Baseline (75% min)
                  </span>
                  <div className="flex items-center gap-2">
                    <CoveragePulseIndicator
                      percent={metrics.averageCoveragePercent}
                      showLabel={true}
                    />
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        getCoverageVisualState(metrics.averageCoveragePercent).textColorClass
                      }`}
                    >
                      {metrics.averageCoveragePercent}% Avg
                    </span>
                  </div>
                </div>
                <CoverageProgressBar
                  percent={metrics.averageCoveragePercent}
                  label="Organization average test coverage"
                  heightClass="h-2"
                  runSeq={executionProgress.lastRunSeq}
                  isRunning={executionProgress.isRunning}
                />
              </div>
            </div>
          )}
        </div>

        {/* Sub-view Switcher */}
        <div className="border-b border-slate-200 dark:border-slate-800 flex items-center gap-6 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('runs')}
            className={`pb-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'runs'
                ? 'border-sky-600 text-slate-900 dark:text-slate-100'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Test Runs & Coverage ({testFiles.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('stubs')}
            className={`pb-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'stubs'
                ? 'border-sky-600 text-slate-900 dark:text-slate-100'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            HttpCalloutMock & QueryLocator Stubs ({integrationCount} detected)
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('factory')}
            className={`pb-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'factory'
                ? 'border-sky-600 text-slate-900 dark:text-slate-100'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Test Data Factory
          </button>
        </div>

        {activeTab === 'stubs' ? (
          <motion.div
            key="stubs-tab"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          >
            <TestStubGeneratorPanel
              files={files}
              preselectedTargetId={preselectedStubTargetId}
              isGeneratingAi={isGeneratingTests}
              onSaveStubAndRun={(stubFile, optionalTarget) => {
                const savedId = onSaveStubAndRun(stubFile, optionalTarget);
                setSelectedRunId(savedId || stubFile.id);
                setActiveTab('runs');
              }}
              onEnhanceStubWithAi={onEnhanceStubWithAi}
            />
          </motion.div>
        ) : activeTab === 'factory' ? (
          <motion.div
            key="factory-tab"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          >
            <TestDataFactoryPanel
              existingFiles={files}
              onSaveFactoryAndRun={(factoryFile, testFile) => {
                const savedTestId = onSaveFactoryFiles(factoryFile, testFile, false);
                setSelectedRunId(savedTestId || testFile.id);
                setActiveTab('runs');
              }}
              onSaveFactoryOnly={(factoryFile, openInEditor) =>
                onSaveFactoryFiles(factoryFile, undefined, openInEditor)
              }
            />
          </motion.div>
        ) : (
          <div className="space-y-6">
            <TestDurationChart
              testResults={testResults}
              selectedRunId={activeRun?.testFileId || selectedRunId}
              onSelectTestClass={(testFileId) => setSelectedRunId(testFileId)}
            />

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
                    {testFiles.map((tf, idx) => {
                      const run = testResults.find((r) => r.testFileId === tf.id);
                      const isSelected = (activeRun?.testFileId || selectedRunId) === tf.id;
                      const isThisRunning = executionProgress.runningTestFileIds.includes(tf.id);
                      const isCurrentlyActive =
                        isThisRunning && executionProgress.currentClassName === tf.name;

                      return (
                        <motion.div
                          key={tf.id}
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{
                            duration: 0.22,
                            delay: idx * 0.045,
                            ease: [0.22, 1, 0.36, 1],
                          }}
                          className={`p-3 flex items-center justify-between gap-3 transition-colors ${
                            isCurrentlyActive
                              ? 'bg-sky-100/70 dark:bg-sky-950/50'
                              : isSelected
                                ? 'bg-sky-50/70 dark:bg-sky-950/30'
                                : ''
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedRunId(tf.id)}
                            className="text-left min-w-0 flex-1"
                          >
                            <div className="flex items-center gap-2">
                              {isCurrentlyActive ? (
                                <Loader2
                                  className="w-3.5 h-3.5 animate-spin text-sky-600 dark:text-sky-400 shrink-0"
                                  aria-hidden="true"
                                />
                              ) : (
                                <FlaskConical
                                  className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                              <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {tf.name}
                              </span>
                            </div>
                            {isCurrentlyActive ? (
                              <div className="mt-1 text-[11px] font-mono text-sky-700 dark:text-sky-300">
                                Executing test methods...
                              </div>
                            ) : isThisRunning ? (
                              <div className="mt-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                Queued in runner...
                              </div>
                            ) : (
                              run && (
                                <div className="mt-1.5 space-y-1.5">
                                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                    <span>
                                      {run.passed}/{run.methods.length} Passed · {run.durationMs}ms
                                    </span>
                                    <span
                                      className={`inline-flex items-center gap-1.5 font-semibold ${
                                        getCoverageVisualState(run.coveragePercent).textColorClass
                                      }`}
                                    >
                                      <CoveragePulseIndicator
                                        percent={run.coveragePercent}
                                        showLabel={false}
                                      />
                                      {run.coveragePercent}%
                                    </span>
                                  </div>
                                  <CoverageProgressBar
                                    percent={run.coveragePercent}
                                    label={`${tf.name} line coverage`}
                                    heightClass="h-1.5"
                                    runSeq={executionProgress.lastRunSeq}
                                    isRunning={isThisRunning}
                                  />
                                </div>
                              )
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
                              disabled={executionProgress.isRunning}
                              onClick={() => {
                                setSelectedRunId(tf.id);
                                onRunSingleTest(tf.id);
                              }}
                              className="px-2.5 py-1 text-xs font-semibold text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 hover:bg-sky-50 dark:hover:bg-sky-950/60 disabled:opacity-50 rounded"
                            >
                              {isCurrentlyActive ? 'Running' : 'Run'}
                            </button>
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Source Classes needing AI Test Generation or Mock Stubs */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Source Classes & Triggers
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('stubs')}
                    className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
                  >
                    Open Stub Builder
                  </button>
                </div>
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {sourceFiles.map((sf) => {
                    const detected = detectIntegrationPatterns(sf);
                    return (
                      <div key={sf.id} className="p-3 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono text-xs text-slate-800 dark:text-slate-200 truncate">
                            {sf.name}
                          </div>
                          {detected.recommendedStubKind && (
                            <div className="text-[11px] font-mono text-sky-700 dark:text-sky-400 mt-0.5">
                              {detected.recommendedStubKind === 'batch-with-callout'
                                ? 'Batch QueryLocator + Callout'
                                : detected.recommendedStubKind === 'query-locator'
                                  ? 'Database.QueryLocator'
                                  : 'HttpCallout'}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setPreselectedStubTargetId(sf.id);
                              setActiveTab('stubs');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md whitespace-nowrap"
                          >
                            <ShieldCheck className="w-3 h-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                            <span>Mock Stub</span>
                          </button>
                          <button
                            type="button"
                            disabled={isGeneratingTests}
                            onClick={() => onGenerateTestsForTarget(sf.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-60 rounded-md whitespace-nowrap"
                          >
                            <Wand2 className="w-3 h-3" aria-hidden="true" />
                            <span>{isGeneratingTests ? 'Generating...' : 'AI Tests'}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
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
                <motion.div
                  key="active-run-detail"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                  className="space-y-4"
                >
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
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
                        <div className="flex items-center gap-2.5">
                          <CoveragePulseIndicator
                            percent={activeRun.coveragePercent}
                            showLabel={true}
                          />
                          <div
                            className={`font-mono text-sm font-semibold tabular-nums ${
                              getCoverageVisualState(activeRun.coveragePercent).textColorClass
                            }`}
                          >
                            {activeRun.coveragePercent}% Line Coverage
                          </div>
                        </div>
                      </div>

                      {/* Animated Per-Class Coverage Progress Bar */}
                      <CoverageProgressBar
                        percent={activeRun.coveragePercent}
                        label={`${activeRun.testClassName} line coverage`}
                        heightClass="h-2"
                        runSeq={executionProgress.lastRunSeq}
                        isRunning={executionProgress.runningTestFileIds.includes(
                          activeRun.testFileId
                        )}
                      />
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
                          {activeRun.methods.map((m, mIdx) => (
                            <motion.tr
                              key={m.name}
                              initial={{ opacity: 0, x: -8 }}
                              animate={{ opacity: 1, x: 0 }}
                              transition={{
                                duration: 0.2,
                                delay: mIdx * 0.05,
                                ease: [0.22, 1, 0.36, 1],
                              }}
                              className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                            >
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
                                <motion.span
                                  initial={{ opacity: 0, scale: 0.9 }}
                                  animate={{ opacity: 1, scale: 1 }}
                                  transition={{ duration: 0.18, delay: mIdx * 0.05 + 0.06 }}
                                  className={`inline-block font-mono font-semibold ${
                                    m.status === 'pass'
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : 'text-red-600 dark:text-red-400'
                                  }`}
                                >
                                  {m.status === 'pass' ? 'PASS' : 'FAIL'}
                                </motion.span>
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
                            </motion.tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Line-by-line Coverage Matrix */}
                  {activeTargetFile && (
                    <motion.div
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.24, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
                    >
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
                    </motion.div>
                  )}
                </motion.div>
              )}
            </div>
          </div>
          </div>
        )}
      </div>
    </main>
  );
}

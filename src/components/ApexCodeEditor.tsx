import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Flame,
  GitCompare,
  Plus,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { tokenizeApexLine } from '../lib/apexHighlighter';
import { buildLineCoverageHeatmap } from '../lib/coverageHeatmap';
import { getInlineQuickFixesForFile, type InlineQuickFix } from '../lib/editorDiffAndFixes';
import { getCoverageVisualState } from '../lib/testRunnerProgress';
import { CoverageHeatmapPopover } from './CoverageHeatmapPopover';
import { CoveragePulseIndicator } from './CoverageProgressBar';
import { SideBySideDiffViewer } from './SideBySideDiffViewer';
import type {
  ApexDiagnostic,
  ApexFile,
  ApexTestRunResult,
  SfdxFileSyncStatus,
} from '../lib/apexTypes';

export interface ExternalDiffTarget {
  leftLabel: string;
  rightLabel: string;
  leftCode: string;
  rightCode: string;
  applyLabel?: string;
  onApplyRight?: () => void;
}

interface ApexCodeEditorProps {
  file: ApexFile;
  openFiles?: ApexFile[];
  allFiles?: ApexFile[];
  syncStatusByFileId?: Record<string, SfdxFileSyncStatus>;
  baselineCodeForFile?: string;
  baselineLabel?: string;
  externalDiff?: ExternalDiffTarget | null;
  diagnostics: ApexDiagnostic[];
  activeLine: number | null;
  coveredLines?: number[];
  uncoveredLines?: number[];
  lineExecutionCounts?: Record<number, number>;
  coverageRun?: ApexTestRunResult | null;
  pendingSuggestion: {
    summary: string;
    suggestedCode: string;
    modelUsed: string;
  } | null;
  onSelectTab?: (fileId: string) => void;
  onCloseTab?: (fileId: string) => void;
  onOpenNewFile?: () => void;
  onClearExternalDiff?: () => void;
  onFixWithAi?: (diagnostic: ApexDiagnostic) => void;
  onChangeCode: (nextCode: string) => void;
  onFormatCode: () => void;
  onApplySuggestion: () => void;
  onDiscardSuggestion: () => void;
  onJumpToLine?: (line: number) => void;
  onRunTests?: () => void;
}

const TOKEN_CLASSES: Record<string, string> = {
  keyword: 'text-sky-700 dark:text-sky-400 font-medium',
  type: 'text-teal-700 dark:text-teal-300',
  annotation: 'text-amber-700 dark:text-amber-300',
  soql: 'text-indigo-700 dark:text-indigo-300 font-semibold',
  string: 'text-emerald-700 dark:text-emerald-300',
  comment: 'text-slate-400 dark:text-slate-500 italic',
  number: 'text-orange-700 dark:text-orange-300',
  plain: 'text-slate-800 dark:text-slate-200',
};

export const ApexCodeEditor = memo(function ApexCodeEditor({
  file,
  openFiles,
  allFiles = [],
  syncStatusByFileId,
  baselineCodeForFile,
  baselineLabel = 'Org Tracked Baseline',
  externalDiff = null,
  diagnostics,
  activeLine,
  coveredLines = [],
  uncoveredLines = [],
  lineExecutionCounts,
  coverageRun = null,
  pendingSuggestion,
  onSelectTab,
  onCloseTab,
  onOpenNewFile,
  onClearExternalDiff,
  onFixWithAi,
  onChangeCode,
  onFormatCode,
  onApplySuggestion,
  onDiscardSuggestion,
  onJumpToLine,
  onRunTests,
}: ApexCodeEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const preRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const coverageBtnRef = useRef<HTMLButtonElement>(null);

  const [isHeatmapOpen, setIsHeatmapOpen] = useState(false);
  const [cursorLine, setCursorLine] = useState<number | null>(activeLine);
  const [manualDiffOpen, setManualDiffOpen] = useState(false);
  const [compareFileId, setCompareFileId] = useState<string>('baseline');
  const [quickFixPreview, setQuickFixPreview] = useState<InlineQuickFix | null>(null);
  const [anchorRect, setAnchorRect] = useState<{
    top: number;
    bottom: number;
    right: number;
    left: number;
  } | null>(null);

  const lines = useMemo(() => file.code.split(/\r?\n/), [file.code]);
  const tokenizedLines = useMemo(() => lines.map(tokenizeApexLine), [lines]);

  const heatmap = useMemo(
    () =>
      buildLineCoverageHeatmap(
        file.code,
        coveredLines,
        uncoveredLines,
        lineExecutionCounts,
        coverageRun
      ),
    [file.code, coveredLines, uncoveredLines, lineExecutionCounts, coverageRun]
  );

  const coverageVisual = useMemo(
    () => getCoverageVisualState(heatmap.coveragePercent),
    [heatmap.coveragePercent]
  );

  const diagByLine = useMemo(() => {
    const map = new Map<number, ApexDiagnostic>();
    for (const d of diagnostics) {
      const existing = map.get(d.line);
      if (!existing || d.severity === 'error') {
        map.set(d.line, d);
      }
    }
    return map;
  }, [diagnostics]);

  const quickFixes = useMemo(
    () => getInlineQuickFixesForFile(file, diagnostics),
    [file, diagnostics]
  );

  const quickFixByLine = useMemo(() => {
    const map = new Map<number, InlineQuickFix[]>();
    for (const qf of quickFixes) {
      const existing = map.get(qf.line) || [];
      existing.push(qf);
      map.set(qf.line, existing);
    }
    return map;
  }, [quickFixes]);

  useEffect(() => {
    setIsHeatmapOpen(false);
    setQuickFixPreview(null);
    setCursorLine(activeLine);
  }, [file.id]);

  useEffect(() => {
    if (activeLine) {
      setCursorLine(activeLine);
    }
  }, [activeLine]);

  // Keep editor scrolled cleanly to activeLine when jumping from heatmap or diagnostics
  useEffect(() => {
    if (!activeLine || !textareaRef.current) return;
    const lineHeightPx = 24;
    const targetTop = Math.max(
      0,
      (activeLine - 1) * lineHeightPx - textareaRef.current.clientHeight / 2 + 12
    );
    textareaRef.current.scrollTop = targetTop;
    if (preRef.current) preRef.current.scrollTop = targetTop;
    if (gutterRef.current) gutterRef.current.scrollTop = targetTop;
  }, [activeLine]);

  const syncScroll = () => {
    if (!textareaRef.current) return;
    const { scrollTop, scrollLeft } = textareaRef.current;
    if (preRef.current) {
      preRef.current.scrollTop = scrollTop;
      preRef.current.scrollLeft = scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = scrollTop;
    }
  };

  const updateCursorLineFromTextarea = () => {
    const el = textareaRef.current;
    if (!el) return;
    const caret = el.selectionStart ?? 0;
    const line = el.value.slice(0, caret).split('\n').length;
    setCursorLine(line);
  };

  const handleToggleHeatmap = () => {
    if (!isHeatmapOpen && coverageBtnRef.current) {
      const rect = coverageBtnRef.current.getBoundingClientRect();
      setAnchorRect({
        top: rect.top,
        bottom: rect.bottom,
        right: rect.right,
        left: rect.left,
      });
    }
    setIsHeatmapOpen((prev) => !prev);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const nextValue = file.code.slice(0, start) + '    ' + file.code.slice(end);
      onChangeCode(nextValue);
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.selectionStart = start + 4;
          textareaRef.current.selectionEnd = start + 4;
        }
      });
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      onFormatCode();
    }
  };

  const hasMeasuredCoverage = heatmap.hasCoverageData && heatmap.executableCount > 0;
  const tabFiles = openFiles && openFiles.length > 0 ? openFiles : [file];

  const effectiveFocusLine = cursorLine || activeLine || diagnostics[0]?.line || null;
  const focusedDiagnostic =
    (effectiveFocusLine ? diagByLine.get(effectiveFocusLine) : undefined) || diagnostics[0];
  const focusedQuickFixes = focusedDiagnostic
    ? quickFixByLine.get(focusedDiagnostic.line) || []
    : [];

  const comparisonTarget = useMemo(() => {
    if (compareFileId === 'baseline' && baselineCodeForFile !== undefined) {
      return {
        label: `${file.name} (${baselineLabel})`,
        code: baselineCodeForFile,
        onApply: () => {
          onChangeCode(baselineCodeForFile);
          setManualDiffOpen(false);
        },
        applyLabel: 'Restore Baseline',
      };
    }
    const other = allFiles.find((f) => f.id === compareFileId) || allFiles.find((f) => f.id !== file.id);
    if (other) {
      return {
        label: `${other.name} (Workspace)`,
        code: other.code,
        onApply: undefined,
        applyLabel: undefined,
      };
    }
    return {
      label: `${file.name} (${baselineLabel})`,
      code: baselineCodeForFile ?? file.code,
      onApply: undefined,
      applyLabel: undefined,
    };
  }, [allFiles, baselineCodeForFile, baselineLabel, compareFileId, file.code, file.id, file.name, onChangeCode]);

  const showingDiffMode = Boolean(
    pendingSuggestion || quickFixPreview || externalDiff || manualDiffOpen
  );

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-white dark:bg-slate-950">
      {/* Multi-File Open Editor Tabs Bar */}
      <div
        role="tablist"
        aria-label="Open Apex files"
        className="flex items-center gap-0.5 px-2 pt-1.5 bg-slate-100/90 dark:bg-slate-900/90 border-b border-slate-200 dark:border-slate-800 overflow-x-auto shrink-0"
      >
        {tabFiles.map((tab) => {
          const isActiveTab = tab.id === file.id;
          const syncStatus = syncStatusByFileId?.[tab.id];
          const syncTag =
            syncStatus === 'conflict'
              ? { label: '!', cls: 'text-rose-600 dark:text-rose-400' }
              : syncStatus === 'local-modified'
                ? { label: 'M', cls: 'text-amber-600 dark:text-amber-400' }
                : syncStatus === 'local-new'
                  ? { label: 'A', cls: 'text-sky-600 dark:text-sky-400' }
                  : null;

          return (
            <div
              key={tab.id}
              data-testid={`editor-tab-${tab.id}`}
              className={`group inline-flex items-center gap-1 rounded-t-md border border-b-0 transition-colors shrink-0 ${
                isActiveTab
                  ? 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 shadow-[inset_0_2px_0_0_#0284c7]'
                  : 'bg-slate-50/70 dark:bg-slate-900/40 border-transparent text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <button
                type="button"
                role="tab"
                aria-selected={isActiveTab}
                onClick={() => onSelectTab?.(tab.id)}
                className="flex items-center gap-1.5 pl-2.5 pr-1 py-1.5 text-xs font-mono whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 rounded-tl-md"
              >
                <span className="max-w-[165px] truncate">{tab.name}</span>
                {syncTag && (
                  <span
                    title={`Sync status: ${syncStatus}`}
                    className={`text-[10px] font-bold ${syncTag.cls}`}
                  >
                    {syncTag.label}
                  </span>
                )}
              </button>

              {tabFiles.length > 1 && onCloseTab && (
                <button
                  type="button"
                  onClick={() => onCloseTab(tab.id)}
                  aria-label={`Close ${tab.name}`}
                  title={`Close ${tab.name}`}
                  className="mr-1 p-0.5 rounded text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors"
                >
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>
          );
        })}

        {onOpenNewFile && (
          <button
            type="button"
            onClick={onOpenNewFile}
            aria-label="New Apex file tab"
            title="New Apex file"
            className="ml-1 p-1.5 rounded-t text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Editor Sub-header */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2 bg-slate-50/70 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 min-w-0">
          <span className="font-mono font-medium text-slate-900 dark:text-slate-100 truncate">
            {file.name}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums whitespace-nowrap">API v{file.apiVersion}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums whitespace-nowrap">{lines.length} lines</span>
          {cursorLine && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums whitespace-nowrap">Ln {cursorLine}</span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {manualDiffOpen && !pendingSuggestion && !quickFixPreview && !externalDiff && (
            <div className="flex items-center gap-1.5">
              <label htmlFor="diff-compare-target" className="sr-only">
                Compare against target
              </label>
              <select
                id="diff-compare-target"
                value={compareFileId}
                onChange={(e) => setCompareFileId(e.target.value)}
                className="px-2 py-1 text-[11px] font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded text-slate-700 dark:text-slate-200"
              >
                {baselineCodeForFile !== undefined && (
                  <option value="baseline">{baselineLabel}</option>
                )}
                {allFiles
                  .filter((f) => f.id !== file.id)
                  .map((other) => (
                    <option key={other.id} value={other.id}>
                      {other.name}
                    </option>
                  ))}
              </select>
            </div>
          )}

          <button
            type="button"
            data-testid="editor-diff-toggle"
            aria-pressed={manualDiffOpen}
            onClick={() => {
              setQuickFixPreview(null);
              if (externalDiff) {
                onClearExternalDiff?.();
              } else {
                setManualDiffOpen((v) => !v);
              }
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              manualDiffOpen || externalDiff
                ? 'bg-sky-50 dark:bg-sky-950/60 border-sky-400 dark:border-sky-700 text-sky-700 dark:text-sky-300'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <GitCompare className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{externalDiff ? 'Close Org Diff' : manualDiffOpen ? 'Back to Editor' : 'Compare Diff'}</span>
          </button>

          <button
            ref={coverageBtnRef}
            type="button"
            data-testid="editor-coverage-indicator"
            aria-haspopup="dialog"
            aria-expanded={isHeatmapOpen}
            aria-label={
              hasMeasuredCoverage
                ? `Inspect line-by-line coverage heatmap for ${file.name} (${heatmap.coveragePercent}% covered)`
                : `Inspect coverage status for ${file.name}`
            }
            onClick={handleToggleHeatmap}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono tabular-nums rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              isHeatmapOpen
                ? 'bg-sky-50 dark:bg-sky-950/60 border-sky-300 dark:border-sky-700 text-slate-900 dark:text-slate-100'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
            }`}
          >
            {hasMeasuredCoverage ? (
              <>
                <CoveragePulseIndicator percent={heatmap.coveragePercent} showLabel={false} />
                <span className={`font-semibold ${coverageVisual.textColorClass}`}>
                  {heatmap.coveragePercent}% Coverage
                </span>
                <span className="text-slate-400 dark:text-slate-500" aria-hidden="true">
                  ·
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {heatmap.coveredCount}/{heatmap.executableCount}
                </span>
                <Flame
                  className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 ml-0.5"
                  aria-hidden="true"
                />
              </>
            ) : (
              <>
                <Flame className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                <span className="font-sans text-slate-600 dark:text-slate-400">
                  {file.kind === 'test' ? 'Test Suite' : 'Coverage Heatmap'}
                </span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onFormatCode}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded transition-colors whitespace-nowrap shrink-0"
          >
            <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Format Apex</span>
          </button>
        </div>
      </div>

      {/* Inline Quick-Fix Actions Bar (when diagnostic matches focused/cursor line) */}
      {!showingDiffMode && focusedDiagnostic && (
        <div
          data-testid="inline-quick-fix-bar"
          className="flex flex-wrap items-center justify-between gap-2 px-4 py-1.5 bg-amber-50/75 dark:bg-amber-950/25 border-b border-amber-200/80 dark:border-amber-900/60 text-xs shrink-0"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Wrench
              className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400 shrink-0"
              aria-hidden="true"
            />
            <span className="font-mono font-semibold text-amber-900 dark:text-amber-300 shrink-0 tabular-nums">
              Line {focusedDiagnostic.line} · {focusedDiagnostic.ruleId}
            </span>
            <span className="text-slate-700 dark:text-slate-300 truncate">
              {focusedDiagnostic.message}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {focusedQuickFixes.map((qf) => (
              <div key={qf.id} className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    onChangeCode(qf.patchedCode);
                    setQuickFixPreview(null);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded transition-colors whitespace-nowrap"
                >
                  <Check className="w-3 h-3" aria-hidden="true" />
                  <span>{qf.title}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setQuickFixPreview(qf)}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-colors whitespace-nowrap"
                >
                  <GitCompare className="w-3 h-3" aria-hidden="true" />
                  <span>Preview Diff</span>
                </button>
              </div>
            ))}

            {onFixWithAi && (
              <button
                type="button"
                onClick={() => onFixWithAi(focusedDiagnostic)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 hover:bg-sky-100 dark:hover:bg-sky-900/60 rounded transition-colors whitespace-nowrap"
              >
                <Sparkles className="w-3 h-3" aria-hidden="true" />
                <span>Fix with AI</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Side-by-Side Diff Views (Priority: Quick-Fix Preview -> AI Suggestion -> Org External Diff -> Manual Compare) */}
      {quickFixPreview ? (
        <SideBySideDiffViewer
          leftLabel={`${file.name} (Current)`}
          rightLabel={`${file.name} (Quick Fix: ${quickFixPreview.title})`}
          leftCode={file.code}
          rightCode={quickFixPreview.patchedCode}
          applyLabel={`Apply: ${quickFixPreview.title}`}
          discardLabel="Cancel"
          onApplyRight={() => {
            onChangeCode(quickFixPreview.patchedCode);
            setQuickFixPreview(null);
          }}
          onDiscard={() => setQuickFixPreview(null)}
        />
      ) : pendingSuggestion ? (
        <SideBySideDiffViewer
          leftLabel={`${file.name} (Current)`}
          rightLabel={`${file.name} (Proposed: ${pendingSuggestion.summary})`}
          leftCode={file.code}
          rightCode={pendingSuggestion.suggestedCode}
          applyLabel="Apply Suggestion"
          discardLabel="Discard"
          onApplyRight={onApplySuggestion}
          onDiscard={onDiscardSuggestion}
        />
      ) : externalDiff ? (
        <SideBySideDiffViewer
          leftLabel={externalDiff.leftLabel}
          rightLabel={externalDiff.rightLabel}
          leftCode={externalDiff.leftCode}
          rightCode={externalDiff.rightCode}
          applyLabel={externalDiff.applyLabel}
          discardLabel="Close Diff"
          onApplyRight={externalDiff.onApplyRight}
          onDiscard={onClearExternalDiff}
        />
      ) : manualDiffOpen ? (
        <SideBySideDiffViewer
          leftLabel={`${file.name} (Local Editor)`}
          rightLabel={comparisonTarget.label}
          leftCode={file.code}
          rightCode={comparisonTarget.code}
          applyLabel={comparisonTarget.applyLabel}
          discardLabel="Close Diff"
          onApplyRight={comparisonTarget.onApply}
          onDiscard={() => setManualDiffOpen(false)}
        />
      ) : (
        /* Main Editor Surface */
        <div className="relative flex-1 flex min-h-[240px] lg:min-h-0 overflow-hidden">
          {/* Line Numbers & Interactive Coverage/Quick-Fix Gutter */}
          <div
            ref={gutterRef}
            className="w-16 shrink-0 py-3 bg-slate-50 dark:bg-slate-900/50 border-r border-slate-200 dark:border-slate-800 select-none overflow-hidden font-mono text-xs leading-6 text-right"
          >
            {lines.map((_, idx) => {
              const lineNum = idx + 1;
              const diag = diagByLine.get(lineNum);
              const hasFixes = (quickFixByLine.get(lineNum)?.length || 0) > 0;
              const heatInfo = heatmap.lines[idx];
              const isCovered = heatInfo?.status === 'covered';
              const isUncovered = heatInfo?.status === 'uncovered';
              const isHot = heatInfo?.heatLevel === 'hot';
              const isFocused = (cursorLine || activeLine) === lineNum;

              const gutterTooltip = diag
                ? `Line ${lineNum}: ${diag.message}`
                : isCovered
                  ? `Line ${lineNum}: executed ${heatInfo.executionCount}x`
                  : isUncovered
                    ? `Line ${lineNum}: uncovered (0x)`
                    : undefined;

              return (
                <div
                  key={lineNum}
                  title={gutterTooltip}
                  className={`px-1.5 flex items-center justify-end gap-1 h-6 ${
                    isFocused ? 'bg-sky-100/70 dark:bg-sky-900/40 font-semibold' : ''
                  }`}
                >
                  {diag ? (
                    <button
                      type="button"
                      onClick={() => {
                        setCursorLine(lineNum);
                        onJumpToLine?.(lineNum);
                      }}
                      aria-label={`Inspect diagnostic and quick fixes on line ${lineNum}`}
                      className="p-0.5 rounded hover:bg-amber-200/70 dark:hover:bg-amber-900/60 text-amber-600 dark:text-amber-400"
                    >
                      {hasFixes ? (
                        <Wrench className="w-3 h-3" aria-hidden="true" />
                      ) : (
                        <span
                          className={`block w-1.5 h-3.5 rounded-xs ${
                            diag.severity === 'error' ? 'bg-red-600' : 'bg-amber-500'
                          }`}
                        />
                      )}
                    </button>
                  ) : (
                    <span
                      className={`w-1.5 h-4 rounded-xs ${
                        isHot
                          ? 'bg-amber-500'
                          : isCovered
                            ? 'bg-emerald-500'
                            : isUncovered
                              ? 'bg-rose-400'
                              : 'bg-transparent'
                      }`}
                    />
                  )}
                  <span className="text-slate-400 dark:text-slate-500 tabular-nums w-6">
                    {lineNum}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Highlighted Overlay + Accessible Textarea */}
          <div className="relative flex-1 min-w-0 overflow-hidden">
            <pre
              ref={preRef}
              aria-hidden="true"
              className="absolute inset-0 m-0 py-3 px-4 font-mono text-xs leading-6 whitespace-pre overflow-hidden pointer-events-none"
            >
              {tokenizedLines.map((tokens, idx) => {
                const lineNum = idx + 1;
                const isFocused = (cursorLine || activeLine) === lineNum;
                return (
                  <div
                    key={lineNum}
                    className={`h-6 ${isFocused ? 'bg-sky-50 dark:bg-sky-950/30' : ''}`}
                  >
                    {tokens.length === 0
                      ? ' '
                      : tokens.map((tok, tIdx) => (
                          <span
                            key={tIdx}
                            className={TOKEN_CLASSES[tok.type] || TOKEN_CLASSES.plain}
                          >
                            {tok.text}
                          </span>
                        ))}
                  </div>
                );
              })}
            </pre>

            <textarea
              ref={textareaRef}
              aria-label={`Apex code editor for ${file.name}`}
              value={file.code}
              onChange={(e) => {
                onChangeCode(e.target.value);
                updateCursorLineFromTextarea();
              }}
              onClick={updateCursorLineFromTextarea}
              onKeyUp={updateCursorLineFromTextarea}
              onScroll={syncScroll}
              onKeyDown={handleKeyDown}
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              autoCorrect="off"
              className="relative z-10 w-full h-full py-3 px-4 font-mono text-xs leading-6 bg-transparent text-transparent caret-slate-900 dark:caret-slate-100 resize-none focus:outline-none whitespace-pre overflow-auto selection:bg-sky-500/25"
            />
          </div>
        </div>
      )}

      {/* Line-by-Line Coverage Heatmap Popup */}
      <CoverageHeatmapPopover
        isOpen={isHeatmapOpen}
        fileName={file.name}
        fileKind={file.kind}
        heatmap={heatmap}
        anchorRect={anchorRect}
        activeLine={activeLine}
        onClose={() => setIsHeatmapOpen(false)}
        onSelectLine={(lineNumber) => {
          setCursorLine(lineNumber);
          onJumpToLine?.(lineNumber);
        }}
        onRunTests={onRunTests}
      />
    </div>
  );
});

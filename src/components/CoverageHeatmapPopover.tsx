import { useEffect, useMemo, useState } from 'react';
import { Flame, Play, X } from 'lucide-react';
import { CoveragePulseIndicator } from './CoverageProgressBar';
import {
  filterHeatmapLines,
  type CoverageHeatLevel,
  type CoverageHeatmapLine,
  type CoverageHeatmapSummary,
  type HeatmapFilterMode,
} from '../lib/coverageHeatmap';

interface CoverageHeatmapPopoverProps {
  isOpen: boolean;
  fileName: string;
  fileKind: 'class' | 'trigger' | 'test';
  heatmap: CoverageHeatmapSummary;
  anchorRect: { top: number; bottom: number; right: number; left: number } | null;
  activeLine: number | null;
  onClose: () => void;
  onSelectLine: (lineNumber: number) => void;
  onRunTests?: () => void;
}

const HEAT_ROW_CLASSES: Record<CoverageHeatLevel, string> = {
  hot: 'bg-amber-500/14 dark:bg-amber-500/18 hover:bg-amber-500/22 dark:hover:bg-amber-500/25',
  warm: 'bg-emerald-500/14 dark:bg-emerald-500/16 hover:bg-emerald-500/22 dark:hover:bg-emerald-500/24',
  cold: 'bg-emerald-500/7 dark:bg-emerald-500/10 hover:bg-emerald-500/14 dark:hover:bg-emerald-500/18',
  uncovered: 'bg-rose-500/12 dark:bg-rose-500/16 hover:bg-rose-500/20 dark:hover:bg-rose-500/24',
  none: 'hover:bg-slate-100/70 dark:hover:bg-slate-800/40',
};

const HEAT_COUNT_TEXT: Record<CoverageHeatLevel, string> = {
  hot: 'text-amber-800 dark:text-amber-300 font-semibold',
  warm: 'text-emerald-800 dark:text-emerald-300 font-semibold',
  cold: 'text-emerald-700 dark:text-emerald-400',
  uncovered: 'text-rose-700 dark:text-rose-300 font-semibold',
  none: 'text-slate-400 dark:text-slate-600',
};

const HEAT_BAR_FILL: Record<CoverageHeatLevel, string> = {
  hot: 'bg-amber-500 dark:bg-amber-400',
  warm: 'bg-emerald-500 dark:bg-emerald-400',
  cold: 'bg-emerald-400 dark:bg-emerald-500',
  uncovered: 'bg-rose-500 dark:bg-rose-400',
  none: 'bg-transparent',
};

function formatExecutionCount(line: CoverageHeatmapLine): string {
  if (line.status === 'non-executable') return '—';
  if (line.status === 'uncovered') return '0x';
  return `${line.executionCount}x`;
}

export function CoverageHeatmapPopover({
  isOpen,
  fileName,
  fileKind,
  heatmap,
  anchorRect,
  activeLine,
  onClose,
  onSelectLine,
  onRunTests,
}: CoverageHeatmapPopoverProps) {
  const [filterMode, setFilterMode] = useState<HeatmapFilterMode>('all');
  const [isDesktopViewport, setIsDesktopViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 640 : true
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 640px)');
    const sync = () => setIsDesktopViewport(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setFilterMode('all');
  }, [isOpen, fileName]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const filteredLines = useMemo(
    () => filterHeatmapLines(heatmap.lines, filterMode),
    [heatmap.lines, filterMode]
  );

  const warmOrHotCount = useMemo(
    () => heatmap.lines.filter((l) => l.heatLevel === 'hot' || l.heatLevel === 'warm').length,
    [heatmap.lines]
  );

  if (!isOpen) return null;

  // Compute safe desktop positioning anchored cleanly under the trigger button without viewport overflow
  const desktopStyle: React.CSSProperties =
    isDesktopViewport && anchorRect
      ? {
          top: `${Math.min(anchorRect.bottom + 8, Math.max(16, window.innerHeight - 420))}px`,
          right: `${Math.max(16, window.innerWidth - anchorRect.right)}px`,
          maxHeight: `${Math.max(
            300,
            window.innerHeight -
              Math.min(anchorRect.bottom + 8, Math.max(16, window.innerHeight - 420)) -
              20
          )}px`,
        }
      : {};

  return (
    <div className="fixed inset-0 z-50" role="presentation">
      {/* Dismiss Backdrop */}
      <button
        type="button"
        aria-label="Dismiss coverage heatmap backdrop"
        onClick={onClose}
        className="fixed inset-0 bg-slate-950/35 dark:bg-slate-950/60 cursor-default"
      />

      {/* Anchored Heatmap Dialog */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Line-by-line coverage heatmap for ${fileName}`}
        data-testid="coverage-heatmap-popover"
        style={desktopStyle}
        className="fixed inset-x-3 top-14 bottom-4 sm:inset-auto sm:w-[min(700px,calc(100vw-2rem))] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden"
      >
        {/* Popover Header */}
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Flame className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                Line Coverage Heatmap
              </h2>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-mono text-slate-600 dark:text-slate-400">
              <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                {fileName}
              </span>
              {heatmap.testClassName && (
                <span className="truncate text-slate-500 dark:text-slate-400">
                  Covered by {heatmap.testClassName}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close coverage heatmap"
            className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Summary Telemetry Strip + Heat Legend */}
        {heatmap.hasCoverageData && heatmap.executableCount > 0 ? (
          <>
            <div className="px-4 py-2.5 bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                  <CoveragePulseIndicator percent={heatmap.coveragePercent} showLabel={false} />
                  <span>{heatmap.coveragePercent}% Covered</span>
                </span>
                <span className="text-slate-600 dark:text-slate-400">
                  {heatmap.coveredCount}/{heatmap.executableCount} lines
                </span>
                <span
                  className={
                    heatmap.uncoveredCount > 0
                      ? 'text-rose-600 dark:text-rose-400 font-semibold'
                      : 'text-slate-500 dark:text-slate-400'
                  }
                >
                  {heatmap.uncoveredCount} uncovered
                </span>
                <span className="text-slate-600 dark:text-slate-400">
                  Peak{' '}
                  <span className="font-semibold text-amber-700 dark:text-amber-300">
                    {heatmap.maxHits}x
                  </span>
                </span>
                <span className="text-slate-600 dark:text-slate-400">
                  {heatmap.totalExecutions.toLocaleString()} total hits
                </span>
              </div>

              {/* Heat Scale Legend */}
              <div
                aria-label="Execution frequency legend"
                className="flex items-center gap-2.5 text-[11px] font-mono text-slate-600 dark:text-slate-400"
              >
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-xs bg-rose-500/45 border border-rose-500/50" />
                  <span>0x Miss</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500/25 border border-emerald-500/40" />
                  <span>1–2x</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500/55 border border-emerald-500/60" />
                  <span>3–19x</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-xs bg-amber-500/65 border border-amber-500/70" />
                  <span>20x+ Hot</span>
                </span>
              </div>
            </div>

            {/* Filter Bar + Top Hotspot Jump */}
            <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800/80 rounded-lg overflow-x-auto max-w-full">
                {(
                  [
                    ['all', `All (${heatmap.lines.length})`],
                    ['covered', `Covered (${heatmap.coveredCount})`],
                    ['uncovered', `Uncovered (${heatmap.uncoveredCount})`],
                    ['hot', `Hot Paths (${warmOrHotCount})`],
                  ] as Array<[HeatmapFilterMode, string]>
                ).map(([mode, label]) => {
                  const active = filterMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setFilterMode(mode)}
                      className={`px-2 sm:px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              {heatmap.hotspots.length > 0 && (
                <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  <span>Hottest line:</span>
                  <button
                    type="button"
                    onClick={() => onSelectLine(heatmap.hotspots[0].lineNumber)}
                    className="px-2 py-0.5 font-semibold text-amber-800 dark:text-amber-300 bg-amber-500/15 hover:bg-amber-500/25 rounded transition-colors whitespace-nowrap tabular-nums"
                  >
                    L{heatmap.hotspots[0].lineNumber} ({heatmap.hotspots[0].executionCount}x)
                  </button>
                </div>
              )}
            </div>

            {/* Line-by-Line Execution Heatmap Rows */}
            <div className="flex-1 overflow-auto divide-y divide-slate-100 dark:divide-slate-800/60 font-mono text-xs">
              {filteredLines.length === 0 ? (
                <div className="p-8 text-center text-xs font-sans text-slate-500 dark:text-slate-400">
                  No lines match the selected coverage filter.
                </div>
              ) : (
                filteredLines.map((row) => {
                  const isFocused = activeLine === row.lineNumber;
                  return (
                    <button
                      key={row.lineNumber}
                      type="button"
                      data-testid={`heatmap-line-${row.lineNumber}`}
                      data-heat-level={row.heatLevel}
                      data-exec-count={row.executionCount}
                      onClick={() => onSelectLine(row.lineNumber)}
                      className={`w-full text-left flex items-center gap-3 px-3 py-1 transition-colors ${
                        HEAT_ROW_CLASSES[row.heatLevel]
                      } ${
                        isFocused
                          ? 'ring-1 ring-inset ring-sky-500/70'
                          : ''
                      }`}
                    >
                      <span className="w-7 sm:w-8 shrink-0 text-right text-[11px] tabular-nums text-slate-400 dark:text-slate-500 select-none">
                        {row.lineNumber}
                      </span>

                      <span className="w-18 sm:w-24 shrink-0 flex items-center justify-end gap-1.5 sm:gap-2 select-none">
                        <span
                          aria-hidden="true"
                          className="w-6 sm:w-10 h-1.5 rounded-xs bg-slate-200/80 dark:bg-slate-800 overflow-hidden"
                        >
                          <span
                            className={`block h-full ${HEAT_BAR_FILL[row.heatLevel]}`}
                            style={{
                              width:
                                row.status === 'covered'
                                  ? `${Math.round(row.intensityNormalized * 100)}%`
                                  : row.status === 'uncovered'
                                    ? '100%'
                                    : '0%',
                            }}
                          />
                        </span>
                        <span
                          className={`w-11 text-right text-[11px] tabular-nums ${
                            HEAT_COUNT_TEXT[row.heatLevel]
                          }`}
                        >
                          {formatExecutionCount(row)}
                        </span>
                      </span>

                      <span
                        className={`flex-1 min-w-0 whitespace-pre truncate ${
                          row.status === 'non-executable'
                            ? 'text-slate-400 dark:text-slate-500'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {row.text || ' '}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </>
        ) : (
          <div className="p-8 text-center space-y-3">
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
              {fileKind === 'test'
                ? `${fileName} is an @isTest verification suite. Select a target Apex class or trigger to inspect line-by-line execution heatmap counts.`
                : `No test coverage telemetry has been recorded for ${fileName} yet. Run the workspace Apex test suite to collect per-line execution counts.`}
            </p>
            {fileKind !== 'test' && onRunTests && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRunTests();
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors"
              >
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Run Apex Tests</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

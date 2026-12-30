import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  BarChart3,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Download,
  FileJson,
  Image as ImageIcon,
  Maximize2,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { motion } from 'motion/react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ApexTestRunResult } from '../lib/apexTypes';
import {
  buildCumulativeGovernorChartData,
  clampZoomWindow,
  computeSliceYAxisMax,
  formatGovernorHeadroom,
  getGovernorAnimationConfig,
  panWindow,
  zoomInWindow,
  zoomOutWindow,
  type CumulativeGovernorStepPoint,
  type GovernorTotalComparisonPoint,
} from '../lib/governorLimitChart';
import {
  buildGovernorExportFilename,
  buildGovernorLimitExportPayload,
  formatGovernorExportJson,
  renderChartToPngBlob,
  triggerBrowserDownload,
  type PeakGovernorMetrics,
} from '../lib/governorLimitExport';

interface GovernorLimitChartProps {
  latestTestResults: ApexTestRunResult[];
  peakGovernor?: PeakGovernorMetrics;
  activeFileName?: string;
}

type ChartViewMode = 'cumulative' | 'comparison';

interface StepTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: CumulativeGovernorStepPoint }>;
}

function StepTooltip({ active, payload }: StepTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  const soqlHeadroom = formatGovernorHeadroom(point.cumulativeSoql, point.soqlLimit);
  const dmlHeadroom = formatGovernorHeadroom(point.cumulativeDml, point.dmlLimit);

  return (
    <div
      data-testid="governor-chart-tooltip"
      className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 shadow-lg text-xs space-y-1.5 min-w-[210px] max-w-[280px]"
    >
      <div className="border-b border-slate-100 dark:border-slate-800 pb-1">
        <div className="flex items-center justify-between gap-3">
          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
            {point.methodName}()
          </span>
          <span className="font-mono tabular-nums text-[10px] text-slate-500 dark:text-slate-400 shrink-0">
            Step #{point.stepIndex}
          </span>
        </div>
        <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 truncate">
          {point.testClassName}
        </div>
      </div>

      <div className="space-y-1 font-mono tabular-nums text-[11px]">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
            <span
              className={`w-2 h-2 rounded-xs shrink-0 ${
                point.soqlBreached ? 'bg-red-600' : 'bg-sky-600'
              }`}
              aria-hidden="true"
            />
            <span>SOQL</span>
          </span>
          <span className={point.soqlBreached ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-slate-900 dark:text-slate-100 font-semibold'}>
            {point.cumulativeSoql}/{point.soqlLimit} (+{point.stepSoql})
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 text-[10px] text-slate-500 dark:text-slate-400 pl-3.5">
          <span>{soqlHeadroom.statusLabel}</span>
          <span>{soqlHeadroom.deltaText}</span>
        </div>

        <div className="flex items-center justify-between gap-4 pt-0.5">
          <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
            <span
              className={`w-2 h-2 rounded-xs shrink-0 ${
                point.dmlBreached ? 'bg-red-600' : 'bg-teal-600'
              }`}
              aria-hidden="true"
            />
            <span>DML</span>
          </span>
          <span className={point.dmlBreached ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-slate-900 dark:text-slate-100 font-semibold'}>
            {point.cumulativeDml}/{point.dmlLimit} (+{point.stepDml})
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 text-[10px] text-slate-500 dark:text-slate-400 pl-3.5">
          <span>{dmlHeadroom.statusLabel}</span>
          <span>{dmlHeadroom.deltaText}</span>
        </div>
      </div>
    </div>
  );
}

interface ComparisonTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: GovernorTotalComparisonPoint }>;
}

function ComparisonTooltip({ active, payload }: ComparisonTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  const headroom = formatGovernorHeadroom(point.cumulativeUsed, point.governorLimit);

  return (
    <div
      data-testid="governor-chart-tooltip"
      className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 shadow-lg text-xs space-y-1 max-w-xs"
    >
      <div className="flex items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-1">
        <span className="font-semibold text-slate-900 dark:text-slate-100">{point.metric}</span>
        <span
          className={`font-mono text-[10px] font-semibold ${
            point.breached
              ? 'text-red-600 dark:text-red-400'
              : point.warning
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-emerald-600 dark:text-emerald-400'
          }`}
        >
          {headroom.statusLabel}
        </span>
      </div>
      <div className="font-mono tabular-nums text-[11px] space-y-0.5">
        <div className="flex items-center justify-between gap-4 text-slate-700 dark:text-slate-300">
          <span>Cumulative Used</span>
          <span className={point.breached ? 'text-red-600 dark:text-red-400 font-semibold' : 'font-semibold'}>
            {point.cumulativeUsed} ({point.utilizationPercent}%)
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 text-slate-600 dark:text-slate-400">
          <span>Salesforce Limit</span>
          <span>{point.governorLimit}</span>
        </div>
        <div className="flex items-center justify-between gap-4 text-slate-600 dark:text-slate-400">
          <span>Headroom</span>
          <span>{headroom.deltaText}</span>
        </div>
        <div className="flex items-center justify-between gap-4 text-slate-600 dark:text-slate-400">
          <span>Peak Single Test</span>
          <span>{point.peakSingleMethod}</span>
        </div>
      </div>
    </div>
  );
}

export function GovernorLimitChart({
  latestTestResults,
  peakGovernor,
  activeFileName,
}: GovernorLimitChartProps) {
  const [viewMode, setViewMode] = useState<ChartViewMode>('cumulative');
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [exportFeedback, setExportFeedback] = useState<'png' | 'json' | null>(null);
  const [windowStart, setWindowStart] = useState(0);
  const [visibleCount, setVisibleCount] = useState<number | null>(null);
  const [fitYToVisible, setFitYToVisible] = useState(false);
  const [isDraggingPan, setIsDraggingPan] = useState(false);
  const dragPanRef = useRef<{ startX: number; initialStartIndex: number } | null>(null);
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const [isCompact, setIsCompact] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 639px)').matches
      : false
  );
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const compactMql = window.matchMedia('(max-width: 639px)');
    const motionMql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleCompactChange = (e: MediaQueryListEvent) => setIsCompact(e.matches);
    const handleMotionChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    setIsCompact(compactMql.matches);
    setPrefersReducedMotion(motionMql.matches);
    compactMql.addEventListener('change', handleCompactChange);
    motionMql.addEventListener('change', handleMotionChange);
    return () => {
      compactMql.removeEventListener('change', handleCompactChange);
      motionMql.removeEventListener('change', handleMotionChange);
    };
  }, []);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(event.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setExportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [exportMenuOpen]);

  const summary = useMemo(
    () => buildCumulativeGovernorChartData(latestTestResults),
    [latestTestResults]
  );

  useEffect(() => {
    setWindowStart(0);
    setVisibleCount(null);
    setFitYToVisible(false);
  }, [summary.steps.length]);

  const zoomWindow = useMemo(
    () =>
      clampZoomWindow(
        summary.steps.length,
        windowStart,
        visibleCount ?? summary.steps.length
      ),
    [summary.steps.length, windowStart, visibleCount]
  );

  const visibleSteps = useMemo(
    () => summary.steps.slice(zoomWindow.startIndex, zoomWindow.endIndex + 1),
    [summary.steps, zoomWindow.startIndex, zoomWindow.endIndex]
  );

  const activeYAxisMax = useMemo(
    () =>
      computeSliceYAxisMax(
        visibleSteps,
        summary.soqlLimit,
        summary.dmlLimit,
        fitYToVisible
      ),
    [visibleSteps, summary.soqlLimit, summary.dmlLimit, fitYToVisible]
  );

  const animConfig = useMemo(
    () => getGovernorAnimationConfig(prefersReducedMotion),
    [prefersReducedMotion]
  );

  const applyZoomWindow = (next: ReturnType<typeof clampZoomWindow>) => {
    setWindowStart(next.startIndex);
    setVisibleCount(next.isZoomed ? next.visibleCount : null);
  };

  const handleZoomIn = () => {
    applyZoomWindow(
      zoomInWindow(summary.steps.length, zoomWindow.startIndex, zoomWindow.visibleCount)
    );
  };

  const handleZoomOut = () => {
    applyZoomWindow(
      zoomOutWindow(summary.steps.length, zoomWindow.startIndex, zoomWindow.visibleCount)
    );
  };

  const handlePan = (direction: 'left' | 'right' | 'start' | 'end') => {
    applyZoomWindow(
      panWindow(summary.steps.length, zoomWindow.startIndex, zoomWindow.visibleCount, direction)
    );
  };

  const handleResetZoom = () => {
    setWindowStart(0);
    setVisibleCount(null);
    setFitYToVisible(false);
  };

  const handleChartPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!zoomWindow.isZoomed || zoomWindow.maxStartIndex === 0) return;
    dragPanRef.current = {
      startX: event.clientX,
      initialStartIndex: zoomWindow.startIndex,
    };
    setIsDraggingPan(true);
  };

  const handleChartPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragPanRef.current || !zoomWindow.isZoomed) return;
    const width = chartContainerRef.current?.clientWidth || 320;
    const pxPerStep = Math.max(24, width / Math.max(1, zoomWindow.visibleCount));
    const deltaPx = dragPanRef.current.startX - event.clientX;
    const deltaSteps = Math.round(deltaPx / pxPerStep);
    const next = clampZoomWindow(
      summary.steps.length,
      dragPanRef.current.initialStartIndex + deltaSteps,
      zoomWindow.visibleCount
    );
    setWindowStart(next.startIndex);
  };

  const handleChartPointerEnd = () => {
    if (dragPanRef.current) {
      dragPanRef.current = null;
      setIsDraggingPan(false);
    }
  };

  const tooltipWrapperStyle = useMemo(
    () => ({
      pointerEvents: 'none' as const,
      zIndex: 40,
      transition: prefersReducedMotion
        ? undefined
        : 'transform 140ms cubic-bezier(0.16, 1, 0.3, 1), opacity 140ms ease-out',
    }),
    [prefersReducedMotion]
  );

  const showExportFeedback = (kind: 'png' | 'json') => {
    setExportFeedback(kind);
    window.setTimeout(() => {
      setExportFeedback((prev) => (prev === kind ? null : prev));
    }, 2000);
  };

  const handleExportJson = () => {
    setExportMenuOpen(false);
    const payload = buildGovernorLimitExportPayload({
      summary,
      viewMode,
      peakGovernor,
      activeFileName,
    });
    const jsonText = formatGovernorExportJson(payload);
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    triggerBrowserDownload(blob, buildGovernorExportFilename(viewMode, 'json'));
    showExportFeedback('json');
  };

  const handleExportPng = async () => {
    if (exportBusy || summary.steps.length === 0) return;
    const svgElement =
      (chartContainerRef.current?.querySelector('svg.recharts-surface') as SVGSVGElement | null) ??
      (chartContainerRef.current?.querySelector('svg') as SVGSVGElement | null);
    if (!svgElement) return;

    setExportBusy(true);
    setExportMenuOpen(false);
    try {
      const isDarkTheme = document.documentElement.classList.contains('dark');
      const modeTitle =
        viewMode === 'cumulative'
          ? zoomWindow.isZoomed
            ? `Cumulative Steps (${zoomWindow.rangeLabel})`
            : 'Cumulative Steps'
          : 'Totals vs Limit';
      const subtitle = `SOQL: ${summary.cumulativeSoql}/${summary.soqlLimit} (${summary.soqlPercent}%) · DML: ${summary.cumulativeDml}/${summary.dmlLimit} (${summary.dmlPercent}%) · ${modeTitle}`;
      const pngBlob = await renderChartToPngBlob({
        svgElement,
        isDarkTheme,
        title: 'ApexForge — Cumulative SOQL & DML vs. Governor Limits',
        subtitle,
      });
      triggerBrowserDownload(pngBlob, buildGovernorExportFilename(viewMode, 'png'));
      showExportFeedback('png');
    } finally {
      setExportBusy(false);
    }
  };

  return (
    <motion.div
      data-testid="governor-limit-chart-section"
      initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
      className="p-3 bg-slate-50/60 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 rounded-lg space-y-2.5"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <BarChart3 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
              <span>Cumulative SOQL &amp; DML vs. Governor Limits</span>
            </span>
          </div>

          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
            <span className={summary.cumulativeSoql > summary.soqlLimit ? 'text-red-600 dark:text-red-400 font-semibold' : ''}>
              Cumulative SOQL: {summary.cumulativeSoql}/{summary.soqlLimit} ({summary.soqlPercent}%
              {summary.cumulativeSoql > summary.soqlLimit ? ' Breached' : ''})
            </span>
            <span aria-hidden="true">·</span>
            <span className={summary.cumulativeDml > summary.dmlLimit ? 'text-red-600 dark:text-red-400 font-semibold' : ''}>
              Cumulative DML: {summary.cumulativeDml}/{summary.dmlLimit} ({summary.dmlPercent}%
              {summary.cumulativeDml > summary.dmlLimit ? ' Breached' : ''})
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Legend */}
          <div className="hidden sm:flex items-center gap-3 text-[11px] font-mono text-slate-600 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-sky-600 shrink-0" aria-hidden="true" />
              <span>SOQL</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-teal-600 shrink-0" aria-hidden="true" />
              <span>DML</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-red-600 shrink-0" aria-hidden="true" />
              <span>Over Limit</span>
            </span>
          </div>

          {/* Mode Toggle */}
          <div
            role="group"
            aria-label="Governor chart view"
            className="inline-flex items-center p-0.5 bg-slate-200/80 dark:bg-slate-800 rounded-md text-[11px] font-medium"
          >
            <button
              type="button"
              onClick={() => setViewMode('cumulative')}
              aria-pressed={viewMode === 'cumulative'}
              data-testid="governor-chart-mode-cumulative"
              className={`px-2 py-1 rounded transition-colors whitespace-nowrap ${
                viewMode === 'cumulative'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Cumulative Steps
            </button>
            <button
              type="button"
              onClick={() => setViewMode('comparison')}
              aria-pressed={viewMode === 'comparison'}
              data-testid="governor-chart-mode-comparison"
              className={`px-2 py-1 rounded transition-colors whitespace-nowrap ${
                viewMode === 'comparison'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Totals vs Limit
            </button>
          </div>

          {/* Export Menu */}
          <div className="relative" ref={exportMenuRef}>
            <button
              type="button"
              onClick={() => setExportMenuOpen((prev) => !prev)}
              disabled={exportBusy}
              aria-haspopup="menu"
              aria-expanded={exportMenuOpen}
              data-testid="governor-chart-export-button"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {exportFeedback ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>Exported {exportFeedback.toUpperCase()}</span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
                  <span>Export</span>
                  <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
                </>
              )}
            </button>

            {exportMenuOpen && (
              <div
                role="menu"
                aria-label="Export governor limit metrics"
                data-testid="governor-chart-export-menu"
                className="absolute right-0 mt-1.5 w-52 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg py-1 z-50"
              >
                <button
                  type="button"
                  role="menuitem"
                  disabled={summary.steps.length === 0}
                  onClick={handleExportPng}
                  data-testid="governor-export-png"
                  className="w-full flex items-start gap-2.5 px-3 py-2 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <ImageIcon className="w-3.5 h-3.5 mt-0.5 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      Download PNG Chart
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      {summary.steps.length === 0 ? 'Run tests to render chart' : 'High-res chart snapshot (.png)'}
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleExportJson}
                  data-testid="governor-export-json"
                  className="w-full flex items-start gap-2.5 px-3 py-2 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <FileJson className="w-3.5 h-3.5 mt-0.5 text-teal-600 dark:text-teal-400 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      Download JSON Summary
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      Cumulative &amp; peak metrics (.json)
                    </div>
                  </div>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Zoom & Pan Control Toolbar (Cumulative Granular Mode) */}
      {summary.steps.length > 0 && viewMode === 'cumulative' && (
        <div
          data-testid="governor-zoom-pan-toolbar"
          className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <div
              role="group"
              aria-label="Pan transaction steps"
              className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 divide-x divide-slate-200 dark:divide-slate-700"
            >
              <button
                type="button"
                onClick={() => handlePan('start')}
                disabled={!zoomWindow.canPanLeft}
                aria-label="Pan to first step"
                title="Jump to first step"
                data-testid="governor-pan-start"
                className="p-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <ChevronsLeft className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => handlePan('left')}
                disabled={!zoomWindow.canPanLeft}
                aria-label="Pan left"
                title="Pan left"
                data-testid="governor-pan-left"
                className="p-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => handlePan('right')}
                disabled={!zoomWindow.canPanRight}
                aria-label="Pan right"
                title="Pan right"
                data-testid="governor-pan-right"
                className="p-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => handlePan('end')}
                disabled={!zoomWindow.canPanRight}
                aria-label="Pan to latest step"
                title="Jump to latest step"
                data-testid="governor-pan-end"
                className="p-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <ChevronsRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            <span
              data-testid="governor-zoom-readout"
              className="px-1.5 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap"
            >
              Steps {zoomWindow.rangeLabel} · {zoomWindow.zoomPercent}%
            </span>

            {zoomWindow.isZoomed && zoomWindow.maxStartIndex > 0 && (
              <input
                type="range"
                min={0}
                max={zoomWindow.maxStartIndex}
                step={1}
                value={zoomWindow.startIndex}
                onChange={(e) => setWindowStart(Number(e.target.value))}
                aria-label="Pan visible transaction window"
                data-testid="governor-pan-slider"
                className="w-24 sm:w-32 h-1.5 accent-sky-600 dark:accent-sky-400 cursor-pointer"
              />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div
              role="group"
              aria-label="Zoom transaction steps"
              className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 divide-x divide-slate-200 dark:divide-slate-700"
            >
              <button
                type="button"
                onClick={handleZoomIn}
                disabled={!zoomWindow.canZoomIn}
                aria-label="Zoom in"
                title="Zoom in on fewer steps"
                data-testid="governor-zoom-in"
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
              >
                <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden md:inline">Zoom In</span>
              </button>
              <button
                type="button"
                onClick={handleZoomOut}
                disabled={!zoomWindow.canZoomOut}
                aria-label="Zoom out"
                title="Zoom out to more steps"
                data-testid="governor-zoom-out"
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
              >
                <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden md:inline">Zoom Out</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setFitYToVisible((prev) => !prev)}
              aria-pressed={fitYToVisible}
              title="Scale Y-axis tightly to visible steps"
              data-testid="governor-fit-y"
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                fitYToVisible
                  ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Maximize2 className="w-3 h-3" aria-hidden="true" />
              <span>Fit Y</span>
            </button>

            <button
              type="button"
              onClick={handleResetZoom}
              disabled={!zoomWindow.isZoomed && !fitYToVisible}
              aria-label="Reset zoom and pan"
              title="Reset zoom and Y-axis scale"
              data-testid="governor-zoom-reset"
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Reset</span>
            </button>
          </div>
        </div>
      )}

      {/* Recharts Bar Chart Viewport */}
      {summary.steps.length === 0 ? (
        <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
          Run Apex tests from the top bar to chart cumulative SOQL and DML consumption against Salesforce limits.
        </div>
      ) : viewMode === 'cumulative' ? (
        <motion.div
          ref={chartContainerRef}
          key="cumulative"
          initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          onPointerDown={handleChartPointerDown}
          onPointerMove={handleChartPointerMove}
          onPointerUp={handleChartPointerEnd}
          onPointerLeave={handleChartPointerEnd}
          className={`w-full h-[184px] select-none ${
            zoomWindow.isZoomed
              ? isDraggingPan
                ? 'cursor-grabbing'
                : 'cursor-grab'
              : ''
          }`}
          data-testid="governor-limit-barchart"
        >
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <BarChart
              data={visibleSteps}
              margin={{ top: 18, right: isCompact ? 62 : 108, left: -10, bottom: 4 }}
              barGap={4}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="currentColor"
                className="text-slate-200 dark:text-slate-800"
              />
              <XAxis
                dataKey={isCompact ? 'compactLabel' : 'label'}
                tick={{ fontSize: 10, fill: 'currentColor' }}
                axisLine={false}
                tickLine={false}
                interval={0}
                className="text-slate-600 dark:text-slate-400 font-mono"
              />
              <YAxis
                domain={[0, activeYAxisMax]}
                tick={{ fontSize: 10, fill: 'currentColor' }}
                axisLine={false}
                tickLine={false}
                className="text-slate-500 dark:text-slate-400 font-mono"
              />
              <Tooltip
                cursor={{ fill: 'rgba(56, 189, 248, 0.10)', stroke: 'transparent', strokeWidth: 0 }}
                wrapperStyle={tooltipWrapperStyle}
                isAnimationActive={animConfig.enabled && !zoomWindow.isZoomed}
                animationDuration={150}
                content={<StepTooltip />}
              />
              {summary.soqlLimit <= activeYAxisMax && (
                <ReferenceLine
                  y={summary.soqlLimit}
                  stroke="#dc2626"
                  strokeDasharray="4 4"
                  label={{
                    value: isCompact ? `SOQL ${summary.soqlLimit}` : `SOQL Limit (${summary.soqlLimit})`,
                    position: 'right',
                    dx: 6,
                    fill: '#dc2626',
                    fontSize: 10,
                  }}
                />
              )}
              {summary.dmlLimit <= activeYAxisMax && (
                <ReferenceLine
                  y={summary.dmlLimit}
                  stroke="#d97706"
                  strokeDasharray="4 4"
                  label={{
                    value: isCompact ? `DML ${summary.dmlLimit}` : `DML Limit (${summary.dmlLimit})`,
                    position: 'right',
                    dx: 6,
                    fill: '#d97706',
                    fontSize: 10,
                  }}
                />
              )}
              <Bar
                dataKey="cumulativeSoql"
                name="Cumulative SOQL"
                radius={[3, 3, 0, 0]}
                maxBarSize={34}
                isAnimationActive={animConfig.enabled && !zoomWindow.isZoomed && !fitYToVisible}
                animationBegin={animConfig.primaryBeginMs}
                animationDuration={animConfig.durationMs}
                animationEasing={animConfig.easing}
                activeBar={{ fillOpacity: 0.9, stroke: '#38bdf8', strokeWidth: 1.5 }}
              >
                {visibleSteps.map((entry) => (
                  <Cell
                    key={`soql-${entry.id}`}
                    fill={entry.soqlBreached ? '#dc2626' : '#0284c7'}
                  />
                ))}
                <LabelList
                  dataKey="cumulativeSoql"
                  position="top"
                  className="fill-slate-700 dark:fill-slate-300 font-mono text-[10px]"
                />
              </Bar>
              <Bar
                dataKey="cumulativeDml"
                name="Cumulative DML"
                radius={[3, 3, 0, 0]}
                maxBarSize={34}
                isAnimationActive={animConfig.enabled && !zoomWindow.isZoomed && !fitYToVisible}
                animationBegin={animConfig.secondaryBeginMs}
                animationDuration={animConfig.durationMs}
                animationEasing={animConfig.easing}
                activeBar={{ fillOpacity: 0.9, stroke: '#2dd4bf', strokeWidth: 1.5 }}
              >
                {visibleSteps.map((entry) => (
                  <Cell
                    key={`dml-${entry.id}`}
                    fill={entry.dmlBreached ? '#dc2626' : '#0d9488'}
                  />
                ))}
                <LabelList
                  dataKey="cumulativeDml"
                  position="top"
                  className="fill-slate-700 dark:fill-slate-300 font-mono text-[10px]"
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </motion.div>
      ) : (
        <motion.div
          ref={chartContainerRef}
          key="comparison"
          initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="w-full h-[184px]"
          data-testid="governor-limit-comparison-barchart"
        >
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <BarChart
              data={summary.totalsComparison}
              margin={{ top: 18, right: 20, left: -10, bottom: 4 }}
              barGap={8}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="currentColor"
                className="text-slate-200 dark:text-slate-800"
              />
              <XAxis
                dataKey={isCompact ? 'shortMetric' : 'metric'}
                tick={{ fontSize: 11, fill: 'currentColor' }}
                axisLine={false}
                tickLine={false}
                className="text-slate-700 dark:text-slate-300 font-mono"
              />
              <YAxis
                domain={[0, summary.yAxisMax]}
                tick={{ fontSize: 10, fill: 'currentColor' }}
                axisLine={false}
                tickLine={false}
                className="text-slate-500 dark:text-slate-400 font-mono"
              />
              <Tooltip
                cursor={{ fill: 'rgba(56, 189, 248, 0.10)', stroke: 'transparent', strokeWidth: 0 }}
                wrapperStyle={tooltipWrapperStyle}
                isAnimationActive={animConfig.enabled}
                animationDuration={150}
                content={<ComparisonTooltip />}
              />
              <Bar
                dataKey="cumulativeUsed"
                name="Cumulative Used"
                radius={[3, 3, 0, 0]}
                maxBarSize={42}
                isAnimationActive={animConfig.enabled}
                animationBegin={animConfig.primaryBeginMs}
                animationDuration={animConfig.durationMs}
                animationEasing={animConfig.easing}
                activeBar={{ fillOpacity: 0.9, stroke: '#38bdf8', strokeWidth: 1.5 }}
              >
                {summary.totalsComparison.map((entry) => (
                  <Cell
                    key={`used-${entry.id}`}
                    fill={
                      entry.breached
                        ? '#dc2626'
                        : entry.warning
                          ? '#d97706'
                          : entry.id === 'soql'
                            ? '#0284c7'
                            : '#0d9488'
                    }
                  />
                ))}
                <LabelList
                  dataKey="cumulativeUsed"
                  position="top"
                  className="fill-slate-800 dark:fill-slate-200 font-mono text-[11px]"
                />
              </Bar>
              <Bar
                dataKey="governorLimit"
                name="Governor Limit"
                fill="#64748b"
                fillOpacity={0.35}
                radius={[3, 3, 0, 0]}
                maxBarSize={42}
                isAnimationActive={animConfig.enabled}
                animationBegin={animConfig.secondaryBeginMs}
                animationDuration={animConfig.durationMs}
                animationEasing={animConfig.easing}
                activeBar={{ fillOpacity: 0.55, stroke: '#94a3b8', strokeWidth: 1.5 }}
              >
                <LabelList
                  dataKey="governorLimit"
                  position="top"
                  className="fill-slate-600 dark:fill-slate-400 font-mono text-[11px]"
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </motion.div>
      )}
    </motion.div>
  );
}

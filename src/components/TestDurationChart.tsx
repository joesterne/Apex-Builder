import { useEffect, useMemo, useState } from 'react';
import { Clock, Gauge } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  buildTestExecutionBreakdown,
  TIER_COLORS,
  type TestClassDurationEntry,
} from '../lib/testDurationBreakdown';
import type { ApexTestRunResult } from '../lib/apexTypes';

interface TestDurationChartProps {
  testResults: ApexTestRunResult[];
  selectedRunId: string;
  onSelectTestClass: (testFileId: string) => void;
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: TestClassDurationEntry }>;
}

function DurationTooltip({ active, payload }: ChartTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const entry = payload[0]?.payload;
  if (!entry) return null;

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 shadow-lg text-xs space-y-1 max-w-xs">
      <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 break-all">
        {entry.testClassName}
      </div>
      <div className="font-mono tabular-nums text-slate-700 dark:text-slate-300 flex items-center justify-between gap-4">
        <span>Total duration</span>
        <span className="font-semibold">
          {entry.durationMs}ms ({entry.sharePercent}%)
        </span>
      </div>
      <div className="font-mono tabular-nums text-slate-600 dark:text-slate-400 flex items-center justify-between gap-4">
        <span>Methods</span>
        <span>
          {entry.passed}/{entry.methodCount} passed
        </span>
      </div>
      {entry.slowestMethodName && (
        <div className="pt-1 border-t border-slate-200 dark:border-slate-800 text-[11px] font-mono text-slate-600 dark:text-slate-400">
          Slowest method:{' '}
          <span className="text-slate-900 dark:text-slate-200 font-medium">
            {entry.slowestMethodName}()
          </span>{' '}
          · {entry.slowestMethodMs}ms
        </div>
      )}
    </div>
  );
}

export function TestDurationChart({
  testResults,
  selectedRunId,
  onSelectTestClass,
}: TestDurationChartProps) {
  const [isCompact, setIsCompact] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 639px)').matches
      : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(max-width: 639px)');
    const handleChange = (e: MediaQueryListEvent) => setIsCompact(e.matches);
    setIsCompact(mql.matches);
    mql.addEventListener('change', handleChange);
    return () => mql.removeEventListener('change', handleChange);
  }, []);

  const breakdown = useMemo(
    () => buildTestExecutionBreakdown(testResults),
    [testResults]
  );

  const chartHeight = Math.min(340, Math.max(132, breakdown.entries.length * 44 + 28));
  const yAxisWidth = isCompact ? 142 : 216;
  const chartRightMargin = isCompact ? 56 : 86;

  return (
    <section
      aria-labelledby="test-duration-chart-heading"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2
            id="test-duration-chart-heading"
            className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2"
          >
            <Clock className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
            <span>Test Execution Time Breakdown</span>
          </h2>
          {breakdown.slowestClass ? (
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
              <span>Total: {breakdown.totalDurationMs}ms</span>
              <span aria-hidden="true">·</span>
              <span>Avg: {breakdown.averageDurationMs}ms</span>
              <span aria-hidden="true">·</span>
              <span className="text-rose-600 dark:text-rose-400 font-semibold">
                Slowest: {breakdown.slowestClass.testClassName} (
                {breakdown.slowestClass.durationMs}ms · {breakdown.slowestClass.sharePercent}%)
              </span>
            </div>
          ) : (
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Identify Apex test class execution bottlenecks ranked from slowest to fastest.
            </p>
          )}
        </div>

        {/* Compact Color Key */}
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-600 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="w-2.5 h-2.5 rounded-xs shrink-0"
              style={{ backgroundColor: TIER_COLORS.slowest }}
              aria-hidden="true"
            />
            <span>Slowest / Bottleneck</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="w-2.5 h-2.5 rounded-xs shrink-0"
              style={{ backgroundColor: TIER_COLORS.moderate }}
              aria-hidden="true"
            />
            <span>Moderate</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="w-2.5 h-2.5 rounded-xs shrink-0"
              style={{ backgroundColor: TIER_COLORS.fast }}
              aria-hidden="true"
            />
            <span>Fast</span>
          </span>
        </div>
      </div>

      {breakdown.entries.length === 0 ? (
        <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
          Execute at least one Apex test class to populate the execution duration breakdown chart.
        </div>
      ) : (
        <>
          <div className="w-full" style={{ height: chartHeight }}>
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart
                data={breakdown.entries}
                layout="vertical"
                margin={{ top: 6, right: chartRightMargin, left: 4, bottom: 6 }}
                barCategoryGap="24%"
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  horizontal={false}
                  stroke="currentColor"
                  className="text-slate-200 dark:text-slate-800"
                />
                <XAxis
                  type="number"
                  tickFormatter={(value: number) => `${value}ms`}
                  tick={{ fontSize: 11, fill: 'currentColor' }}
                  axisLine={false}
                  tickLine={false}
                  className="text-slate-500 dark:text-slate-400 font-mono"
                />
                <YAxis
                  type="category"
                  dataKey={isCompact ? 'compactName' : 'testClassName'}
                  width={yAxisWidth}
                  tick={{ fontSize: isCompact ? 10 : 11, fill: 'currentColor' }}
                  axisLine={false}
                  tickLine={false}
                  className="text-slate-700 dark:text-slate-300 font-mono"
                />
                <Tooltip
                  cursor={{ fill: 'rgba(148, 163, 184, 0.12)' }}
                  content={<DurationTooltip />}
                />
                <Bar
                  dataKey="durationMs"
                  radius={[0, 4, 4, 0]}
                  maxBarSize={26}
                  isAnimationActive={false}
                  className="cursor-pointer"
                  onClick={(barData) => {
                    const entry = barData as unknown as TestClassDurationEntry | undefined;
                    if (entry?.testFileId) {
                      onSelectTestClass(entry.testFileId);
                    }
                  }}
                >
                  {breakdown.entries.map((entry) => {
                    const isSelected = entry.testFileId === selectedRunId;
                    return (
                      <Cell
                        key={entry.testFileId}
                        fill={entry.barColor}
                        fillOpacity={selectedRunId && !isSelected ? 0.72 : 1}
                      />
                    );
                  })}
                  <LabelList
                    dataKey="durationMs"
                    position="right"
                    content={(props) => {
                      const { x = 0, y = 0, width = 0, height = 0, index } = props as {
                        x?: number;
                        y?: number;
                        width?: number;
                        height?: number;
                        index?: number;
                      };
                      const entry =
                        typeof index === 'number' ? breakdown.entries[index] : undefined;
                      if (!entry) return null;
                      const labelText = isCompact
                        ? `${entry.durationMs}ms`
                        : `${entry.durationMs}ms (${entry.sharePercent}%)`;
                      return (
                        <text
                          x={Number(x) + Number(width) + 8}
                          y={Number(y) + Number(height) / 2}
                          dominantBaseline="central"
                          className="fill-slate-700 dark:fill-slate-300 font-mono text-[11px]"
                        >
                          {labelText}
                        </text>
                      );
                    }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Keyboard-accessible slowest class drill-down */}
          {breakdown.slowestClass && (
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-slate-600 dark:text-slate-400">
                <Gauge className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" aria-hidden="true" />
                <span>
                  Slowest hotspot:{' '}
                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {breakdown.slowestClass.testClassName}
                  </span>
                  {breakdown.slowestClass.slowestMethodName && (
                    <>
                      {' '}
                      via{' '}
                      <span className="font-mono">
                        {breakdown.slowestClass.slowestMethodName}()
                      </span>{' '}
                      ({breakdown.slowestClass.slowestMethodMs}ms)
                    </>
                  )}
                </span>
              </div>

              <button
                type="button"
                onClick={() => onSelectTestClass(breakdown.slowestClass!.testFileId)}
                className="font-mono text-[11px] font-semibold text-sky-700 dark:text-sky-400 hover:underline whitespace-nowrap"
              >
                Inspect Slowest Methods →
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

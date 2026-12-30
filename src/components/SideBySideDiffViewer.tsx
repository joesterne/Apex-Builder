import { useMemo, useState } from 'react';
import { Check, GitCompare, X } from 'lucide-react';
import { computeSideBySideDiff, type SideBySideDiffRow } from '../lib/editorDiffAndFixes';

interface SideBySideDiffViewerProps {
  leftLabel: string;
  rightLabel: string;
  leftCode: string;
  rightCode: string;
  applyLabel?: string;
  discardLabel?: string;
  onApplyRight?: () => void;
  onDiscard?: () => void;
}

export function SideBySideDiffViewer({
  leftLabel,
  rightLabel,
  leftCode,
  rightCode,
  applyLabel = 'Apply Changes',
  discardLabel = 'Close Diff',
  onApplyRight,
  onDiscard,
}: SideBySideDiffViewerProps) {
  const [changesOnly, setChangesOnly] = useState(false);

  const diff = useMemo(
    () => computeSideBySideDiff(leftCode, rightCode),
    [leftCode, rightCode]
  );

  const visibleRows: SideBySideDiffRow[] = useMemo(() => {
    if (!changesOnly) return diff.rows;
    const contextSet = new Set<number>();
    diff.rows.forEach((row, idx) => {
      if (row.kind !== 'equal') {
        for (let k = Math.max(0, idx - 2); k <= Math.min(diff.rows.length - 1, idx + 2); k++) {
          contextSet.add(k);
        }
      }
    });
    return diff.rows.filter((_, idx) => contextSet.has(idx));
  }, [diff.rows, changesOnly]);

  return (
    <div
      data-testid="side-by-side-diff-viewer"
      className="flex-1 flex flex-col min-h-[220px] lg:min-h-0 overflow-hidden bg-white dark:bg-slate-950"
    >
      {/* Diff Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-xs">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
            <GitCompare className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <span>Side-by-Side Diff</span>
          </span>
          <div className="flex items-center gap-2 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-400">
            <span className="text-emerald-700 dark:text-emerald-400">+{diff.addedCount} added</span>
            <span aria-hidden="true">·</span>
            <span className="text-rose-700 dark:text-rose-400">-{diff.removedCount} removed</span>
            <span aria-hidden="true">·</span>
            <span className="text-amber-700 dark:text-amber-400">~{diff.modifiedCount} modified</span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            aria-pressed={changesOnly}
            onClick={() => setChangesOnly((v) => !v)}
            className={`px-2.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
              changesOnly
                ? 'bg-sky-50 dark:bg-sky-950/60 border-sky-400 dark:border-sky-700 text-sky-700 dark:text-sky-300'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {changesOnly ? 'Showing Changes Only' : 'Filter: Changes Only'}
          </button>

          {onDiscard && (
            <button
              type="button"
              onClick={onDiscard}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{discardLabel}</span>
            </button>
          )}

          {onApplyRight && diff.hasChanges && (
            <button
              type="button"
              onClick={onApplyRight}
              className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{applyLabel}</span>
            </button>
          )}
        </div>
      </div>

      {/* Column Headers */}
      <div className="grid grid-cols-2 border-b border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/80 text-[11px] font-mono text-slate-600 dark:text-slate-400 shrink-0">
        <div className="px-3 py-1.5 border-r border-slate-200 dark:border-slate-800 truncate">
          {leftLabel}
        </div>
        <div className="px-3 py-1.5 truncate">{rightLabel}</div>
      </div>

      {/* Synchronized Split Rows */}
      <div className="flex-1 overflow-auto font-mono text-xs leading-6">
        {!diff.hasChanges ? (
          <div className="py-10 text-center text-xs font-sans text-slate-500 dark:text-slate-400">
            Both versions match identically with no line differences.
          </div>
        ) : visibleRows.length === 0 ? (
          <div className="py-10 text-center text-xs font-sans text-slate-500 dark:text-slate-400">
            No changed lines match the active filter.
          </div>
        ) : (
          <div className="min-w-[680px]">
            {visibleRows.map((row, index) => {
              const leftBg =
                row.kind === 'removed'
                  ? 'bg-rose-50/90 dark:bg-rose-950/35 text-rose-950 dark:text-rose-100'
                  : row.kind === 'modified'
                    ? 'bg-amber-50/80 dark:bg-amber-950/30 text-amber-950 dark:text-amber-100'
                    : row.kind === 'added'
                      ? 'bg-slate-50/70 dark:bg-slate-900/35 text-slate-400'
                      : 'text-slate-800 dark:text-slate-200';

              const rightBg =
                row.kind === 'added'
                  ? 'bg-emerald-50/90 dark:bg-emerald-950/35 text-emerald-950 dark:text-emerald-100'
                  : row.kind === 'modified'
                    ? 'bg-emerald-50/75 dark:bg-emerald-950/25 text-emerald-950 dark:text-emerald-100'
                    : row.kind === 'removed'
                      ? 'bg-slate-50/70 dark:bg-slate-900/35 text-slate-400'
                      : 'text-slate-800 dark:text-slate-200';

              return (
                <div
                  key={`${index}-${row.leftLineNumber ?? 'n'}-${row.rightLineNumber ?? 'n'}`}
                  className="grid grid-cols-2 border-b border-slate-100/70 dark:border-slate-900/70"
                >
                  {/* Left Cell */}
                  <div
                    className={`flex items-stretch min-w-0 border-r border-slate-200 dark:border-slate-800 ${leftBg}`}
                  >
                    <span className="w-10 shrink-0 px-2 text-right select-none tabular-nums text-[11px] text-slate-400 dark:text-slate-500 border-r border-slate-200/70 dark:border-slate-800/70">
                      {row.leftLineNumber ?? ''}
                    </span>
                    <span className="w-4 shrink-0 text-center select-none text-[11px] font-semibold">
                      {row.kind === 'removed' ? '-' : row.kind === 'modified' ? '~' : ''}
                    </span>
                    <pre className="flex-1 m-0 px-2 whitespace-pre overflow-x-auto">
                      {row.leftText || ' '}
                    </pre>
                  </div>

                  {/* Right Cell */}
                  <div className={`flex items-stretch min-w-0 ${rightBg}`}>
                    <span className="w-10 shrink-0 px-2 text-right select-none tabular-nums text-[11px] text-slate-400 dark:text-slate-500 border-r border-slate-200/70 dark:border-slate-800/70">
                      {row.rightLineNumber ?? ''}
                    </span>
                    <span className="w-4 shrink-0 text-center select-none text-[11px] font-semibold">
                      {row.kind === 'added' ? '+' : row.kind === 'modified' ? '~' : ''}
                    </span>
                    <pre className="flex-1 m-0 px-2 whitespace-pre overflow-x-auto">
                      {row.rightText || ' '}
                    </pre>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

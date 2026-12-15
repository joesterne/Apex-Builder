import { AnimatePresence, motion } from 'motion/react';

export type BadgeTone = 'error' | 'warning' | 'neutral' | 'success';

interface DiagnosticsTabBadgeProps {
  count: number;
  label?: string;
  tone: BadgeTone;
  pulse?: boolean;
  showZero?: boolean;
}

export function DiagnosticsTabBadge({
  count,
  label,
  tone,
  pulse = false,
  showZero = false,
}: DiagnosticsTabBadgeProps) {
  const isVisible = showZero || count > 0;

  const toneClasses: Record<BadgeTone, string> = {
    error:
      'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/35 dark:border-rose-400/35',
    warning:
      'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35 dark:border-amber-400/35',
    success:
      'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 dark:border-emerald-400/30',
    neutral:
      'bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300/70 dark:border-slate-700',
  };

  const pulseClass =
    pulse && tone === 'error'
      ? 'diag-badge-pulse-error'
      : pulse && tone === 'warning'
        ? 'diag-badge-pulse-warning'
        : '';

  const dotColor =
    tone === 'error'
      ? 'bg-rose-500 dark:bg-rose-400'
      : tone === 'warning'
        ? 'bg-amber-500 dark:bg-amber-400'
        : 'bg-emerald-500';

  return (
    <AnimatePresence initial={false} mode="popLayout">
      {isVisible && (
        <motion.span
          key={`badge-${tone}-${pulse ? 'pulse' : 'idle'}`}
          initial={{ opacity: 0, scale: 0.65, y: 2 }}
          animate={{ opacity: 1, scale: [0.78, 1.14, 1], y: 0 }}
          exit={{ opacity: 0, scale: 0.65, y: -2 }}
          transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
          data-badge-tone={tone}
          data-governor-pulse={pulse ? 'true' : 'false'}
          className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] leading-none font-mono font-semibold tabular-nums rounded-md border ${toneClasses[tone]} ${pulseClass}`}
        >
          {pulse && (
            <span className="relative flex h-1.5 w-1.5 shrink-0" aria-hidden="true">
              <span
                className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${dotColor}`}
              />
              <span className={`relative inline-flex rounded-full h-1.5 w-1.5 ${dotColor}`} />
            </span>
          )}
          <span>{label ?? count}</span>
        </motion.span>
      )}
    </AnimatePresence>
  );
}

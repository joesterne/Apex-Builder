import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { AlertCircle, AlertTriangle } from 'lucide-react';

export type ProblemBadgeSeverity = 'error' | 'warning';

interface StatusBarProblemBadgeProps {
  severity: ProblemBadgeSeverity;
  count: number;
  compactLabel?: string;
  fullLabel?: string;
  compact?: boolean;
}

export function StatusBarProblemBadge({
  severity,
  count,
  compactLabel,
  fullLabel,
  compact = false,
}: StatusBarProblemBadgeProps) {
  const prevCountRef = useRef(count);
  const [surgeTick, setSurgeTick] = useState(0);
  const [isSurging, setIsSurging] = useState(false);

  useEffect(() => {
    if (count > prevCountRef.current) {
      prevCountRef.current = count;
      setSurgeTick((t) => t + 1);
      setIsSurging(true);
      const timer = window.setTimeout(() => setIsSurging(false), 1200);
      return () => window.clearTimeout(timer);
    }
    prevCountRef.current = count;
    return undefined;
  }, [count]);

  const Icon = severity === 'error' ? AlertCircle : AlertTriangle;

  const activeStyles =
    severity === 'error'
      ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/35 dark:border-rose-400/35'
      : 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/35 dark:border-amber-400/35';

  const idleStyles =
    'bg-slate-200/70 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 border-slate-300/70 dark:border-slate-700/80';

  const glowClass =
    isSurging && count > 0
      ? severity === 'error'
        ? 'status-badge-glow-error'
        : 'status-badge-glow-warning'
      : '';

  const text = fullLabel ?? `${count} ${severity === 'error' ? (count === 1 ? 'Error' : 'Errors') : count === 1 ? 'Warning' : 'Warnings'}`;
  const shortText = compactLabel ?? `${count}${severity === 'error' ? 'E' : 'W'}`;

  return (
    <motion.span
      key={`${severity}-surge-${surgeTick}`}
      initial={surgeTick > 0 ? { scale: 1 } : false}
      animate={{
        scale: isSurging ? [1, 1.24, 0.96, 1.06, 1] : 1,
      }}
      transition={{ duration: 0.56, ease: [0.22, 1, 0.36, 1] }}
      data-diagnostic-severity={severity}
      data-diagnostic-count={count}
      data-diagnostic-surge={isSurging ? 'true' : 'false'}
      className={`inline-flex items-center gap-1 rounded-md border font-mono tabular-nums transition-[box-shadow,background-color,border-color,color] duration-500 ${
        compact ? 'px-1.5 py-0.5 text-[10px] leading-none font-semibold' : 'px-2 py-0.5 text-[11px] font-semibold'
      } ${count > 0 ? activeStyles : idleStyles} ${glowClass}`}
    >
      <Icon className={compact ? 'w-2.5 h-2.5 shrink-0' : 'w-3 h-3 shrink-0'} aria-hidden="true" />
      <span className="hidden sm:inline">{compact ? shortText : text}</span>
      <span className="sm:hidden">{shortText}</span>
    </motion.span>
  );
}

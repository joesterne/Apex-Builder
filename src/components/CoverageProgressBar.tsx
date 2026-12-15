import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { getCoverageVisualState } from '../lib/testRunnerProgress';

interface CoverageProgressBarProps {
  percent: number;
  label: string;
  threshold?: number;
  showThresholdMarker?: boolean;
  heightClass?: string;
  runSeq?: number;
  isRunning?: boolean;
}

export function CoverageProgressBar({
  percent,
  label,
  threshold = 75,
  showThresholdMarker = true,
  heightClass = 'h-2',
  runSeq,
  isRunning = false,
}: CoverageProgressBarProps) {
  const visual = getCoverageVisualState(percent, threshold);
  const [isBursting, setIsBursting] = useState(false);
  const prevRunSeqRef = useRef<number | undefined>(runSeq);

  useEffect(() => {
    if (runSeq !== undefined && prevRunSeqRef.current !== undefined && runSeq !== prevRunSeqRef.current) {
      setIsBursting(true);
      const timer = window.setTimeout(() => setIsBursting(false), 1150);
      prevRunSeqRef.current = runSeq;
      return () => window.clearTimeout(timer);
    }
    prevRunSeqRef.current = runSeq;
    return undefined;
  }, [runSeq]);

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={visual.clampedPercent}
      data-coverage-tier={visual.tier}
      data-coverage-percent={visual.clampedPercent}
      data-coverage-burst={isBursting ? 'true' : 'false'}
      className={`relative ${heightClass} w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden transition-shadow duration-500 ${
        isBursting ? visual.burstRingClass : ''
      }`}
    >
      <motion.div
        className={`relative h-full rounded-full overflow-hidden transition-colors duration-500 ${visual.barFillClass} ${visual.pulseClass}`}
        initial={{ width: '0%' }}
        animate={{ width: `${visual.clampedPercent}%` }}
        transition={{
          width: { duration: 0.65, ease: [0.22, 1, 0.36, 1] },
        }}
      >
        {visual.clampedPercent > 0 && (
          <motion.div
            aria-hidden="true"
            className={`absolute inset-y-0 w-1/2 bg-gradient-to-r ${visual.sweepGradientClass}`}
            initial={{ x: '-110%', opacity: 0.4 }}
            animate={{
              x: ['-110%', '220%'],
              opacity: isRunning || isBursting ? [0.45, 0.95, 0.45] : [0.22, 0.72, 0.22],
            }}
            transition={{
              duration: isRunning || isBursting ? 0.95 : visual.pulseDurationSec,
              repeat: Infinity,
              ease: 'easeInOut',
            }}
          />
        )}

        {visual.clampedPercent > 0 && visual.clampedPercent < 100 && (
          <span
            aria-hidden="true"
            className="absolute right-0 top-0 bottom-0 w-1 bg-white/55 dark:bg-white/65 rounded-full"
          />
        )}
      </motion.div>

      {showThresholdMarker && (
        <div
          title={`Salesforce ${threshold}% minimum deployment coverage`}
          style={{ left: `${threshold}%` }}
          className="absolute top-0 bottom-0 w-0.5 bg-slate-900/40 dark:bg-white/50 pointer-events-none"
        />
      )}
    </div>
  );
}

interface CoveragePulseIndicatorProps {
  percent: number;
  threshold?: number;
  showLabel?: boolean;
}

export function CoveragePulseIndicator({
  percent,
  threshold = 75,
  showLabel = true,
}: CoveragePulseIndicatorProps) {
  const visual = getCoverageVisualState(percent, threshold);

  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
        <span
          className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-70 ${visual.dotPingClass}`}
        />
        <span className={`relative inline-flex rounded-full h-2 w-2 ${visual.dotColorClass}`} />
      </span>
      {showLabel && (
        <span className={`text-[11px] font-medium ${visual.textColorClass}`}>
          {visual.statusLabel}
        </span>
      )}
    </span>
  );
}

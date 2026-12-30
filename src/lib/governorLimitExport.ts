import {
  formatGovernorHeadroom,
  type CumulativeGovernorChartSummary,
  type CumulativeGovernorStepPoint,
  type GovernorTotalComparisonPoint,
} from './governorLimitChart';

export type GovernorChartExportViewMode = 'cumulative' | 'comparison';

export interface PeakGovernorMetrics {
  soqlQueries: number;
  soqlLimit: number;
  dmlStatements: number;
  dmlLimit: number;
  dmlRows: number;
  dmlRowsLimit: number;
  cpuTimeMs: number;
  cpuLimitMs: number;
  heapKb: number;
  heapLimitKb: number;
}

export interface GovernorLimitExportPayload {
  schemaVersion: '1.0';
  exportedAt: string;
  viewMode: GovernorChartExportViewMode;
  activeFile?: string;
  limits: {
    soqlQueries: number;
    dmlStatements: number;
    dmlRows: number;
    cpuTimeMs: number;
    heapKb: number;
  };
  cumulativeSummary: {
    totalSteps: number;
    cumulativeSoql: number;
    soqlLimit: number;
    soqlPercent: number;
    soqlStatus: 'Breached' | 'Warning' | 'Nominal';
    soqlDelta: string;
    cumulativeDml: number;
    dmlLimit: number;
    dmlPercent: number;
    dmlStatus: 'Breached' | 'Warning' | 'Nominal';
    dmlDelta: string;
    peakSingleTestSoql: number;
    peakSingleTestDml: number;
    hasAnyBreach: boolean;
  };
  peakSingleTestMetrics: PeakGovernorMetrics | null;
  totalsComparison: GovernorTotalComparisonPoint[];
  cumulativeSteps: CumulativeGovernorStepPoint[];
}

export function buildGovernorExportFilename(
  viewMode: GovernorChartExportViewMode,
  extension: 'png' | 'json',
  date: Date = new Date()
): string {
  const isoDate = date.toISOString().slice(0, 10);
  return `apexforge-governor-limits-${viewMode}-${isoDate}.${extension}`;
}

export function buildGovernorLimitExportPayload(params: {
  summary: CumulativeGovernorChartSummary;
  viewMode: GovernorChartExportViewMode;
  peakGovernor?: PeakGovernorMetrics;
  activeFileName?: string;
  exportedAt?: string;
}): GovernorLimitExportPayload {
  const { summary, viewMode, peakGovernor, activeFileName, exportedAt } = params;
  const soqlHeadroom = formatGovernorHeadroom(summary.cumulativeSoql, summary.soqlLimit);
  const dmlHeadroom = formatGovernorHeadroom(summary.cumulativeDml, summary.dmlLimit);

  return {
    schemaVersion: '1.0',
    exportedAt: exportedAt ?? new Date().toISOString(),
    viewMode,
    ...(activeFileName ? { activeFile: activeFileName } : {}),
    limits: {
      soqlQueries: summary.soqlLimit,
      dmlStatements: summary.dmlLimit,
      dmlRows: peakGovernor?.dmlRowsLimit ?? 10000,
      cpuTimeMs: peakGovernor?.cpuLimitMs ?? 10000,
      heapKb: peakGovernor?.heapLimitKb ?? 6000,
    },
    cumulativeSummary: {
      totalSteps: summary.steps.length,
      cumulativeSoql: summary.cumulativeSoql,
      soqlLimit: summary.soqlLimit,
      soqlPercent: summary.soqlPercent,
      soqlStatus: soqlHeadroom.statusLabel,
      soqlDelta: soqlHeadroom.deltaText,
      cumulativeDml: summary.cumulativeDml,
      dmlLimit: summary.dmlLimit,
      dmlPercent: summary.dmlPercent,
      dmlStatus: dmlHeadroom.statusLabel,
      dmlDelta: dmlHeadroom.deltaText,
      peakSingleTestSoql: summary.peakSoql,
      peakSingleTestDml: summary.peakDml,
      hasAnyBreach: summary.hasAnyBreach,
    },
    peakSingleTestMetrics: peakGovernor ? { ...peakGovernor } : null,
    totalsComparison: summary.totalsComparison.map((item) => ({ ...item })),
    cumulativeSteps: summary.steps.map((step) => ({ ...step })),
  };
}

export function formatGovernorExportJson(payload: GovernorLimitExportPayload): string {
  return JSON.stringify(payload, null, 2);
}

const INLINED_STYLE_PROPERTIES = [
  'fill',
  'fill-opacity',
  'stroke',
  'stroke-width',
  'stroke-dasharray',
  'stroke-opacity',
  'opacity',
  'font-family',
  'font-size',
  'font-weight',
  'text-anchor',
  'dominant-baseline',
] as const;

export function cloneSvgWithComputedStyles(svgElement: SVGSVGElement, width: number, height: number): string {
  const cloned = svgElement.cloneNode(true) as SVGSVGElement;
  cloned.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  cloned.setAttribute('width', String(Math.max(1, Math.round(width))));
  cloned.setAttribute('height', String(Math.max(1, Math.round(height))));
  if (!cloned.getAttribute('viewBox')) {
    cloned.setAttribute('viewBox', `0 0 ${Math.max(1, Math.round(width))} ${Math.max(1, Math.round(height))}`);
  }

  const origNodes = [svgElement, ...Array.from(svgElement.querySelectorAll('*'))];
  const cloneNodes = [cloned, ...Array.from(cloned.querySelectorAll('*'))];

  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    for (let i = 0; i < origNodes.length; i += 1) {
      const origEl = origNodes[i];
      const cloneEl = cloneNodes[i];
      if (!origEl || !cloneEl) continue;

      const computed = window.getComputedStyle(origEl);
      const stylePairs: string[] = [];
      for (const prop of INLINED_STYLE_PROPERTIES) {
        const val = computed.getPropertyValue(prop);
        if (val) {
          stylePairs.push(`${prop}:${val}`);
        }
      }
      if (stylePairs.length > 0) {
        const existingStyle = cloneEl.getAttribute('style');
        cloneEl.setAttribute('style', existingStyle ? `${existingStyle};${stylePairs.join(';')}` : stylePairs.join(';'));
      }
    }
  }

  return new XMLSerializer().serializeToString(cloned);
}

export async function renderChartToPngBlob(params: {
  svgElement: SVGSVGElement;
  isDarkTheme: boolean;
  title: string;
  subtitle: string;
}): Promise<Blob> {
  const { svgElement, isDarkTheme, title, subtitle } = params;
  const rect = svgElement.getBoundingClientRect();
  const chartWidth = Math.max(480, Math.round(rect.width || Number(svgElement.getAttribute('width')) || 720));
  const chartHeight = Math.max(180, Math.round(rect.height || Number(svgElement.getAttribute('height')) || 220));

  const headerHeight = 56;
  const paddingX = 20;
  const paddingBottom = 16;
  const canvasWidth = chartWidth + paddingX * 2;
  const canvasHeight = headerHeight + chartHeight + paddingBottom;
  const scale = 2;

  const svgMarkup = cloneSvgWithComputedStyles(svgElement, chartWidth, chartHeight);
  const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Failed to rasterize SVG chart for PNG export'));
      image.src = svgUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = canvasWidth * scale;
    canvas.height = canvasHeight * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context is unavailable for PNG export');
    }

    ctx.scale(scale, scale);

    // Background card surface matching active theme
    ctx.fillStyle = isDarkTheme ? '#0f172a' : '#ffffff';
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);

    ctx.strokeStyle = isDarkTheme ? '#1e293b' : '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, canvasWidth - 1, canvasHeight - 1);

    // Title & summary subtitle
    ctx.fillStyle = isDarkTheme ? '#f1f5f9' : '#0f172a';
    ctx.font = '600 13px system-ui, -apple-system, sans-serif';
    ctx.fillText(title, paddingX, 24);

    ctx.fillStyle = isDarkTheme ? '#94a3b8' : '#475569';
    ctx.font = '500 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(subtitle, paddingX, 42);

    ctx.drawImage(img, paddingX, headerHeight, chartWidth, chartHeight);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Browser returned an empty PNG blob'));
        }
      }, 'image/png');
    });

    return pngBlob;
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

export function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

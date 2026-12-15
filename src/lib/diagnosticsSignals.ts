import type {
  ApexDiagnostic,
  ApexTestRunResult,
  BulkificationFinding,
  WorkspaceBulkificationSummary,
} from './apexTypes';

export interface GovernorMeterSnapshot {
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

export interface DiagnosticsTabSignals {
  problemsCount: number;
  problemsErrorCount: number;
  problemsGovernorCount: number;
  problemsHasGovernorWarning: boolean;
  governorBadgeCount: number;
  governorStaticCount: number;
  governorRuntimeCount: number;
  governorHasWarning: boolean;
  governorMaxSeverity: 'error' | 'warning' | 'none';
  bulkificationCount: number;
  bulkificationGovernorCount: number;
  bulkificationHasGovernorWarning: boolean;
  passedTestCount: number;
  failedTestCount: number;
  staticGovernorFindings: Array<{
    id: string;
    fileId: string;
    fileName: string;
    line: number;
    ruleId: string;
    severity: 'error' | 'warning';
    message: string;
  }>;
}

const GOVERNOR_DIAGNOSTIC_PATTERN =
  /\b(?:APEX-GOV-\d+|BULK-(?:SOQL|DML|ASYNC)-\d+|governor|LimitException|SOQL.*loop|DML.*loop|100 SOQL|150 DML|10,?000)\b/i;

export function isGovernorLimitDiagnostic(diag: ApexDiagnostic): boolean {
  return (
    diag.ruleId.toUpperCase().startsWith('APEX-GOV') ||
    GOVERNOR_DIAGNOSTIC_PATTERN.test(`${diag.ruleId} ${diag.message}`)
  );
}

export function isGovernorBulkificationFinding(finding: BulkificationFinding): boolean {
  return (
    finding.category === 'dml-in-loop' ||
    finding.category === 'soql-in-loop' ||
    finding.category === 'async-or-callout-in-loop'
  );
}

export function countRuntimeGovernorWarnings(peak: GovernorMeterSnapshot): number {
  const ratios = [
    peak.soqlLimit > 0 ? peak.soqlQueries / peak.soqlLimit : 0,
    peak.dmlLimit > 0 ? peak.dmlStatements / peak.dmlLimit : 0,
    peak.dmlRowsLimit > 0 ? peak.dmlRows / peak.dmlRowsLimit : 0,
    peak.cpuLimitMs > 0 ? peak.cpuTimeMs / peak.cpuLimitMs : 0,
    peak.heapLimitKb > 0 ? peak.heapKb / peak.heapLimitKb : 0,
  ];
  return ratios.filter((r) => r >= 0.7).length;
}

export function summarizeDiagnosticsTabSignals(params: {
  activeFileId: string;
  activeFileName: string;
  diagnostics: ApexDiagnostic[];
  workspaceBulkification: WorkspaceBulkificationSummary;
  peakGovernor: GovernorMeterSnapshot;
  latestTestResults: ApexTestRunResult[];
}): DiagnosticsTabSignals {
  const {
    activeFileId,
    activeFileName,
    diagnostics,
    workspaceBulkification,
    peakGovernor,
    latestTestResults,
  } = params;

  const problemsCount = diagnostics.length;
  const problemsErrorCount = diagnostics.filter((d) => d.severity === 'error').length;
  const activeGovernorDiags = diagnostics.filter(isGovernorLimitDiagnostic);
  const problemsGovernorCount = activeGovernorDiags.length;
  const problemsHasGovernorWarning = problemsGovernorCount > 0;

  // Deduplicate active-file governor diagnostics with workspace bulkification loop findings
  // by (fileId, line) so a single SOQL/DML-in-loop isn't double-counted.
  const seenLocations = new Set<string>();
  const staticGovernorFindings: DiagnosticsTabSignals['staticGovernorFindings'] = [];

  for (const diag of activeGovernorDiags) {
    const locKey = `${diag.fileId}:${diag.line}`;
    if (!seenLocations.has(locKey)) {
      seenLocations.add(locKey);
      staticGovernorFindings.push({
        id: diag.id,
        fileId: diag.fileId,
        fileName: activeFileName,
        line: diag.line,
        ruleId: diag.ruleId,
        severity: diag.severity === 'error' ? 'error' : 'warning',
        message: diag.message,
      });
    }
  }

  for (const finding of workspaceBulkification.findings) {
    if (!isGovernorBulkificationFinding(finding)) continue;
    const locKey = `${finding.fileId}:${finding.line}`;
    if (!seenLocations.has(locKey)) {
      seenLocations.add(locKey);
      staticGovernorFindings.push({
        id: finding.id,
        fileId: finding.fileId,
        fileName: finding.fileName,
        line: finding.line,
        ruleId: finding.ruleId,
        severity: finding.severity,
        message: finding.message,
      });
    }
  }

  // Ensure active file comes first in the Governor Limits callout list
  staticGovernorFindings.sort((a, b) => {
    if (a.fileId === activeFileId && b.fileId !== activeFileId) return -1;
    if (a.fileId !== activeFileId && b.fileId === activeFileId) return 1;
    return a.line - b.line;
  });

  const governorStaticCount = staticGovernorFindings.length;
  const governorRuntimeCount = countRuntimeGovernorWarnings(peakGovernor);
  const governorBadgeCount = governorStaticCount + governorRuntimeCount;
  const governorHasWarning = governorBadgeCount > 0;

  const hasErrorStatic = staticGovernorFindings.some((f) => f.severity === 'error');
  const hasRuntimeBreach =
    peakGovernor.soqlQueries > peakGovernor.soqlLimit ||
    peakGovernor.dmlStatements > peakGovernor.dmlLimit ||
    peakGovernor.dmlRows > peakGovernor.dmlRowsLimit ||
    peakGovernor.cpuTimeMs > peakGovernor.cpuLimitMs ||
    peakGovernor.heapKb > peakGovernor.heapLimitKb;

  const governorMaxSeverity: DiagnosticsTabSignals['governorMaxSeverity'] =
    hasErrorStatic || hasRuntimeBreach
      ? 'error'
      : governorHasWarning
        ? 'warning'
        : 'none';

  const bulkificationCount = workspaceBulkification.totalFindings;
  const bulkificationGovernorCount =
    workspaceBulkification.dmlInLoopCount +
    workspaceBulkification.soqlInLoopCount +
    workspaceBulkification.asyncInLoopCount;
  const bulkificationHasGovernorWarning = bulkificationGovernorCount > 0;

  const passedTestCount = latestTestResults.reduce((acc, r) => acc + r.passed, 0);
  const failedTestCount = latestTestResults.reduce((acc, r) => acc + r.failed, 0);

  return {
    problemsCount,
    problemsErrorCount,
    problemsGovernorCount,
    problemsHasGovernorWarning,
    governorBadgeCount,
    governorStaticCount,
    governorRuntimeCount,
    governorHasWarning,
    governorMaxSeverity,
    bulkificationCount,
    bulkificationGovernorCount,
    bulkificationHasGovernorWarning,
    passedTestCount,
    failedTestCount,
    staticGovernorFindings,
  };
}

export interface StatusBarProblemCounts {
  activeErrors: number;
  activeWarnings: number;
  activeInfos: number;
  activeTotal: number;
  workspaceErrors: number;
  workspaceWarnings: number;
  workspaceInfos: number;
  workspaceTotal: number;
}

export function summarizeStatusBarProblemCounts(
  diagnosticsByFile: Record<string, ApexDiagnostic[]>,
  activeFileId: string
): StatusBarProblemCounts {
  let activeErrors = 0;
  let activeWarnings = 0;
  let activeInfos = 0;
  let workspaceErrors = 0;
  let workspaceWarnings = 0;
  let workspaceInfos = 0;

  for (const [fileId, fileDiagnostics] of Object.entries(diagnosticsByFile)) {
    for (const diag of fileDiagnostics) {
      if (diag.severity === 'error') {
        workspaceErrors += 1;
        if (fileId === activeFileId) activeErrors += 1;
      } else if (diag.severity === 'warning') {
        workspaceWarnings += 1;
        if (fileId === activeFileId) activeWarnings += 1;
      } else {
        workspaceInfos += 1;
        if (fileId === activeFileId) activeInfos += 1;
      }
    }
  }

  return {
    activeErrors,
    activeWarnings,
    activeInfos,
    activeTotal: activeErrors + activeWarnings + activeInfos,
    workspaceErrors,
    workspaceWarnings,
    workspaceInfos,
    workspaceTotal: workspaceErrors + workspaceWarnings + workspaceInfos,
  };
}


import { analyzeApexFile, extractApexSymbols } from './apexAnalyzer';
import { parseApexAst, walkApexAst } from './apexAst';
import type {
  ApexDiagnostic,
  ApexFile,
  ApexTestRunResult,
} from './apexTypes';

export interface WorkspaceFileMetricRow {
  fileId: string;
  fileName: string;
  sfdxPath: string;
  kind: ApexFile['kind'];
  apiVersion: string;
  totalLines: number;
  codeLines: number;
  methodCount: number;
  maxCyclomaticComplexity: number;
  soqlCount: number;
  dmlCount: number;
  errorCount: number;
  warningCount: number;
  infoCount: number;
  totalDiagnostics: number;
  linkedTestClass: string;
  testsPassed: number | null;
  testsFailed: number | null;
  coveragePercent: number | null;
  coveredLinesCount: number | null;
  executableLinesCount: number | null;
  peakSoqlUsed: number | null;
  peakDmlUsed: number | null;
  testDurationMs: number | null;
}

export interface WorkspaceReportSummary {
  totalFiles: number;
  sourceFilesCount: number;
  testFilesCount: number;
  totalLines: number;
  totalCodeLines: number;
  totalMethods: number;
  maxComplexity: number;
  totalErrors: number;
  totalWarnings: number;
  totalDiagnostics: number;
  totalTestsPassed: number;
  totalTestsFailed: number;
  weightedCoveragePercent: number;
  averageSuiteCoveragePercent: number;
  totalCoveredLines: number;
  totalExecutableLines: number;
}

function getSfdxRelativePath(file: ApexFile): string {
  const folder = file.kind === 'trigger' ? 'triggers' : 'classes';
  return `force-app/main/default/${folder}/${file.name}`;
}

function countNonCommentCodeLines(code: string): number {
  const lines = code.split(/\r?\n/);
  let count = 0;
  let inBlock = false;
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (inBlock) {
      if (trimmed.includes('*/')) inBlock = false;
      continue;
    }
    if (trimmed.startsWith('/*')) {
      if (!trimmed.includes('*/')) inBlock = true;
      continue;
    }
    if (trimmed.startsWith('//')) continue;
    count++;
  }
  return count;
}

function findMatchedTestRun(
  file: ApexFile,
  testResults: ApexTestRunResult[]
): ApexTestRunResult | undefined {
  if (file.kind === 'test') {
    return testResults.find((r) => r.testFileId === file.id);
  }
  const baseName = file.name.replace(/\.(cls|trigger)$/i, '').toLowerCase();
  return (
    testResults.find((r) => r.targetFileId === file.id) ||
    testResults.find((r) => {
      if (!r.targetFileName) return false;
      return r.targetFileName.replace(/\.(cls|trigger)$/i, '').toLowerCase() === baseName;
    }) ||
    testResults.find(
      (r) => r.testClassName.replace(/Test$/i, '').toLowerCase() === baseName
    )
  );
}

export function computeWorkspaceFileMetrics(
  files: ApexFile[],
  diagnosticsByFile: Record<string, ApexDiagnostic[]>,
  testResults: ApexTestRunResult[]
): WorkspaceFileMetricRow[] {
  return files.map((file) => {
    const lines = file.code.split(/\r?\n/);
    const codeLines = countNonCommentCodeLines(file.code);
    const symbols = extractApexSymbols(file);
    const methodCount = symbols.filter((s) => s.kind === 'method').length;

    const ast = parseApexAst(file);
    let maxComplexity = 1;
    let soqlCount = 0;
    let dmlCount = 0;

    walkApexAst(ast, (node) => {
      if (node.type === 'MethodDeclaration') {
        const cc = Number(node.properties.cyclomaticComplexity ?? 1);
        if (Number.isFinite(cc) && cc > maxComplexity) {
          maxComplexity = cc;
        }
      } else if (node.type === 'SoqlExpression') {
        soqlCount++;
      } else if (node.type === 'DmlStatement') {
        dmlCount++;
      }
    });

    const diags = diagnosticsByFile[file.id] ?? analyzeApexFile(file);
    const errorCount = diags.filter((d) => d.severity === 'error').length;
    const warningCount = diags.filter((d) => d.severity === 'warning').length;
    const infoCount = diags.filter((d) => d.severity === 'info').length;

    const testRun = findMatchedTestRun(file, testResults);
    const peakSoqlUsed = testRun
      ? testRun.methods.reduce((max, m) => Math.max(max, m.governor.soqlQueries), 0)
      : null;
    const peakDmlUsed = testRun
      ? testRun.methods.reduce((max, m) => Math.max(max, m.governor.dmlStatements), 0)
      : null;

    return {
      fileId: file.id,
      fileName: file.name,
      sfdxPath: getSfdxRelativePath(file),
      kind: file.kind,
      apiVersion: file.apiVersion,
      totalLines: lines.length,
      codeLines,
      methodCount,
      maxCyclomaticComplexity: methodCount > 0 ? maxComplexity : 0,
      soqlCount,
      dmlCount,
      errorCount,
      warningCount,
      infoCount,
      totalDiagnostics: diags.length,
      linkedTestClass: testRun ? testRun.testClassName : '',
      testsPassed: testRun ? testRun.passed : null,
      testsFailed: testRun ? testRun.failed : null,
      coveragePercent: testRun ? testRun.coveragePercent : null,
      coveredLinesCount: testRun ? testRun.coveredLines.length : null,
      executableLinesCount: testRun ? testRun.executableLines.length : null,
      peakSoqlUsed,
      peakDmlUsed,
      testDurationMs: testRun ? testRun.durationMs : null,
    };
  });
}

export function computeWorkspaceReportSummary(
  rows: WorkspaceFileMetricRow[],
  testResults: ApexTestRunResult[]
): WorkspaceReportSummary {
  const sourceRows = rows.filter((r) => r.kind !== 'test');
  const testRows = rows.filter((r) => r.kind === 'test');

  const totalCoveredLines = sourceRows.reduce(
    (sum, r) => sum + (r.coveredLinesCount ?? 0),
    0
  );
  const totalExecutableLines = sourceRows.reduce(
    (sum, r) => sum + (r.executableLinesCount ?? 0),
    0
  );

  const weightedCoveragePercent =
    totalExecutableLines > 0
      ? Math.round((totalCoveredLines / totalExecutableLines) * 100)
      : testResults.length > 0
        ? Math.round(
            testResults.reduce((sum, r) => sum + r.coveragePercent, 0) /
              testResults.length
          )
        : 0;

  const averageSuiteCoveragePercent =
    testResults.length > 0
      ? Math.round(
          testResults.reduce((sum, r) => sum + r.coveragePercent, 0) /
            testResults.length
        )
      : 0;

  return {
    totalFiles: rows.length,
    sourceFilesCount: sourceRows.length,
    testFilesCount: testRows.length,
    totalLines: rows.reduce((sum, r) => sum + r.totalLines, 0),
    totalCodeLines: rows.reduce((sum, r) => sum + r.codeLines, 0),
    totalMethods: rows.reduce((sum, r) => sum + r.methodCount, 0),
    maxComplexity: rows.reduce(
      (max, r) => Math.max(max, r.maxCyclomaticComplexity),
      0
    ),
    totalErrors: rows.reduce((sum, r) => sum + r.errorCount, 0),
    totalWarnings: rows.reduce((sum, r) => sum + r.warningCount, 0),
    totalDiagnostics: rows.reduce((sum, r) => sum + r.totalDiagnostics, 0),
    totalTestsPassed: testResults.reduce((sum, r) => sum + r.passed, 0),
    totalTestsFailed: testResults.reduce((sum, r) => sum + r.failed, 0),
    weightedCoveragePercent,
    averageSuiteCoveragePercent,
    totalCoveredLines,
    totalExecutableLines,
  };
}

export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  let text = String(value);
  // Neutralize spreadsheet formula triggers on non-numeric strings
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function toCsvLine(cells: Array<string | number | boolean | null | undefined>): string {
  return cells.map(escapeCsvCell).join(',');
}

export function buildWorkspaceMetricsCsv(
  files: ApexFile[],
  diagnosticsByFile: Record<string, ApexDiagnostic[]>,
  testResults: ApexTestRunResult[]
): string {
  const rows = computeWorkspaceFileMetrics(files, diagnosticsByFile, testResults);
  const summary = computeWorkspaceReportSummary(rows, testResults);

  const header = [
    'File Name',
    'SFDX Path',
    'Kind',
    'API Version',
    'Total Lines',
    'Code Lines',
    'Methods',
    'Max Complexity',
    'SOQL Queries',
    'DML Statements',
    'Errors',
    'Warnings',
    'Info',
    'Total Diagnostics',
    'Test Class',
    'Tests Passed',
    'Tests Failed',
    'Coverage (%)',
    'Covered Lines',
    'Executable Lines',
    'Peak SOQL Used',
    'Peak DML Used',
    'Test Duration (ms)',
  ];

  const dataLines = rows.map((r) =>
    toCsvLine([
      r.fileName,
      r.sfdxPath,
      r.kind,
      r.apiVersion,
      r.totalLines,
      r.codeLines,
      r.methodCount,
      r.maxCyclomaticComplexity,
      r.soqlCount,
      r.dmlCount,
      r.errorCount,
      r.warningCount,
      r.infoCount,
      r.totalDiagnostics,
      r.linkedTestClass || 'N/A',
      r.testsPassed,
      r.testsFailed,
      r.coveragePercent,
      r.coveredLinesCount,
      r.executableLinesCount,
      r.peakSoqlUsed,
      r.peakDmlUsed,
      r.testDurationMs,
    ])
  );

  const summaryLine = toCsvLine([
    'WORKSPACE SUMMARY',
    `${summary.totalFiles} files (${summary.sourceFilesCount} source, ${summary.testFilesCount} test)`,
    'all',
    '',
    summary.totalLines,
    summary.totalCodeLines,
    summary.totalMethods,
    summary.maxComplexity,
    rows.reduce((acc, r) => acc + r.soqlCount, 0),
    rows.reduce((acc, r) => acc + r.dmlCount, 0),
    summary.totalErrors,
    summary.totalWarnings,
    rows.reduce((acc, r) => acc + r.infoCount, 0),
    summary.totalDiagnostics,
    `${testResults.length} suite(s)`,
    summary.totalTestsPassed,
    summary.totalTestsFailed,
    summary.weightedCoveragePercent,
    summary.totalCoveredLines,
    summary.totalExecutableLines,
    testResults.reduce(
      (max, r) =>
        Math.max(
          max,
          r.methods.reduce((mMax, m) => Math.max(mMax, m.governor.soqlQueries), 0)
        ),
      0
    ),
    testResults.reduce(
      (max, r) =>
        Math.max(
          max,
          r.methods.reduce((mMax, m) => Math.max(mMax, m.governor.dmlStatements), 0)
        ),
      0
    ),
    testResults.reduce((acc, r) => acc + r.durationMs, 0),
  ]);

  return [toCsvLine(header), ...dataLines, summaryLine].join('\r\n');
}

export function buildTestCoverageSummaryCsv(testResults: ApexTestRunResult[]): string {
  const header = [
    'Test Class',
    'Target Source File',
    'Method Name',
    'Status',
    'Assertions Passed',
    'Assertions Failed',
    'Class Coverage (%)',
    'Covered Lines',
    'Executable Lines',
    'SOQL Used',
    'DML Used',
    'CPU Time (ms)',
    'Heap (KB)',
    'Failure Message',
    'Ran At',
  ];

  const lines: string[] = [toCsvLine(header)];

  for (const run of testResults) {
    if (run.methods.length === 0) {
      lines.push(
        toCsvLine([
          run.testClassName,
          run.targetFileName || 'N/A',
          '(no test methods)',
          'skip',
          0,
          0,
          run.coveragePercent,
          run.coveredLines.length,
          run.executableLines.length,
          0,
          0,
          run.durationMs,
          0,
          '',
          run.ranAt,
        ])
      );
      continue;
    }

    for (const method of run.methods) {
      lines.push(
        toCsvLine([
          run.testClassName,
          run.targetFileName || 'N/A',
          method.name,
          method.status,
          method.assertionsPassed,
          method.assertionsFailed,
          run.coveragePercent,
          run.coveredLines.length,
          run.executableLines.length,
          method.governor.soqlQueries,
          method.governor.dmlStatements,
          method.governor.cpuTimeMs,
          method.governor.heapKb,
          method.message || '',
          run.ranAt,
        ])
      );
    }
  }

  return lines.join('\r\n');
}

export function triggerCsvDownload(filename: string, csvContent: string): void {
  const bom = '\uFEFF';
  const blob = new Blob([bom + csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

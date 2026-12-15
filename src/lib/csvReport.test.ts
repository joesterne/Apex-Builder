import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeApexFile } from './apexAnalyzer';
import { SEED_APEX_FILES } from './apexSeeds';
import { runApexTestSuite } from './apexTestEngine';
import type { ApexDiagnostic } from './apexTypes';
import {
  buildTestCoverageSummaryCsv,
  buildWorkspaceMetricsCsv,
  computeWorkspaceFileMetrics,
  computeWorkspaceReportSummary,
  escapeCsvCell,
} from './csvReport';

test('escapeCsvCell handles commas, quotes, newlines, and spreadsheet formula prefixes', () => {
  assert.equal(escapeCsvCell('OpportunityDiscountHandler.cls'), 'OpportunityDiscountHandler.cls');
  assert.equal(escapeCsvCell('a,b'), '"a,b"');
  assert.equal(escapeCsvCell('say "hi"'), '"say ""hi"""');
  assert.equal(escapeCsvCell('=CMD()'), "'=CMD()");
  assert.equal(escapeCsvCell(42), '42');
  assert.equal(escapeCsvCell(null), '');
});

test('computeWorkspaceFileMetrics computes code metrics, diagnostics, and linked test coverage', () => {
  const diagnosticsByFile: Record<string, ApexDiagnostic[]> = {};
  for (const f of SEED_APEX_FILES) {
    diagnosticsByFile[f.id] = analyzeApexFile(f);
  }
  const testResults = SEED_APEX_FILES.filter((f) => f.kind === 'test').map((tf) =>
    runApexTestSuite(tf, SEED_APEX_FILES)
  );

  const rows = computeWorkspaceFileMetrics(SEED_APEX_FILES, diagnosticsByFile, testResults);
  assert.equal(rows.length, SEED_APEX_FILES.length);

  const oppHandler = rows.find((r) => r.fileName === 'OpportunityDiscountHandler.cls');
  assert.ok(oppHandler, 'Expected OpportunityDiscountHandler.cls metric row');
  assert.ok(oppHandler.totalLines >= 30);
  assert.ok(oppHandler.methodCount >= 2);
  assert.ok(oppHandler.soqlCount >= 1);
  assert.ok(oppHandler.errorCount >= 1);
  assert.equal(oppHandler.linkedTestClass, 'OpportunityDiscountHandlerTest');
  assert.equal(oppHandler.testsFailed, 1);

  const summary = computeWorkspaceReportSummary(rows, testResults);
  assert.equal(summary.totalFiles, SEED_APEX_FILES.length);
  assert.ok(summary.totalLines > 0);
  assert.ok(summary.totalTestsPassed >= 4);
  assert.ok(summary.weightedCoveragePercent > 0);
});

test('buildWorkspaceMetricsCsv and buildTestCoverageSummaryCsv produce valid CSV headers and summary rows', () => {
  const diagnosticsByFile: Record<string, ApexDiagnostic[]> = {};
  for (const f of SEED_APEX_FILES) {
    diagnosticsByFile[f.id] = analyzeApexFile(f);
  }
  const testResults = SEED_APEX_FILES.filter((f) => f.kind === 'test').map((tf) =>
    runApexTestSuite(tf, SEED_APEX_FILES)
  );

  const workspaceCsv = buildWorkspaceMetricsCsv(SEED_APEX_FILES, diagnosticsByFile, testResults);
  const workspaceLines = workspaceCsv.split('\r\n');
  assert.equal(workspaceLines.length, SEED_APEX_FILES.length + 2);
  assert.ok(workspaceLines[0].startsWith('File Name,SFDX Path,Kind,API Version,'));
  assert.ok(workspaceLines[workspaceLines.length - 1].startsWith('WORKSPACE SUMMARY,'));

  const coverageCsv = buildTestCoverageSummaryCsv(testResults);
  const coverageLines = coverageCsv.split('\r\n');
  assert.ok(coverageLines[0].startsWith('Test Class,Target Source File,Method Name,Status,'));
  assert.ok(coverageLines.some((line) => line.includes('AccountScoringServiceTest')));
  assert.ok(coverageLines.some((line) => line.includes('OpportunityDiscountHandlerTest')));
});

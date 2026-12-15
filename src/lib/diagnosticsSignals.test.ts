import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeApexFile } from './apexAnalyzer';
import { SEED_APEX_FILES } from './apexSeeds';
import { checkWorkspaceBulkification } from './bulkificationChecker';
import {
  isGovernorLimitDiagnostic,
  summarizeDiagnosticsTabSignals,
  summarizeStatusBarProblemCounts,
  type GovernorMeterSnapshot,
} from './diagnosticsSignals';
import type { ApexDiagnostic } from './apexTypes';

const CLEAN_GOVERNOR: GovernorMeterSnapshot = {
  soqlQueries: 2,
  soqlLimit: 100,
  dmlStatements: 1,
  dmlLimit: 150,
  dmlRows: 5,
  dmlRowsLimit: 10000,
  cpuTimeMs: 40,
  cpuLimitMs: 10000,
  heapKb: 42,
  heapLimitKb: 6000,
};

test('detects governor limit warnings on unbulkified seed file without double counting', () => {
  const oppFile = SEED_APEX_FILES[0];
  const diags = analyzeApexFile(oppFile);
  const bulk = checkWorkspaceBulkification(SEED_APEX_FILES);

  assert.equal(isGovernorLimitDiagnostic(diags[0]), true);

  const signals = summarizeDiagnosticsTabSignals({
    activeFileId: oppFile.id,
    activeFileName: oppFile.name,
    diagnostics: diags,
    workspaceBulkification: bulk,
    peakGovernor: CLEAN_GOVERNOR,
    latestTestResults: [],
  });

  assert.equal(signals.problemsCount, 2);
  assert.equal(signals.problemsGovernorCount, 1);
  assert.equal(signals.problemsHasGovernorWarning, true);
  // 1 active file APEX-GOV-001 deduplicated with line 14 BULK-SOQL-001 + 0 runtime warnings
  assert.equal(signals.governorStaticCount, 1);
  assert.equal(signals.governorBadgeCount, 1);
  assert.equal(signals.governorHasWarning, true);
  assert.equal(signals.governorMaxSeverity, 'error');
  assert.equal(signals.bulkificationCount, 1);
  assert.equal(signals.bulkificationHasGovernorWarning, true);
});

test('keeps active file Problems clean when viewing bulk-safe file while preserving workspace bulk findings', () => {
  const scoringFile = SEED_APEX_FILES.find((f) => f.id === 'account-scoring-service')!;
  const diags = analyzeApexFile(scoringFile);
  const bulk = checkWorkspaceBulkification(SEED_APEX_FILES);

  const signals = summarizeDiagnosticsTabSignals({
    activeFileId: scoringFile.id,
    activeFileName: scoringFile.name,
    diagnostics: diags,
    workspaceBulkification: bulk,
    peakGovernor: { ...CLEAN_GOVERNOR, soqlQueries: 201 },
    latestTestResults: [],
  });

  assert.equal(signals.problemsCount, 0);
  assert.equal(signals.problemsHasGovernorWarning, false);
  assert.equal(signals.governorStaticCount, 1);
  assert.equal(signals.governorRuntimeCount, 1);
  assert.equal(signals.governorBadgeCount, 2);
  assert.equal(signals.governorMaxSeverity, 'error');
});

test('summarizes workspace and active-file error, warning, and info counts for status bar badges', () => {
  const diagnosticsByFile: Record<string, ApexDiagnostic[]> = {};
  for (const file of SEED_APEX_FILES) {
    diagnosticsByFile[file.id] = analyzeApexFile(file);
  }

  const onOpp = summarizeStatusBarProblemCounts(diagnosticsByFile, 'opp-discount-handler');
  assert.equal(onOpp.activeErrors, 1);
  assert.equal(onOpp.activeWarnings, 1);
  assert.equal(onOpp.workspaceErrors, 1);
  assert.equal(onOpp.workspaceWarnings, 1);

  const onScoring = summarizeStatusBarProblemCounts(diagnosticsByFile, 'account-scoring-service');
  assert.equal(onScoring.activeErrors, 0);
  assert.equal(onScoring.activeWarnings, 0);
  assert.equal(onScoring.workspaceErrors, 1);
  assert.equal(onScoring.workspaceWarnings, 1);
});


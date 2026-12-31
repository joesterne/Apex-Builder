import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { FileSpreadsheet, GitBranch, Layers, Moon, PanelLeftClose, PanelLeftOpen, RotateCcw, SearchCode, SlidersHorizontal, Sun } from 'lucide-react';
import { AiAssistantDrawer, type AssistantMode } from './components/AiAssistantDrawer';
import { ApexCodeEditor, type ExternalDiffTarget } from './components/ApexCodeEditor';
import { BottomDiagnosticsPanel, type BottomTab } from './components/BottomDiagnosticsPanel';
import { StatusBarProblemBadge } from './components/StatusBarProblemBadge';
import { TopBar, type AppSection } from './components/TopBar';
import { WorkspaceSidebar } from './components/WorkspaceSidebar';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallControls';

const BulkificationCheckerView = lazy(() =>
  import('./components/BulkificationCheckerView').then((m) => ({
    default: m.BulkificationCheckerView,
  }))
);
const CsvReportModal = lazy(() =>
  import('./components/CsvReportModal').then((m) => ({ default: m.CsvReportModal }))
);
const DocsSearchView = lazy(() =>
  import('./components/DocsSearchView').then((m) => ({ default: m.DocsSearchView }))
);
const LinterRuleBuilderView = lazy(() =>
  import('./components/LinterRuleBuilderView').then((m) => ({
    default: m.LinterRuleBuilderView,
  }))
);
const NewFileModal = lazy(() =>
  import('./components/NewFileModal').then((m) => ({ default: m.NewFileModal }))
);
const OrgMetadataSyncModal = lazy(() =>
  import('./components/OrgMetadataSyncModal').then((m) => ({
    default: m.OrgMetadataSyncModal,
  }))
);
const SalesforceSetupModal = lazy(() =>
  import('./components/SalesforceSetupModal').then((m) => ({
    default: m.SalesforceSetupModal,
  }))
);
const SoqlAnalyzerView = lazy(() =>
  import('./components/SoqlAnalyzerView').then((m) => ({ default: m.SoqlAnalyzerView }))
);
const SoslAnalyzerView = lazy(() =>
  import('./components/SoslAnalyzerView').then((m) => ({ default: m.SoslAnalyzerView }))
);
const TestSuiteView = lazy(() =>
  import('./components/TestSuiteView').then((m) => ({ default: m.TestSuiteView }))
);
const TriggerExecutionOrderView = lazy(() =>
  import('./components/TriggerExecutionOrderView').then((m) => ({
    default: m.TriggerExecutionOrderView,
  }))
);
const VsCodeSetupView = lazy(() =>
  import('./components/VsCodeSetupView').then((m) => ({ default: m.VsCodeSetupView }))
);
import { analyzeApexFile, extractApexSymbols } from './lib/apexAnalyzer';
import { formatApexCode, getSfdxPath } from './lib/apexFormatter';
import { SEED_APEX_FILES } from './lib/apexSeeds';
import { runApexTestSuite } from './lib/apexTestEngine';
import { checkWorkspaceBulkification } from './lib/bulkificationChecker';
import { buildWorkspaceMetricsCsv, triggerCsvDownload } from './lib/csvReport';
import {
  CUSTOM_RULES_STORAGE_KEY,
  DEFAULT_CUSTOM_AST_RULES,
  evaluateCustomAstRulesOnFile,
  loadSavedCustomAstRules,
} from './lib/customLinterRules';
import { summarizeStatusBarProblemCounts } from './lib/diagnosticsSignals';
import { closeTabInList, openTabInList } from './lib/editorDiffAndFixes';
import {
  applyPullToWorkspace,
  applyPushToSyncState,
  applySelectivePullToWorkspace,
  applySelectivePushToSyncState,
  computeWorkspaceSyncSummary,
  createInitialSfdxSyncState,
  loadSavedSfdxSyncState,
  reconcileLiveRemoteFiles,
  SCRATCH_ORG_PROFILES,
  SFDX_SYNC_STORAGE_KEY,
} from './lib/sfdxSync';
import { ALL_NAV_SECTIONS } from './lib/navigationMenu';
import {
  isTrustedOAuthOrigin,
  type SalesforceConnectionStatus,
  type SalesforceDeployResponse,
  type SalesforceEnvironment,
  type SalesforceRemoteFileEntry,
} from './lib/salesforceOAuth';
import { TRIGGER_RECURSION_SAMPLE_FILES } from './lib/triggerOrderAnalyzer';
import { SAMPLE_SOSL_SERVICE_FILE } from './lib/soslAnalyzer';
import type {
  AiGeneratedTestsResponse,
  AiSuggestionResponse,
  ApexDiagnostic,
  ApexFile,
  ApexTestRunResult,
  BulkificationFinding,
  CustomAstRule,
  SfdxSyncState,
  SfdxTrackedChangeItem,
  TestExecutionProgress,
} from './lib/apexTypes';

const STORAGE_FILES_KEY = 'apexforge_files_v1';
const STORAGE_ACTIVE_KEY = 'apexforge_active_file_v1';
const STORAGE_THEME_KEY = 'apexforge_theme_v1';
const STORAGE_TESTS_KEY = 'apexforge_test_results_v1';
const EMPTY_DIAGNOSTICS: ApexDiagnostic[] = [];
const EMPTY_LINES: number[] = [];

function loadInitialFiles(): ApexFile[] {
  try {
    const raw = localStorage.getItem(STORAGE_FILES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ApexFile[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // Fallback to seed files
  }
  return SEED_APEX_FILES;
}

function loadInitialTheme(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem(STORAGE_THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore storage error
  }
  return 'dark';
}

export default function App() {
  const [files, setFiles] = useState<ApexFile[]>(loadInitialFiles);
  const [activeFileId, setActiveFileId] = useState<string>(() => {
    try {
      const savedId = localStorage.getItem(STORAGE_ACTIVE_KEY);
      if (savedId) return savedId;
    } catch {
      // Ignore
    }
    return SEED_APEX_FILES[0].id;
  });

  const [theme, setTheme] = useState<'light' | 'dark'>(loadInitialTheme);
  const [activeSection, setActiveSection] = useState<AppSection>('workbench');
  const [bottomTab, setBottomTab] = useState<BottomTab>('problems');
  const [compactVsCodeMode, setCompactVsCodeMode] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      return params.get('embed') === 'vscode';
    }
    return false;
  });

  const [openTabIds, setOpenTabIds] = useState<string[]>(() => [
    activeFileId || SEED_APEX_FILES[0].id,
  ]);
  const [externalEditorDiff, setExternalEditorDiff] = useState<ExternalDiffTarget | null>(null);
  const [importedRawLog, setImportedRawLog] = useState<{ title: string; rawLog: string } | null>(
    null
  );
  const [activeLine, setActiveLine] = useState<number | null>(null);
  const [isNewFileModalOpen, setIsNewFileModalOpen] = useState(false);
  const [isCsvReportModalOpen, setIsCsvReportModalOpen] = useState(false);
  const [isSyncReviewModalOpen, setIsSyncReviewModalOpen] = useState(false);
  const [customAstRules, setCustomAstRules] = useState<CustomAstRule[]>(loadSavedCustomAstRules);
  const [sfdxSyncState, setSfdxSyncState] = useState<SfdxSyncState>(() =>
    loadSavedSfdxSyncState(SEED_APEX_FILES)
  );
  const [sfdxSyncOperation, setSfdxSyncOperation] = useState<
    'idle' | 'pushing' | 'pulling' | 'checking'
  >('idle');
  const sfdxSyncTimerRef = useRef<number | null>(null);

  // Live Salesforce OAuth state (Sandbox / Production / Custom My Domain)
  const [sfLiveStatus, setSfLiveStatus] = useState<SalesforceConnectionStatus | null>(null);
  const [sfAuthLoading, setSfAuthLoading] = useState(false);
  const [sfAuthError, setSfAuthError] = useState<string | null>(null);
  const [sfSelectedEnv, setSfSelectedEnv] = useState<SalesforceEnvironment>('sandbox');
  const [sfCustomDomain, setSfCustomDomain] = useState('');
  const [isSfSetupModalOpen, setIsSfSetupModalOpen] = useState(false);
  const sfPopupRef = useRef<Window | null>(null);
  const sfPollTimerRef = useRef<number | null>(null);

  // Test execution state
  const runnerTimersRef = useRef<number[]>([]);
  const [executionProgress, setExecutionProgress] = useState<TestExecutionProgress>({
    isRunning: false,
    mode: 'all',
    totalClasses: 0,
    completedClasses: 0,
    currentClassName: null,
    runningTestFileIds: [],
    lastRunSeq: 0,
  });
  const [testResults, setTestResults] = useState<ApexTestRunResult[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_TESTS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as ApexTestRunResult[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore
    }
    return SEED_APEX_FILES.filter((f) => f.kind === 'test').map((tf) =>
      runApexTestSuite(tf, SEED_APEX_FILES)
    );
  });

  // AI Assistant state
  const [aiMode, setAiMode] = useState<AssistantMode>('bulkify');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<AiSuggestionResponse | null>(null);
  const [generatedTests, setGeneratedTests] = useState<AiGeneratedTestsResponse | null>(null);
  const [pendingEditorSuggestion, setPendingEditorSuggestion] = useState<{
    summary: string;
    suggestedCode: string;
    modelUsed: string;
  } | null>(null);

  const activeFile = useMemo(
    () => files.find((f) => f.id === activeFileId) || files[0],
    [files, activeFileId]
  );

  // Ensure activeFile is always present in open tabs and remove deleted files from tab list
  useEffect(() => {
    setOpenTabIds((prev) => {
      const validIds = new Set(files.map((f) => f.id));
      const filtered = prev.filter((id) => validIds.has(id));
      const withActive = openTabInList(filtered, activeFile.id);
      if (withActive.length === prev.length && withActive.every((v, i) => v === prev[i])) {
        return prev;
      }
      return withActive;
    });
  }, [files, activeFile.id]);

  const openEditorFiles = useMemo(() => {
    const map = new Map(files.map((f) => [f.id, f]));
    const resolved = openTabIds
      .map((id) => map.get(id))
      .filter((f): f is ApexFile => Boolean(f));
    return resolved.length > 0 ? resolved : [activeFile];
  }, [files, openTabIds, activeFile]);

  const selectEditorFile = useCallback((fileId: string, line: number | null = null) => {
    setActiveFileId(fileId);
    setOpenTabIds((prev) => openTabInList(prev, fileId));
    setActiveLine(line);
    setPendingEditorSuggestion(null);
    setExternalEditorDiff(null);
  }, []);

  const handleCloseEditorTab = useCallback(
    (closingId: string) => {
      const allIds = files.map((f) => f.id);
      const { nextOpenIds, nextActiveId } = closeTabInList(
        openTabIds,
        closingId,
        activeFile.id,
        allIds
      );
      setOpenTabIds(nextOpenIds);
      if (nextActiveId !== activeFile.id) {
        setActiveFileId(nextActiveId);
        setActiveLine(null);
        setPendingEditorSuggestion(null);
        setExternalEditorDiff(null);
      }
    },
    [files, openTabIds, activeFile.id]
  );

  // Sync dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(STORAGE_THEME_KEY, theme);
    } catch {
      // Ignore
    }
  }, [theme]);

  // Debounced persistence of workspace files & active file ID (with unload flush)
  const latestFilesPersistRef = useRef<{ files: ApexFile[]; activeId: string }>({
    files,
    activeId: activeFile.id,
  });
  latestFilesPersistRef.current = { files, activeId: activeFile.id };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_FILES_KEY, JSON.stringify(files));
        localStorage.setItem(STORAGE_ACTIVE_KEY, activeFile.id);
      } catch {
        // Ignore storage quota errors
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [files, activeFile.id]);

  useEffect(() => {
    const flushWorkspaceFiles = () => {
      try {
        localStorage.setItem(
          STORAGE_FILES_KEY,
          JSON.stringify(latestFilesPersistRef.current.files)
        );
        localStorage.setItem(STORAGE_ACTIVE_KEY, latestFilesPersistRef.current.activeId);
      } catch {
        // Ignore storage quota errors
      }
    };
    window.addEventListener('beforeunload', flushWorkspaceFiles);
    window.addEventListener('pagehide', flushWorkspaceFiles);
    return () => {
      window.removeEventListener('beforeunload', flushWorkspaceFiles);
      window.removeEventListener('pagehide', flushWorkspaceFiles);
    };
  }, []);

  // Persist test results
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_TESTS_KEY, JSON.stringify(testResults));
    } catch {
      // Ignore
    }
  }, [testResults]);

  // Persist custom AST linter rules
  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_RULES_STORAGE_KEY, JSON.stringify(customAstRules));
    } catch {
      // Ignore
    }
  }, [customAstRules]);

  // Persist SFDX scratch org sync state
  useEffect(() => {
    try {
      localStorage.setItem(SFDX_SYNC_STORAGE_KEY, JSON.stringify(sfdxSyncState));
    } catch {
      // Ignore
    }
  }, [sfdxSyncState]);

  const clearRunnerTimers = () => {
    for (const id of runnerTimersRef.current) {
      window.clearTimeout(id);
    }
    runnerTimersRef.current = [];
  };

  useEffect(() => {
    return () => {
      clearRunnerTimers();
      if (sfdxSyncTimerRef.current !== null) {
        window.clearTimeout(sfdxSyncTimerRef.current);
      }
      if (sfPollTimerRef.current !== null) {
        window.clearInterval(sfPollTimerRef.current);
      }
    };
  }, []);

  const refreshLiveMetadataDiff = async (
    statusOverride?: SalesforceConnectionStatus,
    filesOverride?: ApexFile[],
    search?: string,
    type?: 'all' | 'classes' | 'triggers'
  ) => {
    const activeFiles = filesOverride || files;
    const qs = new URLSearchParams();
    if (search?.trim()) qs.set('search', search.trim());
    if (type && type !== 'all') qs.set('type', type);
    const queryStr = qs.toString() ? `?${qs.toString()}` : '';
    const res = await fetch(`/api/salesforce/metadata${queryStr}`, { credentials: 'include' });
    const data = (await res.json()) as {
      files?: SalesforceRemoteFileEntry[];
      instanceUrl?: string;
      orgId?: string;
      orgName?: string;
      username?: string;
      error?: string;
    };
    if (!res.ok || !data.files) {
      throw new Error(data.error || 'Failed to retrieve Apex metadata from live Salesforce org.');
    }
    const alias =
      data.username || statusOverride?.username || data.orgName || statusOverride?.orgName || 'Live Org';
    const instanceUrl = data.instanceUrl || statusOverride?.instanceUrl || '';
    const { nextSyncState } = reconcileLiveRemoteFiles(activeFiles, sfdxSyncState, data.files, {
      alias,
      orgId: data.orgId || statusOverride?.orgId,
      instanceUrl,
    });
    setSfdxSyncState(nextSyncState);
    return { nextSyncState, remoteFiles: data.files };
  };

  const handleFetchLiveApexLogs = async () => {
    const res = await fetch('/api/salesforce/logs', { credentials: 'include' });
    const data = (await res.json()) as {
      logs?: Array<{
        id: string;
        operation: string;
        status: string;
        logLength: number;
        startTime: string;
        rawLog?: string;
      }>;
      error?: string;
    };
    if (!res.ok || !data.logs) {
      throw new Error(data.error || 'Failed to fetch live Apex logs.');
    }
    return data.logs;
  };

  const fetchSalesforceAuthStatus = async (): Promise<SalesforceConnectionStatus | null> => {
    try {
      const res = await fetch('/api/salesforce/auth/status', { credentials: 'include' });
      if (!res.ok) return null;
      const status = (await res.json()) as SalesforceConnectionStatus;
      setSfLiveStatus(status);
      if (status.connected) {
        setSfdxSyncState((prev) => ({
          ...prev,
          scratchOrgAlias: status.username || status.orgName || prev.scratchOrgAlias,
          scratchOrgId: status.orgId || prev.scratchOrgId,
          instanceUrl: status.instanceUrl || prev.instanceUrl,
          apiVersion: status.apiVersion || prev.apiVersion,
          lastActionSummary: `Connected live to ${status.env === 'production' ? 'Production' : status.env === 'custom' ? 'Custom Org' : 'Sandbox'} (${status.username || status.instanceUrl})`,
        }));
      }
      return status;
    } catch {
      return null;
    }
  };

  useEffect(() => {
    void fetchSalesforceAuthStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const stopPoll = () => {
      if (sfPollTimerRef.current !== null) {
        window.clearInterval(sfPollTimerRef.current);
        sfPollTimerRef.current = null;
      }
    };

    const handleOAuthMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (!sfPopupRef.current || event.source !== sfPopupRef.current) return;

      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPoll();
        sfPopupRef.current = null;
        setSfAuthLoading(false);
        setSfAuthError(null);
        setIsSfSetupModalOpen(false);
        void fetchSalesforceAuthStatus().then((st) => {
          if (st?.connected) {
            void refreshLiveMetadataDiff(st).catch((err) => {
              setSfAuthError(err instanceof Error ? err.message : 'Initial metadata scan failed.');
            });
          }
        });
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPoll();
        sfPopupRef.current = null;
        setSfAuthLoading(false);
        setSfAuthError(
          typeof event.data?.error === 'string'
            ? event.data.error
            : 'Salesforce authentication failed.'
        );
      }
    };

    window.addEventListener('message', handleOAuthMessage);
    return () => {
      window.removeEventListener('message', handleOAuthMessage);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Real-time static + custom AST diagnostics for all files
  const diagnosticsByFile = useMemo(() => {
    const map: Record<string, ApexDiagnostic[]> = {};
    for (const f of files) {
      map[f.id] = [
        ...analyzeApexFile(f),
        ...evaluateCustomAstRulesOnFile(f, customAstRules),
      ];
    }
    return map;
  }, [files, customAstRules]);

  const enabledCustomRuleCount = useMemo(
    () => customAstRules.filter((r) => r.enabled).length,
    [customAstRules]
  );

  const activeDiagnostics = diagnosticsByFile[activeFile.id] || EMPTY_DIAGNOSTICS;
  const activeSymbols = useMemo(() => extractApexSymbols(activeFile), [activeFile]);
  const workspaceBulkification = useMemo(() => checkWorkspaceBulkification(files), [files]);
  const statusBarProblemCounts = useMemo(
    () => summarizeStatusBarProblemCounts(diagnosticsByFile, activeFile.id),
    [diagnosticsByFile, activeFile.id]
  );
  const sfdxSyncSummary = useMemo(
    () => computeWorkspaceSyncSummary(files, sfdxSyncState, sfdxSyncOperation),
    [files, sfdxSyncState, sfdxSyncOperation]
  );

  // Line coverage for the currently viewed source file from latest test results
  const activeCoverage = useMemo(() => {
    const matchingRun = testResults.find(
      (r) =>
        r.targetFileId === activeFile.id ||
        (r.targetFileName && r.targetFileName.toLowerCase() === activeFile.name.toLowerCase())
    );
    return {
      run: matchingRun || null,
      covered: matchingRun?.coveredLines || EMPTY_LINES,
      uncovered: matchingRun?.uncoveredLines || EMPTY_LINES,
      counts: matchingRun?.lineExecutionCounts,
    };
  }, [testResults, activeFile.id, activeFile.name]);

  const activeFileIdRef = useRef(activeFile.id);
  activeFileIdRef.current = activeFile.id;
  const activeCodeRef = useRef(activeFile.code);
  activeCodeRef.current = activeFile.code;

  const handleUpdateCode = useCallback((nextCode: string) => {
    const targetId = activeFileIdRef.current;
    const now = new Date().toISOString();
    setFiles((prev) =>
      prev.map((f) =>
        f.id === targetId ? { ...f, code: nextCode, updatedAt: now } : f
      )
    );
  }, []);

  const handleFormatCode = useCallback(() => {
    handleUpdateCode(formatApexCode(activeCodeRef.current));
  }, [handleUpdateCode]);

  const handleDiscardSuggestion = useCallback(() => {
    setPendingEditorSuggestion(null);
  }, []);

  const handleRunAllTests = () => {
    if (executionProgress.isRunning) return;
    const testFiles = files.filter((f) => f.kind === 'test');
    if (testFiles.length === 0) return;

    clearRunnerTimers();
    setBottomTab('tests');
    setExecutionProgress((prev) => ({
      isRunning: true,
      mode: 'all',
      totalClasses: testFiles.length,
      completedClasses: 0,
      currentClassName: testFiles[0].name,
      runningTestFileIds: testFiles.map((tf) => tf.id),
      lastRunSeq: prev.lastRunSeq,
    }));

    const workspaceSnapshot = files;
    const accumulated: ApexTestRunResult[] = [];
    const stepMs = 190;

    testFiles.forEach((tf, idx) => {
      const timerId = window.setTimeout(() => {
        const result = runApexTestSuite(tf, workspaceSnapshot);
        accumulated.push(result);
        const remainingIds = testFiles.slice(idx + 1).map((nextTf) => nextTf.id);
        const isFinal = idx === testFiles.length - 1;

        setTestResults((prev) => {
          const completedIds = new Set(accumulated.map((r) => r.testFileId));
          const untouched = prev.filter((r) => !completedIds.has(r.testFileId));
          return [...accumulated, ...untouched];
        });

        setExecutionProgress((prev) => ({
          isRunning: !isFinal,
          mode: 'all',
          totalClasses: testFiles.length,
          completedClasses: idx + 1,
          currentClassName: isFinal ? null : testFiles[idx + 1].name,
          runningTestFileIds: remainingIds,
          lastRunSeq: isFinal ? prev.lastRunSeq + 1 : prev.lastRunSeq,
        }));
      }, (idx + 1) * stepMs);

      runnerTimersRef.current.push(timerId);
    });
  };

  const handleRunSingleTest = (testFileId: string) => {
    if (executionProgress.isRunning) return;
    const tf = files.find((f) => f.id === testFileId);
    if (!tf) return;

    clearRunnerTimers();
    setExecutionProgress((prev) => ({
      isRunning: true,
      mode: 'single',
      totalClasses: 1,
      completedClasses: 0,
      currentClassName: tf.name,
      runningTestFileIds: [tf.id],
      lastRunSeq: prev.lastRunSeq,
    }));

    const workspaceSnapshot = files;
    const timerId = window.setTimeout(() => {
      const singleResult = runApexTestSuite(tf, workspaceSnapshot);
      setTestResults((prev) => {
        const others = prev.filter((r) => r.testFileId !== testFileId);
        return [singleResult, ...others];
      });
      setExecutionProgress((prev) => ({
        isRunning: false,
        mode: 'single',
        totalClasses: 1,
        completedClasses: 1,
        currentClassName: null,
        runningTestFileIds: [],
        lastRunSeq: prev.lastRunSeq + 1,
      }));
    }, 240);

    runnerTimersRef.current.push(timerId);
  };

  const handleRequestSuggestion = async (
    customPrompt?: string,
    overrideMode?: 'bulkify' | 'deep-audit' | 'autocomplete' | 'explain',
    targetFileOverride?: ApexFile
  ) => {
    const targetFile = targetFileOverride || activeFile;
    const targetDiagnostics = diagnosticsByFile[targetFile.id] || [];
    setAiLoading(true);
    setAiError(null);
    setSuggestion(null);

    try {
      const res = await fetch('/api/apex/suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: targetFile.name,
          code: targetFile.code,
          prompt: customPrompt || aiPrompt.trim() || undefined,
          mode: overrideMode || (aiMode === 'autocomplete' ? 'autocomplete' : 'bulkify'),
          diagnostics: targetDiagnostics.map((d) => ({
            line: d.line,
            ruleId: d.ruleId,
            message: d.message,
          })),
          workspaceContext: files
            .filter((f) => f.id !== targetFile.id)
            .slice(0, 3)
            .map((f) => ({ name: f.name, kind: f.kind, code: f.code })),
        }),
      });

      const data = (await res.json()) as AiSuggestionResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to generate Apex suggestion.');
      }

      setSuggestion(data);
      setPendingEditorSuggestion({
        summary: data.summary,
        suggestedCode: data.suggestedCode,
        modelUsed: data.modelUsed,
      });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI request failed.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleRequestGenerateTests = async (focusPrompt?: string, targetOverride?: ApexFile) => {
    const targetFile = targetOverride || activeFile;
    setAiLoading(true);
    setAiError(null);
    setGeneratedTests(null);

    const existingTest = files.find(
      (f) =>
        f.kind === 'test' &&
        (f.targetFileId === targetFile.id ||
          f.name.replace(/Test\.cls$/i, '').toLowerCase() ===
            targetFile.name.replace(/\.(cls|trigger)$/i, '').toLowerCase())
    );

    try {
      const res = await fetch('/api/apex/generate-tests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: targetFile.name,
          code: targetFile.code,
          existingTestCode: existingTest?.code,
          focusPrompt,
        }),
      });

      const data = (await res.json()) as AiGeneratedTestsResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to generate @isTest class.');
      }

      setGeneratedTests(data);
      return data;
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Test generation failed.');
      return null;
    } finally {
      setAiLoading(false);
    }
  };

  const suggestionCodeRef = useRef<{
    pending?: string;
    ai?: string;
  }>({});
  suggestionCodeRef.current = {
    pending: pendingEditorSuggestion?.suggestedCode,
    ai: suggestion?.suggestedCode,
  };

  const handleApplySuggestion = useCallback(() => {
    const codeToApply = suggestionCodeRef.current.pending || suggestionCodeRef.current.ai;
    if (!codeToApply) return;
    handleUpdateCode(codeToApply);
    setPendingEditorSuggestion(null);
  }, [handleUpdateCode]);

  const handleApplyGeneratedTests = (overrideData?: AiGeneratedTestsResponse, targetFile?: ApexFile) => {
    const data = overrideData || generatedTests;
    const target = targetFile || activeFile;
    if (!data) return;

    const cleanClassName = data.testClassName.replace(/\.cls$/i, '');
    const fullTestName = `${cleanClassName}.cls`;

    const existing = files.find(
      (f) => f.name.toLowerCase() === fullTestName.toLowerCase()
    );

    let updatedFiles: ApexFile[];
    let testFileObj: ApexFile;

    if (existing) {
      testFileObj = {
        ...existing,
        code: data.testCode,
        targetFileId: target.kind !== 'test' ? target.id : existing.targetFileId,
        updatedAt: new Date().toISOString(),
      };
      updatedFiles = files.map((f) => (f.id === existing.id ? testFileObj : f));
    } else {
      testFileObj = {
        id: `${cleanClassName.toLowerCase()}-${Date.now()}`,
        name: fullTestName,
        kind: 'test',
        apiVersion: target.apiVersion,
        targetFileId: target.kind !== 'test' ? target.id : undefined,
        code: data.testCode,
        updatedAt: new Date().toISOString(),
      };
      updatedFiles = [...files, testFileObj];
    }

    setFiles(updatedFiles);
    const runResult = runApexTestSuite(testFileObj, updatedFiles);
    setTestResults((prev) => [runResult, ...prev.filter((r) => r.testFileId !== testFileObj.id)]);
    setActiveFileId(testFileObj.id);
    setBottomTab('tests');
  };

  const handleGenerateTestsFromSuiteView = async (targetFileId: string) => {
    const target = files.find((f) => f.id === targetFileId);
    if (!target) return;
    const data = await handleRequestGenerateTests(undefined, target);
    if (data) {
      handleApplyGeneratedTests(data, target);
    }
  };

  const handleFixWithAi = (diag: ApexDiagnostic) => {
    setAiMode('bulkify');
    const prompt = `Fix ${diag.ruleId} on line ${diag.line}: ${diag.message}. ${diag.suggestion}`;
    setAiPrompt(prompt);
    handleRequestSuggestion(prompt, 'bulkify');
  };

  const handleBulkifyFileWithAi = (fileId: string, detailPrompt?: string) => {
    const targetFile = files.find((f) => f.id === fileId);
    if (!targetFile) return;
    setActiveFileId(targetFile.id);
    setActiveSection('workbench');
    setPendingEditorSuggestion(null);
    setAiMode('bulkify');
    const prompt =
      detailPrompt ||
      `Bulkify ${targetFile.name} to eliminate DML/SOQL inside loops and non-bulkified collection operations.`;
    setAiPrompt(prompt);
    handleRequestSuggestion(prompt, 'bulkify', targetFile);
  };

  const handleSaveStubAndRun = (stubFile: ApexFile, optionalTargetFile?: ApexFile) => {
    let nextFiles = [...files];
    if (optionalTargetFile) {
      const existingTargetIdx = nextFiles.findIndex(
        (f) => f.name.toLowerCase() === optionalTargetFile.name.toLowerCase()
      );
      if (existingTargetIdx === -1) {
        nextFiles.push(optionalTargetFile);
      }
    }

    const existingStub = nextFiles.find(
      (f) => f.name.toLowerCase() === stubFile.name.toLowerCase()
    );
    let savedStub: ApexFile;
    if (existingStub) {
      savedStub = {
        ...existingStub,
        code: stubFile.code,
        targetFileId: stubFile.targetFileId || existingStub.targetFileId,
        updatedAt: new Date().toISOString(),
      };
      nextFiles = nextFiles.map((f) => (f.id === existingStub.id ? savedStub : f));
    } else {
      savedStub = stubFile;
      nextFiles = [...nextFiles, savedStub];
    }

    setFiles(nextFiles);
    const runResult = runApexTestSuite(savedStub, nextFiles);
    setTestResults((prev) => [
      runResult,
      ...prev.filter((r) => r.testFileId !== savedStub.id),
    ]);
    setExecutionProgress((prev) => ({
      ...prev,
      isRunning: false,
      lastRunSeq: prev.lastRunSeq + 1,
    }));
    setBottomTab('tests');
    return savedStub.id;
  };

  const handleSaveFactoryFiles = (
    factoryFile: ApexFile,
    testFile?: ApexFile,
    openInEditor?: boolean
  ) => {
    let nextFiles = [...files];
    const upsertByFileName = (incoming: ApexFile): ApexFile => {
      const idx = nextFiles.findIndex(
        (f) => f.name.toLowerCase() === incoming.name.toLowerCase()
      );
      if (idx >= 0) {
        const updated: ApexFile = {
          ...nextFiles[idx],
          code: incoming.code,
          kind: incoming.kind,
          targetFileId: incoming.targetFileId ?? nextFiles[idx].targetFileId,
          updatedAt: incoming.updatedAt,
        };
        nextFiles[idx] = updated;
        return updated;
      }
      nextFiles.push(incoming);
      return incoming;
    };

    const savedFactory = upsertByFileName(factoryFile);
    let savedTestId: string | undefined;

    if (testFile) {
      const savedTest = upsertByFileName({
        ...testFile,
        targetFileId: savedFactory.id,
      });
      savedTestId = savedTest.id;
      setFiles(nextFiles);
      const runResult = runApexTestSuite(savedTest, nextFiles);
      setTestResults((prev) => [
        runResult,
        ...prev.filter((r) => r.testFileId !== savedTest.id),
      ]);
      setExecutionProgress((prev) => ({
        ...prev,
        isRunning: false,
        lastRunSeq: prev.lastRunSeq + 1,
      }));
      return savedTestId;
    }

    setFiles(nextFiles);
    if (openInEditor) {
      setActiveFileId(savedFactory.id);
      setActiveSection('workbench');
    }
    return savedFactory.id;
  };

  const handleEnhanceStubWithAi = async (targetFile: ApexFile, focusPrompt: string) => {
    const data = await handleRequestGenerateTests(focusPrompt, targetFile);
    if (data) {
      handleApplyGeneratedTests(data, targetFile);
    }
  };

  const handleCreateFile = (newFile: ApexFile) => {
    setFiles((prev) => [...prev, newFile]);
    setActiveFileId(newFile.id);
    setActiveSection('workbench');
    setPendingEditorSuggestion(null);
  };

  const handleDeleteFile = (fileId: string) => {
    if (files.length <= 1) return;
    const remaining = files.filter((f) => f.id !== fileId);
    setFiles(remaining);
    if (activeFileId === fileId) {
      setActiveFileId(remaining[0].id);
    }
  };

  const handleSaveSfCredentials = async (
    clientId: string,
    clientSecret: string
  ): Promise<boolean> => {
    const res = await fetch('/api/salesforce/auth/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ clientId, clientSecret }),
    });
    const data = (await res.json()) as Partial<SalesforceConnectionStatus> & { error?: string };
    if (!res.ok) {
      throw new Error(data.error || 'Failed to save Connected App credentials.');
    }
    setSfAuthError(null);
    setSfLiveStatus((prev) => ({
      connected: Boolean(prev?.connected),
      env: prev?.env,
      instanceUrl: prev?.instanceUrl,
      username: prev?.username,
      orgName: prev?.orgName,
      orgId: prev?.orgId,
      apiVersion: prev?.apiVersion,
      configured: Boolean(data.configured),
      configSource: data.configSource,
      maskedClientId: data.maskedClientId,
      callbackUrls: data.callbackUrls || prev?.callbackUrls,
    }));
    return true;
  };

  const handleClearSfCredentials = async (): Promise<void> => {
    const res = await fetch('/api/salesforce/auth/config', {
      method: 'DELETE',
      credentials: 'include',
    });
    if (res.ok) {
      const data = (await res.json()) as Partial<SalesforceConnectionStatus>;
      setSfLiveStatus((prev) => ({
        connected: Boolean(prev?.connected),
        env: prev?.env,
        instanceUrl: prev?.instanceUrl,
        username: prev?.username,
        orgName: prev?.orgName,
        orgId: prev?.orgId,
        apiVersion: prev?.apiVersion,
        configured: Boolean(data.configured),
        configSource: data.configSource,
        maskedClientId: data.maskedClientId,
        callbackUrls: data.callbackUrls || prev?.callbackUrls,
      }));
    }
  };

  const handleConnectSfLive = async () => {
    setSfAuthError(null);
    if (!sfLiveStatus?.configured) {
      setIsSfSetupModalOpen(true);
      return;
    }
    if (sfSelectedEnv === 'custom' && !sfCustomDomain.trim()) {
      setSfAuthError('Enter your Salesforce My Domain hostname (e.g. acme--qa.sandbox.my.salesforce.com).');
      return;
    }
    setSfAuthLoading(true);

    try {
      const qs = new URLSearchParams({ env: sfSelectedEnv });
      if (sfSelectedEnv === 'custom') {
        qs.set('customDomain', sfCustomDomain.trim());
      }
      const res = await fetch(`/api/salesforce/auth/url?${qs.toString()}`, {
        credentials: 'include',
      });
      const data = (await res.json()) as { url?: string; error?: string; needsSetup?: boolean };
      if (!res.ok || !data.url) {
        setSfAuthLoading(false);
        setSfAuthError(data.error || 'Unable to initiate Salesforce OAuth.');
        if (data.needsSetup) {
          setIsSfSetupModalOpen(true);
        }
        return;
      }

      const popup = window.open(data.url, 'sf_oauth_popup', 'width=620,height=720');
      if (!popup) {
        setSfAuthLoading(false);
        setSfAuthError('Popup blocked by browser. Allow popups to sign in to Salesforce.');
        return;
      }

      sfPopupRef.current = popup;
      if (sfPollTimerRef.current !== null) {
        window.clearInterval(sfPollTimerRef.current);
      }
      sfPollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        if (sfPollTimerRef.current !== null) {
          window.clearInterval(sfPollTimerRef.current);
          sfPollTimerRef.current = null;
        }
        sfPopupRef.current = null;
        setSfAuthLoading(false);

        const st = await fetchSalesforceAuthStatus();
        if (st?.connected) {
          void refreshLiveMetadataDiff(st).catch(() => undefined);
        }
      }, 500);
    } catch (err) {
      setSfAuthLoading(false);
      setSfAuthError(err instanceof Error ? err.message : 'Failed to connect to Salesforce.');
    }
  };

  const handleDisconnectSfLive = async () => {
    setSfAuthError(null);
    try {
      await fetch('/api/salesforce/auth/logout', {
        method: 'POST',
        credentials: 'include',
      });
    } catch {
      // Clear client state even if revoke call fails
    }
    const configured = sfLiveStatus?.configured ?? false;
    setSfLiveStatus({
      configured,
      connected: false,
      callbackUrls: sfLiveStatus?.callbackUrls,
    });
    setSfdxSyncState((prev) => ({
      ...createInitialSfdxSyncState(files),
      lastActionSummary: 'Disconnected from live Salesforce org · Switched to local scratch tracking',
    }));
  };

  const handleSfdxPush = async (selectedFileNames?: string[], checkOnly = false) => {
    if (sfdxSyncOperation !== 'idle') return;
    if (sfLiveStatus?.connected) {
      const nameFilter =
        selectedFileNames && selectedFileNames.length > 0
          ? new Set(selectedFileNames.map((n) => n.toLowerCase()))
          : null;
      const filesToDeploy = [...sfdxSyncSummary.conflictItems, ...sfdxSyncSummary.pushItems]
        .filter((item) => !nameFilter || nameFilter.has(item.fileName.toLowerCase()))
        .map((item) => files.find((f) => f.id === item.fileId))
        .filter((f): f is ApexFile => Boolean(f));
      if (filesToDeploy.length === 0) return;

      setSfdxSyncOperation('pushing');
      setSfAuthError(null);
      try {
        const res = await fetch('/api/salesforce/deploy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            files: filesToDeploy.map((f) => ({ name: f.name, kind: f.kind, code: f.code })),
            checkOnly,
          }),
        });
        const data = (await res.json()) as SalesforceDeployResponse & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Salesforce Tooling API deploy request failed.');
        }

        if (data.success) {
          if (checkOnly) {
            setSfdxSyncState((prev) => ({
              ...prev,
              lastActionSummary: `Validation passed (CheckOnly) for ${data.deployedCount} Apex file${data.deployedCount === 1 ? '' : 's'} against ${prev.scratchOrgAlias}`,
            }));
          } else {
            setSfdxSyncState((prev) => ({
              ...applySelectivePushToSyncState(files, prev, selectedFileNames),
              lastActionSummary: `Deployed ${data.deployedCount} Apex file${data.deployedCount === 1 ? '' : 's'} live to ${prev.scratchOrgAlias}`,
            }));
          }
        } else {
          const errDetail =
            data.compilerErrors[0]
              ? `${data.compilerErrors[0].fileName}:${data.compilerErrors[0].line} ${data.compilerErrors[0].problem}`
              : data.errorMessage || 'Deployment rejected by Salesforce compiler.';
          setSfAuthError(errDetail);
          setSfdxSyncState((prev) => ({
            ...prev,
            lastActionSummary: `Deploy failed: ${errDetail}`,
          }));
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Live Salesforce deploy failed.';
        setSfAuthError(msg);
      } finally {
        setSfdxSyncOperation('idle');
      }
      return;
    }

    setSfdxSyncOperation('pushing');
    if (sfdxSyncTimerRef.current !== null) {
      window.clearTimeout(sfdxSyncTimerRef.current);
    }
    const filesSnapshot = files;
    sfdxSyncTimerRef.current = window.setTimeout(() => {
      if (checkOnly) {
        const count = selectedFileNames?.length || sfdxSyncSummary.pushItems.length;
        setSfdxSyncState((prev) => ({
          ...prev,
          lastCheckedAt: new Date().toISOString(),
          lastActionSummary: `Dry-run validation passed for ${count} file${count === 1 ? '' : 's'} against ${prev.scratchOrgAlias}`,
        }));
      } else {
        setSfdxSyncState((prev) =>
          applySelectivePushToSyncState(filesSnapshot, prev, selectedFileNames)
        );
      }
      setSfdxSyncOperation('idle');
      sfdxSyncTimerRef.current = null;
    }, 320);
  };

  const handleSfdxPull = async (selectedFileNames?: string[]) => {
    if (sfdxSyncOperation !== 'idle') return;
    if (sfLiveStatus?.connected) {
      setSfdxSyncOperation('pulling');
      setSfAuthError(null);
      try {
        const { nextSyncState } = await refreshLiveMetadataDiff(sfLiveStatus, files);
        const { nextFiles, nextSyncState: appliedState, pulledCount } =
          applySelectivePullToWorkspace(files, nextSyncState, selectedFileNames);
        setFiles(nextFiles);
        setSfdxSyncState({
          ...appliedState,
          lastActionSummary:
            pulledCount > 0
              ? `Retrieved ${pulledCount} Apex file${pulledCount === 1 ? '' : 's'} from ${appliedState.scratchOrgAlias}`
              : `Live org ${appliedState.scratchOrgAlias} has no matching remote changes`,
        });
      } catch (err) {
        setSfAuthError(err instanceof Error ? err.message : 'Live Salesforce retrieve failed.');
      } finally {
        setSfdxSyncOperation('idle');
      }
      return;
    }

    setSfdxSyncOperation('pulling');
    if (sfdxSyncTimerRef.current !== null) {
      window.clearTimeout(sfdxSyncTimerRef.current);
    }
    const filesSnapshot = files;
    const syncSnapshot = sfdxSyncState;
    sfdxSyncTimerRef.current = window.setTimeout(() => {
      const { nextFiles, nextSyncState } = applySelectivePullToWorkspace(
        filesSnapshot,
        syncSnapshot,
        selectedFileNames
      );
      setFiles(nextFiles);
      setSfdxSyncState(nextSyncState);
      setSfdxSyncOperation('idle');
      sfdxSyncTimerRef.current = null;
    }, 320);
  };

  const handleSfdxCheckStatus = async (
    search?: string,
    type?: 'all' | 'classes' | 'triggers'
  ) => {
    if (sfdxSyncOperation !== 'idle') return;
    if (sfLiveStatus?.connected) {
      setSfdxSyncOperation('checking');
      setSfAuthError(null);
      try {
        await refreshLiveMetadataDiff(sfLiveStatus, files, search, type);
      } catch (err) {
        setSfAuthError(err instanceof Error ? err.message : 'Live metadata diff check failed.');
      } finally {
        setSfdxSyncOperation('idle');
      }
      return;
    }

    setSfdxSyncOperation('checking');
    if (sfdxSyncTimerRef.current !== null) {
      window.clearTimeout(sfdxSyncTimerRef.current);
    }
    const filesSnapshot = files;
    sfdxSyncTimerRef.current = window.setTimeout(() => {
      const nowIso = new Date().toISOString();
      setSfdxSyncState((prev) => {
        const checkSummary = computeWorkspaceSyncSummary(filesSnapshot, prev);
        const totalOutOfSync =
          checkSummary.pushItems.length +
          checkSummary.pullItems.length +
          checkSummary.conflictItems.length;
        return {
          ...prev,
          lastCheckedAt: nowIso,
          lastActionSummary:
            totalOutOfSync === 0
              ? `Source tracking clean · ${checkSummary.syncedCount} files in sync with ${prev.scratchOrgAlias}`
              : `${checkSummary.pushItems.length} push · ${checkSummary.pullItems.length} pull detected on ${prev.scratchOrgAlias}`,
        };
      });
      setSfdxSyncOperation('idle');
      sfdxSyncTimerRef.current = null;
    }, 300);
  };

  const handleCompareTrackedDiff = useCallback(
    (item: SfdxTrackedChangeItem) => {
      setActiveSection('workbench');
      const localMatch = files.find(
        (f) => f.id === item.fileId || f.name.toLowerCase() === item.fileName.toLowerCase()
      );
      const remoteMatch = sfdxSyncState.remotePending.find(
        (r) => r.fileName.toLowerCase() === item.fileName.toLowerCase()
      );
      const baseline = localMatch ? sfdxSyncState.baselines[localMatch.id] : undefined;

      if (localMatch) {
        selectEditorFile(localMatch.id, null);
        if (remoteMatch) {
          setExternalEditorDiff({
            leftLabel: `${localMatch.name} (Local Editor)`,
            rightLabel: `${remoteMatch.fileName} (Org Remote by ${remoteMatch.author})`,
            leftCode: localMatch.code,
            rightCode: remoteMatch.code,
            applyLabel: `Accept Org Version`,
            onApplyRight: () => {
              const { nextFiles, nextSyncState } = applySelectivePullToWorkspace(
                files,
                sfdxSyncState,
                [remoteMatch.fileName]
              );
              setFiles(nextFiles);
              setSfdxSyncState(nextSyncState);
              setExternalEditorDiff(null);
            },
          });
          return;
        }
        if (baseline?.baselineCode !== undefined) {
          setExternalEditorDiff({
            leftLabel: `${localMatch.name} (Local Editor)`,
            rightLabel: `${localMatch.name} (${sfdxSyncState.scratchOrgAlias} Baseline)`,
            leftCode: localMatch.code,
            rightCode: baseline.baselineCode,
            applyLabel: 'Revert to Org Baseline',
            onApplyRight: () => {
              handleUpdateCode(baseline.baselineCode!);
              setExternalEditorDiff(null);
            },
          });
          return;
        }
      }

      if (remoteMatch) {
        setExternalEditorDiff({
          leftLabel: `${remoteMatch.fileName} (Not in local workspace)`,
          rightLabel: `${remoteMatch.fileName} (${sfdxSyncState.scratchOrgAlias} Remote)`,
          leftCode: '',
          rightCode: remoteMatch.code,
          applyLabel: `Pull ${remoteMatch.fileName}`,
          onApplyRight: () => {
            const { nextFiles, nextSyncState } = applySelectivePullToWorkspace(
              files,
              sfdxSyncState,
              [remoteMatch.fileName]
            );
            setFiles(nextFiles);
            setSfdxSyncState(nextSyncState);
            setExternalEditorDiff(null);
          },
        });
      }
    },
    [files, sfdxSyncState, selectEditorFile, handleUpdateCode]
  );

  const handleSelectScratchOrg = (alias: string) => {
    const profile = SCRATCH_ORG_PROFILES.find((o) => o.alias === alias);
    if (!profile) return;
    setSfdxSyncState((prev) => ({
      ...prev,
      scratchOrgAlias: profile.alias,
      scratchOrgId: profile.orgId,
      instanceUrl: profile.instanceUrl,
      expiresInDays: profile.expiresInDays,
      lastActionSummary: `Target scratch org switched to ${profile.alias}`,
    }));
  };

  const handleResetWorkspace = () => {
    clearRunnerTimers();
    if (sfdxSyncTimerRef.current !== null) {
      window.clearTimeout(sfdxSyncTimerRef.current);
      sfdxSyncTimerRef.current = null;
    }
    setSfdxSyncOperation('idle');
    setExecutionProgress({
      isRunning: false,
      mode: 'all',
      totalClasses: 0,
      completedClasses: 0,
      currentClassName: null,
      runningTestFileIds: [],
      lastRunSeq: 0,
    });
    setFiles(SEED_APEX_FILES);
    setActiveFileId(SEED_APEX_FILES[0].id);
    setOpenTabIds([SEED_APEX_FILES[0].id]);
    setExternalEditorDiff(null);
    setSfdxSyncState(createInitialSfdxSyncState(SEED_APEX_FILES));
    setPendingEditorSuggestion(null);
    setSuggestion(null);
    setGeneratedTests(null);
    setAiError(null);
    setTestResults(
      SEED_APEX_FILES.filter((f) => f.kind === 'test').map((tf) =>
        runApexTestSuite(tf, SEED_APEX_FILES)
      )
    );
  };

  const handleLoadTriggerRecursionSample = () => {
    setFiles((prev) => {
      const existingNames = new Set(prev.map((f) => f.name.toLowerCase()));
      const additions = TRIGGER_RECURSION_SAMPLE_FILES.filter(
        (sample) => !existingNames.has(sample.name.toLowerCase())
      );
      if (additions.length === 0) return prev;
      return [...prev, ...additions];
    });
  };

  const handleAddSampleSoslFile = () => {
    setFiles((prev) => {
      const exists = prev.some(
        (f) => f.name.toLowerCase() === SAMPLE_SOSL_SERVICE_FILE.name.toLowerCase()
      );
      if (exists) return prev;
      return [...prev, SAMPLE_SOSL_SERVICE_FILE];
    });
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen lg:h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 lg:overflow-hidden">
        <TopBar
          activeSection={activeSection}
          onNavigate={setActiveSection}
          onRunAllTests={handleRunAllTests}
          isRunningTests={executionProgress.isRunning}
          problemCount={
            statusBarProblemCounts.workspaceErrors + statusBarProblemCounts.workspaceWarnings
          }
          bulkifyCount={workspaceBulkification.totalFindings}
          enabledRuleCount={enabledCustomRuleCount}
          theme={theme}
          onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          compactVsCodeMode={compactVsCodeMode}
          onToggleCompactMode={() => setCompactVsCodeMode((v) => !v)}
          onOpenCsvReport={() => setIsCsvReportModalOpen(true)}
          onOpenSfSetup={() => setIsSfSetupModalOpen(true)}
          onResetWorkspace={handleResetWorkspace}
          sfConnected={Boolean(sfLiveStatus?.connected)}
          sfConfigured={Boolean(sfLiveStatus?.configured)}
        />

      {/* Secondary Workspace Toolbar (below Top Bar Contract) */}
      <div className="flex flex-wrap 2xl:flex-nowrap items-center justify-between gap-2 px-4 sm:px-6 py-2 bg-slate-100/80 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-xs shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="md:hidden font-semibold text-slate-800 dark:text-slate-200 truncate">
            {ALL_NAV_SECTIONS.find((item) => item.id === activeSection)?.label ?? 'Workbench'}
          </span>

          <span className="hidden sm:inline font-mono text-slate-600 dark:text-slate-400 truncate max-w-[140px] xl:max-w-[155px] 2xl:max-w-[220px]">
            {getSfdxPath(activeFile)}
          </span>

          <button
            type="button"
            onClick={() => {
              setActiveSection('workbench');
              setBottomTab('problems');
            }}
            aria-label={`Workspace static analysis diagnostics: ${statusBarProblemCounts.workspaceErrors} errors, ${statusBarProblemCounts.workspaceWarnings} warnings`}
            title={`Active file: ${statusBarProblemCounts.activeErrors}E / ${statusBarProblemCounts.activeWarnings}W · Workspace total: ${statusBarProblemCounts.workspaceErrors}E / ${statusBarProblemCounts.workspaceWarnings}W`}
            className="inline-flex items-center gap-1.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 shrink-0"
          >
            <StatusBarProblemBadge
              severity="error"
              count={statusBarProblemCounts.workspaceErrors}
            />
            <StatusBarProblemBadge
              severity="warning"
              count={statusBarProblemCounts.workspaceWarnings}
            />
          </button>
        </div>

        <div className="flex flex-wrap 2xl:flex-nowrap items-center gap-1 min-w-0 max-w-full">
          <button
            type="button"
            onClick={() =>
              setActiveSection((prev) => (prev === 'sosl' ? 'workbench' : 'sosl'))
            }
            className={`hidden md:inline-flex items-center gap-1.5 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              activeSection === 'sosl'
                ? 'bg-sky-600 text-white'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
            }`}
          >
            <SearchCode className="w-3.5 h-3.5" aria-hidden="true" />
            <span>SOSL Analyzer</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setActiveSection((prev) => (prev === 'bulkify' ? 'workbench' : 'bulkify'))
            }
            className={`hidden md:inline-flex items-center gap-1.5 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              activeSection === 'bulkify'
                ? 'bg-sky-600 text-white'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
            }`}
          >
            <Layers className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Bulkify Check</span>
            <StatusBarProblemBadge
              severity="warning"
              count={workspaceBulkification.totalFindings}
              compact
              compactLabel={String(workspaceBulkification.totalFindings)}
              fullLabel={String(workspaceBulkification.totalFindings)}
            />
          </button>

          <button
            type="button"
            onClick={() =>
              setActiveSection((prev) => (prev === 'triggers' ? 'workbench' : 'triggers'))
            }
            className={`hidden md:inline-flex items-center gap-1.5 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              activeSection === 'triggers'
                ? 'bg-sky-600 text-white'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Trigger Order</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setActiveSection((prev) => (prev === 'rules' ? 'workbench' : 'rules'))
            }
            className={`hidden md:inline-flex items-center gap-1.5 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              activeSection === 'rules'
                ? 'bg-sky-600 text-white'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="tabular-nums">
              Custom Rules ({enabledCustomRuleCount})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setIsCsvReportModalOpen(true)}
            aria-label="Open CSV metrics and coverage report"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden md:inline">CSV Report</span>
            <span className="md:hidden">CSV</span>
          </button>

          <button
            type="button"
            onClick={() => setCompactVsCodeMode((v) => !v)}
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded transition-colors whitespace-nowrap"
          >
            {compactVsCodeMode ? (
              <PanelLeftOpen className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{compactVsCodeMode ? 'Standalone View' : 'VS Code Compact'}</span>
          </button>

          <PWAInstallButton
            variant="toolbar"
            onOpenLocalSetup={() => setActiveSection('vscode')}
          />

          <button
            type="button"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded transition-colors whitespace-nowrap"
          >
            {theme === 'dark' ? (
              <Sun className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Moon className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>

          <button
            type="button"
            onClick={handleResetWorkspace}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      {activeSection === 'workbench' && (
        <div className="flex-1 flex flex-col lg:flex-row lg:min-h-0 lg:overflow-hidden">
          {!compactVsCodeMode && (
            <WorkspaceSidebar
              files={files}
              activeFileId={activeFile.id}
              diagnosticsByFile={diagnosticsByFile}
              symbols={activeSymbols}
              sfdxSyncState={sfdxSyncState}
              sfdxSyncSummary={sfdxSyncSummary}
              sfdxSyncOperation={sfdxSyncOperation}
              sfLiveStatus={sfLiveStatus}
              sfAuthLoading={sfAuthLoading}
              sfAuthError={sfAuthError}
              sfSelectedEnv={sfSelectedEnv}
              sfCustomDomain={sfCustomDomain}
              onChangeSfEnv={(env) => {
                setSfSelectedEnv(env);
                setSfAuthError(null);
              }}
              onChangeSfCustomDomain={(val) => {
                setSfCustomDomain(val);
                setSfAuthError(null);
              }}
              onConnectSfLive={handleConnectSfLive}
              onDisconnectSfLive={handleDisconnectSfLive}
              onOpenSfSetup={() => setIsSfSetupModalOpen(true)}
              onOpenSyncReview={() => setIsSyncReviewModalOpen(true)}
              onCompareTrackedDiff={handleCompareTrackedDiff}
              onSfdxPush={() => void handleSfdxPush()}
              onSfdxPull={() => void handleSfdxPull()}
              onSfdxCheckStatus={() => void handleSfdxCheckStatus()}
              onSelectScratchOrg={handleSelectScratchOrg}
              onSelectFile={(id) => selectEditorFile(id, null)}
              onDeleteFile={handleDeleteFile}
              onOpenNewFile={() => setIsNewFileModalOpen(true)}
              onJumpToLine={(line) => setActiveLine(line)}
            />
          )}

          {/* Center Editor + Bottom Diagnostics */}
          <div className="flex-1 flex flex-col min-w-0 min-h-[540px] lg:min-h-0 lg:overflow-hidden">
            {compactVsCodeMode && (
              <div className="flex items-center justify-between gap-2 px-4 py-2 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
                <label htmlFor="compact-file-select" className="sr-only">
                  Active Apex File
                </label>
                <select
                  id="compact-file-select"
                  value={activeFile.id}
                  onChange={(e) => selectEditorFile(e.target.value, null)}
                  className="px-2.5 py-1 text-xs font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                >
                  {files.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setIsNewFileModalOpen(true)}
                  className="px-2.5 py-1 text-xs font-medium text-sky-700 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/50 rounded"
                >
                  + New File
                </button>
              </div>
            )}

            <ApexCodeEditor
              file={activeFile}
              openFiles={openEditorFiles}
              allFiles={files}
              syncStatusByFileId={sfdxSyncSummary.statusByFileId}
              baselineCodeForFile={sfdxSyncState.baselines[activeFile.id]?.baselineCode}
              baselineLabel={`${sfdxSyncState.scratchOrgAlias} Baseline`}
              externalDiff={externalEditorDiff}
              diagnostics={activeDiagnostics}
              activeLine={activeLine}
              coveredLines={activeCoverage.covered}
              uncoveredLines={activeCoverage.uncovered}
              lineExecutionCounts={activeCoverage.counts}
              coverageRun={activeCoverage.run}
              pendingSuggestion={pendingEditorSuggestion}
              onSelectTab={(id) => selectEditorFile(id, null)}
              onCloseTab={handleCloseEditorTab}
              onOpenNewFile={() => setIsNewFileModalOpen(true)}
              onClearExternalDiff={() => setExternalEditorDiff(null)}
              onFixWithAi={handleFixWithAi}
              onChangeCode={handleUpdateCode}
              onFormatCode={handleFormatCode}
              onApplySuggestion={handleApplySuggestion}
              onDiscardSuggestion={handleDiscardSuggestion}
              onJumpToLine={(line) => setActiveLine(line)}
              onRunTests={handleRunAllTests}
            />

            <BottomDiagnosticsPanel
              activeTab={bottomTab}
              onChangeTab={setBottomTab}
              activeFile={activeFile}
              workspaceFiles={files}
              diagnostics={activeDiagnostics}
              latestTestResults={testResults}
              executionProgress={executionProgress}
              workspaceBulkification={workspaceBulkification}
              importedRawLog={importedRawLog}
              sfConnected={Boolean(sfLiveStatus?.connected)}
              sfOrgLabel={sfLiveStatus?.orgName || sfLiveStatus?.username}
              onInspectDebugLog={(title, rawLog) => {
                setImportedRawLog({ title, rawLog });
                setBottomTab('debuglog');
              }}
              onFetchLiveLogs={handleFetchLiveApexLogs}
              onJumpToLine={(line) => setActiveLine(line)}
              onJumpToFileLine={(fileId, line) => selectEditorFile(fileId, line)}
              onOpenFullBulkificationView={() => setActiveSection('bulkify')}
              onOpenCustomRules={() => setActiveSection('rules')}
              onBulkifyFinding={(finding: BulkificationFinding) => {
                setActiveLine(finding.line);
                handleBulkifyFileWithAi(
                  finding.fileId,
                  `Fix ${finding.ruleId} in ${finding.fileName} on line ${finding.line}: ${finding.message} Recommended pattern: ${finding.fixPattern}`
                );
              }}
              onFixWithAi={handleFixWithAi}
            />
          </div>

          {/* Right AI Architect Panel */}
          <AiAssistantDrawer
            activeFile={activeFile}
            diagnostics={activeDiagnostics}
            workspaceFiles={files}
            promptInput={aiPrompt}
            onChangePromptInput={setAiPrompt}
            mode={aiMode}
            onChangeMode={setAiMode}
            isLoading={aiLoading}
            error={aiError}
            suggestion={suggestion}
            generatedTests={generatedTests}
            onRequestSuggestion={handleRequestSuggestion}
            onRequestGenerateTests={(focus) => handleRequestGenerateTests(focus)}
            onApplySuggestionToEditor={handleApplySuggestion}
            onApplyGeneratedTests={() => handleApplyGeneratedTests()}
            onSaveDirectStub={(stubFile) => handleSaveStubAndRun(stubFile)}
          />
        </div>
      )}

      {activeSection !== 'workbench' && (
        <Suspense
          fallback={
            <div className="flex-1 flex items-center justify-center p-8 text-xs text-slate-500 dark:text-slate-400">
              Loading view...
            </div>
          }
        >
          {activeSection === 'tests' && (
            <TestSuiteView
              files={files}
              testResults={testResults}
              executionProgress={executionProgress}
              isGeneratingTests={aiLoading}
              onRunSingleTest={handleRunSingleTest}
              onRunAllTests={handleRunAllTests}
              onOpenInEditor={(id) => {
                setActiveFileId(id);
                setActiveSection('workbench');
              }}
              onGenerateTestsForTarget={handleGenerateTestsFromSuiteView}
              onSaveStubAndRun={handleSaveStubAndRun}
              onSaveFactoryFiles={handleSaveFactoryFiles}
              onEnhanceStubWithAi={handleEnhanceStubWithAi}
              onExportCsvReport={() => {
                const csv = buildWorkspaceMetricsCsv(files, diagnosticsByFile, testResults);
                const stamp = new Date().toISOString().slice(0, 10);
                triggerCsvDownload(`apexforge-workspace-metrics-${stamp}.csv`, csv);
              }}
            />
          )}

          {activeSection === 'soql' && (
            <SoqlAnalyzerView
              files={files}
              onJumpToSource={(fileId, line) => {
                setActiveFileId(fileId);
                setActiveLine(line);
                setActiveSection('workbench');
              }}
            />
          )}

          {activeSection === 'sosl' && (
            <SoslAnalyzerView
              files={files}
              onJumpToSource={(fileId, line) => {
                setActiveFileId(fileId);
                setActiveLine(line);
                setActiveSection('workbench');
              }}
              onAddSampleSoslFile={handleAddSampleSoslFile}
            />
          )}

          {activeSection === 'bulkify' && (
            <BulkificationCheckerView
              files={files}
              summary={workspaceBulkification}
              onJumpToSource={(fileId, line) => {
                setActiveFileId(fileId);
                setActiveLine(line);
                setActiveSection('workbench');
                setPendingEditorSuggestion(null);
              }}
              onBulkifyFileWithAi={handleBulkifyFileWithAi}
              onSaveChunkingFiles={(utilityFile, testFile) => {
                let nextFiles = [...files];
                const upsertFile = (incoming: ApexFile) => {
                  const idx = nextFiles.findIndex(
                    (f) => f.name.toLowerCase() === incoming.name.toLowerCase()
                  );
                  if (idx >= 0) {
                    const updated: ApexFile = {
                      ...nextFiles[idx],
                      code: incoming.code,
                      targetFileId: incoming.targetFileId ?? nextFiles[idx].targetFileId,
                      updatedAt: incoming.updatedAt,
                    };
                    nextFiles[idx] = updated;
                    return updated;
                  }
                  nextFiles.push(incoming);
                  return incoming;
                };

                const savedUtility = upsertFile(utilityFile);
                const savedTest = testFile
                  ? upsertFile({ ...testFile, targetFileId: savedUtility.id })
                  : undefined;

                setFiles(nextFiles);
                setActiveFileId(savedUtility.id);
                if (savedTest) {
                  const runResult = runApexTestSuite(savedTest, nextFiles);
                  setTestResults((prev) => [
                    runResult,
                    ...prev.filter((r) => r.testFileId !== savedTest.id),
                  ]);
                }
              }}
            />
          )}

          {activeSection === 'rules' && (
            <LinterRuleBuilderView
              files={files}
              rules={customAstRules}
              onChangeRules={setCustomAstRules}
              onResetRules={() => setCustomAstRules(DEFAULT_CUSTOM_AST_RULES)}
              onJumpToSource={(fileId, line) => {
                setActiveFileId(fileId);
                setActiveLine(line);
                setActiveSection('workbench');
                setBottomTab('problems');
                setPendingEditorSuggestion(null);
              }}
            />
          )}

          {activeSection === 'triggers' && (
            <TriggerExecutionOrderView
              files={files}
              onJumpToSource={(fileId, line) => {
                setActiveFileId(fileId);
                setActiveLine(line);
                setActiveSection('workbench');
                setPendingEditorSuggestion(null);
              }}
              onLoadRecursionSample={handleLoadTriggerRecursionSample}
            />
          )}

          {activeSection === 'docs' && <DocsSearchView activeFile={activeFile} />}

          {activeSection === 'vscode' && (
            <VsCodeSetupView
              files={files}
              compactVsCodeMode={compactVsCodeMode}
              onToggleCompactMode={() => setCompactVsCodeMode((v) => !v)}
              onReturnToWorkbench={() => setActiveSection('workbench')}
            />
          )}
        </Suspense>
      )}

      {isNewFileModalOpen && (
        <Suspense fallback={null}>
          <NewFileModal
            isOpen={isNewFileModalOpen}
            existingFiles={files}
            onClose={() => setIsNewFileModalOpen(false)}
            onCreate={handleCreateFile}
          />
        </Suspense>
      )}

      {isCsvReportModalOpen && (
        <Suspense fallback={null}>
          <CsvReportModal
            isOpen={isCsvReportModalOpen}
            files={files}
            diagnosticsByFile={diagnosticsByFile}
            testResults={testResults}
            onClose={() => setIsCsvReportModalOpen(false)}
          />
        </Suspense>
      )}

      {isSyncReviewModalOpen && (
        <Suspense fallback={null}>
          <OrgMetadataSyncModal
            isOpen={isSyncReviewModalOpen}
            files={files}
            syncState={sfdxSyncState}
            summary={sfdxSyncSummary}
            operation={sfdxSyncOperation}
            liveStatus={sfLiveStatus}
            onClose={() => setIsSyncReviewModalOpen(false)}
            onSelectivePush={(names, checkOnly) => handleSfdxPush(names, checkOnly)}
            onSelectivePull={(names) => handleSfdxPull(names)}
            onRefreshMetadata={(search, type) => handleSfdxCheckStatus(search, type)}
            onOpenDiffForItem={handleCompareTrackedDiff}
          />
        </Suspense>
      )}

      {isSfSetupModalOpen && (
        <Suspense fallback={null}>
          <SalesforceSetupModal
            isOpen={isSfSetupModalOpen}
            liveStatus={sfLiveStatus}
            selectedEnv={sfSelectedEnv}
            customDomain={sfCustomDomain}
            authLoading={sfAuthLoading}
            authError={sfAuthError}
            onChangeEnv={(env) => {
              setSfSelectedEnv(env);
              setSfAuthError(null);
            }}
            onChangeCustomDomain={(val) => {
              setSfCustomDomain(val);
              setSfAuthError(null);
            }}
            onSaveCredentials={handleSaveSfCredentials}
            onClearCredentials={handleClearSfCredentials}
            onConnectLive={handleConnectSfLive}
            onDisconnectLive={handleDisconnectSfLive}
            onClose={() => setIsSfSetupModalOpen(false)}
          />
        </Suspense>
      )}
      <OfflineIndicator />
      </div>
    </MotionConfig>
  );
}

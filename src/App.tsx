import { useEffect, useMemo, useState } from 'react';
import { Layers, Moon, PanelLeftClose, PanelLeftOpen, RotateCcw, Sun } from 'lucide-react';
import { AiAssistantDrawer, type AssistantMode } from './components/AiAssistantDrawer';
import { ApexCodeEditor } from './components/ApexCodeEditor';
import { BottomDiagnosticsPanel, type BottomTab } from './components/BottomDiagnosticsPanel';
import { BulkificationCheckerView } from './components/BulkificationCheckerView';
import { DocsSearchView } from './components/DocsSearchView';
import { NewFileModal } from './components/NewFileModal';
import { SoqlAnalyzerView } from './components/SoqlAnalyzerView';
import { TestSuiteView } from './components/TestSuiteView';
import { TopBar, type AppSection } from './components/TopBar';
import { VsCodeSetupView } from './components/VsCodeSetupView';
import { WorkspaceSidebar } from './components/WorkspaceSidebar';
import { analyzeApexFile, extractApexSymbols } from './lib/apexAnalyzer';
import { formatApexCode, getSfdxPath } from './lib/apexFormatter';
import { SEED_APEX_FILES } from './lib/apexSeeds';
import { runApexTestSuite } from './lib/apexTestEngine';
import { checkWorkspaceBulkification } from './lib/bulkificationChecker';
import type {
  AiGeneratedTestsResponse,
  AiSuggestionResponse,
  ApexDiagnostic,
  ApexFile,
  ApexTestRunResult,
  BulkificationFinding,
} from './lib/apexTypes';

const STORAGE_FILES_KEY = 'apexforge_files_v1';
const STORAGE_ACTIVE_KEY = 'apexforge_active_file_v1';
const STORAGE_THEME_KEY = 'apexforge_theme_v1';
const STORAGE_TESTS_KEY = 'apexforge_test_results_v1';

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

  const [activeLine, setActiveLine] = useState<number | null>(null);
  const [isNewFileModalOpen, setIsNewFileModalOpen] = useState(false);

  // Test execution state
  const [isRunningTests, setIsRunningTests] = useState(false);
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

  // Persist workspace files and active file
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_FILES_KEY, JSON.stringify(files));
      localStorage.setItem(STORAGE_ACTIVE_KEY, activeFile.id);
    } catch {
      // Ignore
    }
  }, [files, activeFile.id]);

  // Persist test results
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_TESTS_KEY, JSON.stringify(testResults));
    } catch {
      // Ignore
    }
  }, [testResults]);

  // Real-time static diagnostics for all files
  const diagnosticsByFile = useMemo(() => {
    const map: Record<string, ApexDiagnostic[]> = {};
    for (const f of files) {
      map[f.id] = analyzeApexFile(f);
    }
    return map;
  }, [files]);

  const activeDiagnostics = diagnosticsByFile[activeFile.id] || [];
  const activeSymbols = useMemo(() => extractApexSymbols(activeFile), [activeFile]);
  const workspaceBulkification = useMemo(() => checkWorkspaceBulkification(files), [files]);

  // Line coverage for the currently viewed source file from latest test results
  const activeCoverage = useMemo(() => {
    const matchingRun = testResults.find((r) => r.targetFileId === activeFile.id);
    return {
      covered: matchingRun?.coveredLines || [],
      uncovered: matchingRun?.uncoveredLines || [],
    };
  }, [testResults, activeFile.id]);

  const handleUpdateCode = (nextCode: string) => {
    setFiles((prev) =>
      prev.map((f) =>
        f.id === activeFile.id
          ? { ...f, code: nextCode, updatedAt: new Date().toISOString() }
          : f
      )
    );
  };

  const handleFormatCode = () => {
    handleUpdateCode(formatApexCode(activeFile.code));
  };

  const handleRunAllTests = () => {
    setIsRunningTests(true);
    const testFiles = files.filter((f) => f.kind === 'test');
    const results = testFiles.map((tf) => runApexTestSuite(tf, files));
    setTestResults(results);
    setBottomTab('tests');
    setIsRunningTests(false);
  };

  const handleRunSingleTest = (testFileId: string) => {
    const tf = files.find((f) => f.id === testFileId);
    if (!tf) return;
    const singleResult = runApexTestSuite(tf, files);
    setTestResults((prev) => {
      const others = prev.filter((r) => r.testFileId !== testFileId);
      return [singleResult, ...others];
    });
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

  const handleApplySuggestion = () => {
    const codeToApply = pendingEditorSuggestion?.suggestedCode || suggestion?.suggestedCode;
    if (!codeToApply) return;
    handleUpdateCode(codeToApply);
    setPendingEditorSuggestion(null);
  };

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

  const handleResetWorkspace = () => {
    setFiles(SEED_APEX_FILES);
    setActiveFileId(SEED_APEX_FILES[0].id);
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

  return (
    <div className="min-h-screen lg:h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 lg:overflow-hidden">
      <TopBar
        activeSection={activeSection}
        onNavigate={setActiveSection}
        onRunAllTests={handleRunAllTests}
        isRunningTests={isRunningTests}
      />

      {/* Secondary Workspace Toolbar (below Top Bar Contract) */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-2 bg-slate-100/80 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-xs shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {/* Mobile Section Switcher */}
          <div className="flex md:hidden items-center gap-1 mr-2 overflow-x-auto">
            {(
              [
                ['workbench', 'Workbench'],
                ['tests', 'Tests'],
                ['soql', 'SOQL'],
                ['bulkify', 'Bulkify'],
                ['docs', 'Docs'],
                ['vscode', 'VS Code'],
              ] as Array<[AppSection, string]>
            ).map(([sec, label]) => (
              <button
                key={sec}
                type="button"
                onClick={() => setActiveSection(sec)}
                className={`px-2 py-1 rounded text-xs font-medium whitespace-nowrap shrink-0 ${
                  activeSection === sec
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <span className="hidden sm:inline font-mono text-slate-600 dark:text-slate-400 truncate">
            {getSfdxPath(activeFile)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              setActiveSection((prev) => (prev === 'bulkify' ? 'workbench' : 'bulkify'))
            }
            className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              activeSection === 'bulkify'
                ? 'bg-sky-600 text-white'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
            }`}
          >
            <Layers className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="tabular-nums">
              Bulkification Check ({workspaceBulkification.totalFindings})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setCompactVsCodeMode((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded transition-colors whitespace-nowrap"
          >
            {compactVsCodeMode ? (
              <PanelLeftOpen className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{compactVsCodeMode ? 'Standalone View' : 'VS Code Compact'}</span>
          </button>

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
              onSelectFile={(id) => {
                setActiveFileId(id);
                setActiveLine(null);
                setPendingEditorSuggestion(null);
              }}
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
                  onChange={(e) => {
                    setActiveFileId(e.target.value);
                    setActiveLine(null);
                    setPendingEditorSuggestion(null);
                  }}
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
              diagnostics={activeDiagnostics}
              activeLine={activeLine}
              coveredLines={activeCoverage.covered}
              uncoveredLines={activeCoverage.uncovered}
              pendingSuggestion={pendingEditorSuggestion}
              onChangeCode={handleUpdateCode}
              onFormatCode={handleFormatCode}
              onApplySuggestion={handleApplySuggestion}
              onDiscardSuggestion={() => setPendingEditorSuggestion(null)}
            />

            <BottomDiagnosticsPanel
              activeTab={bottomTab}
              onChangeTab={setBottomTab}
              activeFile={activeFile}
              diagnostics={activeDiagnostics}
              latestTestResults={testResults}
              workspaceBulkification={workspaceBulkification}
              onJumpToLine={(line) => setActiveLine(line)}
              onJumpToFileLine={(fileId, line) => {
                setActiveFileId(fileId);
                setActiveLine(line);
                setPendingEditorSuggestion(null);
              }}
              onOpenFullBulkificationView={() => setActiveSection('bulkify')}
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
          />
        </div>
      )}

      {activeSection === 'tests' && (
        <TestSuiteView
          files={files}
          testResults={testResults}
          isGeneratingTests={aiLoading}
          onRunSingleTest={handleRunSingleTest}
          onRunAllTests={handleRunAllTests}
          onOpenInEditor={(id) => {
            setActiveFileId(id);
            setActiveSection('workbench');
          }}
          onGenerateTestsForTarget={handleGenerateTestsFromSuiteView}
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

      <NewFileModal
        isOpen={isNewFileModalOpen}
        existingFiles={files}
        onClose={() => setIsNewFileModalOpen(false)}
        onCreate={handleCreateFile}
      />
    </div>
  );
}

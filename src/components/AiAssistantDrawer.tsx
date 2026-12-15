import { useMemo, useState } from 'react';
import { ArrowRight, Check, FlaskConical, Loader2, ShieldAlert, ShieldCheck, Wand2, Zap } from 'lucide-react';
import { detectIntegrationPatterns, generateTestStubForTarget } from '../lib/testStubGenerator';
import type {
  AiGeneratedTestsResponse,
  AiSuggestionResponse,
  ApexDiagnostic,
  ApexFile,
} from '../lib/apexTypes';

export type AssistantMode = 'bulkify' | 'autocomplete' | 'generate-tests';

interface AiAssistantDrawerProps {
  activeFile: ApexFile;
  diagnostics: ApexDiagnostic[];
  workspaceFiles: ApexFile[];
  promptInput: string;
  onChangePromptInput: (val: string) => void;
  mode: AssistantMode;
  onChangeMode: (mode: AssistantMode) => void;
  isLoading: boolean;
  error: string | null;
  suggestion: AiSuggestionResponse | null;
  generatedTests: AiGeneratedTestsResponse | null;
  onRequestSuggestion: (customPrompt?: string, overrideMode?: 'bulkify' | 'deep-audit' | 'autocomplete' | 'explain') => void;
  onRequestGenerateTests: (focusPrompt?: string) => void;
  onApplySuggestionToEditor: () => void;
  onApplyGeneratedTests: () => void;
  onSaveDirectStub: (stubFile: ApexFile) => void;
}

export function AiAssistantDrawer({
  activeFile,
  diagnostics,
  promptInput,
  onChangePromptInput,
  mode,
  onChangeMode,
  isLoading,
  error,
  suggestion,
  generatedTests,
  onRequestSuggestion,
  onRequestGenerateTests,
  onApplySuggestionToEditor,
  onApplyGeneratedTests,
  onSaveDirectStub,
}: AiAssistantDrawerProps) {
  const [appliedBanner, setAppliedBanner] = useState<string | null>(null);
  const integrationDetection = useMemo(
    () => detectIntegrationPatterns(activeFile),
    [activeFile]
  );

  const handleCreateInstantStub = () => {
    const kind = integrationDetection.recommendedStubKind || 'http-callout';
    const stub = generateTestStubForTarget({
      targetClassName: integrationDetection.detectedClassName,
      stubKind: kind,
      detection: integrationDetection,
      includeNegativeCase: true,
    });
    onSaveDirectStub({
      id: `${stub.testClassName.toLowerCase()}-${Date.now()}`,
      name: `${stub.testClassName}.cls`,
      kind: 'test',
      apiVersion: activeFile.apiVersion || '62.0',
      targetFileId: activeFile.kind !== 'test' ? activeFile.id : undefined,
      code: stub.stubCode,
      updatedAt: new Date().toISOString(),
    });
    setAppliedBanner(`Saved ${stub.testClassName}.cls mock stub & ran suite.`);
    setTimeout(() => setAppliedBanner(null), 2500);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'generate-tests') {
      onRequestGenerateTests(promptInput.trim() || undefined);
    } else if (mode === 'autocomplete') {
      onRequestSuggestion(promptInput.trim() || 'Complete the next logical Apex block cleanly.', 'autocomplete');
    } else {
      onRequestSuggestion(promptInput.trim() || undefined, 'bulkify');
    }
  };

  const triggerApplyCode = () => {
    onApplySuggestionToEditor();
    setAppliedBanner('Updated editor buffer.');
    setTimeout(() => setAppliedBanner(null), 2000);
  };

  const triggerApplyTests = () => {
    onApplyGeneratedTests();
    setAppliedBanner('Saved @isTest class to workspace.');
    setTimeout(() => setAppliedBanner(null), 2000);
  };

  return (
    <aside
      aria-label="AI Apex Architect"
      className="w-full xl:w-96 shrink-0 bg-slate-50 dark:bg-slate-900 border-t xl:border-t-0 xl:border-l border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden"
    >
      {/* Header & Mode Switcher */}
      <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Apex AI Architect
          </h2>
          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate max-w-[150px]">
            {activeFile.name}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-200/70 dark:bg-slate-950 rounded-lg">
          <button
            type="button"
            onClick={() => onChangeMode('bulkify')}
            className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              mode === 'bulkify'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Deep Audit
          </button>
          <button
            type="button"
            onClick={() => onChangeMode('autocomplete')}
            className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              mode === 'autocomplete'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Quick Assist
          </button>
          <button
            type="button"
            onClick={() => onChangeMode('generate-tests')}
            className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              mode === 'generate-tests'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Gen Tests
          </button>
        </div>

        {/* Prompt Form */}
        <form onSubmit={handleSubmit} className="space-y-2.5">
          <label htmlFor="ai-apex-prompt" className="sr-only">
            Describe the Apex change or test scenario
          </label>
          <textarea
            id="ai-apex-prompt"
            rows={2}
            value={promptInput}
            onChange={(e) => onChangePromptInput(e.target.value)}
            placeholder={
              mode === 'generate-tests'
                ? 'Optional: Specify edge cases or 200-record bulk test focus...'
                : mode === 'autocomplete'
                  ? 'Describe the helper method or SOQL block to complete...'
                  : 'Ask to bulkify loops, enforce WITH USER_MODE, or refactor...'
            }
            className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600 resize-none"
          />

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {mode === 'autocomplete' ? 'Fast completion' : 'Deep thinking enabled'}
            </span>
            <button
              type="submit"
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
            >
              {isLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : mode === 'generate-tests' ? (
                <FlaskConical className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Wand2 className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>
                {isLoading
                  ? 'Analyzing...'
                  : mode === 'generate-tests'
                    ? 'Generate @isTest'
                    : mode === 'autocomplete'
                      ? 'Complete Code'
                      : 'Run Deep Audit'}
              </span>
            </button>
          </div>
        </form>

        {/* One-Click Developer Actions */}
        <div className="flex flex-wrap gap-1.5 pt-1">
          <button
            type="button"
            disabled={isLoading}
            onClick={() => {
              onChangeMode('bulkify');
              onRequestSuggestion(
                'Eliminate all SOQL/DML inside loops using Set<Id> and Map<Id, SObject>, add WITH USER_MODE, and preserve method signatures.',
                'bulkify'
              );
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-sky-400 rounded-md transition-colors"
          >
            <Zap className="w-3 h-3 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <span>Bulkify Loops ({diagnostics.filter((d) => d.severity === 'error').length})</span>
          </button>

          <button
            type="button"
            disabled={isLoading}
            onClick={() => {
              onChangeMode('bulkify');
              onRequestSuggestion(
                'Perform a full Salesforce CRUD/FLS and sharing security audit and harden all SOQL/DML statements.',
                'deep-audit'
              );
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-sky-400 rounded-md transition-colors"
          >
            <ShieldAlert className="w-3 h-3 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <span>Security Audit</span>
          </button>

          <button
            type="button"
            disabled={isLoading}
            onClick={() => {
              onChangeMode('generate-tests');
              onRequestGenerateTests();
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-sky-400 rounded-md transition-colors"
          >
            <FlaskConical className="w-3 h-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span>Auto-Test 200 Rows</span>
          </button>

          {activeFile.kind !== 'test' && (
            <button
              type="button"
              disabled={isLoading}
              onClick={handleCreateInstantStub}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-sky-400 rounded-md transition-colors"
            >
              <ShieldCheck className="w-3 h-3 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>
                {integrationDetection.recommendedStubKind === 'query-locator'
                  ? 'Stub QueryLocator'
                  : integrationDetection.recommendedStubKind === 'batch-with-callout'
                    ? 'Stub Batch + Callout'
                    : 'Stub HttpCalloutMock'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Results Area */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {appliedBanner && (
          <div
            role="status"
            className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg"
          >
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{appliedBanner}</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="p-3 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-lg"
          >
            <div className="font-semibold mb-0.5">AI Request Error</div>
            <p>{error}</p>
          </div>
        )}

        {isLoading && (
          <div className="space-y-3" aria-live="polite">
            <div className="h-4 w-3/4 bg-slate-200 dark:bg-slate-800 rounded animate-pulse" />
            <div className="h-3 w-full bg-slate-200 dark:bg-slate-800 rounded animate-pulse" />
            <div className="h-3 w-5/6 bg-slate-200 dark:bg-slate-800 rounded animate-pulse" />
            <div className="h-28 w-full bg-slate-200 dark:bg-slate-800 rounded animate-pulse" />
          </div>
        )}

        {!isLoading && mode !== 'generate-tests' && suggestion && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span>Suggestion Ready</span>
              <span className="font-mono">{suggestion.modelUsed}</span>
            </div>

            <p className="text-xs leading-relaxed text-slate-800 dark:text-slate-200">
              {suggestion.summary}
            </p>

            <div className="p-2.5 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-xs">
              <div className="font-semibold text-slate-900 dark:text-slate-100 mb-1">
                Governor Limit Impact
              </div>
              <p className="text-slate-600 dark:text-slate-400">{suggestion.governorImpact}</p>
            </div>

            {suggestion.changes.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Applied Changes
                </h3>
                <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-400 list-disc pl-4">
                  {suggestion.changes.map((c, idx) => (
                    <li key={idx}>{c}</li>
                  ))}
                </ul>
              </div>
            )}

            <button
              type="button"
              onClick={triggerApplyCode}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors"
            >
              <span>Apply to {activeFile.name}</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {!isLoading && mode === 'generate-tests' && generatedTests && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                {generatedTests.testClassName}.cls
              </span>
              <span className="font-mono">{generatedTests.modelUsed}</span>
            </div>

            <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
              {generatedTests.coverageNotes}
            </p>

            {generatedTests.testCases.length > 0 && (
              <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-400 list-disc pl-4">
                {generatedTests.testCases.map((tc, idx) => (
                  <li key={idx}>{tc}</li>
                ))}
              </ul>
            )}

            <pre className="max-h-56 overflow-auto p-2.5 text-[11px] font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200">
              {generatedTests.testCode}
            </pre>

            <button
              type="button"
              onClick={triggerApplyTests}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
            >
              <span>Save Test Class & Run Suite</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {!isLoading && !error && !suggestion && !generatedTests && (
          <div className="text-xs text-slate-500 dark:text-slate-400 space-y-2 py-2">
            <p className="font-medium text-slate-700 dark:text-slate-300">
              Ready to analyze {activeFile.name}
            </p>
            <p>
              Use Deep Audit for governor-limit bulkification and security reviews, Quick Assist for
              fast code completions, or Gen Tests to synthesize a 200-record @isTest suite.
            </p>
          </div>
        )}
      </div>
    </aside>
  );
}

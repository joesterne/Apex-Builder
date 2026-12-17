import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Database,
  ExternalLink,
  FileCode2,
  FlaskConical,
  Layers,
  Play,
  RotateCcw,
} from 'lucide-react';
import { validateApexIdentifier } from '../lib/apexFormatter';
import {
  buildTestDataFactoryApexFiles,
  DEFAULT_TEST_DATA_FACTORY_OPTIONS,
  generateApexTestDataFactory,
  type TestDataFactoryOptions,
} from '../lib/testDataFactoryGenerator';
import type { ApexFile } from '../lib/apexTypes';

interface TestDataFactoryPanelProps {
  existingFiles: ApexFile[];
  onSaveFactoryAndRun: (factoryFile: ApexFile, testFile: ApexFile) => string | void;
  onSaveFactoryOnly: (factoryFile: ApexFile, openInEditor?: boolean) => string | void;
}

type PreviewFileKind = 'factory' | 'test';

const BULK_SIZE_PRESETS = [50, 200, 500] as const;

const OPPORTUNITY_STAGES = [
  'Prospecting',
  'Qualification',
  'Needs Analysis',
  'Value Proposition',
  'Proposal/Price Quote',
  'Negotiation/Review',
  'Closed Won',
] as const;

export function TestDataFactoryPanel({
  existingFiles,
  onSaveFactoryAndRun,
  onSaveFactoryOnly,
}: TestDataFactoryPanelProps) {
  const [options, setOptions] = useState<TestDataFactoryOptions>(DEFAULT_TEST_DATA_FACTORY_OPTIONS);
  const [previewKind, setPreviewKind] = useState<PreviewFileKind>('factory');
  const [copiedCode, setCopiedCode] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const rawClassName = options.className.replace(/\.cls$/i, '').trim();
  const classNameValidation = useMemo(
    () => validateApexIdentifier(rawClassName || ''),
    [rawClassName]
  );

  const generated = useMemo(() => generateApexTestDataFactory(options), [options]);

  const activeCode =
    previewKind === 'factory' ? generated.factoryCode : generated.testCode;
  const activeFileName =
    previewKind === 'factory' ? generated.factoryFileName : generated.testFileName;
  const activeLineCount = useMemo(() => activeCode.split(/\r?\n/).length, [activeCode]);

  const workspaceHasFactory = existingFiles.some(
    (f) => f.name.toLowerCase() === generated.factoryFileName.toLowerCase()
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Clipboard API unavailable in restricted headless contexts
    }
  };

  const handleSaveUtility = (openInEditor: boolean) => {
    const { factoryFile } = buildTestDataFactoryApexFiles(options);
    onSaveFactoryOnly(factoryFile, openInEditor);
    if (!openInEditor) {
      setSavedNotice(`Saved ${factoryFile.name} to workspace`);
      window.setTimeout(() => setSavedNotice(null), 2200);
    }
  };

  const handleSaveAndRunTests = () => {
    const { factoryFile, testFile } = buildTestDataFactoryApexFiles(options);
    onSaveFactoryAndRun(factoryFile, testFile);
  };

  const updateOption = <K extends keyof TestDataFactoryOptions>(
    key: K,
    value: TestDataFactoryOptions[K]
  ) => {
    setOptions((prev) => ({ ...prev, [key]: value }));
  };

  const methodCount = useMemo(() => {
    const baseMethods = 9; // single + list + parent-linked helpers across Account, Contact, Opportunity
    const overrideCount = options.includeFieldOverrides ? 3 : 0;
    const hierarchyCount = options.includeHierarchyHelper ? 1 : 0;
    return baseMethods + overrideCount + hierarchyCount;
  }, [options.includeFieldOverrides, options.includeHierarchyHelper]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left Configuration Column */}
      <div className="lg:col-span-5 space-y-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Apex Test Data Factory Builder
              </h2>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                Generate a bulkified <span className="font-mono">@isTest</span> factory for
                Account, Contact, and Opportunity hierarchies.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOptions(DEFAULT_TEST_DATA_FACTORY_OPTIONS)}
              title="Reset factory configuration to defaults"
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-colors shrink-0"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Reset</span>
            </button>
          </div>

          {/* Class Name & Bulk Size */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div>
              <label
                htmlFor="factory-class-name"
                className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
              >
                Factory Class Name
              </label>
              <input
                id="factory-class-name"
                type="text"
                value={options.className}
                onChange={(e) => updateOption('className', e.target.value)}
                spellCheck={false}
                placeholder="TestDataFactory"
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
              {!classNameValidation.valid && (
                <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
                  {classNameValidation.error} Falling back to{' '}
                  <span className="font-mono">TestDataFactory</span>.
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="factory-bulk-size"
                className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
              >
                Default Bulk Size (1–2000)
              </label>
              <input
                id="factory-bulk-size"
                type="number"
                min={1}
                max={2000}
                value={options.defaultBulkSize}
                onChange={(e) =>
                  updateOption(
                    'defaultBulkSize',
                    Math.max(1, Math.min(2000, Number(e.target.value) || 200))
                  )
                }
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
            </div>
          </div>

          {/* Bulk Count Quick Presets */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
              Bulk Load Presets
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {BULK_SIZE_PRESETS.map((preset) => {
                const active = options.defaultBulkSize === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => updateOption('defaultBulkSize', preset)}
                    className={`px-2.5 py-1 text-[11px] font-mono tabular-nums rounded-md transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-sky-600 text-white font-semibold'
                        : 'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {preset} rows
                  </button>
                );
              })}
            </div>
          </div>

          {/* Default SObject Field Values */}
          <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
              <Database className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>Default SObject Fixture Values</span>
            </div>

            <div>
              <label
                htmlFor="factory-default-industry"
                className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
              >
                Account.Industry Default
              </label>
              <input
                id="factory-default-industry"
                type="text"
                value={options.defaultIndustry}
                onChange={(e) => updateOption('defaultIndustry', e.target.value)}
                placeholder="Technology"
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="factory-opp-stage"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                >
                  Opportunity.StageName
                </label>
                <select
                  id="factory-opp-stage"
                  value={options.defaultOpportunityStage}
                  onChange={(e) => updateOption('defaultOpportunityStage', e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-600"
                >
                  {OPPORTUNITY_STAGES.map((stage) => (
                    <option key={stage} value={stage}>
                      {stage}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="factory-close-offset"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                >
                  CloseDate Offset (Days)
                </label>
                <input
                  id="factory-close-offset"
                  type="number"
                  min={1}
                  max={3650}
                  value={options.closeDateDaysOffset}
                  onChange={(e) =>
                    updateOption(
                      'closeDateDaysOffset',
                      Math.max(1, Math.min(3650, Number(e.target.value) || 30))
                    )
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-600"
                />
              </div>
            </div>
          </div>

          {/* Security & Utility Pattern Toggles */}
          <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
              <Layers className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span>Apex Capabilities & DML Mode</span>
            </div>

            <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={options.enforceUserMode}
                onChange={(e) => updateOption('enforceUserMode', e.target.checked)}
                className="mt-0.5 rounded border-slate-300 dark:border-slate-700 text-sky-600 focus:ring-sky-600"
              />
              <span>
                Enforce <span className="font-mono font-semibold">AccessLevel.USER_MODE</span> on
                bulk <span className="font-mono">Database.insert</span> calls
              </span>
            </label>

            <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={options.includeFieldOverrides}
                onChange={(e) => updateOption('includeFieldOverrides', e.target.checked)}
                className="mt-0.5 rounded border-slate-300 dark:border-slate-700 text-sky-600 focus:ring-sky-600"
              />
              <span>
                Include <span className="font-mono">Map&lt;Schema.SObjectField, Object&gt;</span>{' '}
                field-override overloads
              </span>
            </label>

            <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={options.includeHierarchyHelper}
                onChange={(e) => updateOption('includeHierarchyHelper', e.target.checked)}
                className="mt-0.5 rounded border-slate-300 dark:border-slate-700 text-sky-600 focus:ring-sky-600"
              />
              <span>
                Include <span className="font-mono">createAccountHierarchy</span> (
                <span className="font-mono">AccountBundle</span>) parent-child helper
              </span>
            </label>
          </div>
        </div>

        {/* Summary Card */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Generated API Surface
          </div>
          <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400 space-y-1">
            <div>
              {methodCount} factory methods · Single DML list insert per call ·{' '}
              <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                Bulk-Safe (0 SOQL/DML in loops)
              </span>
            </div>
            <div className="truncate">
              Entities: Account · Contact (standalone &amp; per-Account) · Opportunity
            </div>
          </div>
        </div>
      </div>

      {/* Right Preview & Workspace Action Column */}
      <div className="lg:col-span-7 space-y-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {/* Header & Actions */}
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              {previewKind === 'factory' ? (
                <FileCode2
                  className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0"
                  aria-hidden="true"
                />
              ) : (
                <FlaskConical
                  className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0"
                  aria-hidden="true"
                />
              )}
              <span className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                {activeFileName}
              </span>
              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                · {activeLineCount} lines
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap"
              >
                {copiedCode ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{copiedCode ? 'Copied' : 'Copy Code'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleSaveUtility(false)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap"
              >
                <span>
                  {workspaceHasFactory ? 'Update Factory Class' : 'Save Factory Class'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleSaveUtility(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 hover:bg-sky-50 dark:hover:bg-sky-950/60 rounded-md transition-colors whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Save &amp; Edit</span>
              </button>

              <button
                type="button"
                onClick={handleSaveAndRunTests}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md transition-colors whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Save Factory + Run Bulk Tests</span>
              </button>
            </div>
          </div>

          {/* File Preview Tab Bar + Feedback Notice */}
          <div className="px-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-5">
              <button
                type="button"
                onClick={() => setPreviewKind('factory')}
                className={`py-2 text-xs font-mono font-medium border-b-2 transition-colors ${
                  previewKind === 'factory'
                    ? 'border-sky-600 text-slate-900 dark:text-slate-100'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {generated.factoryFileName}
              </button>
              <button
                type="button"
                onClick={() => setPreviewKind('test')}
                className={`py-2 text-xs font-mono font-medium border-b-2 transition-colors ${
                  previewKind === 'test'
                    ? 'border-sky-600 text-slate-900 dark:text-slate-100'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {generated.testFileName} (Verification Suite)
              </button>
            </div>

            {savedNotice && (
              <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 py-1">
                {savedNotice}
              </div>
            )}
          </div>

          {/* Monospace Apex Source Preview */}
          <pre
            data-testid="factory-code-preview"
            className="p-4 text-xs font-mono leading-relaxed text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-950 overflow-auto max-h-[540px]"
          >
            {activeCode}
          </pre>
        </div>
      </div>
    </div>
  );
}

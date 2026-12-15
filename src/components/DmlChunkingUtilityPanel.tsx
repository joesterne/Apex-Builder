import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Database,
  FilePlus2,
  Sliders,
  Sparkles,
} from 'lucide-react';
import {
  analyzeDmlChunkPlan,
  DEFAULT_DML_CHUNK_CONFIG,
  generateDmlChunkingApex,
  generateDmlChunkingTestApex,
  recommendSafeDmlChunkConfig,
  type DmlAccessLevel,
  type DmlChunkConfig,
  type DmlChunkOperation,
  type DmlSharingMode,
  type DmlTxExecutionMode,
} from '../lib/dmlChunking';
import type { ApexFile } from '../lib/apexTypes';

interface DmlChunkingUtilityPanelProps {
  onSaveGeneratedFiles: (utilityFile: ApexFile, testFile?: ApexFile) => void;
}

type CodePreviewTab = 'utility' | 'test';

const CHUNK_PRESETS: Array<{ label: string; patch: Partial<DmlChunkConfig> }> = [
  {
    label: '25k Update (Sync -> Queueable)',
    patch: {
      className: 'DmlBatchChunker',
      sobjectType: 'Account',
      operation: 'update',
      totalRecords: 25000,
      chunkSize: 200,
      txExecutionMode: 'synchronous',
      allOrNone: false,
      accessLevel: 'USER_MODE',
    },
  },
  {
    label: '50k Batch Upsert (2k Scope)',
    patch: {
      className: 'OpportunityBulkUpserter',
      sobjectType: 'Opportunity',
      operation: 'upsert',
      externalIdField: 'ERP_External_Id__c',
      totalRecords: 50000,
      chunkSize: 2000,
      txExecutionMode: 'batch-apex',
      allOrNone: false,
      accessLevel: 'USER_MODE',
    },
  },
  {
    label: '4,000 Safe Sync Insert',
    patch: {
      className: 'ContactSyncChunker',
      sobjectType: 'Contact',
      operation: 'insert',
      totalRecords: 4000,
      chunkSize: 200,
      txExecutionMode: 'synchronous',
      allOrNone: false,
      accessLevel: 'USER_MODE',
    },
  },
];

export function DmlChunkingUtilityPanel({
  onSaveGeneratedFiles,
}: DmlChunkingUtilityPanelProps) {
  const [config, setConfig] = useState<DmlChunkConfig>(DEFAULT_DML_CHUNK_CONFIG);
  const [previewTab, setPreviewTab] = useState<CodePreviewTab>('utility');
  const [copiedCode, setCopiedCode] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const plan = useMemo(() => analyzeDmlChunkPlan(config), [config]);
  const utilityCode = useMemo(() => generateDmlChunkingApex(config), [config]);
  const testCode = useMemo(() => generateDmlChunkingTestApex(config), [config]);

  const activeCode = previewTab === 'test' ? testCode : utilityCode;
  const cleanClassName = config.className.replace(/[^A-Za-z0-9_]/g, '') || 'DmlBatchChunker';

  const handleAutoTune = () => {
    setConfig((prev) => recommendSafeDmlChunkConfig(prev));
  };

  const handleCopyCode = () => {
    navigator.clipboard?.writeText(activeCode);
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1600);
  };

  const handleSaveToWorkspace = (includeTest: boolean) => {
    const now = new Date().toISOString();
    const utilityFile: ApexFile = {
      id: `${cleanClassName.toLowerCase()}-${Date.now()}`,
      name: `${cleanClassName}.cls`,
      kind: 'class',
      apiVersion: '62.0',
      code: utilityCode,
      updatedAt: now,
    };

    const testFile: ApexFile | undefined = includeTest
      ? {
          id: `${cleanClassName.toLowerCase()}test-${Date.now() + 1}`,
          name: `${cleanClassName}Test.cls`,
          kind: 'test',
          apiVersion: '62.0',
          targetFileId: utilityFile.id,
          code: testCode,
          updatedAt: now,
        }
      : undefined;

    onSaveGeneratedFiles(utilityFile, testFile);
    setSavedNotice(
      includeTest
        ? `Saved ${utilityFile.name} & ${testFile?.name}`
        : `Saved ${utilityFile.name}`
    );
    window.setTimeout(() => setSavedNotice(null), 2200);
  };

  const riskTextColor =
    plan.risk === 'Limit Exceeded'
      ? 'text-red-600 dark:text-red-400'
      : plan.risk === 'Warning'
        ? 'text-amber-600 dark:text-amber-400'
        : 'text-emerald-700 dark:text-emerald-400';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Column: Config & Governor Limit Telemetry */}
      <div className="lg:col-span-5 space-y-5">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Sliders className="w-4 h-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>DML Batch Chunking Configuration</span>
            </h2>
          </div>

          {/* Scenario Presets */}
          <div className="flex flex-wrap gap-1.5">
            {CHUNK_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => setConfig((prev) => ({ ...prev, ...preset.patch }))}
                className="px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-sky-950/50 hover:text-sky-700 dark:hover:text-sky-300 rounded-md transition-colors"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="chunk-class-name"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Apex Class Name
              </label>
              <input
                id="chunk-class-name"
                type="text"
                value={config.className}
                onChange={(e) => setConfig((p) => ({ ...p, className: e.target.value }))}
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="chunk-sobject-type"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Target SObject
              </label>
              <input
                id="chunk-sobject-type"
                type="text"
                value={config.sobjectType}
                onChange={(e) => setConfig((p) => ({ ...p, sobjectType: e.target.value }))}
                placeholder="Account"
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="chunk-dml-op"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                DML Operation
              </label>
              <select
                id="chunk-dml-op"
                value={config.operation}
                onChange={(e) =>
                  setConfig((p) => ({ ...p, operation: e.target.value as DmlChunkOperation }))
                }
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
              >
                <option value="insert">Database.insert</option>
                <option value="update">Database.update</option>
                <option value="upsert">Database.upsert</option>
                <option value="delete">Database.delete</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="chunk-exec-mode"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Execution Strategy
              </label>
              <select
                id="chunk-exec-mode"
                value={config.txExecutionMode}
                onChange={(e) =>
                  setConfig((p) => ({
                    ...p,
                    txExecutionMode: e.target.value as DmlTxExecutionMode,
                  }))
                }
                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
              >
                <option value="synchronous">Synchronous Loop Chunks</option>
                <option value="queueable-chain">Queueable Self-Chaining</option>
                <option value="batch-apex">Database.Batchable</option>
              </select>
            </div>

            {config.operation === 'upsert' && (
              <div className="sm:col-span-2">
                <label
                  htmlFor="chunk-external-id"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Upsert External ID Field
                </label>
                <input
                  id="chunk-external-id"
                  type="text"
                  value={config.externalIdField || ''}
                  onChange={(e) => setConfig((p) => ({ ...p, externalIdField: e.target.value }))}
                  placeholder="External_Id__c"
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="chunk-total-records"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Expected Total Records
              </label>
              <input
                id="chunk-total-records"
                type="number"
                min={1}
                max={500000}
                value={config.totalRecords}
                onChange={(e) =>
                  setConfig((p) => ({
                    ...p,
                    totalRecords: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="chunk-batch-size"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Batch Chunk Size
              </label>
              <input
                id="chunk-batch-size"
                type="number"
                min={1}
                max={10000}
                value={config.chunkSize}
                onChange={(e) =>
                  setConfig((p) => ({
                    ...p,
                    chunkSize: Math.max(1, Number(e.target.value) || 1),
                  }))
                }
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 mr-1">
              Quick Sizes:
            </span>
            {[200, 500, 1000, 2000].map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => setConfig((p) => ({ ...p, chunkSize: sz }))}
                className={`px-2 py-0.5 text-[11px] font-mono tabular-nums rounded border transition-colors ${
                  config.chunkSize === sz
                    ? 'border-sky-600 text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/50'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {sz}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <label
                htmlFor="chunk-access-level"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                FLS / CRUD Mode
              </label>
              <select
                id="chunk-access-level"
                value={config.accessLevel}
                onChange={(e) =>
                  setConfig((p) => ({ ...p, accessLevel: e.target.value as DmlAccessLevel }))
                }
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
              >
                <option value="USER_MODE">AccessLevel.USER_MODE</option>
                <option value="SYSTEM_MODE">AccessLevel.SYSTEM_MODE</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="chunk-sharing-mode"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Class Sharing
              </label>
              <select
                id="chunk-sharing-mode"
                value={config.sharingMode}
                onChange={(e) =>
                  setConfig((p) => ({ ...p, sharingMode: e.target.value as DmlSharingMode }))
                }
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
              >
                <option value="with sharing">with sharing</option>
                <option value="inherited sharing">inherited sharing</option>
                <option value="without sharing">without sharing</option>
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={!config.allOrNone}
              onChange={(e) => setConfig((p) => ({ ...p, allOrNone: !e.target.checked }))}
              className="rounded border-slate-300 dark:border-slate-700 text-sky-600 focus:ring-sky-500"
            />
            <span>Allow partial success (allOrNone = false) &amp; collect per-record errors</span>
          </label>
        </section>

        {/* Live Governor Limit Analysis */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2">
              {plan.risk === 'Limit Exceeded' ? (
                <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" aria-hidden="true" />
              ) : plan.risk === 'Warning' ? (
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
              )}
              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Governor Limit Headroom
              </span>
              <span className={`font-mono text-xs font-semibold ${riskTextColor}`}>
                {plan.risk}
              </span>
            </div>

            <button
              type="button"
              onClick={handleAutoTune}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md transition-colors whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Auto-Tune Safe Limits</span>
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Total Chunks</div>
              <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {plan.totalChunks}
              </div>
            </div>
            <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Transactions</div>
              <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {plan.transactionsRequired}
              </div>
            </div>
            <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Est. CPU / Tx</div>
              <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {plan.estimatedCpuPerTxMs}ms
              </div>
            </div>
          </div>

          {/* Utilization Bars */}
          <div className="space-y-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                <span className="font-sans text-slate-600 dark:text-slate-400">
                  DML Rows / Transaction
                </span>
                <span
                  className={
                    plan.rowsPerTx > plan.dmlRowLimit
                      ? 'text-red-600 dark:text-red-400 font-semibold'
                      : 'text-slate-900 dark:text-slate-100 font-semibold'
                  }
                >
                  {plan.rowsPerTx.toLocaleString()} / {plan.dmlRowLimit.toLocaleString()} (
                  {plan.dmlRowUtilizationPercent}%)
                </span>
              </div>
              <div className="h-2 w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    plan.rowsPerTx > plan.dmlRowLimit
                      ? 'bg-red-600'
                      : plan.dmlRowUtilizationPercent >= 75
                        ? 'bg-amber-500'
                        : 'bg-emerald-500'
                  }`}
                  style={{ width: `${Math.min(100, plan.dmlRowUtilizationPercent)}%` }}
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                <span className="font-sans text-slate-600 dark:text-slate-400">
                  DML Statements / Transaction
                </span>
                <span
                  className={
                    plan.dmlStatementsPerTx > plan.dmlStatementLimit
                      ? 'text-red-600 dark:text-red-400 font-semibold'
                      : 'text-slate-900 dark:text-slate-100 font-semibold'
                  }
                >
                  {plan.dmlStatementsPerTx} / {plan.dmlStatementLimit} ({plan.dmlStmtUtilizationPercent}%)
                </span>
              </div>
              <div className="h-2 w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    plan.dmlStatementsPerTx > plan.dmlStatementLimit
                      ? 'bg-red-600'
                      : plan.dmlStmtUtilizationPercent >= 75
                        ? 'bg-amber-500'
                        : 'bg-sky-600'
                  }`}
                  style={{ width: `${Math.min(100, plan.dmlStmtUtilizationPercent)}%` }}
                />
              </div>
            </div>
          </div>

          {plan.warnings.length > 0 && (
            <div className="space-y-1.5 pt-1">
              {plan.warnings.map((w, idx) => (
                <div
                  key={idx}
                  className="p-2.5 text-xs bg-red-50/70 dark:bg-red-950/30 border border-red-200 dark:border-red-900/70 text-red-800 dark:text-red-200 rounded-lg"
                >
                  {w}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Right Column: Generated Apex Code Preview + Workspace Injection */}
      <div className="lg:col-span-7">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => setPreviewTab('utility')}
                className={`pb-1 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
                  previewTab === 'utility'
                    ? 'border-sky-600 text-slate-900 dark:text-slate-100'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {cleanClassName}.cls
              </button>
              <button
                type="button"
                onClick={() => setPreviewTab('test')}
                className={`pb-1 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
                  previewTab === 'test'
                    ? 'border-sky-600 text-slate-900 dark:text-slate-100'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {cleanClassName}Test.cls (@isTest)
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopyCode}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors"
              >
                {copiedCode ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{copiedCode ? 'Copied' : 'Copy Apex'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleSaveToWorkspace(false)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 hover:bg-sky-50 dark:hover:bg-sky-950/60 rounded-md transition-colors"
              >
                <Database className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add Class</span>
              </button>

              <button
                type="button"
                onClick={() => handleSaveToWorkspace(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md transition-colors"
              >
                <FilePlus2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Save Class + @isTest</span>
              </button>
            </div>
          </div>

          {savedNotice && (
            <div className="px-4 py-2 bg-emerald-50 dark:bg-emerald-950/40 border-b border-emerald-200 dark:border-emerald-900/70 text-xs font-medium text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{savedNotice}</span>
            </div>
          )}

          <pre className="p-4 text-xs font-mono leading-relaxed bg-slate-950 text-slate-100 overflow-x-auto max-h-[600px] overflow-y-auto">
            {activeCode}
          </pre>
        </section>
      </div>
    </div>
  );
}

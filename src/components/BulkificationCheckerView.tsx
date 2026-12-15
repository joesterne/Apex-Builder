import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  FlaskConical,
  Layers,
  Sparkles,
} from 'lucide-react';
import { DmlChunkingUtilityPanel } from './DmlChunkingUtilityPanel';
import { checkFileBulkification } from '../lib/bulkificationChecker';
import type {
  ApexFile,
  BulkFileStatus,
  BulkificationCategory,
  BulkificationFinding,
  WorkspaceBulkificationSummary,
} from '../lib/apexTypes';

interface BulkificationCheckerViewProps {
  files: ApexFile[];
  summary: WorkspaceBulkificationSummary;
  onJumpToSource: (fileId: string, line: number) => void;
  onBulkifyFileWithAi: (fileId: string, detailPrompt?: string) => void;
  onSaveChunkingFiles: (utilityFile: ApexFile, testFile?: ApexFile) => void;
}

type CategoryFilter = 'all' | BulkificationCategory;
type BulkCheckerTab = 'audit' | 'chunker';

const SANDBOX_PRESETS: Array<{ label: string; code: string }> = [
  {
    label: 'DML in Loop + Trigger[0]',
    code: `trigger CaseAutoAssignTrigger on Case (after insert) {
    Case primaryCase = Trigger.new[0];
    for (Case c : Trigger.new) {
        c.Status = 'Working';
        update c;
    }
}`,
  },
  {
    label: 'Nested Loop O(N²) + List.contains()',
    code: `public with sharing class ContactSyncHelper {
    public static void linkContacts(List<Account> accList, List<Contact> conList, List<Id> vipIds) {
        for (Account acc : accList) {
            for (Contact con : conList) {
                if (vipIds.contains(con.Id) && con.AccountId == acc.Id) {
                    con.Description = acc.Name;
                }
            }
        }
    }
}`,
  },
  {
    label: 'Bulkified Set & Map Pattern',
    code: `public with sharing class OrderFulfillmentService {
    public static void stampOwners(List<Order> orders, Map<Id, Account> accountMap) {
        List<Order> toUpdate = new List<Order>();
        for (Order ord : orders) {
            Account parentAcc = accountMap.get(ord.AccountId);
            if (parentAcc != null) {
                toUpdate.add(new Order(Id = ord.Id, OwnerId = parentAcc.OwnerId));
            }
        }
        if (!toUpdate.isEmpty()) {
            update as user toUpdate;
        }
    }
}`,
  },
];

function statusColorClass(status: BulkFileStatus): string {
  if (status === 'Bulk-Safe') return 'text-emerald-700 dark:text-emerald-400';
  if (status === 'Needs Review') return 'text-amber-600 dark:text-amber-400';
  return 'text-red-600 dark:text-red-400';
}

function categoryLabel(category: BulkificationCategory): string {
  switch (category) {
    case 'dml-in-loop':
      return 'DML in Loop';
    case 'soql-in-loop':
      return 'SOQL in Loop';
    case 'non-bulkified-collection':
      return 'Collection / Trigger';
    case 'async-or-callout-in-loop':
      return 'Async / Callout';
  }
}

export function BulkificationCheckerView({
  files,
  summary,
  onJumpToSource,
  onBulkifyFileWithAi,
  onSaveChunkingFiles,
}: BulkificationCheckerViewProps) {
  const [activeTab, setActiveTab] = useState<BulkCheckerTab>('audit');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [selectedFileId, setSelectedFileId] = useState<string>('all');
  const [sandboxCode, setSandboxCode] = useState<string>(SANDBOX_PRESETS[0].code);

  const sandboxReport = useMemo(
    () =>
      checkFileBulkification({
        id: 'sandbox-snippet',
        name: 'SandboxSnippet.cls',
        kind: sandboxCode.trim().toLowerCase().startsWith('trigger ') ? 'trigger' : 'class',
        apiVersion: '62.0',
        code: sandboxCode,
        updatedAt: '',
      }),
    [sandboxCode]
  );

  const filteredFindings = useMemo(() => {
    return summary.findings.filter((f) => {
      if (categoryFilter !== 'all' && f.category !== categoryFilter) return false;
      if (selectedFileId !== 'all' && f.fileId !== selectedFileId) return false;
      return true;
    });
  }, [summary.findings, categoryFilter, selectedFileId]);

  const selectedFileObj = useMemo(
    () => files.find((f) => f.id === selectedFileId),
    [files, selectedFileId]
  );

  const handleBulkifyFinding = (finding: BulkificationFinding) => {
    onBulkifyFileWithAi(
      finding.fileId,
      `Refactor ${finding.fileName} to fix ${finding.ruleId} on line ${finding.line}: ${finding.message} Recommended pattern: ${finding.fixPattern}`
    );
  };

  return (
    <main className="flex-1 overflow-y-auto p-6 bg-slate-50 dark:bg-slate-950">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
              Bulkification &amp; Large-Volume DML
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Detect loop DML/SOQL patterns across workspace Apex files or generate governor-safe batch chunking utilities for high-volume DML operations.
            </p>
          </div>
        </div>

        {/* Sub-view Switcher */}
        <div
          role="tablist"
          aria-label="Bulkification tools"
          className="border-b border-slate-200 dark:border-slate-800 flex items-center gap-6 overflow-x-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'audit'}
            onClick={() => setActiveTab('audit')}
            className={`pb-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'audit'
                ? 'border-sky-600 text-slate-900 dark:text-slate-100'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Pattern Audit ({summary.totalFindings})
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'chunker'}
            onClick={() => setActiveTab('chunker')}
            className={`pb-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'chunker'
                ? 'border-sky-600 text-slate-900 dark:text-slate-100'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            DML Batch Chunking Utility
          </button>
        </div>

        {activeTab === 'chunker' ? (
          <DmlChunkingUtilityPanel onSaveGeneratedFiles={onSaveChunkingFiles} />
        ) : (
          <div className="space-y-6">

        {/* Workspace Summary Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div className="p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
            <div className="text-xs text-slate-500 dark:text-slate-400">Files Scanned</div>
            <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {summary.totalFilesScanned}
            </div>
            <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {summary.bulkSafeFiles} safe · {summary.filesWithIssues} flagged
            </div>
          </div>

          <div className="p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
            <div className="text-xs text-slate-500 dark:text-slate-400">DML in Loops</div>
            <div
              className={`mt-1 font-mono text-lg font-bold tabular-nums ${
                summary.dmlInLoopCount > 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {summary.dmlInLoopCount}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Limit: 150 DML/tx
            </div>
          </div>

          <div className="p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
            <div className="text-xs text-slate-500 dark:text-slate-400">SOQL in Loops</div>
            <div
              className={`mt-1 font-mono text-lg font-bold tabular-nums ${
                summary.soqlInLoopCount > 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {summary.soqlInLoopCount}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Limit: 100 queries/tx
            </div>
          </div>

          <div className="p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
            <div className="text-xs text-slate-500 dark:text-slate-400">Collection Patterns</div>
            <div
              className={`mt-1 font-mono text-lg font-bold tabular-nums ${
                summary.collectionAntiPatternCount > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {summary.collectionAntiPatternCount}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Trigger[0] / O(N²) / List
            </div>
          </div>

          <div className="p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
            <div className="text-xs text-slate-500 dark:text-slate-400">Async / Callouts</div>
            <div
              className={`mt-1 font-mono text-lg font-bold tabular-nums ${
                summary.asyncInLoopCount > 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {summary.asyncInLoopCount}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Queueable / Email / HTTP
            </div>
          </div>
        </div>

        {/* Two-Column Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: File Audit Matrix & Live Sandbox */}
          <div className="lg:col-span-5 space-y-5">
            {/* Workspace File Audit */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Layers className="w-4 h-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                  <span>Workspace Files Audit</span>
                </h2>
                {selectedFileId !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setSelectedFileId('all')}
                    className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
                  >
                    Show All Files
                  </button>
                )}
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-80 overflow-y-auto">
                {summary.fileReports.map((report) => {
                  const isSelected = selectedFileId === report.fileId;
                  return (
                    <div
                      key={report.fileId}
                      className={`p-3 flex items-center justify-between gap-3 ${
                        isSelected ? 'bg-sky-50/70 dark:bg-sky-950/30' : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedFileId((prev) =>
                            prev === report.fileId ? 'all' : report.fileId
                          )
                        }
                        className="text-left min-w-0 flex-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {report.fileName}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] font-mono tabular-nums">
                          <span className={`font-semibold ${statusColorClass(report.status)}`}>
                            {report.status}
                          </span>
                          <span aria-hidden="true" className="text-slate-400">·</span>
                          <span className="text-slate-500 dark:text-slate-400">
                            {report.findings.length}{' '}
                            {report.findings.length === 1 ? 'finding' : 'findings'}
                          </span>
                        </div>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {report.findings.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              onBulkifyFileWithAi(
                                report.fileId,
                                `Bulkify ${report.fileName} to resolve all ${report.findings.length} loop DML/SOQL and collection findings.`
                              )
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 hover:bg-sky-50 dark:hover:bg-sky-950/60 rounded transition-colors whitespace-nowrap"
                          >
                            <Sparkles className="w-3 h-3" aria-hidden="true" />
                            <span>Bulkify</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            onJumpToSource(
                              report.fileId,
                              report.findings[0]?.line || 1
                            )
                          }
                          className="px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-colors whitespace-nowrap"
                        >
                          Source
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Interactive Apex Bulkification Sandbox */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="bulkify-sandbox-input"
                  className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2"
                >
                  <FlaskConical className="w-4 h-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                  <span>Apex Snippet Sandbox</span>
                </label>
                <span className={`font-mono text-xs font-semibold ${statusColorClass(sandboxReport.status)}`}>
                  {sandboxReport.status}
                </span>
              </div>

              <textarea
                id="bulkify-sandbox-input"
                rows={8}
                value={sandboxCode}
                onChange={(e) => setSandboxCode(e.target.value)}
                spellCheck={false}
                className="w-full p-3 text-xs font-mono leading-relaxed bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600 resize-y"
              />

              <div className="flex flex-wrap gap-1.5">
                {SANDBOX_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setSandboxCode(preset.code)}
                    className="px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              {/* Sandbox Live Results */}
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                {sandboxReport.findings.length === 0 ? (
                  <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Sandbox snippet is bulk-safe (no loop DML/SOQL or collection issues).</span>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {sandboxReport.findings.map((f) => (
                      <div
                        key={f.id}
                        className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-xs space-y-1"
                      >
                        <div className="flex items-center gap-2 font-mono text-[11px]">
                          <span
                            className={
                              f.severity === 'error'
                                ? 'text-red-600 dark:text-red-400 font-semibold'
                                : 'text-amber-600 dark:text-amber-400 font-semibold'
                            }
                          >
                            {f.severity === 'error' ? 'ERROR' : 'WARNING'}
                          </span>
                          <span aria-hidden="true" className="text-slate-400">·</span>
                          <span className="text-slate-700 dark:text-slate-300 tabular-nums">
                            Line {f.line}
                          </span>
                          <span aria-hidden="true" className="text-slate-400">·</span>
                          <span className="text-slate-500 dark:text-slate-400">{f.ruleId}</span>
                        </div>
                        <div className="text-slate-900 dark:text-slate-100 font-medium">
                          {f.message}
                        </div>
                        <div className="text-slate-600 dark:text-slate-400">
                          Fix: {f.fixPattern}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right Column: Filterable Workspace Findings */}
          <div className="lg:col-span-7 space-y-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              {/* Category Filter Bar */}
              <div className="px-4 pt-3 border-b border-slate-200 dark:border-slate-800 flex items-center gap-5 overflow-x-auto">
                {(
                  [
                    ['all', `All Findings (${summary.totalFindings})`],
                    ['dml-in-loop', `DML in Loops (${summary.dmlInLoopCount})`],
                    ['soql-in-loop', `SOQL in Loops (${summary.soqlInLoopCount})`],
                    [
                      'non-bulkified-collection',
                      `Collections (${summary.collectionAntiPatternCount})`,
                    ],
                    [
                      'async-or-callout-in-loop',
                      `Async / Callout (${summary.asyncInLoopCount})`,
                    ],
                  ] as Array<[CategoryFilter, string]>
                ).map(([key, label]) => {
                  const active = categoryFilter === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setCategoryFilter(key)}
                      className={`pb-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'border-sky-600 text-slate-900 dark:text-slate-100'
                          : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              {selectedFileObj && (
                <div className="px-4 py-2 bg-sky-50/70 dark:bg-sky-950/30 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-700 dark:text-slate-300">
                    Filtered to{' '}
                    <span className="font-mono font-semibold">{selectedFileObj.name}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedFileId('all')}
                    className="font-medium text-sky-700 dark:text-sky-300 hover:underline"
                  >
                    Clear file filter
                  </button>
                </div>
              )}

              {/* Findings List */}
              {filteredFindings.length === 0 ? (
                <div className="p-8 text-center space-y-2">
                  <CheckCircle2
                    className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mx-auto"
                    aria-hidden="true"
                  />
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    No bulkification violations match the current filter
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    All scanned classes and triggers in this selection avoid loop DML, loop SOQL,
                    and non-bulkified collection patterns.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredFindings.map((finding) => {
                    const isError = finding.severity === 'error';
                    return (
                      <article key={finding.id} className="p-4 space-y-2.5">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="flex items-start gap-2.5 min-w-0">
                            {isError ? (
                              <AlertCircle
                                className="w-4 h-4 text-red-600 dark:text-red-400 mt-0.5 shrink-0"
                                aria-hidden="true"
                              />
                            ) : (
                              <AlertTriangle
                                className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0"
                                aria-hidden="true"
                              />
                            )}
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono">
                                <span className="font-semibold text-slate-900 dark:text-slate-100">
                                  {finding.fileName}
                                  <span className="tabular-nums font-normal text-slate-500 dark:text-slate-400">
                                    :{finding.line}
                                  </span>
                                </span>
                                <span aria-hidden="true" className="text-slate-400">·</span>
                                <span
                                  className={
                                    isError
                                      ? 'font-semibold text-red-600 dark:text-red-400'
                                      : 'font-semibold text-amber-600 dark:text-amber-400'
                                  }
                                >
                                  {finding.ruleId}
                                </span>
                                <span aria-hidden="true" className="text-slate-400">·</span>
                                <span className="text-slate-500 dark:text-slate-400 font-sans">
                                  {categoryLabel(finding.category)}
                                </span>
                              </div>

                              <p className="mt-1 text-xs font-medium text-slate-900 dark:text-slate-100">
                                {finding.message}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => onJumpToSource(finding.fileId, finding.line)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-colors whitespace-nowrap"
                            >
                              <span>Jump to Line</span>
                              <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                            </button>

                            <button
                              type="button"
                              onClick={() => handleBulkifyFinding(finding)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 hover:bg-sky-50 dark:hover:bg-sky-950/60 rounded transition-colors whitespace-nowrap"
                            >
                              <Sparkles className="w-3 h-3" aria-hidden="true" />
                              <span>Bulkify with AI</span>
                            </button>
                          </div>
                        </div>

                        <pre className="p-2.5 text-[11px] font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 overflow-x-auto">
                          {finding.codeSnippet}
                        </pre>

                        <p className="text-xs text-slate-600 dark:text-slate-400">
                          <span className="font-semibold text-slate-700 dark:text-slate-300">
                            Recommended pattern:{' '}
                          </span>
                          {finding.fixPattern}
                        </p>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
          </div>
        )}
      </div>
    </main>
  );
}

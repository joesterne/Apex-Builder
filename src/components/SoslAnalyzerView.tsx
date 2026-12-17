import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FilePlus2,
  Flame,
  Info,
  Layers,
  Loader2,
  SearchCode,
  ShieldAlert,
} from 'lucide-react';
import {
  analyzeSoslStatic,
  extractAllWorkspaceSosl,
  type ExtractedSoslQuery,
  type SoslBindingMode,
  type SoslFindingCategory,
} from '../lib/soslAnalyzer';
import type {
  ApexFile,
  SoslAiAnalysisResponse,
  SoslRiskLevel,
  SoslSearchCostTier,
} from '../lib/apexTypes';

interface SoslAnalyzerViewProps {
  files: ApexFile[];
  onJumpToSource: (fileId: string, line: number) => void;
  onAddSampleSoslFile: () => void;
}

const SOSL_PRESETS = [
  {
    label: 'Cartesian Loop + Multi-Object Fan-Out',
    code: `public with sharing class GlobalSearchService {
    @AuraEnabled(cacheable=true)
    public static List<Account> searchWorkspace(String userInput) {
        String sosl = 'FIND \\'*' + userInput + '*\\' IN ALL FIELDS RETURNING ' +
            'Account(Id, Name, Owner.Profile.Name), ' +
            'Contact(Id, Email, Account.Owner.Name), ' +
            'Opportunity(Id, StageName, Account.Name), ' +
            'Case(Id, Subject, Contact.Email)';
        List<List<SObject>> searchResults = Search.query(sosl);
        List<Account> accounts = (List<Account>) searchResults[0];
        List<Contact> contacts = (List<Contact>) searchResults[1];
        for (Account acc : accounts) {
            for (Contact con : contacts) {
                if (con.AccountId == acc.Id) {
                    System.debug(acc.Name + ':' + con.Email);
                }
            }
        }
        return accounts;
    }
}`,
  },
  {
    label: 'SOSL Injection (Raw Concat)',
    code: `String q = 'FIND \\'' + rawUserInput + '*\\' IN ALL FIELDS RETURNING Account(Id, Name), Contact(Id, Email), Lead(Id, Company)';
List<List<SObject>> hits = Search.query(q);`,
  },
  {
    label: 'Expensive Wildcard + OR Fan-Out',
    code: `[FIND '*a* OR *corp*'
 IN ALL FIELDS
 RETURNING Account(Id, Name, Owner.Profile.Name, Parent.Owner.Email),
           Contact(Id, Email, Account.Name, ReportsTo.Email)
 WITH SPELL_CORRECTION = true]`,
  },
  {
    label: 'Safe Scoped Static Bind',
    code: `public with sharing class SafeAccountSearch {
    public static List<List<SObject>> lookup(String rawInput) {
        String clean = rawInput.trim().replaceAll('[?&|!{}\\\\[\\\\]()^~*:\\\\"\\\\\\'+\\\\-\\\\\\\\]', '');
        String wildcard = clean + '*';
        return [
            FIND :wildcard
            IN NAME FIELDS
            RETURNING Account(Id, Name WHERE IsDeleted = false LIMIT 50)
            WITH USER_MODE
            LIMIT 50
        ];
    }
}`,
  },
];

function riskColorClass(risk: SoslRiskLevel): string {
  if (risk === 'Low') return 'text-emerald-700 dark:text-emerald-400';
  if (risk === 'Medium') return 'text-amber-600 dark:text-amber-400';
  return 'text-red-600 dark:text-red-400';
}

function costColorClass(tier: SoslSearchCostTier): string {
  if (tier === 'Optimal') return 'text-emerald-700 dark:text-emerald-400';
  if (tier === 'Moderate') return 'text-amber-600 dark:text-amber-400';
  return 'text-red-600 dark:text-red-400';
}

function bindingModeLabel(mode: SoslBindingMode): string {
  switch (mode) {
    case 'literal':
      return 'Static Literal';
    case 'bind-variable':
      return 'Static Apex Bind (:var)';
    case 'partial-escape-only':
      return 'Dynamic (Partial Escape)';
    case 'string-concatenation':
      return 'Dynamic Concatenation';
  }
}

function categoryLabel(category: SoslFindingCategory): string {
  switch (category) {
    case 'cartesian':
      return 'Cartesian Join';
    case 'expensive-search':
      return 'Expensive Text Search';
    case 'unsafe-binding':
      return 'Input Binding';
  }
}

export function SoslAnalyzerView({
  files,
  onJumpToSource,
  onAddSampleSoslFile,
}: SoslAnalyzerViewProps) {
  const workspaceQueries = useMemo(() => extractAllWorkspaceSosl(files), [files]);

  const [selectedQueryId, setSelectedQueryId] = useState<string>(
    () => workspaceQueries[0]?.id || ''
  );
  const [soslInput, setSoslInput] = useState<string>(
    () => workspaceQueries[0]?.rawSosl || SOSL_PRESETS[0].code
  );
  const [categoryFilter, setCategoryFilter] = useState<'all' | SoslFindingCategory>('all');
  const [rewriteFormat, setRewriteFormat] = useState<'sosl' | 'apex'>('apex');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<SoslAiAnalysisResponse | null>(null);

  const fileCodeById = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of files) {
      map.set(f.id, f.code);
    }
    return map;
  }, [files]);

  const workspaceQuerySummaries = useMemo(
    () =>
      workspaceQueries.map((wq) => ({
        query: wq,
        quick: analyzeSoslStatic(wq.rawSosl, fileCodeById.get(wq.fileId)),
      })),
    [workspaceQueries, fileCodeById]
  );

  const selectedWorkspaceQuery: ExtractedSoslQuery | undefined = useMemo(
    () => workspaceQueries.find((q) => q.id === selectedQueryId),
    [workspaceQueries, selectedQueryId]
  );

  const matchingWorkspaceFileCode = selectedWorkspaceQuery
    ? fileCodeById.get(selectedWorkspaceQuery.fileId)
    : undefined;

  const staticAnalysis = useMemo(
    () => analyzeSoslStatic(soslInput, matchingWorkspaceFileCode),
    [soslInput, matchingWorkspaceFileCode]
  );

  const visibleFindings = useMemo(() => {
    if (categoryFilter === 'all') return staticAnalysis.findings;
    return staticAnalysis.findings.filter((f) => f.category === categoryFilter);
  }, [staticAnalysis.findings, categoryFilter]);

  const handleSelectWorkspaceQuery = (q: ExtractedSoslQuery) => {
    setSelectedQueryId(q.id);
    setSoslInput(q.rawSosl);
    setAiResult(null);
    setError(null);
  };

  const handleApplyPreset = (code: string) => {
    setSelectedQueryId('');
    setSoslInput(code);
    setAiResult(null);
    setError(null);
  };

  const handleRunAiAudit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!soslInput.trim()) {
      setError('Enter or select a SOSL query or Apex search snippet to analyze.');
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/apex/analyze-sosl', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          soslQuery: soslInput,
          apexContext: matchingWorkspaceFileCode,
        }),
      });
      const data = (await res.json()) as SoslAiAnalysisResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to run deep SOSL audit.');
      }
      setAiResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'SOSL AI audit request failed.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopyText = async (key: string, value: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      }
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = value;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      } catch {
        // Ignore clipboard denial
      }
    }
    setCopiedId(key);
    window.setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1500);
  };

  return (
    <main className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-50 dark:bg-slate-950">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Page Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
              SOSL Query & Security Analyzer
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Detect Cartesian multi-object fan-out joins, expensive full-text wildcard scans, and
              unsafe dynamic user input binding across inline SOSL and Search.query() calls.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Workspace SOSL + Inspector Input */}
          <div className="lg:col-span-5 space-y-4">
            {/* Workspace SOSL Scanner */}
            <section
              aria-labelledby="workspace-sosl-heading"
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <h2
                  id="workspace-sosl-heading"
                  className="text-sm font-semibold text-slate-900 dark:text-slate-100"
                >
                  Workspace SOSL ({workspaceQueries.length})
                </h2>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  {workspaceQueries.length === 0
                    ? 'No inline SOSL yet'
                    : `${workspaceQueries.filter((q) => q.isDynamic).length} dynamic · ${
                        workspaceQueries.filter((q) => !q.isDynamic).length
                      } static`}
                </span>
              </div>

              {workspaceQueries.length === 0 ? (
                <div className="p-4 space-y-3">
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    No <code className="font-mono">[FIND ...]</code> or{' '}
                    <code className="font-mono">Search.query()</code> calls were found in your
                    current workspace files. Add a sample SOSL search class or paste SOSL below to
                    inspect it immediately.
                  </p>
                  <button
                    type="button"
                    onClick={onAddSampleSoslFile}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-900/60 border border-sky-200 dark:border-sky-800 rounded-lg transition-colors"
                  >
                    <FilePlus2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add Sample GlobalSearchService.cls</span>
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-56 overflow-y-auto">
                  {workspaceQuerySummaries.map(({ query: wq, quick }) => {
                    const isSelected = selectedQueryId === wq.id;

                    return (
                      <div
                        key={wq.id}
                        className={`p-3 flex items-start justify-between gap-3 ${
                          isSelected ? 'bg-sky-50/70 dark:bg-sky-950/30' : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectWorkspaceQuery(wq)}
                          className="text-left min-w-0 flex-1"
                        >
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 break-all">
                              {wq.fileName}
                            </span>
                            <span className="font-mono tabular-nums text-slate-500 shrink-0">
                              :{wq.line}
                            </span>
                            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {wq.isDynamic ? 'Search.query' : 'Inline FIND'}
                            </span>
                          </div>
                          <div className="mt-1 font-mono text-[11px] text-slate-600 dark:text-slate-400 truncate">
                            {wq.rawSosl}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono">
                            <span className={riskColorClass(quick.cartesianRisk)}>
                              Cartesian: {quick.cartesianRisk}
                            </span>
                            <span className={costColorClass(quick.searchCostTier)}>
                              {quick.searchCostTier}
                            </span>
                            <span className={riskColorClass(quick.injectionRisk)}>
                              Bind: {quick.injectionRisk}
                            </span>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => onJumpToSource(wq.fileId, wq.line)}
                          className="px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded shrink-0"
                        >
                          Source
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* SOSL Query & Apex Search Editor */}
            <form
              onSubmit={handleRunAiAudit}
              className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="sosl-query-input"
                  className="text-sm font-semibold text-slate-900 dark:text-slate-100"
                >
                  SOSL / Apex Search Inspector
                </label>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                  {staticAnalysis.searchGroup}
                </span>
              </div>

              <textarea
                id="sosl-query-input"
                rows={8}
                value={soslInput}
                onChange={(e) => {
                  setSoslInput(e.target.value);
                  setSelectedQueryId('');
                }}
                spellCheck={false}
                placeholder="FIND :searchTerm IN NAME FIELDS RETURNING Account(Id, Name LIMIT 50) WITH USER_MODE"
                className="w-full p-3 text-xs font-mono leading-relaxed bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600 resize-y"
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  {bindingModeLabel(staticAnalysis.bindingMode)}
                </span>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                >
                  {isLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <SearchCode className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{isLoading ? 'Running AI Audit...' : 'Deep AI SOSL Audit'}</span>
                </button>
              </div>

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                  Load Test Scenario
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {SOSL_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => handleApplyPreset(preset.code)}
                      className="px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            </form>
          </div>

          {/* Right Column: Instant Static Analysis + RETURNING Matrix + Safe Rewrite */}
          <div className="lg:col-span-7 space-y-4">
            {/* 4-Column Risk & Cost Summary */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
                <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Cartesian Risk</span>
                </div>
                <div
                  className={`mt-1 font-mono text-sm font-semibold ${riskColorClass(
                    aiResult?.cartesianRisk || staticAnalysis.cartesianRisk
                  )}`}
                >
                  {aiResult?.cartesianRisk || staticAnalysis.cartesianRisk}
                </div>
              </div>

              <div className="p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
                <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Text Search Cost</span>
                </div>
                <div
                  className={`mt-1 font-mono text-sm font-semibold ${costColorClass(
                    aiResult?.searchCostTier || staticAnalysis.searchCostTier
                  )}`}
                >
                  {aiResult?.searchCostTier || staticAnalysis.searchCostTier}
                </div>
              </div>

              <div className="p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
                <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Binding Security</span>
                </div>
                <div
                  className={`mt-1 font-mono text-sm font-semibold ${riskColorClass(
                    aiResult?.injectionRisk || staticAnalysis.injectionRisk
                  )}`}
                >
                  {(aiResult?.injectionRisk || staticAnalysis.injectionRisk) === 'Low'
                    ? 'Safe'
                    : `${aiResult?.injectionRisk || staticAnalysis.injectionRisk} Risk`}
                </div>
              </div>

              <div className="p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
                <div className="text-xs text-slate-500 dark:text-slate-400">Fan-Out Scope</div>
                <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {staticAnalysis.fanOutFactorLabel}
                </div>
              </div>
            </div>

            {/* Category Filter & Findings List */}
            <section
              aria-labelledby="sosl-findings-heading"
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2
                  id="sosl-findings-heading"
                  className="text-sm font-semibold text-slate-900 dark:text-slate-100"
                >
                  Static SOSL Diagnostics ({visibleFindings.length})
                </h2>

                <div
                  role="group"
                  aria-label="Filter SOSL findings by category"
                  className="inline-flex flex-wrap items-center p-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  {(
                    [
                      ['all', `All (${staticAnalysis.findings.length})`],
                      ['cartesian', `Cartesian (${staticAnalysis.cartesianFindings.length})`],
                      [
                        'expensive-search',
                        `Search Cost (${staticAnalysis.expensiveSearchFindings.length})`,
                      ],
                      ['unsafe-binding', `Binding (${staticAnalysis.bindingFindings.length})`],
                    ] as Array<['all' | SoslFindingCategory, string]>
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setCategoryFilter(key)}
                      aria-pressed={categoryFilter === key}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-md tabular-nums transition-colors ${
                        categoryFilter === key
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {visibleFindings.length === 0 ? (
                <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400 font-medium py-1">
                  <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>
                    {staticAnalysis.findings.length === 0
                      ? 'No Cartesian join fan-out, expensive text search, or unsafe input binding vulnerabilities detected.'
                      : 'No findings in this selected filter category.'}
                  </span>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {visibleFindings.map((finding) => (
                    <div key={finding.id} className="py-3 first:pt-0 last:pb-0 flex items-start gap-2.5 text-xs">
                      {finding.severity === 'error' ? (
                        <AlertCircle
                          className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                      ) : finding.severity === 'warning' ? (
                        <AlertTriangle
                          className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                      ) : (
                        <Info
                          className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                      )}
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {finding.title}
                          </span>
                          <span aria-hidden="true" className="text-slate-400">
                            ·
                          </span>
                          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            {categoryLabel(finding.category)}
                          </span>
                        </div>
                        <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                          {finding.message}
                        </p>
                        <p className="text-[11px] text-sky-700 dark:text-sky-300">
                          Fix: {finding.recommendation}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* RETURNING Targets & Join Fan-Out Matrix */}
            <section
              aria-labelledby="sosl-returning-matrix-heading"
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2
                  id="sosl-returning-matrix-heading"
                  className="text-sm font-semibold text-slate-900 dark:text-slate-100"
                >
                  RETURNING SObject & Join Matrix ({staticAnalysis.returningTargets.length})
                </h2>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  {staticAnalysis.hasUserMode ? 'WITH USER_MODE' : 'Missing WITH USER_MODE'}
                  {' · '}
                  {staticAnalysis.overallLimit !== null
                    ? `Global LIMIT ${staticAnalysis.overallLimit}`
                    : 'No Global LIMIT'}
                </span>
              </div>

              {staticAnalysis.returningTargets.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No RETURNING SObject targets parsed yet. Include a{' '}
                  <code className="font-mono">RETURNING Account(Id, Name)</code> clause to inspect
                  per-object bounds.
                </p>
              ) : (
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                      <tr>
                        <th className="py-2 px-3 font-medium">SObject</th>
                        <th className="py-2 px-3 font-medium">Fields</th>
                        <th className="py-2 px-3 font-medium">Dot Joins</th>
                        <th className="py-2 px-3 font-medium">Bounds</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {staticAnalysis.returningTargets.map((target, idx) => (
                        <tr key={`${target.sobject}-${idx}`}>
                          <td className="py-2 px-3 font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {target.sobject}
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-600 dark:text-slate-300">
                            {target.fields.join(', ')}
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                            {target.dotRelationships.length > 0
                              ? target.dotRelationships.join(', ')
                              : 'None'}
                          </td>
                          <td className="py-2 px-3 font-mono">
                            {target.isBounded ? (
                              <span className="text-emerald-700 dark:text-emerald-400">
                                {target.whereClause ? 'WHERE' : ''}
                                {target.whereClause && target.limitValue !== null ? ' + ' : ''}
                                {target.limitValue !== null ? `LIMIT ${target.limitValue}` : ''}
                              </span>
                            ) : (
                              <span className="text-amber-600 dark:text-amber-400 font-semibold">
                                Unbounded
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Safe & Scoped Rewrite Recommendation */}
            <section
              aria-labelledby="sosl-safe-rewrite-heading"
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2
                  id="sosl-safe-rewrite-heading"
                  className="text-sm font-semibold text-slate-900 dark:text-slate-100"
                >
                  Hardened & Scoped Rewrite
                </h2>

                <div className="flex items-center gap-2">
                  <div
                    role="group"
                    aria-label="Safe rewrite format"
                    className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    <button
                      type="button"
                      onClick={() => setRewriteFormat('apex')}
                      aria-pressed={rewriteFormat === 'apex'}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
                        rewriteFormat === 'apex'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      Safe Apex Wrapper
                    </button>
                    <button
                      type="button"
                      onClick={() => setRewriteFormat('sosl')}
                      aria-pressed={rewriteFormat === 'sosl'}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
                        rewriteFormat === 'sosl'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      Scoped SOSL
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyText(
                        'safe-rewrite',
                        rewriteFormat === 'apex'
                          ? staticAnalysis.safeRewriteApex
                          : staticAnalysis.safeRewriteSosl
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-sky-700 dark:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors"
                  >
                    {copiedId === 'safe-rewrite' ? (
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>{copiedId === 'safe-rewrite' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>

              <pre className="p-3 text-xs font-mono leading-relaxed bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 overflow-x-auto max-h-60 overflow-y-auto">
                {rewriteFormat === 'apex'
                  ? staticAnalysis.safeRewriteApex
                  : staticAnalysis.safeRewriteSosl}
              </pre>
            </section>

            {/* AI Error */}
            {error && (
              <div
                role="alert"
                className="p-4 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-xl"
              >
                {error}
              </div>
            )}

            {/* AI Loading */}
            {isLoading && (
              <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3">
                <div className="h-4 w-1/3 bg-slate-200 dark:bg-slate-800 rounded animate-pulse" />
                <div className="h-3 w-full bg-slate-200 dark:bg-slate-800 rounded animate-pulse" />
                <div className="h-3 w-4/5 bg-slate-200 dark:bg-slate-800 rounded animate-pulse" />
                <div className="h-24 w-full bg-slate-200 dark:bg-slate-800 rounded animate-pulse" />
              </div>
            )}

            {/* AI Deep SOSL Report */}
            {!isLoading && aiResult && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    AI SOSL Scalability & Injection Audit
                  </h2>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {aiResult.modelUsed} · High Thinking
                  </span>
                </div>

                <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  {aiResult.summaryNote}
                </p>

                {aiResult.cartesianFindings.length > 0 && (
                  <div className="space-y-1">
                    <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Cartesian Join Findings
                    </h3>
                    <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-400 list-disc pl-4">
                      {aiResult.cartesianFindings.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {aiResult.expensiveSearchFindings.length > 0 && (
                  <div className="space-y-1">
                    <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Expensive Text Search Findings
                    </h3>
                    <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-400 list-disc pl-4">
                      {aiResult.expensiveSearchFindings.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {aiResult.bindingSecurityFindings.length > 0 && (
                  <div className="space-y-1">
                    <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Input Binding & Security Findings
                    </h3>
                    <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-400 list-disc pl-4">
                      {aiResult.bindingSecurityFindings.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    AI Recommended Apex Implementation
                  </h3>
                  <pre className="p-3 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 overflow-x-auto">
                    {aiResult.safeApexSnippet || aiResult.optimizedSosl}
                  </pre>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Copy,
  Database,
  GitBranch,
  Loader2,
  SearchCode,
} from 'lucide-react';
import { analyzeSoqlStatic, extractAllWorkspaceSoql } from '../lib/soqlAnalyzer';
import type {
  ApexFile,
  ExtractedSoqlQuery,
  ScanRiskLevel,
  SelectivityTier,
  SoqlAiAnalysisResponse,
} from '../lib/apexTypes';

interface SoqlAnalyzerViewProps {
  files: ApexFile[];
  onJumpToSource: (fileId: string, line: number) => void;
}

const SAMPLE_PRESETS = [
  {
    label: 'Table Scan Risk (Wildcard + !=)',
    soql: `SELECT Id, Name, Email, Status
FROM Lead
WHERE Email LIKE '%@gmail.com'
AND Status != 'Closed - Not Converted'`,
  },
  {
    label: 'Multi-Level Relationship + Subquery',
    soql: `SELECT Id, Name, Account.Owner.Manager.Email,
  (SELECT Id, Subject, ActivityDate FROM Tasks)
FROM Opportunity
WHERE StageName = 'Negotiation/Review'
OR Amount > 50000`,
  },
  {
    label: 'Selective Indexed Bulk Query',
    soql: `SELECT Id, Name, AnnualRevenue, OwnerId
FROM Account
WHERE Id IN :accountIds
AND CreatedDate >= LAST_N_DAYS:90
WITH USER_MODE
LIMIT 200`,
  },
];

function selectivityColorClass(tier: SelectivityTier): string {
  if (tier === 'Selective') return 'text-emerald-700 dark:text-emerald-400';
  if (tier === 'Borderline') return 'text-amber-600 dark:text-amber-400';
  return 'text-red-600 dark:text-red-400';
}

function scanRiskColorClass(risk: ScanRiskLevel): string {
  if (risk === 'Low') return 'text-emerald-700 dark:text-emerald-400';
  if (risk === 'Medium') return 'text-amber-600 dark:text-amber-400';
  return 'text-red-600 dark:text-red-400';
}

export function SoqlAnalyzerView({ files, onJumpToSource }: SoqlAnalyzerViewProps) {
  const workspaceQueries = useMemo(() => extractAllWorkspaceSoql(files), [files]);

  const [selectedQueryId, setSelectedQueryId] = useState<string>(
    () => workspaceQueries[0]?.id || ''
  );
  const [soqlInput, setSoqlInput] = useState<string>(
    () => workspaceQueries[0]?.rawSoql || SAMPLE_PRESETS[0].soql
  );
  const [estimatedVolume, setEstimatedVolume] = useState<string>(
    '500k+ records (Large Object)'
  );
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<SoqlAiAnalysisResponse | null>(null);
  const [copiedOptimized, setCopiedOptimized] = useState(false);

  const staticAnalysis = useMemo(() => analyzeSoqlStatic(soqlInput), [soqlInput]);
  const selectedWorkspaceQuery: ExtractedSoqlQuery | undefined = useMemo(
    () => workspaceQueries.find((q) => q.id === selectedQueryId),
    [workspaceQueries, selectedQueryId]
  );

  const handleSelectWorkspaceQuery = (q: ExtractedSoqlQuery) => {
    setSelectedQueryId(q.id);
    setSoqlInput(q.rawSoql);
    setAiResult(null);
    setError(null);
  };

  const handleApplyPreset = (soql: string) => {
    setSelectedQueryId('');
    setSoqlInput(soql);
    setAiResult(null);
    setError(null);
  };

  const handleRunAiAnalysis = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!soqlInput.trim()) {
      setError('Enter or select a SOQL query to analyze.');
      return;
    }

    setIsLoading(true);
    setError(null);

    const matchingFile = selectedWorkspaceQuery
      ? files.find((f) => f.id === selectedWorkspaceQuery.fileId)
      : undefined;

    try {
      const res = await fetch('/api/apex/analyze-soql', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          soqlQuery: soqlInput,
          estimatedVolume,
          apexContext: matchingFile?.code,
        }),
      });
      const data = (await res.json()) as SoqlAiAnalysisResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to analyze SOQL query plan.');
      }
      setAiResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'SOQL analysis request failed.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopyOptimized = () => {
    if (!aiResult?.optimizedSoql) return;
    navigator.clipboard?.writeText(aiResult.optimizedSoql);
    setCopiedOptimized(true);
    setTimeout(() => setCopiedOptimized(false), 1500);
  };

  return (
    <main className="flex-1 overflow-y-auto p-6 bg-slate-50 dark:bg-slate-950">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Page Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
              SOQL Query & Selectivity Analyzer
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Inspect Salesforce Query Optimizer selectivity, parent/child relationship depth, and
              large-object table scan risks across your Apex workspace or custom SOQL.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Workspace SOQL + Query Editor */}
          <div className="lg:col-span-5 space-y-4">
            {/* Workspace Queries */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Workspace SOQL ({workspaceQueries.length})
                </h2>
              </div>

              {workspaceQueries.length === 0 ? (
                <div className="p-4 text-xs text-slate-500 dark:text-slate-400">
                  No inline SOQL queries detected in workspace Apex files.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-56 overflow-y-auto">
                  {workspaceQueries.map((wq) => {
                    const quickStatic = analyzeSoqlStatic(wq.rawSoql);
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
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {wq.fileName}
                            </span>
                            <span className="font-mono tabular-nums text-slate-500 shrink-0">
                              :{wq.line}
                            </span>
                          </div>
                          <div className="mt-1 font-mono text-[11px] text-slate-600 dark:text-slate-400 truncate">
                            {wq.rawSoql}
                          </div>
                          <div className="mt-1 flex items-center gap-2 text-[11px] font-mono">
                            <span className={selectivityColorClass(quickStatic.selectivity)}>
                              {quickStatic.selectivity}
                            </span>
                            <span aria-hidden="true" className="text-slate-400">·</span>
                            <span className="text-slate-500 dark:text-slate-400">
                              {wq.sobject}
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
            </div>

            {/* Ad-Hoc SOQL Editor & Controls */}
            <form
              onSubmit={handleRunAiAnalysis}
              className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="soql-query-input"
                  className="text-sm font-semibold text-slate-900 dark:text-slate-100"
                >
                  SOQL Query Inspector
                </label>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                  {staticAnalysis.sobject}
                </span>
              </div>

              <textarea
                id="soql-query-input"
                rows={7}
                value={soqlInput}
                onChange={(e) => {
                  setSoqlInput(e.target.value);
                  setSelectedQueryId('');
                }}
                spellCheck={false}
                placeholder="SELECT Id, Name FROM Account WHERE ..."
                className="w-full p-3 text-xs font-mono leading-relaxed bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600 resize-y"
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="soql-table-volume"
                    className="text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap"
                  >
                    Table Volume
                  </label>
                  <select
                    id="soql-table-volume"
                    value={estimatedVolume}
                    onChange={(e) => setEstimatedVolume(e.target.value)}
                    className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-600"
                  >
                    <option value="< 100k records (Standard Object)">&lt; 100k rows</option>
                    <option value="500k+ records (Large Object)">500k+ rows (Large)</option>
                    <option value="2M+ records (Large Data Volume / LDV)">2M+ rows (LDV)</option>
                  </select>
                </div>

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
                  <span>{isLoading ? 'Analyzing Plan...' : 'Analyze Query Plan'}</span>
                </button>
              </div>

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                  Load Test Scenario
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {SAMPLE_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => handleApplyPreset(preset.soql)}
                      className="px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            </form>
          </div>

          {/* Right Column: Live Static Breakdown + AI Deep Plan */}
          <div className="lg:col-span-7 space-y-4">
            {/* Instant Static Metrics Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
                <div className="text-xs text-slate-500 dark:text-slate-400">Selectivity</div>
                <div
                  className={`mt-1 font-mono text-sm font-semibold ${selectivityColorClass(
                    aiResult?.selectivityVerdict || staticAnalysis.selectivity
                  )}`}
                >
                  {aiResult?.selectivityVerdict || staticAnalysis.selectivity}
                </div>
              </div>

              <div className="p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
                <div className="text-xs text-slate-500 dark:text-slate-400">Table Scan Risk</div>
                <div
                  className={`mt-1 font-mono text-sm font-semibold ${scanRiskColorClass(
                    aiResult?.tableScanRisk || staticAnalysis.tableScanRisk
                  )}`}
                >
                  {aiResult?.tableScanRisk || staticAnalysis.tableScanRisk}
                </div>
              </div>

              <div className="p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
                <div className="text-xs text-slate-500 dark:text-slate-400">Parent Depth</div>
                <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {staticAnalysis.relationshipDepth} / 5 hops
                </div>
              </div>

              <div className="p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
                <div className="text-xs text-slate-500 dark:text-slate-400">Subqueries</div>
                <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {staticAnalysis.subqueryCount}
                </div>
              </div>
            </div>

            {/* Static Inspection Breakdown */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Database className="w-4 h-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                  <span>Static Filter & Relationship Scan</span>
                </h2>
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  {staticAnalysis.indexedFilters.length} indexed · {staticAnalysis.nonSelectiveFilters.length} unindexed/risk
                </span>
              </div>

              {/* Relationships detected */}
              {staticAnalysis.relationships.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <GitBranch className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Relationship Queries Detected</span>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                    {staticAnalysis.relationships.map((rel, idx) => (
                      <div key={`${rel.path}-${idx}`} className="px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                          {rel.path}
                        </span>
                        <span className="text-slate-600 dark:text-slate-400">
                          {rel.kind === 'child-subquery' ? 'Child Subquery' : 'Parent Lookup'} · {rel.note}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Static Findings */}
              {staticAnalysis.findings.length === 0 ? (
                <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                  No static selectivity, relationship depth, or table-scan anti-patterns detected.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {staticAnalysis.findings.map((f) => (
                    <div key={f.id} className="py-2 flex items-start gap-2.5 text-xs">
                      {f.severity === 'error' ? (
                        <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                      )}
                      <div>
                        <div className="font-medium text-slate-900 dark:text-slate-100">{f.message}</div>
                        <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                          {f.recommendation}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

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

            {/* AI Deep Query Plan Analysis */}
            {!isLoading && aiResult && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    AI Query Optimizer & Selectivity Report
                  </h2>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {aiResult.modelUsed} · High Thinking
                  </span>
                </div>

                <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  {aiResult.estimatedPlanNote}
                </p>

                {aiResult.selectiveFilters.length > 0 && (
                  <div className="space-y-1.5">
                    <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Selective Filter Evaluation
                    </h3>
                    <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                          <tr>
                            <th className="py-2 px-3 font-medium">Filter</th>
                            <th className="py-2 px-3 font-medium">Indexable</th>
                            <th className="py-2 px-3 font-medium">Optimizer Reasoning</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {aiResult.selectiveFilters.map((sf, idx) => (
                            <tr key={idx}>
                              <td className="py-2 px-3 font-mono text-slate-900 dark:text-slate-100">
                                {sf.expression}
                              </td>
                              <td className="py-2 px-3 font-mono font-semibold">
                                <span
                                  className={
                                    sf.indexed
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : 'text-red-600 dark:text-red-400'
                                  }
                                >
                                  {sf.indexed ? 'INDEXED' : 'NON-INDEXED'}
                                </span>
                              </td>
                              <td className="py-2 px-3 text-slate-600 dark:text-slate-400">
                                {sf.reason}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {aiResult.relationshipAnalysis.length > 0 && (
                  <div className="space-y-1.5">
                    <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Relationship Query Assessment
                    </h3>
                    <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                      {aiResult.relationshipAnalysis.map((rel, idx) => (
                        <li key={idx}>
                          <span className="font-mono font-semibold">{rel.path}</span> ({rel.kind}):{' '}
                          {rel.note}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {aiResult.tableScanRisks.length > 0 && (
                  <div className="space-y-1.5">
                    <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Table Scan Risks & Remediation
                    </h3>
                    <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-400 list-disc pl-4">
                      {aiResult.tableScanRisks.map((risk, idx) => (
                        <li key={idx}>{risk}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Optimized Selective SOQL
                    </h3>
                    <button
                      type="button"
                      onClick={handleCopyOptimized}
                      className="inline-flex items-center gap-1 text-xs text-sky-600 dark:text-sky-400 hover:underline"
                    >
                      {copiedOptimized ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedOptimized ? 'Copied' : 'Copy SOQL'}</span>
                    </button>
                  </div>
                  <pre className="p-3 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 overflow-x-auto">
                    {aiResult.optimizedSoql}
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

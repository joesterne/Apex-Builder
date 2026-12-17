import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Copy,
  Database,
  Download,
  GitBranch,
  KeyRound,
  Loader2,
  SearchCode,
} from 'lucide-react';
import {
  analyzeSoqlStatic,
  auditWorkspaceSoqlIndexes,
  extractAllWorkspaceSoql,
  recommendSoqlIndexes,
  type IndexEligibilityKind,
  type IndexRecommendationPriority,
} from '../lib/soqlAnalyzer';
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
    label: 'Unindexed Custom + Composite WHERE',
    soql: `SELECT Id, CaseNumber, Subject, Priority_Tier__c
FROM Case
WHERE Status__c = 'Open'
AND Priority_Tier__c = 'P1'
AND Region_Code__c = 'EMEA'
ORDER BY Escalated_At__c DESC
WITH USER_MODE
LIMIT 200`,
  },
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

function indexPriorityColorClass(priority: IndexRecommendationPriority): string {
  if (priority === 'Critical') return 'text-red-600 dark:text-red-400';
  if (priority === 'High') return 'text-amber-600 dark:text-amber-400';
  if (priority === 'Medium') return 'text-sky-700 dark:text-sky-400';
  return 'text-emerald-700 dark:text-emerald-400';
}

function eligibilityLabel(kind: IndexEligibilityKind): string {
  switch (kind) {
    case 'single-column':
      return 'Single-Column Index';
    case 'composite':
      return 'Two-Column Composite Index';
    case 'parent-object':
      return 'Parent SObject Index';
    case 'rewrite-required':
      return 'Rewrite + Index';
    case 'order-by-sort':
      return 'ORDER BY Sort Index';
  }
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
  const [ddlFormat, setDdlFormat] = useState<'sql' | 'metadata'>('sql');
  const [copiedDdlId, setCopiedDdlId] = useState<string | null>(null);

  const staticAnalysis = useMemo(() => analyzeSoqlStatic(soqlInput), [soqlInput]);
  const indexReport = useMemo(
    () => recommendSoqlIndexes(soqlInput, { estimatedVolume }),
    [soqlInput, estimatedVolume]
  );
  const workspaceIndexAudit = useMemo(
    () => auditWorkspaceSoqlIndexes(files, { estimatedVolume }),
    [files, estimatedVolume]
  );
  const flaggedWorkspaceAudit = useMemo(
    () => workspaceIndexAudit.filter((item) => item.report.recommendations.length > 0),
    [workspaceIndexAudit]
  );
  const workspaceQuerySummaries = useMemo(
    () =>
      workspaceQueries.map((wq) => ({
        query: wq,
        quickStatic: analyzeSoqlStatic(wq.rawSoql),
      })),
    [workspaceQueries]
  );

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

  const copyTextToClipboard = async (text: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return;
      }
    } catch {
      // Fallback below when Clipboard API permission is unavailable (e.g. restricted iframe)
    }
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      textarea.remove();
    } catch {
      // Ignore if environment completely blocks clipboard writes
    }
  };

  const handleCopyOptimized = () => {
    if (!aiResult?.optimizedSoql) return;
    void copyTextToClipboard(aiResult.optimizedSoql);
    setCopiedOptimized(true);
    setTimeout(() => setCopiedOptimized(false), 1500);
  };

  const handleCopyDdl = (key: string, text: string) => {
    void copyTextToClipboard(text);
    setCopiedDdlId(key);
    setTimeout(() => setCopiedDdlId((prev) => (prev === key ? null : prev)), 1500);
  };

  const handleDownloadDdl = () => {
    const content =
      ddlFormat === 'sql' ? indexReport.combinedSqlDdl : indexReport.combinedMetadataXml;
    const ext = ddlFormat === 'sql' ? 'sql' : 'xml';
    const fileName = `${indexReport.sobject.toLowerCase()}-custom-indexes.${ext}`;
    const blob = new Blob([content], {
      type: ddlFormat === 'sql' ? 'application/sql;charset=utf-8' : 'application/xml;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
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
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Workspace SOQL ({workspaceQueries.length})
                </h2>
                <span
                  className={`text-[11px] font-mono tabular-nums ${
                    flaggedWorkspaceAudit.length > 0
                      ? 'text-amber-600 dark:text-amber-400 font-semibold'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {flaggedWorkspaceAudit.length > 0
                    ? `${flaggedWorkspaceAudit.length} unindexed`
                    : 'All indexed'}
                </span>
              </div>

              {workspaceQueries.length === 0 ? (
                <div className="p-4 text-xs text-slate-500 dark:text-slate-400">
                  No inline SOQL queries detected in workspace Apex files.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-56 overflow-y-auto">
                  {workspaceQuerySummaries.map(({ query: wq, quickStatic }) => {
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
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] font-mono">
                            <span className={selectivityColorClass(quickStatic.selectivity)}>
                              {quickStatic.selectivity}
                            </span>
                            <span aria-hidden="true" className="text-slate-400">·</span>
                            <span className="text-slate-500 dark:text-slate-400">
                              {wq.sobject}
                            </span>
                            {(() => {
                              const auditItem = workspaceIndexAudit.find(
                                (item) => item.query.id === wq.id
                              );
                              const recCount = auditItem?.report.recommendations.length ?? 0;
                              if (recCount === 0) return null;
                              return (
                                <>
                                  <span aria-hidden="true" className="text-slate-400">·</span>
                                  <span className="text-amber-600 dark:text-amber-400 font-semibold">
                                    {recCount} idx DDL
                                  </span>
                                </>
                              );
                            })()}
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

            {/* Custom Index & DDL Recommendation Engine */}
            <section
              aria-labelledby="custom-index-engine-heading"
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2
                  id="custom-index-engine-heading"
                  className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2"
                >
                  <KeyRound className="w-4 h-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                  <span>Custom Index & DDL Recommendation Engine</span>
                </h2>
                <div className="flex items-center gap-2 text-xs font-mono tabular-nums">
                  <span className={`font-semibold ${indexPriorityColorClass(indexReport.overallPriority)}`}>
                    Priority: {indexReport.overallPriority}
                  </span>
                  <span aria-hidden="true" className="text-slate-400">·</span>
                  <span className="text-slate-500 dark:text-slate-400 uppercase">
                    {indexReport.volumeTier}
                  </span>
                </div>
              </div>

              <div className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                <span>{indexReport.summaryNote}</span>
                <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                  {indexReport.indexedPredicateCount} indexed · {indexReport.unindexedPredicateCount} unindexed WHERE
                </span>
              </div>

              {indexReport.recommendations.length === 0 ? (
                <div className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                  {indexReport.hasWhereClause
                    ? 'All WHERE filters already resolve via standard Salesforce B-tree or External ID indexes.'
                    : 'No field-level index DDL generated until a selective WHERE predicate is defined.'}
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                  {indexReport.recommendations.map((rec) => (
                    <div key={rec.id} className="p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2 font-mono">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {rec.targetSObject} ({rec.fields.join(', ')})
                          </span>
                          <span aria-hidden="true" className="text-slate-400">·</span>
                          <span className="text-slate-600 dark:text-slate-400">
                            {eligibilityLabel(rec.eligibility)}
                          </span>
                          {rec.externalIdEligible && (
                            <>
                              <span aria-hidden="true" className="text-slate-400">·</span>
                              <span className="text-sky-700 dark:text-sky-400 font-medium">
                                External ID Eligible
                              </span>
                            </>
                          )}
                        </div>
                        <span
                          className={`text-[11px] font-mono font-semibold ${indexPriorityColorClass(
                            rec.priority
                          )}`}
                        >
                          {rec.priority}
                        </span>
                      </div>

                      <div className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {rec.rationale}
                      </div>

                      {rec.remediationNote && (
                        <div className="text-[11px] text-amber-700 dark:text-amber-300 leading-relaxed">
                          {rec.remediationNote}
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md px-2.5 py-1.5">
                        <code className="min-w-0 flex-1 text-[11px] font-mono text-slate-900 dark:text-slate-100 overflow-x-auto whitespace-nowrap">
                          {rec.sqlDdl}
                        </code>
                        <button
                          type="button"
                          onClick={() => handleCopyDdl(rec.id, rec.sqlDdl)}
                          aria-label={`Copy DDL for ${rec.indexName}`}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-sky-700 dark:text-sky-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded shrink-0 transition-colors"
                        >
                          {copiedDdlId === rec.id ? (
                            <Check className="w-3 h-3" aria-hidden="true" />
                          ) : (
                            <Copy className="w-3 h-3" aria-hidden="true" />
                          )}
                          <span>{copiedDdlId === rec.id ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Combined DDL & Salesforce Metadata Script */}
              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div
                    role="group"
                    aria-label="Custom index output format"
                    className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    <button
                      type="button"
                      onClick={() => setDdlFormat('sql')}
                      aria-pressed={ddlFormat === 'sql'}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
                        ddlFormat === 'sql'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      CREATE INDEX DDL
                    </button>
                    <button
                      type="button"
                      onClick={() => setDdlFormat('metadata')}
                      aria-pressed={ddlFormat === 'metadata'}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
                        ddlFormat === 'metadata'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      Salesforce Metadata XML
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyDdl(
                          'combined-script',
                          ddlFormat === 'sql'
                            ? indexReport.combinedSqlDdl
                            : indexReport.combinedMetadataXml
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-sky-700 dark:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors"
                    >
                      {copiedDdlId === 'combined-script' ? (
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {copiedDdlId === 'combined-script'
                          ? 'Copied'
                          : ddlFormat === 'sql'
                            ? 'Copy DDL'
                            : 'Copy XML'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleDownloadDdl}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Download .{ddlFormat === 'sql' ? 'sql' : 'xml'}</span>
                    </button>
                  </div>
                </div>

                <pre className="p-3 text-xs font-mono leading-relaxed bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 overflow-x-auto max-h-56 overflow-y-auto">
                  {ddlFormat === 'sql'
                    ? indexReport.combinedSqlDdl
                    : indexReport.combinedMetadataXml}
                </pre>
              </div>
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

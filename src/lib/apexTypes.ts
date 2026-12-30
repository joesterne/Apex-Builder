export type ApexFileKind = 'class' | 'trigger' | 'test';

export interface ApexFile {
  id: string;
  name: string;
  kind: ApexFileKind;
  apiVersion: string;
  code: string;
  updatedAt: string;
  targetFileId?: string;
}

export type ApexDiagnosticSeverity = 'error' | 'warning' | 'info';

export interface ApexDiagnostic {
  id: string;
  fileId: string;
  line: number;
  ruleId: string;
  severity: ApexDiagnosticSeverity;
  message: string;
  suggestion: string;
}

export interface ApexSymbol {
  name: string;
  kind: 'class' | 'trigger' | 'method' | 'property';
  line: number;
  signature: string;
  isTest?: boolean;
}

export interface ApexGovernorMetrics {
  soqlQueries: number;
  soqlLimit: number;
  dmlStatements: number;
  dmlLimit: number;
  dmlRows: number;
  dmlRowsLimit: number;
  cpuTimeMs: number;
  cpuLimitMs: number;
  heapKb: number;
  heapLimitKb: number;
}

export interface ApexTestMethodResult {
  name: string;
  status: 'pass' | 'fail';
  durationMs: number;
  assertionsPassed: number;
  assertionsFailed: number;
  message?: string;
  governor: ApexGovernorMetrics;
  logs: string[];
}

export interface ApexTestRunResult {
  testFileId: string;
  testClassName: string;
  targetFileId?: string;
  targetFileName?: string;
  passed: number;
  failed: number;
  durationMs: number;
  coveragePercent: number;
  coveredLines: number[];
  uncoveredLines: number[];
  executableLines: number[];
  lineExecutionCounts?: Record<number, number>;
  methods: ApexTestMethodResult[];
  ranAt: string;
}

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface AiSuggestionResponse {
  summary: string;
  suggestedCode: string;
  changes: string[];
  governorImpact: string;
  modelUsed: string;
}

export interface AiGeneratedTestsResponse {
  testClassName: string;
  testCode: string;
  testCases: string[];
  coverageNotes: string;
  modelUsed: string;
}

export interface DocsSearchResponse {
  answer: string;
  sources: GroundingSource[];
  modelUsed: string;
}

export type SelectivityTier = 'Selective' | 'Borderline' | 'Non-Selective';
export type ScanRiskLevel = 'Low' | 'Medium' | 'High';

export interface SoqlRelationshipNode {
  path: string;
  kind: 'parent-lookup' | 'child-subquery';
  note: string;
}

export interface SoqlStaticFinding {
  id: string;
  severity: 'error' | 'warning' | 'info';
  category: 'selectivity' | 'relationship' | 'table-scan' | 'security';
  message: string;
  recommendation: string;
}

export interface ExtractedSoqlQuery {
  id: string;
  fileId: string;
  fileName: string;
  line: number;
  rawSoql: string;
  sobject: string;
  hasWhere: boolean;
  hasLimit: boolean;
  hasUserMode: boolean;
}

export interface SoqlStaticAnalysis {
  sobject: string;
  fields: string[];
  whereClause: string | null;
  orderByClause: string | null;
  limitValue: number | null;
  hasUserMode: boolean;
  selectivity: SelectivityTier;
  tableScanRisk: ScanRiskLevel;
  relationshipDepth: number;
  subqueryCount: number;
  relationships: SoqlRelationshipNode[];
  indexedFilters: string[];
  nonSelectiveFilters: string[];
  findings: SoqlStaticFinding[];
}

export interface SoqlAiFilterItem {
  expression: string;
  indexed: boolean;
  reason: string;
}

export interface SoqlAiAnalysisResponse {
  selectivityVerdict: SelectivityTier;
  tableScanRisk: ScanRiskLevel;
  estimatedPlanNote: string;
  selectiveFilters: SoqlAiFilterItem[];
  relationshipAnalysis: Array<{
    path: string;
    kind: string;
    note: string;
  }>;
  tableScanRisks: string[];
  optimizedSoql: string;
  modelUsed: string;
}

export type SoslSearchCostTier = 'Optimal' | 'Moderate' | 'Expensive';
export type SoslRiskLevel = 'Low' | 'Medium' | 'High';

export interface SoslAiAnalysisResponse {
  cartesianRisk: SoslRiskLevel;
  searchCostTier: SoslSearchCostTier;
  injectionRisk: SoslRiskLevel;
  summaryNote: string;
  cartesianFindings: string[];
  expensiveSearchFindings: string[];
  bindingSecurityFindings: string[];
  optimizedSosl: string;
  safeApexSnippet: string;
  modelUsed: string;
}

export type BulkificationCategory =
  | 'dml-in-loop'
  | 'soql-in-loop'
  | 'non-bulkified-collection'
  | 'async-or-callout-in-loop';

export type BulkFileStatus = 'Bulk-Safe' | 'Needs Review' | 'Non-Bulkified';

export interface BulkificationFinding {
  id: string;
  fileId: string;
  fileName: string;
  line: number;
  ruleId: string;
  category: BulkificationCategory;
  severity: 'error' | 'warning';
  codeSnippet: string;
  message: string;
  fixPattern: string;
}

export interface FileBulkificationReport {
  fileId: string;
  fileName: string;
  kind: ApexFileKind;
  status: BulkFileStatus;
  dmlInLoopCount: number;
  soqlInLoopCount: number;
  collectionAntiPatternCount: number;
  asyncInLoopCount: number;
  findings: BulkificationFinding[];
}

export interface WorkspaceBulkificationSummary {
  totalFilesScanned: number;
  bulkSafeFiles: number;
  filesWithIssues: number;
  totalFindings: number;
  dmlInLoopCount: number;
  soqlInLoopCount: number;
  collectionAntiPatternCount: number;
  asyncInLoopCount: number;
  fileReports: FileBulkificationReport[];
  findings: BulkificationFinding[];
}

export type StubKind = 'http-callout' | 'query-locator' | 'batch-with-callout';

export interface IntegrationDetection {
  hasHttpCallout: boolean;
  hasQueryLocator: boolean;
  isBatchable: boolean;
  allowsCallouts: boolean;
  detectedClassName: string;
  detectedEndpoints: string[];
  detectedHttpMethods: string[];
  detectedQueryLocatorSObject: string;
  detectedQueryLocatorQuery: string | null;
  detectedPublicMethods: string[];
  recommendedStubKind: StubKind | null;
}

export interface StubGeneratorOptions {
  targetClassName: string;
  stubKind: StubKind;
  detection?: IntegrationDetection;
  httpMethod?: string;
  endpointPattern?: string;
  httpStatusCode?: number;
  httpResponseBody?: string;
  queryLocatorSObject?: string;
  queryLocatorWhere?: string;
  batchSize?: number;
  includeNegativeCase?: boolean;
}

export interface GeneratedStubResult {
  stubKind: StubKind;
  mockClassName: string;
  testClassName: string;
  stubCode: string;
  notes: string[];
}

export interface TestExecutionProgress {
  isRunning: boolean;
  mode: 'all' | 'single';
  totalClasses: number;
  completedClasses: number;
  currentClassName: string | null;
  runningTestFileIds: string[];
  lastRunSeq: number;
}

export type ApexAstNodeType =
  | 'CompilationUnit'
  | 'ClassDeclaration'
  | 'TriggerDeclaration'
  | 'MethodDeclaration'
  | 'ForStatement'
  | 'WhileStatement'
  | 'IfStatement'
  | 'CatchBlock'
  | 'SoqlExpression'
  | 'DmlStatement'
  | 'MethodCallExpression';

export interface ApexAstNode {
  id: string;
  type: ApexAstNodeType;
  label: string;
  line: number;
  endLine: number;
  properties: Record<string, string | number | boolean>;
  children: ApexAstNode[];
}

export type AstConditionOperator =
  | 'equals'
  | 'not_equals'
  | 'contains'
  | 'not_contains'
  | 'matches_regex'
  | 'gt'
  | 'lt'
  | 'is_true'
  | 'is_false';

export interface AstRulePredicate {
  id: string;
  field: string;
  operator: AstConditionOperator;
  value: string;
}

export type AstRuleScope = 'all' | 'non-test' | 'class' | 'trigger' | 'test';

export interface CustomAstRule {
  id: string;
  ruleId: string;
  name: string;
  description: string;
  enabled: boolean;
  severity: ApexDiagnosticSeverity;
  scope: AstRuleScope;
  targetNodeType: ApexAstNodeType;
  matchMode: 'all' | 'any';
  ancestorRequirement: ApexAstNodeType | 'none';
  predicates: AstRulePredicate[];
  suggestion: string;
}

export type SfdxFileSyncStatus =
  | 'synced'
  | 'local-modified'
  | 'local-new'
  | 'remote-new'
  | 'remote-modified'
  | 'conflict';

export type SfdxOrgSyncOverallState =
  | 'synced'
  | 'push-needed'
  | 'pull-needed'
  | 'diverged'
  | 'conflict'
  | 'pushing'
  | 'pulling'
  | 'checking';

export interface SfdxSyncSnapshotEntry {
  fileId: string;
  fileName: string;
  kind: ApexFileKind;
  codeHash: string;
  syncedAt: string;
  baselineCode?: string;
}

export interface SfdxRemotePendingItem {
  id: string;
  fileName: string;
  kind: ApexFileKind;
  apiVersion: string;
  changeType: 'add' | 'modify';
  code: string;
  remoteUpdatedAt: string;
  author: string;
}

export interface SfdxSyncState {
  scratchOrgAlias: string;
  scratchOrgId: string;
  instanceUrl: string;
  apiVersion: string;
  expiresInDays: number;
  baselines: Record<string, SfdxSyncSnapshotEntry>;
  remotePending: SfdxRemotePendingItem[];
  lastPushAt: string | null;
  lastPullAt: string | null;
  lastCheckedAt: string | null;
  lastActionSummary: string;
}

export interface SfdxTrackedChangeItem {
  fileId: string;
  fileName: string;
  sfdxPath: string;
  status: SfdxFileSyncStatus;
  direction: 'push' | 'pull' | 'conflict';
  detail: string;
}

export interface SfdxWorkspaceSyncSummary {
  overallState: SfdxOrgSyncOverallState;
  statusByFileId: Record<string, SfdxFileSyncStatus>;
  pushItems: SfdxTrackedChangeItem[];
  pullItems: SfdxTrackedChangeItem[];
  conflictItems: SfdxTrackedChangeItem[];
  syncedCount: number;
  totalTrackedCount: number;
}


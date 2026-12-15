import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Download,
  Info,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AST_NODE_FIELD_SCHEMA,
  AST_NODE_TYPE_LABELS,
  parseApexAst,
  walkApexAst,
} from '../lib/apexAst';
import {
  AST_RULE_RECIPES,
  DEFAULT_CUSTOM_AST_RULES,
  evaluateCustomAstRulesOnFile,
  evaluatePredicate,
  parseImportedPolicyJson,
  validateRuleDraft,
} from '../lib/customLinterRules';
import type {
  ApexAstNode,
  ApexAstNodeType,
  ApexDiagnostic,
  ApexDiagnosticSeverity,
  ApexFile,
  AstConditionOperator,
  AstRulePredicate,
  AstRuleScope,
  CustomAstRule,
} from '../lib/apexTypes';

interface LinterRuleBuilderViewProps {
  files: ApexFile[];
  rules: CustomAstRule[];
  onChangeRules: (nextRules: CustomAstRule[]) => void;
  onResetRules: () => void;
  onJumpToSource: (fileId: string, line: number) => void;
}

type TargetAstNodeType = Exclude<ApexAstNodeType, 'CompilationUnit'>;

const OPERATOR_LABELS: Array<{ value: AstConditionOperator; label: string }> = [
  { value: 'equals', label: 'equals' },
  { value: 'not_equals', label: 'not equals' },
  { value: 'contains', label: 'contains' },
  { value: 'not_contains', label: 'does not contain' },
  { value: 'matches_regex', label: 'matches regex' },
  { value: 'gt', label: '>' },
  { value: 'lt', label: '<' },
  { value: 'is_true', label: 'is true' },
  { value: 'is_false', label: 'is false' },
];

const ANCESTOR_OPTIONS: Array<{
  value: NonNullable<CustomAstRule['ancestorRequirement']>;
  label: string;
}> = [
  { value: 'none', label: 'Any AST Ancestor' },
  { value: 'ForStatement', label: 'Inside ForStatement' },
  { value: 'WhileStatement', label: 'Inside WhileStatement' },
  { value: 'IfStatement', label: 'Inside IfStatement' },
  { value: 'CatchBlock', label: 'Inside CatchBlock' },
  { value: 'MethodDeclaration', label: 'Inside MethodDeclaration' },
  { value: 'TriggerDeclaration', label: 'Inside TriggerDeclaration' },
];

const DEFAULT_TESTBENCH_SNIPPET = `public with sharing class OrderAuditPolicySample {
    public static void syncOrders(List<Order> orders, String region, Boolean dryRun, Decimal cap, String ownerKey) {
        System.debug('Processing batch size: ' + orders.size());
        for (Order ord : orders) {
            if (ord.TotalAmount > cap) {
                System.enqueueJob(new OrderSyncQueueable(ord.Id));
            }
        }
        try {
            List<Account> rows = Database.query('SELECT Id, Name FROM Account WHERE BillingCountry = :region');
            update rows;
        } catch (Exception ex) {
        }
    }
}`;

function createEmptyDraft(existingCount: number): Omit<CustomAstRule, 'id'> {
  const nextNum = String(existingCount + 1).padStart(3, '0');
  return {
    ruleId: `ORG-STD-${nextNum}`,
    name: 'Flag High Method Complexity (> 5)',
    description: 'Checks MethodDeclaration AST nodes for excessive branching.',
    enabled: true,
    severity: 'warning',
    scope: 'non-test',
    targetNodeType: 'MethodDeclaration',
    matchMode: 'all',
    ancestorRequirement: 'none',
    predicates: [
      {
        id: `pred-${Date.now()}`,
        field: 'cyclomaticComplexity',
        operator: 'gt',
        value: '5',
      },
    ],
    suggestion: 'Break complex branches into smaller private helper methods.',
  };
}

interface AstTreeBranchProps {
  node: ApexAstNode;
  depth: number;
  targetNodeType: ApexAstNodeType;
  matchedNodeIds: Set<string>;
  selectedNodeId: string | null;
  collapsedIds: Set<string>;
  onToggleCollapse: (id: string) => void;
  onSelectNode: (node: ApexAstNode) => void;
}

function AstTreeBranch({
  node,
  depth,
  targetNodeType,
  matchedNodeIds,
  selectedNodeId,
  collapsedIds,
  onToggleCollapse,
  onSelectNode,
}: AstTreeBranchProps) {
  const hasChildren = node.children.length > 0;
  const isCollapsed = collapsedIds.has(node.id);
  const isTargetType = node.type === targetNodeType;
  const isRuleMatch = matchedNodeIds.has(node.id);
  const isSelected = selectedNodeId === node.id;

  return (
    <div>
      <div
        className={`flex items-center justify-between gap-2 px-2 py-1 rounded text-xs transition-colors ${
          isRuleMatch
            ? 'bg-amber-50 dark:bg-amber-950/40 text-slate-900 dark:text-slate-100'
            : isSelected
              ? 'bg-sky-50 dark:bg-sky-950/40 text-slate-900 dark:text-slate-100'
              : 'hover:bg-slate-100/80 dark:hover:bg-slate-900 text-slate-700 dark:text-slate-300'
        }`}
        style={{ paddingLeft: `${depth * 14 + 8}px` }}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          {hasChildren ? (
            <button
              type="button"
              aria-label={isCollapsed ? `Expand ${node.type}` : `Collapse ${node.type}`}
              onClick={() => onToggleCollapse(node.id)}
              className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 shrink-0 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              {isCollapsed ? (
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
          ) : (
            <span className="w-4 shrink-0" aria-hidden="true" />
          )}

          <button
            type="button"
            onClick={() => onSelectNode(node)}
            className="flex items-center gap-1.5 min-w-0 flex-1 text-left rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
          >
            <span
              className={`font-mono font-semibold shrink-0 ${
                isRuleMatch
                  ? 'text-amber-700 dark:text-amber-300'
                  : isTargetType
                    ? 'text-sky-700 dark:text-sky-300'
                    : 'text-slate-800 dark:text-slate-200'
              }`}
            >
              {node.type}
            </span>
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {node.label}
            </span>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0 font-mono text-[11px] tabular-nums">
          {isRuleMatch && (
            <span className="text-amber-700 dark:text-amber-300 font-semibold">MATCH</span>
          )}
          <span className="text-slate-400 dark:text-slate-500">L{node.line}</span>
        </div>
      </div>

      {hasChildren && !isCollapsed && (
        <div>
          {node.children.map((child) => (
            <AstTreeBranch
              key={child.id}
              node={child}
              depth={depth + 1}
              targetNodeType={targetNodeType}
              matchedNodeIds={matchedNodeIds}
              selectedNodeId={selectedNodeId}
              collapsedIds={collapsedIds}
              onToggleCollapse={onToggleCollapse}
              onSelectNode={onSelectNode}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function LinterRuleBuilderView({
  files,
  rules,
  onChangeRules,
  onResetRules,
  onJumpToSource,
}: LinterRuleBuilderViewProps) {
  const [editingRuleId, setEditingRuleId] = useState<string | null>(rules[0]?.id ?? null);
  const [draft, setDraft] = useState<Omit<CustomAstRule, 'id'>>(() =>
    rules[0] ? { ...rules[0] } : createEmptyDraft(rules.length)
  );

  const [inspectSourceId, setInspectSourceId] = useState<string>('custom-snippet');
  const [customSnippet, setCustomSnippet] = useState<string>(DEFAULT_TESTBENCH_SNIPPET);
  const [selectedAstNode, setSelectedAstNode] = useState<ApexAstNode | null>(null);
  const [collapsedAstIds, setCollapsedAstIds] = useState<Set<string>>(() => new Set());
  const [copiedPolicy, setCopiedPolicy] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);

  // Live workspace matches across all enabled rules
  const workspaceRuleMatches = useMemo(() => {
    const perRuleCounts: Record<string, number> = {};
    const allDiagnostics: Array<ApexDiagnostic & { fileName: string }> = [];

    for (const r of rules) {
      perRuleCounts[r.id] = 0;
    }

    for (const file of files) {
      for (const rule of rules) {
        if (!rule.enabled) continue;
        const hits = evaluateCustomAstRulesOnFile(file, [rule]);
        perRuleCounts[rule.id] = (perRuleCounts[rule.id] || 0) + hits.length;
        for (const diag of hits) {
          allDiagnostics.push({ ...diag, fileName: file.name });
        }
      }
    }

    return { perRuleCounts, allDiagnostics };
  }, [files, rules]);

  const inspectFile: ApexFile = useMemo(() => {
    if (inspectSourceId === 'custom-snippet') {
      return {
        id: 'custom-ast-snippet',
        name: 'OrderAuditPolicySample.cls',
        kind: 'class',
        apiVersion: '62.0',
        code: customSnippet,
        updatedAt: '',
      };
    }
    return files.find((f) => f.id === inspectSourceId) || files[0];
  }, [inspectSourceId, customSnippet, files]);

  const inspectAst = useMemo(() => parseApexAst(inspectFile), [inspectFile]);

  const draftRulePreview = useMemo(() => {
    const simulatedRule: CustomAstRule = {
      ...draft,
      id: editingRuleId || 'draft-preview',
      enabled: true,
    };
    const previewDiagnostics = evaluateCustomAstRulesOnFile(inspectFile, [simulatedRule]);
    const matchedNodeIds = new Set<string>();

    walkApexAst(inspectAst, (node, ancestors) => {
      if (node.type !== simulatedRule.targetNodeType) return;
      if (
        simulatedRule.ancestorRequirement &&
        simulatedRule.ancestorRequirement !== 'none' &&
        !ancestors.some((a) => a.type === simulatedRule.ancestorRequirement)
      ) {
        return;
      }
      const matched =
        simulatedRule.predicates.length === 0
          ? true
          : simulatedRule.matchMode === 'all'
            ? simulatedRule.predicates.every((p) => evaluatePredicate(node, p))
            : simulatedRule.predicates.some((p) => evaluatePredicate(node, p));

      if (matched) {
        matchedNodeIds.add(node.id);
      }
    });

    return { previewDiagnostics, matchedNodeIds };
  }, [draft, editingRuleId, inspectFile, inspectAst]);

  const resolvedTargetNode: TargetAstNodeType =
    draft.targetNodeType === 'CompilationUnit' ? 'ClassDeclaration' : draft.targetNodeType;
  const targetSchema = AST_NODE_FIELD_SCHEMA[resolvedTargetNode] || [];
  const enabledCount = rules.filter((r) => r.enabled).length;
  const validationErrors = useMemo(() => validateRuleDraft(draft), [draft]);

  const handleSelectRuleToEdit = (rule: CustomAstRule) => {
    setEditingRuleId(rule.id);
    setDraft({
      ruleId: rule.ruleId,
      name: rule.name,
      description: rule.description,
      enabled: rule.enabled,
      severity: rule.severity,
      scope: rule.scope,
      targetNodeType: rule.targetNodeType,
      matchMode: rule.matchMode,
      ancestorRequirement: rule.ancestorRequirement || 'none',
      predicates: rule.predicates.map((p) => ({ ...p })),
      suggestion: rule.suggestion,
    });
  };

  const handleStartNewRule = () => {
    setEditingRuleId(null);
    setDraft(createEmptyDraft(rules.length));
  };

  const handleApplyRecipe = (recipeIndex: number) => {
    const recipe = AST_RULE_RECIPES[recipeIndex];
    if (!recipe) return;
    setEditingRuleId(null);
    setDraft({
      ...recipe.template,
      predicates: recipe.template.predicates.map((p, idx) => ({
        ...p,
        id: `pred-${Date.now()}-${idx}`,
      })),
    });
  };

  const handleTargetNodeChange = (nextNodeType: TargetAstNodeType) => {
    const schemaFields = AST_NODE_FIELD_SCHEMA[nextNodeType] || [];
    const firstField = schemaFields[0];
    setDraft((prev) => ({
      ...prev,
      targetNodeType: nextNodeType,
      predicates:
        prev.predicates.length > 0
          ? prev.predicates.map((p, i) => {
              const valid = schemaFields.some((sf) => sf.key === p.field);
              if (valid) return p;
              const fallback = schemaFields[i % Math.max(1, schemaFields.length)] || firstField;
              return {
                ...p,
                field: fallback ? fallback.key : 'name',
                operator: fallback?.valueType === 'boolean' ? 'is_true' : fallback?.valueType === 'number' ? 'gt' : 'equals',
                value: fallback?.valueType === 'boolean' ? 'true' : '',
              };
            })
          : firstField
            ? [
                {
                  id: `pred-${Date.now()}`,
                  field: firstField.key,
                  operator:
                    firstField.valueType === 'boolean'
                      ? 'is_true'
                      : firstField.valueType === 'number'
                        ? 'gt'
                        : 'equals',
                  value: firstField.valueType === 'boolean' ? 'true' : '',
                },
              ]
            : [],
    }));
  };

  const handleAddPredicate = () => {
    const firstField = targetSchema[0];
    const newPred: AstRulePredicate = {
      id: `pred-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      field: firstField ? firstField.key : 'name',
      operator:
        firstField?.valueType === 'boolean'
          ? 'is_true'
          : firstField?.valueType === 'number'
            ? 'gt'
            : 'equals',
      value: firstField?.valueType === 'boolean' ? 'true' : '',
    };
    setDraft((prev) => ({
      ...prev,
      predicates: [...prev.predicates, newPred],
    }));
  };

  const handleUpdatePredicate = (
    predId: string,
    patch: Partial<AstRulePredicate>
  ) => {
    setDraft((prev) => ({
      ...prev,
      predicates: prev.predicates.map((p) => (p.id === predId ? { ...p, ...patch } : p)),
    }));
  };

  const handleRemovePredicate = (predId: string) => {
    setDraft((prev) => ({
      ...prev,
      predicates: prev.predicates.filter((p) => p.id !== predId),
    }));
  };

  const handleSaveRule = (saveAsCopy = false) => {
    if (validationErrors.length > 0) return;
    const cleanRuleId = draft.ruleId.trim();
    const cleanName = draft.name.trim();

    if (editingRuleId && !saveAsCopy) {
      const updated = rules.map((r) =>
        r.id === editingRuleId
          ? {
              ...draft,
              id: editingRuleId,
              ruleId: cleanRuleId,
              name: cleanName,
            }
          : r
      );
      onChangeRules(updated);
    } else {
      const newId = `rule-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const newRule: CustomAstRule = {
        ...draft,
        id: newId,
        ruleId: saveAsCopy ? `${cleanRuleId}-COPY` : cleanRuleId,
        name: saveAsCopy ? `${cleanName} (Copy)` : cleanName,
        enabled: true,
      };
      onChangeRules([newRule, ...rules]);
      setEditingRuleId(newId);
    }
  };

  const handleToggleRuleEnabled = (ruleId: string) => {
    onChangeRules(
      rules.map((r) => (r.id === ruleId ? { ...r, enabled: !r.enabled } : r))
    );
  };

  const handleDeleteRule = (ruleId: string) => {
    const remaining = rules.filter((r) => r.id !== ruleId);
    onChangeRules(remaining);
    if (editingRuleId === ruleId) {
      if (remaining[0]) {
        handleSelectRuleToEdit(remaining[0]);
      } else {
        handleStartNewRule();
      }
    }
  };

  const handleExportRulesJson = () => {
    const payload = JSON.stringify(rules, null, 2);
    navigator.clipboard?.writeText(payload);
    setCopiedPolicy(true);
    setTimeout(() => setCopiedPolicy(false), 1800);
  };

  const handleDownloadPolicyJson = () => {
    const payload = JSON.stringify(rules, null, 2);
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'apexforge-custom-ast-rules.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportPolicySubmit = (mode: 'merge' | 'replace') => {
    const res = parseImportedPolicyJson(importText);
    if (res.error) {
      setImportError(res.error);
      return;
    }
    setImportError(null);
    if (mode === 'replace') {
      onChangeRules(res.rules);
      if (res.rules[0]) handleSelectRuleToEdit(res.rules[0]);
    } else {
      const existingCodes = new Set(rules.map((r) => r.ruleId.toLowerCase()));
      const uniqueNew = res.rules.filter(
        (r) => !existingCodes.has(r.ruleId.toLowerCase())
      );
      const merged = [...uniqueNew, ...rules];
      onChangeRules(merged);
      if (uniqueNew[0]) handleSelectRuleToEdit(uniqueNew[0]);
    }
    setIsImportOpen(false);
    setImportText('');
  };

  const handleToggleAstCollapse = (nodeId: string) => {
    setCollapsedAstIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  };

  const handleClickAstNode = (node: ApexAstNode) => {
    setSelectedAstNode(node);
    if (node.type !== 'CompilationUnit') {
      handleTargetNodeChange(node.type);
    }
  };

  const handleAddPredicateFromAstProperty = (
    node: ApexAstNode,
    fieldKey: string,
    rawVal: unknown
  ) => {
    if (node.type === 'CompilationUnit') return;
    const isBool = typeof rawVal === 'boolean';
    const isNum = typeof rawVal === 'number';
    const newPred: AstRulePredicate = {
      id: `pred-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      field: fieldKey,
      operator: isBool ? (rawVal ? 'is_true' : 'is_false') : isNum ? 'gt' : 'equals',
      value: isBool ? String(rawVal) : String(rawVal ?? ''),
    };
    setDraft((prev) => ({
      ...prev,
      targetNodeType: node.type,
      predicates: [...prev.predicates.filter((p) => p.field !== fieldKey), newPred],
    }));
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 dark:bg-slate-950 p-4 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header + Summary Metrics */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <SlidersHorizontal className="w-5 h-5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>Custom Apex AST Linter Rule Builder</span>
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Define organization coding standards with custom AST node traversal predicates evaluated live across workspace Apex classes and triggers.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleStartNewRule}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>New Rule</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setIsImportOpen((v) => !v);
                setImportError(null);
              }}
              aria-expanded={isImportOpen}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Import Policy</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPolicyJson}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download JSON</span>
            </button>

            <button
              type="button"
              onClick={handleExportRulesJson}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {copiedPolicy ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{copiedPolicy ? 'Copied Policy JSON' : 'Copy Policy JSON'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onResetRules();
                if (DEFAULT_CUSTOM_AST_RULES[0]) {
                  handleSelectRuleToEdit(DEFAULT_CUSTOM_AST_RULES[0]);
                } else {
                  setEditingRuleId(null);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reset Defaults</span>
            </button>
          </div>
        </div>

        {isImportOpen && (
          <section
            aria-label="Import custom AST policy JSON"
            className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider">
                Import Policy JSON Pack
              </h2>
              <button
                type="button"
                aria-label="Close import panel"
                onClick={() => setIsImportOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <textarea
              aria-label="Policy JSON payload"
              rows={4}
              value={importText}
              onChange={(e) => {
                setImportText(e.target.value);
                setImportError(null);
              }}
              placeholder='[{"ruleId":"TEAM-01","name":"Disallow Without Sharing","targetNodeType":"ClassDeclaration","predicates":[{"field":"sharingMode","operator":"equals","value":"without sharing"}]}]'
              className="w-full p-2.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
            />
            {importError && (
              <p className="text-xs text-rose-600 dark:text-rose-400" role="alert">
                {importError}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => handleImportPolicySubmit('merge')}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md"
              >
                Merge into Library
              </button>
              <button
                type="button"
                onClick={() => handleImportPolicySubmit('replace')}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md"
              >
                Replace Library
              </button>
            </div>
          </section>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Active Custom Rules
            </div>
            <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {enabledCount} / {rules.length}
            </div>
          </div>

          <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Workspace Rule Violations
            </div>
            <div
              className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
                workspaceRuleMatches.allDiagnostics.length > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {workspaceRuleMatches.allDiagnostics.length}
            </div>
          </div>

          <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Draft Preview Matches
            </div>
            <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-sky-600 dark:text-sky-400">
              {draftRulePreview.previewDiagnostics.length}
            </div>
          </div>
        </div>

        {/* Main 2-Column Builder Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Rule Library & Workspace Violation Matches */}
          <div className="lg:col-span-5 space-y-6">
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Org Rule Policy Library ({rules.length})
                </h2>
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  {enabledCount} active
                </span>
              </div>

              {rules.length === 0 ? (
                <p className="p-6 text-xs text-slate-500 dark:text-slate-400 text-center">
                  No custom AST rules configured. Create a rule or load a recipe on the right.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[420px] overflow-y-auto">
                  {rules.map((rule) => {
                    const isEditing = editingRuleId === rule.id;
                    const matchCount = workspaceRuleMatches.perRuleCounts[rule.id] || 0;
                    const sevColor =
                      rule.severity === 'error'
                        ? 'text-red-600 dark:text-red-400'
                        : rule.severity === 'warning'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-sky-600 dark:text-sky-400';

                    return (
                      <div
                        key={rule.id}
                        className={`p-3.5 transition-colors ${
                          isEditing
                            ? 'bg-sky-50/60 dark:bg-sky-950/25'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <label className="flex items-start gap-2.5 min-w-0 cursor-pointer flex-1">
                            <input
                              type="checkbox"
                              checked={rule.enabled}
                              onChange={() => handleToggleRuleEnabled(rule.id)}
                              aria-label={`Enable rule ${rule.ruleId}`}
                              className="mt-1 rounded border-slate-300 dark:border-slate-700 text-sky-600 focus:ring-sky-500"
                            />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
                                <span className="font-semibold text-slate-700 dark:text-slate-300">
                                  {rule.ruleId}
                                </span>
                                <span className="text-slate-400" aria-hidden="true">·</span>
                                <span className={`font-semibold uppercase ${sevColor}`}>
                                  {rule.severity}
                                </span>
                                <span className="text-slate-400" aria-hidden="true">·</span>
                                <span className="text-slate-500 dark:text-slate-400">
                                  {rule.targetNodeType}
                                </span>
                              </div>
                              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 mt-1">
                                {rule.name}
                              </div>
                              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 line-clamp-2">
                                {rule.description}
                              </p>
                            </div>
                          </label>

                          <div className="flex flex-col items-end gap-1.5 shrink-0">
                            <span className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                              {matchCount} {matchCount === 1 ? 'hit' : 'hits'}
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleSelectRuleToEdit(rule)}
                                className="px-2 py-1 text-[11px] font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-100/70 dark:hover:bg-sky-900/50 rounded"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                aria-label={`Delete rule ${rule.ruleId}`}
                                onClick={() => handleDeleteRule(rule.id)}
                                className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Workspace Violation Matches */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Live Workspace Violations ({workspaceRuleMatches.allDiagnostics.length})
                </h2>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Synced to Problems tab
                </span>
              </div>

              {workspaceRuleMatches.allDiagnostics.length === 0 ? (
                <p className="p-5 text-xs text-slate-500 dark:text-slate-400 text-center">
                  All workspace Apex files comply with active custom AST rules.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[340px] overflow-y-auto">
                  {workspaceRuleMatches.allDiagnostics.map((diag) => {
                    const SevIcon =
                      diag.severity === 'error'
                        ? AlertCircle
                        : diag.severity === 'warning'
                          ? AlertTriangle
                          : Info;
                    return (
                      <div
                        key={diag.id}
                        className="p-3 flex items-start justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                      >
                        <div className="flex items-start gap-2 min-w-0">
                          <SevIcon
                            className={`w-4 h-4 mt-0.5 shrink-0 ${
                              diag.severity === 'error'
                                ? 'text-red-600 dark:text-red-400'
                                : diag.severity === 'warning'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-sky-600 dark:text-sky-400'
                            }`}
                            aria-hidden="true"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                              {diag.message}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                              {diag.fileName}:{diag.line} · {diag.ruleId}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => onJumpToSource(diag.fileId, diag.line)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/60 rounded shrink-0"
                        >
                          <span>Inspect</span>
                          <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Right Column: Visual Rule Editor + Live AST Explorer & TestBench */}
          <div className="lg:col-span-7 space-y-6">
            {/* Visual AST Rule Builder Form */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {editingRuleId ? `Edit AST Rule (${draft.ruleId})` : 'Create New AST Traversal Rule'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Target an Apex AST node type, optional loop/block ancestor, and property predicates.
                  </p>
                </div>
              </div>

              {/* 1-Click Recipes */}
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <Sparkles className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                  <span>Quick AST Rule Recipes</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {AST_RULE_RECIPES.map((recipe, idx) => (
                    <button
                      key={recipe.template.ruleId}
                      type="button"
                      onClick={() => handleApplyRecipe(idx)}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-sky-950/50 hover:text-sky-700 dark:hover:text-sky-300 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors"
                    >
                      {recipe.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Rule Metadata Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-4">
                  <label
                    htmlFor="ast-rule-id"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Rule Code
                  </label>
                  <input
                    id="ast-rule-id"
                    type="text"
                    value={draft.ruleId}
                    onChange={(e) => setDraft((p) => ({ ...p, ruleId: e.target.value }))}
                    placeholder="ORG-STD-005"
                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                <div className="sm:col-span-8">
                  <label
                    htmlFor="ast-rule-name"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Rule Title
                  </label>
                  <input
                    id="ast-rule-name"
                    type="text"
                    value={draft.name}
                    onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
                    placeholder="Describe the coding standard check..."
                    className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                <div className="sm:col-span-4">
                  <label
                    htmlFor="ast-rule-severity"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Severity
                  </label>
                  <select
                    id="ast-rule-severity"
                    value={draft.severity}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        severity: e.target.value as ApexDiagnosticSeverity,
                      }))
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  >
                    <option value="error">Error</option>
                    <option value="warning">Warning</option>
                    <option value="info">Info</option>
                  </select>
                </div>

                <div className="sm:col-span-4">
                  <label
                    htmlFor="ast-rule-scope"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    File Scope
                  </label>
                  <select
                    id="ast-rule-scope"
                    value={draft.scope}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, scope: e.target.value as AstRuleScope }))
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  >
                    <option value="non-test">Non-Test Classes & Triggers</option>
                    <option value="all">All Apex Files</option>
                    <option value="class">Classes Only (Non-Test)</option>
                    <option value="trigger">Triggers Only</option>
                    <option value="test">@isTest Files Only</option>
                  </select>
                </div>

                <div className="sm:col-span-4">
                  <label
                    htmlFor="ast-rule-match-mode"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Condition Combinator
                  </label>
                  <select
                    id="ast-rule-match-mode"
                    value={draft.matchMode}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, matchMode: e.target.value as 'all' | 'any' }))
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  >
                    <option value="all">Match ALL conditions (AND)</option>
                    <option value="any">Match ANY condition (OR)</option>
                  </select>
                </div>

                <div className="sm:col-span-6">
                  <label
                    htmlFor="ast-target-node"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Target AST Node Type
                  </label>
                  <select
                    id="ast-target-node"
                    value={draft.targetNodeType}
                    onChange={(e) =>
                      handleTargetNodeChange(e.target.value as TargetAstNodeType)
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  >
                    {(Object.keys(AST_NODE_TYPE_LABELS) as TargetAstNodeType[]).map((nodeKey) => (
                      <option key={nodeKey} value={nodeKey}>
                        {nodeKey}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-6">
                  <label
                    htmlFor="ast-ancestor-req"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Required Ancestor Constraint
                  </label>
                  <select
                    id="ast-ancestor-req"
                    value={draft.ancestorRequirement || 'none'}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        ancestorRequirement: e.target.value as CustomAstRule['ancestorRequirement'],
                      }))
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  >
                    {ANCESTOR_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* AST Property Predicates */}
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    AST Node Predicates ({draft.predicates.length})
                  </span>
                  <button
                    type="button"
                    onClick={handleAddPredicate}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/60 border border-sky-200 dark:border-sky-800 rounded-md"
                  >
                    <Plus className="w-3 h-3" aria-hidden="true" />
                    <span>Add Condition</span>
                  </button>
                </div>

                {draft.predicates.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 p-3 bg-slate-50 dark:bg-slate-950 border border-dashed border-slate-300 dark:border-slate-700 rounded-lg">
                    No property filters defined — rule will match every {draft.targetNodeType} matching scope and ancestor constraints.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {draft.predicates.map((pred) => {
                      const fieldMeta =
                        targetSchema.find((f) => f.key === pred.field) || targetSchema[0];
                      const isUnaryBool =
                        pred.operator === 'is_true' || pred.operator === 'is_false';

                      return (
                        <div
                          key={pred.id}
                          className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                        >
                          <div className="sm:col-span-4">
                            <select
                              aria-label="AST property field"
                              value={pred.field}
                              onChange={(e) => {
                                const nextKey = e.target.value;
                                const meta = targetSchema.find((sf) => sf.key === nextKey);
                                handleUpdatePredicate(pred.id, {
                                  field: nextKey,
                                  operator:
                                    meta?.valueType === 'boolean'
                                      ? 'is_true'
                                      : meta?.valueType === 'number'
                                        ? 'gt'
                                        : 'equals',
                                  value: meta?.valueType === 'boolean' ? 'true' : '',
                                });
                              }}
                              className="w-full px-2 py-1.5 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                            >
                              {targetSchema.map((f) => (
                                <option key={f.key} value={f.key}>
                                  {f.label}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="sm:col-span-3">
                            <select
                              aria-label="Predicate operator"
                              value={pred.operator}
                              onChange={(e) => {
                                const nextOp = e.target.value as AstConditionOperator;
                                handleUpdatePredicate(pred.id, {
                                  operator: nextOp,
                                  value:
                                    nextOp === 'is_true'
                                      ? 'true'
                                      : nextOp === 'is_false'
                                        ? 'false'
                                        : pred.value,
                                });
                              }}
                              className="w-full px-2 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                            >
                              {OPERATOR_LABELS.map((op) => (
                                <option key={op.value} value={op.value}>
                                  {op.label}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="sm:col-span-4">
                            <input
                              type="text"
                              aria-label="Comparison value"
                              disabled={isUnaryBool}
                              value={isUnaryBool ? pred.operator : pred.value}
                              onChange={(e) =>
                                handleUpdatePredicate(pred.id, { value: e.target.value })
                              }
                              placeholder={fieldMeta?.hint || 'Expected value'}
                              className="w-full px-2 py-1.5 text-xs font-mono bg-white dark:bg-slate-900 disabled:opacity-50 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100"
                            />
                          </div>

                          <div className="sm:col-span-1 flex justify-end">
                            <button
                              type="button"
                              aria-label="Remove condition"
                              onClick={() => handleRemovePredicate(pred.id)}
                              className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Suggestion / Guidance */}
              <div>
                <label
                  htmlFor="ast-rule-suggestion"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Developer Remediation Suggestion
                </label>
                <input
                  id="ast-rule-suggestion"
                  type="text"
                  value={draft.suggestion}
                  onChange={(e) => setDraft((p) => ({ ...p, suggestion: e.target.value }))}
                  placeholder="Recommended fix shown in Editor Problems & AI Fix prompts..."
                  className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                />
              </div>

              {validationErrors.length > 0 && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 text-xs text-rose-700 dark:text-rose-300 space-y-1"
                >
                  {validationErrors.map((err) => (
                    <div key={err}>{err}</div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                {editingRuleId && (
                  <button
                    type="button"
                    disabled={validationErrors.length > 0}
                    onClick={() => handleSaveRule(true)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 rounded-lg transition-colors"
                  >
                    Save as New Rule
                  </button>
                )}
                <button
                  type="button"
                  disabled={validationErrors.length > 0}
                  onClick={() => handleSaveRule(false)}
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-lg transition-colors"
                >
                  {editingRuleId ? 'Update Rule' : 'Save Rule'}
                </button>
              </div>
            </section>

            {/* Live Rule TestBench & Parsed AST Tree Explorer */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <Code2 className="w-4 h-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                    <span>Live AST Explorer & Draft Rule TestBench</span>
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Click any AST node below to inspect its properties or target its node type in your rule.
                  </p>
                </div>

                <div>
                  <label htmlFor="ast-inspect-source" className="sr-only">
                    Apex Source to Inspect
                  </label>
                  <select
                    id="ast-inspect-source"
                    value={inspectSourceId}
                    onChange={(e) => {
                      setInspectSourceId(e.target.value);
                      setSelectedAstNode(null);
                    }}
                    className="px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                  >
                    <option value="custom-snippet">Custom TestBench Snippet</option>
                    {files.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {inspectSourceId === 'custom-snippet' && (
                <div>
                  <label htmlFor="ast-snippet-editor" className="sr-only">
                    Apex TestBench Snippet
                  </label>
                  <textarea
                    id="ast-snippet-editor"
                    rows={7}
                    spellCheck={false}
                    value={customSnippet}
                    onChange={(e) => setCustomSnippet(e.target.value)}
                    className="w-full p-3 text-xs font-mono leading-relaxed bg-slate-950 text-slate-100 border border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
              )}

              {/* Draft Rule Preview Matches */}
              <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Draft Rule Dry-Run Results on {inspectFile.name}
                  </span>
                  <span className="font-mono tabular-nums text-sky-700 dark:text-sky-300 font-semibold">
                    {draftRulePreview.previewDiagnostics.length} match
                    {draftRulePreview.previewDiagnostics.length === 1 ? '' : 'es'}
                  </span>
                </div>

                {draftRulePreview.previewDiagnostics.length === 0 ? (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Current draft predicates did not fire on {inspectFile.name}.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {draftRulePreview.previewDiagnostics.map((d) => (
                      <div
                        key={d.id}
                        className="text-xs px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/70 rounded flex items-center justify-between gap-2"
                      >
                        <span className="text-slate-800 dark:text-slate-200 truncate">
                          {d.message}
                        </span>
                        <span className="font-mono tabular-nums text-[11px] text-amber-700 dark:text-amber-300 shrink-0">
                          Line {d.line}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Parsed AST Tree + Selected Node Properties */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                <div className="md:col-span-7 border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50/70 dark:bg-slate-950 p-2 max-h-72 overflow-y-auto">
                  <AstTreeBranch
                    node={inspectAst}
                    depth={0}
                    targetNodeType={draft.targetNodeType}
                    matchedNodeIds={draftRulePreview.matchedNodeIds}
                    selectedNodeId={selectedAstNode?.id ?? null}
                    collapsedIds={collapsedAstIds}
                    onToggleCollapse={handleToggleAstCollapse}
                    onSelectNode={handleClickAstNode}
                  />
                </div>

                <div className="md:col-span-5 border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50/70 dark:bg-slate-950 p-3 space-y-2">
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 border-b border-slate-200 dark:border-slate-800 pb-1.5">
                    Selected AST Node Metadata
                  </div>

                  {!selectedAstNode ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Click any AST node in the tree to inspect its parsed fields and line range.
                    </p>
                  ) : (
                    <div className="space-y-1.5 text-xs">
                      <div className="font-mono font-semibold text-sky-700 dark:text-sky-300">
                        {selectedAstNode.type}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        Lines {selectedAstNode.line}–{selectedAstNode.endLine}
                      </div>
                      <dl className="divide-y divide-slate-200 dark:divide-slate-800 pt-1">
                        {Object.entries(selectedAstNode.properties).map(([k, v]) => (
                          <div key={k} className="py-1.5 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <dt className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                {k}
                              </dt>
                              <dd className="font-mono text-[11px] text-slate-900 dark:text-slate-100 truncate max-w-[155px]">
                                {String(v)}
                              </dd>
                            </div>
                            {selectedAstNode.type !== 'CompilationUnit' && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleAddPredicateFromAstProperty(selectedAstNode, k, v)
                                }
                                title={`Use ${k} = ${String(v)} as rule predicate`}
                                className="px-1.5 py-0.5 text-[10px] font-medium text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 rounded hover:bg-sky-100 dark:hover:bg-sky-900/60 shrink-0"
                              >
                                + Filter
                              </button>
                            )}
                          </div>
                        ))}
                      </dl>
                    </div>
                  )}
                </div>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}

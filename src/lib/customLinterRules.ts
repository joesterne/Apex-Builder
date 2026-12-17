import { parseApexAst, walkApexAst } from './apexAst';
import { createFileAnalysisCache, type FileAnalysisCache } from './fileAnalysisCache';
import type {
  ApexAstNode,
  ApexDiagnostic,
  ApexFile,
  AstRulePredicate,
  CustomAstRule,
} from './apexTypes';

export const CUSTOM_RULES_STORAGE_KEY = 'apexforge_custom_ast_rules_v1';

const MAX_REGEX_CACHE = 128;
const compiledRegexCache = new Map<string, RegExp | null>();
const customRuleResultsByRuleset = new WeakMap<
  CustomAstRule[],
  FileAnalysisCache<ApexDiagnostic[]>
>();

function getCompiledRegex(pattern: string): RegExp | null {
  if (compiledRegexCache.has(pattern)) {
    return compiledRegexCache.get(pattern) ?? null;
  }
  let compiled: RegExp | null = null;
  try {
    compiled = new RegExp(pattern, 'i');
  } catch {
    compiled = null;
  }
  if (compiledRegexCache.size >= MAX_REGEX_CACHE) {
    const firstKey = compiledRegexCache.keys().next().value;
    if (firstKey !== undefined) compiledRegexCache.delete(firstKey);
  }
  compiledRegexCache.set(pattern, compiled);
  return compiled;
}

export const DEFAULT_CUSTOM_AST_RULES: CustomAstRule[] = [
  {
    id: 'rule-no-system-debug',
    ruleId: 'ORG-STD-001',
    name: 'Avoid System.debug() in Production Apex',
    description:
      'Flags calls to System.debug(...) in non-test classes and triggers that increase CPU overhead and clutter debug logs.',
    enabled: true,
    severity: 'warning',
    scope: 'non-test',
    targetNodeType: 'MethodCallExpression',
    matchMode: 'all',
    ancestorRequirement: 'none',
    predicates: [
      { id: 'p-debug-1', field: 'qualifier', operator: 'equals', value: 'System' },
      { id: 'p-debug-2', field: 'methodName', operator: 'equals', value: 'debug' },
    ],
    suggestion: 'Remove System.debug() or route diagnostics through a configurable Nebula/custom Logger utility.',
  },
  {
    id: 'rule-no-empty-catch',
    ruleId: 'ORG-STD-002',
    name: 'Prohibit Empty Catch Blocks',
    description:
      'Detects try/catch CatchBlock AST nodes with empty bodies that silently swallow exceptions.',
    enabled: true,
    severity: 'error',
    scope: 'non-test',
    targetNodeType: 'CatchBlock',
    matchMode: 'all',
    ancestorRequirement: 'none',
    predicates: [{ id: 'p-catch-1', field: 'isEmptyBlock', operator: 'is_true', value: 'true' }],
    suggestion: 'Log the exception, wrap in a typed custom exception, or surface it via AuraHandledException.',
  },
  {
    id: 'rule-max-params',
    ruleId: 'ORG-STD-003',
    name: 'Limit Method Parameter Count (> 4 Params)',
    description:
      'Enforces maintainable method signatures by flagging MethodDeclaration AST nodes with more than 4 parameters.',
    enabled: true,
    severity: 'info',
    scope: 'non-test',
    targetNodeType: 'MethodDeclaration',
    matchMode: 'all',
    ancestorRequirement: 'none',
    predicates: [{ id: 'p-params-1', field: 'paramCount', operator: 'gt', value: '4' }],
    suggestion: 'Consolidate parameters into an Apex wrapper/DTO request class.',
  },
  {
    id: 'rule-soql-require-limit',
    ruleId: 'ORG-STD-004',
    name: 'Require Explicit LIMIT on SOQL Queries',
    description:
      'Checks SoqlExpression AST nodes inside non-test files to ensure queries specify an upper-bound LIMIT clause.',
    enabled: false,
    severity: 'info',
    scope: 'non-test',
    targetNodeType: 'SoqlExpression',
    matchMode: 'all',
    ancestorRequirement: 'none',
    predicates: [{ id: 'p-limit-1', field: 'hasLimit', operator: 'is_false', value: 'false' }],
    suggestion: 'Add an explicit LIMIT clause (or Database.getQueryLocator for batches) to guard 50,000-row heap limits.',
  },
];

export const AST_RULE_RECIPES: Array<{
  label: string;
  template: Omit<CustomAstRule, 'id'>;
}> = [
  {
    label: 'Disallow Database.query (Dynamic SOQL)',
    template: {
      ruleId: 'ORG-SEC-010',
      name: 'Flag Unsanitized Dynamic SOQL (Database.query)',
      description: 'Targets Database.query(...) MethodCallExpression nodes for SOQL injection review.',
      enabled: true,
      severity: 'warning',
      scope: 'non-test',
      targetNodeType: 'MethodCallExpression',
      matchMode: 'all',
      ancestorRequirement: 'none',
      predicates: [
        { id: 'rec-dq-1', field: 'qualifier', operator: 'equals', value: 'Database' },
        { id: 'rec-dq-2', field: 'methodName', operator: 'matches_regex', value: '^query(WithBinds)?$' },
      ],
      suggestion: 'Prefer static SOQL with bind variables or Database.queryWithBinds(..., AccessLevel.USER_MODE).',
    },
  },
  {
    label: 'Flag High Cyclomatic Complexity (> 6)',
    template: {
      ruleId: 'ORG-CMPLX-001',
      name: 'High Method Cyclomatic Complexity (> 6)',
      description: 'Identifies complex MethodDeclaration AST subtrees that should be decomposed.',
      enabled: true,
      severity: 'warning',
      scope: 'non-test',
      targetNodeType: 'MethodDeclaration',
      matchMode: 'all',
      ancestorRequirement: 'none',
      predicates: [{ id: 'rec-cc-1', field: 'cyclomaticComplexity', operator: 'gt', value: '6' }],
      suggestion: 'Extract branching blocks into small private helper methods with early returns.',
    },
  },
  {
    label: 'Require User Mode on DML Statements',
    template: {
      ruleId: 'ORG-SEC-012',
      name: 'Enforce "as user" / USER_MODE on DML',
      description: 'Targets DmlStatement AST nodes lacking explicit user-mode FLS/CRUD enforcement.',
      enabled: true,
      severity: 'warning',
      scope: 'non-test',
      targetNodeType: 'DmlStatement',
      matchMode: 'all',
      ancestorRequirement: 'none',
      predicates: [{ id: 'rec-dml-1', field: 'usesUserMode', operator: 'is_false', value: 'false' }],
      suggestion: 'Use "insert as user records;" or Database.insert(records, AccessLevel.USER_MODE).',
    },
  },
  {
    label: 'Detect Async Enqueue inside Loop',
    template: {
      ruleId: 'ORG-QUAL-002',
      name: 'Detect Async Enqueue inside Loop',
      description: 'Flags System.enqueueJob inside ForStatement or WhileStatement AST ancestors.',
      enabled: true,
      severity: 'error',
      scope: 'non-test',
      targetNodeType: 'MethodCallExpression',
      matchMode: 'all',
      ancestorRequirement: 'ForStatement',
      predicates: [
        { id: 'rec-enq-1', field: 'qualifier', operator: 'equals', value: 'System' },
        { id: 'rec-enq-2', field: 'methodName', operator: 'equals', value: 'enqueueJob' },
      ],
      suggestion: 'Batch payloads and enqueue a single Queueable outside the loop.',
    },
  },
];

function fileMatchesScope(file: ApexFile, rule: CustomAstRule): boolean {
  const isTest = file.kind === 'test' || /@isTest/i.test(file.code);
  switch (rule.scope) {
    case 'all':
      return true;
    case 'non-test':
      return !isTest;
    case 'class':
      return file.kind === 'class' && !isTest;
    case 'trigger':
      return file.kind === 'trigger';
    case 'test':
      return isTest;
  }
}

export function evaluatePredicate(node: ApexAstNode, predicate: AstRulePredicate): boolean {
  const raw = node.properties[predicate.field];
  if (raw === undefined) {
    return false;
  }

  const strActual = String(raw);
  const strExpected = predicate.value.trim();

  switch (predicate.operator) {
    case 'is_true':
      return raw === true || strActual.toLowerCase() === 'true';
    case 'is_false':
      return raw === false || strActual.toLowerCase() === 'false';
    case 'equals':
      return strActual.toLowerCase() === strExpected.toLowerCase();
    case 'not_equals':
      return strActual.toLowerCase() !== strExpected.toLowerCase();
    case 'contains':
      return strActual.toLowerCase().includes(strExpected.toLowerCase());
    case 'not_contains':
      return !strActual.toLowerCase().includes(strExpected.toLowerCase());
    case 'matches_regex': {
      if (!strExpected) return false;
      const re = getCompiledRegex(strExpected);
      return re ? re.test(strActual) : false;
    }
    case 'gt': {
      const a = Number(raw);
      const b = Number(strExpected);
      return Number.isFinite(a) && Number.isFinite(b) && a > b;
    }
    case 'lt': {
      const a = Number(raw);
      const b = Number(strExpected);
      return Number.isFinite(a) && Number.isFinite(b) && a < b;
    }
  }
}

export function evaluateCustomAstRulesOnFile(
  file: ApexFile,
  rules: CustomAstRule[]
): ApexDiagnostic[] {
  let fileCache = customRuleResultsByRuleset.get(rules);
  if (!fileCache) {
    fileCache = createFileAnalysisCache<ApexDiagnostic[]>();
    customRuleResultsByRuleset.set(rules, fileCache);
  }
  return fileCache.getOrCompute(file, (f) => computeCustomAstRulesOnFile(f, rules));
}

function computeCustomAstRulesOnFile(
  file: ApexFile,
  rules: CustomAstRule[]
): ApexDiagnostic[] {
  const activeRules = rules.filter((r) => r.enabled && fileMatchesScope(file, r));
  if (activeRules.length === 0) return [];

  const ast = parseApexAst(file);
  const diagnostics: ApexDiagnostic[] = [];

  walkApexAst(ast, (node, ancestors) => {
    for (const rule of activeRules) {
      if (node.type !== rule.targetNodeType) continue;

      if (
        rule.ancestorRequirement &&
        rule.ancestorRequirement !== 'none' &&
        !ancestors.some((a) => a.type === rule.ancestorRequirement)
      ) {
        continue;
      }

      const matched =
        rule.predicates.length === 0
          ? true
          : rule.matchMode === 'all'
            ? rule.predicates.every((p) => evaluatePredicate(node, p))
            : rule.predicates.some((p) => evaluatePredicate(node, p));

      if (matched) {
        diagnostics.push({
          id: `${file.id}-${rule.id}-${node.id}`,
          fileId: file.id,
          line: node.line,
          ruleId: rule.ruleId,
          severity: rule.severity,
          message: `[Custom AST] ${rule.name} (${node.label})`,
          suggestion: rule.suggestion,
        });
      }
    }
  });

  return diagnostics;
}

export function loadSavedCustomAstRules(): CustomAstRule[] {
  try {
    const raw = localStorage.getItem(CUSTOM_RULES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as CustomAstRule[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Fallback to defaults
  }
  return DEFAULT_CUSTOM_AST_RULES;
}

export function validateRuleDraft(
  rule: Pick<CustomAstRule, 'ruleId' | 'name' | 'predicates'>
): string[] {
  const errors: string[] = [];
  if (!rule.ruleId.trim()) {
    errors.push('Rule Code cannot be empty.');
  }
  if (!rule.name.trim()) {
    errors.push('Rule Title cannot be empty.');
  }

  rule.predicates.forEach((pred, index) => {
    const idxLabel = `Condition ${index + 1} (${pred.field})`;
    if (pred.operator === 'matches_regex') {
      if (!pred.value.trim()) {
        errors.push(`${idxLabel}: regular expression pattern cannot be empty.`);
      } else {
        try {
          new RegExp(pred.value.trim(), 'i');
        } catch {
          errors.push(`${idxLabel}: invalid regular expression "${pred.value}".`);
        }
      }
    } else if (pred.operator === 'gt' || pred.operator === 'lt') {
      const n = Number(pred.value.trim());
      if (!pred.value.trim() || !Number.isFinite(n)) {
        errors.push(`${idxLabel}: numeric threshold required for "${pred.operator}" comparison.`);
      }
    }
  });

  return errors;
}

export function parseImportedPolicyJson(rawJson: string): {
  rules: CustomAstRule[];
  error?: string;
} {
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return {
        rules: [],
        error: 'Expected a non-empty JSON array of custom AST rules.',
      };
    }

    const normalized: CustomAstRule[] = [];
    for (let i = 0; i < parsed.length; i += 1) {
      const item = parsed[i];
      if (!item || typeof item !== 'object') {
        return { rules: [], error: `Entry #${i + 1} is not a valid rule object.` };
      }
      const r = item as Partial<CustomAstRule>;
      if (!r.ruleId || !r.name || !r.targetNodeType) {
        return {
          rules: [],
          error: `Entry #${i + 1} requires ruleId, name, and targetNodeType.`,
        };
      }
      normalized.push({
        id: r.id || `imported-${Date.now()}-${i}`,
        ruleId: String(r.ruleId).trim(),
        name: String(r.name).trim(),
        description: String(r.description || ''),
        enabled: r.enabled !== false,
        severity:
          r.severity === 'error' || r.severity === 'warning' || r.severity === 'info'
            ? r.severity
            : 'warning',
        scope:
          r.scope === 'all' ||
          r.scope === 'non-test' ||
          r.scope === 'class' ||
          r.scope === 'trigger' ||
          r.scope === 'test'
            ? r.scope
            : 'non-test',
        targetNodeType: r.targetNodeType,
        matchMode: r.matchMode === 'any' ? 'any' : 'all',
        ancestorRequirement: r.ancestorRequirement || 'none',
        predicates: Array.isArray(r.predicates)
          ? r.predicates.map((p, pIdx) => ({
              id: p.id || `imp-pred-${i}-${pIdx}`,
              field: String(p.field || 'name'),
              operator: p.operator || 'equals',
              value: String(p.value ?? ''),
            }))
          : [],
        suggestion: String(r.suggestion || 'Refactor to comply with workspace standard.'),
      });
    }

    return { rules: normalized };
  } catch {
    return {
      rules: [],
      error: 'Invalid JSON syntax. Paste a valid exported policy array.',
    };
  }
}

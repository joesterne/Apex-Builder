import { countLinesBefore, createFileAnalysisCache } from './fileAnalysisCache';
import type { ApexFile, SoslRiskLevel, SoslSearchCostTier } from './apexTypes';

const soslFileCache = createFileAnalysisCache<ExtractedSoslQuery[]>();

export type SoslSearchGroup =
  | 'ALL FIELDS'
  | 'NAME FIELDS'
  | 'EMAIL FIELDS'
  | 'PHONE FIELDS'
  | 'SIDEBAR FIELDS'
  | 'UNSPECIFIED';

export type SoslBindingMode =
  | 'literal'
  | 'bind-variable'
  | 'string-concatenation'
  | 'partial-escape-only';

export type SoslFindingCategory = 'cartesian' | 'expensive-search' | 'unsafe-binding';

export interface SoslReturningTarget {
  sobject: string;
  fields: string[];
  whereClause: string | null;
  orderByClause: string | null;
  limitValue: number | null;
  dotRelationships: string[];
  isBounded: boolean;
}

export interface SoslStaticFinding {
  id: string;
  severity: 'error' | 'warning' | 'info';
  category: SoslFindingCategory;
  title: string;
  message: string;
  recommendation: string;
}

export interface ExtractedSoslQuery {
  id: string;
  fileId: string;
  fileName: string;
  line: number;
  rawSosl: string;
  isDynamic: boolean;
  searchGroup: SoslSearchGroup;
  returningObjects: string[];
  hasUserMode: boolean;
}

export interface SoslStaticAnalysis {
  normalizedInput: string;
  isDynamicSearchQuery: boolean;
  searchExpression: string;
  searchGroup: SoslSearchGroup;
  returningTargets: SoslReturningTarget[];
  overallLimit: number | null;
  hasUserMode: boolean;
  hasSpellCorrection: boolean;
  bindingMode: SoslBindingMode;
  cartesianRisk: SoslRiskLevel;
  searchCostTier: SoslSearchCostTier;
  injectionRisk: SoslRiskLevel;
  fanOutFactorLabel: string;
  findings: SoslStaticFinding[];
  cartesianFindings: SoslStaticFinding[];
  expensiveSearchFindings: SoslStaticFinding[];
  bindingFindings: SoslStaticFinding[];
  safeRewriteSosl: string;
  safeRewriteApex: string;
}

export const SAMPLE_SOSL_SERVICE_FILE: ApexFile = {
  id: 'global-search-service',
  name: 'GlobalSearchService.cls',
  kind: 'class',
  apiVersion: '62.0',
  updatedAt: '2026-12-16T12:00:00Z',
  code: `public with sharing class GlobalSearchService {
    @AuraEnabled(cacheable=true)
    public static List<Account> searchWorkspace(String userInput) {
        // Anti-pattern: dynamic SOSL string concatenation + IN ALL FIELDS + unbounded multi-object RETURNING
        String sosl = 'FIND \\'*' + userInput + '*\\' IN ALL FIELDS RETURNING ' +
            'Account(Id, Name, Owner.Profile.Name), ' +
            'Contact(Id, Email, Account.Owner.Name), ' +
            'Opportunity(Id, StageName, Account.Name), ' +
            'Case(Id, Subject, Contact.Email)';
        List<List<SObject>> searchResults = Search.query(sosl);

        // Anti-pattern: Cartesian cross-product iteration across independent result buckets
        List<Account> matchedAccounts = (List<Account>) searchResults[0];
        List<Contact> matchedContacts = (List<Contact>) searchResults[1];
        for (Account acc : matchedAccounts) {
            for (Contact con : matchedContacts) {
                if (con.AccountId == acc.Id) {
                    System.debug(acc.Name + ':' + con.Email);
                }
            }
        }
        return matchedAccounts;
    }
}`,
};

function stripOuterBrackets(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function splitTopLevelCommas(input: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inSingleQuote = false;
  let current = '';

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const prev = i > 0 ? input[i - 1] : '';
    if (ch === "'" && prev !== '\\') {
      inSingleQuote = !inSingleQuote;
    }
    if (!inSingleQuote) {
      if (ch === '(') depth++;
      else if (ch === ')' && depth > 0) depth--;
    }

    if (ch === ',' && depth === 0 && !inSingleQuote) {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function parseSearchGroup(text: string): SoslSearchGroup {
  const match = text.match(/\bIN\s+(ALL|NAME|EMAIL|PHONE|SIDEBAR)\s+FIELDS\b/i);
  if (!match) return 'UNSPECIFIED';
  const kind = match[1].toUpperCase();
  if (kind === 'NAME') return 'NAME FIELDS';
  if (kind === 'EMAIL') return 'EMAIL FIELDS';
  if (kind === 'PHONE') return 'PHONE FIELDS';
  if (kind === 'SIDEBAR') return 'SIDEBAR FIELDS';
  return 'ALL FIELDS';
}

function extractReturningSection(text: string): { returningBody: string; trailingClause: string } {
  const retMatch = text.match(/\bRETURNING\s+/i);
  if (!retMatch || retMatch.index === undefined) {
    return { returningBody: '', trailingClause: text };
  }
  const afterReturning = text.slice(retMatch.index + retMatch[0].length);
  // Find top-level trailing clauses after RETURNING objects: WITH / LIMIT / UPDATE
  let depth = 0;
  let inQuote = false;
  let splitIdx = afterReturning.length;

  for (let i = 0; i < afterReturning.length; i++) {
    const ch = afterReturning[i];
    const prev = i > 0 ? afterReturning[i - 1] : '';
    if (ch === "'" && prev !== '\\') {
      inQuote = !inQuote;
    }
    if (!inQuote) {
      if (ch === '(') depth++;
      else if (ch === ')' && depth > 0) depth--;
      else if (depth === 0) {
        const rest = afterReturning.slice(i);
        if (
          ch === ';' ||
          ch === ']' ||
          /^(?:\bWITH\s+(?:USER_MODE|SYSTEM_MODE|SECURITY_ENFORCED|DATA\s+CATEGORY|HIGHLIGHT|SNIPPET|SPELL_CORRECTION|NETWORK|DIVISION|PRICEBOOKID)\b|\bLIMIT\s+\d+|\bUPDATE\s+(?:TRACKING|VIEWSTAT))/i.test(
            rest
          )
        ) {
          splitIdx = i;
          break;
        }
      }
    }
  }

  return {
    returningBody: afterReturning.slice(0, splitIdx).trim(),
    trailingClause: afterReturning.slice(splitIdx).trim(),
  };
}

function parseReturningTargets(returningBody: string): SoslReturningTarget[] {
  if (!returningBody.trim()) return [];
  const rawTargets = splitTopLevelCommas(returningBody);
  const targets: SoslReturningTarget[] = [];

  for (const rawTarget of rawTargets) {
    const cleaned = rawTarget
      .replace(/['"]\s*\+\s*['"]/g, '')
      .replace(/^['"]|['"]$/g, '')
      .trim();
    if (!cleaned) continue;

    const objMatch = cleaned.match(/^([A-Za-z_][A-Za-z0-9_]*)(?:\s*\(([\s\S]*)\))?/);
    if (!objMatch) continue;

    const sobject = objMatch[1];
    const spec = (objMatch[2] || '').trim();
    if (!spec) {
      targets.push({
        sobject,
        fields: ['Id'],
        whereClause: null,
        orderByClause: null,
        limitValue: null,
        dotRelationships: [],
        isBounded: false,
      });
      continue;
    }

    const whereMatch = spec.match(
      /\bWHERE\s+([\s\S]+?)(?=\bUSING\s+LISTVIEW\b|\bORDER\s+BY\b|\bLIMIT\b|\bOFFSET\b|$)/i
    );
    const whereClause = whereMatch ? whereMatch[1].trim() : null;

    const orderMatch = spec.match(/\bORDER\s+BY\s+([\s\S]+?)(?=\bLIMIT\b|\bOFFSET\b|$)/i);
    const orderByClause = orderMatch ? orderMatch[1].trim() : null;

    const limitMatch = spec.match(/\bLIMIT\s+(\d+)/i);
    const limitValue = limitMatch ? Number(limitMatch[1]) : null;

    const fieldSectionEnd = spec.search(
      /\b(?:WHERE|USING\s+LISTVIEW|ORDER\s+BY|LIMIT|OFFSET)\b/i
    );
    const fieldSection = fieldSectionEnd >= 0 ? spec.slice(0, fieldSectionEnd).trim() : spec;
    const fields = fieldSection
      ? splitTopLevelCommas(fieldSection).filter((f) => /^[A-Za-z_][A-Za-z0-9_.]*$/.test(f))
      : [];

    const dotRelationships: string[] = [];
    const dotRegex = /\b([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)+)\b/g;
    let dotMatch: RegExpExecArray | null;
    const specNoStrings = spec.replace(/'(?:\\.|[^'\\])*'/g, "''");
    while ((dotMatch = dotRegex.exec(specNoStrings)) !== null) {
      if (dotMatch.index > 0 && specNoStrings[dotMatch.index - 1] === ':') continue;
      if (!dotRelationships.includes(dotMatch[1])) {
        dotRelationships.push(dotMatch[1]);
      }
    }

    targets.push({
      sobject,
      fields: fields.length > 0 ? fields : ['Id'],
      whereClause,
      orderByClause,
      limitValue,
      dotRelationships,
      isBounded: Boolean(whereClause || limitValue !== null),
    });
  }

  return targets;
}

function extractSearchExpression(rawText: string): string {
  const staticBind = rawText.match(/\bFIND\s+(:[A-Za-z_][A-Za-z0-9_.]*)/i);
  if (staticBind) return staticBind[1];

  const braceMatch = rawText.match(/\bFIND\s*\{([\s\S]*?)\}/i);
  if (braceMatch) return braceMatch[1].trim();

  const quotedMatch = rawText.match(/\bFIND\s+\\?'([^'\n]*)'/i);
  if (quotedMatch) return quotedMatch[1].trim();

  const dynamicConcatMatch = rawText.match(/\bFIND\s+([\s\S]+?)(?=\bIN\s+|\bRETURNING\b|$)/i);
  if (dynamicConcatMatch) {
    return dynamicConcatMatch[1].replace(/\s+/g, ' ').trim();
  }

  return '';
}

function resolveDynamicAssignmentExpression(code: string, callIndex: number, argText: string): string {
  const trimmedArg = argText.trim();
  if (/['"`]/.test(trimmedArg) || /\bFIND\b/i.test(trimmedArg)) {
    return trimmedArg;
  }

  // Arg is likely a variable name constructed on preceding lines
  const varName = trimmedArg.replace(/[^A-Za-z0-9_]/g, '');
  if (!varName) return trimmedArg;

  const preceding = code.slice(0, callIndex);
  const assignRegex = new RegExp(
    `(?:String\\s+)?${varName}\\s*\\+?=\\s*([\\s\\S]*?);`,
    'g'
  );
  const chunks: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = assignRegex.exec(preceding)) !== null) {
    chunks.push(match[1].replace(/\s+/g, ' ').trim());
  }
  if (chunks.length > 0) {
    return chunks.join(' + ');
  }
  return trimmedArg;
}

function collapseApexStringConcat(expr: string): string {
  // Collapse adjacent literal string concatenation so RETURNING parser sees full syntax
  return expr
    .replace(/'\s*\+\s*'/g, '')
    .replace(/\\'/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractSoslFromFile(file: ApexFile): ExtractedSoslQuery[] {
  return soslFileCache.getOrCompute(file, computeSoslFromFile);
}

function computeSoslFromFile(file: ApexFile): ExtractedSoslQuery[] {
  const queries: ExtractedSoslQuery[] = [];
  const code = file.code;
  let idx = 0;

  // 1. Static inline [FIND ... RETURNING ...]
  const staticRegex = /\[\s*FIND\b[\s\S]*?\]/gi;
  let match: RegExpExecArray | null;
  while ((match = staticRegex.exec(code)) !== null) {
    const line = countLinesBefore(code, match.index);
    const rawSosl = stripOuterBrackets(match[0]).replace(/\s+/g, ' ').trim();
    const { returningBody } = extractReturningSection(rawSosl);
    const targets = parseReturningTargets(returningBody);
    idx += 1;
    queries.push({
      id: `${file.id}-sosl-${line}-${idx}`,
      fileId: file.id,
      fileName: file.name,
      line,
      rawSosl,
      isDynamic: false,
      searchGroup: parseSearchGroup(rawSosl),
      returningObjects: targets.map((t) => t.sobject),
      hasUserMode: /\bWITH\s+(?:USER_MODE|SECURITY_ENFORCED)\b/i.test(rawSosl),
    });
  }

  // 2. Dynamic Search.query(...)
  const dynamicRegex = /Search\s*\.\s*query\s*\(([\s\S]*?)\)\s*;/gi;
  while ((match = dynamicRegex.exec(code)) !== null) {
    const line = countLinesBefore(code, match.index);
    const argExpr = match[1].trim();
    const resolvedExpr = resolveDynamicAssignmentExpression(code, match.index, argExpr);
    const displaySosl = resolvedExpr || `Search.query(${argExpr})`;
    const collapsed = collapseApexStringConcat(displaySosl);
    const { returningBody } = extractReturningSection(collapsed);
    const targets = parseReturningTargets(returningBody);
    idx += 1;
    queries.push({
      id: `${file.id}-sosl-dyn-${line}-${idx}`,
      fileId: file.id,
      fileName: file.name,
      line,
      rawSosl: displaySosl,
      isDynamic: true,
      searchGroup: parseSearchGroup(collapsed),
      returningObjects: targets.map((t) => t.sobject),
      hasUserMode: /\bWITH\s+(?:USER_MODE|SECURITY_ENFORCED)\b/i.test(collapsed),
    });
  }

  return queries.sort((a, b) => a.line - b.line);
}

export function extractAllWorkspaceSosl(files: ApexFile[]): ExtractedSoslQuery[] {
  return files.flatMap((file) => extractSoslFromFile(file));
}

function detectNestedSearchLoopsInContext(apexContext?: string): boolean {
  if (!apexContext) return false;
  // Detect nested for loops over search result buckets (searchResults[0] ... searchResults[1] or List<List<SObject>>)
  const hasSearchMatrix =
    /List\s*<\s*List\s*<\s*SObject\s*>\s*>/i.test(apexContext) ||
    /\bSearch\s*\.\s*query\b/i.test(apexContext) ||
    /\[\s*FIND\b/i.test(apexContext);
  if (!hasSearchMatrix) return false;

  const lines = apexContext.split(/\r?\n/);
  let loopDepth = 0;
  const braceDepthAtLoop: number[] = [];
  let braceDepth = 0;

  for (const line of lines) {
    if (/\bfor\s*\([^)]*:[^)]*\)/.test(line)) {
      loopDepth += 1;
      braceDepthAtLoop.push(braceDepth);
      if (loopDepth >= 2) {
        return true;
      }
    }
    for (const ch of line) {
      if (ch === '{') braceDepth++;
      else if (ch === '}') {
        braceDepth = Math.max(0, braceDepth - 1);
        while (
          braceDepthAtLoop.length > 0 &&
          braceDepth <= braceDepthAtLoop[braceDepthAtLoop.length - 1]
        ) {
          braceDepthAtLoop.pop();
          loopDepth = Math.max(0, loopDepth - 1);
        }
      }
    }
  }
  return false;
}

function buildSafeRewrites(
  searchGroup: SoslSearchGroup,
  returningTargets: SoslReturningTarget[],
  searchExpression: string
): { safeRewriteSosl: string; safeRewriteApex: string } {
  const safeGroup: Exclude<SoslSearchGroup, 'UNSPECIFIED'> =
    searchGroup === 'ALL FIELDS' || searchGroup === 'UNSPECIFIED' ? 'NAME FIELDS' : searchGroup;

  const selectedTargets =
    returningTargets.length > 0
      ? returningTargets.slice(0, 2)
      : [{ sobject: 'Account', fields: ['Id', 'Name'], whereClause: null, orderByClause: null, limitValue: 50, dotRelationships: [], isBounded: true }];

  const formattedTargets = selectedTargets.map((target) => {
    const cleanFields = target.fields
      .filter((f) => f.split('.').length <= 2)
      .slice(0, 4);
    if (!cleanFields.includes('Id')) cleanFields.unshift('Id');
    const boundedWhere = target.whereClause ? ` WHERE ${target.whereClause}` : '';
    const boundedLimit = target.limitValue !== null ? Math.min(target.limitValue, 50) : 50;
    return `${target.sobject}(${cleanFields.join(', ')}${boundedWhere} LIMIT ${boundedLimit})`;
  });

  const safeLiteralHint = searchExpression
    .replace(/^[:'{]+|['}]+$/g, '')
    .replace(/^\*+|\?+/g, '')
    .trim();
  const displayTerm =
    safeLiteralHint && !/[+\s()]/.test(safeLiteralHint) ? safeLiteralHint : 'sanitizedTerm';

  const safeRewriteSosl = `FIND :sanitizedTerm IN ${safeGroup}\nRETURNING ${formattedTargets.join(',\n  ')}\nWITH USER_MODE\nLIMIT 100`;

  const safeRewriteApex = `public static List<List<SObject>> searchSafe(String rawUserInput) {
    if (String.isBlank(rawUserInput) || rawUserInput.trim().length() < 2) {
        return new List<List<SObject>>();
    }
    // Strip/escape SOSL reserved operators (?&|!{}[]()^~*:"'+-\\) before trailing-wildcard search
    String sanitizedTerm = rawUserInput.trim().replaceAll('[?&|!{}\\\\[\\\\]()^~*:\\\\"\\\\\\'+\\\\-\\\\\\\\]', '');
    if (sanitizedTerm.length() < 2) {
        return new List<List<SObject>>();
    }
    String soslWildcardTerm = sanitizedTerm + '*';
    return [
        FIND :soslWildcardTerm
        IN ${safeGroup}
        RETURNING ${formattedTargets.join(', ')}
        WITH USER_MODE
        LIMIT 100
    ];
}`;

  return { safeRewriteSosl, safeRewriteApex };
}

function extractPrimarySoslStatement(rawInput: string): {
  queryText: string;
  inferredContext: string | undefined;
} {
  const trimmed = rawInput.trim();
  const looksLikeApexWrapper =
    /\b(?:class|trigger|public|private|global|static)\b/i.test(trimmed) ||
    (trimmed.includes(';') && /\b(?:FIND|Search\s*\.\s*query)\b/i.test(trimmed));

  if (looksLikeApexWrapper) {
    const extracted = extractSoslFromFile({
      id: 'ad-hoc',
      name: 'AdHoc.cls',
      kind: 'class',
      apiVersion: '62.0',
      updatedAt: '',
      code: trimmed,
    });
    if (extracted.length > 0) {
      return {
        queryText: extracted[0].rawSosl,
        inferredContext: trimmed,
      };
    }
  }
  return { queryText: trimmed, inferredContext: undefined };
}

export function analyzeSoslStatic(
  rawInput: string,
  apexContext?: string
): SoslStaticAnalysis {
  const { queryText, inferredContext } = extractPrimarySoslStatement(rawInput);
  const effectiveContext = apexContext || inferredContext;
  const rawTrimmed = queryText.trim();
  const isDynamicQueryWrapper =
    /\bSearch\s*\.\s*query\b/i.test(rawInput) ||
    /'\s*\+\s*[A-Za-z_]/.test(rawTrimmed) ||
    /[A-Za-z_]\s*\+\s*'/.test(rawTrimmed);

  const normalizedInput = stripOuterBrackets(rawTrimmed).replace(/\s+/g, ' ').trim();
  const collapsedForParsing = collapseApexStringConcat(
    normalizedInput.replace(/^Search\s*\.\s*query\s*\(/i, '').replace(/\)\s*;?\s*$/, '')
  );

  const searchExpression = extractSearchExpression(normalizedInput);
  const searchGroup = parseSearchGroup(collapsedForParsing);
  const { returningBody, trailingClause } = extractReturningSection(collapsedForParsing);
  const returningTargets = parseReturningTargets(returningBody);

  const overallLimitMatch = trailingClause.match(/\bLIMIT\s+(\d+)/i);
  const overallLimit = overallLimitMatch ? Number(overallLimitMatch[1]) : null;
  const hasUserMode = /\bWITH\s+(?:USER_MODE|SECURITY_ENFORCED)\b/i.test(collapsedForParsing);
  const hasSpellCorrection = /\bWITH\s+SPELL_CORRECTION\s*=\s*true\b/i.test(collapsedForParsing);

  const cartesianFindings: SoslStaticFinding[] = [];
  const expensiveSearchFindings: SoslStaticFinding[] = [];
  const bindingFindings: SoslStaticFinding[] = [];

  // --- Pillar 1: Cartesian Joins & Fan-Out Detection ---
  const unboundedTargets = returningTargets.filter((t) => !t.isBounded);
  const multiDotTargets = returningTargets.filter((t) => t.dotRelationships.length > 0);
  const totalDotJoins = returningTargets.reduce((sum, t) => sum + t.dotRelationships.length, 0);
  const hasNestedResultLoop = detectNestedSearchLoopsInContext(effectiveContext || rawInput);

  // Detect multi-term OR expansion inside FIND {term1 OR term2 OR ...}
  const normalizedSearchTerm = searchExpression.replace(/['{}]/g, ' ');
  const searchOrBranches = normalizedSearchTerm
    .split(/\s+OR\s+/i)
    .map((s) => s.trim())
    .filter(Boolean);
  const hasMultiOrTerms = searchOrBranches.length >= 2;

  let cartesianScore = 0;

  if (hasNestedResultLoop) {
    cartesianScore += 3;
    cartesianFindings.push({
      id: 'sosl-cartesian-nested-loop',
      severity: 'error',
      category: 'cartesian',
      title: 'Cartesian Nested Loop Over SOSL Result Matrix',
      message:
        'Apex code nests loops across multiple List<SObject> buckets returned from SOSL, creating O(N × M) Cartesian CPU/heap growth.',
      recommendation:
        'Index one bucket into a Map<Id, SObject> by lookup ID (e.g., AccountId) before iterating the second bucket in O(N + M) time.',
    });
  }

  if (returningTargets.length >= 4 && unboundedTargets.length >= 2) {
    cartesianScore += 3;
    cartesianFindings.push({
      id: 'sosl-cartesian-multi-returning',
      severity: 'error',
      category: 'cartesian',
      title: 'Unbounded Multi-Object RETURNING Fan-Out',
      message: `RETURNING spans ${returningTargets.length} SObjects (${unboundedTargets.map((t) => t.sobject).join(', ')}) without per-object WHERE or LIMIT bounds.`,
      recommendation:
        'Split unrelated objects into targeted queries or add selective WHERE filters and per-object LIMIT caps (e.g., Account(Id, Name LIMIT 50)).',
    });
  } else if (returningTargets.length >= 2 && unboundedTargets.length >= 2 && overallLimit === null) {
    cartesianScore += 2;
    cartesianFindings.push({
      id: 'sosl-cartesian-unbounded-pair',
      severity: 'warning',
      category: 'cartesian',
      title: 'Unbounded Multi-Entity RETURNING Set',
      message: `Returning ${returningTargets.length} SObjects (${returningTargets.map((t) => t.sobject).join(', ')}) with no per-object LIMIT or overall LIMIT risks asymmetric 2,000-row truncation and cross-entity amplification.`,
      recommendation:
        'Add explicit LIMIT bounds per RETURNING object (e.g., LIMIT 50) so one high-volume object does not starve others.',
    });
  }

  if (hasMultiOrTerms && returningTargets.length >= 2) {
    cartesianScore += 2;
    cartesianFindings.push({
      id: 'sosl-cartesian-or-fanout',
      severity: 'warning',
      category: 'cartesian',
      title: 'Combinatorial OR Term × Multi-Object Fan-Out',
      message: `${searchOrBranches.length} OR search branches across ${returningTargets.length} RETURNING SObjects produce a ${searchOrBranches.length} × ${returningTargets.length} inverted-index union fan-out.`,
      recommendation:
        'Consolidate OR branches, tighten the search group (IN NAME FIELDS), and cap each RETURNING entity with LIMIT.',
    });
  }

  if (multiDotTargets.length >= 2 || totalDotJoins >= 3) {
    cartesianScore += 1;
    cartesianFindings.push({
      id: 'sosl-cartesian-dot-joins',
      severity: 'warning',
      category: 'cartesian',
      title: 'Cross-Object Parent Joins Across Multiple RETURNING Clauses',
      message: `Detected ${totalDotJoins} parent relationship traversal(s) across ${multiDotTargets.map((t) => t.sobject).join(', ')}, multiplying join lookups per returned row.`,
      recommendation:
        'Project only required direct fields inside SOSL RETURNING and fetch secondary parent details via a single Map-keyed SOQL query if needed.',
    });
  }

  let cartesianRisk: SoslRiskLevel = 'Low';
  if (cartesianScore >= 3) cartesianRisk = 'High';
  else if (cartesianScore >= 1) cartesianRisk = 'Medium';

  const fanOutFactorLabel =
    returningTargets.length === 0
      ? '0 SObjects'
      : `${Math.max(1, searchOrBranches.length)} × ${returningTargets.length} SObjects${
          hasNestedResultLoop ? ' · Loop' : ''
        }`;

  // --- Pillar 2: Expensive Text Search Detection ---
  let searchCostScore = 0;

  if (searchGroup === 'ALL FIELDS' || searchGroup === 'UNSPECIFIED') {
    searchCostScore += 2;
    expensiveSearchFindings.push({
      id: 'sosl-cost-all-fields',
      severity: searchGroup === 'ALL FIELDS' ? 'warning' : 'info',
      category: 'expensive-search',
      title:
        searchGroup === 'ALL FIELDS'
          ? 'Unscoped IN ALL FIELDS Search'
          : 'Omitted Search Group Defaults to IN ALL FIELDS',
      message:
        'Searching IN ALL FIELDS scans every indexed text, long-text-area, rich-text, and custom field across all returned objects.',
      recommendation:
        'Scope the search to IN NAME FIELDS, IN EMAIL FIELDS, or IN PHONE FIELDS whenever matching names, emails, or phone numbers.',
    });
  }

  const hasLeadingWildcard =
    /(?:^|[\s'"{(])(?:\*|\?)[A-Za-z0-9_*?]/i.test(searchExpression) ||
    /\bFIND\s+['"{]*\*/i.test(collapsedForParsing) ||
    /'\\?\*'\s*\+\s*[A-Za-z_]/.test(normalizedInput);
  if (hasLeadingWildcard) {
    searchCostScore += 3;
    expensiveSearchFindings.push({
      id: 'sosl-cost-leading-wildcard',
      severity: 'error',
      category: 'expensive-search',
      title: 'Leading Wildcard (* or ?) Prevents Prefix Index Scan',
      message:
        'A leading wildcard (*term or ?term) cannot use the SOSL prefix trie cleanly and causes heavy inverted-index scanning and timeout risk on large orgs.',
      recommendation:
        'Use trailing wildcards only (term*) and require at least 2 leading alphanumeric characters before applying *.',
    });
  }

  const bareLiteralTerm = searchExpression.replace(/[:'"(){}*?\s]/g, '');
  const isPureWildcardOrShort =
    (/^['"{}\s*?]+$/.test(searchExpression) && searchExpression.length > 0) ||
    (bareLiteralTerm.length > 0 &&
      bareLiteralTerm.length < 2 &&
      !searchExpression.startsWith(':') &&
      !isDynamicQueryWrapper);
  if (isPureWildcardOrShort) {
    searchCostScore += 3;
    expensiveSearchFindings.push({
      id: 'sosl-cost-short-term',
      severity: 'error',
      category: 'expensive-search',
      title: 'Under-2-Character or Pure Wildcard Search Expression',
      message:
        'SOSL requires at least 2 non-wildcard characters per search token; single-character or wildcard-only terms fail at runtime or scan excessive index postings.',
      recommendation:
        'Enforce a minimum trimmed query length of 2+ alphanumeric characters before executing SOSL.',
    });
  }

  if (overallLimit === null && unboundedTargets.length > 0) {
    searchCostScore += 1;
    expensiveSearchFindings.push({
      id: 'sosl-cost-no-limit',
      severity: 'warning',
      category: 'expensive-search',
      title: 'Missing LIMIT on SOSL Query or RETURNING Objects',
      message:
        'Without explicit LIMIT clauses, SOSL fetches up to 2,000 records across entities, inflating Apex heap and serialization cost.',
      recommendation:
        'Specify per-object LIMIT inside RETURNING (e.g., LIMIT 25) and a global LIMIT <= 200.',
    });
  }

  if (hasSpellCorrection) {
    searchCostScore += 1;
    expensiveSearchFindings.push({
      id: 'sosl-cost-spell-correction',
      severity: 'info',
      category: 'expensive-search',
      title: 'WITH SPELL_CORRECTION = true Enabled',
      message:
        'Fuzzy spell correction expands query tokens against term dictionaries and adds search latency on typeahead / high-QPS endpoints.',
      recommendation:
        'Enable SPELL_CORRECTION only for interactive fallback searches when exact prefix matches return zero rows.',
    });
  }

  let searchCostTier: SoslSearchCostTier = 'Optimal';
  if (searchCostScore >= 4) searchCostTier = 'Expensive';
  else if (searchCostScore >= 2) searchCostTier = 'Moderate';

  // --- Pillar 3: Unsafe User Input Binding & SOSL Injection Detection ---
  const hasStringConcatenation =
    isDynamicQueryWrapper &&
    (/['"]\s*\+\s*[A-Za-z_]/.test(normalizedInput) ||
      /[A-Za-z_]\s*\+\s*['"]/.test(normalizedInput) ||
      /String\s*\.\s*format\s*\(/i.test(normalizedInput));
  const combinedSourceForContext = `${effectiveContext || ''}\n${rawInput}`;
  const hasEscapeSingleQuotes = /String\s*\.\s*escapeSingleQuotes\s*\(/i.test(
    combinedSourceForContext
  );
  const hasSoslOperatorSanitization =
    /replaceAll\s*\([^)]*(?:\\\[|\?|\&|\|)/.test(combinedSourceForContext) ||
    /sanitizeSosl|escapeSosl/i.test(combinedSourceForContext);
  const usesBindVariable = /\bFIND\s+:[A-Za-z_][A-Za-z0-9_.]*/i.test(normalizedInput);

  let bindingMode: SoslBindingMode = 'literal';
  let injectionScore = 0;

  if (hasStringConcatenation) {
    if (hasEscapeSingleQuotes && !hasSoslOperatorSanitization) {
      bindingMode = 'partial-escape-only';
      injectionScore += 2;
      bindingFindings.push({
        id: 'sosl-bind-partial-escape',
        severity: 'warning',
        category: 'unsafe-binding',
        title: 'String.escapeSingleQuotes Without SOSL Operator Escaping',
        message:
          'Dynamic Search.query() calls String.escapeSingleQuotes(), which blocks quote breakout but still permits SOSL reserved characters (?&|!{}[]()^~*:) to manipulate search boolean logic.',
        recommendation:
          'Prefer static [FIND :cleanTerm ...] bind variables AND strip/escape SOSL metacharacters using replaceAll().',
      });
    } else if (!hasEscapeSingleQuotes) {
      bindingMode = 'string-concatenation';
      injectionScore += 4;
      bindingFindings.push({
        id: 'sosl-bind-raw-concat',
        severity: 'error',
        category: 'unsafe-binding',
        title: 'Critical SOSL Injection Risk via Unescaped String Concatenation',
        message:
          'User input is concatenated directly into a dynamic Search.query() string without String.escapeSingleQuotes() or static bind syntax, allowing RETURNING clause injection and unauthorized data exfiltration.',
        recommendation:
          'Replace dynamic Search.query() concatenation with static Apex bind syntax ([FIND :sanitizedTerm ... WITH USER_MODE]) and sanitize SOSL metacharacters.',
      });
    } else {
      bindingMode = 'partial-escape-only';
      injectionScore += 1;
      bindingFindings.push({
        id: 'sosl-bind-dynamic-search-query',
        severity: 'info',
        category: 'unsafe-binding',
        title: 'Dynamic Search.query() Used Where Static Bind Suffices',
        message:
          'Dynamic Search.query() is sanitized, but static inline [FIND :sanitizedTerm ...] avoids runtime parser overhead and injection surface unless RETURNING objects are runtime-selected.',
        recommendation:
          'Switch to static [FIND :sanitizedTerm ...] whenever the RETURNING SObjects are known at compile time.',
      });
    }
  } else if (usesBindVariable) {
    bindingMode = 'bind-variable';
    if (!hasSoslOperatorSanitization) {
      injectionScore += 1;
      bindingFindings.push({
        id: 'sosl-bind-unstripped-metachars',
        severity: 'info',
        category: 'unsafe-binding',
        title: 'Static Bind Variable Lacks SOSL Reserved Operator Sanitization',
        message: `Static bind "${searchExpression}" blocks RETURNING-clause injection, but raw user input containing *, ?, OR, or {} can still trigger MALFORMED_SEARCH or wildcard scans.`,
        recommendation:
          'Strip or escape SOSL reserved characters (?&|!{}[]()^~*:"\'+-\\) and validate length >= 2 before executing [FIND :var].',
      });
    }
  } else if (isDynamicQueryWrapper) {
    bindingMode = 'string-concatenation';
    injectionScore += 2;
    bindingFindings.push({
      id: 'sosl-bind-opaque-dynamic',
      severity: 'warning',
      category: 'unsafe-binding',
      title: 'Opaque Dynamic Search.query() Argument',
      message:
        'Search.query() executes a dynamic query variable whose construction is not visibly bound or sanitized in the inspected snippet.',
      recommendation:
        'Ensure all interpolated variables pass through String.escapeSingleQuotes() and SOSL operator sanitization, or migrate to [FIND :term].',
    });
  }

  const hasUntrustedSourceHints =
    /ApexPages\.currentPage|@AuraEnabled|RestContext\.request|userInput|searchKey|rawQuery/i.test(
      combinedSourceForContext
    );
  if (hasUntrustedSourceHints && (hasStringConcatenation || !hasUserMode)) {
    injectionScore += 1;
  }

  if (!hasUserMode) {
    injectionScore += 1;
    bindingFindings.push({
      id: 'sosl-bind-missing-user-mode',
      severity: 'warning',
      category: 'unsafe-binding',
      title: 'Missing WITH USER_MODE Sharing & FLS Enforcement',
      message:
        'SOSL query omits WITH USER_MODE (or WITH SECURITY_ENFORCED), risking exposure of restricted objects or fields if invoked from a without-sharing or system context.',
      recommendation:
        'Append WITH USER_MODE after RETURNING so Salesforce enforces object CRUD and field-level security.',
    });
  }

  let injectionRisk: SoslRiskLevel = 'Low';
  if (injectionScore >= 3) injectionRisk = 'High';
  else if (injectionScore >= 1) injectionRisk = 'Medium';

  const findings = [...cartesianFindings, ...expensiveSearchFindings, ...bindingFindings];
  const { safeRewriteSosl, safeRewriteApex } = buildSafeRewrites(
    searchGroup,
    returningTargets,
    searchExpression
  );

  return {
    normalizedInput,
    isDynamicSearchQuery: isDynamicQueryWrapper,
    searchExpression,
    searchGroup,
    returningTargets,
    overallLimit,
    hasUserMode,
    hasSpellCorrection,
    bindingMode,
    cartesianRisk,
    searchCostTier,
    injectionRisk,
    fanOutFactorLabel,
    findings,
    cartesianFindings,
    expensiveSearchFindings,
    bindingFindings,
    safeRewriteSosl,
    safeRewriteApex,
  };
}

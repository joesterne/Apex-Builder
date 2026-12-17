import { countLinesBefore, createFileAnalysisCache } from './fileAnalysisCache';
import type {
  ApexFile,
  ExtractedSoqlQuery,
  ScanRiskLevel,
  SelectivityTier,
  SoqlRelationshipNode,
  SoqlStaticAnalysis,
  SoqlStaticFinding,
} from './apexTypes';

const soqlFileCache = createFileAnalysisCache<ExtractedSoqlQuery[]>();

const STANDARD_INDEXED_FIELDS = new Set([
  'id',
  'name',
  'ownerid',
  'createddate',
  'lastmodifieddate',
  'systemmodstamp',
  'recordtypeid',
  'isdeleted',
  'accountid',
  'contactid',
  'opportunityid',
  'parentid',
  'whatid',
  'whoid',
  'email',
]);

function isLikelyIndexedField(fieldName: string): boolean {
  const clean = fieldName.trim().toLowerCase();
  if (!clean) return false;
  if (STANDARD_INDEXED_FIELDS.has(clean)) return true;
  if (clean.endsWith('id') && !clean.includes('.')) return true;
  if (clean.endsWith('externalid__c') || clean.endsWith('ext_id__c')) return true;
  return false;
}

export function normalizeSoql(raw: string): string {
  return raw
    .replace(/^\s*\[/, '')
    .replace(/\]\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractSoqlFromFile(file: ApexFile): ExtractedSoqlQuery[] {
  return soqlFileCache.getOrCompute(file, computeSoqlFromFile);
}

function computeSoqlFromFile(file: ApexFile): ExtractedSoqlQuery[] {
  const queries: ExtractedSoqlQuery[] = [];
  const code = file.code;
  const regex = /\[\s*SELECT\b[\s\S]*?\]/gi;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = regex.exec(code)) !== null) {
    const rawBlock = match[0];
    const line = countLinesBefore(code, match.index);
    const cleaned = normalizeSoql(rawBlock);
    const fromMatch = cleaned.match(/\bFROM\s+([A-Za-z_][A-Za-z0-9_]*)/i);
    const sobject = fromMatch ? fromMatch[1] : 'SObject';
    idx += 1;

    queries.push({
      id: `${file.id}-soql-${line}-${idx}`,
      fileId: file.id,
      fileName: file.name,
      line,
      rawSoql: cleaned,
      sobject,
      hasWhere: /\bWHERE\b/i.test(cleaned),
      hasLimit: /\bLIMIT\b/i.test(cleaned),
      hasUserMode: /\bWITH\s+(?:USER_MODE|SECURITY_ENFORCED)\b/i.test(cleaned),
    });
  }

  return queries;
}

export function extractAllWorkspaceSoql(files: ApexFile[]): ExtractedSoqlQuery[] {
  return files.flatMap((file) => extractSoqlFromFile(file));
}

function splitTopLevelCommas(input: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;

    if (ch === ',' && depth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

export function analyzeSoqlStatic(rawQuery: string): SoqlStaticAnalysis {
  const soql = normalizeSoql(rawQuery);
  const findings: SoqlStaticFinding[] = [];
  const relationships: SoqlRelationshipNode[] = [];
  const indexedFilters: string[] = [];
  const nonSelectiveFilters: string[] = [];

  // Parse SELECT list (strip nested subqueries to find top-level FROM)
  let topLevel = '';
  let depth = 0;
  for (let i = 0; i < soql.length; i++) {
    const ch = soql[i];
    if (ch === '(') {
      depth++;
      topLevel += ' ';
    } else if (ch === ')') {
      depth = Math.max(0, depth - 1);
      topLevel += ' ';
    } else if (depth === 0) {
      topLevel += ch;
    }
  }

  const selectMatch = soql.match(/^\s*SELECT\s+([\s\S]+?)\s+FROM\s+/i);
  const selectListRaw = selectMatch ? selectMatch[1] : '';
  const fields = selectListRaw ? splitTopLevelCommas(selectListRaw) : [];

  const fromMatch = topLevel.match(/\bFROM\s+([A-Za-z_][A-Za-z0-9_]*)/i);
  const sobject = fromMatch ? fromMatch[1] : 'Unknown';

  const whereMatch = topLevel.match(
    /\bWHERE\s+([\s\S]+?)(?=\bWITH\s+(?:USER_MODE|SYSTEM_MODE|SECURITY_ENFORCED)\b|\bGROUP\s+BY\b|\bORDER\s+BY\b|\bLIMIT\b|\bOFFSET\b|\bFOR\s+(?:VIEW|REFERENCE|UPDATE)\b|$)/i
  );
  const whereClause = whereMatch ? whereMatch[1].trim() : null;

  const orderMatch = topLevel.match(
    /\bORDER\s+BY\s+([\s\S]+?)(?=\bLIMIT\b|\bOFFSET\b|\bFOR\s+(?:VIEW|REFERENCE|UPDATE)\b|$)/i
  );
  const orderByClause = orderMatch ? orderMatch[1].trim() : null;

  const limitMatch = topLevel.match(/\bLIMIT\s+(\d+)/i);
  const limitValue = limitMatch ? Number(limitMatch[1]) : null;
  const hasUserMode = /\bWITH\s+(?:USER_MODE|SECURITY_ENFORCED)\b/i.test(topLevel);

  // Inspect subqueries (parent-to-child relationships)
  const subqueryRegex = /\(\s*SELECT\s+[\s\S]*?\bFROM\s+([A-Za-z_][A-Za-z0-9_]*)[\s\S]*?\)/gi;
  let subMatch: RegExpExecArray | null;
  let subqueryCount = 0;
  while ((subMatch = subqueryRegex.exec(soql)) !== null) {
    subqueryCount += 1;
    const childRel = subMatch[1];
    const subText = subMatch[0];
    const subHasLimit = /\bLIMIT\b/i.test(subText);
    const subHasWhere = /\bWHERE\b/i.test(subText);
    relationships.push({
      path: childRel,
      kind: 'child-subquery',
      note: subHasLimit
        ? 'Bounded child subquery with LIMIT.'
        : 'Child subquery omits LIMIT; large child collections can inflate heap/query cursor usage.',
    });
    if (!subHasLimit && !subHasWhere) {
      findings.push({
        id: `subquery-unbounded-${subqueryCount}`,
        severity: 'warning',
        category: 'relationship',
        message: `Child subquery on "${childRel}" has neither WHERE nor LIMIT.`,
        recommendation: `Add a selective WHERE filter or LIMIT inside the (${childRel}) subquery.`,
      });
    }
  }

  // Inspect child-to-parent dot notation traversals (ignoring string literals and decimals)
  const topLevelNoStrings = topLevel.replace(/'(?:\\.|[^'\\])*'/g, "''");
  let maxDotDepth = 0;
  const seenParentPaths = new Set<string>();
  const dotRegex = /\b([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)+)\b/g;
  let dotMatch: RegExpExecArray | null;
  while ((dotMatch = dotRegex.exec(topLevelNoStrings)) !== null) {
    const fullPath = dotMatch[1];
    const segments = fullPath.split('.');
    // Ignore bind variables like :opp.AccountId where preceded by ':'
    const prevChar = dotMatch.index > 0 ? topLevelNoStrings[dotMatch.index - 1] : '';
    if (prevChar === ':') continue;

    const hops = segments.length - 1;
    if (hops > maxDotDepth) maxDotDepth = hops;

    const relChain = segments.slice(0, -1).join('.');
    if (!seenParentPaths.has(relChain)) {
      seenParentPaths.add(relChain);
      relationships.push({
        path: relChain,
        kind: 'parent-lookup',
        note:
          hops >= 4
            ? `Deep ${hops}-hop parent traversal (Salesforce limit is 5 relationship levels).`
            : `${hops}-hop child-to-parent join.`,
      });
    }
    if (hops > 5) {
      findings.push({
        id: `rel-depth-${relChain}`,
        severity: 'error',
        category: 'relationship',
        message: `Relationship path "${fullPath}" exceeds Salesforce's 5-level child-to-parent traversal limit.`,
        recommendation: 'Split into a second query or use a formula/denormalized lookup field.',
      });
    }
  }

  // Selectivity & table scan risk analysis
  let riskScore = 0;

  if (!whereClause) {
    riskScore += 3;
    findings.push({
      id: 'missing-where',
      severity: 'error',
      category: 'table-scan',
      message: `Query on ${sobject} has no WHERE clause, forcing a full table scan.`,
      recommendation: 'Add a selective WHERE clause on an indexed field (Id, ExternalId, CreatedDate, or Lookup).',
    });
  } else {
    // Split predicates on AND / OR
    const predicates = whereClause.split(/\s+(?:AND|OR)\s+/i);
    const hasOrOperator = /\s+OR\s+/i.test(whereClause);
    if (hasOrOperator) {
      riskScore += 1;
      findings.push({
        id: 'or-operator',
        severity: 'warning',
        category: 'selectivity',
        message: 'OR condition in WHERE clause requires every branch to be selective to use an index.',
        recommendation: 'Ensure every field on both sides of OR is indexed and under selectivity thresholds.',
      });
    }

    for (const pred of predicates) {
      const cleanPred = pred.trim();
      if (!cleanPred) continue;

      const negOp = /(?:!=|<>|\bNOT\s+IN\b|\bNOT\s+LIKE\b|\bEXCLUDES\b)/i.test(cleanPred);
      const leadingWildcard = /\bLIKE\s+'%/i.test(cleanPred);
      const nullCheck = /(?:=\s*null|\bIS\s+NULL\b)/i.test(cleanPred);
      const fieldMatch = cleanPred.match(/^([A-Za-z_][A-Za-z0-9_.]*)/);
      const fieldName = fieldMatch ? fieldMatch[1] : '';

      if (leadingWildcard) {
        riskScore += 3;
        nonSelectiveFilters.push(cleanPred);
        findings.push({
          id: `leading-wildcard-${nonSelectiveFilters.length}`,
          severity: 'error',
          category: 'table-scan',
          message: `Leading-wildcard LIKE filter (${cleanPred}) cannot use a B-tree index and triggers a table scan.`,
          recommendation: 'Use a trailing wildcard (LIKE \'prefix%\') or SOSL FIND for substring search.',
        });
        continue;
      }

      if (negOp) {
        riskScore += 2;
        nonSelectiveFilters.push(cleanPred);
        findings.push({
          id: `negative-filter-${nonSelectiveFilters.length}`,
          severity: 'warning',
          category: 'selectivity',
          message: `Negative filter (${cleanPred}) is non-selective in Salesforce SOQL.`,
          recommendation: 'Rewrite using positive IN (...) values or pair with a selective indexed filter.',
        });
        continue;
      }

      if (nullCheck) {
        riskScore += 1;
        nonSelectiveFilters.push(cleanPred);
        findings.push({
          id: `null-filter-${nonSelectiveFilters.length}`,
          severity: 'warning',
          category: 'selectivity',
          message: `Null comparison (${cleanPred}) is often non-selective on large objects unless paired with an indexed filter.`,
          recommendation: 'Combine null checks with a selective indexed predicate such as CreatedDate or RecordTypeId.',
        });
        continue;
      }

      if (fieldName && isLikelyIndexedField(fieldName.split('.').pop() || fieldName)) {
        indexedFilters.push(cleanPred);
      } else {
        riskScore += 1;
        nonSelectiveFilters.push(cleanPred);
        findings.push({
          id: `unindexed-${nonSelectiveFilters.length}`,
          severity: 'info',
          category: 'selectivity',
          message: `Filter "${cleanPred}" targets a field that is not a standard Salesforce index.`,
          recommendation: 'Verify if a Custom Index is enabled on this field or combine with an indexed key.',
        });
      }
    }
  }

  if (limitValue === null) {
    riskScore += 1;
    findings.push({
      id: 'missing-limit',
      severity: 'info',
      category: 'table-scan',
      message: 'Query does not specify a LIMIT clause.',
      recommendation: 'Add LIMIT (or pagination cursor) to bound memory and SOQL row governor limits (50,000 max).',
    });
  }

  if (!hasUserMode) {
    findings.push({
      id: 'missing-user-mode',
      severity: 'warning',
      category: 'security',
      message: 'SOQL omits WITH USER_MODE or WITH SECURITY_ENFORCED.',
      recommendation: 'Append WITH USER_MODE to enforce object and field-level permissions.',
    });
  }

  let selectivity: SelectivityTier = 'Selective';
  if (!whereClause || (indexedFilters.length === 0 && nonSelectiveFilters.length > 0) || riskScore >= 4) {
    selectivity = 'Non-Selective';
  } else if (riskScore >= 2 || nonSelectiveFilters.length > 0) {
    selectivity = 'Borderline';
  }

  let tableScanRisk: ScanRiskLevel = 'Low';
  if (selectivity === 'Non-Selective' || riskScore >= 4) {
    tableScanRisk = 'High';
  } else if (selectivity === 'Borderline' || riskScore >= 2) {
    tableScanRisk = 'Medium';
  }

  return {
    sobject,
    fields,
    whereClause,
    orderByClause,
    limitValue,
    hasUserMode,
    selectivity,
    tableScanRisk,
    relationshipDepth: maxDotDepth,
    subqueryCount,
    relationships,
    indexedFilters,
    nonSelectiveFilters,
    findings,
  };
}

export type IndexRecommendationPriority = 'Critical' | 'High' | 'Medium' | 'None';

export type IndexEligibilityKind =
  | 'single-column'
  | 'composite'
  | 'parent-object'
  | 'rewrite-required'
  | 'order-by-sort';

export interface SoqlIndexRecommendation {
  id: string;
  targetSObject: string;
  fields: string[];
  predicateExpression: string;
  operator: string;
  eligibility: IndexEligibilityKind;
  priority: Exclude<IndexRecommendationPriority, 'None'>;
  isCustomField: boolean;
  externalIdEligible: boolean;
  indexName: string;
  sqlDdl: string;
  metadataXml: string;
  rationale: string;
  remediationNote?: string;
}

export interface SoqlIndexReport {
  sobject: string;
  volumeTier: 'standard' | 'large' | 'ldv';
  overallPriority: IndexRecommendationPriority;
  hasWhereClause: boolean;
  totalWherePredicates: number;
  indexedPredicateCount: number;
  unindexedPredicateCount: number;
  indexedFieldsUsed: string[];
  recommendations: SoqlIndexRecommendation[];
  combinedSqlDdl: string;
  combinedMetadataXml: string;
  summaryNote: string;
}

export interface WorkspaceSoqlIndexAuditItem {
  query: ExtractedSoqlQuery;
  report: SoqlIndexReport;
}

function resolveVolumeTier(estimatedVolume?: string): 'standard' | 'large' | 'ldv' {
  const v = (estimatedVolume || '').toLowerCase();
  if (v.includes('2m') || v.includes('ldv')) return 'ldv';
  if (v.includes('500k') || v.includes('large')) return 'large';
  return 'standard';
}

function sanitizeIdentifier(value: string): string {
  return value.replace(/[^A-Za-z0-9_]/g, '_').replace(/^_|_$/g, '');
}

function inferPredicateOperator(predicate: string): string {
  if (/\bNOT\s+IN\b/i.test(predicate)) return 'NOT IN';
  if (/\bNOT\s+LIKE\b/i.test(predicate)) return 'NOT LIKE';
  if (/\bEXCLUDES\b/i.test(predicate)) return 'EXCLUDES';
  if (/\bINCLUDES\b/i.test(predicate)) return 'INCLUDES';
  if (/\bLIKE\b/i.test(predicate)) return 'LIKE';
  if (/\bIN\b/i.test(predicate)) return 'IN';
  if (/\bIS\s+NULL\b/i.test(predicate)) return 'IS NULL';
  if (/!=|<>/.test(predicate)) return '!=';
  if (/>=/.test(predicate)) return '>=';
  if (/<=/.test(predicate)) return '<=';
  if (/>/.test(predicate)) return '>';
  if (/</.test(predicate)) return '<';
  if (/=/.test(predicate)) return '=';
  return 'PREDICATE';
}

function inferParentSObjectName(relationshipSegment: string): string {
  if (relationshipSegment.endsWith('__r')) {
    return `${relationshipSegment.slice(0, -3)}__c`;
  }
  return relationshipSegment;
}

function buildFieldMetadataSnippet(
  targetSObject: string,
  fields: string[],
  isComposite: boolean,
  isCustomField: boolean,
  externalIdEligible: boolean,
  indexName: string
): string {
  if (!isComposite && isCustomField && externalIdEligible) {
    const fieldName = fields[0];
    return [
      `<!-- ${targetSObject}.${fieldName} — SFDX CustomField Metadata (Auto-creates Custom Index) -->`,
      `<CustomField xmlns="http://soap.sforce.com/2006/04/metadata">`,
      `    <fullName>${fieldName}</fullName>`,
      `    <externalId>true</externalId>`,
      `    <type>Text</type>`,
      `</CustomField>`,
    ].join('\n');
  }

  if (isComposite) {
    return [
      `<!-- ${targetSObject} (${fields.join(', ')}) — Two-Column Custom Index / Skinny Table Request -->`,
      `<CustomIndexRequest xmlns="http://apexforge.local/salesforce-index-plan">`,
      `    <indexName>${indexName}</indexName>`,
      `    <sobject>${targetSObject}</sobject>`,
      `    <columns>${fields.join(',')}</columns>`,
      `    <indexKind>TwoColumnDeterministicCustomIndex</indexKind>`,
      `    <supportCaseTemplate>Enable two-column custom index on ${targetSObject}(${fields.join(', ')}) for composite AND selectivity.</supportCaseTemplate>`,
      `</CustomIndexRequest>`,
    ].join('\n');
  }

  const fieldName = fields[0];
  return [
    `<!-- ${targetSObject}.${fieldName} — Salesforce Support Custom Index Definition -->`,
    `<CustomIndexRequest xmlns="http://apexforge.local/salesforce-index-plan">`,
    `    <indexName>${indexName}</indexName>`,
    `    <sobject>${targetSObject}</sobject>`,
    `    <field>${fieldName}</field>`,
    `    <includeNulls>false</includeNulls>`,
    `    <supportCaseTemplate>Request Salesforce Customer Support deterministic custom index on ${targetSObject}.${fieldName}.</supportCaseTemplate>`,
    `</CustomIndexRequest>`,
  ].join('\n');
}

function priorityForContext(
  eligibility: IndexEligibilityKind,
  volumeTier: 'standard' | 'large' | 'ldv',
  hasOrClause: boolean
): Exclude<IndexRecommendationPriority, 'None'> {
  if (eligibility === 'order-by-sort') {
    return volumeTier === 'ldv' ? 'High' : 'Medium';
  }
  if (volumeTier === 'ldv') return 'Critical';
  if (volumeTier === 'large') {
    return hasOrClause || eligibility === 'rewrite-required' ? 'Critical' : 'High';
  }
  return eligibility === 'rewrite-required' ? 'High' : 'Medium';
}

export function recommendSoqlIndexes(
  rawQuery: string,
  options?: { estimatedVolume?: string }
): SoqlIndexReport {
  const analysis = analyzeSoqlStatic(rawQuery);
  const volumeTier = resolveVolumeTier(options?.estimatedVolume);
  const sobject = analysis.sobject === 'Unknown' ? 'SObject' : analysis.sobject;

  if (!analysis.whereClause) {
    const starterDdl = `-- Add a selective WHERE clause first; no index can accelerate an unfiltered scan on ${sobject}.\n-- Example selective index usage:\n-- SELECT Id FROM ${sobject} WHERE CreatedDate >= LAST_N_DAYS:30 LIMIT 200`;
    const starterXml = `<!-- ${sobject}: Add a selective WHERE filter on an indexed field (Id, CreatedDate, ExternalId) before creating custom indexes. -->`;
    return {
      sobject,
      volumeTier,
      overallPriority: volumeTier === 'standard' ? 'High' : 'Critical',
      hasWhereClause: false,
      totalWherePredicates: 0,
      indexedPredicateCount: 0,
      unindexedPredicateCount: 0,
      indexedFieldsUsed: [],
      recommendations: [],
      combinedSqlDdl: starterDdl,
      combinedMetadataXml: starterXml,
      summaryNote: `Query on ${sobject} has no WHERE clause. Add a selective WHERE predicate before an index can be used by the Salesforce Query Optimizer.`,
    };
  }

  const hasOrClause = /\s+OR\s+/i.test(analysis.whereClause);
  const rawPredicates = analysis.whereClause
    .split(/\s+(?:AND|OR)\s+/i)
    .map((p) => p.trim())
    .filter(Boolean);

  const indexedFieldsUsed: string[] = [];
  const recommendations: SoqlIndexRecommendation[] = [];
  const seenKeys = new Set<string>();
  const singleSelectiveCandidates: Array<{ field: string; operator: string }> = [];
  let unindexedPredicateCount = 0;

  for (const cleanPred of rawPredicates) {
    const fieldMatch = cleanPred.match(/^([A-Za-z_][A-Za-z0-9_.]*)/);
    const fullFieldPath = fieldMatch ? fieldMatch[1] : '';
    if (!fullFieldPath) continue;

    const segments = fullFieldPath.split('.');
    const leafField = segments[segments.length - 1];
    const isParentDotField = segments.length > 1;
    const operator = inferPredicateOperator(cleanPred);

    const isNegative = /(?:!=|<>|\bNOT\s+IN\b|\bNOT\s+LIKE\b|\bEXCLUDES\b)/i.test(cleanPred);
    const isLeadingWildcard = /\bLIKE\s+'%/i.test(cleanPred);
    const isNullComparison = /(?:=\s*null|\bIS\s+NULL\b)/i.test(cleanPred);
    const standardIndexed = isLikelyIndexedField(leafField);

    if (standardIndexed && !isNegative && !isLeadingWildcard && !isNullComparison) {
      if (!indexedFieldsUsed.includes(fullFieldPath)) {
        indexedFieldsUsed.push(fullFieldPath);
      }
      continue;
    }

    unindexedPredicateCount += 1;

    const targetSObject = isParentDotField
      ? inferParentSObjectName(segments[segments.length - 2])
      : sobject;
    const dedupeKey = `${targetSObject.toLowerCase()}.${leafField.toLowerCase()}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const requiresRewrite = isNegative || isLeadingWildcard || isNullComparison;
    const eligibility: IndexEligibilityKind = requiresRewrite
      ? 'rewrite-required'
      : isParentDotField
        ? 'parent-object'
        : 'single-column';

    const isCustomField = leafField.toLowerCase().endsWith('__c');
    const externalIdEligible =
      isCustomField &&
      !requiresRewrite &&
      (operator === '=' || operator === 'IN' || operator === 'LIKE');

    const indexName = `idx_${sanitizeIdentifier(targetSObject)}_${sanitizeIdentifier(leafField)}`;
    const sqlDdl = `CREATE INDEX ${indexName} ON ${targetSObject} (${leafField});`;
    const metadataXml = buildFieldMetadataSnippet(
      targetSObject,
      [leafField],
      false,
      isCustomField,
      externalIdEligible,
      indexName
    );
    const priority = priorityForContext(eligibility, volumeTier, hasOrClause);

    let rationale = `${targetSObject}.${leafField} uses ${operator} on an unindexed field`;
    if (isParentDotField) {
      rationale = `Cross-object filter "${fullFieldPath}" evaluates on parent ${targetSObject}.${leafField}, which lacks a standard index.`;
    } else if (standardIndexed && requiresRewrite) {
      rationale = `${targetSObject}.${leafField} has an index, but operator "${operator}" prevents B-tree index lookup.`;
    } else {
      rationale = `Filter "${cleanPred}" hits unindexed ${targetSObject}.${leafField}${
        hasOrClause ? ' inside an OR clause (all OR branches must be indexed)' : ''
      }.`;
    }

    let remediationNote: string | undefined;
    if (isLeadingWildcard) {
      remediationNote =
        'Index alone will not activate for LIKE \'%...\'. Convert to trailing wildcard (LIKE \'prefix%\') or use SOSL.';
    } else if (isNegative) {
      remediationNote =
        'Negative operators (!=, NOT IN) generally bypass B-tree indexes. Rewrite to positive IN (...) values before relying on the index.';
    } else if (isNullComparison) {
      remediationNote =
        'Standard custom indexes exclude null values by default. Request an "Include Nulls" custom index or pair with CreatedDate / RecordTypeId.';
    } else if (isParentDotField) {
      remediationNote =
        `Index sits on parent object ${targetSObject}; for very high cardinality child tables, also consider a deterministic lookup or skinny table.`;
    }

    if (!requiresRewrite && !isParentDotField) {
      singleSelectiveCandidates.push({ field: leafField, operator });
    }

    recommendations.push({
      id: `idx-rec-${targetSObject.toLowerCase()}-${leafField.toLowerCase()}`,
      targetSObject,
      fields: [leafField],
      predicateExpression: cleanPred,
      operator,
      eligibility,
      priority,
      isCustomField,
      externalIdEligible,
      indexName,
      sqlDdl,
      metadataXml,
      rationale,
      remediationNote,
    });
  }

  // Composite two-column index opportunity when >= 2 positive unindexed predicates are joined with AND
  if (!hasOrClause && singleSelectiveCandidates.length >= 2) {
    const col1 = singleSelectiveCandidates[0].field;
    const col2 = singleSelectiveCandidates[1].field;
    const compName = `idx_${sanitizeIdentifier(sobject)}_${sanitizeIdentifier(col1)}_${sanitizeIdentifier(col2)}`;
    const compDdl = `CREATE INDEX ${compName} ON ${sobject} (${col1}, ${col2});`;
    const compXml = buildFieldMetadataSnippet(
      sobject,
      [col1, col2],
      true,
      false,
      false,
      compName
    );
    const compPriority = priorityForContext('composite', volumeTier, false);

    recommendations.push({
      id: `idx-rec-composite-${sobject.toLowerCase()}-${col1.toLowerCase()}-${col2.toLowerCase()}`,
      targetSObject: sobject,
      fields: [col1, col2],
      predicateExpression: `${col1} ... AND ${col2} ...`,
      operator: 'AND',
      eligibility: 'composite',
      priority: compPriority,
      isCustomField: col1.endsWith('__c') || col2.endsWith('__c'),
      externalIdEligible: false,
      indexName: compName,
      sqlDdl: compDdl,
      metadataXml: compXml,
      rationale: `Multiple unindexed AND predicates (${col1}, ${col2}) qualify for a Salesforce two-column custom index or skinny table to avoid index intersection overhead.`,
      remediationNote:
        'Place the highest-cardinality equality column first in the composite index definition.',
    });
  }

  // Optional ORDER BY sort avoidance recommendation on large / LDV tables
  if (analysis.orderByClause) {
    const firstOrderToken = analysis.orderByClause
      .split(',')[0]
      .trim()
      .split(/\s+/)[0]
      .replace(/[^A-Za-z0-9_.]/g, '');
    const orderLeaf = firstOrderToken.split('.').pop() || firstOrderToken;
    const orderKey = `${sobject.toLowerCase()}.${orderLeaf.toLowerCase()}`;
    if (
      orderLeaf &&
      !firstOrderToken.includes('.') &&
      !isLikelyIndexedField(orderLeaf) &&
      !seenKeys.has(orderKey) &&
      (volumeTier === 'large' || volumeTier === 'ldv')
    ) {
      const sortIdxName = `idx_${sanitizeIdentifier(sobject)}_${sanitizeIdentifier(orderLeaf)}_sort`;
      recommendations.push({
        id: `idx-rec-sort-${sobject.toLowerCase()}-${orderLeaf.toLowerCase()}`,
        targetSObject: sobject,
        fields: [orderLeaf],
        predicateExpression: `ORDER BY ${analysis.orderByClause}`,
        operator: 'ORDER BY',
        eligibility: 'order-by-sort',
        priority: priorityForContext('order-by-sort', volumeTier, false),
        isCustomField: orderLeaf.toLowerCase().endsWith('__c'),
        externalIdEligible: false,
        indexName: sortIdxName,
        sqlDdl: `CREATE INDEX ${sortIdxName} ON ${sobject} (${orderLeaf});`,
        metadataXml: buildFieldMetadataSnippet(
          sobject,
          [orderLeaf],
          false,
          orderLeaf.toLowerCase().endsWith('__c'),
          false,
          sortIdxName
        ),
        rationale: `ORDER BY ${orderLeaf} sorts an unindexed column on a ${volumeTier.toUpperCase()} dataset, risking file-sort / query timeout.`,
        remediationNote:
          'Indexing the sort column lets the optimizer satisfy ORDER BY in index order when selective.',
      });
    }
  }

  let overallPriority: IndexRecommendationPriority = 'None';
  if (recommendations.some((r) => r.priority === 'Critical')) overallPriority = 'Critical';
  else if (recommendations.some((r) => r.priority === 'High')) overallPriority = 'High';
  else if (recommendations.some((r) => r.priority === 'Medium')) overallPriority = 'Medium';

  const combinedSqlDdl =
    recommendations.length === 0
      ? `-- All WHERE predicates on ${sobject} already use standard or External ID indexes.\n-- No custom index DDL statements needed.`
      : [
          `-- Salesforce Custom Index Recommendation DDL for ${sobject}`,
          `-- Volume Profile: ${volumeTier.toUpperCase()} | Unindexed Predicates: ${unindexedPredicateCount}`,
          ...recommendations.map((rec) => rec.sqlDdl),
        ].join('\n');

  const combinedMetadataXml =
    recommendations.length === 0
      ? `<!-- All WHERE predicates on ${sobject} already target standard indexed fields. -->`
      : recommendations.map((rec) => rec.metadataXml).join('\n\n');

  const summaryNote =
    recommendations.length === 0
      ? `All ${rawPredicates.length} WHERE predicate(s) on ${sobject} already use standard Salesforce indexes.`
      : `Detected ${unindexedPredicateCount} unindexed WHERE filter(s) on ${sobject}; generated ${recommendations.length} custom index DDL recommendation(s).`;

  return {
    sobject,
    volumeTier,
    overallPriority,
    hasWhereClause: true,
    totalWherePredicates: rawPredicates.length,
    indexedPredicateCount: indexedFieldsUsed.length,
    unindexedPredicateCount,
    indexedFieldsUsed,
    recommendations,
    combinedSqlDdl,
    combinedMetadataXml,
    summaryNote,
  };
}

export function auditWorkspaceSoqlIndexes(
  files: ApexFile[],
  options?: { estimatedVolume?: string }
): WorkspaceSoqlIndexAuditItem[] {
  const queries = extractAllWorkspaceSoql(files);
  return queries.map((query) => ({
    query,
    report: recommendSoqlIndexes(query.rawSoql, options),
  }));
}


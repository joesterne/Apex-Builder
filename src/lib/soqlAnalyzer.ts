import type {
  ApexFile,
  ExtractedSoqlQuery,
  ScanRiskLevel,
  SelectivityTier,
  SoqlRelationshipNode,
  SoqlStaticAnalysis,
  SoqlStaticFinding,
} from './apexTypes';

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
  const queries: ExtractedSoqlQuery[] = [];
  const code = file.code;
  const regex = /\[\s*SELECT\b[\s\S]*?\]/gi;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = regex.exec(code)) !== null) {
    const rawBlock = match[0];
    const line = code.slice(0, match.index).split(/\r?\n/).length;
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

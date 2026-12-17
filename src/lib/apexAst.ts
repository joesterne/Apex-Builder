import { createFileAnalysisCache } from './fileAnalysisCache';
import type { ApexAstNode, ApexAstNodeType, ApexFile } from './apexTypes';

const astFileCache = createFileAnalysisCache<ApexAstNode>();

export interface AstFieldDefinition {
  key: string;
  label: string;
  valueType: 'string' | 'number' | 'boolean';
  hint: string;
}

export const AST_NODE_TYPE_LABELS: Record<Exclude<ApexAstNodeType, 'CompilationUnit'>, string> = {
  ClassDeclaration: 'ClassDeclaration',
  TriggerDeclaration: 'TriggerDeclaration',
  MethodDeclaration: 'MethodDeclaration',
  ForStatement: 'ForStatement',
  WhileStatement: 'WhileStatement',
  IfStatement: 'IfStatement',
  CatchBlock: 'CatchBlock',
  SoqlExpression: 'SoqlExpression',
  DmlStatement: 'DmlStatement',
  MethodCallExpression: 'MethodCallExpression',
};

export const AST_NODE_FIELD_SCHEMA: Record<
  Exclude<ApexAstNodeType, 'CompilationUnit'>,
  AstFieldDefinition[]
> = {
  ClassDeclaration: [
    { key: 'name', label: 'Class Name', valueType: 'string', hint: 'e.g. OpportunityDiscountHandler' },
    { key: 'visibility', label: 'Visibility', valueType: 'string', hint: 'public | private | global' },
    { key: 'sharingMode', label: 'Sharing Mode', valueType: 'string', hint: 'with sharing | without sharing | inherited sharing | none' },
    { key: 'isTest', label: 'Annotated @isTest', valueType: 'boolean', hint: 'true or false' },
    { key: 'lineCount', label: 'Line Count', valueType: 'number', hint: 'e.g. 200' },
  ],
  TriggerDeclaration: [
    { key: 'name', label: 'Trigger Name', valueType: 'string', hint: 'e.g. OpportunityDiscountTrigger' },
    { key: 'sobject', label: 'Target SObject', valueType: 'string', hint: 'e.g. Opportunity' },
    { key: 'events', label: 'Trigger Events', valueType: 'string', hint: 'e.g. before insert, before update' },
  ],
  MethodDeclaration: [
    { key: 'name', label: 'Method Name', valueType: 'string', hint: 'e.g. applyPartnerTiers' },
    { key: 'visibility', label: 'Visibility', valueType: 'string', hint: 'public | private | protected | global' },
    { key: 'returnType', label: 'Return Type', valueType: 'string', hint: 'e.g. void, Decimal, Map<Id, String>' },
    { key: 'paramCount', label: 'Parameter Count', valueType: 'number', hint: 'e.g. 4' },
    { key: 'lineCount', label: 'Method Line Count', valueType: 'number', hint: 'e.g. 40' },
    { key: 'cyclomaticComplexity', label: 'Cyclomatic Complexity', valueType: 'number', hint: 'e.g. 8' },
    { key: 'isStatic', label: 'Is Static', valueType: 'boolean', hint: 'true or false' },
    { key: 'isTest', label: 'Is @isTest Method', valueType: 'boolean', hint: 'true or false' },
  ],
  ForStatement: [
    { key: 'loopKind', label: 'Loop Kind', valueType: 'string', hint: 'for-each | for-index' },
    { key: 'header', label: 'Loop Header', valueType: 'string', hint: 'e.g. Opportunity opp : newOpps' },
    { key: 'nestingDepth', label: 'Block Nesting Depth', valueType: 'number', hint: 'e.g. 2' },
    { key: 'insideLoop', label: 'Nested Inside Loop', valueType: 'boolean', hint: 'true or false' },
  ],
  WhileStatement: [
    { key: 'condition', label: 'Loop Condition', valueType: 'string', hint: 'e.g. hasNext' },
    { key: 'nestingDepth', label: 'Block Nesting Depth', valueType: 'number', hint: 'e.g. 2' },
    { key: 'insideLoop', label: 'Nested Inside Loop', valueType: 'boolean', hint: 'true or false' },
  ],
  IfStatement: [
    { key: 'condition', label: 'Branch Condition', valueType: 'string', hint: 'e.g. opp.AccountId != null' },
    { key: 'nestingDepth', label: 'Block Nesting Depth', valueType: 'number', hint: 'e.g. 3' },
    { key: 'insideLoop', label: 'Inside Loop', valueType: 'boolean', hint: 'true or false' },
  ],
  CatchBlock: [
    { key: 'exceptionType', label: 'Exception Type', valueType: 'string', hint: 'e.g. Exception, DmlException' },
    { key: 'isEmptyBlock', label: 'Is Empty Catch Block', valueType: 'boolean', hint: 'true when catch swallows exception' },
    { key: 'lineCount', label: 'Body Line Count', valueType: 'number', hint: 'e.g. 2' },
  ],
  SoqlExpression: [
    { key: 'sobject', label: 'Queried SObject', valueType: 'string', hint: 'e.g. Account' },
    { key: 'rawSoql', label: 'SOQL Text', valueType: 'string', hint: 'SELECT Id FROM ...' },
    { key: 'hasWhere', label: 'Has WHERE Clause', valueType: 'boolean', hint: 'true or false' },
    { key: 'hasLimit', label: 'Has LIMIT Clause', valueType: 'boolean', hint: 'true or false' },
    { key: 'hasSecurityMode', label: 'Has WITH USER_MODE / SECURITY_ENFORCED', valueType: 'boolean', hint: 'true or false' },
    { key: 'insideLoop', label: 'Inside Loop', valueType: 'boolean', hint: 'true or false' },
  ],
  DmlStatement: [
    { key: 'operation', label: 'DML Operation', valueType: 'string', hint: 'insert | update | upsert | delete | Database.*' },
    { key: 'usesUserMode', label: 'Enforces User Mode', valueType: 'boolean', hint: 'as user / AccessLevel.USER_MODE' },
    { key: 'insideLoop', label: 'Inside Loop', valueType: 'boolean', hint: 'true or false' },
  ],
  MethodCallExpression: [
    { key: 'qualifier', label: 'Qualifier / Object', valueType: 'string', hint: 'e.g. System, Database, Assert, Test' },
    { key: 'methodName', label: 'Called Method', valueType: 'string', hint: 'e.g. debug, query, enqueueJob' },
    { key: 'fullCall', label: 'Full Call Expression', valueType: 'string', hint: 'e.g. System.debug' },
    { key: 'argCount', label: 'Argument Count', valueType: 'number', hint: 'e.g. 1' },
    { key: 'insideLoop', label: 'Inside Loop', valueType: 'boolean', hint: 'true or false' },
  ],
};

function stripLineCommentsAndStrings(
  line: string,
  inBlockComment: boolean
): { cleaned: string; inBlockComment: boolean } {
  let out = '';
  let i = 0;
  let block = inBlockComment;
  let inString = false;

  while (i < line.length) {
    const ch = line[i];
    const next = line[i + 1];

    if (block) {
      if (ch === '*' && next === '/') {
        block = false;
        i += 2;
        continue;
      }
      i += 1;
      continue;
    }

    if (inString) {
      if (ch === '\\' && next) {
        i += 2;
        continue;
      }
      if (ch === "'") {
        inString = false;
      }
      i += 1;
      continue;
    }

    if (ch === '/' && next === '*') {
      block = true;
      i += 2;
      continue;
    }

    if (ch === '/' && next === '/') {
      break;
    }

    if (ch === "'") {
      inString = true;
      out += "''";
      i += 1;
      continue;
    }

    out += ch;
    i += 1;
  }

  return { cleaned: out, inBlockComment: block };
}

function countParams(paramsRaw: string): number {
  const trimmed = paramsRaw.trim();
  if (!trimmed) return 0;
  let depth = 0;
  let count = 1;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '<' || ch === '(') depth++;
    else if (ch === '>' || ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) count++;
  }
  return count;
}

function extractMatchingBlock(lines: string[], startIndex: number): { endLine: number; bodyText: string } {
  let depth = 0;
  let opened = false;
  let inBlock = false;
  const collected: string[] = [];

  for (let i = startIndex; i < lines.length; i++) {
    const { cleaned, inBlockComment } = stripLineCommentsAndStrings(lines[i], inBlock);
    inBlock = inBlockComment;
    collected.push(cleaned);

    for (const ch of cleaned) {
      if (ch === '{') {
        depth++;
        opened = true;
      } else if (ch === '}') {
        depth--;
      }
    }

    if (opened && depth <= 0) {
      return { endLine: i + 1, bodyText: collected.join('\n') };
    }
  }

  return { endLine: lines.length, bodyText: collected.join('\n') };
}

function estimateCyclomaticComplexity(bodyText: string): number {
  const branches = bodyText.match(/\b(if|else\s+if|for|while|case|catch)\b|\?\s*[^:]+:|&&|\|\|/g);
  return 1 + (branches ? branches.length : 0);
}

const CLASS_DECL_RE =
  /\b(public|private|global)\s+(?:(with|without|inherited)\s+sharing\s+)?(?:virtual\s+|abstract\s+)?class\s+([A-Za-z_][A-Za-z0-9_]*)/i;
const TRIGGER_DECL_RE =
  /\btrigger\s+([A-Za-z_][A-Za-z0-9_]*)\s+on\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]+)\)/i;
const METHOD_DECL_RE =
  /^\s*(?:@[A-Za-z0-9_]+(?:\([^)]*\))?\s*)*(?:(public|private|protected|global)\s+)?(?:(static|override|virtual|abstract)\s+)*([A-Za-z_][A-Za-z0-9_<>,\s.\[\]]*?)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*\{/;
const FOR_STMT_RE = /^\s*for\s*\(([^)]*)\)/i;
const WHILE_STMT_RE = /^\s*while\s*\(([^)]*)\)/i;
const IF_STMT_RE = /^\s*(?:else\s+)?if\s*\(([^)]*)\)/i;
const CATCH_BLOCK_RE = /\bcatch\s*\(\s*([A-Za-z_][A-Za-z0-9_.]*)\s+[A-Za-z_][A-Za-z0-9_]*\s*\)/i;
const DML_STMT_RE = /^\s*(insert|update|upsert|delete|undelete|merge)\b/i;
const DATABASE_DML_RE = /\bDatabase\.(insert|update|upsert|delete|undelete|merge)\s*\(/i;
const METHOD_CALL_RE = /\b([A-Za-z_][A-Za-z0-9_]*)\s*\.\s*([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)/g;

export function parseApexAst(fileOrCode: ApexFile | string, fallbackId = 'snippet'): ApexAstNode {
  if (typeof fileOrCode !== 'string') {
    return astFileCache.getOrCompute(fileOrCode, (f) => parseApexAstUncached(f, fallbackId));
  }
  return parseApexAstUncached(fileOrCode, fallbackId);
}

function parseApexAstUncached(fileOrCode: ApexFile | string, fallbackId = 'snippet'): ApexAstNode {
  const code = typeof fileOrCode === 'string' ? fileOrCode : fileOrCode.code;
  const fileId = typeof fileOrCode === 'string' ? fallbackId : fileOrCode.id;
  const fileName = typeof fileOrCode === 'string' ? 'Snippet.cls' : fileOrCode.name;
  const lines = code.split(/\r?\n/);

  const root: ApexAstNode = {
    id: `${fileId}-ast-root`,
    type: 'CompilationUnit',
    label: fileName,
    line: 1,
    endLine: Math.max(1, lines.length),
    properties: {
      fileName,
      lineCount: lines.length,
    },
    children: [],
  };

  interface ScopeEntry {
    node: ApexAstNode;
    endDepth: number;
  }

  const scopeStack: ScopeEntry[] = [{ node: root, endDepth: 0 }];
  let braceDepth = 0;
  let inBlockComment = false;
  let pendingBracketLine: number | null = null;
  let inSoqlBracket = false;
  let soqlStartLine = 0;
  let soqlParts: string[] = [];
  let seq = 0;

  const currentParent = () => scopeStack[scopeStack.length - 1].node;
  const isInsideLoop = () =>
    scopeStack.some((s) => s.node.type === 'ForStatement' || s.node.type === 'WhileStatement');
  const countLoopAncestors = () =>
    scopeStack.filter((s) => s.node.type === 'ForStatement' || s.node.type === 'WhileStatement').length;

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const rawLine = lines[i];
    const { cleaned, inBlockComment: nextBlock } = stripLineCommentsAndStrings(rawLine, inBlockComment);
    inBlockComment = nextBlock;

    if (!cleaned.trim()) continue;

    const openBraces = (cleaned.match(/\{/g) || []).length;
    const closeBraces = (cleaned.match(/\}/g) || []).length;
    const prevContext = lines.slice(Math.max(0, i - 2), i + 1).join('\n');

    // 1. TriggerDeclaration
    const trigMatch = cleaned.match(TRIGGER_DECL_RE);
    if (trigMatch) {
      const span = extractMatchingBlock(lines, i);
      const trigNode: ApexAstNode = {
        id: `${fileId}-ast-${++seq}`,
        type: 'TriggerDeclaration',
        label: `trigger ${trigMatch[1]} on ${trigMatch[2]}`,
        line: lineNum,
        endLine: span.endLine,
        properties: {
          name: trigMatch[1],
          sobject: trigMatch[2],
          events: trigMatch[3].trim(),
        },
        children: [],
      };
      currentParent().children.push(trigNode);
      if (openBraces > 0) {
        scopeStack.push({ node: trigNode, endDepth: braceDepth + openBraces });
      }
      braceDepth = Math.max(0, braceDepth + openBraces - closeBraces);
      continue;
    }

    // 2. ClassDeclaration
    const classMatch = cleaned.match(CLASS_DECL_RE);
    if (classMatch) {
      const span = extractMatchingBlock(lines, i);
      const isTest = /@isTest/i.test(prevContext) || /@isTest/i.test(code);
      const sharingRaw = classMatch[2] ? `${classMatch[2].toLowerCase()} sharing` : 'none';
      const classNode: ApexAstNode = {
        id: `${fileId}-ast-${++seq}`,
        type: 'ClassDeclaration',
        label: `class ${classMatch[3]} (${sharingRaw})`,
        line: lineNum,
        endLine: span.endLine,
        properties: {
          name: classMatch[3],
          visibility: classMatch[1].toLowerCase(),
          sharingMode: sharingRaw,
          isTest,
          lineCount: span.endLine - lineNum + 1,
        },
        children: [],
      };
      currentParent().children.push(classNode);
      if (openBraces > 0) {
        scopeStack.push({ node: classNode, endDepth: braceDepth + openBraces });
      }
      braceDepth = Math.max(0, braceDepth + openBraces - closeBraces);
      continue;
    }

    // 3. MethodDeclaration
    const methodMatch = cleaned.match(METHOD_DECL_RE);
    if (
      methodMatch &&
      !['if', 'for', 'while', 'switch', 'catch', 'else'].includes(methodMatch[4].toLowerCase())
    ) {
      const span = extractMatchingBlock(lines, i);
      const lineCount = span.endLine - lineNum + 1;
      const cyclomaticComplexity = estimateCyclomaticComplexity(span.bodyText);
      const paramCount = countParams(methodMatch[5]);
      const isStatic = /\bstatic\b/i.test(cleaned);
      const isTest = /@isTest\b|\btestMethod\b/i.test(prevContext);
      const methodNode: ApexAstNode = {
        id: `${fileId}-ast-${++seq}`,
        type: 'MethodDeclaration',
        label: `${methodMatch[4]}(${paramCount} params)`,
        line: lineNum,
        endLine: span.endLine,
        properties: {
          name: methodMatch[4],
          visibility: (methodMatch[1] || 'private').toLowerCase(),
          returnType: methodMatch[3].trim(),
          paramCount,
          lineCount,
          cyclomaticComplexity,
          isStatic,
          isTest,
        },
        children: [],
      };
      currentParent().children.push(methodNode);
      if (openBraces > 0) {
        scopeStack.push({ node: methodNode, endDepth: braceDepth + openBraces });
      }
      braceDepth = Math.max(0, braceDepth + openBraces - closeBraces);
      continue;
    }

    // 4. ForStatement
    const forMatch = cleaned.match(FOR_STMT_RE);
    if (forMatch) {
      const span = extractMatchingBlock(lines, i);
      const header = forMatch[1].trim();
      const loopKind = header.includes(':') ? 'for-each' : 'for-index';
      const loopNode: ApexAstNode = {
        id: `${fileId}-ast-${++seq}`,
        type: 'ForStatement',
        label: `for (${header})`,
        line: lineNum,
        endLine: span.endLine,
        properties: {
          loopKind,
          header,
          nestingDepth: countLoopAncestors() + 1,
          insideLoop: isInsideLoop(),
        },
        children: [],
      };
      currentParent().children.push(loopNode);
      if (openBraces > 0) {
        scopeStack.push({ node: loopNode, endDepth: braceDepth + openBraces });
      }
    }

    // 5. WhileStatement
    const whileMatch = cleaned.match(WHILE_STMT_RE);
    if (whileMatch) {
      const span = extractMatchingBlock(lines, i);
      const whileNode: ApexAstNode = {
        id: `${fileId}-ast-${++seq}`,
        type: 'WhileStatement',
        label: `while (${whileMatch[1].trim()})`,
        line: lineNum,
        endLine: span.endLine,
        properties: {
          condition: whileMatch[1].trim(),
          nestingDepth: countLoopAncestors() + 1,
          insideLoop: isInsideLoop(),
        },
        children: [],
      };
      currentParent().children.push(whileNode);
      if (openBraces > 0) {
        scopeStack.push({ node: whileNode, endDepth: braceDepth + openBraces });
      }
    }

    // 6. IfStatement
    const ifMatch = cleaned.match(IF_STMT_RE);
    if (ifMatch) {
      const span = extractMatchingBlock(lines, i);
      const ifNode: ApexAstNode = {
        id: `${fileId}-ast-${++seq}`,
        type: 'IfStatement',
        label: `if (${ifMatch[1].trim()})`,
        line: lineNum,
        endLine: span.endLine,
        properties: {
          condition: ifMatch[1].trim(),
          nestingDepth: scopeStack.filter((s) => s.node.type === 'IfStatement').length + 1,
          insideLoop: isInsideLoop(),
        },
        children: [],
      };
      currentParent().children.push(ifNode);
      if (openBraces > 0) {
        scopeStack.push({ node: ifNode, endDepth: braceDepth + openBraces });
      }
    }

    // 7. CatchBlock
    const catchMatch = cleaned.match(CATCH_BLOCK_RE);
    if (catchMatch) {
      const span = extractMatchingBlock(lines, i);
      const innerOnly = span.bodyText
        .replace(/^[\s\S]*?\{/, '')
        .replace(/\}\s*$/, '')
        .trim();
      const catchNode: ApexAstNode = {
        id: `${fileId}-ast-${++seq}`,
        type: 'CatchBlock',
        label: `catch (${catchMatch[1]})`,
        line: lineNum,
        endLine: span.endLine,
        properties: {
          exceptionType: catchMatch[1],
          isEmptyBlock: innerOnly.length === 0,
          lineCount: span.endLine - lineNum + 1,
        },
        children: [],
      };
      currentParent().children.push(catchNode);
      if (openBraces > 0) {
        scopeStack.push({ node: catchNode, endDepth: braceDepth + openBraces });
      }
    }

    // 8. SoqlExpression (single-line and multi-line)
    const startsMultiSoql = pendingBracketLine !== null && /^\s*SELECT\b/i.test(cleaned);
    const startsSingleSoql = /\[\s*SELECT\b/i.test(cleaned);

    if (startsSingleSoql || startsMultiSoql) {
      inSoqlBracket = true;
      soqlStartLine = startsMultiSoql && pendingBracketLine ? pendingBracketLine : lineNum;
      soqlParts = [startsMultiSoql ? '[' + rawLine.trim() : rawLine.trim()];
      pendingBracketLine = null;
    } else if (inSoqlBracket) {
      soqlParts.push(rawLine.trim());
    }

    if (!inSoqlBracket && /\[\s*$/.test(cleaned)) {
      pendingBracketLine = lineNum;
    } else if (!startsMultiSoql) {
      pendingBracketLine = null;
    }

    if (inSoqlBracket && cleaned.includes(']')) {
      const combinedSoql = soqlParts.join(' ').replace(/\s+/g, ' ').trim();
      const innerSoqlMatch = combinedSoql.match(/\[\s*(SELECT[\s\S]*?)\]/i);
      const rawSoql = innerSoqlMatch ? innerSoqlMatch[1].trim() : combinedSoql;
      const fromMatch = rawSoql.match(/\bFROM\s+([A-Za-z0-9_]+)\b/i);
      const sobject = fromMatch ? fromMatch[1] : 'SObject';
      const soqlNode: ApexAstNode = {
        id: `${fileId}-ast-${++seq}`,
        type: 'SoqlExpression',
        label: `[SELECT ... FROM ${sobject}]`,
        line: soqlStartLine,
        endLine: lineNum,
        properties: {
          sobject,
          rawSoql,
          hasWhere: /\bWHERE\b/i.test(rawSoql),
          hasLimit: /\bLIMIT\s+\d+/i.test(rawSoql),
          hasSecurityMode: /\bWITH\s+(?:USER_MODE|SYSTEM_MODE|SECURITY_ENFORCED)\b/i.test(rawSoql),
          insideLoop: isInsideLoop(),
        },
        children: [],
      };
      currentParent().children.push(soqlNode);
      inSoqlBracket = false;
      soqlParts = [];
    }

    // 9. DmlStatement
    const dmlKeyword = cleaned.match(DML_STMT_RE);
    const dbDml = cleaned.match(DATABASE_DML_RE);
    if (dmlKeyword || dbDml) {
      const op = dbDml ? `Database.${dbDml[1].toLowerCase()}` : dmlKeyword![1].toLowerCase();
      const usesUserMode =
        /\bas\s+user\b/i.test(cleaned) || /\bAccessLevel\.USER_MODE\b/i.test(cleaned);
      currentParent().children.push({
        id: `${fileId}-ast-${++seq}`,
        type: 'DmlStatement',
        label: `DML ${op}`,
        line: lineNum,
        endLine: lineNum,
        properties: {
          operation: op,
          usesUserMode,
          insideLoop: isInsideLoop(),
        },
        children: [],
      });
    }

    // 10. MethodCallExpression (avoid re-recording Database.<dml>)
    METHOD_CALL_RE.lastIndex = 0;
    let callMatch: RegExpExecArray | null;
    while ((callMatch = METHOD_CALL_RE.exec(cleaned)) !== null) {
      const qualifier = callMatch[1];
      const methodName = callMatch[2];
      const argsRaw = callMatch[3];
      if (
        qualifier.toLowerCase() === 'database' &&
        /^(insert|update|upsert|delete|undelete|merge)$/i.test(methodName)
      ) {
        continue;
      }
      currentParent().children.push({
        id: `${fileId}-ast-${++seq}`,
        type: 'MethodCallExpression',
        label: `${qualifier}.${methodName}()`,
        line: lineNum,
        endLine: lineNum,
        properties: {
          qualifier,
          methodName,
          fullCall: `${qualifier}.${methodName}`,
          argCount: countParams(argsRaw),
          insideLoop: isInsideLoop(),
        },
        children: [],
      });
    }

    // Update brace depth and pop closed scopes
    braceDepth = Math.max(0, braceDepth + openBraces - closeBraces);
    while (
      scopeStack.length > 1 &&
      braceDepth < scopeStack[scopeStack.length - 1].endDepth
    ) {
      scopeStack.pop();
    }
  }

  return root;
}

export function walkApexAst(
  node: ApexAstNode,
  visitor: (node: ApexAstNode, ancestors: ApexAstNode[]) => void,
  ancestors: ApexAstNode[] = []
): void {
  visitor(node, ancestors);
  if (node.children.length === 0) return;
  const nextAncestors = [...ancestors, node];
  for (const child of node.children) {
    walkApexAst(child, visitor, nextAncestors);
  }
}

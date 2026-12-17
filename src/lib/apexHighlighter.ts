export type ApexTokenType =
  | 'keyword'
  | 'type'
  | 'annotation'
  | 'soql'
  | 'string'
  | 'comment'
  | 'number'
  | 'plain';

export interface ApexToken {
  text: string;
  type: ApexTokenType;
}

const APEX_KEYWORDS = new Set([
  'public', 'private', 'protected', 'global', 'static', 'final', 'abstract',
  'virtual', 'override', 'class', 'interface', 'trigger', 'on', 'extends',
  'implements', 'with', 'without', 'inherited', 'sharing', 'if', 'else',
  'for', 'while', 'do', 'switch', 'when', 'return', 'try', 'catch', 'finally',
  'throw', 'new', 'null', 'true', 'false', 'insert', 'update', 'upsert',
  'delete', 'undelete', 'merge', 'before', 'after', 'void', 'break', 'continue'
]);

const APEX_TYPES = new Set([
  'List', 'Set', 'Map', 'String', 'Integer', 'Decimal', 'Double', 'Long',
  'Boolean', 'Date', 'Datetime', 'Id', 'SObject', 'Account', 'Opportunity',
  'Contact', 'Lead', 'Case', 'Task', 'Trigger', 'Test', 'Assert', 'System',
  'Database', 'Exception', 'Schema', 'UserInfo', 'Limits'
]);

const SOQL_KEYWORDS = new Set([
  'SELECT', 'FROM', 'WHERE', 'LIMIT', 'ORDER', 'BY', 'ASC', 'DESC',
  'GROUP', 'HAVING', 'IN', 'NOT', 'AND', 'OR', 'LIKE', 'WITH',
  'USER_MODE', 'SYSTEM_MODE', 'SECURITY_ENFORCED', 'NULLS', 'FIRST', 'LAST'
]);

const APEX_TOKEN_PATTERN =
  /(\/\/.*$|\/\*[\s\S]*?\*\/|'(?:\\.|[^'\\])*'|@[A-Za-z_][A-Za-z0-9_]*|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b|[^\w'@/\s]+|\s+)/g;

const MAX_TOKEN_LINE_CACHE = 2500;
const LINE_TOKEN_CACHE = new Map<string, ApexToken[]>();

export function tokenizeApexLine(line: string): ApexToken[] {
  const cached = LINE_TOKEN_CACHE.get(line);
  if (cached) {
    return cached;
  }

  const tokens: ApexToken[] = [];
  APEX_TOKEN_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = APEX_TOKEN_PATTERN.exec(line)) !== null) {
    const text = match[0];
    const ch0 = text.charCodeAt(0);
    if (ch0 === 47 /* '/' */ && (text.charCodeAt(1) === 47 || text.charCodeAt(1) === 42)) {
      tokens.push({ text, type: 'comment' });
    } else if (ch0 === 39 /* "'" */) {
      tokens.push({ text, type: 'string' });
    } else if (ch0 === 64 /* '@' */) {
      tokens.push({ text, type: 'annotation' });
    } else if (ch0 >= 48 && ch0 <= 57 /* '0'-'9' */) {
      tokens.push({ text, type: 'number' });
    } else {
      const upper = text.toUpperCase();
      if (SOQL_KEYWORDS.has(upper) && text === upper) {
        tokens.push({ text, type: 'soql' });
      } else if (APEX_KEYWORDS.has(text.toLowerCase())) {
        tokens.push({ text, type: 'keyword' });
      } else if (APEX_TYPES.has(text)) {
        tokens.push({ text, type: 'type' });
      } else {
        tokens.push({ text, type: 'plain' });
      }
    }
  }

  if (line.length <= 512) {
    if (LINE_TOKEN_CACHE.size >= MAX_TOKEN_LINE_CACHE) {
      const firstKey = LINE_TOKEN_CACHE.keys().next().value;
      if (firstKey !== undefined) {
        LINE_TOKEN_CACHE.delete(firstKey);
      }
    }
    LINE_TOKEN_CACHE.set(line, tokens);
  }

  return tokens;
}

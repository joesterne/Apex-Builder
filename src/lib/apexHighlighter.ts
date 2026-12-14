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

export function tokenizeApexLine(line: string): ApexToken[] {
  const tokens: ApexToken[] = [];
  const pattern = /(\/\/.*$|\/\*[\s\S]*?\*\/|'(?:\\.|[^'\\])*'|@[A-Za-z_][A-Za-z0-9_]*|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b|[^\w'@/\s]+|\s+)/g;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(line)) !== null) {
    const text = match[0];
    if (text.startsWith('//') || text.startsWith('/*')) {
      tokens.push({ text, type: 'comment' });
    } else if (text.startsWith("'")) {
      tokens.push({ text, type: 'string' });
    } else if (text.startsWith('@')) {
      tokens.push({ text, type: 'annotation' });
    } else if (/^\d/.test(text)) {
      tokens.push({ text, type: 'number' });
    } else if (SOQL_KEYWORDS.has(text.toUpperCase()) && text === text.toUpperCase()) {
      tokens.push({ text, type: 'soql' });
    } else if (APEX_KEYWORDS.has(text.toLowerCase())) {
      tokens.push({ text, type: 'keyword' });
    } else if (APEX_TYPES.has(text)) {
      tokens.push({ text, type: 'type' });
    } else {
      tokens.push({ text, type: 'plain' });
    }
  }

  return tokens;
}

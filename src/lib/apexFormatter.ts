import type { ApexFile } from './apexTypes';

export function formatApexCode(code: string): string {
  const lines = code.split(/\r?\n/);
  const formatted: string[] = [];
  let indentLevel = 0;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (formatted.length > 0 && formatted[formatted.length - 1] !== '') {
        formatted.push('');
      }
      continue;
    }

    const startsWithClosing = trimmed.startsWith('}') || trimmed.startsWith(']');
    const currentIndent = Math.max(0, startsWithClosing ? indentLevel - 1 : indentLevel);
    formatted.push('    '.repeat(currentIndent) + trimmed);

    const opens = (trimmed.match(/[\{\[]/g) || []).length;
    const closes = (trimmed.match(/[\}\]]/g) || []).length;
    indentLevel = Math.max(0, indentLevel + opens - closes);
  }

  while (formatted.length > 0 && formatted[formatted.length - 1] === '') {
    formatted.pop();
  }

  return formatted.join('\n');
}

export function generateMetadataXml(file: ApexFile): string {
  const rootTag = file.kind === 'trigger' ? 'ApexTrigger' : 'ApexClass';
  return `<?xml version="1.0" encoding="UTF-8"?>
<${rootTag} xmlns="http://soap.sforce.com/2006/04/metadata">
    <apiVersion>${file.apiVersion}</apiVersion>
    <status>Active</status>
</${rootTag}>`;
}

export function getSfdxPath(file: ApexFile): string {
  const folder = file.kind === 'trigger' ? 'triggers' : 'classes';
  return `force-app/main/default/${folder}/${file.name}`;
}

export function buildSfdxCommands(file: ApexFile): { deploy: string; test: string; retrieve: string } {
  const sfdxPath = getSfdxPath(file);
  const className = file.name.replace(/\.(cls|trigger)$/i, '');
  const testName = file.kind === 'test' ? className : `${className}Test`;
  return {
    deploy: `sf project deploy start --source-dir "${sfdxPath}"`,
    test: `sf apex run test --tests "${testName}" --result-format human --code-coverage --wait 10`,
    retrieve: `sf project retrieve start --source-dir "${sfdxPath}"`
  };
}

export function validateApexIdentifier(rawName: string): { valid: boolean; error?: string } {
  const clean = rawName.replace(/\.(cls|trigger)$/i, '').trim();
  if (!clean) {
    return { valid: false, error: 'File name is required.' };
  }
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(clean)) {
    return {
      valid: false,
      error: 'Apex names must start with a letter and contain only letters, numbers, and underscores.'
    };
  }
  if (clean.length > 40) {
    return { valid: false, error: 'Apex identifier cannot exceed 40 characters.' };
  }
  return { valid: true };
}

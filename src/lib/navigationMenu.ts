export type AppSection =
  | 'workbench'
  | 'tests'
  | 'soql'
  | 'sosl'
  | 'bulkify'
  | 'rules'
  | 'triggers'
  | 'docs'
  | 'vscode';

export interface NavSectionItem {
  id: AppSection;
  label: string;
  description: string;
  primaryDesktop: boolean;
}

export const ALL_NAV_SECTIONS: NavSectionItem[] = [
  {
    id: 'workbench',
    label: 'Workbench',
    description: 'Apex editor, diagnostics, SFDX sync & AI architect',
    primaryDesktop: true,
  },
  {
    id: 'tests',
    label: 'Test Suite',
    description: 'Execute @isTest suites & inspect code coverage',
    primaryDesktop: true,
  },
  {
    id: 'soql',
    label: 'SOQL Analyzer',
    description: 'Selectivity audit & custom index DDL advisor',
    primaryDesktop: true,
  },
  {
    id: 'sosl',
    label: 'SOSL Analyzer',
    description: 'Cartesian fan-out, search cost & injection audit',
    primaryDesktop: false,
  },
  {
    id: 'bulkify',
    label: 'Bulkify Check',
    description: 'Governor limit loop & DML chunking planner',
    primaryDesktop: false,
  },
  {
    id: 'triggers',
    label: 'Trigger Order',
    description: 'Execution order & recursion cycle diagram',
    primaryDesktop: false,
  },
  {
    id: 'rules',
    label: 'Custom Rules',
    description: 'Custom AST policy builder & JSON rule packs',
    primaryDesktop: false,
  },
  {
    id: 'docs',
    label: 'Docs Search',
    description: 'Apex developer & governor limit reference',
    primaryDesktop: true,
  },
  {
    id: 'vscode',
    label: 'VS Code Setup',
    description: 'SFDX project integration & extension bridge',
    primaryDesktop: true,
  },
];

export function getPrimaryDesktopNavSections(): NavSectionItem[] {
  return ALL_NAV_SECTIONS.filter((item) => item.primaryDesktop);
}

export function getSectionBadgeText(
  sectionId: AppSection,
  counts: {
    problemCount?: number;
    bulkifyCount?: number;
    enabledRuleCount?: number;
  }
): string | null {
  if (sectionId === 'workbench' && typeof counts.problemCount === 'number' && counts.problemCount > 0) {
    return String(counts.problemCount);
  }
  if (sectionId === 'bulkify' && typeof counts.bulkifyCount === 'number' && counts.bulkifyCount > 0) {
    return String(counts.bulkifyCount);
  }
  if (sectionId === 'rules' && typeof counts.enabledRuleCount === 'number') {
    return String(counts.enabledRuleCount);
  }
  return null;
}

import { Loader2, Play } from 'lucide-react';

export type AppSection = 'workbench' | 'tests' | 'soql' | 'bulkify' | 'rules' | 'triggers' | 'docs' | 'vscode';

interface TopBarProps {
  activeSection: AppSection;
  onNavigate: (section: AppSection) => void;
  onRunAllTests: () => void;
  isRunningTests: boolean;
}

const NAV_ITEMS: Array<{ id: AppSection; label: string }> = [
  { id: 'workbench', label: 'Workbench' },
  { id: 'tests', label: 'Test Suite' },
  { id: 'soql', label: 'SOQL Analyzer' },
  { id: 'docs', label: 'Docs Search' },
  { id: 'vscode', label: 'VS Code Setup' },
];

export function TopBar({
  activeSection,
  onNavigate,
  onRunAllTests,
  isRunningTests,
}: TopBarProps) {
  return (
    <header className="flex items-center justify-between gap-8 px-6 py-3 bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 shrink-0">
      {/* Zone 1: Single-element brand wordmark */}
      <a
        href="#workbench"
        onClick={(e) => {
          e.preventDefault();
          onNavigate('workbench');
        }}
        className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 rounded"
      >
        ApexForge
      </a>

      {/* Zone 2: Clean single-line navigation links */}
      <nav aria-label="Primary" className="hidden md:flex items-center gap-6">
        {NAV_ITEMS.map((item) => {
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`py-1.5 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 rounded-t ${
                isActive
                  ? 'border-sky-600 text-slate-900 dark:text-slate-100'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Single primary action button */}
      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={onRunAllTests}
          disabled={isRunningTests}
          className="inline-flex items-center justify-center gap-2 min-w-[124px] px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-70 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-950"
        >
          {isRunningTests ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>{isRunningTests ? 'Running...' : 'Run All Tests'}</span>
        </button>
      </div>
    </header>
  );
}

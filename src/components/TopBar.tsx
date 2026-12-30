import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BookOpen,
  Cloud,
  Code2,
  Database,
  FileSpreadsheet,
  FlaskConical,
  GitBranch,
  Layers,
  Loader2,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  RotateCcw,
  SearchCode,
  SlidersHorizontal,
  Sun,
  Terminal,
  X,
} from 'lucide-react';
import {
  ALL_NAV_SECTIONS,
  getPrimaryDesktopNavSections,
  getSectionBadgeText,
  type AppSection,
} from '../lib/navigationMenu';
import { PWAInstallButton } from './PWAInstallControls';

export type { AppSection };

interface TopBarProps {
  activeSection: AppSection;
  onNavigate: (section: AppSection) => void;
  onRunAllTests: () => void;
  isRunningTests: boolean;
  problemCount?: number;
  bulkifyCount?: number;
  enabledRuleCount?: number;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  compactVsCodeMode: boolean;
  onToggleCompactMode: () => void;
  onOpenCsvReport: () => void;
  onOpenSfSetup: () => void;
  onResetWorkspace: () => void;
  sfConnected?: boolean;
  sfConfigured?: boolean;
}

const SECTION_ICONS: Record<AppSection, typeof Code2> = {
  workbench: Code2,
  tests: FlaskConical,
  soql: Database,
  sosl: SearchCode,
  bulkify: Layers,
  triggers: GitBranch,
  rules: SlidersHorizontal,
  docs: BookOpen,
  vscode: Terminal,
};

const PRIMARY_NAV_ITEMS = getPrimaryDesktopNavSections();

export function TopBar({
  activeSection,
  onNavigate,
  onRunAllTests,
  isRunningTests,
  problemCount = 0,
  bulkifyCount = 0,
  enabledRuleCount = 0,
  theme,
  onToggleTheme,
  compactVsCodeMode,
  onToggleCompactMode,
  onOpenCsvReport,
  onOpenSfSetup,
  onResetWorkspace,
  sfConnected = false,
  sfConfigured = false,
}: TopBarProps) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const toggleBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!isMenuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMenuOpen(false);
        toggleBtnRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMenuOpen]);

  const handleSelectSection = (section: AppSection) => {
    onNavigate(section);
    setIsMenuOpen(false);
  };

  const handleAction = (fn: () => void) => {
    fn();
    setIsMenuOpen(false);
  };

  return (
    <div className="relative shrink-0 z-40">
      <header className="flex items-center justify-between gap-4 sm:gap-8 px-4 sm:px-6 py-3 bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
        {/* Zone 1: Togglable Hamburger Button + Brand Wordmark */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            ref={toggleBtnRef}
            type="button"
            onClick={() => setIsMenuOpen((prev) => !prev)}
            aria-label="Toggle navigation menu"
            aria-expanded={isMenuOpen}
            aria-controls="apexforge-nav-menu"
            title="Toggle navigation menu"
            className={`inline-flex items-center justify-center p-2 rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 ${
              isMenuOpen
                ? 'bg-sky-50 dark:bg-sky-950/60 border-sky-500/60 text-sky-700 dark:text-sky-300'
                : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {isMenuOpen ? (
              <X className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Menu className="w-4 h-4" aria-hidden="true" />
            )}
          </button>

          <a
            href="#workbench"
            onClick={(e) => {
              e.preventDefault();
              handleSelectSection('workbench');
            }}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 rounded"
          >
            ApexForge
          </a>
        </div>

        {/* Zone 2: Clean single-line desktop navigation links */}
        <nav aria-label="Primary" className="hidden md:flex items-center gap-6">
          {PRIMARY_NAV_ITEMS.map((item) => {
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

        {/* Zone 3: Primary action button */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onRunAllTests}
            disabled={isRunningTests}
            className="inline-flex items-center justify-center gap-2 min-w-[116px] sm:min-w-[124px] px-3 sm:px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-70 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-950"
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

      <AnimatePresence>
        {isMenuOpen && (
          <>
            {/* Backdrop click-away overlay */}
            <motion.div
              key="nav-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              onClick={() => setIsMenuOpen(false)}
              aria-hidden="true"
              className="fixed inset-0 top-[57px] z-30 bg-slate-950/35 dark:bg-slate-950/60 backdrop-blur-[1px]"
            />

            {/* Togglable Hamburger Navigation Panel */}
            <motion.nav
              key="nav-panel"
              id="apexforge-nav-menu"
              aria-label="Workspace menu"
              initial={{ opacity: 0, y: -8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.98 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              className="absolute left-3 right-3 sm:left-6 sm:right-auto sm:w-[440px] top-full mt-2 z-40 max-h-[calc(100vh-5rem)] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl p-3 space-y-3"
            >
              <div>
                <div className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Workbench Views
                </div>
                <div className="grid grid-cols-1 gap-1">
                  {ALL_NAV_SECTIONS.map((item) => {
                    const Icon = SECTION_ICONS[item.id];
                    const isActive = activeSection === item.id;
                    const badgeText = getSectionBadgeText(item.id, {
                      problemCount,
                      bulkifyCount,
                      enabledRuleCount,
                    });

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelectSection(item.id)}
                        aria-current={isActive ? 'page' : undefined}
                        className={`w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-lg text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 ${
                          isActive
                            ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-900 dark:text-sky-100 border border-sky-200 dark:border-sky-800/80'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 border border-transparent'
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <Icon
                            className={`w-4 h-4 mt-0.5 shrink-0 ${
                              isActive
                                ? 'text-sky-600 dark:text-sky-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                            aria-hidden="true"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold truncate">{item.label}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {item.description}
                            </div>
                          </div>
                        </div>
                        {badgeText !== null && (
                          <span
                            className={`px-1.5 py-0.5 text-[11px] font-mono font-semibold tabular-nums rounded shrink-0 ${
                              isActive
                                ? 'bg-sky-600 text-white'
                                : 'bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {badgeText}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Org & Workspace Actions
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleAction(onOpenSfSetup)}
                    className="flex items-center justify-between gap-2 px-2.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-950/70 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg transition-colors text-left"
                  >
                    <span className="flex items-center gap-2 min-w-0 truncate">
                      <Cloud className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
                      <span className="truncate">Salesforce Org</span>
                    </span>
                    <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
                      {sfConnected ? 'Live' : sfConfigured ? 'Ready' : 'Setup'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleAction(onOpenCsvReport)}
                    className="flex items-center gap-2 px-2.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-950/70 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg transition-colors text-left"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
                    <span className="truncate">CSV Metrics Report</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleAction(onToggleCompactMode)}
                    className="flex items-center justify-between gap-2 px-2.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-950/70 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg transition-colors text-left"
                  >
                    <span className="flex items-center gap-2 min-w-0 truncate">
                      {compactVsCodeMode ? (
                        <PanelLeftOpen className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
                      ) : (
                        <PanelLeftClose className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
                      )}
                      <span className="truncate">VS Code Compact</span>
                    </span>
                    <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
                      {compactVsCodeMode ? 'On' : 'Off'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleAction(onToggleTheme)}
                    className="flex items-center justify-between gap-2 px-2.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-950/70 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg transition-colors text-left"
                  >
                    <span className="flex items-center gap-2 min-w-0 truncate">
                      {theme === 'dark' ? (
                        <Sun className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-hidden="true" />
                      ) : (
                        <Moon className="w-3.5 h-3.5 text-slate-600 shrink-0" aria-hidden="true" />
                      )}
                      <span className="truncate">Theme</span>
                    </span>
                    <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
                      {theme === 'dark' ? 'Dark' : 'Light'}
                    </span>
                  </button>

                  <PWAInstallButton
                    variant="menu"
                    onOpenLocalSetup={() => handleSelectSection('vscode')}
                    onAfterTrigger={() => setIsMenuOpen(false)}
                  />
                </div>

                <button
                  type="button"
                  onClick={() => handleAction(onResetWorkspace)}
                  className="mt-1.5 w-full flex items-center justify-center gap-2 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Reset Workspace to Seed Files</span>
                </button>
              </div>
            </motion.nav>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}

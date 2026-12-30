import { useMemo, useState } from 'react';
import { Check, Copy, Download, Laptop, Monitor, PanelRight, Terminal } from 'lucide-react';
import { generateMetadataXml, getSfdxPath } from '../lib/apexFormatter';
import type { ApexFile } from '../lib/apexTypes';
import {
  buildLocalCliCommands,
  buildLocalInstallScript,
  DEFAULT_LOCAL_PORT,
  sanitizeLocalPort,
} from '../lib/localInstallGuide';
import { PWAInstallButton } from './PWAInstallControls';

interface VsCodeSetupViewProps {
  files: ApexFile[];
  compactVsCodeMode: boolean;
  onToggleCompactMode: () => void;
  onReturnToWorkbench: () => void;
}

export function VsCodeSetupView({
  files,
  compactVsCodeMode,
  onToggleCompactMode,
  onReturnToWorkbench,
}: VsCodeSetupViewProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [portInput, setPortInput] = useState<string>(String(DEFAULT_LOCAL_PORT));

  const effectivePort = useMemo(
    () => sanitizeLocalPort(Number(portInput)),
    [portInput]
  );

  const cliCommands = useMemo(
    () => buildLocalCliCommands(effectivePort),
    [effectivePort]
  );

  const webviewSnippet = `{
  "version": "2.0.0",
  "tasks": [
    {
      "label": "ApexForge: Open Workbench Panel",
      "type": "shell",
      "command": "echo 'Open Simple Browser: ${typeof window !== 'undefined' ? window.location.origin : `http://127.0.0.1:${effectivePort}`}?embed=vscode'",
      "problemMatcher": []
    }
  ]
}`;

  const extensionSnippet = `// Inside your VS Code extension's activate(context) handler:
const panel = vscode.window.createWebviewPanel(
  'apexForgeWorkbench',
  'ApexForge Workbench',
  vscode.ViewColumn.Beside,
  { enableScripts: true, retainContextWhenHidden: true }
);
panel.webview.html = \`<iframe src="${typeof window !== 'undefined' ? window.location.origin : `http://127.0.0.1:${effectivePort}`}?embed=vscode" style="width:100%;height:100vh;border:none;"></iframe>\`;`;

  const copySnippet = (id: string, content: string) => {
    navigator.clipboard?.writeText(content);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const downloadSfdxManifest = () => {
    const bundle = files.map((file) => ({
      path: getSfdxPath(file),
      metaPath: `${getSfdxPath(file)}-meta.xml`,
      source: file.code,
      metaXml: generateMetadataXml(file),
    }));
    const blob = new Blob([JSON.stringify({ sfdxVersion: '62.0', files: bundle }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'apexforge-sfdx-bundle.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadLocalInstallScript = () => {
    const script = buildLocalInstallScript(effectivePort);
    const blob = new Blob([script], { type: 'text/x-shellscript' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'install-apexforge.sh';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="flex-1 overflow-y-auto p-6 bg-slate-50 dark:bg-slate-950">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
              Local Machine &amp; VS Code Setup
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Install ApexForge directly on your workstation as a standalone offline desktop app or
              self-hosted Node.js CLI, or dock it inside VS Code with SFDX export.
            </p>
          </div>

          <button
            type="button"
            onClick={downloadSfdxManifest}
            className="self-start inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export SFDX Bundle ({files.length} files)</span>
          </button>
        </div>

        {/* Install Locally on Your Machine */}
        <section aria-labelledby="local-install-heading" className="space-y-3">
          <h2
            id="local-install-heading"
            className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400"
          >
            Install Locally on Your Machine
          </h2>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Option 1: Standalone Desktop / Offline PWA */}
            <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Laptop className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Desktop &amp; Offline Browser App (PWA)
                    </h3>
                  </div>
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Install ApexForge directly to your OS without running a terminal. A local service
                  worker caches the editor, analyzers, and test engine for offline coding, while your
                  Apex files and rules stay saved locally in browser storage.
                </p>

                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 pt-1 text-xs border-t border-slate-100 dark:border-slate-800/80">
                  <div>
                    <dt className="text-[11px] text-slate-500 dark:text-slate-400">Desktop OS</dt>
                    <dd className="font-medium text-slate-800 dark:text-slate-200">
                      macOS Dock · Windows · Linux
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-500 dark:text-slate-400">Mobile / Tablet</dt>
                    <dd className="font-medium text-slate-800 dark:text-slate-200">
                      iOS Safari · Android Chrome
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-500 dark:text-slate-400">Display Mode</dt>
                    <dd className="font-medium text-slate-800 dark:text-slate-200">
                      Standalone window
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-slate-500 dark:text-slate-400">Offline Support</dt>
                    <dd className="font-medium text-slate-800 dark:text-slate-200">
                      Workbox local precache
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800/80">
                <PWAInstallButton
                  variant="primary"
                  onOpenLocalSetup={onReturnToWorkbench}
                />
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  Manifest + SW active
                </span>
              </div>
            </div>

            {/* Option 2: Self-Hosted Node.js CLI */}
            <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Terminal className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Local Node.js CLI &amp; Server
                    </h3>
                  </div>

                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="local-cli-port"
                      className="text-[11px] font-medium text-slate-600 dark:text-slate-400"
                    >
                      Local Port
                    </label>
                    <input
                      id="local-cli-port"
                      type="number"
                      min={1024}
                      max={65535}
                      value={portInput}
                      onChange={(e) => setPortInput(e.target.value)}
                      className="w-20 px-2 py-1 text-xs font-mono tabular-nums bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
                    />
                  </div>
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Clone or extract the repository on macOS, Linux, or Windows (Node 22+), link the
                  global <code className="font-mono text-slate-900 dark:text-slate-100">apexforge</code>{' '}
                  command, and launch bound safely to <code className="font-mono">127.0.0.1:{effectivePort}</code>.
                </p>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Install, build &amp; link global CLI
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        copySnippet(
                          'cli',
                          `${cliCommands.installAndBuild}\n${cliCommands.globalCliLaunch}`
                        )
                      }
                      className="inline-flex items-center gap-1 text-xs text-sky-600 dark:text-sky-400 hover:underline"
                    >
                      {copiedId === 'cli' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedId === 'cli' ? 'Copied' : 'Copy commands'}</span>
                    </button>
                  </div>
                  <pre
                    data-testid="local-cli-commands"
                    className="p-3 text-[11px] font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 overflow-x-auto leading-relaxed"
                  >{`${cliCommands.installAndBuild}
${cliCommands.globalCliLaunch}

# Or start directly without linking:
${cliCommands.directServerLaunch}`}</pre>
                </div>
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800/80">
                <button
                  type="button"
                  onClick={downloadLocalInstallScript}
                  data-testid="download-install-script-btn"
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Download install-apexforge.sh</span>
                </button>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  127.0.0.1:{effectivePort}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Layout Density Toggle */}
        <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              VS Code Split-Pane Density Mode
            </h2>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              Collapses wide sidebars into compact drawers so the editor and AI assistant fit cleanly
              inside a 500px–700px VS Code beside-editor Webview pane.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleCompactMode}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
            >
              {compactVsCodeMode ? (
                <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <PanelRight className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{compactVsCodeMode ? 'Switch to Full Standalone' : 'Enable Compact VS Code Pane'}</span>
            </button>
            <button
              type="button"
              onClick={onReturnToWorkbench}
              className="px-3.5 py-2 text-xs font-semibold text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 hover:bg-sky-50 dark:hover:bg-sky-950/60 rounded-lg"
            >
              Open Workbench
            </button>
          </div>
        </div>

        {/* Integration Snippets */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                1. VS Code Simple Browser / tasks.json
              </h2>
              <button
                type="button"
                onClick={() => copySnippet('tasks', webviewSnippet)}
                className="inline-flex items-center gap-1 text-xs text-sky-600 dark:text-sky-400 hover:underline"
              >
                {copiedId === 'tasks' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === 'tasks' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              In VS Code, run <code className="font-mono">Simple Browser: Show</code> from the
              Command Palette and paste your ApexForge URL with <code className="font-mono">?embed=vscode</code>.
            </p>
            <pre className="p-3 text-[11px] font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 overflow-x-auto">
              {webviewSnippet}
            </pre>
          </div>

          <div className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                2. VS Code Extension Webview Host
              </h2>
              <button
                type="button"
                onClick={() => copySnippet('ext', extensionSnippet)}
                className="inline-flex items-center gap-1 text-xs text-sky-600 dark:text-sky-400 hover:underline"
              >
                {copiedId === 'ext' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === 'ext' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Embed ApexForge beside your active <code className="font-mono">.cls</code> editor inside
              Salesforce Extensions for VS Code.
            </p>
            <pre className="p-3 text-[11px] font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 overflow-x-auto">
              {extensionSnippet}
            </pre>
          </div>
        </div>
      </div>
    </main>
  );
}

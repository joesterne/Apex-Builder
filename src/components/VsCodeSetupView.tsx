import { useState } from 'react';
import { Check, Copy, Download, Monitor, PanelRight } from 'lucide-react';
import { generateMetadataXml, getSfdxPath } from '../lib/apexFormatter';
import type { ApexFile } from '../lib/apexTypes';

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

  const webviewSnippet = `{
  "version": "2.0.0",
  "tasks": [
    {
      "label": "ApexForge: Open Workbench Panel",
      "type": "shell",
      "command": "echo 'Open Simple Browser: ${typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000'}?embed=vscode'",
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
panel.webview.html = \`<iframe src="${typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000'}?embed=vscode" style="width:100%;height:100vh;border:none;"></iframe>\`;`;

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

  return (
    <main className="flex-1 overflow-y-auto p-6 bg-slate-50 dark:bg-slate-950">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
              VS Code & Standalone Workflow
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Run ApexForge as a standalone browser IDE or dock it inside VS Code via Simple Browser
              or an Extension Webview with SFDX metadata export.
            </p>
          </div>

          <button
            type="button"
            onClick={downloadSfdxManifest}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export SFDX Bundle ({files.length} files)</span>
          </button>
        </div>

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

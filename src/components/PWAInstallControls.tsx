import { useEffect, useState } from 'react';
import { Download, Laptop, Share, Terminal, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../lib/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'toolbar' | 'menu' | 'primary';
  onOpenLocalSetup?: () => void;
  onAfterTrigger?: () => void;
}

export function PWAInstallButton({
  variant = 'toolbar',
  onOpenLocalSetup,
  onAfterTrigger,
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  useEffect(() => {
    if (!showGuideModal) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowGuideModal(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [showGuideModal]);

  // Hide install button when already running in standalone desktop/mobile mode
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      onAfterTrigger?.();
      return;
    }
    setShowGuideModal(true);
  };

  const buttonLabel = isInstallable
    ? 'Install App'
    : variant === 'primary'
      ? 'Install Desktop / Offline App'
      : 'Install App';

  return (
    <>
      {variant === 'menu' ? (
        <button
          type="button"
          onClick={handleClick}
          data-testid="pwa-install-menu-btn"
          className="flex items-center justify-between gap-2 px-2.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-950/70 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg transition-colors text-left"
        >
          <span className="flex items-center gap-2 min-w-0 truncate">
            <Download className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
            <span className="truncate">{buttonLabel}</span>
          </span>
          <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
            {isInstallable ? 'Ready' : 'Local'}
          </span>
        </button>
      ) : variant === 'primary' ? (
        <button
          type="button"
          onClick={handleClick}
          data-testid="pwa-install-primary-btn"
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{buttonLabel}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          data-testid="pwa-install-toolbar-btn"
          aria-label="Install ApexForge locally on this machine"
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-sky-700 dark:text-sky-300 bg-sky-50/80 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-950/70 border border-sky-200 dark:border-sky-800/80 rounded transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{buttonLabel}</span>
        </button>
      )}

      {showGuideModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 dark:bg-slate-950/70"
          role="presentation"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="install-apexforge-title"
            data-testid="pwa-install-dialog"
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Laptop className="w-4 h-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                <h2
                  id="install-apexforge-title"
                  className="text-sm font-semibold text-slate-900 dark:text-slate-100"
                >
                  Install ApexForge Locally
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                aria-label="Close install instructions"
                className="p-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              {isIOS ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                    <Share className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                    <span>Install on iPhone or iPad (Safari)</span>
                  </div>
                  <ol className="list-decimal pl-4 space-y-1">
                    <li>Tap the <strong>Share</strong> button in Safari&apos;s toolbar.</li>
                    <li>Scroll down and choose <strong>Add to Home Screen</strong>.</li>
                    <li>Tap <strong>Add</strong> to launch ApexForge offline as a standalone app.</li>
                  </ol>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    1. Desktop &amp; Browser App (Offline PWA)
                  </div>
                  <p className="text-slate-600 dark:text-slate-400">
                    Open ApexForge in Chrome, Edge, or Brave in a dedicated browser tab and select{' '}
                    <strong>Install ApexForge</strong> from the address bar icon or browser menu (
                    <em>Install page as app</em>) to pin it to your macOS Dock, Windows Start Menu, or Linux desktop.
                  </p>
                </div>
              )}

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  2. Local Machine Node.js CLI
                </div>
                <p className="text-slate-600 dark:text-slate-400">
                  Run ApexForge as a self-hosted local server and CLI command (<code className="font-mono text-slate-900 dark:text-slate-100">apexforge --open</code>) on your workstation:
                </p>
                <pre className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg font-mono text-[11px] text-slate-800 dark:text-slate-200 overflow-x-auto">
{`npm install && npm run build
npm link
apexforge --open`}
                </pre>
              </div>
            </div>

            <div className="px-5 py-3 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
              {onOpenLocalSetup && (
                <button
                  type="button"
                  onClick={() => {
                    setShowGuideModal(false);
                    onAfterTrigger?.();
                    onOpenLocalSetup();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md transition-colors"
                >
                  <Terminal className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Full Local Setup</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="offline-indicator"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-medium text-white shadow-lg border border-amber-500"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>Offline Mode — Cached local workbench active</span>
    </div>
  );
}

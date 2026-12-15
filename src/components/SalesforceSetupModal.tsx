import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  validateOAuthConfigInput,
  type SalesforceConnectionStatus,
  type SalesforceEnvironment,
} from '../lib/salesforceOAuth';

interface SalesforceSetupModalProps {
  isOpen: boolean;
  liveStatus: SalesforceConnectionStatus | null;
  selectedEnv: SalesforceEnvironment;
  customDomain: string;
  authLoading: boolean;
  authError: string | null;
  onChangeEnv: (env: SalesforceEnvironment) => void;
  onChangeCustomDomain: (value: string) => void;
  onSaveCredentials: (clientId: string, clientSecret: string) => Promise<boolean>;
  onClearCredentials: () => Promise<void>;
  onConnectLive: () => void;
  onDisconnectLive: () => void;
  onClose: () => void;
}

export function SalesforceSetupModal({
  isOpen,
  liveStatus,
  selectedEnv,
  customDomain,
  authLoading,
  authError,
  onChangeEnv,
  onChangeCustomDomain,
  onSaveCredentials,
  onClearCredentials,
  onConnectLive,
  onDisconnectLive,
  onClose,
}: SalesforceSetupModalProps) {
  const [clientIdInput, setClientIdInput] = useState('');
  const [clientSecretInput, setClientSecretInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [copiedCallback, setCopiedCallback] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setFormError(null);
    setSaveMessage(null);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const callbackUrl =
    liveStatus?.callbackUrls?.current ||
    (typeof window !== 'undefined' ? `${window.location.origin}/auth/callback` : '/auth/callback');

  const copyCallback = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(callbackUrl);
      }
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = callbackUrl;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      } catch {
        // Ignore
      }
    }
    setCopiedCallback(true);
    window.setTimeout(() => setCopiedCallback(false), 1500);
  };

  const handleSave = async (andConnect: boolean) => {
    setFormError(null);
    setSaveMessage(null);

    const hasTypedCreds = clientIdInput.trim().length > 0 || clientSecretInput.trim().length > 0;
    if (andConnect && !hasTypedCreds && liveStatus?.configured) {
      if (selectedEnv === 'custom') {
        const domainErr = validateOAuthConfigInput({
          clientId: 'placeholder_valid_key',
          clientSecret: 'placeholder_valid_secret',
          env: 'custom',
          customDomain,
        });
        if (domainErr) {
          setFormError(domainErr);
          return;
        }
      }
      onConnectLive();
      return;
    }

    const validationErr = validateOAuthConfigInput({
      clientId: clientIdInput,
      clientSecret: clientSecretInput,
      env: selectedEnv,
      customDomain,
    });
    if (validationErr) {
      setFormError(validationErr);
      return;
    }

    setSaving(true);
    try {
      const ok = await onSaveCredentials(clientIdInput.trim(), clientSecretInput.trim());
      if (!ok) return;
      // Never retain raw secrets in React input state once persisted on the server
      setClientIdInput('');
      setClientSecretInput('');
      setSaveMessage('Connected App credentials stored on server.');
      if (andConnect) {
        onConnectLive();
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save credentials.');
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async () => {
    setFormError(null);
    setSaveMessage(null);
    setClearing(true);
    try {
      await onClearCredentials();
      setSaveMessage('Cleared runtime Connected App credentials.');
    } finally {
      setClearing(false);
    }
  };

  const combinedError = formError || authError;
  const envLabel =
    selectedEnv === 'production'
      ? 'Production'
      : selectedEnv === 'custom'
        ? 'Custom Org'
        : 'Sandbox';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="sf-setup-modal-title"
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Cloud className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
            <div>
              <h2
                id="sf-setup-modal-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100"
              >
                Salesforce Live Org Connection
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Configure OAuth 2.0 to pull and deploy Apex directly against Sandbox or Production.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Salesforce setup"
            className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Status Summary Strip */}
          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 text-xs">
              <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
                {liveStatus?.connected ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    <span>
                      Connected Live · {liveStatus.env === 'production' ? 'Production' : liveStatus.env === 'custom' ? 'Custom Org' : 'Sandbox'}
                    </span>
                  </>
                ) : liveStatus?.configured ? (
                  <>
                    <ShieldCheck className="w-4 h-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                    <span>Connected App Configured · Ready to Authorize</span>
                  </>
                ) : (
                  <>
                    <KeyRound className="w-4 h-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                    <span>Connected App Credentials Required</span>
                  </>
                )}
              </div>
              <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                {liveStatus?.connected
                  ? `${liveStatus.username || liveStatus.orgName || 'Org User'} · ${liveStatus.instanceUrl}`
                  : liveStatus?.configured
                    ? `Source: ${liveStatus.configSource === 'env' ? 'Environment Secrets' : 'Server Runtime Config'} · Key ${liveStatus.maskedClientId || 'configured'}`
                    : 'Enter your Salesforce Consumer Key and Secret below or set them in Settings > Secrets.'}
              </div>
            </div>

            {liveStatus?.connected && (
              <button
                type="button"
                onClick={onDisconnectLive}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Disconnect</span>
              </button>
            )}
          </div>

          {/* Step 1: Environment & Callback URL */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
              1. Target Salesforce Environment & Callback URL
            </h3>

            <div
              role="group"
              aria-label="Salesforce environment selector"
              className="grid grid-cols-1 sm:grid-cols-3 gap-2"
            >
              {(
                [
                  { id: 'sandbox', title: 'Sandbox', sub: 'test.salesforce.com' },
                  { id: 'production', title: 'Production / Dev', sub: 'login.salesforce.com' },
                  { id: 'custom', title: 'Custom My Domain', sub: '*.my.salesforce.com' },
                ] as const
              ).map((item) => {
                const active = selectedEnv === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChangeEnv(item.id)}
                    className={`p-2.5 text-left rounded-lg border transition-colors ${
                      active
                        ? 'border-sky-600 bg-sky-50/70 dark:bg-sky-950/40 text-slate-900 dark:text-slate-100'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="text-xs font-semibold">{item.title}</div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      {item.sub}
                    </div>
                  </button>
                );
              })}
            </div>

            {selectedEnv === 'custom' && (
              <div className="space-y-1">
                <label
                  htmlFor="modal-custom-domain"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Salesforce My Domain Hostname
                </label>
                <input
                  id="modal-custom-domain"
                  type="text"
                  value={customDomain}
                  onChange={(e) => onChangeCustomDomain(e.target.value)}
                  placeholder="acme--qa.sandbox.my.salesforce.com"
                  className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                />
              </div>
            )}

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  OAuth Callback URL (add to Salesforce Connected App Settings)
                </span>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  Scopes: api, refresh_token, id
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
                <code className="text-xs font-mono text-slate-900 dark:text-slate-100 overflow-x-auto whitespace-nowrap">
                  {callbackUrl}
                </code>
                <button
                  type="button"
                  onClick={() => void copyCallback()}
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-sky-700 dark:text-sky-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded shrink-0"
                >
                  {copiedCallback ? (
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{copiedCallback ? 'Copied' : 'Copy URL'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Step 2: Connected App Consumer Key & Secret Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSave(false);
            }}
            className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                2. Connected App / External Client App Credentials
              </h3>
              {liveStatus?.configSource === 'runtime' && (
                <button
                  type="button"
                  disabled={clearing}
                  onClick={() => void handleClear()}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:underline disabled:opacity-50"
                >
                  <Trash2 className="w-3 h-3" aria-hidden="true" />
                  <span>{clearing ? 'Clearing...' : 'Clear Saved Credentials'}</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label
                  htmlFor="sf-client-id-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Consumer Key (Client ID)
                </label>
                <input
                  id="sf-client-id-input"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={clientIdInput}
                  onChange={(e) => setClientIdInput(e.target.value)}
                  placeholder={liveStatus?.maskedClientId || '3MVG9...'}
                  className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="sf-client-secret-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Consumer Secret (Client Secret)
                </label>
                <input
                  id="sf-client-secret-input"
                  type="password"
                  autoComplete="new-password"
                  value={clientSecretInput}
                  onChange={(e) => setClientSecretInput(e.target.value)}
                  placeholder={liveStatus?.configured ? '•••••••••••• (configured)' : 'Enter Consumer Secret'}
                  className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                />
              </div>
            </div>

            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Credentials are stored strictly in server memory for this session and are never persisted in browser storage or returned to the UI.
            </p>

            {combinedError && (
              <div
                role="alert"
                className="flex items-start gap-2 p-2.5 text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-lg"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{combinedError}</span>
              </div>
            )}

            {saveMessage && !combinedError && (
              <div
                role="status"
                className="flex items-center gap-2 p-2.5 text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{saveMessage}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
              >
                Close
              </button>

              <button
                type="submit"
                disabled={saving || authLoading}
                className="px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 disabled:opacity-60 rounded-lg transition-colors"
              >
                {saving ? 'Saving...' : 'Save Credentials'}
              </button>

              <button
                type="button"
                disabled={saving || authLoading}
                onClick={() => void handleSave(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-60 rounded-lg transition-colors"
              >
                {authLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>
                  {authLoading
                    ? 'Connecting...'
                    : clientIdInput.trim() || clientSecretInput.trim()
                      ? `Save & Connect ${envLabel}`
                      : `Connect to ${envLabel}`}
                </span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

import crypto from 'node:crypto';
import { getSalesforceLoginEndpoint, type SalesforceEnvironment } from '../src/lib/salesforceOAuth.ts';

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const MAX_SESSIONS = 2000;

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'oauth_session';

export interface PendingOAuthState {
  nonceHash: string;
  codeVerifier: string;
  loginBaseUrl: string;
  env: SalesforceEnvironment;
  expiresAt: number;
}

export interface SalesforceSessionEntry {
  accessToken: string;
  refreshToken?: string;
  instanceUrl: string;
  loginBaseUrl: string;
  env: SalesforceEnvironment;
  orgId?: string;
  username?: string;
  orgName?: string;
  apiVersion: string;
  expiresAt: number;
}

export interface RuntimeSalesforceOAuthConfig {
  clientId: string;
  clientSecret: string;
  updatedAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __sfOauthPendingStates?: Map<string, PendingOAuthState>;
  __sfOauthSessions?: Map<string, SalesforceSessionEntry>;
  __sfRuntimeOAuthConfig?: RuntimeSalesforceOAuthConfig | null;
};

const pendingStates = (globalStore.__sfOauthPendingStates ??= new Map());
const sessions = (globalStore.__sfOauthSessions ??= new Map());

export function maskClientId(clientId: string): string {
  const trimmed = clientId.trim();
  if (trimmed.length <= 10) return '••••••••';
  return `${trimmed.slice(0, 6)}••••${trimmed.slice(-4)}`;
}

export function setRuntimeSalesforceConfig(clientId: string, clientSecret: string): void {
  const cleanId = clientId.trim();
  const cleanSecret = clientSecret.trim();
  if (!cleanId || !cleanSecret) {
    throw new Error('Both Consumer Key and Consumer Secret are required.');
  }
  globalStore.__sfRuntimeOAuthConfig = {
    clientId: cleanId,
    clientSecret: cleanSecret,
    updatedAt: Date.now(),
  };
}

export function clearRuntimeSalesforceConfig(): void {
  globalStore.__sfRuntimeOAuthConfig = null;
}

export function getEffectiveSalesforceCredentials(): {
  clientId: string;
  clientSecret: string;
  source: 'env' | 'runtime' | 'none';
  maskedClientId?: string;
} {
  const runtimeCfg = globalStore.__sfRuntimeOAuthConfig;
  if (runtimeCfg?.clientId && runtimeCfg.clientSecret) {
    return {
      clientId: runtimeCfg.clientId,
      clientSecret: runtimeCfg.clientSecret,
      source: 'runtime',
      maskedClientId: maskClientId(runtimeCfg.clientId),
    };
  }

  const envId = (process.env['SALESFORCE_CLIENT_ID'] || '').trim();
  const envSecret = (process.env['SALESFORCE_CLIENT_SECRET'] || '').trim();
  if (envId && envSecret) {
    return {
      clientId: envId,
      clientSecret: envSecret,
      source: 'env',
      maskedClientId: maskClientId(envId),
    };
  }

  return { clientId: '', clientSecret: '', source: 'none' };
}

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function getAllowedOrigins(options?: { allowDirectLocalHttp?: boolean }): Set<string> {
  const allowed = new Set<string>([getExpectedOrigin()]);
  const sharedUrl = process.env['SHARED_APP_URL']?.trim();
  if (sharedUrl) {
    try {
      allowed.add(new URL(sharedUrl).origin);
    } catch {
      // Ignore malformed SHARED_APP_URL
    }
  }
  if (options?.allowDirectLocalHttp) {
    allowed.add('http://localhost:3000');
    allowed.add('http://127.0.0.1:3000');
  }
  return allowed;
}

export function isAllowedRequestOrigin(
  originHeader: string | undefined,
  options?: { allowDirectLocalHttp?: boolean }
): boolean {
  if (!originHeader) return false;
  return getAllowedOrigins(options).has(originHeader);
}

export function getRedirectUri(callbackPath = '/auth/callback'): string {
  return `${getAppUrl()}${callbackPath}`;
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function base64UrlEncode(buffer: Buffer): string {
  return buffer
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export function createPkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = base64UrlEncode(crypto.randomBytes(32));
  const codeChallenge = base64UrlEncode(crypto.createHash('sha256').update(codeVerifier).digest());
  return { codeVerifier, codeChallenge };
}

export function isAllowedSalesforceHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  if (!host) return false;
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '169.254.169.254' ||
    /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)
  ) {
    return false;
  }

  return (
    host === 'login.salesforce.com' ||
    host === 'test.salesforce.com' ||
    host.endsWith('.salesforce.com') ||
    host.endsWith('.my.salesforce.com') ||
    host.endsWith('.force.com') ||
    host.endsWith('.salesforce-setup.com')
  );
}

export function normalizeAllowedSalesforceInstanceUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    if (!isAllowedSalesforceHost(parsed.hostname)) return null;
    return `https://${parsed.hostname}${parsed.port ? `:${parsed.port}` : ''}`;
  } catch {
    return null;
  }
}

export function resolveLoginBaseUrl(
  env: SalesforceEnvironment,
  customDomain?: string
): string | null {
  return getSalesforceLoginEndpoint(env, customDomain);
}

export function createOAuthState(params: {
  loginBaseUrl: string;
  env: SalesforceEnvironment;
}): {
  state: string;
  nonce: string;
  codeVerifier: string;
  codeChallenge: string;
} {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }

  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  const { codeVerifier, codeChallenge } = createPkcePair();

  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    codeVerifier,
    loginBaseUrl: params.loginBaseUrl,
    env: params.env,
    expiresAt: now + STATE_TTL_MS,
  });

  return { state, nonce, codeVerifier, codeChallenge };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined
): PendingOAuthState | null {
  if (!incomingState || !cookieNonce) return null;
  const entry = pendingStates.get(incomingState);
  if (!entry) return null;
  pendingStates.delete(incomingState); // Single-use
  if (entry.expiresAt <= Date.now()) return null;

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  if (expectedBuf.length !== actualBuf.length) return null;
  if (!crypto.timingSafeEqual(expectedBuf, actualBuf)) return null;

  return entry;
}

export function saveSalesforceSession(
  sessionId: string,
  session: Omit<SalesforceSessionEntry, 'expiresAt'>
): void {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
  sessions.set(sessionId, {
    ...session,
    expiresAt: now + SESSION_TTL_MS,
  });
}

export function getSalesforceSession(sessionId: string | undefined): SalesforceSessionEntry | null {
  if (!sessionId) return null;
  const entry = sessions.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return entry;
}

export function deleteSalesforceSession(sessionId: string | undefined): void {
  if (sessionId) sessions.delete(sessionId);
}

export function renderOAuthCallbackHtml(success: boolean, errorMessage?: string): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'Salesforce authentication failed' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'Salesforce org connected. This window will close automatically.'
    : 'Salesforce authentication failed. You can close this window and try again.';

  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>Salesforce OAuth Callback</title></head>
  <body style="font-family: system-ui, sans-serif; padding: 24px; color: #0f172a;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}

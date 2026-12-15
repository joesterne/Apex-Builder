export type SalesforceEnvironment = 'sandbox' | 'production' | 'custom';

export interface SalesforceConnectionStatus {
  configured: boolean;
  configSource?: 'env' | 'runtime' | 'none';
  maskedClientId?: string;
  connected: boolean;
  env?: SalesforceEnvironment;
  instanceUrl?: string;
  username?: string;
  orgName?: string;
  orgId?: string;
  apiVersion?: string;
  callbackUrls?: {
    current: string;
  };
}

export interface SalesforceRemoteFileEntry {
  id: string;
  name: string;
  kind: 'class' | 'trigger';
  apiVersion: string;
  code: string;
  lastModifiedDate: string;
  lastModifiedBy: string;
  lengthWithoutComments?: number;
}

export interface SalesforceDeployFileResult {
  fileName: string;
  status: 'created' | 'updated' | 'error';
  message?: string;
  line?: number;
}

export interface SalesforceDeployResponse {
  success: boolean;
  deployedCount: number;
  state: string;
  results: SalesforceDeployFileResult[];
  compilerErrors: Array<{
    fileName: string;
    line: number;
    problem: string;
  }>;
  errorMessage?: string;
}

export function isTrustedOAuthOrigin(origin: string): boolean {
  return origin === window.location.origin;
}

export function getSalesforceLoginEndpoint(
  env: SalesforceEnvironment,
  customDomain?: string
): string | null {
  if (env === 'sandbox') return 'https://test.salesforce.com';
  if (env === 'production') return 'https://login.salesforce.com';

  const trimmed = (customDomain || '').trim();
  if (!trimmed) return null;
  try {
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'login.salesforce.com' ||
      host === 'test.salesforce.com' ||
      host.endsWith('.my.salesforce.com') ||
      host.endsWith('.salesforce.com')
    ) {
      return `https://${host}`;
    }
    return null;
  } catch {
    return null;
  }
}

export function validateOAuthConfigInput(input: {
  clientId: string;
  clientSecret: string;
  env: SalesforceEnvironment;
  customDomain?: string;
}): string | null {
  const cleanId = input.clientId.trim();
  const cleanSecret = input.clientSecret.trim();
  if (!cleanId) {
    return 'Consumer Key (Client ID) is required.';
  }
  if (/\s/.test(cleanId) || cleanId.length < 8) {
    return 'Consumer Key appears invalid (must be at least 8 non-whitespace characters).';
  }
  if (!cleanSecret) {
    return 'Consumer Secret (Client Secret) is required.';
  }
  if (/\s/.test(cleanSecret) || cleanSecret.length < 8) {
    return 'Consumer Secret appears invalid (must be at least 8 non-whitespace characters).';
  }
  if (input.env === 'custom' && !getSalesforceLoginEndpoint('custom', input.customDomain)) {
    return 'Custom My Domain must be a valid *.my.salesforce.com or *.salesforce.com HTTPS host.';
  }
  return null;
}

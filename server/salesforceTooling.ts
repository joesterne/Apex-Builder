import type {
  SalesforceDeployFileResult,
  SalesforceDeployResponse,
  SalesforceRemoteFileEntry,
} from '../src/lib/salesforceOAuth.ts';
import {
  getEffectiveSalesforceCredentials,
  normalizeAllowedSalesforceInstanceUrl,
  saveSalesforceSession,
  type SalesforceSessionEntry,
} from './salesforceOAuth.ts';

interface RefreshableCallOptions {
  sessionId: string;
  session: SalesforceSessionEntry;
  path: string;
  method?: 'GET' | 'POST' | 'DELETE';
  body?: unknown;
}

async function tryRefreshSessionToken(
  sessionId: string,
  session: SalesforceSessionEntry
): Promise<SalesforceSessionEntry | null> {
  if (!session.refreshToken) return null;
  const { clientId, clientSecret } = getEffectiveSalesforceCredentials();
  if (!clientId || !clientSecret) return null;

  const loginUrl = normalizeAllowedSalesforceInstanceUrl(session.loginBaseUrl);
  if (!loginUrl) return null;

  const resp = await fetch(`${loginUrl}/services/oauth2/token`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: session.refreshToken,
    }),
  });

  if (!resp.ok) return null;
  const data = (await resp.json()) as { access_token?: string; instance_url?: string };
  if (!data.access_token) return null;

  const nextInstanceUrl = data.instance_url
    ? normalizeAllowedSalesforceInstanceUrl(data.instance_url) || session.instanceUrl
    : session.instanceUrl;

  const updated: Omit<SalesforceSessionEntry, 'expiresAt'> = {
    accessToken: data.access_token,
    refreshToken: session.refreshToken,
    instanceUrl: nextInstanceUrl,
    loginBaseUrl: session.loginBaseUrl,
    env: session.env,
    orgId: session.orgId,
    username: session.username,
    orgName: session.orgName,
    apiVersion: session.apiVersion,
  };
  saveSalesforceSession(sessionId, updated);
  return { ...updated, expiresAt: session.expiresAt };
}

export async function salesforceApiFetch(opts: RefreshableCallOptions): Promise<Response> {
  const safeBase = normalizeAllowedSalesforceInstanceUrl(opts.session.instanceUrl);
  if (!safeBase) {
    throw new Error('Invalid Salesforce instance URL on session.');
  }

  const doFetch = (token: string, base: string) =>
    fetch(`${base}${opts.path}`, {
      method: opts.method || 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });

  let resp = await doFetch(opts.session.accessToken, safeBase);
  if (resp.status === 401) {
    const refreshed = await tryRefreshSessionToken(opts.sessionId, opts.session);
    if (refreshed) {
      const refreshedBase = normalizeAllowedSalesforceInstanceUrl(refreshed.instanceUrl) || safeBase;
      resp = await doFetch(refreshed.accessToken, refreshedBase);
    }
  }
  return resp;
}

export interface PullLiveMetadataOptions {
  search?: string;
  type?: 'all' | 'classes' | 'triggers';
}

export interface SalesforceApexLogEntry {
  id: string;
  operation: string;
  status: string;
  logLength: number;
  startTime: string;
  rawLog?: string;
}

export async function pullLiveApexMetadata(
  sessionId: string,
  session: SalesforceSessionEntry,
  options?: PullLiveMetadataOptions
): Promise<SalesforceRemoteFileEntry[]> {
  const apiVer = session.apiVersion || '62.0';
  const typeFilter = options?.type || 'all';
  const searchFilter = (options?.search || '').trim().replace(/[^A-Za-z0-9_]/g, '');
  const namePredicate = searchFilter ? ` AND Name LIKE '%${searchFilter}%'` : '';

  const classQuery = encodeURIComponent(
    `SELECT Id, Name, Body, ApiVersion, LastModifiedDate, LastModifiedBy.Name, LengthWithoutComments FROM ApexClass WHERE NamespacePrefix = null${namePredicate} ORDER BY LastModifiedDate DESC LIMIT 100`
  );
  const triggerQuery = encodeURIComponent(
    `SELECT Id, Name, Body, ApiVersion, LastModifiedDate, LastModifiedBy.Name FROM ApexTrigger WHERE NamespacePrefix = null${namePredicate} ORDER BY LastModifiedDate DESC LIMIT 50`
  );

  const [classRes, triggerRes] = await Promise.all([
    typeFilter === 'triggers'
      ? Promise.resolve(null)
      : salesforceApiFetch({
          sessionId,
          session,
          path: `/services/data/v${apiVer}/tooling/query/?q=${classQuery}`,
        }),
    typeFilter === 'classes'
      ? Promise.resolve(null)
      : salesforceApiFetch({
          sessionId,
          session,
          path: `/services/data/v${apiVer}/tooling/query/?q=${triggerQuery}`,
        }),
  ]);

  if (classRes && !classRes.ok) {
    const errText = await classRes.text();
    throw new Error(`Failed to query ApexClass records (${classRes.status}): ${errText.slice(0, 200)}`);
  }

  interface ToolingQueryRecord {
    Id: string;
    Name: string;
    Body: string;
    ApiVersion?: number | string;
    LastModifiedDate?: string;
    LastModifiedBy?: { Name?: string };
    LengthWithoutComments?: number;
  }

  const classJson = classRes
    ? ((await classRes.json()) as { records?: ToolingQueryRecord[] })
    : { records: [] };
  const triggerJson =
    triggerRes && triggerRes.ok
      ? ((await triggerRes.json()) as { records?: ToolingQueryRecord[] })
      : { records: [] };

  const entries: SalesforceRemoteFileEntry[] = [];

  for (const rec of classJson.records || []) {
    if (!rec.Name || typeof rec.Body !== 'string') continue;
    entries.push({
      id: rec.Id,
      name: `${rec.Name}.cls`,
      kind: 'class',
      apiVersion: rec.ApiVersion ? Number(rec.ApiVersion).toFixed(1) : apiVer,
      code: rec.Body,
      lastModifiedDate: rec.LastModifiedDate || new Date().toISOString(),
      lastModifiedBy: rec.LastModifiedBy?.Name || session.username || 'Salesforce User',
      lengthWithoutComments: rec.LengthWithoutComments,
    });
  }

  for (const rec of triggerJson.records || []) {
    if (!rec.Name || typeof rec.Body !== 'string') continue;
    entries.push({
      id: rec.Id,
      name: `${rec.Name}.trigger`,
      kind: 'trigger',
      apiVersion: rec.ApiVersion ? Number(rec.ApiVersion).toFixed(1) : apiVer,
      code: rec.Body,
      lastModifiedDate: rec.LastModifiedDate || new Date().toISOString(),
      lastModifiedBy: rec.LastModifiedBy?.Name || session.username || 'Salesforce User',
    });
  }

  return entries;
}

export async function pullLiveApexLogs(
  sessionId: string,
  session: SalesforceSessionEntry
): Promise<SalesforceApexLogEntry[]> {
  const apiVer = session.apiVersion || '62.0';
  const logQuery = encodeURIComponent(
    'SELECT Id, Operation, Status, LogLength, StartTime FROM ApexLog ORDER BY StartTime DESC LIMIT 6'
  );
  const res = await salesforceApiFetch({
    sessionId,
    session,
    path: `/services/data/v${apiVer}/tooling/query/?q=${logQuery}`,
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to query ApexLog records (${res.status}): ${errText.slice(0, 200)}`);
  }

  const json = (await res.json()) as {
    records?: Array<{
      Id: string;
      Operation?: string;
      Status?: string;
      LogLength?: number;
      StartTime?: string;
    }>;
  };

  const logs: SalesforceApexLogEntry[] = (json.records || []).map((rec) => ({
    id: rec.Id,
    operation: rec.Operation || 'Apex Execution',
    status: rec.Status || 'Success',
    logLength: rec.LogLength || 0,
    startTime: rec.StartTime || new Date().toISOString(),
  }));

  if (logs.length > 0) {
    const bodyRes = await salesforceApiFetch({
      sessionId,
      session,
      path: `/services/data/v${apiVer}/tooling/sobjects/ApexLog/${logs[0].id}/Body`,
    });
    if (bodyRes.ok) {
      logs[0].rawLog = await bodyRes.text();
    }
  }

  return logs;
}

export interface LiveExecuteAnonymousResponse {
  compiled: boolean;
  success: boolean;
  line: number;
  column: number;
  compileProblem: string | null;
  exceptionMessage: string | null;
  exceptionStackTrace: string | null;
  durationMs: number;
  orgLabel: string;
  rawLog?: string;
}

export async function executeAnonymousLiveApex(
  sessionId: string,
  session: SalesforceSessionEntry,
  apexCode: string
): Promise<LiveExecuteAnonymousResponse> {
  const apiVer = session.apiVersion || '62.0';
  const startedAt = Date.now();
  const encodedBody = encodeURIComponent(apexCode);

  const res = await salesforceApiFetch({
    sessionId,
    session,
    path: `/services/data/v${apiVer}/tooling/executeAnonymous/?anonymousBody=${encodedBody}`,
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Salesforce executeAnonymous failed (${res.status}): ${errText.slice(0, 220)}`);
  }

  const data = (await res.json()) as {
    compiled?: boolean;
    success?: boolean;
    line?: number;
    column?: number;
    compileProblem?: string | null;
    exceptionMessage?: string | null;
    exceptionStackTrace?: string | null;
  };

  let rawLog: string | undefined;
  if (data.compiled) {
    try {
      const logs = await pullLiveApexLogs(sessionId, session);
      rawLog = logs[0]?.rawLog;
    } catch {
      // Non-fatal: org may not have TraceFlags enabled for the current user
    }
  }

  return {
    compiled: Boolean(data.compiled),
    success: Boolean(data.success),
    line: typeof data.line === 'number' ? data.line : -1,
    column: typeof data.column === 'number' ? data.column : -1,
    compileProblem: data.compileProblem ?? null,
    exceptionMessage: data.exceptionMessage ?? null,
    exceptionStackTrace: data.exceptionStackTrace ?? null,
    durationMs: Math.max(1, Date.now() - startedAt),
    orgLabel: session.orgName || session.username || 'Connected Salesforce Org',
    rawLog,
  };
}

function stripApexExtension(fileName: string): string {
  return fileName.replace(/\.(cls|trigger|apex)$/i, '');
}

function sanitizeSoqlStringLiteral(value: string): string {
  return value.replace(/[^A-Za-z0-9_]/g, '');
}

export async function deployLiveApexMetadata(
  sessionId: string,
  session: SalesforceSessionEntry,
  filesToDeploy: Array<{ name: string; kind: 'class' | 'trigger' | 'test'; code: string }>,
  options?: { checkOnly?: boolean }
): Promise<SalesforceDeployResponse> {
  const apiVer = session.apiVersion || '62.0';
  const checkOnly = Boolean(options?.checkOnly);
  const batch = filesToDeploy.slice(0, 25);
  const results: SalesforceDeployFileResult[] = [];
  const compilerErrors: Array<{ fileName: string; line: number; problem: string }> = [];

  const classInputs = batch.filter((f) => f.kind !== 'trigger');
  const triggerInputs = batch.filter((f) => f.kind === 'trigger');

  // Lookup existing ApexClass & ApexTrigger IDs
  const existingClassIds = new Map<string, string>();
  if (classInputs.length > 0) {
    const namesSql = classInputs
      .map((f) => `'${sanitizeSoqlStringLiteral(stripApexExtension(f.name))}'`)
      .filter((n) => n !== "''")
      .join(',');
    if (namesSql) {
      const q = encodeURIComponent(
        `SELECT Id, Name FROM ApexClass WHERE NamespacePrefix = null AND Name IN (${namesSql})`
      );
      const res = await salesforceApiFetch({
        sessionId,
        session,
        path: `/services/data/v${apiVer}/tooling/query/?q=${q}`,
      });
      if (res.ok) {
        const json = (await res.json()) as { records?: Array<{ Id: string; Name: string }> };
        for (const r of json.records || []) {
          existingClassIds.set(r.Name.toLowerCase(), r.Id);
        }
      }
    }
  }

  const existingTriggerIds = new Map<string, string>();
  if (triggerInputs.length > 0) {
    const namesSql = triggerInputs
      .map((f) => `'${sanitizeSoqlStringLiteral(stripApexExtension(f.name))}'`)
      .filter((n) => n !== "''")
      .join(',');
    if (namesSql) {
      const q = encodeURIComponent(
        `SELECT Id, Name FROM ApexTrigger WHERE NamespacePrefix = null AND Name IN (${namesSql})`
      );
      const res = await salesforceApiFetch({
        sessionId,
        session,
        path: `/services/data/v${apiVer}/tooling/query/?q=${q}`,
      });
      if (res.ok) {
        const json = (await res.json()) as { records?: Array<{ Id: string; Name: string }> };
        for (const r of json.records || []) {
          existingTriggerIds.set(r.Name.toLowerCase(), r.Id);
        }
      }
    }
  }

  // Separate existing updates (Tooling MetadataContainer) from brand-new creations
  const existingUpdates = batch.filter((f) => {
    const base = stripApexExtension(f.name).toLowerCase();
    return f.kind === 'trigger' ? existingTriggerIds.has(base) : existingClassIds.has(base);
  });
  const newCreations = batch.filter((f) => !existingUpdates.includes(f));

  for (const item of newCreations) {
    const sobject = item.kind === 'trigger' ? 'ApexTrigger' : 'ApexClass';
    let payload: Record<string, string> = { Body: item.code };
    if (item.kind === 'trigger') {
      const trigMatch = item.code.match(
        /\btrigger\s+([A-Za-z_][A-Za-z0-9_]*)\s+on\s+([A-Za-z_][A-Za-z0-9_]*)\b/i
      );
      payload = {
        Name: trigMatch?.[1] || stripApexExtension(item.name),
        TableEnumOrId: trigMatch?.[2] || 'Account',
        Body: item.code,
      };
    }
    const res = await salesforceApiFetch({
      sessionId,
      session,
      method: 'POST',
      path: `/services/data/v${apiVer}/tooling/sobjects/${sobject}`,
      body: payload,
    });
    if (res.ok) {
      results.push({ fileName: item.name, status: 'created' });
    } else {
      let msg = `Failed to create ${sobject} (${res.status})`;
      try {
        const errArr = (await res.json()) as Array<{ message?: string }>;
        if (Array.isArray(errArr) && errArr[0]?.message) {
          msg = errArr[0].message;
        }
      } catch {
        // Ignore parse error
      }
      compilerErrors.push({ fileName: item.name, line: 1, problem: msg });
      results.push({ fileName: item.name, status: 'error', message: msg });
    }
  }

  if (existingUpdates.length === 0) {
    const deployedCount = results.filter((r) => r.status !== 'error').length;
    return {
      success: compilerErrors.length === 0,
      deployedCount,
      state: compilerErrors.length === 0 ? 'Completed' : 'Failed',
      results,
      compilerErrors,
      errorMessage: compilerErrors[0]?.problem,
    };
  }

  // Create MetadataContainer for atomic updates of existing ApexClass / ApexTrigger entities
  const containerRes = await salesforceApiFetch({
    sessionId,
    session,
    method: 'POST',
    path: `/services/data/v${apiVer}/tooling/sobjects/MetadataContainer`,
    body: { Name: `ApexForge_${Date.now().toString(36)}` },
  });

  if (!containerRes.ok) {
    const txt = await containerRes.text();
    throw new Error(`Unable to initialize Salesforce MetadataContainer: ${txt.slice(0, 200)}`);
  }

  const containerJson = (await containerRes.json()) as { id: string };
  const containerId = containerJson.id;

  try {
    const memberEntityMap = new Map<string, string>();

    for (const item of existingUpdates) {
      const base = stripApexExtension(item.name).toLowerCase();
      const entityId =
        item.kind === 'trigger' ? existingTriggerIds.get(base) : existingClassIds.get(base);
      const memberType = item.kind === 'trigger' ? 'ApexTriggerMember' : 'ApexClassMember';
      if (!entityId) continue;

      const memberRes = await salesforceApiFetch({
        sessionId,
        session,
        method: 'POST',
        path: `/services/data/v${apiVer}/tooling/sobjects/${memberType}`,
        body: {
          MetadataContainerId: containerId,
          ContentEntityId: entityId,
          Body: item.code,
        },
      });

      if (!memberRes.ok) {
        const errTxt = await memberRes.text();
        compilerErrors.push({ fileName: item.name, line: 1, problem: errTxt.slice(0, 200) });
        results.push({ fileName: item.name, status: 'error', message: errTxt.slice(0, 200) });
      } else {
        const mJson = (await memberRes.json()) as { id: string };
        memberEntityMap.set(mJson.id, item.name);
      }
    }

    if (memberEntityMap.size === 0) {
      return {
        success: false,
        deployedCount: results.filter((r) => r.status !== 'error').length,
        state: 'Failed',
        results,
        compilerErrors,
        errorMessage: compilerErrors[0]?.problem || 'Failed to stage MetadataContainer members.',
      };
    }

    const asyncReqRes = await salesforceApiFetch({
      sessionId,
      session,
      method: 'POST',
      path: `/services/data/v${apiVer}/tooling/sobjects/ContainerAsyncRequest`,
      body: {
        MetadataContainerId: containerId,
        IsCheckOnly: checkOnly,
      },
    });

    if (!asyncReqRes.ok) {
      const errTxt = await asyncReqRes.text();
      throw new Error(`ContainerAsyncRequest creation failed: ${errTxt.slice(0, 200)}`);
    }

    const asyncJson = (await asyncReqRes.json()) as { id: string };
    const asyncId = asyncJson.id;

    let finalState = 'Queued';
    let deployDetails: {
      componentFailures?: Array<{ fileName?: string; lineNumber?: number; problem?: string }>;
      allComponentMessages?: Array<{ fileName?: string; lineNumber?: number; problem?: string; success?: boolean }>;
    } | null = null;
    let asyncErrorMsg: string | undefined;

    for (let attempt = 0; attempt < 25; attempt++) {
      await new Promise((r) => setTimeout(r, 600));
      const pollRes = await salesforceApiFetch({
        sessionId,
        session,
        path: `/services/data/v${apiVer}/tooling/sobjects/ContainerAsyncRequest/${asyncId}`,
      });
      if (!pollRes.ok) continue;

      const pollData = (await pollRes.json()) as {
        State: string;
        ErrorMsg?: string;
        DeployDetails?: {
          componentFailures?: Array<{ fileName?: string; lineNumber?: number; problem?: string }>;
          allComponentMessages?: Array<{
            fileName?: string;
            lineNumber?: number;
            problem?: string;
            success?: boolean;
          }>;
        };
      };
      finalState = pollData.State;
      deployDetails = pollData.DeployDetails || null;
      asyncErrorMsg = pollData.ErrorMsg;
      if (finalState !== 'Queued') break;
    }

    const failures = deployDetails?.componentFailures || [];
    for (const f of failures) {
      compilerErrors.push({
        fileName: f.fileName || 'Apex',
        line: f.lineNumber || 1,
        problem: f.problem || asyncErrorMsg || 'Compilation error',
      });
    }

    if (finalState === 'Completed') {
      for (const item of existingUpdates) {
        if (!results.some((r) => r.fileName === item.name)) {
          results.push({ fileName: item.name, status: 'updated' });
        }
      }
    } else {
      for (const item of existingUpdates) {
        if (!results.some((r) => r.fileName === item.name)) {
          const matchingErr = compilerErrors.find((e) =>
            e.fileName.toLowerCase().includes(stripApexExtension(item.name).toLowerCase())
          );
          results.push({
            fileName: item.name,
            status: 'error',
            message: matchingErr?.problem || asyncErrorMsg || `Deployment ended with state: ${finalState}`,
            line: matchingErr?.line,
          });
        }
      }
    }

    return {
      success: finalState === 'Completed' && compilerErrors.length === 0,
      deployedCount: results.filter((r) => r.status !== 'error').length,
      state: finalState,
      results,
      compilerErrors,
      errorMessage:
        finalState !== 'Completed'
          ? compilerErrors[0]?.problem || asyncErrorMsg || `Salesforce deploy state: ${finalState}`
          : undefined,
    };
  } finally {
    // Clean up temporary MetadataContainer best-effort
    await salesforceApiFetch({
      sessionId,
      session,
      method: 'DELETE',
      path: `/services/data/v${apiVer}/tooling/sobjects/MetadataContainer/${containerId}`,
    }).catch(() => undefined);
  }
}

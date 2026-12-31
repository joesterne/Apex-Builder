import 'dotenv/config';
import crypto from 'node:crypto';
import http from 'node:http';
import express from 'express';
import type { Request, Response } from 'express';
import cookieParser from 'cookie-parser';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import type { SalesforceEnvironment } from './src/lib/salesforceOAuth.ts';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  clearRuntimeSalesforceConfig,
  consumeOAuthState,
  createOAuthState,
  deleteSalesforceSession,
  getEffectiveSalesforceCredentials,
  getRedirectUri,
  getSalesforceSession,
  isAllowedRequestOrigin,
  normalizeAllowedSalesforceInstanceUrl,
  renderOAuthCallbackHtml,
  resolveLoginBaseUrl,
  saveSalesforceSession,
  setRuntimeSalesforceConfig,
} from './server/salesforceOAuth.ts';
import {
  deployLiveApexMetadata,
  executeAnonymousLiveApex,
  pullLiveApexLogs,
  pullLiveApexMetadata,
} from './server/salesforceTooling.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured. Please verify your API key in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractUpstreamErrorMessage(err: unknown): { status: number; message: string } {
  if (err && typeof err === 'object') {
    const anyErr = err as { status?: number; message?: string };
    const status = typeof anyErr.status === 'number' && anyErr.status >= 400 ? anyErr.status : 500;
    const message = anyErr.message || 'An error occurred while communicating with Gemini.';
    return { status, message };
  }
  return { status: 500, message: String(err) };
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  // Trust Nginx reverse proxy (X-Forwarded-Proto: https) so Secure SameSite=None cookies work inside the iframe
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());

  const SESSION_COOKIE_OPTIONS = {
    httpOnly: true,
    secure: true,
    sameSite: 'none' as const,
    path: '/',
  };

  const STATE_COOKIE_OPTIONS = {
    httpOnly: true,
    secure: true,
    sameSite: 'none' as const,
    path: '/auth/callback',
  };

  const isDirectLocalHttpRequest = (req: Request): boolean =>
    !req.headers['x-forwarded-proto'] && !req.headers['x-forwarded-for'] && req.protocol === 'http';

  app.get('/api/health', (_req: Request, res: Response) => {
    const creds = getEffectiveSalesforceCredentials();
    res.json({
      status: 'ok',
      hasApiKey: Boolean(process.env['GEMINI_API_KEY']),
      hasSalesforceOAuth: creds.source !== 'none',
    });
  });

  // --- Salesforce Live OAuth 2.0 (Sandbox, Production, Custom My Domain) ---
  app.get('/api/salesforce/auth/status', (req: Request, res: Response) => {
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = getSalesforceSession(sid);
    const creds = getEffectiveSalesforceCredentials();
    const configured = creds.source !== 'none';

    if (!session) {
      res.json({
        configured,
        configSource: creds.source,
        maskedClientId: creds.maskedClientId,
        connected: false,
        callbackUrls: { current: getRedirectUri('/auth/callback') },
      });
      return;
    }

    res.json({
      configured,
      configSource: creds.source,
      maskedClientId: creds.maskedClientId,
      connected: true,
      env: session.env,
      instanceUrl: session.instanceUrl,
      username: session.username,
      orgName: session.orgName,
      orgId: session.orgId,
      apiVersion: session.apiVersion,
      callbackUrls: { current: getRedirectUri('/auth/callback') },
    });
  });

  app.post('/api/salesforce/auth/config', (req: Request, res: Response) => {
    if (
      !isAllowedRequestOrigin(req.headers.origin, {
        allowDirectLocalHttp: isDirectLocalHttpRequest(req),
      })
    ) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }

    const { clientId, clientSecret } = req.body as {
      clientId?: string;
      clientSecret?: string;
    };

    const cleanId = typeof clientId === 'string' ? clientId.trim() : '';
    const cleanSecret = typeof clientSecret === 'string' ? clientSecret.trim() : '';
    if (!cleanId || /\s/.test(cleanId) || cleanId.length < 8) {
      res.status(400).json({ error: 'Enter a valid Salesforce Consumer Key (Client ID).' });
      return;
    }
    if (!cleanSecret || /\s/.test(cleanSecret) || cleanSecret.length < 8) {
      res.status(400).json({ error: 'Enter a valid Salesforce Consumer Secret (Client Secret).' });
      return;
    }

    setRuntimeSalesforceConfig(cleanId, cleanSecret);
    const creds = getEffectiveSalesforceCredentials();
    res.json({
      configured: true,
      configSource: creds.source,
      maskedClientId: creds.maskedClientId,
      callbackUrls: { current: getRedirectUri('/auth/callback') },
    });
  });

  app.delete('/api/salesforce/auth/config', (req: Request, res: Response) => {
    if (
      !isAllowedRequestOrigin(req.headers.origin, {
        allowDirectLocalHttp: isDirectLocalHttpRequest(req),
      })
    ) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    clearRuntimeSalesforceConfig();
    const creds = getEffectiveSalesforceCredentials();
    res.json({
      configured: creds.source !== 'none',
      configSource: creds.source,
      maskedClientId: creds.maskedClientId,
      callbackUrls: { current: getRedirectUri('/auth/callback') },
    });
  });

  app.get('/api/salesforce/auth/url', (req: Request, res: Response) => {
    const { clientId, clientSecret } = getEffectiveSalesforceCredentials();
    if (!clientId || !clientSecret) {
      res.status(400).json({
        error:
          'Configure your Salesforce Consumer Key and Secret in the Connection Setup UI or Settings > Secrets.',
        needsSetup: true,
        callbackUrl: getRedirectUri('/auth/callback'),
      });
      return;
    }

    const rawEnv = typeof req.query['env'] === 'string' ? req.query['env'] : 'sandbox';
    const env: SalesforceEnvironment =
      rawEnv === 'production' || rawEnv === 'custom' ? rawEnv : 'sandbox';
    const customDomain =
      typeof req.query['customDomain'] === 'string' ? req.query['customDomain'] : undefined;

    const loginBaseUrl = resolveLoginBaseUrl(env, customDomain);
    if (!loginBaseUrl) {
      res.status(400).json({
        error:
          'Invalid Salesforce login domain. Use login.salesforce.com, test.salesforce.com, or a valid *.my.salesforce.com HTTPS host.',
      });
      return;
    }

    const { state, nonce, codeChallenge } = createOAuthState({ loginBaseUrl, env });
    res.cookie(STATE_COOKIE_NAME, nonce, {
      ...STATE_COOKIE_OPTIONS,
      maxAge: 10 * 60 * 1000,
    });

    const redirectUri = getRedirectUri('/auth/callback');
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: 'api refresh_token id',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      prompt: 'login consent',
    });

    res.json({
      url: `${loginBaseUrl}/services/oauth2/authorize?${params.toString()}`,
      env,
      loginBaseUrl,
      redirectUri,
    });
  });

  app.get(['/auth/callback', '/auth/callback/'], async (req: Request, res: Response) => {
    const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
    const errorDescription =
      typeof req.query['error_description'] === 'string'
        ? req.query['error_description']
        : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

    res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_OPTIONS);

    if (error) {
      res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, errorDescription || error));
      return;
    }

    const pending = consumeOAuthState(state, stateNonce);
    if (!code || !pending) {
      res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, 'Invalid or expired OAuth state cookie.'));
      return;
    }

    try {
      const { clientId, clientSecret } = getEffectiveSalesforceCredentials();
      const redirectUri = getRedirectUri('/auth/callback');

      const tokenResp = await fetch(`${pending.loginBaseUrl}/services/oauth2/token`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: redirectUri,
          code_verifier: pending.codeVerifier,
        }),
      });

      const tokenData = (await tokenResp.json()) as {
        access_token?: string;
        refresh_token?: string;
        instance_url?: string;
        id?: string;
        error?: string;
        error_description?: string;
      };

      if (!tokenResp.ok || !tokenData.access_token || !tokenData.instance_url) {
        throw new Error(
          tokenData.error_description || tokenData.error || 'Salesforce token exchange failed'
        );
      }

      const safeInstanceUrl = normalizeAllowedSalesforceInstanceUrl(tokenData.instance_url);
      if (!safeInstanceUrl) {
        throw new Error('Returned Salesforce instance_url failed domain security validation.');
      }

      let username: string | undefined;
      let orgId: string | undefined;
      let orgName: string | undefined;

      try {
        const userResp = await fetch(`${safeInstanceUrl}/services/oauth2/userinfo`, {
          headers: {
            Authorization: `Bearer ${tokenData.access_token}`,
            Accept: 'application/json',
          },
        });
        if (userResp.ok) {
          const userInfo = (await userResp.json()) as {
            preferred_username?: string;
            email?: string;
            organization_id?: string;
          };
          username = userInfo.preferred_username || userInfo.email;
          orgId = userInfo.organization_id;
        }
      } catch {
        // Non-fatal metadata enrichment
      }

      try {
        const orgQuery = encodeURIComponent('SELECT Id, Name FROM Organization LIMIT 1');
        const orgResp = await fetch(
          `${safeInstanceUrl}/services/data/v62.0/query/?q=${orgQuery}`,
          {
            headers: {
              Authorization: `Bearer ${tokenData.access_token}`,
              Accept: 'application/json',
            },
          }
        );
        if (orgResp.ok) {
          const orgJson = (await orgResp.json()) as {
            records?: Array<{ Id?: string; Name?: string }>;
          };
          if (orgJson.records?.[0]) {
            orgName = orgJson.records[0].Name;
            orgId = orgId || orgJson.records[0].Id;
          }
        }
      } catch {
        // Non-fatal metadata enrichment
      }

      const sessionId = crypto.randomBytes(32).toString('hex');
      saveSalesforceSession(sessionId, {
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token,
        instanceUrl: safeInstanceUrl,
        loginBaseUrl: pending.loginBaseUrl,
        env: pending.env,
        orgId,
        username,
        orgName,
        apiVersion: '62.0',
      });

      res.cookie(SESSION_COOKIE_NAME, sessionId, {
        ...SESSION_COOKIE_OPTIONS,
        maxAge: 12 * 60 * 60 * 1000,
      });
      res.type('html').send(renderOAuthCallbackHtml(true));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Salesforce token exchange failed';
      console.error('Salesforce OAuth callback error:', msg);
      // Avoid 502/503/504: AI Studio's Nginx proxy intercepts them with warmup.html
      res.status(500).type('html').send(renderOAuthCallbackHtml(false, msg));
    }
  });

  app.post('/api/salesforce/auth/logout', async (req: Request, res: Response) => {
    if (
      !isAllowedRequestOrigin(req.headers.origin, {
        allowDirectLocalHttp: isDirectLocalHttpRequest(req),
      })
    ) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = getSalesforceSession(sid);
    if (session) {
      const revokeUrl = normalizeAllowedSalesforceInstanceUrl(session.loginBaseUrl);
      if (revokeUrl) {
        await fetch(`${revokeUrl}/services/oauth2/revoke`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token: session.accessToken }),
        }).catch(() => undefined);
      }
    }
    deleteSalesforceSession(sid);
    res.clearCookie(SESSION_COOKIE_NAME, SESSION_COOKIE_OPTIONS);
    res.json({ ok: true });
  });

  app.get('/api/salesforce/metadata', async (req: Request, res: Response) => {
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = getSalesforceSession(sid);
    if (!sid || !session) {
      res.status(401).json({ error: 'No active Salesforce org session. Connect Sandbox or Production first.' });
      return;
    }

    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const rawType = typeof req.query.type === 'string' ? req.query.type : 'all';
    const type = rawType === 'classes' || rawType === 'triggers' ? rawType : 'all';

    try {
      const files = await pullLiveApexMetadata(sid, session, { search, type });
      res.json({
        files,
        env: session.env,
        instanceUrl: session.instanceUrl,
        orgId: session.orgId,
        orgName: session.orgName,
        username: session.username,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to pull Apex metadata from Salesforce org.';
      res.status(500).json({ error: msg });
    }
  });

  app.get('/api/salesforce/logs', async (req: Request, res: Response) => {
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = getSalesforceSession(sid);
    if (!sid || !session) {
      res.status(401).json({ error: 'No active Salesforce org session. Connect Sandbox or Production first.' });
      return;
    }

    try {
      const logs = await pullLiveApexLogs(sid, session);
      res.json({ logs });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to retrieve ApexLog entries from Salesforce org.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/salesforce/execute-anonymous', async (req: Request, res: Response) => {
    if (
      !isAllowedRequestOrigin(req.headers.origin, {
        allowDirectLocalHttp: isDirectLocalHttpRequest(req),
      })
    ) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }

    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = getSalesforceSession(sid);
    if (!sid || !session) {
      res.status(401).json({ error: 'No active Salesforce org session. Connect Sandbox or Production first.' });
      return;
    }

    const { code } = req.body as { code?: unknown };
    if (typeof code !== 'string' || !code.trim()) {
      res.status(400).json({ error: 'Provide non-empty Anonymous Apex code to execute.' });
      return;
    }
    if (code.length > 32768) {
      res.status(400).json({ error: 'Anonymous Apex script exceeds 32 KB execution limit.' });
      return;
    }

    try {
      const result = await executeAnonymousLiveApex(sid, session, code);
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Salesforce Anonymous Apex execution failed.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/salesforce/deploy', async (req: Request, res: Response) => {
    if (
      !isAllowedRequestOrigin(req.headers.origin, {
        allowDirectLocalHttp: isDirectLocalHttpRequest(req),
      })
    ) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = getSalesforceSession(sid);
    if (!sid || !session) {
      res.status(401).json({ error: 'No active Salesforce org session. Connect Sandbox or Production first.' });
      return;
    }

    const { files, checkOnly } = req.body as {
      files?: Array<{ name?: string; kind?: string; code?: string }>;
      checkOnly?: boolean;
    };
    if (!Array.isArray(files) || files.length === 0) {
      res.status(400).json({ error: 'Provide at least one Apex file to deploy.' });
      return;
    }

    const sanitizedFiles = files
      .filter(
        (f): f is { name: string; kind: 'class' | 'trigger' | 'test'; code: string } =>
          Boolean(f && typeof f.name === 'string' && typeof f.code === 'string')
      )
      .map((f) => ({
        name: f.name,
        kind: (f.kind === 'trigger' ? 'trigger' : f.kind === 'test' ? 'test' : 'class') as
          | 'class'
          | 'trigger'
          | 'test',
        code: f.code,
      }));

    if (sanitizedFiles.length === 0) {
      res.status(400).json({ error: 'No valid Apex source files included in deploy payload.' });
      return;
    }

    try {
      const deployResult = await deployLiveApexMetadata(sid, session, sanitizedFiles, {
        checkOnly: Boolean(checkOnly),
      });
      res.json(deployResult);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Salesforce Tooling API deploy failed.';
      res.status(500).json({ error: msg });
    }
  });

  // 1. AI-powered Apex suggestions, refactoring, bulkification, and fast inline completion
  app.post('/api/apex/suggest', async (req: Request, res: Response) => {
    try {
      const { fileName, code, prompt, mode, diagnostics, workspaceContext } = req.body as {
        fileName?: string;
        code?: string;
        prompt?: string;
        mode?: 'autocomplete' | 'bulkify' | 'deep-audit' | 'refactor' | 'explain' | 'quick-fix';
        diagnostics?: Array<{ line: number; ruleId: string; message: string }>;
        workspaceContext?: Array<{ name: string; kind: string; code: string }>;
      };

      if (!code || typeof code !== 'string') {
        res.status(400).json({ error: 'Apex source code is required.' });
        return;
      }

      const ai = getAiClient();
      const activeMode = mode || 'bulkify';

      const useFastModel = activeMode === 'autocomplete';
      const useDeepThinking =
        activeMode === 'bulkify' || activeMode === 'deep-audit' || activeMode === 'refactor';

      const model = useFastModel
        ? 'gemini-3.5-flash-lite'
        : useDeepThinking
          ? 'gemini-4-carbon'
          : 'gemini-4-hydrogen';

      const diagnosticsText =
        diagnostics && diagnostics.length > 0
          ? diagnostics.map((d) => `Line ${d.line} [${d.ruleId}]: ${d.message}`).join('\n')
          : 'None detected by static linter.';

      const contextText =
        workspaceContext && workspaceContext.length > 0
          ? workspaceContext
              .slice(0, 4)
              .map((f) => `--- ${f.name} (${f.kind}) ---\n${f.code}`)
              .join('\n\n')
          : '';

      const userInstruction = `Target File: ${fileName || 'ApexClass.cls'}
Mode: ${activeMode}
Developer Request: ${prompt || 'Analyze, bulkify for Salesforce governor limits, enforce security (with sharing & WITH USER_MODE), and return improved Apex code.'}

Static Diagnostics:
${diagnosticsText}

Current Code:
\`\`\`apex
${code}
\`\`\`

${contextText ? `Related Workspace Files:\n${contextText}` : ''}`;

      const systemInstruction = `You are a Principal Salesforce Apex Architect.
Return strictly valid JSON matching the requested schema.
For code suggestions:
- Write clean, idiomatic Salesforce Apex (API v62.0+).
- Enforce bulkification (zero SOQL/DML inside loops, Set/Map patterns).
- Enforce CRUD/FLS security (with sharing / inherited sharing, WITH USER_MODE in SOQL, Database.AccessLevel.USER_MODE where appropriate).
- Preserve existing public method signatures unless the developer asks to change them.
- In "suggestedCode", return the complete updated Apex file ready to apply (do not wrap in markdown code fences).`;

      const config: Record<string, unknown> = {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: {
              type: Type.STRING,
              description: 'Concise technical summary of the recommendation and root-cause analysis.',
            },
            suggestedCode: {
              type: Type.STRING,
              description: 'Complete updated Apex file code without markdown fences.',
            },
            changes: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Specific bulleted code changes applied.',
            },
            governorImpact: {
              type: Type.STRING,
              description: 'Concrete impact on SOQL, DML, CPU, and heap governor limits.',
            },
          },
          required: ['summary', 'suggestedCode', 'changes', 'governorImpact'],
        },
      };

      if (useDeepThinking) {
        // High thinking on gemini-4-carbon; do NOT set maxOutputTokens
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.HIGH };
      }

      const response = await ai.models.generateContent({
        model,
        contents: userInstruction,
        config,
      });

      const rawText = (response.text || '{}').trim();
      const parsed = JSON.parse(rawText) as {
        summary: string;
        suggestedCode: string;
        changes: string[];
        governorImpact: string;
      };

      res.json({
        ...parsed,
        modelUsed: model,
      });
    } catch (err) {
      const { status, message } = extractUpstreamErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // 2. Automated Apex @isTest Class Generation (Deep Reasoning via gemini-4-carbon HIGH thinking)
  app.post('/api/apex/generate-tests', async (req: Request, res: Response) => {
    try {
      const { fileName, code, existingTestCode, focusPrompt } = req.body as {
        fileName?: string;
        code?: string;
        existingTestCode?: string;
        focusPrompt?: string;
      };

      if (!code || typeof code !== 'string') {
        res.status(400).json({ error: 'Target Apex class or trigger code is required.' });
        return;
      }

      const ai = getAiClient();
      const model = 'gemini-4-carbon';

      const baseClassName = (fileName || 'TargetClass.cls').replace(/\.(cls|trigger)$/i, '');
      const defaultTestName = `${baseClassName}Test`;

      const hasHttpCallout = /\bHttp(?:Request|Response)?\b|\.\s*setEndpoint\s*\(/i.test(code);
      const hasQueryLocator = /\bDatabase\.(?:Batchable|QueryLocator|getQueryLocator)\b/i.test(code);
      const stubRequirements: string[] = [];
      if (hasHttpCallout) {
        stubRequirements.push(
          'Include an inner @isTest class implementing HttpCalloutMock and register Test.setMock(HttpCalloutMock.class, ...) covering both 2xx success and non-2xx error handling.'
        );
      }
      if (hasQueryLocator) {
        stubRequirements.push(
          'Seed up to 200 records in @testSetup matching the Database.getQueryLocator filter, verify Database.QueryLocatorIterator.hasNext() on start(), and execute Database.executeBatch(..., 200) inside Test.startTest()/Test.stopTest().'
        );
      }

      const contents = `Target Apex File: ${fileName || 'TargetClass.cls'}
Desired Test Class Name: ${defaultTestName}
Developer Focus: ${focusPrompt || 'Achieve 95%+ line coverage including @testSetup, positive path, negative/exception path, null/empty guards, and a 200-record bulk governor test.'}
${stubRequirements.length > 0 ? `\nIntegration & Batch Stub Requirements:\n- ${stubRequirements.join('\n- ')}` : ''}

Source Code Under Test:
\`\`\`apex
${code}
\`\`\`

${existingTestCode ? `Existing Test Class:\n\`\`\`apex\n${existingTestCode}\n\`\`\`` : ''}`;

      const response = await ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction: `You are a Salesforce Apex Test Automation Engineer.
Generate a complete, compilable @isTest Apex test class using modern Salesforce Assert.* methods (Assert.areEqual, Assert.isTrue, Assert.isNotNull), @testSetup, Test.startTest()/Test.stopTest(), and a 200-record bulk test.
When HTTP callouts exist, always generate an HttpCalloutMock inner class and Test.setMock(HttpCalloutMock.class, ...).
When Database.Batchable or Database.QueryLocator exists, always test start()/Database.QueryLocator and Database.executeBatch(..., 200) with single-chunk test records.
Never use @isTest(SeeAllData=true).
Return valid JSON matching the schema, with raw Apex code in "testCode" (no markdown fences).`,
          thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              testClassName: {
                type: Type.STRING,
                description: 'Apex test class name without .cls extension.',
              },
              testCode: {
                type: Type.STRING,
                description: 'Complete @isTest Apex class code without markdown fences.',
              },
              testCases: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'List of test method scenarios covered.',
              },
              coverageNotes: {
                type: Type.STRING,
                description: 'Explanation of branches, exceptions, and governor checks covered.',
              },
            },
            required: ['testClassName', 'testCode', 'testCases', 'coverageNotes'],
          },
        },
      });

      const parsed = JSON.parse((response.text || '{}').trim()) as {
        testClassName: string;
        testCode: string;
        testCases: string[];
        coverageNotes: string;
      };

      res.json({
        ...parsed,
        modelUsed: model,
      });
    } catch (err) {
      const { status, message } = extractUpstreamErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // 3. Google Search Grounded Salesforce Apex Documentation & Release Notes Lookup
  app.post('/api/apex/docs-search', async (req: Request, res: Response) => {
    try {
      const { query, activeCodeSnippet } = req.body as {
        query?: string;
        activeCodeSnippet?: string;
      };

      if (!query || typeof query !== 'string' || !query.trim()) {
        res.status(400).json({ error: 'Search query is required.' });
        return;
      }

      const ai = getAiClient();
      const model = 'gemini-4-hydrogen';

      const prompt = `Salesforce Apex Developer Question: ${query.trim()}
${activeCodeSnippet ? `\nRelevant Apex Context:\n\`\`\`apex\n${activeCodeSnippet.slice(0, 1500)}\n\`\`\`` : ''}

Provide an accurate, up-to-date answer grounded in official Salesforce Apex Developer Guide and recent Salesforce release notes, including concise Apex syntax examples where helpful.`;

      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
        },
      });

      const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      const seenUris = new Set<string>();
      const sources: Array<{ title: string; uri: string }> = [];

      for (const chunk of chunks) {
        const uri = chunk.web?.uri;
        const title = chunk.web?.title;
        if (uri && !seenUris.has(uri)) {
          seenUris.add(uri);
          sources.push({
            title: title || uri,
            uri,
          });
        }
      }

      res.json({
        answer: response.text || 'No documentation summary returned.',
        sources,
        modelUsed: model,
      });
    } catch (err) {
      const { status, message } = extractUpstreamErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // 4. AI-powered SOQL Query Selectivity, Relationship & Table Scan Analyzer (gemini-4-carbon HIGH thinking)
  app.post('/api/apex/analyze-soql', async (req: Request, res: Response) => {
    try {
      const { soqlQuery, estimatedVolume, apexContext } = req.body as {
        soqlQuery?: string;
        estimatedVolume?: string;
        apexContext?: string;
      };

      if (!soqlQuery || typeof soqlQuery !== 'string' || !soqlQuery.trim()) {
        res.status(400).json({ error: 'A SOQL query string is required.' });
        return;
      }

      const ai = getAiClient();
      const model = 'gemini-4-carbon';

      const prompt = `Analyze this Salesforce SOQL query for Salesforce Query Optimizer selectivity, relationship query efficiency, and full table scan risks.

Estimated Table Volume: ${estimatedVolume || '500k+ records (Large Data Volume / LDV)'}
SOQL Query:
\`\`\`sql
${soqlQuery.trim()}
\`\`\`
${apexContext ? `\nSurrounding Apex Class Context:\n\`\`\`apex\n${apexContext.slice(0, 1800)}\n\`\`\`` : ''}

Evaluate:
1. Selective filter thresholds (standard/custom indexes, leading wildcards, negative operators != / NOT IN, null checks, OR branches, deterministic formula fields).
2. Relationship queries (child-to-parent dot traversal depth up to 5 levels, parent-to-child subqueries, join selectivity and heap/cursor limits).
3. Table scan risks and concrete LDV remediation (custom index candidates, skinny tables, date windowing, positive IN filters, WITH USER_MODE, LIMIT).
4. Provide a rewritten, optimized, selective SOQL query.`;

      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          systemInstruction: `You are a Salesforce Query Optimizer & Large Data Volume (LDV) Architect.
Return strictly valid JSON matching the requested schema.
For selectivityVerdict use exactly one of: "Selective", "Borderline", "Non-Selective".
For tableScanRisk use exactly one of: "Low", "Medium", "High".
In optimizedSoql, return clean, formatted SOQL (without brackets or markdown fences) enforcing selectivity and WITH USER_MODE.`,
          thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              selectivityVerdict: {
                type: Type.STRING,
                description: 'Exactly one of: Selective, Borderline, Non-Selective',
              },
              tableScanRisk: {
                type: Type.STRING,
                description: 'Exactly one of: Low, Medium, High',
              },
              estimatedPlanNote: {
                type: Type.STRING,
                description: 'Salesforce Query Optimizer leading operation and selectivity cost explanation.',
              },
              selectiveFilters: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    expression: { type: Type.STRING },
                    indexed: { type: Type.BOOLEAN },
                    reason: { type: Type.STRING },
                  },
                  required: ['expression', 'indexed', 'reason'],
                },
              },
              relationshipAnalysis: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    path: { type: Type.STRING },
                    kind: { type: Type.STRING },
                    note: { type: Type.STRING },
                  },
                  required: ['path', 'kind', 'note'],
                },
              },
              tableScanRisks: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              optimizedSoql: {
                type: Type.STRING,
                description: 'Rewritten selective SOQL query without markdown fences.',
              },
            },
            required: [
              'selectivityVerdict',
              'tableScanRisk',
              'estimatedPlanNote',
              'selectiveFilters',
              'relationshipAnalysis',
              'tableScanRisks',
              'optimizedSoql',
            ],
          },
        },
      });

      const parsed = JSON.parse((response.text || '{}').trim()) as {
        selectivityVerdict: 'Selective' | 'Borderline' | 'Non-Selective';
        tableScanRisk: 'Low' | 'Medium' | 'High';
        estimatedPlanNote: string;
        selectiveFilters: Array<{ expression: string; indexed: boolean; reason: string }>;
        relationshipAnalysis: Array<{ path: string; kind: string; note: string }>;
        tableScanRisks: string[];
        optimizedSoql: string;
      };

      res.json({
        ...parsed,
        modelUsed: model,
      });
    } catch (err) {
      const { status, message } = extractUpstreamErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // 5. AI-powered SOSL Cartesian Join, Text Search Cost & Input Binding Security Analyzer
  app.post('/api/apex/analyze-sosl', async (req: Request, res: Response) => {
    try {
      const { soslQuery, apexContext } = req.body as {
        soslQuery?: string;
        apexContext?: string;
      };

      if (!soslQuery || typeof soslQuery !== 'string' || !soslQuery.trim()) {
        res.status(400).json({ error: 'A SOSL query or Apex snippet is required.' });
        return;
      }

      const ai = getAiClient();
      const model = 'gemini-4-carbon';

      const prompt = `Analyze this Salesforce SOSL query or Apex search routine for:
1. Cartesian joins & combinatorial fan-out (unbounded multi-object RETURNING clauses, multi-branch OR wildcards across many SObjects, nested Apex loops over List<List<SObject>> result buckets, excessive parent dot-joins per returned object).
2. Expensive text searches (IN ALL FIELDS instead of NAME/EMAIL/PHONE FIELDS, leading * or ? wildcards, < 2 non-wildcard character tokens, missing per-object and overall LIMIT, SPELL_CORRECTION latency).
3. Unsafe user input binding & SOSL injection (unescaped string concatenation in Search.query(), String.escapeSingleQuotes without escaping SOSL metacharacters ?&|!{}[]()^~*:"'+-\\, missing WITH USER_MODE / WITH SECURITY_ENFORCED).

SOSL / Search Input:
\`\`\`apex
${soslQuery.trim()}
\`\`\`
${apexContext ? `\nSurrounding Apex Class Context:\n\`\`\`apex\n${apexContext.slice(0, 1800)}\n\`\`\`` : ''}`;

      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          systemInstruction: `You are a Salesforce Security & Search Scalability Architect.
Return strictly valid JSON matching the requested schema.
For cartesianRisk and injectionRisk use exactly one of: "Low", "Medium", "High".
For searchCostTier use exactly one of: "Optimal", "Moderate", "Expensive".
In optimizedSosl return a bounded, scoped static SOSL query using WITH USER_MODE.
In safeApexSnippet return secure Apex input sanitization (length guard + reserved SOSL character escaping + static [FIND :cleanTerm ...]) without markdown fences.`,
          thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              cartesianRisk: { type: Type.STRING },
              searchCostTier: { type: Type.STRING },
              injectionRisk: { type: Type.STRING },
              summaryNote: { type: Type.STRING },
              cartesianFindings: { type: Type.ARRAY, items: { type: Type.STRING } },
              expensiveSearchFindings: { type: Type.ARRAY, items: { type: Type.STRING } },
              bindingSecurityFindings: { type: Type.ARRAY, items: { type: Type.STRING } },
              optimizedSosl: { type: Type.STRING },
              safeApexSnippet: { type: Type.STRING },
            },
            required: [
              'cartesianRisk',
              'searchCostTier',
              'injectionRisk',
              'summaryNote',
              'cartesianFindings',
              'expensiveSearchFindings',
              'bindingSecurityFindings',
              'optimizedSosl',
              'safeApexSnippet',
            ],
          },
        },
      });

      const parsed = JSON.parse((response.text || '{}').trim()) as {
        cartesianRisk: 'Low' | 'Medium' | 'High';
        searchCostTier: 'Optimal' | 'Moderate' | 'Expensive';
        injectionRisk: 'Low' | 'Medium' | 'High';
        summaryNote: string;
        cartesianFindings: string[];
        expensiveSearchFindings: string[];
        bindingSecurityFindings: string[];
        optimizedSosl: string;
        safeApexSnippet: string;
      };

      res.json({
        ...parsed,
        modelUsed: model,
      });
    } catch (err) {
      const { status, message } = extractUpstreamErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // Vite middleware in development, static assets in production
  const isProd = process.env.NODE_ENV === 'production';
  const disableHmr = process.env.DISABLE_HMR === 'true';
  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        ...(disableHmr ? { hmr: false } : {}),
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  }

  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '0.0.0.0';
  httpServer.listen(port, host, () => {
    console.log(`ApexForge server listening on http://${host}:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ApexForge server:', err);
  process.exit(1);
});

import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';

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
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', hasApiKey: Boolean(process.env.GEMINI_API_KEY) });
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

  // Vite middleware in development, static assets in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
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
  app.listen(port, '0.0.0.0', () => {
    console.log(`ApexForge server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ApexForge server:', err);
  process.exit(1);
});

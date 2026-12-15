import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, FlaskConical, Globe, Layers, Plus, Wand2 } from 'lucide-react';
import {
  detectIntegrationPatterns,
  generateTestStubForTarget,
  INTEGRATION_SAMPLE_TEMPLATES,
} from '../lib/testStubGenerator';
import type { ApexFile, StubKind } from '../lib/apexTypes';

interface TestStubGeneratorPanelProps {
  files: ApexFile[];
  preselectedTargetId?: string | null;
  isGeneratingAi: boolean;
  onSaveStubAndRun: (stubFile: ApexFile, optionalTargetFile?: ApexFile) => void;
  onEnhanceStubWithAi: (targetFile: ApexFile, focusPrompt: string) => void;
}

export function TestStubGeneratorPanel({
  files,
  preselectedTargetId,
  isGeneratingAi,
  onSaveStubAndRun,
  onEnhanceStubWithAi,
}: TestStubGeneratorPanelProps) {
  const sourceFiles = useMemo(() => files.filter((f) => f.kind !== 'test'), [files]);

  const [selectedSourceKey, setSelectedSourceKey] = useState<string>(() => {
    if (preselectedTargetId) return `ws:${preselectedTargetId}`;
    const detectedWs = sourceFiles.find(
      (f) => detectIntegrationPatterns(f).recommendedStubKind !== null
    );
    if (detectedWs) return `ws:${detectedWs.id}`;
    return `sample:${INTEGRATION_SAMPLE_TEMPLATES[0].id}`;
  });

  useEffect(() => {
    if (preselectedTargetId) {
      setSelectedSourceKey(`ws:${preselectedTargetId}`);
    }
  }, [preselectedTargetId]);

  const selectedSource = useMemo(() => {
    if (selectedSourceKey.startsWith('sample:')) {
      const sampleId = selectedSourceKey.slice('sample:'.length);
      const found = INTEGRATION_SAMPLE_TEMPLATES.find((s) => s.id === sampleId);
      if (found) return { file: found.file, isSample: true };
    }
    const wsId = selectedSourceKey.startsWith('ws:')
      ? selectedSourceKey.slice('ws:'.length)
      : selectedSourceKey;
    const foundWs = sourceFiles.find((f) => f.id === wsId) || sourceFiles[0];
    if (foundWs) return { file: foundWs, isSample: false };
    return { file: INTEGRATION_SAMPLE_TEMPLATES[0].file, isSample: true };
  }, [selectedSourceKey, sourceFiles]);

  const detection = useMemo(
    () => detectIntegrationPatterns(selectedSource.file),
    [selectedSource.file]
  );

  const [stubKind, setStubKind] = useState<StubKind>(
    () => detection.recommendedStubKind || 'http-callout'
  );
  const [httpMethod, setHttpMethod] = useState<string>(
    () => detection.detectedHttpMethods[0] || 'POST'
  );
  const [endpointPattern, setEndpointPattern] = useState<string>(
    () => detection.detectedEndpoints[0] || 'callout:Billing_Gateway/v2/invoices'
  );
  const [httpStatusCode, setHttpStatusCode] = useState<number>(200);
  const [httpResponseBody, setHttpResponseBody] = useState<string>(
    '{"invoiceId":"INV-9001","status":"synced"}'
  );
  const [queryLocatorSObject, setQueryLocatorSObject] = useState<string>(
    () => detection.detectedQueryLocatorSObject || 'Account'
  );
  const [queryLocatorWhere, setQueryLocatorWhere] = useState<string>('AnnualRevenue != null');
  const [batchSize, setBatchSize] = useState<number>(200);
  const [includeNegativeCase, setIncludeNegativeCase] = useState<boolean>(true);
  const [copiedStub, setCopiedStub] = useState(false);

  // Sync detected hints whenever user picks a different source class or sample
  useEffect(() => {
    if (detection.recommendedStubKind) {
      setStubKind(detection.recommendedStubKind);
    }
    if (detection.detectedHttpMethods[0]) {
      setHttpMethod(detection.detectedHttpMethods[0]);
    }
    if (detection.detectedEndpoints[0]) {
      setEndpointPattern(detection.detectedEndpoints[0]);
    }
    if (detection.detectedQueryLocatorSObject) {
      setQueryLocatorSObject(detection.detectedQueryLocatorSObject);
    }
    if (detection.detectedQueryLocatorQuery) {
      const whereMatch = detection.detectedQueryLocatorQuery.match(
        /\bWHERE\s+([\s\S]+?)(?:\s+WITH\b|\s+ORDER\b|\s+LIMIT\b|$)/i
      );
      if (whereMatch) {
        setQueryLocatorWhere(whereMatch[1].trim());
      }
    }
  }, [selectedSource.file.id, detection]);

  const generatedStub = useMemo(
    () =>
      generateTestStubForTarget({
        targetClassName: detection.detectedClassName,
        stubKind,
        detection,
        httpMethod,
        endpointPattern,
        httpStatusCode,
        httpResponseBody,
        queryLocatorSObject,
        queryLocatorWhere,
        batchSize,
        includeNegativeCase,
      }),
    [
      detection,
      stubKind,
      httpMethod,
      endpointPattern,
      httpStatusCode,
      httpResponseBody,
      queryLocatorSObject,
      queryLocatorWhere,
      batchSize,
      includeNegativeCase,
    ]
  );

  const handleCopyStub = () => {
    navigator.clipboard?.writeText(generatedStub.stubCode);
    setCopiedStub(true);
    setTimeout(() => setCopiedStub(false), 1500);
  };

  const handleSaveAndRun = () => {
    const existingTargetInWorkspace = files.find(
      (f) =>
        f.kind !== 'test' &&
        f.name.toLowerCase() === selectedSource.file.name.toLowerCase()
    );
    const resolvedTargetFile = existingTargetInWorkspace || selectedSource.file;
    const testFile: ApexFile = {
      id: `${generatedStub.testClassName.toLowerCase()}-${Date.now()}`,
      name: `${generatedStub.testClassName}.cls`,
      kind: 'test',
      apiVersion: resolvedTargetFile.apiVersion || '62.0',
      targetFileId: resolvedTargetFile.id,
      code: generatedStub.stubCode,
      updatedAt: new Date().toISOString(),
    };
    onSaveStubAndRun(testFile, existingTargetInWorkspace ? undefined : selectedSource.file);
  };

  const handleEnhanceWithAi = () => {
    const focusParts = [
      `Target stub pattern: ${
        stubKind === 'http-callout'
          ? `HttpCalloutMock for ${httpMethod} ${endpointPattern} (status ${httpStatusCode})`
          : stubKind === 'query-locator'
            ? `Database.QueryLocator Batchable test for ${queryLocatorSObject} (chunk size ${batchSize})`
            : `Combined Database.QueryLocator (${queryLocatorSObject}) + HttpCalloutMock (${httpMethod} ${endpointPattern}) with Database.AllowsCallouts`
      }.`,
      `Include negative assertions and preserve Assert.* syntax.`,
    ];
    onEnhanceStubWithAi(selectedSource.file, focusParts.join(' '));
  };

  const showHttpControls = stubKind === 'http-callout' || stubKind === 'batch-with-callout';
  const showQueryLocatorControls =
    stubKind === 'query-locator' || stubKind === 'batch-with-callout';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left Configuration Column */}
      <div className="lg:col-span-5 space-y-4">
        {/* Source Target & Presets */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
          <div>
            <label
              htmlFor="stub-target-select"
              className="block text-xs font-semibold text-slate-900 dark:text-slate-100 mb-1.5"
            >
              Target Apex Class or Integration Template
            </label>
            <select
              id="stub-target-select"
              value={selectedSourceKey}
              onChange={(e) => setSelectedSourceKey(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
            >
              <optgroup label="Workspace Source Files">
                {sourceFiles.map((sf) => (
                  <option key={sf.id} value={`ws:${sf.id}`}>
                    {sf.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Integration & Batch Reference Templates">
                {INTEGRATION_SAMPLE_TEMPLATES.map((tpl) => (
                  <option key={tpl.id} value={`sample:${tpl.id}`}>
                    {tpl.label}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {INTEGRATION_SAMPLE_TEMPLATES.map((tpl) => {
              const active = selectedSourceKey === `sample:${tpl.id}`;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => setSelectedSourceKey(`sample:${tpl.id}`)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
                    active
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {tpl.kind === 'http-callout' ? 'Load Callout Sample' : 'Load Batch + Callout Sample'}
                </button>
              );
            })}
          </div>

          {/* Detected Patterns Bar */}
          <div className="p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-[11px] font-mono text-slate-600 dark:text-slate-400 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {detection.detectedClassName}
              </span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  detection.hasHttpCallout
                    ? 'text-sky-700 dark:text-sky-400 font-semibold'
                    : ''
                }
              >
                HttpCallout: {detection.hasHttpCallout ? 'Detected' : 'Manual'}
              </span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  detection.hasQueryLocator
                    ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                    : ''
                }
              >
                QueryLocator: {detection.hasQueryLocator ? detection.detectedQueryLocatorSObject : 'Manual'}
              </span>
            </div>
            {detection.detectedEndpoints.length > 0 && (
              <div className="truncate text-slate-500 dark:text-slate-400">
                Endpoint: {detection.detectedEndpoints[0]}
              </div>
            )}
          </div>
        </div>

        {/* Stub Builder Parameters */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
          <div>
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
              Stub Pattern Type
            </div>
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg">
              {(
                [
                  ['http-callout', 'HttpCalloutMock'],
                  ['query-locator', 'QueryLocator'],
                  ['batch-with-callout', 'Batch + Mock'],
                ] as Array<[StubKind, string]>
              ).map(([kind, label]) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => setStubKind(kind)}
                  className={`px-2 py-1.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                    stubKind === kind
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {showHttpControls && (
            <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <Globe className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                <span>HttpCalloutMock Response Setup</span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="stub-http-method"
                    className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    HTTP Method
                  </label>
                  <select
                    id="stub-http-method"
                    value={httpMethod}
                    onChange={(e) => setHttpMethod(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                  >
                    <option value="GET">GET</option>
                    <option value="POST">POST</option>
                    <option value="PUT">PUT</option>
                    <option value="PATCH">PATCH</option>
                    <option value="DELETE">DELETE</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="stub-http-status"
                    className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Mock Status Code
                  </label>
                  <select
                    id="stub-http-status"
                    value={httpStatusCode}
                    onChange={(e) => setHttpStatusCode(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                  >
                    <option value={200}>200 OK</option>
                    <option value={201}>201 Created</option>
                    <option value={204}>204 No Content</option>
                    <option value={400}>400 Bad Request</option>
                    <option value={500}>500 Server Error</option>
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="stub-endpoint-pattern"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                >
                  Expected Endpoint / Named Credential
                </label>
                <input
                  id="stub-endpoint-pattern"
                  type="text"
                  value={endpointPattern}
                  onChange={(e) => setEndpointPattern(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                />
              </div>

              <div>
                <label
                  htmlFor="stub-response-body"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                >
                  Mock JSON Payload
                </label>
                <textarea
                  id="stub-response-body"
                  rows={2}
                  value={httpResponseBody}
                  onChange={(e) => setHttpResponseBody(e.target.value)}
                  spellCheck={false}
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md resize-none"
                />
              </div>
            </div>
          )}

          {showQueryLocatorControls && (
            <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <Layers className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>Database.QueryLocator Fixture Setup</span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="stub-ql-sobject"
                    className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Queried SObject
                  </label>
                  <input
                    id="stub-ql-sobject"
                    type="text"
                    value={queryLocatorSObject}
                    onChange={(e) => setQueryLocatorSObject(e.target.value)}
                    placeholder="Account"
                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                  />
                </div>

                <div>
                  <label
                    htmlFor="stub-batch-size"
                    className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Batch Scope (1–200)
                  </label>
                  <input
                    id="stub-batch-size"
                    type="number"
                    min={1}
                    max={200}
                    value={batchSize}
                    onChange={(e) =>
                      setBatchSize(Math.max(1, Math.min(200, Number(e.target.value) || 200)))
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="stub-ql-where"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                >
                  QueryLocator WHERE Criteria Note
                </label>
                <input
                  id="stub-ql-where"
                  type="text"
                  value={queryLocatorWhere}
                  onChange={(e) => setQueryLocatorWhere(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md"
                />
              </div>
            </div>
          )}

          <label className="flex items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includeNegativeCase}
              onChange={(e) => setIncludeNegativeCase(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-700 text-sky-600 focus:ring-sky-600"
            />
            <span>
              {stubKind === 'query-locator'
                ? 'Include empty batch scope guard test'
                : 'Include HTTP 500 error-path fallback test'}
            </span>
          </label>
        </div>
      </div>

      {/* Right Preview Column */}
      <div className="lg:col-span-7 space-y-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <FlaskConical
                className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0"
                aria-hidden="true"
              />
              <span className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                {generatedStub.testClassName}.cls
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopyStub}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap"
              >
                {copiedStub ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{copiedStub ? 'Copied' : 'Copy Stub'}</span>
              </button>

              <button
                type="button"
                disabled={isGeneratingAi}
                onClick={handleEnhanceWithAi}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 hover:bg-sky-50 dark:hover:bg-sky-950/60 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap"
              >
                <Wand2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isGeneratingAi ? 'Enhancing...' : 'AI Deepen Stub'}</span>
              </button>

              <button
                type="button"
                onClick={handleSaveAndRun}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {selectedSource.isSample
                    ? 'Save Class + Stub & Run'
                    : 'Save Stub & Run'}
                </span>
              </button>
            </div>
          </div>

          {/* Key Guarantees */}
          <div className="px-4 py-3 bg-slate-50/70 dark:bg-slate-950/50 border-b border-slate-200 dark:border-slate-800">
            <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-400 list-disc pl-4">
              {generatedStub.notes.map((note, idx) => (
                <li key={idx}>{note}</li>
              ))}
            </ul>
          </div>

          {/* Code Output */}
          <pre className="p-4 text-xs font-mono leading-relaxed text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-950 overflow-auto max-h-[480px]">
            {generatedStub.stubCode}
          </pre>
        </div>
      </div>
    </div>
  );
}

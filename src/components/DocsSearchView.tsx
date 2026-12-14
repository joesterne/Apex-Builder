import { useState } from 'react';
import { ExternalLink, Loader2, Search } from 'lucide-react';
import type { ApexFile, DocsSearchResponse } from '../lib/apexTypes';

interface DocsSearchViewProps {
  activeFile: ApexFile;
}

const SUGGESTED_TOPICS = [
  {
    label: 'SOQL WITH USER_MODE',
    query: 'SOQL WITH USER_MODE vs WITH SECURITY_ENFORCED best practices',
  },
  {
    label: 'Apex Assert Class',
    query: 'Salesforce Apex Assert class methods vs System.assertEquals',
  },
  {
    label: 'Database.insert User Mode',
    query: 'Database.insert AccessLevel.USER_MODE partial success handling',
  },
  {
    label: 'Trigger Recursion Pattern',
    query: 'Apex Trigger framework recursion prevention best practices',
  },
];

export function DocsSearchView({ activeFile }: DocsSearchViewProps) {
  const [query, setQuery] = useState('');
  const [includeActiveContext, setIncludeActiveContext] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DocsSearchResponse | null>(null);

  const executeSearch = async (searchQuery: string) => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setError('Enter a Salesforce Apex topic or error message to search.');
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/apex/docs-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: trimmed,
          activeCodeSnippet: includeActiveContext ? activeFile.code : undefined,
        }),
      });
      const data = (await res.json()) as DocsSearchResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to query Salesforce documentation.');
      }
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search request failed.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    executeSearch(query);
  };

  return (
    <main className="flex-1 overflow-y-auto p-6 bg-slate-50 dark:bg-slate-950">
      <div className="max-w-4xl mx-auto space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
            Salesforce Apex Documentation Search
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Search live Salesforce Apex Developer Guide references, release notes, and governor limit
            specifications with verified source links.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3"
        >
          <div className="flex flex-col sm:flex-row gap-2">
            <label htmlFor="apex-docs-query" className="sr-only">
              Search Salesforce Apex docs
            </label>
            <input
              id="apex-docs-query"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. How does Database.insert(records, false, AccessLevel.USER_MODE) behave?"
              className="flex-1 px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
            />
            <button
              type="submit"
              disabled={isLoading}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {isLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Search className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{isLoading ? 'Searching...' : 'Search Docs'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                checked={includeActiveContext}
                onChange={(e) => setIncludeActiveContext(e.target.checked)}
                className="rounded border-slate-300 text-sky-600 focus:ring-sky-600"
              />
              <span>Include {activeFile.name} as context</span>
            </label>

            <div className="flex flex-wrap gap-1.5">
              {SUGGESTED_TOPICS.map((topic) => (
                <button
                  key={topic.label}
                  type="button"
                  onClick={() => {
                    setQuery(topic.query);
                    executeSearch(topic.query);
                  }}
                  className="px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap"
                >
                  {topic.label}
                </button>
              ))}
            </div>
          </div>
        </form>

        {error && (
          <div
            role="alert"
            className="p-4 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-xl"
          >
            {error}
          </div>
        )}

        {isLoading && (
          <div className="p-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3">
            <div className="h-4 w-1/2 bg-slate-200 dark:bg-slate-800 rounded animate-pulse" />
            <div className="h-3 w-full bg-slate-200 dark:bg-slate-800 rounded animate-pulse" />
            <div className="h-3 w-4/5 bg-slate-200 dark:bg-slate-800 rounded animate-pulse" />
            <div className="h-3 w-3/4 bg-slate-200 dark:bg-slate-800 rounded animate-pulse" />
          </div>
        )}

        {!isLoading && result && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Grounded Answer</span>
              <span className="font-mono">{result.modelUsed} · Google Search</span>
            </div>

            <div className="prose prose-sm dark:prose-invert max-w-none text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed text-sm">
              {result.answer}
            </div>

            {result.sources.length > 0 && (
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                <h2 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  Verified Reference Sources
                </h2>
                <ul className="space-y-1.5">
                  {result.sources.map((src) => (
                    <li key={src.uri}>
                      <a
                        href={src.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs text-sky-700 dark:text-sky-400 hover:underline"
                      >
                        <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span>{src.title}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
}

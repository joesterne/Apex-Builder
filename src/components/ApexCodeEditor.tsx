import { memo, useMemo, useRef } from 'react';
import { Check, Code2, X } from 'lucide-react';
import { tokenizeApexLine } from '../lib/apexHighlighter';
import type { ApexDiagnostic, ApexFile } from '../lib/apexTypes';

interface ApexCodeEditorProps {
  file: ApexFile;
  diagnostics: ApexDiagnostic[];
  activeLine: number | null;
  coveredLines?: number[];
  uncoveredLines?: number[];
  pendingSuggestion: {
    summary: string;
    suggestedCode: string;
    modelUsed: string;
  } | null;
  onChangeCode: (nextCode: string) => void;
  onFormatCode: () => void;
  onApplySuggestion: () => void;
  onDiscardSuggestion: () => void;
}

const TOKEN_CLASSES: Record<string, string> = {
  keyword: 'text-sky-700 dark:text-sky-400 font-medium',
  type: 'text-teal-700 dark:text-teal-300',
  annotation: 'text-amber-700 dark:text-amber-300',
  soql: 'text-indigo-700 dark:text-indigo-300 font-semibold',
  string: 'text-emerald-700 dark:text-emerald-300',
  comment: 'text-slate-400 dark:text-slate-500 italic',
  number: 'text-orange-700 dark:text-orange-300',
  plain: 'text-slate-800 dark:text-slate-200',
};

export const ApexCodeEditor = memo(function ApexCodeEditor({
  file,
  diagnostics,
  activeLine,
  coveredLines = [],
  uncoveredLines = [],
  pendingSuggestion,
  onChangeCode,
  onFormatCode,
  onApplySuggestion,
  onDiscardSuggestion,
}: ApexCodeEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const preRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

  const lines = useMemo(() => file.code.split(/\r?\n/), [file.code]);
  const tokenizedLines = useMemo(() => lines.map(tokenizeApexLine), [lines]);
  const coveredSet = useMemo(() => new Set(coveredLines), [coveredLines]);
  const uncoveredSet = useMemo(() => new Set(uncoveredLines), [uncoveredLines]);

  const diagByLine = useMemo(() => {
    const map = new Map<number, ApexDiagnostic>();
    for (const d of diagnostics) {
      const existing = map.get(d.line);
      if (!existing || d.severity === 'error') {
        map.set(d.line, d);
      }
    }
    return map;
  }, [diagnostics]);

  const syncScroll = () => {
    if (!textareaRef.current) return;
    const { scrollTop, scrollLeft } = textareaRef.current;
    if (preRef.current) {
      preRef.current.scrollTop = scrollTop;
      preRef.current.scrollLeft = scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = scrollTop;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const nextValue = file.code.slice(0, start) + '    ' + file.code.slice(end);
      onChangeCode(nextValue);
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.selectionStart = start + 4;
          textareaRef.current.selectionEnd = start + 4;
        }
      });
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      onFormatCode();
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-white dark:bg-slate-950">
      {/* Editor Sub-header */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2 bg-slate-50/70 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 min-w-0">
          <span className="font-mono font-medium text-slate-900 dark:text-slate-100 truncate">
            {file.name}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums whitespace-nowrap">API v{file.apiVersion}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums whitespace-nowrap">{lines.length} lines</span>
        </div>

        <button
          type="button"
          onClick={onFormatCode}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded transition-colors whitespace-nowrap shrink-0"
        >
          <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Format Apex</span>
        </button>
      </div>

      {/* Pending AI Suggestion Banner */}
      {pendingSuggestion && (
        <div
          role="region"
          aria-label="AI suggested code preview"
          className="px-4 py-3 bg-sky-50 dark:bg-sky-950/40 border-b border-sky-200 dark:border-sky-800 flex flex-col gap-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-800 dark:text-slate-200">
              <span className="font-semibold">Proposed Refactor:</span> {pendingSuggestion.summary}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onDiscardSuggestion}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Discard</span>
              </button>
              <button
                type="button"
                onClick={onApplySuggestion}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md"
              >
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Apply Suggestion</span>
              </button>
            </div>
          </div>
          <pre className="max-h-40 overflow-auto p-3 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded text-slate-800 dark:text-slate-200">
            {pendingSuggestion.suggestedCode}
          </pre>
        </div>
      )}

      {/* Main Editor Surface */}
      <div className="relative flex-1 flex min-h-[280px] overflow-hidden">
        {/* Line Numbers & Coverage/Diagnostic Gutter */}
        <div
          ref={gutterRef}
          aria-hidden="true"
          className="w-14 shrink-0 py-3 bg-slate-50 dark:bg-slate-900/50 border-r border-slate-200 dark:border-slate-800 select-none overflow-hidden font-mono text-xs leading-6 text-right"
        >
          {lines.map((_, idx) => {
            const lineNum = idx + 1;
            const diag = diagByLine.get(lineNum);
            const isCovered = coveredSet.has(lineNum);
            const isUncovered = uncoveredSet.has(lineNum);
            const isFocused = activeLine === lineNum;

            return (
              <div
                key={lineNum}
                className={`px-2 flex items-center justify-end gap-1.5 h-6 ${
                  isFocused ? 'bg-sky-100/70 dark:bg-sky-900/40 font-semibold' : ''
                }`}
              >
                <span
                  className={`w-1.5 h-4 rounded-xs ${
                    diag?.severity === 'error'
                      ? 'bg-red-600'
                      : diag?.severity === 'warning'
                        ? 'bg-amber-500'
                        : isCovered
                          ? 'bg-emerald-500'
                          : isUncovered
                            ? 'bg-rose-400'
                            : 'bg-transparent'
                  }`}
                />
                <span className="text-slate-400 dark:text-slate-500 tabular-nums">{lineNum}</span>
              </div>
            );
          })}
        </div>

        {/* Highlighted Overlay + Accessible Textarea */}
        <div className="relative flex-1 min-w-0 overflow-hidden">
          <pre
            ref={preRef}
            aria-hidden="true"
            className="absolute inset-0 m-0 py-3 px-4 font-mono text-xs leading-6 whitespace-pre overflow-hidden pointer-events-none"
          >
            {tokenizedLines.map((tokens, idx) => {
              const lineNum = idx + 1;
              const isFocused = activeLine === lineNum;
              return (
                <div
                  key={lineNum}
                  className={`h-6 ${
                    isFocused ? 'bg-sky-50 dark:bg-sky-950/30' : ''
                  }`}
                >
                  {tokens.length === 0 ? ' ' : tokens.map((tok, tIdx) => (
                    <span key={tIdx} className={TOKEN_CLASSES[tok.type] || TOKEN_CLASSES.plain}>
                      {tok.text}
                    </span>
                  ))}
                </div>
              );
            })}
          </pre>

          <textarea
            ref={textareaRef}
            aria-label={`Apex code editor for ${file.name}`}
            value={file.code}
            onChange={(e) => onChangeCode(e.target.value)}
            onScroll={syncScroll}
            onKeyDown={handleKeyDown}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            className="relative z-10 w-full h-full py-3 px-4 font-mono text-xs leading-6 bg-transparent text-transparent caret-slate-900 dark:caret-slate-100 resize-none focus:outline-none whitespace-pre overflow-auto selection:bg-sky-500/25"
          />
        </div>
      </div>
    </div>
  );
});

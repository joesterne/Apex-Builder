import type { ApexFile } from './apexTypes';

interface CachedEntry<T> {
  code: string;
  kind: ApexFile['kind'];
  name: string;
  value: T;
}

export interface FileAnalysisCache<T> {
  getOrCompute: (file: ApexFile, compute: (file: ApexFile) => T) => T;
}

const MAX_SECONDARY_CACHE_ENTRIES = 64;

/**
 * Memoizes deterministic per-file pure analyses (ASTs, diagnostics, bulkification, query extraction).
 * Uses a fast WeakMap keyed by object identity first, plus a bounded key fallback so shallow-cloned
 * ApexFile objects with identical source code also avoid redundant re-parsing.
 */
export function createFileAnalysisCache<T>(): FileAnalysisCache<T> {
  const byRef = new WeakMap<ApexFile, CachedEntry<T>>();
  const byIdentity = new Map<string, CachedEntry<T>>();

  return {
    getOrCompute(file: ApexFile, compute: (f: ApexFile) => T): T {
      const refCached = byRef.get(file);
      if (
        refCached &&
        refCached.code === file.code &&
        refCached.kind === file.kind &&
        refCached.name === file.name
      ) {
        return refCached.value;
      }

      const key = `${file.id}\0${file.kind}\0${file.name}`;
      const idCached = byIdentity.get(key);
      if (
        idCached &&
        idCached.code === file.code &&
        idCached.kind === file.kind &&
        idCached.name === file.name
      ) {
        // Refresh insertion order for LRU eviction and populate ref cache
        byIdentity.delete(key);
        byIdentity.set(key, idCached);
        byRef.set(file, idCached);
        return idCached.value;
      }

      const value = compute(file);
      const entry: CachedEntry<T> = {
        code: file.code,
        kind: file.kind,
        name: file.name,
        value,
      };
      byRef.set(file, entry);

      if (byIdentity.size >= MAX_SECONDARY_CACHE_ENTRIES) {
        const oldestKey = byIdentity.keys().next().value;
        if (oldestKey !== undefined) {
          byIdentity.delete(oldestKey);
        }
      }
      byIdentity.set(key, entry);
      return value;
    },
  };
}

/**
 * Computes the 1-based line number at `index` in `text` without slicing substrings or splitting arrays.
 */
export function countLinesBefore(text: string, index: number): number {
  const limit = Math.min(index, text.length);
  let line = 1;
  for (let i = 0; i < limit; i++) {
    if (text.charCodeAt(i) === 10) {
      line += 1;
    }
  }
  return line;
}

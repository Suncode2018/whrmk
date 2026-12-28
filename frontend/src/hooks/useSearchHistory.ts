import { useCallback, useEffect, useMemo, useState } from 'react';

export interface SearchHistoryItem {
  query: string;
  resultCount?: number;
  pinned: boolean;
  lastUsedAt: number;
}

const MAX_HISTORY_ITEMS = 12;
const PREFIX_REPLACE_WINDOW_MS = 8000;

function readStorage(key: string): SearchHistoryItem[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (it): it is SearchHistoryItem =>
          it &&
          typeof it === 'object' &&
          typeof it.query === 'string' &&
          it.query.trim().length >= 2 &&
          typeof it.lastUsedAt === 'number'
      )
      .map((it) => ({
        query: it.query.trim().slice(0, 120),
        resultCount: typeof it.resultCount === 'number' ? it.resultCount : undefined,
        pinned: Boolean(it.pinned),
        lastUsedAt: it.lastUsedAt,
      }));
  } catch {
    return [];
  }
}

function writeStorage(key: string, items: SearchHistoryItem[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Ignore storage quota or private-mode errors gracefully
  }
}

function sortAndTrim(items: SearchHistoryItem[]): SearchHistoryItem[] {
  const pinned = items
    .filter((i) => i.pinned)
    .sort((a, b) => b.lastUsedAt - a.lastUsedAt);
  const unpinned = items
    .filter((i) => !i.pinned)
    .sort((a, b) => b.lastUsedAt - a.lastUsedAt);
  return [...pinned, ...unpinned].slice(0, MAX_HISTORY_ITEMS);
}

export function filterHistoryItems(
  items: SearchHistoryItem[],
  currentQuery: string
): SearchHistoryItem[] {
  const q = currentQuery.trim().toLowerCase();
  if (!q) return items;
  return items.filter((it) => it.query.toLowerCase().includes(q));
}

export function useSearchHistory(
  scope: 'products' | 'inventory' | 'suppliers',
  username?: string | null
) {
  const storageKey = useMemo(
    () => `whrmk_search_history:${scope}:${(username || 'guest').toLowerCase()}`,
    [scope, username]
  );

  const [items, setItems] = useState<SearchHistoryItem[]>(() => readStorage(storageKey));

  useEffect(() => {
    setItems(readStorage(storageKey));
  }, [storageKey]);

  const commit = useCallback(
    (updater: (prev: SearchHistoryItem[]) => SearchHistoryItem[]) => {
      setItems((prev) => {
        const next = sortAndTrim(updater(prev));
        writeStorage(storageKey, next);
        return next;
      });
    },
    [storageKey]
  );

  const recordSearch = useCallback(
    (rawQuery: string, resultCount?: number) => {
      const cleaned = rawQuery.trim().slice(0, 120);
      if (cleaned.length < 2) return;
      if (resultCount !== undefined && resultCount <= 0) return;

      const low = cleaned.toLowerCase();
      const now = Date.now();

      commit((prev) => {
        const existing = prev.find((it) => it.query.toLowerCase() === low);
        const withoutDup = prev.filter((it) => it.query.toLowerCase() !== low);

        // Replace very recent partial prefix typing (e.g., "PRETTY" -> "PRETTY GIRL")
        const withoutRecentPrefix = withoutDup.filter((it) => {
          if (it.pinned) return true;
          const itLow = it.query.toLowerCase();
          const isRecent = now - it.lastUsedAt <= PREFIX_REPLACE_WINDOW_MS;
          return !(isRecent && low.startsWith(itLow) && itLow.length < low.length);
        });

        return [
          {
            query: cleaned,
            resultCount: resultCount ?? existing?.resultCount,
            pinned: existing ? existing.pinned : false,
            lastUsedAt: now,
          },
          ...withoutRecentPrefix,
        ];
      });
    },
    [commit]
  );

  const togglePin = useCallback(
    (query: string) => {
      const low = query.trim().toLowerCase();
      commit((prev) =>
        prev.map((it) =>
          it.query.toLowerCase() === low ? { ...it, pinned: !it.pinned } : it
        )
      );
    },
    [commit]
  );

  const removeItem = useCallback(
    (query: string) => {
      const low = query.trim().toLowerCase();
      commit((prev) => prev.filter((it) => it.query.toLowerCase() !== low));
    },
    [commit]
  );

  const clearHistory = useCallback(() => {
    commit((prev) => {
      const hasUnpinned = prev.some((it) => !it.pinned);
      // First click clears unpinned only; if only pinned remain, clears all
      return hasUnpinned ? prev.filter((it) => it.pinned) : [];
    });
  }, [commit]);

  return {
    items,
    recordSearch,
    togglePin,
    removeItem,
    clearHistory,
  };
}

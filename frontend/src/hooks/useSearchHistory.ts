import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import type { SearchHistoryEntry, SearchHistoryScope } from '../types';

export type SearchHistoryItem = SearchHistoryEntry;

export const SEARCH_HISTORY_SCOPES: SearchHistoryScope[] = [
  'products',
  'inventory',
  'suppliers',
  'clients',
  'receiving',
  'ledger',
  'orders',
];

const MAX_HISTORY_ITEMS = 12;
const PREFIX_REPLACE_WINDOW_MS = 8000;
const NOOP_SYNC_WINDOW_MS = 60_000;
const SEARCH_HISTORY_EVENT = 'whrmk:search-history-updated';

function getStorageKey(scope: SearchHistoryScope, username?: string | null): string {
  return `whrmk_search_history:${scope}:${(username || 'guest').toLowerCase()}`;
}

function readStorage(key: string): SearchHistoryItem[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (it): it is SearchHistoryItem =>
          Boolean(it) &&
          typeof it === 'object' &&
          typeof it.query === 'string' &&
          it.query.trim().length >= 2 &&
          typeof it.lastUsedAt === 'number' &&
          Number.isFinite(it.lastUsedAt)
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

export function readAllLocalSearchHistory(
  username?: string | null
): Partial<Record<SearchHistoryScope, SearchHistoryItem[]>> {
  const out: Partial<Record<SearchHistoryScope, SearchHistoryItem[]>> = {};
  for (const scope of SEARCH_HISTORY_SCOPES) {
    const list = sortAndTrim(readStorage(getStorageKey(scope, username)));
    if (list.length > 0) {
      out[scope] = list;
    }
  }
  return out;
}

export function applyServerSearchHistory(
  username: string | null | undefined,
  serverMap: Partial<Record<SearchHistoryScope, SearchHistoryItem[]>>
): void {
  for (const scope of SEARCH_HISTORY_SCOPES) {
    if (!Object.prototype.hasOwnProperty.call(serverMap, scope)) continue;
    const rawList = serverMap[scope];
    if (!Array.isArray(rawList)) continue;
    const key = getStorageKey(scope, username);
    const normalized = sortAndTrim(
      rawList
        .filter(
          (it): it is SearchHistoryItem =>
            Boolean(it) &&
            typeof it === 'object' &&
            typeof it.query === 'string' &&
            it.query.trim().length >= 2 &&
            typeof it.lastUsedAt === 'number' &&
            Number.isFinite(it.lastUsedAt)
        )
        .map((it) => ({
          query: it.query.trim().slice(0, 120),
          resultCount: typeof it.resultCount === 'number' ? it.resultCount : undefined,
          pinned: Boolean(it.pinned),
          lastUsedAt: it.lastUsedAt,
        }))
    );
    const current = readStorage(key);
    if (JSON.stringify(current) === JSON.stringify(normalized)) continue;
    writeStorage(key, normalized);
    window.dispatchEvent(new CustomEvent(SEARCH_HISTORY_EVENT, { detail: { key } }));
  }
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
  scope: SearchHistoryScope,
  username?: string | null
) {
  const { user, updateUiPreferences } = useAuth();
  const isLoggedIn = Boolean(user);
  const storageKey = useMemo(
    () => getStorageKey(scope, username),
    [scope, username]
  );

  const [items, setItems] = useState<SearchHistoryItem[]>(() => readStorage(storageKey));

  useEffect(() => {
    setItems(readStorage(storageKey));
  }, [storageKey]);

  useEffect(() => {
    const handleCustom = (ev: Event) => {
      const detail = (ev as CustomEvent<{ key?: string }>).detail;
      if (!detail || detail.key === storageKey) {
        setItems(readStorage(storageKey));
      }
    };
    const handleStorage = (ev: StorageEvent) => {
      if (ev.key === storageKey || ev.key === null) {
        setItems(readStorage(storageKey));
      }
    };
    window.addEventListener(SEARCH_HISTORY_EVENT, handleCustom);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(SEARCH_HISTORY_EVENT, handleCustom);
      window.removeEventListener('storage', handleStorage);
    };
  }, [storageKey]);

  const commit = useCallback(
    (updater: (prev: SearchHistoryItem[]) => SearchHistoryItem[]) => {
      const prev = readStorage(storageKey);
      const next = sortAndTrim(updater(prev));
      writeStorage(storageKey, next);
      setItems(next);
      window.dispatchEvent(
        new CustomEvent(SEARCH_HISTORY_EVENT, { detail: { key: storageKey } })
      );
      if (isLoggedIn) {
        void updateUiPreferences({ search_history: { [scope]: next } });
      }
    },
    [storageKey, isLoggedIn, scope, updateUiPreferences]
  );

  const recordSearch = useCallback(
    (rawQuery: string, resultCount?: number) => {
      const cleaned = rawQuery.trim().slice(0, 120);
      if (cleaned.length < 2) return;
      if (resultCount !== undefined && resultCount <= 0) return;

      const low = cleaned.toLowerCase();
      const now = Date.now();
      const current = readStorage(storageKey);
      const firstUnpinned = current.find((it) => !it.pinned);
      const exactTop = current[0];
      const matchesTop =
        (exactTop && exactTop.query.toLowerCase() === low) ||
        (firstUnpinned && firstUnpinned.query.toLowerCase() === low && exactTop?.pinned);
      if (matchesTop) {
        const ref = exactTop && exactTop.query.toLowerCase() === low ? exactTop : firstUnpinned!;
        const sameCount =
          resultCount === undefined || ref.resultCount === resultCount;
        if (sameCount && now - ref.lastUsedAt < NOOP_SYNC_WINDOW_MS) {
          return;
        }
      }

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
    [commit, storageKey]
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

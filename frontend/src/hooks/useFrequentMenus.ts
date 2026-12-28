import { useCallback, useEffect, useMemo, useState } from 'react';
import type { NavItem } from '../config/navItems';
import { useAuth } from '../context/AuthContext';

export interface MenuUsageRecord {
  to: string;
  count: number;
  lastUsedAt: number;
  pinned: boolean;
  pinnedAt?: number | null;
}

export interface RankedNavItem extends NavItem {
  count: number;
  lastUsedAt: number | null;
  pinned: boolean;
  pinnedAt: number | null;
  pinOrder: number | null;
  score: number;
}

const UPDATE_EVENT = 'whrmk:menu-usage-updated';
const DEDUP_WINDOW_MS = 3000;
const DAY_MS = 24 * 60 * 60 * 1000;

let lastRecorded: { key: string; to: string; at: number } | null = null;

function getStorageKey(username?: string | null): string {
  return `whrmk_menu_usage:${(username || 'guest').toLowerCase()}`;
}

function readUsage(key: string): Record<string, MenuUsageRecord> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, MenuUsageRecord> = {};
    for (const [to, val] of Object.entries(parsed)) {
      if (!val || typeof val !== 'object') continue;
      const rec = val as Partial<MenuUsageRecord>;
      out[to] = {
        to,
        count: typeof rec.count === 'number' && Number.isFinite(rec.count) && rec.count >= 0 ? rec.count : 0,
        lastUsedAt:
          typeof rec.lastUsedAt === 'number' && Number.isFinite(rec.lastUsedAt) && rec.lastUsedAt >= 0
            ? rec.lastUsedAt
            : 0,
        pinned: Boolean(rec.pinned),
        pinnedAt:
          typeof rec.pinnedAt === 'number' && Number.isFinite(rec.pinnedAt) && rec.pinnedAt > 0
            ? rec.pinnedAt
            : null,
      };
    }
    return out;
  } catch {
    return {};
  }
}

function writeUsage(key: string, map: Record<string, MenuUsageRecord>): void {
  try {
    localStorage.setItem(key, JSON.stringify(map));
  } catch {
    // Ignore storage quota or private-mode errors gracefully
  }
  window.dispatchEvent(new CustomEvent(UPDATE_EVENT, { detail: { key } }));
}

function extractPinnedOrder(map: Record<string, MenuUsageRecord>): string[] {
  return Object.values(map)
    .filter((rec) => rec.pinned)
    .sort((a, b) => {
      const aPin = a.pinnedAt && a.pinnedAt > 0 ? a.pinnedAt : Number.MAX_SAFE_INTEGER;
      const bPin = b.pinnedAt && b.pinnedAt > 0 ? b.pinnedAt : Number.MAX_SAFE_INTEGER;
      if (aPin !== bPin) return aPin - bPin;
      return a.to.localeCompare(b.to);
    })
    .map((rec) => rec.to);
}

export function getLocalPinnedOrder(username: string | null | undefined): string[] {
  return extractPinnedOrder(readUsage(getStorageKey(username)));
}

export function applyServerPinnedMenus(
  username: string | null | undefined,
  pinnedPaths: string[]
): void {
  const key = getStorageKey(username);
  const current = readUsage(key);
  const existingOrder = extractPinnedOrder(current);
  const sameOrder =
    existingOrder.length === pinnedPaths.length &&
    existingOrder.every((path, idx) => path === pinnedPaths[idx]);
  if (sameOrder) return;

  const next: Record<string, MenuUsageRecord> = {};
  for (const [to, rec] of Object.entries(current)) {
    next[to] = {
      ...rec,
      pinned: false,
      pinnedAt: null,
    };
  }
  const base = Date.now();
  pinnedPaths.forEach((path, idx) => {
    const existing = next[path];
    next[path] = {
      to: path,
      count: existing?.count || 0,
      lastUsedAt: existing?.lastUsedAt || 0,
      pinned: true,
      pinnedAt: base + idx,
    };
  });
  writeUsage(key, next);
}

export function computeFrecencyScore(
  rec: Pick<MenuUsageRecord, 'count' | 'lastUsedAt'>,
  now: number
): number {
  if (rec.count <= 0) return 0;
  const ageMs = Math.max(0, now - rec.lastUsedAt);
  let multiplier = 0.6;
  if (ageMs <= DAY_MS) {
    multiplier = 2.0;
  } else if (ageMs <= 7 * DAY_MS) {
    multiplier = 1.4;
  } else if (ageMs <= 30 * DAY_MS) {
    multiplier = 1.0;
  }
  return rec.count * multiplier;
}

export function recordMenuVisit(username: string | null | undefined, to: string): void {
  if (!to || to === '/') return;
  const key = getStorageKey(username);
  const now = Date.now();
  if (
    lastRecorded &&
    lastRecorded.key === key &&
    lastRecorded.to === to &&
    now - lastRecorded.at < DEDUP_WINDOW_MS
  ) {
    return;
  }
  lastRecorded = { key, to, at: now };

  const current = readUsage(key);
  const existing = current[to];
  current[to] = {
    to,
    count: (existing?.count || 0) + 1,
    lastUsedAt: now,
    pinned: existing?.pinned || false,
    pinnedAt: existing?.pinned ? (existing.pinnedAt ?? null) : null,
  };
  writeUsage(key, current);
}

export function formatRelativeVisit(ts: number | null): string {
  if (!ts || ts <= 0) return '';
  const diffMs = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'เมื่อสักครู่';
  if (mins < 60) return `${mins} นาทีที่แล้ว`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} ชม. ที่แล้ว`;
  const days = Math.floor(hours / 24);
  return `${days} วันที่แล้ว`;
}

export function useFrequentMenus(
  username: string | null | undefined,
  allowedMenus: NavItem[]
) {
  const { user, updateUiPreferences } = useAuth();
  const isLoggedIn = Boolean(user);
  const storageKey = useMemo(() => getStorageKey(username), [username]);
  const [usageMap, setUsageMap] = useState<Record<string, MenuUsageRecord>>(() =>
    readUsage(storageKey)
  );

  const syncPinsFromMap = useCallback(
    (map: Record<string, MenuUsageRecord>) => {
      if (!isLoggedIn) return;
      void updateUiPreferences({ pinned_menus: extractPinnedOrder(map) });
    },
    [isLoggedIn, updateUiPreferences]
  );

  useEffect(() => {
    setUsageMap(readUsage(storageKey));
  }, [storageKey]);

  useEffect(() => {
    const handleCustom = (ev: Event) => {
      const detail = (ev as CustomEvent<{ key?: string }>).detail;
      if (!detail || detail.key === storageKey) {
        setUsageMap(readUsage(storageKey));
      }
    };
    const handleStorage = (ev: StorageEvent) => {
      if (ev.key === storageKey || ev.key === null) {
        setUsageMap(readUsage(storageKey));
      }
    };
    window.addEventListener(UPDATE_EVENT, handleCustom);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(UPDATE_EVENT, handleCustom);
      window.removeEventListener('storage', handleStorage);
    };
  }, [storageKey]);

  const rankedMenus = useMemo<RankedNavItem[]>(() => {
    const now = Date.now();
    const list = allowedMenus
      .filter((item) => item.to !== '/')
      .map<RankedNavItem>((item) => {
        const rec = usageMap[item.to];
        const count = rec?.count || 0;
        const lastUsedAt = rec && rec.lastUsedAt > 0 ? rec.lastUsedAt : null;
        const pinned = Boolean(rec?.pinned);
        const pinnedAt = pinned && rec?.pinnedAt && rec.pinnedAt > 0 ? rec.pinnedAt : null;
        const score = rec ? computeFrecencyScore(rec, now) : 0;
        return {
          ...item,
          count,
          lastUsedAt,
          pinned,
          pinnedAt,
          pinOrder: null,
          score,
        };
      });

    list.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (a.pinned && b.pinned) {
        const aPin = a.pinnedAt ?? Number.MAX_SAFE_INTEGER;
        const bPin = b.pinnedAt ?? Number.MAX_SAFE_INTEGER;
        if (aPin !== bPin) return aPin - bPin;
        return a.defaultRank - b.defaultRank;
      }
      const aUsed = a.count > 0;
      const bUsed = b.count > 0;
      if (aUsed !== bUsed) return aUsed ? -1 : 1;
      if (b.score !== a.score) return b.score - a.score;
      const aTs = a.lastUsedAt || 0;
      const bTs = b.lastUsedAt || 0;
      if (bTs !== aTs) return bTs - aTs;
      return a.defaultRank - b.defaultRank;
    });

    let pinRank = 0;
    for (const item of list) {
      if (item.pinned) {
        pinRank += 1;
        item.pinOrder = pinRank;
      }
    }

    return list;
  }, [allowedMenus, usageMap]);

  const hasUsageHistory = useMemo(
    () => rankedMenus.some((m) => m.count > 0 || m.pinned),
    [rankedMenus]
  );

  const togglePin = useCallback(
    (to: string) => {
      const current = readUsage(storageKey);
      const existing = current[to];
      const isCurrentlyPinned = Boolean(existing?.pinned);
      if (isCurrentlyPinned) {
        current[to] = {
          ...(existing || { to, count: 0, lastUsedAt: 0 }),
          pinned: false,
          pinnedAt: null,
        };
      } else {
        const maxPinnedAt = Math.max(
          0,
          ...Object.values(current).map((r) => (r.pinned && r.pinnedAt ? r.pinnedAt : 0))
        );
        const nextPinnedAt = Math.max(Date.now(), maxPinnedAt + 1);
        current[to] = {
          ...(existing || { to, count: 0, lastUsedAt: 0 }),
          pinned: true,
          pinnedAt: nextPinnedAt,
        };
      }
      writeUsage(storageKey, current);
      syncPinsFromMap(current);
    },
    [storageKey, syncPinsFromMap]
  );

  const resetUsage = useCallback(() => {
    const current = readUsage(storageKey);
    const hasCounts = Object.values(current).some((rec) => rec.count > 0);
    if (hasCounts) {
      const next: Record<string, MenuUsageRecord> = {};
      for (const [to, rec] of Object.entries(current)) {
        if (rec.pinned) {
          next[to] = {
            to,
            count: 0,
            lastUsedAt: 0,
            pinned: true,
            pinnedAt: rec.pinnedAt ?? null,
          };
        }
      }
      writeUsage(storageKey, next);
    } else {
      writeUsage(storageKey, {});
    }
  }, [storageKey]);

  const reorderPinned = useCallback(
    (fromPath: string, toPath: string) => {
      if (!fromPath || !toPath || fromPath === toPath) return;
      const pinnedOrder = rankedMenus.filter((m) => m.pinned).map((m) => m.to);
      const fromIdx = pinnedOrder.indexOf(fromPath);
      const toIdx = pinnedOrder.indexOf(toPath);
      if (fromIdx === -1 || toIdx === -1) return;

      const reordered = [...pinnedOrder];
      const [moved] = reordered.splice(fromIdx, 1);
      reordered.splice(toIdx, 0, moved);

      const current = readUsage(storageKey);
      const base = Date.now();
      reordered.forEach((path, idx) => {
        const existing = current[path];
        current[path] = {
          ...(existing || { to: path, count: 0, lastUsedAt: 0 }),
          pinned: true,
          pinnedAt: base + idx,
        };
      });
      writeUsage(storageKey, current);
      syncPinsFromMap(current);
    },
    [rankedMenus, storageKey, syncPinsFromMap]
  );

  const movePinned = useCallback(
    (path: string, delta: -1 | 1) => {
      const pinnedOrder = rankedMenus.filter((m) => m.pinned).map((m) => m.to);
      const idx = pinnedOrder.indexOf(path);
      if (idx === -1) return;
      const targetIdx = idx + delta;
      if (targetIdx < 0 || targetIdx >= pinnedOrder.length) return;
      reorderPinned(path, pinnedOrder[targetIdx]);
    },
    [rankedMenus, reorderPinned]
  );

  const clearPins = useCallback(() => {
    const current = readUsage(storageKey);
    const next: Record<string, MenuUsageRecord> = {};
    for (const [to, rec] of Object.entries(current)) {
      if (rec.count > 0) {
        next[to] = { ...rec, pinned: false, pinnedAt: null };
      }
    }
    writeUsage(storageKey, next);
    if (isLoggedIn) {
      void updateUiPreferences({ pinned_menus: [] });
    }
  }, [storageKey, isLoggedIn, updateUiPreferences]);

  return {
    rankedMenus,
    hasUsageHistory,
    togglePin,
    reorderPinned,
    movePinned,
    clearPins,
    resetUsage,
  };
}

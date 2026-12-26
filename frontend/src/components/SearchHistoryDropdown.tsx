import React from 'react';
import { Clock, Star, X } from 'lucide-react';
import type { SearchHistoryItem } from '../hooks/useSearchHistory';
import { filterHistoryItems } from '../hooks/useSearchHistory';
import { formatNumber } from '../utils/format';

const ASCII_CODE_RE = /^[A-Za-z0-9._-]+$/;

function formatRelativeThai(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'เมื่อสักครู่';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} นาทีที่แล้ว`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} ชม.ที่แล้ว`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return 'เมื่อวาน';
  if (diffDay < 30) return `${diffDay} วันที่แล้ว`;
  return new Date(timestamp).toLocaleDateString('th-TH', {
    day: 'numeric',
    month: 'short',
  });
}

interface SearchHistoryDropdownProps {
  open: boolean;
  items: SearchHistoryItem[];
  currentQuery: string;
  highlightIndex: number;
  onHighlight: (idx: number) => void;
  onSelect: (query: string) => void;
  onTogglePin: (query: string) => void;
  onRemove: (query: string) => void;
  onClear: () => void;
}

export const SearchHistoryDropdown: React.FC<SearchHistoryDropdownProps> = ({
  open,
  items,
  currentQuery,
  highlightIndex,
  onHighlight,
  onSelect,
  onTogglePin,
  onRemove,
  onClear,
}) => {
  if (!open) return null;
  const visible = filterHistoryItems(items, currentQuery);
  if (visible.length === 0) return null;

  const hasUnpinned = items.some((it) => !it.pinned);

  return (
    <div
      role="listbox"
      aria-label="ประวัติการค้นหาล่าสุด"
      className="absolute left-0 right-0 top-full mt-1.5 z-30 rounded-2xl border border-neutral-200/90 dark:border-white/[0.1] bg-white dark:bg-[#212121] shadow-lg overflow-hidden"
    >
      <div className="flex items-center justify-between px-3.5 py-2 border-b border-neutral-100 dark:border-white/[0.06] text-[11px] text-neutral-500 dark:text-neutral-400">
        <span>
          {currentQuery.trim() ? 'คำค้นหาที่เคยใช้' : 'ประวัติการค้นหาล่าสุด'}
        </span>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onClear}
          className="hover:text-neutral-900 dark:hover:text-white transition-colors"
        >
          {hasUnpinned ? 'ล้างประวัติ' : 'ล้างทั้งหมด'}
        </button>
      </div>

      <ul className="max-h-72 overflow-y-auto py-1">
        {visible.map((it, idx) => {
          const active = idx === highlightIndex;
          const isCode = ASCII_CODE_RE.test(it.query);
          return (
            <li
              key={it.query.toLowerCase()}
              role="option"
              aria-selected={active}
              onMouseEnter={() => onHighlight(idx)}
              className={`group flex items-center justify-between gap-2 px-3 py-2 cursor-pointer transition-colors ${
                active
                  ? 'bg-neutral-100 dark:bg-white/[0.08]'
                  : 'hover:bg-neutral-50 dark:hover:bg-white/[0.04]'
              }`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onSelect(it.query)}
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                {it.pinned ? (
                  <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500 shrink-0" />
                ) : (
                  <Clock className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                )}
                <span
                  className={`text-xs text-neutral-900 dark:text-neutral-100 truncate ${
                    isCode ? 'font-mono' : ''
                  }`}
                >
                  {it.query}
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="hidden sm:inline text-[11px] text-neutral-400 tabular-nums whitespace-nowrap">
                  {it.resultCount !== undefined
                    ? `พบ ${formatNumber(it.resultCount)} รายการ · `
                    : ''}
                  {formatRelativeThai(it.lastUsedAt)}
                </span>
                <button
                  type="button"
                  title={it.pinned ? 'เลิกปักหมุด' : 'ปักหมุดคำค้นหาที่ใช้บ่อย'}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onTogglePin(it.query);
                  }}
                  className={`rounded-lg p-1 transition-colors ${
                    it.pinned
                      ? 'text-amber-500 hover:bg-amber-500/10'
                      : 'text-neutral-400 hover:text-amber-500 hover:bg-neutral-200/70 dark:hover:bg-white/10'
                  }`}
                >
                  <Star
                    className={`w-3.5 h-3.5 ${it.pinned ? 'fill-current' : ''}`}
                  />
                </button>
                <button
                  type="button"
                  title="ลบออกจากประวัติ"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemove(it.query);
                  }}
                  className="rounded-lg p-1 text-neutral-400 hover:text-red-500 hover:bg-red-500/10 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

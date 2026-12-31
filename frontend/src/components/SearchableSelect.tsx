import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';

export interface SearchableSelectProps<T> {
  items: T[];
  value: string;
  onChange: (key: string, item: T | null) => void;
  getKey: (item: T) => string;
  getDisplayLabel: (item: T) => string;
  getSearchFields: (item: T) => Array<string | null | undefined>;
  getExactKeys?: (item: T) => Array<string | null | undefined>;
  priorityPredicate?: (item: T) => boolean;
  renderOption: (item: T, isHighlighted: boolean) => React.ReactNode;
  placeholder?: string;
  disabled?: boolean;
  emptyText?: string;
  maxResults?: number;
  clearOnSelect?: boolean;
  dropdownDirection?: 'down' | 'up';
  className?: string;
  inputClassName?: string;
}

export function SearchableSelect<T>({
  items,
  value,
  onChange,
  getKey,
  getDisplayLabel,
  getSearchFields,
  getExactKeys,
  priorityPredicate,
  renderOption,
  placeholder = 'ค้นหา...',
  disabled = false,
  emptyText = 'ไม่พบรายการที่ตรงคำค้นหา',
  maxResults = 40,
  clearOnSelect = false,
  dropdownDirection = 'down',
  className = '',
  inputClassName = '',
}: SearchableSelectProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);

  const selectedItem = useMemo(
    () => (value ? items.find((it) => getKey(it) === value) || null : null),
    [items, value, getKey]
  );

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  const { visible, totalMatched } = useMemo(() => {
    const rawQ = query.trim().toLowerCase();
    const tokens = rawQ ? rawQ.split(/\s+/).filter(Boolean).slice(0, 8) : [];

    const scored: Array<{ item: T; score: number }> = [];
    for (const item of items) {
      const fields = getSearchFields(item)
        .filter((f): f is string => Boolean(f && f.trim()))
        .map((f) => f.toLowerCase());
      const combined = fields.join(' ');

      if (tokens.length > 0 && !tokens.every((t) => combined.includes(t))) {
        continue;
      }

      let rank = priorityPredicate?.(item) ? 0 : 100;
      if (rawQ) {
        const exactList = (getExactKeys ? getExactKeys(item) : [])
          .filter((k): k is string => Boolean(k && k.trim()))
          .map((k) => k.trim().toLowerCase());
        const exactHit = exactList.some((k) => k === rawQ);
        const startsHit =
          exactList.some((k) => k.startsWith(rawQ)) ||
          fields.some((f) => f.startsWith(rawQ));
        if (exactHit) rank += 0;
        else if (startsHit) rank += 10;
        else rank += 20;
      }
      scored.push({ item, score: rank });
    }

    scored.sort((a, b) => a.score - b.score);
    return {
      visible: scored.slice(0, maxResults).map((s) => s.item),
      totalMatched: scored.length,
    };
  }, [items, query, getSearchFields, getExactKeys, priorityPredicate, maxResults]);

  useEffect(() => {
    setHighlight(0);
  }, [query, open]);

  const pickItem = (item: T) => {
    onChange(getKey(item), item);
    setOpen(false);
    setQuery('');
    if (clearOnSelect) {
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  };

  const displayValue = open
    ? query
    : clearOnSelect
    ? ''
    : selectedItem
    ? getDisplayLabel(selectedItem)
    : '';

  const showClear = !disabled && (open ? Boolean(query) : Boolean(value));
  const menuPosCls =
    dropdownDirection === 'up' ? 'bottom-full mb-1' : 'top-full mt-1';

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="relative flex items-center">
        <Search className="w-3.5 h-3.5 absolute left-2.5 text-neutral-400 pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          disabled={disabled}
          value={displayValue}
          placeholder={
            open && selectedItem && !clearOnSelect
              ? getDisplayLabel(selectedItem)
              : placeholder
          }
          onFocus={() => {
            if (disabled) return;
            setOpen(true);
            setQuery('');
          }}
          onChange={(e) => {
            setOpen(true);
            setQuery(e.target.value);
          }}
          onKeyDown={(e) => {
            if (disabled) return;
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setOpen(true);
              if (visible.length > 0) {
                setHighlight((h) => (h + 1) % visible.length);
              }
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setOpen(true);
              if (visible.length > 0) {
                setHighlight((h) => (h <= 0 ? visible.length - 1 : h - 1));
              }
            } else if (e.key === 'Enter' && open) {
              e.preventDefault();
              if (visible.length === 1) {
                pickItem(visible[0]);
              } else if (visible[highlight]) {
                pickItem(visible[highlight]);
              }
            } else if (e.key === 'Escape') {
              setOpen(false);
              setQuery('');
              inputRef.current?.blur();
            }
          }}
          className={`owui-input w-full pl-8 pr-12 text-xs ${inputClassName}`}
        />
        <div className="absolute right-2 flex items-center gap-0.5">
          {showClear && (
            <button
              type="button"
              tabIndex={-1}
              aria-label="ล้างการเลือก"
              onMouseDown={(e) => {
                e.preventDefault();
                if (open && query) {
                  setQuery('');
                } else {
                  onChange('', null);
                  setQuery('');
                }
                inputRef.current?.focus();
              }}
              className="p-0.5 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <ChevronDown
            className={`w-3.5 h-3.5 text-neutral-400 pointer-events-none transition-transform ${
              open ? 'rotate-180' : ''
            }`}
          />
        </div>
      </div>

      {open && !disabled && (
        <div
          className={`absolute left-0 right-0 z-50 ${menuPosCls} rounded-xl border border-neutral-200 dark:border-white/[0.12] bg-white dark:bg-[#212121] shadow-xl overflow-hidden`}
        >
          <div className="max-h-60 overflow-y-auto py-1">
            {visible.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-neutral-400">
                {emptyText}
              </div>
            ) : (
              visible.map((item, idx) => {
                const isHl = idx === highlight;
                const isSel = value && getKey(item) === value;
                return (
                  <button
                    key={getKey(item)}
                    type="button"
                    onMouseEnter={() => setHighlight(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      pickItem(item);
                    }}
                    className={`w-full text-left px-3 py-2 text-xs transition-colors ${
                      isHl
                        ? 'bg-neutral-100 dark:bg-white/[0.08]'
                        : isSel
                        ? 'bg-sky-500/10'
                        : 'hover:bg-neutral-50 dark:hover:bg-white/[0.05]'
                    }`}
                  >
                    {renderOption(item, isHl)}
                  </button>
                );
              })
            )}
          </div>
          {totalMatched > maxResults && (
            <div className="px-3 py-1.5 border-t border-neutral-200/80 dark:border-white/[0.07] bg-neutral-50/80 dark:bg-[#171717] text-[10px] text-neutral-500 tabular-nums">
              แสดง {visible.length} จาก {totalMatched} รายการ — พิมพ์เพิ่มเพื่อกรองให้แคบลง
            </div>
          )}
        </div>
      )}
    </div>
  );
}

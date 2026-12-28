import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  Search,
  X,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { Modal } from '../components/Modal';
import { SearchHistoryDropdown } from '../components/SearchHistoryDropdown';
import { useAuth } from '../context/AuthContext';
import { filterHistoryItems, useSearchHistory } from '../hooks/useSearchHistory';
import type { StockTransaction, TransactionType } from '../types';
import {
  exportToCsv,
  formatCurrency,
  formatDate,
  formatDateTime,
  formatNumber,
} from '../utils/format';

const TX_BADGE: Record<TransactionType, { label: string; cls: string }> = {
  INBOUND: {
    label: 'รับเข้า',
    cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  },
  OUTBOUND: {
    label: 'เบิก/จ่ายออก',
    cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
  },
  TRANSFER: {
    label: 'โอนย้าย',
    cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-400',
  },
  ADJUSTMENT: {
    label: 'ปรับยอด',
    cls: 'bg-purple-500/15 text-purple-700 dark:text-purple-400',
  },
};

function formatSignedQty(txType: TransactionType, qty: number): {
  text: string;
  cls: string;
} {
  if (txType === 'INBOUND') {
    return {
      text: `+${formatNumber(qty)}`,
      cls: 'text-emerald-700 dark:text-emerald-400',
    };
  }
  if (txType === 'OUTBOUND') {
    return {
      text: `-${formatNumber(Math.abs(qty))}`,
      cls: 'text-amber-700 dark:text-amber-400',
    };
  }
  if (txType === 'ADJUSTMENT') {
    if (qty > 0) {
      return {
        text: `+${formatNumber(qty)}`,
        cls: 'text-emerald-700 dark:text-emerald-400',
      };
    }
    if (qty < 0) {
      return {
        text: formatNumber(qty),
        cls: 'text-red-600 dark:text-red-400',
      };
    }
    return {
      text: '0',
      cls: 'text-neutral-500 dark:text-neutral-400',
    };
  }
  return {
    text: formatNumber(qty),
    cls: 'text-sky-700 dark:text-sky-400',
  };
}

export const LedgerPage: React.FC = () => {
  const { user } = useAuth();
  const [txType, setTxType] = useState<string>('ALL');
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [selectedTx, setSelectedTx] = useState<StockTransaction | null>(null);
  const [expandedIds, setExpandedIds] = useState<Set<number>>(() => new Set());

  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyHighlight, setHistoryHighlight] = useState(-1);
  const searchHistory = useSearchHistory('ledger', user?.username);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQ(q), 250);
    return () => window.clearTimeout(timer);
  }, [q]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const active = document.activeElement as HTMLElement | null;
      const tag = active?.tagName;
      if (
        e.key === '/' &&
        tag !== 'INPUT' &&
        tag !== 'TEXTAREA' &&
        tag !== 'SELECT' &&
        !active?.isContentEditable
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!historyOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setHistoryOpen(false);
        setHistoryHighlight(-1);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [historyOpen]);

  const toggleExpand = (id: number) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const { data: transactions = [], isLoading } = useQuery<StockTransaction[]>({
    queryKey: ['transactions', txType, debouncedQ],
    queryFn: () => {
      const params = new URLSearchParams();
      if (txType !== 'ALL') params.set('tx_type', txType);
      if (debouncedQ.trim()) params.set('q', debouncedQ.trim());
      return apiFetch<StockTransaction[]>(`/api/stock/transactions?${params.toString()}`);
    },
  });

  useEffect(() => {
    const trimmed = debouncedQ.trim();
    if (trimmed.length < 2 || isLoading || transactions.length === 0) return;
    const timer = window.setTimeout(() => {
      searchHistory.recordSearch(trimmed, transactions.length);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [debouncedQ, isLoading, transactions.length, searchHistory.recordSearch]);

  const filteredHistory = useMemo(
    () => filterHistoryItems(searchHistory.items, q),
    [searchHistory.items, q]
  );

  const handleExport = () => {
    const rows: (string | number)[][] = [];
    transactions.forEach((tx) => {
      tx.items.forEach((it) => {
        rows.push([
          tx.doc_no,
          tx.tx_type,
          formatDateTime(tx.created_at),
          tx.reference_no || '',
          tx.supplier_name || '',
          it.sku,
          it.product_name,
          it.from_location_label || '',
          it.to_location_label || '',
          it.lot_number,
          it.expiry_date || '',
          it.quantity,
          it.unit,
          it.unit_cost,
          tx.created_by_name,
          tx.note || '',
        ]);
      });
    });

    exportToCsv(
      `stock_ledger_${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'เลขที่เอกสาร',
        'ประเภท',
        'วันที่ทำรายการ',
        'เลขอ้างอิง',
        'คู่ค้า',
        'SKU',
        'สินค้า',
        'ต้นทาง',
        'ปลายทาง',
        'เลข Lot',
        'วันหมดอายุ',
        'จำนวน',
        'หน่วย',
        'ต้นทุนต่อหน่วย',
        'ผู้บันทึก',
        'หมายเหตุ',
      ],
      rows
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-neutral-900 dark:text-white">
            ประวัติความเคลื่อนไหวสต็อก (Stock Ledger)
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            ตรวจสอบย้อนหลังทุกเอกสารรับเข้า เบิก/จ่ายออก โอนย้าย และปรับยอดสต็อก
          </p>
        </div>

        <button type="button" onClick={handleExport} className="owui-btn-secondary">
          <Download className="w-4 h-4" />
          <span>Export CSV</span>
        </button>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col md:flex-row gap-3">
        <div ref={searchBoxRef} className="relative flex-1">
          <Search className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" />
          <input
            ref={searchInputRef}
            type="text"
            value={q}
            onFocus={() => setHistoryOpen(true)}
            onChange={(e) => {
              setQ(e.target.value);
              setHistoryOpen(true);
              setHistoryHighlight(-1);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' && filteredHistory.length > 0) {
                e.preventDefault();
                setHistoryOpen(true);
                setHistoryHighlight((idx) => (idx + 1) % filteredHistory.length);
              } else if (e.key === 'ArrowUp' && filteredHistory.length > 0) {
                e.preventDefault();
                setHistoryOpen(true);
                setHistoryHighlight((idx) =>
                  idx <= 0 ? filteredHistory.length - 1 : idx - 1
                );
              } else if (e.key === 'Escape') {
                setHistoryOpen(false);
                setHistoryHighlight(-1);
              } else if (e.key === 'Enter') {
                if (
                  historyOpen &&
                  historyHighlight >= 0 &&
                  filteredHistory[historyHighlight]
                ) {
                  e.preventDefault();
                  const chosen = filteredHistory[historyHighlight].query;
                  setQ(chosen);
                  setDebouncedQ(chosen);
                  searchHistory.recordSearch(chosen);
                  setHistoryOpen(false);
                  setHistoryHighlight(-1);
                } else {
                  setDebouncedQ(q);
                  if (q.trim().length >= 2 && transactions.length > 0) {
                    searchHistory.recordSearch(q.trim(), transactions.length);
                  }
                  setHistoryOpen(false);
                  setHistoryHighlight(-1);
                }
              }
            }}
            placeholder="ค้นหาเลขที่เอกสาร (เช่น IN-2026...), เลขอ้างอิง PO หรือหมายเหตุ..."
            className="owui-pill-input pl-11 pr-9"
          />
          {q && (
            <button
              type="button"
              aria-label="ล้างคำค้นหา"
              onClick={() => {
                setQ('');
                setDebouncedQ('');
                setHistoryHighlight(-1);
                searchInputRef.current?.focus();
              }}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <SearchHistoryDropdown
            open={historyOpen}
            items={searchHistory.items}
            currentQuery={q}
            highlightIndex={historyHighlight}
            onHighlight={setHistoryHighlight}
            onSelect={(chosen) => {
              setQ(chosen);
              setDebouncedQ(chosen);
              searchHistory.recordSearch(chosen);
              setHistoryOpen(false);
              setHistoryHighlight(-1);
            }}
            onTogglePin={searchHistory.togglePin}
            onRemove={searchHistory.removeItem}
            onClear={searchHistory.clearHistory}
          />
        </div>

        <div className="flex flex-wrap items-center rounded-2xl bg-neutral-100/90 dark:bg-[#212121] p-1 border border-neutral-200/80 dark:border-white/[0.08]">
          {[
            { id: 'ALL', label: 'ทั้งหมด' },
            { id: 'INBOUND', label: 'รับเข้า' },
            { id: 'OUTBOUND', label: 'เบิก/จ่ายออก' },
            { id: 'TRANSFER', label: 'โอนย้าย' },
            { id: 'ADJUSTMENT', label: 'ปรับยอด' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTxType(t.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap transition-colors ${
                txType === t.id
                  ? 'bg-white text-neutral-950 shadow-2xs dark:bg-[#303030] dark:text-white'
                  : 'text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Clean Uniform Ledger Table */}
      <div className="owui-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="owui-table-th whitespace-nowrap">เลขที่เอกสาร</th>
                <th className="owui-table-th whitespace-nowrap">ประเภท</th>
                <th className="owui-table-th">สินค้า / รายการ</th>
                <th className="owui-table-th text-right whitespace-nowrap">จำนวน</th>
                <th className="owui-table-th">อ้างอิง / หมายเหตุ</th>
                <th className="owui-table-th whitespace-nowrap">ผู้บันทึก / เวลา</th>
                <th className="owui-table-th text-right whitespace-nowrap">จัดการ</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-sm text-neutral-500">
                    กำลังโหลดประวัติเอกสาร...
                  </td>
                </tr>
              ) : transactions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-10 text-center text-sm text-neutral-500">
                    ไม่พบประวัติเอกสารที่ค้นหา
                  </td>
                </tr>
              ) : (
                transactions.map((tx) => {
                  const badge = TX_BADGE[tx.tx_type];
                  const isMulti = tx.items.length > 1;
                  const isExpanded = expandedIds.has(tx.id);
                  const firstItem = tx.items[0];
                  const uniqueUnits = new Set(tx.items.map((it) => it.unit));
                  const sameUnit = uniqueUnits.size === 1 && Boolean(firstItem);
                  const netQty = sameUnit
                    ? Math.round(
                        tx.items.reduce((acc, it) => acc + it.quantity, 0) * 10000
                      ) / 10000
                    : 0;
                  const qtyDisplay = sameUnit
                    ? formatSignedQty(tx.tx_type, netQty)
                    : null;
                  const uniqueSkus = new Set(tx.items.map((it) => it.sku)).size;

                  return (
                    <React.Fragment key={tx.id}>
                      <tr className="hover:bg-neutral-50/80 dark:hover:bg-white/[0.03] transition-colors">
                        {/* Doc No (Single-line + Expand toggle for multi-line) */}
                        <td className="owui-table-td whitespace-nowrap align-middle">
                          <div className="inline-flex items-center gap-1">
                            {isMulti ? (
                              <button
                                type="button"
                                onClick={() => toggleExpand(tx.id)}
                                title={isExpanded ? 'ซ่อนรายการย่อย' : 'ดูรายการย่อยทั้งหมด'}
                                className="p-0.5 rounded hover:bg-neutral-200/70 dark:hover:bg-white/10 text-neutral-500"
                              >
                                {isExpanded ? (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronRight className="w-3.5 h-3.5" />
                                )}
                              </button>
                            ) : (
                              <span className="w-4 inline-block shrink-0" />
                            )}
                            <span className="font-mono text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                              {tx.doc_no}
                            </span>
                          </div>
                        </td>

                        {/* Type Badge */}
                        <td className="owui-table-td whitespace-nowrap align-middle">
                          <span
                            className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                        </td>

                        {/* Product Summary (Always clean 2-line max) */}
                        <td className="owui-table-td text-xs max-w-[340px] align-middle">
                          {firstItem ? (
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-baseline gap-1.5 min-w-0">
                                <span className="font-mono text-[11px] text-neutral-500 shrink-0">
                                  {firstItem.sku}
                                </span>
                                <span
                                  className="font-medium text-neutral-900 dark:text-neutral-100 truncate"
                                  title={firstItem.product_name}
                                >
                                  {firstItem.product_name}
                                </span>
                              </div>
                              {isMulti ? (
                                <button
                                  type="button"
                                  onClick={() => toggleExpand(tx.id)}
                                  className="inline-flex items-center gap-1 rounded-full bg-neutral-100 hover:bg-neutral-200/80 dark:bg-white/[0.07] dark:hover:bg-white/[0.12] px-2 py-0.5 text-[11px] text-neutral-600 dark:text-neutral-300 transition-colors"
                                >
                                  {isExpanded ? (
                                    <ChevronDown className="w-3 h-3" />
                                  ) : (
                                    <ChevronRight className="w-3 h-3" />
                                  )}
                                  <span className="tabular-nums">
                                    {uniqueSkus > 1
                                      ? `${uniqueSkus} SKU · ${tx.items.length} แถว`
                                      : `${tx.items.length} แถว · คลิกดูกระจาย Lot`}
                                  </span>
                                </button>
                              ) : (
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-neutral-500">
                                  {firstItem.lot_number && firstItem.lot_number !== '-' && (
                                    <span className="font-mono rounded bg-neutral-100 dark:bg-white/[0.07] px-1.5 py-0.2 text-neutral-600 dark:text-neutral-300">
                                      Lot {firstItem.lot_number}
                                    </span>
                                  )}
                                  {(firstItem.from_location_label ||
                                    firstItem.to_location_label) && (
                                    <span className="font-mono truncate">
                                      {tx.tx_type === 'TRANSFER'
                                        ? `${firstItem.from_location_label || '-'} → ${
                                            firstItem.to_location_label || '-'
                                          }`
                                        : firstItem.to_location_label ||
                                          firstItem.from_location_label}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-neutral-400">-</span>
                          )}
                        </td>

                        {/* Dedicated Quantity Column */}
                        <td className="owui-table-td text-right whitespace-nowrap tabular-nums align-middle">
                          {qtyDisplay ? (
                            <div>
                              <div className={`text-xs font-semibold ${qtyDisplay.cls}`}>
                                {qtyDisplay.text}{' '}
                                <span className="font-normal text-neutral-500">
                                  {firstItem.unit}
                                </span>
                              </div>
                              {isMulti && (
                                <div className="text-[10px] text-neutral-400">
                                  สุทธิ ({tx.items.length} แถว)
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-neutral-500">
                              {tx.items.length} รายการ
                            </span>
                          )}
                        </td>

                        {/* Reference & Note */}
                        <td className="owui-table-td text-xs max-w-[220px] align-middle">
                          {tx.reference_no && (
                            <div
                              className="font-mono text-[11px] font-medium text-neutral-800 dark:text-neutral-200 truncate"
                              title={tx.reference_no}
                            >
                              {tx.reference_no}
                            </div>
                          )}
                          {tx.supplier_name && (
                            <div
                              className="text-[11px] text-neutral-500 truncate"
                              title={tx.supplier_name}
                            >
                              {tx.supplier_name}
                            </div>
                          )}
                          {tx.note && (
                            <div
                              className="text-[11px] text-neutral-400 truncate"
                              title={tx.note}
                            >
                              {tx.note}
                            </div>
                          )}
                          {!tx.reference_no && !tx.supplier_name && !tx.note && (
                            <span className="text-neutral-400">-</span>
                          )}
                        </td>

                        {/* User / Time */}
                        <td className="owui-table-td text-xs whitespace-nowrap align-middle">
                          <div
                            className="font-medium text-neutral-800 dark:text-neutral-200 truncate max-w-[140px]"
                            title={tx.created_by_name}
                          >
                            {tx.created_by_name}
                          </div>
                          <div className="text-[11px] text-neutral-500 tabular-nums">
                            {formatDateTime(tx.created_at)}
                          </div>
                        </td>

                        {/* Action */}
                        <td className="owui-table-td text-right whitespace-nowrap align-middle">
                          <button
                            type="button"
                            onClick={() => setSelectedTx(tx)}
                            className="owui-btn-ghost inline-flex items-center gap-1 whitespace-nowrap text-xs px-2.5 py-1.5"
                          >
                            <Eye className="w-3.5 h-3.5 shrink-0" />
                            <span>ดูบิล</span>
                          </button>
                        </td>
                      </tr>

                      {/* Expanded Multi-Line Sub-Table */}
                      {isMulti && isExpanded && (
                        <tr className="bg-neutral-50/70 dark:bg-[#171717]">
                          <td colSpan={7} className="px-5 py-2.5">
                            <div className="rounded-xl border border-neutral-200/70 dark:border-white/[0.06] bg-white dark:bg-[#1f1f1f] overflow-x-auto">
                              <table className="w-full text-[11px]">
                                <thead>
                                  <tr className="border-b border-neutral-200/70 dark:border-white/[0.06] text-neutral-500">
                                    <th className="px-3 py-1.5 text-left font-medium">
                                      SKU / สินค้า
                                    </th>
                                    <th className="px-3 py-1.5 text-left font-medium whitespace-nowrap">
                                      ตำแหน่ง
                                    </th>
                                    <th className="px-3 py-1.5 text-left font-medium whitespace-nowrap">
                                      Lot / หมดอายุ
                                    </th>
                                    <th className="px-3 py-1.5 text-right font-medium whitespace-nowrap">
                                      จำนวน
                                    </th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {tx.items.map((it) => {
                                    const signed = formatSignedQty(tx.tx_type, it.quantity);
                                    return (
                                      <tr
                                        key={it.id}
                                        className="border-b last:border-b-0 border-neutral-100 dark:border-white/[0.04]"
                                      >
                                        <td className="px-3 py-1.5">
                                          <span className="font-mono text-neutral-500 mr-1.5">
                                            {it.sku}
                                          </span>
                                          <span className="text-neutral-800 dark:text-neutral-200">
                                            {it.product_name}
                                          </span>
                                        </td>
                                        <td className="px-3 py-1.5 font-mono text-neutral-500 whitespace-nowrap">
                                          {tx.tx_type === 'TRANSFER'
                                            ? `${it.from_location_label || '-'} → ${
                                                it.to_location_label || '-'
                                              }`
                                            : it.to_location_label ||
                                              it.from_location_label ||
                                              '-'}
                                        </td>
                                        <td className="px-3 py-1.5 font-mono whitespace-nowrap">
                                          <span className="text-neutral-700 dark:text-neutral-300">
                                            {it.lot_number && it.lot_number !== '-'
                                              ? it.lot_number
                                              : 'ไม่ระบุ Lot'}
                                          </span>
                                          {it.expiry_date && (
                                            <span className="ml-1.5 text-neutral-400">
                                              EXP {formatDate(it.expiry_date)}
                                            </span>
                                          )}
                                        </td>
                                        <td
                                          className={`px-3 py-1.5 text-right font-semibold tabular-nums whitespace-nowrap ${signed.cls}`}
                                        >
                                          {signed.text}{' '}
                                          <span className="font-normal text-neutral-500">
                                            {it.unit}
                                          </span>
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Document Detail Modal */}
      <Modal
        open={Boolean(selectedTx)}
        onClose={() => setSelectedTx(null)}
        title={selectedTx ? `เอกสารเลขที่ ${selectedTx.doc_no}` : ''}
        subtitle={
          selectedTx
            ? `บันทึกโดย ${selectedTx.created_by_name} เมื่อ ${formatDateTime(selectedTx.created_at)}`
            : ''
        }
        maxWidth="max-w-3xl"
      >
        {selectedTx && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-xl bg-neutral-50 dark:bg-[#171717] p-3.5 text-xs">
              <div>
                <div className="text-neutral-500">ประเภทเอกสาร</div>
                <div className="font-semibold mt-0.5">
                  {TX_BADGE[selectedTx.tx_type].label}
                </div>
              </div>
              <div>
                <div className="text-neutral-500">เลขที่อ้างอิง</div>
                <div className="font-mono font-medium mt-0.5">
                  {selectedTx.reference_no || '-'}
                </div>
              </div>
              <div>
                <div className="text-neutral-500">คู่ค้า (Supplier)</div>
                <div className="font-medium mt-0.5">
                  {selectedTx.supplier_name || '-'}
                </div>
              </div>
              {selectedTx.note && (
                <div className="col-span-2 sm:col-span-3">
                  <div className="text-neutral-500">หมายเหตุ</div>
                  <div className="mt-0.5">{selectedTx.note}</div>
                </div>
              )}
            </div>

            <div className="border border-neutral-200/80 dark:border-white/[0.08] rounded-xl overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className="owui-table-th">SKU / สินค้า</th>
                    <th className="owui-table-th whitespace-nowrap">ต้นทาง → ปลายทาง</th>
                    <th className="owui-table-th whitespace-nowrap">Lot / วันหมดอายุ</th>
                    <th className="owui-table-th text-right whitespace-nowrap">จำนวน</th>
                    <th className="owui-table-th text-right whitespace-nowrap">ต้นทุน/หน่วย</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedTx.items.map((it) => {
                    const signed = formatSignedQty(selectedTx.tx_type, it.quantity);
                    return (
                      <tr key={it.id}>
                        <td className="owui-table-td text-xs">
                          <div className="font-mono font-semibold">{it.sku}</div>
                          <div>{it.product_name}</div>
                        </td>
                        <td className="owui-table-td font-mono text-xs whitespace-nowrap">
                          {it.from_location_label || '-'} → {it.to_location_label || '-'}
                        </td>
                        <td className="owui-table-td text-xs whitespace-nowrap">
                          <div className="font-mono">
                            {it.lot_number && it.lot_number !== '-'
                              ? it.lot_number
                              : 'ไม่ระบุ Lot'}
                          </div>
                          {it.expiry_date && (
                            <div className="text-neutral-500 text-[11px]">
                              EXP: {formatDate(it.expiry_date)}
                            </div>
                          )}
                        </td>
                        <td
                          className={`owui-table-td text-right tabular-nums font-semibold text-xs whitespace-nowrap ${signed.cls}`}
                        >
                          <div>
                            {signed.text}{' '}
                            <span className="font-normal text-neutral-500">
                              {it.unit}
                            </span>
                          </div>
                          {it.calc_note && (
                            <div className="text-[11px] font-normal text-sky-600 dark:text-sky-400 mt-0.5">
                              {it.calc_note}
                            </div>
                          )}
                        </td>
                        <td className="owui-table-td text-right tabular-nums text-xs whitespace-nowrap">
                          {formatCurrency(it.unit_cost)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

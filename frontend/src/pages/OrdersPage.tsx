import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import {
  Calendar,
  Download,
  KanbanSquare,
  ListChecks,
  Package,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { Modal } from '../components/Modal';
import { SearchHistoryDropdown } from '../components/SearchHistoryDropdown';
import { useAuth } from '../context/AuthContext';
import { filterHistoryItems, useSearchHistory } from '../hooks/useSearchHistory';
import type {
  Client,
  OrderPriority,
  OrderStage,
  Product,
  ProductionOrder,
} from '../types';
import { exportToCsv, formatDate, formatNumber } from '../utils/format';

export const STAGE_META: Record<OrderStage, { label: string; cls: string }> = {
  BACKLOG: { label: 'ค้างส่ง (Backlog)', cls: 'bg-neutral-500/15 text-neutral-700 dark:text-neutral-300' },
  RM_WAIT: { label: 'รอสาร/เนื้อครีม', cls: 'bg-red-500/15 text-red-700 dark:text-red-400' },
  PM_WAIT: { label: 'รอขวด/บรรจุภัณฑ์', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  WEIGHING: { label: 'ชั่งสาร', cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300' },
  MIXING: { label: 'ผสมเนื้อ', cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300' },
  MICRO_QC: { label: 'รอผลจุลย์ (QC)', cls: 'bg-purple-500/15 text-purple-700 dark:text-purple-300' },
  PACKING: { label: 'บรรจุ/ชริ้ง/สคบ.', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  READY_TO_SHIP: { label: 'พร้อมส่ง', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400' },
  PARTIAL_SHIPPED: { label: 'แบ่งส่งแล้ว', cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300' },
  COMPLETED: { label: 'เสร็จสิ้น', cls: 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300' },
};

const PRIORITY_META: Record<OrderPriority, { label: string; cls: string }> = {
  URGENT: { label: 'ด่วนมาก', cls: 'bg-red-500/15 text-red-700 dark:text-red-400' },
  HIGH: { label: 'สูง', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  NORMAL: { label: 'ปกติ', cls: 'bg-neutral-500/15 text-neutral-600 dark:text-neutral-300' },
};

const PIPELINE_GROUPS: { title: string; stages: OrderStage[] }[] = [
  { title: 'ค้างส่ง / รอวัตถุดิบ', stages: ['BACKLOG', 'RM_WAIT', 'PM_WAIT'] },
  { title: 'ชั่งสาร / ผสม', stages: ['WEIGHING', 'MIXING'] },
  { title: 'รอผลจุลย์ (QC)', stages: ['MICRO_QC'] },
  { title: 'บรรจุ / ชริ้ง / สคบ.', stages: ['PACKING'] },
  { title: 'พร้อมส่ง / แบ่งส่ง', stages: ['READY_TO_SHIP', 'PARTIAL_SHIPPED'] },
  { title: 'เสร็จสิ้น', stages: ['COMPLETED'] },
];

const formatUomHint = (qty: number, unitsPerBox: number | null, boxesPerCarton: number | null) => {
  const parts: string[] = [];
  if (unitsPerBox && unitsPerBox > 1) {
    const boxes = Math.floor(qty / unitsPerBox);
    if (boxes > 0) parts.push(`${formatNumber(boxes)} กล่อง`);
    if (boxesPerCarton && boxesPerCarton > 0) {
      const cartons = Math.floor(boxes / boxesPerCarton);
      if (cartons > 0) parts.push(`${formatNumber(cartons)} ลัง`);
    }
  } else if (boxesPerCarton && boxesPerCarton > 0) {
    const cartons = Math.floor(qty / boxesPerCarton);
    if (cartons > 0) parts.push(`${formatNumber(cartons)} ลัง`);
  }
  return parts.join(' • ');
};

export const OrdersPage: React.FC = () => {
  const { user, isAdmin, can } = useAuth();
  const canCreate = can('orders', 'create');
  const canUpdate = can('orders', 'update');
  const qc = useQueryClient();
  const [searchParams] = useSearchParams();

  const [viewMode, setViewMode] = useState<'table' | 'pipeline'>('table');
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [clientFilter, setClientFilter] = useState<string>(searchParams.get('client_id') || 'ALL');
  const [priorityFilter, setPriorityFilter] = useState<string>(searchParams.get('priority') || 'ALL');
  const [stageFilter, setStageFilter] = useState<string>('ALL');

  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyHighlight, setHistoryHighlight] = useState(-1);
  const searchHistory = useSearchHistory('orders', user?.username);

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

  // Detail & Milestone Modal
  const [selectedOrder, setSelectedOrder] = useState<ProductionOrder | null>(null);
  const [msTitle, setMsTitle] = useState('');
  const [msDate, setMsDate] = useState('');
  const [msQty, setMsQty] = useState('');
  const [msNote, setMsNote] = useState('');
  const [deliveredDraft, setDeliveredDraft] = useState('');
  const [stageDraft, setStageDraft] = useState<OrderStage>('BACKLOG');
  const [noteDraft, setNoteDraft] = useState('');

  // Create Order Modal (Admin)
  const [createOpen, setCreateOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [newClientId, setNewClientId] = useState('');
  const [newProductId, setNewProductId] = useState('');
  const [newTargetQty, setNewTargetQty] = useState('1000');
  const [newPriority, setNewPriority] = useState<OrderPriority>('URGENT');
  const [newStage, setNewStage] = useState<OrderStage>('BACKLOG');
  const [newChannel, setNewChannel] = useState('');
  const [newPackSpec, setNewPackSpec] = useState('');
  const [newSubcon, setNewSubcon] = useState('');
  const [newDueDate, setNewDueDate] = useState('');
  const [newNote, setNewNote] = useState('');

  const { data: clients = [] } = useQuery<Client[]>({
    queryKey: ['clients-list'],
    queryFn: () => apiFetch<Client[]>('/api/clients'),
  });

  const { data: products = [] } = useQuery<Product[]>({
    queryKey: ['products-active'],
    queryFn: () => apiFetch<Product[]>('/api/products?active_only=true'),
  });

  const { data: orders = [], isLoading } = useQuery<ProductionOrder[]>({
    queryKey: ['orders', debouncedQ, clientFilter, priorityFilter, stageFilter],
    queryFn: () => {
      const params = new URLSearchParams();
      if (debouncedQ.trim()) params.set('q', debouncedQ.trim());
      if (clientFilter !== 'ALL') params.set('client_id', clientFilter);
      if (priorityFilter !== 'ALL') params.set('priority', priorityFilter);
      if (stageFilter !== 'ALL') params.set('stage', stageFilter);
      return apiFetch<ProductionOrder[]>(`/api/orders?${params.toString()}`);
    },
  });

  useEffect(() => {
    const trimmed = debouncedQ.trim();
    if (trimmed.length < 2 || isLoading || orders.length === 0) return;
    const timer = window.setTimeout(() => {
      searchHistory.recordSearch(trimmed, orders.length);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [debouncedQ, isLoading, orders.length, searchHistory.recordSearch]);

  const filteredHistory = useMemo(
    () => filterHistoryItems(searchHistory.items, q),
    [searchHistory.items, q]
  );

  const openOrderDetail = (order: ProductionOrder) => {
    setSelectedOrder(order);
    setDeliveredDraft(String(order.delivered_qty));
    setStageDraft(order.stage);
    setNoteDraft(order.note || '');
    setMsTitle('');
    setMsDate('');
    setMsQty('');
    setMsNote('');
  };

  const updateOrderMutation = useMutation({
    mutationFn: (payload: { id: number; stage: OrderStage; delivered_qty: number; note: string | null }) =>
      apiFetch<ProductionOrder>(`/api/orders/${payload.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          stage: payload.stage,
          delivered_qty: payload.delivered_qty,
          note: payload.note,
        }),
      }),
    onSuccess: (updated) => {
      setSelectedOrder(updated);
      void qc.invalidateQueries({ queryKey: ['orders'] });
      void qc.invalidateQueries({ queryKey: ['clients'] });
      void qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
    },
    onError: (err) => alert(err instanceof Error ? err.message : 'อัปเดตสถานะไม่สำเร็จ'),
  });

  const addMilestoneMutation = useMutation({
    mutationFn: () =>
      apiFetch<ProductionOrder>(`/api/orders/${selectedOrder!.id}/milestones`, {
        method: 'POST',
        body: JSON.stringify({
          title: msTitle.trim(),
          stage: stageDraft,
          milestone_date: msDate || null,
          qty: msQty ? Number(msQty) : null,
          note: msNote.trim() || null,
        }),
      }),
    onSuccess: (updated) => {
      setSelectedOrder(updated);
      setMsTitle('');
      setMsDate('');
      setMsQty('');
      setMsNote('');
      void qc.invalidateQueries({ queryKey: ['orders'] });
    },
    onError: (err) => alert(err instanceof Error ? err.message : 'เพิ่มไทม์ไลน์ไม่สำเร็จ'),
  });

  const createOrderMutation = useMutation({
    mutationFn: () =>
      apiFetch<ProductionOrder>('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          client_id: Number(newClientId),
          product_id: Number(newProductId),
          target_qty: Number(newTargetQty),
          priority: newPriority,
          stage: newStage,
          sales_channel: newChannel.trim() || null,
          packaging_spec: newPackSpec.trim() || null,
          subcontractor: newSubcon.trim() || null,
          due_date: newDueDate || null,
          note: newNote.trim() || null,
        }),
      }),
    onSuccess: () => {
      setCreateOpen(false);
      void qc.invalidateQueries({ queryKey: ['orders'] });
      void qc.invalidateQueries({ queryKey: ['clients'] });
      void qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
    },
    onError: (err) => setFormError(err instanceof Error ? err.message : 'สร้างใบงานไม่สำเร็จ'),
  });

  const deleteOrderMutation = useMutation({
    mutationFn: (id: number) => apiFetch<void>(`/api/orders/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setSelectedOrder(null);
      void qc.invalidateQueries({ queryKey: ['orders'] });
      void qc.invalidateQueries({ queryKey: ['clients'] });
      void qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
    },
    onError: (err) => alert(err instanceof Error ? err.message : 'ลบใบงานไม่สำเร็จ'),
  });

  const handleExport = () => {
    exportToCsv(
      `backlog_orders_${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'เลขที่ใบงาน',
        'แบรนด์',
        'SKU',
        'สินค้า',
        'ความเร่งด่วน',
        'สถานะ',
        'เป้าหมาย',
        'ส่งแล้ว',
        'คงเหลือค้างส่ง',
        'หน่วย',
        'สเปกบรรจุ',
        'โรงงานบรรจุ',
        'กำหนดส่ง',
        'หมายเหตุ',
      ],
      orders.map((o) => [
        o.order_no,
        o.client_name,
        o.product_sku,
        o.product_name,
        PRIORITY_META[o.priority].label,
        STAGE_META[o.stage].label,
        o.target_qty,
        o.delivered_qty,
        o.remaining_qty,
        o.product_unit,
        o.packaging_spec || '',
        o.subcontractor || '',
        o.due_date || '',
        o.note || '',
      ])
    );
  };

  const filteredProductsForNew = newClientId
    ? products.filter((p) => p.client_id === Number(newClientId))
    : products;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-neutral-900 dark:text-white">
            งานค้างส่ง & แผนผลิต (OEM Backlog & Pipeline)
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
            พบ {formatNumber(orders.length)} ใบงาน • ด่วนมาก{' '}
            {formatNumber(orders.filter((o) => o.priority === 'URGENT' && o.stage !== 'COMPLETED').length)}{' '}
            รายการ
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-xl bg-neutral-100 dark:bg-[#212121] p-1 border border-neutral-200/80 dark:border-white/[0.08]">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
                viewMode === 'table'
                  ? 'bg-white dark:bg-[#303030] text-neutral-950 dark:text-white shadow-2xs'
                  : 'text-neutral-500'
              }`}
            >
              <ListChecks className="w-3.5 h-3.5" />
              <span>ตารางค้างส่ง</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('pipeline')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
                viewMode === 'pipeline'
                  ? 'bg-white dark:bg-[#303030] text-neutral-950 dark:text-white shadow-2xs'
                  : 'text-neutral-500'
              }`}
            >
              <KanbanSquare className="w-3.5 h-3.5" />
              <span>บอร์ดขั้นตอน</span>
            </button>
          </div>

          <button type="button" onClick={handleExport} className="owui-btn-secondary">
            <Download className="w-4 h-4" />
            <span>Export CSV</span>
          </button>

          {canCreate && (
            <button
              type="button"
              onClick={() => {
                setFormError(null);
                setNewClientId(clients[0]?.id ? String(clients[0].id) : '');
                setNewProductId('');
                setCreateOpen(true);
              }}
              className="owui-btn-primary"
            >
              <Plus className="w-4 h-4" />
              <span>สร้างใบงาน</span>
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
        <div ref={searchBoxRef} className="relative md:col-span-5">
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
                  if (q.trim().length >= 2 && orders.length > 0) {
                    searchHistory.recordSearch(q.trim(), orders.length);
                  }
                  setHistoryOpen(false);
                  setHistoryHighlight(-1);
                }
              }
            }}
            placeholder="ค้นหาเลขที่ใบงาน, PO, สเปกบรรจุ, โรงงานบรรจุ..."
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
        <select
          value={clientFilter}
          onChange={(e) => setClientFilter(e.target.value)}
          className="owui-pill-input md:col-span-3"
        >
          <option value="ALL">ทุกแบรนด์ลูกค้า</option>
          {clients.map((c) => (
            <option key={c.id} value={String(c.id)}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          className="owui-pill-input md:col-span-2"
        >
          <option value="ALL">ทุกระดับความด่วน</option>
          <option value="URGENT">ด่วนมาก</option>
          <option value="HIGH">สูง</option>
          <option value="NORMAL">ปกติ</option>
        </select>
        <select
          value={stageFilter}
          onChange={(e) => setStageFilter(e.target.value)}
          className="owui-pill-input md:col-span-2"
        >
          <option value="ALL">ทุกขั้นตอน</option>
          {(Object.keys(STAGE_META) as OrderStage[]).map((st) => (
            <option key={st} value={st}>
              {STAGE_META[st].label}
            </option>
          ))}
        </select>
      </div>

      {/* Table View */}
      {viewMode === 'table' ? (
        <div className="owui-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="owui-table-th">ใบงาน / สินค้า</th>
                  <th className="owui-table-th">แบรนด์</th>
                  <th className="owui-table-th">ความเร่งด่วน / สถานะ</th>
                  <th className="owui-table-th text-right">ความคืบหน้า / ค้างส่ง</th>
                  <th className="owui-table-th">สเปกบรรจุ / โรงงาน</th>
                  <th className="owui-table-th">กำหนดส่ง</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-sm text-neutral-500">
                      กำลังโหลดรายการใบงาน...
                    </td>
                  </tr>
                ) : orders.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-10 text-center text-sm text-neutral-500">
                      ไม่พบรายการใบงานที่ตรงกับตัวกรอง
                    </td>
                  </tr>
                ) : (
                  orders.map((o) => {
                    const pct = o.target_qty > 0 ? Math.min(100, Math.round((o.delivered_qty / o.target_qty) * 100)) : 0;
                    const uomHint = formatUomHint(o.remaining_qty, o.units_per_box, o.boxes_per_carton);
                    return (
                      <tr
                        key={o.id}
                        onClick={() => openOrderDetail(o)}
                        className="cursor-pointer hover:bg-neutral-50 dark:hover:bg-white/[0.03]"
                      >
                        <td className="owui-table-td">
                          <div className="flex items-center gap-3">
                            {o.product_image_url ? (
                              <img
                                src={o.product_image_url}
                                alt={o.product_name}
                                className="w-10 h-10 rounded-lg object-cover border border-neutral-200/80 dark:border-white/[0.08] shrink-0 bg-neutral-100"
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-lg bg-neutral-100 dark:bg-white/[0.06] flex items-center justify-center shrink-0">
                                <Package className="w-4 h-4 text-neutral-400" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="font-mono text-[11px] text-neutral-500">
                                {o.order_no} • {o.product_sku}
                              </div>
                              <div className="font-medium text-neutral-900 dark:text-neutral-100">
                                {o.product_name}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="owui-table-td text-xs">
                          <div className="font-medium text-neutral-800 dark:text-neutral-200">
                            {o.client_name}
                          </div>
                          {o.sales_channel && (
                            <div className="text-[11px] text-neutral-500">{o.sales_channel}</div>
                          )}
                        </td>
                        <td className="owui-table-td">
                          <div className="flex flex-col items-start gap-1">
                            <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${PRIORITY_META[o.priority].cls}`}>
                              {PRIORITY_META[o.priority].label}
                            </span>
                            <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${STAGE_META[o.stage].cls}`}>
                              {STAGE_META[o.stage].label}
                            </span>
                          </div>
                        </td>
                        <td className="owui-table-td text-right tabular-nums">
                          <div className="text-xs font-semibold text-neutral-900 dark:text-white">
                            ค้าง {formatNumber(o.remaining_qty)} / {formatNumber(o.target_qty)} {o.product_unit}
                          </div>
                          {uomHint && (
                            <div className="text-[11px] text-neutral-500">≈ {uomHint}</div>
                          )}
                          <div className="mt-1 h-1.5 w-28 ml-auto rounded-full bg-neutral-200 dark:bg-white/[0.1] overflow-hidden">
                            <div
                              className="h-full bg-neutral-900 dark:bg-white transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </td>
                        <td className="owui-table-td text-xs text-neutral-600 dark:text-neutral-300 max-w-[220px]">
                          <div>{o.packaging_spec || '-'}</div>
                          {o.subcontractor && (
                            <div className="text-[11px] text-sky-600 dark:text-sky-400">
                              บรรจุ: {o.subcontractor}
                            </div>
                          )}
                        </td>
                        <td className="owui-table-td text-xs text-neutral-500 whitespace-nowrap">
                          {formatDate(o.due_date)}
                          {o.milestones.length > 0 && (
                            <div className="text-[11px] text-neutral-400">
                              {o.milestones.length} ไทม์ไลน์
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Stage Pipeline Board */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {PIPELINE_GROUPS.map((grp) => {
            const grpOrders = orders.filter((o) => grp.stages.includes(o.stage));
            return (
              <div key={grp.title} className="owui-card p-4 space-y-3 bg-neutral-50/70 dark:bg-[#1b1b1b]">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                    {grp.title}
                  </h3>
                  <span className="font-mono text-xs px-2 py-0.5 rounded-full bg-neutral-200/80 dark:bg-white/[0.08] tabular-nums">
                    {grpOrders.length}
                  </span>
                </div>
                <div className="space-y-2.5">
                  {grpOrders.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-neutral-300/70 dark:border-white/[0.08] py-6 text-center text-[11px] text-neutral-400">
                      ไม่มีงานในขั้นตอนนี้
                    </div>
                  ) : (
                    grpOrders.map((o) => (
                      <div
                        key={o.id}
                        onClick={() => openOrderDetail(o)}
                        className="rounded-xl bg-white dark:bg-[#242424] border border-neutral-200/80 dark:border-white/[0.07] p-3 cursor-pointer hover:border-neutral-400 dark:hover:border-white/25 transition-colors space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            {o.product_image_url && (
                              <img
                                src={o.product_image_url}
                                alt={o.product_name}
                                className="w-8 h-8 rounded-md object-cover shrink-0 bg-neutral-100"
                              />
                            )}
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-neutral-900 dark:text-white truncate">
                                {o.product_name}
                              </div>
                              <div className="text-[11px] text-neutral-500 truncate">
                                {o.client_name}
                              </div>
                            </div>
                          </div>
                          <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-medium shrink-0 ${PRIORITY_META[o.priority].cls}`}>
                            {PRIORITY_META[o.priority].label}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] tabular-nums">
                          <span className="font-mono text-neutral-500">{o.order_no}</span>
                          <span className="font-semibold">
                            ค้าง {formatNumber(o.remaining_qty)} {o.product_unit}
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Order Detail & Milestone Modal */}
      <Modal
        open={Boolean(selectedOrder)}
        onClose={() => setSelectedOrder(null)}
        title={selectedOrder ? `${selectedOrder.order_no} — ${selectedOrder.product_name}` : ''}
        subtitle={selectedOrder ? `${selectedOrder.client_name} • ${selectedOrder.product_sku}` : ''}
        maxWidth="max-w-2xl"
      >
        {selectedOrder && (
          <div className="space-y-5">
            <div className="flex items-start gap-4 rounded-xl bg-neutral-100/70 dark:bg-[#171717] p-3.5">
              {selectedOrder.product_image_url && (
                <img
                  src={selectedOrder.product_image_url}
                  alt={selectedOrder.product_name}
                  className="w-16 h-16 rounded-xl object-cover shrink-0 bg-white"
                />
              )}
              <div className="flex-1 text-xs space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`px-2 py-0.5 rounded-full font-medium ${PRIORITY_META[selectedOrder.priority].cls}`}>
                    {PRIORITY_META[selectedOrder.priority].label}
                  </span>
                  <span className="tabular-nums font-semibold">
                    เป้าหมาย {formatNumber(selectedOrder.target_qty)} {selectedOrder.product_unit}
                  </span>
                  <span className="text-neutral-500">
                    (ส่งแล้ว {formatNumber(selectedOrder.delivered_qty)} • ค้าง{' '}
                    {formatNumber(selectedOrder.remaining_qty)})
                  </span>
                </div>
                {selectedOrder.packaging_spec && (
                  <div className="text-neutral-600 dark:text-neutral-300">
                    สเปกบรรจุ: {selectedOrder.packaging_spec}
                  </div>
                )}
                {selectedOrder.subcontractor && (
                  <div className="text-sky-600 dark:text-sky-400">
                    โรงงานรับบรรจุ: {selectedOrder.subcontractor}
                  </div>
                )}
                {selectedOrder.due_date && (
                  <div className="flex items-center gap-1 text-neutral-500">
                    <Calendar className="w-3.5 h-3.5" />
                    <span>กำหนดส่ง: {formatDate(selectedOrder.due_date)}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Update Stage & Delivered Qty */}
            {canUpdate && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                updateOrderMutation.mutate({
                  id: selectedOrder.id,
                  stage: stageDraft,
                  delivered_qty: Number(deliveredDraft) || 0,
                  note: noteDraft.trim() || null,
                });
              }}
              className="space-y-3 border-b border-neutral-200/70 dark:border-white/[0.07] pb-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">ขั้นตอนปัจจุบัน</label>
                  <select
                    value={stageDraft}
                    onChange={(e) => setStageDraft(e.target.value as OrderStage)}
                    className="owui-input"
                  >
                    {(Object.keys(STAGE_META) as OrderStage[]).map((st) => (
                      <option key={st} value={st}>
                        {STAGE_META[st].label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">
                    จำนวนที่ส่งแล้ว (สูงสุด {formatNumber(selectedOrder.target_qty)})
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={selectedOrder.target_qty}
                    value={deliveredDraft}
                    onChange={(e) => setDeliveredDraft(e.target.value)}
                    className="owui-input tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">หมายเหตุความคืบหน้า</label>
                <input
                  type="text"
                  maxLength={500}
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  className="owui-input"
                />
              </div>
              <div className="flex items-center justify-between">
                {isAdmin ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (confirm(`ยืนยันการลบใบงาน ${selectedOrder.order_no}?`)) {
                        deleteOrderMutation.mutate(selectedOrder.id);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400 hover:underline"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>ลบใบงาน</span>
                  </button>
                ) : (
                  <span />
                )}
                <button
                  type="submit"
                  disabled={updateOrderMutation.isPending}
                  className="owui-btn-primary text-xs"
                >
                  {updateOrderMutation.isPending ? 'กำลังบันทึก...' : 'อัปเดตสถานะงาน'}
                </button>
              </div>
            </form>
            )}

            {/* Milestones Timeline */}
            <div className="space-y-3">
              <h4 className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                ไทม์ไลน์รับสาร / รับขวด / แบ่งส่ง ({selectedOrder.milestones.length})
              </h4>
              {selectedOrder.milestones.length > 0 && (
                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {selectedOrder.milestones.map((ms) => (
                    <div
                      key={ms.id}
                      className="rounded-xl bg-neutral-100/70 dark:bg-[#171717] px-3 py-2 text-xs flex items-start justify-between gap-2"
                    >
                      <div>
                        <div className="font-medium text-neutral-900 dark:text-neutral-100">
                          {ms.title}
                        </div>
                        {ms.note && <div className="text-neutral-500">{ms.note}</div>}
                      </div>
                      <div className="text-right shrink-0 text-[11px] text-neutral-500 tabular-nums">
                        {ms.milestone_date && <div>{formatDate(ms.milestone_date)}</div>}
                        {ms.qty !== null && (
                          <div className="font-semibold text-neutral-700 dark:text-neutral-300">
                            {formatNumber(ms.qty)} {selectedOrder.product_unit}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {canUpdate && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!msTitle.trim()) return;
                  addMilestoneMutation.mutate();
                }}
                className="grid grid-cols-1 sm:grid-cols-12 gap-2"
              >
                <input
                  type="text"
                  required
                  maxLength={150}
                  value={msTitle}
                  onChange={(e) => setMsTitle(e.target.value)}
                  placeholder="เพิ่มเหตุการณ์ เช่น ขวดเข้ารอบ 2..."
                  className="owui-input sm:col-span-5 text-xs"
                />
                <input
                  type="date"
                  value={msDate}
                  onChange={(e) => setMsDate(e.target.value)}
                  className="owui-input sm:col-span-3 text-xs"
                />
                <input
                  type="number"
                  min={0}
                  value={msQty}
                  onChange={(e) => setMsQty(e.target.value)}
                  placeholder="จำนวน"
                  className="owui-input sm:col-span-2 text-xs tabular-nums"
                />
                <button
                  type="submit"
                  disabled={addMilestoneMutation.isPending}
                  className="owui-btn-secondary sm:col-span-2 text-xs"
                >
                  เพิ่ม
                </button>
              </form>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Create Order Modal (Admin Only) */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="สร้างใบงานค้างส่ง / แผนผลิตใหม่"
        subtitle="กำหนดแบรนด์ สินค้า จำนวนเป้าหมาย และขั้นตอนเริ่มต้น"
        maxWidth="max-w-xl"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createOrderMutation.mutate();
          }}
          className="space-y-4"
        >
          {formError && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/20 px-3.5 py-2.5 text-xs text-red-600 dark:text-red-400">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">แบรนด์ลูกค้า *</label>
              <select
                required
                value={newClientId}
                onChange={(e) => {
                  setNewClientId(e.target.value);
                  setNewProductId('');
                }}
                className="owui-input"
              >
                <option value="">-- เลือกแบรนด์ --</option>
                {clients.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">สินค้า *</label>
              <select
                required
                value={newProductId}
                onChange={(e) => setNewProductId(e.target.value)}
                className="owui-input"
              >
                <option value="">-- เลือกสินค้า --</option>
                {filteredProductsForNew.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.sku} — {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">จำนวนเป้าหมาย *</label>
              <input
                type="number"
                required
                min={1}
                value={newTargetQty}
                onChange={(e) => setNewTargetQty(e.target.value)}
                className="owui-input tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">ความเร่งด่วน</label>
              <select
                value={newPriority}
                onChange={(e) => setNewPriority(e.target.value as OrderPriority)}
                className="owui-input"
              >
                <option value="URGENT">ด่วนมาก</option>
                <option value="HIGH">สูง</option>
                <option value="NORMAL">ปกติ</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">ขั้นตอนเริ่มต้น</label>
              <select
                value={newStage}
                onChange={(e) => setNewStage(e.target.value as OrderStage)}
                className="owui-input"
              >
                {(Object.keys(STAGE_META) as OrderStage[]).map((st) => (
                  <option key={st} value={st}>
                    {STAGE_META[st].label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">ช่องทางจำหน่าย</label>
              <input
                type="text"
                maxLength={80}
                value={newChannel}
                onChange={(e) => setNewChannel(e.target.value)}
                placeholder="เช่น 7-11, คลินิก"
                className="owui-input"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">กำหนดส่ง</label>
              <input
                type="date"
                value={newDueDate}
                onChange={(e) => setNewDueDate(e.target.value)}
                className="owui-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">สเปกบรรจุ</label>
              <input
                type="text"
                maxLength={200}
                value={newPackSpec}
                onChange={(e) => setNewPackSpec(e.target.value)}
                placeholder="เช่น กล่องสี+ชริ้ง"
                className="owui-input"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">โรงงานรับบรรจุ (ถ้ามี)</label>
              <input
                type="text"
                maxLength={120}
                value={newSubcon}
                onChange={(e) => setNewSubcon(e.target.value)}
                placeholder="เช่น มั่งคั่งแล็บ"
                className="owui-input"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">หมายเหตุ</label>
            <textarea
              rows={2}
              maxLength={500}
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              className="owui-input"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="owui-btn-secondary"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={createOrderMutation.isPending}
              className="owui-btn-primary"
            >
              {createOrderMutation.isPending ? 'กำลังสร้าง...' : 'สร้างใบงาน'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

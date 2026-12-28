import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Download, Edit3, Plus, RotateCcw, Search, X } from 'lucide-react';
import { apiFetch } from '../api/client';
import { Modal } from '../components/Modal';
import { SearchHistoryDropdown } from '../components/SearchHistoryDropdown';
import { useAuth } from '../context/AuthContext';
import { filterHistoryItems, useSearchHistory } from '../hooks/useSearchHistory';
import type { Client } from '../types';
import { exportToCsv, formatNumber } from '../utils/format';

type ClientStatusFilter = 'ALL' | 'ACTIVE' | 'INACTIVE';

const PAGE_SIZE = 50;

export const ClientsPage: React.FC = () => {
  const { user, can } = useAuth();
  const canCreate = can('clients', 'create');
  const canUpdate = can('clients', 'update');
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialQ = searchParams.get('q') || '';
  const initialStatusRaw = (searchParams.get('status') || 'ALL').toUpperCase();
  const initialStatus: ClientStatusFilter =
    initialStatusRaw === 'ACTIVE' || initialStatusRaw === 'INACTIVE'
      ? initialStatusRaw
      : 'ALL';

  const [q, setQ] = useState(initialQ);
  const [debouncedQ, setDebouncedQ] = useState(initialQ);
  const [statusFilter, setStatusFilter] = useState<ClientStatusFilter>(initialStatus);
  const [page, setPage] = useState(1);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyHighlight, setHistoryHighlight] = useState(-1);
  const searchHistory = useSearchHistory('clients', user?.username);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Client | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [code, setCode] = useState('');
  const [codeMode, setCodeMode] = useState<'auto' | 'custom'>('auto');
  const [autoSuggestedCode, setAutoSuggestedCode] = useState('');
  const [name, setName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [channels, setChannels] = useState('');
  const [note, setNote] = useState('');
  const [isActive, setIsActive] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQ(q);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [q]);

  useEffect(() => {
    const next = new URLSearchParams();
    if (debouncedQ.trim()) next.set('q', debouncedQ.trim());
    if (statusFilter !== 'ALL') next.set('status', statusFilter);
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }, [debouncedQ, statusFilter, searchParams, setSearchParams]);

  useEffect(() => {
    setPage(1);
  }, [debouncedQ, statusFilter]);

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

  const { data: clients = [], isLoading } = useQuery<Client[]>({
    queryKey: ['clients', debouncedQ, statusFilter],
    queryFn: () => {
      const params = new URLSearchParams();
      if (debouncedQ.trim()) params.set('q', debouncedQ.trim());
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      const qs = params.toString();
      return apiFetch<Client[]>(`/api/clients${qs ? `?${qs}` : ''}`);
    },
  });

  useEffect(() => {
    const trimmed = debouncedQ.trim();
    if (trimmed.length < 2 || isLoading || clients.length === 0) return;
    const timer = window.setTimeout(() => {
      searchHistory.recordSearch(trimmed, clients.length);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [debouncedQ, isLoading, clients.length, searchHistory.recordSearch]);

  const filteredHistory = useMemo(
    () => filterHistoryItems(searchHistory.items, q),
    [searchHistory.items, q]
  );

  const totalSkus = clients.reduce((sum, c) => sum + c.product_count, 0);
  const totalOrders = clients.reduce((sum, c) => sum + c.active_order_count, 0);

  const totalPages = Math.max(1, Math.ceil(clients.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageStartIdx = (currentPage - 1) * PAGE_SIZE;
  const pagedClients = clients.slice(pageStartIdx, pageStartIdx + PAGE_SIZE);
  const rangeStart = clients.length === 0 ? 0 : pageStartIdx + 1;
  const rangeEnd = Math.min(pageStartIdx + PAGE_SIZE, clients.length);

  const hasActiveFilters = Boolean(q.trim() || statusFilter !== 'ALL');
  const clearFilters = () => {
    setQ('');
    setDebouncedQ('');
    setStatusFilter('ALL');
    setPage(1);
    searchInputRef.current?.focus();
  };

  const {
    data: nextCodeData,
    isFetching: loadingNextCode,
    refetch: refetchNextCode,
  } = useQuery<{ prefix: string; next_seq: number; code: string }>({
    queryKey: ['next-client-code'],
    queryFn: () =>
      apiFetch<{ prefix: string; next_seq: number; code: string }>(
        '/api/clients/next-code'
      ),
    enabled: modalOpen && !editing,
    staleTime: 0,
    gcTime: 0,
  });

  useEffect(() => {
    if (!modalOpen || editing || !nextCodeData) return;
    setAutoSuggestedCode(nextCodeData.code);
    if (codeMode === 'auto') {
      setCode(nextCodeData.code);
    }
  }, [nextCodeData, modalOpen, editing, codeMode]);

  const openCreate = () => {
    setEditing(null);
    setCode('');
    setCodeMode('auto');
    setAutoSuggestedCode('');
    setName('');
    setContactName('');
    setPhone('');
    setChannels('');
    setNote('');
    setIsActive(true);
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (c: Client) => {
    setEditing(c);
    setCode(c.code);
    setCodeMode('custom');
    setAutoSuggestedCode('');
    setName(c.name);
    setContactName(c.contact_name || '');
    setPhone(c.phone || '');
    setChannels(c.channels || '');
    setNote(c.note || '');
    setIsActive(c.is_active);
    setFormError(null);
    setModalOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        code: editing ? code.trim() : code.trim() || null,
        name: name.trim(),
        contact_name: contactName.trim() || null,
        phone: phone.trim() || null,
        channels: channels.trim() || null,
        note: note.trim() || null,
        is_active: isActive,
      };
      if (editing) {
        return apiFetch<Client>(`/api/clients/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch<Client>('/api/clients', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['clients'] });
      void qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      void qc.invalidateQueries({ queryKey: ['next-client-code'] });
      setModalOpen(false);
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ');
    },
  });

  const handleExport = () => {
    exportToCsv(
      `clients_${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'รหัสลูกค้า',
        'ชื่อลูกค้า / แบรนด์',
        'ผู้ติดต่อ',
        'โทรศัพท์',
        'ช่องทางจำหน่าย',
        'หมายเหตุ',
        'จำนวน SKU',
        'สต็อก FG',
        'งานค้างส่ง',
        'สถานะ',
      ],
      clients.map((c) => [
        c.code,
        c.name,
        c.contact_name || '',
        c.phone || '',
        c.channels || '',
        c.note || '',
        c.product_count,
        c.fg_units,
        c.active_order_count,
        c.is_active ? 'ปกติ' : 'ระงับ',
      ])
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-neutral-900 dark:text-white">
            ลูกค้า / แบรนด์ (OEM Clients)
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            กดปุ่ม{' '}
            <kbd className="font-mono px-1.5 py-0.5 rounded bg-neutral-200 dark:bg-white/10">
              /
            </kbd>{' '}
            เพื่อค้นหารหัสลูกค้า ชื่อแบรนด์ ผู้ติดต่อ หรือช่องทางจำหน่าย
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExport}
            disabled={clients.length === 0}
            className="owui-btn-secondary"
          >
            <Download className="w-4 h-4" />
            <span>Export CSV</span>
          </button>
          {canCreate && (
            <button type="button" onClick={openCreate} className="owui-btn-primary">
              <Plus className="w-4 h-4" />
              <span>เพิ่มลูกค้าใหม่</span>
            </button>
          )}
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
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
              if (e.key === 'ArrowDown' && historyOpen && filteredHistory.length > 0) {
                e.preventDefault();
                setHistoryHighlight((idx) => (idx + 1) % filteredHistory.length);
              } else if (e.key === 'ArrowUp' && historyOpen && filteredHistory.length > 0) {
                e.preventDefault();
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
                  historyHighlight < filteredHistory.length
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
                  if (q.trim().length >= 2 && clients.length > 0) {
                    searchHistory.recordSearch(q.trim(), clients.length);
                  }
                  setHistoryOpen(false);
                  setHistoryHighlight(-1);
                }
              }
            }}
            placeholder="ค้นหารหัสลูกค้า (Cxxx), ชื่อแบรนด์, ผู้ติดต่อ, เบอร์โทร หรือช่องทาง..."
            className="owui-pill-input pl-11 pr-9"
          />
          {q && (
            <button
              type="button"
              onClick={() => {
                setQ('');
                setDebouncedQ('');
                searchInputRef.current?.focus();
              }}
              aria-label="ล้างคำค้นหา"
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
            onSelect={(val) => {
              setQ(val);
              setDebouncedQ(val);
              searchHistory.recordSearch(val);
              setHistoryOpen(false);
              setHistoryHighlight(-1);
            }}
            onTogglePin={searchHistory.togglePin}
            onRemove={searchHistory.removeItem}
            onClear={searchHistory.clearHistory}
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as ClientStatusFilter)}
          className="owui-input sm:w-44"
        >
          <option value="ALL">ทุกสถานะ</option>
          <option value="ACTIVE">ปกติ (ใช้งาน)</option>
          <option value="INACTIVE">ระงับใช้งาน</option>
        </select>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="owui-btn-secondary whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>ล้างตัวกรอง</span>
          </button>
        )}
      </div>

      {/* Summary line */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500 dark:text-neutral-400 px-1 tabular-nums">
        <span>
          พบ{' '}
          <span className="font-medium text-neutral-800 dark:text-neutral-200">
            {formatNumber(clients.length, 0)}
          </span>{' '}
          รายการ • {formatNumber(totalSkus, 0)} SKUs • {formatNumber(totalOrders, 0)}{' '}
          งานค้างส่ง
          {hasActiveFilters ? ' (กำลังใช้ตัวกรอง)' : ''}
        </span>
      </div>

      {/* Table Card */}
      <div className="owui-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="owui-table-th">รหัสลูกค้า</th>
                <th className="owui-table-th">ชื่อลูกค้า / หมายเหตุ</th>
                <th className="owui-table-th">ผู้ติดต่อ / โทรศัพท์</th>
                <th className="owui-table-th">ช่องทาง</th>
                <th className="owui-table-th text-right">SKU</th>
                <th className="owui-table-th text-right">สต็อก FG</th>
                <th className="owui-table-th text-right">งานค้างส่ง</th>
                <th className="owui-table-th text-center">สถานะ</th>
                {canUpdate && <th className="owui-table-th text-right">จัดการ</th>}
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td
                    colSpan={canUpdate ? 9 : 8}
                    className="p-8 text-center text-sm text-neutral-500"
                  >
                    กำลังโหลดข้อมูลลูกค้า...
                  </td>
                </tr>
              ) : pagedClients.length === 0 ? (
                <tr>
                  <td
                    colSpan={canUpdate ? 9 : 8}
                    className="p-10 text-center text-sm text-neutral-500"
                  >
                    ไม่พบรายการลูกค้า
                  </td>
                </tr>
              ) : (
                pagedClients.map((c) => {
                  const channelList = (c.channels || '')
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean);
                  return (
                    <tr
                      key={c.id}
                      className={`hover:bg-neutral-50 dark:hover:bg-white/[0.03] ${
                        !c.is_active ? 'opacity-65' : ''
                      }`}
                    >
                      <td className="owui-table-td font-mono text-xs whitespace-nowrap text-neutral-900 dark:text-neutral-100">
                        {c.code}
                      </td>
                      <td className="owui-table-td">
                        <div className="text-sm text-neutral-900 dark:text-neutral-100">
                          {c.name}
                        </div>
                        {c.note && (
                          <div className="text-xs text-neutral-500 line-clamp-1">
                            {c.note}
                          </div>
                        )}
                      </td>
                      <td className="owui-table-td text-xs">
                        <div>{c.contact_name || '-'}</div>
                        {c.phone && (
                          <div className="text-neutral-500 tabular-nums whitespace-pre-line">
                            {c.phone}
                          </div>
                        )}
                      </td>
                      <td className="owui-table-td text-xs">
                        {channelList.length === 0 ? (
                          <span className="text-neutral-400">-</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {channelList.map((ch) => (
                              <span
                                key={ch}
                                className="px-2 py-0.5 rounded-full text-[10px] bg-neutral-100 dark:bg-white/[0.07] text-neutral-600 dark:text-neutral-300"
                              >
                                {ch}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="owui-table-td text-right text-xs tabular-nums whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => navigate(`/products?client_id=${c.id}`)}
                          title="ดูสินค้าของลูกค้านี้"
                          className="text-sky-600 dark:text-sky-400 hover:underline font-medium"
                        >
                          {formatNumber(c.product_count, 0)}
                        </button>
                      </td>
                      <td className="owui-table-td text-right text-xs tabular-nums whitespace-nowrap text-emerald-600 dark:text-emerald-400">
                        {formatNumber(c.fg_units)}
                      </td>
                      <td className="owui-table-td text-right text-xs tabular-nums whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => navigate(`/orders?client_id=${c.id}`)}
                          title="ดูงานค้างส่งของลูกค้านี้"
                          className={`hover:underline font-medium ${
                            c.active_order_count > 0
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-neutral-500 dark:text-neutral-400'
                          }`}
                        >
                          {formatNumber(c.active_order_count, 0)}
                        </button>
                      </td>
                      <td className="owui-table-td text-center whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] ${
                            c.is_active
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                              : 'bg-neutral-200 text-neutral-500 dark:bg-white/10'
                          }`}
                        >
                          {c.is_active ? 'ปกติ' : 'ระงับ'}
                        </span>
                      </td>
                      {canUpdate && (
                        <td className="owui-table-td text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openEdit(c)}
                            className="owui-btn-ghost text-xs px-2.5 py-1"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>แก้ไข</span>
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-neutral-200/70 dark:border-white/[0.06] text-xs text-neutral-500 dark:text-neutral-400">
          <span className="tabular-nums">
            แสดง {formatNumber(rangeStart, 0)}–{formatNumber(rangeEnd, 0)} จาก{' '}
            {formatNumber(clients.length, 0)} รายการ
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="owui-btn-secondary px-3 py-1 text-xs disabled:opacity-40"
            >
              ก่อนหน้า
            </button>
            <span className="tabular-nums px-1">
              หน้า {formatNumber(currentPage, 0)} / {formatNumber(totalPages, 0)}
            </span>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="owui-btn-secondary px-3 py-1 text-xs disabled:opacity-40"
            >
              ถัดไป
            </button>
          </div>
        </div>
      </div>

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `แก้ไขข้อมูลลูกค้า: ${editing.code}` : 'เพิ่มลูกค้าใหม่'}
        subtitle="บันทึกข้อมูลเจ้าของแบรนด์และช่องทางจำหน่ายหลัก"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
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
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-xs font-medium">รหัสลูกค้า *</label>
                {!editing && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                      codeMode === 'auto'
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {codeMode === 'auto' ? 'อัตโนมัติ' : 'กำหนดเอง'}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  required={Boolean(editing)}
                  maxLength={32}
                  value={code}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCode(val);
                    if (!editing) {
                      if (
                        autoSuggestedCode &&
                        val.trim().toUpperCase() === autoSuggestedCode
                      ) {
                        setCodeMode('auto');
                      } else {
                        setCodeMode('custom');
                      }
                    }
                  }}
                  placeholder={
                    !editing && loadingNextCode
                      ? 'กำลังคำนวณรหัสถัดไป...'
                      : 'C016'
                  }
                  className="owui-input font-mono"
                />
                {!editing && (
                  <button
                    type="button"
                    onClick={() => {
                      setCodeMode('auto');
                      if (autoSuggestedCode) {
                        setCode(autoSuggestedCode);
                      }
                      void refetchNextCode();
                    }}
                    title={
                      codeMode === 'custom'
                        ? `กลับไปใช้รหัสอัตโนมัติ (${autoSuggestedCode || 'Cxxx'})`
                        : 'ดึงรหัสอัตโนมัติล่าสุด'
                    }
                    className="owui-btn-secondary px-2.5 shrink-0"
                  >
                    <RotateCcw
                      className={`w-3.5 h-3.5 ${loadingNextCode ? 'animate-spin' : ''}`}
                    />
                  </button>
                )}
              </div>
              {!editing && (
                <p className="text-[10px] text-neutral-500 dark:text-neutral-400 mt-1">
                  {codeMode === 'auto'
                    ? 'รันต่ออัตโนมัติ (Cxxx) · พิมพ์แก้ไขเป็นรหัสเองได้ทันที'
                    : `ใช้รหัสที่กำหนดเอง · กดปุ่ม ↺ เพื่อกลับไปใช้ ${autoSuggestedCode || 'รหัสอัตโนมัติ'}`}
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                ชื่อลูกค้า / แบรนด์ *
              </label>
              <input
                type="text"
                required
                maxLength={150}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="เช่น บริษัท ..."
                className="owui-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">ผู้ติดต่อ</label>
              <input
                type="text"
                maxLength={120}
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                className="owui-input"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">เบอร์โทรศัพท์</label>
              <input
                type="text"
                maxLength={50}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="owui-input"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">
              ช่องทางจำหน่าย (คั่นด้วย ,)
            </label>
            <input
              type="text"
              maxLength={120}
              value={channels}
              onChange={(e) => setChannels(e.target.value)}
              placeholder="เช่น 7-11,คลินิก,ออนไลน์"
              className="owui-input"
            />
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">หมายเหตุ</label>
            <textarea
              rows={2}
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="owui-input"
            />
          </div>

          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="rounded"
            />
            <span>เปิดใช้งานลูกค้า/แบรนด์นี้</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="owui-btn-secondary"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="owui-btn-primary disabled:opacity-50"
            >
              {saveMutation.isPending ? 'กำลังบันทึก...' : 'บันทึกข้อมูล'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

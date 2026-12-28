import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Download, Edit3, Plus, RotateCcw, Search, X } from 'lucide-react';
import { apiFetch } from '../api/client';
import { Modal } from '../components/Modal';
import { SearchHistoryDropdown } from '../components/SearchHistoryDropdown';
import { useAuth } from '../context/AuthContext';
import { filterHistoryItems, useSearchHistory } from '../hooks/useSearchHistory';
import type { Supplier } from '../types';
import { exportToCsv, formatNumber } from '../utils/format';

type SupplierStatusFilter = 'ALL' | 'ACTIVE' | 'INACTIVE';

const PAGE_SIZE = 50;

export const SuppliersPage: React.FC = () => {
  const { user, can } = useAuth();
  const canCreate = can('suppliers', 'create');
  const canUpdate = can('suppliers', 'update');
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialQ = searchParams.get('q') || '';
  const initialStatusRaw = (searchParams.get('status') || 'ALL').toUpperCase();
  const initialStatus: SupplierStatusFilter =
    initialStatusRaw === 'ACTIVE' || initialStatusRaw === 'INACTIVE'
      ? initialStatusRaw
      : 'ALL';

  const [q, setQ] = useState(initialQ);
  const [debouncedQ, setDebouncedQ] = useState(initialQ);
  const [statusFilter, setStatusFilter] = useState<SupplierStatusFilter>(initialStatus);
  const [page, setPage] = useState(1);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyHighlight, setHistoryHighlight] = useState(-1);
  const searchHistory = useSearchHistory('suppliers', user?.username);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [code, setCode] = useState('');
  const [codeMode, setCodeMode] = useState<'auto' | 'custom'>('auto');
  const [autoSuggestedCode, setAutoSuggestedCode] = useState('');
  const [legacyCode, setLegacyCode] = useState('');
  const [name, setName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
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

  const { data: suppliers = [], isLoading } = useQuery<Supplier[]>({
    queryKey: ['suppliers', debouncedQ, statusFilter],
    queryFn: () => {
      const params = new URLSearchParams();
      if (debouncedQ.trim()) params.set('q', debouncedQ.trim());
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      const qs = params.toString();
      return apiFetch<Supplier[]>(`/api/suppliers${qs ? `?${qs}` : ''}`);
    },
  });

  useEffect(() => {
    const trimmed = debouncedQ.trim();
    if (trimmed.length < 2 || isLoading || suppliers.length === 0) return;
    const timer = window.setTimeout(() => {
      searchHistory.recordSearch(trimmed, suppliers.length);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [debouncedQ, isLoading, suppliers.length, searchHistory.recordSearch]);

  const filteredHistory = useMemo(
    () => filterHistoryItems(searchHistory.items, q),
    [searchHistory.items, q]
  );

  const totalPages = Math.max(1, Math.ceil(suppliers.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageStartIdx = (currentPage - 1) * PAGE_SIZE;
  const pagedSuppliers = suppliers.slice(pageStartIdx, pageStartIdx + PAGE_SIZE);
  const rangeStart = suppliers.length === 0 ? 0 : pageStartIdx + 1;
  const rangeEnd = Math.min(pageStartIdx + PAGE_SIZE, suppliers.length);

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
    queryKey: ['next-supplier-code'],
    queryFn: () =>
      apiFetch<{ prefix: string; next_seq: number; code: string }>(
        '/api/suppliers/next-code'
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
    setLegacyCode('');
    setName('');
    setContactName('');
    setPhone('');
    setEmail('');
    setAddress('');
    setIsActive(true);
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (s: Supplier) => {
    setEditing(s);
    setCode(s.code);
    setCodeMode('custom');
    setAutoSuggestedCode('');
    setLegacyCode(s.legacy_code || '');
    setName(s.name);
    setContactName(s.contact_name || '');
    setPhone(s.phone || '');
    setEmail(s.email || '');
    setAddress(s.address || '');
    setIsActive(s.is_active);
    setError(null);
    setModalOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        code: editing ? code.trim() : code.trim() || null,
        legacy_code: legacyCode.trim() || null,
        name: name.trim(),
        contact_name: contactName.trim() || null,
        phone: phone.trim() || null,
        email: email.trim() || null,
        address: address.trim() || null,
        is_active: isActive,
      };
      if (editing) {
        return apiFetch<Supplier>(`/api/suppliers/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch<Supplier>('/api/suppliers', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['suppliers'] });
      void qc.invalidateQueries({ queryKey: ['suppliers-active'] });
      void qc.invalidateQueries({ queryKey: ['next-supplier-code'] });
      setModalOpen(false);
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ'),
  });

  const handleExport = () => {
    exportToCsv(
      `suppliers_${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'รหัสคู่ค้า',
        'รหัสเดิม',
        'ชื่อบริษัท / ร้านค้า',
        'ผู้ติดต่อ',
        'โทรศัพท์',
        'อีเมล',
        'ที่อยู่',
        'จำนวนสินค้าที่ผูก',
        'จำนวนใบรับเข้า',
        'สถานะ',
      ],
      suppliers.map((s) => [
        s.code,
        s.legacy_code || '',
        s.name,
        s.contact_name || '',
        s.phone || '',
        s.email || '',
        s.address || '',
        s.product_count ?? 0,
        s.inbound_count ?? 0,
        s.is_active ? 'ปกติ' : 'ระงับ',
      ])
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-neutral-900 dark:text-white">
            ข้อมูลคู่ค้า / ซัพพลายเออร์ (Suppliers)
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            กดปุ่ม{' '}
            <kbd className="font-mono px-1.5 py-0.5 rounded bg-neutral-200 dark:bg-white/10">
              /
            </kbd>{' '}
            เพื่อค้นหารหัสคู่ค้า รหัสเดิม ชื่อบริษัท หรือเบอร์โทร
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExport}
            disabled={suppliers.length === 0}
            className="owui-btn-secondary"
          >
            <Download className="w-4 h-4" />
            <span>Export CSV</span>
          </button>
          {canCreate && (
            <button type="button" onClick={openCreate} className="owui-btn-primary">
              <Plus className="w-4 h-4" />
              <span>เพิ่มคู่ค้าใหม่</span>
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
                  if (q.trim().length >= 2 && suppliers.length > 0) {
                    searchHistory.recordSearch(q.trim(), suppliers.length);
                  }
                  setHistoryOpen(false);
                  setHistoryHighlight(-1);
                }
              }
            }}
            placeholder="ค้นหารหัสคู่ค้า (SUP-xxxx / รหัสเดิม), ชื่อบริษัท, ผู้ติดต่อ หรือเบอร์โทร..."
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
          onChange={(e) => setStatusFilter(e.target.value as SupplierStatusFilter)}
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
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500 dark:text-neutral-400 px-1">
        <span>
          พบ <span className="font-medium text-neutral-800 dark:text-neutral-200 tabular-nums">{formatNumber(suppliers.length, 0)}</span> รายการ
          {hasActiveFilters ? ' (กำลังใช้ตัวกรอง)' : ''}
        </span>
      </div>

      {/* Table Card */}
      <div className="owui-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="owui-table-th">รหัสคู่ค้า</th>
                <th className="owui-table-th">ชื่อบริษัท / ที่อยู่</th>
                <th className="owui-table-th">ผู้ติดต่อ</th>
                <th className="owui-table-th">โทรศัพท์ / อีเมล</th>
                <th className="owui-table-th text-center">ผูกข้อมูล</th>
                <th className="owui-table-th text-center">สถานะ</th>
                {canUpdate && <th className="owui-table-th text-right">จัดการ</th>}
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td
                    colSpan={canUpdate ? 7 : 6}
                    className="p-8 text-center text-sm text-neutral-500"
                  >
                    กำลังโหลดข้อมูลคู่ค้า...
                  </td>
                </tr>
              ) : pagedSuppliers.length === 0 ? (
                <tr>
                  <td
                    colSpan={canUpdate ? 7 : 6}
                    className="p-10 text-center text-sm text-neutral-500"
                  >
                    ไม่พบรายการคู่ค้า
                  </td>
                </tr>
              ) : (
                pagedSuppliers.map((s) => {
                  const pCount = s.product_count ?? 0;
                  const iCount = s.inbound_count ?? 0;
                  return (
                    <tr
                      key={s.id}
                      className="hover:bg-neutral-50 dark:hover:bg-white/[0.03]"
                    >
                      <td className="owui-table-td font-mono text-xs whitespace-nowrap">
                        <div className="text-neutral-900 dark:text-neutral-100">
                          {s.code}
                        </div>
                        {s.legacy_code && s.legacy_code !== s.code && (
                          <div className="text-[10px] text-neutral-400">
                            เดิม: {s.legacy_code}
                          </div>
                        )}
                      </td>
                      <td className="owui-table-td">
                        <div className="text-sm text-neutral-900 dark:text-neutral-100">
                          {s.name}
                        </div>
                        {s.address && (
                          <div className="text-xs text-neutral-500 line-clamp-1">
                            {s.address}
                          </div>
                        )}
                      </td>
                      <td className="owui-table-td text-xs whitespace-nowrap">
                        {s.contact_name || '-'}
                      </td>
                      <td className="owui-table-td text-xs">
                        <div className="whitespace-pre-line">{s.phone || '-'}</div>
                        {s.email && (
                          <div className="text-neutral-500">{s.email}</div>
                        )}
                      </td>
                      <td className="owui-table-td text-center whitespace-nowrap">
                        {pCount === 0 && iCount === 0 ? (
                          <span className="text-xs text-neutral-400">-</span>
                        ) : (
                          <div className="inline-flex items-center gap-1 flex-wrap justify-center">
                            {pCount > 0 && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] bg-sky-500/15 text-sky-700 dark:text-sky-300 tabular-nums">
                                สินค้า {formatNumber(pCount, 0)}
                              </span>
                            )}
                            {iCount > 0 && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 tabular-nums">
                                ใบรับ {formatNumber(iCount, 0)}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="owui-table-td text-center whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] ${
                            s.is_active
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                              : 'bg-neutral-200 text-neutral-500 dark:bg-white/10'
                          }`}
                        >
                          {s.is_active ? 'ปกติ' : 'ระงับ'}
                        </span>
                      </td>
                      {canUpdate && (
                        <td className="owui-table-td text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openEdit(s)}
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
            {formatNumber(suppliers.length, 0)} รายการ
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
        title={editing ? `แก้ไขข้อมูลคู่ค้า: ${editing.code}` : 'เพิ่มคู่ค้าใหม่'}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
          className="space-y-3.5"
        >
          {error && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/20 p-3 text-xs text-red-500">
              {error}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-xs font-medium">รหัสคู่ค้า *</label>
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
                      : 'SUP-0136'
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
                        ? `กลับไปใช้รหัสอัตโนมัติ (${autoSuggestedCode || 'SUP-xxxx'})`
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
                    ? 'รันต่ออัตโนมัติ (SUP-xxxx) · พิมพ์แก้ไขเป็นรหัสเองได้ทันที'
                    : `ใช้รหัสที่กำหนดเอง · กดปุ่ม ↺ เพื่อกลับไปใช้ ${autoSuggestedCode || 'รหัสอัตโนมัติ'}`}
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                รหัสเดิม (Legacy Code)
              </label>
              <input
                type="text"
                value={legacyCode}
                onChange={(e) => setLegacyCode(e.target.value)}
                placeholder="เช่น 20001 หรือ ค004"
                className="owui-input font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">ชื่อบริษัท / คู่ค้า *</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="owui-input"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">ชื่อผู้ติดต่อ</label>
              <input
                type="text"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                className="owui-input"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">เบอร์โทรศัพท์</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="owui-input"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">อีเมล</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="owui-input"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">ที่อยู่</label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="owui-input"
            />
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            <span>เปิดใช้งานคู่ค้ารายนี้</span>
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
              {saveMutation.isPending ? 'กำลังบันทึก...' : 'บันทึก'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

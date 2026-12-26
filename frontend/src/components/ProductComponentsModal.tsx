import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link2, Plus, Search, Sparkles, Trash2 } from 'lucide-react';
import { apiFetch } from '../api/client';
import type { ItemType, Product, ProductComponent } from '../types';
import { formatItemTypeLabel, formatNumber, formatPackBreakdown } from '../utils/format';
import { Modal } from './Modal';

const TYPE_CLS: Record<ItemType, string> = {
  FG: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  RM: 'bg-sky-500/15 text-sky-700 dark:text-sky-400',
  PKG: 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
  SEMI: 'bg-purple-500/15 text-purple-700 dark:text-purple-400',
  BULK: 'bg-neutral-500/15 text-neutral-700 dark:text-neutral-300',
};

interface ProductComponentsModalProps {
  open: boolean;
  fgProduct: Product | null;
  canCreate: boolean;
  canUpdate: boolean;
  onClose: () => void;
}

export const ProductComponentsModal: React.FC<ProductComponentsModalProps> = ({
  open,
  fgProduct,
  canCreate,
  canUpdate,
  onClose,
}) => {
  const qc = useQueryClient();
  const [searchQ, setSearchQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [showSuggest, setShowSuggest] = useState(false);
  const [selectedSuggestIds, setSelectedSuggestIds] = useState<number[]>([]);
  const [qtyInput, setQtyInput] = useState('1');
  const [noteInput, setNoteInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [editingQty, setEditingQty] = useState<Record<number, string>>({});

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQ(searchQ), 250);
    return () => window.clearTimeout(t);
  }, [searchQ]);

  useEffect(() => {
    if (!open) {
      setSearchQ('');
      setDebouncedQ('');
      setShowSuggest(false);
      setSelectedSuggestIds([]);
      setQtyInput('1');
      setNoteInput('');
      setErrorMsg(null);
      setEditingQty({});
    }
  }, [open, fgProduct?.id]);

  const { data: components = [], isLoading } = useQuery<ProductComponent[]>({
    queryKey: ['product-components', fgProduct?.id],
    queryFn: () =>
      apiFetch<ProductComponent[]>(`/api/products/${fgProduct!.id}/components`),
    enabled: open && Boolean(fgProduct),
  });

  const { data: suggestions = [], isFetching: loadingSuggest } = useQuery<Product[]>({
    queryKey: ['product-components-suggest', fgProduct?.id],
    queryFn: () =>
      apiFetch<Product[]>(`/api/products/${fgProduct!.id}/components/suggest`),
    enabled: open && Boolean(fgProduct) && showSuggest && canCreate,
  });

  const { data: searchResults = [], isFetching: searching } = useQuery<Product[]>({
    queryKey: ['component-search', debouncedQ],
    queryFn: () =>
      apiFetch<Product[]>(
        `/api/products?q=${encodeURIComponent(debouncedQ.trim())}&include_linked=false`
      ),
    enabled: open && canCreate && debouncedQ.trim().length >= 2,
  });

  const linkedIds = new Set(components.map((c) => c.component_product_id));
  const filteredSearch = searchResults
    .filter((p) => p.item_type !== 'FG' && p.id !== fgProduct?.id && !linkedIds.has(p.id))
    .slice(0, 8);

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['product-components', fgProduct?.id] });
    void qc.invalidateQueries({ queryKey: ['product-components-suggest', fgProduct?.id] });
    void qc.invalidateQueries({ queryKey: ['product-components-tree'] });
    void qc.invalidateQueries({ queryKey: ['products'] });
  };

  const linkMutation = useMutation({
    mutationFn: (items: { component_product_id: number; qty_per_fg: number; note: string | null }[]) =>
      apiFetch<ProductComponent[]>(`/api/products/${fgProduct!.id}/components`, {
        method: 'POST',
        body: JSON.stringify({ items }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setSelectedSuggestIds([]);
      setNoteInput('');
      setQtyInput('1');
      invalidateAll();
    },
    onError: (err) =>
      setErrorMsg(err instanceof Error ? err.message : 'ไม่สามารถผูกรายการได้'),
  });

  const updateLinkMutation = useMutation({
    mutationFn: ({ linkId, qty }: { linkId: number; qty: number }) =>
      apiFetch<ProductComponent>(
        `/api/products/${fgProduct!.id}/components/${linkId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ qty_per_fg: qty }),
        }
      ),
    onSuccess: () => {
      setErrorMsg(null);
      invalidateAll();
    },
    onError: (err) =>
      setErrorMsg(err instanceof Error ? err.message : 'ไม่สามารถแก้ไขจำนวนได้'),
  });

  const deleteLinkMutation = useMutation({
    mutationFn: (linkId: number) =>
      apiFetch<void>(`/api/products/${fgProduct!.id}/components/${linkId}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      setErrorMsg(null);
      invalidateAll();
    },
    onError: (err) =>
      setErrorMsg(err instanceof Error ? err.message : 'ไม่สามารถถอดรายการได้'),
  });

  if (!fgProduct) return null;

  const displayTitle = fgProduct.nickname || fgProduct.thai_name || fgProduct.name;

  const toggleSuggest = (id: number) => {
    setSelectedSuggestIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleBatchLink = () => {
    if (selectedSuggestIds.length === 0) return;
    linkMutation.mutate(
      selectedSuggestIds.map((id) => ({
        component_product_id: id,
        qty_per_fg: 1,
        note: null,
      }))
    );
  };

  const parsedQty = Number(qtyInput);
  const safeQty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="ผูกส่วนประกอบ FG ↔ PK / RM"
      subtitle={`${fgProduct.sku} · ${displayTitle}`}
      maxWidth="max-w-3xl"
      footer={
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
            ผูกอยู่ทั้งหมด {formatNumber(components.length)} รายการ
          </span>
          <button type="button" onClick={onClose} className="owui-btn-secondary">
            ปิด
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        {errorMsg && (
          <div className="rounded-xl bg-red-500/10 border border-red-500/20 px-3.5 py-2.5 text-xs text-red-600 dark:text-red-400">
            {errorMsg}
          </div>
        )}

        {/* Add / Suggest Section (only shown when user has create permission) */}
        {canCreate && (
          <div className="rounded-xl bg-neutral-50 dark:bg-[#171717] border border-neutral-200/70 dark:border-white/[0.07] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                เพิ่มรายการ PK / RM / BULK / SEMI ที่ใช้ร่วมกับ FG นี้
              </div>
              <button
                type="button"
                onClick={() => setShowSuggest((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium border transition-colors ${
                  showSuggest
                    ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-950 dark:border-white'
                    : 'bg-white dark:bg-[#212121] text-neutral-700 dark:text-neutral-200 border-neutral-200 dark:border-white/10 hover:border-neutral-400'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>แนะนำชื่อคล้าย</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <div className="sm:col-span-6 relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
                <input
                  type="text"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="พิมพ์รหัส SKU / รหัสรอง / ชื่อ PK หรือ RM..."
                  className="owui-input pl-9"
                />
              </div>
              <div className="sm:col-span-2">
                <input
                  type="number"
                  min="0.0001"
                  step="any"
                  value={qtyInput}
                  onChange={(e) => setQtyInput(e.target.value)}
                  placeholder="จำนวน/FG"
                  title="จำนวนที่ใช้ต่อ 1 FG"
                  className="owui-input tabular-nums"
                />
              </div>
              <div className="sm:col-span-4">
                <input
                  type="text"
                  maxLength={200}
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="หมายเหตุ (เช่น ซอง 7g)"
                  className="owui-input"
                />
              </div>
            </div>

            {/* Search Results Picker */}
            {debouncedQ.trim().length >= 2 && (
              <div className="rounded-xl border border-neutral-200/80 dark:border-white/[0.08] bg-white dark:bg-[#212121] divide-y divide-neutral-200/70 dark:divide-white/[0.06] max-h-52 overflow-y-auto">
                {searching ? (
                  <div className="p-3 text-center text-xs text-neutral-500">กำลังค้นหา...</div>
                ) : filteredSearch.length === 0 ? (
                  <div className="p-3 text-center text-xs text-neutral-500">
                    ไม่พบ PK / RM ที่ยังไม่ได้ผูก
                  </div>
                ) : (
                  filteredSearch.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-neutral-50 dark:hover:bg-white/[0.03]"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-neutral-900 dark:text-white">
                            {p.sku}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${TYPE_CLS[p.item_type]}`}
                          >
                            {formatItemTypeLabel(p.item_type)}
                          </span>
                        </div>
                        <div className="text-neutral-500 truncate">
                          {p.nickname || p.name}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={linkMutation.isPending}
                        onClick={() =>
                          linkMutation.mutate([
                            {
                              component_product_id: p.id,
                              qty_per_fg: safeQty,
                              note: noteInput.trim() || null,
                            },
                          ])
                        }
                        className="owui-btn-secondary px-2.5 py-1 text-[11px] shrink-0"
                      >
                        <Plus className="w-3 h-3" />
                        <span>ผูก</span>
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Auto-Suggest Batch Picker */}
            {showSuggest && (
              <div className="rounded-xl border border-neutral-200/80 dark:border-white/[0.08] bg-white dark:bg-[#212121] overflow-hidden">
                <div className="flex items-center justify-between px-3 py-2 border-b border-neutral-200/70 dark:border-white/[0.06] text-xs">
                  <span className="text-neutral-600 dark:text-neutral-300">
                    รายการที่มีชื่อคล้ายกัน ({suggestions.length})
                  </span>
                  {selectedSuggestIds.length > 0 && (
                    <button
                      type="button"
                      disabled={linkMutation.isPending}
                      onClick={handleBatchLink}
                      className="owui-btn-primary px-3 py-1 text-[11px]"
                    >
                      <Link2 className="w-3 h-3" />
                      <span>ผูกที่เลือก ({selectedSuggestIds.length})</span>
                    </button>
                  )}
                </div>
                <div className="divide-y divide-neutral-200/70 dark:divide-white/[0.06] max-h-56 overflow-y-auto">
                  {loadingSuggest ? (
                    <div className="p-3 text-center text-xs text-neutral-500">
                      กำลังค้นหารายการที่ชื่อคล้าย...
                    </div>
                  ) : suggestions.length === 0 ? (
                    <div className="p-3 text-center text-xs text-neutral-500">
                      ไม่พบรายการที่ชื่อคล้ายเพิ่มเติม
                    </div>
                  ) : (
                    suggestions.map((p) => (
                      <label
                        key={p.id}
                        className="flex items-center gap-2.5 px-3 py-2 text-xs cursor-pointer hover:bg-neutral-50 dark:hover:bg-white/[0.03]"
                      >
                        <input
                          type="checkbox"
                          checked={selectedSuggestIds.includes(p.id)}
                          onChange={() => toggleSuggest(p.id)}
                          className="rounded"
                        />
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono shrink-0 ${TYPE_CLS[p.item_type]}`}
                        >
                          {formatItemTypeLabel(p.item_type)}
                        </span>
                        <span className="font-mono shrink-0">{p.sku}</span>
                        <span className="text-neutral-500 truncate flex-1">{p.name}</span>
                        <span className="tabular-nums text-neutral-500 shrink-0">
                          {formatNumber(p.total_stock)} {p.unit}
                        </span>
                      </label>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Linked Components Table */}
        <div className="rounded-xl border border-neutral-200/80 dark:border-white/[0.08] overflow-hidden">
          {isLoading ? (
            <div className="p-8 text-center text-xs text-neutral-500">
              กำลังโหลดรายการที่ผูกอยู่...
            </div>
          ) : components.length === 0 ? (
            <div className="p-8 text-center text-xs text-neutral-500">
              ยังไม่ได้ผูก PK / RM กับสินค้า FG นี้
              {!canCreate && (
                <div className="mt-1 text-[11px] text-neutral-400">
                  (Admin สามารถเปิดสิทธิ์ตั้งค่าสูตร FG ให้บัญชีนี้ได้ที่เมนู ผู้ใช้งาน)
                </div>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className="owui-table-th">รหัส / ประเภท</th>
                    <th className="owui-table-th">ชื่อส่วนประกอบ</th>
                    <th className="owui-table-th text-right">สต็อกคงเหลือ</th>
                    <th className="owui-table-th text-right">จำนวน/1 FG</th>
                    {canUpdate && <th className="owui-table-th text-right">จัดการ</th>}
                  </tr>
                </thead>
                <tbody>
                  {components.map((c) => {
                    const packText = formatPackBreakdown(
                      c.component_total_stock,
                      c.component_unit,
                      c.component_units_per_box,
                      c.component_box_unit_name,
                      c.component_boxes_per_carton,
                      c.component_carton_unit_name
                    );
                    const draftVal = editingQty[c.id];
                    return (
                      <tr
                        key={c.id}
                        className="hover:bg-neutral-50 dark:hover:bg-white/[0.03]"
                      >
                        <td className="owui-table-td">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-xs">{c.component_sku}</span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${TYPE_CLS[c.component_item_type]}`}
                            >
                              {formatItemTypeLabel(c.component_item_type)}
                            </span>
                          </div>
                        </td>
                        <td className="owui-table-td text-xs">
                          <div>{c.component_nickname || c.component_name}</div>
                          {c.note && (
                            <div className="text-[11px] text-neutral-500">{c.note}</div>
                          )}
                        </td>
                        <td className="owui-table-td text-right tabular-nums text-xs">
                          <div>
                            {formatNumber(c.component_total_stock)} {c.component_unit}
                          </div>
                          {packText && (
                            <div className="text-[11px] text-neutral-500">{packText}</div>
                          )}
                        </td>
                        <td className="owui-table-td text-right tabular-nums text-xs">
                          {canUpdate ? (
                            <input
                              type="number"
                              min="0.0001"
                              step="any"
                              value={draftVal ?? String(c.qty_per_fg)}
                              onChange={(e) =>
                                setEditingQty((prev) => ({
                                  ...prev,
                                  [c.id]: e.target.value,
                                }))
                              }
                              onBlur={() => {
                                const v = Number(editingQty[c.id]);
                                if (
                                  editingQty[c.id] !== undefined &&
                                  Number.isFinite(v) &&
                                  v > 0 &&
                                  Math.abs(v - c.qty_per_fg) > 1e-6
                                ) {
                                  updateLinkMutation.mutate({ linkId: c.id, qty: v });
                                }
                              }}
                              className="owui-input w-20 py-1 px-2 text-right text-xs tabular-nums ml-auto"
                            />
                          ) : (
                            <span>{formatNumber(c.qty_per_fg)}</span>
                          )}
                        </td>
                        {canUpdate && (
                          <td className="owui-table-td text-right">
                            <button
                              type="button"
                              onClick={() => deleteLinkMutation.mutate(c.id)}
                              className="rounded-lg p-1.5 text-neutral-400 hover:text-red-500 hover:bg-red-500/10"
                              title="ถอดรายการนี้"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};

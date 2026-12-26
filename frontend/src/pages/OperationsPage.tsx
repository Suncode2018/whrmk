import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Barcode,
  CheckCircle2,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import type {
  FefoSuggestionItem,
  Location,
  Product,
  StockBalance,
  StockTransaction,
  Supplier,
  TransactionType,
} from '../types';
import { formatDate, formatNumber } from '../utils/format';

interface DraftLine {
  key: string;
  product_id: number | '';
  from_location_id: number | '';
  to_location_id: number | '';
  lot_number: string;
  expiry_date: string;
  quantity: number;
  counted_quantity: number;
  unit_cost: number;
}

const makeEmptyLine = (defaultLocId: number | '' = ''): DraftLine => ({
  key: Math.random().toString(36).slice(2),
  product_id: '',
  from_location_id: defaultLocId,
  to_location_id: defaultLocId,
  lot_number: '',
  expiry_date: '',
  quantity: 1,
  counted_quantity: 0,
  unit_cost: 0,
});

export const OperationsPage: React.FC = () => {
  const { isAdmin, can } = useAuth();
  const canCreateTx = can('operations', 'create');
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialType = (searchParams.get('type') as TransactionType) || 'INBOUND';
  const [txType, setTxType] = useState<TransactionType>(
    initialType === 'ADJUSTMENT' && !isAdmin ? 'INBOUND' : initialType
  );

  const [supplierId, setSupplierId] = useState<string>('');
  const [referenceNo, setReferenceNo] = useState('');
  const [note, setNote] = useState('');
  const [scanInput, setScanInput] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(
    null
  );
  const [lines, setLines] = useState<DraftLine[]>([makeEmptyLine()]);

  const { data: products = [] } = useQuery<Product[]>({
    queryKey: ['products-active'],
    queryFn: () => apiFetch<Product[]>('/api/products?active_only=true'),
  });

  const { data: locations = [] } = useQuery<Location[]>({
    queryKey: ['locations-active'],
    queryFn: () => apiFetch<Location[]>('/api/locations?active_only=true'),
  });

  const { data: suppliers = [] } = useQuery<Supplier[]>({
    queryKey: ['suppliers-active'],
    queryFn: () => apiFetch<Supplier[]>('/api/suppliers?active_only=true'),
  });

  const { data: balances = [] } = useQuery<StockBalance[]>({
    queryKey: ['stock-balances-all'],
    queryFn: () => apiFetch<StockBalance[]>('/api/stock/balances?hide_zero=true'),
  });

  const switchType = (next: TransactionType) => {
    setTxType(next);
    setSearchParams({ type: next });
    setFeedback(null);
    setLines([makeEmptyLine(locations[0]?.id ?? '')]);
  };

  const updateLine = (key: string, patch: Partial<DraftLine>) => {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };

  const removeLine = (key: string) => {
    setLines((prev) => (prev.length > 1 ? prev.filter((l) => l.key !== key) : prev));
  };

  const applyFefoForProduct = async (product: Product, requestedQty = 1, targetKey?: string) => {
    try {
      const suggestions = await apiFetch<FefoSuggestionItem[]>(
        `/api/stock/fefo-suggest?product_id=${product.id}&qty=${requestedQty}`
      );
      if (suggestions.length === 0) {
        setFeedback({
          type: 'err',
          msg: `ไม่พบสต็อกคงเหลือของสินค้า ${product.sku} (${product.name}) สำหรับเบิก/โอนย้าย`,
        });
        return;
      }

      const allocated = suggestions.filter((s) => s.suggested_qty > 0);
      const picks = allocated.length > 0 ? allocated : [suggestions[0]];

      const newRows: DraftLine[] = picks.map((pick) => ({
        key: Math.random().toString(36).slice(2),
        product_id: product.id,
        from_location_id: pick.location_id,
        to_location_id:
          locations.find((loc) => loc.id !== pick.location_id)?.id ||
          locations[0]?.id ||
          '',
        lot_number: pick.lot_number === '-' ? '' : pick.lot_number,
        expiry_date: pick.expiry_date || '',
        quantity: pick.suggested_qty > 0 ? pick.suggested_qty : 1,
        counted_quantity: pick.available_qty,
        unit_cost: product.cost_price,
      }));

      setLines((prev) => {
        if (targetKey) {
          const idx = prev.findIndex((r) => r.key === targetKey);
          if (idx >= 0) {
            const copy = [...prev];
            copy.splice(idx, 1, ...newRows);
            return copy;
          }
        }
        const cleaned = prev.filter((r) => r.product_id !== '');
        return [...cleaned, ...newRows];
      });
      setFeedback({
        type: 'ok',
        msg: `จัดสรรล็อต FEFO สำหรับ ${product.sku}: แนะนำหยิบจาก ${picks
          .map((p) => `${p.warehouse_code}/${p.bin_code} (Lot: ${p.lot_number})`)
          .join(', ')}`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'ไม่สามารถดึงคำแนะนำ FEFO ได้',
      });
    }
  };

  // Barcode / SKU Quick Scan Handler
  const handleQuickScan = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = scanInput.trim();
    if (!code) return;
    setFeedback(null);

    try {
      const product = await apiFetch<Product>(
        `/api/products/lookup/${encodeURIComponent(code)}`
      );
      setScanInput('');

      if (txType === 'OUTBOUND' || txType === 'TRANSFER') {
        await applyFefoForProduct(product, 1);
      } else {
        const defaultLoc = locations[0]?.id ?? '';
        const newLine: DraftLine = {
          key: Math.random().toString(36).slice(2),
          product_id: product.id,
          from_location_id: defaultLoc,
          to_location_id: defaultLoc,
          lot_number: '',
          expiry_date: '',
          quantity: 1,
          counted_quantity: product.total_stock,
          unit_cost: product.cost_price,
        };
        setLines((prev) => {
          const cleaned = prev.filter((r) => r.product_id !== '');
          return [...cleaned, newLine];
        });
        setFeedback({
          type: 'ok',
          msg: `เพิ่มสินค้า ${product.sku} — ${product.name} ลงในรายการแล้ว`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'ไม่พบบาร์โค้ดหรือรหัส SKU นี้',
      });
    }
  };

  const submitMutation = useMutation({
    mutationFn: async () => {
      const validLines = lines.filter((l) => l.product_id !== '');
      if (validLines.length === 0) {
        throw new Error('กรุณาเลือกสินค้าอย่างน้อย 1 รายการ');
      }

      const items = validLines.map((l) => ({
        product_id: Number(l.product_id),
        from_location_id:
          txType === 'OUTBOUND' || txType === 'TRANSFER'
            ? Number(l.from_location_id) || null
            : null,
        to_location_id:
          txType === 'INBOUND' || txType === 'TRANSFER' || txType === 'ADJUSTMENT'
            ? Number(l.to_location_id) || null
            : null,
        lot_number: l.lot_number.trim() || '-',
        expiry_date: l.expiry_date || null,
        quantity: Number(l.quantity) || 0,
        counted_quantity:
          txType === 'ADJUSTMENT' ? Number(l.counted_quantity) : undefined,
        unit_cost: Number(l.unit_cost) || 0,
      }));

      return apiFetch<StockTransaction>('/api/stock/transactions', {
        method: 'POST',
        body: JSON.stringify({
          tx_type: txType,
          supplier_id: txType === 'INBOUND' && supplierId ? Number(supplierId) : null,
          reference_no: referenceNo.trim() || null,
          note: note.trim() || null,
          items,
        }),
      });
    },
    onSuccess: (created) => {
      void qc.invalidateQueries({ queryKey: ['stock-balances'] });
      void qc.invalidateQueries({ queryKey: ['stock-balances-all'] });
      void qc.invalidateQueries({ queryKey: ['products'] });
      void qc.invalidateQueries({ queryKey: ['products-active'] });
      void qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      void qc.invalidateQueries({ queryKey: ['transactions'] });
      setReferenceNo('');
      setNote('');
      setLines([makeEmptyLine(locations[0]?.id ?? '')]);
      setFeedback({
        type: 'ok',
        msg: `บันทึกเอกสารเลขที่ ${created.doc_no} เรียบร้อยแล้ว!`,
      });
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'บันทึกรายการไม่สำเร็จ',
      });
    },
  });

  const tabs: { id: TransactionType; label: string; desc: string }[] = [
    { id: 'INBOUND', label: 'รับสินค้าเข้า (Inbound)', desc: 'รับสต็อกเข้าชั้นวาง พร้อมระบุ Lot/วันหมดอายุ' },
    { id: 'OUTBOUND', label: 'เบิกสินค้าออก (Outbound)', desc: 'ตัดสต็อกจ่ายออก พร้อมแนะนำล็อต FEFO' },
    { id: 'TRANSFER', label: 'โอนย้ายชั้นวาง (Transfer)', desc: 'ย้ายสินค้าระหว่างชั้นวางหรือข้ามคลัง' },
    ...(isAdmin
      ? [
          {
            id: 'ADJUSTMENT' as TransactionType,
            label: 'ปรับปรุงยอดนับจริง (Adjustment)',
            desc: 'ปรับสต็อกตามยอดตรวจนับจริง (เฉพาะ Admin)',
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-5">
      {/* Segmented Open WebUI Pill Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5 rounded-2xl bg-neutral-100/90 dark:bg-[#212121] p-1.5 border border-neutral-200/80 dark:border-white/[0.08]">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => switchType(t.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-medium transition-colors ${
                txType === t.id
                  ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950 shadow-2xs'
                  : 'text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => navigate('/ledger')}
          className="owui-btn-secondary text-xs"
        >
          ดูประวัติเอกสารทั้งหมด →
        </button>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-center gap-2.5 rounded-2xl px-4 py-3 text-xs border ${
            feedback.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
              : 'bg-red-500/10 border-red-500/25 text-red-600 dark:text-red-400'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.msg}</span>
        </div>
      )}

      {/* Barcode / SKU Quick Scan Pill Bar */}
      <form onSubmit={handleQuickScan} className="flex gap-2">
        <div className="relative flex-1">
          <Barcode className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400" />
          <input
            type="text"
            value={scanInput}
            onChange={(e) => setScanInput(e.target.value)}
            placeholder="ยิงเครื่องสแกนบาร์โค้ด หรือพิมพ์รหัส SKU / ชื่อย่อ แล้วกด Enter เพื่อเพิ่มรายการอัตโนมัติ..."
            className="owui-pill-input pl-11"
          />
        </div>
        <button type="submit" className="owui-btn-secondary rounded-2xl px-4">
          สแกนเพิ่มสินค้า
        </button>
      </form>

      {/* Main Document Form Card */}
      <div className="owui-card p-5 space-y-5">
        {/* Document Header Metadata */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pb-4 border-b border-neutral-200/80 dark:border-white/[0.07]">
          {txType === 'INBOUND' && (
            <div>
              <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">
                รับสินค้าจากคู่ค้า (Supplier)
              </label>
              <select
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                className="owui-input"
              >
                <option value="">-- ไม่ระบุคู่ค้า --</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={String(s.id)}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">
              เลขที่เอกสารอ้างอิง (PO / ใบเบิก / Invoice)
            </label>
            <input
              type="text"
              value={referenceNo}
              onChange={(e) => setReferenceNo(e.target.value)}
              placeholder="เช่น PO-2026-0045 หรือ REQ-012"
              className="owui-input font-mono"
            />
          </div>

          <div className={txType === 'INBOUND' ? '' : 'md:col-span-2'}>
            <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">
              หมายเหตุรายการ
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="ระบุรายละเอียดเพิ่มเติม (ถ้ามี)..."
              className="owui-input"
            />
          </div>
        </div>

        {/* Line Items List */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
              รายการสินค้าในเอกสาร ({lines.length} แถว)
            </h3>
            <button
              type="button"
              onClick={() =>
                setLines((prev) => [...prev, makeEmptyLine(locations[0]?.id ?? '')])
              }
              className="owui-btn-secondary text-xs py-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>เพิ่มแถวรายการ</span>
            </button>
          </div>

          <div className="space-y-3">
            {lines.map((line, index) => {
              const selectedProduct = products.find(
                (p) => p.id === Number(line.product_id)
              );

              // Lots available for selected product (for Outbound / Transfer / Adjustment reference)
              const productLots = selectedProduct
                ? balances.filter((b) => b.product_id === selectedProduct.id)
                : [];

              const currentLocLotBalance =
                selectedProduct &&
                (txType === 'ADJUSTMENT' ? line.to_location_id : line.from_location_id)
                  ? balances.find(
                      (b) =>
                        b.product_id === selectedProduct.id &&
                        b.location_id ===
                          Number(
                            txType === 'ADJUSTMENT'
                              ? line.to_location_id
                              : line.from_location_id
                          ) &&
                        b.lot_number === (line.lot_number.trim() || '-')
                    )?.quantity ?? 0
                  : 0;

              return (
                <div
                  key={line.key}
                  className="rounded-xl bg-neutral-50/80 dark:bg-[#171717] border border-neutral-200/80 dark:border-white/[0.07] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-mono text-neutral-500">
                      รายการที่ #{index + 1}
                    </span>
                    <div className="flex items-center gap-2">
                      {selectedProduct &&
                        (txType === 'OUTBOUND' || txType === 'TRANSFER') && (
                          <button
                            type="button"
                            onClick={() =>
                              void applyFefoForProduct(
                                selectedProduct,
                                line.quantity || 1,
                                line.key
                              )
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-900/10 dark:bg-white/10 px-2.5 py-1 text-xs font-medium text-neutral-900 dark:text-white hover:opacity-80"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>จัดสรรล็อตอัตโนมัติ (FEFO)</span>
                          </button>
                        )}
                      {lines.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeLine(line.key)}
                          className="rounded-lg p-1 text-neutral-400 hover:text-red-500"
                          title="ลบแถวนี้"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                    {/* Product Selector */}
                    <div className="md:col-span-4">
                      <label className="block text-[11px] text-neutral-500 mb-1">
                        สินค้า *
                      </label>
                      <select
                        value={line.product_id}
                        onChange={(e) => {
                          const pid = e.target.value ? Number(e.target.value) : '';
                          const prod = products.find((p) => p.id === pid);
                          const firstLot = balances.find((b) => b.product_id === pid);
                          updateLine(line.key, {
                            product_id: pid,
                            unit_cost: prod ? prod.cost_price : 0,
                            from_location_id:
                              firstLot?.location_id ??
                              line.from_location_id ??
                              (locations[0]?.id || ''),
                            lot_number:
                              (txType === 'OUTBOUND' || txType === 'TRANSFER') && firstLot
                                ? firstLot.lot_number === '-'
                                  ? ''
                                  : firstLot.lot_number
                                : line.lot_number,
                            counted_quantity: firstLot ? firstLot.quantity : 0,
                          });
                        }}
                        className="owui-input"
                      >
                        <option value="">-- เลือกสินค้า --</option>
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.sku} —{' '}
                            {p.nickname || p.thai_name ? `[${p.nickname || p.thai_name}] ` : ''}
                            {p.name} (รวม {formatNumber(p.total_stock)} {p.unit})
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Source Location (Outbound & Transfer) */}
                    {(txType === 'OUTBOUND' || txType === 'TRANSFER') && (
                      <div className="md:col-span-3">
                        <label className="block text-[11px] text-neutral-500 mb-1">
                          หยิบจากคลัง / ชั้นวางต้นทาง *
                        </label>
                        {productLots.length > 0 ? (
                          <select
                            value={`${line.from_location_id}::${line.lot_number || '-'}`}
                            onChange={(e) => {
                              const [locStr, lotVal] = e.target.value.split('::');
                              updateLine(line.key, {
                                from_location_id: Number(locStr),
                                lot_number: lotVal === '-' ? '' : lotVal,
                              });
                            }}
                            className="owui-input font-mono text-xs"
                          >
                            {productLots.map((b) => (
                              <option
                                key={b.id}
                                value={`${b.location_id}::${b.lot_number}`}
                              >
                                {b.warehouse_code}/{b.bin_code} | Lot: {b.lot_number} (เหลือ{' '}
                                {b.quantity}
                                {b.expiry_date ? `, EXP ${formatDate(b.expiry_date)}` : ''})
                              </option>
                            ))}
                          </select>
                        ) : (
                          <select
                            value={line.from_location_id}
                            onChange={(e) =>
                              updateLine(line.key, {
                                from_location_id: Number(e.target.value) || '',
                              })
                            }
                            className="owui-input"
                          >
                            <option value="">-- ไม่มีสต็อกคงเหลือ --</option>
                            {locations.map((loc) => (
                              <option key={loc.id} value={loc.id}>
                                {loc.warehouse_code} / {loc.bin_code}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    )}

                    {/* Destination Location (Inbound, Transfer, Adjustment) */}
                    {(txType === 'INBOUND' ||
                      txType === 'TRANSFER' ||
                      txType === 'ADJUSTMENT') && (
                      <div className="md:col-span-3">
                        <label className="block text-[11px] text-neutral-500 mb-1">
                          {txType === 'TRANSFER'
                            ? 'ย้ายไปชั้นวางปลายทาง *'
                            : txType === 'ADJUSTMENT'
                              ? 'ชั้นวางที่ตรวจนับ *'
                              : 'จัดเก็บที่ชั้นวาง *'}
                        </label>
                        <select
                          value={line.to_location_id}
                          onChange={(e) =>
                            updateLine(line.key, {
                              to_location_id: Number(e.target.value) || '',
                            })
                          }
                          className="owui-input"
                        >
                          <option value="">-- เลือกชั้นวาง --</option>
                          {locations.map((loc) => (
                            <option key={loc.id} value={loc.id}>
                              {loc.warehouse_code} / {loc.bin_code} ({loc.zone})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {/* Lot Number */}
                    {(txType === 'INBOUND' || txType === 'ADJUSTMENT') && (
                      <div className="md:col-span-2">
                        <label className="block text-[11px] text-neutral-500 mb-1">
                          เลข Lot {selectedProduct?.track_lot_expiry ? '*' : ''}
                        </label>
                        <input
                          type="text"
                          value={line.lot_number}
                          onChange={(e) =>
                            updateLine(line.key, { lot_number: e.target.value })
                          }
                          placeholder="เช่น LOT-2601"
                          className="owui-input font-mono text-xs"
                        />
                      </div>
                    )}

                    {/* Expiry Date on Inbound */}
                    {txType === 'INBOUND' && (
                      <div className="md:col-span-2">
                        <label className="block text-[11px] text-neutral-500 mb-1">
                          วันหมดอายุ {selectedProduct?.track_lot_expiry ? '*' : ''}
                        </label>
                        <input
                          type="date"
                          value={line.expiry_date}
                          onChange={(e) =>
                            updateLine(line.key, { expiry_date: e.target.value })
                          }
                          className="owui-input text-xs"
                        />
                      </div>
                    )}

                    {/* Quantity / Counted Quantity */}
                    {txType === 'ADJUSTMENT' ? (
                      <div className="md:col-span-3">
                        <label className="block text-[11px] text-neutral-500 mb-1">
                          ยอดตรวจนับจริง (ในระบบตอนนี้: {currentLocLotBalance})
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min="0"
                            value={line.counted_quantity}
                            onChange={(e) =>
                              updateLine(line.key, {
                                counted_quantity: Number(e.target.value),
                              })
                            }
                            className="owui-input tabular-nums"
                          />
                          <span className="text-xs font-mono whitespace-nowrap px-2 py-1 rounded-lg bg-neutral-200/70 dark:bg-white/10">
                            ผลต่าง:{' '}
                            {line.counted_quantity - currentLocLotBalance >= 0
                              ? `+${line.counted_quantity - currentLocLotBalance}`
                              : line.counted_quantity - currentLocLotBalance}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="md:col-span-2">
                        <label className="block text-[11px] text-neutral-500 mb-1">
                          จำนวน {selectedProduct ? `(${selectedProduct.unit})` : ''} *
                        </label>
                        <input
                          type="number"
                          min="1"
                          required
                          value={line.quantity}
                          onChange={(e) =>
                            updateLine(line.key, {
                              quantity: Math.max(1, Number(e.target.value)),
                            })
                          }
                          className="owui-input tabular-nums font-semibold"
                        />
                        {selectedProduct &&
                          (selectedProduct.units_per_box || selectedProduct.boxes_per_carton) && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {selectedProduct.units_per_box && selectedProduct.units_per_box > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateLine(line.key, {
                                      quantity: line.quantity + selectedProduct.units_per_box!,
                                    })
                                  }
                                  className="px-1.5 py-0.5 rounded bg-neutral-200/80 dark:bg-white/[0.08] text-[10px] font-mono hover:opacity-80"
                                  title="เพิ่ม 1 กล่อง"
                                >
                                  +1 กล่อง ({selectedProduct.units_per_box})
                                </button>
                              )}
                              {selectedProduct.boxes_per_carton && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const perCarton =
                                      (selectedProduct.units_per_box || 1) *
                                      selectedProduct.boxes_per_carton!;
                                    updateLine(line.key, {
                                      quantity: line.quantity + perCarton,
                                    });
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-neutral-200/80 dark:bg-white/[0.08] text-[10px] font-mono hover:opacity-80"
                                  title="เพิ่ม 1 ลัง"
                                >
                                  +1 ลัง (
                                  {(selectedProduct.units_per_box || 1) *
                                    selectedProduct.boxes_per_carton}
                                  )
                                </button>
                              )}
                            </div>
                          )}
                      </div>
                    )}

                    {/* Unit Cost on Inbound */}
                    {txType === 'INBOUND' && (
                      <div className="md:col-span-2">
                        <label className="block text-[11px] text-neutral-500 mb-1">
                          ต้นทุน/หน่วย (฿)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={line.unit_cost}
                          onChange={(e) =>
                            updateLine(line.key, {
                              unit_cost: Number(e.target.value),
                            })
                          }
                          className="owui-input tabular-nums text-xs"
                        />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Submit Footer */}
        <div className="flex items-center justify-end gap-3 pt-4 border-t border-neutral-200/80 dark:border-white/[0.07]">
          <button
            type="button"
            onClick={() => setLines([makeEmptyLine(locations[0]?.id ?? '')])}
            className="owui-btn-secondary"
          >
            ล้างรายการ
          </button>
          <button
            type="button"
            disabled={submitMutation.isPending || !canCreateTx}
            onClick={() => submitMutation.mutate()}
            className="owui-btn-primary px-6"
          >
            {!canCreateTx
              ? 'คุณไม่มีสิทธิ์สร้างเอกสารสต็อก'
              : submitMutation.isPending
                ? 'กำลังบันทึกเอกสาร...'
                : 'ยืนยันบันทึกเอกสารสต็อก'}
          </button>
        </div>
      </div>
    </div>
  );
};

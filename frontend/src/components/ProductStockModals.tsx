import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SlidersHorizontal } from 'lucide-react';
import { apiFetch } from '../api/client';
import type {
  Location,
  Product,
  StockBalance,
  StockTransaction,
  Warehouse,
} from '../types';
import { formatDate, formatNumber, formatPackBreakdown } from '../utils/format';
import { Modal } from './Modal';

const QUICK_REASONS = ['ตั้งยอดยกมา', 'ตรวจนับจริง', 'สินค้าชำรุด'] as const;
const SYSTEM_ZONES = new Set(['RCV', 'OUT', 'DAMAGE', 'ISSUE-HOLD']);

const pickPreferredLocation = (locs: Location[]): Location | undefined =>
  locs.find((l) => !SYSTEM_ZONES.has((l.zone || '').trim().toUpperCase())) ?? locs[0];

interface ProductAdjustModalProps {
  open: boolean;
  product: Product | null;
  initialLocationId?: number;
  initialLotNumber?: string;
  canSavePackaging?: boolean;
  onClose: () => void;
  onAdjusted: (tx: StockTransaction) => void;
}

export const ProductAdjustModal: React.FC<ProductAdjustModalProps> = ({
  open,
  product,
  initialLocationId,
  initialLotNumber,
  canSavePackaging = false,
  onClose,
  onAdjusted,
}) => {
  const qc = useQueryClient();

  const [warehouseId, setWarehouseId] = useState<string>('');
  const [locationId, setLocationId] = useState<string>('');
  const [lotNumber, setLotNumber] = useState<string>('');
  const [expiryDate, setExpiryDate] = useState<string>('');
  const [inputMode, setInputMode] = useState<'base' | 'pack'>('base');
  const [countedInput, setCountedInput] = useState<string>('');
  const [packCountInput, setPackCountInput] = useState<string>('');
  const [packRateInput, setPackRateInput] = useState<string>('');
  const [packUnitInput, setPackUnitInput] = useState<string>('กล่อง');
  const [packRemainderInput, setPackRemainderInput] = useState<string>('');
  const [savePackAsDefault, setSavePackAsDefault] = useState<boolean>(false);
  const [reason, setReason] = useState<string>('');
  const [referenceNo, setReferenceNo] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);
  const [initializedForKey, setInitializedForKey] = useState<string>('');

  const { data: warehouses = [] } = useQuery<Warehouse[]>({
    queryKey: ['warehouses-active'],
    queryFn: () => apiFetch<Warehouse[]>('/api/warehouses?active_only=true'),
    enabled: open,
  });

  const { data: locations = [] } = useQuery<Location[]>({
    queryKey: ['locations-active'],
    queryFn: () => apiFetch<Location[]>('/api/locations?active_only=true'),
    enabled: open,
  });

  const { data: balances = [], isLoading: loadingBalances } = useQuery<StockBalance[]>({
    queryKey: ['product-balances-all', product?.id],
    queryFn: () =>
      apiFetch<StockBalance[]>(
        `/api/stock/balances?product_id=${product!.id}&hide_zero=false`
      ),
    enabled: open && Boolean(product),
  });

  // Reset form state each time the modal opens for a product/location/lot target
  useEffect(() => {
    if (!open || !product) {
      setInitializedForKey('');
      return;
    }
    const targetKey = `${product.id}:${initialLocationId ?? ''}:${initialLotNumber ?? ''}`;
    if (initializedForKey === targetKey) return;
    if (locations.length === 0 || warehouses.length === 0 || loadingBalances) return;

    const preferredBalance = initialLocationId
      ? balances.find(
          (b) =>
            b.location_id === initialLocationId &&
            (initialLotNumber === undefined || b.lot_number === (initialLotNumber || '-'))
        )
      : balances.find((b) => b.quantity > 0);

    const chosenLocId =
      initialLocationId ??
      preferredBalance?.location_id ??
      pickPreferredLocation(locations)?.id;
    const chosenLoc =
      locations.find((l) => l.id === chosenLocId) ?? pickPreferredLocation(locations);
    const chosenWhId = chosenLoc?.warehouse_id ?? warehouses[0]?.id;

    setWarehouseId(chosenWhId ? String(chosenWhId) : '');
    setLocationId(chosenLoc ? String(chosenLoc.id) : '');
    const initLot =
      initialLotNumber !== undefined
        ? initialLotNumber === '-'
          ? ''
          : initialLotNumber
        : preferredBalance && preferredBalance.lot_number !== '-'
        ? preferredBalance.lot_number
        : '';
    setLotNumber(initLot);
    setExpiryDate(preferredBalance?.expiry_date || '');
    setCountedInput('');
    setInputMode(product.units_per_box && product.units_per_box > 0 ? 'pack' : 'base');
    setPackCountInput('');
    setPackRateInput(product.units_per_box ? String(product.units_per_box) : '');
    setPackUnitInput(product.box_unit_name || 'กล่อง');
    setPackRemainderInput('');
    setSavePackAsDefault(false);
    setReason('');
    setReferenceNo('');
    setFormError(null);
    setInitializedForKey(targetKey);
  }, [
    open,
    product,
    initialLocationId,
    initialLotNumber,
    locations,
    warehouses,
    balances,
    loadingBalances,
    initializedForKey,
  ]);

  const filteredLocations = useMemo(
    () =>
      warehouseId
        ? locations.filter((l) => String(l.warehouse_id) === warehouseId)
        : locations,
    [locations, warehouseId]
  );

  const normalizedLot = lotNumber.trim() || '-';

  const matchingBalance = useMemo(() => {
    if (!locationId) return null;
    return (
      balances.find(
        (b) => String(b.location_id) === locationId && b.lot_number === normalizedLot
      ) || null
    );
  }, [balances, locationId, normalizedLot]);

  const existingLotsAtLocation = useMemo(() => {
    if (!locationId) return [];
    const seen = new Set<string>();
    return balances.filter((b) => {
      if (String(b.location_id) !== locationId || b.lot_number === '-') return false;
      if (seen.has(b.lot_number)) return false;
      seen.add(b.lot_number);
      return true;
    });
  }, [balances, locationId]);

  const currentSystemQty = matchingBalance ? matchingBalance.quantity : 0;

  const parsedPackCount = packCountInput.trim() === '' ? NaN : Number(packCountInput);
  const parsedPackRate = packRateInput.trim() === '' ? NaN : Number(packRateInput);
  const parsedRemainder = packRemainderInput.trim() === '' ? 0 : Number(packRemainderInput);
  const hasPackInput =
    packCountInput.trim() !== '' || packRemainderInput.trim() !== '';
  const isValidPack =
    hasPackInput &&
    Number.isFinite(parsedPackCount) &&
    parsedPackCount >= 0 &&
    Number.isFinite(parsedPackRate) &&
    parsedPackRate > 0 &&
    Number.isFinite(parsedRemainder) &&
    parsedRemainder >= 0;

  const packTotalQty = isValidPack
    ? Math.round((parsedPackCount * parsedPackRate + parsedRemainder) * 10000) / 10000
    : NaN;

  const hasCounted =
    inputMode === 'base' ? countedInput.trim() !== '' : hasPackInput;
  const parsedCounted =
    inputMode === 'base' ? (hasCounted ? Number(countedInput) : NaN) : packTotalQty;
  const isValidCounted =
    hasCounted &&
    Number.isFinite(parsedCounted) &&
    parsedCounted >= 0 &&
    parsedCounted <= 100_000_000;
  const delta = isValidCounted
    ? Math.round((parsedCounted - currentSystemQty) * 10000) / 10000
    : null;

  const packCalcNote =
    inputMode === 'pack' && isValidPack && product
      ? `${formatNumber(parsedPackCount)} ${packUnitInput.trim() || 'กล่อง'} × ${formatNumber(parsedPackRate)}${
          parsedRemainder > 0 ? ` + ${formatNumber(parsedRemainder)}` : ''
        } = ${formatNumber(packTotalQty)} ${product.unit}`
      : null;

  const canSubmit =
    Boolean(product) &&
    Boolean(locationId) &&
    isValidCounted &&
    delta !== null &&
    delta !== 0 &&
    reason.trim().length > 0;

  const adjustMutation = useMutation({
    mutationFn: async () => {
      if (
        inputMode === 'pack' &&
        savePackAsDefault &&
        canSavePackaging &&
        Number.isInteger(Math.round(parsedPackRate)) &&
        parsedPackRate >= 1
      ) {
        await apiFetch<Product>(`/api/products/${product!.id}/packaging`, {
          method: 'PATCH',
          body: JSON.stringify({
            box_unit_name: packUnitInput.trim() || 'กล่อง',
            units_per_box: Math.round(parsedPackRate),
          }),
        });
      }
      return apiFetch<StockTransaction>('/api/stock/transactions', {
        method: 'POST',
        body: JSON.stringify({
          tx_type: 'ADJUSTMENT',
          reference_no: referenceNo.trim() || null,
          note: reason.trim(),
          items: [
            {
              product_id: product!.id,
              to_location_id: Number(locationId),
              lot_number: normalizedLot,
              expiry_date: expiryDate || null,
              counted_quantity: parsedCounted,
              input_qty: inputMode === 'pack' && isValidPack ? parsedPackCount : null,
              input_unit:
                inputMode === 'pack' && isValidPack
                  ? packUnitInput.trim() || 'กล่อง'
                  : null,
              units_per_input:
                inputMode === 'pack' && isValidPack ? parsedPackRate : null,
              calc_note: packCalcNote,
            },
          ],
        }),
      });
    },
    onSuccess: (tx) => {
      void qc.invalidateQueries({ queryKey: ['products'] });
      void qc.invalidateQueries({ queryKey: ['stock-balances'] });
      void qc.invalidateQueries({ queryKey: ['product-balances-all'] });
      void qc.invalidateQueries({ queryKey: ['product-balances-detail'] });
      void qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      void qc.invalidateQueries({ queryKey: ['warehouses'] });
      void qc.invalidateQueries({ queryKey: ['locations'] });
      onAdjusted(tx);
      onClose();
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกการปรับยอดได้');
    },
  });

  if (!product) return null;

  const displayTitle = product.nickname || product.thai_name || product.name;
  const statusText = !hasCounted
    ? 'ยังไม่ระบุยอดใหม่'
    : !isValidCounted
    ? 'กรุณาระบุจำนวนตั้งแต่ 0 ขึ้นไป'
    : delta === 0
    ? 'ยอดเท่าเดิม ไม่มีการเปลี่ยนแปลง'
    : !reason.trim()
    ? 'กรุณาระบุเหตุผลการปรับยอด'
    : `พร้อมบันทึก (${delta! > 0 ? `+${formatNumber(delta!)}` : formatNumber(delta!)} ${product.unit})`;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="ปรับยอดสต็อก"
      subtitle="ระบุจำนวนที่ตรวจนับได้จริงในตำแหน่งที่เลือก (บันทึกเป็นเอกสารปรับยอดในประวัติสต็อก)"
      maxWidth="max-w-2xl"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span
            aria-live="polite"
            className={`text-xs ${
              canSubmit
                ? 'font-medium text-emerald-700 dark:text-emerald-400'
                : 'text-neutral-500 dark:text-neutral-400'
            }`}
          >
            {statusText}
          </span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="owui-btn-secondary">
              ยกเลิก
            </button>
            <button
              type="submit"
              form="product-adjust-form"
              disabled={!canSubmit || adjustMutation.isPending}
              className="owui-btn-primary"
            >
              {adjustMutation.isPending ? 'กำลังบันทึก...' : 'บันทึกยอดใหม่'}
            </button>
          </div>
        </div>
      }
    >
      <form
        id="product-adjust-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!canSubmit) return;
          setFormError(null);
          adjustMutation.mutate();
        }}
        className="space-y-5"
      >
        {/* Product Context Banner */}
        <div className="flex items-center justify-between gap-3 rounded-xl bg-neutral-50 dark:bg-[#171717] border border-neutral-200/70 dark:border-white/[0.07] px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-semibold text-neutral-900 dark:text-white">
                {product.sku}
              </span>
              <span className="text-xs text-neutral-400">·</span>
              <span className="text-xs text-neutral-700 dark:text-neutral-200 truncate">
                {displayTitle}
              </span>
            </div>
            {displayTitle !== product.name && (
              <div className="text-[11px] text-neutral-500 truncate mt-0.5">
                {product.name}
              </div>
            )}
          </div>
          <span className="shrink-0 rounded-lg bg-neutral-200/80 dark:bg-white/10 px-2.5 py-1 font-mono text-[11px] font-medium text-neutral-700 dark:text-neutral-200">
            {product.unit}
          </span>
        </div>

        {formError && (
          <div className="rounded-xl bg-red-500/10 border border-red-500/20 px-3.5 py-2.5 text-xs text-red-600 dark:text-red-400">
            {formError}
          </div>
        )}

        {/* Step 1: Location & Lot */}
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-neutral-900 dark:text-neutral-100">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-neutral-900 text-white dark:bg-white dark:text-neutral-950 text-[11px]">
              1
            </span>
            <span>เลือกตำแหน่งสินค้า</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pl-7">
            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                คลังสินค้า
              </label>
              <select
                value={warehouseId}
                onChange={(e) => {
                  const nextWh = e.target.value;
                  setWarehouseId(nextWh);
                  const whLocs = locations.filter(
                    (l) => String(l.warehouse_id) === nextWh
                  );
                  const firstLoc = pickPreferredLocation(whLocs);
                  setLocationId(firstLoc ? String(firstLoc.id) : '');
                }}
                className="owui-input"
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={String(w.id)}>
                    {w.code} · {w.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                ตำแหน่งจัดเก็บ (Bin)
              </label>
              <select
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                className="owui-input font-mono"
              >
                {filteredLocations.map((l) => (
                  <option key={l.id} value={String(l.id)}>
                    {l.bin_code} ({l.zone === 'ISSUE-HOLD' ? 'พักเบิกผลิต' : l.zone})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pl-7">
            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                เลข Lot (เว้นว่างถ้าไม่ระบุ)
              </label>
              <input
                type="text"
                maxLength={80}
                list="existing-lots-list"
                value={lotNumber}
                onChange={(e) => setLotNumber(e.target.value)}
                placeholder="เช่น LOT2026-01"
                className="owui-input font-mono"
              />
              {existingLotsAtLocation.length > 0 && (
                <datalist id="existing-lots-list">
                  {existingLotsAtLocation.map((b) => (
                    <option key={b.id} value={b.lot_number} />
                  ))}
                </datalist>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                วันหมดอายุ (ถ้ามี)
              </label>
              <input
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="owui-input"
              />
            </div>
          </div>
        </div>

        {/* Step 2: New Counted Quantity */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-neutral-900 dark:text-neutral-100">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-neutral-900 text-white dark:bg-white dark:text-neutral-950 text-[11px]">
                2
              </span>
              <span>ระบุยอดคงเหลือใหม่</span>
            </div>
            <div className="inline-flex rounded-lg bg-neutral-100/90 dark:bg-[#171717] p-0.5 border border-neutral-200/70 dark:border-white/[0.08]">
              <button
                type="button"
                onClick={() => setInputMode('base')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                  inputMode === 'base'
                    ? 'bg-white text-neutral-950 shadow-2xs dark:bg-[#2a2a2a] dark:text-white'
                    : 'text-neutral-500 hover:text-neutral-900 dark:text-neutral-400'
                }`}
              >
                หน่วยฐาน ({product.unit})
              </button>
              <button
                type="button"
                onClick={() => setInputMode('pack')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                  inputMode === 'pack'
                    ? 'bg-white text-neutral-950 shadow-2xs dark:bg-[#2a2a2a] dark:text-white'
                    : 'text-neutral-500 hover:text-neutral-900 dark:text-neutral-400'
                }`}
              >
                นับเป็น{product.box_unit_name || 'กล่อง'} / {product.carton_unit_name || 'ลัง'}
              </button>
            </div>
          </div>

          {inputMode === 'pack' && (
            <div className="pl-7 space-y-2.5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                    จำนวน ({packUnitInput || 'กล่อง'}) *
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={packCountInput}
                    onChange={(e) => setPackCountInput(e.target.value)}
                    placeholder="เช่น 45"
                    className="owui-input tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                    หน่วยบรรจุ
                  </label>
                  <input
                    type="text"
                    maxLength={32}
                    value={packUnitInput}
                    onChange={(e) => setPackUnitInput(e.target.value)}
                    placeholder="กล่อง / ลัง"
                    className="owui-input"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                    บรรจุต่อหน่วย ({product.unit}) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    step="any"
                    value={packRateInput}
                    onChange={(e) => setPackRateInput(e.target.value)}
                    placeholder="เช่น 3000"
                    className="owui-input tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                    เศษ ({product.unit})
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={packRemainderInput}
                    onChange={(e) => setPackRemainderInput(e.target.value)}
                    placeholder="0"
                    className="owui-input tabular-nums"
                  />
                </div>
              </div>
              {packCalcNote && (
                <div className="rounded-lg bg-sky-500/10 border border-sky-500/20 px-3 py-1.5 text-xs font-medium text-sky-700 dark:text-sky-300 tabular-nums">
                  {packCalcNote}
                </div>
              )}
              {canSavePackaging &&
                Number.isFinite(parsedPackRate) &&
                parsedPackRate >= 1 &&
                (Math.round(parsedPackRate) !== product.units_per_box ||
                  (packUnitInput.trim() || 'กล่อง') !== (product.box_unit_name || 'กล่อง')) && (
                  <label className="inline-flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={savePackAsDefault}
                      onChange={(e) => setSavePackAsDefault(e.target.checked)}
                      className="rounded"
                    />
                    <span>
                      บันทึกอัตราบรรจุ ({formatNumber(parsedPackRate)} {product.unit}/
                      {packUnitInput.trim() || 'กล่อง'}) เป็นค่าประจำสินค้า
                    </span>
                  </label>
                )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pl-7">
            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                ยอดในระบบ
              </label>
              <div className="owui-input bg-neutral-100/80 dark:bg-[#171717] text-neutral-700 dark:text-neutral-300 tabular-nums">
                {loadingBalances ? '...' : `${formatNumber(currentSystemQty)} ${product.unit}`}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                ยอดที่นับได้จริง *
              </label>
              {inputMode === 'base' ? (
                <input
                  type="number"
                  required
                  min={0}
                  max={100_000_000}
                  step="any"
                  value={countedInput}
                  onChange={(e) => setCountedInput(e.target.value)}
                  placeholder="ใส่ยอดสุดท้าย..."
                  className="owui-input tabular-nums"
                />
              ) : (
                <div className="owui-input bg-neutral-100/80 dark:bg-[#171717] text-neutral-900 dark:text-white font-medium tabular-nums">
                  {isValidPack
                    ? `${formatNumber(packTotalQty)} ${product.unit}`
                    : '—'}
                </div>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                ปรับเพิ่ม / ลด
              </label>
              <div
                aria-live="polite"
                className={`owui-input bg-neutral-100/80 dark:bg-[#171717] tabular-nums font-medium ${
                  delta === null
                    ? 'text-neutral-400'
                    : delta > 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : delta < 0
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-neutral-500'
                }`}
              >
                {delta === null
                  ? '—'
                  : delta === 0
                  ? '0 (ไม่เปลี่ยนแปลง)'
                  : `${delta > 0 ? `+${formatNumber(delta)}` : formatNumber(delta)} ${product.unit}`}
              </div>
            </div>
          </div>
          <p className="pl-7 text-[11px] text-neutral-500 dark:text-neutral-400">
            {inputMode === 'base'
              ? 'ใส่ยอดสุดท้ายที่ต้องการให้เหลือ เช่น นับจริงได้ 25 ให้ใส่ 25 (ระบบจะคำนวณส่วนต่างเพิ่ม/ลดให้อัตโนมัติ)'
              : 'กรอกจำนวนเต็มกล่อง/ลังและเศษ ระบบจะแปลงเป็นหน่วยฐานให้อัตโนมัติก่อนบันทึก'}
          </p>
        </div>

        {/* Step 3: Reason */}
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-neutral-900 dark:text-neutral-100">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-neutral-900 text-white dark:bg-white dark:text-neutral-950 text-[11px]">
              3
            </span>
            <span>ระบุเหตุผล</span>
          </div>

          <div className="space-y-3 pl-7">
            <div className="flex flex-wrap gap-2">
              {QUICK_REASONS.map((preset) => {
                const active = reason.trim() === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setReason(preset)}
                    className={`rounded-full px-3 py-1 text-xs border transition-colors ${
                      active
                        ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-950 dark:border-white'
                        : 'bg-white dark:bg-[#171717] text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-white/10 hover:border-neutral-400 dark:hover:border-white/25'
                    }`}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                เหตุผลการปรับยอด *
              </label>
              <textarea
                rows={2}
                required
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="ระบุสาเหตุการปรับยอด เช่น ตรวจนับประจำเดือน หรือตั้งยอดยกมา"
                className="owui-input resize-none"
              />
            </div>

            <details className="text-xs">
              <summary className="cursor-pointer text-neutral-500 hover:text-neutral-900 dark:hover:text-white select-none">
                เพิ่มเลขที่เอกสารอ้างอิง (ถ้ามี)
              </summary>
              <div className="mt-2.5">
                <input
                  type="text"
                  maxLength={80}
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                  placeholder="เช่น COUNT-2026-12"
                  className="owui-input font-mono"
                />
              </div>
            </details>
          </div>
        </div>
      </form>
    </Modal>
  );
};

interface ProductStockDetailModalProps {
  open: boolean;
  product: Product | null;
  isAdmin: boolean;
  onClose: () => void;
  onOpenAdjust: (locationId?: number, lotNumber?: string) => void;
}

export const ProductStockDetailModal: React.FC<ProductStockDetailModalProps> = ({
  open,
  product,
  isAdmin,
  onClose,
  onOpenAdjust,
}) => {
  const { data: balances = [], isLoading } = useQuery<StockBalance[]>({
    queryKey: ['product-balances-detail', product?.id],
    queryFn: () =>
      apiFetch<StockBalance[]>(
        `/api/stock/balances?product_id=${product!.id}&hide_zero=true`
      ),
    enabled: open && Boolean(product),
  });

  if (!product) return null;

  const totalUnits = balances.reduce((acc, b) => acc + b.quantity, 0);
  const displayTitle = product.nickname || product.thai_name || product.name;
  const locationCount = new Set(balances.map((b) => b.location_id)).size;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="รายละเอียดสต็อกแยกคลัง / ชั้นวาง"
      subtitle={`${product.sku} · ${displayTitle}`}
      maxWidth="max-w-2xl"
      footer={
        <div className="flex items-center justify-between gap-2">
          {isAdmin ? (
            <button
              type="button"
              onClick={() => onOpenAdjust()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 text-xs font-medium text-amber-700 hover:bg-amber-500/20 dark:text-amber-300 transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>ปรับยอด (Adj)</span>
            </button>
          ) : (
            <span />
          )}
          <button type="button" onClick={onClose} className="owui-btn-secondary">
            ปิด
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-neutral-50 dark:bg-[#171717] border border-neutral-200/70 dark:border-white/[0.07] px-4 py-3">
          <div>
            <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
              คงเหลือรวมทุกคลัง ({formatNumber(locationCount)} ตำแหน่ง)
            </div>
            <div className="text-lg font-semibold tabular-nums text-neutral-900 dark:text-white mt-0.5">
              {formatNumber(totalUnits)} {product.unit}
            </div>
          </div>
          {(() => {
            const breakdown = formatPackBreakdown(
              totalUnits,
              product.unit,
              product.units_per_box,
              product.box_unit_name,
              product.boxes_per_carton,
              product.carton_unit_name
            );
            return breakdown ? (
              <div className="text-right text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
                <div className="font-medium text-neutral-700 dark:text-neutral-200">
                  ≈ {breakdown}
                </div>
                {product.units_per_box && (
                  <div className="text-[11px]">
                    ({formatNumber(product.units_per_box)} {product.unit}/{product.box_unit_name || 'กล่อง'}
                    {product.boxes_per_carton
                      ? ` • ${formatNumber(product.boxes_per_carton)} ${product.box_unit_name || 'กล่อง'}/${product.carton_unit_name || 'ลัง'}`
                      : ''}
                    )
                  </div>
                )}
              </div>
            ) : null;
          })()}
        </div>

        <div className="rounded-xl border border-neutral-200/80 dark:border-white/[0.08] overflow-hidden">
          {isLoading ? (
            <div className="p-8 text-center text-xs text-neutral-500">
              กำลังโหลดยอดแยกคลัง...
            </div>
          ) : balances.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <div className="text-sm text-neutral-500">
                ยังไม่มีสต็อกคงเหลือในคลังใด
              </div>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => onOpenAdjust()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 text-xs font-medium text-amber-700 hover:bg-amber-500/20 dark:text-amber-300 transition-colors"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>ปรับยอดตั้งต้น (Adj)</span>
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className="owui-table-th">คลัง</th>
                    <th className="owui-table-th">ชั้นวาง / โซน</th>
                    <th className="owui-table-th">Lot / หมดอายุ</th>
                    <th className="owui-table-th text-right">คงเหลือ</th>
                    {isAdmin && <th className="owui-table-th text-right">จัดการ</th>}
                  </tr>
                </thead>
                <tbody>
                  {balances.map((b) => (
                    <tr
                      key={b.id}
                      className="hover:bg-neutral-50 dark:hover:bg-white/[0.03]"
                    >
                      <td className="owui-table-td">
                        <div className="font-mono text-xs font-medium">
                          {b.warehouse_code}
                        </div>
                        <div className="text-[11px] text-neutral-500">
                          {b.warehouse_name}
                        </div>
                      </td>
                      <td className="owui-table-td">
                        <div className="font-mono text-xs">{b.bin_code}</div>
                        <div className="text-[11px] text-neutral-500">{b.zone}</div>
                      </td>
                      <td className="owui-table-td text-xs">
                        <div className="font-mono">{b.lot_number}</div>
                        <div className="text-[11px] text-neutral-500">
                          {b.expiry_date ? formatDate(b.expiry_date) : 'ไม่ระบุวันหมดอายุ'}
                        </div>
                      </td>
                      <td className="owui-table-td text-right tabular-nums text-xs font-medium">
                        {formatNumber(b.quantity)} {product.unit}
                      </td>
                      {isAdmin && (
                        <td className="owui-table-td text-right">
                          <button
                            type="button"
                            onClick={() => onOpenAdjust(b.location_id, b.lot_number)}
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2 py-1 text-[11px] font-medium text-amber-700 hover:bg-amber-500/20 dark:text-amber-300 transition-colors"
                          >
                            <SlidersHorizontal className="w-3 h-3" />
                            <span>Adj</span>
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};

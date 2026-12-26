import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight,
  Camera,
  ImagePlus,
  Loader2,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import type {
  Location,
  LotImage,
  LotImageTag,
  LotQueueItem,
  Product,
  StockBalance,
  StockTransaction,
  Warehouse,
} from '../types';
import {
  formatDate,
  formatNumber,
  formatPackBreakdown,
  formatPackSpecSummary,
  formatPackTooltip,
} from '../utils/format';
import { compressImageFile } from '../utils/imageCompress';
import { Modal } from './Modal';

const QUICK_REASONS = ['ตั้งยอดยกมา', 'ตรวจนับจริง', 'สินค้าชำรุด'] as const;
const SYSTEM_ZONES = new Set(['RCV', 'OUT', 'DAMAGE', 'ISSUE-HOLD']);
const MAX_LOT_IMAGES = 5;

const LOT_TAG_META: Record<LotImageTag, { label: string; cls: string }> = {
  LOT_LABEL: {
    label: 'ป้าย Lot/MFG',
    cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  },
  PALLET: {
    label: 'พาเลท/กอง',
    cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  },
  COA: {
    label: 'COA / QC',
    cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  },
};

const pickPreferredLocation = (locs: Location[]): Location | undefined =>
  locs.find((l) => !SYSTEM_ZONES.has((l.zone || '').trim().toUpperCase())) ?? locs[0];

const round4 = (n: number) => Math.round(n * 10000) / 10000;

interface ProductAdjustModalProps {
  open: boolean;
  product: Product | null;
  initialLocationId?: number;
  initialLotNumber?: string;
  initialMfgDate?: string | null;
  initialExpiryDate?: string | null;
  canSavePackaging?: boolean;
  onClose: () => void;
  onAdjusted: (tx: StockTransaction) => void;
}

export const ProductAdjustModal: React.FC<ProductAdjustModalProps> = ({
  open,
  product,
  initialLocationId,
  initialLotNumber,
  initialMfgDate,
  initialExpiryDate,
  canSavePackaging = false,
  onClose,
  onAdjusted,
}) => {
  const qc = useQueryClient();

  const [warehouseId, setWarehouseId] = useState<string>('');
  const [locationId, setLocationId] = useState<string>('');
  const [lotNumber, setLotNumber] = useState<string>('');
  const [mfgDate, setMfgDate] = useState<string>('');
  const [expiryDate, setExpiryDate] = useState<string>('');
  const [inputMode, setInputMode] = useState<'base' | 'pack'>('base');
  const [countedInput, setCountedInput] = useState<string>('');

  // Multi-Tier counts
  const [palletCountInput, setPalletCountInput] = useState<string>('');
  const [layerCountInput, setLayerCountInput] = useState<string>('');
  const [cartonCountInput, setCartonCountInput] = useState<string>('');
  const [boxCountInput, setBoxCountInput] = useState<string>('');
  const [remainderInput, setRemainderInput] = useState<string>('');

  // Multi-Tier conversion config (editable inline & optionally saved as default)
  const [packRateInput, setPackRateInput] = useState<string>('');
  const [boxUnitInput, setBoxUnitInput] = useState<string>('กล่อง');
  const [boxesPerCartonInput, setBoxesPerCartonInput] = useState<string>('');
  const [cartonUnitInput, setCartonUnitInput] = useState<string>('ลัง');
  const [palletTiInput, setPalletTiInput] = useState<string>('');
  const [palletHiInput, setPalletHiInput] = useState<string>('');
  const [cartonsPerPalletInput, setCartonsPerPalletInput] = useState<string>('');
  const [palletUnitInput, setPalletUnitInput] = useState<string>('เลท');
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

  useEffect(() => {
    if (!open || !product) {
      setInitializedForKey('');
      return;
    }
    const targetKey = `${product.id}:${initialLocationId ?? ''}:${initialLotNumber ?? ''}:${
      initialMfgDate ?? ''
    }:${initialExpiryDate ?? ''}`;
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
    setMfgDate(initialMfgDate ?? preferredBalance?.mfg_date ?? '');
    setExpiryDate(initialExpiryDate ?? preferredBalance?.expiry_date ?? '');
    setCountedInput('');
    setInputMode(product.units_per_box && product.units_per_box > 0 ? 'pack' : 'base');
    setPalletCountInput('');
    setLayerCountInput('');
    setCartonCountInput('');
    setBoxCountInput('');
    setRemainderInput('');
    setPackRateInput(product.units_per_box ? String(product.units_per_box) : '');
    setBoxUnitInput(product.box_unit_name || 'กล่อง');
    setBoxesPerCartonInput(
      product.boxes_per_carton ? String(product.boxes_per_carton) : ''
    );
    setCartonUnitInput(product.carton_unit_name || 'ลัง');
    setPalletTiInput(product.pallet_ti ? String(product.pallet_ti) : '');
    setPalletHiInput(product.pallet_hi ? String(product.pallet_hi) : '');
    setCartonsPerPalletInput(
      product.cartons_per_pallet ? String(product.cartons_per_pallet) : ''
    );
    setPalletUnitInput(product.pallet_unit_name || 'เลท');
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
    initialMfgDate,
    initialExpiryDate,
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

  // Derived Multi-Tier multipliers
  const perBox = Number(packRateInput) > 0 ? Number(packRateInput) : 0;
  const boxesPerCarton =
    Number(boxesPerCartonInput) > 0 ? Math.floor(Number(boxesPerCartonInput)) : 0;
  const tiVal = Number(palletTiInput) > 0 ? Math.floor(Number(palletTiInput)) : 0;
  const hiVal = Number(palletHiInput) > 0 ? Math.floor(Number(palletHiInput)) : 0;
  const hasTiHi = tiVal > 0 && hiVal > 0;
  const cartonsPerPallet = hasTiHi
    ? tiVal * hiVal
    : Number(cartonsPerPalletInput) > 0
    ? Math.floor(Number(cartonsPerPalletInput))
    : 0;

  const perCarton = perBox > 0 && boxesPerCarton > 0 ? perBox * boxesPerCarton : 0;
  const perLayer = perCarton > 0 && hasTiHi ? perCarton * tiVal : 0;
  const perPallet =
    perCarton > 0 && cartonsPerPallet > 0 ? perCarton * cartonsPerPallet : 0;

  const boxLabel = boxUnitInput.trim() || 'กล่อง';
  const cartonLabel = cartonUnitInput.trim() || 'ลัง';
  const palletLabel = palletUnitInput.trim() || 'เลท';

  const nPallets = palletCountInput.trim() === '' ? 0 : Number(palletCountInput);
  const nLayers = layerCountInput.trim() === '' ? 0 : Number(layerCountInput);
  const nCartons = cartonCountInput.trim() === '' ? 0 : Number(cartonCountInput);
  const nBoxes = boxCountInput.trim() === '' ? 0 : Number(boxCountInput);
  const nRem = remainderInput.trim() === '' ? 0 : Number(remainderInput);

  const hasPackInput = [
    palletCountInput,
    layerCountInput,
    cartonCountInput,
    boxCountInput,
    remainderInput,
  ].some((s) => s.trim() !== '');

  const isValidPack =
    hasPackInput &&
    perBox > 0 &&
    [nPallets, nLayers, nCartons, nBoxes, nRem].every(
      (n) => Number.isFinite(n) && n >= 0
    );

  const packTotalQty = isValidPack
    ? round4(
        (perPallet > 0 ? nPallets * perPallet : 0) +
          (perLayer > 0 ? nLayers * perLayer : 0) +
          (perCarton > 0 ? nCartons * perCarton : 0) +
          nBoxes * perBox +
          nRem
      )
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
  const delta = isValidCounted ? round4(parsedCounted - currentSystemQty) : null;

  const packCalcNote = useMemo(() => {
    if (inputMode !== 'pack' || !isValidPack || !product) return null;
    const parts: string[] = [];
    if (nRem > 0) {
      parts.push(`${formatNumber(nRem)} ${product.unit}`);
    }
    if (nBoxes > 0) {
      parts.push(`${formatNumber(nBoxes)} ${boxLabel} × ${formatNumber(perBox)}`);
    }
    if (perCarton > 0 && nCartons > 0) {
      parts.push(`${formatNumber(nCartons)} ${cartonLabel} × ${formatNumber(perCarton)}`);
    }
    if (perLayer > 0 && nLayers > 0) {
      parts.push(`${formatNumber(nLayers)} ชั้น × ${formatNumber(perLayer)}`);
    }
    if (perPallet > 0 && nPallets > 0) {
      parts.push(`${formatNumber(nPallets)} ${palletLabel} × ${formatNumber(perPallet)}`);
    }
    if (parts.length === 0) {
      parts.push(`0 ${product.unit}`);
    }
    return `${parts.join(' + ')} = ${formatNumber(packTotalQty)} ${product.unit}`;
  }, [
    inputMode,
    isValidPack,
    product,
    perPallet,
    perLayer,
    perCarton,
    perBox,
    nPallets,
    nLayers,
    nCartons,
    nBoxes,
    nRem,
    palletLabel,
    cartonLabel,
    boxLabel,
    packTotalQty,
  ]);

  const basePreview =
    inputMode === 'base' && isValidCounted && product
      ? formatPackBreakdown(
          parsedCounted,
          product.unit,
          perBox || null,
          boxLabel,
          boxesPerCarton || null,
          cartonLabel,
          cartonsPerPallet || null,
          palletLabel
        )
      : null;

  const deltaPreview =
    delta !== null && delta !== 0 && product
      ? formatPackBreakdown(
          Math.abs(delta),
          product.unit,
          perBox || null,
          boxLabel,
          boxesPerCarton || null,
          cartonLabel,
          cartonsPerPallet || null,
          palletLabel
        )
      : null;

  const hasPackConfigChanged = Boolean(
    product &&
      ((perBox > 0 ? Math.round(perBox) : null) !== (product.units_per_box ?? null) ||
        boxLabel !== (product.box_unit_name || 'กล่อง') ||
        (boxesPerCarton > 0 ? boxesPerCarton : null) !==
          (product.boxes_per_carton ?? null) ||
        cartonLabel !== (product.carton_unit_name || 'ลัง') ||
        (cartonsPerPallet > 0 ? cartonsPerPallet : null) !==
          (product.cartons_per_pallet ?? null) ||
        (hasTiHi ? tiVal : null) !== (product.pallet_ti ?? null) ||
        (hasTiHi ? hiVal : null) !== (product.pallet_hi ?? null) ||
        palletLabel !== (product.pallet_unit_name || 'เลท'))
  );

  const canSubmit =
    Boolean(product) &&
    Boolean(locationId) &&
    isValidCounted &&
    delta !== null &&
    delta !== 0 &&
    reason.trim().length > 0;

  const adjustMutation = useMutation({
    mutationFn: async () => {
      if (inputMode === 'pack' && savePackAsDefault && canSavePackaging && perBox >= 1) {
        if ((tiVal > 0) !== (hiVal > 0)) {
          throw new Error('กรุณาระบุทั้ง Ti (ลัง/ชั้น) และ Hi (ชั้น/เลท) คู่กัน');
        }
        await apiFetch<Product>(`/api/products/${product!.id}/packaging`, {
          method: 'PATCH',
          body: JSON.stringify({
            box_unit_name: boxLabel,
            units_per_box: Math.round(perBox),
            carton_unit_name: cartonLabel,
            boxes_per_carton: boxesPerCarton > 0 ? boxesPerCarton : null,
            pallet_unit_name: palletLabel,
            pallet_ti: hasTiHi ? tiVal : null,
            pallet_hi: hasTiHi ? hiVal : null,
            cartons_per_pallet: cartonsPerPallet > 0 ? cartonsPerPallet : null,
          }),
        });
      }

      const isSingleBoxEntry =
        inputMode === 'pack' &&
        isValidPack &&
        nPallets === 0 &&
        nLayers === 0 &&
        nCartons === 0 &&
        nBoxes > 0;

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
              mfg_date: mfgDate || null,
              expiry_date: expiryDate || null,
              counted_quantity: parsedCounted,
              input_qty: isSingleBoxEntry ? nBoxes : null,
              input_unit: isSingleBoxEntry ? boxLabel : null,
              units_per_input: isSingleBoxEntry ? perBox : null,
              calc_note: packCalcNote,
            },
          ],
        }),
      });
    },
    onSuccess: (tx) => {
      void qc.invalidateQueries({ queryKey: ['products'] });
      void qc.invalidateQueries({ queryKey: ['product-components-tree'] });
      void qc.invalidateQueries({ queryKey: ['product-lots'] });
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
  const specLabel = formatPackSpecSummary({
    units_per_box: perBox || null,
    box_unit_name: boxLabel,
    boxes_per_carton: boxesPerCarton || null,
    carton_unit_name: cartonLabel,
    cartons_per_pallet: cartonsPerPallet || null,
    pallet_ti: hasTiHi ? tiVal : null,
    pallet_hi: hasTiHi ? hiVal : null,
    pallet_unit_name: palletLabel,
  });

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
      maxWidth="max-w-3xl"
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
            <div className="text-[11px] text-neutral-500 truncate mt-0.5">
              {specLabel || product.name}
            </div>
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

        {/* Step 1: Location, Lot & MFG/EXP Dates */}
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-neutral-900 dark:text-neutral-100">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-neutral-900 text-white dark:bg-white dark:text-neutral-950 text-[11px]">
              1
            </span>
            <span>เลือกตำแหน่งสินค้า & Lot</span>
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

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pl-7">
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
                placeholder="เช่น LOT261027"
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
                วันผลิต (MFG)
              </label>
              <input
                type="date"
                value={mfgDate}
                onChange={(e) => setMfgDate(e.target.value)}
                className="owui-input"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                วันหมดอายุ (EXP)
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

        {/* Step 2: New Counted Quantity (Multi-Tier + Ti×Hi) */}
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
                นับตามหน่วยบรรจุ
                {perPallet > 0
                  ? ` (${boxLabel}/${cartonLabel}/${palletLabel})`
                  : perCarton > 0
                  ? ` (${boxLabel}/${cartonLabel})`
                  : ` (${boxLabel})`}
              </button>
            </div>
          </div>

          {inputMode === 'pack' && (
            <div className="pl-7 space-y-2.5">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                    เศษ ({product.unit})
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={remainderInput}
                    onChange={(e) => setRemainderInput(e.target.value)}
                    placeholder="0"
                    className="owui-input tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                    {boxLabel}{' '}
                    <span className="font-mono text-[10px] text-neutral-400">
                      (×{perBox > 0 ? formatNumber(perBox) : '?'})
                    </span>
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={boxCountInput}
                    onChange={(e) => setBoxCountInput(e.target.value)}
                    placeholder="0"
                    className="owui-input tabular-nums"
                  />
                </div>
                {perCarton > 0 && (
                  <div>
                    <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                      {cartonLabel}{' '}
                      <span className="font-mono text-[10px] text-neutral-400">
                        (×{formatNumber(perCarton)})
                      </span>
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={cartonCountInput}
                      onChange={(e) => setCartonCountInput(e.target.value)}
                      placeholder="0"
                      className="owui-input tabular-nums"
                    />
                  </div>
                )}
                {perLayer > 0 && (
                  <div>
                    <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                      ชั้น (Ti){' '}
                      <span className="font-mono text-[10px] text-neutral-400">
                        (×{formatNumber(tiVal)} {cartonLabel})
                      </span>
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={layerCountInput}
                      onChange={(e) => setLayerCountInput(e.target.value)}
                      placeholder="0"
                      className="owui-input tabular-nums"
                    />
                  </div>
                )}
                {perPallet > 0 && (
                  <div>
                    <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                      {palletLabel}{' '}
                      <span className="font-mono text-[10px] text-neutral-400">
                        (×{formatNumber(perPallet)})
                      </span>
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={palletCountInput}
                      onChange={(e) => setPalletCountInput(e.target.value)}
                      placeholder="0"
                      className="owui-input tabular-nums"
                    />
                  </div>
                )}
              </div>

              {packCalcNote && (
                <div className="rounded-lg bg-sky-500/10 border border-sky-500/20 px-3 py-1.5 text-xs font-medium text-sky-700 dark:text-sky-300 tabular-nums">
                  {packCalcNote}
                </div>
              )}

              <details
                open={perBox <= 0}
                className="rounded-xl border border-neutral-200/70 dark:border-white/[0.07] bg-neutral-50/70 dark:bg-white/[0.02] px-3 py-2 text-xs"
              >
                <summary className="cursor-pointer select-none text-neutral-600 dark:text-neutral-300 font-medium">
                  ตั้งค่าอัตราบรรจุ / Ti × Hi
                  {specLabel ? ` (${specLabel})` : ' (ยังไม่ได้กำหนด)'}
                </summary>
                <div className="mt-2.5 space-y-2.5">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div>
                      <label className="block text-[10px] text-neutral-500 mb-1">
                        {product.unit}/{boxLabel}
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={packRateInput}
                        onChange={(e) => setPackRateInput(e.target.value)}
                        placeholder="เช่น 6"
                        className="owui-input text-xs py-1.5 tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-neutral-500 mb-1">
                        ชื่อหน่วยกล่อง
                      </label>
                      <input
                        type="text"
                        maxLength={32}
                        value={boxUnitInput}
                        onChange={(e) => setBoxUnitInput(e.target.value)}
                        placeholder="กล่อง"
                        className="owui-input text-xs py-1.5"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-neutral-500 mb-1">
                        {boxLabel}/{cartonLabel}
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={boxesPerCartonInput}
                        onChange={(e) => setBoxesPerCartonInput(e.target.value)}
                        placeholder="เช่น 10"
                        className="owui-input text-xs py-1.5 tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-neutral-500 mb-1">
                        ชื่อหน่วยลัง
                      </label>
                      <input
                        type="text"
                        maxLength={32}
                        value={cartonUnitInput}
                        onChange={(e) => setCartonUnitInput(e.target.value)}
                        placeholder="ลัง"
                        className="owui-input text-xs py-1.5"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div>
                      <label className="block text-[10px] text-neutral-500 mb-1">
                        Ti ({cartonLabel}/ชั้น)
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={palletTiInput}
                        onChange={(e) => {
                          const v = e.target.value;
                          setPalletTiInput(v);
                          if (v && palletHiInput) {
                            setCartonsPerPalletInput(
                              String(Number(v) * Number(palletHiInput))
                            );
                          }
                        }}
                        placeholder="เช่น 15"
                        className="owui-input text-xs py-1.5 tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-neutral-500 mb-1">
                        Hi (ชั้น/{palletLabel})
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={palletHiInput}
                        onChange={(e) => {
                          const v = e.target.value;
                          setPalletHiInput(v);
                          if (palletTiInput && v) {
                            setCartonsPerPalletInput(
                              String(Number(palletTiInput) * Number(v))
                            );
                          }
                        }}
                        placeholder="เช่น 6"
                        className="owui-input text-xs py-1.5 tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-neutral-500 mb-1">
                        {cartonLabel}/{palletLabel}
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={
                          hasTiHi ? String(tiVal * hiVal) : cartonsPerPalletInput
                        }
                        disabled={hasTiHi}
                        onChange={(e) => setCartonsPerPalletInput(e.target.value)}
                        placeholder="เช่น 90"
                        className="owui-input text-xs py-1.5 tabular-nums disabled:opacity-75"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-neutral-500 mb-1">
                        ชื่อหน่วยเลท
                      </label>
                      <input
                        type="text"
                        maxLength={32}
                        value={palletUnitInput}
                        onChange={(e) => setPalletUnitInput(e.target.value)}
                        placeholder="เลท"
                        className="owui-input text-xs py-1.5"
                      />
                    </div>
                  </div>
                </div>
              </details>

              {canSavePackaging && hasPackConfigChanged && perBox >= 1 && (
                <label className="inline-flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={savePackAsDefault}
                    onChange={(e) => setSavePackAsDefault(e.target.checked)}
                    className="rounded"
                  />
                  <span>บันทึกอัตราบรรจุนี้เป็นค่าประจำสินค้า</span>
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
                {loadingBalances
                  ? '...'
                  : `${formatNumber(currentSystemQty)} ${product.unit}`}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                ยอดที่นับได้จริง *
              </label>
              {inputMode === 'base' ? (
                <div>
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
                  {basePreview && (
                    <div className="text-[11px] text-sky-700 dark:text-sky-400 mt-1 tabular-nums">
                      ≈ {basePreview}
                    </div>
                  )}
                </div>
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
                {deltaPreview && delta !== null && delta !== 0 && (
                  <div className="text-[10px] font-normal opacity-80">
                    ({delta > 0 ? '+' : '-'}
                    {deltaPreview})
                  </div>
                )}
              </div>
            </div>
          </div>
          <p className="pl-7 text-[11px] text-neutral-500 dark:text-neutral-400">
            {inputMode === 'base'
              ? 'ใส่ยอดสุดท้ายที่ต้องการให้เหลือ เช่น นับจริงได้ 25 ให้ใส่ 25 (ระบบจะคำนวณส่วนต่างเพิ่ม/ลดให้อัตโนมัติ)'
              : 'กรอกจำนวนจากหน่วยเล็กไปใหญ่ (เศษ / กล่อง / ลัง / ชั้น Ti / เลท) ระบบจะแปลงเป็นหน่วยฐานให้อัตโนมัติ'}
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

interface LotPhotoDrawerProps {
  productId: number;
  productSku: string;
  lotNumber: string;
  images: LotImage[];
  canCreate: boolean;
  canDelete: boolean;
  onChanged: () => void;
  onClose: () => void;
}

const LotPhotoDrawer: React.FC<LotPhotoDrawerProps> = ({
  productId,
  productSku,
  lotNumber,
  images,
  canCreate,
  canDelete,
  onChanged,
  onClose,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const [tag, setTag] = useState<LotImageTag>('LOT_LABEL');
  const [caption, setCaption] = useState('');
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [confirmDelId, setConfirmDelId] = useState<number | null>(null);

  useEffect(() => {
    if (selectedIdx >= images.length) {
      setSelectedIdx(Math.max(0, images.length - 1));
    }
  }, [images.length, selectedIdx]);

  const active = images[selectedIdx] ?? null;

  const uploadMutation = useMutation({
    mutationFn: async (rawFiles: File[]) => {
      const remaining = Math.max(0, MAX_LOT_IMAGES - images.length);
      if (remaining === 0) throw new Error(`หนึ่ง Lot เก็บรูปได้สูงสุด ${MAX_LOT_IMAGES} รูป`);
      const compressed = await Promise.all(
        rawFiles.slice(0, remaining).map((f) => compressImageFile(f))
      );
      const fd = new FormData();
      for (const f of compressed) fd.append('files', f, f.name);
      fd.append('lot_number', lotNumber);
      fd.append('tag', tag);
      if (caption.trim()) fd.append('caption', caption.trim());
      return apiFetch<LotImage[]>(`/api/products/${productId}/lots/images`, {
        method: 'POST',
        body: fd,
      });
    },
    onSuccess: () => {
      setErrMsg(null);
      setCaption('');
      onChanged();
    },
    onError: (err) => setErrMsg(err instanceof Error ? err.message : 'อัปโหลดรูป Lot ไม่สำเร็จ'),
  });

  const deleteMutation = useMutation({
    mutationFn: (imageId: number) =>
      apiFetch<void>(`/api/products/${productId}/lots/images/${imageId}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      setErrMsg(null);
      setConfirmDelId(null);
      onChanged();
    },
    onError: (err) => setErrMsg(err instanceof Error ? err.message : 'ลบรูป Lot ไม่สำเร็จ'),
  });

  const handleFiles = useCallback(
    (list: FileList | File[] | null) => {
      if (!list || !canCreate || uploadMutation.isPending) return;
      const imgs = Array.from(list).filter((f) => f.type.startsWith('image/'));
      if (imgs.length === 0) {
        setErrMsg('กรุณาเลือกไฟล์รูปภาพ JPG, PNG หรือ WEBP');
        return;
      }
      uploadMutation.mutate(imgs);
    },
    [canCreate, uploadMutation]
  );

  // Allow Ctrl+V paste directly into the open Lot photo drawer
  useEffect(() => {
    if (!canCreate) return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const files: File[] = [];
      for (const it of Array.from(items)) {
        if (it.type.startsWith('image/')) {
          const f = it.getAsFile();
          if (f) files.push(f);
        }
      }
      if (files.length > 0) {
        e.preventDefault();
        handleFiles(files);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [canCreate, handleFiles]);

  return (
    <div className="border-t border-neutral-200/80 dark:border-white/[0.07] bg-neutral-50/90 dark:bg-[#161616] p-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-neutral-700 dark:text-neutral-200">
          รูปภาพประจำ Lot{' '}
          <span className="font-mono">{lotNumber === '-' ? '(ไม่ระบุ Lot)' : lotNumber}</span>{' '}
          <span className="text-neutral-400 tabular-nums">
            ({images.length}/{MAX_LOT_IMAGES})
          </span>
        </span>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1 text-neutral-400 hover:text-neutral-700 hover:bg-neutral-200/60 dark:hover:text-white dark:hover:bg-white/10"
          aria-label="ปิดส่วนรูป Lot"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {errMsg && (
        <div className="rounded-lg bg-red-500/10 border border-red-500/20 px-3 py-1.5 text-[11px] text-red-600 dark:text-red-400">
          {errMsg}
        </div>
      )}

      {active && (
        <div className="space-y-2">
          <div className="relative rounded-xl border border-neutral-200/80 dark:border-white/[0.08] bg-white dark:bg-[#101010] overflow-hidden">
            <div className="absolute top-2 left-2 z-10 flex items-center gap-1.5">
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${
                  LOT_TAG_META[active.tag]?.cls || LOT_TAG_META.LOT_LABEL.cls
                }`}
              >
                {LOT_TAG_META[active.tag]?.label || active.tag}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setZoomed((z) => !z)}
              className="absolute top-2 right-2 z-10 rounded-lg p-1 bg-white/90 text-neutral-800 shadow-xs dark:bg-neutral-900/85 dark:text-white"
              title={zoomed ? 'ย่อขนาด' : 'ซูมอ่านป้าย Lot/MFG'}
            >
              {zoomed ? <ZoomOut className="w-3.5 h-3.5" /> : <ZoomIn className="w-3.5 h-3.5" />}
            </button>
            <div
              className={`w-full h-52 ${
                zoomed ? 'overflow-auto cursor-zoom-out' : 'flex items-center justify-center p-2 cursor-zoom-in'
              }`}
              onClick={() => setZoomed((z) => !z)}
            >
              <img
                src={active.url}
                alt={active.caption || `${productSku} ${lotNumber}`}
                className={
                  zoomed
                    ? 'max-w-none w-[200%] h-auto block'
                    : 'max-h-full max-w-full object-contain rounded-lg'
                }
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="text-neutral-600 dark:text-neutral-300 truncate">
              {active.caption || `${active.width}×${active.height} px`}
            </span>
            {canDelete &&
              (confirmDelId === active.id ? (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setConfirmDelId(null)}
                    className="owui-btn-secondary text-[10px] py-0.5 px-2"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="button"
                    disabled={deleteMutation.isPending}
                    onClick={() => deleteMutation.mutate(active.id)}
                    className="rounded-lg bg-red-600 text-white px-2 py-0.5 text-[10px] font-medium"
                  >
                    ยืนยันลบ
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelId(active.id)}
                  className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 hover:underline"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>ลบรูป</span>
                </button>
              ))}
          </div>

          {images.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {images.map((im, idx) => (
                <button
                  key={im.id}
                  type="button"
                  onClick={() => {
                    setSelectedIdx(idx);
                    setZoomed(false);
                  }}
                  className={`w-12 h-12 rounded-lg overflow-hidden border-2 shrink-0 ${
                    idx === selectedIdx
                      ? 'border-neutral-900 dark:border-white'
                      : 'border-transparent opacity-70 hover:opacity-100'
                  }`}
                >
                  <img
                    src={im.thumb_url}
                    alt={im.caption || lotNumber}
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {canCreate && images.length < MAX_LOT_IMAGES && (
        <div className="space-y-2 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {(['LOT_LABEL', 'PALLET', 'COA'] as LotImageTag[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTag(t)}
                className={`px-2 py-0.5 rounded-full text-[10px] font-medium border transition-colors ${
                  tag === t
                    ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-950 dark:border-white'
                    : 'border-neutral-200 text-neutral-600 dark:border-white/10 dark:text-neutral-300'
                }`}
              >
                {LOT_TAG_META[t].label}
              </button>
            ))}
            <input
              type="text"
              maxLength={120}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="คำอธิบายสั้น ๆ (ไม่บังคับ)"
              className="owui-input flex-1 min-w-[140px] text-[11px] py-1"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={uploadMutation.isPending}
                onClick={() => fileRef.current?.click()}
                className="owui-btn-primary text-[11px] py-1.5 px-3"
              >
                {uploadMutation.isPending ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Upload className="w-3 h-3" />
                )}
                <span>{uploadMutation.isPending ? 'กำลังอัปโหลด...' : 'เพิ่มรูป'}</span>
              </button>
              <button
                type="button"
                disabled={uploadMutation.isPending}
                onClick={() => camRef.current?.click()}
                className="owui-btn-secondary text-[11px] py-1.5 px-3"
              >
                <Camera className="w-3 h-3" />
                <span>ถ่ายรูป</span>
              </button>
            </div>
            <span className="text-[10px] text-neutral-400">
              กด Ctrl+V วางรูปจาก LINE ได้เลย
            </span>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="hidden"
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <input
            ref={camRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </div>
      )}

      {!active && !canCreate && (
        <div className="text-center py-4 text-xs text-neutral-400">
          ยังไม่มีรูปภาพสำหรับ Lot นี้
        </div>
      )}
    </div>
  );
};

interface ProductStockDetailModalProps {
  open: boolean;
  product: Product | null;
  isAdmin: boolean;
  canCreateImages?: boolean;
  canDeleteImages?: boolean;
  onClose: () => void;
  onPickLot?: (item: LotQueueItem) => void;
  onOpenAdjust: (
    locationId?: number,
    lotNumber?: string,
    mfgDate?: string | null,
    expiryDate?: string | null
  ) => void;
}

export const ProductStockDetailModal: React.FC<ProductStockDetailModalProps> = ({
  open,
  product,
  isAdmin,
  canCreateImages = false,
  canDeleteImages = false,
  onClose,
  onPickLot,
  onOpenAdjust,
}) => {
  const qc = useQueryClient();
  const [sortMode, setSortMode] = useState<'FIFO' | 'FEFO'>('FIFO');
  const [onlyInStock, setOnlyInStock] = useState(true);
  const [expandedPhotoKey, setExpandedPhotoKey] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setExpandedPhotoKey(null);
    }
  }, [open, product?.id]);

  const { data: lotItems = [], isLoading } = useQuery<LotQueueItem[]>({
    queryKey: ['product-lots', product?.id, sortMode, onlyInStock],
    queryFn: () =>
      apiFetch<LotQueueItem[]>(
        `/api/products/${product!.id}/lots?sort_mode=${sortMode}&include_zero=${
          onlyInStock ? 'false' : 'true'
        }`
      ),
    enabled: open && Boolean(product),
  });

  if (!product) return null;

  const totalUnits = round4(
    lotItems.reduce((acc, item) => acc + (item.quantity > 0 ? item.quantity : 0), 0)
  );
  const positiveCount = lotItems.filter((item) => item.quantity > 0).length;
  const displayTitle = product.nickname || product.thai_name || product.name;
  const specText = formatPackSpecSummary(product);
  const fallbackProductImg = product.thumb_url || product.image_url;

  const refreshLots = () => {
    void qc.invalidateQueries({ queryKey: ['product-lots', product.id] });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="คิว Lot การผลิต (FIFO / FEFO)"
      subtitle={`${product.sku} · ${displayTitle}`}
      maxWidth="max-w-3xl"
      footer={
        <div className="flex items-center justify-between gap-2">
          {isAdmin ? (
            <button
              type="button"
              onClick={() => onOpenAdjust()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 text-xs font-medium text-amber-700 hover:bg-amber-500/20 dark:text-amber-300 transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>ปรับ / เพิ่ม Lot (Adj)</span>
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
        {/* Summary & Controls Strip */}
        <div className="rounded-xl bg-neutral-50 dark:bg-[#171717] border border-neutral-200/70 dark:border-white/[0.07] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                คงเหลือรวม ({formatNumber(positiveCount)} Lot ที่มียอด)
              </div>
              <div className="text-base font-semibold tabular-nums text-neutral-900 dark:text-white mt-0.5">
                {formatNumber(totalUnits)}{' '}
                <span className="text-xs font-normal text-neutral-500">
                  {product.unit}
                </span>
              </div>
            </div>
            {(() => {
              const breakdown = formatPackBreakdown(
                totalUnits,
                product.unit,
                product.units_per_box,
                product.box_unit_name,
                product.boxes_per_carton,
                product.carton_unit_name,
                product.cartons_per_pallet,
                product.pallet_unit_name
              );
              const tip = formatPackTooltip(
                totalUnits,
                product.unit,
                product.units_per_box,
                product.box_unit_name,
                product.boxes_per_carton,
                product.carton_unit_name,
                product.cartons_per_pallet,
                product.pallet_unit_name,
                product.pallet_ti,
                product.pallet_hi
              );
              return breakdown ? (
                <div className="text-right tabular-nums" title={tip}>
                  <div className="text-xs font-medium text-sky-700 dark:text-sky-400">
                    ≈ {breakdown}
                  </div>
                  {specText && (
                    <div className="text-[10px] font-mono text-neutral-500">{specText}</div>
                  )}
                </div>
              ) : null;
            })()}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-neutral-200/70 dark:border-white/[0.06]">
            <div className="inline-flex rounded-xl bg-neutral-200/70 dark:bg-[#242424] p-0.5">
              <button
                type="button"
                onClick={() => setSortMode('FIFO')}
                className={`px-3 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                  sortMode === 'FIFO'
                    ? 'bg-white text-neutral-950 shadow-2xs dark:bg-[#333] dark:text-white'
                    : 'text-neutral-600 hover:text-neutral-900 dark:text-neutral-400'
                }`}
              >
                FIFO · ผลิต/เข้าก่อน
              </button>
              <button
                type="button"
                onClick={() => setSortMode('FEFO')}
                className={`px-3 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                  sortMode === 'FEFO'
                    ? 'bg-white text-neutral-950 shadow-2xs dark:bg-[#333] dark:text-white'
                    : 'text-neutral-600 hover:text-neutral-900 dark:text-neutral-400'
                }`}
              >
                FEFO · หมดอายุก่อน
              </button>
            </div>

            <label className="inline-flex items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyInStock}
                onChange={(e) => setOnlyInStock(e.target.checked)}
                className="rounded"
              />
              <span>เฉพาะ Lot ที่มีสต็อก</span>
            </label>
          </div>
        </div>

        {/* LEAN Lot Cards */}
        {isLoading ? (
          <div className="p-8 text-center text-xs text-neutral-500 flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>กำลังจัดเรียงคิว Lot...</span>
          </div>
        ) : lotItems.length === 0 ? (
          <div className="rounded-xl border border-dashed border-neutral-300 dark:border-white/15 p-8 text-center space-y-3">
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
                <span>เพิ่มยอด Lot ตั้งต้น (Adj)</span>
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            {lotItems.map((item) => {
              const cardKey = `${item.balance_id}`;
              const isPhotoOpen = expandedPhotoKey === cardKey;
              const hasLotImages = item.images.length > 0;
              const isFirst = item.queue_rank === 1;
              const isExpired = item.quantity > 0 && item.expiry_status === 'EXPIRED';
              const isNear = item.quantity > 0 && item.expiry_status === 'NEAR_EXPIRY';
              const isZero = item.quantity <= 0;
              const borderCls = isFirst
                ? 'border-l-[3px] border-l-emerald-500'
                : isExpired
                ? 'border-l-[3px] border-l-red-500'
                : isNear
                ? 'border-l-[3px] border-l-amber-400'
                : 'border-l-[3px] border-l-neutral-300 dark:border-l-white/15';

              const rowBreakdown = formatPackBreakdown(
                item.quantity,
                product.unit,
                product.units_per_box,
                product.box_unit_name,
                product.boxes_per_carton,
                product.carton_unit_name,
                product.cartons_per_pallet,
                product.pallet_unit_name
              );
              const rowTip = formatPackTooltip(
                item.quantity,
                product.unit,
                product.units_per_box,
                product.box_unit_name,
                product.boxes_per_carton,
                product.carton_unit_name,
                product.cartons_per_pallet,
                product.pallet_unit_name,
                product.pallet_ti,
                product.pallet_hi
              );

              return (
                <div
                  key={item.balance_id}
                  className={`rounded-xl border border-neutral-200/80 dark:border-white/[0.08] bg-white dark:bg-[#1f1f1f] overflow-hidden ${borderCls} ${
                    isZero ? 'opacity-60' : ''
                  }`}
                >
                  <div className="p-3 flex flex-col sm:flex-row sm:items-center gap-3">
                    {/* Thumbnail */}
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedPhotoKey((prev) => (prev === cardKey ? null : cardKey))
                      }
                      title={
                        hasLotImages
                          ? `ดูรูปประจำ Lot (${item.images.length})`
                          : canCreateImages
                          ? 'ยังไม่มีรูปประจำ Lot — คลิกเพื่อเพิ่มรูปป้าย Lot / พาเลท (วาง Ctrl+V ได้)'
                          : fallbackProductImg
                          ? 'แสดงรูปหลักสินค้า (ยังไม่มีรูปเฉพาะ Lot)'
                          : 'ไม่มีรูปประจำ Lot'
                      }
                      className={`group relative w-16 h-16 rounded-xl overflow-hidden shrink-0 flex items-center justify-center transition-all ${
                        hasLotImages
                          ? 'border border-neutral-200/80 dark:border-white/[0.08] bg-neutral-100 hover:ring-2 hover:ring-neutral-900/15 dark:hover:ring-white/25'
                          : fallbackProductImg
                          ? 'border border-dashed border-neutral-300/90 dark:border-white/20 bg-neutral-100 dark:bg-neutral-800 hover:ring-2 hover:ring-neutral-900/15 dark:hover:ring-white/25'
                          : 'border border-dashed border-neutral-300 dark:border-white/15 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:border-neutral-400 dark:hover:border-white/30'
                      }`}
                    >
                      {hasLotImages ? (
                        <>
                          <img
                            src={item.images[0].thumb_url}
                            alt={item.lot_number}
                            loading="lazy"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-150"
                          />
                          {item.images.length > 1 && (
                            <span className="absolute bottom-0.5 right-0.5 min-w-[16px] h-4 px-1 rounded bg-neutral-900/85 text-white text-[9px] font-mono leading-4 text-center tabular-nums">
                              {item.images.length}
                            </span>
                          )}
                        </>
                      ) : fallbackProductImg ? (
                        <>
                          <img
                            src={fallbackProductImg}
                            alt={displayTitle}
                            loading="lazy"
                            className="w-full h-full object-cover opacity-55 group-hover:opacity-80 group-hover:scale-105 transition-all duration-150"
                          />
                          <span className="absolute inset-x-0 bottom-0 py-0.5 px-1 bg-neutral-900/75 text-white text-[9px] font-medium text-center leading-tight truncate">
                            {canCreateImages ? '+ รูป Lot' : 'รูปสินค้า'}
                          </span>
                        </>
                      ) : (
                        <div className="flex flex-col items-center justify-center gap-0.5 px-1">
                          <ImagePlus className="w-4 h-4" />
                          {canCreateImages && (
                            <span className="text-[9px] font-medium leading-tight">
                              + รูป Lot
                            </span>
                          )}
                        </div>
                      )}
                    </button>

                    {/* Center Info */}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isFirst && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                            #1 หยิบก่อน
                          </span>
                        )}
                        {!isFirst && item.queue_rank !== null && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-neutral-200/80 text-neutral-700 dark:bg-white/10 dark:text-neutral-300">
                            #{item.queue_rank}
                          </span>
                        )}
                        {isExpired && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-red-500/15 text-red-700 dark:text-red-400">
                            ห้ามเบิก · หมดอายุ
                          </span>
                        )}
                        {isNear && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-500/15 text-amber-700 dark:text-amber-300">
                            ใกล้หมดอายุ
                          </span>
                        )}
                        {isZero && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] bg-neutral-200/70 text-neutral-500 dark:bg-white/10">
                            หมดแล้ว
                          </span>
                        )}
                        <span className="font-mono text-xs font-medium text-neutral-900 dark:text-white">
                          {item.lot_number === '-' ? 'ไม่ระบุ Lot' : item.lot_number}
                        </span>
                        <span className="text-[11px] text-neutral-400">·</span>
                        <span className="font-mono text-[11px] text-neutral-600 dark:text-neutral-300">
                          {item.warehouse_code} / {item.bin_code}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                        <span>
                          ผลิต: {item.mfg_date ? formatDate(item.mfg_date) : 'ไม่ระบุ'}
                        </span>
                        <span>
                          หมดอายุ:{' '}
                          {item.expiry_date ? formatDate(item.expiry_date) : 'ไม่ระบุ'}
                          {item.days_until_expiry !== null && (
                            <span className="ml-1 tabular-nums">
                              (
                              {item.days_until_expiry < 0
                                ? `เลย ${Math.abs(item.days_until_expiry)} วัน`
                                : `เหลือ ${item.days_until_expiry} วัน`}
                              )
                            </span>
                          )}
                        </span>
                        {!item.mfg_date && item.received_at && (
                          <span>รับเข้า: {formatDate(item.received_at)}</span>
                        )}
                      </div>
                    </div>

                    {/* Right Quantity & Actions */}
                    <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                      <div className="text-left sm:text-right tabular-nums whitespace-nowrap">
                        <div className="text-xs font-medium text-neutral-900 dark:text-white">
                          {formatNumber(item.quantity)}{' '}
                          <span className="text-[10px] font-normal text-neutral-500">
                            {product.unit}
                          </span>
                        </div>
                        {rowBreakdown && (
                          <div
                            className="text-[10px] text-sky-700 dark:text-sky-400"
                            title={rowTip}
                          >
                            {rowBreakdown}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {item.is_pickable && onPickLot && (
                          <button
                            type="button"
                            onClick={() => onPickLot(item)}
                            className="inline-flex items-center gap-1 rounded-lg bg-neutral-900 text-white hover:bg-neutral-800 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200 px-2.5 py-1.5 text-[11px] font-medium transition-colors"
                          >
                            <span>เบิก Lot นี้</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        )}
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenAdjust(
                                item.location_id,
                                item.lot_number,
                                item.mfg_date,
                                item.expiry_date
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2 py-1.5 text-[11px] font-medium text-amber-700 hover:bg-amber-500/20 dark:text-amber-300 transition-colors"
                            title="ปรับยอด / แก้วันผลิตและวันหมดอายุ"
                          >
                            <SlidersHorizontal className="w-3 h-3" />
                            <span>Adj</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {isPhotoOpen && (
                    <LotPhotoDrawer
                      productId={product.id}
                      productSku={product.sku}
                      lotNumber={item.lot_number}
                      images={item.images}
                      canCreate={canCreateImages}
                      canDelete={canDeleteImages}
                      onChanged={refreshLots}
                      onClose={() => setExpandedPhotoKey(null)}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
};

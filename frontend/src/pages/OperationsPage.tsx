import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Barcode,
  Calculator,
  CheckCircle2,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import type {
  Client,
  FefoSuggestionItem,
  Location,
  Product,
  StockBalance,
  StockTransaction,
  Supplier,
  TransactionType,
} from '../types';
import {
  formatDate,
  formatNumber,
  formatPackBreakdown,
  getEffectiveQtyDecimals,
  qtyStepForDecimals,
} from '../utils/format';

interface DraftLine {
  key: string;
  product_id: number | '';
  from_location_id: number | '';
  to_location_id: number | '';
  lot_number: string;
  mfg_date: string;
  expiry_date: string;
  quantity: number;
  counted_quantity: number;
  unit_cost: number;
  calc_note?: string | null;
}

const makeEmptyLine = (defaultLocId: number | '' = ''): DraftLine => ({
  key: Math.random().toString(36).slice(2),
  product_id: '',
  from_location_id: defaultLocId,
  to_location_id: defaultLocId,
  lot_number: '',
  mfg_date: '',
  expiry_date: '',
  quantity: 1,
  counted_quantity: 0,
  unit_cost: 0,
});

export type OperationMode =
  | 'receiving'
  | 'putaway'
  | 'production_issue'
  | 'outsource_issue'
  | 'dispatch'
  | 'transfer'
  | 'returns'
  | 'cycle_count';

interface ModeMeta {
  title: string;
  subtitle: string;
  refPlaceholder: string;
  notePlaceholder: string;
  submitLabel: string;
  defaultTxType: TransactionType;
}

const MODE_META: Record<OperationMode, ModeMeta> = {
  receiving: {
    title: 'รับสินค้าเข้าคลัง (Receiving)',
    subtitle: 'รับ RM / PK / FG จากคู่ค้าหรือไลน์ผลิต พร้อมระบุ Lot · วันผลิต (MFG) · วันหมดอายุ (EXP)',
    refPlaceholder: 'เช่น PO-2026-0045 หรือ ใบส่งของ / ใบผลิต',
    notePlaceholder: 'ระบุรายละเอียดการรับเข้า (ถ้ามี)...',
    submitLabel: 'ยืนยันรับสินค้าเข้าคลัง',
    defaultTxType: 'INBOUND',
  },
  putaway: {
    title: 'จัดเก็บเข้าชั้นวาง (Putaway)',
    subtitle: 'ย้ายสินค้าจากจุดรับของขึ้นชั้นวาง (Bin) จัดเก็บจริง พร้อมบันทึก Lot ครบถ้วน',
    refPlaceholder: 'เช่น GR-2026-0012 หรือ ใบรับเข้า',
    notePlaceholder: 'ระบุรายละเอียดการจัดเก็บ (ถ้ามี)...',
    submitLabel: 'ยืนยันจัดเก็บเข้าชั้นวาง',
    defaultTxType: 'TRANSFER',
  },
  production_issue: {
    title: 'เบิกผลิต (เข้าไลน์ผลิต)',
    subtitle: 'เบิก RM / PK / เนื้อครีมเข้าไลน์ผลิตภายใน ตามคิว FIFO / FEFO (บล็อก Lot หมดอายุ)',
    refPlaceholder: 'เช่น WO-2026-001 / เลขใบสั่งผลิต',
    notePlaceholder: 'ระบุชื่อไลน์ผลิต / รหัสสูตร (ถ้ามี)...',
    submitLabel: 'ยืนยันเบิกวัตถุดิบผลิต',
    defaultTxType: 'OUTBOUND',
  },
  outsource_issue: {
    title: 'เบิกจ้างผลิต (บริษัทข้างนอก)',
    subtitle: 'เบิก RM / PK ส่งโรงงานผู้รับจ้างผลิตภายนอก ตัดสต็อกพร้อมระบุชื่อผู้รับจ้าง',
    refPlaceholder: 'เช่น SUB-PO-2026-001 / ใบจ้างผลิต',
    notePlaceholder: 'ระบุหมายเหตุการส่งจ้างผลิต (ถ้ามี)...',
    submitLabel: 'ยืนยันเบิกส่งจ้างผลิต',
    defaultTxType: 'OUTBOUND',
  },
  dispatch: {
    title: 'จัดส่งสินค้าให้ลูกค้า (FG / FEFO)',
    subtitle: 'จ่ายสินค้าสำเร็จรูป (FG) ส่งลูกค้าตามคิว FIFO / FEFO พร้อมหน่วย ลัง · ชั้น Ti · เลท',
    refPlaceholder: 'เช่น DO-2026-001 / ใบส่งของ / ทะเบียนรถ',
    notePlaceholder: 'ระบุขนส่ง / ปลายทางจัดส่ง (ถ้ามี)...',
    submitLabel: 'ยืนยันจัดส่งสินค้า (FG)',
    defaultTxType: 'OUTBOUND',
  },
  transfer: {
    title: 'โอนย้ายชั้นวาง / ข้ามคลัง (Transfer)',
    subtitle: 'ย้ายสินค้าระหว่างชั้นวาง ย้ายข้ามคลัง หรือรวมเศษพาเลทเข้าช่องเดียวกัน',
    refPlaceholder: 'เช่น TRF-2026-001 / ใบโอนย้ายคลัง',
    notePlaceholder: 'ระบุเหตุผลการโอนย้าย (ถ้ามี)...',
    submitLabel: 'ยืนยันโอนย้ายสินค้า',
    defaultTxType: 'TRANSFER',
  },
  returns: {
    title: 'รับคืน / กักกันสินค้า (Return & Hold)',
    subtitle: 'รับ RM/PK เหลือคืนจากไลน์ผลิต รับของตีกลับ หรือย้ายของชำรุด/รอ QC เข้าช่องกักกัน',
    refPlaceholder: 'เช่น RET-001 / เลขที่ใบงานผลิต / ใบตีกลับ',
    notePlaceholder: 'ระบุสาเหตุรับคืนหรือกักกัน...',
    submitLabel: 'ยืนยันรับคืนเข้าคลัง',
    defaultTxType: 'INBOUND',
  },
  cycle_count: {
    title: 'นับสต็อก / ปรับยอด (Cycle Count & Adj)',
    subtitle: 'ตรวจนับสต็อกจริงเทียบระบบ (รองรับคำนวณ กล่อง · ลัง · ชั้น Ti · เลท) — เฉพาะ Admin',
    refPlaceholder: 'เช่น CC-2026-12 / รอบตรวจนับ',
    notePlaceholder: 'ระบุเหตุผลการปรับยอด (บังคับ เช่น ตรวจนับรอบเดือน ธ.ค.)',
    submitLabel: 'ยืนยันปรับปรุงยอดสต็อก',
    defaultTxType: 'ADJUSTMENT',
  },
};

const RETURN_REASON_CHIPS = [
  'เหลือคืนจากไลน์ผลิต',
  'ตีกลับจากลูกค้า',
  'บรรจุภัณฑ์ชำรุด',
  'รอผล QC / กักกัน',
];

const STAGING_BIN_REGEX = /(RCV|STG|RECV|STAGE|INBOUND|รับ)/i;

export const OperationsPage: React.FC<{ mode?: OperationMode }> = ({
  mode = 'receiving',
}) => {
  const { isAdmin, can } = useAuth();
  const canCreateTx = mode === 'cycle_count' ? isAdmin : can(mode, 'create');
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const meta = MODE_META[mode];
  const [returnsAction, setReturnsAction] = useState<'RETURN_IN' | 'HOLD_TRANSFER'>(
    'RETURN_IN'
  );

  const txType: TransactionType =
    mode === 'returns'
      ? returnsAction === 'RETURN_IN'
        ? 'INBOUND'
        : 'TRANSFER'
      : meta.defaultTxType;

  const [supplierId, setSupplierId] = useState<string>('');
  const [clientId, setClientId] = useState<string>('');
  const [showAllTypes, setShowAllTypes] = useState<boolean>(false);
  const [referenceNo, setReferenceNo] = useState('');
  const [note, setNote] = useState('');
  const [scanInput, setScanInput] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(
    null
  );
  const [lines, setLines] = useState<DraftLine[]>([makeEmptyLine()]);
  const [openCalcKey, setOpenCalcKey] = useState<string | null>(null);
  const [calcCounts, setCalcCounts] = useState({
    pallets: '',
    layers: '',
    cartons: '',
    boxes: '',
    rem: '',
  });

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

  const { data: clients = [] } = useQuery<Client[]>({
    queryKey: ['clients-active'],
    queryFn: () => apiFetch<Client[]>('/api/clients?active_only=true'),
    enabled: mode === 'dispatch',
  });

  const { data: balances = [] } = useQuery<StockBalance[]>({
    queryKey: ['stock-balances-all'],
    queryFn: () => apiFetch<StockBalance[]>('/api/stock/balances?hide_zero=true'),
  });

  // 1-click prefill from FIFO/FEFO Lot Queue (?type=OUTBOUND&product_id=...&location_id=...&lot=...)
  const prefillAppliedRef = useRef<string | null>(null);
  useEffect(() => {
    const pidParam = searchParams.get('product_id');
    const locParam = searchParams.get('location_id');
    const lotParam = searchParams.get('lot');
    if (!pidParam || !locParam) return;
    const key = `${pidParam}:${locParam}:${lotParam ?? ''}`;
    if (prefillAppliedRef.current === key) return;
    if (products.length === 0 || balances.length === 0) return;

    const pid = Number(pidParam);
    const lid = Number(locParam);
    const prod = products.find((p) => p.id === pid);
    if (!prod) return;

    const normLot = lotParam === null || lotParam === '-' ? '-' : lotParam;
    const bal = balances.find(
      (b) => b.product_id === pid && b.location_id === lid && b.lot_number === normLot
    );
    setLines([
      {
        key: Math.random().toString(36).slice(2),
        product_id: pid,
        from_location_id: lid,
        to_location_id: lid,
        lot_number: normLot === '-' ? '' : normLot,
        mfg_date: bal?.mfg_date || '',
        expiry_date: bal?.expiry_date || '',
        quantity: 1,
        counted_quantity: bal ? bal.quantity : 0,
        unit_cost: prod.cost_price,
      },
    ]);
    setFeedback({
      type: 'ok',
      msg: `เลือกสินค้า ${prod.sku}${
        normLot !== '-' ? ` · Lot ${normLot}` : ''
      } จากคิว FIFO/FEFO ให้แล้ว${
        bal ? ` (คงเหลือ ${formatNumber(bal.quantity)} ${prod.unit})` : ''
      }`,
    });
    prefillAppliedRef.current = key;
  }, [searchParams, products, balances]);

  // Reset draft state cleanly whenever user switches between dedicated menu routes
  const prevModeRef = useRef<OperationMode>(mode);
  useEffect(() => {
    if (prevModeRef.current !== mode) {
      prevModeRef.current = mode;
      setFeedback(null);
      setReferenceNo('');
      setNote('');
      setSupplierId('');
      setClientId('');
      setShowAllTypes(false);
      setScanInput('');
      setOpenCalcKey(null);
      setLines([makeEmptyLine(locations[0]?.id ?? '')]);
    }
  }, [mode, locations]);

  const putawayCandidates = (() => {
    if (mode !== 'putaway') return [];
    const positive = balances.filter((b) => b.quantity > 0);
    const staging = positive.filter((b) => {
      const loc = locations.find((l) => l.id === b.location_id);
      const hay = `${b.bin_code || ''} ${loc?.zone || ''}`;
      return STAGING_BIN_REGEX.test(hay);
    });
    return (staging.length > 0 ? staging : positive).slice(0, 8);
  })();

  const pickPutawayItem = (bal: StockBalance) => {
    const prod = products.find((p) => p.id === bal.product_id);
    const targetLoc =
      locations.find((l) => l.id !== bal.location_id)?.id || locations[0]?.id || '';
    const newLine: DraftLine = {
      key: Math.random().toString(36).slice(2),
      product_id: bal.product_id,
      from_location_id: bal.location_id,
      to_location_id: targetLoc,
      lot_number: bal.lot_number === '-' ? '' : bal.lot_number,
      mfg_date: bal.mfg_date || '',
      expiry_date: bal.expiry_date || '',
      quantity: bal.quantity,
      counted_quantity: bal.quantity,
      unit_cost: prod?.cost_price ?? 0,
    };
    setLines((prev) => {
      const cleaned = prev.filter((r) => r.product_id !== '');
      return [...cleaned, newLine];
    });
    setFeedback({
      type: 'ok',
      msg: `เลือก ${bal.sku} (${bal.warehouse_code}/${bal.bin_code}) จำนวน ${formatNumber(
        bal.quantity
      )} ${bal.unit} — กรุณาเลือกชั้นวางปลายทาง`,
    });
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
        mfg_date: '',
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
          mfg_date: '',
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
      if (mode === 'cycle_count' && !note.trim()) {
        throw new Error('กรุณาระบุเหตุผลการปรับยอดตรวจนับในช่องหมายเหตุ');
      }
      if (mode === 'outsource_issue' && !supplierId) {
        throw new Error('กรุณาเลือกบริษัทผู้รับจ้างผลิต (Outsource)');
      }

      let finalNote = note.trim();
      if (mode === 'production_issue') {
        finalNote = finalNote ? `[เบิกผลิต] ${finalNote}` : '[เบิกผลิต]';
      } else if (mode === 'outsource_issue') {
        const vendor = suppliers.find((s) => String(s.id) === supplierId);
        const tag = vendor ? `[จ้างผลิต: ${vendor.name}]` : '[จ้างผลิต]';
        finalNote = finalNote ? `${tag} ${finalNote}` : tag;
      } else if (mode === 'dispatch') {
        const client = clients.find((c) => String(c.id) === clientId);
        const tag = client ? `[จัดส่ง: ${client.name}]` : '[จัดส่ง]';
        finalNote = finalNote ? `${tag} ${finalNote}` : tag;
      } else if (mode === 'returns') {
        const tag = returnsAction === 'RETURN_IN' ? '[รับคืน]' : '[กักกัน/ชำรุด]';
        finalNote = finalNote ? `${tag} ${finalNote}` : tag;
      } else if (mode === 'putaway') {
        finalNote = finalNote ? `[จัดเก็บ] ${finalNote}` : '[จัดเก็บ]';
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
        mfg_date: l.mfg_date || null,
        expiry_date: l.expiry_date || null,
        quantity: Number(l.quantity) || 0,
        counted_quantity:
          txType === 'ADJUSTMENT' ? Number(l.counted_quantity) : undefined,
        unit_cost: Number(l.unit_cost) || 0,
        calc_note: l.calc_note || null,
      }));

      return apiFetch<StockTransaction>('/api/stock/transactions', {
        method: 'POST',
        body: JSON.stringify({
          tx_type: txType,
          supplier_id:
            (txType === 'INBOUND' || mode === 'outsource_issue') && supplierId
              ? Number(supplierId)
              : null,
          reference_no: referenceNo.trim() || null,
          note: finalNote || null,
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
      setSupplierId('');
      setClientId('');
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

  const submitButtonLabel =
    mode === 'returns'
      ? returnsAction === 'RETURN_IN'
        ? 'ยืนยันรับคืนเข้าคลัง'
        : 'ยืนยันย้ายเข้ากักกัน'
      : meta.submitLabel;

  return (
    <div className="space-y-5">
      {/* Dedicated Single-Mode Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base md:text-lg font-semibold text-neutral-900 dark:text-white">
            {meta.title}
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            {meta.subtitle}
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate('/ledger')}
          className="owui-btn-secondary text-xs"
        >
          ดูประวัติเอกสารทั้งหมด →
        </button>
      </div>

      {/* Mode-Specific Purpose Switchers */}
      {mode === 'returns' && (
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center rounded-2xl bg-neutral-100/90 dark:bg-[#212121] p-1 border border-neutral-200/80 dark:border-white/[0.08]">
            <button
              type="button"
              onClick={() => {
                setReturnsAction('RETURN_IN');
                setLines([makeEmptyLine(locations[0]?.id ?? '')]);
              }}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                returnsAction === 'RETURN_IN'
                  ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950 shadow-2xs'
                  : 'text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
              }`}
            >
              รับคืนเข้าคลัง
            </button>
            <button
              type="button"
              onClick={() => {
                setReturnsAction('HOLD_TRANSFER');
                setLines([makeEmptyLine(locations[0]?.id ?? '')]);
              }}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                returnsAction === 'HOLD_TRANSFER'
                  ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950 shadow-2xs'
                  : 'text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
              }`}
            >
              ย้ายเข้าพื้นที่กักกัน / ชำรุด
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {RETURN_REASON_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => setNote(chip)}
                className="rounded-full border border-neutral-200/80 dark:border-white/10 bg-white dark:bg-[#212121] px-2.5 py-1 text-[11px] text-neutral-600 hover:text-neutral-950 hover:border-neutral-300 dark:text-neutral-300 dark:hover:text-white transition-colors"
              >
                + {chip}
              </button>
            ))}
          </div>
        </div>
      )}

      {mode === 'putaway' && putawayCandidates.length > 0 && (
        <div className="owui-card p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-neutral-800 dark:text-neutral-100">
              คิวสินค้าพร้อมจัดเก็บขึ้นชั้นวาง
            </h3>
            <span className="text-[11px] text-neutral-400">
              คลิกเพื่อดึงเข้ารายการด้านล่างอัตโนมัติ
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {putawayCandidates.map((bal) => (
              <button
                key={bal.id}
                type="button"
                onClick={() => pickPutawayItem(bal)}
                className="text-left rounded-xl border border-neutral-200/80 dark:border-white/[0.08] bg-neutral-50/70 dark:bg-[#171717] p-2.5 hover:border-teal-500/40 hover:bg-teal-500/5 transition-colors"
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="font-mono text-[11px] font-medium text-neutral-900 dark:text-neutral-100 truncate">
                    {bal.sku}
                  </span>
                  <span className="text-[10px] font-mono tabular-nums text-teal-700 dark:text-teal-400 whitespace-nowrap">
                    {formatNumber(bal.quantity)} {bal.unit}
                  </span>
                </div>
                <div className="text-[11px] text-neutral-500 truncate mt-0.5">
                  {bal.product_name}
                </div>
                <div className="text-[10px] font-mono text-neutral-400 mt-1 truncate">
                  {bal.warehouse_code} / {bal.bin_code}
                  {bal.lot_number && bal.lot_number !== '-' ? ` · Lot ${bal.lot_number}` : ''}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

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
          {(txType === 'INBOUND' || mode === 'outsource_issue') && (
            <div>
              <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">
                {mode === 'outsource_issue'
                  ? 'บริษัทผู้รับจ้างผลิต (Outsource) *'
                  : 'รับสินค้าจากคู่ค้า (Supplier)'}
              </label>
              <select
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                className="owui-input"
              >
                <option value="">
                  {mode === 'outsource_issue'
                    ? '-- เลือกบริษัทผู้รับจ้าง --'
                    : '-- ไม่ระบุคู่ค้า --'}
                </option>
                {suppliers.map((s) => (
                  <option key={s.id} value={String(s.id)}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {mode === 'dispatch' && (
            <div>
              <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">
                ลูกค้า / แบรนด์ผู้รับสินค้า
              </label>
              <select
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                className="owui-input"
              >
                <option value="">-- ไม่ระบุลูกค้า --</option>
                {clients.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">
              {mode === 'outsource_issue'
                ? 'เลขที่ใบจ้างผลิต / PO'
                : mode === 'production_issue'
                ? 'เลขที่ใบสั่งผลิต (WO / Job)'
                : mode === 'dispatch'
                ? 'เลขที่ใบส่งของ (DO / SO)'
                : 'เลขที่เอกสารอ้างอิง (PO / ใบเบิก / Invoice)'}
            </label>
            <input
              type="text"
              value={referenceNo}
              onChange={(e) => setReferenceNo(e.target.value)}
              placeholder={meta.refPlaceholder}
              className="owui-input font-mono"
            />
          </div>

          <div
            className={
              txType === 'INBOUND' ||
              mode === 'outsource_issue' ||
              mode === 'dispatch'
                ? ''
                : 'md:col-span-2'
            }
          >
            <label className="block text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">
              หมายเหตุรายการ{mode === 'cycle_count' ? ' *' : ''}
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={meta.notePlaceholder}
              className="owui-input"
            />
          </div>
        </div>

        {/* Line Items List */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
                รายการสินค้าในเอกสาร ({lines.length} แถว)
              </h3>
              {(mode === 'production_issue' ||
                mode === 'outsource_issue' ||
                mode === 'dispatch') && (
                <label className="inline-flex items-center gap-1.5 text-[11px] text-neutral-500 dark:text-neutral-400 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showAllTypes}
                    onChange={(e) => setShowAllTypes(e.target.checked)}
                    className="rounded"
                  />
                  <span>
                    {mode === 'dispatch'
                      ? 'แสดงสินค้าที่ไม่ใช่ FG ด้วย'
                      : 'แสดงสินค้าทุกประเภท (รวม FG)'}
                  </span>
                </label>
              )}
            </div>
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
                        {products
                          .filter((p) => {
                            if (showAllTypes || Number(line.product_id) === p.id) {
                              return true;
                            }
                            if (
                              mode === 'production_issue' ||
                              mode === 'outsource_issue'
                            ) {
                              return p.item_type !== 'FG';
                            }
                            if (mode === 'dispatch') {
                              return p.item_type === 'FG';
                            }
                            return true;
                          })
                          .map((p) => (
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

                    {/* MFG Date on Inbound / Adjustment */}
                    {(txType === 'INBOUND' || txType === 'ADJUSTMENT') && (
                      <div className="md:col-span-2">
                        <label className="block text-[11px] text-neutral-500 mb-1">
                          วันผลิต (MFG)
                        </label>
                        <input
                          type="date"
                          value={line.mfg_date}
                          onChange={(e) =>
                            updateLine(line.key, { mfg_date: e.target.value })
                          }
                          className="owui-input text-xs"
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
                            step={
                              selectedProduct
                                ? qtyStepForDecimals(
                                    getEffectiveQtyDecimals(selectedProduct)
                                  )
                                : 'any'
                            }
                            value={line.counted_quantity}
                            onChange={(e) =>
                              updateLine(line.key, {
                                counted_quantity: Number(e.target.value),
                                calc_note: null,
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
                        {selectedProduct && selectedProduct.units_per_box && (
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            {(() => {
                              const pv = formatPackBreakdown(
                                line.counted_quantity,
                                selectedProduct.unit,
                                selectedProduct.units_per_box,
                                selectedProduct.box_unit_name,
                                selectedProduct.boxes_per_carton,
                                selectedProduct.carton_unit_name,
                                selectedProduct.cartons_per_pallet,
                                selectedProduct.pallet_unit_name
                              );
                              return pv ? (
                                <span className="text-[10px] text-sky-700 dark:text-sky-400 tabular-nums">
                                  ≈ {pv}
                                </span>
                              ) : null;
                            })()}
                            <button
                              type="button"
                              onClick={() => {
                                if (openCalcKey === line.key) {
                                  setOpenCalcKey(null);
                                } else {
                                  setCalcCounts({
                                    pallets: '',
                                    layers: '',
                                    cartons: '',
                                    boxes: '',
                                    rem: '',
                                  });
                                  setOpenCalcKey(line.key);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-700 dark:text-sky-300 text-[10px] hover:bg-sky-500/20"
                            >
                              <Calculator className="w-3 h-3" />
                              <span>คำนวณหน่วยบรรจุ</span>
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="md:col-span-2">
                        <label className="block text-[11px] text-neutral-500 mb-1">
                          จำนวน {selectedProduct ? `(${selectedProduct.unit})` : ''} *
                        </label>
                        <input
                          type="number"
                          min="0"
                          step={
                            selectedProduct
                              ? qtyStepForDecimals(
                                  getEffectiveQtyDecimals(selectedProduct)
                                )
                              : 'any'
                          }
                          required
                          value={line.quantity}
                          onChange={(e) =>
                            updateLine(line.key, {
                              quantity: Math.max(0, Number(e.target.value)),
                              calc_note: null,
                            })
                          }
                          className="owui-input tabular-nums font-semibold"
                        />
                        {selectedProduct && selectedProduct.units_per_box && (
                          <div className="mt-1 space-y-1">
                            {(() => {
                              const pv = formatPackBreakdown(
                                line.quantity,
                                selectedProduct.unit,
                                selectedProduct.units_per_box,
                                selectedProduct.box_unit_name,
                                selectedProduct.boxes_per_carton,
                                selectedProduct.carton_unit_name,
                                selectedProduct.cartons_per_pallet,
                                selectedProduct.pallet_unit_name
                              );
                              return pv ? (
                                <div className="text-[10px] text-sky-700 dark:text-sky-400 tabular-nums">
                                  ≈ {pv}
                                </div>
                              ) : null;
                            })()}
                            <button
                              type="button"
                              onClick={() => {
                                if (openCalcKey === line.key) {
                                  setOpenCalcKey(null);
                                } else {
                                  setCalcCounts({
                                    pallets: '',
                                    layers: '',
                                    cartons: '',
                                    boxes: '',
                                    rem: '',
                                  });
                                  setOpenCalcKey(line.key);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-700 dark:text-sky-300 text-[10px] hover:bg-sky-500/20"
                            >
                              <Calculator className="w-3 h-3" />
                              <span>คำนวณกล่อง/ลัง/เลท</span>
                            </button>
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

                  {/* Inline Multi-Tier + Ti×Hi Calculator */}
                  {openCalcKey === line.key && selectedProduct && selectedProduct.units_per_box && (() => {
                    const pBox = selectedProduct.units_per_box;
                    const pBpc = selectedProduct.boxes_per_carton || 0;
                    const pTi = selectedProduct.pallet_ti || 0;
                    const pHi = selectedProduct.pallet_hi || 0;
                    const pHasTiHi = pTi > 0 && pHi > 0;
                    const pCpp = pHasTiHi ? pTi * pHi : selectedProduct.cartons_per_pallet || 0;
                    const pCarton = pBpc > 0 ? pBox * pBpc : 0;
                    const pLayer = pCarton > 0 && pHasTiHi ? pCarton * pTi : 0;
                    const pPallet = pCarton > 0 && pCpp > 0 ? pCarton * pCpp : 0;
                    const bLbl = selectedProduct.box_unit_name || 'กล่อง';
                    const cLbl = selectedProduct.carton_unit_name || 'ลัง';
                    const pLbl = selectedProduct.pallet_unit_name || 'เลท';

                    const np = Number(calcCounts.pallets) || 0;
                    const nl = Number(calcCounts.layers) || 0;
                    const nc = Number(calcCounts.cartons) || 0;
                    const nb = Number(calcCounts.boxes) || 0;
                    const nr = Number(calcCounts.rem) || 0;
                    const total =
                      Math.round(
                        (np * pPallet + nl * pLayer + nc * pCarton + nb * pBox + nr) * 10000
                      ) / 10000;
                    const noteBits: string[] = [];
                    if (nr > 0) noteBits.push(`${formatNumber(nr)} ${selectedProduct.unit}`);
                    if (nb > 0) noteBits.push(`${formatNumber(nb)} ${bLbl} × ${formatNumber(pBox)}`);
                    if (pCarton > 0 && nc > 0) noteBits.push(`${formatNumber(nc)} ${cLbl} × ${formatNumber(pCarton)}`);
                    if (pLayer > 0 && nl > 0) noteBits.push(`${formatNumber(nl)} ชั้น × ${formatNumber(pLayer)}`);
                    if (pPallet > 0 && np > 0) noteBits.push(`${formatNumber(np)} ${pLbl} × ${formatNumber(pPallet)}`);
                    if (noteBits.length === 0) noteBits.push(`0 ${selectedProduct.unit}`);
                    const noteText = `${noteBits.join(' + ')} = ${formatNumber(total)} ${selectedProduct.unit}`;

                    return (
                      <div className="rounded-xl border border-sky-500/25 bg-sky-500/5 p-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-sky-800 dark:text-sky-300">
                            คำนวณตามหน่วยบรรจุ ({selectedProduct.sku})
                          </span>
                          <span className="font-mono text-[11px] text-sky-700 dark:text-sky-300 tabular-nums">
                            {noteText}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                          <div>
                            <label className="block text-[10px] text-neutral-500 mb-0.5">
                              เศษ ({selectedProduct.unit})
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={calcCounts.rem}
                              onChange={(e) => setCalcCounts((prev) => ({ ...prev, rem: e.target.value }))}
                              placeholder="0"
                              className="owui-input text-xs py-1.5 tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-neutral-500 mb-0.5">
                              {bLbl} (×{formatNumber(pBox)})
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={calcCounts.boxes}
                              onChange={(e) => setCalcCounts((prev) => ({ ...prev, boxes: e.target.value }))}
                              placeholder="0"
                              className="owui-input text-xs py-1.5 tabular-nums"
                            />
                          </div>
                          {pCarton > 0 && (
                            <div>
                              <label className="block text-[10px] text-neutral-500 mb-0.5">
                                {cLbl} (×{formatNumber(pCarton)})
                              </label>
                              <input
                                type="number"
                                min={0}
                                value={calcCounts.cartons}
                                onChange={(e) => setCalcCounts((prev) => ({ ...prev, cartons: e.target.value }))}
                                placeholder="0"
                                className="owui-input text-xs py-1.5 tabular-nums"
                              />
                            </div>
                          )}
                          {pLayer > 0 && (
                            <div>
                              <label className="block text-[10px] text-neutral-500 mb-0.5">
                                ชั้น Ti (×{formatNumber(pTi)} {cLbl})
                              </label>
                              <input
                                type="number"
                                min={0}
                                value={calcCounts.layers}
                                onChange={(e) => setCalcCounts((prev) => ({ ...prev, layers: e.target.value }))}
                                placeholder="0"
                                className="owui-input text-xs py-1.5 tabular-nums"
                              />
                            </div>
                          )}
                          {pPallet > 0 && (
                            <div>
                              <label className="block text-[10px] text-neutral-500 mb-0.5">
                                {pLbl} (×{formatNumber(pPallet)})
                              </label>
                              <input
                                type="number"
                                min={0}
                                value={calcCounts.pallets}
                                onChange={(e) => setCalcCounts((prev) => ({ ...prev, pallets: e.target.value }))}
                                placeholder="0"
                                className="owui-input text-xs py-1.5 tabular-nums"
                              />
                            </div>
                          )}
                        </div>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setOpenCalcKey(null)}
                            className="owui-btn-secondary text-xs py-1 px-2.5"
                          >
                            ยกเลิก
                          </button>
                          <button
                            type="button"
                            disabled={txType !== 'ADJUSTMENT' && total <= 0}
                            onClick={() => {
                              updateLine(
                                line.key,
                                txType === 'ADJUSTMENT'
                                  ? { counted_quantity: total, calc_note: noteText }
                                  : { quantity: total, calc_note: noteText }
                              );
                              setOpenCalcKey(null);
                            }}
                            className="owui-btn-primary text-xs py-1 px-3"
                          >
                            ใช้ยอด {formatNumber(total)} {selectedProduct.unit}
                          </button>
                        </div>
                      </div>
                    );
                  })()}
                  {line.calc_note && openCalcKey !== line.key && (
                    <div className="text-[11px] text-sky-700 dark:text-sky-400 font-mono">
                      วิธีนับ: {line.calc_note}
                    </div>
                  )}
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
              ? 'คุณไม่มีสิทธิ์บันทึกรายการในเมนูนี้'
              : submitMutation.isPending
                ? 'กำลังบันทึกเอกสาร...'
                : submitButtonLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

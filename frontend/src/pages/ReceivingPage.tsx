import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Ban,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Factory,
  FlaskConical,
  Loader2,
  Package,
  PackagePlus,
  Plus,
  RefreshCw,
  Search,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { Modal } from '../components/Modal';
import { SearchHistoryDropdown } from '../components/SearchHistoryDropdown';
import { useAuth } from '../context/AuthContext';
import { filterHistoryItems, useSearchHistory } from '../hooks/useSearchHistory';
import type {
  InboundJobOption,
  InboundOrderDetail,
  InboundOrderListResponse,
  InboundReceiveType,
  InboundSourceMode,
  InboundStatus,
  Product,
  Supplier,
  Warehouse,
} from '../types';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatNumber,
  formatPackBreakdown,
  formatQtyPrecisionError,
  formatUnitPrice,
  getEffectiveQtyDecimals,
  isValidQtyDecimals,
  qtyStepForDecimals,
} from '../utils/format';
import {
  clampThreeMonthRange,
  getDefaultThreeMonthRange,
  shiftThreeMonthRange,
} from '../utils/dateRanges';

interface DraftLine {
  key: string;
  product_id: number;
  sku: string;
  product_name: string;
  unit: string;
  ordered_qty: number;
  unit_price: number;
  supplier_product_code: string;
  ana_no: string;
  production_lot_no: string;
  calc_note: string | null;
}

const RECEIVE_TYPES_META: Record<
  InboundReceiveType,
  {
    shortLabel: string;
    cardTitle: string;
    cardDesc: string;
    panelTitle: string;
    panelDesc: string;
    accentCls: string;
    icon: React.FC<{ className?: string }>;
  }
> = {
  RM: {
    shortLabel: 'RM',
    cardTitle: 'รับ RM วัตถุดิบ',
    cardDesc: 'วัตถุดิบ / เนื้อครีมสำหรับผลิต',
    panelTitle: 'รับวัตถุดิบ (RM)',
    panelDesc: 'รับวัตถุดิบสำหรับผลิต แยกจากบรรจุภัณฑ์และสินค้าสำเร็จรูป',
    accentCls: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
    icon: FlaskConical,
  },
  PKG: {
    shortLabel: 'PK',
    cardTitle: 'รับ PK บรรจุภัณฑ์',
    cardDesc: 'ขวด หลอด ฝา ซอง กล่อง ฉลาก',
    panelTitle: 'รับบรรจุภัณฑ์ (PK)',
    panelDesc: 'รับขวด หลอด ฝา ซอง กล่อง และฉลาก',
    accentCls: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
    icon: Package,
  },
  SEMI: {
    shortLabel: 'SEMI',
    cardTitle: 'รับ SEMI กึ่งสำเร็จรูป',
    cardDesc: 'สินค้ากึ่งสำเร็จรูป รอแพ็คต่อ',
    panelTitle: 'รับสินค้ากึ่งสำเร็จรูป (SEMI)',
    panelDesc: 'รับสินค้ารอแพ็คต่อ การรับ SEMI ยังไม่เพิ่มยอด FG',
    accentCls: 'bg-purple-500/10 text-purple-600 dark:text-purple-400',
    icon: PackagePlus,
  },
  FG: {
    shortLabel: 'FG',
    cardTitle: 'รับ FG จากการผลิต',
    cardDesc: 'สินค้าสำเร็จรูปพร้อมจัดเก็บ',
    panelTitle: 'รับสินค้าสำเร็จรูป (FG)',
    panelDesc: 'ใบรับสินค้าจากการผลิต · อ้างอิงใบสั่งผลิต แล้วตรวจรับ FG เข้าคลัง',
    accentCls: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    icon: Factory,
  },
};

const STATUS_BADGE: Record<InboundStatus, { label: string; cls: string }> = {
  OPEN: {
    label: 'รอตรวจรับ',
    cls: 'bg-neutral-200/80 text-neutral-700 dark:bg-white/10 dark:text-neutral-300',
  },
  PARTIAL: {
    label: 'รับบางส่วน',
    cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  },
  COMPLETED: {
    label: 'รับครบแล้ว',
    cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  },
  CANCELLED: {
    label: 'ยกเลิกแล้ว',
    cls: 'bg-red-500/10 text-red-600 dark:text-red-400',
  },
};

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function matchesCategory(itemType: string, rtype: InboundReceiveType): boolean {
  const it = (itemType || '').toUpperCase();
  if (rtype === 'RM') return it === 'RM' || it === 'BULK';
  return it === rtype;
}

const round4 = (n: number) => Math.round(n * 10000) / 10000;

export const ReceivingPage: React.FC = () => {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user, can } = useAuth();
  const canCreate = can('receiving', 'create');
  const [searchParams, setSearchParams] = useSearchParams();

  const rawType = (searchParams.get('type') || 'FG').toUpperCase();
  const activeType: InboundReceiveType =
    rawType === 'RM' || rawType === 'PKG' || rawType === 'FG' ? rawType : 'FG';
  const linkedJobParam = searchParams.get('job_id') || '';
  const handledJobParamRef = useRef<string>('');

  // Stage 1 Creation Form State
  const [formMode, setFormMode] = useState<InboundSourceMode | null>(null);
  const [supplierSearch, setSupplierSearch] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [supplierDocNo, setSupplierDocNo] = useState('');
  const [documentDate, setDocumentDate] = useState(todayIso());
  const [referenceNo, setReferenceNo] = useState('');
  const [productionOrderId, setProductionOrderId] = useState('');
  const [createRequestId, setCreateRequestId] = useState(makeUuid());
  const [warehouseId, setWarehouseId] = useState('');
  const [vatPercent, setVatPercent] = useState('0');
  const [formulaCode, setFormulaCode] = useState('');
  const [formulaName, setFormulaName] = useState('');
  const [productionSender, setProductionSender] = useState('');
  const [remark, setRemark] = useState('');

  // Draft Line Entry State
  const [supplierProductCode, setSupplierProductCode] = useState('');
  const [productQuery, setProductQuery] = useState('');
  const [selectedProductId, setSelectedProductId] = useState<number | ''>('');
  const [lineQty, setLineQty] = useState('');
  const [linePrice, setLinePrice] = useState('');
  const [lineAnaNo, setLineAnaNo] = useState('');
  const [lineProdLotNo, setLineProdLotNo] = useState('');
  const [lineCalcNote, setLineCalcNote] = useState<string | null>(null);
  const [showPackCalc, setShowPackCalc] = useState(false);
  const [calcCounts, setCalcCounts] = useState({
    rem: '',
    boxes: '',
    cartons: '',
    layers: '',
    pallets: '',
  });
  const [draftLines, setDraftLines] = useState<DraftLine[]>([]);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(
    null
  );

  // List & Filters State
  const [activeTab, setActiveTab] = useState<'today' | 'open' | 'history'>('today');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [dateFrom, setDateFrom] = useState(() => getDefaultThreeMonthRange().from);
  const [dateTo, setDateTo] = useState(() => getDefaultThreeMonthRange().to);
  const [rangeNotice, setRangeNotice] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const searchBoxRef = useRef<HTMLDivElement>(null);
  const [rcvHistoryOpen, setRcvHistoryOpen] = useState(false);
  const [rcvHistoryHighlight, setRcvHistoryHighlight] = useState(-1);
  const searchHistory = useSearchHistory('receiving', user?.username);

  useEffect(() => {
    if (!rcvHistoryOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setRcvHistoryOpen(false);
        setRcvHistoryHighlight(-1);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [rcvHistoryOpen]);

  // Stage 2 Inspection Modal State
  const [inspectOrderId, setInspectOrderId] = useState<number | null>(null);
  const [rcvLineId, setRcvLineId] = useState<number | ''>('');
  const [rcvLocationId, setRcvLocationId] = useState<number | ''>('');
  const [rcvQty, setRcvQty] = useState('');
  const [rcvLot, setRcvLot] = useState('');
  const [rcvMfgDate, setRcvMfgDate] = useState('');
  const [rcvExpDate, setRcvExpDate] = useState('');
  const [rcvNote, setRcvNote] = useState('');
  const [rcvRequestId, setRcvRequestId] = useState(makeUuid());
  const [rcvFeedback, setRcvFeedback] = useState<{
    type: 'ok' | 'err';
    msg: string;
    showPutaway?: boolean;
  } | null>(null);
  const [historyOpen, setHistoryOpen] = useState(true);

  // Master Data Queries
  const { data: warehouses = [] } = useQuery<Warehouse[]>({
    queryKey: ['warehouses-active'],
    queryFn: () => apiFetch<Warehouse[]>('/api/warehouses?active_only=true'),
  });

  const { data: suppliers = [] } = useQuery<Supplier[]>({
    queryKey: ['suppliers-active'],
    queryFn: () => apiFetch<Supplier[]>('/api/suppliers?active_only=true'),
  });

  const { data: products = [] } = useQuery<Product[]>({
    queryKey: ['products-active'],
    queryFn: () => apiFetch<Product[]>('/api/products?active_only=true'),
  });

  const { data: jobOptions = [] } = useQuery<InboundJobOption[]>({
    queryKey: ['inbound-job-options'],
    queryFn: () => apiFetch<InboundJobOption[]>('/api/inbound/job-options'),
    enabled: formMode !== null,
  });

  // Default Warehouse -> WH01 (or first active)
  useEffect(() => {
    if (!warehouseId && warehouses.length > 0) {
      const wh01 = warehouses.find((w) => w.code === 'WH01') || warehouses[0];
      setWarehouseId(String(wh01.id));
    }
  }, [warehouses, warehouseId]);

  // Auto-open Stage 1 form when navigated from Production Plans (?type=...&job_id=...)
  useEffect(() => {
    if (!linkedJobParam || !canCreate) return;
    const key = `${activeType}:${linkedJobParam}`;
    if (handledJobParamRef.current === key) return;
    handledJobParamRef.current = key;
    const mode: InboundSourceMode = activeType === 'FG' ? 'PRODUCTION' : 'EXISTING_PO';
    setFormMode(mode);
    setProductionOrderId(linkedJobParam);
    setCreateRequestId(makeUuid());
    setFeedback(null);
  }, [linkedJobParam, activeType, canCreate]);

  // Orders List Query
  const listQueryUrl = useMemo(() => {
    const p = new URLSearchParams();
    p.set('receive_type', activeType);
    p.set('tab', activeTab);
    p.set('page', String(page));
    p.set('page_size', '25');
    if (appliedSearch.trim()) p.set('q', appliedSearch.trim());
    if (statusFilter !== 'ALL') p.set('status', statusFilter);
    if (activeTab === 'history') {
      if (dateFrom) p.set('date_from', dateFrom);
      if (dateTo) p.set('date_to', dateTo);
    }
    return `/api/inbound/orders?${p.toString()}`;
  }, [activeType, activeTab, page, appliedSearch, statusFilter, dateFrom, dateTo]);

  const {
    data: listResp,
    isLoading: listLoading,
    refetch: refetchList,
  } = useQuery<InboundOrderListResponse>({
    queryKey: ['inbound-orders', listQueryUrl],
    queryFn: () => apiFetch<InboundOrderListResponse>(listQueryUrl),
  });

  useEffect(() => {
    const trimmed = appliedSearch.trim();
    if (trimmed.length < 2 || listLoading || !listResp || listResp.total === 0) return;
    const timer = window.setTimeout(() => {
      searchHistory.recordSearch(trimmed, listResp.total);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [appliedSearch, listLoading, listResp?.total, searchHistory.recordSearch]);

  const filteredRcvHistory = useMemo(
    () => filterHistoryItems(searchHistory.items, searchInput),
    [searchHistory.items, searchInput]
  );

  // Stage 2 Order Detail Query
  const {
    data: detail,
    isLoading: detailLoading,
    refetch: refetchDetail,
  } = useQuery<InboundOrderDetail>({
    queryKey: ['inbound-order-detail', inspectOrderId],
    queryFn: () => apiFetch<InboundOrderDetail>(`/api/inbound/orders/${inspectOrderId}`),
    enabled: inspectOrderId !== null,
  });

  // Initialize Stage 2 Receive Form defaults when detail loads
  useEffect(() => {
    if (!detail) return;
    const openLine = detail.lines.find((l) => l.remaining_qty > 0) || detail.lines[0];
    if (openLine) {
      setRcvLineId((prev) => {
        const exists = detail.lines.find((l) => l.id === Number(prev));
        if (detail.source_mode === 'PRODUCTION' && exists) {
          return exists.id;
        }
        const stillOpen = detail.lines.find(
          (l) => l.id === Number(prev) && l.remaining_qty > 0
        );
        return stillOpen ? stillOpen.id : openLine.id;
      });
    }
    if (detail.staging_locations.length > 0) {
      setRcvLocationId((prev) => {
        const valid = detail.staging_locations.some((loc) => loc.id === Number(prev));
        return valid ? prev : detail.staging_locations[0].id;
      });
    }
  }, [detail]);

  const selectedRcvLine = useMemo(
    () => detail?.lines.find((l) => l.id === Number(rcvLineId)) || null,
    [detail, rcvLineId]
  );

  // Sync qty & production lot when selected line changes inside modal
  useEffect(() => {
    if (!selectedRcvLine || !detail) return;
    setRcvQty(
      selectedRcvLine.remaining_qty > 0 ? String(selectedRcvLine.remaining_qty) : ''
    );
    if (detail.source_mode === 'PRODUCTION' && selectedRcvLine.production_lot_no) {
      setRcvLot(selectedRcvLine.production_lot_no);
    } else {
      setRcvLot('');
    }
    setRcvRequestId(makeUuid());
  }, [selectedRcvLine?.id, selectedRcvLine?.remaining_qty, detail?.source_mode]);

  // Category-filtered products & searchable suppliers (NO manufacturer-link table!)
  const categoryProducts = useMemo(
    () => products.filter((p) => matchesCategory(p.item_type, activeType)),
    [products, activeType]
  );

  const filteredProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    if (!q) return categoryProducts.slice(0, 60);
    return categoryProducts
      .filter((p) => {
        const hay = `${p.sku} ${p.alt_codes || ''} ${p.barcode || ''} ${
          p.nickname || ''
        } ${p.thai_name || ''} ${p.name}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 60);
  }, [categoryProducts, productQuery]);

  const selectedProduct = useMemo(
    () => categoryProducts.find((p) => p.id === Number(selectedProductId)) || null,
    [categoryProducts, selectedProductId]
  );

  const filteredSuppliers = useMemo(() => {
    const q = supplierSearch.trim().toLowerCase();
    if (!q) return suppliers;
    return suppliers.filter((s) =>
      `${s.code} ${s.name}`.toLowerCase().includes(q)
    );
  }, [suppliers, supplierSearch]);

  const resetLineInputs = () => {
    setSupplierProductCode('');
    setProductQuery('');
    setSelectedProductId('');
    setLineQty('');
    setLinePrice('');
    setLineAnaNo('');
    setLineProdLotNo('');
    setLineCalcNote(null);
    setShowPackCalc(false);
    setCalcCounts({ rem: '', boxes: '', cartons: '', layers: '', pallets: '' });
  };

  const resetForm = () => {
    setSupplierSearch('');
    setSupplierId('');
    setSupplierDocNo('');
    setDocumentDate(todayIso());
    setReferenceNo('');
    setProductionOrderId('');
    setCreateRequestId(makeUuid());
    setVatPercent(formMode === 'NEW_PO' ? '7' : '0');
    setFormulaCode('');
    setFormulaName('');
    setProductionSender('');
    setRemark('');
    setDraftLines([]);
    resetLineInputs();
  };

  const switchCategory = (next: InboundReceiveType) => {
    if (next === activeType) return;
    if (draftLines.length > 0) {
      const ok = window.confirm('เปลี่ยนประเภทสินค้า? รายการที่ยังไม่บันทึกจะถูกล้าง');
      if (!ok) return;
    }
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('type', next);
    setSearchParams(nextParams, { replace: true });
    setFormMode(null);
    setDraftLines([]);
    resetLineInputs();
    setFeedback(null);
    setPage(1);
  };

  const openForm = (mode: InboundSourceMode) => {
    setFormMode(mode);
    setFeedback(null);
    setSupplierSearch('');
    setSupplierId('');
    setSupplierDocNo('');
    setDocumentDate(todayIso());
    setReferenceNo('');
    setCreateRequestId(makeUuid());
    setVatPercent(mode === 'NEW_PO' ? '0' : '0');
    setFormulaCode('');
    setFormulaName('');
    setProductionSender('');
    setRemark('');
    setDraftLines([]);
    resetLineInputs();
  };

  const handleAddDraftLine = () => {
    setFeedback(null);
    if (!selectedProduct) {
      setFeedback({ type: 'err', msg: 'กรุณาเลือกสินค้าในระบบก่อนเพิ่มรายการ' });
      return;
    }
    const qty = Number(lineQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      setFeedback({ type: 'err', msg: 'กรุณาระบุจำนวนมากกว่า 0' });
      return;
    }
    const lineDecimals = getEffectiveQtyDecimals(selectedProduct);
    if (!isValidQtyDecimals(qty, lineDecimals)) {
      setFeedback({
        type: 'err',
        msg: formatQtyPrecisionError(qty, lineDecimals, `จำนวนของ ${selectedProduct.sku}`),
      });
      return;
    }
    const price = formMode === 'PRODUCTION' ? 0 : Number(linePrice || 0);
    if (formMode === 'NEW_PO' && (!Number.isFinite(price) || price <= 0)) {
      setFeedback({
        type: 'err',
        msg: 'โหมดสร้าง PO กรุณาระบุราคาต่อหน่วยมากกว่า 0',
      });
      return;
    }

    const dupLine =
      formMode === 'PRODUCTION'
        ? draftLines.some(
            (ln) =>
              ln.product_id === selectedProduct.id &&
              ln.ana_no.trim().toUpperCase() === lineAnaNo.trim().toUpperCase() &&
              ln.production_lot_no.trim().toUpperCase() ===
                lineProdLotNo.trim().toUpperCase()
          )
        : draftLines.some((ln) => ln.product_id === selectedProduct.id);
    if (dupLine) {
      setFeedback({
        type: 'err',
        msg:
          formMode === 'PRODUCTION'
            ? `พบ ${selectedProduct.sku} และ ANA/Lot ซ้ำในใบรับเดียวกัน กรุณารวมจำนวนหรือแยก ANA/Lot`
            : `พบสินค้า ${selectedProduct.sku} ซ้ำในใบรับ PO เดียวกัน กรุณารวมจำนวนไว้บรรทัดเดียว`,
      });
      return;
    }

    setDraftLines((prev) => [
      ...prev,
      {
        key: makeUuid(),
        product_id: selectedProduct.id,
        sku: selectedProduct.sku,
        product_name: selectedProduct.nickname || selectedProduct.name,
        unit: selectedProduct.unit,
        ordered_qty: round4(qty),
        unit_price: Number.isFinite(price) && price >= 0 ? round4(price) : 0,
        supplier_product_code: supplierProductCode.trim(),
        ana_no: lineAnaNo.trim(),
        production_lot_no: lineProdLotNo.trim(),
        calc_note: lineCalcNote,
      },
    ]);
    resetLineInputs();
  };

  // Draft Totals (PO modes)
  const draftSubtotal = round4(
    draftLines.reduce((acc, ln) => acc + ln.ordered_qty * ln.unit_price, 0)
  );
  const parsedVatPct = Math.max(0, Math.min(100, Number(vatPercent || 0) || 0));
  const draftVatAmount = round4(draftSubtotal * (parsedVatPct / 100));
  const draftGrandTotal = round4(draftSubtotal + draftVatAmount);

  // Stage 1: Create Inbound Order Mutation
  const createOrderMutation = useMutation({
    mutationFn: async () => {
      if (!formMode) throw new Error('ยังไม่ได้เลือกโหมดการรับเข้า');
      if (!warehouseId) throw new Error('กรุณาเลือกคลังที่รับสินค้า');
      if (draftLines.length === 0) {
        throw new Error('กรุณาเพิ่มรายการสินค้าอย่างน้อย 1 รายการ');
      }
      if (formMode !== 'PRODUCTION' && !supplierId) {
        throw new Error('กรุณาเลือกผู้จำหน่าย / คู่ค้า (Supplier)');
      }
      if (formMode === 'EXISTING_PO' && !referenceNo.trim()) {
        throw new Error('กรุณากรอกเลขที่ PO ที่มีอยู่');
      }
      if (
        activeType === 'PKG' &&
        formMode === 'EXISTING_PO' &&
        !supplierDocNo.trim()
      ) {
        throw new Error(
          'รับบรรจุภัณฑ์ (PK) แบบมี PO กรุณากรอกเลขใบส่งสินค้า / ใบกำกับ'
        );
      }
      if (formMode === 'PRODUCTION') {
        if (!supplierDocNo.trim()) {
          throw new Error('กรุณากรอกเลขที่เอกสารใบรับจากฝ่ายผลิต');
        }
        if (!referenceNo.trim()) {
          throw new Error('กรุณากรอกเลขใบสั่งผลิต (MO)');
        }
      }

      return apiFetch<InboundOrderDetail>('/api/inbound/orders', {
        method: 'POST',
        body: JSON.stringify({
          request_id: createRequestId,
          receive_type: activeType,
          source_mode: formMode,
          warehouse_id: Number(warehouseId),
          supplier_id:
            formMode === 'PRODUCTION' ? null : Number(supplierId) || null,
          production_order_id: productionOrderId ? Number(productionOrderId) : null,
          reference_no: formMode === 'NEW_PO' ? null : referenceNo.trim() || null,
          supplier_doc_no: supplierDocNo.trim() || null,
          document_date: documentDate || todayIso(),
          vat_percent: formMode === 'PRODUCTION' ? 0 : parsedVatPct,
          formula_code: formMode === 'PRODUCTION' ? formulaCode.trim() || null : null,
          formula_name: formMode === 'PRODUCTION' ? formulaName.trim() || null : null,
          production_sender:
            formMode === 'PRODUCTION' ? productionSender.trim() || null : null,
          remark: remark.trim() || null,
          lines: draftLines.map((ln) => ({
            product_id: ln.product_id,
            ordered_qty: ln.ordered_qty,
            unit_price: ln.unit_price,
            supplier_product_code: ln.supplier_product_code || null,
            ana_no: ln.ana_no || null,
            production_lot_no: ln.production_lot_no || null,
            calc_note: ln.calc_note || null,
          })),
        }),
      });
    },
    onSuccess: (created) => {
      void qc.invalidateQueries({ queryKey: ['inbound-orders'] });
      const createdMode = formMode;
      setFormMode(null);
      resetForm();
      setFeedback({
        type: 'ok',
        msg: `สร้างใบรับ ${created.receive_no} (อ้างอิง ${created.reference_no}) เรียบร้อยแล้ว — ยังไม่เพิ่มสต็อกจนกว่าจะยืนยันตรวจรับจริง`,
      });
      if (createdMode === 'EXISTING_PO' || createdMode === 'PRODUCTION') {
        setRcvFeedback(null);
        setInspectOrderId(created.id);
      }
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'ไม่สามารถสร้างใบรับสินค้าได้',
      });
    },
  });

  // Stage 2: Confirm Actual Receive Mutation
  const confirmReceiveMutation = useMutation({
    mutationFn: async () => {
      if (!detail || !selectedRcvLine) {
        throw new Error('กรุณาเลือกรายการสินค้าที่จะตรวจรับ');
      }
      if (!rcvLocationId) {
        throw new Error('กรุณาเลือกตำแหน่งรับเข้า (Staging)');
      }
      const qty = Number(rcvQty);
      if (!Number.isFinite(qty) || qty <= 0) {
        throw new Error('กรุณาระบุจำนวนรับครั้งนี้มากกว่า 0');
      }
      const rcvDecimals = getEffectiveQtyDecimals(selectedRcvLine);
      if (!isValidQtyDecimals(qty, rcvDecimals)) {
        throw new Error(
          formatQtyPrecisionError(
            qty,
            rcvDecimals,
            `จำนวนรับของ ${selectedRcvLine.sku}`
          )
        );
      }
      const isProduction = detail.source_mode === 'PRODUCTION';
      if (!isProduction && qty > selectedRcvLine.remaining_qty + 1e-6) {
        throw new Error(
          `จำนวนรับครั้งนี้ (${formatNumber(qty)}) เกินยอดคงค้าง (${formatNumber(
            selectedRcvLine.remaining_qty
          )})`
        );
      }
      const nextTotal = round4(selectedRcvLine.received_qty + qty);
      if (
        isProduction &&
        nextTotal > selectedRcvLine.ordered_qty + 1e-6 &&
        !rcvNote.trim()
      ) {
        throw new Error('การรับสินค้า FG เกินแผนผลิต กรุณาระบุหมายเหตุ/เหตุผลก่อนยืนยัน');
      }
      if (
        selectedRcvLine.track_lot_expiry &&
        (!rcvLot.trim() || !rcvExpDate)
      ) {
        throw new Error(
          `สินค้า ${selectedRcvLine.sku} บังคับระบุเลข Lot และวันหมดอายุ (EXP)`
        );
      }

      return apiFetch<InboundOrderDetail>(`/api/inbound/orders/${detail.id}/receive`, {
        method: 'POST',
        body: JSON.stringify({
          request_id: rcvRequestId,
          line_id: selectedRcvLine.id,
          location_id: Number(rcvLocationId),
          quantity: round4(qty),
          lot_number: rcvLot.trim() || null,
          mfg_date: rcvMfgDate || null,
          expiry_date: rcvExpDate || null,
          note: rcvNote.trim() || null,
          receive_channel: 'DESKTOP',
        }),
      });
    },
    onSuccess: (updated) => {
      setRcvRequestId(makeUuid());
      setRcvNote('');
      setRcvMfgDate('');
      setRcvExpDate('');
      setRcvFeedback({
        type: 'ok',
        msg: `ยืนยันรับเข้าสต็อกเรียบร้อย! สถานะใบรับ: ${
          STATUS_BADGE[updated.status]?.label || updated.status
        }`,
        showPutaway: true,
      });
      void qc.invalidateQueries({ queryKey: ['inbound-order-detail', updated.id] });
      void qc.invalidateQueries({ queryKey: ['inbound-orders'] });
      void qc.invalidateQueries({ queryKey: ['stock-balances'] });
      void qc.invalidateQueries({ queryKey: ['stock-balances-all'] });
      void qc.invalidateQueries({ queryKey: ['products'] });
      void qc.invalidateQueries({ queryKey: ['products-active'] });
      void qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      void qc.invalidateQueries({ queryKey: ['transactions'] });
    },
    onError: (err) => {
      setRcvFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'ยืนยันรับเข้าไม่สำเร็จ',
      });
    },
  });

  // Close Order Mutation (permanent close for FG over-receive)
  const closeOrderMutation = useMutation({
    mutationFn: async (orderId: number) =>
      apiFetch<InboundOrderDetail>(`/api/inbound/orders/${orderId}/close`, {
        method: 'POST',
      }),
    onSuccess: (closed) => {
      setRcvFeedback({
        type: 'ok',
        msg: `ปิดใบรับ ${closed.receive_no} ถาวรแล้ว`,
      });
      void qc.invalidateQueries({ queryKey: ['inbound-order-detail', closed.id] });
      void qc.invalidateQueries({ queryKey: ['inbound-orders'] });
    },
    onError: (err) => {
      setRcvFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'ไม่สามารถปิดใบรับได้',
      });
    },
  });

  // Cancel Order Mutation
  const cancelOrderMutation = useMutation({
    mutationFn: async (orderId: number) =>
      apiFetch<InboundOrderDetail>(`/api/inbound/orders/${orderId}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'ยกเลิกใบรับก่อนตรวจรับเข้าสต็อก' }),
      }),
    onSuccess: (cancelled) => {
      setFeedback({
        type: 'ok',
        msg: `ยกเลิกใบรับ ${cancelled.receive_no} เรียบร้อยแล้ว`,
      });
      void qc.invalidateQueries({ queryKey: ['inbound-orders'] });
      if (inspectOrderId === cancelled.id) {
        void refetchDetail();
      }
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'ไม่สามารถยกเลิกใบรับได้',
      });
    },
  });

  const activeMeta = RECEIVE_TYPES_META[activeType];
  const tabCounts = listResp?.tab_counts || { today: 0, open: 0 };
  const rows = listResp?.data || [];
  const totalPages = Math.max(1, Math.ceil((listResp?.total || 0) / 25));

  // 4-Tier & Ti×Hi Calculator helper
  const renderPackCalc = () => {
    if (!selectedProduct || !selectedProduct.units_per_box) return null;
    const perBox = selectedProduct.units_per_box;
    const bpc = selectedProduct.boxes_per_carton || 0;
    const ti = selectedProduct.pallet_ti || 0;
    const hi = selectedProduct.pallet_hi || 0;
    const hasTiHi = ti > 0 && hi > 0;
    const cpp = hasTiHi ? ti * hi : selectedProduct.cartons_per_pallet || 0;
    const perCarton = bpc > 0 ? perBox * bpc : 0;
    const perLayer = perCarton > 0 && hasTiHi ? perCarton * ti : 0;
    const perPallet = perCarton > 0 && cpp > 0 ? perCarton * cpp : 0;

    const nRem = Number(calcCounts.rem || 0) || 0;
    const nBox = Number(calcCounts.boxes || 0) || 0;
    const nCtn = Number(calcCounts.cartons || 0) || 0;
    const nLyr = Number(calcCounts.layers || 0) || 0;
    const nPlt = Number(calcCounts.pallets || 0) || 0;
    const total = round4(
      nRem +
        nBox * perBox +
        (perCarton > 0 ? nCtn * perCarton : 0) +
        (perLayer > 0 ? nLyr * perLayer : 0) +
        (perPallet > 0 ? nPlt * perPallet : 0)
    );

    const parts: string[] = [];
    if (nRem > 0) parts.push(`${formatNumber(nRem)} ${selectedProduct.unit}`);
    if (nBox > 0) parts.push(`${formatNumber(nBox)} ${selectedProduct.box_unit_name || 'กล่อง'}`);
    if (perCarton > 0 && nCtn > 0)
      parts.push(`${formatNumber(nCtn)} ${selectedProduct.carton_unit_name || 'ลัง'}`);
    if (perLayer > 0 && nLyr > 0) parts.push(`${formatNumber(nLyr)} ชั้น`);
    if (perPallet > 0 && nPlt > 0)
      parts.push(`${formatNumber(nPlt)} ${selectedProduct.pallet_unit_name || 'เลท'}`);

    return (
      <div className="rounded-xl border border-sky-500/25 bg-sky-500/5 p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-sky-800 dark:text-sky-300">
          <span className="font-medium">
            คำนวณหน่วยบรรจุ (เล็ก → ใหญ่): {formatNumber(perBox)}/{selectedProduct.box_unit_name || 'กล่อง'}
            {bpc > 0 ? ` · ${formatNumber(bpc)} ${selectedProduct.box_unit_name || 'กล่อง'}/${selectedProduct.carton_unit_name || 'ลัง'}` : ''}
            {cpp > 0 ? ` · ${formatNumber(cpp)} ${selectedProduct.carton_unit_name || 'ลัง'}/${selectedProduct.pallet_unit_name || 'เลท'}` : ''}
          </span>
          <span className="font-mono font-semibold tabular-nums">
            รวม {formatNumber(total)} {selectedProduct.unit}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <div>
            <label className="block text-[10px] text-neutral-500 mb-0.5">
              เศษ ({selectedProduct.unit})
            </label>
            <input
              type="number"
              min="0"
              value={calcCounts.rem}
              onChange={(e) => setCalcCounts((c) => ({ ...c, rem: e.target.value }))}
              className="owui-input py-1.5 text-xs tabular-nums"
              placeholder="0"
            />
          </div>
          <div>
            <label className="block text-[10px] text-neutral-500 mb-0.5">
              {selectedProduct.box_unit_name || 'กล่อง'}
            </label>
            <input
              type="number"
              min="0"
              value={calcCounts.boxes}
              onChange={(e) => setCalcCounts((c) => ({ ...c, boxes: e.target.value }))}
              className="owui-input py-1.5 text-xs tabular-nums"
              placeholder="0"
            />
          </div>
          {perCarton > 0 && (
            <div>
              <label className="block text-[10px] text-neutral-500 mb-0.5">
                {selectedProduct.carton_unit_name || 'ลัง'}
              </label>
              <input
                type="number"
                min="0"
                value={calcCounts.cartons}
                onChange={(e) =>
                  setCalcCounts((c) => ({ ...c, cartons: e.target.value }))
                }
                className="owui-input py-1.5 text-xs tabular-nums"
                placeholder="0"
              />
            </div>
          )}
          {perLayer > 0 && (
            <div>
              <label className="block text-[10px] text-neutral-500 mb-0.5">
                ชั้น (Ti×{ti})
              </label>
              <input
                type="number"
                min="0"
                value={calcCounts.layers}
                onChange={(e) =>
                  setCalcCounts((c) => ({ ...c, layers: e.target.value }))
                }
                className="owui-input py-1.5 text-xs tabular-nums"
                placeholder="0"
              />
            </div>
          )}
          {perPallet > 0 && (
            <div>
              <label className="block text-[10px] text-neutral-500 mb-0.5">
                {selectedProduct.pallet_unit_name || 'เลท'}
              </label>
              <input
                type="number"
                min="0"
                value={calcCounts.pallets}
                onChange={(e) =>
                  setCalcCounts((c) => ({ ...c, pallets: e.target.value }))
                }
                className="owui-input py-1.5 text-xs tabular-nums"
                placeholder="0"
              />
            </div>
          )}
        </div>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setShowPackCalc(false)}
            className="owui-btn-secondary text-[11px] py-1 px-2.5"
          >
            ปิด
          </button>
          <button
            type="button"
            disabled={total <= 0}
            onClick={() => {
              setLineQty(String(total));
              setLineCalcNote(parts.join(' + '));
              setShowPackCalc(false);
            }}
            className="owui-btn-primary text-[11px] py-1 px-3"
          >
            ใช้ยอด {formatNumber(total)} {selectedProduct.unit}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base md:text-lg font-semibold text-neutral-900 dark:text-white">
            รับสินค้าเข้าคลัง
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            เลือกประเภทสินค้า → สร้างใบรับ → ตรวจรับจริงเข้าจุดพัก → จัดเก็บขึ้นชั้นวาง
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/pda/receiving')}
            className="owui-btn-secondary text-xs"
            title="เปิดหน้าจอสำหรับเครื่องสแกน EOB (PDA)"
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>โหมด EOB (PDA)</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/putaway')}
            className="owui-btn-secondary text-xs"
          >
            <span>ไปหน้าจัดเก็บ</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void refetchList()}
            className="owui-btn-secondary text-xs"
            title="รีเฟรชรายการใบรับ"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Category Selector Groups (2 Groups · 3 Cards) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-neutral-400 px-0.5">
            รับจากการผลิต
          </div>
          {(() => {
            const m = RECEIVE_TYPES_META.FG;
            const Icon = m.icon;
            const isSelected = activeType === 'FG';
            return (
              <button
                type="button"
                onClick={() => switchCategory('FG')}
                className={`w-full owui-card p-3.5 text-left transition-all ${
                  isSelected
                    ? 'wh-cat-active ring-2 ring-emerald-500/30 border-emerald-500/50 bg-emerald-500/5 dark:bg-emerald-500/10'
                    : 'hover:border-neutral-300 dark:hover:border-white/20'
                }`}
              >
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${m.accentCls}`}
                >
                  <Icon className="w-4 h-4" />
                </div>
                <div className="mt-2.5 text-[13px] font-semibold text-neutral-900 dark:text-white">
                  {m.cardTitle}
                </div>
                <div className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                  {m.cardDesc}
                </div>
              </button>
            );
          })()}
        </div>

        <div className="lg:col-span-2 space-y-1.5">
          <div className="text-[11px] font-medium text-neutral-400 px-0.5">
            รับสินค้าตาม PO
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {(['RM', 'PKG'] as InboundReceiveType[]).map((type) => {
              const m = RECEIVE_TYPES_META[type];
              const Icon = m.icon;
              const isSelected = activeType === type;
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => switchCategory(type)}
                  className={`owui-card p-3.5 text-left transition-all ${
                    isSelected
                      ? 'wh-cat-active ring-2 ring-neutral-900/15 border-neutral-900/40 dark:ring-white/25 dark:border-white/40 bg-neutral-50/70 dark:bg-[#262626]'
                      : 'hover:border-neutral-300 dark:hover:border-white/20'
                  }`}
                >
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${m.accentCls}`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="mt-2.5 text-[13px] font-semibold text-neutral-900 dark:text-white">
                    {m.cardTitle}
                  </div>
                  <div className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                    {m.cardDesc}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Action Bar & Workflow Strip */}
      <div className="owui-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-sm font-semibold text-neutral-900 dark:text-white">
            {activeMeta.panelTitle}
          </div>
          <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
            {activeType === 'FG'
              ? 'ใบส่งจากฝ่ายผลิต → ระบุ MO / สูตร / ANA / LOT → ตรวจรับจริง → จัดเก็บ'
              : 'มี PO หรือสร้าง PO → ระบุสินค้าและจำนวน → ตรวจรับจริง → จัดเก็บ'}
          </div>
        </div>
        {canCreate && (
          <div className="flex flex-wrap items-center gap-2">
            {activeType === 'FG' ? (
              <button
                type="button"
                onClick={() => openForm('PRODUCTION')}
                className="owui-btn-primary text-xs"
              >
                <Factory className="w-4 h-4" />
                <span>ใบรับสินค้าจากการผลิต</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => openForm('EXISTING_PO')}
                  className="owui-btn-primary text-xs"
                >
                  <Plus className="w-4 h-4" />
                  <span>มี PO</span>
                </button>
                <button
                  type="button"
                  onClick={() => openForm('NEW_PO')}
                  className="owui-btn-secondary text-xs"
                >
                  <Plus className="w-4 h-4" />
                  <span>สร้าง PO</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-center justify-between gap-2.5 rounded-2xl px-4 py-3 text-xs border ${
            feedback.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
              : 'bg-red-500/10 border-red-500/25 text-red-600 dark:text-red-400'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.msg}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="opacity-70 hover:opacity-100"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Stage 1 Creation Form (3-Step Card) */}
      {formMode && (
        <div className="owui-card p-5 space-y-5 border-neutral-900/20 dark:border-white/20">
          <div className="flex items-start justify-between gap-3 pb-3 border-b border-neutral-200/80 dark:border-white/[0.07]">
            <div>
              <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
                {formMode === 'EXISTING_PO'
                  ? `รับสินค้าโดยอ้างอิง PO · ${activeMeta.shortLabel}`
                  : formMode === 'NEW_PO'
                  ? `สร้าง PO และใบรับสินค้า · ${activeMeta.shortLabel}`
                  : 'ใบรับสินค้าจากการผลิต · รับสินค้าสำเร็จรูป (FG)'}
              </h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                สร้างใบรับยังไม่เพิ่มสต็อก · สต็อกจะเพิ่มเมื่อยืนยันตรวจรับจริงในขั้นตอนที่ 2
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setFormMode(null);
                resetForm();
              }}
              className="owui-btn-secondary text-xs py-1 px-2.5"
            >
              <X className="w-3.5 h-3.5" />
              <span>ปิดฟอร์ม</span>
            </button>
          </div>

          {/* Step 1: Document Header */}
          <div className="space-y-3">
            <div className="text-xs font-semibold text-neutral-700 dark:text-neutral-200">
              1. {formMode === 'PRODUCTION' ? 'ข้อมูลใบส่งจากฝ่ายผลิต' : 'ข้อมูลเอกสารผู้ส่ง'}
            </div>

            {formMode === 'PRODUCTION' ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-neutral-500 mb-1">
                    เลขที่เอกสารใบรับจากฝ่ายผลิต *
                  </label>
                  <input
                    type="text"
                    value={supplierDocNo}
                    onChange={(e) => setSupplierDocNo(e.target.value)}
                    placeholder="เช่น 69/71625"
                    className="owui-input font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-neutral-500 mb-1">
                    เลขใบสั่งผลิต (MO) *
                  </label>
                  <input
                    type="text"
                    value={referenceNo}
                    onChange={(e) => setReferenceNo(e.target.value)}
                    placeholder="เช่น MO-2026-0001"
                    className="owui-input font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-neutral-500 mb-1">
                    วันที่เอกสาร *
                  </label>
                  <input
                    type="date"
                    value={documentDate}
                    onChange={(e) => setDocumentDate(e.target.value)}
                    className="owui-input"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-neutral-500 mb-1">
                    รหัสสูตรการผลิต
                  </label>
                  <input
                    type="text"
                    value={formulaCode}
                    onChange={(e) => setFormulaCode(e.target.value)}
                    placeholder="รหัสสูตรจากใบผลิต"
                    className="owui-input font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-neutral-500 mb-1">
                    ชื่อสูตรการผลิต
                  </label>
                  <input
                    type="text"
                    value={formulaName}
                    onChange={(e) => setFormulaName(e.target.value)}
                    placeholder="ชื่อสูตรจากใบผลิต"
                    className="owui-input"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-neutral-500 mb-1">
                    ผู้ส่งจากฝ่ายผลิต
                  </label>
                  <input
                    type="text"
                    value={productionSender}
                    onChange={(e) => setProductionSender(e.target.value)}
                    placeholder="ชื่อผู้ส่งตามเอกสาร"
                    className="owui-input"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-neutral-500 mb-1">
                    คลังที่รับสินค้า *
                  </label>
                  <select
                    value={warehouseId}
                    onChange={(e) => setWarehouseId(e.target.value)}
                    className="owui-input"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={String(w.id)}>
                        {w.code} · {w.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-3">
                  <label className="block text-[11px] text-neutral-500 mb-1">
                    ผูกใบงานผลิต / Job ลูกค้า (ไม่บังคับ)
                  </label>
                  <select
                    value={productionOrderId}
                    onChange={(e) => setProductionOrderId(e.target.value)}
                    className="owui-input"
                  >
                    <option value="">-- ไม่ผูกใบงาน (สต็อกกลาง) --</option>
                    {jobOptions.map((j) => (
                      <option key={j.id} value={String(j.id)}>
                        {j.order_no} · {j.client_name} · {j.product_sku} ({formatNumber(j.target_qty)})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-neutral-500 mb-1">
                      ค้นหาผู้จำหน่าย / คู่ค้า
                    </label>
                    <input
                      type="text"
                      value={supplierSearch}
                      onChange={(e) => setSupplierSearch(e.target.value)}
                      placeholder="พิมพ์ชื่อหรือรหัสคู่ค้า..."
                      className="owui-input"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-neutral-500 mb-1">
                      ผู้จำหน่าย / ผู้ส่ง *
                    </label>
                    <select
                      value={supplierId}
                      onChange={(e) => setSupplierId(e.target.value)}
                      className="owui-input"
                    >
                      <option value="">-- เลือกผู้จำหน่าย --</option>
                      {filteredSuppliers.map((s) => (
                        <option key={s.id} value={String(s.id)}>
                          {s.code} · {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] text-neutral-500 mb-1">
                    วันที่เอกสาร *
                  </label>
                  <input
                    type="date"
                    value={documentDate}
                    onChange={(e) => setDocumentDate(e.target.value)}
                    className="owui-input"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-neutral-500 mb-1">
                    {formMode === 'NEW_PO'
                      ? 'เลข PO ใหม่ (ระบบสร้างให้)'
                      : 'เลข PO ที่มีอยู่ *'}
                  </label>
                  <input
                    type="text"
                    readOnly={formMode === 'NEW_PO'}
                    value={
                      formMode === 'NEW_PO'
                        ? 'สร้างอัตโนมัติเมื่อบันทึก'
                        : referenceNo
                    }
                    onChange={(e) => setReferenceNo(e.target.value)}
                    placeholder="กรอกเลข PO จากเอกสาร"
                    className={`owui-input font-mono ${
                      formMode === 'NEW_PO'
                        ? 'bg-neutral-100 dark:bg-white/[0.05] text-neutral-500'
                        : ''
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-neutral-500 mb-1">
                    เลขใบส่งสินค้า / ใบกำกับ
                    {activeType === 'PKG' && formMode === 'EXISTING_PO' ? ' *' : ''}
                  </label>
                  <input
                    type="text"
                    value={supplierDocNo}
                    onChange={(e) => setSupplierDocNo(e.target.value)}
                    placeholder="เช่น 69/71625"
                    className="owui-input font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-neutral-500 mb-1">
                    คลังที่รับสินค้า *
                  </label>
                  <select
                    value={warehouseId}
                    onChange={(e) => setWarehouseId(e.target.value)}
                    className="owui-input"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={String(w.id)}>
                        {w.code} · {w.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-3">
                  <label className="block text-[11px] text-neutral-500 mb-1">
                    ผูกใบงานผลิต / Job ลูกค้า (ไม่บังคับ)
                  </label>
                  <select
                    value={productionOrderId}
                    onChange={(e) => setProductionOrderId(e.target.value)}
                    className="owui-input"
                  >
                    <option value="">-- ไม่ผูกใบงาน (สต็อกกลาง) --</option>
                    {jobOptions.map((j) => (
                      <option key={j.id} value={String(j.id)}>
                        {j.order_no} · {j.client_name} · {j.product_sku} ({formatNumber(j.target_qty)})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Step 2: Add Line Items */}
          <div className="space-y-3 pt-4 border-t border-neutral-200/80 dark:border-white/[0.07]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                2.{' '}
                {formMode === 'PRODUCTION'
                  ? 'รายการ FG ที่ผลิตเสร็จ'
                  : 'จับคู่สินค้าและจำนวนตามเอกสาร'}
              </div>
              <span className="text-[11px] text-neutral-400 tabular-nums">
                {formatNumber(categoryProducts.length)} สินค้าในหมวด{' '}
                {activeMeta.shortLabel}
              </span>
            </div>

            <div className="rounded-xl bg-neutral-50/80 dark:bg-[#171717] border border-neutral-200/80 dark:border-white/[0.07] p-4 space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                {formMode !== 'PRODUCTION' && (
                  <div className="md:col-span-2">
                    <label className="block text-[11px] text-neutral-500 mb-1">
                      รหัสสินค้าผู้ขาย
                    </label>
                    <input
                      type="text"
                      value={supplierProductCode}
                      onChange={(e) => setSupplierProductCode(e.target.value)}
                      placeholder="เช่น RMK-04"
                      className="owui-input font-mono text-xs"
                    />
                  </div>
                )}

                <div className={formMode === 'PRODUCTION' ? 'md:col-span-5' : 'md:col-span-4'}>
                  <label className="block text-[11px] text-neutral-500 mb-1">
                    ค้นหาสินค้า / บาร์โค้ด
                  </label>
                  <input
                    type="text"
                    value={productQuery}
                    onChange={(e) => setProductQuery(e.target.value)}
                    placeholder="พิมพ์ SKU / ชื่อย่อ / บาร์โค้ด..."
                    className="owui-input text-xs"
                  />
                </div>

                <div className={formMode === 'PRODUCTION' ? 'md:col-span-7' : 'md:col-span-6'}>
                  <label className="block text-[11px] text-neutral-500 mb-1">
                    เลือกสินค้าในระบบ ({activeMeta.shortLabel}) *
                  </label>
                  <select
                    value={selectedProductId}
                    onChange={(e) => {
                      const val = e.target.value ? Number(e.target.value) : '';
                      setSelectedProductId(val);
                      setLineCalcNote(null);
                      const found = categoryProducts.find((p) => p.id === val);
                      if (found && formMode !== 'PRODUCTION' && !linePrice) {
                        setLinePrice(found.cost_price > 0 ? String(found.cost_price) : '');
                      }
                    }}
                    className="owui-input text-xs"
                  >
                    <option value="">
                      -- เลือกสินค้า ({formatNumber(filteredProducts.length)} รายการ) --
                    </option>
                    {filteredProducts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.sku} — {p.nickname ? `[${p.nickname}] ` : ''}
                        {p.name} ({p.unit})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-3">
                  <label className="block text-[11px] text-neutral-500 mb-1">
                    {formMode === 'PRODUCTION'
                      ? 'จำนวนที่ผลิตได้ *'
                      : formMode === 'NEW_PO'
                      ? 'จำนวนสั่งซื้อ *'
                      : 'จำนวนตามใบส่ง *'}
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="number"
                      min="0"
                      step={qtyStepForDecimals(
                        selectedProduct ? getEffectiveQtyDecimals(selectedProduct) : 4
                      )}
                      value={lineQty}
                      onChange={(e) => {
                        setLineQty(e.target.value);
                        setLineCalcNote(null);
                      }}
                      placeholder="0"
                      className="owui-input tabular-nums text-xs"
                    />
                    {selectedProduct?.units_per_box && (
                      <button
                        type="button"
                        onClick={() => setShowPackCalc((s) => !s)}
                        title="คำนวณหน่วยบรรจุ (เศษ / กล่อง / ลัง / เลท)"
                        className="owui-btn-secondary px-2.5 shrink-0"
                      >
                        <Calculator className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  {selectedProduct && (() => {
                    const dec = getEffectiveQtyDecimals(selectedProduct);
                    return (
                      <div className="text-[10px] text-neutral-500 mt-0.5 tabular-nums">
                        {dec === 0
                          ? 'จำนวนเต็ม (0 ตำแหน่ง)'
                          : `ทศนิยมสูงสุด ${dec} ตำแหน่ง`}
                      </div>
                    );
                  })()}
                  {lineCalcNote && (
                    <div className="text-[10px] font-mono text-sky-600 dark:text-sky-400 mt-0.5 truncate">
                      {lineCalcNote}
                    </div>
                  )}
                </div>

                {formMode === 'PRODUCTION' ? (
                  <>
                    <div className="md:col-span-3">
                      <label className="block text-[11px] text-neutral-500 mb-1">
                        ANA No.
                      </label>
                      <input
                        type="text"
                        value={lineAnaNo}
                        onChange={(e) => setLineAnaNo(e.target.value)}
                        placeholder="เช่น F2611008"
                        className="owui-input font-mono text-xs"
                      />
                    </div>
                    <div className="md:col-span-3">
                      <label className="block text-[11px] text-neutral-500 mb-1">
                        LOT No. (จากฝ่ายผลิต)
                      </label>
                      <input
                        type="text"
                        value={lineProdLotNo}
                        onChange={(e) => setLineProdLotNo(e.target.value)}
                        placeholder="ล็อตจากฝ่ายผลิต"
                        className="owui-input font-mono text-xs"
                      />
                    </div>
                  </>
                ) : (
                  <div className="md:col-span-3">
                    <label className="block text-[11px] text-neutral-500 mb-1">
                      ราคา/หน่วย (บาท){formMode === 'NEW_PO' ? ' *' : ' (ไม่บังคับ)'}
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={linePrice}
                      onChange={(e) => setLinePrice(e.target.value)}
                      placeholder="เช่น 15.00"
                      className="owui-input tabular-nums text-xs"
                    />
                  </div>
                )}

                <div className="md:col-span-3 flex items-end">
                  <button
                    type="button"
                    onClick={handleAddDraftLine}
                    className="owui-btn-secondary w-full justify-center text-xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>เพิ่มเข้ารายการรับ</span>
                  </button>
                </div>
              </div>

              {showPackCalc && renderPackCalc()}
            </div>
          </div>

          {/* Step 3: Draft Lines Preview & Submit */}
          <div className="space-y-3 pt-4 border-t border-neutral-200/80 dark:border-white/[0.07]">
            <div className="text-xs font-semibold text-neutral-700 dark:text-neutral-200">
              3. ตรวจรายการก่อนสร้างใบรับ ({draftLines.length} รายการ)
            </div>

            {draftLines.length === 0 ? (
              <div className="rounded-xl border border-dashed border-neutral-300 dark:border-white/15 py-6 text-center text-xs text-neutral-400">
                ยังไม่มีรายการสินค้า — เลือกสินค้าด้านบนแล้วกด &ldquo;+ เพิ่มเข้ารายการรับ&rdquo;
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-neutral-200/80 dark:border-white/[0.07]">
                <table className="w-full">
                  <thead>
                    <tr>
                      <th className="owui-table-th">สินค้า</th>
                      <th className="owui-table-th text-right">จำนวน</th>
                      {formMode === 'PRODUCTION' ? (
                        <>
                          <th className="owui-table-th">ANA No.</th>
                          <th className="owui-table-th">LOT No.</th>
                        </>
                      ) : (
                        <>
                          <th className="owui-table-th text-right">ราคา/หน่วย</th>
                          <th className="owui-table-th text-right">มูลค่า</th>
                        </>
                      )}
                      <th className="owui-table-th text-center w-12">ลบ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {draftLines.map((ln) => (
                      <tr key={ln.key}>
                        <td className="owui-table-td text-xs">
                          <div className="font-mono text-[11px] text-neutral-500">
                            {ln.supplier_product_code ? `${ln.supplier_product_code} → ` : ''}
                            {ln.sku}
                          </div>
                          <div className="font-medium text-neutral-900 dark:text-neutral-100">
                            {ln.product_name}
                          </div>
                          {ln.calc_note && (
                            <div className="text-[10px] font-mono text-sky-600 dark:text-sky-400">
                              {ln.calc_note}
                            </div>
                          )}
                        </td>
                        <td className="owui-table-td text-right text-xs tabular-nums whitespace-nowrap">
                          {formatNumber(ln.ordered_qty)} {ln.unit}
                        </td>
                        {formMode === 'PRODUCTION' ? (
                          <>
                            <td className="owui-table-td font-mono text-xs">
                              {ln.ana_no || '-'}
                            </td>
                            <td className="owui-table-td font-mono text-xs">
                              {ln.production_lot_no || '-'}
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="owui-table-td text-right text-xs tabular-nums">
                              {formatUnitPrice(ln.unit_price)}
                            </td>
                            <td className="owui-table-td text-right text-xs tabular-nums font-medium">
                              {formatCurrency(ln.ordered_qty * ln.unit_price)}
                            </td>
                          </>
                        )}
                        <td className="owui-table-td text-center">
                          <button
                            type="button"
                            onClick={() =>
                              setDraftLines((prev) => prev.filter((x) => x.key !== ln.key))
                            }
                            className="p-1 text-neutral-400 hover:text-red-500"
                            title="ลบรายการ"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pt-2">
              {formMode === 'PRODUCTION' ? (
                <div className="flex-1 max-w-md">
                  <label className="block text-[11px] text-neutral-500 mb-1">
                    หมายเหตุจากฝ่ายผลิต
                  </label>
                  <input
                    type="text"
                    value={remark}
                    onChange={(e) => setRemark(e.target.value)}
                    placeholder="รายละเอียดเพิ่มเติมตามใบส่งสินค้า..."
                    className="owui-input text-xs"
                  />
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-4">
                  <div className="w-24">
                    <label className="block text-[11px] text-neutral-500 mb-1">
                      VAT %
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="any"
                      value={vatPercent}
                      onChange={(e) => setVatPercent(e.target.value)}
                      className="owui-input tabular-nums text-xs"
                    />
                  </div>
                  <div className="text-xs tabular-nums space-y-0.5">
                    <div className="text-neutral-500">
                      ก่อน VAT {formatCurrency(draftSubtotal)} · VAT{' '}
                      {formatCurrency(draftVatAmount)}
                    </div>
                    <div className="font-semibold text-neutral-900 dark:text-white">
                      รวมตามรายการ {formatCurrency(draftGrandTotal)}
                    </div>
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setFormMode(null);
                    resetForm();
                  }}
                  className="owui-btn-secondary text-xs"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  disabled={createOrderMutation.isPending || draftLines.length === 0}
                  onClick={() => createOrderMutation.mutate()}
                  className="owui-btn-primary text-xs px-5"
                >
                  {createOrderMutation.isPending && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  <span>
                    {formMode === 'EXISTING_PO'
                      ? 'บันทึกใบรับและไปตรวจรับ'
                      : formMode === 'NEW_PO'
                      ? 'บันทึก PO และใบรับ'
                      : 'บันทึกใบรับจากการผลิต'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Receipt Queue Table Card */}
      <div className="owui-card overflow-hidden">
        <div className="p-4 border-b border-neutral-200/80 dark:border-white/[0.07] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-xl bg-neutral-100 dark:bg-[#171717] p-0.5 border border-neutral-200/70 dark:border-white/[0.07]">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('today');
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  activeTab === 'today'
                    ? 'wh-tab-active bg-white text-neutral-950 shadow-2xs dark:bg-[#333] dark:text-white'
                    : 'text-neutral-600 dark:text-neutral-400'
                }`}
              >
                วันนี้ ({formatNumber(tabCounts.today)})
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('open');
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  activeTab === 'open'
                    ? 'wh-tab-active bg-white text-neutral-950 shadow-2xs dark:bg-[#333] dark:text-white'
                    : 'text-neutral-600 dark:text-neutral-400'
                }`}
              >
                งานค้าง ({formatNumber(tabCounts.open)})
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('history');
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  activeTab === 'history'
                    ? 'wh-tab-active bg-white text-neutral-950 shadow-2xs dark:bg-[#333] dark:text-white'
                    : 'text-neutral-600 dark:text-neutral-400'
                }`}
              >
                ย้อนหลัง
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setAppliedSearch(searchInput);
                setPage(1);
              }}
              className="flex flex-wrap items-center gap-2"
            >
              {activeTab === 'history' && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const next = shiftThreeMonthRange(dateFrom, dateTo, -1, todayIso());
                      setDateFrom(next.from);
                      setDateTo(next.to);
                      setRangeNotice(null);
                      setPage(1);
                    }}
                    className="owui-btn-secondary py-1.5 px-2 text-[11px] whitespace-nowrap"
                    title="ย้อนไปช่วง 3 เดือนก่อนหน้า"
                  >
                    ◀ 3 เดือนก่อน
                  </button>
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) return;
                      const res = clampThreeMonthRange(val, dateTo, 'from');
                      setDateFrom(res.from);
                      setDateTo(res.to);
                      setRangeNotice(
                        res.clamped ? 'จำกัดช่วงค้นหาครั้งละไม่เกิน 3 เดือน' : null
                      );
                      setPage(1);
                    }}
                    className="owui-input py-1.5 text-xs w-36"
                  />
                  <span className="text-xs text-neutral-400">–</span>
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) return;
                      const res = clampThreeMonthRange(dateFrom, val, 'to');
                      setDateFrom(res.from);
                      setDateTo(res.to);
                      setRangeNotice(
                        res.clamped ? 'จำกัดช่วงค้นหาครั้งละไม่เกิน 3 เดือน' : null
                      );
                      setPage(1);
                    }}
                    className="owui-input py-1.5 text-xs w-36"
                  />
                  <button
                    type="button"
                    disabled={dateTo >= todayIso()}
                    onClick={() => {
                      const next = shiftThreeMonthRange(dateFrom, dateTo, 1, todayIso());
                      setDateFrom(next.from);
                      setDateTo(next.to);
                      setRangeNotice(null);
                      setPage(1);
                    }}
                    className="owui-btn-secondary py-1.5 px-2 text-[11px] whitespace-nowrap disabled:opacity-40"
                    title="เลื่อนไปช่วง 3 เดือนถัดไป"
                  >
                    3 เดือนถัดไป ▶
                  </button>
                </div>
              )}
              <div ref={searchBoxRef} className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" />
                <input
                  type="text"
                  value={searchInput}
                  onFocus={() => setRcvHistoryOpen(true)}
                  onChange={(e) => {
                    setSearchInput(e.target.value);
                    setRcvHistoryOpen(true);
                    setRcvHistoryHighlight(-1);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown' && filteredRcvHistory.length > 0) {
                      e.preventDefault();
                      setRcvHistoryOpen(true);
                      setRcvHistoryHighlight(
                        (idx) => (idx + 1) % filteredRcvHistory.length
                      );
                    } else if (e.key === 'ArrowUp' && filteredRcvHistory.length > 0) {
                      e.preventDefault();
                      setRcvHistoryOpen(true);
                      setRcvHistoryHighlight((idx) =>
                        idx <= 0 ? filteredRcvHistory.length - 1 : idx - 1
                      );
                    } else if (e.key === 'Escape') {
                      setRcvHistoryOpen(false);
                      setRcvHistoryHighlight(-1);
                    } else if (
                      e.key === 'Enter' &&
                      rcvHistoryOpen &&
                      rcvHistoryHighlight >= 0 &&
                      filteredRcvHistory[rcvHistoryHighlight]
                    ) {
                      e.preventDefault();
                      const chosen = filteredRcvHistory[rcvHistoryHighlight].query;
                      setSearchInput(chosen);
                      setAppliedSearch(chosen);
                      setPage(1);
                      searchHistory.recordSearch(chosen);
                      setRcvHistoryOpen(false);
                      setRcvHistoryHighlight(-1);
                    }
                  }}
                  placeholder="เลขใบรับ / PO / ผู้ส่ง..."
                  className="owui-input pl-8 pr-7 py-1.5 text-xs w-56"
                />
                {searchInput && (
                  <button
                    type="button"
                    aria-label="ล้างคำค้นหา"
                    onClick={() => {
                      setSearchInput('');
                      setAppliedSearch('');
                      setPage(1);
                      setRcvHistoryHighlight(-1);
                    }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
                <SearchHistoryDropdown
                  open={rcvHistoryOpen}
                  items={searchHistory.items}
                  currentQuery={searchInput}
                  highlightIndex={rcvHistoryHighlight}
                  onHighlight={setRcvHistoryHighlight}
                  onSelect={(chosen) => {
                    setSearchInput(chosen);
                    setAppliedSearch(chosen);
                    setPage(1);
                    searchHistory.recordSearch(chosen);
                    setRcvHistoryOpen(false);
                    setRcvHistoryHighlight(-1);
                  }}
                  onTogglePin={searchHistory.togglePin}
                  onRemove={searchHistory.removeItem}
                  onClear={searchHistory.clearHistory}
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                className="owui-input py-1.5 text-xs w-32"
              >
                <option value="ALL">ทุกสถานะ</option>
                <option value="OPEN">รอตรวจรับ</option>
                <option value="PARTIAL">รับบางส่วน</option>
                <option value="COMPLETED">รับครบแล้ว</option>
                <option value="CANCELLED">ยกเลิกแล้ว</option>
              </select>
              <button type="submit" className="owui-btn-secondary text-xs py-1.5">
                ค้นหา
              </button>
              <button
                type="button"
                onClick={() => {
                  const def = getDefaultThreeMonthRange();
                  setSearchInput('');
                  setAppliedSearch('');
                  setStatusFilter('ALL');
                  setDateFrom(def.from);
                  setDateTo(def.to);
                  setRangeNotice(null);
                  setPage(1);
                }}
                className="text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-white px-2"
              >
                ล้าง
              </button>
            </form>
          </div>
          {activeTab === 'history' && rangeNotice && (
            <div className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-1 inline-flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{rangeNotice}</span>
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          {listLoading ? (
            <div className="p-10 text-center text-xs text-neutral-500 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>กำลังโหลดรายการใบรับ...</span>
            </div>
          ) : rows.length === 0 ? (
            <div className="p-10 text-center text-xs text-neutral-500">
              ยังไม่มีใบรับสินค้าในแท็บนี้
            </div>
          ) : (
            <table className="w-full">
              <thead>
                <tr>
                  <th className="owui-table-th">ใบรับ / เอกสาร</th>
                  <th className="owui-table-th">คลัง / ผู้ส่ง</th>
                  <th className="owui-table-th text-right">รายการ</th>
                  <th className="owui-table-th">สถานะ</th>
                  <th className="owui-table-th">วันที่สร้าง</th>
                  <th className="owui-table-th text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((o) => {
                  const badge = STATUS_BADGE[o.is_cancelled ? 'CANCELLED' : o.status];
                  const isOpen = !o.is_cancelled && (o.status === 'OPEN' || o.status === 'PARTIAL');
                  return (
                    <tr
                      key={o.id}
                      className="hover:bg-neutral-50 dark:hover:bg-white/[0.03]"
                    >
                      <td className="owui-table-td">
                        <div className="font-mono text-xs font-medium text-neutral-900 dark:text-white">
                          {o.receive_no}
                        </div>
                        <div className="font-mono text-[11px] text-neutral-500">
                          {o.source_mode === 'PRODUCTION' ? 'MO' : 'PO'}: {o.reference_no}
                          {o.supplier_doc_no ? ` · เอกสาร ${o.supplier_doc_no}` : ''}
                        </div>
                        {o.job_no && (
                          <span className="mt-1 inline-flex items-center rounded-md bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-sky-700 dark:text-sky-300">
                            Job: {o.job_no}
                          </span>
                        )}
                      </td>
                      <td className="owui-table-td text-xs">
                        <div className="font-mono text-[11px] text-neutral-500">
                          {o.warehouse_code}
                        </div>
                        <div className="text-neutral-900 dark:text-neutral-100">
                          {o.supplier_name}
                        </div>
                      </td>
                      <td className="owui-table-td text-right text-xs tabular-nums">
                        <div>{formatNumber(o.total_lines)} รายการ</div>
                        <div className="text-[11px] text-neutral-500">
                          รับ {formatNumber(o.total_received_qty)} /{' '}
                          {formatNumber(o.total_ordered_qty)}
                        </div>
                      </td>
                      <td className="owui-table-td">
                        <div className="flex flex-wrap items-center gap-1">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                          {o.is_closed && (
                            <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-medium bg-neutral-200/80 text-neutral-700 dark:bg-white/15 dark:text-neutral-200">
                              ปิดรับถาวร
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="owui-table-td text-xs text-neutral-500 whitespace-nowrap">
                        {formatDateTime(o.created_at)}
                      </td>
                      <td className="owui-table-td text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setRcvFeedback(null);
                              setInspectOrderId(o.id);
                            }}
                            className={
                              isOpen
                                ? 'owui-btn-primary text-[11px] py-1 px-2.5'
                                : 'owui-btn-secondary text-[11px] py-1 px-2.5'
                            }
                          >
                            <ClipboardCheck className="w-3.5 h-3.5" />
                            <span>{isOpen ? 'ตรวจรับสินค้า' : 'ดูรายละเอียด'}</span>
                          </button>
                          {canCreate && o.can_cancel && (
                            <button
                              type="button"
                              disabled={cancelOrderMutation.isPending}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `ยืนยันยกเลิกใบรับ ${o.receive_no} หรือไม่?`
                                  )
                                ) {
                                  cancelOrderMutation.mutate(o.id);
                                }
                              }}
                              title="ยกเลิกใบรับ"
                              className="p-1.5 rounded-lg text-neutral-400 hover:text-red-500 hover:bg-red-500/10 transition-colors"
                            >
                              <Ban className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {(listResp?.total || 0) > 25 && (
          <div className="px-4 py-3 border-t border-neutral-200/80 dark:border-white/[0.07] flex items-center justify-between text-xs text-neutral-500">
            <span>
              ทั้งหมด {formatNumber(listResp?.total || 0)} ใบรับ
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="owui-btn-secondary text-[11px] py-1 px-2.5"
              >
                ก่อนหน้า
              </button>
              <span className="tabular-nums">
                หน้า {page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="owui-btn-secondary text-[11px] py-1 px-2.5"
              >
                ถัดไป
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Stage 2: Actual Receiving / Inspection Modal */}
      <Modal
        open={inspectOrderId !== null}
        onClose={() => {
          setInspectOrderId(null);
          setRcvFeedback(null);
        }}
        title={detail ? `ตรวจรับ · ${detail.receive_no}` : 'กำลังโหลดใบรับ...'}
        subtitle={
          detail
            ? `${detail.source_mode === 'PRODUCTION' ? 'MO' : 'PO'} ${
                detail.reference_no
              } · ${detail.warehouse_code} · ${detail.supplier_name}`
            : undefined
        }
        maxWidth="max-w-3xl"
        footer={
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {detail && detail.receipts.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setInspectOrderId(null);
                    navigate('/putaway');
                  }}
                  className="owui-btn-secondary text-xs"
                >
                  <span>ไปจัดเก็บขึ้นชั้นวาง</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
              {detail &&
                !detail.is_cancelled &&
                !detail.is_closed &&
                canCreate &&
                detail.source_mode === 'PRODUCTION' &&
                detail.status === 'COMPLETED' && (
                  <button
                    type="button"
                    disabled={closeOrderMutation.isPending}
                    onClick={() => {
                      if (
                        window.confirm(
                          `ยืนยันปิดใบรับ ${detail.receive_no} ถาวร? หลังปิดแล้วจะไม่สามารถรับ FG เพิ่มได้`
                        )
                      ) {
                        closeOrderMutation.mutate(detail.id);
                      }
                    }}
                    className="owui-btn-secondary text-xs"
                  >
                    <span>ปิดใบรับถาวร</span>
                  </button>
                )}
            </div>
            <button
              type="button"
              onClick={() => {
                setInspectOrderId(null);
                setRcvFeedback(null);
              }}
              className="owui-btn-secondary text-xs"
            >
              ปิด
            </button>
          </div>
        }
      >
        {detailLoading || !detail ? (
          <div className="p-8 text-center text-xs text-neutral-500 flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>กำลังโหลดรายละเอียดใบรับ...</span>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Header Info */}
            <div className="rounded-xl bg-neutral-50 dark:bg-[#171717] border border-neutral-200/80 dark:border-white/[0.07] p-3 text-xs flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <div>
                  วันที่เอกสาร: <span className="font-mono">{formatDate(detail.document_date)}</span>
                  {detail.supplier_doc_no && (
                    <span className="ml-3">
                      เลขเอกสารผู้ส่ง:{' '}
                      <span className="font-mono">{detail.supplier_doc_no}</span>
                    </span>
                  )}
                  {detail.job_no && (
                    <span className="ml-3 inline-flex items-center rounded-md bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-sky-700 dark:text-sky-300">
                      Job: {detail.job_no}
                      {detail.job_client_name ? ` (${detail.job_client_name})` : ''}
                    </span>
                  )}
                </div>
                {detail.source_mode === 'PRODUCTION' &&
                  (detail.formula_code || detail.production_sender) && (
                    <div className="text-neutral-500">
                      {detail.formula_code ? `สูตร ${detail.formula_code} ` : ''}
                      {detail.formula_name ? `· ${detail.formula_name} ` : ''}
                      {detail.production_sender ? `· ผู้ส่ง ${detail.production_sender}` : ''}
                    </div>
                  )}
                {detail.remark && (
                  <div className="text-neutral-500">หมายเหตุ: {detail.remark}</div>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
                    STATUS_BADGE[detail.is_cancelled ? 'CANCELLED' : detail.status].cls
                  }`}
                >
                  {STATUS_BADGE[detail.is_cancelled ? 'CANCELLED' : detail.status].label}
                </span>
                {detail.is_closed && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-neutral-200/80 text-neutral-700 dark:bg-white/15 dark:text-neutral-200">
                    ปิดรับถาวร
                  </span>
                )}
              </div>
            </div>

            {rcvFeedback && (
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs border ${
                  rcvFeedback.type === 'ok'
                    ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                    : 'bg-red-500/10 border-red-500/25 text-red-600 dark:text-red-400'
                }`}
              >
                <div className="flex items-center gap-2">
                  {rcvFeedback.type === 'ok' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{rcvFeedback.msg}</span>
                </div>
                {rcvFeedback.showPutaway && (
                  <button
                    type="button"
                    onClick={() => {
                      setInspectOrderId(null);
                      navigate('/putaway');
                    }}
                    className="font-semibold underline underline-offset-2"
                  >
                    ไปจัดเก็บขึ้นชั้นวาง →
                  </button>
                )}
              </div>
            )}

            {/* Lines Summary Table */}
            <div className="overflow-x-auto rounded-xl border border-neutral-200/80 dark:border-white/[0.07]">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className="owui-table-th">สินค้า</th>
                    <th className="owui-table-th text-right">ตามเอกสาร</th>
                    <th className="owui-table-th text-right">รับแล้ว</th>
                    <th className="owui-table-th text-right">คงค้าง</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.lines.map((ln) => (
                    <tr key={ln.id}>
                      <td className="owui-table-td text-xs">
                        <div className="font-mono text-[11px] text-neutral-500">
                          {ln.sku}
                          {ln.ana_no ? ` · ANA ${ln.ana_no}` : ''}
                          {ln.production_lot_no ? ` · LOT ${ln.production_lot_no}` : ''}
                        </div>
                        <div className="font-medium text-neutral-900 dark:text-neutral-100">
                          {ln.product_nickname || ln.product_name}
                        </div>
                      </td>
                      <td className="owui-table-td text-right text-xs tabular-nums whitespace-nowrap">
                        {formatNumber(ln.ordered_qty)} {ln.unit}
                      </td>
                      <td className="owui-table-td text-right text-xs tabular-nums text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                        <div>{formatNumber(ln.received_qty)}</div>
                        {(ln.over_qty || 0) > 0 && (
                          <div className="inline-flex mt-0.5 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-medium">
                            เกินแผน +{formatNumber(ln.over_qty || 0)}
                          </div>
                        )}
                      </td>
                      <td className="owui-table-td text-right text-xs tabular-nums font-semibold whitespace-nowrap">
                        {formatNumber(ln.remaining_qty)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Actual Receive Form (OPEN / PARTIAL, or COMPLETED PRODUCTION until closed) */}
            {!detail.is_cancelled &&
              !detail.is_closed &&
              (detail.status !== 'COMPLETED' || detail.source_mode === 'PRODUCTION') &&
              canCreate &&
              selectedRcvLine && (() => {
                const isProdOrder = detail.source_mode === 'PRODUCTION';
                const qtyNum = Number(rcvQty || 0);
                const nextTotal = round4(
                  selectedRcvLine.received_qty + (Number.isFinite(qtyNum) ? qtyNum : 0)
                );
                const projOverQty =
                  isProdOrder && nextTotal > selectedRcvLine.ordered_qty + 1e-6
                    ? round4(nextTotal - selectedRcvLine.ordered_qty)
                    : 0;
                const projOverPct =
                  projOverQty > 0 && selectedRcvLine.ordered_qty > 0
                    ? (projOverQty / selectedRcvLine.ordered_qty) * 100
                    : 0;
                const allowedPct = detail.over_receive_pct ?? 10;
                const needsAdmin =
                  isProdOrder &&
                  projOverQty > 0 &&
                  projOverPct > allowedPct + 1e-6 &&
                  user?.role !== 'admin';
                return (
                <div className="rounded-xl border border-neutral-200/80 dark:border-white/[0.08] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-neutral-900 dark:text-white">
                      บันทึกการตรวจรับจริง (เข้าจุดพัก Staging)
                    </div>
                    {isProdOrder && (
                      <span className="text-[10px] text-amber-700 dark:text-amber-300 bg-amber-500/10 px-2 py-0.5 rounded-full tabular-nums">
                        FG รับเกินแผนได้ +{formatNumber(allowedPct)}%
                      </span>
                    )}
                  </div>

                  {projOverQty > 0 && (
                    <div
                      className={`rounded-xl border px-3 py-2 text-xs flex items-start gap-2 ${
                        needsAdmin
                          ? 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300'
                          : 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-200'
                      }`}
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        ยอดรับรวมจะเกินแผน{' '}
                        <span className="font-semibold tabular-nums">
                          +{formatNumber(projOverQty)} {selectedRcvLine.unit} (+
                          {projOverPct.toFixed(1)}%)
                        </span>
                        {needsAdmin
                          ? ` — เกินเพดาน ${formatNumber(allowedPct)}% ต้องให้ผู้ดูแลระบบ (Admin) ยืนยัน`
                          : ' — กรุณาระบุหมายเหตุ/เหตุผลก่อนยืนยัน'}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-neutral-500 mb-1">
                        รายการที่จะรับ *
                      </label>
                      <select
                        value={rcvLineId}
                        onChange={(e) => setRcvLineId(Number(e.target.value))}
                        className="owui-input text-xs"
                      >
                        {(isProdOrder
                          ? detail.lines
                          : detail.lines.filter((l) => l.remaining_qty > 0)
                        ).map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.sku} — {l.product_nickname || l.product_name} ·{' '}
                            {l.remaining_qty > 0
                              ? `ค้าง ${formatNumber(l.remaining_qty)} ${l.unit}`
                              : `รับครบแล้ว (${formatNumber(l.received_qty)}/${formatNumber(l.ordered_qty)})`}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] text-neutral-500 mb-1">
                        ตำแหน่งรับเข้า (Staging) *
                      </label>
                      <select
                        value={rcvLocationId}
                        onChange={(e) => setRcvLocationId(Number(e.target.value))}
                        className="owui-input font-mono text-xs"
                      >
                        {detail.staging_locations.map((loc) => (
                          <option key={loc.id} value={loc.id}>
                            {loc.bin_code} ({loc.zone})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] text-neutral-500 mb-1">
                        จำนวนรับครั้งนี้ ({selectedRcvLine.unit}) *
                      </label>
                      <input
                        type="number"
                        min="0"
                        max={isProdOrder ? undefined : selectedRcvLine.remaining_qty}
                        step={qtyStepForDecimals(getEffectiveQtyDecimals(selectedRcvLine))}
                        value={rcvQty}
                        onChange={(e) => setRcvQty(e.target.value)}
                        className="owui-input tabular-nums text-xs"
                      />
                      {(() => {
                        const dec = getEffectiveQtyDecimals(selectedRcvLine);
                        return (
                          <div className="text-[10px] text-neutral-500 mt-0.5 tabular-nums">
                            {dec === 0
                              ? 'จำนวนเต็ม (0 ตำแหน่ง)'
                              : `ทศนิยมสูงสุด ${dec} ตำแหน่ง`}
                          </div>
                        );
                      })()}
                      {(() => {
                        const qn = Number(rcvQty || 0);
                        const bd =
                          qn > 0
                            ? formatPackBreakdown(
                                qn,
                                selectedRcvLine.unit,
                                selectedRcvLine.units_per_box,
                                selectedRcvLine.box_unit_name,
                                selectedRcvLine.boxes_per_carton,
                                selectedRcvLine.carton_unit_name,
                                selectedRcvLine.cartons_per_pallet,
                                selectedRcvLine.pallet_unit_name
                              )
                            : null;
                        return bd ? (
                          <div className="text-[10px] text-sky-600 dark:text-sky-400 mt-0.5 tabular-nums">
                            ≈ {bd}
                          </div>
                        ) : null;
                      })()}
                    </div>

                    <div>
                      <label className="block text-[11px] text-neutral-500 mb-1">
                        เลข Lot{selectedRcvLine.track_lot_expiry ? ' *' : ''}
                      </label>
                      <input
                        type="text"
                        readOnly={
                          detail.source_mode === 'PRODUCTION' &&
                          Boolean(selectedRcvLine.production_lot_no)
                        }
                        value={rcvLot}
                        onChange={(e) => setRcvLot(e.target.value)}
                        placeholder="เช่น 126K021"
                        className="owui-input font-mono text-xs"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] text-neutral-500 mb-1">
                          วันผลิต (MFG)
                        </label>
                        <input
                          type="date"
                          value={rcvMfgDate}
                          onChange={(e) => setRcvMfgDate(e.target.value)}
                          className="owui-input text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-neutral-500 mb-1">
                          หมดอายุ{selectedRcvLine.track_lot_expiry ? ' *' : ''}
                        </label>
                        <input
                          type="date"
                          value={rcvExpDate}
                          onChange={(e) => setRcvExpDate(e.target.value)}
                          className="owui-input text-xs"
                        />
                      </div>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-neutral-500 mb-1">
                        หมายเหตุการตรวจรับ{projOverQty > 0 ? ' (บังคับเมื่อรับเกินแผน) *' : ' (ถ้ามี)'}
                      </label>
                      <input
                        type="text"
                        value={rcvNote}
                        onChange={(e) => setRcvNote(e.target.value)}
                        placeholder={
                          projOverQty > 0
                            ? 'ระบุสาเหตุที่ผลิตได้เกินแผน...'
                            : 'สภาพสินค้า / รายละเอียดเพิ่มเติม...'
                        }
                        className="owui-input text-xs"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      disabled={confirmReceiveMutation.isPending || needsAdmin}
                      onClick={() => confirmReceiveMutation.mutate()}
                      className="owui-btn-primary text-xs px-5"
                    >
                      {confirmReceiveMutation.isPending && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      )}
                      <span>ยืนยันรับเข้าสต็อก</span>
                    </button>
                  </div>
                </div>
                );
              })()}

            {/* Receipt History Collapsible */}
            <div className="rounded-xl border border-neutral-200/80 dark:border-white/[0.07] overflow-hidden">
              <button
                type="button"
                onClick={() => setHistoryOpen((prev) => !prev)}
                className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-medium bg-neutral-50 dark:bg-[#171717]"
              >
                <span>ประวัติรับเข้า ({formatNumber(detail.receipts.length)} ครั้ง)</span>
                {historyOpen ? (
                  <ChevronUp className="w-4 h-4 text-neutral-400" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-neutral-400" />
                )}
              </button>
              {historyOpen && (
                <div className="overflow-x-auto">
                  {detail.receipts.length === 0 ? (
                    <div className="p-4 text-center text-xs text-neutral-400">
                      ยังไม่มีประวัติการตรวจรับเข้าสต็อก
                    </div>
                  ) : (
                    <table className="w-full">
                      <thead>
                        <tr>
                          <th className="owui-table-th">เลขที่ Ledger</th>
                          <th className="owui-table-th">ตำแหน่ง</th>
                          <th className="owui-table-th text-right">จำนวน</th>
                          <th className="owui-table-th">Lot / วันหมดอายุ</th>
                          <th className="owui-table-th">ผู้รับ / เวลา</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.receipts.map((rc) => (
                          <tr key={rc.id}>
                            <td className="owui-table-td font-mono text-[11px]">
                              {rc.doc_no}
                            </td>
                            <td className="owui-table-td font-mono text-[11px]">
                              {rc.bin_code}
                            </td>
                            <td className="owui-table-td text-right text-xs tabular-nums whitespace-nowrap">
                              {formatNumber(rc.quantity)} {rc.unit}
                            </td>
                            <td className="owui-table-td font-mono text-[11px]">
                              <div>{rc.lot_number}</div>
                              {rc.expiry_date && (
                                <div className="text-[10px] text-neutral-500">
                                  EXP {formatDate(rc.expiry_date)}
                                </div>
                              )}
                            </td>
                            <td className="owui-table-td text-[11px] text-neutral-500">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-neutral-800 dark:text-neutral-200">
                                  {rc.received_by_name}
                                </span>
                                <span
                                  className={`inline-flex rounded px-1.5 py-0.5 text-[9.5px] font-medium ${
                                    rc.receive_channel === 'EOB'
                                      ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                                      : 'bg-neutral-200/80 text-neutral-600 dark:bg-white/10 dark:text-neutral-300'
                                  }`}
                                >
                                  {rc.receive_channel === 'EOB' ? 'EOB' : 'Desktop'}
                                </span>
                              </div>
                              <div>{formatDateTime(rc.received_at)}</div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

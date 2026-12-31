import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Factory,
  FlaskConical,
  Loader2,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Replace,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { Modal } from '../components/Modal';
import { SearchableSelect } from '../components/SearchableSelect';
import { SearchHistoryDropdown } from '../components/SearchHistoryDropdown';
import { useAuth } from '../context/AuthContext';
import { filterHistoryItems, useSearchHistory } from '../hooks/useSearchHistory';
import type {
  Client,
  OrderPriority,
  OrderStage,
  Product,
  ProductionPlan,
  ProductionPlanMaterial,
  ProductionPlanReadiness,
} from '../types';
import { formatDate, formatNumber, getEffectiveQtyDecimals } from '../utils/format';

interface MaterialDraftRow {
  key: string;
  material_product_id: number;
  sku: string;
  name: string;
  item_type: string;
  unit: string;
  qty_decimals: number | null;
  qty_per_fg: string;
  waste_pct: string;
  on_hand_qty: number;
  incoming_po_qty: number;
  note: string;
}

const READINESS_META: Record<
  ProductionPlanReadiness,
  { label: string; cls: string }
> = {
  READY: {
    label: 'พร้อมผลิต',
    cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  },
  INCOMING: {
    label: 'รอ PO เข้า',
    cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  },
  SHORT: {
    label: 'วัสดุขาด',
    cls: 'bg-red-500/15 text-red-700 dark:text-red-400',
  },
  NO_BOM: {
    label: 'ยังไม่ผูก BOM',
    cls: 'bg-neutral-200/80 text-neutral-600 dark:bg-white/10 dark:text-neutral-300',
  },
};

const PRIORITY_META: Record<OrderPriority, { label: string; cls: string }> = {
  URGENT: {
    label: 'ด่วนมาก',
    cls: 'bg-red-500/15 text-red-700 dark:text-red-400',
  },
  HIGH: {
    label: 'ด่วน',
    cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  },
  NORMAL: {
    label: 'ปกติ',
    cls: 'bg-neutral-200/80 text-neutral-600 dark:bg-white/10 dark:text-neutral-300',
  },
};

const STAGE_LABEL: Record<string, string> = {
  BACKLOG: 'รอผลิต',
  RM_WAIT: 'รอวัตถุดิบ (RM)',
  PM_WAIT: 'รอบรรจุภัณฑ์ (PK)',
  WEIGHING: 'ชั่งสาร',
  MIXING: 'ผสม',
  MICRO_QC: 'รอผล QC',
  PACKING: 'บรรจุ',
  READY_TO_SHIP: 'พร้อมส่ง',
  PARTIAL_SHIPPED: 'แบ่งส่ง',
  COMPLETED: 'เสร็จสิ้น',
};

const STAGE_OPTIONS: OrderStage[] = [
  'BACKLOG',
  'RM_WAIT',
  'PM_WAIT',
  'WEIGHING',
  'MIXING',
  'MICRO_QC',
  'PACKING',
  'READY_TO_SHIP',
  'PARTIAL_SHIPPED',
  'COMPLETED',
];

const PROGRESS_PRESETS = [
  'ชั่งสารเสร็จ',
  'ผสมเสร็จ',
  'ส่งตรวจ Micro QC',
  'บรรจุเสร็จ',
  'พร้อมจัดส่ง',
];

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function makeKey(): string {
  return `m-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function isRmType(itemType: string): boolean {
  const up = (itemType || '').toUpperCase();
  return up === 'RM' || up === 'BULK';
}

function calcRequiredQty(
  targetQty: number,
  qtyPerFg: number,
  wastePct: number,
  itemType: string,
  unit: string,
  qtyDecimals: number | null
): number {
  if (!Number.isFinite(targetQty) || !Number.isFinite(qtyPerFg) || targetQty <= 0 || qtyPerFg <= 0) {
    return 0;
  }
  const wp = Math.max(0, Number.isFinite(wastePct) ? wastePct : 0);
  const raw = targetQty * qtyPerFg * (1 + wp / 100);
  const effDec = getEffectiveQtyDecimals({ item_type: itemType, unit, qty_decimals: qtyDecimals });
  if (effDec === 0) {
    return Math.ceil(raw - 1e-9);
  }
  const factor = 10 ** effDec;
  return Math.round(raw * factor) / factor;
}

function splitAltCodes(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function displayType(raw: string): string {
  const up = (raw || '').toUpperCase();
  return up === 'PKG' ? 'PK' : up;
}

export const ProductionPlansPage: React.FC = () => {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user, isAdmin, can } = useAuth();
  const canCreate = can('orders', 'create');
  const canUpdate = can('orders', 'update');

  // Filter state
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyHighlight, setHistoryHighlight] = useState(-1);
  const searchHistory = useSearchHistory('orders', user?.username);
  const [clientOnlyFg, setClientOnlyFg] = useState(false);
  const [readinessFilter, setReadinessFilter] = useState<string>('ALL');
  const [dummyPoOnly, setDummyPoOnly] = useState(false);
  const [dummyClientOnly, setDummyClientOnly] = useState(false);
  const [includeCompleted, setIncludeCompleted] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Record<number, boolean>>({});
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  // Modal state (Create / Edit)
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<ProductionPlan | null>(null);
  const [clientId, setClientId] = useState('');
  const [isDummyClient, setIsDummyClient] = useState(false);
  const [productId, setProductId] = useState('');
  const [targetQty, setTargetQty] = useState('1000');
  const [plannedStartDate, setPlannedStartDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [priority, setPriority] = useState<OrderPriority>('NORMAL');
  const [poReference, setPoReference] = useState('');
  const [isDummyPo, setIsDummyPo] = useState(false);
  const [dummyPrefix, setDummyPrefix] = useState<'DPO' | 'DSO'>('DPO');
  const [dummyLoading, setDummyLoading] = useState(false);
  const [overReceivePct, setOverReceivePct] = useState('10');
  const [note, setNote] = useState('');
  const [matRows, setMatRows] = useState<MaterialDraftRow[]>([]);
  const [bomLoading, setBomLoading] = useState(false);
  const [modalErr, setModalErr] = useState<string | null>(null);
  const [addRmId, setAddRmId] = useState('');
  const [addPkId, setAddPkId] = useState('');

  // Replace PO Modal
  const [replacePlan, setReplacePlan] = useState<ProductionPlan | null>(null);
  const [realPoInput, setRealPoInput] = useState('');
  const [replaceReason, setReplaceReason] = useState('');
  const [replaceErr, setReplaceErr] = useState<string | null>(null);

  // Replace Client Modal
  const [replaceClientPlan, setReplaceClientPlan] = useState<ProductionPlan | null>(null);
  const [newClientId, setNewClientId] = useState('');
  const [replaceClientReason, setReplaceClientReason] = useState('');
  const [replaceClientErr, setReplaceClientErr] = useState<string | null>(null);

  // Progress Modal
  const [progressPlan, setProgressPlan] = useState<ProductionPlan | null>(null);
  const [progStage, setProgStage] = useState<OrderStage>('WEIGHING');
  const [progTitle, setProgTitle] = useState('');
  const [progDate, setProgDate] = useState(todayIso());
  const [progQty, setProgQty] = useState('');
  const [progNote, setProgNote] = useState('');
  const [progErr, setProgErr] = useState<string | null>(null);

  const plansUrl = useMemo(() => {
    const p = new URLSearchParams();
    p.set('include_completed', String(includeCompleted));
    if (dummyPoOnly) p.set('dummy_po_only', 'true');
    if (dummyClientOnly) p.set('dummy_client_only', 'true');
    if (appliedSearch.trim()) p.set('q', appliedSearch.trim());
    if (readinessFilter !== 'ALL') p.set('readiness', readinessFilter);
    return `/api/production-plans?${p.toString()}`;
  }, [appliedSearch, readinessFilter, includeCompleted, dummyPoOnly, dummyClientOnly]);

  const {
    data: plans = [],
    isLoading,
    isFetching,
    refetch,
  } = useQuery<ProductionPlan[]>({
    queryKey: ['production-plans', plansUrl],
    queryFn: () => apiFetch<ProductionPlan[]>(plansUrl),
  });

  const { data: clients = [] } = useQuery<Client[]>({
    queryKey: ['clients-active'],
    queryFn: () => apiFetch<Client[]>('/api/clients?active_only=true'),
    enabled: modalOpen || replaceClientPlan !== null,
  });

  const realClients = useMemo(
    () => clients.filter((c) => c.code !== 'DCLI-WAIT'),
    [clients]
  );

  const { data: products = [] } = useQuery<Product[]>({
    queryKey: ['products-active'],
    queryFn: () => apiFetch<Product[]>('/api/products?active_only=true'),
    enabled: modalOpen,
  });

  // 250ms debounce for main page search
  useEffect(() => {
    const timer = window.setTimeout(() => setAppliedSearch(searchInput), 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // '/' keyboard shortcut to focus search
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

  // Outside click closes search history dropdown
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

  // 1200ms pause auto-record search history (only when results > 0)
  useEffect(() => {
    const trimmed = appliedSearch.trim();
    if (trimmed.length < 2 || isLoading || plans.length === 0) return;
    const timer = window.setTimeout(() => {
      searchHistory.recordSearch(trimmed, plans.length);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [appliedSearch, isLoading, plans.length, searchHistory.recordSearch]);

  const filteredHistory = useMemo(
    () => filterHistoryItems(searchHistory.items, searchInput),
    [searchHistory.items, searchInput]
  );

  const fgProducts = useMemo(
    () => products.filter((p) => p.item_type === 'FG'),
    [products]
  );
  const clientFgCount = useMemo(() => {
    if (!clientId) return 0;
    const cid = Number(clientId);
    return fgProducts.filter((p) => p.client_id === cid).length;
  }, [fgProducts, clientId]);
  const displayedFgProducts = useMemo(() => {
    if (clientOnlyFg && clientId && clientFgCount > 0) {
      const cid = Number(clientId);
      return fgProducts.filter((p) => p.client_id === cid);
    }
    return fgProducts;
  }, [fgProducts, clientOnlyFg, clientId, clientFgCount]);
  const rmProducts = useMemo(
    () => products.filter((p) => p.item_type === 'RM' || p.item_type === 'BULK'),
    [products]
  );
  const pkProducts = useMemo(
    () => products.filter((p) => p.item_type === 'PKG'),
    [products]
  );

  // KPIs
  const kpis = useMemo(() => {
    const openCount = plans.filter((p) => p.stage !== 'COMPLETED').length;
    const readyCount = plans.filter((p) => p.readiness_status === 'READY').length;
    const shortCount = plans.filter((p) => p.readiness_status === 'SHORT').length;
    const overCount = plans.filter((p) => p.over_received_qty > 0).length;
    const dummyCount = plans.filter((p) => p.is_dummy_po).length;
    const dummyClientCount = plans.filter((p) => Boolean(p.is_dummy_client)).length;
    return { openCount, readyCount, shortCount, overCount, dummyCount, dummyClientCount };
  }, [plans]);

  const fetchNextDummyPo = async (pfx: 'DPO' | 'DSO') => {
    setDummyLoading(true);
    try {
      const res = await apiFetch<{ prefix: string; dummy_po: string }>(
        `/api/production-plans/next-dummy-po?prefix=${pfx}`
      );
      setPoReference(res.dummy_po);
    } catch (err) {
      setModalErr(err instanceof Error ? err.message : 'สร้างเลข Dummy PO/SO ไม่สำเร็จ');
    } finally {
      setDummyLoading(false);
    }
  };

  const loadBomPreview = async (fgId: string, qtyStr: string) => {
    const fid = Number(fgId);
    const tq = Number(qtyStr);
    if (!fid || !Number.isFinite(tq) || tq <= 0) return;
    setBomLoading(true);
    setModalErr(null);
    try {
      const items = await apiFetch<ProductionPlanMaterial[]>(
        `/api/production-plans/bom-preview?product_id=${fid}&target_qty=${Math.floor(tq)}`
      );
      setMatRows(
        items.map((m) => ({
          key: makeKey(),
          material_product_id: m.material_product_id,
          sku: m.sku,
          name: m.name,
          item_type: m.item_type,
          unit: m.unit,
          qty_decimals: m.qty_decimals,
          qty_per_fg: String(m.qty_per_fg),
          waste_pct: String(m.waste_pct),
          on_hand_qty: m.on_hand_qty,
          incoming_po_qty: m.incoming_po_qty,
          note: m.note || '',
        }))
      );
    } catch (err) {
      setModalErr(err instanceof Error ? err.message : 'ดึงข้อมูล BOM ไม่สำเร็จ');
    } finally {
      setBomLoading(false);
    }
  };

  // Auto-load BOM when creating a new plan and FG product changes
  useEffect(() => {
    if (!modalOpen || editingPlan || !productId) return;
    const t = Number(targetQty);
    if (Number.isFinite(t) && t > 0) {
      void loadBomPreview(productId, targetQty);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId, modalOpen, editingPlan]);

  const openCreateModal = () => {
    setEditingPlan(null);
    setClientId('');
    setIsDummyClient(false);
    setProductId('');
    setTargetQty('1000');
    setPlannedStartDate('');
    setDueDate('');
    setPriority('NORMAL');
    setPoReference('');
    setIsDummyPo(false);
    setDummyPrefix('DPO');
    setOverReceivePct('10');
    setNote('');
    setMatRows([]);
    setAddRmId('');
    setAddPkId('');
    setClientOnlyFg(false);
    setModalErr(null);
    setModalOpen(true);
  };

  const openEditModal = (plan: ProductionPlan) => {
    setEditingPlan(plan);
    setClientId(String(plan.client_id));
    setIsDummyClient(Boolean(plan.is_dummy_client));
    setProductId(String(plan.product_id));
    setTargetQty(String(plan.target_qty));
    setPlannedStartDate(plan.planned_start_date || '');
    setDueDate(plan.due_date || '');
    setPriority(plan.priority);
    setPoReference(plan.po_reference || '');
    setIsDummyPo(Boolean(plan.is_dummy_po));
    setDummyPrefix(plan.po_reference?.startsWith('DSO-') ? 'DSO' : 'DPO');
    setOverReceivePct(String(plan.over_receive_pct ?? 10));
    setNote(plan.note || '');
    setMatRows(
      plan.materials.map((m) => ({
        key: makeKey(),
        material_product_id: m.material_product_id,
        sku: m.sku,
        name: m.name,
        item_type: m.item_type,
        unit: m.unit,
        qty_decimals: m.qty_decimals,
        qty_per_fg: String(m.qty_per_fg),
        waste_pct: String(m.waste_pct),
        on_hand_qty: m.on_hand_qty,
        incoming_po_qty: m.incoming_po_qty,
        note: m.note || '',
      }))
    );
    setAddRmId('');
    setAddPkId('');
    setClientOnlyFg(false);
    setModalErr(null);
    setModalOpen(true);
  };

  const addMaterialRow = (prodIdStr: string, group: 'RM' | 'PK') => {
    const pid = Number(prodIdStr);
    if (!pid) return;
    if (matRows.some((r) => r.material_product_id === pid)) {
      setModalErr('รายการวัสดุนี้ถูกเพิ่มในแผนแล้ว');
      return;
    }
    const found = products.find((p) => p.id === pid);
    if (!found) return;
    setModalErr(null);
    setMatRows((prev) => [
      ...prev,
      {
        key: makeKey(),
        material_product_id: found.id,
        sku: found.sku,
        name: found.nickname || found.name,
        item_type: found.item_type,
        unit: found.unit,
        qty_decimals: found.qty_decimals ?? null,
        qty_per_fg: group === 'PK' ? '1' : '0.01',
        waste_pct: group === 'PK' ? '2' : '3',
        on_hand_qty: found.total_stock || 0,
        incoming_po_qty: 0,
        note: '',
      },
    ]);
    if (group === 'RM') setAddRmId('');
    else setAddPkId('');
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const tq = Math.floor(Number(targetQty));
      if (!Number.isFinite(tq) || tq <= 0) {
        throw new Error('กรุณาระบุจำนวนเป้าหมาย FG มากกว่า 0');
      }
      const materialsPayload = matRows.map((r) => {
        const qpf = Number(r.qty_per_fg);
        const wp = Number(r.waste_pct || 0);
        if (!Number.isFinite(qpf) || qpf <= 0) {
          throw new Error(`อัตราใช้ต่อ 1 FG ของ ${r.sku} ต้องมากกว่า 0`);
        }
        return {
          material_product_id: r.material_product_id,
          qty_per_fg: qpf,
          waste_pct: Number.isFinite(wp) ? Math.max(0, Math.min(100, wp)) : 0,
          note: r.note.trim() || null,
        };
      });

      if (!editingPlan) {
        if (!isDummyClient && !clientId) {
          throw new Error('กรุณาเลือกลูกค้า / แบรนด์ หรือเลือกใช้ลูกค้า Dummy ชั่วคราว');
        }
        if (!productId) throw new Error('กรุณาเลือกสินค้า FG');
        if (!isDummyPo && !poReference.trim()) {
          throw new Error('กรุณาระบุเลข PO / SO จาก ERP หรือเลือกใช้เลข Dummy ชั่วคราว');
        }
        const ovp = Number(overReceivePct);
        return apiFetch<ProductionPlan>('/api/production-plans', {
          method: 'POST',
          body: JSON.stringify({
            client_id: isDummyClient ? null : Number(clientId),
            is_dummy_client: isDummyClient,
            product_id: Number(productId),
            po_reference: poReference.trim() || null,
            is_dummy_po: isDummyPo,
            target_qty: tq,
            priority,
            planned_start_date: plannedStartDate || null,
            due_date: dueDate || null,
            over_receive_pct: Number.isFinite(ovp) ? Math.max(0, Math.min(100, ovp)) : 10,
            note: note.trim() || null,
            materials: materialsPayload,
          }),
        });
      }

      const body: Record<string, unknown> = {
        planned_start_date: plannedStartDate || null,
        note: note.trim() || null,
        materials: materialsPayload,
      };
      if (isAdmin) {
        const ovp = Number(overReceivePct);
        body.target_qty = tq;
        body.due_date = dueDate || null;
        body.priority = priority;
        body.po_reference = poReference.trim() || null;
        body.over_receive_pct = Number.isFinite(ovp)
          ? Math.max(0, Math.min(100, ovp))
          : 10;
      }
      return apiFetch<ProductionPlan>(
        `/api/production-plans/${editingPlan.id}/materials`,
        {
          method: 'PUT',
          body: JSON.stringify(body),
        }
      );
    },
    onSuccess: (saved) => {
      setModalOpen(false);
      setFeedback({
        type: 'ok',
        msg: editingPlan
          ? `อัปเดตแผนการผลิต ${saved.order_no} เรียบร้อยแล้ว`
          : `สร้างแผนการผลิต ${saved.order_no} เรียบร้อยแล้ว`,
      });
      setExpandedIds((prev) => ({ ...prev, [saved.id]: true }));
      void qc.invalidateQueries({ queryKey: ['production-plans'] });
      void qc.invalidateQueries({ queryKey: ['orders'] });
      void qc.invalidateQueries({ queryKey: ['inbound-job-options'] });
    },
    onError: (err) => {
      setModalErr(err instanceof Error ? err.message : 'บันทึกแผนการผลิตไม่สำเร็จ');
    },
  });

  const replacePoMutation = useMutation({
    mutationFn: async () => {
      if (!replacePlan) throw new Error('ไม่พบแผนผลิต');
      if (!realPoInput.trim()) throw new Error('กรุณาระบุเลข PO / SO จริงจาก ERP');
      if (!replacePlan.is_dummy_po && !replaceReason.trim()) {
        throw new Error('กรุณาระบุเหตุผลในการแก้ไขเลข PO/SO จริง');
      }
      return apiFetch<ProductionPlan>(`/api/production-plans/${replacePlan.id}/replace-po`, {
        method: 'POST',
        body: JSON.stringify({
          real_po_reference: realPoInput.trim(),
          reason: replaceReason.trim() || null,
        }),
      });
    },
    onSuccess: (updated) => {
      setReplacePlan(null);
      setRealPoInput('');
      setReplaceReason('');
      setReplaceErr(null);
      setFeedback({
        type: 'ok',
        msg: `อัปเดตเลข PO/SO ของ ${updated.order_no} เป็น ${updated.po_reference} เรียบร้อยแล้ว`,
      });
      void qc.invalidateQueries({ queryKey: ['production-plans'] });
      void qc.invalidateQueries({ queryKey: ['orders'] });
      void qc.invalidateQueries({ queryKey: ['inbound-job-options'] });
    },
    onError: (err) => {
      setReplaceErr(err instanceof Error ? err.message : 'เปลี่ยนเลข PO/SO ไม่สำเร็จ');
    },
  });

  const replaceClientMutation = useMutation({
    mutationFn: async () => {
      if (!replaceClientPlan) throw new Error('ไม่พบแผนผลิต');
      if (!newClientId) throw new Error('กรุณาเลือกลูกค้า / แบรนด์จริง');
      if (!replaceClientPlan.is_dummy_client && !replaceClientReason.trim()) {
        throw new Error('กรุณาระบุเหตุผลในการเปลี่ยนลูกค้า/แบรนด์');
      }
      return apiFetch<ProductionPlan>(
        `/api/production-plans/${replaceClientPlan.id}/replace-client`,
        {
          method: 'POST',
          body: JSON.stringify({
            client_id: Number(newClientId),
            reason: replaceClientReason.trim() || null,
          }),
        }
      );
    },
    onSuccess: (updated) => {
      setReplaceClientPlan(null);
      setNewClientId('');
      setReplaceClientReason('');
      setReplaceClientErr(null);
      setFeedback({
        type: 'ok',
        msg: `อัปเดตลูกค้าของ ${updated.order_no} เป็น ${updated.client_name} เรียบร้อยแล้ว`,
      });
      void qc.invalidateQueries({ queryKey: ['production-plans'] });
      void qc.invalidateQueries({ queryKey: ['orders'] });
      void qc.invalidateQueries({ queryKey: ['inbound-job-options'] });
    },
    onError: (err) => {
      setReplaceClientErr(
        err instanceof Error ? err.message : 'เปลี่ยนลูกค้า/แบรนด์ไม่สำเร็จ'
      );
    },
  });

  const progressMutation = useMutation({
    mutationFn: async () => {
      if (!progressPlan) throw new Error('ไม่พบแผนผลิต');
      if (!progTitle.trim()) throw new Error('กรุณาระบุหัวข้อความคืบหน้า');
      const qtyNum = progQty.trim() ? Math.floor(Number(progQty)) : null;
      return apiFetch<ProductionPlan>(`/api/production-plans/${progressPlan.id}/progress`, {
        method: 'POST',
        body: JSON.stringify({
          stage: progStage,
          title: progTitle.trim(),
          milestone_date: progDate || null,
          qty: qtyNum !== null && Number.isFinite(qtyNum) && qtyNum >= 0 ? qtyNum : null,
          note: progNote.trim() || null,
        }),
      });
    },
    onSuccess: (updated) => {
      setProgressPlan(null);
      setProgTitle('');
      setProgQty('');
      setProgNote('');
      setProgErr(null);
      setExpandedIds((prev) => ({ ...prev, [updated.id]: true }));
      setFeedback({
        type: 'ok',
        msg: `บันทึกความคืบหน้า ${updated.order_no} (${STAGE_LABEL[updated.stage] || updated.stage} · ${updated.progress_pct}%) เรียบร้อยแล้ว`,
      });
      void qc.invalidateQueries({ queryKey: ['production-plans'] });
      void qc.invalidateQueries({ queryKey: ['orders'] });
    },
    onError: (err) => {
      setProgErr(err instanceof Error ? err.message : 'บันทึกความคืบหน้าไม่สำเร็จ');
    },
  });

  const targetNum = Math.max(0, Math.floor(Number(targetQty) || 0));
  const draftRmRows = matRows.filter((r) => isRmType(r.item_type));
  const draftPkRows = matRows.filter((r) => !isRmType(r.item_type));

  const renderMaterialTable = (
    items: ProductionPlanMaterial[],
    title: string,
    icon: React.ReactNode
  ) => {
    if (items.length === 0) return null;
    return (
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-700 dark:text-neutral-200">
          {icon}
          <span>
            {title} ({items.length})
          </span>
        </div>
        <div className="overflow-x-auto rounded-xl border border-neutral-200/80 dark:border-white/[0.07]">
          <table className="w-full">
            <thead>
              <tr>
                <th className="owui-table-th">วัสดุ</th>
                <th className="owui-table-th text-right">ต่อ 1 FG</th>
                <th className="owui-table-th text-right">เผื่อเสีย</th>
                <th className="owui-table-th text-right">ต้องใช้</th>
                <th className="owui-table-th text-right">พร้อมใช้</th>
                <th className="owui-table-th text-right">PO ค้างเข้า</th>
                <th className="owui-table-th text-right">ขาดสุทธิ</th>
                <th className="owui-table-th text-center">สถานะ</th>
              </tr>
            </thead>
            <tbody>
              {items.map((m) => (
                <tr key={m.material_product_id}>
                  <td className="owui-table-td text-xs">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[11px] text-neutral-500">
                        {m.sku}
                      </span>
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-neutral-200/70 dark:bg-white/10">
                        {displayType(m.item_type)}
                      </span>
                    </div>
                    <div className="text-neutral-900 dark:text-neutral-100">
                      {m.name}
                    </div>
                  </td>
                  <td className="owui-table-td text-right text-xs tabular-nums whitespace-nowrap">
                    {formatNumber(m.qty_per_fg)} {m.unit}
                  </td>
                  <td className="owui-table-td text-right text-xs tabular-nums text-neutral-500">
                    {formatNumber(m.waste_pct)}%
                  </td>
                  <td className="owui-table-td text-right text-xs tabular-nums font-medium whitespace-nowrap">
                    {formatNumber(m.required_qty)} {m.unit}
                  </td>
                  <td className="owui-table-td text-right text-xs tabular-nums whitespace-nowrap">
                    {formatNumber(m.on_hand_qty)}
                  </td>
                  <td className="owui-table-td text-right text-xs tabular-nums text-sky-600 dark:text-sky-400 whitespace-nowrap">
                    {m.incoming_po_qty > 0 ? `+${formatNumber(m.incoming_po_qty)}` : '-'}
                  </td>
                  <td
                    className={`owui-table-td text-right text-xs tabular-nums font-semibold whitespace-nowrap ${
                      m.net_shortage_qty > 0
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {m.net_shortage_qty > 0
                      ? `-${formatNumber(m.net_shortage_qty)}`
                      : 'พอ'}
                  </td>
                  <td className="owui-table-td text-center">
                    <span
                      className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-medium ${
                        m.status === 'READY'
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                          : m.status === 'INCOMING'
                          ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                          : 'bg-red-500/15 text-red-700 dark:text-red-400'
                      }`}
                    >
                      {m.status === 'READY'
                        ? 'พร้อมใช้'
                        : m.status === 'INCOMING'
                        ? 'รอ PO'
                        : 'ขาด'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  const renderDraftSection = (
    rows: MaterialDraftRow[],
    group: 'RM' | 'PK',
    title: string,
    options: Product[],
    selectedAdd: string,
    setSelectedAdd: (v: string) => void
  ) => (
    <div className="space-y-2.5 pt-3 border-t border-neutral-200/80 dark:border-white/[0.08]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-semibold text-neutral-800 dark:text-neutral-100 flex items-center gap-1.5">
          {group === 'RM' ? (
            <FlaskConical className="w-3.5 h-3.5 text-sky-500" />
          ) : (
            <Package className="w-3.5 h-3.5 text-amber-500" />
          )}
          <span>
            {title} ({rows.length})
          </span>
        </div>
        <div className="w-full sm:w-80">
          <SearchableSelect
            items={options}
            value={selectedAdd}
            clearOnSelect
            dropdownDirection="up"
            placeholder={`ค้นหา ${group} ด้วย SKU / บาร์โค้ด / ชื่อย่อ / ชื่อ...`}
            getKey={(p) => String(p.id)}
            getDisplayLabel={(p) => `${p.sku} · ${p.nickname || p.name}`}
            getSearchFields={(p) => [
              p.sku,
              p.barcode,
              p.alt_codes,
              p.nickname,
              p.thai_name,
              p.name,
              p.unit,
            ]}
            getExactKeys={(p) => [
              p.sku,
              p.barcode,
              p.nickname,
              ...splitAltCodes(p.alt_codes),
            ]}
            onChange={(key) => {
              if (!key) return;
              setSelectedAdd('');
              addMaterialRow(key, group);
            }}
            renderOption={(p) => (
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[11px] font-semibold text-neutral-800 dark:text-neutral-100">
                      {p.sku}
                    </span>
                    {p.nickname && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-neutral-200/70 dark:bg-white/10 text-neutral-600 dark:text-neutral-300">
                        {p.nickname}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-neutral-500 truncate">{p.name}</div>
                </div>
                <div className="text-right shrink-0 tabular-nums">
                  <div className="text-[11px] font-medium text-neutral-700 dark:text-neutral-200">
                    {formatNumber(p.total_stock || 0)}
                  </div>
                  <div className="text-[10px] text-neutral-400">{p.unit}</div>
                </div>
              </div>
            )}
          />
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-neutral-300 dark:border-white/15 py-4 text-center text-xs text-neutral-400">
          ยังไม่มีรายการ {group} ในแผนนี้
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-neutral-200/80 dark:border-white/[0.07]">
          <table className="w-full">
            <thead>
              <tr>
                <th className="owui-table-th">วัสดุ</th>
                <th className="owui-table-th text-right w-28">ต่อ 1 FG</th>
                <th className="owui-table-th text-right w-24">เผื่อเสีย %</th>
                <th className="owui-table-th text-right w-28">ต้องใช้</th>
                <th className="owui-table-th text-right w-24">พร้อมใช้</th>
                <th className="owui-table-th text-center w-10">ลบ</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const reqQty = calcRequiredQty(
                  targetNum,
                  Number(r.qty_per_fg),
                  Number(r.waste_pct),
                  r.item_type,
                  r.unit,
                  r.qty_decimals
                );
                const enough = r.on_hand_qty >= reqQty - 1e-6;
                return (
                  <tr key={r.key}>
                    <td className="owui-table-td text-xs">
                      <div className="font-mono text-[11px] text-neutral-500">
                        {r.sku}
                      </div>
                      <div className="truncate max-w-[200px]">{r.name}</div>
                    </td>
                    <td className="owui-table-td">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={r.qty_per_fg}
                        onChange={(e) =>
                          setMatRows((prev) =>
                            prev.map((x) =>
                              x.key === r.key ? { ...x, qty_per_fg: e.target.value } : x
                            )
                          )
                        }
                        className="owui-input py-1 text-right text-xs tabular-nums"
                      />
                    </td>
                    <td className="owui-table-td">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.5"
                        value={r.waste_pct}
                        onChange={(e) =>
                          setMatRows((prev) =>
                            prev.map((x) =>
                              x.key === r.key ? { ...x, waste_pct: e.target.value } : x
                            )
                          )
                        }
                        className="owui-input py-1 text-right text-xs tabular-nums"
                      />
                    </td>
                    <td className="owui-table-td text-right text-xs font-semibold tabular-nums whitespace-nowrap">
                      {formatNumber(reqQty)} {r.unit}
                    </td>
                    <td
                      className={`owui-table-td text-right text-xs tabular-nums whitespace-nowrap ${
                        enough
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {formatNumber(r.on_hand_qty)}
                    </td>
                    <td className="owui-table-td text-center">
                      <button
                        type="button"
                        onClick={() =>
                          setMatRows((prev) => prev.filter((x) => x.key !== r.key))
                        }
                        aria-label="ลบวัสดุ"
                        className="p-1 text-neutral-400 hover:text-red-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base md:text-lg font-semibold text-neutral-900 dark:text-white flex items-center gap-2">
            <CalendarRange className="w-5 h-5 text-indigo-500" />
            <span>แผนการผลิต (RM / PK / FG)</span>
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            วางแผนผลิต FG เทียบสต็อก RM และ PK พร้อมใช้ (ตัดโซนชำรุด & Lot หมดอายุ) และติดตามยอดรับ FG เกินแผน
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void refetch()}
            className="owui-btn-secondary text-xs"
            title="รีเฟรชแผนการผลิต"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          </button>
          {canCreate && (
            <button
              type="button"
              onClick={openCreateModal}
              className="owui-btn-primary text-xs"
            >
              <Plus className="w-4 h-4" />
              <span>สร้างแผนผลิต</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="owui-card p-4">
          <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
            แผนเปิดอยู่ทั้งหมด
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-neutral-900 dark:text-white">
            {formatNumber(kpis.openCount)}
          </div>
        </div>
        <div className="owui-card p-4">
          <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
            วัสดุพร้อมผลิต
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
            {formatNumber(kpis.readyCount)}
          </div>
        </div>
        <div className="owui-card p-4">
          <div className="text-[11px] text-red-600 dark:text-red-400">
            วัสดุขาด / ต้องสั่งเพิ่ม
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-red-600 dark:text-red-400">
            {formatNumber(kpis.shortCount)}
          </div>
        </div>
        <div className="owui-card p-4">
          <div className="text-[11px] text-amber-600 dark:text-amber-400">
            รับ FG เกินแผนผลิต
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
            {formatNumber(kpis.overCount)}
          </div>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-center justify-between gap-2 rounded-2xl px-4 py-3 text-xs border ${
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
          <button type="button" onClick={() => setFeedback(null)}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Search & Readiness Filters */}
      <div className="owui-card p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: 'ALL', label: 'ทั้งหมด' },
              { key: 'READY', label: 'พร้อมผลิต' },
              { key: 'INCOMING', label: 'รอ PO เข้า' },
              { key: 'SHORT', label: 'วัสดุขาด' },
              { key: 'NO_BOM', label: 'ยังไม่ผูก BOM' },
            ] as const
          ).map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setReadinessFilter(f.key)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                readinessFilter === f.key
                  ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950'
                  : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200 dark:bg-white/[0.06] dark:text-neutral-300'
              }`}
            >
              {f.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setDummyPoOnly((v) => !v)}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-colors border tabular-nums ${
              dummyPoOnly
                ? 'bg-amber-500/20 text-amber-800 border-amber-500/50 dark:text-amber-200'
                : 'bg-amber-500/5 text-amber-700 border-amber-500/25 hover:bg-amber-500/15 dark:text-amber-300'
            }`}
          >
            รอเลข PO จริง ({formatNumber(kpis.dummyCount)})
          </button>
          <button
            type="button"
            onClick={() => setDummyClientOnly((v) => !v)}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-colors border tabular-nums ${
              dummyClientOnly
                ? 'bg-amber-500/20 text-amber-800 border-amber-500/50 dark:text-amber-200'
                : 'bg-amber-500/5 text-amber-700 border-amber-500/25 hover:bg-amber-500/15 dark:text-amber-300'
            }`}
          >
            รอลูกค้าจริง ({formatNumber(kpis.dummyClientCount)})
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setAppliedSearch(searchInput);
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <label className="inline-flex items-center gap-1.5 text-xs text-neutral-500 cursor-pointer select-none mr-1">
            <input
              type="checkbox"
              checked={includeCompleted}
              onChange={(e) => setIncludeCompleted(e.target.checked)}
              className="rounded"
            />
            <span>รวมงานเสร็จแล้ว</span>
          </label>
          <div ref={searchBoxRef} className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchInput}
              onFocus={() => setHistoryOpen(true)}
              onChange={(e) => {
                setSearchInput(e.target.value);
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
                } else if (
                  e.key === 'Enter' &&
                  historyOpen &&
                  historyHighlight >= 0 &&
                  filteredHistory[historyHighlight]
                ) {
                  e.preventDefault();
                  const chosen = filteredHistory[historyHighlight].query;
                  setSearchInput(chosen);
                  setAppliedSearch(chosen);
                  searchHistory.recordSearch(chosen);
                  setHistoryOpen(false);
                  setHistoryHighlight(-1);
                }
              }}
              placeholder="ค้นหา Job / PO / SKU / ชื่อย่อ / บาร์โค้ด / ลูกค้า... (กด /)"
              className="owui-input pl-8 pr-7 py-1.5 text-xs w-72"
            />
            {searchInput && (
              <button
                type="button"
                aria-label="ล้างคำค้นหา"
                onClick={() => {
                  setSearchInput('');
                  setAppliedSearch('');
                  setHistoryHighlight(-1);
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700"
              >
                <X className="w-3 h-3" />
              </button>
            )}
            <SearchHistoryDropdown
              open={historyOpen}
              items={searchHistory.items}
              currentQuery={searchInput}
              highlightIndex={historyHighlight}
              onHighlight={setHistoryHighlight}
              onSelect={(chosen) => {
                setSearchInput(chosen);
                setAppliedSearch(chosen);
                searchHistory.recordSearch(chosen);
                setHistoryOpen(false);
                setHistoryHighlight(-1);
              }}
              onTogglePin={searchHistory.togglePin}
              onRemove={searchHistory.removeItem}
              onClear={searchHistory.clearHistory}
            />
          </div>
          <button type="submit" className="owui-btn-secondary py-1.5 text-xs">
            ค้นหา
          </button>
        </form>
      </div>

      {/* Plans List */}
      {isLoading ? (
        <div className="owui-card p-12 flex items-center justify-center gap-2 text-xs text-neutral-500">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>กำลังโหลดแผนการผลิต...</span>
        </div>
      ) : plans.length === 0 ? (
        <div className="owui-card p-12 text-center space-y-2">
          <CalendarRange className="w-8 h-8 mx-auto text-neutral-300 dark:text-neutral-600" />
          <div className="text-sm font-medium text-neutral-700 dark:text-neutral-300">
            ยังไม่มีแผนการผลิตที่ตรงเงื่อนไข
          </div>
          <p className="text-xs text-neutral-500">
            กดปุ่ม &ldquo;+ สร้างแผนผลิต&rdquo; เพื่อคำนวณความพร้อม RM / PK และกำหนดเพดานรับ FG เกินแผน
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {plans.map((plan) => {
            const expanded = Boolean(expandedIds[plan.id]);
            const rMeta = READINESS_META[plan.readiness_status];
            const pMeta = PRIORITY_META[plan.priority] || PRIORITY_META.NORMAL;
            const rmItems = plan.materials.filter((m) => isRmType(m.item_type));
            const pkItems = plan.materials.filter((m) => !isRmType(m.item_type));
            const hasRmShort = rmItems.some((m) => m.status === 'SHORT');
            const hasPkShort = pkItems.some((m) => m.status === 'SHORT');
            const fgPct =
              plan.target_qty > 0
                ? Math.min(100, Math.round((plan.fg_received_qty / plan.target_qty) * 100))
                : 0;

            return (
              <div key={plan.id} className="owui-card overflow-hidden">
                <div className="p-4 space-y-3">
                  {/* Top Row */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-sm font-semibold text-neutral-900 dark:text-white">
                          {plan.order_no}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${rMeta.cls}`}>
                          {rMeta.label}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${pMeta.cls}`}>
                          {pMeta.label}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-neutral-100 text-neutral-600 dark:bg-white/[0.08] dark:text-neutral-300">
                          {STAGE_LABEL[plan.stage] || plan.stage} · {plan.progress_pct}%
                        </span>
                        {plan.is_dummy_po && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-500/15 text-amber-700 dark:text-amber-300">
                            Dummy PO
                          </span>
                        )}
                        {plan.is_dummy_client && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-500/15 text-amber-700 dark:text-amber-300">
                            Dummy ลูกค้า
                          </span>
                        )}
                        {plan.is_bom_fallback && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-purple-500/15 text-purple-700 dark:text-purple-300">
                            อ้างอิง BOM
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-neutral-600 dark:text-neutral-300">
                        <span className="font-medium text-neutral-900 dark:text-white">
                          {plan.client_name}
                        </span>
                        {' · '}
                        <span className="font-mono text-[11px]">{plan.product_sku}</span>
                        {' — '}
                        {plan.product_name}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-neutral-500">
                        {plan.po_reference && (
                          <span className="inline-flex items-center gap-1.5 flex-wrap">
                            <span>
                              PO:{' '}
                              <span
                                className={`font-mono ${
                                  plan.is_dummy_po
                                    ? 'text-amber-700 dark:text-amber-300 font-semibold'
                                    : ''
                                }`}
                              >
                                {plan.po_reference}
                              </span>
                            </span>
                            {!plan.is_dummy_po && plan.dummy_po_reference && (
                              <span className="text-[10px] text-neutral-400 font-mono">
                                (เดิม {plan.dummy_po_reference})
                              </span>
                            )}
                          </span>
                        )}
                        {plan.planned_start_date && (
                          <span>เริ่ม {formatDate(plan.planned_start_date)}</span>
                        )}
                        {plan.due_date && (
                          <span>กำหนดส่ง {formatDate(plan.due_date)}</span>
                        )}
                        <span className="tabular-nums">
                          เพดานรับเกินแผน: +{formatNumber(plan.over_receive_pct)}%
                        </span>
                      </div>
                    </div>

                    {/* Quick Actions */}
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {canUpdate && plan.is_dummy_client && (
                        <button
                          type="button"
                          onClick={() => {
                            setReplaceClientPlan(plan);
                            setNewClientId('');
                            setReplaceClientReason('');
                            setReplaceClientErr(null);
                          }}
                          className="owui-btn-secondary text-[11px] py-1.5 px-2.5 text-amber-700 dark:text-amber-300 border-amber-500/40"
                        >
                          <Replace className="w-3.5 h-3.5" />
                          <span>ระบุลูกค้าจริง</span>
                        </button>
                      )}
                      {canUpdate && plan.is_dummy_po && (
                        <button
                          type="button"
                          onClick={() => {
                            setReplacePlan(plan);
                            setRealPoInput('');
                            setReplaceReason('');
                            setReplaceErr(null);
                          }}
                          className="owui-btn-secondary text-[11px] py-1.5 px-2.5 text-amber-700 dark:text-amber-300 border-amber-500/40"
                        >
                          <Replace className="w-3.5 h-3.5" />
                          <span>ใส่เลข PO/SO จริง</span>
                        </button>
                      )}
                      {canUpdate && (
                        <button
                          type="button"
                          onClick={() => {
                            setProgressPlan(plan);
                            setProgStage(plan.stage);
                            setProgTitle('');
                            setProgDate(todayIso());
                            setProgQty('');
                            setProgNote('');
                            setProgErr(null);
                          }}
                          className="owui-btn-secondary text-[11px] py-1.5 px-2.5"
                        >
                          <Clock className="w-3.5 h-3.5" />
                          <span>อัปเดตความคืบหน้า</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => navigate(`/receiving?type=FG&job_id=${plan.id}`)}
                        className="owui-btn-primary text-[11px] py-1.5 px-2.5"
                      >
                        <Factory className="w-3.5 h-3.5" />
                        <span>↓ รับ FG เข้าคลัง</span>
                      </button>
                      {hasRmShort && (
                        <button
                          type="button"
                          onClick={() => navigate(`/receiving?type=RM&job_id=${plan.id}`)}
                          className="owui-btn-secondary text-[11px] py-1.5 px-2.5 text-red-600 dark:text-red-400"
                        >
                          <Plus className="w-3 h-3" />
                          <span>เปิด PO RM</span>
                        </button>
                      )}
                      {hasPkShort && (
                        <button
                          type="button"
                          onClick={() => navigate(`/receiving?type=PKG&job_id=${plan.id}`)}
                          className="owui-btn-secondary text-[11px] py-1.5 px-2.5 text-amber-700 dark:text-amber-300"
                        >
                          <Plus className="w-3 h-3" />
                          <span>เปิด PO PK</span>
                        </button>
                      )}
                      {isAdmin && !plan.is_dummy_po && (
                        <button
                          type="button"
                          onClick={() => {
                            setReplacePlan(plan);
                            setRealPoInput(plan.po_reference || '');
                            setReplaceReason('');
                            setReplaceErr(null);
                          }}
                          className="owui-btn-secondary text-[11px] py-1.5 px-2.5"
                          title="แก้ไขเลข PO/SO จริง (เฉพาะ Admin)"
                        >
                          <Replace className="w-3 h-3" />
                        </button>
                      )}
                      {canUpdate && (
                        <button
                          type="button"
                          onClick={() => openEditModal(plan)}
                          className="owui-btn-secondary text-[11px] py-1.5 px-2.5"
                          title="แก้ไขสูตร / วัสดุในแผน"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* RM / PK / FG Strips */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    <div className="rounded-xl bg-neutral-50 dark:bg-[#171717] border border-neutral-200/70 dark:border-white/[0.06] px-3 py-2 flex items-center justify-between">
                      <div className="flex items-center gap-1.5 text-xs font-medium">
                        <FlaskConical className="w-3.5 h-3.5 text-sky-500" />
                        <span>RM (วัตถุดิบ)</span>
                      </div>
                      <span
                        className={`text-xs font-semibold tabular-nums ${
                          plan.rm_total_count === 0
                            ? 'text-neutral-400'
                            : plan.rm_ready
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {plan.rm_total_count === 0
                          ? 'ยังไม่ระบุ'
                          : `${plan.rm_ready_count}/${plan.rm_total_count} พร้อม`}
                      </span>
                    </div>

                    <div className="rounded-xl bg-neutral-50 dark:bg-[#171717] border border-neutral-200/70 dark:border-white/[0.06] px-3 py-2 flex items-center justify-between">
                      <div className="flex items-center gap-1.5 text-xs font-medium">
                        <Package className="w-3.5 h-3.5 text-amber-500" />
                        <span>PK (บรรจุภัณฑ์)</span>
                      </div>
                      <span
                        className={`text-xs font-semibold tabular-nums ${
                          plan.pk_total_count === 0
                            ? 'text-neutral-400'
                            : plan.pk_ready
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {plan.pk_total_count === 0
                          ? 'ยังไม่ระบุ'
                          : `${plan.pk_ready_count}/${plan.pk_total_count} พร้อม`}
                      </span>
                    </div>

                    <div className="rounded-xl bg-neutral-50 dark:bg-[#171717] border border-neutral-200/70 dark:border-white/[0.06] px-3 py-2 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium flex items-center gap-1.5">
                          <Factory className="w-3.5 h-3.5 text-emerald-500" />
                          <span>FG รับเข้าแล้ว</span>
                        </span>
                        <span className="tabular-nums font-semibold">
                          {formatNumber(plan.fg_received_qty)} /{' '}
                          {formatNumber(plan.target_qty)} {plan.product_unit}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-neutral-200/80 dark:bg-white/10 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            plan.over_received_qty > 0
                              ? 'bg-amber-500'
                              : fgPct >= 100
                              ? 'bg-emerald-500'
                              : 'bg-sky-500'
                          }`}
                          style={{ width: `${fgPct}%` }}
                        />
                      </div>
                      {plan.over_received_qty > 0 && (
                        <div className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-700 dark:text-amber-300 tabular-nums">
                          <AlertTriangle className="w-3 h-3" />
                          <span>
                            เกินแผน +{formatNumber(plan.over_received_qty)} (+
                            {formatNumber(plan.over_received_pct)}%)
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Production Progress Strip */}
                  <div className="rounded-xl bg-neutral-50/70 dark:bg-[#171717] border border-neutral-200/60 dark:border-white/[0.06] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span className="text-[11px] font-medium text-neutral-700 dark:text-neutral-200 shrink-0">
                        ความคืบหน้า: {STAGE_LABEL[plan.stage] || plan.stage}
                      </span>
                      <div className="flex-1 max-w-[180px] h-1.5 rounded-full bg-neutral-200/80 dark:bg-white/10 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            plan.progress_pct >= 100 ? 'bg-emerald-500' : 'bg-indigo-500'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(0, plan.progress_pct))}%` }}
                        />
                      </div>
                      <span className="text-[11px] font-semibold tabular-nums text-neutral-700 dark:text-neutral-200 shrink-0">
                        {plan.progress_pct}%
                      </span>
                    </div>
                    {plan.milestones.length > 0 && (
                      <div className="text-[11px] text-neutral-500 truncate max-w-sm">
                        ล่าสุด: {plan.milestones[0].title}
                        {plan.milestones[0].milestone_date
                          ? ` (${formatDate(plan.milestones[0].milestone_date)})`
                          : ''}
                      </div>
                    )}
                  </div>
                </div>

                {/* Expand Toggle */}
                <button
                  type="button"
                  onClick={() =>
                    setExpandedIds((prev) => ({ ...prev, [plan.id]: !prev[plan.id] }))
                  }
                  className="w-full px-4 py-2 border-t border-neutral-200/70 dark:border-white/[0.06] bg-neutral-50/70 dark:bg-[#171717] flex items-center justify-between text-xs text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100/80 dark:hover:bg-white/[0.04] transition-colors"
                >
                  <span>
                    รายละเอียด RM / PK ({plan.materials.length} รายการ)
                    {plan.shortage_count > 0 && (
                      <span className="ml-2 text-red-600 dark:text-red-400 font-medium">
                        · ขาด {plan.shortage_count} รายการ
                      </span>
                    )}
                  </span>
                  {expanded ? (
                    <ChevronUp className="w-4 h-4 text-neutral-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-neutral-400" />
                  )}
                </button>

                {expanded && (
                  <div className="p-4 space-y-4 border-t border-neutral-200/70 dark:border-white/[0.06]">
                    {plan.materials.length === 0 ? (
                      <div className="text-center py-4 text-xs text-neutral-400">
                        ยังไม่ได้ผูกสูตร RM / PK สำหรับแผนนี้ — กดไอคอนแก้ไขเพื่อเพิ่มวัสดุ
                      </div>
                    ) : (
                      <>
                        {renderMaterialTable(
                          rmItems,
                          'วัตถุดิบ (RM / BULK)',
                          <FlaskConical className="w-3.5 h-3.5 text-sky-500" />
                        )}
                        {renderMaterialTable(
                          pkItems,
                          'บรรจุภัณฑ์ (PK)',
                          <Package className="w-3.5 h-3.5 text-amber-500" />
                        )}
                      </>
                    )}
                    {plan.note && (
                      <div className="text-xs text-neutral-500">
                        หมายเหตุ: {plan.note}
                      </div>
                    )}

                    {/* Timeline ความคืบหน้า & ประวัติ PO */}
                    <div className="space-y-2 pt-2 border-t border-neutral-200/70 dark:border-white/[0.06]">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                        <Clock className="w-3.5 h-3.5 text-indigo-500" />
                        <span>Timeline ความคืบหน้า & ประวัติ PO ({plan.milestones.length})</span>
                      </div>
                      {plan.milestones.length === 0 ? (
                        <div className="text-xs text-neutral-400">ยังไม่มีบันทึกความคืบหน้า</div>
                      ) : (
                        <div className="space-y-1.5">
                          {plan.milestones.map((ms) => (
                            <div
                              key={ms.id}
                              className="rounded-lg bg-neutral-50 dark:bg-[#171717] border border-neutral-200/70 dark:border-white/[0.06] px-3 py-2 flex flex-wrap items-start justify-between gap-2 text-xs"
                            >
                              <div className="space-y-0.5 min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-medium text-neutral-900 dark:text-neutral-100">
                                    {ms.title}
                                  </span>
                                  {ms.stage && (
                                    <span className="px-1.5 py-0.5 rounded bg-neutral-200/70 dark:bg-white/10 text-[10px] text-neutral-600 dark:text-neutral-300">
                                      {STAGE_LABEL[ms.stage] || ms.stage}
                                    </span>
                                  )}
                                  {ms.qty !== null && ms.qty !== undefined && (
                                    <span className="font-mono text-[10px] text-sky-600 dark:text-sky-400 tabular-nums">
                                      จำนวน {formatNumber(ms.qty)}
                                    </span>
                                  )}
                                </div>
                                {ms.note && (
                                  <div className="text-[11px] text-neutral-500">{ms.note}</div>
                                )}
                              </div>
                              <div className="text-[10px] text-neutral-400 whitespace-nowrap shrink-0">
                                {ms.milestone_date ? formatDate(ms.milestone_date) : '-'} · {ms.created_by_name}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Plan Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editingPlan
            ? `แก้ไขแผนการผลิต · ${editingPlan.order_no}`
            : 'สร้างแผนการผลิตใหม่ (RM / PK / FG)'
        }
        subtitle="ระบบดึงสูตร BOM อัตโนมัติและคำนวณยอด RM (ทศนิยม 4 ตำแหน่ง) / PK (ปัดขึ้นจำนวนเต็ม)"
        maxWidth="max-w-4xl"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="owui-btn-secondary text-xs"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              disabled={saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
              className="owui-btn-primary text-xs px-5"
            >
              {saveMutation.isPending && (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              )}
              <span>{editingPlan ? 'บันทึกการแก้ไข' : 'สร้างแผนการผลิต'}</span>
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          {modalErr && (
            <div className="flex items-center gap-2 rounded-xl bg-red-500/10 border border-red-500/25 px-3.5 py-2.5 text-xs text-red-600 dark:text-red-400">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{modalErr}</span>
            </div>
          )}

          {/* Step 1: FG Plan Info */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <label className="text-[11px] text-neutral-500">
                  ลูกค้า / แบรนด์ *
                </label>
                {!editingPlan && (
                  <label className="inline-flex items-center gap-1.5 text-[10px] text-amber-700 dark:text-amber-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={isDummyClient}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setIsDummyClient(checked);
                        if (checked) {
                          setClientId('');
                          setClientOnlyFg(false);
                        }
                      }}
                      className="rounded"
                    />
                    <span>ใช้ลูกค้า Dummy ชั่วคราว</span>
                  </label>
                )}
              </div>
              <SearchableSelect
                disabled={Boolean(editingPlan) || isDummyClient}
                items={realClients}
                value={isDummyClient ? '' : clientId}
                placeholder={
                  isDummyClient
                    ? 'DCLI-WAIT · รอลูกค้า / แบรนด์ (Dummy)'
                    : 'พิมพ์รหัส / ชื่อลูกค้า...'
                }
                getKey={(c) => String(c.id)}
                getDisplayLabel={(c) => `${c.code} · ${c.name}`}
                getSearchFields={(c) => [c.code, c.name, c.contact_name, c.channels]}
                getExactKeys={(c) => [c.code, c.name]}
                onChange={(key) => {
                  setClientId(key);
                  if (!key) setClientOnlyFg(false);
                }}
                renderOption={(c) => (
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium text-neutral-900 dark:text-neutral-100 truncate">
                        {c.name}
                      </div>
                      {c.contact_name && (
                        <div className="text-[10px] text-neutral-400 truncate">
                          {c.contact_name}
                        </div>
                      )}
                    </div>
                    <span className="font-mono text-[10px] text-neutral-500 shrink-0">
                      {c.code}
                    </span>
                  </div>
                )}
              />
            </div>

            <div className="md:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <label className="text-[11px] text-neutral-500">
                  สินค้า FG ที่ต้องการผลิต *
                </label>
                {!editingPlan && clientId && clientFgCount > 0 && (
                  <label className="inline-flex items-center gap-1.5 text-[10px] text-sky-700 dark:text-sky-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={clientOnlyFg}
                      onChange={(e) => setClientOnlyFg(e.target.checked)}
                      className="rounded"
                    />
                    <span>เฉพาะสินค้าแบรนด์นี้ ({clientFgCount})</span>
                  </label>
                )}
              </div>
              <div className="flex gap-2">
                <SearchableSelect
                  className="flex-1"
                  disabled={Boolean(editingPlan)}
                  items={displayedFgProducts}
                  value={productId}
                  placeholder="พิมพ์ SKU / บาร์โค้ด / ชื่อย่อ / ชื่อสินค้า FG..."
                  getKey={(p) => String(p.id)}
                  getDisplayLabel={(p) =>
                    `${p.sku} — ${p.nickname ? `[${p.nickname}] ` : ''}${p.name}`
                  }
                  getSearchFields={(p) => [
                    p.sku,
                    p.barcode,
                    p.alt_codes,
                    p.nickname,
                    p.thai_name,
                    p.name,
                    p.client_name,
                    p.unit,
                  ]}
                  getExactKeys={(p) => [
                    p.sku,
                    p.barcode,
                    p.nickname,
                    ...splitAltCodes(p.alt_codes),
                  ]}
                  priorityPredicate={
                    clientId
                      ? (p) => p.client_id === Number(clientId)
                      : undefined
                  }
                  onChange={(key, item) => {
                    setProductId(key);
                    if (!editingPlan && !isDummyClient && item && !clientId && item.client_id) {
                      setClientId(String(item.client_id));
                    }
                  }}
                  renderOption={(p) => {
                    const isSameClient =
                      Boolean(clientId) && p.client_id === Number(clientId);
                    return (
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[11px] font-semibold text-neutral-900 dark:text-neutral-100">
                              {p.sku}
                            </span>
                            {p.nickname && (
                              <span className="px-1.5 py-0.5 rounded bg-neutral-200/70 dark:bg-white/10 text-[10px] text-neutral-700 dark:text-neutral-200">
                                {p.nickname}
                              </span>
                            )}
                            {isSameClient && (
                              <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-[10px] font-medium text-sky-700 dark:text-sky-300">
                                แบรนด์นี้
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-neutral-600 dark:text-neutral-300 truncate">
                            {p.name}
                          </div>
                          {p.client_name && (
                            <div className="text-[10px] text-neutral-400 truncate">
                              ลูกค้า: {p.client_name}
                            </div>
                          )}
                        </div>
                        <div className="text-right shrink-0 space-y-0.5">
                          <span
                            className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-medium ${
                              p.component_count > 0
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                                : 'bg-neutral-200/70 text-neutral-500 dark:bg-white/10 dark:text-neutral-400'
                            }`}
                          >
                            {p.component_count > 0
                              ? `BOM ${p.component_count}`
                              : 'ไม่มี BOM'}
                          </span>
                          <div className="text-[10px] text-neutral-400">{p.unit}</div>
                        </div>
                      </div>
                    );
                  }}
                />
                {productId && (
                  <button
                    type="button"
                    disabled={bomLoading}
                    onClick={() => void loadBomPreview(productId, targetQty)}
                    className="owui-btn-secondary text-xs shrink-0"
                    title="ดึงรายการวัสดุจาก BOM ล่าสุด"
                  >
                    {bomLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>ดึงจาก BOM</span>
                  </button>
                )}
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-neutral-500 mb-1">
                จำนวนเป้าหมาย FG *
              </label>
              <input
                type="number"
                min="1"
                step="1"
                disabled={Boolean(editingPlan) && !isAdmin}
                value={targetQty}
                onChange={(e) => setTargetQty(e.target.value)}
                className="owui-input text-xs tabular-nums"
              />
            </div>

            <div>
              <label className="block text-[11px] text-neutral-500 mb-1">
                เพดานรับ FG เกินแผน (%)
              </label>
              <input
                type="number"
                min="0"
                max="100"
                step="0.5"
                disabled={Boolean(editingPlan) && !isAdmin}
                value={overReceivePct}
                onChange={(e) => setOverReceivePct(e.target.value)}
                className="owui-input text-xs tabular-nums"
              />
            </div>

            <div>
              <label className="block text-[11px] text-neutral-500 mb-1">
                ความเร่งด่วน
              </label>
              <select
                disabled={Boolean(editingPlan) && !isAdmin}
                value={priority}
                onChange={(e) => setPriority(e.target.value as OrderPriority)}
                className="owui-input text-xs"
              >
                <option value="NORMAL">ปกติ</option>
                <option value="HIGH">ด่วน</option>
                <option value="URGENT">ด่วนมาก</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-neutral-500 mb-1">
                วันที่เริ่มผลิต
              </label>
              <input
                type="date"
                value={plannedStartDate}
                onChange={(e) => setPlannedStartDate(e.target.value)}
                className="owui-input text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] text-neutral-500 mb-1">
                วันกำหนดส่ง
              </label>
              <input
                type="date"
                disabled={Boolean(editingPlan) && !isAdmin}
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="owui-input text-xs"
              />
            </div>

            <div className="md:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <label className="text-[11px] text-neutral-500">
                  {isDummyPo ? 'เลข Dummy PO / SO ชั่วคราว *' : 'อ้างอิง PO / SO จาก ERP *'}
                </label>
                {!editingPlan && (
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={isDummyPo}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setIsDummyPo(checked);
                        if (checked) {
                          void fetchNextDummyPo(dummyPrefix);
                        } else if (poReference.startsWith('DPO-') || poReference.startsWith('DSO-')) {
                          setPoReference('');
                        }
                      }}
                      className="rounded"
                    />
                    <span>ใช้เลข Dummy PO/SO ชั่วคราว (กรณี ERP ออกไม่ทัน)</span>
                  </label>
                )}
              </div>
              <div className="flex gap-2">
                {!editingPlan && isDummyPo && (
                  <select
                    value={dummyPrefix}
                    onChange={(e) => {
                      const nextPfx = e.target.value as 'DPO' | 'DSO';
                      setDummyPrefix(nextPfx);
                      void fetchNextDummyPo(nextPfx);
                    }}
                    className="owui-input text-xs font-mono w-24 shrink-0"
                  >
                    <option value="DPO">DPO</option>
                    <option value="DSO">DSO</option>
                  </select>
                )}
                <input
                  type="text"
                  disabled={Boolean(editingPlan) && !isAdmin}
                  value={poReference}
                  onChange={(e) => setPoReference(e.target.value)}
                  placeholder={isDummyPo ? 'DPO-202612-0001' : 'เช่น PO-202612-0001'}
                  className="owui-input text-xs font-mono flex-1"
                />
                {!editingPlan && isDummyPo && (
                  <button
                    type="button"
                    disabled={dummyLoading}
                    onClick={() => void fetchNextDummyPo(dummyPrefix)}
                    className="owui-btn-secondary text-xs shrink-0"
                    title="สร้างเลข Dummy ถัดไป"
                  >
                    {dummyLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
              </div>
            </div>

            <div className="md:col-span-3">
              <label className="block text-[11px] text-neutral-500 mb-1">
                หมายเหตุแผนผลิต
              </label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="ข้อกำหนดพิเศษ / รายละเอียดการบรรจุ..."
                className="owui-input text-xs"
              />
            </div>
          </div>

          {bomLoading ? (
            <div className="py-6 flex items-center justify-center gap-2 text-xs text-neutral-500">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>กำลังดึงสูตร BOM และเช็กสต็อกพร้อมใช้...</span>
            </div>
          ) : (
            <>
              {renderDraftSection(
                draftRmRows,
                'RM',
                'วัตถุดิบ (RM / BULK)',
                rmProducts,
                addRmId,
                setAddRmId
              )}
              {renderDraftSection(
                draftPkRows,
                'PK',
                'บรรจุภัณฑ์ (PK)',
                pkProducts,
                addPkId,
                setAddPkId
              )}
            </>
          )}
        </div>
      </Modal>

      {/* Replace Dummy / Edit Real PO Modal */}
      <Modal
        open={replacePlan !== null}
        onClose={() => setReplacePlan(null)}
        title={
          replacePlan?.is_dummy_po
            ? `ใส่เลข PO/SO จริง · ${replacePlan?.order_no}`
            : `แก้ไขเลข PO/SO จริง · ${replacePlan?.order_no}`
        }
        subtitle="ระบบจะเก็บเลข Dummy เดิมไว้ตรวจสอบย้อนหลัง และบันทึก Timeline + Audit Log อัตโนมัติ"
        maxWidth="max-w-md"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setReplacePlan(null)}
              className="owui-btn-secondary text-xs"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              disabled={replacePoMutation.isPending}
              onClick={() => replacePoMutation.mutate()}
              className="owui-btn-primary text-xs px-5"
            >
              {replacePoMutation.isPending && (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              )}
              <span>บันทึกเลข PO/SO</span>
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          {replaceErr && (
            <div className="flex items-center gap-2 rounded-xl bg-red-500/10 border border-red-500/25 px-3 py-2 text-xs text-red-600 dark:text-red-400">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{replaceErr}</span>
            </div>
          )}
          <div className="rounded-xl bg-neutral-50 dark:bg-[#171717] border border-neutral-200/70 dark:border-white/[0.07] px-3 py-2 text-xs">
            เลขปัจจุบัน:{' '}
            <span className="font-mono font-semibold">{replacePlan?.po_reference || '-'}</span>
          </div>
          <div>
            <label className="block text-[11px] text-neutral-500 mb-1">
              เลข PO / SO จริงจาก ERP *
            </label>
            <input
              type="text"
              value={realPoInput}
              onChange={(e) => setRealPoInput(e.target.value)}
              placeholder="ห้ามขึ้นต้นด้วย DPO- / DSO-"
              className="owui-input text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] text-neutral-500 mb-1">
              เหตุผล{replacePlan && !replacePlan.is_dummy_po ? ' * (บังคับสำหรับ Admin)' : ' (ไม่บังคับ)'}
            </label>
            <input
              type="text"
              value={replaceReason}
              onChange={(e) => setReplaceReason(e.target.value)}
              placeholder="เช่น ERP ออกเลขเรียบร้อยแล้ว..."
              className="owui-input text-xs"
            />
          </div>
        </div>
      </Modal>

      {/* Replace Dummy Client Modal */}
      <Modal
        open={replaceClientPlan !== null}
        onClose={() => setReplaceClientPlan(null)}
        title={
          replaceClientPlan?.is_dummy_client
            ? `ระบุลูกค้าจริง · ${replaceClientPlan?.order_no}`
            : `เปลี่ยนลูกค้า / แบรนด์ · ${replaceClientPlan?.order_no}`
        }
        subtitle="ระบบจะบันทึก Timeline และ Audit Log การเปลี่ยนลูกค้าอัตโนมัติ"
        maxWidth="max-w-md"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setReplaceClientPlan(null)}
              className="owui-btn-secondary text-xs"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              disabled={replaceClientMutation.isPending}
              onClick={() => replaceClientMutation.mutate()}
              className="owui-btn-primary text-xs px-5"
            >
              {replaceClientMutation.isPending && (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              )}
              <span>บันทึกลูกค้า</span>
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          {replaceClientErr && (
            <div className="flex items-center gap-2 rounded-xl bg-red-500/10 border border-red-500/25 px-3 py-2 text-xs text-red-600 dark:text-red-400">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{replaceClientErr}</span>
            </div>
          )}
          <div className="rounded-xl bg-neutral-50 dark:bg-[#171717] border border-neutral-200/70 dark:border-white/[0.07] px-3 py-2 text-xs">
            ลูกค้าปัจจุบัน:{' '}
            <span className="font-medium">{replaceClientPlan?.client_name || '-'}</span>
          </div>
          <div>
            <label className="block text-[11px] text-neutral-500 mb-1">
              ลูกค้า / แบรนด์จริง *
            </label>
            <SearchableSelect
              items={realClients}
              value={newClientId}
              placeholder="พิมพ์รหัส / ชื่อลูกค้า..."
              getKey={(c) => String(c.id)}
              getDisplayLabel={(c) => `${c.code} · ${c.name}`}
              getSearchFields={(c) => [c.code, c.name, c.contact_name, c.channels]}
              getExactKeys={(c) => [c.code, c.name]}
              onChange={(key) => setNewClientId(key)}
              renderOption={(c) => (
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium truncate">{c.name}</span>
                  <span className="font-mono text-[10px] text-neutral-500 shrink-0">
                    {c.code}
                  </span>
                </div>
              )}
            />
          </div>
          <div>
            <label className="block text-[11px] text-neutral-500 mb-1">
              เหตุผล{replaceClientPlan && !replaceClientPlan.is_dummy_client ? ' * (บังคับสำหรับ Admin)' : ' (ไม่บังคับ)'}
            </label>
            <input
              type="text"
              value={replaceClientReason}
              onChange={(e) => setReplaceClientReason(e.target.value)}
              placeholder="เช่น ฝ่ายขายแจ้งชื่อแบรนด์จริงแล้ว..."
              className="owui-input text-xs"
            />
          </div>
        </div>
      </Modal>

      {/* Update Progress / Milestone Modal */}
      <Modal
        open={progressPlan !== null}
        onClose={() => setProgressPlan(null)}
        title={`อัปเดตความคืบหน้า · ${progressPlan?.order_no}`}
        subtitle="บันทึกขั้นตอนการผลิตและอัปเดตแถบเปอร์เซ็นต์ Progress ของแผน"
        maxWidth="max-w-lg"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setProgressPlan(null)}
              className="owui-btn-secondary text-xs"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              disabled={progressMutation.isPending}
              onClick={() => progressMutation.mutate()}
              className="owui-btn-primary text-xs px-5"
            >
              {progressMutation.isPending && (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              )}
              <span>บันทึกความคืบหน้า</span>
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          {progErr && (
            <div className="flex items-center gap-2 rounded-xl bg-red-500/10 border border-red-500/25 px-3 py-2 text-xs text-red-600 dark:text-red-400">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{progErr}</span>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-neutral-500 mb-1">
                ขั้นตอนการผลิต (Stage)
              </label>
              <select
                value={progStage}
                onChange={(e) => setProgStage(e.target.value as OrderStage)}
                className="owui-input text-xs"
              >
                {STAGE_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {STAGE_LABEL[st] || st}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-neutral-500 mb-1">
                วันที่บันทึก
              </label>
              <input
                type="date"
                value={progDate}
                onChange={(e) => setProgDate(e.target.value)}
                className="owui-input text-xs"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-[11px] text-neutral-500">
              หัวข้อความคืบหน้า *
            </label>
            <input
              type="text"
              value={progTitle}
              onChange={(e) => setProgTitle(e.target.value)}
              placeholder="เช่น ชั่งสารเสร็จเรียบร้อย / ส่งตรวจ Micro QC"
              className="owui-input text-xs"
            />
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {PROGRESS_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setProgTitle(preset)}
                  className="px-2 py-0.5 rounded-lg text-[10px] bg-neutral-100 hover:bg-neutral-200 text-neutral-600 dark:bg-white/[0.06] dark:text-neutral-300"
                >
                  + {preset}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-neutral-500 mb-1">
                จำนวนที่ทำได้ (ถ้ามี)
              </label>
              <input
                type="number"
                min="0"
                step="1"
                value={progQty}
                onChange={(e) => setProgQty(e.target.value)}
                placeholder="เช่น 500"
                className="owui-input text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] text-neutral-500 mb-1">
                หมายเหตุ
              </label>
              <input
                type="text"
                value={progNote}
                onChange={(e) => setProgNote(e.target.value)}
                placeholder="รายละเอียดเพิ่มเติม..."
                className="owui-input text-xs"
              />
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default ProductionPlansPage;

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  MapPin,
  Minus,
  Plus,
  ScanLine,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { apiFetch } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import type {
  InboundJobOption,
  InboundOrderDetail,
  InboundOrderLine,
  InboundOrderListResponse,
  InboundReceiveType,
  InboundScanResolveResponse,
  InboundSourceMode,
  InboundStatus,
  Product,
  Supplier,
  Warehouse,
} from '../../types';
import {
  formatNumber,
  formatPackBreakdown,
  formatQtyPrecisionError,
  getEffectiveQtyDecimals,
  isValidQtyDecimals,
  qtyStepForDecimals,
} from '../../utils/format';
import {
  parseScanPayload,
  playScanFeedback,
  type ScanUnitCode,
} from '../../utils/scanParser';

const RECEIVE_TYPE_PILLS: Array<{ value: InboundReceiveType; label: string }> = [
  { value: 'FG', label: 'FG' },
  { value: 'RM', label: 'RM' },
  { value: 'PKG', label: 'PK' },
];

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
    cls: 'bg-red-500/15 text-red-700 dark:text-red-400',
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
  return `pda-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

const round4 = (n: number) => Math.round(n * 10000) / 10000;

function displayItemType(raw: string): string {
  const up = (raw || '').trim().toUpperCase();
  return up === 'PKG' ? 'PK' : up || '-';
}

interface UnitOption {
  code: ScanUnitCode;
  label: string;
  multiplier: number;
}

function buildUnitOptions(p: {
  unit: string;
  units_per_box?: number | null;
  box_unit_name?: string | null;
  boxes_per_carton?: number | null;
  carton_unit_name?: string | null;
  cartons_per_pallet?: number | null;
  pallet_unit_name?: string | null;
}): UnitOption[] {
  const opts: UnitOption[] = [{ code: 'BASE', label: p.unit || 'PCS', multiplier: 1 }];
  const perBox = p.units_per_box && p.units_per_box > 0 ? p.units_per_box : 0;
  if (perBox > 0) {
    opts.push({
      code: 'BOX',
      label: (p.box_unit_name || 'กล่อง').trim() || 'กล่อง',
      multiplier: perBox,
    });
    const bpc = p.boxes_per_carton && p.boxes_per_carton > 0 ? p.boxes_per_carton : 0;
    if (bpc > 0) {
      const perCarton = perBox * bpc;
      opts.push({
        code: 'CTN',
        label: (p.carton_unit_name || 'ลัง').trim() || 'ลัง',
        multiplier: perCarton,
      });
      const cpp = p.cartons_per_pallet && p.cartons_per_pallet > 0 ? p.cartons_per_pallet : 0;
      if (cpp > 0) {
        opts.push({
          code: 'PLT',
          label: (p.pallet_unit_name || 'เลท').trim() || 'เลท',
          multiplier: perCarton * cpp,
        });
      }
    }
  }
  return opts;
}

interface FeedbackState {
  level: 'ok' | 'warn' | 'error';
  text: string;
}

interface DraftLine {
  product_id: number;
  sku: string;
  product_name: string;
  item_type: string;
  unit: string;
  qty_decimals: number | null;
  units_per_box: number | null;
  boxes_per_carton: number | null;
  box_unit_name: string;
  carton_unit_name: string;
  cartons_per_pallet: number | null;
  pallet_unit_name: string;
  ordered_qty: number;
  unit_price: number;
}

interface LineReceiveDraft {
  lineId: number;
  qtyInput: string;
  lotNumber: string;
  mfgDate: string;
  expiryDate: string;
  note?: string;
  unitCode: ScanUnitCode;
  requestId: string;
}

interface UndoEntry {
  lineId: number;
  prevQtyInput: string;
  prevLot: string;
  prevMfg: string;
  prevExp: string;
  label: string;
}

/* Optional inline camera barcode scanner fallback */
interface CameraOverlayProps {
  onDetect: (raw: string) => void;
  onClose: () => void;
}

const CameraScanOverlay: React.FC<CameraOverlayProps> = ({ onDetect, onClose }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [camError, setCamError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let stream: MediaStream | null = null;
    let timerId: number | null = null;

    const DetectorCtor = (
      window as unknown as {
        BarcodeDetector?: new (opts?: { formats?: string[] }) => {
          detect: (src: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
        };
      }
    ).BarcodeDetector;

    if (!DetectorCtor) {
      setCamError('เบราว์เซอร์นี้ไม่รองรับการอ่านบาร์โค้ดผ่านกล้อง กรุณาใช้หัวสแกนเครื่อง EOB');
      return;
    }

    const start = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        const detector = new DetectorCtor({
          formats: ['qr_code', 'code_128', 'code_39', 'ean_13', 'ean_8', 'upc_a'],
        });
        const tick = async () => {
          if (!active || !videoRef.current) return;
          try {
            const results = await detector.detect(videoRef.current);
            const val = results?.[0]?.rawValue?.trim();
            if (val) {
              active = false;
              stream?.getTracks().forEach((t) => t.stop());
              onDetect(val);
              return;
            }
          } catch {
            // Keep scanning frame
          }
          if (active) {
            timerId = window.setTimeout(() => void tick(), 220);
          }
        };
        void tick();
      } catch {
        setCamError('เปิดกล้องไม่สำเร็จ กรุณาอนุญาตสิทธิ์กล้องหรือใช้หัวสแกน EOB');
      }
    };

    void start();
    return () => {
      active = false;
      if (timerId !== null) window.clearTimeout(timerId);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onDetect]);

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl bg-neutral-900 text-white overflow-hidden border border-white/15">
        <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-white/10">
          <div className="flex items-center gap-2 text-xs font-medium">
            <Camera className="w-4 h-4 text-emerald-400" />
            <span>สแกนด้วยกล้อง</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดกล้อง"
            className="h-8 w-8 rounded-lg flex items-center justify-center hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {camError ? (
          <div className="p-5 text-center space-y-3">
            <AlertTriangle className="w-7 h-7 text-amber-400 mx-auto" />
            <p className="text-xs text-neutral-300 leading-relaxed">{camError}</p>
            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-xl bg-white text-neutral-900 py-2.5 text-xs font-semibold"
            >
              ปิดหน้าต่าง
            </button>
          </div>
        ) : (
          <div className="relative aspect-[4/3] bg-black">
            <video
              ref={videoRef}
              playsInline
              muted
              className="w-full h-full object-cover"
            />
            <div className="pointer-events-none absolute inset-6 border-2 border-emerald-400/80 rounded-xl" />
          </div>
        )}
      </div>
    </div>
  );
};

export const PdaReceivingPage: React.FC = () => {
  const { orderId } = useParams<{ orderId?: string }>();
  const parsedOrderId = orderId ? Number(orderId) : null;
  const isDetailMode = Boolean(parsedOrderId && Number.isFinite(parsedOrderId) && parsedOrderId > 0);

  if (isDetailMode && parsedOrderId) {
    return <PdaReceiveDetailView key={parsedOrderId} orderId={parsedOrderId} />;
  }
  return <PdaReceiveListView />;
};

/* ============================================================================
 * Screen 1 — Order List + Scan Open + Scan-to-Create
 * ============================================================================ */
const PdaReceiveListView: React.FC = () => {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { can } = useAuth();
  const { theme } = useTheme();
  const isBlue = theme === 'blue';
  const canCreate = can('receiving', 'create');

  const [receiveType, setReceiveType] = useState<InboundReceiveType>('FG');
  const [tab, setTab] = useState<'open' | 'today'>('open');
  const [searchText, setSearchText] = useState('');
  const [scanText, setScanText] = useState('');
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [showCamera, setShowCamera] = useState(false);
  const [createMode, setCreateMode] = useState(false);

  // Create view states
  const [sourceMode, setSourceMode] = useState<InboundSourceMode>('PRODUCTION');
  const [warehouseId, setWarehouseId] = useState<number>(0);
  const [supplierId, setSupplierId] = useState<number>(0);
  const [productionOrderId, setProductionOrderId] = useState<number>(0);
  const [referenceNo, setReferenceNo] = useState('');
  const [supplierDocNo, setSupplierDocNo] = useState('');
  const [createRequestId, setCreateRequestId] = useState(makeUuid());
  const [draftLines, setDraftLines] = useState<DraftLine[]>([]);
  const [createUnitCode, setCreateUnitCode] = useState<ScanUnitCode>('BASE');

  const scanInputRef = useRef<HTMLInputElement>(null);
  const lastScanRef = useRef<{ raw: string; ts: number }>({ raw: '', ts: 0 });

  useEffect(() => {
    setSourceMode(receiveType === 'FG' ? 'PRODUCTION' : 'EXISTING_PO');
  }, [receiveType]);

  const { data: listResp, isFetching } = useQuery({
    queryKey: ['pda-inbound-list', receiveType, tab, searchText],
    queryFn: () => {
      const sp = new URLSearchParams({
        receive_type: receiveType,
        tab,
        page: '1',
        page_size: '30',
      });
      if (searchText.trim()) sp.set('q', searchText.trim());
      return apiFetch<InboundOrderListResponse>(`/api/inbound/orders?${sp.toString()}`);
    },
  });

  const { data: warehouses = [] } = useQuery({
    queryKey: ['warehouses-active'],
    queryFn: () => apiFetch<Warehouse[]>('/api/warehouses?active_only=true'),
    enabled: createMode,
  });

  const { data: suppliers = [] } = useQuery({
    queryKey: ['suppliers-active'],
    queryFn: () => apiFetch<Supplier[]>('/api/suppliers?active_only=true'),
    enabled: createMode && sourceMode !== 'PRODUCTION',
  });

  const { data: jobOptions = [] } = useQuery({
    queryKey: ['inbound-job-options'],
    queryFn: () => apiFetch<InboundJobOption[]>('/api/inbound/job-options'),
    enabled: createMode,
  });

  useEffect(() => {
    if (createMode && warehouses.length > 0 && !warehouseId) {
      setWarehouseId(warehouses[0].id);
    }
  }, [createMode, warehouses, warehouseId]);

  const resolveMutation = useMutation({
    mutationFn: (payload: {
      raw_code: string;
      warehouse_id?: number;
      receive_type?: InboundReceiveType;
    }) =>
      apiFetch<InboundScanResolveResponse>('/api/inbound/scan-resolve', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  });

  const createOrderMutation = useMutation({
    mutationFn: () =>
      apiFetch<InboundOrderDetail>('/api/inbound/orders', {
        method: 'POST',
        body: JSON.stringify({
          request_id: createRequestId,
          receive_type: receiveType,
          source_mode: sourceMode,
          warehouse_id: warehouseId,
          supplier_id: sourceMode === 'PRODUCTION' ? null : supplierId || null,
          production_order_id: productionOrderId || null,
          reference_no: sourceMode === 'NEW_PO' ? null : referenceNo.trim() || null,
          supplier_doc_no: supplierDocNo.trim() || null,
          document_date: todayIso(),
          vat_percent: 0,
          lines: draftLines.map((ln) => ({
            product_id: ln.product_id,
            ordered_qty: ln.ordered_qty,
            unit_price: sourceMode === 'PRODUCTION' ? 0 : ln.unit_price,
          })),
        }),
      }),
    onSuccess: (created) => {
      void qc.invalidateQueries({ queryKey: ['pda-inbound-list'] });
      void qc.invalidateQueries({ queryKey: ['inbound-orders'] });
      setCreateRequestId(makeUuid());
      playScanFeedback('ok');
      navigate(`/pda/receiving/${created.id}`);
    },
    onError: (err) => {
      playScanFeedback('error');
      setFeedback({
        level: 'error',
        text: err instanceof Error ? err.message : 'สร้างใบรับไม่สำเร็จ',
      });
    },
  });

  const addProductToDraft = useCallback(
    (product: Product, addQty: number, unitPref?: ScanUnitCode) => {
      const units = buildUnitOptions(product);
      const chosen =
        units.find((u) => u.code === (unitPref || createUnitCode)) || units[0];
      const deltaBase = round4(addQty * chosen.multiplier);
      setDraftLines((prev) => {
        const idx = prev.findIndex((l) => l.product_id === product.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = {
            ...next[idx],
            ordered_qty: round4(next[idx].ordered_qty + deltaBase),
          };
          return next;
        }
        return [
          ...prev,
          {
            product_id: product.id,
            sku: product.sku,
            product_name: product.name,
            item_type: product.item_type,
            unit: product.unit,
            qty_decimals: product.qty_decimals ?? null,
            units_per_box: product.units_per_box ?? null,
            boxes_per_carton: product.boxes_per_carton ?? null,
            box_unit_name: product.box_unit_name || 'กล่อง',
            carton_unit_name: product.carton_unit_name || 'ลัง',
            cartons_per_pallet: product.cartons_per_pallet ?? null,
            pallet_unit_name: product.pallet_unit_name || 'เลท',
            ordered_qty: deltaBase,
            unit_price: sourceMode === 'NEW_PO' ? product.cost_price || 0 : 0,
          },
        ];
      });
      playScanFeedback('ok');
      setFeedback({
        level: 'ok',
        text: `+${formatNumber(deltaBase)} ${product.unit} · ${product.sku}`,
      });
    },
    [createUnitCode, sourceMode]
  );

  const handleScanSubmit = useCallback(
    async (rawInput: string) => {
      const trimmed = rawInput.trim().slice(0, 512);
      if (!trimmed) return;
      const now = Date.now();
      if (lastScanRef.current.raw === trimmed && now - lastScanRef.current.ts < 500) {
        return;
      }
      lastScanRef.current = { raw: trimmed, ts: now };

      const parsed = parseScanPayload(trimmed);
      setScanText('');

      if (!parsed.code) return;

      try {
        const res = await resolveMutation.mutateAsync({
          raw_code: parsed.code,
          warehouse_id: createMode && warehouseId ? warehouseId : undefined,
          receive_type: createMode ? receiveType : undefined,
        });

        if (res.match_type === 'ORDER' && res.order_id && !createMode) {
          playScanFeedback('ok');
          navigate(`/pda/receiving/${res.order_id}`);
          return;
        }

        if (res.match_type === 'PRODUCT' && res.product) {
          if (createMode) {
            if (res.category_mismatch) {
              playScanFeedback('error');
              setFeedback({ level: 'error', text: res.message });
              return;
            }
            addProductToDraft(res.product, parsed.qty ?? 1, parsed.unit);
            return;
          }
          setSearchText(res.product.sku);
          playScanFeedback('ok');
          setFeedback({
            level: 'ok',
            text: `กรองสินค้า ${res.product.sku} · ${res.product.name}`,
          });
          return;
        }

        if (res.match_type === 'JOB' && res.production_order_id) {
          if (canCreate) {
            setCreateMode(true);
            setProductionOrderId(res.production_order_id);
            playScanFeedback('warn');
            setFeedback({
              level: 'warn',
              text: `ผูกใบงาน ${res.job_no} แล้ว — ยิงสินค้าเพิ่มรายการ`,
            });
          } else {
            playScanFeedback('error');
            setFeedback({
              level: 'error',
              text: `พบใบงาน ${res.job_no} แต่ยังไม่มีใบรับและคุณไม่มีสิทธิ์สร้างใบรับ`,
            });
          }
          return;
        }

        if (res.match_type === 'NOT_FOUND' && parsed.kind === 'DOC' && parsed.docNo) {
          if (canCreate) {
            setCreateMode(true);
            setReferenceNo(parsed.docNo);
            playScanFeedback('warn');
            setFeedback({
              level: 'warn',
              text: `ยังไม่มีใบรับสำหรับ ${parsed.docNo} — เปิดโหมดสร้างใบรับใหม่แล้ว`,
            });
          } else {
            playScanFeedback('error');
            setFeedback({
              level: 'error',
              text: `ไม่พบใบรับสำหรับ ${parsed.docNo}`,
            });
          }
          return;
        }

        playScanFeedback('error');
        setFeedback({ level: 'error', text: res.message });
      } catch (err) {
        playScanFeedback('error');
        setFeedback({
          level: 'error',
          text: err instanceof Error ? err.message : 'ตรวจสอบรหัสไม่สำเร็จ',
        });
      } finally {
        const activeTag = document.activeElement?.tagName;
        if (activeTag !== 'INPUT' && activeTag !== 'SELECT' && activeTag !== 'TEXTAREA') {
          scanInputRef.current?.focus();
        }
      }
    },
    [
      addProductToDraft,
      canCreate,
      createMode,
      navigate,
      receiveType,
      resolveMutation,
      warehouseId,
    ]
  );

  const orders = listResp?.data || [];
  const feedbackCls =
    feedback?.level === 'ok'
      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
      : feedback?.level === 'warn'
      ? 'bg-amber-500/15 text-amber-800 dark:text-amber-200 border-amber-500/30'
      : 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30';

  const canSubmitCreate =
    canCreate &&
    warehouseId > 0 &&
    draftLines.length > 0 &&
    (sourceMode === 'PRODUCTION'
      ? Boolean(referenceNo.trim() && supplierDocNo.trim())
      : sourceMode === 'NEW_PO'
      ? supplierId > 0 && draftLines.every((l) => l.unit_price > 0)
      : supplierId > 0 &&
        Boolean(referenceNo.trim()) &&
        (receiveType !== 'PKG' || Boolean(supplierDocNo.trim()))) &&
    !createOrderMutation.isPending;

  return (
    <div className="flex-1 flex flex-col">
      {/* Category Pills */}
      <div
        className={`sticky top-11 z-20 px-3 pt-2.5 pb-2 space-y-2 border-b ${
          isBlue
            ? 'bg-[#eef3f9] border-slate-200'
            : 'bg-neutral-50 dark:bg-[#0d0d0d] border-neutral-200/80 dark:border-white/[0.08]'
        }`}
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (createMode) {
                setCreateMode(false);
                setFeedback(null);
              } else {
                navigate('/pda');
              }
            }}
            aria-label="ย้อนกลับ"
            className="h-9 w-9 rounded-xl border border-neutral-200/80 dark:border-white/10 bg-white dark:bg-[#171717] flex items-center justify-center shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <div className="grid grid-cols-3 gap-1 flex-1">
            {RECEIVE_TYPE_PILLS.map((pill) => {
              const active = receiveType === pill.value;
              return (
                <button
                  key={pill.value}
                  type="button"
                  onClick={() => {
                    setReceiveType(pill.value);
                    setDraftLines([]);
                    setSearchText('');
                    setCreateRequestId(makeUuid());
                  }}
                  className={`h-9 rounded-xl text-xs font-semibold transition-colors ${
                    active
                      ? isBlue
                        ? 'bg-[#1a73e8] text-white'
                        : 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950'
                      : 'bg-white dark:bg-[#171717] text-neutral-600 dark:text-neutral-300 border border-neutral-200/80 dark:border-white/10'
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Sticky Scan Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleScanSubmit(scanText);
          }}
          className="flex items-center gap-1.5"
        >
          <div className="relative flex-1">
            <ScanLine className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
            <input
              ref={scanInputRef}
              type="text"
              autoFocus
              maxLength={512}
              value={scanText}
              onChange={(e) => setScanText(e.target.value)}
              placeholder={
                createMode
                  ? 'ยิง SKU / Barcode / QR เพื่อเพิ่มรายการ...'
                  : 'ยิง RCV / PO / MO / สินค้า...'
              }
              className="owui-input pl-9 pr-3 py-2.5 text-sm font-mono bg-white dark:bg-[#171717]"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowCamera(true)}
            aria-label="สแกนด้วยกล้อง"
            className="h-[42px] w-[42px] rounded-xl border border-neutral-200/80 dark:border-white/10 bg-white dark:bg-[#171717] flex items-center justify-center shrink-0"
          >
            <Camera className="w-4 h-4" />
          </button>
        </form>

        {feedback && (
          <div
            className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-medium ${feedbackCls}`}
          >
            <span className="truncate">{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="ปิดข้อความแจ้งเตือน"
              className="shrink-0 opacity-70 hover:opacity-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Main Content */}
      {!createMode ? (
        <div className="flex-1 p-3 pb-24 space-y-2.5">
          {/* Open / Today tabs */}
          <div className="flex items-center gap-2">
            <div className="grid grid-cols-2 gap-1 flex-1 bg-neutral-200/60 dark:bg-white/[0.06] p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setTab('open')}
                className={`py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  tab === 'open'
                    ? 'bg-white dark:bg-[#262626] text-neutral-900 dark:text-white shadow-sm'
                    : 'text-neutral-500 dark:text-neutral-400'
                }`}
              >
                ค้างรับ ({listResp?.tab_counts.open ?? 0})
              </button>
              <button
                type="button"
                onClick={() => setTab('today')}
                className={`py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  tab === 'today'
                    ? 'bg-white dark:bg-[#262626] text-neutral-900 dark:text-white shadow-sm'
                    : 'text-neutral-500 dark:text-neutral-400'
                }`}
              >
                วันนี้ ({listResp?.tab_counts.today ?? 0})
              </button>
            </div>
            {searchText && (
              <button
                type="button"
                onClick={() => setSearchText('')}
                className="owui-btn-secondary text-[11px] py-2 px-2.5 shrink-0"
              >
                ล้างกรอง
              </button>
            )}
          </div>

          {isFetching && orders.length === 0 ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-neutral-500">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>กำลังโหลดใบรับ...</span>
            </div>
          ) : orders.length === 0 ? (
            <div className="owui-card p-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
              ไม่พบใบรับสินค้าในหมวด {displayItemType(receiveType)}
            </div>
          ) : (
            <div className="space-y-2">
              {orders.map((ord) => {
                const badge = STATUS_BADGE[ord.status] || STATUS_BADGE.OPEN;
                const pct =
                  ord.total_ordered_qty > 0
                    ? Math.min(100, Math.round((ord.total_received_qty / ord.total_ordered_qty) * 100))
                    : 0;
                return (
                  <button
                    key={ord.id}
                    type="button"
                    onClick={() => navigate(`/pda/receiving/${ord.id}`)}
                    className="w-full owui-card p-3.5 text-left space-y-2 active:scale-[0.99] transition-transform"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold truncate">
                        {ord.receive_no}
                      </span>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </div>
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                      <span className="font-mono">{ord.reference_no}</span> · {ord.supplier_name}
                    </div>
                    {ord.job_no && (
                      <div className="inline-flex items-center rounded-md bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-sky-700 dark:text-sky-300">
                        Job: {ord.job_no}
                      </div>
                    )}
                    <div className="space-y-1">
                      <div className="h-1.5 w-full rounded-full bg-neutral-200/80 dark:bg-white/10 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            pct >= 100 ? 'bg-emerald-500' : isBlue ? 'bg-[#1a73e8]' : 'bg-sky-500'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-neutral-500 tabular-nums">
                        <span>{ord.warehouse_code} · {ord.total_lines} รายการ</span>
                        <span>
                          รับแล้ว {formatNumber(ord.total_received_qty)} / {formatNumber(ord.total_ordered_qty)}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* Create Mode — 1-column full-screen */
        <div className="flex-1 p-3 pb-24 space-y-3">
          <div className="owui-card p-3.5 space-y-2.5">
            <div className="text-xs font-semibold">
              สร้างใบรับใหม่ ({displayItemType(receiveType)})
            </div>

            {receiveType !== 'FG' && (
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { key: 'EXISTING_PO', label: 'มี PO แล้ว' },
                    { key: 'NEW_PO', label: 'สร้าง PO ใหม่' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => setSourceMode(m.key)}
                    className={`py-2 rounded-xl text-xs font-medium border ${
                      sourceMode === m.key
                        ? isBlue
                          ? 'bg-[#1a73e8] text-white border-[#1a73e8]'
                          : 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950 border-transparent'
                        : 'border-neutral-200 dark:border-white/10'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            )}

            <div className="space-y-2">
              <label className="block">
                <span className="text-[11px] text-neutral-500">คลังรับเข้า</span>
                <select
                  value={warehouseId}
                  onChange={(e) => setWarehouseId(Number(e.target.value))}
                  className="owui-input mt-0.5 text-xs"
                >
                  <option value={0}>เลือกคลัง...</option>
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} — {w.name}
                    </option>
                  ))}
                </select>
              </label>

              {sourceMode !== 'PRODUCTION' && (
                <label className="block">
                  <span className="text-[11px] text-neutral-500">ผู้จำหน่าย (Supplier)</span>
                  <select
                    value={supplierId}
                    onChange={(e) => setSupplierId(Number(e.target.value))}
                    className="owui-input mt-0.5 text-xs"
                  >
                    <option value={0}>เลือกคู่ค้า...</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} · {s.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {sourceMode !== 'NEW_PO' && (
                <label className="block">
                  <span className="text-[11px] text-neutral-500">
                    {sourceMode === 'PRODUCTION' ? 'เลขใบสั่งผลิต (MO)' : 'เลขที่ PO'}
                  </span>
                  <input
                    type="text"
                    value={referenceNo}
                    onChange={(e) => setReferenceNo(e.target.value)}
                    placeholder={sourceMode === 'PRODUCTION' ? 'MO-202612-0001' : 'PO-202612-0001'}
                    className="owui-input mt-0.5 text-xs font-mono"
                  />
                </label>
              )}

              {sourceMode === 'PRODUCTION' && (
                <label className="block">
                  <span className="text-[11px] text-neutral-500">เลขใบส่งจากฝ่ายผลิต *</span>
                  <input
                    type="text"
                    value={supplierDocNo}
                    onChange={(e) => setSupplierDocNo(e.target.value)}
                    placeholder="PD-202612-0001"
                    className="owui-input mt-0.5 text-xs font-mono"
                  />
                </label>
              )}

              {receiveType === 'PKG' && sourceMode === 'EXISTING_PO' && (
                <label className="block">
                  <span className="text-[11px] text-neutral-500">
                    เลขใบส่งสินค้า / ใบกำกับ (PK) *
                  </span>
                  <input
                    type="text"
                    value={supplierDocNo}
                    onChange={(e) => setSupplierDocNo(e.target.value)}
                    placeholder="INV-202612-0001"
                    className="owui-input mt-0.5 text-xs font-mono"
                  />
                </label>
              )}

              <label className="block">
                <span className="text-[11px] text-neutral-500">
                  ผูกใบงาน (Job — ไม่บังคับ)
                </span>
                <select
                  value={productionOrderId}
                  onChange={(e) => setProductionOrderId(Number(e.target.value))}
                  className="owui-input mt-0.5 text-xs"
                >
                  <option value={0}>-- ไม่ผูกใบงาน (สต็อกกลาง) --</option>
                  {jobOptions.map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.order_no} · {j.client_name} · {j.product_sku}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="pt-1 flex items-center justify-between gap-2">
              <span className="text-[11px] text-neutral-500">หน่วยเริ่มต้นเวลายิงเพิ่ม:</span>
              <div className="flex gap-1">
                {(
                  [
                    { code: 'BASE', label: 'ฐาน' },
                    { code: 'BOX', label: 'กล่อง' },
                    { code: 'CTN', label: 'ลัง' },
                    { code: 'PLT', label: 'เลท' },
                  ] as const
                ).map((u) => (
                  <button
                    key={u.code}
                    type="button"
                    onClick={() => setCreateUnitCode(u.code)}
                    className={`px-2 py-1 rounded-lg text-[11px] font-medium border ${
                      createUnitCode === u.code
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                        : 'border-neutral-200 dark:border-white/10 text-neutral-500'
                    }`}
                  >
                    {u.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-semibold px-0.5">
              รายการสินค้าที่สแกน ({draftLines.length})
            </div>
            {draftLines.length === 0 ? (
              <div className="owui-card p-5 text-center text-xs text-neutral-500">
                ยิงบาร์โค้ด / SKU / QR ที่ช่องด้านบนเพื่อเพิ่มรายการ
              </div>
            ) : (
              draftLines.map((ln) => {
                const effDec = getEffectiveQtyDecimals(ln);
                return (
                  <div key={ln.product_id} className="owui-card p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono text-xs font-semibold">{ln.sku}</div>
                        <div className="text-xs text-neutral-600 dark:text-neutral-300 truncate">
                          {ln.product_name}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setDraftLines((prev) =>
                            prev.filter((x) => x.product_id !== ln.product_id)
                          )
                        }
                        aria-label="ลบรายการ"
                        className="h-8 w-8 rounded-lg flex items-center justify-center text-red-500 hover:bg-red-500/10 shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block">
                        <span className="text-[10px] text-neutral-500">
                          จำนวน ({ln.unit})
                        </span>
                        <input
                          type="number"
                          min="0"
                          step={qtyStepForDecimals(effDec)}
                          value={ln.ordered_qty}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            setDraftLines((prev) =>
                              prev.map((x) =>
                                x.product_id === ln.product_id
                                  ? { ...x, ordered_qty: Number.isFinite(v) ? v : 0 }
                                  : x
                              )
                            );
                          }}
                          className="owui-input mt-0.5 text-xs tabular-nums"
                        />
                      </label>
                      {sourceMode === 'NEW_PO' && (
                        <label className="block">
                          <span className="text-[10px] text-neutral-500">ราคา/หน่วย</span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={ln.unit_price}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              setDraftLines((prev) =>
                                prev.map((x) =>
                                  x.product_id === ln.product_id
                                    ? { ...x, unit_price: Number.isFinite(v) ? v : 0 }
                                    : x
                                )
                              );
                            }}
                            className="owui-input mt-0.5 text-xs tabular-nums"
                          />
                        </label>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Sticky Bottom Bar */}
      <div
        className={`fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-lg z-30 p-3 border-t ${
          isBlue
            ? 'bg-white border-slate-200'
            : 'bg-white dark:bg-[#171717] border-neutral-200/80 dark:border-white/[0.08]'
        }`}
      >
        {!createMode ? (
          canCreate ? (
            <button
              type="button"
              onClick={() => {
                setCreateMode(true);
                setFeedback(null);
              }}
              className="owui-btn-primary w-full min-h-[48px] text-sm font-semibold"
            >
              <Plus className="w-4 h-4" />
              <span>สร้างใบรับด้วยสแกน</span>
            </button>
          ) : null
        ) : (
          <button
            type="button"
            disabled={!canSubmitCreate}
            onClick={() => createOrderMutation.mutate()}
            className="owui-btn-primary w-full min-h-[48px] text-sm font-semibold"
          >
            {createOrderMutation.isPending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <CheckCircle2 className="w-4 h-4" />
            )}
            <span>บันทึกใบรับ ({draftLines.length} รายการ)</span>
          </button>
        )}
      </div>

      {showCamera && (
        <CameraScanOverlay
          onClose={() => setShowCamera(false)}
          onDetect={(raw) => {
            setShowCamera(false);
            void handleScanSubmit(raw);
          }}
        />
      )}
    </div>
  );
};

/* ============================================================================
 * Screen 2 — Active Receiving Scanner View
 * ============================================================================ */
const PdaReceiveDetailView: React.FC<{ orderId: number }> = ({ orderId }) => {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user, can } = useAuth();
  const { theme } = useTheme();
  const isBlue = theme === 'blue';
  const canCreate = can('receiving', 'create');
  const draftStorageKey = `whrmk_pda_rcv_${orderId}`;

  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [selectedLineId, setSelectedLineId] = useState<number | null>(null);
  const [locationId, setLocationId] = useState<number>(0);
  const [showLocationPicker, setShowLocationPicker] = useState(false);
  const [showAllLines, setShowAllLines] = useState(false);
  const [showOptionalLot, setShowOptionalLot] = useState(false);
  const [scanMode, setScanMode] = useState<'accumulate' | 'focus'>('accumulate');
  const [scanText, setScanText] = useState('');
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [showCamera, setShowCamera] = useState(false);
  const [drafts, setDrafts] = useState<Record<number, LineReceiveDraft>>(() => {
    try {
      const raw = sessionStorage.getItem(draftStorageKey);
      return raw ? (JSON.parse(raw) as Record<number, LineReceiveDraft>) : {};
    } catch {
      return {};
    }
  });
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);

  const scanInputRef = useRef<HTMLInputElement>(null);
  const qtyInputRef = useRef<HTMLInputElement>(null);
  const lastScanRef = useRef<{ raw: string; ts: number }>({ raw: '', ts: 0 });
  const initializedRef = useRef(false);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem(draftStorageKey, JSON.stringify(drafts));
    } catch {
      // Ignore storage quota errors
    }
  }, [draftStorageKey, drafts]);

  const {
    data: order,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['inbound-order-detail', orderId],
    queryFn: () => apiFetch<InboundOrderDetail>(`/api/inbound/orders/${orderId}`),
  });

  useEffect(() => {
    if (!order || initializedRef.current) return;
    initializedRef.current = true;
    const isWeightType = order.receive_type === 'RM';
    setScanMode(isWeightType ? 'focus' : 'accumulate');
    if (order.staging_locations.length > 0) {
      setLocationId(order.staging_locations[0].id);
    }
    const firstOpen =
      order.lines.find((ln) => ln.remaining_qty > 1e-6) || order.lines[0];
    if (firstOpen) {
      setSelectedLineId(firstOpen.id);
    }
  }, [order]);

  const activeLine: InboundOrderLine | null = useMemo(() => {
    if (!order) return null;
    if (selectedLineId) {
      const found = order.lines.find((l) => l.id === selectedLineId);
      if (found) return found;
    }
    return order.lines.find((l) => l.remaining_qty > 1e-6) || order.lines[0] || null;
  }, [order, selectedLineId]);

  const getDraft = useCallback(
    (line: InboundOrderLine): LineReceiveDraft => {
      const existing = drafts[line.id];
      if (existing) return existing;
      return {
        lineId: line.id,
        qtyInput: '',
        lotNumber: line.production_lot_no || '',
        mfgDate: '',
        expiryDate: '',
        unitCode: 'BASE',
        requestId: makeUuid(),
      };
    },
    [drafts]
  );

  const updateLineDraft = useCallback(
    (line: InboundOrderLine, patch: Partial<LineReceiveDraft>) => {
      setDrafts((prev) => {
        const current: LineReceiveDraft = prev[line.id] || {
          lineId: line.id,
          qtyInput: '',
          lotNumber: line.production_lot_no || '',
          mfgDate: '',
          expiryDate: '',
          unitCode: 'BASE',
          requestId: makeUuid(),
        };
        return { ...prev, [line.id]: { ...current, ...patch } };
      });
    },
    []
  );

  const resolveMutation = useMutation({
    mutationFn: (rawCode: string) =>
      apiFetch<InboundScanResolveResponse>('/api/inbound/scan-resolve', {
        method: 'POST',
        body: JSON.stringify({
          raw_code: rawCode,
          order_id: orderId,
          warehouse_id: order?.warehouse_id,
          receive_type: order?.receive_type,
        }),
      }),
  });

  const receiveMutation = useMutation({
    mutationFn: (payload: {
      request_id: string;
      line_id: number;
      location_id: number;
      quantity: number;
      lot_number?: string;
      mfg_date?: string;
      expiry_date?: string;
      note?: string;
      receive_channel: 'EOB';
    }) =>
      apiFetch<InboundOrderDetail>(`/api/inbound/orders/${orderId}/receive`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: (updated, vars) => {
      void qc.setQueryData(['inbound-order-detail', orderId], updated);
      void qc.invalidateQueries({ queryKey: ['pda-inbound-list'] });
      void qc.invalidateQueries({ queryKey: ['inbound-orders'] });
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[vars.line_id];
        return next;
      });
      setUndoStack((prev) => prev.filter((u) => u.lineId !== vars.line_id));
      playScanFeedback('ok');

      const nextOpen = updated.lines.find(
        (l) => l.remaining_qty > 1e-6 && l.id !== vars.line_id
      );
      if (updated.status === 'COMPLETED') {
        setFeedback({
          level: 'ok',
          text: `ตรวจรับใบ ${updated.receive_no} ครบทุกรายการแล้ว!`,
        });
      } else if (nextOpen) {
        setSelectedLineId(nextOpen.id);
        setFeedback({
          level: 'ok',
          text: `รับเข้าสำเร็จ ${formatNumber(vars.quantity)} · ถัดไป: ${nextOpen.sku}`,
        });
      } else {
        setFeedback({
          level: 'ok',
          text: `รับเข้าสำเร็จ ${formatNumber(vars.quantity)}`,
        });
      }
      window.setTimeout(() => scanInputRef.current?.focus(), 60);
    },
    onError: (err) => {
      playScanFeedback('error');
      setFeedback({
        level: 'error',
        text: err instanceof Error ? err.message : 'ยืนยันรับเข้าไม่สำเร็จ',
      });
    },
  });

  const handleScanSubmit = useCallback(
    async (rawInput: string) => {
      if (!order) return;
      const trimmed = rawInput.trim().slice(0, 512);
      if (!trimmed) return;
      const now = Date.now();
      if (lastScanRef.current.raw === trimmed && now - lastScanRef.current.ts < 500) {
        return;
      }
      lastScanRef.current = { raw: trimmed, ts: now };

      const parsed = parseScanPayload(trimmed);
      setScanText('');
      if (!parsed.code) return;

      try {
        const res = await resolveMutation.mutateAsync(parsed.code);

        if (res.match_type === 'LOCATION' && res.location_id) {
          setLocationId(res.location_id);
          setShowLocationPicker(false);
          playScanFeedback('ok');
          setFeedback({
            level: 'ok',
            text: `เปลี่ยนจุดพักรับเข้าเป็น ${res.bin_code}`,
          });
          return;
        }

        if (res.match_type === 'ORDER' && res.order_id && res.order_id !== order.id) {
          playScanFeedback('ok');
          navigate(`/pda/receiving/${res.order_id}`);
          return;
        }

        if (res.match_type === 'PRODUCT' && res.product) {
          if (!res.matched_line_id) {
            playScanFeedback('error');
            setFeedback({
              level: 'error',
              text: `สินค้า ${res.product.sku} ไม่อยู่ในใบรับ ${order.receive_no}`,
            });
            return;
          }
          const matchedLine = order.lines.find((l) => l.id === res.matched_line_id);
          if (!matchedLine) return;

          setSelectedLineId(matchedLine.id);
          const curDraft = getDraft(matchedLine);
          const units = buildUnitOptions(matchedLine);
          const chosenUnit =
            units.find((u) => u.code === (parsed.unit || curDraft.unitCode)) || units[0];

          const nextLot = parsed.lot || curDraft.lotNumber;
          const nextMfg = parsed.mfgDate || curDraft.mfgDate;
          const nextExp = parsed.expDate || curDraft.expiryDate;

          const lineIsWeight =
            scanMode === 'focus' ||
            matchedLine.item_type === 'RM' ||
            matchedLine.item_type === 'BULK';

          if (lineIsWeight && !parsed.qty) {
            updateLineDraft(matchedLine, {
              lotNumber: nextLot,
              mfgDate: nextMfg,
              expiryDate: nextExp,
              unitCode: chosenUnit.code,
            });
            playScanFeedback('warn');
            setFeedback({
              level: 'warn',
              text: `จับคู่ ${matchedLine.sku} แล้ว — กรุณากรอกน้ำหนักจริง`,
            });
            window.setTimeout(() => qtyInputRef.current?.focus(), 60);
            return;
          }

          const addBaseQty = round4((parsed.qty ?? 1) * chosenUnit.multiplier);
          const curQty = Number(curDraft.qtyInput) || 0;
          const nextQty = round4(curQty + addBaseQty);

          if (order.source_mode !== 'PRODUCTION' && nextQty > matchedLine.remaining_qty + 1e-6) {
            playScanFeedback('error');
            setFeedback({
              level: 'error',
              text: `ยอดเกินค้างรับ! (${formatNumber(nextQty)} > ${formatNumber(
                matchedLine.remaining_qty
              )} ${matchedLine.unit})`,
            });
            return;
          }

          setUndoStack((prev) => [
            ...prev.slice(-19),
            {
              lineId: matchedLine.id,
              prevQtyInput: curDraft.qtyInput,
              prevLot: curDraft.lotNumber,
              prevMfg: curDraft.mfgDate,
              prevExp: curDraft.expiryDate,
              label: `${matchedLine.sku} +${formatNumber(addBaseQty)}`,
            },
          ]);

          updateLineDraft(matchedLine, {
            qtyInput: String(nextQty),
            lotNumber: nextLot,
            mfgDate: nextMfg,
            expiryDate: nextExp,
            unitCode: chosenUnit.code,
          });

          const missingLot = matchedLine.track_lot_expiry && (!nextLot.trim() || !nextExp.trim());
          if (missingLot) {
            playScanFeedback('warn');
            setFeedback({
              level: 'warn',
              text: `+${formatNumber(addBaseQty)} ${matchedLine.unit} · กรุณาระบุ Lot และวันหมดอายุ`,
            });
          } else {
            playScanFeedback('ok');
            setFeedback({
              level: 'ok',
              text: `+${formatNumber(addBaseQty)} ${matchedLine.unit} · ${matchedLine.sku} (รวม ${formatNumber(nextQty)})`,
            });
          }
          return;
        }

        playScanFeedback('error');
        setFeedback({ level: 'error', text: res.message });
      } catch (err) {
        playScanFeedback('error');
        setFeedback({
          level: 'error',
          text: err instanceof Error ? err.message : 'ตรวจสอบรหัสไม่สำเร็จ',
        });
      }
    },
    [getDraft, navigate, order, resolveMutation, scanMode, updateLineDraft]
  );

  const handleUndo = () => {
    if (!order || undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    const line = order.lines.find((l) => l.id === last.lineId);
    if (line) {
      setSelectedLineId(line.id);
      updateLineDraft(line, {
        qtyInput: last.prevQtyInput,
        lotNumber: last.prevLot,
        mfgDate: last.prevMfg,
        expiryDate: last.prevExp,
      });
    }
    setUndoStack((prev) => prev.slice(0, -1));
    playScanFeedback('warn');
    setFeedback({ level: 'warn', text: `ย้อนรายการล่าสุด: ${last.label}` });
  };

  if (isLoading) {
    return (
      <div className="flex-1 flex items-center justify-center gap-2 text-xs text-neutral-500 p-8">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>กำลังโหลดรายละเอียดใบรับ...</span>
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="p-4 space-y-3">
        <div className="owui-card p-5 text-center space-y-2">
          <p className="text-xs text-red-600 dark:text-red-400">
            {error instanceof Error ? error.message : 'ไม่พบข้อมูลใบรับสินค้า'}
          </p>
          <button
            type="button"
            onClick={() => navigate('/pda/receiving')}
            className="owui-btn-secondary w-full min-h-[44px]"
          >
            กลับหน้ารายการรับเข้า
          </button>
        </div>
      </div>
    );
  }

  const activeDraft = activeLine ? getDraft(activeLine) : null;
  const activeUnits = activeLine ? buildUnitOptions(activeLine) : [];
  const activeUnit =
    activeUnits.find((u) => u.code === activeDraft?.unitCode) || activeUnits[0];
  const effDecimals = activeLine ? getEffectiveQtyDecimals(activeLine) : 0;
  const qtyNum = Number(activeDraft?.qtyInput || 0);
  const isProduction = order.source_mode === 'PRODUCTION';
  const isClosed = Boolean(order.is_closed);
  const precisionOk =
    qtyNum > 0 && Number.isFinite(qtyNum) && isValidQtyDecimals(qtyNum, effDecimals);
  const projectedTotal =
    activeLine !== null ? round4(activeLine.received_qty + (Number.isFinite(qtyNum) ? qtyNum : 0)) : 0;
  const overQty =
    isProduction && activeLine !== null && projectedTotal > activeLine.ordered_qty + 1e-6
      ? round4(projectedTotal - activeLine.ordered_qty)
      : 0;
  const overPct =
    overQty > 0 && activeLine && activeLine.ordered_qty > 0
      ? (overQty / activeLine.ordered_qty) * 100
      : 0;
  const allowedOverPct = order.over_receive_pct ?? 10;
  const isOverPlan = overQty > 0;
  const overNeedsAdmin =
    isOverPlan && overPct > allowedOverPct + 1e-6 && user?.role !== 'admin';
  const overNoteOk = !isOverPlan || Boolean(activeDraft?.note?.trim());
  const withinRemaining =
    isProduction || (activeLine !== null && qtyNum <= activeLine.remaining_qty + 1e-6);
  const lotRequired = Boolean(activeLine?.track_lot_expiry);
  const lotComplete =
    !lotRequired ||
    Boolean(activeDraft?.lotNumber.trim() && activeDraft?.expiryDate.trim());
  const selectedLoc =
    order.staging_locations.find((l) => l.id === locationId) ||
    order.staging_locations[0] ||
    null;

  const canConfirm =
    canCreate &&
    isOnline &&
    !order.is_cancelled &&
    !isClosed &&
    (order.status !== 'COMPLETED' || isProduction) &&
    Boolean(activeLine) &&
    Boolean(selectedLoc) &&
    qtyNum > 0 &&
    precisionOk &&
    withinRemaining &&
    overNoteOk &&
    !overNeedsAdmin &&
    lotComplete &&
    !receiveMutation.isPending;

  const doneCount = order.lines.filter((l) => l.remaining_qty <= 1e-6).length;
  const feedbackCls =
    feedback?.level === 'ok'
      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
      : feedback?.level === 'warn'
      ? 'bg-amber-500/15 text-amber-800 dark:text-amber-200 border-amber-500/30'
      : 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30';

  const handleConfirm = () => {
    if (!activeLine || !activeDraft || !selectedLoc || !canConfirm) return;
    receiveMutation.mutate({
      request_id: activeDraft.requestId,
      line_id: activeLine.id,
      location_id: selectedLoc.id,
      quantity: round4(qtyNum),
      lot_number: activeDraft.lotNumber.trim() || undefined,
      mfg_date: activeDraft.mfgDate.trim() || undefined,
      expiry_date: activeDraft.expiryDate.trim() || undefined,
      note: activeDraft.note?.trim() || undefined,
      receive_channel: 'EOB',
    });
  };

  const stepActiveLine = (dir: 1 | -1) => {
    if (!activeLine || !activeDraft || !activeUnit) return;
    const stepBase =
      activeUnit.multiplier > 1
        ? activeUnit.multiplier
        : effDecimals > 0
        ? Number(qtyStepForDecimals(effDecimals))
        : 1;
    const cur = Number(activeDraft.qtyInput) || 0;
    const next = Math.max(0, round4(cur + dir * stepBase));
    if (!isProduction && next > activeLine.remaining_qty + 1e-6) {
      playScanFeedback('error');
      setFeedback({
        level: 'error',
        text: `ยอดเกินค้างรับ (${formatNumber(activeLine.remaining_qty)} ${activeLine.unit})`,
      });
      return;
    }
    setUndoStack((prev) => [
      ...prev.slice(-19),
      {
        lineId: activeLine.id,
        prevQtyInput: activeDraft.qtyInput,
        prevLot: activeDraft.lotNumber,
        prevMfg: activeDraft.mfgDate,
        prevExp: activeDraft.expiryDate,
        label: `${activeLine.sku} ${dir > 0 ? '+' : '-'}${formatNumber(stepBase)}`,
      },
    ]);
    updateLineDraft(activeLine, { qtyInput: next > 0 ? String(next) : '' });
  };

  return (
    <div className="flex-1 flex flex-col">
      {/* Sub-Header + Sticky Scan Bar */}
      <div
        className={`sticky top-11 z-20 px-3 pt-2 pb-2 space-y-2 border-b ${
          isBlue
            ? 'bg-[#eef3f9] border-slate-200'
            : 'bg-neutral-50 dark:bg-[#0d0d0d] border-neutral-200/80 dark:border-white/[0.08]'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => navigate('/pda/receiving')}
              aria-label="กลับหน้ารายการ"
              className="h-8 w-8 rounded-lg border border-neutral-200/80 dark:border-white/10 bg-white dark:bg-[#171717] flex items-center justify-center shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="font-mono text-xs font-semibold truncate">
                {order.receive_no}
              </div>
              {order.job_no && (
                <div className="inline-flex items-center rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-sky-700 dark:text-sky-300">
                  Job: {order.job_no}
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowLocationPicker((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-mono font-medium bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/25 shrink-0"
          >
            <MapPin className="w-3 h-3" />
            <span>{selectedLoc?.bin_code || 'เลือกจุดพัก'}</span>
          </button>
        </div>

        {showLocationPicker && (
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {order.staging_locations.map((loc) => (
              <button
                key={loc.id}
                type="button"
                onClick={() => {
                  setLocationId(loc.id);
                  setShowLocationPicker(false);
                }}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono border ${
                  loc.id === selectedLoc?.id
                    ? 'bg-sky-600 text-white border-sky-600'
                    : 'bg-white dark:bg-[#171717] border-neutral-200 dark:border-white/10'
                }`}
              >
                {loc.bin_code}
              </button>
            ))}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleScanSubmit(scanText);
          }}
          className="flex items-center gap-1.5"
        >
          <div className="relative flex-1">
            <ScanLine className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
            <input
              ref={scanInputRef}
              type="text"
              autoFocus
              maxLength={512}
              value={scanText}
              onChange={(e) => setScanText(e.target.value)}
              placeholder="ยิง SKU / QR / Bin จุดพัก..."
              className="owui-input pl-9 pr-3 py-2.5 text-sm font-mono bg-white dark:bg-[#171717]"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowCamera(true)}
            aria-label="สแกนด้วยกล้อง"
            className="h-[42px] w-[42px] rounded-xl border border-neutral-200/80 dark:border-white/10 bg-white dark:bg-[#171717] flex items-center justify-center shrink-0"
          >
            <Camera className="w-4 h-4" />
          </button>
        </form>

        {/* Mode Toggle */}
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex rounded-lg bg-neutral-200/60 dark:bg-white/[0.06] p-0.5">
            <button
              type="button"
              onClick={() => setScanMode('accumulate')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium ${
                scanMode === 'accumulate'
                  ? 'bg-white dark:bg-[#262626] text-neutral-900 dark:text-white shadow-sm'
                  : 'text-neutral-500'
              }`}
            >
              นับสะสม
            </button>
            <button
              type="button"
              onClick={() => setScanMode('focus')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium ${
                scanMode === 'focus'
                  ? 'bg-white dark:bg-[#262626] text-neutral-900 dark:text-white shadow-sm'
                  : 'text-neutral-500'
              }`}
            >
              กรอกจำนวน
            </button>
          </div>
          <span className="text-[11px] text-neutral-500 tabular-nums">
            เสร็จ {doneCount} / {order.lines.length} รายการ
          </span>
        </div>

        {feedback && (
          <div
            className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-medium ${feedbackCls}`}
          >
            <span className="truncate">{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="ปิดข้อความ"
              className="shrink-0 opacity-70 hover:opacity-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Main Active Line Workspace */}
      <div className="flex-1 p-3 pb-28 space-y-2.5">
        {order.status === 'COMPLETED' && (
          <div className="owui-card p-4 border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200 space-y-2 text-center">
            <CheckCircle2 className="w-7 h-7 mx-auto text-emerald-500" />
            <div className="text-sm font-semibold">
              {isClosed ? 'ปิดใบรับนี้ถาวรแล้ว' : 'ตรวจรับใบนี้ครบแล้ว'}
            </div>
            {isProduction && !isClosed && (
              <div className="text-[11px] opacity-90">
                สามารถสแกนรับ FG เกินแผนผลิตเพิ่มได้ (ต้องระบุเหตุผล)
              </div>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => navigate('/pda/receiving')}
                className="owui-btn-secondary flex-1 min-h-[40px] text-xs"
              >
                ใบรับถัดไป
              </button>
              <button
                type="button"
                onClick={() => navigate('/putaway')}
                className="owui-btn-primary flex-1 min-h-[40px] text-xs"
              >
                ไปจัดเก็บ (Desktop)
              </button>
            </div>
          </div>
        )}

        {activeLine && activeDraft && activeUnit && (
          <div className="owui-card p-3.5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-xs font-semibold">
                    {activeLine.sku}
                  </span>
                  <span className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold bg-neutral-200/80 dark:bg-white/10 text-neutral-700 dark:text-neutral-200">
                    {displayItemType(activeLine.item_type)}
                  </span>
                </div>
                <div className="text-xs text-neutral-600 dark:text-neutral-300 mt-0.5 line-clamp-2">
                  {activeLine.product_name}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void refetch()}
                className="text-[10px] text-neutral-400 underline shrink-0"
              >
                รีเฟรช
              </button>
            </div>

            {/* KPI remaining vs batch */}
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-neutral-100/80 dark:bg-white/[0.04] p-2.5">
                <div className="text-[10px] text-neutral-500">ค้างรับ</div>
                <div className="text-lg font-bold tabular-nums leading-tight">
                  {formatNumber(activeLine.remaining_qty)}{' '}
                  <span className="text-xs font-normal text-neutral-500">
                    {activeLine.unit}
                  </span>
                </div>
              </div>
              <div
                className={`rounded-xl p-2.5 border ${
                  qtyNum > 0 && withinRemaining
                    ? 'bg-emerald-500/10 border-emerald-500/30'
                    : qtyNum > activeLine.remaining_qty + 1e-6
                    ? 'bg-red-500/10 border-red-500/30'
                    : 'bg-neutral-100/80 dark:bg-white/[0.04] border-transparent'
                }`}
              >
                <div className="text-[10px] text-neutral-500">รับรอบนี้</div>
                <div className="text-lg font-bold tabular-nums leading-tight">
                  {qtyNum > 0 ? formatNumber(qtyNum) : '0'}{' '}
                  <span className="text-xs font-normal text-neutral-500">
                    {activeLine.unit}
                  </span>
                </div>
              </div>
            </div>

            {qtyNum > 0 && (
              (() => {
                const breakdown = formatPackBreakdown(
                  qtyNum,
                  activeLine.unit,
                  activeLine.units_per_box,
                  activeLine.box_unit_name,
                  activeLine.boxes_per_carton,
                  activeLine.carton_unit_name,
                  activeLine.cartons_per_pallet,
                  activeLine.pallet_unit_name
                );
                return breakdown ? (
                  <div className="text-[11px] text-sky-700 dark:text-sky-300 bg-sky-500/10 rounded-lg px-2.5 py-1.5 tabular-nums">
                    = {breakdown}
                  </div>
                ) : null;
              })()
            )}

            {/* Unit Selector (Small -> Large) */}
            {activeUnits.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {activeUnits.map((u) => {
                  const selected = u.code === activeUnit.code;
                  return (
                    <button
                      key={u.code}
                      type="button"
                      onClick={() => updateLineDraft(activeLine, { unitCode: u.code })}
                      className={`px-2.5 py-1.5 rounded-xl text-[11px] font-medium border ${
                        selected
                          ? isBlue
                            ? 'bg-[#1a73e8] text-white border-[#1a73e8]'
                            : 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950 border-transparent'
                          : 'bg-white dark:bg-[#171717] border-neutral-200 dark:border-white/10'
                      }`}
                    >
                      {u.label}
                      {u.multiplier > 1 ? ` (×${formatNumber(u.multiplier)})` : ''}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Large Touch Stepper */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => stepActiveLine(-1)}
                aria-label="ลดจำนวน"
                className="h-11 w-11 rounded-xl border border-neutral-200 dark:border-white/15 bg-neutral-100 dark:bg-[#262626] flex items-center justify-center shrink-0 active:scale-95"
              >
                <Minus className="w-5 h-5" />
              </button>
              <input
                ref={qtyInputRef}
                type="number"
                min="0"
                step={qtyStepForDecimals(effDecimals)}
                inputMode={effDecimals > 0 ? 'decimal' : 'numeric'}
                value={activeDraft.qtyInput}
                onChange={(e) =>
                  updateLineDraft(activeLine, { qtyInput: e.target.value })
                }
                placeholder={effDecimals > 0 ? '0.0000' : '0'}
                className="owui-input h-11 text-center text-base font-semibold tabular-nums flex-1"
              />
              <button
                type="button"
                onClick={() => stepActiveLine(1)}
                aria-label="เพิ่มจำนวน"
                className="h-11 w-11 rounded-xl border border-neutral-200 dark:border-white/15 bg-neutral-100 dark:bg-[#262626] flex items-center justify-center shrink-0 active:scale-95"
              >
                <Plus className="w-5 h-5" />
              </button>
            </div>

            {qtyNum > 0 && !precisionOk && (
              <div className="text-[11px] text-red-600 dark:text-red-400">
                {formatQtyPrecisionError(qtyNum, effDecimals, 'จำนวนรับเข้า')}
              </div>
            )}
            {!isProduction && qtyNum > activeLine.remaining_qty + 1e-6 && (
              <div className="text-[11px] text-red-600 dark:text-red-400">
                จำนวนเกินยอดค้างรับ ({formatNumber(activeLine.remaining_qty)} {activeLine.unit})
              </div>
            )}
            {isOverPlan && (
              <div
                className={`rounded-xl p-2.5 space-y-2 border ${
                  overNeedsAdmin
                    ? 'bg-red-500/10 border-red-500/35 text-red-700 dark:text-red-300'
                    : 'bg-amber-500/10 border-amber-500/35 text-amber-800 dark:text-amber-200'
                }`}
              >
                <div className="text-[11px] font-medium tabular-nums">
                  รับเกินแผน +{formatNumber(overQty)} {activeLine.unit} (+
                  {overPct.toFixed(1)}%)
                  {overNeedsAdmin
                    ? ` · เกินเพดาน ${formatNumber(allowedOverPct)}% ต้องให้ Admin อนุมัติ`
                    : ' · กรุณาระบุเหตุผล'}
                </div>
                <input
                  type="text"
                  value={activeDraft.note || ''}
                  onChange={(e) =>
                    updateLineDraft(activeLine, { note: e.target.value })
                  }
                  placeholder="เหตุผลรับเกินแผนผลิต * (บังคับ)"
                  className="owui-input py-2 text-xs bg-white dark:bg-[#171717]"
                />
              </div>
            )}

            {/* Lot / MFG / EXP */}
            {lotRequired || order.source_mode === 'PRODUCTION' || showOptionalLot ? (
              <div
                className={`rounded-xl p-2.5 space-y-2 border ${
                  lotRequired && !lotComplete
                    ? 'bg-amber-500/10 border-amber-500/35'
                    : 'bg-neutral-50 dark:bg-white/[0.03] border-neutral-200/70 dark:border-white/10'
                }`}
              >
                {lotRequired && !lotComplete && (
                  <div className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                    สินค้าคุม Lot — กรุณากรอก Lot และวันหมดอายุ (EXP)
                  </div>
                )}
                <label className="block">
                  <span className="text-[10px] text-neutral-500">เลข Lot</span>
                  <input
                    type="text"
                    value={activeDraft.lotNumber}
                    onChange={(e) =>
                      updateLineDraft(activeLine, { lotNumber: e.target.value })
                    }
                    placeholder="LOT-DEMO01"
                    className="owui-input mt-0.5 py-2 text-xs font-mono"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="text-[10px] text-neutral-500">MFG</span>
                    <input
                      type="date"
                      value={activeDraft.mfgDate}
                      onChange={(e) =>
                        updateLineDraft(activeLine, { mfgDate: e.target.value })
                      }
                      className="owui-input mt-0.5 py-2 text-xs"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[10px] text-neutral-500">EXP</span>
                    <input
                      type="date"
                      value={activeDraft.expiryDate}
                      onChange={(e) =>
                        updateLineDraft(activeLine, { expiryDate: e.target.value })
                      }
                      className="owui-input mt-0.5 py-2 text-xs"
                    />
                  </label>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowOptionalLot(true)}
                className="text-[11px] text-neutral-500 underline"
              >
                + ระบุ Lot / MFG / EXP (ไม่บังคับ)
              </button>
            )}
          </div>
        )}

        {/* Collapsible Mini-List of All Lines */}
        <div className="owui-card overflow-hidden">
          <button
            type="button"
            onClick={() => setShowAllLines((v) => !v)}
            className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-medium"
          >
            <span>
              รายการทั้งหมดในใบรับ ({doneCount} / {order.lines.length})
            </span>
            {showAllLines ? (
              <ChevronUp className="w-4 h-4 text-neutral-400" />
            ) : (
              <ChevronDown className="w-4 h-4 text-neutral-400" />
            )}
          </button>
          {showAllLines && (
            <div className="divide-y divide-neutral-200/70 dark:divide-white/[0.06] border-t border-neutral-200/70 dark:border-white/[0.06]">
              {order.lines.map((ln) => {
                const isSel = ln.id === activeLine?.id;
                const isDone = ln.remaining_qty <= 1e-6;
                return (
                  <button
                    key={ln.id}
                    type="button"
                    onClick={() => {
                      setSelectedLineId(ln.id);
                      setShowAllLines(false);
                    }}
                    className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 ${
                      isSel
                        ? isBlue
                          ? 'bg-blue-50'
                          : 'bg-neutral-100 dark:bg-white/[0.06]'
                        : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-semibold truncate">
                        {ln.sku}
                      </div>
                      <div className="text-[11px] text-neutral-500 truncate">
                        {ln.product_name}
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-medium tabular-nums shrink-0 ${
                        isDone ? 'text-emerald-600 dark:text-emerald-400' : 'text-neutral-600 dark:text-neutral-300'
                      }`}
                    >
                      {isDone
                        ? 'ครบแล้ว'
                        : `เหลือ ${formatNumber(ln.remaining_qty)}`}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Sticky Bottom Action Bar */}
      <div
        className={`fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-lg z-30 p-3 border-t flex items-center gap-2 ${
          isBlue
            ? 'bg-white border-slate-200'
            : 'bg-white dark:bg-[#171717] border-neutral-200/80 dark:border-white/[0.08]'
        }`}
      >
        <button
          type="button"
          disabled={undoStack.length === 0 || receiveMutation.isPending}
          onClick={handleUndo}
          className="owui-btn-secondary min-h-[48px] px-3.5 text-xs shrink-0"
        >
          <Undo2 className="w-4 h-4" />
          <span>ย้อนล่าสุด</span>
        </button>
        <button
          type="button"
          disabled={!canConfirm}
          onClick={handleConfirm}
          className="owui-btn-primary flex-1 min-h-[48px] text-sm font-semibold"
        >
          {receiveMutation.isPending ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <CheckCircle2 className="w-4 h-4" />
          )}
          <span>
            ยืนยันรับเข้า{qtyNum > 0 ? ` ${formatNumber(qtyNum)}` : ''}
          </span>
        </button>
      </div>

      {showCamera && (
        <CameraScanOverlay
          onClose={() => setShowCamera(false)}
          onDetect={(raw) => {
            setShowCamera(false);
            void handleScanSubmit(raw);
          }}
        />
      )}
    </div>
  );
};

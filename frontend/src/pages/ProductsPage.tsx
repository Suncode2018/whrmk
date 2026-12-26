import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useSearchParams } from 'react-router-dom';
import {
  Barcode,
  CheckCircle2,
  Download,
  Edit3,
  FolderKanban,
  Link2,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { Modal } from '../components/Modal';
import { ProductComponentsModal } from '../components/ProductComponentsModal';
import {
  ProductAdjustModal,
  ProductStockDetailModal,
} from '../components/ProductStockModals';
import { useAuth } from '../context/AuthContext';
import type {
  Category,
  Client,
  ItemType,
  Product,
  ProductStatus,
  StockTransaction,
  Supplier,
} from '../types';
import { exportToCsv, formatNumber, formatPackBreakdown } from '../utils/format';

const ITEM_TYPE_CLS: Record<ItemType, string> = {
  FG: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  RM: 'bg-sky-500/15 text-sky-700 dark:text-sky-400',
  PKG: 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
  SEMI: 'bg-purple-500/15 text-purple-700 dark:text-purple-400',
  BULK: 'bg-neutral-500/15 text-neutral-700 dark:text-neutral-300',
};

const STATUS_META: Record<ProductStatus, { label: string; cls: string }> = {
  ACTIVE: { label: 'พร้อมใช้', cls: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' },
  DRAFT: { label: 'ร่าง', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  INACTIVE: { label: 'ปิดใช้', cls: 'bg-red-500/15 text-red-700 dark:text-red-400' },
};

const PAGE_SIZE = 50;
const VALID_ITEM_TYPES: ReadonlySet<string> = new Set(['RM', 'PKG', 'FG', 'SEMI', 'BULK']);

export const ProductsPage: React.FC = () => {
  const { can, isAdmin } = useAuth();
  const canCreate = can('products', 'create');
  const canUpdate = can('products', 'update');
  const canReadConfig = isAdmin || can('product_config', 'read');
  const canCreateConfig = isAdmin || can('product_config', 'create');
  const canUpdateConfig = isAdmin || can('product_config', 'update');
  const showActionsCol = canUpdate || isAdmin || canReadConfig;
  const qc = useQueryClient();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const lastWrittenQueryRef = useRef<string | null>(null);

  const [q, setQ] = useState(searchParams.get('q') || '');
  const [debouncedQ, setDebouncedQ] = useState(searchParams.get('q') || '');
  const [categoryId, setCategoryId] = useState<string>(searchParams.get('category_id') || 'ALL');
  const [clientId, setClientId] = useState<string>(searchParams.get('client_id') || 'ALL');
  const [statusFilter, setStatusFilter] = useState<string>(
    searchParams.get('product_status') || 'ALL'
  );
  const [stockStatusFilter, setStockStatusFilter] = useState<string>(
    searchParams.get('stock_status') || (searchParams.get('low') === '1' ? 'LOW_STOCK' : 'ALL')
  );
  const [includeLinked, setIncludeLinked] = useState<boolean>(true);
  const [page, setPage] = useState<number>(1);

  useEffect(() => {
    const st = location.state as { focusSearch?: number } | null;
    if (st?.focusSearch) {
      searchInputRef.current?.focus();
    }
  }, [location.state]);

  useEffect(() => {
    const raw = searchParams.toString();
    if (lastWrittenQueryRef.current === raw) return;
    const nextQ = searchParams.get('q') || '';
    setQ(nextQ);
    setDebouncedQ(nextQ);
    setCategoryId(searchParams.get('category_id') || 'ALL');
    setClientId(searchParams.get('client_id') || 'ALL');
    setStatusFilter(searchParams.get('product_status') || 'ALL');
    setStockStatusFilter(
      searchParams.get('stock_status') || (searchParams.get('low') === '1' ? 'LOW_STOCK' : 'ALL')
    );
  }, [searchParams]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQ(q), 250);
    return () => window.clearTimeout(timer);
  }, [q]);

  useEffect(() => {
    const next = new URLSearchParams();
    if (debouncedQ.trim()) next.set('q', debouncedQ.trim());
    if (clientId !== 'ALL') next.set('client_id', clientId);
    if (categoryId !== 'ALL') next.set('category_id', categoryId);
    if (statusFilter !== 'ALL') next.set('product_status', statusFilter);
    if (stockStatusFilter !== 'ALL') next.set('stock_status', stockStatusFilter);
    const nextStr = next.toString();
    if (nextStr !== searchParams.toString()) {
      lastWrittenQueryRef.current = nextStr;
      setSearchParams(next, { replace: true });
    }
  }, [debouncedQ, clientId, categoryId, statusFilter, stockStatusFilter, searchParams, setSearchParams]);

  useEffect(() => {
    setPage(1);
  }, [debouncedQ, categoryId, clientId, statusFilter, stockStatusFilter]);

  const hasActiveFilters = Boolean(
    q.trim() ||
      clientId !== 'ALL' ||
      categoryId !== 'ALL' ||
      statusFilter !== 'ALL' ||
      stockStatusFilter !== 'ALL'
  );

  const clearFilters = () => {
    setQ('');
    setDebouncedQ('');
    setClientId('ALL');
    setCategoryId('ALL');
    setStatusFilter('ALL');
    setStockStatusFilter('ALL');
    setPage(1);
    searchInputRef.current?.focus();
  };

  const [productModalOpen, setProductModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<'basic' | 'pack' | 'pricing'>('basic');
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [adjustTarget, setAdjustTarget] = useState<{
    product: Product;
    locationId?: number;
    lotNumber?: string;
  } | null>(null);
  const [stockDetailProduct, setStockDetailProduct] = useState<Product | null>(null);
  const [configFgProduct, setConfigFgProduct] = useState<Product | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Product Form State
  const [sku, setSku] = useState('');
  const [altCodes, setAltCodes] = useState('');
  const [barcode, setBarcode] = useState('');
  const [name, setName] = useState('');
  const [nickname, setNickname] = useState('');
  const [thaiName, setThaiName] = useState('');
  const [formCatId, setFormCatId] = useState<string>('');
  const [formSupId, setFormSupId] = useState<string>('');
  const [formClientId, setFormClientId] = useState<string>('');
  const [formItemType, setFormItemType] = useState<ItemType>('FG');
  const [formStatus, setFormStatus] = useState<ProductStatus>('ACTIVE');
  const [salesChannel, setSalesChannel] = useState('');
  const [packSizeLabel, setPackSizeLabel] = useState('');
  const [unitsPerBox, setUnitsPerBox] = useState('');
  const [boxesPerCarton, setBoxesPerCarton] = useState('');
  const [boxUnitName, setBoxUnitName] = useState('กล่อง');
  const [cartonUnitName, setCartonUnitName] = useState('ลัง');
  const [imageUrl, setImageUrl] = useState('');
  const [unit, setUnit] = useState('ชิ้น');
  const [costPrice, setCostPrice] = useState('0');
  const [sellingPrice, setSellingPrice] = useState('0');
  const [minStock, setMinStock] = useState('0');
  const [trackLot, setTrackLot] = useState(false);
  const [isActive, setIsActive] = useState(true);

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

  const { data: categories = [] } = useQuery<Category[]>({
    queryKey: ['categories'],
    queryFn: () => apiFetch<Category[]>('/api/categories'),
  });

  const { data: suppliers = [] } = useQuery<Supplier[]>({
    queryKey: ['suppliers'],
    queryFn: () => apiFetch<Supplier[]>('/api/suppliers?active_only=true'),
  });

  const { data: clients = [] } = useQuery<Client[]>({
    queryKey: ['clients-list'],
    queryFn: () => apiFetch<Client[]>('/api/clients'),
  });

  const { data: products = [], isLoading } = useQuery<Product[]>({
    queryKey: ['products', debouncedQ, categoryId, clientId, statusFilter, stockStatusFilter, includeLinked],
    queryFn: () => {
      const params = new URLSearchParams();
      if (debouncedQ.trim()) params.set('q', debouncedQ.trim());
      if (categoryId !== 'ALL') params.set('category_id', categoryId);
      if (clientId !== 'ALL') params.set('client_id', clientId);
      if (statusFilter !== 'ALL') params.set('product_status', statusFilter);
      if (stockStatusFilter !== 'ALL') params.set('stock_status', stockStatusFilter);
      params.set('include_linked', includeLinked ? 'true' : 'false');
      return apiFetch<Product[]>(`/api/products?${params.toString()}`);
    },
  });

  const openCreateModal = () => {
    setEditingProduct(null);
    setSku('');
    setAltCodes('');
    setBarcode('');
    setName('');
    setNickname('');
    setThaiName('');
    const defaultCat = categories.find((c) => c.name.toUpperCase() === 'FG') || categories[0];
    setFormCatId(defaultCat?.id ? String(defaultCat.id) : '');
    setFormSupId('');
    setFormClientId('');
    setFormItemType(
      (defaultCat && VALID_ITEM_TYPES.has(defaultCat.name.toUpperCase())
        ? defaultCat.name.toUpperCase()
        : 'FG') as ItemType
    );
    setFormStatus('ACTIVE');
    setSalesChannel('');
    setPackSizeLabel('');
    setUnitsPerBox('');
    setBoxesPerCarton('');
    setBoxUnitName('กล่อง');
    setCartonUnitName('ลัง');
    setImageUrl('');
    setUnit('ชิ้น');
    setCostPrice('0');
    setSellingPrice('0');
    setMinStock('10');
    setTrackLot(false);
    setIsActive(true);
    setFormError(null);
    setModalTab('basic');
    setProductModalOpen(true);
  };

  const openEditModal = (p: Product) => {
    setEditingProduct(p);
    setSku(p.sku);
    setAltCodes(p.alt_codes || '');
    setBarcode(p.barcode || '');
    setName(p.name);
    setNickname(p.nickname || '');
    setThaiName(p.thai_name || '');
    setFormCatId(p.category_id ? String(p.category_id) : '');
    setFormSupId(p.default_supplier_id ? String(p.default_supplier_id) : '');
    setFormClientId(p.client_id ? String(p.client_id) : '');
    setFormItemType(p.item_type || 'FG');
    setFormStatus(p.product_status || 'ACTIVE');
    setSalesChannel(p.sales_channel || '');
    setPackSizeLabel(p.pack_size_label || '');
    setUnitsPerBox(p.units_per_box ? String(p.units_per_box) : '');
    setBoxesPerCarton(p.boxes_per_carton ? String(p.boxes_per_carton) : '');
    setBoxUnitName(p.box_unit_name || 'กล่อง');
    setCartonUnitName(p.carton_unit_name || 'ลัง');
    setImageUrl(p.image_url || '');
    setUnit(p.unit);
    setCostPrice(String(p.cost_price));
    setSellingPrice(String(p.selling_price));
    setMinStock(String(p.min_stock_level));
    setTrackLot(p.track_lot_expiry);
    setIsActive(p.is_active);
    setFormError(null);
    setModalTab('basic');
    setProductModalOpen(true);
  };

  const saveProductMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        sku,
        alt_codes: altCodes.trim() || null,
        barcode: barcode.trim() || null,
        name,
        nickname: nickname.trim() || null,
        thai_name: thaiName.trim() || null,
        category_id: formCatId ? Number(formCatId) : null,
        default_supplier_id: formSupId ? Number(formSupId) : null,
        client_id: formClientId ? Number(formClientId) : null,
        item_type: formItemType,
        product_status: formStatus,
        sales_channel: salesChannel.trim() || null,
        pack_size_label: packSizeLabel.trim() || null,
        units_per_box: unitsPerBox ? Number(unitsPerBox) : null,
        boxes_per_carton: boxesPerCarton ? Number(boxesPerCarton) : null,
        box_unit_name: boxUnitName.trim() || 'กล่อง',
        carton_unit_name: cartonUnitName.trim() || 'ลัง',
        image_url: imageUrl.trim() || null,
        unit,
        cost_price: Number(costPrice) || 0,
        selling_price: Number(sellingPrice) || 0,
        min_stock_level: Number(minStock) || 0,
        track_lot_expiry: trackLot,
        is_active: isActive,
      };
      if (editingProduct) {
        return apiFetch<Product>(`/api/products/${editingProduct.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch<Product>('/api/products', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['products'] });
      void qc.invalidateQueries({ queryKey: ['categories'] });
      void qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      setProductModalOpen(false);
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ');
    },
  });

  const createCategoryMutation = useMutation({
    mutationFn: () =>
      apiFetch<Category>('/api/categories', {
        method: 'POST',
        body: JSON.stringify({ name: newCatName, description: newCatDesc || null }),
      }),
    onSuccess: () => {
      setNewCatName('');
      setNewCatDesc('');
      void qc.invalidateQueries({ queryKey: ['categories'] });
    },
    onError: (err) => alert(err instanceof Error ? err.message : 'เกิดข้อผิดพลาด'),
  });

  const deleteCategoryMutation = useMutation({
    mutationFn: (id: number) =>
      apiFetch<void>(`/api/categories/${id}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['categories'] }),
    onError: (err) => alert(err instanceof Error ? err.message : 'ไม่สามารถลบหมวดหมู่ได้'),
  });

  const handleExport = () => {
    exportToCsv(
      `products_${new Date().toISOString().slice(0, 10)}.csv`,
      ['SKU', 'รหัสรอง (Alt Codes)', 'Barcode', 'ชื่อสินค้า', 'ชื่อย่อ (Nickname)', 'ชื่อภาษาไทย', 'หมวดหมู่', 'คู่ค้าหลัก', 'หน่วย', 'ต้นทุน', 'ราคาขาย', 'Min Stock', 'คงเหลือรวม', 'คุม Lot/วันหมดอายุ'],
      products.map((p) => [
        p.sku,
        p.alt_codes || '',
        p.barcode || '',
        p.name,
        p.nickname || '',
        p.thai_name || '',
        p.category_name || '',
        p.supplier_name || '',
        p.unit,
        p.cost_price,
        p.selling_price,
        p.min_stock_level,
        p.total_stock,
        p.track_lot_expiry ? 'ใช่' : 'ไม่',
      ])
    );
  };

  return (
    <div className="space-y-5">
      {/* Header & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-neutral-900 dark:text-white">
            รายการสินค้า & บาร์โค้ด
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            กดปุ่ม <kbd className="font-mono px-1.5 py-0.5 rounded bg-neutral-200 dark:bg-white/10">/</kbd> เพื่อสแกนบาร์โค้ดหรือค้นหาด้วยรหัส SKU ทันที
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={handleExport} className="owui-btn-secondary">
            <Download className="w-4 h-4" />
            <span>Export CSV</span>
          </button>
          {canCreate && (
            <>
              <button
                type="button"
                onClick={() => setCategoryModalOpen(true)}
                className="owui-btn-secondary"
              >
                <FolderKanban className="w-4 h-4" />
                <span>หมวดหมู่ ({categories.length})</span>
              </button>
              <button type="button" onClick={openCreateModal} className="owui-btn-primary">
                <Plus className="w-4 h-4" />
                <span>เพิ่มสินค้าใหม่</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Open WebUI Pill Search & Filter Bar */}
      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400" />
          <input
            ref={searchInputRef}
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="สแกนบาร์โค้ด หรือพิมพ์ค้นหา SKU / รหัสรอง / ชื่อย่อ / ชื่อสินค้า..."
            className="owui-pill-input pl-11 pr-10"
          />
          {q ? (
            <button
              type="button"
              aria-label="ล้างคำค้นหา"
              onClick={() => {
                setQ('');
                setDebouncedQ('');
                searchInputRef.current?.focus();
              }}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-neutral-400 hover:text-neutral-700 hover:bg-neutral-200/70 dark:hover:text-white dark:hover:bg-white/10 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <Barcode className="w-4 h-4 absolute right-4 top-1/2 -translate-y-1/2 text-neutral-400" />
          )}
        </div>

        <select
          value={clientId}
          onChange={(e) => setClientId(e.target.value)}
          className="owui-pill-input md:w-44"
        >
          <option value="ALL">ทุกแบรนด์ลูกค้า</option>
          {clients.map((c) => (
            <option key={c.id} value={String(c.id)}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          className="owui-pill-input md:w-44"
        >
          <option value="ALL">ทุกหมวดหมู่</option>
          {categories.map((c) => (
            <option key={c.id} value={String(c.id)}>
              {c.name} ({formatNumber(c.product_count)})
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="owui-pill-input md:w-32"
        >
          <option value="ALL">ทุกสถานะ</option>
          <option value="ACTIVE">พร้อมใช้</option>
          <option value="DRAFT">ร่าง</option>
          <option value="INACTIVE">ปิดใช้</option>
        </select>

        <select
          aria-label="สถานะสต็อก"
          value={stockStatusFilter}
          onChange={(e) => setStockStatusFilter(e.target.value)}
          className={`owui-pill-input md:w-40 ${
            stockStatusFilter === 'LOW_STOCK'
              ? 'border-amber-500/40 text-amber-700 dark:text-amber-300'
              : stockStatusFilter === 'OUT_OF_STOCK'
              ? 'border-red-500/40 text-red-700 dark:text-red-300'
              : stockStatusFilter === 'IN_STOCK'
              ? 'border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
              : ''
          }`}
        >
          <option value="ALL">ทุกสถานะสต็อก</option>
          <option value="IN_STOCK">มีสินค้า</option>
          <option value="OUT_OF_STOCK">หมดสต็อก</option>
          <option value="LOW_STOCK">ต่ำกว่า Min</option>
        </select>
      </div>

      {/* Adjustment Success Banner */}
      {actionNotice && (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{actionNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            className="rounded-lg p-1 hover:bg-emerald-500/15"
            aria-label="ปิดการแจ้งเตือน"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Search Summary & Clear Filters Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <div className="flex flex-wrap items-center gap-4">
          <span className="text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
            {isLoading ? 'กำลังค้นหา...' : `พบ ${formatNumber(products.length)} รายการ`}
          </span>
          <label className="inline-flex items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeLinked}
              onChange={(e) => setIncludeLinked(e.target.checked)}
              className="rounded"
            />
            <span>รวม PKG / RM ที่ผูกกับ FG</span>
          </label>
        </div>
        {hasActiveFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>ล้างตัวกรอง</span>
          </button>
        )}
      </div>

      {/* Products Data Table */}
      <div className="owui-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="owui-table-th">SKU / บาร์โค้ด</th>
                <th className="owui-table-th">ชื่อสินค้า</th>
                <th className="owui-table-th">หมวดหมู่ / คู่ค้า</th>
                <th className="owui-table-th text-right">คงเหลือรวม</th>
                <th className="owui-table-th text-center">เงื่อนไข</th>
                {showActionsCol && <th className="owui-table-th text-right">จัดการ</th>}
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={showActionsCol ? 6 : 5} className="p-8 text-center text-sm text-neutral-500">
                    กำลังโหลดข้อมูลสินค้า...
                  </td>
                </tr>
              ) : products.length === 0 ? (
                <tr>
                  <td colSpan={showActionsCol ? 6 : 5} className="p-10 text-center text-sm text-neutral-500">
                    <div>ไม่พบรายการสินค้าที่ตรงกับเงื่อนไข</div>
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={clearFilters}
                        className="owui-btn-secondary mt-3 text-xs"
                      >
                        ล้างตัวกรองทั้งหมด
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                products.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((p) => (
                  <tr
                    key={p.id}
                    className={`hover:bg-neutral-50 dark:hover:bg-white/[0.03] ${
                      !p.is_active ? 'opacity-50' : ''
                    }`}
                  >
                    <td className="owui-table-td">
                      <div
                        className="font-mono text-xs font-normal text-neutral-900 dark:text-white"
                        title={
                          p.source_product_id
                            ? `ProductId: ${p.source_product_id}`
                            : undefined
                        }
                      >
                        {p.sku}
                      </div>
                      {p.alt_codes && (() => {
                        const codes = p.alt_codes
                          .split(',')
                          .map((c) => c.trim())
                          .filter(Boolean);
                        const preview = codes.slice(0, 2).join(', ');
                        const extra = codes.length - 2;
                        return (
                          <div
                            className="font-mono text-[10px] text-neutral-400 dark:text-neutral-500 mt-0.5 truncate max-w-[160px]"
                            title={`รหัสรอง: ${p.alt_codes}`}
                          >
                            {preview}
                            {extra > 0 ? ` +${extra}` : ''}
                          </div>
                        );
                      })()}
                      {p.barcode && (
                        <div className="font-mono text-[11px] text-neutral-500 flex items-center gap-1 mt-0.5">
                          <Barcode className="w-3 h-3" />
                          <span>{p.barcode}</span>
                        </div>
                      )}
                    </td>
                    <td className="owui-table-td">
                      <div className="flex items-center gap-3">
                        {p.image_url && (
                          <img
                            src={p.image_url}
                            alt={p.name}
                            className="w-10 h-10 rounded-lg object-cover border border-neutral-200/80 dark:border-white/[0.08] shrink-0 bg-neutral-100"
                          />
                        )}
                        <div>
                          {(() => {
                            const shortTitle = p.nickname || p.thai_name;
                            return (
                              <>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`${
                                      shortTitle
                                        ? 'font-normal text-neutral-900 dark:text-white line-clamp-1'
                                        : 'font-normal text-neutral-900 dark:text-neutral-100'
                                    }`}
                                    title={shortTitle || undefined}
                                  >
                                    {shortTitle || p.name}
                                  </span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-medium ${ITEM_TYPE_CLS[p.item_type || 'FG']}`}
                                  >
                                    {p.item_type || 'FG'}
                                  </span>
                                  {p.product_status && p.product_status !== 'ACTIVE' && (
                                    <span
                                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-medium ${STATUS_META[p.product_status].cls}`}
                                    >
                                      {STATUS_META[p.product_status].label}
                                    </span>
                                  )}
                                  {p.linked_from_skus && p.linked_from_skus.length > 0 && (
                                    <span
                                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-purple-500/15 text-purple-700 dark:text-purple-300"
                                      title={`ผูกกับ FG: ${p.linked_from_skus.join(', ')}`}
                                    >
                                      <Link2 className="w-2.5 h-2.5" />
                                      <span>ผูกกับ {p.linked_from_skus[0]}</span>
                                      {p.linked_from_skus.length > 1 && (
                                        <span>+{p.linked_from_skus.length - 1}</span>
                                      )}
                                    </span>
                                  )}
                                </div>
                                {shortTitle && (
                                  <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                                    {p.name}
                                    {p.nickname &&
                                    p.thai_name &&
                                    p.thai_name.toLowerCase() !== p.nickname.toLowerCase()
                                      ? ` • ${p.thai_name}`
                                      : ''}
                                  </div>
                                )}
                              </>
                            );
                          })()}
                          <div className="text-[11px] text-neutral-500 flex flex-wrap gap-x-2">
                            {p.client_name && (
                              <span className="text-neutral-700 dark:text-neutral-300 font-medium">
                                {p.client_name}
                              </span>
                            )}
                            {p.sales_channel && <span>{p.sales_channel}</span>}
                            {(p.units_per_box || p.boxes_per_carton) && (
                              <span className="font-mono">
                                {p.units_per_box ? `${p.units_per_box}/กล่อง` : ''}
                                {p.units_per_box && p.boxes_per_carton ? ' • ' : ''}
                                {p.boxes_per_carton ? `${p.boxes_per_carton} กล่อง/ลัง` : ''}
                              </span>
                            )}
                          </div>
                          {!p.is_active && (
                            <span className="text-[10px] text-red-500">ระงับใช้งาน</span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="owui-table-td text-xs">
                      <div className="text-neutral-800 dark:text-neutral-200">
                        {p.category_name || '-'}
                      </div>
                      <div className="text-neutral-500">{p.supplier_name || '-'}</div>
                    </td>
                    <td className="owui-table-td text-right tabular-nums">
                      <div
                        className={`font-semibold ${
                          p.is_low_stock
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-neutral-900 dark:text-white'
                        }`}
                      >
                        {formatNumber(p.total_stock)} {p.unit}
                      </div>
                      {(() => {
                        const packText = formatPackBreakdown(
                          p.total_stock,
                          p.unit,
                          p.units_per_box,
                          p.box_unit_name,
                          p.boxes_per_carton,
                          p.carton_unit_name
                        );
                        return packText ? (
                          <div className="text-[11px] font-normal text-sky-700 dark:text-sky-400">
                            {packText}
                          </div>
                        ) : null;
                      })()}
                      <div className="text-[11px] text-neutral-500">
                        ขั้นต่ำ {formatNumber(p.min_stock_level)}
                      </div>
                      <button
                        type="button"
                        onClick={() => setStockDetailProduct(p)}
                        className="text-[11px] text-sky-600 dark:text-sky-400 hover:underline mt-0.5"
                      >
                        ดูแยกคลัง
                      </button>
                    </td>
                    <td className="owui-table-td text-center">
                      <div className="flex flex-wrap items-center justify-center gap-1">
                        {p.track_lot_expiry && (
                          <span className="px-2 py-0.5 rounded-full text-[11px] bg-sky-500/15 text-sky-700 dark:text-sky-300">
                            คุม Lot/วันหมดอายุ
                          </span>
                        )}
                        {p.is_low_stock && (
                          <span className="px-2 py-0.5 rounded-full text-[11px] bg-amber-500/15 text-amber-700 dark:text-amber-300">
                            ใกล้หมด
                          </span>
                        )}
                        {!p.track_lot_expiry && !p.is_low_stock && (
                          <span className="text-xs text-neutral-400">ทั่วไป</span>
                        )}
                      </div>
                    </td>
                    {showActionsCol && (
                      <td className="owui-table-td text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {p.item_type === 'FG' && canReadConfig && (
                            <button
                              type="button"
                              onClick={() => setConfigFgProduct(p)}
                              className="inline-flex items-center gap-1 rounded-xl border border-purple-500/30 bg-purple-500/10 px-2.5 py-1.5 text-xs font-medium text-purple-700 hover:bg-purple-500/20 dark:text-purple-300 transition-colors"
                              title="ผูกส่วนประกอบ PKG / RM"
                            >
                              <Link2 className="w-3.5 h-3.5" />
                              <span>
                                ผูกสูตร{p.component_count > 0 ? ` (${p.component_count})` : ''}
                              </span>
                            </button>
                          )}
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => setAdjustTarget({ product: p })}
                              className="inline-flex items-center gap-1 rounded-xl border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-700 hover:bg-amber-500/20 dark:text-amber-300 transition-colors"
                              title="ปรับยอดสต็อก"
                            >
                              <SlidersHorizontal className="w-3.5 h-3.5" />
                              <span>Adj</span>
                            </button>
                          )}
                          {canUpdate && (
                            <button
                              type="button"
                              onClick={() => openEditModal(p)}
                              className="owui-btn-ghost px-2.5 py-1.5 text-xs"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>แก้ไข</span>
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {products.length > PAGE_SIZE && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-neutral-200/80 dark:border-white/[0.07] text-xs text-neutral-500">
            <span className="tabular-nums">
              แสดง {formatNumber((page - 1) * PAGE_SIZE + 1)}–
              {formatNumber(Math.min(page * PAGE_SIZE, products.length))} จาก{' '}
              {formatNumber(products.length)} รายการ
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="owui-btn-secondary px-3 py-1 text-xs"
              >
                ก่อนหน้า
              </button>
              <span className="px-2 font-mono tabular-nums">
                หน้า {page} / {Math.ceil(products.length / PAGE_SIZE)}
              </span>
              <button
                type="button"
                disabled={page >= Math.ceil(products.length / PAGE_SIZE)}
                onClick={() =>
                  setPage((p) => Math.min(Math.ceil(products.length / PAGE_SIZE), p + 1))
                }
                className="owui-btn-secondary px-3 py-1 text-xs"
              >
                ถัดไป
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Add / Edit Product Modal */}
      <Modal
        open={productModalOpen}
        onClose={() => setProductModalOpen(false)}
        title={editingProduct ? 'แก้ไขข้อมูลสินค้า' : 'เพิ่มสินค้าใหม่'}
        subtitle={
          editingProduct
            ? `${editingProduct.sku}${editingProduct.nickname ? ` • ${editingProduct.nickname}` : ''}`
            : 'กรอกข้อมูลหลักของสินค้าและเงื่อนไขการจัดเก็บ'
        }
        maxWidth="max-w-3xl"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setProductModalOpen(false)}
              className="owui-btn-secondary"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              form="product-editor-form"
              disabled={saveProductMutation.isPending}
              className="owui-btn-primary"
            >
              {saveProductMutation.isPending
                ? 'กำลังบันทึก...'
                : editingProduct
                ? 'บันทึกการเปลี่ยนแปลง'
                : 'เพิ่มสินค้า'}
            </button>
          </div>
        }
      >
        <form
          id="product-editor-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!sku.trim() || !name.trim() || !unit.trim()) {
              setModalTab('basic');
              setFormError('กรุณากรอกรหัสสินค้า (SKU), ชื่อสินค้า และหน่วยนับให้ครบถ้วน');
              return;
            }
            setFormError(null);
            saveProductMutation.mutate();
          }}
          className="space-y-5"
        >
          {formError && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/20 px-3.5 py-2.5 text-xs text-red-600 dark:text-red-400">
              {formError}
            </div>
          )}

          {/* Tab Switcher */}
          <div className="inline-flex rounded-xl bg-neutral-100/90 dark:bg-[#171717] p-1 border border-neutral-200/70 dark:border-white/[0.07]">
            {[
              { id: 'basic' as const, label: 'ข้อมูลหลัก' },
              { id: 'pack' as const, label: 'รหัสรอง & บรรจุภัณฑ์' },
              { id: 'pricing' as const, label: 'ราคาต้นทุน' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setModalTab(tab.id)}
                className={`px-4 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  modalTab === tab.id
                    ? 'bg-white text-neutral-950 shadow-2xs dark:bg-[#2a2a2a] dark:text-white'
                    : 'text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {modalTab === 'basic' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                    รหัสสินค้า (SKU) *
                  </label>
                  <input
                    type="text"
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    placeholder="เช่น SKU-BOX-001"
                    className="owui-input font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                    บาร์โค้ด (Barcode)
                  </label>
                  <input
                    type="text"
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
                    placeholder="สแกนหรือกรอกเลขบาร์โค้ด"
                    className="owui-input font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                  ชื่อสินค้าเต็ม *
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="ระบุชื่อและรายละเอียดสินค้า"
                  className="owui-input"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                    ชื่อย่อ / ชื่อเรียก (Nickname)
                  </label>
                  <input
                    type="text"
                    maxLength={150}
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    placeholder="เช่น PTG-สีชมพู"
                    className="owui-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                    ชื่อภาษาไทย (Thai Name)
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    value={thaiName}
                    onChange={(e) => setThaiName(e.target.value)}
                    placeholder="เช่น เซรั่มชมพู"
                    className="owui-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                    หมวดหมู่ / ประเภทสินค้า
                  </label>
                  <select
                    value={formCatId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setFormCatId(nextId);
                      const matched = categories.find((c) => String(c.id) === nextId);
                      if (matched && VALID_ITEM_TYPES.has(matched.name.toUpperCase())) {
                        setFormItemType(matched.name.toUpperCase() as ItemType);
                      }
                    }}
                    className="owui-input"
                  >
                    <option value="">-- ไม่ระบุหมวดหมู่ --</option>
                    {categories.map((c) => (
                      <option key={c.id} value={String(c.id)}>
                        {c.name}
                        {c.description ? ` — ${c.description}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                    สถานะสินค้า
                  </label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as ProductStatus)}
                    className="owui-input"
                  >
                    <option value="ACTIVE">พร้อมใช้ (Active)</option>
                    <option value="DRAFT">ร่าง (Draft)</option>
                    <option value="INACTIVE">ปิดใช้ (Inactive)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                    หน่วยนับ *
                  </label>
                  <input
                    type="text"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    placeholder="เช่น PCS, KG, ชิ้น, กล่อง"
                    className="owui-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                    จุดเตือนขั้นต่ำ (Min Stock)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={minStock}
                    onChange={(e) => setMinStock(e.target.value)}
                    className="owui-input tabular-nums"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl bg-neutral-50 dark:bg-[#171717] border border-neutral-200/70 dark:border-white/[0.07] px-4 py-3">
                <label className="flex items-center gap-2.5 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={trackLot}
                    onChange={(e) => setTrackLot(e.target.checked)}
                    className="rounded"
                  />
                  <span>บังคับระบุเลข Lot และวันหมดอายุเมื่อรับสินค้าเข้า</span>
                </label>

                <label className="flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="rounded"
                  />
                  <span>เปิดใช้งานสินค้านี้</span>
                </label>
              </div>
            </div>
          )}

          {modalTab === 'pack' && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                  รหัสอ้างอิง / รหัสรอง (ProID1–4)
                </label>
                <input
                  type="text"
                  maxLength={255}
                  value={altCodes}
                  onChange={(e) => setAltCodes(e.target.value)}
                  placeholder="เช่น RSL0001, F00084 (คั่นด้วยจุลภาค)"
                  className="owui-input font-mono"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                    ชื่อหน่วยบรรจุชั้นแรก (เช่น กล่อง / ลัง / แพ็ก)
                  </label>
                  <input
                    type="text"
                    maxLength={32}
                    value={boxUnitName}
                    onChange={(e) => setBoxUnitName(e.target.value)}
                    placeholder="กล่อง"
                    className="owui-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                    ชื่อหน่วยใหญ่ (เช่น ลังใหญ่)
                  </label>
                  <input
                    type="text"
                    maxLength={32}
                    value={cartonUnitName}
                    onChange={(e) => setCartonUnitName(e.target.value)}
                    placeholder="ลัง"
                    className="owui-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                    ขนาดบรรจุ
                  </label>
                  <input
                    type="text"
                    maxLength={64}
                    value={packSizeLabel}
                    onChange={(e) => setPackSizeLabel(e.target.value)}
                    placeholder="เช่น 500 มล., 7g"
                    className="owui-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                    หน่วยต่อกล่อง
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={unitsPerBox}
                    onChange={(e) => setUnitsPerBox(e.target.value)}
                    placeholder="เช่น 6"
                    className="owui-input tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                    กล่องต่อลัง
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={boxesPerCarton}
                    onChange={(e) => setBoxesPerCarton(e.target.value)}
                    placeholder="เช่น 20"
                    className="owui-input tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                    แบรนด์ลูกค้า (OEM)
                  </label>
                  <select
                    value={formClientId}
                    onChange={(e) => setFormClientId(e.target.value)}
                    className="owui-input"
                  >
                    <option value="">-- สินค้าทั่วไป --</option>
                    {clients.map((c) => (
                      <option key={c.id} value={String(c.id)}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                    ซัพพลายเออร์หลัก
                  </label>
                  <select
                    value={formSupId}
                    onChange={(e) => setFormSupId(e.target.value)}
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
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                  ช่องทางจำหน่าย
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={salesChannel}
                  onChange={(e) => setSalesChannel(e.target.value)}
                  placeholder="เช่น 7-11, คลินิก, ออนไลน์"
                  className="owui-input"
                />
              </div>
            </div>
          )}

          {modalTab === 'pricing' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                    ต้นทุนต่อหน่วย (฿)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={costPrice}
                    onChange={(e) => setCostPrice(e.target.value)}
                    className="owui-input tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
                    ราคาขาย (฿)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={sellingPrice}
                    onChange={(e) => setSellingPrice(e.target.value)}
                    className="owui-input tabular-nums"
                  />
                </div>
              </div>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                ราคาต้นทุนใช้สำหรับคำนวณมูลค่าสต็อกรวมในหน้าภาพรวมและรายงานยอดสต็อก
              </p>
            </div>
          )}
        </form>
      </Modal>

      {/* Manage Categories Modal */}
      <Modal
        open={categoryModalOpen}
        onClose={() => setCategoryModalOpen(false)}
        title="จัดการหมวดหมู่สินค้า"
        subtitle="สร้างหรือลบหมวดหมู่สำหรับจัดกลุ่มรายการสินค้า"
      >
        <div className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newCatName.trim()) return;
              createCategoryMutation.mutate();
            }}
            className="flex flex-col sm:flex-row gap-2"
          >
            <input
              type="text"
              required
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              placeholder="ชื่อหมวดหมู่ใหม่..."
              className="owui-input flex-1"
            />
            <input
              type="text"
              value={newCatDesc}
              onChange={(e) => setNewCatDesc(e.target.value)}
              placeholder="คำอธิบายเพิ่มเติม"
              className="owui-input flex-1"
            />
            <button type="submit" className="owui-btn-primary shrink-0">
              เพิ่ม
            </button>
          </form>

          <div className="divide-y divide-neutral-200/70 dark:divide-white/[0.06] border rounded-xl overflow-hidden">
            {categories.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between px-3.5 py-2.5 text-sm"
              >
                <div>
                  <div className="font-medium">{c.name}</div>
                  <div className="text-xs text-neutral-500">
                    {c.description || 'ไม่มีคำอธิบาย'} • {c.product_count} สินค้า
                  </div>
                </div>
                {c.product_count === 0 && (
                  <button
                    type="button"
                    onClick={() => deleteCategoryMutation.mutate(c.id)}
                    className="rounded-lg p-1.5 text-neutral-400 hover:text-red-500 hover:bg-red-500/10"
                    title="ลบหมวดหมู่"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </Modal>

      {/* Stock Location Breakdown Modal */}
      <ProductStockDetailModal
        open={Boolean(stockDetailProduct)}
        product={stockDetailProduct}
        isAdmin={isAdmin}
        onClose={() => setStockDetailProduct(null)}
        onOpenAdjust={(locationId, lotNumber) => {
          const targetProd = stockDetailProduct;
          setStockDetailProduct(null);
          if (targetProd) {
            setAdjustTarget({ product: targetProd, locationId, lotNumber });
          }
        }}
      />

      {/* Quick Stock Adjustment (Adj) Modal */}
      <ProductAdjustModal
        open={Boolean(adjustTarget)}
        product={adjustTarget?.product ?? null}
        initialLocationId={adjustTarget?.locationId}
        initialLotNumber={adjustTarget?.lotNumber}
        canSavePackaging={canUpdateConfig}
        onClose={() => setAdjustTarget(null)}
        onAdjusted={(tx: StockTransaction) => {
          setActionNotice(
            `ปรับยอดสต็อกสำเร็จ • เลขที่เอกสาร ${tx.doc_no}${
              adjustTarget ? ` (${adjustTarget.product.sku})` : ''
            }`
          );
        }}
      />

      {/* FG <-> PKG/RM Component Linking Modal */}
      <ProductComponentsModal
        open={Boolean(configFgProduct)}
        fgProduct={configFgProduct}
        canCreate={canCreateConfig}
        canUpdate={canUpdateConfig}
        onClose={() => setConfigFgProduct(null)}
      />
    </div>
  );
};

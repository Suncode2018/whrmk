import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import {
  Barcode,
  Download,
  Edit3,
  FolderKanban,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { Modal } from '../components/Modal';
import { useAuth } from '../context/AuthContext';
import type { Category, Product, Supplier } from '../types';
import { exportToCsv, formatCurrency, formatNumber } from '../utils/format';

export const ProductsPage: React.FC = () => {
  const { isAdmin } = useAuth();
  const qc = useQueryClient();
  const [searchParams] = useSearchParams();
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [q, setQ] = useState('');
  const [categoryId, setCategoryId] = useState<string>('ALL');
  const [lowOnly, setLowOnly] = useState<boolean>(searchParams.get('low') === '1');

  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Product Form State
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [name, setName] = useState('');
  const [formCatId, setFormCatId] = useState<string>('');
  const [formSupId, setFormSupId] = useState<string>('');
  const [unit, setUnit] = useState('ชิ้น');
  const [costPrice, setCostPrice] = useState('0');
  const [sellingPrice, setSellingPrice] = useState('0');
  const [minStock, setMinStock] = useState('0');
  const [trackLot, setTrackLot] = useState(false);
  const [isActive, setIsActive] = useState(true);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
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

  const { data: products = [], isLoading } = useQuery<Product[]>({
    queryKey: ['products', q, categoryId, lowOnly],
    queryFn: () => {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (categoryId !== 'ALL') params.set('category_id', categoryId);
      if (lowOnly) params.set('low_stock_only', 'true');
      return apiFetch<Product[]>(`/api/products?${params.toString()}`);
    },
  });

  const openCreateModal = () => {
    setEditingProduct(null);
    setSku('');
    setBarcode('');
    setName('');
    setFormCatId(categories[0]?.id ? String(categories[0].id) : '');
    setFormSupId('');
    setUnit('ชิ้น');
    setCostPrice('0');
    setSellingPrice('0');
    setMinStock('10');
    setTrackLot(false);
    setIsActive(true);
    setFormError(null);
    setProductModalOpen(true);
  };

  const openEditModal = (p: Product) => {
    setEditingProduct(p);
    setSku(p.sku);
    setBarcode(p.barcode || '');
    setName(p.name);
    setFormCatId(p.category_id ? String(p.category_id) : '');
    setFormSupId(p.default_supplier_id ? String(p.default_supplier_id) : '');
    setUnit(p.unit);
    setCostPrice(String(p.cost_price));
    setSellingPrice(String(p.selling_price));
    setMinStock(String(p.min_stock_level));
    setTrackLot(p.track_lot_expiry);
    setIsActive(p.is_active);
    setFormError(null);
    setProductModalOpen(true);
  };

  const saveProductMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        sku,
        barcode: barcode.trim() || null,
        name,
        category_id: formCatId ? Number(formCatId) : null,
        default_supplier_id: formSupId ? Number(formSupId) : null,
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
      ['SKU', 'Barcode', 'ชื่อสินค้า', 'หมวดหมู่', 'คู่ค้าหลัก', 'หน่วย', 'ต้นทุน', 'ราคาขาย', 'Min Stock', 'คงเหลือรวม', 'คุม Lot/วันหมดอายุ'],
      products.map((p) => [
        p.sku,
        p.barcode || '',
        p.name,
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
          {isAdmin && (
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
            placeholder="สแกนบาร์โค้ด หรือพิมพ์ค้นหาชื่อสินค้า / รหัส SKU..."
            className="owui-pill-input pl-11 pr-10"
          />
          <Barcode className="w-4 h-4 absolute right-4 top-1/2 -translate-y-1/2 text-neutral-400" />
        </div>

        <select
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          className="owui-pill-input md:w-56"
        >
          <option value="ALL">ทุกหมวดหมู่สินค้า</option>
          {categories.map((c) => (
            <option key={c.id} value={String(c.id)}>
              {c.name} ({c.product_count})
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => setLowOnly((v) => !v)}
          className={`rounded-2xl px-4 py-2.5 text-xs font-medium border transition-colors ${
            lowOnly
              ? 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300'
              : 'bg-neutral-100/90 dark:bg-[#212121] border-neutral-200/80 dark:border-white/[0.08] text-neutral-600 dark:text-neutral-300'
          }`}
        >
          เฉพาะสต็อกต่ำกว่าเกณฑ์
        </button>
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
                <th className="owui-table-th text-right">ต้นทุน / ราคาขาย</th>
                <th className="owui-table-th text-right">คงเหลือรวม</th>
                <th className="owui-table-th text-center">เงื่อนไข</th>
                {isAdmin && <th className="owui-table-th text-right">จัดการ</th>}
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-sm text-neutral-500">
                    กำลังโหลดข้อมูลสินค้า...
                  </td>
                </tr>
              ) : products.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-10 text-center text-sm text-neutral-500">
                    ไม่พบรายการสินค้าที่ตรงกับเงื่อนไข
                  </td>
                </tr>
              ) : (
                products.map((p) => (
                  <tr
                    key={p.id}
                    className={`hover:bg-neutral-50 dark:hover:bg-white/[0.03] ${
                      !p.is_active ? 'opacity-50' : ''
                    }`}
                  >
                    <td className="owui-table-td">
                      <div className="font-mono text-xs font-semibold text-neutral-900 dark:text-white">
                        {p.sku}
                      </div>
                      {p.barcode && (
                        <div className="font-mono text-[11px] text-neutral-500 flex items-center gap-1 mt-0.5">
                          <Barcode className="w-3 h-3" />
                          <span>{p.barcode}</span>
                        </div>
                      )}
                    </td>
                    <td className="owui-table-td">
                      <div className="font-medium text-neutral-900 dark:text-neutral-100">
                        {p.name}
                      </div>
                      {!p.is_active && (
                        <span className="text-[10px] text-red-500">ระงับใช้งาน</span>
                      )}
                    </td>
                    <td className="owui-table-td text-xs">
                      <div className="text-neutral-800 dark:text-neutral-200">
                        {p.category_name || '-'}
                      </div>
                      <div className="text-neutral-500">{p.supplier_name || '-'}</div>
                    </td>
                    <td className="owui-table-td text-right tabular-nums text-xs">
                      <div className="font-medium">{formatCurrency(p.cost_price)}</div>
                      <div className="text-neutral-500">ขาย {formatCurrency(p.selling_price)}</div>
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
                      <div className="text-[11px] text-neutral-500">
                        ขั้นต่ำ {formatNumber(p.min_stock_level)}
                      </div>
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
                    {isAdmin && (
                      <td className="owui-table-td text-right">
                        <button
                          type="button"
                          onClick={() => openEditModal(p)}
                          className="owui-btn-ghost px-2.5 py-1.5 text-xs"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>แก้ไข</span>
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Product Modal */}
      <Modal
        open={productModalOpen}
        onClose={() => setProductModalOpen(false)}
        title={editingProduct ? `แก้ไขสินค้า: ${editingProduct.sku}` : 'เพิ่มรายการสินค้าใหม่'}
        subtitle="กำหนดรหัส SKU บาร์โค้ด ราคาต้นทุน และเกณฑ์แจ้งเตือนสต็อกขั้นต่ำ"
        maxWidth="max-w-xl"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveProductMutation.mutate();
          }}
          className="space-y-4"
        >
          {formError && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/20 px-3.5 py-2.5 text-xs text-red-600 dark:text-red-400">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">รหัสสินค้า (SKU) *</label>
              <input
                type="text"
                required
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="เช่น SKU-BOX-001"
                className="owui-input font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">บาร์โค้ด (Barcode / EAN)</label>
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
            <label className="block text-xs font-medium mb-1">ชื่อสินค้า *</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="ระบุชื่อและรายละเอียดสินค้า"
              className="owui-input"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">หมวดหมู่</label>
              <select
                value={formCatId}
                onChange={(e) => setFormCatId(e.target.value)}
                className="owui-input"
              >
                <option value="">-- ไม่ระบุหมวดหมู่ --</option>
                {categories.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">ซัพพลายเออร์หลัก</label>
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

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">หน่วยนับ *</label>
              <input
                type="text"
                required
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="ชิ้น, กล่อง"
                className="owui-input"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">ต้นทุน/หน่วย (฿)</label>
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
              <label className="block text-xs font-medium mb-1">ราคาขาย (฿)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                className="owui-input tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">จุดเตือนขั้นต่ำ</label>
              <input
                type="number"
                min="0"
                value={minStock}
                onChange={(e) => setMinStock(e.target.value)}
                className="owui-input tabular-nums"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl bg-neutral-100/70 dark:bg-[#171717] p-3.5">
            <label className="flex items-center gap-2.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={trackLot}
                onChange={(e) => setTrackLot(e.target.checked)}
                className="rounded"
              />
              <span>บังคับระบุเลข Lot และวันหมดอายุเมื่อรับสินค้าเข้า</span>
            </label>

            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="rounded"
              />
              <span>เปิดใช้งาน</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setProductModalOpen(false)}
              className="owui-btn-secondary"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={saveProductMutation.isPending}
              className="owui-btn-primary"
            >
              {saveProductMutation.isPending ? 'กำลังบันทึก...' : 'บันทึกสินค้า'}
            </button>
          </div>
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
    </div>
  );
};

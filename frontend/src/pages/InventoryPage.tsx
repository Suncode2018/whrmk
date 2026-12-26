import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Download, Search } from 'lucide-react';
import { apiFetch } from '../api/client';
import type { Client, ExpiryStatus, ItemType, StockBalance, Warehouse } from '../types';
import { exportToCsv, formatCurrency, formatDate, formatNumber, formatPackBreakdown } from '../utils/format';

const ITEM_TYPE_META: Record<ItemType, { label: string; cls: string }> = {
  FG: { label: 'FG', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400' },
  RM: { label: 'RM', cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-400' },
  PKG: { label: 'PKG', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-400' },
  SEMI: { label: 'SEMI', cls: 'bg-purple-500/15 text-purple-700 dark:text-purple-400' },
  BULK: { label: 'BULK', cls: 'bg-neutral-500/15 text-neutral-700 dark:text-neutral-300' },
};

const EXPIRY_BADGE: Record<ExpiryStatus, { label: string; cls: string }> = {
  NORMAL: {
    label: 'ปกติ',
    cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  },
  NEAR_EXPIRY: {
    label: 'ใกล้หมดอายุ',
    cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  },
  EXPIRED: {
    label: 'หมดอายุแล้ว',
    cls: 'bg-red-500/15 text-red-700 dark:text-red-400',
  },
  NO_EXPIRY: {
    label: 'ไม่กำหนดวันหมดอายุ',
    cls: 'bg-neutral-200/80 text-neutral-600 dark:bg-white/[0.07] dark:text-neutral-400',
  },
};

export const InventoryPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [warehouseId, setWarehouseId] = useState<string>('ALL');
  const [clientId, setClientId] = useState<string>(searchParams.get('client_id') || 'ALL');
  const [itemType, setItemType] = useState<string>(searchParams.get('item_type') || 'ALL');
  const [expiryFilter, setExpiryFilter] = useState<string>(
    searchParams.get('expiry') || 'ALL'
  );

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQ(q), 250);
    return () => window.clearTimeout(timer);
  }, [q]);

  const { data: warehouses = [] } = useQuery<Warehouse[]>({
    queryKey: ['warehouses'],
    queryFn: () => apiFetch<Warehouse[]>('/api/warehouses'),
  });

  const { data: clients = [] } = useQuery<Client[]>({
    queryKey: ['clients-list'],
    queryFn: () => apiFetch<Client[]>('/api/clients'),
  });

  const { data: balances = [], isLoading } = useQuery<StockBalance[]>({
    queryKey: ['stock-balances', debouncedQ, warehouseId, clientId, itemType, expiryFilter],
    queryFn: () => {
      const params = new URLSearchParams();
      if (debouncedQ.trim()) params.set('q', debouncedQ.trim());
      if (warehouseId !== 'ALL') params.set('warehouse_id', warehouseId);
      if (clientId !== 'ALL') params.set('client_id', clientId);
      if (itemType !== 'ALL') params.set('item_type', itemType);
      if (expiryFilter !== 'ALL') params.set('expiry_filter', expiryFilter);
      params.set('hide_zero', 'true');
      return apiFetch<StockBalance[]>(`/api/stock/balances?${params.toString()}`);
    },
  });

  const totalUnits = balances.reduce((acc, b) => acc + b.quantity, 0);
  const totalValue = balances.reduce((acc, b) => acc + b.quantity * b.cost_price, 0);

  const handleExport = () => {
    exportToCsv(
      `inventory_balances_${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'คลังสินค้า',
        'โซน',
        'ชั้นวาง (Bin)',
        'SKU',
        'บาร์โค้ด',
        'ชื่อสินค้า',
        'เลข Lot',
        'วันหมดอายุ',
        'จำนวนคงเหลือ',
        'หน่วย',
        'ต้นทุนต่อหน่วย',
        'มูลค่ารวม',
      ],
      balances.map((b) => [
        `${b.warehouse_code} - ${b.warehouse_name}`,
        b.zone,
        b.bin_code,
        b.sku,
        b.barcode || '',
        b.product_name,
        b.lot_number,
        b.expiry_date || '',
        b.quantity,
        b.unit,
        b.cost_price,
        (b.quantity * b.cost_price).toFixed(2),
      ])
    );
  };

  return (
    <div className="space-y-5">
      {/* Header & Summary */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-neutral-900 dark:text-white">
            ยอดสต็อกแยกตามคลัง ชั้นวาง & ล็อตวันหมดอายุ
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
            พบ {formatNumber(balances.length)} รายการล็อต • รวม{' '}
            <span className="font-semibold text-neutral-800 dark:text-neutral-200">
              {formatNumber(totalUnits)} หน่วย
            </span>{' '}
            • มูลค่ารวม{' '}
            <span className="font-semibold text-neutral-800 dark:text-neutral-200">
              {formatCurrency(totalValue)}
            </span>
          </p>
        </div>

        <button type="button" onClick={handleExport} className="owui-btn-secondary">
          <Download className="w-4 h-4" />
          <span>Export CSV</span>
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400" />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="ค้นหาด้วย SKU, ชื่อย่อ, ชื่อสินค้า, เลข Lot, บาร์โค้ด หรือรหัสชั้นวาง (Bin)..."
            className="owui-pill-input pl-11"
          />
        </div>

        <select
          value={warehouseId}
          onChange={(e) => setWarehouseId(e.target.value)}
          className="owui-pill-input md:w-48"
        >
          <option value="ALL">ทุกคลังสินค้า</option>
          {warehouses.map((w) => (
            <option key={w.id} value={String(w.id)}>
              {w.code} — {w.name}
            </option>
          ))}
        </select>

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
          value={itemType}
          onChange={(e) => setItemType(e.target.value)}
          className="owui-pill-input md:w-32"
        >
          <option value="ALL">ทุกประเภท</option>
          <option value="RM">RM</option>
          <option value="PKG">PKG</option>
          <option value="FG">FG</option>
          <option value="SEMI">SEMI</option>
          <option value="BULK">BULK</option>
        </select>

        <div className="flex items-center rounded-2xl bg-neutral-100/90 dark:bg-[#212121] p-1 border border-neutral-200/80 dark:border-white/[0.08]">
          {[
            { id: 'ALL', label: 'ทั้งหมด' },
            { id: 'ALERT', label: 'ใกล้หมด/หมดอายุ' },
            { id: 'NEAR_EXPIRY', label: '≤30 วัน' },
            { id: 'EXPIRED', label: 'หมดอายุ' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setExpiryFilter(tab.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                expiryFilter === tab.id
                  ? 'bg-white text-neutral-950 shadow-2xs dark:bg-[#303030] dark:text-white'
                  : 'text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Balances Table */}
      <div className="owui-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="owui-table-th">คลัง / ชั้นวาง (Bin)</th>
                <th className="owui-table-th">สินค้า (SKU)</th>
                <th className="owui-table-th">เลข Lot</th>
                <th className="owui-table-th">วันหมดอายุ / สถานะ</th>
                <th className="owui-table-th text-right">คงเหลือ</th>
                <th className="owui-table-th text-right">มูลค่าต้นทุน</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-sm text-neutral-500">
                    กำลังโหลดข้อมูลยอดสต็อก...
                  </td>
                </tr>
              ) : balances.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-10 text-center text-sm text-neutral-500">
                    ไม่พบรายการสต็อกคงเหลือตามตัวกรองที่เลือก
                  </td>
                </tr>
              ) : (
                balances.map((b) => {
                  const badge = EXPIRY_BADGE[b.expiry_status];
                  return (
                    <tr
                      key={b.id}
                      className="hover:bg-neutral-50 dark:hover:bg-white/[0.03]"
                    >
                      <td className="owui-table-td">
                        <div className="font-mono text-xs font-semibold text-neutral-900 dark:text-white">
                          {b.warehouse_code} / {b.bin_code}
                        </div>
                        <div className="text-xs text-neutral-500">{b.zone}</div>
                      </td>
                      <td className="owui-table-td">
                        <div className="flex items-center gap-2.5">
                          {b.image_url && (
                            <img
                              src={b.image_url}
                              alt={b.product_name}
                              className="w-8 h-8 rounded-lg object-cover shrink-0 bg-neutral-100"
                            />
                          )}
                          <div>
                            {(() => {
                              const shortTitle = b.product_nickname || b.product_thai_name;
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
                                      {shortTitle || b.product_name}
                                    </span>
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-medium ${ITEM_TYPE_META[b.item_type || 'FG'].cls}`}
                                    >
                                      {b.item_type || 'FG'}
                                    </span>
                                  </div>
                                  {shortTitle && (
                                    <div className="text-xs text-neutral-500 dark:text-neutral-400">
                                      {b.product_name}
                                    </div>
                                  )}
                                </>
                              );
                            })()}
                            <div className="font-mono text-xs text-neutral-500">
                              {b.sku}
                              {b.client_name ? ` • ${b.client_name}` : ''}
                              {b.barcode ? ` • ${b.barcode}` : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="owui-table-td font-mono text-xs">{b.lot_number}</td>
                      <td className="owui-table-td">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs">{formatDate(b.expiry_date)}</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${badge.cls}`}
                          >
                            {badge.label}
                            {b.days_until_expiry !== null &&
                              (b.days_until_expiry < 0
                                ? ` (${Math.abs(b.days_until_expiry)} วัน)`
                                : ` (${b.days_until_expiry} วัน)`)}
                          </span>
                        </div>
                      </td>
                      <td className="owui-table-td text-right tabular-nums font-semibold">
                        <div>
                          {formatNumber(b.quantity)} {b.unit}
                        </div>
                        {(() => {
                          const breakdown = formatPackBreakdown(
                            b.quantity,
                            b.unit,
                            b.units_per_box,
                            b.box_unit_name,
                            b.boxes_per_carton,
                            b.carton_unit_name
                          );
                          return breakdown ? (
                            <div className="text-[11px] font-normal text-neutral-500">
                              ≈ {breakdown}
                            </div>
                          ) : null;
                        })()}
                      </td>
                      <td className="owui-table-td text-right tabular-nums text-xs text-neutral-600 dark:text-neutral-300">
                        {formatCurrency(b.quantity * b.cost_price)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

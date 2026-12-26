import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Boxes,
  CalendarClock,
  ClipboardList,
  Package,
  SlidersHorizontal,
  Wallet,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import type { DashboardSummary, TransactionType } from '../types';
import { formatCurrency, formatDate, formatDateTime, formatNumber } from '../utils/format';
import { STAGE_META } from './OrdersPage';

const TX_BADGE: Record<TransactionType, { label: string; cls: string }> = {
  INBOUND: {
    label: 'รับเข้า',
    cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  },
  OUTBOUND: {
    label: 'จ่ายออก',
    cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
  },
  TRANSFER: {
    label: 'โอนย้าย',
    cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-400',
  },
  ADJUSTMENT: {
    label: 'ปรับยอด',
    cls: 'bg-purple-500/15 text-purple-700 dark:text-purple-400',
  },
};

export const SummaryPage: React.FC = () => {
  const navigate = useNavigate();
  const { can } = useAuth();
  const canReceive = can('receiving', 'create');
  const canProduce = can('production_issue', 'create');
  const canDispatch = can('dispatch', 'create');
  const canTransfer = can('transfer', 'create');

  const { data, isLoading, error } = useQuery<DashboardSummary>({
    queryKey: ['dashboard-summary'],
    queryFn: () => apiFetch<DashboardSummary>('/api/dashboard/summary'),
  });

  if (isLoading) {
    return (
      <div className="py-16 text-center text-sm text-neutral-500 dark:text-neutral-400">
        กำลังโหลดข้อมูลสรุปสถานะคลังสินค้า...
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="owui-card p-6 text-sm text-red-500">
        ไม่สามารถโหลดข้อมูลได้: {error instanceof Error ? error.message : 'Unknown error'}
      </div>
    );
  }

  const alertExpiryTotal = data.near_expiry_count + data.expired_count;

  return (
    <div className="space-y-5">
      {/* Header & Quick Links */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base md:text-lg font-semibold text-neutral-900 dark:text-white">
            สรุปสถานะคลังสินค้า
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            ตรวจสอบยอดคงเหลือ มูลค่าสต็อก สินค้าใกล้หมด และวันหมดอายุแบบเรียลไทม์
          </p>
        </div>
        {(canReceive || canProduce || canDispatch || canTransfer) && (
          <div className="flex flex-wrap items-center gap-2">
            {canReceive && (
              <button
                type="button"
                onClick={() => navigate('/receiving')}
                className="owui-btn-primary"
              >
                <ArrowDownLeft className="w-4 h-4" />
                <span>รับเข้า</span>
              </button>
            )}
            {canProduce && (
              <button
                type="button"
                onClick={() => navigate('/production-issue')}
                className="owui-btn-secondary"
              >
                <ArrowUpRight className="w-4 h-4" />
                <span>เบิกผลิต</span>
              </button>
            )}
            {canDispatch && (
              <button
                type="button"
                onClick={() => navigate('/dispatch')}
                className="owui-btn-secondary"
              >
                <ArrowUpRight className="w-4 h-4" />
                <span>จัดส่ง (FG)</span>
              </button>
            )}
            {canTransfer && (
              <button
                type="button"
                onClick={() => navigate('/transfer')}
                className="owui-btn-secondary"
              >
                <ArrowLeftRight className="w-4 h-4" />
                <span>โอนย้าย</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* 4 Minimal KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="owui-card p-4">
          <div className="flex items-center justify-between text-neutral-500 dark:text-neutral-400">
            <span className="text-xs font-medium">รายการสินค้า (Active SKU)</span>
            <Package className="w-4 h-4" />
          </div>
          <div className="mt-2.5 text-2xl font-semibold tabular-nums text-neutral-900 dark:text-white">
            {formatNumber(data.total_products)}
          </div>
          <div className="mt-1 text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
            รวม {formatNumber(data.total_units_in_stock)} หน่วย ใน {data.warehouse_count} คลัง
          </div>
        </div>

        <div className="owui-card p-4">
          <div className="flex items-center justify-between text-neutral-500 dark:text-neutral-400">
            <span className="text-xs font-medium">มูลค่าสต็อกคงเหลือรวม</span>
            <Wallet className="w-4 h-4" />
          </div>
          <div className="mt-2.5 text-2xl font-semibold tabular-nums text-neutral-900 dark:text-white">
            {formatCurrency(data.total_inventory_value)}
          </div>
          <div className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            คำนวณจากราคาต้นทุนต่อหน่วย
          </div>
        </div>

        <div
          onClick={() => navigate('/products?low=1')}
          className="owui-card p-4 cursor-pointer hover:border-amber-500/40 transition-colors"
        >
          <div className="flex items-center justify-between text-neutral-500 dark:text-neutral-400">
            <span className="text-xs font-medium">สินค้าต่ำกว่าเกณฑ์ (Low Stock)</span>
            <AlertTriangle
              className={`w-4 h-4 ${
                data.low_stock_count > 0 ? 'text-amber-500' : 'text-neutral-400'
              }`}
            />
          </div>
          <div
            className={`mt-2.5 text-2xl font-semibold tabular-nums ${
              data.low_stock_count > 0
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-neutral-900 dark:text-white'
            }`}
          >
            {formatNumber(data.low_stock_count)}
          </div>
          <div className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            คลิกเพื่อดูรายการที่ต้องสั่งซื้อเพิ่ม
          </div>
        </div>

        <div
          onClick={() => navigate('/inventory?expiry=ALERT')}
          className="owui-card p-4 cursor-pointer hover:border-red-500/40 transition-colors"
        >
          <div className="flex items-center justify-between text-neutral-500 dark:text-neutral-400">
            <span className="text-xs font-medium">ล็อตใกล้หมดอายุ / หมดอายุ</span>
            <CalendarClock
              className={`w-4 h-4 ${
                alertExpiryTotal > 0 ? 'text-red-500' : 'text-neutral-400'
              }`}
            />
          </div>
          <div
            className={`mt-2.5 text-2xl font-semibold tabular-nums ${
              alertExpiryTotal > 0
                ? 'text-red-600 dark:text-red-400'
                : 'text-neutral-900 dark:text-white'
            }`}
          >
            {formatNumber(alertExpiryTotal)}
          </div>
          <div className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            ใกล้หมดอายุ (≤30 วัน) {data.near_expiry_count} • หมดอายุแล้ว {data.expired_count}
          </div>
        </div>
      </div>

      {/* Unified Slim OEM FG / RM / PK & Urgent Backlog Bar */}
      <div className="owui-card px-4 py-2.5 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
          <button
            type="button"
            onClick={() => navigate('/inventory?item_type=FG')}
            className="inline-flex items-center gap-1.5 text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white transition-colors"
          >
            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
            <span>FG</span>
            <span className="font-semibold tabular-nums text-neutral-900 dark:text-white">
              {formatNumber(data.fg_units)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/inventory?item_type=RM')}
            className="inline-flex items-center gap-1.5 text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white transition-colors"
          >
            <span className="w-2 h-2 rounded-full bg-sky-500 shrink-0" />
            <span>RM</span>
            <span className="font-semibold tabular-nums text-neutral-900 dark:text-white">
              {formatNumber(data.rm_units)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/inventory?item_type=PKG')}
            className="inline-flex items-center gap-1.5 text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white transition-colors"
          >
            <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
            <span>PK</span>
            <span className="font-semibold tabular-nums text-neutral-900 dark:text-white">
              {formatNumber(data.pkg_units)}
            </span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => navigate('/orders?priority=URGENT')}
          className="inline-flex items-center gap-1.5 text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-white transition-colors"
        >
          <span>งานค้างส่งด่วน</span>
          <span
            className={`font-semibold tabular-nums ${
              data.urgent_backlog_count > 0
                ? 'text-red-600 dark:text-red-400'
                : 'text-neutral-900 dark:text-white'
            }`}
          >
            {formatNumber(data.urgent_backlog_count)}
          </span>
          <span className="text-neutral-400 dark:text-neutral-500 tabular-nums">
            / {formatNumber(data.active_orders_count)} งาน · {data.client_count} แบรนด์
          </span>
        </button>
      </div>

      {/* Urgent Backlog Orders Panel */}
      {data.urgent_orders.length > 0 && (
        <div className="owui-card overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-200/80 dark:border-white/[0.07]">
            <div className="flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-red-500" />
              <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                งานค้างส่งเร่งด่วน & แผนผลิตล่าสุด
              </h3>
            </div>
            <button
              type="button"
              onClick={() => navigate('/orders')}
              className="text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
            >
              ดูบอร์ดงานทั้งหมด →
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="owui-table-th">ใบงาน / สินค้า</th>
                  <th className="owui-table-th">แบรนด์</th>
                  <th className="owui-table-th">สถานะ</th>
                  <th className="owui-table-th text-right">จำนวนค้างส่ง</th>
                </tr>
              </thead>
              <tbody>
                {data.urgent_orders.slice(0, 6).map((o) => (
                  <tr
                    key={o.id}
                    onClick={() => navigate(`/orders?client_id=${o.client_id}`)}
                    className="cursor-pointer hover:bg-neutral-50 dark:hover:bg-white/[0.03]"
                  >
                    <td className="owui-table-td">
                      <div className="flex items-center gap-2.5">
                        {o.product_image_url && (
                          <img
                            src={o.product_image_url}
                            alt={o.product_name}
                            className="w-8 h-8 rounded-lg object-cover shrink-0 bg-neutral-100"
                          />
                        )}
                        <div>
                          <div className="font-medium text-neutral-900 dark:text-neutral-100">
                            {o.product_name}
                          </div>
                          <div className="font-mono text-[11px] text-neutral-500">
                            {o.order_no}
                            {o.packaging_spec ? ` • ${o.packaging_spec}` : ''}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="owui-table-td text-xs">{o.client_name}</td>
                    <td className="owui-table-td">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${STAGE_META[o.stage].cls}`}
                      >
                        {STAGE_META[o.stage].label}
                      </span>
                    </td>
                    <td className="owui-table-td text-right tabular-nums text-xs font-semibold">
                      {formatNumber(o.remaining_qty)} {o.product_unit}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Alert Tables: Low Stock & Expiry */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="owui-card overflow-hidden flex flex-col">
          <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-200/80 dark:border-white/[0.07]">
            <div className="flex items-center gap-2">
              <Boxes className="w-4 h-4 text-amber-500" />
              <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                แจ้งเตือนสต็อกต่ำกว่าเกณฑ์ (Min Stock)
              </h3>
            </div>
            <button
              type="button"
              onClick={() => navigate('/products')}
              className="text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
            >
              ดูทั้งหมด →
            </button>
          </div>
          <div className="overflow-x-auto">
            {data.low_stock_items.length === 0 ? (
              <div className="p-8 text-center text-xs text-neutral-500">
                สต็อกสินค้าทุกรายการอยู่ในเกณฑ์ปกติ
              </div>
            ) : (
              <table className="w-full">
                <thead>
                  <tr>
                    <th className="owui-table-th">SKU / สินค้า</th>
                    <th className="owui-table-th text-right">คงเหลือ</th>
                    <th className="owui-table-th text-right">ขั้นต่ำ</th>
                  </tr>
                </thead>
                <tbody>
                  {data.low_stock_items.slice(0, 6).map((item) => (
                    <tr
                      key={item.id}
                      className="hover:bg-neutral-50 dark:hover:bg-white/[0.03]"
                    >
                      <td className="owui-table-td">
                        <div className="font-mono text-xs text-neutral-500 dark:text-neutral-400">
                          {item.sku}
                        </div>
                        <div className="font-medium text-neutral-900 dark:text-neutral-100">
                          {item.name}
                        </div>
                      </td>
                      <td className="owui-table-td text-right tabular-nums font-semibold text-amber-600 dark:text-amber-400">
                        {formatNumber(item.total_stock)} {item.unit}
                      </td>
                      <td className="owui-table-td text-right tabular-nums text-neutral-500">
                        {formatNumber(item.min_stock_level)} {item.unit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        <div className="owui-card overflow-hidden flex flex-col">
          <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-200/80 dark:border-white/[0.07]">
            <div className="flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-red-500" />
              <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                ล็อตสินค้าที่ควรระบายก่อน (FEFO / Near Expiry)
              </h3>
            </div>
            <button
              type="button"
              onClick={() => navigate('/inventory')}
              className="text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
            >
              ดูทั้งหมด →
            </button>
          </div>
          <div className="overflow-x-auto">
            {data.near_expiry_items.length === 0 ? (
              <div className="p-8 text-center text-xs text-neutral-500">
                ไม่มีล็อตสินค้าที่ใกล้หมดอายุภายใน 30 วัน
              </div>
            ) : (
              <table className="w-full">
                <thead>
                  <tr>
                    <th className="owui-table-th">สินค้า / ชั้นวาง</th>
                    <th className="owui-table-th">เลข Lot / วันหมดอายุ</th>
                    <th className="owui-table-th text-right">จำนวน</th>
                  </tr>
                </thead>
                <tbody>
                  {data.near_expiry_items.slice(0, 6).map((lot) => (
                    <tr
                      key={lot.id}
                      className="hover:bg-neutral-50 dark:hover:bg-white/[0.03]"
                    >
                      <td className="owui-table-td">
                        <div className="font-medium text-neutral-900 dark:text-neutral-100">
                          {lot.product_name}
                        </div>
                        <div className="text-xs font-mono text-neutral-500">
                          {lot.warehouse_code} / {lot.bin_code}
                        </div>
                      </td>
                      <td className="owui-table-td">
                        <div className="font-mono text-xs">{lot.lot_number}</div>
                        <div
                          className={`text-xs font-medium ${
                            lot.expiry_status === 'EXPIRED'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {formatDate(lot.expiry_date)}{' '}
                          {lot.days_until_expiry !== null &&
                            (lot.days_until_expiry < 0
                              ? `(หมดอายุ ${Math.abs(lot.days_until_expiry)} วัน)`
                              : `(เหลือ ${lot.days_until_expiry} วัน)`)}
                        </div>
                      </td>
                      <td className="owui-table-td text-right tabular-nums font-medium">
                        {formatNumber(lot.quantity)} {lot.unit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>

      {/* Recent Stock Ledger */}
      <div className="owui-card overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-200/80 dark:border-white/[0.07]">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-neutral-400" />
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              ความเคลื่อนไหวสต็อกล่าสุด
            </h3>
          </div>
          <button
            type="button"
            onClick={() => navigate('/ledger')}
            className="text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
          >
            ดูประวัติทั้งหมด →
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="owui-table-th">เลขที่เอกสาร</th>
                <th className="owui-table-th">ประเภท</th>
                <th className="owui-table-th">รายละเอียดรายการ</th>
                <th className="owui-table-th">อ้างอิง / หมายเหตุ</th>
                <th className="owui-table-th">ผู้บันทึก / เวลา</th>
              </tr>
            </thead>
            <tbody>
              {data.recent_transactions.map((tx) => {
                const badge = TX_BADGE[tx.tx_type];
                return (
                  <tr
                    key={tx.id}
                    className="hover:bg-neutral-50 dark:hover:bg-white/[0.03]"
                  >
                    <td className="owui-table-td font-mono text-xs font-medium">
                      {tx.doc_no}
                    </td>
                    <td className="owui-table-td">
                      <span
                        className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                    </td>
                    <td className="owui-table-td text-xs">
                      {tx.items.map((it) => (
                        <div key={it.id} className="py-0.5">
                          <span className="font-mono text-neutral-500">{it.sku}</span>{' '}
                          <span className="font-medium">{it.product_name}</span>{' '}
                          <span className="tabular-nums font-semibold">
                            ({it.quantity > 0 && tx.tx_type === 'ADJUSTMENT' ? `+${it.quantity}` : it.quantity}{' '}
                            {it.unit})
                          </span>
                        </div>
                      ))}
                    </td>
                    <td className="owui-table-td text-xs text-neutral-500 dark:text-neutral-400">
                      {tx.reference_no && (
                        <div className="font-mono text-neutral-700 dark:text-neutral-300">
                          {tx.reference_no}
                        </div>
                      )}
                      <div>{tx.note || '-'}</div>
                    </td>
                    <td className="owui-table-td text-xs text-neutral-500 dark:text-neutral-400">
                      <div className="text-neutral-800 dark:text-neutral-200">
                        {tx.created_by_name}
                      </div>
                      <div>{formatDateTime(tx.created_at)}</div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

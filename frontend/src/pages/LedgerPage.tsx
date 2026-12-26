import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Eye, Search } from 'lucide-react';
import { apiFetch } from '../api/client';
import { Modal } from '../components/Modal';
import type { StockTransaction, TransactionType } from '../types';
import {
  exportToCsv,
  formatCurrency,
  formatDate,
  formatDateTime,
  formatNumber,
} from '../utils/format';

const TX_BADGE: Record<TransactionType, { label: string; cls: string }> = {
  INBOUND: {
    label: 'รับเข้า (Inbound)',
    cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  },
  OUTBOUND: {
    label: 'เบิกออก (Outbound)',
    cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
  },
  TRANSFER: {
    label: 'โอนย้าย (Transfer)',
    cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-400',
  },
  ADJUSTMENT: {
    label: 'ปรับยอด (Adjustment)',
    cls: 'bg-purple-500/15 text-purple-700 dark:text-purple-400',
  },
};

export const LedgerPage: React.FC = () => {
  const [txType, setTxType] = useState<string>('ALL');
  const [q, setQ] = useState('');
  const [selectedTx, setSelectedTx] = useState<StockTransaction | null>(null);

  const { data: transactions = [], isLoading } = useQuery<StockTransaction[]>({
    queryKey: ['transactions', txType, q],
    queryFn: () => {
      const params = new URLSearchParams();
      if (txType !== 'ALL') params.set('tx_type', txType);
      if (q.trim()) params.set('q', q.trim());
      return apiFetch<StockTransaction[]>(`/api/stock/transactions?${params.toString()}`);
    },
  });

  const handleExport = () => {
    const rows: (string | number)[][] = [];
    transactions.forEach((tx) => {
      tx.items.forEach((it) => {
        rows.push([
          tx.doc_no,
          tx.tx_type,
          formatDateTime(tx.created_at),
          tx.reference_no || '',
          tx.supplier_name || '',
          it.sku,
          it.product_name,
          it.from_location_label || '',
          it.to_location_label || '',
          it.lot_number,
          it.expiry_date || '',
          it.quantity,
          it.unit,
          it.unit_cost,
          tx.created_by_name,
          tx.note || '',
        ]);
      });
    });

    exportToCsv(
      `stock_ledger_${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'เลขที่เอกสาร',
        'ประเภท',
        'วันที่ทำรายการ',
        'เลขอ้างอิง',
        'คู่ค้า',
        'SKU',
        'สินค้า',
        'ต้นทาง',
        'ปลายทาง',
        'เลข Lot',
        'วันหมดอายุ',
        'จำนวน',
        'หน่วย',
        'ต้นทุนต่อหน่วย',
        'ผู้บันทึก',
        'หมายเหตุ',
      ],
      rows
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-neutral-900 dark:text-white">
            ประวัติความเคลื่อนไหวสต็อก (Stock Ledger)
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            ตรวจสอบย้อนหลังทุกเอกสารรับเข้า เบิกออก โอนย้าย และปรับปรุงยอดสต็อก
          </p>
        </div>

        <button type="button" onClick={handleExport} className="owui-btn-secondary">
          <Download className="w-4 h-4" />
          <span>Export CSV</span>
        </button>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400" />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="ค้นหาเลขที่เอกสาร (เช่น IN-2026...), เลขอ้างอิง PO หรือหมายเหตุ..."
            className="owui-pill-input pl-11"
          />
        </div>

        <div className="flex flex-wrap items-center rounded-2xl bg-neutral-100/90 dark:bg-[#212121] p-1 border border-neutral-200/80 dark:border-white/[0.08]">
          {[
            { id: 'ALL', label: 'ทั้งหมด' },
            { id: 'INBOUND', label: 'รับเข้า' },
            { id: 'OUTBOUND', label: 'เบิกออก' },
            { id: 'TRANSFER', label: 'โอนย้าย' },
            { id: 'ADJUSTMENT', label: 'ปรับยอด' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTxType(t.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                txType === t.id
                  ? 'bg-white text-neutral-950 shadow-2xs dark:bg-[#303030] dark:text-white'
                  : 'text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Ledger Table */}
      <div className="owui-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="owui-table-th">เลขที่เอกสาร</th>
                <th className="owui-table-th">ประเภท</th>
                <th className="owui-table-th">รายการสินค้า</th>
                <th className="owui-table-th">อ้างอิง / คู่ค้า</th>
                <th className="owui-table-th">ผู้บันทึก / เวลา</th>
                <th className="owui-table-th text-right">รายละเอียด</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-sm text-neutral-500">
                    กำลังโหลดประวัติเอกสาร...
                  </td>
                </tr>
              ) : transactions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-10 text-center text-sm text-neutral-500">
                    ไม่พบประวัติเอกสารที่ค้นหา
                  </td>
                </tr>
              ) : (
                transactions.map((tx) => {
                  const badge = TX_BADGE[tx.tx_type];
                  return (
                    <tr
                      key={tx.id}
                      className="hover:bg-neutral-50 dark:hover:bg-white/[0.03]"
                    >
                      <td className="owui-table-td font-mono text-xs font-semibold">
                        {tx.doc_no}
                      </td>
                      <td className="owui-table-td">
                        <span
                          className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="owui-table-td text-xs space-y-1">
                        {tx.items.map((it) => (
                          <div key={it.id}>
                            <span className="font-mono text-neutral-500">{it.sku}</span>{' '}
                            <span className="font-medium">{it.product_name}</span>{' '}
                            <span className="font-mono text-neutral-500">
                              [Lot: {it.lot_number}]
                            </span>{' '}
                            <span className="font-semibold tabular-nums">
                              × {it.quantity > 0 && tx.tx_type === 'ADJUSTMENT' ? `+${it.quantity}` : formatNumber(it.quantity)}{' '}
                              {it.unit}
                            </span>
                          </div>
                        ))}
                      </td>
                      <td className="owui-table-td text-xs">
                        {tx.reference_no && (
                          <div className="font-mono font-medium">{tx.reference_no}</div>
                        )}
                        {tx.supplier_name && (
                          <div className="text-neutral-500">{tx.supplier_name}</div>
                        )}
                        {tx.note && (
                          <div className="text-neutral-400 truncate max-w-xs">{tx.note}</div>
                        )}
                        {!tx.reference_no && !tx.supplier_name && !tx.note && (
                          <span className="text-neutral-400">-</span>
                        )}
                      </td>
                      <td className="owui-table-td text-xs">
                        <div className="font-medium">{tx.created_by_name}</div>
                        <div className="text-neutral-500">{formatDateTime(tx.created_at)}</div>
                      </td>
                      <td className="owui-table-td text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedTx(tx)}
                          className="owui-btn-ghost text-xs px-2.5 py-1.5"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>ดูบิล</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Document Detail Modal */}
      <Modal
        open={Boolean(selectedTx)}
        onClose={() => setSelectedTx(null)}
        title={selectedTx ? `เอกสารเลขที่ ${selectedTx.doc_no}` : ''}
        subtitle={
          selectedTx
            ? `บันทึกโดย ${selectedTx.created_by_name} เมื่อ ${formatDateTime(selectedTx.created_at)}`
            : ''
        }
        maxWidth="max-w-3xl"
      >
        {selectedTx && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-xl bg-neutral-50 dark:bg-[#171717] p-3.5 text-xs">
              <div>
                <div className="text-neutral-500">ประเภทเอกสาร</div>
                <div className="font-semibold mt-0.5">
                  {TX_BADGE[selectedTx.tx_type].label}
                </div>
              </div>
              <div>
                <div className="text-neutral-500">เลขที่อ้างอิง</div>
                <div className="font-mono font-medium mt-0.5">
                  {selectedTx.reference_no || '-'}
                </div>
              </div>
              <div>
                <div className="text-neutral-500">คู่ค้า (Supplier)</div>
                <div className="font-medium mt-0.5">
                  {selectedTx.supplier_name || '-'}
                </div>
              </div>
              {selectedTx.note && (
                <div className="col-span-2 sm:col-span-3">
                  <div className="text-neutral-500">หมายเหตุ</div>
                  <div className="mt-0.5">{selectedTx.note}</div>
                </div>
              )}
            </div>

            <div className="border rounded-xl overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className="owui-table-th">SKU / สินค้า</th>
                    <th className="owui-table-th">ต้นทาง → ปลายทาง</th>
                    <th className="owui-table-th">Lot / วันหมดอายุ</th>
                    <th className="owui-table-th text-right">จำนวน</th>
                    <th className="owui-table-th text-right">ต้นทุน/หน่วย</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedTx.items.map((it) => (
                    <tr key={it.id}>
                      <td className="owui-table-td text-xs">
                        <div className="font-mono font-semibold">{it.sku}</div>
                        <div>{it.product_name}</div>
                      </td>
                      <td className="owui-table-td font-mono text-xs">
                        {it.from_location_label || '-'} → {it.to_location_label || '-'}
                      </td>
                      <td className="owui-table-td text-xs">
                        <div className="font-mono">{it.lot_number}</div>
                        <div className="text-neutral-500">
                          {it.expiry_date ? `EXP: ${formatDate(it.expiry_date)}` : ''}
                        </div>
                      </td>
                      <td className="owui-table-td text-right tabular-nums font-semibold text-xs">
                        <div>
                          {formatNumber(it.quantity)} {it.unit}
                        </div>
                        {it.calc_note && (
                          <div className="text-[11px] font-normal text-sky-600 dark:text-sky-400 mt-0.5">
                            {it.calc_note}
                          </div>
                        )}
                      </td>
                      <td className="owui-table-td text-right tabular-nums text-xs">
                        {formatCurrency(it.unit_cost)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

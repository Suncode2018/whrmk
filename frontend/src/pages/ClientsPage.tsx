import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  ClipboardList,
  Edit3,
  Package,
  Plus,
  Search,
  Store,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { Modal } from '../components/Modal';
import { useAuth } from '../context/AuthContext';
import type { Client } from '../types';
import { formatNumber } from '../utils/format';

export const ClientsPage: React.FC = () => {
  const { can } = useAuth();
  const canCreate = can('clients', 'create');
  const canUpdate = can('clients', 'update');
  const qc = useQueryClient();
  const navigate = useNavigate();

  const [q, setQ] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Client | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [channels, setChannels] = useState('');
  const [note, setNote] = useState('');
  const [isActive, setIsActive] = useState(true);

  const { data: clients = [], isLoading } = useQuery<Client[]>({
    queryKey: ['clients', q],
    queryFn: () => {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      return apiFetch<Client[]>(`/api/clients?${params.toString()}`);
    },
  });

  const openCreate = () => {
    setEditing(null);
    setCode('');
    setName('');
    setContactName('');
    setPhone('');
    setChannels('ออนไลน์');
    setNote('');
    setIsActive(true);
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (c: Client) => {
    setEditing(c);
    setCode(c.code);
    setName(c.name);
    setContactName(c.contact_name || '');
    setPhone(c.phone || '');
    setChannels(c.channels || '');
    setNote(c.note || '');
    setIsActive(c.is_active);
    setFormError(null);
    setModalOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        code,
        name,
        contact_name: contactName.trim() || null,
        phone: phone.trim() || null,
        channels: channels.trim() || null,
        note: note.trim() || null,
        is_active: isActive,
      };
      if (editing) {
        return apiFetch<Client>(`/api/clients/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch<Client>('/api/clients', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['clients'] });
      void qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      setModalOpen(false);
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ');
    },
  });

  const totalSkus = clients.reduce((sum, c) => sum + c.product_count, 0);
  const totalOrders = clients.reduce((sum, c) => sum + c.active_order_count, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-neutral-900 dark:text-white">
            ลูกค้า / แบรนด์ (OEM Clients)
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
            ทั้งหมด {formatNumber(clients.length)} แบรนด์ • {formatNumber(totalSkus)} SKUs •{' '}
            {formatNumber(totalOrders)} ใบงานที่กำลังดำเนินการ
          </p>
        </div>
        {canCreate && (
          <button type="button" onClick={openCreate} className="owui-btn-primary">
            <Plus className="w-4 h-4" />
            <span>เพิ่มแบรนด์ใหม่</span>
          </button>
        )}
      </div>

      <div className="relative">
        <Search className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400" />
        <input
          type="text"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="ค้นหาชื่อแบรนด์ รหัสลูกค้า หรือช่องทางจำหน่าย..."
          className="owui-pill-input pl-11"
        />
      </div>

      {isLoading ? (
        <div className="py-16 text-center text-sm text-neutral-500">
          กำลังโหลดข้อมูลแบรนด์ลูกค้า...
        </div>
      ) : clients.length === 0 ? (
        <div className="owui-card p-10 text-center text-sm text-neutral-500">
          ไม่พบข้อมูลแบรนด์ลูกค้า
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {clients.map((c) => {
            const channelList = (c.channels || '')
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
            return (
              <div
                key={c.id}
                className={`owui-card p-5 flex flex-col justify-between gap-4 ${
                  !c.is_active ? 'opacity-60' : ''
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-neutral-100 dark:bg-white/[0.07] text-neutral-700 dark:text-neutral-200">
                        <Store className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-neutral-900 dark:text-white truncate">
                          {c.name}
                        </div>
                        <div className="font-mono text-[11px] text-neutral-500">
                          {c.code}
                        </div>
                      </div>
                    </div>
                    {canUpdate && (
                      <button
                        type="button"
                        onClick={() => openEdit(c)}
                        className="owui-btn-ghost p-1.5 text-neutral-400 hover:text-neutral-900 dark:hover:text-white"
                        title="แก้ไขแบรนด์"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {channelList.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {channelList.map((ch) => (
                        <span
                          key={ch}
                          className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-neutral-100 dark:bg-white/[0.07] text-neutral-600 dark:text-neutral-300"
                        >
                          {ch}
                        </span>
                      ))}
                    </div>
                  )}

                  {c.note && (
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 line-clamp-2">
                      {c.note}
                    </p>
                  )}

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-neutral-200/70 dark:border-white/[0.06]">
                    <div>
                      <div className="text-[11px] text-neutral-500">SKU</div>
                      <div className="text-base font-semibold tabular-nums text-neutral-900 dark:text-white">
                        {formatNumber(c.product_count)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-neutral-500">สต็อก FG</div>
                      <div className="text-base font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {formatNumber(c.fg_units)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-neutral-500">งานค้างส่ง</div>
                      <div
                        className={`text-base font-semibold tabular-nums ${
                          c.active_order_count > 0
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-neutral-900 dark:text-white'
                        }`}
                      >
                        {formatNumber(c.active_order_count)}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => navigate(`/products?client_id=${c.id}`)}
                    className="owui-btn-secondary flex-1 text-xs py-2"
                  >
                    <Package className="w-3.5 h-3.5" />
                    <span>ดูสินค้า</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate(`/orders?client_id=${c.id}`)}
                    className="owui-btn-secondary flex-1 text-xs py-2"
                  >
                    <ClipboardList className="w-3.5 h-3.5" />
                    <span>ดูงานค้างส่ง</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `แก้ไขแบรนด์: ${editing.code}` : 'เพิ่มแบรนด์ลูกค้าใหม่'}
        subtitle="บันทึกข้อมูลเจ้าของแบรนด์และช่องทางจำหน่ายหลัก"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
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
              <label className="block text-xs font-medium mb-1">รหัสแบรนด์ *</label>
              <input
                type="text"
                required
                maxLength={32}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="เช่น CLI-PIMRY"
                className="owui-input font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">ชื่อแบรนด์ / ลูกค้า *</label>
              <input
                type="text"
                required
                maxLength={150}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="เช่น Pimrypie"
                className="owui-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">ผู้ติดต่อ</label>
              <input
                type="text"
                maxLength={120}
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                className="owui-input"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">เบอร์โทร</label>
              <input
                type="text"
                maxLength={50}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="owui-input"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">ช่องทางจำหน่าย (คั่นด้วย ,)</label>
            <input
              type="text"
              maxLength={120}
              value={channels}
              onChange={(e) => setChannels(e.target.value)}
              placeholder="7-11,คลินิก,ออนไลน์"
              className="owui-input"
            />
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">หมายเหตุ</label>
            <textarea
              rows={2}
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="owui-input"
            />
          </div>

          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="rounded"
            />
            <span>เปิดใช้งาน</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="owui-btn-secondary"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="owui-btn-primary"
            >
              {saveMutation.isPending ? 'กำลังบันทึก...' : 'บันทึกข้อมูล'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

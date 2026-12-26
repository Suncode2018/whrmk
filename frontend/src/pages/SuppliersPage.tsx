import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Edit3, Plus, Search } from 'lucide-react';
import { apiFetch } from '../api/client';
import { Modal } from '../components/Modal';
import { useAuth } from '../context/AuthContext';
import type { Supplier } from '../types';

export const SuppliersPage: React.FC = () => {
  const { can } = useAuth();
  const canCreate = can('suppliers', 'create');
  const canUpdate = can('suppliers', 'update');
  const qc = useQueryClient();

  const [q, setQ] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [code, setCode] = useState('');
  const [legacyCode, setLegacyCode] = useState('');
  const [name, setName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [isActive, setIsActive] = useState(true);

  const { data: suppliers = [], isLoading } = useQuery<Supplier[]>({
    queryKey: ['suppliers', q],
    queryFn: () => {
      const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
      return apiFetch<Supplier[]>(`/api/suppliers${qs}`);
    },
  });

  const openCreate = () => {
    setEditing(null);
    setCode('');
    setLegacyCode('');
    setName('');
    setContactName('');
    setPhone('');
    setEmail('');
    setAddress('');
    setIsActive(true);
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (s: Supplier) => {
    setEditing(s);
    setCode(s.code);
    setLegacyCode(s.legacy_code || '');
    setName(s.name);
    setContactName(s.contact_name || '');
    setPhone(s.phone || '');
    setEmail(s.email || '');
    setAddress(s.address || '');
    setIsActive(s.is_active);
    setError(null);
    setModalOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        code,
        legacy_code: legacyCode.trim() || null,
        name,
        contact_name: contactName || null,
        phone: phone || null,
        email: email || null,
        address: address || null,
        is_active: isActive,
      };
      if (editing) {
        return apiFetch<Supplier>(`/api/suppliers/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch<Supplier>('/api/suppliers', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['suppliers'] });
      void qc.invalidateQueries({ queryKey: ['suppliers-active'] });
      setModalOpen(false);
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ'),
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-neutral-900 dark:text-white">
            ข้อมูลคู่ค้า / ซัพพลายเออร์ (Suppliers)
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            จัดการรายชื่อผู้จัดจำหน่ายสำหรับอ้างอิงในใบรับสินค้าเข้าคลัง
          </p>
        </div>
        {canCreate && (
          <button type="button" onClick={openCreate} className="owui-btn-primary">
            <Plus className="w-4 h-4" />
            <span>เพิ่มคู่ค้าใหม่</span>
          </button>
        )}
      </div>

      <div className="relative">
        <Search className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400" />
        <input
          type="text"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="ค้นหารหัสคู่ค้า (SUP-xxxx / รหัสเดิม), ชื่อบริษัท หรือผู้ติดต่อ..."
          className="owui-pill-input pl-11"
        />
      </div>

      <div className="owui-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="owui-table-th">รหัสคู่ค้า</th>
                <th className="owui-table-th">ชื่อบริษัท / ร้านค้า</th>
                <th className="owui-table-th">ผู้ติดต่อ</th>
                <th className="owui-table-th">โทรศัพท์ / อีเมล</th>
                <th className="owui-table-th text-center">สถานะ</th>
                {canUpdate && <th className="owui-table-th text-right">จัดการ</th>}
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-sm text-neutral-500">
                    กำลังโหลดข้อมูลคู่ค้า...
                  </td>
                </tr>
              ) : suppliers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-10 text-center text-sm text-neutral-500">
                    ไม่พบรายการคู่ค้า
                  </td>
                </tr>
              ) : (
                suppliers.map((s) => (
                  <tr
                    key={s.id}
                    className="hover:bg-neutral-50 dark:hover:bg-white/[0.03]"
                  >
                    <td className="owui-table-td font-mono text-xs font-semibold">
                      <div>{s.code}</div>
                      {s.legacy_code && s.legacy_code !== s.code && (
                        <div className="text-[10px] font-normal text-neutral-400">
                          เดิม: {s.legacy_code}
                        </div>
                      )}
                    </td>
                    <td className="owui-table-td">
                      <div className="font-medium text-neutral-900 dark:text-neutral-100">
                        {s.name}
                      </div>
                      <div className="text-xs text-neutral-500">{s.address || ''}</div>
                    </td>
                    <td className="owui-table-td text-xs">{s.contact_name || '-'}</td>
                    <td className="owui-table-td text-xs">
                      <div>{s.phone || '-'}</div>
                      <div className="text-neutral-500">{s.email || ''}</div>
                    </td>
                    <td className="owui-table-td text-center">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] ${
                          s.is_active
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                            : 'bg-neutral-200 text-neutral-500 dark:bg-white/10'
                        }`}
                      >
                        {s.is_active ? 'ปกติ' : 'ระงับ'}
                      </span>
                    </td>
                    {canUpdate && (
                      <td className="owui-table-td text-right">
                        <button
                          type="button"
                          onClick={() => openEdit(s)}
                          className="owui-btn-ghost text-xs px-2.5 py-1"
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

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `แก้ไขข้อมูลคู่ค้า: ${editing.code}` : 'เพิ่มคู่ค้าใหม่'}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
          className="space-y-3.5"
        >
          {error && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/20 p-3 text-xs text-red-500">
              {error}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">รหัสคู่ค้า *</label>
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="SUP-0001"
                className="owui-input font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">รหัสเดิม (Legacy Code)</label>
              <input
                type="text"
                value={legacyCode}
                onChange={(e) => setLegacyCode(e.target.value)}
                placeholder="เช่น 20001 หรือ ค004"
                className="owui-input font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">ชื่อบริษัท / คู่ค้า *</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="owui-input"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">ชื่อผู้ติดต่อ</label>
              <input
                type="text"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                className="owui-input"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">เบอร์โทรศัพท์</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="owui-input"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">อีเมล</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="owui-input"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">ที่อยู่</label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="owui-input"
            />
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            <span>เปิดใช้งานคู่ค้ารายนี้</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="owui-btn-secondary"
            >
              ยกเลิก
            </button>
            <button type="submit" className="owui-btn-primary">
              บันทึก
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

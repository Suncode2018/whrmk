import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Edit3, Plus, Shield } from 'lucide-react';
import { apiFetch } from '../api/client';
import { Modal } from '../components/Modal';
import type { User, UserRole } from '../types';
import { formatDateTime } from '../utils/format';

export const UsersPage: React.FC = () => {
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('staff');
  const [isActive, setIsActive] = useState(true);

  const { data: users = [], isLoading } = useQuery<User[]>({
    queryKey: ['users'],
    queryFn: () => apiFetch<User[]>('/api/users'),
  });

  const openCreate = () => {
    setEditing(null);
    setUsername('');
    setFullName('');
    setPassword('');
    setRole('staff');
    setIsActive(true);
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (u: User) => {
    setEditing(u);
    setUsername(u.username);
    setFullName(u.full_name);
    setPassword('');
    setRole(u.role);
    setIsActive(u.is_active);
    setError(null);
    setModalOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      if (editing) {
        return apiFetch<User>(`/api/users/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            full_name: fullName,
            role,
            is_active: isActive,
            ...(password.trim() ? { password: password.trim() } : {}),
          }),
        });
      }
      return apiFetch<User>('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          username,
          password,
          full_name: fullName,
          role,
          is_active: isActive,
        }),
      });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['users'] });
      setModalOpen(false);
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ'),
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-neutral-900 dark:text-white">
            จัดการผู้ใช้งานและสิทธิ์ (Users & Roles)
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            กำหนดสิทธิ์ Admin (จัดการข้อมูลหลักและปรับยอดสต็อก) และ Staff (รับเข้า/เบิกออก/โอนย้าย)
          </p>
        </div>
        <button type="button" onClick={openCreate} className="owui-btn-primary">
          <Plus className="w-4 h-4" />
          <span>เพิ่มผู้ใช้งาน</span>
        </button>
      </div>

      <div className="owui-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="owui-table-th">Username</th>
                <th className="owui-table-th">ชื่อ - นามสกุล</th>
                <th className="owui-table-th">บทบาท (Role)</th>
                <th className="owui-table-th">วันที่สร้าง</th>
                <th className="owui-table-th text-center">สถานะ</th>
                <th className="owui-table-th text-right">จัดการ</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-sm text-neutral-500">
                    กำลังโหลดรายชื่อผู้ใช้งาน...
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr
                    key={u.id}
                    className="hover:bg-neutral-50 dark:hover:bg-white/[0.03]"
                  >
                    <td className="owui-table-td font-mono text-xs font-semibold">
                      @{u.username}
                    </td>
                    <td className="owui-table-td font-medium">{u.full_name}</td>
                    <td className="owui-table-td">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium ${
                          u.role === 'admin'
                            ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950'
                            : 'bg-neutral-200/80 text-neutral-700 dark:bg-white/10 dark:text-neutral-300'
                        }`}
                      >
                        {u.role === 'admin' && <Shield className="w-3 h-3" />}
                        {u.role === 'admin' ? 'Admin' : 'Staff'}
                      </span>
                    </td>
                    <td className="owui-table-td text-xs text-neutral-500">
                      {formatDateTime(u.created_at)}
                    </td>
                    <td className="owui-table-td text-center">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] ${
                          u.is_active
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                            : 'bg-red-500/15 text-red-600 dark:text-red-400'
                        }`}
                      >
                        {u.is_active ? 'ใช้งานปกติ' : 'ระงับบัญชี'}
                      </span>
                    </td>
                    <td className="owui-table-td text-right">
                      <button
                        type="button"
                        onClick={() => openEdit(u)}
                        className="owui-btn-ghost text-xs px-2.5 py-1"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>แก้ไข / รีเซ็ตรหัส</span>
                      </button>
                    </td>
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
        title={editing ? `แก้ไขผู้ใช้งาน: @${editing.username}` : 'เพิ่มผู้ใช้งานใหม่'}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
          className="space-y-4"
        >
          {error && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/20 p-3 text-xs text-red-500">
              {error}
            </div>
          )}
          {!editing && (
            <div>
              <label className="block text-xs font-medium mb-1">Username *</label>
              <input
                type="text"
                required
                minLength={3}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="เช่น staff02"
                className="owui-input font-mono"
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-medium mb-1">ชื่อ - นามสกุล *</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="owui-input"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">
              {editing ? 'รหัสผ่านใหม่ (เว้นว่างหากไม่ต้องการเปลี่ยน)' : 'รหัสผ่าน *'}
            </label>
            <input
              type="password"
              required={!editing}
              minLength={4}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="อย่างน้อย 4 ตัวอักษร"
              className="owui-input"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">บทบาท (Role)</label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="owui-input"
            >
              <option value="staff">Staff — เจ้าหน้าที่คลังสินค้า</option>
              <option value="admin">Admin — ผู้ดูแลระบบ</option>
            </select>
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            <span>เปิดใช้งานบัญชีนี้</span>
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

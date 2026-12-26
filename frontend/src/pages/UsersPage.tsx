import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Clock, Edit3, KeyRound, Plus, Shield, XCircle } from 'lucide-react';
import { apiFetch } from '../api/client';
import { Modal } from '../components/Modal';
import type {
  MenuDefinition,
  MenuKey,
  MenuPermissionFlags,
  PermissionAction,
  User,
  UserRole,
} from '../types';
import { formatDateTime } from '../utils/format';

type PermMap = Partial<Record<MenuKey, MenuPermissionFlags>>;

const PRESETS: Record<string, { label: string; perms: PermMap }> = {
  warehouse: {
    label: 'เจ้าหน้าที่คลัง',
    perms: {
      dashboard: { read: true, create: false, update: false },
      receiving: { read: true, create: true, update: false },
      putaway: { read: true, create: true, update: false },
      production_issue: { read: true, create: true, update: false },
      outsource_issue: { read: true, create: true, update: false },
      dispatch: { read: true, create: true, update: false },
      transfer: { read: true, create: true, update: false },
      returns: { read: true, create: true, update: false },
      summary: { read: true, create: false, update: false },
      inventory: { read: true, create: false, update: false },
      ledger: { read: true, create: false, update: false },
      products: { read: true, create: false, update: false },
      warehouses: { read: true, create: false, update: false },
      suppliers: { read: true, create: false, update: false },
    },
  },
  production: {
    label: 'ฝ่ายผลิต / ติดตามงาน',
    perms: {
      dashboard: { read: true, create: false, update: false },
      summary: { read: true, create: false, update: false },
      orders: { read: true, create: false, update: true },
      clients: { read: true, create: false, update: false },
      products: { read: true, create: false, update: false },
      inventory: { read: true, create: false, update: false },
    },
  },
  viewer: {
    label: 'ดูอย่างเดียว',
    perms: {
      dashboard: { read: true, create: false, update: false },
      summary: { read: true, create: false, update: false },
      orders: { read: true, create: false, update: false },
      inventory: { read: true, create: false, update: false },
      ledger: { read: true, create: false, update: false },
      clients: { read: true, create: false, update: false },
      products: { read: true, create: false, update: false },
      warehouses: { read: true, create: false, update: false },
      suppliers: { read: true, create: false, update: false },
    },
  },
  clear: { label: 'ล้างทั้งหมด', perms: {} },
};

const countMenuSummary = (u: User): { menus: number; writes: number } => {
  const entries = Object.entries(u.permissions || {}).filter(
    ([key, f]) => key !== 'users' && f?.read
  );
  const writes = entries.filter(([, f]) => f?.create || f?.update).length;
  return { menus: entries.length, writes };
};

interface MatrixProps {
  menus: MenuDefinition[];
  value: PermMap;
  onChange: (next: PermMap) => void;
}

const CruPermissionMatrix: React.FC<MatrixProps> = ({ menus, value, onChange }) => {
  const staffMenus = menus.filter((m) => !m.admin_only);

  const toggle = (menu: MenuDefinition, action: PermissionAction) => {
    const cur = value[menu.key] || { read: false, create: false, update: false };
    const nextFlags: MenuPermissionFlags = { ...cur };

    if (action === 'read') {
      const nextRead = !cur.read;
      nextFlags.read = nextRead;
      if (!nextRead) {
        nextFlags.create = false;
        nextFlags.update = false;
      }
    } else if (action === 'create' && menu.supports_create) {
      const nextCreate = !cur.create;
      nextFlags.create = nextCreate;
      if (nextCreate) nextFlags.read = true;
    } else if (action === 'update' && menu.supports_update) {
      const nextUpdate = !cur.update;
      nextFlags.update = nextUpdate;
      if (nextUpdate) nextFlags.read = true;
    }

    const nextMap: PermMap = { ...value };
    if (nextFlags.read) {
      nextMap[menu.key] = nextFlags;
    } else {
      delete nextMap[menu.key];
    }
    onChange(nextMap);
  };

  const applyAll = () => {
    const next: PermMap = {};
    for (const m of staffMenus) {
      next[m.key] = {
        read: true,
        create: m.supports_create,
        update: m.supports_update,
      };
    }
    onChange(next);
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] text-neutral-500 mr-1">Preset ด่วน:</span>
        {Object.entries(PRESETS).map(([k, p]) => (
          <button
            key={k}
            type="button"
            onClick={() => onChange({ ...p.perms })}
            className="rounded-lg px-2 py-1 text-[11px] bg-neutral-100 hover:bg-neutral-200/80 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-neutral-700 dark:text-neutral-300 transition-colors"
          >
            {p.label}
          </button>
        ))}
        <button
          type="button"
          onClick={applyAll}
          className="rounded-lg px-2 py-1 text-[11px] bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 transition-colors"
        >
          เปิดสิทธิ์ทั้งหมด
        </button>
      </div>

      <div className="rounded-xl border border-neutral-200/80 dark:border-white/[0.08] overflow-hidden">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-neutral-50 dark:bg-[#1b1b1b] border-b border-neutral-200/80 dark:border-white/[0.07]">
              <th className="px-3 py-2 text-left font-medium text-neutral-500">เมนู</th>
              <th className="px-2 py-2 text-center font-medium text-neutral-500 w-20">
                ดูข้อมูล
              </th>
              <th className="px-2 py-2 text-center font-medium text-neutral-500 w-20">
                เพิ่มข้อมูล
              </th>
              <th className="px-2 py-2 text-center font-medium text-neutral-500 w-20">
                แก้ไข
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100 dark:divide-white/[0.05]">
            {staffMenus.map((m) => {
              const f = value[m.key] || { read: false, create: false, update: false };
              return (
                <tr key={m.key} className="hover:bg-neutral-50/70 dark:hover:bg-white/[0.02]">
                  <td className="px-3 py-2">
                    <div className="font-medium text-neutral-800 dark:text-neutral-200">
                      {m.label}
                    </div>
                    <div className="text-[10px] text-neutral-400 font-mono">{m.key}</div>
                  </td>
                  <td className="px-2 py-2 text-center">
                    <input
                      type="checkbox"
                      checked={f.read}
                      onChange={() => toggle(m, 'read')}
                      className="rounded cursor-pointer"
                    />
                  </td>
                  <td className="px-2 py-2 text-center">
                    {m.supports_create ? (
                      <input
                        type="checkbox"
                        checked={f.create}
                        onChange={() => toggle(m, 'create')}
                        className="rounded cursor-pointer"
                      />
                    ) : (
                      <span className="text-neutral-300 dark:text-neutral-600">—</span>
                    )}
                  </td>
                  <td className="px-2 py-2 text-center">
                    {m.supports_update ? (
                      <input
                        type="checkbox"
                        checked={f.update}
                        onChange={() => toggle(m, 'update')}
                        className="rounded cursor-pointer"
                      />
                    ) : (
                      <span className="text-neutral-300 dark:text-neutral-600">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-neutral-500">
        * เลือกเพิ่มหรือแก้ไข ระบบจะเปิดสิทธิ์ดูข้อมูลให้อัตโนมัติ • การลบข้อมูลและปรับยอดสต็อกสงวนไว้เฉพาะผู้ดูแลระบบ (Admin)
      </p>
    </div>
  );
};

export const UsersPage: React.FC = () => {
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('staff');
  const [isActive, setIsActive] = useState(true);
  const [permDraft, setPermDraft] = useState<PermMap>({ ...PRESETS.warehouse.perms });

  // Dedicated CRU Permissions / Approve Modal
  const [permTarget, setPermTarget] = useState<User | null>(null);
  const [permMode, setPermMode] = useState<'permissions' | 'approve'>('permissions');
  const [approveRole, setApproveRole] = useState<UserRole>('staff');
  const [matrixDraft, setMatrixDraft] = useState<PermMap>({});

  const { data: users = [], isLoading } = useQuery<User[]>({
    queryKey: ['users'],
    queryFn: () => apiFetch<User[]>('/api/users'),
  });

  const { data: menus = [] } = useQuery<MenuDefinition[]>({
    queryKey: ['auth-menus'],
    queryFn: () => apiFetch<MenuDefinition[]>('/api/auth/menus'),
  });

  const openCreate = () => {
    setEditing(null);
    setUsername('');
    setEmail('');
    setFullName('');
    setPassword('');
    setRole('staff');
    setIsActive(true);
    setPermDraft({ ...PRESETS.warehouse.perms });
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (u: User) => {
    setEditing(u);
    setUsername(u.username);
    setEmail(u.email || '');
    setFullName(u.full_name);
    setPassword('');
    setRole(u.role);
    setIsActive(u.is_active);
    setPermDraft({ ...(u.permissions || {}) });
    setError(null);
    setModalOpen(true);
  };

  const openPermissionsModal = (u: User) => {
    setPermTarget(u);
    setPermMode('permissions');
    setApproveRole(u.role);
    setMatrixDraft({ ...(u.permissions || {}) });
  };

  const openApproveModal = (u: User) => {
    setPermTarget(u);
    setPermMode('approve');
    setApproveRole('staff');
    const hasExisting = Object.keys(u.permissions || {}).length > 0;
    setMatrixDraft(hasExisting ? { ...u.permissions } : { ...PRESETS.warehouse.perms });
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      if (editing) {
        return apiFetch<User>(`/api/users/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            email: email.trim() || null,
            full_name: fullName,
            role,
            is_active: isActive,
            ...(password.trim() ? { password: password.trim() } : {}),
            ...(role !== 'admin' ? { permissions: permDraft } : {}),
          }),
        });
      }
      return apiFetch<User>('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          username,
          email: email.trim() || null,
          password,
          full_name: fullName,
          role,
          is_active: isActive,
          ...(role !== 'admin' ? { permissions: permDraft } : {}),
        }),
      });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['users'] });
      setModalOpen(false);
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ'),
  });

  const savePermissionsMutation = useMutation({
    mutationFn: () => {
      if (!permTarget) throw new Error('Missing target user');
      if (permMode === 'approve') {
        return apiFetch<User>(`/api/users/${permTarget.id}/approve`, {
          method: 'POST',
          body: JSON.stringify({
            role: approveRole,
            permissions: approveRole === 'admin' ? undefined : matrixDraft,
          }),
        });
      }
      return apiFetch<User>(`/api/users/${permTarget.id}/permissions`, {
        method: 'PATCH',
        body: JSON.stringify({ permissions: matrixDraft }),
      });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['users'] });
      setPermTarget(null);
    },
    onError: (err) => alert(err instanceof Error ? err.message : 'บันทึกสิทธิ์ไม่สำเร็จ'),
  });

  const rejectMutation = useMutation({
    mutationFn: (id: number) =>
      apiFetch<User>(`/api/users/${id}/reject`, {
        method: 'POST',
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['users'] }),
    onError: (err) => alert(err instanceof Error ? err.message : 'ปฏิเสธไม่สำเร็จ'),
  });

  const pendingCount = users.filter((u) => u.approval_status === 'PENDING').length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-neutral-900 dark:text-white">
            จัดการผู้ใช้งานและสิทธิ์การเข้าถึง
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            อนุมัติคำขอเข้าใช้งาน และกำหนดสิทธิ์การเข้าใช้งานแต่ละเมนู
          </p>
        </div>
        <button type="button" onClick={openCreate} className="owui-btn-primary">
          <Plus className="w-4 h-4" />
          <span>เพิ่มผู้ใช้งาน</span>
        </button>
      </div>

      {pendingCount > 0 && (
        <div className="flex items-center gap-2.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
          <Clock className="w-4 h-4 shrink-0" />
          <span>
            มีคำขอเข้าใช้งานที่รอผู้ดูแลระบบ (Admin) อนุมัติจำนวน{' '}
            <strong className="tabular-nums">{pendingCount}</strong> บัญชี
          </span>
        </div>
      )}

      <div className="owui-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="owui-table-th">Username / อีเมล</th>
                <th className="owui-table-th">ชื่อ - นามสกุล</th>
                <th className="owui-table-th">บทบาท / สิทธิ์เมนู</th>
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
                users.map((u) => {
                  const summary = countMenuSummary(u);
                  return (
                    <tr
                      key={u.id}
                      className="hover:bg-neutral-50 dark:hover:bg-white/[0.03]"
                    >
                      <td className="owui-table-td font-mono text-xs font-semibold">
                        <div>@{u.username}</div>
                        {u.email && (
                          <div className="text-[11px] font-normal text-neutral-500">
                            {u.email}
                          </div>
                        )}
                      </td>
                      <td className="owui-table-td font-medium">{u.full_name}</td>
                      <td className="owui-table-td">
                        <div className="flex flex-wrap items-center gap-1.5">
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
                          {u.role === 'admin' ? (
                            <span className="text-[11px] text-neutral-400">ทุกเมนู (Full)</span>
                          ) : (
                            <span className="text-[11px] text-neutral-500 tabular-nums">
                              เข้าได้ {summary.menus} เมนู
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="owui-table-td text-xs text-neutral-500">
                        {formatDateTime(u.created_at)}
                      </td>
                      <td className="owui-table-td text-center">
                        {u.approval_status === 'PENDING' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/15 text-amber-700 dark:text-amber-300">
                            <Clock className="w-3 h-3" />
                            <span>รออนุมัติ</span>
                          </span>
                        ) : u.approval_status === 'REJECTED' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-red-500/15 text-red-700 dark:text-red-400">
                            <XCircle className="w-3 h-3" />
                            <span>ปฏิเสธ</span>
                          </span>
                        ) : (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] ${
                              u.is_active
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                                : 'bg-red-500/15 text-red-600 dark:text-red-400'
                            }`}
                          >
                            {u.is_active ? 'อนุมัติแล้ว' : 'ระงับบัญชี'}
                          </span>
                        )}
                      </td>
                      <td className="owui-table-td text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {(u.approval_status === 'PENDING' || u.approval_status === 'REJECTED') && (
                            <button
                              type="button"
                              onClick={() => openApproveModal(u)}
                              className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs px-2.5 py-1 transition-colors"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>อนุมัติ</span>
                            </button>
                          )}
                          {u.approval_status === 'PENDING' && (
                            <button
                              type="button"
                              disabled={rejectMutation.isPending}
                              onClick={() => rejectMutation.mutate(u.id)}
                              className="inline-flex items-center gap-1 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 text-xs px-2.5 py-1 transition-colors"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>ปฏิเสธ</span>
                            </button>
                          )}
                          {u.role !== 'admin' && u.approval_status === 'APPROVED' && (
                            <button
                              type="button"
                              onClick={() => openPermissionsModal(u)}
                              className="owui-btn-secondary text-xs px-2.5 py-1"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                              <span>กำหนดสิทธิ์</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEdit(u)}
                            className="owui-btn-ghost text-xs px-2.5 py-1"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>แก้ไข</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit User Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `แก้ไขผู้ใช้งาน: @${editing.username}` : 'เพิ่มผู้ใช้งานใหม่'}
        maxWidth="max-w-2xl"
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
              <label className="block text-xs font-medium mb-1">
                อีเมล Google (สำหรับ Google Login)
              </label>
              <input
                type="email"
                maxLength={150}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@gmail.com"
                className="owui-input font-mono text-xs"
              />
            </div>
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
                {editing ? 'รหัสผ่านใหม่ (เว้นว่างหากไม่เปลี่ยน)' : 'รหัสผ่าน *'}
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
                <option value="staff">Staff — เจ้าหน้าที่ (กำหนดสิทธิ์รายเมนู)</option>
                <option value="admin">Admin — ผู้ดูแลระบบ (ทุกเมนู)</option>
              </select>
            </div>
          </div>

          {role !== 'admin' && (
            <div className="space-y-1.5 pt-1">
              <div className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                สิทธิ์การเข้าใช้งานแต่ละเมนู
              </div>
              <CruPermissionMatrix
                menus={menus}
                value={permDraft}
                onChange={setPermDraft}
              />
            </div>
          )}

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
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="owui-btn-primary"
            >
              {saveMutation.isPending ? 'กำลังบันทึก...' : 'บันทึกผู้ใช้งาน'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Approve / Dedicated CRU Permissions Modal */}
      <Modal
        open={Boolean(permTarget)}
        onClose={() => setPermTarget(null)}
        title={
          permTarget
            ? permMode === 'approve'
              ? `อนุมัติคำขอเข้าใช้งาน: @${permTarget.username}`
              : `กำหนดสิทธิ์การใช้งาน: @${permTarget.username}`
            : ''
        }
        subtitle={permTarget ? `${permTarget.full_name} ${permTarget.email ? `• ${permTarget.email}` : ''}` : ''}
        maxWidth="max-w-2xl"
      >
        {permTarget && (
          <div className="space-y-4">
            {permMode === 'approve' && (
              <div>
                <label className="block text-xs font-medium mb-1">กำหนดบทบาท (Role)</label>
                <select
                  value={approveRole}
                  onChange={(e) => setApproveRole(e.target.value as UserRole)}
                  className="owui-input"
                >
                  <option value="staff">Staff — เจ้าหน้าที่ (กำหนดสิทธิ์รายเมนู)</option>
                  <option value="admin">Admin — สิทธิ์เต็มทุกเมนู</option>
                </select>
              </div>
            )}

            {(permMode === 'permissions' || approveRole !== 'admin') && (
              <CruPermissionMatrix
                menus={menus}
                value={matrixDraft}
                onChange={setMatrixDraft}
              />
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPermTarget(null)}
                className="owui-btn-secondary"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={savePermissionsMutation.isPending}
                onClick={() => savePermissionsMutation.mutate()}
                className="owui-btn-primary"
              >
                {savePermissionsMutation.isPending
                  ? 'กำลังบันทึก...'
                  : permMode === 'approve'
                    ? 'ยืนยันอนุมัติ & บันทึกสิทธิ์'
                    : 'บันทึกสิทธิ์'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

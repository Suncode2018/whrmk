import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Edit3, MapPin, Plus } from 'lucide-react';
import { apiFetch } from '../api/client';
import { Modal } from '../components/Modal';
import { useAuth } from '../context/AuthContext';
import type { Location, Warehouse } from '../types';
import { formatNumber } from '../utils/format';

export const WarehousesPage: React.FC = () => {
  const { can } = useAuth();
  const canCreate = can('warehouses', 'create');
  const canUpdate = can('warehouses', 'update');
  const qc = useQueryClient();

  const [selectedWhFilter, setSelectedWhFilter] = useState<string>('ALL');

  // Warehouse Modal
  const [whModalOpen, setWhModalOpen] = useState(false);
  const [editingWh, setEditingWh] = useState<Warehouse | null>(null);
  const [whCode, setWhCode] = useState('');
  const [whName, setWhName] = useState('');
  const [whAddress, setWhAddress] = useState('');
  const [whActive, setWhActive] = useState(true);
  const [whError, setWhError] = useState<string | null>(null);

  // Location Modal
  const [locModalOpen, setLocModalOpen] = useState(false);
  const [editingLoc, setEditingLoc] = useState<Location | null>(null);
  const [locWhId, setLocWhId] = useState<string>('');
  const [locZone, setLocZone] = useState('');
  const [locBin, setLocBin] = useState('');
  const [locDesc, setLocDesc] = useState('');
  const [locActive, setLocActive] = useState(true);
  const [locError, setLocError] = useState<string | null>(null);

  const { data: warehouses = [] } = useQuery<Warehouse[]>({
    queryKey: ['warehouses'],
    queryFn: () => apiFetch<Warehouse[]>('/api/warehouses'),
  });

  const { data: locations = [] } = useQuery<Location[]>({
    queryKey: ['locations', selectedWhFilter],
    queryFn: () => {
      const qs =
        selectedWhFilter !== 'ALL' ? `?warehouse_id=${selectedWhFilter}` : '';
      return apiFetch<Location[]>(`/api/locations${qs}`);
    },
  });

  const openNewWh = () => {
    setEditingWh(null);
    setWhCode('');
    setWhName('');
    setWhAddress('');
    setWhActive(true);
    setWhError(null);
    setWhModalOpen(true);
  };

  const openEditWh = (w: Warehouse) => {
    setEditingWh(w);
    setWhCode(w.code);
    setWhName(w.name);
    setWhAddress(w.address || '');
    setWhActive(w.is_active);
    setWhError(null);
    setWhModalOpen(true);
  };

  const saveWhMutation = useMutation({
    mutationFn: () => {
      const payload = {
        code: whCode,
        name: whName,
        address: whAddress || null,
        is_active: whActive,
      };
      if (editingWh) {
        return apiFetch<Warehouse>(`/api/warehouses/${editingWh.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch<Warehouse>('/api/warehouses', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['warehouses'] });
      void qc.invalidateQueries({ queryKey: ['locations'] });
      setWhModalOpen(false);
    },
    onError: (err) => setWhError(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ'),
  });

  const openNewLoc = () => {
    setEditingLoc(null);
    setLocWhId(
      selectedWhFilter !== 'ALL'
        ? selectedWhFilter
        : warehouses[0]?.id
          ? String(warehouses[0].id)
          : ''
    );
    setLocZone('Zone A');
    setLocBin('');
    setLocDesc('');
    setLocActive(true);
    setLocError(null);
    setLocModalOpen(true);
  };

  const openEditLoc = (loc: Location) => {
    setEditingLoc(loc);
    setLocWhId(String(loc.warehouse_id));
    setLocZone(loc.zone);
    setLocBin(loc.bin_code);
    setLocDesc(loc.description || '');
    setLocActive(loc.is_active);
    setLocError(null);
    setLocModalOpen(true);
  };

  const saveLocMutation = useMutation({
    mutationFn: () => {
      if (editingLoc) {
        return apiFetch<Location>(`/api/locations/${editingLoc.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            zone: locZone,
            bin_code: locBin,
            description: locDesc || null,
            is_active: locActive,
          }),
        });
      }
      return apiFetch<Location>('/api/locations', {
        method: 'POST',
        body: JSON.stringify({
          warehouse_id: Number(locWhId),
          zone: locZone,
          bin_code: locBin,
          description: locDesc || null,
          is_active: locActive,
        }),
      });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['locations'] });
      void qc.invalidateQueries({ queryKey: ['locations-active'] });
      void qc.invalidateQueries({ queryKey: ['warehouses'] });
      setLocModalOpen(false);
    },
    onError: (err) => setLocError(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ'),
  });

  return (
    <div className="space-y-6">
      {/* Warehouses Section */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-neutral-900 dark:text-white">
              คลังสินค้า (Warehouses)
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              คลิกที่การ์ดคลังสินค้าเพื่อกรองดูโซนและตำแหน่งชั้นวาง (Bin) ภายในคลังนั้น
            </p>
          </div>
          {canCreate && (
            <button type="button" onClick={openNewWh} className="owui-btn-primary">
              <Plus className="w-4 h-4" />
              <span>เพิ่มคลังสินค้า</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {warehouses.map((w) => {
            const activeSelected = selectedWhFilter === String(w.id);
            return (
              <div
                key={w.id}
                onClick={() =>
                  setSelectedWhFilter(activeSelected ? 'ALL' : String(w.id))
                }
                className={`owui-card p-5 cursor-pointer transition-all ${
                  activeSelected
                    ? 'ring-2 ring-neutral-900 dark:ring-white'
                    : 'hover:border-neutral-300 dark:hover:border-white/20'
                }`}
              >
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="rounded-xl p-2 bg-neutral-100 dark:bg-white/[0.06]">
                      <Building2 className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="font-mono text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                        {w.code}
                      </div>
                      <div className="font-semibold text-sm text-neutral-900 dark:text-white">
                        {w.name}
                      </div>
                    </div>
                  </div>
                  {canUpdate && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditWh(w);
                      }}
                      className="owui-btn-ghost p-1.5"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="mt-3 text-xs text-neutral-500 truncate">
                  {w.address || 'ไม่ได้ระบุที่อยู่'}
                </div>

                <div className="mt-4 pt-3 border-t border-neutral-200/70 dark:border-white/[0.06] flex items-center justify-between text-xs">
                  <span>{formatNumber(w.location_count)} ชั้นวาง (Bins)</span>
                  <span className="font-semibold tabular-nums">
                    สต็อก {formatNumber(w.total_units)} หน่วย
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Zones & Bin Locations Section */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <MapPin className="w-4 h-4 text-neutral-400" />
            <h3 className="text-base font-semibold text-neutral-900 dark:text-white">
              โซนและรหัสชั้นวางย่อย (Zones & Bin Locations)
            </h3>
            {selectedWhFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => setSelectedWhFilter('ALL')}
                className="text-xs px-2.5 py-0.5 rounded-full bg-neutral-200 dark:bg-white/10"
              >
                แสดงทุกคลัง ×
              </button>
            )}
          </div>

          {canCreate && (
            <button type="button" onClick={openNewLoc} className="owui-btn-secondary">
              <Plus className="w-4 h-4" />
              <span>เพิ่มโซน / ชั้นวาง (Bin)</span>
            </button>
          )}
        </div>

        <div className="owui-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="owui-table-th">คลังสินค้า</th>
                  <th className="owui-table-th">รหัสชั้นวาง (Bin Code)</th>
                  <th className="owui-table-th">โซน (Zone)</th>
                  <th className="owui-table-th">รายละเอียด</th>
                  <th className="owui-table-th text-right">สินค้าในชั้นวาง</th>
                  <th className="owui-table-th text-center">สถานะ</th>
                  {canUpdate && <th className="owui-table-th text-right">จัดการ</th>}
                </tr>
              </thead>
              <tbody>
                {locations.map((loc) => (
                  <tr
                    key={loc.id}
                    className="hover:bg-neutral-50 dark:hover:bg-white/[0.03]"
                  >
                    <td className="owui-table-td text-xs">
                      <span className="font-mono font-semibold">{loc.warehouse_code}</span>{' '}
                      <span className="text-neutral-500">— {loc.warehouse_name}</span>
                    </td>
                    <td className="owui-table-td font-mono text-xs font-semibold">
                      {loc.bin_code}
                    </td>
                    <td className="owui-table-td text-xs">{loc.zone}</td>
                    <td className="owui-table-td text-xs text-neutral-500">
                      {loc.description || '-'}
                    </td>
                    <td className="owui-table-td text-right tabular-nums font-medium text-xs">
                      {formatNumber(loc.total_units)} หน่วย
                    </td>
                    <td className="owui-table-td text-center">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] ${
                          loc.is_active
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                            : 'bg-neutral-200 text-neutral-500 dark:bg-white/10'
                        }`}
                      >
                        {loc.is_active ? 'พร้อมใช้งาน' : 'ปิดใช้งาน'}
                      </span>
                    </td>
                    {canUpdate && (
                      <td className="owui-table-td text-right">
                        <button
                          type="button"
                          onClick={() => openEditLoc(loc)}
                          className="owui-btn-ghost text-xs px-2.5 py-1"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>แก้ไข</span>
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Warehouse Modal */}
      <Modal
        open={whModalOpen}
        onClose={() => setWhModalOpen(false)}
        title={editingWh ? `แก้ไขคลังสินค้า: ${editingWh.code}` : 'เพิ่มคลังสินค้าใหม่'}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveWhMutation.mutate();
          }}
          className="space-y-4"
        >
          {whError && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/20 p-3 text-xs text-red-500">
              {whError}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium mb-1">รหัสคลังสินค้า *</label>
            <input
              type="text"
              required
              value={whCode}
              onChange={(e) => setWhCode(e.target.value)}
              placeholder="เช่น WH-MAIN"
              className="owui-input font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">ชื่อคลังสินค้า *</label>
            <input
              type="text"
              required
              value={whName}
              onChange={(e) => setWhName(e.target.value)}
              placeholder="เช่น คลังสินค้ากลาง (บางนา)"
              className="owui-input"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">ที่อยู่ / สถานที่ตั้ง</label>
            <input
              type="text"
              value={whAddress}
              onChange={(e) => setWhAddress(e.target.value)}
              className="owui-input"
            />
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={whActive}
              onChange={(e) => setWhActive(e.target.checked)}
            />
            <span>เปิดใช้งานคลังสินค้านี้</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setWhModalOpen(false)}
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

      {/* Location Modal */}
      <Modal
        open={locModalOpen}
        onClose={() => setLocModalOpen(false)}
        title={editingLoc ? `แก้ไขชั้นวาง: ${editingLoc.bin_code}` : 'เพิ่มโซน / ชั้นวางใหม่'}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveLocMutation.mutate();
          }}
          className="space-y-4"
        >
          {locError && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/20 p-3 text-xs text-red-500">
              {locError}
            </div>
          )}
          {!editingLoc && (
            <div>
              <label className="block text-xs font-medium mb-1">คลังสินค้า *</label>
              <select
                required
                value={locWhId}
                onChange={(e) => setLocWhId(e.target.value)}
                className="owui-input"
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={String(w.id)}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">โซน (Zone) *</label>
              <input
                type="text"
                required
                value={locZone}
                onChange={(e) => setLocZone(e.target.value)}
                placeholder="เช่น Zone A"
                className="owui-input"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">รหัสชั้นวาง (Bin) *</label>
              <input
                type="text"
                required
                value={locBin}
                onChange={(e) => setLocBin(e.target.value)}
                placeholder="เช่น A-01-03"
                className="owui-input font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">คำอธิบายตำแหน่ง</label>
            <input
              type="text"
              value={locDesc}
              onChange={(e) => setLocDesc(e.target.value)}
              placeholder="เช่น แถว A ชั้นที่ 3"
              className="owui-input"
            />
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={locActive}
              onChange={(e) => setLocActive(e.target.checked)}
            />
            <span>เปิดใช้งานตำแหน่งชั้นวางนี้</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setLocModalOpen(false)}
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

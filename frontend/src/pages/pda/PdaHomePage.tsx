import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowDownToLine,
  ArrowLeftRight,
  Factory,
  Monitor,
  PackageCheck,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';

export const PdaHomePage: React.FC = () => {
  const { user, isAdmin, can, firstAllowedPath } = useAuth();
  const { theme } = useTheme();
  const navigate = useNavigate();
  const isBlue = theme === 'blue';
  const canReceive = can('receiving', 'read');

  const upcomingModules = [
    { label: 'จัดเก็บ', desc: 'ระยะที่ 2', icon: PackageCheck },
    { label: 'เบิกผลิต', desc: 'ระยะที่ 2', icon: Factory },
    { label: 'จัดส่ง', desc: 'ระยะที่ 2', icon: Send },
    { label: 'โอนย้าย', desc: 'ระยะที่ 3', icon: ArrowLeftRight },
  ];

  return (
    <div className="flex-1 flex flex-col justify-between p-3.5 gap-4">
      <div className="space-y-4">
        {/* Greeting */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
              โหมดเครื่องสแกน EOB (PDA)
            </div>
            <h1 className="text-base font-semibold truncate">
              สวัสดี, {user?.full_name || user?.username}
            </h1>
          </div>
          <span
            className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
              isAdmin
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                : 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
            }`}
          >
            {isAdmin ? 'Admin' : 'Staff'}
          </span>
        </div>

        {/* Menu Grid 2x2 */}
        {canReceive ? (
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => navigate('/pda/receiving')}
              className={`col-span-2 min-h-[104px] rounded-2xl p-4 text-left flex items-center gap-3.5 border transition-all active:scale-[0.99] ${
                isBlue
                  ? 'bg-white border-blue-200 hover:border-[#1a73e8] shadow-sm'
                  : 'bg-white dark:bg-[#1b1b1b] border-neutral-200/90 dark:border-white/10 hover:border-emerald-500/50 shadow-sm dark:shadow-none'
              }`}
            >
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <ArrowDownToLine className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <div className="text-base font-semibold">รับเข้า (Receiving)</div>
                <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                  สแกน RCV / PO / MO / SKU / QR · นับสะสม PK/FG · ชั่ง RM
                </div>
              </div>
            </button>

            {upcomingModules.map(({ label, desc, icon: Icon }) => (
              <div
                key={label}
                className="min-h-[88px] rounded-2xl p-3.5 flex flex-col justify-between border border-dashed border-neutral-200 dark:border-white/10 bg-neutral-100/60 dark:bg-white/[0.02] opacity-70"
              >
                <div className="flex items-center justify-between">
                  <div className="w-8 h-8 rounded-xl bg-neutral-200/70 dark:bg-white/10 text-neutral-500 dark:text-neutral-400 flex items-center justify-center">
                    <Icon className="w-4 h-4" />
                  </div>
                  <span className="text-[10px] font-medium text-neutral-400">{desc}</span>
                </div>
                <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                  {label}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="owui-card p-6 text-center space-y-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-300 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div className="text-sm font-semibold">ยังไม่มีสิทธิ์เมนูรับเข้า</div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              บัญชีของคุณยังไม่ได้รับสิทธิ์ใช้งานเมนูรับเข้าในโหมด EOB (PDA)
            </p>
            <button
              type="button"
              onClick={() => navigate(firstAllowedPath || '/')}
              className="owui-btn-primary w-full min-h-[44px]"
            >
              <Monitor className="w-4 h-4" />
              <span>ไปหน้า Desktop</span>
            </button>
          </div>
        )}
      </div>

      <div className="pt-2">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="owui-btn-secondary w-full min-h-[44px] text-xs"
        >
          <Monitor className="w-4 h-4" />
          <span>สลับไปหน้า Desktop</span>
        </button>
      </div>
    </div>
  );
};

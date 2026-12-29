import React, { useEffect, useState } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { Droplet, LogOut, Monitor, Moon, Sun, WifiOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

export const PdaLayout: React.FC = () => {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const isBlue = theme === 'blue';
  const ThemeIcon = theme === 'dark' ? Moon : theme === 'blue' ? Droplet : Sun;
  const shortName = (user?.full_name || user?.username || '').split(' ')[0];

  return (
    <div
      className={`min-h-[100dvh] w-full overflow-x-hidden ${
        isBlue
          ? 'bg-[#eef3f9] text-slate-900'
          : 'bg-neutral-50 dark:bg-[#0d0d0d] text-neutral-900 dark:text-neutral-100'
      }`}
    >
      <div className="min-h-[100dvh] flex flex-col w-full max-w-lg mx-auto">
        <header
          className={`sticky top-0 z-30 h-11 px-2.5 flex items-center justify-between gap-2 border-b shrink-0 ${
            isBlue
              ? 'bg-white border-slate-200'
              : 'bg-white dark:bg-[#171717] border-neutral-200/80 dark:border-white/[0.08]'
          }`}
        >
          <button
            type="button"
            onClick={() => navigate('/pda')}
            className="flex items-center gap-1.5 min-w-0"
          >
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white p-0.5 ring-1 ring-neutral-200/80 shrink-0">
              <img
                src="/logo-rmk69.png"
                alt="WHRMK69"
                className="h-full w-full object-contain"
              />
            </span>
            <span className="text-xs font-semibold tracking-tight truncate">
              WHRMK69 <span className={isBlue ? 'text-[#1a73e8]' : 'text-emerald-600 dark:text-emerald-400'}>EOB</span>
            </span>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            {shortName && (
              <span className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate max-w-[72px] hidden xs:inline">
                {shortName}
              </span>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              title={`สลับธีม (ปัจจุบัน: ${theme})`}
              aria-label="สลับธีม"
              className="h-8 w-8 rounded-lg flex items-center justify-center text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-white/[0.08]"
            >
              <ThemeIcon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => navigate('/')}
              title="สลับไปหน้า Desktop"
              className="h-8 px-2 rounded-lg inline-flex items-center gap-1 text-[11px] font-medium border border-neutral-200/80 dark:border-white/10 hover:bg-neutral-100 dark:hover:bg-white/[0.08]"
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>Desktop</span>
            </button>
            <button
              type="button"
              onClick={() => {
                logout();
                navigate('/login', { replace: true });
              }}
              title="ออกจากระบบ"
              aria-label="ออกจากระบบ"
              className="h-8 w-8 rounded-lg flex items-center justify-center text-neutral-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        {!isOnline && (
          <div className="sticky top-11 z-20 flex items-center gap-2 bg-red-600 text-white px-3 py-2 text-xs font-medium">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>ขาดการเชื่อมต่อเครือข่าย — กรุณาตรวจสอบ Wi-Fi ก่อนยืนยัน</span>
          </div>
        )}

        <main className="flex-1 flex flex-col min-w-0">
          <Outlet />
        </main>
      </div>
    </div>
  );
};

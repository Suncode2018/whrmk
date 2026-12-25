import React, { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { AlertCircle, Lock, Moon, Sun, User as UserIcon } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

export const LoginPage: React.FC = () => {
  const isProd = import.meta.env.PROD;
  const { user, login } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [username, setUsername] = useState(isProd ? '' : 'admin');
  const [password, setPassword] = useState(isProd ? '' : 'admin123');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (user) {
    return <Navigate to="/" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(username, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เข้าสู่ระบบไม่สำเร็จ');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-between bg-white dark:bg-[#0d0d0d] px-4 py-6">
      {/* Top Right Theme Switch */}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={toggleTheme}
          className="owui-btn-secondary rounded-full px-3 py-1.5 text-xs"
        >
          {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
        </button>
      </div>

      {/* Centered Open WebUI Sign-in Card */}
      <div className="mx-auto w-full max-w-sm">
        <div className="flex flex-col items-center text-center mb-7">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-neutral-900 text-white dark:bg-white dark:text-neutral-950 font-bold text-lg shadow-md mb-4">
            WH
          </div>
          <h1 className="text-xl font-semibold text-neutral-900 dark:text-white tracking-tight">
            เข้าสู่ระบบจัดการคลังสินค้า
          </h1>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            WHRMK Warehouse Management System
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="owui-card p-6 space-y-4 bg-white dark:bg-[#171717]"
        >
          {error && (
            <div className="flex items-center gap-2 rounded-xl bg-red-500/10 border border-red-500/20 px-3.5 py-2.5 text-xs text-red-600 dark:text-red-400">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
              ชื่อผู้ใช้งาน (Username)
            </label>
            <div className="relative">
              <UserIcon className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400" />
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="เช่น admin หรือ staff"
                className="owui-input pl-10"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1.5">
              รหัสผ่าน (Password)
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="owui-input pl-10"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="owui-btn-primary w-full py-2.5 rounded-xl mt-2"
          >
            {submitting ? 'กำลังตรวจสอบ...' : 'เข้าสู่ระบบ'}
          </button>

          {/* Quick Demo Account Pills — Development Mode Only */}
          {!isProd && (
            <div className="pt-3 border-t border-neutral-200/70 dark:border-white/[0.07]">
              <div className="text-[11px] text-neutral-400 dark:text-neutral-500 mb-2 text-center">
                บัญชีทดสอบเริ่มต้น (คลิกเพื่อเลือก)
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setUsername('admin');
                    setPassword('admin123');
                  }}
                  className="rounded-xl px-2.5 py-1.5 text-xs bg-neutral-100 hover:bg-neutral-200/70 dark:bg-[#212121] dark:hover:bg-[#2a2a2a] text-neutral-700 dark:text-neutral-300 transition-colors font-mono"
                >
                  admin / admin123
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setUsername('staff');
                    setPassword('staff123');
                  }}
                  className="rounded-xl px-2.5 py-1.5 text-xs bg-neutral-100 hover:bg-neutral-200/70 dark:bg-[#212121] dark:hover:bg-[#2a2a2a] text-neutral-700 dark:text-neutral-300 transition-colors font-mono"
                >
                  staff / staff123
                </button>
              </div>
            </div>
          )}
        </form>
      </div>

      <div className="text-center text-[11px] text-neutral-400 dark:text-neutral-600">
        Designed with Open WebUI Minimalist Theme
      </div>
    </div>
  );
};

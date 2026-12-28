import React, { useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { AlertCircle, FlaskConical, Lock, Mail, Moon, Sun, User as UserIcon } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import type { GoogleAuthConfig } from '../types';

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (cfg: {
            client_id: string;
            callback: (res: { credential?: string }) => void;
          }) => void;
          renderButton: (
            el: HTMLElement,
            options: {
              theme?: 'outline' | 'filled_blue' | 'filled_black';
              size?: 'large' | 'medium' | 'small';
              width?: number;
              text?: 'signin_with' | 'continue_with';
              shape?: 'rectangular' | 'pill';
            }
          ) => void;
        };
      };
    };
  }
}

export const LoginPage: React.FC = () => {
  const isProd = import.meta.env.PROD;
  const { user, login, loginWithGoogle, loginWithGoogleDevTest } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const googleBtnRef = useRef<HTMLDivElement>(null);

  const [username, setUsername] = useState(isProd ? '' : 'admin');
  const [password, setPassword] = useState(isProd ? '' : 'admin123');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [googleConfig, setGoogleConfig] = useState<GoogleAuthConfig | null>(null);
  const [devGoogleEmail, setDevGoogleEmail] = useState('admin@whrmk.co.th');
  const [googleSubmitting, setGoogleSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    apiFetch<GoogleAuthConfig>('/api/auth/google/config')
      .then((cfg) => {
        if (active) setGoogleConfig(cfg);
      })
      .catch(() => {
        if (active) setGoogleConfig(null);
      });
    return () => {
      active = false;
    };
  }, []);

  const activeClientId =
    (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() ||
    googleConfig?.client_id ||
    '';

  useEffect(() => {
    if (!activeClientId || !googleBtnRef.current) return;

    const renderGoogleBtn = () => {
      if (!window.google?.accounts?.id || !googleBtnRef.current) return;
      googleBtnRef.current.replaceChildren();
      window.google.accounts.id.initialize({
        client_id: activeClientId,
        callback: async (response) => {
          if (!response.credential) {
            setError('ไม่ได้รับโทเคนยืนยันตัวตนจาก Google');
            return;
          }
          setError(null);
          setGoogleSubmitting(true);
          try {
            await loginWithGoogle(response.credential);
          } catch (err) {
            setError(err instanceof Error ? err.message : 'เข้าสู่ระบบด้วย Google ไม่สำเร็จ');
          } finally {
            setGoogleSubmitting(false);
          }
        },
      });
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: theme === 'dark' ? 'filled_black' : 'outline',
        size: 'large',
        width: 320,
        text: 'continue_with',
        shape: 'pill',
      });
    };

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existingScript) {
      if (window.google?.accounts?.id) {
        renderGoogleBtn();
      } else {
        existingScript.addEventListener('load', renderGoogleBtn, { once: true });
      }
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = renderGoogleBtn;
    document.head.appendChild(script);
  }, [activeClientId, theme, loginWithGoogle]);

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

  const handleDevGoogleLogin = async (email: string) => {
    setError(null);
    setGoogleSubmitting(true);
    try {
      await loginWithGoogleDevTest(email);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'จำลอง Google Login ไม่สำเร็จ');
    } finally {
      setGoogleSubmitting(false);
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
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-white p-1 ring-1 ring-neutral-200/90 dark:ring-white/15 shadow-sm mb-4">
            <img
              src="/logo-rmk69.png"
              alt="WHRMK69"
              className="h-full w-full object-contain"
            />
          </div>
          <h1 className="text-xl font-semibold text-neutral-900 dark:text-white tracking-tight">
            เข้าสู่ระบบจัดการคลังสินค้า
          </h1>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            WHRMK69 Warehouse Management System
          </p>
        </div>

        <div className="owui-card p-6 space-y-4 bg-white dark:bg-[#171717]">
          {error && (
            <div className="flex items-center gap-2 rounded-xl bg-red-500/10 border border-red-500/20 px-3.5 py-2.5 text-xs text-red-600 dark:text-red-400">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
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
              disabled={submitting || googleSubmitting}
              className="owui-btn-primary w-full py-2.5 rounded-xl mt-2"
            >
              {submitting ? 'กำลังตรวจสอบ...' : 'เข้าสู่ระบบ'}
            </button>
          </form>

          {/* Real Google Identity Services Button (when Client ID is configured) */}
          {activeClientId && (
            <div className="pt-3 border-t border-neutral-200/70 dark:border-white/[0.07] space-y-2.5">
              <div className="text-[11px] text-neutral-400 dark:text-neutral-500 text-center">
                หรือเข้าสู่ระบบด้วยบัญชีองค์กร
              </div>
              <div ref={googleBtnRef} className="flex justify-center min-h-[40px]" />
            </div>
          )}

          {/* Google Login (DEV TEST) — Development Mode Only */}
          {!isProd && googleConfig?.dev_test_enabled && (
            <div className="pt-3 border-t border-neutral-200/70 dark:border-white/[0.07] space-y-2.5">
              <div className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                <FlaskConical className="w-3.5 h-3.5" />
                <span>Google Login (DEV TEST — เฉพาะโหมดพัฒนา)</span>
              </div>

              <div className="relative">
                <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400" />
                <input
                  type="email"
                  value={devGoogleEmail}
                  onChange={(e) => setDevGoogleEmail(e.target.value)}
                  placeholder="กรอกอีเมลที่ผูกใน /users"
                  className="owui-input pl-10 text-xs font-mono"
                />
              </div>

              <button
                type="button"
                disabled={googleSubmitting || !devGoogleEmail.trim()}
                onClick={() => void handleDevGoogleLogin(devGoogleEmail.trim())}
                className="owui-btn-secondary w-full py-2 rounded-xl text-xs"
              >
                <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-white text-[10px] font-bold text-neutral-900 border border-neutral-300">
                  G
                </span>
                <span>
                  {googleSubmitting ? 'กำลังตรวจสอบ...' : 'จำลองเข้าสู่ระบบด้วย Google (DEV TEST)'}
                </span>
              </button>

              <div className="grid grid-cols-1 gap-1.5">
                <button
                  type="button"
                  disabled={googleSubmitting}
                  onClick={() => void handleDevGoogleLogin('admin@whrmk.co.th')}
                  className="rounded-xl px-2.5 py-1.5 text-[11px] bg-neutral-100 hover:bg-neutral-200/70 dark:bg-[#212121] dark:hover:bg-[#2a2a2a] text-neutral-700 dark:text-neutral-300 transition-colors font-mono text-left flex items-center justify-between"
                >
                  <span>admin@whrmk.co.th</span>
                  <span className="text-[10px] text-emerald-600 dark:text-emerald-400">Admin</span>
                </button>
                <button
                  type="button"
                  disabled={googleSubmitting}
                  onClick={() => void handleDevGoogleLogin('staff@whrmk.co.th')}
                  className="rounded-xl px-2.5 py-1.5 text-[11px] bg-neutral-100 hover:bg-neutral-200/70 dark:bg-[#212121] dark:hover:bg-[#2a2a2a] text-neutral-700 dark:text-neutral-300 transition-colors font-mono text-left flex items-center justify-between"
                >
                  <span>staff@whrmk.co.th</span>
                  <span className="text-[10px] text-sky-600 dark:text-sky-400">Staff</span>
                </button>
                <button
                  type="button"
                  disabled={googleSubmitting}
                  onClick={() => void handleDevGoogleLogin('outsider@gmail.com')}
                  className="rounded-xl px-2.5 py-1.5 text-[11px] bg-amber-500/10 hover:bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/20 transition-colors font-mono text-left flex items-center justify-between"
                >
                  <span>outsider@gmail.com</span>
                  <span className="text-[10px]">ขอสิทธิ์ (รอ Admin อนุมัติ)</span>
                </button>
              </div>
            </div>
          )}

          {/* Quick Demo Account Pills — Development Mode Only */}
          {!isProd && (
            <div className="pt-3 border-t border-neutral-200/70 dark:border-white/[0.07]">
              <div className="text-[11px] text-neutral-400 dark:text-neutral-500 mb-2 text-center">
                บัญชีทดสอบเริ่มต้น (Username / Password)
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
        </div>
      </div>

      <div className="text-center text-[11px] text-neutral-400 dark:text-neutral-600">
        Designed with Open WebUI Minimalist Theme
      </div>
    </div>
  );
};

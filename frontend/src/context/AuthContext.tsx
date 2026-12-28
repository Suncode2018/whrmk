import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiFetch, getStoredToken, setStoredToken } from '../api/client';
import { applyServerPinnedMenus, getLocalPinnedOrder } from '../hooks/useFrequentMenus';
import type {
  MenuKey,
  PermissionAction,
  TokenResponse,
  User,
  UserUiPreferences,
} from '../types';

const MENU_PATH_ORDER: Array<{ key: MenuKey; path: string }> = [
  { key: 'dashboard', path: '/' },
  { key: 'receiving', path: '/receiving' },
  { key: 'putaway', path: '/putaway' },
  { key: 'production_issue', path: '/production-issue' },
  { key: 'outsource_issue', path: '/outsource-issue' },
  { key: 'dispatch', path: '/dispatch' },
  { key: 'transfer', path: '/transfer' },
  { key: 'returns', path: '/returns' },
  { key: 'cycle_count', path: '/cycle-count' },
  { key: 'summary', path: '/summary' },
  { key: 'orders', path: '/orders' },
  { key: 'inventory', path: '/inventory' },
  { key: 'ledger', path: '/ledger' },
  { key: 'clients', path: '/clients' },
  { key: 'products', path: '/products' },
  { key: 'warehouses', path: '/warehouses' },
  { key: 'suppliers', path: '/suppliers' },
  { key: 'users', path: '/users' },
];

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  loginWithGoogle: (idToken: string) => Promise<void>;
  loginWithGoogleDevTest: (email: string) => Promise<void>;
  refreshMe: () => Promise<void>;
  updateUiPreferences: (patch: Partial<UserUiPreferences>) => Promise<void>;
  logout: () => void;
  isAdmin: boolean;
  can: (menu: MenuKey, action?: PermissionAction) => boolean;
  firstAllowedPath: string;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const prefQueueRef = useRef<Promise<void>>(Promise.resolve());
  const prefSeqRef = useRef(0);
  const hydratedPinsUserIdRef = useRef<number | null>(null);

  const updateUiPreferences = useCallback(async (patch: Partial<UserUiPreferences>) => {
    const mySeq = ++prefSeqRef.current;
    setUser((prev) =>
      prev
        ? {
            ...prev,
            ui_preferences: {
              ...(prev.ui_preferences || {}),
              ...patch,
            },
          }
        : prev
    );
    const run = async () => {
      try {
        const saved = await apiFetch<UserUiPreferences>('/api/auth/me/preferences', {
          method: 'PUT',
          body: JSON.stringify(patch),
        });
        if (prefSeqRef.current === mySeq) {
          setUser((prev) =>
            prev
              ? {
                  ...prev,
                  ui_preferences: saved,
                }
              : prev
          );
        }
      } catch {
        // Ignore offline/transient sync errors so UI remains responsive
      }
    };
    const next = prefQueueRef.current.then(run, run);
    prefQueueRef.current = next;
    await next;
  }, []);

  useEffect(() => {
    if (!user) {
      hydratedPinsUserIdRef.current = null;
      return;
    }
    if (hydratedPinsUserIdRef.current === user.id) return;
    hydratedPinsUserIdRef.current = user.id;

    const serverPins = user.ui_preferences?.pinned_menus;
    if (Array.isArray(serverPins)) {
      applyServerPinnedMenus(user.username, serverPins);
    } else {
      const localPins = getLocalPinnedOrder(user.username);
      if (localPins.length > 0) {
        void updateUiPreferences({ pinned_menus: localPins });
      }
    }
  }, [user, updateUiPreferences]);

  useEffect(() => {
    const init = async () => {
      const token = getStoredToken();
      if (!token) {
        setLoading(false);
        return;
      }
      try {
        const me = await apiFetch<User>('/api/auth/me');
        setUser(me);
      } catch {
        setStoredToken(null);
        setUser(null);
      } finally {
        setLoading(false);
      }
    };
    void init();

    const handleUnauth = () => {
      setStoredToken(null);
      setUser(null);
    };
    window.addEventListener('whrmk:unauthorized', handleUnauth);
    return () => window.removeEventListener('whrmk:unauthorized', handleUnauth);
  }, []);

  const login = async (username: string, password: string) => {
    const res = await apiFetch<TokenResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    setStoredToken(res.access_token);
    setUser(res.user);
  };

  const loginWithGoogle = async (idToken: string) => {
    const res = await apiFetch<TokenResponse>('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({ id_token: idToken }),
    });
    setStoredToken(res.access_token);
    setUser(res.user);
  };

  const loginWithGoogleDevTest = async (email: string) => {
    const res = await apiFetch<TokenResponse>('/api/auth/google/dev-test', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
    setStoredToken(res.access_token);
    setUser(res.user);
  };

  const refreshMe = async () => {
    const me = await apiFetch<User>('/api/auth/me');
    setUser(me);
  };

  const logout = () => {
    setStoredToken(null);
    setUser(null);
  };

  const isAdmin = user?.role === 'admin';

  const can = (menu: MenuKey, action: PermissionAction = 'read'): boolean => {
    if (!user) return false;
    if (isAdmin) return true;
    if (menu === 'users') return false;
    const flags = user.permissions?.[menu];
    if (!flags || !flags.read) return false;
    return Boolean(flags[action]);
  };

  const firstAllowedPath =
    MENU_PATH_ORDER.find((m) => can(m.key, 'read'))?.path ?? '/no-access';

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        login,
        loginWithGoogle,
        loginWithGoogleDevTest,
        refreshMe,
        updateUiPreferences,
        logout,
        isAdmin,
        can,
        firstAllowedPath,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextValue => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
};

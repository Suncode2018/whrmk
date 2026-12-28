import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from './AuthContext';

export type Theme = 'light' | 'dark' | 'blue';

interface ThemeContextValue {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  setTheme: () => {},
  toggleTheme: () => {},
});

const CYCLE_ORDER: Theme[] = ['light', 'blue', 'dark'];

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, updateUiPreferences } = useAuth();
  const syncedThemeUserIdRef = useRef<number | null>(null);

  const [theme, setThemeState] = useState<Theme>(() => {
    const saved = localStorage.getItem('whrmk_theme');
    if (saved === 'dark' || saved === 'blue') return saved;
    return 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    root.classList.toggle('theme-blue', theme === 'blue');
    localStorage.setItem('whrmk_theme', theme);
  }, [theme]);

  useEffect(() => {
    if (!user) {
      syncedThemeUserIdRef.current = null;
      return;
    }
    if (syncedThemeUserIdRef.current === user.id) return;
    syncedThemeUserIdRef.current = user.id;

    const serverTheme = user.ui_preferences?.theme;
    if (serverTheme === 'light' || serverTheme === 'blue' || serverTheme === 'dark') {
      setThemeState(serverTheme);
    } else {
      void updateUiPreferences({ theme });
    }
  }, [user, theme, updateUiPreferences]);

  const setTheme = (next: Theme) => {
    setThemeState(next);
    if (user) {
      void updateUiPreferences({ theme: next });
    }
  };

  const toggleTheme = () => {
    const next = CYCLE_ORDER[(CYCLE_ORDER.indexOf(theme) + 1) % CYCLE_ORDER.length];
    setThemeState(next);
    if (user) {
      void updateUiPreferences({ theme: next });
    }
  };

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => useContext(ThemeContext);

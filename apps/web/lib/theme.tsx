'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'plugway-theme';
const CHANGE_MS = 450;

interface ThemeContextValue {
  theme: Theme;
  setTheme: (next: Theme) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  setTheme: () => undefined,
  toggleTheme: () => undefined,
});

let changeTimer: ReturnType<typeof setTimeout> | undefined;

/** Liga a transição das cores só durante a troca, para ela não pesar no uso normal. */
function animateThemeChange() {
  const root = document.documentElement;
  root.classList.add('theme-changing');
  clearTimeout(changeTimer);
  changeTimer = setTimeout(() => root.classList.remove('theme-changing'), CHANGE_MS);
}

function applyTheme(theme: Theme) {
  const root = document.documentElement;
  if (theme === 'dark') {
    root.dataset.theme = 'dark';
    root.style.colorScheme = 'dark';
  } else {
    delete root.dataset.theme;
    root.style.colorScheme = 'light';
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>('light');

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'dark' || saved === 'light') {
        setThemeState(saved);
        applyTheme(saved);
      } else if (document.documentElement.dataset.theme === 'dark') {
        setThemeState('dark');
      }
    } catch {
      /* armazenamento indisponível */
    }
  }, []);

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next);
    animateThemeChange();
    applyTheme(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* ignora */
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }, [theme, setTheme]);

  return <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}

import React, { createContext, useContext, useState, useEffect, useMemo, useCallback } from 'react';

const ThemeContext = createContext(null);

export function ThemeProvider({ children }) {
  /* ── Initial theme from localStorage or system preference ── */
  const [theme, setTheme] = useState(() => {
    const saved = localStorage.getItem('app_theme');
    if (saved === 'light' || saved === 'dark') return saved;
    const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
    return prefersDark ? 'dark' : 'light';
  });

  /* ── Reduced-motion detection ── */
  const [reducedMotion, setReducedMotion] = useState(
    () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  );

  /* ── Apply theme class to <body> ── */
  useEffect(() => {
    localStorage.setItem('app_theme', theme);

    const updateTheme = () => {
      document.body.classList.toggle('light-theme', theme === 'light');
      document.body.classList.toggle('dark-theme',  theme === 'dark');
    };

    // Use View Transitions API for a synchronized, instant theme switch when available
    if (typeof document.startViewTransition === 'function' && document.visibilityState !== 'hidden') {
      try {
        const transition = document.startViewTransition(updateTheme);
        // Catch skipped transitions to prevent Unhandled Promise Rejections causing the Error Overlay
        if (transition.ready) transition.ready.catch(() => {});
        if (transition.finished) transition.finished.catch(() => {});
      } catch (e) {
        updateTheme();
      }
    } else {
      updateTheme();
    }
  }, [theme]);

  /* ── Sync with OS theme changes ── */
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e) => {
      // Only auto-switch if user hasn't explicitly overridden
      if (!localStorage.getItem('app_theme')) {
        setTheme(e.matches ? 'dark' : 'light');
      }
    };
    mq.addEventListener?.('change', handler);
    return () => mq.removeEventListener?.('change', handler);
  }, []);

  /* ── Sync reduced-motion preference ── */
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handler = (e) => setReducedMotion(e.matches);
    mq.addEventListener?.('change', handler);
    return () => mq.removeEventListener?.('change', handler);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(prev => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const setLightTheme = useCallback(() => setTheme('light'), []);
  const setDarkTheme  = useCallback(() => setTheme('dark'),  []);

  /* ── Memoized context value — prevents cascading re-renders ── */
  const value = useMemo(() => ({
    theme,
    isDark:       theme === 'dark',
    isLight:      theme === 'light',
    reducedMotion,
    toggleTheme,
    setLightTheme,
    setDarkTheme,
  }), [theme, reducedMotion, toggleTheme, setLightTheme, setDarkTheme]);

  return (
    <ThemeContext.Provider value={value}>
      {children}
    </ThemeContext.Provider>
  );
}

export const useTheme = () => {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within a ThemeProvider');
  return ctx;
};

export default ThemeContext;

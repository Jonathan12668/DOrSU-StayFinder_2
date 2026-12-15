// Theme management: data-theme on <html>, persisted in localStorage.
// The inline boot script in index.html applies the same resolution before
// first paint so there is no flash of the wrong theme; this module keeps
// runtime toggles (and cross-tab sync) consistent with it.

export const THEME_STORAGE_KEY = 'stayfinder-theme';
export const THEME_CHANGE_EVENT = 'stayfinder:themechange';

const META_COLORS = { light: '#14532D', dark: '#0C1712' };

export function resolveTheme() {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'dark' || stored === 'light') return stored;
  } catch {
    // localStorage unavailable (private mode, etc.) — fall through to OS.
  }
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

export function getCurrentTheme() {
  if (typeof document === 'undefined') return 'light';
  const attr = document.documentElement.dataset.theme;
  return attr === 'dark' || attr === 'light' ? attr : resolveTheme();
}

export function applyTheme(theme, { persist = true } = {}) {
  const next = theme === 'dark' ? 'dark' : 'light';
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = next;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', META_COLORS[next]);
  }
  if (persist) {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage failures; the theme still applies for this session.
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: next }));
  }
  return next;
}

// Read a CSS custom property's computed value (for Leaflet canvas/SVG
// colors that cannot use var()). Falls back gracefully outside the browser.
export function cssVar(name, fallback = '') {
  if (typeof window === 'undefined' || typeof document === 'undefined') return fallback;
  const value = window.getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

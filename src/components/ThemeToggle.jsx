import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { THEME_CHANGE_EVENT, THEME_STORAGE_KEY, applyTheme, getCurrentTheme, resolveTheme } from '../lib/theme';

// Sun/Moon theme toggle: sets data-theme on <html> and persists the choice
// in localStorage. First visit (no stored choice) follows the OS setting,
// applied pre-paint by the boot script in index.html.
export default function ThemeToggle() {
  const [theme, setTheme] = useState(() => getCurrentTheme());

  useEffect(() => {
    const syncFromEvent = (event) => setTheme(event.detail === 'dark' ? 'dark' : 'light');
    const syncFromStorage = (event) => {
      if (event.key === THEME_STORAGE_KEY) setTheme(resolveTheme());
    };
    window.addEventListener(THEME_CHANGE_EVENT, syncFromEvent);
    window.addEventListener('storage', syncFromStorage);
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, syncFromEvent);
      window.removeEventListener('storage', syncFromStorage);
    };
  }, []);

  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      className="theme-toggle"
      onClick={() => setTheme(applyTheme(isDark ? 'light' : 'dark'))}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
    >
      {isDark ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  );
}

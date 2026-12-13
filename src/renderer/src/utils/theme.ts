import type { ThemePreference } from '../../../shared/types.js';

const THEME_STORAGE_KEY = 'crystalmd-theme';

export function getStoredThemePreference(): ThemePreference {
  try {
    const val = localStorage.getItem(THEME_STORAGE_KEY);
    if (val === 'light' || val === 'dark') return val;
  } catch {
    // Ignore storage errors
  }
  return 'system';
}

export function resolveDarkState(pref: ThemePreference): boolean {
  if (pref === 'dark') return true;
  if (pref === 'light') return false;
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function applyThemePreference(pref: ThemePreference): boolean {
  try {
    if (pref === 'system') {
      localStorage.removeItem(THEME_STORAGE_KEY);
    } else {
      localStorage.setItem(THEME_STORAGE_KEY, pref);
    }
  } catch {
    // Ignore storage errors
  }

  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute('content', pref === 'system' ? 'light dark' : pref);
  }

  const isDark = resolveDarkState(pref);
  document.documentElement.dataset.theme = isDark ? 'dark' : 'light';

  if (typeof window !== 'undefined' && window.crystalAPI?.setThemeSource) {
    void window.crystalAPI.setThemeSource(pref);
  }
  return isDark;
}

export function nextThemePreference(current: ThemePreference): ThemePreference {
  if (current === 'system') return 'light';
  if (current === 'light') return 'dark';
  return 'system';
}

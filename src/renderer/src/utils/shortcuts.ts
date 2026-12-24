export type MarkdownShortcutAction =
  | { type: 'bold' }
  | { type: 'italic' }
  | { type: 'strike' }
  | { type: 'highlight' }
  | { type: 'code' }
  | { type: 'bulletList' }
  | { type: 'orderedList' }
  | { type: 'taskList' }
  | { type: 'blockquote' }
  | { type: 'codeBlock' }
  | { type: 'table' }
  | { type: 'hr' }
  | { type: 'image' }
  | { type: 'heading'; level: 0 | 1 | 2 | 3 | 4 | 5 | 6 };

export interface ShortcutKeyEventLike {
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  key: string;
  code?: string;
}

export interface NavigatorPlatformLike {
  platform?: string;
  userAgent?: string;
  userAgentData?: {
    platform?: string;
  };
}

/**
 * Detects Apple/macOS-family platforms using Client Hints (`userAgentData.platform`) first,
 * falling back to legacy `navigator.platform` and `navigator.userAgent`.
 */
export function detectIsMacPlatform(nav?: NavigatorPlatformLike | null): boolean {
  if (!nav) return false;
  const raw = nav.userAgentData?.platform || nav.platform || nav.userAgent || '';
  return /mac|iphone|ipad|ipod/i.test(raw);
}

/**
 * Matches Save shortcuts across macOS (Cmd+S) and Windows/Linux (Ctrl+S),
 * including IME composition (`key: 'Process', code: 'KeyS'`) and CapsLock (`key: 'S'`).
 * Excludes AltGr (`altKey`) and Shift combinations.
 */
export function isSaveShortcutEvent(e: ShortcutKeyEventLike): boolean {
  const mod = Boolean(e.metaKey || e.ctrlKey);
  if (!mod || e.altKey || e.shiftKey) return false;
  const code = e.code || '';
  const key = (e.key || '').toLowerCase();
  return code === 'KeyS' || key === 's';
}

/**
 * Formats a canonical shortcut descriptor like "Mod+Shift+X" or "Mod+Alt+1"
 * into macOS symbols ("⌘⇧X", "⌘⌥1") or Windows/Linux labels ("Ctrl+Shift+X", "Ctrl+Alt+1").
 */
export function formatShortcut(isMac: boolean, combo: string): string {
  const parts = combo.split('+').map((p) => p.trim());
  if (isMac) {
    return parts
      .map((part) => {
        switch (part) {
          case 'Mod':
            return '⌘';
          case 'Shift':
            return '⇧';
          case 'Alt':
            return '⌥';
          case 'Ctrl':
            return '⌃';
          default:
            return part.toUpperCase();
        }
      })
      .join('');
  }
  return parts
    .map((part) => (part === 'Mod' ? 'Ctrl' : part))
    .join('+');
}

/**
 * Matches keyboard events (using `code` when Alt is held so macOS Option dead-keys work reliably).
 */
export function matchMarkdownShortcut(e: ShortcutKeyEventLike): MarkdownShortcutAction | null {
  const mod = e.metaKey || e.ctrlKey;
  if (!mod) return null;

  const code = e.code || '';
  const key = (e.key || '').toLowerCase();

  // Mod + Alt + ...
  if (e.altKey && !e.shiftKey) {
    if (code === 'Digit0' || key === '0') return { type: 'heading', level: 0 };
    if (code === 'Digit1' || key === '1') return { type: 'heading', level: 1 };
    if (code === 'Digit2' || key === '2') return { type: 'heading', level: 2 };
    if (code === 'Digit3' || key === '3') return { type: 'heading', level: 3 };
    if (code === 'Digit4' || key === '4') return { type: 'heading', level: 4 };
    if (code === 'Digit5' || key === '5') return { type: 'heading', level: 5 };
    if (code === 'Digit6' || key === '6') return { type: 'heading', level: 6 };
    if (code === 'KeyC' || key === 'c') return { type: 'codeBlock' };
    if (code === 'KeyT' || key === 't') return { type: 'table' };
    if (code === 'KeyH' || key === 'h') return { type: 'hr' };
    if (code === 'KeyI' || key === 'i') return { type: 'image' };
    return null;
  }

  // Mod + Shift + ...
  if (e.shiftKey && !e.altKey) {
    if (code === 'KeyX' || key === 'x') return { type: 'strike' };
    if (code === 'KeyH' || key === 'h') return { type: 'highlight' };
    if (code === 'Digit8' || key === '8' || key === '*') return { type: 'bulletList' };
    if (code === 'Digit7' || key === '7' || key === '&') return { type: 'orderedList' };
    if (code === 'Digit9' || key === '9' || key === '(') return { type: 'taskList' };
    if (code === 'KeyB' || key === 'b') return { type: 'blockquote' };
    return null;
  }

  // Mod + key (no Shift, no Alt)
  if (!e.shiftKey && !e.altKey) {
    if (code === 'KeyB' || key === 'b') return { type: 'bold' };
    if (code === 'KeyI' || key === 'i') return { type: 'italic' };
    if (code === 'KeyE' || key === 'e') return { type: 'code' };
  }

  return null;
}

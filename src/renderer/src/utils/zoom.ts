export const MIN_EDITOR_ZOOM = 50;
export const MAX_EDITOR_ZOOM = 250;
export const DEFAULT_EDITOR_ZOOM = 100;
export const ZOOM_STEP = 10;

export const ZOOM_PRESETS = [50, 75, 85, 90, 100, 110, 125, 150, 175, 200, 250] as const;

export function clampZoom(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_EDITOR_ZOOM;
  return Math.min(MAX_EDITOR_ZOOM, Math.max(MIN_EDITOR_ZOOM, Math.round(value)));
}

export function stepZoom(current: number, direction: 'in' | 'out'): number {
  const safe = clampZoom(current);
  if (direction === 'in') {
    const next = Math.floor(safe / ZOOM_STEP) * ZOOM_STEP + ZOOM_STEP;
    return clampZoom(next);
  }
  const rem = safe % ZOOM_STEP;
  const next = rem === 0 ? safe - ZOOM_STEP : Math.floor(safe / ZOOM_STEP) * ZOOM_STEP;
  return clampZoom(next);
}

export type WheelZoomAction =
  | { kind: 'step'; direction: 'in' | 'out' }
  | { kind: 'smooth'; delta: number };

export function computeWheelZoom(deltaY: number, deltaMode: number): WheelZoomAction | null {
  if (!Number.isFinite(deltaY) || deltaY === 0) return null;
  if (deltaMode !== 0 || Math.abs(deltaY) >= 40) {
    return { kind: 'step', direction: deltaY < 0 ? 'in' : 'out' };
  }
  return { kind: 'smooth', delta: -deltaY * 0.65 };
}

export function getZoomOptions(currentZoom: number): number[] {
  const safe = clampZoom(currentZoom);
  const set = new Set<number>(ZOOM_PRESETS);
  set.add(safe);
  return Array.from(set).sort((a, b) => a - b);
}

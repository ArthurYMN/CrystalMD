import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_EDITOR_ZOOM,
  MAX_EDITOR_ZOOM,
  MIN_EDITOR_ZOOM,
  clampZoom,
  computeWheelZoom,
  getZoomOptions,
  stepZoom,
} from '../src/renderer/src/utils/zoom.js';

test('clampZoom bounds values between 50% and 250%', () => {
  assert.equal(clampZoom(100), 100);
  assert.equal(clampZoom(12), MIN_EDITOR_ZOOM);
  assert.equal(clampZoom(400), MAX_EDITOR_ZOOM);
  assert.equal(clampZoom(118.6), 119);
  assert.equal(clampZoom(Number.NaN), DEFAULT_EDITOR_ZOOM);
});

test('stepZoom advances and retreats by 10% aligned steps', () => {
  assert.equal(stepZoom(100, 'in'), 110);
  assert.equal(stepZoom(100, 'out'), 90);
  assert.equal(stepZoom(113, 'in'), 120);
  assert.equal(stepZoom(113, 'out'), 110);
  assert.equal(stepZoom(MAX_EDITOR_ZOOM, 'in'), MAX_EDITOR_ZOOM);
  assert.equal(stepZoom(MIN_EDITOR_ZOOM, 'out'), MIN_EDITOR_ZOOM);
});

test('computeWheelZoom distinguishes discrete mouse wheel from continuous trackpad pinch', () => {
  assert.equal(computeWheelZoom(0, 0), null);
  assert.deepEqual(computeWheelZoom(-120, 0), { kind: 'step', direction: 'in' });
  assert.deepEqual(computeWheelZoom(100, 0), { kind: 'step', direction: 'out' });
  assert.deepEqual(computeWheelZoom(3, 1), { kind: 'step', direction: 'out' });

  const pinchIn = computeWheelZoom(-4, 0);
  assert.ok(pinchIn && pinchIn.kind === 'smooth' && pinchIn.delta > 0);

  const pinchOut = computeWheelZoom(4, 0);
  assert.ok(pinchOut && pinchOut.kind === 'smooth' && pinchOut.delta < 0);
});

test('getZoomOptions preserves presets and injects custom pinch percentages sorted', () => {
  const withPreset = getZoomOptions(125);
  assert.ok(withPreset.includes(125));
  assert.equal(withPreset.filter((v) => v === 125).length, 1);

  const withCustom = getZoomOptions(118);
  const idx110 = withCustom.indexOf(110);
  const idx118 = withCustom.indexOf(118);
  const idx125 = withCustom.indexOf(125);
  assert.ok(idx110 < idx118 && idx118 < idx125);
});

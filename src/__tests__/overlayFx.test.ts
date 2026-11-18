import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  cssFilterString,
  filterRecipe,
  FILTERS,
  hash01,
  isNeutralRecipe,
  particleAt,
  particleCount,
  PARTICLES,
  recDotOn,
  recTimecode,
} from '../utils/overlayFx';

describe('filters', () => {
  it('none, or strength 0, leaves the picture alone', () => {
    assert.equal(isNeutralRecipe(filterRecipe({})), true);
    assert.equal(isNeutralRecipe(filterRecipe({ filter: 'noir', filterAmount: 0 })), true);
    assert.equal(cssFilterString(filterRecipe({})), 'none');
  });

  it('an unknown filter counts as none', () => {
    assert.equal(isNeutralRecipe(filterRecipe({ filter: 'made-up' })), true);
  });

  it('every filter changes something at full strength', () => {
    for (const f of FILTERS.filter((x) => x.id !== 'none')) {
      assert.equal(isNeutralRecipe(filterRecipe({ filter: f.id, filterAmount: 1 })), false, f.id);
    }
  });

  it('strength scales the filter', () => {
    const half = filterRecipe({ filter: 'noir', filterAmount: 0.5 });
    assert.equal(half.grayscale, 0.5);
    assert.ok(Math.abs(half.contrast - 1.175) < 1e-9);
    assert.equal(cssFilterString(half), 'brightness(0.98) contrast(1.175) grayscale(0.5)');
  });

  it('adjustments stack on top and stay in range', () => {
    const r = filterRecipe({ brightness: 1, contrast: -1, saturation: -1, fade: 1, warmth: 0.5 });
    assert.ok(Math.abs(r.brightness - 1.4) < 1e-9);
    assert.ok(Math.abs(r.contrast - 0.6) < 1e-9);
    assert.equal(r.saturate, 0);
    assert.equal(r.fade, 0.25);
    assert.deepEqual(r.layers, [{ rgb: [255, 150, 50], mode: 'soft-light', alpha: 0.2 }]);
    const cool = filterRecipe({ warmth: -1 });
    assert.deepEqual(cool.layers[0].rgb, [60, 140, 255]);
    const wild = filterRecipe({ brightness: 99, fade: 99, filter: 'matte' });
    assert.ok(wild.brightness <= 1.4 + 1e-9 && wild.fade <= 0.4);
  });
});

describe('moving overlays', () => {
  it('counts follow the amount', () => {
    assert.equal(particleCount('snow', 1), 140);
    assert.equal(particleCount('snow', 0.5), 70);
    assert.equal(particleCount('none', 1), 0);
    assert.equal(particleCount('nope', 1), 0);
  });

  it('is the same for the same moment (preview and export match)', () => {
    for (const p of PARTICLES) assert.deepEqual(particleAt(p.id, 5, 3.21), particleAt(p.id, 5, 3.21));
    assert.equal(hash01(3, 1), hash01(3, 1));
    assert.notEqual(hash01(3, 1), hash01(4, 1));
  });

  it('stays on (or just around) the frame and keeps moving', () => {
    for (const kind of ['snow', 'rain', 'hearts', 'bokeh'] as const) {
      for (let i = 0; i < 40; i++) {
        for (const t of [0, 1.7, 33.3, 600]) {
          const p = particleAt(kind, i, t);
          assert.ok(p.x >= 0 && p.x <= 1, `${kind} x`);
          assert.ok(p.y >= -0.15 && p.y <= 1.15, `${kind} y ${p.y}`);
          assert.ok(p.alpha >= 0 && p.alpha <= 1);
        }
      }
      assert.notDeepEqual(particleAt(kind, 1, 0), particleAt(kind, 1, 0.5), kind);
    }
  });

  it('snow falls and hearts rise', () => {
    const s0 = particleAt('snow', 2, 0).y;
    const s1 = particleAt('snow', 2, 0.2).y;
    assert.ok(s1 > s0 || s0 > 0.9);
    const h0 = particleAt('hearts', 2, 0).y;
    const h1 = particleAt('hearts', 2, 0.2).y;
    assert.ok(h1 < h0 || h0 < 0.1);
  });

  it('film dust jumps every film frame', () => {
    const a = particleAt('dust', 1, 0.01);
    const b = particleAt('dust', 1, 0.03);
    const c = particleAt('dust', 1, 0.06);
    assert.deepEqual(a, b);
    assert.notDeepEqual(a, c);
  });
});

describe('frames', () => {
  it('writes a camcorder timecode', () => {
    assert.equal(recTimecode(0), '00:00:00:00');
    assert.equal(recTimecode(61.5), '00:01:01:15');
    assert.equal(recTimecode(3725 + 29 / 30), '01:02:05:29');
  });

  it('blinks the REC dot once a second', () => {
    assert.equal(recDotOn(0.2), true);
    assert.equal(recDotOn(0.7), false);
    assert.equal(recDotOn(12.1), true);
  });
});

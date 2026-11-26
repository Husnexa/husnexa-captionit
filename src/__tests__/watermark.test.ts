import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { WATERMARK_MOTIONS, WATERMARK_MOVING_MOTIONS, WATERMARK_STYLES, watermarkPositionAt } from '../utils/watermark.ts';

describe('watermark styles & movement presets', () => {
  it('exposes style and motion preset metadata', () => {
    assert.ok(WATERMARK_STYLES.length >= 6);
    assert.ok(WATERMARK_MOTIONS.length >= 6);
  });

  it('keeps static watermarks at their clamped base position', () => {
    const p = watermarkPositionAt({
      motion: 'static',
      t: 5,
      duration: 30,
      baseX: 200,
      baseY: 300,
      boxW: 120,
      boxH: 30,
      frameW: 1080,
      frameH: 1920,
      edgeMargin: 16,
    });
    assert.deepEqual(p, { x: 200, y: 300 });
  });

  it('moves bounce, orbit, sweep, float, and corners presets inside frame bounds', () => {
    const W = 1080;
    const H = 1920;
    const boxW = 160;
    const boxH = 40;
    const edgeMargin = 20;

    for (const motion of ['float', 'bounce', 'orbit', 'sweep', 'corners'] as const) {
      const pts = [0, 1.5, 4.0, 8.5, 14.0].map((t) =>
        watermarkPositionAt({
          motion,
          t,
          duration: 20,
          baseX: 540,
          baseY: 960,
          boxW,
          boxH,
          frameW: W,
          frameH: H,
          edgeMargin,
        })
      );

      for (const p of pts) {
        assert.ok(p.x >= edgeMargin + boxW / 2 - 0.01 && p.x <= W - edgeMargin - boxW / 2 + 0.01);
        assert.ok(p.y >= edgeMargin + boxH / 2 - 0.01 && p.y <= H - edgeMargin - boxH / 2 + 0.01);
      }

      const moved = pts.some((p) => Math.abs(p.x - pts[0].x) > 1 || Math.abs(p.y - pts[0].y) > 1);
      assert.ok(moved, `${motion} should move over time`);
    }
  });

  it('scales watermark movement with speed and excludes static from moving motions', () => {
    assert.ok(WATERMARK_MOVING_MOTIONS.every((m) => m.id !== 'static'));
    const pAt2sNormal = watermarkPositionAt({
      motion: 'orbit',
      speed: 1,
      t: 2,
      duration: 20,
      baseX: 540,
      baseY: 960,
      boxW: 160,
      boxH: 40,
      frameW: 1080,
      frameH: 1920,
      edgeMargin: 20,
    });
    const pAt1sDouble = watermarkPositionAt({
      motion: 'orbit',
      speed: 2,
      t: 1,
      duration: 20,
      baseX: 540,
      baseY: 960,
      boxW: 160,
      boxH: 40,
      frameW: 1080,
      frameH: 1920,
      edgeMargin: 20,
    });
    assert.deepEqual(pAt1sDouble, pAt2sNormal);
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  coveredZonesHit,
  defaultSafeZoneFor,
  fitsSafeZoneShape,
  isSafeZonePlatform,
  SAFE_ZONES,
  safeZoneSpec,
} from '../utils/safeZones.ts';

describe('safe zones', () => {
  it('keeps every zone inside the frame and the safe area clear of covered zones', () => {
    for (const spec of SAFE_ZONES) {
      for (const z of [...spec.covered.map((c) => c.rect), spec.safe]) {
        assert.ok(z.x >= 0 && z.y >= 0 && z.w > 0 && z.h > 0, `${spec.id} zone has no size`);
        assert.ok(z.x + z.w <= 1.0001 && z.y + z.h <= 1.0001, `${spec.id} zone leaves the frame`);
      }
      assert.deepEqual(coveredZonesHit(spec, spec.safe), [], `${spec.id} safe area overlaps a covered zone`);
    }
  });

  it("follows Meta's Reels guidance for Instagram and Facebook", () => {
    for (const id of ['ig-reels', 'fb-reels'] as const) {
      const safe = safeZoneSpec(id).safe;
      assert.equal(safe.y, 0.14);
      assert.ok(Math.abs(safe.y + safe.h - 0.65) < 1e-9);
      assert.equal(safe.x, 0.06);
    }
  });

  it('names the zones a caption runs into', () => {
    const tiktok = safeZoneSpec('tiktok');
    const lowCaption = { x: 0.2, y: 0.8, w: 0.6, h: 0.08 };
    assert.deepEqual(coveredZonesHit(tiktok, lowCaption).map((z) => z.id), ['bottom']);
    const middle = { x: 0.2, y: 0.5, w: 0.6, h: 0.08 };
    assert.deepEqual(coveredZonesHit(tiktok, middle), []);
    // The same caption is fine on TikTok but under Facebook's bottom text
    const atSeventy = { x: 0.2, y: 0.68, w: 0.6, h: 0.06 };
    assert.deepEqual(coveredZonesHit(tiktok, atSeventy), []);
    assert.deepEqual(coveredZonesHit(safeZoneSpec('fb-reels'), atSeventy).map((z) => z.id), ['bottom']);
  });

  it('picks a platform from the frame shape and checks the shape', () => {
    assert.equal(defaultSafeZoneFor(1080, 1920), 'tiktok');
    assert.equal(defaultSafeZoneFor(1920, 1080), 'youtube');
    assert.ok(fitsSafeZoneShape(safeZoneSpec('yt-shorts'), 1080, 1920));
    assert.ok(!fitsSafeZoneShape(safeZoneSpec('yt-shorts'), 1080, 1080));
    assert.ok(fitsSafeZoneShape(safeZoneSpec('youtube'), 1920, 1080));
    assert.ok(!fitsSafeZoneShape(safeZoneSpec('youtube'), 1080, 1350));
  });

  it('recognises stored platform ids', () => {
    assert.ok(isSafeZonePlatform('fb-reels'));
    assert.ok(!isSafeZonePlatform('snapchat'));
    assert.ok(!isSafeZonePlatform(null));
  });
});

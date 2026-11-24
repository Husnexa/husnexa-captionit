import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BATCH_RATIOS,
  EXPORT_PRESETS,
  batchFileName,
  batchPatch,
  framingSnapshot,
  normalizeBatchRatios,
  presetPatch,
} from '../utils/exportPresets.ts';
import type { VideoMetadata } from '../types/studio.ts';

const video: VideoMetadata = {
  file: 'a.mp4',
  width: 1280,
  height: 720,
  fps: 30,
  duration: 10,
  aspect: 'original',
  fitMode: 'stretch',
  blurPadding: false,
  zoom: 1.4,
  panX: 5,
  panY: -3,
  cornerRadius: 24,
} as VideoMetadata;

describe('export presets', () => {
  it('every preset resolves to a real shape with matching pixel size', () => {
    for (const preset of EXPORT_PRESETS) {
      const patch = presetPatch(preset);
      assert.equal(patch.aspect, preset.aspect);
      assert.ok(patch.width! > 0 && patch.height! > 0);
      assert.equal(patch.zoom, 1);
    }
    assert.deepEqual(
      [presetPatch(EXPORT_PRESETS[0]).width, presetPatch(EXPORT_PRESETS[0]).height],
      [1080, 1920]
    );
    const yt = EXPORT_PRESETS.find((p) => p.id === 'youtube')!;
    assert.deepEqual([presetPatch(yt).width, presetPatch(yt).height], [1920, 1080]);
  });
});

describe('batch export helpers', () => {
  it('snapshot then restore returns the original shape and framing', () => {
    const snap = framingSnapshot(video);
    const changed = { ...video, ...batchPatch('9:16') };
    assert.equal(changed.aspect, '9:16');
    const restored = { ...changed, ...snap };
    assert.equal(restored.aspect, 'original');
    assert.equal(restored.width, 1280);
    assert.equal(restored.fitMode, 'stretch');
    assert.equal(restored.zoom, 1.4);
    assert.equal(restored.panY, -3);
    assert.equal(restored.cornerRadius, 24);
  });
  it('normalizes the chosen ratios and names files per ratio', () => {
    assert.deepEqual(normalizeBatchRatios(['16:9', 'nope', '9:16', '9:16']), ['9:16', '16:9']);
    assert.equal(batchFileName('9:16'), 'urdu_captioned_video_9x16.mp4');
    assert.equal(new Set(BATCH_RATIOS.map((r) => batchFileName(r))).size, BATCH_RATIOS.length);
  });
});

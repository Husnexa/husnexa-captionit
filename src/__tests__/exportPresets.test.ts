import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BATCH_RATIOS,
  EXPORT_PRESETS,
  type ExportFps,
  type ExportQuality,
  batchFileName,
  batchPatch,
  exportDimensionsFor,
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

describe('exportDimensionsFor', () => {
  it('returns even-rounded dimensions for 1080p without scaling down', () => {
    const q: ExportQuality = '1080p';
    const fps: ExportFps = 60;
    assert.equal(fps, 60);
    assert.deepEqual(exportDimensionsFor({ width: 1920, height: 1080 }, q), { width: 1920, height: 1080 });
    assert.deepEqual(exportDimensionsFor({ width: 1080, height: 1920 }, q), { width: 1080, height: 1920 });
    assert.deepEqual(exportDimensionsFor({ width: 1081, height: 1921 }, q), { width: 1082, height: 1922 });
    assert.deepEqual(exportDimensionsFor({ width: 1, height: 1 }, q), { width: 2, height: 2 });
    assert.deepEqual(exportDimensionsFor({ width: 0, height: 0 }, q), { width: 2, height: 2 });
  });

  it('scales down proportionally for 720p only when the shorter side exceeds 720', () => {
    const q: ExportQuality = '720p';
    assert.deepEqual(exportDimensionsFor({ width: 1920, height: 1080 }, q), { width: 1280, height: 720 });
    assert.deepEqual(exportDimensionsFor({ width: 1080, height: 1920 }, q), { width: 720, height: 1280 });
    assert.deepEqual(exportDimensionsFor({ width: 1080, height: 1080 }, q), { width: 720, height: 720 });
    assert.deepEqual(exportDimensionsFor({ width: 1080, height: 1350 }, q), { width: 720, height: 900 });
    assert.deepEqual(exportDimensionsFor({ width: 721, height: 1280 }, q), { width: 720, height: 1278 });
    assert.deepEqual(exportDimensionsFor({ width: 1280, height: 720 }, q), { width: 1280, height: 720 });
    assert.deepEqual(exportDimensionsFor({ width: 640, height: 480 }, q), { width: 640, height: 480 });
    assert.deepEqual(exportDimensionsFor({ width: 641, height: 479 }, q), { width: 642, height: 480 });
    assert.deepEqual(exportDimensionsFor({ width: 1, height: 500 }, q), { width: 2, height: 500 });
  });
});

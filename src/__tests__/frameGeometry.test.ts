import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  blurBounds,
  captionSpot,
  clampCaptionPos,
  clearCaptionSpots,
  placeOneCaption,
  clampCenter,
  fitRectInto,
  computeVideoBox,
  cropForAspect,
  croppedSize,
  creditSpot,
  CREDIT_DEFAULT_X,
  CREDIT_DEFAULT_Y,
  dragRect,
  FULL_RECT,
  isBlurRegionActive,
  isFullCrop,
  MIN_RECT_SIZE,
  pictureRectToFrame,
  pointInRect,
  resolveVideoRadius,
  sanitizeCrop,
  snapTo,
} from '../utils/frameGeometry.ts';

const near = (a: number, b: number, msg?: string) => assert.ok(Math.abs(a - b) < 1e-6, msg ?? `${a} != ${b}`);

describe('sanitizeCrop', () => {
  it('keeps a crop inside the picture and not too small', () => {
    assert.deepEqual(sanitizeCrop(undefined), FULL_RECT);
    assert.deepEqual(sanitizeCrop({ x: Number.NaN, y: 0, w: 1, h: 1 }), FULL_RECT);
    const c = sanitizeCrop({ x: 0.9, y: -0.2, w: 0.5, h: 0.001 });
    near(c.w, 0.5);
    near(c.x, 0.5);
    near(c.y, 0);
    near(c.h, MIN_RECT_SIZE);
  });

  it('knows when nothing is cropped', () => {
    assert.equal(isFullCrop(undefined), true);
    assert.equal(isFullCrop(FULL_RECT), true);
    assert.equal(isFullCrop({ x: 0.1, y: 0, w: 0.8, h: 1 }), false);
  });
});

describe('croppedSize', () => {
  it('gives even pixel sizes for the cropped part', () => {
    assert.deepEqual(croppedSize(1920, 1080, { x: 0.25, y: 0, w: 0.5, h: 1 }), { width: 960, height: 1080 });
    assert.deepEqual(croppedSize(1921, 1081, undefined), { width: 1922, height: 1082 });
  });
});

describe('computeVideoBox', () => {
  it('fits a cropped square into a tall frame', () => {
    // Middle square of a 1920x1080 picture, fitted into 1080x1920
    const box = computeVideoBox({
      frameW: 1080, frameH: 1920, srcW: 1920, srcH: 1080,
      crop: { x: 420 / 1920, y: 0, w: 1080 / 1920, h: 1 },
      fitMode: 'contain', zoom: 1, panX: 0, panY: 0,
    });
    near(box.sx, 420);
    near(box.sw, 1080);
    near(box.dw, 1080);
    near(box.dh, 1080);
    near(box.dx, 0);
    near(box.dy, 420);
  });

  it('applies zoom and pan around the centre', () => {
    const box = computeVideoBox({ frameW: 100, frameH: 100, srcW: 100, srcH: 100, fitMode: 'stretch', zoom: 2, panX: 10, panY: 0 });
    near(box.dw, 200);
    near(box.dx, -50 + 10);
  });

  it('maps picture areas onto the frame through the crop', () => {
    const box = computeVideoBox({
      frameW: 1000, frameH: 1000, srcW: 2000, srcH: 1000,
      crop: { x: 0.5, y: 0, w: 0.5, h: 1 },
      fitMode: 'contain', zoom: 1, panX: 0, panY: 0,
    });
    // The right half of the picture fills the frame, so its left quarter lands on the frame's left half
    const r = pictureRectToFrame({ x: 0.5, y: 0, w: 0.25, h: 1 }, box, 2000, 1000);
    near(r.x, 0);
    near(r.w, 500);
    near(r.h, 1000);
  });
});

describe('dragRect', () => {
  const start = { x: 0.2, y: 0.2, w: 0.4, h: 0.4 };

  it('moves without leaving the picture', () => {
    const r = dragRect(start, 'move', 0.9, -0.5);
    near(r.x, 0.6);
    near(r.y, 0);
    near(r.w, 0.4);
  });

  it('resizes from a corner and an edge', () => {
    const se = dragRect(start, 'se', 0.1, 0.2);
    near(se.w, 0.5);
    near(se.h, 0.6);
    const w = dragRect(start, 'w', -0.1, 0);
    near(w.x, 0.1);
    near(w.w, 0.5);
  });

  it('never gets smaller than the minimum', () => {
    const r = dragRect(start, 'e', -1, 0);
    near(r.w, MIN_RECT_SIZE);
  });

  it('keeps a locked shape and stays inside', () => {
    const r = dragRect(start, 'se', 0.3, 0.05, { aspect: 1 });
    near(r.w / r.h, 1, `ratio ${r.w / r.h}`);
    assert.ok(r.x + r.w <= 1 + 1e-9 && r.y + r.h <= 1 + 1e-9);
    const edge = dragRect(start, 'n', 0, -0.1, { aspect: 2 });
    near(edge.w / edge.h, 2, `ratio ${edge.w / edge.h}`);
    near(edge.y + edge.h, 0.6);
  });
});

describe('cropForAspect', () => {
  it('takes the largest centred crop of the shape', () => {
    const tall = cropForAspect(1920, 1080, 9 / 16);
    near(tall.h, 1);
    near(tall.w * 1920 / (tall.h * 1080), 9 / 16);
    near(tall.x, (1 - tall.w) / 2);
    const wide = cropForAspect(1080, 1920, 16 / 9);
    near(wide.w, 1);
    near(wide.y, (1 - wide.h) / 2);
  });
});

describe('blur areas and captions', () => {
  it('shows a blur area only inside its time range', () => {
    assert.equal(isBlurRegionActive({}, 5), true);
    assert.equal(isBlurRegionActive({ start: 2, end: 4 }, 1), false);
    assert.equal(isBlurRegionActive({ start: 2, end: 4 }, 3), true);
    assert.equal(isBlurRegionActive({ start: 2 }, 9), true);
    assert.equal(isBlurRegionActive({ end: 4 }, 4.1), false);
  });

  it('keeps a caption inside the frame', () => {
    near(clampCenter(20, 200, 1000, 10), 110);
    near(clampCenter(990, 200, 1000, 10), 890);
    near(clampCenter(500, 200, 1000, 10), 500);
    near(clampCenter(100, 2000, 1000, 10), 500);
    near(clampCaptionPos(1.4), 0.95);
    near(clampCaptionPos(Number.NaN), 0.5);
  });

  it('snaps near the centre and finds the caption under the pointer', () => {
    assert.deepEqual(snapTo(0.51, 0.5, 0.02), { value: 0.5, snapped: true });
    assert.deepEqual(snapTo(0.6, 0.5, 0.02), { value: 0.6, snapped: false });
    assert.equal(pointInRect(5, 5, { x: 10, y: 10, w: 10, h: 10 }, 6), true);
    assert.equal(pointInRect(5, 5, { x: 10, y: 10, w: 10, h: 10 }), false);
  });
});

describe('creditSpot', () => {
  it('has its own spot that does not depend on the caption position', () => {
    const placedCaption: { position: number; positionX: number; creditX?: number; creditY?: number } = {
      position: 0.2,
      positionX: 0.3,
    };
    assert.deepEqual(creditSpot(placedCaption), { x: CREDIT_DEFAULT_X, y: CREDIT_DEFAULT_Y });
    assert.deepEqual(creditSpot({ ...placedCaption, creditX: 0.7, creditY: 0.1 }), { x: 0.7, y: 0.1 });
  });
  it('keeps the credit line inside the frame', () => {
    assert.deepEqual(creditSpot({ creditX: -1, creditY: 4 }), { x: 0.05, y: 0.95 });
  });
});

describe('blur areas', () => {
  // A 1280x720 picture fitted into a 1080x1350 frame: it fills the middle band, with bars above and below
  const box = computeVideoBox({ frameW: 1080, frameH: 1350, srcW: 1280, srcH: 720, fitMode: 'contain', zoom: 1, panX: 0, panY: 0 });
  it('may cover the bars beside a letterboxed picture, not just the picture', () => {
    const b = blurBounds(box, 1280, 720, 1080, 1350);
    near(b.x, 0);
    near(b.w, 1);
    // the picture is 607.5 px tall in the frame and each bar 371.25 px
    near(b.y, -371.25 / 607.5);
    near(b.h, 1350 / 607.5);
    // a box drawn in the top bar stays there
    const r = fitRectInto({ x: 0.2, y: -0.4, w: 0.3, h: 0.2 }, b);
    near(r.y, -0.4);
  });
  it('keeps a box inside the frame', () => {
    const b = blurBounds(box, 1280, 720, 1080, 1350);
    const r = fitRectInto({ x: 0.9, y: 1.9, w: 0.3, h: 0.3 }, b);
    near(r.x, 0.7);
    near(r.y, b.y + b.h - 0.3);
  });
  it('is just the picture when the picture covers the frame', () => {
    const cover = computeVideoBox({ frameW: 1080, frameH: 1350, srcW: 1280, srcH: 720, fitMode: 'cover', zoom: 1, panX: 0, panY: 0 });
    const b = blurBounds(cover, 1280, 720, 1080, 1350);
    assert.deepEqual(b, { x: 0, y: 0, w: 1, h: 1 });
  });
});

describe('resolveVideoRadius', () => {
  it('defaults to 0 when cornerRadius and roundedFrame are unset', () => {
    assert.equal(resolveVideoRadius(undefined, undefined, 1), 0);
    assert.equal(resolveVideoRadius(0, false, 1), 0);
  });

  it('uses explicit cornerRadius over roundedFrame', () => {
    assert.equal(resolveVideoRadius(32, true, 1), 32);
    assert.equal(resolveVideoRadius(0, true, 1), 0);
  });

  it('falls back to 24px when roundedFrame is true', () => {
    assert.equal(resolveVideoRadius(undefined, true, 1), 24);
  });

  it('scales with canvas scale factor', () => {
    near(resolveVideoRadius(30, false, 0.5), 15);
    near(resolveVideoRadius(undefined, true, 0.75), 18);
  });
});


describe('caption spots', () => {
  const style = { positionX: 0.5, position: 0.7 };
  const caps = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

  it('uses the shared spot unless a caption has its own', () => {
    assert.deepEqual(captionSpot(style, caps[0]), { x: 0.5, y: 0.7 });
    assert.deepEqual(captionSpot(style, { posX: 0.3, posY: 0.2 }), { x: 0.3, y: 0.2 });
    assert.deepEqual(captionSpot(style, { posY: 0.4 }), { x: 0.5, y: 0.4 }, 'a missing side falls back');
    assert.deepEqual(captionSpot({ position: 0.6 }, null), { x: 0.5, y: 0.6 });
  });

  it('moves only the dragged caption', () => {
    const moved = placeOneCaption(caps, 'b', 0.25, 0.3333);
    assert.deepEqual(moved[1], { id: 'b', posX: 0.25, posY: 0.333 });
    assert.equal(moved[0], caps[0], 'the others are left untouched');
    assert.equal(moved[2], caps[2]);
  });

  it('sends every caption back to the shared spot', () => {
    const moved = placeOneCaption(caps, 'b', 0.25, 0.3);
    assert.deepEqual(clearCaptionSpots(moved), caps);
    assert.equal(clearCaptionSpots(caps), caps, 'nothing to clear: same array');
  });
});

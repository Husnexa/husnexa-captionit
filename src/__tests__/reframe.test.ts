import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  blurRectAt,
  buildFollowTrack,
  buildFollowTrackFrom,
  moveTrackedRegion,
  timelineSamplePlan,
  buildReframeTrack,
  clampPan,
  deadZone,
  FaceSample,
  fillGaps,
  frameDifference,
  isCut,
  medianFilter,
  mergeRanges,
  midIsBeforeCut,
  markSubjectJumps,
  patternDifference,
  panForFocus,
  pickFace,
  planSamples,
  reframedFraming,
  reframeTrackFor,
  sanitizeReframe,
  shouldReframe,
  simplifyTrack,
  smoothAxis,
  toGrey,
  trackAt,
  visibleWindow,
  zeroPhaseEase,
} from '../utils/reframe';
import { computeVideoBox } from '../utils/frameGeometry';

const face = (cx: number, cy: number, size = 0.1, score = 0.9) => ({ x: cx - size / 2, y: cy - size / 2, w: size, h: size, score });
// Landscape 1920x1080 picture into a 1080x1920 frame with Fill
const LAND = { frameW: 1080, frameH: 1920, srcW: 1920, srcH: 1080, crop: null, fitMode: 'cover' as const, zoom: 1 };

describe('sampling plan', () => {
  it('merges overlapping ranges', () => {
    assert.deepEqual(mergeRanges([[5, 8], [0, 2], [1, 3], [8, 9], [4, 4]]), [[0, 3], [5, 9]]);
  });

  it('samples each range at the given rate', () => {
    const t = planSamples([[0, 1]], 4);
    assert.deepEqual(t, [0, 0.25, 0.5, 0.75, 0.98]);
  });

  it('samples thinner when there would be too many', () => {
    const t = planSamples([[0, 100]], 4, 50);
    assert.ok(t.length <= 51);
    assert.ok(t.length >= 49);
  });

  it('gives nothing for empty ranges', () => {
    assert.deepEqual(planSamples([[3, 3]], 4), []);
  });
});

describe('scene changes', () => {
  it('measures the grey difference', () => {
    assert.equal(frameDifference([0, 0], [255, 255]), 1);
    assert.equal(frameDifference([10, 20], [10, 20]), 0);
  });

  it('calls a big change a cut', () => {
    assert.equal(isCut(new Array(10).fill(20), new Array(10).fill(200)), true);
    assert.equal(isCut(new Array(10).fill(100), new Array(10).fill(110)), false);
  });

  it('does not take a fade for a cut, but a new picture is one', () => {
    const scene = Array.from({ length: 64 }, (_, i) => (i % 8) * 20 + (i >> 3) * 6);
    const faded = scene.map((v) => v * 0.3);
    const other = scene.map((_, i) => ((i * 37) % 64) * 3);
    assert.equal(patternDifference(scene, faded) < 0.01, true);
    // One step of a fade (0.25 s apart) is a small change of brightness only
    assert.equal(isCut(scene, scene.map((v) => v * 0.85)), false);
    assert.equal(isCut(scene, other), true);
    assert.equal(patternDifference(new Array(64).fill(0), scene), 0);
  });

  it('says which side of the cut the middle frame is on', () => {
    assert.equal(midIsBeforeCut([10], [12], [200]), true);
    assert.equal(midIsBeforeCut([10], [190], [200]), false);
  });

  it('turns RGBA into grey', () => {
    assert.deepEqual([...toGrey([255, 255, 255, 255, 0, 0, 0, 255])], [255, 0]);
  });
});

describe('subject choice', () => {
  it('picks the biggest face', () => {
    const f = pickFace([face(0.2, 0.5, 0.05), face(0.7, 0.5, 0.15)], null);
    assert.ok(f && Math.abs(f.x + f.w / 2 - 0.7) < 1e-9);
  });

  it('stays with the previous subject when sizes are close', () => {
    const f = pickFace([face(0.2, 0.5, 0.1), face(0.7, 0.5, 0.11)], { cx: 0.2, cy: 0.59 });
    assert.ok(f && Math.abs(f.x + f.w / 2 - 0.2) < 1e-9);
  });

  it('gives null without faces', () => {
    assert.equal(pickFace([], null), null);
  });
});

describe('smoothing', () => {
  it('median removes one bad value', () => {
    assert.deepEqual(medianFilter([0.5, 0.5, 0.9, 0.5, 0.5]), [0.5, 0.5, 0.5, 0.5, 0.5]);
  });

  it('dead zone holds small moves and re-centres on big ones', () => {
    assert.deepEqual(deadZone([0.5, 0.52, 0.48, 0.7, 0.71], 0.05), [0.5, 0.5, 0.5, 0.7, 0.7]);
  });

  it('zero-phase easing does not lag behind a step', () => {
    const times = Array.from({ length: 21 }, (_, i) => i * 0.25);
    const values = times.map((t) => (t < 2.5 ? 0 : 1));
    const out = zeroPhaseEase(times, values, 0.4);
    // Symmetric around the step: halfway at the step
    assert.ok(Math.abs(out[10] - (1 - out[9])) < 0.2);
    assert.ok(out[0] < 0.05 && out[20] > 0.95);
  });

  it('fills gaps by holding', () => {
    assert.deepEqual(fillGaps([null, 0.3, null, 0.6, null], 0.5), [0.3, 0.3, 0.3, 0.6, 0.6]);
    assert.deepEqual(fillGaps([null, null], 0.5), [0.5, 0.5]);
  });

  it('locks still when the subject barely moves', () => {
    const times = [0, 0.25, 0.5, 0.75, 1];
    const out = smoothAxis(times, [0.5, 0.51, 0.49, 0.505, 0.5], 0.03);
    assert.ok(out.every((v) => v === out[0]));
  });

  it('a jittery detection gives a steady track', () => {
    const samples: FaceSample[] = Array.from({ length: 40 }, (_, i) => ({
      t: i * 0.25,
      faces: [face(0.3 + (i % 2 ? 0.012 : -0.012), 0.4)],
    }));
    const keys = buildReframeTrack(samples, { windowW: 0.32, windowH: 1 });
    const xs = samples.map((s) => trackAt(keys, s.t)!.cx);
    assert.ok(Math.max(...xs) - Math.min(...xs) < 1e-6, 'no movement for jitter inside the dead zone');
    assert.ok(Math.abs(xs[0] - 0.3) < 0.02);
  });

  it('follows a subject that walks across, without overshooting', () => {
    const samples: FaceSample[] = Array.from({ length: 41 }, (_, i) => ({ t: i * 0.25, faces: [face(0.2 + 0.015 * i, 0.4)] }));
    const keys = buildReframeTrack(samples, { windowW: 0.32, windowH: 1 });
    const xs = samples.map((s) => trackAt(keys, s.t)!.cx);
    for (let i = 1; i < xs.length; i++) assert.ok(xs[i] >= xs[i - 1] - 1e-9, 'moves one way only');
    assert.ok(xs[xs.length - 1] > 0.7);
    assert.ok(Math.max(...xs) <= 0.8 + 1e-6);
  });
});

describe('cuts', () => {
  it('jumps at a scene change instead of panning', () => {
    const samples: FaceSample[] = [];
    for (let i = 0; i < 12; i++) samples.push({ t: i * 0.25, faces: [face(0.2, 0.4)] });
    for (let i = 12; i < 24; i++) samples.push({ t: i * 0.25, faces: [face(0.8, 0.4)], ...(i === 12 ? { cutAt: 2.93 } : {}) });
    const keys = buildReframeTrack(samples, { windowW: 0.32, windowH: 1 });
    const cutKey = keys.find((k) => k.cut);
    assert.ok(cutKey);
    assert.equal(cutKey!.t, 2.93);
    assert.ok(Math.abs(trackAt(keys, 2.9)!.cx - 0.2) < 1e-6, 'old scene held until the cut');
    assert.ok(Math.abs(trackAt(keys, 2.93)!.cx - 0.8) < 1e-6, 'new scene right at the cut');
    assert.ok(Math.abs(trackAt(keys, 2.5)!.cx - 0.2) < 1e-6, 'no easing towards the next scene');
  });

  it('jumps when the subject leaps to another spot even if the picture looks alike', () => {
    const samples: FaceSample[] = [];
    for (let i = 0; i < 12; i++) samples.push({ t: i * 0.25, faces: [face(0.25, 0.4)] });
    for (let i = 12; i < 24; i++) samples.push({ t: i * 0.25, faces: [face(0.75, 0.4)] });
    const keys = buildReframeTrack(samples, { windowW: 0.32, windowH: 1 });
    const cutKey = keys.find((k) => k.cut);
    assert.ok(cutKey);
    assert.equal(cutKey!.t, 2.875);
    assert.ok(Math.abs(trackAt(keys, 2.8)!.cx - 0.25) < 1e-6);
  });

  it('one stray detection is not a cut', () => {
    const samples: FaceSample[] = Array.from({ length: 12 }, (_, i) => ({ t: i * 0.25, faces: [face(i === 6 ? 0.8 : 0.3, 0.4)] }));
    assert.equal(markSubjectJumps(samples, 0.16).some((s) => s.cutAt !== undefined), false);
    const keys = buildReframeTrack(samples, { windowW: 0.32, windowH: 1 });
    assert.ok(keys.every((k) => !k.cut && Math.abs(k.cx - 0.3) < 1e-6));
  });

  it('a scene without faces is centred', () => {
    const samples: FaceSample[] = [0, 0.25, 0.5].map((t) => ({ t, faces: [] }));
    const keys = buildReframeTrack(samples, { windowW: 0.3, windowH: 1 });
    assert.equal(trackAt(keys, 0.3)!.cx, 0.5);
  });
});

describe('reading a track', () => {
  const keys = [
    { t: 0, cx: 0.2, cy: 0.5 },
    { t: 1, cx: 0.4, cy: 0.5 },
    { t: 2, cx: 0.8, cy: 0.5, cut: true },
  ];

  it('interpolates between keys', () => {
    assert.ok(Math.abs(trackAt(keys, 0.5)!.cx - 0.3) < 1e-9);
  });

  it('holds before a cut key and outside the track', () => {
    assert.equal(trackAt(keys, 1.9)!.cx, 0.4);
    assert.equal(trackAt(keys, -1)!.cx, 0.2);
    assert.equal(trackAt(keys, 9)!.cx, 0.8);
    assert.equal(trackAt([], 1), null);
  });

  it('simplifies straight runs', () => {
    const line = Array.from({ length: 10 }, (_, i) => ({ t: i, cx: 0.1 + i * 0.05, cy: 0.5 }));
    assert.equal(simplifyTrack(line).length, 2);
  });

  it('finds the track of a file only when on', () => {
    const s = { tracks: { main: keys } };
    assert.equal(reframeTrackFor(s, 'main'), keys);
    assert.equal(reframeTrackFor({ ...s, enabled: false }, 'main'), null);
    assert.equal(reframeTrackFor(s, 'other'), null);
    assert.equal(reframeTrackFor(undefined, 'main'), null);
  });

  it('cleans loaded settings', () => {
    const s = sanitizeReframe({ tracks: { main: [{ t: 2, cx: 2, cy: 0.5 }, { t: 1, cx: 0.1, cy: NaN }, { t: 0, cx: 0.3, cy: 0.5, cut: 1 }], bad: 'x' } });
    assert.deepEqual(s, { enabled: true, tracks: { main: [{ t: 0, cx: 0.3, cy: 0.5, cut: true }, { t: 2, cx: 1, cy: 0.5 }] } });
    assert.equal(sanitizeReframe(null), undefined);
    assert.equal(sanitizeReframe({ tracks: {} }), undefined);
  });
});

describe('applying a track', () => {
  it('reframes only with Fill and a different shape', () => {
    assert.equal(shouldReframe(LAND), true);
    assert.equal(shouldReframe({ ...LAND, fitMode: 'contain' }), false);
    assert.equal(shouldReframe({ ...LAND, frameW: 1920, frameH: 1080 }), false);
  });

  it('knows how much of the picture shows', () => {
    const w = visibleWindow(LAND);
    assert.ok(Math.abs(w.w - (1080 / 1920) * (1080 / 1920)) < 1e-6);
    assert.ok(Math.abs(w.h - 1) < 1e-6);
  });

  it('centres the focus point', () => {
    const pan = panForFocus(LAND, { cx: 0.4, cy: 0.5 });
    const box = computeVideoBox({ ...LAND, ...pan });
    const fx = box.dx + 0.4 * 1920 * (box.dw / box.sw);
    assert.ok(Math.abs(fx - 540) < 1e-6);
    assert.equal(pan.panY, 0);
  });

  it('never shows a bare edge', () => {
    for (const cx of [0, 1]) {
      const pan = panForFocus(LAND, { cx, cy: 0.5 });
      const box = computeVideoBox({ ...LAND, ...pan });
      assert.ok(box.dx <= 1e-6 && box.dx + box.dw >= 1080 - 1e-6);
    }
    const clamped = clampPan(LAND, 500, 500);
    assert.equal(clamped.panY, 0);
  });

  it('adds the manual pan on top and keeps the manual values without a track', () => {
    const plain = reframedFraming({ ...LAND, panX: 0, panY: 0 }, { t: 0, cx: 0.5, cy: 0.5 });
    const nudged = reframedFraming({ ...LAND, panX: 5, panY: 0 }, { t: 0, cx: 0.5, cy: 0.5 });
    assert.equal(plain.reframed, true);
    assert.ok(Math.abs(nudged.panX - plain.panX - 5) < 1e-9);
    assert.deepEqual(reframedFraming({ ...LAND, panX: 7, panY: 3 }, null), { zoom: 1, panX: 7, panY: 3, reframed: false });
    assert.deepEqual(reframedFraming({ ...LAND, fitMode: 'contain', panX: 7, panY: 3 }, { t: 0, cx: 0.1, cy: 0.5 }).reframed, false);
  });
});

describe('blur areas that follow a face', () => {
  it('follows the face nearest the start and ignores others', () => {
    const samples: FaceSample[] = Array.from({ length: 10 }, (_, i) => ({
      t: i / 6,
      faces: [face(0.3 + i * 0.02, 0.5), face(0.8, 0.2)],
    }));
    const track = buildFollowTrack(samples, { cx: 0.3, cy: 0.5 });
    const end = trackAt(track, 9 / 6)!;
    assert.ok(Math.abs(end.cx - 0.48) < 0.03);
    assert.ok(Math.abs(end.cy - 0.5) < 0.01);
  });

  it('holds where the face was lost', () => {
    const samples: FaceSample[] = [
      { t: 0, faces: [face(0.4, 0.4)] },
      { t: 0.2, faces: [] },
      { t: 0.4, faces: [] },
    ];
    const track = buildFollowTrack(samples, { cx: 0.4, cy: 0.4 });
    assert.ok(Math.abs(trackAt(track, 0.4)!.cx - 0.4) < 1e-6);
  });

  it('moves the area with its track', () => {
    const r = { x: 0.1, y: 0.1, w: 0.2, h: 0.2, track: [{ t: 0, cx: 0.5, cy: 0.5 }, { t: 1, cx: 0.7, cy: 0.5 }] };
    const at = blurRectAt(r, 0.5);
    assert.ok(Math.abs(at.x - 0.5) < 1e-9 && Math.abs(at.y - 0.4) < 1e-9 && at.w === 0.2);
    assert.deepEqual(blurRectAt({ x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, 3), { x: 0.1, y: 0.1, w: 0.2, h: 0.2 });
  });
});

describe('blur follow helpers', () => {
  it('anchors the follow track where the area was placed', () => {
    // Two faces; the area is on the right one at t = 1
    const samples: FaceSample[] = Array.from({ length: 12 }, (_, i) => ({ t: i / 6, faces: [face(0.2, 0.5), face(0.7, 0.5)] }));
    const track = buildFollowTrackFrom(samples, { cx: 0.7, cy: 0.5 }, 1);
    assert.ok(track.every((k) => Math.abs(k.cx - 0.7) < 1e-6));
    assert.ok(track[0].t < 0.01 && track[track.length - 1].t > 1.5);
    for (let i = 1; i < track.length; i++) assert.ok(track[i].t > track[i - 1].t);
  });

  it('shifts the whole track when a tracked area is dragged', () => {
    const r = { x: 0, y: 0, w: 0.2, h: 0.2, track: [{ t: 0, cx: 0.5, cy: 0.5 }, { t: 1, cx: 0.6, cy: 0.5 }] };
    const moved = moveTrackedRegion(r, { x: 0.45, y: 0.4, w: 0.2, h: 0.2 }, 0); // centre 0.55 (+0.05), 0.5
    assert.deepEqual(moved.track, [{ t: 0, cx: 0.55, cy: 0.5 }, { t: 1, cx: 0.65, cy: 0.5 }]);
    assert.deepEqual(moveTrackedRegion({ x: 0, y: 0, w: 0.1, h: 0.1 }, { x: 0.3, y: 0.3, w: 0.1, h: 0.1 }, 0), { x: 0.3, y: 0.3, w: 0.1, h: 0.1 });
  });

  it('maps timeline moments to files', () => {
    const plan = timelineSamplePlan(
      [
        { mediaId: 'a', start: 0, inPoint: 10, outPoint: 11 },
        { mediaId: 'b', start: 2, inPoint: 0, outPoint: 1 },
      ],
      0,
      3,
      2
    );
    assert.deepEqual(plan.get('a'), [{ t: 0, mediaTime: 10 }, { t: 0.5, mediaTime: 10.5 }]);
    assert.deepEqual(plan.get('b')?.map((s) => s.mediaTime), [0, 0.5, 0.98]);
  });
});

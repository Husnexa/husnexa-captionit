import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  dragWordBoundary,
  setWordBoundary,
  wordBoundaryLimits,
  computeDrag,
  duplicateAfter,
  findActiveIndex,
  itemKey,
  itemsInRange,
  parseItemKey,
  retimeCaption,
  sliderToZoom,
  zoomToSlider,
  MAX_ZOOM,
  TimedItem,
  Tracks,
  TrackId,
} from '../utils/timelineMath.ts';

const caps: TimedItem[] = [
  { id: 'a', start: 0, end: 2 },
  { id: 'b', start: 3, end: 5 },
  { id: 'c', start: 8, end: 9 },
];
const emos: TimedItem[] = [{ id: 'e', start: 5.5, end: 7 }];
const tracks: Tracks = { cap: caps, emo: emos };
const base = { tracks, duration: 10, minLen: 0.3 };

describe('item keys', () => {
  it('round-trips, even with a colon in the id', () => {
    assert.deepEqual(parseItemKey(itemKey('emo', 'x:1')), { track: 'emo', id: 'x:1' });
  });
});

describe('computeDrag: move', () => {
  it('moves one block but not into its neighbours', () => {
    const r = computeDrag({ ...base, grabbed: { track: 'cap', id: 'b' }, selected: new Set(), mode: 'move', delta: 5 });
    assert.deepEqual(r.ranges.get('cap:b'), { start: 6, end: 8 });
    const back = computeDrag({ ...base, grabbed: { track: 'cap', id: 'b' }, selected: new Set(), mode: 'move', delta: -5 });
    assert.deepEqual(back.ranges.get('cap:b'), { start: 2, end: 4 });
  });

  it('moves a selection together, across tracks, limited by the tightest block', () => {
    const selected = new Set(['cap:b', 'emo:e']);
    const r = computeDrag({ ...base, grabbed: { track: 'cap', id: 'b' }, selected, mode: 'move', delta: 3 });
    // b stops at c (start 8), so +3 is allowed; e may go up to the clip end (10), so +3 fits it too
    assert.deepEqual(r.ranges.get('cap:b'), { start: 6, end: 8 });
    assert.deepEqual(r.ranges.get('emo:e'), { start: 8.5, end: 10 });
    const far = computeDrag({ ...base, grabbed: { track: 'cap', id: 'b' }, selected, mode: 'move', delta: 9 });
    assert.deepEqual(far.ranges.get('emo:e'), { start: 8.5, end: 10 });
  });

  it('snaps to other blocks and the playhead, on any track', () => {
    const r = computeDrag({
      ...base,
      grabbed: { track: 'cap', id: 'b' },
      selected: new Set(),
      mode: 'move',
      delta: 0.45,
      snap: { extraTargets: [], tolerance: 0.1 },
    });
    // b's end (5.45) snaps to e's start (5.5)
    assert.deepEqual(r.ranges.get('cap:b'), { start: 3.5, end: 5.5 });
    assert.equal(r.snapAt, 5.5);
    const ph = computeDrag({
      ...base,
      grabbed: { track: 'cap', id: 'b' },
      selected: new Set(),
      mode: 'move',
      delta: 1.04,
      snap: { extraTargets: [4], tolerance: 0.1 },
    });
    assert.equal(ph.snapAt, 4);
    assert.deepEqual(ph.ranges.get('cap:b'), { start: 4, end: 6 });
  });

  it('does not snap without snapping on', () => {
    const r = computeDrag({ ...base, grabbed: { track: 'cap', id: 'b' }, selected: new Set(), mode: 'move', delta: 0.45, snap: null });
    assert.deepEqual(r.ranges.get('cap:b'), { start: 3.45, end: 5.45 });
    assert.equal(r.snapAt, null);
  });
});

describe('computeDrag: trim', () => {
  it('trims only the grabbed block, keeping a minimum length and its neighbours', () => {
    const left = computeDrag({ ...base, grabbed: { track: 'cap', id: 'b' }, selected: new Set(['cap:b', 'emo:e']), mode: 'left', delta: -2 });
    assert.deepEqual(left.ranges.get('cap:b'), { start: 2, end: 5 });
    assert.equal(left.ranges.size, 1);
    const right = computeDrag({ ...base, grabbed: { track: 'cap', id: 'b' }, selected: new Set(), mode: 'right', delta: -5 });
    assert.deepEqual(right.ranges.get('cap:b'), { start: 3, end: 3.3 });
  });
});

describe('duplicateAfter', () => {
  let n = 0;
  const makeId = () => `new${++n}`;

  it('places copies right after the selection', () => {
    const out = duplicateAfter({ cap: [{ id: 'a', start: 0, end: 2 }], emo: [] }, new Set(['cap:a']), 10, makeId);
    assert.ok(out);
    assert.deepEqual(out!.cap.map(({ from, start, end }) => ({ from, start, end })), [{ from: 'a', start: 2, end: 4 }]);
  });

  it('refuses when a copy would land on another block or past the end', () => {
    assert.equal(duplicateAfter(tracks, new Set(['cap:a']), 10, makeId), null);
    assert.equal(duplicateAfter(tracks, new Set(['cap:c']), 9.5, makeId), null);
  });
});

describe('selection and playback helpers', () => {
  it('finds blocks inside a time range', () => {
    assert.deepEqual(itemsInRange({ cap: caps, emo: emos }, 4, 6).sort(), ['cap:b', 'emo:e']);
    assert.deepEqual(itemsInRange({ cap: caps }, 2.1, 2.9), []);
  });

  it('finds the block playing now', () => {
    assert.equal(findActiveIndex(caps, 1), 0);
    assert.equal(findActiveIndex(caps, 2.5), -1);
    assert.equal(findActiveIndex(caps, 8.5), 2);
    assert.equal(findActiveIndex([], 1), -1);
  });

  it('maps the zoom slider both ways', () => {
    assert.equal(sliderToZoom(0), 1);
    assert.ok(Math.abs(sliderToZoom(100) - MAX_ZOOM) < 1e-9);
    assert.ok(Math.abs(zoomToSlider(sliderToZoom(37)) - 37) < 1e-9);
  });

  it('keeps word positions when re-timing a caption', () => {
    const c = retimeCaption(
      { id: 'x', start: 0, end: 2, text: 'a b', words: [{ text: 'a', start: 0, end: 1 }, { text: 'b', start: 1, end: 2 }] } as any,
      10,
      14
    );
    assert.deepEqual(c.words!.map((w) => [w.start, w.end]), [[10, 12], [12, 14]]);
  });
});

describe('word boundary drag', () => {
  const cap = (id: string) => ({
    id,
    start: 1,
    end: 3,
    text: 'a b c',
    fadeOut: false,
    words: [
      { text: 'a', start: 1, end: 1.5, confidence: 0.5 },
      { text: 'b', start: 1.5, end: 2.2, confidence: 0.5 },
      { text: 'c', start: 2.2, end: 3, confidence: 0.5 },
    ],
  });

  it('keeps both words at least 0.05 s long', () => {
    const lim = wordBoundaryLimits(cap('x'), 1)!;
    assert.ok(Math.abs(lim.lo - 1.05) < 1e-9 && Math.abs(lim.hi - 2.15) < 1e-9);
    assert.equal(dragWordBoundary(cap('x'), 1, 0), 1.05);
    assert.equal(dragWordBoundary(cap('x'), 1, 9), 2.15);
    assert.equal(dragWordBoundary(cap('x'), 1, 1.7234), 1.72);
    assert.equal(wordBoundaryLimits(cap('x'), 0), null);
    assert.equal(wordBoundaryLimits(cap('x'), 3), null);
  });

  it('moves the boundary and marks both words checked', () => {
    const caps = [cap('x'), cap('y')];
    const next = setWordBoundary(caps, 'x', 2, 2.5);
    assert.deepEqual(next[0].words!.map((w) => [w.start, w.end, w.confidence]), [[1, 1.5, 0.5], [1.5, 2.5, 0.95], [2.5, 3, 0.95]]);
    assert.equal(next[1], caps[1]);
  });

  it('a click without a move changes nothing', () => {
    const caps = [cap('x')];
    assert.equal(setWordBoundary(caps, 'x', 1, 1.5), caps);
    assert.equal(setWordBoundary(caps, 'nope', 1, 1.7), caps);
  });
});

describe('blur track timeline support', () => {
  const blurs: TimedItem[] = [
    { id: 'b1', start: 1, end: 4 },
    { id: 'b2', start: 2, end: 5 },
  ];
  const blurTracks: Tracks = { blur: blurs };

  it('allows blur regions to overlap when moved', () => {
    const r = computeDrag({
      tracks: blurTracks,
      grabbed: { track: 'blur', id: 'b1' },
      selected: new Set(),
      mode: 'move',
      delta: 2,
      duration: 10,
      minLen: 0.3,
    });
    // b1 moves from [1, 4] to [3, 6], overlapping b2 at [2, 5]
    assert.deepEqual(r.ranges.get('blur:b1'), { start: 3, end: 6 });
  });

  it('allows blur regions to be trimmed and extended', () => {
    const r = computeDrag({
      tracks: blurTracks,
      grabbed: { track: 'blur', id: 'b1' },
      selected: new Set(),
      mode: 'right',
      delta: 4,
      duration: 10,
      minLen: 0.3,
    });
    // b1 extended right from 4 to 8
    assert.deepEqual(r.ranges.get('blur:b1'), { start: 1, end: 8 });
  });

  it('duplicates blur regions right after the selection', () => {
    const out = duplicateAfter(blurTracks, new Set(['blur:b1']), 10, () => 'new_blur');
    assert.ok(out);
    assert.equal(out.blur.length, 1);
    assert.equal(out.blur[0].from, 'b1');
    assert.equal(out.blur[0].start, 4);
    assert.equal(out.blur[0].end, 7);
  });
});

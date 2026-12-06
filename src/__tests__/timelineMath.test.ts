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
  rippleDeleteBlocks,
  shiftBlurTrack,
  sliderToZoom,
  zoomToSlider,
  MAX_ZOOM,
  TimedItem,
  Tracks,
  TrackId,
} from '../utils/timelineMath.ts';
import type { AudioClip, BlurRegion, Caption, EmojiSegment, VideoClip } from '../types/studio.ts';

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
    assert.deepEqual(next[0].words!.map((w) => [w.start, w.end, w.confidence]), [[1, 1.5, 0.5], [1.5, 2.5, 0.5], [2.5, 3, 0.5]]);
    assert.deepEqual(next[0].words!.map((w) => ('timingSource' in w ? w.timingSource : undefined)), [undefined, 'manual', 'manual']);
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

describe('rippleDeleteBlocks', () => {
  const makeCap = (id: string, start: number, end: number, text = id, words?: Caption['words']): Caption => ({
    id,
    start,
    end,
    text,
    fadeOut: false,
    ...(words ? { words } : {}),
  });
  const makeEmo = (id: string, start: number, end: number, emojis = '💔'): EmojiSegment => ({ id, start, end, emojis });
  const makeVid = (id: string, start: number, len: number): VideoClip => ({
    id,
    mediaId: 'main',
    start,
    inPoint: 0,
    outPoint: len,
  });
  const makeAud = (id: string, role: 'voice' | 'music', start: number, len: number): AudioClip => ({
    id,
    mediaId: `${role}-m`,
    role,
    start,
    inPoint: 0,
    outPoint: len,
  });
  const makeBlur = (id: string, start?: number, end?: number, track?: BlurRegion['track']): BlurRegion => ({
    id,
    x: 0.1,
    y: 0.2,
    w: 0.3,
    h: 0.3,
    shape: 'rect',
    mode: 'blur',
    strength: 0.5,
    start,
    end,
    ...(track ? { track } : {}),
  });

  it('removes a single selected block and shifts later items across all unlocked tracks', () => {
    const captions = [
      makeCap('c1', 0, 2, 'پہلا'),
      makeCap('c2', 2, 5, 'درمیانی'),
      makeCap('c3', 5, 8, 'آخری', [
        { text: 'آخری', start: 5.2, end: 6.4, confidence: 0.9 },
        { text: 'لفظ', start: 6.5, end: 7.8, confidence: 0.85 },
      ]),
    ];
    const emojiSegments = [makeEmo('e1', 0.5, 1.5), makeEmo('e2', 5.5, 6.5)];
    const clips = [makeVid('v1', 0, 2), makeVid('v2', 5, 3)];
    const audioClips = [makeAud('a1', 'voice', 5, 2), makeAud('a2', 'music', 6, 4)];
    const blurRegions = [
      makeBlur('b1', 0.5, 1.5, [{ t: 1, cx: 0.2, cy: 0.3 }]),
      makeBlur('b2', 5.5, 7.5, [{ t: 5.75, cx: 0.4, cy: 0.5 }, { t: 7.25, cx: 0.6, cy: 0.5 }]),
    ];

    const res = rippleDeleteBlocks({
      captions,
      emojiSegments,
      blurRegions,
      clips,
      audioClips,
      selected: new Set(['cap:c2']),
      duration: 12,
    });

    assert.equal(res.changed, true);
    assert.deepEqual(res.captions.map((c) => [c.id, c.start, c.end]), [['c1', 0, 2], ['c3', 2, 5]]);
    assert.deepEqual(res.captions[1].words, [
      { text: 'آخری', start: 2.2, end: 3.4, confidence: 0.9 },
      { text: 'لفظ', start: 3.5, end: 4.8, confidence: 0.85 },
    ]);
    assert.deepEqual(res.emojiSegments.map((s) => [s.id, s.start, s.end]), [['e1', 0.5, 1.5], ['e2', 2.5, 3.5]]);
    assert.deepEqual(res.clips.map((c) => [c.id, c.start]), [['v1', 0], ['v2', 2]]);
    assert.deepEqual(res.audioClips.map((c) => [c.id, c.start]), [['a1', 2], ['a2', 3]]);
    assert.deepEqual(res.blurRegions.map((b) => [b.id, b.start, b.end]), [['b1', 0.5, 1.5], ['b2', 2.5, 4.5]]);
    assert.deepEqual(res.blurRegions[1].track, [
      { t: 2.75, cx: 0.4, cy: 0.5 },
      { t: 4.25, cx: 0.6, cy: 0.5 },
    ]);
    // Input objects remain unmutated
    assert.equal(captions[2].start, 5);
    assert.equal(blurRegions[1].track![0].t, 5.75);
  });

  it('merges contiguous and overlapping selected spans across tracks without double-shifting', () => {
    const captions = [makeCap('c1', 0, 2), makeCap('c2', 2, 5), makeCap('c3', 6, 8)];
    const emojiSegments = [makeEmo('e1', 3, 6), makeEmo('e2', 6, 7)];
    const res = rippleDeleteBlocks({
      captions,
      emojiSegments,
      selected: new Set(['cap:c2', 'emo:e1']),
    });
    // Union of [2, 5] and [3, 6] is [2, 6] (length 4)
    assert.equal(res.changed, true);
    assert.deepEqual(res.captions.map((c) => [c.id, c.start, c.end]), [['c1', 0, 2], ['c3', 2, 4]]);
    assert.deepEqual(res.emojiSegments.map((e) => [e.id, e.start, e.end]), [['e2', 2, 3]]);
  });

  it('handles multiple disjoint selected intervals via cumulative shiftBefore', () => {
    const captions = [
      makeCap('c0', 0, 1),
      makeCap('c1', 1, 3),
      makeCap('c2', 3, 5),
      makeCap('c3', 6, 8),
      makeCap('c4', 8, 10),
    ];
    const res = rippleDeleteBlocks({
      captions,
      selected: new Set(['cap:c1', 'cap:c3']),
    });
    assert.equal(res.changed, true);
    assert.deepEqual(res.captions.map((c) => [c.id, c.start, c.end]), [
      ['c0', 0, 1],
      ['c2', 1, 3],
      ['c4', 4, 6],
    ]);
  });

  it('handles floating-point clip lengths accurately with round2', () => {
    const clips = [makeVid('v1', 1.1, 2.2), makeVid('v2', 3.3, 1.5)];
    const captions = [makeCap('c1', 3.3, 4.8)];
    const res = rippleDeleteBlocks({
      clips,
      captions,
      selected: new Set(['vid:v1']),
    });
    assert.equal(res.changed, true);
    assert.deepEqual(res.clips.map((c) => [c.id, c.start]), [['v2', 1.1]]);
    assert.deepEqual(res.captions.map((c) => [c.id, c.start, c.end]), [['c1', 1.1, 2.6]]);
  });

  it('respects locked tracks when deleting and shifting', () => {
    const captions = [makeCap('c1', 1, 3), makeCap('c2', 5, 7)];
    const clips = [makeVid('v1', 2, 3), makeVid('v2', 5, 2)];
    const audioClips = [makeAud('voc1', 'voice', 5, 2), makeAud('mus1', 'music', 5, 4)];

    const res = rippleDeleteBlocks({
      captions,
      clips,
      audioClips,
      selected: new Set(['cap:c1', 'vid:v1', 'mus:mus1']),
      layers: {
        captions: { locked: true },
        music: { locked: true },
      },
    });

    // Only vid:v1 ([2, 5]) is unlocked and deleted; locked captions & music neither delete nor shift
    assert.equal(res.changed, true);
    assert.equal(res.captions, captions);
    assert.deepEqual(res.clips.map((c) => [c.id, c.start]), [['v2', 2]]);
    assert.deepEqual(res.audioClips.map((c) => [c.id, c.start]), [['voc1', 2], ['mus1', 5]]);
  });

  it('handles blur regions with missing start/end and clamps shiftBlurTrack to >= 0', () => {
    const blurRegions = [
      makeBlur('b_open_end', 5, undefined),
      makeBlur('b_sel_no_end', 1, undefined),
    ];
    const captions = [makeCap('c1', 1, 3), makeCap('c2', 4, 6)];
    const res = rippleDeleteBlocks({
      captions,
      blurRegions: [blurRegions[0]],
      selected: new Set(['cap:c1']),
      duration: 10,
    });
    assert.deepEqual(res.blurRegions.map((b) => [b.id, b.start, b.end]), [['b_open_end', 3, undefined]]);

    const resDelBlur = rippleDeleteBlocks({
      captions,
      blurRegions: [makeBlur('b_open', 2, 4)],
      selected: new Set(['blur:b_open']),
      duration: 10,
    });
    assert.deepEqual(resDelBlur.captions.map((c) => [c.id, c.start, c.end]), [['c1', 1, 3], ['c2', 2, 4]]);
    assert.deepEqual(shiftBlurTrack([{ t: 1, cx: 0.5, cy: 0.5 }, { t: 4.5, cx: 0.6, cy: 0.6 }], -2), [
      { t: 0, cx: 0.5, cy: 0.5 },
      { t: 2.5, cx: 0.6, cy: 0.6 },
    ]);
  });

  it('returns changed: false and preserves references when nothing unlocked matches', () => {
    const captions = [makeCap('c1', 0, 2)];
    const resEmpty = rippleDeleteBlocks({ captions, selected: new Set() });
    assert.equal(resEmpty.changed, false);
    assert.equal(resEmpty.captions, captions);

    const resLocked = rippleDeleteBlocks({
      captions,
      selected: new Set(['cap:c1']),
      layers: { captions: { locked: true } },
    });
    assert.equal(resLocked.changed, false);
    assert.equal(resLocked.captions, captions);

    const resMissing = rippleDeleteBlocks({ captions, selected: new Set(['cap:missing']) });
    assert.equal(resMissing.changed, false);
    assert.equal(resMissing.captions, captions);
  });

  it('removes zero-length selected items without shifting subsequent items', () => {
    const captions = [makeCap('z', 2, 2), makeCap('c2', 3, 5)];
    const res = rippleDeleteBlocks({ captions, selected: new Set(['cap:z']) });
    assert.equal(res.changed, true);
    assert.deepEqual(res.captions.map((c) => [c.id, c.start, c.end]), [['c2', 3, 5]]);
  });
});

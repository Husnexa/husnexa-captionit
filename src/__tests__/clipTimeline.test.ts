import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addMediaToTimeline,
  cutsOf,
  crossfadeGainAt,
  footageClipAt,
  footageGainAt,
  footageReach,
  previousAtCut,
  setClipTransition,
  transitionAt,
  transitionLimit,
  transitionOnAllCuts,
  audioClipGainAt,
  clipAt,
  clipEnd,
  fadeAt,
  firstGapAt,
  isSpeakingAt,
  kindFromName,
  materialize,
  resolveAudioClips,
  resolveVideoClips,
  retimeClip,
  speechMixPlan,
  splitClip,
  timelineLength,
  trimLimits,
} from '../utils/clipTimeline.ts';
import type { AudioClip, CaptionsProject, MediaItem } from '../types/studio.ts';

function project(file = '123_clip.mp4', duration = 20): CaptionsProject {
  return {
    video: { file, width: 1280, height: 720, nativeWidth: 1280, nativeHeight: 720, fps: 30, duration, aspect: 'original', videoUrl: `/media/${file}` },
    style: {} as any,
    captions: [],
    emojiSegments: [],
    words: [],
  };
}

const stock: MediaItem = { id: 'm1', kind: 'video', file: 'stock.mp4', url: '/media/stock.mp4', name: 'Stock', duration: 8, hasAudio: false };
const pic: MediaItem = { id: 'm2', kind: 'image', file: 'pic.jpg', url: '/media/pic.jpg', name: 'Pic', duration: 0 };
const song: MediaItem = { id: 'm3', kind: 'audio', file: 'song.mp3', url: '/media/song.mp3', name: 'Song', duration: 60, hasAudio: true };
const vo: MediaItem = { id: 'm4', kind: 'audio', file: 'vo.wav', url: '/media/vo.wav', name: 'VO', duration: 5, hasAudio: true };

describe('a project nobody changed', () => {
  it('plays its uploaded clip whole from 0', () => {
    const p = project();
    assert.deepEqual(resolveVideoClips(p).map((c) => [c.start, c.inPoint, c.outPoint]), [[0, 0, 20]]);
    assert.deepEqual(resolveAudioClips(p), []);
    assert.equal(timelineLength(p), 20);
    assert.equal(speechMixPlan(p).isPlainMain, true);
  });

  it('treats an uploaded sound file as voice-over', () => {
    const p = project('123_talk.mp3', 12);
    assert.deepEqual(resolveVideoClips(p), []);
    assert.equal(resolveAudioClips(p)[0].role, 'voice');
  });

  it('guesses the kind of a file', () => {
    assert.equal(kindFromName('a.JPG'), 'image');
    assert.equal(kindFromName('a.m4a'), 'audio');
    assert.equal(kindFromName('a.mov'), 'video');
    assert.equal(kindFromName('blob', 'audio/mpeg'), 'audio');
  });
});

describe('adding media', () => {
  it('adds footage after the last clip when the playhead is inside a clip', () => {
    const { project: p } = addMediaToTimeline(project(), stock, 'video', 5, 'c1');
    const added = p.clips!.find((c) => c.id === 'c1')!;
    assert.equal(added.start, 20);
    assert.equal(clipEnd(added), 28);
    assert.equal(p.video.duration, 28);
    assert.ok(p.media!.some((m) => m.id === 'main'));
  });

  it('gives pictures a few seconds', () => {
    const { project: p } = addMediaToTimeline(project(), pic, 'video', 25, 'c2');
    const added = p.clips!.find((c) => c.id === 'c2')!;
    assert.equal(added.start, 25);
    assert.equal(added.outPoint, 4);
  });

  it('starts music at 0, stops it at the end of the video and fades it', () => {
    const { project: p } = addMediaToTimeline(project(), song, 'music', 7, 'mu');
    const m = p.audioClips!.find((c) => c.id === 'mu')!;
    assert.equal(m.start, 0);
    assert.equal(m.outPoint, 20);
    assert.ok(m.fadeIn && m.fadeOut);
    assert.equal(p.video.duration, 20, 'music does not make the video longer');
  });

  it('places voice-over at the playhead and makes the video longer if needed', () => {
    const { project: p } = addMediaToTimeline(project(), vo, 'voice', 18, 'v');
    assert.equal(p.audioClips![0].start, 18);
    assert.equal(p.video.duration, 23);
  });
});

describe('editing clips', () => {
  const clip = { id: 'a', mediaId: 'm1', start: 10, inPoint: 2, outPoint: 6 };

  it('moves without changing what part of the file plays', () => {
    assert.deepEqual(retimeClip(clip, 12, 16), { ...clip, start: 12 });
  });

  it('trims from the left by moving the in point', () => {
    assert.deepEqual(retimeClip(clip, 11, 14), { ...clip, start: 11, inPoint: 3, outPoint: 6 });
    assert.deepEqual(retimeClip(clip, 10, 13), { ...clip, start: 10, inPoint: 2, outPoint: 5 });
  });

  it('cannot trim past the ends of the file, but pictures stretch freely', () => {
    assert.deepEqual(trimLimits(clip, stock), { minStart: 8, maxEnd: 16 });
    assert.deepEqual(trimLimits(clip, pic), { minStart: 0, maxEnd: Infinity });
  });

  it('splits a clip so the halves join exactly', () => {
    const halves = splitClip({ ...clip, role: 'music', fadeIn: 1, fadeOut: 1 } as AudioClip, 12, 'b')!;
    assert.deepEqual([halves[0].inPoint, halves[0].outPoint, halves[0].fadeOut], [2, 4, undefined]);
    assert.deepEqual([halves[1].start, halves[1].inPoint, halves[1].outPoint, halves[1].fadeIn], [12, 4, 6, undefined]);
    assert.equal(splitClip(clip, 10.05, 'x'), null);
  });

  it('finds free room and the clip playing now', () => {
    const clips = [clip, { ...clip, id: 'b', start: 15 }];
    assert.equal(firstGapAt(clips, 9, 2), 19);
    assert.equal(firstGapAt(clips, 0, 2), 0);
    assert.equal(clipAt(clips, 13)?.id, 'a');
    assert.equal(clipAt(clips, 14.5), null);
  });
});

describe('sound', () => {
  const music: AudioClip = { id: 'm', mediaId: 'm3', start: 0, inPoint: 0, outPoint: 10, role: 'music', fadeIn: 2, fadeOut: 2, volume: 0.8 };

  it('fades in and out', () => {
    assert.equal(fadeAt(music, 1), 0.5);
    assert.equal(fadeAt(music, 5), 1);
    assert.equal(fadeAt(music, 9.5), 0.25);
  });

  it('lowers music while someone speaks, unless turned off', () => {
    assert.equal(audioClipGainAt(music, 5, undefined, false), 0.8);
    assert.ok(Math.abs(audioClipGainAt(music, 5, undefined, true) - 0.2) < 1e-9);
    assert.equal(audioClipGainAt(music, 5, { music: { duck: false } }, true), 0.8);
    assert.equal(audioClipGainAt(music, 5, { music: { muted: true } }, false), 0);
  });

  it('knows when someone is speaking from the captions', () => {
    const caps = [{ start: 1, end: 2 }, { start: 5, end: 6 }];
    assert.equal(isSpeakingAt(caps, 1.5), true);
    assert.equal(isSpeakingAt(caps, 2.2), true, 'a short tail after the line');
    assert.equal(isSpeakingAt(caps, 3.5), false);
    assert.equal(isSpeakingAt([], 1), false);
  });

  it('makes captions from footage sound and voice-over, never music', () => {
    let p = addMediaToTimeline(project(), stock, 'video', 0, 'c1').project; // stock has no sound
    p = addMediaToTimeline(p, vo, 'voice', 22, 'v').project;
    p = addMediaToTimeline(p, song, 'music', 0, 'mu').project;
    const plan = speechMixPlan(p);
    assert.deepEqual(plan.inputs.map((i) => [i.file, i.start]), [['123_clip.mp4', 0], ['vo.wav', 22]]);
    assert.equal(plan.isPlainMain, false);
    assert.equal(plan.length, 28);
    const muted = speechMixPlan({ ...p, layers: { audio: { muted: true } } });
    assert.deepEqual(muted.inputs.map((i) => i.file), ['vo.wav']);
  });

  it('mixes a full-length uploaded voice track when it has fades', () => {
    const p = materialize(project('voice.wav', 8));
    const voice = { ...p.audioClips![0], fadeIn: 2, fadeOut: 3 };
    const plan = speechMixPlan({ ...p, audioClips: [voice] });
    assert.equal(plan.isPlainMain, false);
    assert.equal(plan.inputs[0].fadeCurve, 'linear');
    assert.deepEqual(plan.inputs[0].fades, [
      { start: 0, end: 2, direction: 'in' },
      { start: 5, end: 8, direction: 'out' },
    ]);
  });

  it('writes the uploaded clip out on the first edit', () => {
    const p = materialize(project());
    assert.equal(p.clips!.length, 1);
    assert.equal(p.media![0].id, 'main');
    assert.equal(materialize(p), p);
  });
});

describe('transitions', () => {
  const a = { id: 'a', mediaId: 'm', start: 0, inPoint: 0, outPoint: 4 };
  const b = { id: 'b', mediaId: 'n', start: 4, inPoint: 1, outPoint: 3, transition: { type: 'crossfade' as const, duration: 1 } };
  const c = { id: 'c', mediaId: 'm', start: 7, inPoint: 0, outPoint: 2 };

  it('finds the cuts where clips touch, not across gaps', () => {
    const cuts = cutsOf([c, b, a]);
    assert.deepEqual(cuts.map((x) => [x.prev.id, x.next.id, x.at]), [['a', 'b', 4]]);
    assert.equal(previousAtCut([a, b, c], 'b')?.id, 'a');
    assert.equal(previousAtCut([a, b, c], 'c'), null);
  });

  it('plays centred on the cut', () => {
    assert.equal(transitionAt([a, b], 3.4), null);
    assert.equal(transitionAt([a, b], 3.5)?.progress, 0);
    assert.equal(transitionAt([a, b], 4)?.progress, 0.5);
    assert.equal(transitionAt([a, b], 4.25)?.progress, 0.75);
    assert.equal(transitionAt([a, b], 4.5), null);
    assert.equal(transitionAt([a, { ...b, start: 5 }], 5), null, 'no cut when the clips do not touch');
  });

  it('is shortened to fit short clips', () => {
    const short = { ...b, outPoint: 1.3 }; // 0.3 s long
    assert.equal(transitionLimit(a, short), 0.6);
    assert.equal(transitionAt([a, short], 3.69), null);
    assert.equal(transitionAt([a, short], 3.71)?.duration, 0.6);
  });

  it('sets, clears and copies transitions to every cut', () => {
    const d = { ...c, start: 6 };
    const set = setClipTransition([a, b, d], 'd' as any, null);
    assert.equal(set.find((x) => x.id === 'b')?.transition?.type, 'crossfade');
    const cleared = setClipTransition([a, b], 'b', null);
    assert.equal('transition' in cleared[1], false);
    const all = transitionOnAllCuts([a, { ...b, transition: undefined }, { ...c, start: 6 }], { type: 'wipe', duration: 1.5 });
    assert.deepEqual(all.map((x) => (x as any).transition?.type ?? null), [null, 'wipe', 'wipe']);
  });

  it('drops the transition from the new right half when splitting', () => {
    const halves = splitClip(b, 5, 'b2')!;
    assert.equal(halves[0].transition?.type, 'crossfade');
    assert.equal(halves[1].transition, undefined);
  });
});

describe('sound across transitions', () => {
  const a = { id: 'a', mediaId: 'm', start: 0, inPoint: 0, outPoint: 4 };
  const b = { id: 'b', mediaId: 'n', start: 4, inPoint: 1, outPoint: 3, transition: { type: 'crossfade' as const, duration: 1 } };
  const near = (x: number, y: number) => assert.ok(Math.abs(x - y) < 1e-9, `${x} vs ${y}`);

  it('reaches half the transition past the cut into another file', () => {
    assert.deepEqual(footageReach([a, b], a), { lead: 0, tail: 0.5 });
    assert.deepEqual(footageReach([a, b], b), { lead: 0.5, tail: 0 });
    assert.equal(footageReach([a, { ...b, inPoint: 0.2, outPoint: 2.2 }], { ...b, inPoint: 0.2, outPoint: 2.2 }).lead, 0.2);
  });

  it('includes audible footage on both sides of a cut in the speech mix', () => {
    const plan = speechMixPlan({
      ...project(),
      media: [
        { ...stock, id: 'm', file: 'left.mp4', hasAudio: true },
        { ...stock, id: 'n', file: 'right.mp4', hasAudio: true },
      ],
      clips: [a, { ...b, inPoint: 0.25, outPoint: 2.25 }],
    });
    assert.deepEqual(plan.inputs.map(({ start, inPoint, duration, fades, fadeCurve }) =>
      ({ start, inPoint, duration, fades, fadeCurve })), [
      { start: 0, inPoint: 0, duration: 4.5, fades: [{ start: 3.5, end: 4.5, direction: 'out' }], fadeCurve: 'equal-power' },
      { start: 3.75, inPoint: 0, duration: 2.25, fades: [{ start: 3.5, end: 4.5, direction: 'in' }], fadeCurve: 'equal-power' },
    ]);
  });

  it('finds the clip heard around the cut', () => {
    assert.equal(footageClipAt([a, b], 'm', 4.3)?.id, 'a');
    assert.equal(footageClipAt([a, b], 'n', 3.7)?.id, 'b');
    assert.equal(footageClipAt([a, b], 'n', 3.4), null);
    assert.equal(footageClipAt([a, b], 'm', 4.6), null);
  });

  it('blends with equal power, centred on the cut', () => {
    near(crossfadeGainAt([a, b], a, 3.5), 1);
    near(crossfadeGainAt([a, b], b, 3.5), 0);
    near(crossfadeGainAt([a, b], a, 4), Math.SQRT1_2);
    near(crossfadeGainAt([a, b], b, 4), Math.SQRT1_2);
    near(crossfadeGainAt([a, b], a, 4.5), 0);
    near(crossfadeGainAt([a, b], b, 4.5), 1);
    near(crossfadeGainAt([a, b], b, 6), 1);
    near(crossfadeGainAt([a, { ...b, transition: undefined }], a, 3.9), 1);
  });

  it('leaves a split clip alone and fades inside the clip for the same file', () => {
    const left = { id: 'l', mediaId: 'm', start: 0, inPoint: 0, outPoint: 4 };
    const right = { id: 'r', mediaId: 'm', start: 4, inPoint: 4, outPoint: 6, transition: { type: 'crossfade' as const, duration: 1 } };
    near(crossfadeGainAt([left, right], left, 3.9), 1);
    const jump = { ...right, inPoint: 10, outPoint: 12 };
    near(crossfadeGainAt([left, jump], jump, 4), 0);
    near(crossfadeGainAt([left, jump], jump, 4.5), 1);
    near(crossfadeGainAt([left, jump], left, 3.5), 1);
    assert.deepEqual(footageReach([left, jump], jump), { lead: 0, tail: 0 });
  });

  it('applies the clip volume and layer too', () => {
    near(footageGainAt([a, { ...b, volume: 0.5 }], { ...b, volume: 0.5 }, 4.5, { audio: { volume: 0.5 } }), 0.25);
  });
});

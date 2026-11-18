import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_TIGHTEN_OPTIONS, applyCuts, cutDuration, findCuts, mapTime, mergeRanges } from '../utils/tightenClip';
import type { Caption, CaptionsProject } from '../types/studio';

const w = (text: string, start: number, end: number) => ({ text, start, end, confidence: 0.95 });
const cap = (id: string, words: ReturnType<typeof w>[]): Caption => ({
  id,
  start: words[0].start,
  end: words[words.length - 1].end,
  text: words.map((x) => x.text).join(' '),
  fadeOut: false,
  words,
});

function project(captions: Caption[]): CaptionsProject {
  return {
    video: { file: 'a.mp4', videoUrl: '/a.mp4', duration: 20, nativeWidth: 100, nativeHeight: 100 },
    captions,
    words: captions.flatMap((c) => c.words ?? []),
    emojiSegments: [{ id: 'e1', start: 8, end: 9, emojis: '🙂' }],
    audioClips: [
      { id: 'v', mediaId: 'main', start: 0, inPoint: 0, outPoint: 20, role: 'voice' },
      { id: 'm', mediaId: 'main', start: 0, inPoint: 0, outPoint: 20, role: 'music' },
    ],
  } as unknown as CaptionsProject;
}

describe('findCuts', () => {
  const caps = [cap('a', [w('hello', 1, 1.5), w('um', 1.6, 1.9), w('world', 2, 2.5)]), cap('b', [w('again', 5, 5.5)])];
  it('finds long gaps and fillers, keeping some silence', () => {
    const cuts = findCuts(caps, DEFAULT_TIGHTEN_OPTIONS);
    const gaps = cuts.filter((c) => c.kind === 'gap');
    assert.deepEqual(gaps.map((g) => [g.start, g.end]), [[0, 0.85], [2.65, 4.85]]);
    const fillers = cuts.filter((c) => c.kind === 'filler');
    assert.equal(fillers.length, 1);
    assert.equal(fillers[0].label, 'um');
  });
  it('respects the gap threshold and matches Urdu fillers with punctuation', () => {
    const c = [cap('a', [w('اچھا،', 0, 0.3), w('بات', 0.4, 0.8)])];
    const cuts = findCuts(c, { ...DEFAULT_TIGHTEN_OPTIONS, minGap: 3 });
    assert.deepEqual(cuts.map((x) => x.kind), ['filler']);
  });
});

describe('ranges', () => {
  it('merges and maps time', () => {
    const r = mergeRanges([{ start: 2, end: 3 }, { start: 2.5, end: 4 }, { start: 6, end: 7 }]);
    assert.deepEqual(r, [{ start: 2, end: 4 }, { start: 6, end: 7 }]);
    assert.equal(cutDuration(r), 3);
    assert.equal(mapTime(r, 1), 1);
    assert.equal(mapTime(r, 3), 2);
    assert.equal(mapTime(r, 5), 3);
    assert.equal(mapTime(r, 8), 5);
  });
});

describe('applyCuts', () => {
  let n = 0;
  const makeId = () => `new${++n}`;
  const caps = [cap('a', [w('hello', 1, 1.5), w('um', 1.6, 1.9), w('world', 2, 2.5)]), cap('b', [w('again', 5, 5.5)])];

  it('ripples footage, captions, words and emoji', () => {
    const p = project(caps);
    const next = applyCuts(p, [{ start: 1.6, end: 1.9 }, { start: 3, end: 4.5 }], { includeVoice: false, makeId });
    // footage: 0-1.6, 1.9-3, 4.5-20 -> three pieces, contiguous
    assert.equal(next.clips!.length, 3);
    assert.deepEqual(next.clips!.map((c) => [c.start, c.inPoint, c.outPoint]), [[0, 0, 1.6], [1.6, 1.9, 3], [2.7, 4.5, 20]]);
    // caption a lost "um", b moved 1.8 earlier
    assert.equal(next.captions[0].text, 'hello world');
    assert.equal(next.captions[0].words![1].start, 1.7);
    assert.equal(next.captions[1].start, 3.2);
    assert.equal(next.words.length, 3);
    assert.equal(next.emojiSegments[0].start, 6.2);
    // music untouched, voice untouched
    assert.equal(next.audioClips!.length, 2);
    assert.equal(next.audioClips![0].outPoint, 20);
  });

  it('moves a blur area\'s face track with the cuts', () => {
    const p = project(caps);
    p.video = {
      ...p.video,
      blurRegions: [{
        id: 'b1', x: 0, y: 0, w: 0.2, h: 0.2, shape: 'rect', mode: 'blur', strength: 0.5,
        track: [{ t: 1, cx: 0.1, cy: 0.5 }, { t: 3.5, cx: 0.2, cy: 0.5 }, { t: 6, cx: 0.3, cy: 0.5 }],
      }],
    };
    const next = applyCuts(p, [{ start: 3, end: 4.5 }], { includeVoice: false, makeId });
    assert.deepEqual(next.video.blurRegions![0].track, [{ t: 1, cx: 0.1, cy: 0.5 }, { t: 4.5, cx: 0.3, cy: 0.5 }]);
  });

  it('cuts the voice-over only when asked', () => {
    const next = applyCuts(project(caps), [{ start: 3, end: 4 }], { includeVoice: true, makeId });
    const voice = next.audioClips!.filter((a) => a.role === 'voice');
    assert.equal(voice.length, 2);
    assert.equal(voice[1].start, 3);
    assert.equal(voice[1].inPoint, 4);
    assert.equal(next.audioClips!.find((a) => a.role === 'music')!.outPoint, 20);
  });
});

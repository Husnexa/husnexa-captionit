import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseSilenceLog, leadingSilence, planChunks, mergeChunkPhrases, CHUNK_OVERLAP_SEC, loudnessEnvelope, quietestPoint, readWavPcm16 } from '../utils/chunkPlan.ts';

describe('parseSilenceLog', () => {
  it('reads every silence, and an open one runs to the end', () => {
    const log = [
      '[silencedetect @ 0x1] silence_start: 0',
      '[silencedetect @ 0x1] silence_end: 1.25 | silence_duration: 1.25',
      '[silencedetect @ 0x1] silence_start: 29.5',
      '[silencedetect @ 0x1] silence_end: 30.4 | silence_duration: 0.9',
      '[silencedetect @ 0x1] silence_start: 58',
    ].join('\n');
    const silences = parseSilenceLog(log, 60);
    assert.deepEqual(silences, [
      { start: 0, end: 1.25 },
      { start: 29.5, end: 30.4 },
      { start: 58, end: 60 },
    ]);
    assert.equal(leadingSilence(silences), 1.25);
  });

  it('no leading silence when the first one starts later', () => {
    assert.equal(leadingSilence([{ start: 3, end: 4 }]), 0);
    assert.equal(leadingSilence([]), 0);
  });
});

describe('planChunks', () => {
  it('a short clip is one part', () => {
    assert.deepEqual(planChunks(36, []), [{ start: 0, end: 36, cleanCut: true, extractEnd: 36 }]);
  });

  it('cuts in the silence nearest to 30 s', () => {
    const spans = planChunks(60, [
      { start: 20, end: 20.5 },
      { start: 27, end: 28 }, // midpoint 27.5
      { start: 33, end: 34 }, // midpoint 33.5
    ]);
    assert.equal(spans.length, 2);
    assert.deepEqual(spans[0], { start: 0, end: 27.5, cleanCut: true, extractEnd: 27.5 });
    assert.deepEqual(spans[1], { start: 27.5, end: 60, cleanCut: true, extractEnd: 60 });
  });

  it('ignores silences that are too short or out of reach', () => {
    const spans = planChunks(90, [
      { start: 29.9, end: 30.1 }, // 0.2 s: too short
      { start: 10, end: 11 }, // before 18 s
      { start: 45, end: 46 }, // after 40 s
    ]);
    assert.equal(spans[0].end, 30);
    assert.equal(spans[0].cleanCut, false);
    assert.equal(spans[0].extractEnd, 30 + CHUNK_OVERLAP_SEC);
  });

  it('parts cover the clip with no gaps, and the last is never tiny', () => {
    const spans = planChunks(97, []);
    assert.equal(spans[0].start, 0);
    for (let i = 1; i < spans.length; i++) assert.equal(spans[i].start, spans[i - 1].end);
    assert.equal(spans[spans.length - 1].end, 97);
    for (const s of spans) assert.ok(s.end - s.start >= 18, `part ${s.start}-${s.end} is too short`);
  });
});

describe('mergeChunkPhrases', () => {
  const unclean = { start: 0, end: 30, cleanCut: false, extractEnd: 31.5 };
  const second = { start: 30, end: 60, cleanCut: true, extractEnd: 60 };

  it('removes words both parts heard at an unclean cut', () => {
    const merged = mergeChunkPhrases([
      {
        span: unclean,
        phrases: [
          { start: 26, end: 29.8, text: 'میں نے کہا تھا' },
          { start: 30.4, end: 31.4, text: 'کہ آج' }, // in the overlap: dropped
        ],
      },
      {
        span: second,
        phrases: [
          { start: 30, end: 32, text: 'کہا تھا کہ آج' },
          { start: 33, end: 35, text: 'بارش ہوگی' },
        ],
      },
    ]);
    assert.deepEqual(merged.map((p) => p.text), ['میں نے کہا تھا', 'کہ آج', 'بارش ہوگی']);
    assert.equal(merged[1].start, 31); // moved by half the phrase: 2 of 4 words removed
  });

  it('drops a first phrase that is entirely a repeat', () => {
    const merged = mergeChunkPhrases([
      { span: unclean, phrases: [{ start: 27, end: 29.9, text: 'دل دی گل' }] },
      { span: second, phrases: [{ start: 30, end: 30.8, text: 'دی گل۔' }, { start: 31, end: 33, text: 'سن لے' }] },
    ]);
    assert.deepEqual(merged.map((p) => p.text), ['دل دی گل', 'سن لے']);
  });

  it('a word cut short at the cut counts as a repeat, and the full word is kept', () => {
    const merged = mergeChunkPhrases([
      { span: unclean, phrases: [{ start: 28, end: 29.9, text: 'تیرے موں چوں کڑدے لا' }] },
      { span: second, phrases: [{ start: 30, end: 33, text: 'لال چلڑے چلڑے' }] },
    ]);
    assert.deepEqual(merged.map((p) => p.text), ['تیرے موں چوں کڑدے لال', 'چلڑے چلڑے']);
  });

  it('a one-letter fragment is not treated as a repeat', () => {
    const merged = mergeChunkPhrases([
      { span: unclean, phrases: [{ start: 28, end: 29.9, text: 'دل و' }] },
      { span: second, phrases: [{ start: 30, end: 33, text: 'وچ رہ' }] },
    ]);
    assert.deepEqual(merged.map((p) => p.text), ['دل و', 'وچ رہ']);
  });

  it('leaves clean cuts alone', () => {
    const merged = mergeChunkPhrases([
      { span: { ...unclean, cleanCut: true, extractEnd: 30 }, phrases: [{ start: 27, end: 29, text: 'دل دی گل' }] },
      { span: second, phrases: [{ start: 31, end: 33, text: 'گل سن لے' }] },
    ]);
    assert.deepEqual(merged.map((p) => p.text), ['دل دی گل', 'گل سن لے']);
  });

  it('keeps the overlap when the next part failed', () => {
    const merged = mergeChunkPhrases([
      { span: unclean, phrases: [{ start: 28, end: 29.5, text: 'ایک' }, { start: 30.5, end: 31, text: 'دو' }] },
      { span: second, phrases: null },
    ]);
    assert.deepEqual(merged.map((p) => p.text), ['ایک', 'دو']);
  });
});

describe('cutting at the quietest moment', () => {
  /** Loud everywhere (music), with a quieter dip at `dip` seconds. */
  const levels = (seconds: number, dip: number) =>
    Array.from({ length: seconds * 20 }, (_, i) => (Math.abs(i / 20 - dip) < 0.2 ? 0.05 : 0.4 + 0.05 * Math.sin(i)));

  it('finds the quiet dip near the target', () => {
    const t = quietestPoint({ windowSec: 0.05, levels: levels(90, 33.4) }, 18, 40, 30);
    assert.ok(t !== null && Math.abs(t - 33.4) < 0.15);
  });

  it('moves a cut without silence to the dip, keeping the overlap', () => {
    const spans = planChunks(90, [], 30, 18, 40, { windowSec: 0.05, levels: levels(90, 26.2) });
    assert.ok(Math.abs(spans[0].end - 26.2) < 0.15);
    assert.equal(spans[0].cleanCut, false);
    assert.equal(spans[0].extractEnd, Math.round((spans[0].end + CHUNK_OVERLAP_SEC) * 100) / 100);
    assert.equal(spans[spans.length - 1].end, 90);
  });

  it('still prefers a real silence', () => {
    const spans = planChunks(60, [{ start: 29, end: 30 }], 30, 18, 40, { windowSec: 0.05, levels: levels(60, 22) });
    assert.equal(spans[0].end, 29.5);
    assert.equal(spans[0].cleanCut, true);
  });

  it('reads a 16-bit WAV and measures its loudness', () => {
    const rate = 1000;
    const frames = 200;
    const buf = new Uint8Array(44 + frames * 2);
    const v = new DataView(buf.buffer);
    const put = (o: number, s: string) => [...s].forEach((c, i) => (buf[o + i] = c.charCodeAt(0)));
    put(0, 'RIFF'); v.setUint32(4, 36 + frames * 2, true); put(8, 'WAVE');
    put(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    put(36, 'data'); v.setUint32(40, frames * 2, true);
    for (let i = 0; i < frames; i++) v.setInt16(44 + i * 2, i < 100 ? 16384 : 0, true);
    const wav = readWavPcm16(buf);
    assert.ok(wav);
    assert.equal(wav!.rate, 1000);
    const env = loudnessEnvelope(wav!.samples, wav!.rate, 0.05);
    assert.equal(env.levels.length, 4);
    assert.ok(Math.abs(env.levels[0] - 0.5) < 1e-3 && env.levels[3] === 0);
    assert.equal(readWavPcm16(new Uint8Array(10)), null);
  });
});

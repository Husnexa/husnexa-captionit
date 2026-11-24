import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  wordsToPhrases,
  parsePipePhrases,
  spreadPhraseWords,
  refineAlignedWords,
  upgradeLegacyConfidence,
  transcriptCacheKey,
} from '../server/asr.ts';
import { CaptionsProject, Word } from '../types/studio.ts';

const w = (text: string, start: number, end = start + 0.3): Word => ({ text, start, end, confidence: 0.9 });

describe('wordsToPhrases', () => {
  it('splits after a pause longer than half a second', () => {
    const phrases = wordsToPhrases([w('ایک', 0), w('دو', 0.4), w('تین', 1.5)]);
    assert.deepEqual(phrases.map((p) => p.text), ['ایک دو', 'تین']);
    assert.equal(phrases[0].start, 0);
    assert.equal(phrases[0].end, 0.7);
  });

  it('splits after sentence-ending punctuation', () => {
    const phrases = wordsToPhrases([w('ٹھیک', 0), w('ہوں۔', 0.35), w('آپ', 0.7)]);
    assert.deepEqual(phrases.map((p) => p.text), ['ٹھیک ہوں۔', 'آپ']);
  });

  it('caps a phrase at six words and keeps every word', () => {
    const words = Array.from({ length: 14 }, (_, i) => w(`w${i}`, i * 0.35));
    const phrases = wordsToPhrases(words);
    assert.deepEqual(phrases.map((p) => p.words.length), [6, 6, 2]);
    assert.equal(phrases.flatMap((p) => p.words).length, 14);
  });

  it('no words gives no phrases', () => {
    assert.deepEqual(wordsToPhrases([]), []);
  });
});

describe('parsePipePhrases', () => {
  it('reads start|end|text lines and skips everything else', () => {
    const raw = '```\nHere you go:\n0.6|2.1|تسی شعر سنایا نا ۔\n2.4 | 4.2 | ایڈی وی\nnot a line\n```';
    assert.deepEqual(parsePipePhrases(raw, 10), [
      { start: 0.6, end: 2.1, text: 'تسی شعر سنایا نا۔' },
      { start: 2.4, end: 4.2, text: 'ایڈی وی' },
    ]);
  });

  it('keeps times inside the clip and phrases at least 0.3 s long', () => {
    const [a, b] = parsePipePhrases('5|5|دل\n9|20|گل', 10);
    assert.equal(a.end, 5.3);
    assert.equal(b.end, 10);
  });

  it('drops lines with no words', () => {
    assert.deepEqual(parsePipePhrases('1|2|   ', 10), []);
  });

  it('parses Quranic lines with translation and verse reference', () => {
    const raw = '0.5|4.8|بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ ۝١|شروع اللہ کے نام سے جو بڑا مہربان نہایت رحم والا ہے|الفاتحة: 1';
    const parsed = parsePipePhrases(raw, 10);
    assert.deepEqual(parsed, [
      {
        start: 0.5,
        end: 4.8,
        text: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ ۝١',
        translation: 'شروع اللہ کے نام سے جو بڑا مہربان نہایت رحم والا ہے',
        verseRef: 'الفاتحة: 1',
      },
    ]);
  });
});

describe('spreadPhraseWords', () => {
  it('spreads words evenly and marks them rough', () => {
    const words = spreadPhraseWords({ start: 1, end: 3, text: 'ایک دو تین چار' }, 10);
    assert.deepEqual(words.map((x) => x.start), [1, 1.5, 2, 2.5]);
    assert.ok(words.every((x) => x.confidence === 0.5));
  });
});

describe('refineAlignedWords', () => {
  it('starts words a little earlier and closes small gaps', () => {
    const out = refineAlignedWords([w('ایک', 1.0, 1.1), w('دو', 1.3, 1.4)], 10);
    assert.equal(out[0].start, 0.96);
    assert.equal(out[0].end, out[1].start); // the 0.2 s gap is closed
  });

  it('never makes words overlap', () => {
    const out = refineAlignedWords([w('ایک', 1.0, 1.5), w('دو', 1.2, 1.6), w('تین', 3, 3.1)], 10);
    for (let i = 1; i < out.length; i++) assert.ok(out[i].start >= out[i - 1].end - 1e-9);
  });

  it('stays inside the clip', () => {
    const out = refineAlignedWords([w('آخر', 9.95, 10)], 10);
    assert.ok(out[0].end <= 10);
  });
});

describe('upgradeLegacyConfidence', () => {
  const project = (confidences: number[]): CaptionsProject =>
    ({ words: confidences.map((c, i) => ({ ...w(`w${i}`, i), confidence: c })), captions: [] }) as unknown as CaptionsProject;

  it('maps old values to the current meaning', () => {
    const p = project([0.88, 0.65, 0.95, 0.5, 0.55, 0.9]);
    assert.equal(upgradeLegacyConfidence(p), true);
    assert.deepEqual(p.words.map((x) => x.confidence), [0.5, 0.95, 0.95, 0.5, 0.55, 0.9]);
  });

  it('changes nothing the second time, or on current values', () => {
    const p = project([0.88, 0.65]);
    upgradeLegacyConfidence(p);
    assert.equal(upgradeLegacyConfidence(p), false);
    // rescued words (0.55) must stay rough after a restart
    assert.equal(upgradeLegacyConfidence(project([0.55, 0.5, 0.95, 0.9])), false);
  });
});

describe('transcriptCacheKey', () => {
  it('differs by provider, language, timing and extra', () => {
    const base = { provider: 'gemini-free' as const, language: 'ur', timing: 'mms' as const };
    const key = transcriptCacheKey('abc', base);
    assert.equal(key, 'abc:gemini-free:ur:mms:v3');
    assert.notEqual(transcriptCacheKey('abc', { ...base, language: 'hi' }), key);
    assert.notEqual(transcriptCacheKey('abc', { ...base, timing: 'rough' }), key);
    assert.equal(transcriptCacheKey('abc', { ...base, extra: 'wx' }), 'abc:gemini-free:ur:mms:v3:wx');
  });
});

describe('parsePipePhrases: Arabic lines with a translation', () => {
  it('reads a dua line (Arabic | Urdu, no reference)', () => {
    const [p] = parsePipePhrases('0.4|3.6|اللَّهُمَّ إِنَّكَ عَفُوٌّ|اے اللہ! تو معاف کرنے والا ہے', 10);
    assert.equal(p.text, 'اللَّهُمَّ إِنَّكَ عَفُوٌّ');
    assert.equal(p.translation, 'اے اللہ! تو معاف کرنے والا ہے');
    assert.equal(p.verseRef, undefined);
  });

  it('leaves the reference out when Quran mode leaves its column empty', () => {
    const [p] = parsePipePhrases('1|4|سُبْحَانَ اللَّهِ|اللہ پاک ہے|', 10);
    assert.equal(p.translation, 'اللہ پاک ہے');
    assert.equal(p.verseRef, undefined);
    const [q] = parsePipePhrases('1|4|الْحَمْدُ لِلَّهِ|سب تعریفیں اللہ کے لیے|الفاتحة: 2', 10);
    assert.equal(q.verseRef, 'الفاتحة: 2');
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeUrduText,
  segmentWordsToCaptions,
  clampNonOverlappingCaptions,
  parseSrtOrVtt,
  generateSrtContent,
  localRomanToUrdu,
  detectSilentGapsForEmojis,
  mergeCaptionWithNext,
  repairCaptionLeadCutoffs,
  rewrapCaptions,
} from '../utils/urduSegmenter.ts';
import { Word, Caption } from '../types/studio.ts';

describe('normalizeUrduText', () => {
  it('normalizes NFC and removes stray directional marks', () => {
    const input = 'ویکھ\u200E کے\u200F تے';
    const output = normalizeUrduText(input);
    assert.equal(output, 'ویکھ کے تے');
  });

  it('keeps Urdu punctuation tightly attached to previous word', () => {
    const input = 'تسی شعر سنایا نا ۔ ایڈی وی او سونی نہیں ؟';
    const output = normalizeUrduText(input);
    assert.equal(output, 'تسی شعر سنایا نا۔ ایڈی وی او سونی نہیں؟');
  });

  it('collapses extra whitespace', () => {
    const input = '   دل    دی   گل   ';
    assert.equal(normalizeUrduText(input), 'دل دی گل');
  });
});

describe('localRomanToUrdu', () => {
  it('translates common dictionary words accurately', () => {
    assert.equal(localRomanToUrdu('vekh ke dang'), 'ویکھ کے دنگ');
    assert.equal(localRomanToUrdu('tusi kithe ho'), 'تسی کیتھے ہو');
    assert.equal(localRomanToUrdu('dil di raat'), 'دل دی رات');
  });
});

describe('segmentWordsToCaptions', () => {
  it('keeps a final word visible when the next caption starts immediately after it', () => {
    const captions = segmentWordsToCaptions([
      { text: 'first', start: 1, end: 1.55 },
      { text: 'second', start: 1.55, end: 2.2 },
    ], 5, { maxWords: 1 });
    assert.equal(captions[0].end, 1.55);
    assert.equal(captions[1].start, 1.55);
  });

  const sampleWords: Word[] = [
    { text: 'ویکھ', start: 0.6, end: 1.0 },
    { text: 'کے', start: 1.05, end: 1.3 },
    { text: 'تے', start: 1.35, end: 1.6 },
    { text: 'میں', start: 1.65, end: 1.9 },
    { text: 'دنگ', start: 1.95, end: 2.3 },
    { text: 'رہ', start: 2.35, end: 2.6 },
    { text: 'گئی۔', start: 2.65, end: 3.1 },
    // Long pause
    { text: 'ایڈی', start: 4.5, end: 4.8 },
    { text: 'وی', start: 4.85, end: 5.1 },
    { text: 'او', start: 5.15, end: 5.4 },
    { text: 'سونی', start: 5.45, end: 5.8 },
    { text: 'نہیں', start: 5.85, end: 6.2 },
  ];

  it('segments into classic lines when gap > 0.35s occurs', () => {
    const captions = segmentWordsToCaptions(sampleWords, 10.0, { mode: 'classic' });
    assert.equal(captions.length, 2);
    assert.equal(captions[0].text, 'ویکھ کے تے میں دنگ رہ گئی۔');
    assert.equal(captions[1].text, 'ایڈی وی او سونی نہیں');
    assert(captions[0].end <= captions[1].start, 'Captions should never overlap');
  });

  it('segments into punchy shorts (2-4 words per line) in punchy mode', () => {
    const captions = segmentWordsToCaptions(sampleWords, 10.0, { mode: 'punchy' });
    assert(captions.length >= 4, 'Punchy mode should create more frequent, shorter captions');
    for (const cap of captions) {
      const wordCount = cap.text.split(/\s+/).length;
      assert(wordCount <= 4, `Caption "${cap.text}" has ${wordCount} words, should be <= 4 in punchy mode`);
    }
  });
});

describe('repairCaptionLeadCutoffs', () => {
  it('repairs a saved automatic cutoff without changing the original captions or word timings', () => {
    const first = { id: 'a', text: 'first', start: 1, end: 1.5, fadeOut: false, words: [{ text: 'first', start: 1.05, end: 1.55 }] };
    const second = { id: 'b', text: 'second', start: 1.5, end: 2.3, fadeOut: false, words: [{ text: 'second', start: 1.55, end: 2.2 }] };
    const repaired = repairCaptionLeadCutoffs([first, second]);
    assert.deepEqual(repaired, [{ ...first, end: 1.55 }, { ...second, start: 1.55 }]);
    assert.equal(first.end, 1.5);
    assert.strictEqual(repairCaptionLeadCutoffs(repaired), repaired);
  });

  it('preserves manually spaced captions and overlapping word timings', () => {
    const first = { id: 'a', text: 'first', start: 1, end: 1.45, fadeOut: false, words: [{ text: 'first', start: 1.05, end: 1.55 }] };
    const second = { id: 'b', text: 'second', start: 1.5, end: 2.3, fadeOut: false, words: [{ text: 'second', start: 1.55, end: 2.2 }] };
    const spaced = [first, second];
    assert.strictEqual(repairCaptionLeadCutoffs(spaced), spaced);
    const overlappingSpeech = [{ ...first, end: 1.5, words: [{ ...first.words[0], end: 1.6 }] }, second];
    assert.strictEqual(repairCaptionLeadCutoffs(overlappingSpeech), overlappingSpeech);
  });
});

describe('parseSrtOrVtt & generateSrtContent', () => {
  const testCaptions: Caption[] = [
    {
      id: 'c1',
      start: 1.25,
      end: 3.5,
      text: 'تسی شعر سنایا نا۔',
      fadeOut: false,
    },
    {
      id: 'c2',
      start: 4.1,
      end: 6.0,
      text: 'ایڈی وی او سونی نہیں۔',
      fadeOut: false,
    },
  ];

  it('generates valid SRT and parses it back faithfully', () => {
    const srt = generateSrtContent(testCaptions);
    assert(srt.includes('00:00:01,250 --> 00:00:03,500'));
    assert(srt.includes('تسی شعر سنایا نا۔'));

    const parsed = parseSrtOrVtt(srt, 10.0);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].start, 1.25);
    assert.equal(parsed[0].end, 3.5);
    assert.equal(parsed[0].text, 'تسی شعر سنایا نا۔');
    assert.equal(parsed[1].start, 4.1);
    assert.equal(parsed[1].end, 6.0);
    assert.equal(parsed[1].text, 'ایڈی وی او سونی نہیں۔');
  });

  it('parses WebVTT format', () => {
    const vtt = `WEBVTT

00:01.000 --> 00:03.200
پہلی وار ملنگ

00:03.500 --> 00:05.800
تیرے دل دی گل
`;
    const parsed = parseSrtOrVtt(vtt, 10.0);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].text, 'پہلی وار ملنگ');
    assert.equal(parsed[1].text, 'تیرے دل دی گل');
  });
});

describe('detectSilentGapsForEmojis', () => {
  it('detects poetic pauses between captions >= 1.2s', () => {
    const captions: Caption[] = [
      { id: 'c1', start: 1.0, end: 3.0, text: 'شعر', fadeOut: false },
      { id: 'c2', start: 5.5, end: 7.0, text: 'سنایا', fadeOut: false },
    ];
    const gaps = detectSilentGapsForEmojis(captions, 10.0, '😭💔🥀');
    const midGap = gaps.find((g) => g.start >= 3.0 && g.end <= 5.5);
    assert(midGap, 'Should detect the 2.5s silent gap between captions');
    assert.equal(midGap.emojis, '😭💔🥀');
  });
});

describe('mergeCaptionWithNext', () => {
  it('joins two lines, keeps the second fade and renumbers ids', () => {
    const w = (text: string, start: number, end: number) => ({ text, start, end, confidence: 0.95 });
    const caps = [
      { id: 'x1', text: 'اک', start: 0, end: 1, fadeOut: false, words: [w('اک', 0, 1)] },
      { id: 'x2', text: 'ویکھ', start: 1, end: 2, fadeOut: true, words: [w('ویکھ', 1, 2)] },
      { id: 'x3', text: 'کے', start: 2.5, end: 3, fadeOut: false, words: [w('کے', 2.5, 3)] },
    ] as Caption[];
    const out = mergeCaptionWithNext(caps, 0, 10);
    assert.equal(out.length, 2);
    assert.equal(out[0].text, 'اک ویکھ');
    assert.equal(out[0].end, 2);
    assert.equal(out[0].fadeOut, true);
    assert.equal(out[0].words?.length, 2);
    assert.deepEqual(out.map((c) => c.id), ['c1', 'c2']);
  });
});

describe('segmentWordsToCaptions line breaks', () => {
  const timed = (texts: string[], step = 0.3): Word[] =>
    texts.map((text, i) => ({ text, start: i * step, end: i * step + 0.25, confidence: 0.95 }));

  it('keeps a trailing particle on the line before (punchy)', () => {
    // punchy: 3 words per line, so "کا" would start line 2 without the rule
    const caps = segmentWordsToCaptions(timed(['میرے', 'دوست', 'احمد', 'کا', 'گھر', 'یہاں']), 10, { mode: 'punchy' });
    assert.deepEqual(caps.map((c) => c.text), ['میرے دوست احمد کا', 'گھر یہاں']);
  });

  it('keeps a trailing particle on the line before (classic)', () => {
    const words = ['ایک', 'دو', 'تین', 'چار', 'پانچ', 'چھے', 'سات', 'ہے', 'آٹھ'];
    const caps = segmentWordsToCaptions(timed(words, 0.25), 10);
    assert.equal(caps[0].text.split(' ').pop(), 'ہے');
    assert.equal(caps[1].text.split(' ')[0], 'آٹھ');
  });

  it('a particle after a pause still starts a new line', () => {
    const words = timed(['میرے', 'دوست', 'احمد']);
    words.push({ text: 'کا', start: 2, end: 2.3, confidence: 0.95 });
    const caps = segmentWordsToCaptions(words, 10, { mode: 'punchy' });
    assert.deepEqual(caps.map((c) => c.text), ['میرے دوست احمد', 'کا']);
  });

  it('does not cut a long sung word short', () => {
    const caps = segmentWordsToCaptions([{ text: 'دل', start: 1, end: 6, confidence: 0.95 }], 10);
    assert.equal(caps.length, 1);
    assert.ok(caps[0].end >= 6, `ends at ${caps[0].end}`);
  });
});

describe('rewrapCaptions', () => {
  it('returns empty array for empty input', () => {
    assert.deepEqual(rewrapCaptions([], 'punchy'), []);
  });

  it('splits classic captions into punchy lines while preserving word emphasis, spot, verseRef, translation, and trailing fadeOut', () => {
    const words: Word[] = [
      { text: 'ویکھ', start: 0.6, end: 1.0, confidence: 0.95 },
      { text: 'کے', start: 1.05, end: 1.3, confidence: 0.95 },
      { text: 'تے', start: 1.35, end: 1.6, confidence: 0.95 },
      { text: 'میں', start: 1.65, end: 1.9, confidence: 0.95 },
      { text: 'دنگ', start: 1.95, end: 2.3, confidence: 0.95, emphasis: true },
      { text: 'رہ', start: 2.35, end: 2.6, confidence: 0.95 },
      { text: 'گئی۔', start: 2.65, end: 3.1, confidence: 0.95 },
    ];
    const classic: Caption[] = [
      {
        id: 'c1',
        start: 0.55,
        end: 3.2,
        text: 'ویکھ کے تے میں دنگ رہ گئی۔',
        fadeOut: true,
        words,
        translation: 'Look, I was stunned.',
        verseRef: '1:1',
        posX: 0.35,
        posY: 0.72,
      },
    ];

    const punchy = rewrapCaptions(classic, 'punchy');
    assert.ok(punchy.length >= 2);
    for (let i = 0; i < punchy.length - 1; i++) {
      assert.ok(punchy[i].end <= punchy[i + 1].start, 'rewrapped captions must not overlap');
      assert.equal(punchy[i].fadeOut, false, 'only the last split piece should fade out');
    }
    assert.equal(punchy[punchy.length - 1].fadeOut, true);
    assert.ok(punchy.every((c) => c.posX === 0.35 && c.posY === 0.72));
    assert.ok(punchy.every((c) => c.verseRef === '1:1'));
    assert.ok(punchy.every((c) => c.translation === 'Look, I was stunned.'));

    const allPunchyWords = punchy.flatMap((c) => c.words ?? []);
    assert.equal(allPunchyWords.find((w) => w.text === 'دنگ')?.emphasis, true);

    // Round-trip back to classic deduplicates the repeated split translation
    const back = rewrapCaptions(punchy, 'classic');
    assert.equal(back.length, 1);
    assert.equal(back[0].text, 'ویکھ کے تے میں دنگ رہ گئی۔');
    assert.equal(back[0].translation, 'Look, I was stunned.');
    assert.equal(back[0].fadeOut, true);
    assert.equal(back[0].words?.find((w) => w.text === 'دنگ')?.emphasis, true);
  });

  it('merges adjacent punchy captions into classic and joins distinct translations', () => {
    const punchy: Caption[] = [
      {
        id: 'c1',
        start: 0.5,
        end: 1.4,
        text: 'ویکھ کے تے',
        fadeOut: false,
        translation: 'Having looked',
        posX: 0.4,
        posY: 0.8,
        words: [
          { text: 'ویکھ', start: 0.55, end: 0.85, confidence: 0.95 },
          { text: 'کے', start: 0.9, end: 1.1, confidence: 0.95 },
          { text: 'تے', start: 1.15, end: 1.35, confidence: 0.95 },
        ],
      },
      {
        id: 'c2',
        start: 1.4,
        end: 2.3,
        text: 'میں دنگ رہ',
        fadeOut: true,
        translation: 'I stood stunned',
        words: [
          { text: 'میں', start: 1.42, end: 1.65, confidence: 0.95 },
          { text: 'دنگ', start: 1.7, end: 1.95, confidence: 0.95, emphasis: true },
          { text: 'رہ', start: 2.0, end: 2.2, confidence: 0.95 },
        ],
      },
    ];

    const classic = rewrapCaptions(punchy, 'classic');
    assert.equal(classic.length, 1);
    assert.equal(classic[0].text, 'ویکھ کے تے میں دنگ رہ');
    assert.equal(classic[0].translation, 'Having looked I stood stunned');
    assert.equal(classic[0].fadeOut, true);
    assert.equal(classic[0].posX, 0.4);
    assert.equal(classic[0].posY, 0.8);
    assert.equal(classic[0].words?.find((w) => w.text === 'دنگ')?.emphasis, true);
  });

  it('spreads words evenly when words are missing or word counts do not match, and supports >42s clips', () => {
    const captions: Caption[] = [
      {
        id: 'c1',
        start: 50.0,
        end: 53.0,
        text: 'ایک دو تین چار پانچ چھے',
        fadeOut: false,
        // Deliberately mismatched words length
        words: [{ text: 'ایک', start: 50, end: 51 }],
        translation: 'One through six',
      },
    ];

    const punchy = rewrapCaptions(captions, 'punchy');
    assert.equal(punchy.length, 2);
    assert.equal(punchy[0].text, 'ایک دو تین');
    assert.equal(punchy[1].text, 'چار پانچ چھے');
    assert.ok(punchy[0].start >= 49.95 && punchy[1].end <= 53.1);
    assert.ok(punchy[0].end <= punchy[1].start);
    assert.equal(punchy[0].translation, 'One through six');
    assert.equal(punchy[1].translation, 'One through six');
  });
});

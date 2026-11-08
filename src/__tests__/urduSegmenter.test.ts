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
  generateHyperframesHtml,
  mergeCaptionWithNext,
} from '../utils/urduSegmenter.ts';
import { createInitialSampleJobs } from '../utils/samplePresets.ts';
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

describe('generateHyperframesHtml karaoke', () => {
  const makeProject = (wordHighlight: boolean) => {
    const base = createInitialSampleJobs()[0].project;
    const words = [
      { text: 'اک', start: 1, end: 1.4, confidence: 0.95 },
      { text: 'ویکھ', start: 1.4, end: 2, confidence: 0.95 },
      { text: 'کے', start: 2, end: 2.5, confidence: 0.95 },
    ];
    const caption = { id: 'cap-test', index: 0, text: 'اک ویکھ کے', start: 1, end: 2.5, fadeOut: false, words };
    return {
      ...base,
      words,
      captions: [caption],
      style: { ...base.style, overlay: { ...(base.style.overlay || {}), wordHighlight, accentColor: '#FACC15' } },
    } as typeof base;
  };

  it('adds one highlight copy per word when word highlight is on', () => {
    const html = generateHyperframesHtml(makeProject(true), 'composite');
    assert.equal((html.match(/class="clip cap cap-hl"/g) || []).length, 3);
    assert.match(html, /data-start="1.4"/);
    assert.match(html, /<span class="hl">ویکھ<\/span>/);
  });

  it('adds none when word highlight is off', () => {
    const html = generateHyperframesHtml(makeProject(false), 'composite');
    assert.equal((html.match(/class="clip cap cap-hl"/g) || []).length, 0);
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

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeForScoring,
  scoringTokens,
  wordErrorRate,
  timedTokens,
  timingError,
  scoreTranscript,
} from '../utils/accuracyScore.ts';
import { Word } from '../types/studio.ts';

const TEN = 'میں نے کل بازار سے دو کلو آم خریدے تھے'.split(' ');

function words(text: string, startAt = 0, step = 0.5): Word[] {
  return text.split(' ').map((t, i) => ({ text: t, start: startAt + i * step, end: startAt + i * step + 0.4 }));
}

describe('normalizeForScoring', () => {
  it('drops punctuation, including Urdu marks', () => {
    assert.equal(normalizeForScoring('کیا حال ہے؟ ٹھیک ہوں۔ ہاں، چلو!'), 'کیا حال ہے ٹھیک ہوں ہاں چلو');
  });

  it('drops diacritics and tatweel', () => {
    assert.equal(normalizeForScoring('مُحَبَّت'), normalizeForScoring('محبت'));
    assert.equal(normalizeForScoring('بـــس'), 'بس');
  });

  it('unifies Arabic and Urdu letter forms', () => {
    assert.equal(normalizeForScoring('كيا'), normalizeForScoring('کیا'));
    assert.equal(normalizeForScoring('الله'), normalizeForScoring('اللہ'));
  });

  it('a token made only of punctuation disappears', () => {
    assert.deepEqual(scoringTokens('دل ۔ دی'), ['دل', 'دی']);
    assert.deepEqual(scoringTokens('  ؟ '), []);
  });
});

describe('wordErrorRate', () => {
  it('identical text gives 0', () => {
    const r = wordErrorRate(TEN, TEN);
    assert.equal(r.wer, 0);
    assert.equal(r.hits, 10);
    assert.equal(r.pairs.length, 10);
  });

  it('one wrong word in ten gives 0.1', () => {
    const hyp = [...TEN];
    hyp[3] = 'بزار';
    const r = wordErrorRate(TEN, hyp);
    assert.equal(r.wer, 0.1);
    assert.equal(r.substitutions, 1);
    assert.deepEqual(r.pairs[3], { ref: 3, hyp: 3, same: false });
  });

  it('counts a missing and an extra word', () => {
    const missing = TEN.filter((_, i) => i !== 5);
    const r1 = wordErrorRate(TEN, missing);
    assert.equal(r1.deletions, 1);
    assert.equal(r1.wer, 0.1);
    const extra = [...TEN.slice(0, 4), 'جی', ...TEN.slice(4)];
    const r2 = wordErrorRate(TEN, extra);
    assert.equal(r2.insertions, 1);
    assert.equal(r2.hits, 10);
  });

  it('empty reference', () => {
    assert.equal(wordErrorRate([], []).wer, 0);
    assert.equal(wordErrorRate([], ['دل']).wer, 1);
  });

  it('ignores punctuation and diacritic differences', () => {
    const score = scoreTranscript(words('کیا حال ہے؟'), words('کیا حال ہے'));
    assert.equal(score.wer, 0);
  });
});

describe('timingError', () => {
  it('measures start-time differences of matching words', () => {
    const ref = timedTokens(words(TEN.join(' ')));
    const hyp = timedTokens(words(TEN.join(' '), 0.2));
    const { pairs } = wordErrorRate(ref.map((t) => t.token), hyp.map((t) => t.token));
    const t = timingError(ref, hyp, pairs);
    assert.equal(t.matched, 10);
    assert.equal(t.meanSec, 0.2);
    assert.equal(t.p90Sec, 0.2);
  });

  it('leaves substituted words out and reports the 90th percentile', () => {
    const ref = words(TEN.join(' '));
    const hyp = ref.map((w, i) => ({ ...w, start: w.start + (i === 9 ? 2 : 0.1), end: w.end + (i === 9 ? 2 : 0.1) }));
    hyp[0] = { ...hyp[0], text: 'ہم', start: 50 };
    const score = scoreTranscript(ref, hyp);
    assert.equal(score.timing.matched, 9);
    // 9 values: the 90th percentile is the 9th (largest) one
    assert.equal(score.timing.p90Sec, 2);
    // with 10 matched words, one outlier stays above the 90th percentile
    const ten = scoreTranscript(ref, ref.map((w, i) => ({ ...w, start: w.start + (i === 9 ? 2 : 0.1), end: w.end + (i === 9 ? 2 : 0.1) })));
    assert.equal(ten.timing.p90Sec, 0.1);
    assert.equal(score.timing.meanSec, Math.round(((8 * 0.1 + 2) / 9) * 1000) / 1000);
  });

  it('nothing matched gives null', () => {
    const t = timingError([], [], []);
    assert.equal(t.matched, 0);
    assert.equal(t.meanSec, null);
    assert.equal(t.offsetP90Sec, null);
    assert.equal(t.coverage, null);
  });
});

describe('scoreTranscript mistakes', () => {
  it('lists wrong, missing and extra words', () => {
    const kinds = (hyp: string) =>
      scoreTranscript(words('ایک دو تین'), words(hyp)).mistakes.map((m) => [m.kind, m.reference ?? '', m.heard ?? '']);
    assert.deepEqual(kinds('ایک دس تین'), [['wrong', 'دو', 'دس']]);
    assert.deepEqual(kinds('ایک تین'), [['missing', 'دو', '']]);
    assert.deepEqual(kinds('ایک دو تین چار'), [['extra', '', 'چار']]);
  });

  it('no mistakes for the same text', () => {
    assert.deepEqual(scoreTranscript(words('ایک دو'), words('ایک دو')).mistakes, []);
  });
});

describe('scoreTranscript', () => {
  it('reports the share of rough-timing words', () => {
    const hyp = words('ایک دو تین چار').map((w, i) => ({ ...w, confidence: i < 1 ? 0.5 : 0.95 }));
    const score = scoreTranscript(words('ایک دو تین چار'), hyp);
    assert.equal(score.roughShare, 0.25);
    assert.equal(score.hypothesisWords, 4);
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolvePhraseTiming, refineAlignedWords, type MmsPhraseResult } from '../server/asr.ts';
import type { Caption } from '../types/studio.ts';
import { scoreTranscript } from '../utils/accuracyScore.ts';
import { segmentWordsToCaptions } from '../utils/urduSegmenter.ts';
import { activeWordIndex, needsTimingReview, updateCaptionText } from '../utils/wordTiming.ts';

const first = { text: 'one', start: 1, end: 1.1 };
const second = { text: 'two', start: 1.5, end: 1.65 };
const line: Caption = { id: 'c1', text: 'one two', start: 0.95, end: 1.75, fadeOut: false, words: [first, second] };

describe('caption-to-voice timing', () => {
  it('preserves the pause through validation, segmentation and highlighting', () => {
    const words = refineAlignedWords([first, second], 2);
    assert.deepEqual(words, [first, second]);
    assert.deepEqual(segmentWordsToCaptions(words, 2).map((c) => c.text), ['one', 'two']);
    assert.deepEqual([0.99, 1, 1.1, 1.3, 1.5, 1.65].map((t) => activeWordIndex(line, 2, t)), [-1, 0, -1, -1, 1, -1]);
    const adjacent = { ...line, words: [first, { ...second, start: first.end }] };
    assert.equal(activeWordIndex(adjacent, 2, first.end), 1);
    assert.equal(activeWordIndex({ ...line, words: undefined }, 2, 1), -1);
  });

  it('keeps neighbouring timestamps when a word is inserted or deleted', () => {
    const edited = updateCaptionText(line, 'one and two');
    const [a, added, b] = edited.words!;
    assert.deepEqual(a, first);
    assert.deepEqual(b, second);
    assert.deepEqual(added, { text: 'and', start: 1.1, end: 1.5, timingSource: 'estimated', confidence: 0.5 });
    assert.deepEqual(updateCaptionText(edited, 'one two').words, line.words);
    assert.equal(needsTimingReview(added), true);
    assert.equal(needsTimingReview({ ...added, timingReviewed: true }), false);
    const adjacent = { ...line, words: [first, { ...second, start: first.end }] };
    assert.equal(updateCaptionText(adjacent, 'one and two').words![1].timingSource, 'unresolved');
  });

  it('keeps MMS anchors and runs Whisper once for rejected or unalignable words', async () => {
    const phrases = [{ ...line, start: 1, end: 1.65 }, { text: 'three', start: 2, end: 2.2 }];
    const mms: MmsPhraseResult[] = [
      { ok: true, score: 0.7, words: [{ ...first, measured: true }, { ...second, measured: false }] },
      { ok: false, score: 0, words: [] },
    ];
    let calls = 0;
    const output = await resolvePhraseTiming(phrases, mms, async () => {
      calls++;
      return [{ text: 'one', s: 0.98, e: 1.12 }, { text: 'two', s: 1.53, e: 1.63 }, { text: 'three', s: 2.02, e: 2.19 }];
    }, 3, 0);
    assert.equal(calls, 1);
    assert.deepEqual(output.map((w) => [w.text, w.start, w.end, w.timingSource, w.phraseIndex]), [
      ['one', 1, 1.1, 'mms', 0], ['two', 1.53, 1.63, 'whisper', 0], ['three', 2.02, 2.19, 'whisper', 1],
    ]);
    mms[0].words[1].measured = true;
    await resolvePhraseTiming(phrases.slice(0, 1), mms, async () => { assert.fail('MMS covered both words'); }, 3, 0);
  });

  it('labels repeats and timing without a local model as estimates', async () => {
    const phrases = [{ text: 'go go', start: 1, end: 1.5 }];
    const repeat = await resolvePhraseTiming(phrases, null, async () => [
      { text: 'go', s: 1, e: 1.2 }, { text: 'go', s: 1.3, e: 1.5 },
    ], 3, 0);
    const offline = await resolvePhraseTiming(phrases, null, async () => null, 3, 0);
    for (const words of [repeat, offline]) {
      assert.deepEqual(words.map((w) => w.timingSource), ['estimated', 'estimated']);
    }
  });

  it('does not move an accepted MMS word when fallback crosses its boundary', () => {
    const measured = { ...second, timingSource: 'mms' as const };
    const words = refineAlignedWords([
      { ...first, end: 1.6, timingSource: 'whisper' },
      measured,
    ], 3);
    assert.equal(words[0].end, measured.start);
    assert.equal(words[0].timingSource, 'estimated');
    assert.deepEqual(words[1], measured);
  });

  it('reports onset bias, end error and coverage independently of text accuracy', () => {
    const score = scoreTranscript([first, second], [
      { ...first, start: 0.95, end: 1.12, timingSource: 'mms' },
      { ...second, end: second.start, timingSource: 'unresolved' },
    ], 3);
    assert.equal(score.wer, 0);
    assert.equal(score.timing.coverage, 0.5);
    assert.equal(score.timing.biasSec, -0.05);
    assert.equal(score.timing.offsetP90Sec, 0.02);
    assert.equal(score.timing.thirds[1].matched, 1);
    assert.deepEqual(score.timingSources, { mms: 1, unresolved: 1 });
  });
});

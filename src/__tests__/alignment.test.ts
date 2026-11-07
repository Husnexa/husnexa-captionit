import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { alignPhrasesToWhisper, GeminiPhrase, WhisperWord } from '../../alignment.ts';

describe('alignPhrasesToWhisper', () => {
  it('returns empty result when phrases or whisper words are empty', () => {
    const res1 = alignPhrasesToWhisper([], [{ s: 1.0, e: 1.5 }]);
    assert.equal(res1.words.length, 0);

    const res2 = alignPhrasesToWhisper([{ start: 1.0, end: 2.0, tokens: ['شعر'] }], []);
    assert.equal(res2.words.length, 1);
    assert.equal(res2.matched[0], false);
  });

  it('aligns phrase tokens to matching Whisper word timestamps', () => {
    const phrases: GeminiPhrase[] = [
      {
        start: 1.0,
        end: 2.5,
        tokens: ['ویکھ', 'کے', 'تے'],
      },
    ];

    const whisper: WhisperWord[] = [
      { s: 1.15, e: 1.55 },
      { s: 1.6, e: 1.95 },
      { s: 2.0, e: 2.45 },
    ];

    const result = alignPhrasesToWhisper(phrases, whisper);
    assert.equal(result.matched[0], true);
    assert.equal(result.words[0].length, 3);
    assert.equal(result.words[0][0].text, 'ویکھ');
    assert.equal(result.words[0][0].start, 1.15);
    assert.equal(result.words[0][2].end, 2.45);
  });
});

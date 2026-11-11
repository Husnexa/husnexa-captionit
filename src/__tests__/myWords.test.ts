import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeMyWords, myWordsTag, MAX_MY_WORDS } from '../utils/myWords.ts';

describe('sanitizeMyWords', () => {
  it('trims, drops duplicates, empties and non-strings', () => {
    assert.deepEqual(sanitizeMyWords(['  ملنگ ', 'ملنگ', '', 7, null, 'تسی\n']), ['ملنگ', 'تسی']);
  });

  it('drops words that are too long and caps the list', () => {
    assert.deepEqual(sanitizeMyWords(['x'.repeat(41), 'ok']), ['ok']);
    const many = Array.from({ length: 80 }, (_, i) => `w${i}`);
    assert.equal(sanitizeMyWords(many).length, MAX_MY_WORDS);
  });

  it('anything that is not a list gives an empty list', () => {
    assert.deepEqual(sanitizeMyWords('ملنگ'), []);
    assert.deepEqual(sanitizeMyWords(undefined), []);
  });
});

describe('myWordsTag', () => {
  it('is empty for no words and ignores order', () => {
    assert.equal(myWordsTag([]), '');
    assert.equal(myWordsTag(['a', 'b']), myWordsTag(['b', 'a']));
    assert.notEqual(myWordsTag(['a']), myWordsTag(['b']));
  });
});

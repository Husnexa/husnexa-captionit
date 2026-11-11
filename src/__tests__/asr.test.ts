import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { wordsToPhrases } from '../server/asr.ts';
import { Word } from '../types/studio.ts';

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

import { Word } from '../types/studio.ts';

/**
 * Pure helpers for the speech-recognition pipeline in server.ts, kept here so they can be tested.
 */

export interface WordPhrase {
  start: number;
  end: number;
  text: string;
  words: Word[];
}

/**
 * Groups recognised words into short phrases for the aligner: a new phrase starts after a pause
 * longer than `gapSec`, after sentence-ending punctuation, or when a phrase has `maxWords` words.
 */
export function wordsToPhrases(words: Word[], maxWords = 6, gapSec = 0.5): WordPhrase[] {
  const phrases: WordPhrase[] = [];
  let current: Word[] = [];
  const flush = () => {
    if (current.length === 0) return;
    phrases.push({
      start: current[0].start,
      end: current[current.length - 1].end,
      text: current.map((w) => w.text).join(' '),
      words: current,
    });
    current = [];
  };
  for (const word of words) {
    if (!word.text.trim()) continue;
    const prev = current[current.length - 1];
    if (prev && (word.start - prev.end > gapSec || /[۔؟!.?]$/.test(prev.text) || current.length >= maxWords)) flush();
    current.push(word);
  }
  flush();
  return phrases;
}

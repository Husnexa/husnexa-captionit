import type { Caption, Word } from '../types/studio';
import { scoringTokens, wordErrorRate } from './accuracyScore';

export function activeWordIndex(caption: Caption, tokenCount: number, time: number): number {
  if (caption.words?.length !== tokenCount) return -1;
  return caption.words.findIndex((w) => time >= w.start && time < w.end);
}

export function needsTimingReview(word: Word): boolean {
  return !word.timingReviewed &&
    (word.timingSource === 'unresolved' || (word.confidence ?? 1) < 0.7);
}

/** Preserve ordered token matches and estimate only the changed runs between them. */
export function updateCaptionText(caption: Caption, text: string): Caption {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  const old = caption.words ?? [];
  const key = (value: string) => scoringTokens(value).join(' ') || value;
  const matches = wordErrorRate(old.map((w) => key(w.text)), tokens.map(key)).pairs.filter((p) => p.same);
  const words: Word[] = [];
  let previous = { ref: -1, hyp: -1 };
  for (const match of [...matches, { ref: old.length, hyp: tokens.length }]) {
    const added = tokens.slice(previous.hyp + 1, match.hyp);
    const replaced = old.slice(previous.ref + 1, match.ref);
    if (added.length === replaced.length) {
      words.push(...added.map((value, i) => ({ ...replaced[i], text: value })));
    } else {
      const left = previous.ref < 0 ? caption.start : old[previous.ref].end;
      const right = match.ref === old.length ? caption.end : old[match.ref].start;
      const step = Math.max(0, right - left) / added.length;
      words.push(...added.map((value, i) => ({
        text: value,
        start: left + i * step,
        end: i === added.length - 1 ? Math.max(left, right) : left + (i + 1) * step,
        confidence: step > 0 ? 0.5 : 0,
        timingSource: step > 0 ? 'estimated' as const : 'unresolved' as const,
      })));
    }
    if (match.ref < old.length) words.push({ ...old[match.ref], text: tokens[match.hyp] });
    previous = match;
  }
  return { ...caption, text, words };
}

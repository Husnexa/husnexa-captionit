import { Word } from '../types/studio.ts';
import { normalizeUrduText } from './urduSegmenter.ts';

/**
 * Scores a transcript against a hand-corrected reference: word error rate (which words are wrong)
 * and timing error (how far off the boundaries of correct words are). Pure, so it runs in tests
 * and in scripts/eval-accuracy.ts.
 */

// Short vowel marks, shadda, sukun, superscript alef: often missing or inconsistent, not real errors.
const DIACRITICS = /[ً-ْٰ]/g;
// Tatweel and invisible joiners/marks.
const INVISIBLE = /[ـ​-‏‪-‮⁦-⁩﻿]/g;
// Every punctuation mark and symbol (۔ ، ؟ ! . , ? quotes, emoji…).
const PUNCTUATION = /[\p{P}\p{S}]/gu;

/** Brings two spellings of the same Urdu text to one form so only real word differences count. */
export function normalizeForScoring(text: string): string {
  return normalizeUrduText(text)
    .replace(DIACRITICS, '')
    .replace(INVISIBLE, '')
    .replace(/ي/g, 'ی') // Arabic yeh → Farsi/Urdu yeh
    .replace(/ى/g, 'ی') // alef maksura → Urdu yeh
    .replace(/ك/g, 'ک') // Arabic kaf → keheh
    .replace(/[هة]/g, 'ہ') // heh, teh marbuta → heh goal
    .replace(PUNCTUATION, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Scoring tokens of a piece of text. */
export function scoringTokens(text: string): string[] {
  const normalized = normalizeForScoring(text);
  return normalized ? normalized.split(' ') : [];
}

export interface AlignedPair {
  /** Index in the reference token list. */
  ref: number;
  /** Index in the hypothesis token list. */
  hyp: number;
  /** True when the two tokens are the same word (a hit); false for a substitution. */
  same: boolean;
}

export interface WerResult {
  /** (substitutions + deletions + insertions) / reference length. */
  wer: number;
  referenceLength: number;
  hits: number;
  substitutions: number;
  deletions: number;
  insertions: number;
  /** Reference/hypothesis tokens the alignment put side by side, in order. */
  pairs: AlignedPair[];
}

/** Word error rate by word-level Levenshtein alignment. */
export function wordErrorRate(reference: string[], hypothesis: string[]): WerResult {
  const n = reference.length;
  const m = hypothesis.length;
  // dist[i][j] = edits to turn reference[0..i) into hypothesis[0..j)
  const dist: number[][] = Array.from({ length: n + 1 }, (_, i) => {
    const row = new Array<number>(m + 1).fill(0);
    row[0] = i;
    return row;
  });
  for (let j = 0; j <= m; j++) dist[0][j] = j;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const cost = reference[i - 1] === hypothesis[j - 1] ? 0 : 1;
      dist[i][j] = Math.min(dist[i - 1][j - 1] + cost, dist[i - 1][j] + 1, dist[i][j - 1] + 1);
    }
  }

  const pairs: AlignedPair[] = [];
  let hits = 0;
  let substitutions = 0;
  let deletions = 0;
  let insertions = 0;
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0) {
      const same = reference[i - 1] === hypothesis[j - 1];
      if (dist[i][j] === dist[i - 1][j - 1] + (same ? 0 : 1)) {
        pairs.push({ ref: i - 1, hyp: j - 1, same });
        if (same) hits++;
        else substitutions++;
        i--;
        j--;
        continue;
      }
    }
    if (i > 0 && dist[i][j] === dist[i - 1][j] + 1) {
      deletions++;
      i--;
    } else {
      insertions++;
      j--;
    }
  }
  pairs.reverse();

  const errors = substitutions + deletions + insertions;
  return {
    wer: n === 0 ? (m === 0 ? 0 : 1) : errors / n,
    referenceLength: n,
    hits,
    substitutions,
    deletions,
    insertions,
    pairs,
  };
}

export interface TimedToken {
  token: string;
  start: number;
  end: number;
  /** Index of the Word this token came from. */
  word: number;
}

/** Splits timed words into scoring tokens that inherit the word's boundaries. */
export function timedTokens(words: Word[]): TimedToken[] {
  const out: TimedToken[] = [];
  words.forEach((w, word) => {
    for (const token of scoringTokens(w.text)) out.push({ token, start: w.start, end: w.end, word });
  });
  return out;
}

export interface TimingResult {
  /** Correct words whose times were compared. */
  matched: number;
  /** Mean absolute start-time difference in seconds (null when nothing matched). */
  meanSec: number | null;
  /** 90th percentile absolute start-time difference in seconds (null when nothing matched). */
  p90Sec: number | null;
  medianSec: number | null;
  biasSec: number | null;
  offsetMedianSec: number | null;
  offsetP90Sec: number | null;
  coverage: number | null;
  thirds: { matched: number; biasSec: number | null; p90Sec: number | null }[];
}

export function timingError(ref: TimedToken[], hyp: TimedToken[], pairs: AlignedPair[], duration?: number): TimingResult {
  const mean = (values: number[]) => values.length ? round3(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
  const abs = (values: number[]) => values.map(Math.abs).sort((a, b) => a - b);
  const median = (sorted: number[]) => sorted.length
    ? round3((sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2)
    : null;
  const p90 = (sorted: number[]) => sorted.length ? round3(sorted[Math.ceil(sorted.length * 0.9) - 1]) : null;
  const extent = duration ?? ref.reduce((end, token) => Math.max(end, token.end), 0);
  const signed: number[] = [];
  const offsets: number[] = [];
  const thirds: number[][] = [[], [], []];
  for (const p of pairs) {
    const r = ref[p.ref], h = hyp[p.hyp];
    if (!p.same || !r || !h || !Number.isFinite(h.start) || !Number.isFinite(h.end) || h.end <= h.start) continue;
    const error = h.start - r.start;
    signed.push(error);
    offsets.push(h.end - r.end);
    const third = extent > 0 ? Math.max(0, Math.min(2, Math.floor(3 * r.start / extent))) : 0;
    thirds[third].push(error);
  }
  const onsets = abs(signed);
  const ends = abs(offsets);
  return {
    matched: signed.length, meanSec: mean(onsets), p90Sec: p90(onsets), medianSec: median(onsets),
    biasSec: mean(signed), offsetMedianSec: median(ends), offsetP90Sec: p90(ends),
    coverage: ref.length ? round3(signed.length / ref.length) : null,
    thirds: thirds.map((values) => ({ matched: values.length, biasSec: mean(values), p90Sec: p90(abs(values)) })),
  };
}

export interface TranscriptScore extends Omit<WerResult, 'pairs'> {
  timing: TimingResult;
  hypothesisWords: number;
  /** Share of hypothesis words whose timing confidence is below 0.7 ("rough timing"). */
  roughShare: number;
  timingSources: Partial<Record<NonNullable<Word['timingSource']> | 'unknown', number>>;
  /** Every wrong, missing and extra word, in order, with the time it was heard. */
  mistakes: { kind: 'wrong' | 'missing' | 'extra'; at: number; reference?: string; heard?: string }[];
}

function listMistakes(ref: TimedToken[], hyp: TimedToken[], pairs: AlignedPair[]): TranscriptScore['mistakes'] {
  const out: TranscriptScore['mistakes'] = [];
  let r = 0;
  let h = 0;
  for (const p of [...pairs, { ref: ref.length, hyp: hyp.length, same: true }]) {
    for (; r < p.ref; r++) out.push({ kind: 'missing', at: ref[r].start, reference: ref[r].token });
    for (; h < p.hyp; h++) out.push({ kind: 'extra', at: hyp[h].start, heard: hyp[h].token });
    if (p.ref < ref.length && !p.same) out.push({ kind: 'wrong', at: hyp[p.hyp].start, reference: ref[p.ref].token, heard: hyp[p.hyp].token });
    r = p.ref + 1;
    h = p.hyp + 1;
  }
  return out;
}

/** Everything the eval script reports for one clip. */
export function scoreTranscript(reference: Word[], hypothesis: Word[], duration?: number): TranscriptScore {
  const ref = timedTokens(reference);
  const hyp = timedTokens(hypothesis);
  const { pairs, ...wer } = wordErrorRate(ref.map((t) => t.token), hyp.map((t) => t.token));
  const rough = hypothesis.filter((w) => typeof w.confidence === 'number' && w.confidence < 0.7).length;
  const timingSources: TranscriptScore['timingSources'] = {};
  for (const word of hypothesis) {
    const source = word.timingSource ?? 'unknown';
    timingSources[source] = (timingSources[source] ?? 0) + 1;
  }
  return {
    ...wer,
    wer: round3(wer.wer),
    timing: timingError(ref, hyp, pairs, duration),
    hypothesisWords: hypothesis.length,
    roughShare: hypothesis.length ? round3(rough / hypothesis.length) : 0,
    timingSources,
    mistakes: listMistakes(ref, hyp, pairs),
  };
}

function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}

import { AsrProviderId, CaptionsProject, Word } from '../types/studio.ts';
import { normalizeUrduText } from '../utils/urduSegmenter.ts';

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

export function clampTime(t: number, durationSec: number): number {
  return Math.min(durationSec, Math.max(0, t));
}

export interface RawPhrase {
  start: number;
  end: number;
  text: string;
  translation?: string;
  translationEn?: string;
  verseRef?: string;
  /** Text to show in the caption when it differs from `text` (Quran: the Tanzil words with ayah signs). */
  display?: string;
}

/** Parses "start|end|urdu text" lines (or "start|end|arabic verse|urdu translation|ref") into phrases. */
export function parsePipePhrases(rawText: string, durationSec: number): RawPhrase[] {
  const out: RawPhrase[] = [];
  const lines = rawText
    .replace(/^```[a-z]*\s*/i, '')
    .replace(/\s*```$/i, '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => /^\d+(\.\d+)?\s*\|\s*\d+(\.\d+)?\s*\|/.test(l));
  for (const line of lines) {
    const parts = line.split('|');
    const startStr = parts[0];
    const endStr = parts[1];
    const start = Math.max(0, parseFloat(startStr) || 0);
    const end = Math.min(durationSec, Math.max(start + 0.3, parseFloat(endStr) || start + 1.5));
    if (parts.length >= 4) {
      const text = normalizeUrduText(parts[2]);
      if (text.split(/\s+/).filter(Boolean).length > 0) {
        const item: RawPhrase = { start, end, text };
        if (parts[3]?.trim()) item.translation = normalizeUrduText(parts[3]);
        if (parts[4]?.trim()) item.verseRef = parts[4].trim();
        out.push(item);
      }
    } else {
      const text = normalizeUrduText(parts.slice(2).join('|'));
      if (text.split(/\s+/).filter(Boolean).length > 0) out.push({ start, end, text });
    }
  }
  return out;
}

/** Spreads a phrase's words evenly across its time range (used when Whisper timing is not available). */
export function spreadPhraseWords(phrase: RawPhrase, durationSec: number): Word[] {
  const tokens = normalizeUrduText(phrase.text).split(/\s+/).filter(Boolean);
  const segEnd = Math.min(durationSec, phrase.end);
  const step = (segEnd - phrase.start) / Math.max(1, tokens.length);
  return tokens.map((tok, idx) => {
    const wStart = phrase.start + idx * step;
    return {
      text: tok,
      start: Number(wStart.toFixed(2)),
      end: Number((wStart + Math.max(0.15, step * 0.92)).toFixed(2)),
      confidence: 0.5, // rough: spread evenly across Gemini's guess, not measured
    };
  });
}

/** Tidies aligner output: letter-level peaks are short, so stretch words to the next one and remove overlaps. */
export function refineAlignedWords(words: Word[], durationSec: number): Word[] {
  const out = words.map((w) => ({ ...w }));
  for (let i = 0; i < out.length; i++) {
    const next = out[i + 1];
    let start = Math.max(0, out[i].start - 0.04); // a letter's peak sits slightly after the word begins
    if (i > 0) start = Math.max(start, out[i - 1].end);
    let end = Math.max(out[i].end + 0.06, start + 0.12);
    if (next) {
      const gap = next.start - end;
      end = gap <= 0.35 ? next.start : Math.min(end + 0.12, next.start);
    }
    out[i].start = Number(clampTime(start, durationSec).toFixed(2));
    out[i].end = Number(clampTime(Math.max(end, start + 0.1), durationSec).toFixed(2));
  }
  return out;
}

/**
 * Projects saved before word confidence meant "how sure the timing is" used 0.88 for Gemini's rough
 * guesses and 0.6-0.99 for aligner-measured words. Map them to the current values (0.5 rough,
 * 0.95 measured) so the "rough timing" flags are right. New code never writes 0.88 or 0.6-0.7,
 * so running this again changes nothing. Returns true when anything changed.
 */
export function upgradeLegacyConfidence(project: CaptionsProject): boolean {
  let changed = false;
  const fix = (words?: Word[]) => {
    for (const w of words || []) {
      const c = w.confidence;
      if (c === 0.88) {
        w.confidence = 0.5;
        changed = true;
      } else if (typeof c === 'number' && c >= 0.6 && c < 0.7) {
        w.confidence = 0.95;
        changed = true;
      }
    }
  };
  fix(project.words);
  for (const caption of project.captions || []) fix(caption.words);
  return changed;
}

/**
 * Key for a transcript in transcriptHashCache: the same clip transcribed by another engine, in
 * another language, or with another timing source is a different result. The bare file hash is
 * only used at startup to fill in duplicate uploads that have no captions.
 */
export function transcriptCacheKey(
  hash: string,
  parts: { provider: AsrProviderId; language: string; timing: 'mms' | 'whisper' | 'rough'; extra?: string }
): string {
  return `${hash}:${parts.provider}:${parts.language}:${parts.timing}:v3${parts.extra ? `:${parts.extra}` : ''}`;
}

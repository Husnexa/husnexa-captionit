import { AsrProviderId, CaptionsProject, Word } from '../types/studio.ts';
import { normalizeUrduText } from '../utils/urduSegmenter.ts';
import { alignPhrasesToWhisper, type WhisperWord } from '../../alignment.ts';

export interface MmsPhraseResult {
  ok: boolean;
  anchored?: boolean;
  score: number;
  tokenCoverage?: number;
  words: { text: string; start: number; end: number; measured?: boolean; onsetSpread?: number; offsetSpread?: number }[];
}

export function measuredWord(w: Word): boolean {
  return w.timingSource === 'mms' || w.timingSource === 'whisper';
}

export function mmsWord(w: MmsPhraseResult['words'][number]): Word {
  return {
    text: w.text, start: w.start, end: w.end,
    timingSource: w.measured ? 'mms' : 'estimated', confidence: w.measured ? 0.95 : 0.5,
  };
}

export async function resolvePhraseTiming(
  phrases: RawPhrase[],
  mms: MmsPhraseResult[] | null,
  runWhisper: () => Promise<WhisperWord[] | null>,
  duration: number,
  offset: number,
): Promise<Word[]> {
  const inputs = phrases.map((p) => ({ ...p, tokens: normalizeUrduText(p.text).split(/\s+/).filter(Boolean) }));
  const trusted = inputs.map((p, i) => {
    const result = mms?.[i];
    return result?.ok && result.words.length === p.tokens.length ? result.words : undefined;
  });
  const needFallback = trusted.some((words) => !words || words.some((w) => !w.measured));
  const whisper = needFallback ? await runWhisper() : null;
  const fallback = whisper?.length ? alignPhrasesToWhisper(inputs.map((p, i) => {
    const proof = trusted[i]?.filter((w) => w.measured);
    return proof?.length ? { ...p, start: proof[0].start, end: proof[proof.length - 1].end } : p;
  }), whisper).words : [];
  const output = inputs.flatMap((p, i) => {
    const rough = spreadPhraseWords({ ...p, start: p.start + offset, end: p.end + offset }, duration);
    return p.tokens.map((text, j): Word => {
      const candidate = trusted[i]?.[j];
      const heard = fallback[i]?.[j];
      const anchor = mms?.[i]?.anchored && mms[i].words.length === p.tokens.length ? mms[i].words[j] : undefined;
      let timing: Word;
      if (candidate?.measured) timing = mmsWord(candidate);
      else if (heard?.direct) timing = { ...heard, timingSource: 'whisper', confidence: 0.9 };
      else if (anchor) timing = { ...mmsWord(anchor), timingSource: 'anchored', confidence: 0.55 };
      else if (candidate) timing = mmsWord(candidate);
      else if (heard) timing = { ...heard, timingSource: 'estimated', confidence: 0.5 };
      else timing = rough[j];
      return { text, start: timing.start, end: timing.end, confidence: timing.confidence, timingSource: timing.timingSource, phraseIndex: i };
    });
  });
  return refineAlignedWords(output, duration);
}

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
  const start = clampTime(phrase.start, durationSec);
  const segEnd = Math.max(start, clampTime(phrase.end, durationSec));
  const step = (segEnd - start) / Math.max(1, tokens.length);
  return tokens.map((tok, idx) => {
    return {
      text: tok,
      start: start + idx * step,
      end: idx === tokens.length - 1 ? segEnd : start + (idx + 1) * step,
      confidence: step > 0 ? 0.5 : 0,
      timingSource: step > 0 ? 'estimated' : 'unresolved',
    };
  });
}

/** Validate boundaries in transcript order. A repair only affects the conflicting interval. */
export function refineAlignedWords(words: Word[], durationSec: number): Word[] {
  const valid = (w: Word) => Number.isFinite(w.start) && Number.isFinite(w.end) && w.end > w.start;
  // An out-of-order word cannot anchor the stream. Give MMS precedence over Whisper
  // when the models disagree near a recovery boundary.
  const anchors = words.map((w) => measuredWord(w) && valid(w));
  let nextMmsStart = durationSec;
  for (let i = words.length - 1; i >= 0; i--) {
    const w = words[i];
    if (!anchors[i]) continue;
    if (w.timingSource === 'mms') nextMmsStart = w.start;
    else if (w.end > nextMmsStart) anchors[i] = false;
  }
  let lastStart = -Infinity;
  let lastMmsEnd = -Infinity;
  words.forEach((w, i) => {
    if (!anchors[i]) return;
    if (w.start <= lastStart || (w.timingSource === 'whisper' && w.start < lastMmsEnd)) {
      anchors[i] = false;
      return;
    }
    lastStart = w.start;
    if (w.timingSource === 'mms') lastMmsEnd = w.end;
  });
  const nextMeasuredStart = new Array<number>(words.length);
  let upperBound = durationSec;
  for (let i = words.length - 1; i >= 0; i--) {
    nextMeasuredStart[i] = upperBound;
    if (anchors[i]) upperBound = clampTime(words[i].start, durationSec);
  }
  let cursor = 0;
  return words.map((w, i) => {
    const limit = Math.max(cursor, nextMeasuredStart[i]);
    if (!valid(w)) return { ...w, start: cursor, end: cursor, timingSource: 'unresolved', confidence: 0 };
    const start = Math.max(cursor, Math.min(limit, clampTime(w.start, durationSec)));
    const end = Math.max(start, Math.min(limit, clampTime(w.end, durationSec)));
    cursor = end;
    if (start === end) return { ...w, start, end, timingSource: 'unresolved', confidence: 0 };
    if (start !== w.start || end !== w.end || (measuredWord(w) && !anchors[i])) {
      return { ...w, start, end, timingSource: 'estimated', confidence: 0.5 };
    }
    return { ...w };
  });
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
      if (w.timingSource) continue;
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
 * another language, or with another timing source is a different result.
 */
export function transcriptCacheKey(
  hash: string,
  parts: { provider: AsrProviderId; language: string; timing: 'mms' | 'whisper' | 'rough'; extra?: string }
): string {
    return `${hash}:${parts.provider}:${parts.language}:${parts.timing}:v4${parts.extra ? `:${parts.extra}` : ''}`;
}

import { normalizeForScoring } from './accuracyScore.ts';

/**
 * Splitting a long clip into parts for Gemini. Parts are cut in the middle of a silence when there
 * is one near the target length, so no word is split. Where there is no silence (music under the
 * voice, fast talkers), the part gets a little extra audio past the cut and the words both parts
 * heard are removed again by mergeChunkPhrases. Pure, so it is tested in src/__tests__.
 */

export interface Silence {
  start: number;
  end: number;
}

export interface ChunkSpan {
  /** Where this part starts in the clip (seconds). */
  start: number;
  /** Where this part ends in the clip: the cut point (seconds). */
  end: number;
  /** True when `end` is in a silence, or is the end of the clip. */
  cleanCut: boolean;
  /** How far to extract audio: `end`, plus overlap when the cut is not clean. */
  extractEnd: number;
}

export interface TimedPhrase {
  start: number;
  end: number;
  text: string;
}

/** Extra audio past a cut that is not in a silence. */
export const CHUNK_OVERLAP_SEC = 1.5;
/** A silence must be at least this long to cut in it. */
const MIN_CUT_SILENCE_SEC = 0.3;
/** At most this many words are removed from the start of a part as a repeat of the previous part. */
const MAX_REPEAT_WORDS = 6;

/**
 * Reads every silence from ffmpeg's silencedetect output. A silence still open at the end of the
 * log runs to the end of the clip.
 */
export function parseSilenceLog(log: string, durationSec: number): Silence[] {
  const out: Silence[] = [];
  let openStart: number | null = null;
  for (const match of log.matchAll(/silence_(start|end):\s*(-?[\d.]+)/g)) {
    const t = Number(match[2]);
    if (!Number.isFinite(t)) continue;
    if (match[1] === 'start') openStart = Math.max(0, t);
    else if (openStart !== null) {
      if (t > openStart) out.push({ start: openStart, end: Math.min(durationSec, t) });
      openStart = null;
    }
  }
  if (openStart !== null && durationSec > openStart) out.push({ start: openStart, end: durationSec });
  return out;
}

/** Length of the silence at the very start of the clip (0 when the voice starts at once). */
export function leadingSilence(silences: Silence[]): number {
  const first = silences[0];
  return first && first.start < 0.1 ? first.end : 0;
}

/**
 * Plans the parts of a clip. A clip up to 1.2 × targetSec stays one part. Every other cut is put in
 * the middle of the silence (at least 0.3 s long) nearest to start + targetSec, between
 * start + minSec and start + maxSec. Without one, the cut is at start + targetSec and is not clean.
 * The last part is never shorter than minSec.
 */
export function planChunks(durationSec: number, silences: Silence[], targetSec = 30, minSec = 18, maxSec = 40): ChunkSpan[] {
  const duration = Math.max(0, durationSec);
  if (duration <= targetSec * 1.2) return [{ start: 0, end: duration, cleanCut: true, extractEnd: duration }];

  const cuts = silences
    .filter((s) => s.end - s.start >= MIN_CUT_SILENCE_SEC)
    .map((s) => (s.start + s.end) / 2)
    .sort((a, b) => a - b);
  const spans: ChunkSpan[] = [];
  let start = 0;
  while (duration - start > targetSec * 1.2) {
    const lo = start + minSec;
    const hi = Math.min(start + maxSec, duration - minSec);
    const want = start + targetSec;
    let best: number | null = null;
    for (const c of cuts) {
      if (c < lo || c > hi) continue;
      if (best === null || Math.abs(c - want) < Math.abs(best - want)) best = c;
    }
    const clean = best !== null;
    // No silence in reach: cut at the target, or halfway if that would leave a short last part.
    const cut = clean ? best! : duration - start < targetSec + minSec ? start + (duration - start) / 2 : want;
    const end = round2(cut);
    spans.push({ start: round2(start), end, cleanCut: clean, extractEnd: clean ? end : round2(Math.min(duration, cut + CHUNK_OVERLAP_SEC)) });
    start = cut;
  }
  spans.push({ start: round2(start), end: round2(duration), cleanCut: true, extractEnd: round2(duration) });
  return spans;
}

/**
 * Joins the phrases of every part (in clip time) into one list. `phrases` is null for a part that
 * could not be transcribed. At a cut that is not clean, a part's phrases starting after the cut are
 * dropped (the next part heard them from the beginning), and words the next part repeats at its
 * start are removed from its first phrase.
 */
export function mergeChunkPhrases(parts: { span: ChunkSpan; phrases: TimedPhrase[] | null }[]): TimedPhrase[] {
  const kept = parts.map((p) => (p.phrases ? p.phrases.map((ph) => ({ ...ph })) : null));
  for (let i = 0; i < parts.length - 1; i++) {
    const { span } = parts[i];
    const current = kept[i];
    const next = kept[i + 1];
    if (span.cleanCut || !current || !next) continue;
    kept[i] = current.filter((ph) => ph.start < span.end);
    const last = kept[i]![kept[i]!.length - 1];
    if (!last || next.length === 0) continue;
    const tail = last.text.split(/\s+/).filter(Boolean);
    const head = next[0].text.split(/\s+/).filter(Boolean);
    // A word at the cut is often heard cut short by one part ("لا" for "لال"), so a word that is
    // the start of the other one counts as the same word.
    const same = (a: string, b: string) => {
      const x = normalizeForScoring(a);
      const y = normalizeForScoring(b);
      if (x === y) return true;
      const [short, long] = x.length < y.length ? [x, y] : [y, x];
      return short.length >= 2 && long.startsWith(short);
    };
    let repeat = 0;
    for (let k = Math.min(MAX_REPEAT_WORDS, tail.length, head.length); k > 0; k--) {
      const tailRun = tail.slice(tail.length - k);
      if (tailRun.every((w, j) => same(w, head[j]))) {
        repeat = k;
        break;
      }
    }
    if (repeat === 0) continue;
    // Keep the fuller spelling of each repeated word on the first part's line.
    const fixedTail = tail.map((word, j) => {
      const h = head[j - (tail.length - repeat)];
      return h !== undefined && normalizeForScoring(h).length > normalizeForScoring(word).length ? h : word;
    });
    const lastIdx = kept[i]!.length - 1;
    kept[i]![lastIdx] = { ...last, text: fixedTail.join(' ') };
    const rest = head.slice(repeat);
    if (rest.length === 0) {
      next.shift();
    } else {
      const first = next[0];
      const shift = ((first.end - first.start) * repeat) / head.length;
      next[0] = { start: round2(first.start + shift), end: first.end, text: rest.join(' ') };
    }
  }
  return kept.flatMap((p) => p ?? []);
}

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}

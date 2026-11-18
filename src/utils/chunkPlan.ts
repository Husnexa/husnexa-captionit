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

/** Loudness of a clip over time: RMS level (0-1) of each `windowSec` window, from the start. */
export interface Loudness {
  windowSec: number;
  levels: number[];
}

/** Reads a 16-bit PCM WAV (as ffmpeg writes it): sample rate and the first channel. Null when it is not one. */
export function readWavPcm16(buf: Uint8Array): { rate: number; samples: Int16Array } | null {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const tag = (o: number) => String.fromCharCode(buf[o], buf[o + 1], buf[o + 2], buf[o + 3]);
  if (buf.length < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let rate = 0;
  let channels = 1;
  let bits = 0;
  let o = 12;
  while (o + 8 <= buf.length) {
    const id = tag(o);
    const size = view.getUint32(o + 4, true);
    const body = o + 8;
    if (id === 'fmt ') {
      channels = view.getUint16(body + 2, true);
      rate = view.getUint32(body + 4, true);
      bits = view.getUint16(body + 14, true);
    } else if (id === 'data') {
      if (bits !== 16 || !rate) return null;
      // ffmpeg writes size 0xFFFFFFFF while streaming; then the data runs to the end of the file
      const end = Math.min(buf.length, size === 0xffffffff ? buf.length : body + size);
      const frames = Math.floor((end - body) / (2 * channels));
      const samples = new Int16Array(frames);
      for (let i = 0; i < frames; i++) samples[i] = view.getInt16(body + i * 2 * channels, true);
      return { rate, samples };
    }
    o = body + size + (size % 2);
  }
  return null;
}

/** RMS level (0-1) per window of `windowSec` seconds. */
export function loudnessEnvelope(samples: Int16Array, rate: number, windowSec = 0.05): Loudness {
  const n = Math.max(1, Math.round(rate * windowSec));
  const levels: number[] = [];
  for (let i = 0; i < samples.length; i += n) {
    let sum = 0;
    const end = Math.min(samples.length, i + n);
    for (let j = i; j < end; j++) sum += (samples[j] / 32768) ** 2;
    levels.push(Math.sqrt(sum / Math.max(1, end - i)));
  }
  return { windowSec, levels };
}

/**
 * The quietest moment between lo and hi (seconds), levels averaged over ~0.3 s so a single quiet
 * sample does not count, with a small preference for being near `want`. Null when nothing is in range.
 */
export function quietestPoint(loudness: Loudness, lo: number, hi: number, want: number): number | null {
  const { windowSec: w, levels } = loudness;
  if (!(w > 0) || hi <= lo) return null;
  const radius = Math.max(1, Math.round(0.15 / w));
  const first = Math.max(0, Math.ceil(lo / w));
  const last = Math.min(levels.length - 1, Math.floor(hi / w));
  if (last < first) return null;
  const span = Math.max(1e-6, hi - lo);
  let best: number | null = null;
  let bestScore = Infinity;
  for (let i = first; i <= last; i++) {
    let sum = 0;
    let count = 0;
    for (let j = Math.max(0, i - radius); j <= Math.min(levels.length - 1, i + radius); j++) {
      sum += levels[j];
      count++;
    }
    const t = (i + 0.5) * w;
    const score = (sum / count) * (1 + 0.5 * (Math.abs(t - want) / span));
    if (score < bestScore) {
      bestScore = score;
      best = t;
    }
  }
  return best === null ? null : Math.min(hi, Math.max(lo, best));
}

/**
 * Plans the parts of a clip. A clip up to 1.2 × targetSec stays one part. Every other cut is put in
 * the middle of the silence (at least 0.3 s long) nearest to start + targetSec, between
 * start + minSec and start + maxSec. Without one (music under the voice), the cut goes to the
 * quietest moment in that range when `loudness` is given, else to start + targetSec; such a cut is
 * not clean (the part gets overlap). The last part is never shorter than minSec.
 */
export function planChunks(
  durationSec: number,
  silences: Silence[],
  targetSec = 30,
  minSec = 18,
  maxSec = 40,
  loudness?: Loudness | null
): ChunkSpan[] {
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
    // No silence in reach: cut at the target, or halfway if that would leave a short last part,
    // moved to the quietest moment nearby when the loudness is known.
    const fallback = duration - start < targetSec + minSec ? start + (duration - start) / 2 : want;
    const quiet = !clean && loudness ? quietestPoint(loudness, lo, hi, fallback) : null;
    const cut = clean ? best! : (quiet ?? fallback);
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

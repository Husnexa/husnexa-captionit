import type { AudioClip, Caption, CaptionsProject, MediaClip, VideoClip, Word } from '../types/studio';
import { clipEnd, materialize, resolveAudioClips, resolveVideoClips } from './clipTimeline';

/**
 * "Tighten clip": finds silent gaps and filler words from the word timings, and removes the
 * chosen ranges from the footage, closing the gaps (a ripple cut) while captions, words and
 * emoji segments move earlier to stay in step. All functions here are pure.
 */

export type CutKind = 'gap' | 'filler';

export interface TightenCut {
  id: string;
  kind: CutKind;
  start: number;
  end: number;
  /** For fillers, the word that is cut; for gaps, empty. */
  label: string;
}

export interface FindCutsOptions {
  /** A silence at least this long (seconds) is proposed for cutting. */
  minGap: number;
  /** Silence left in place on each side of a cut, so speech does not sound clipped. */
  keep: number;
  fillers: string[];
  /** Also look for fillers. */
  detectFillers: boolean;
  detectGaps: boolean;
}

/** Words that are often just filler in Urdu / Punjabi speech (the person can edit the list). */
export const DEFAULT_FILLERS = ['um', 'umm', 'uh', 'hmm', 'matlab', 'yaani', 'yani', 'اچھا', 'مطلب', 'یعنی', 'ہمم', 'امم'];

export const DEFAULT_TIGHTEN_OPTIONS: FindCutsOptions = {
  minGap: 0.6,
  keep: 0.15,
  fillers: DEFAULT_FILLERS,
  detectFillers: true,
  detectGaps: true,
};

const MIN_PIECE = 0.05;
const round3 = (n: number) => Number(n.toFixed(3));

/** Lower-cases and strips punctuation and Arabic vowel marks so "اچھا،" matches "اچھا". */
export function normalizeFiller(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[ً-ٰٟۖ-ۭ]/g, '')
    .replace(/[\s.,!?;:'"()\-–—،۔؟؛…«»]+/g, '')
    .toLowerCase();
}

interface Span {
  start: number;
  end: number;
  text: string;
  isWord: boolean;
}

/** Every spoken stretch in order: the words of each caption (or the whole caption when it has none). */
function speechSpans(captions: Caption[]): Span[] {
  const spans: Span[] = [];
  for (const c of captions) {
    if (c.words && c.words.length > 0) {
      for (const w of c.words) spans.push({ start: w.start, end: w.end, text: w.text, isWord: true });
    } else {
      spans.push({ start: c.start, end: c.end, text: c.text, isWord: false });
    }
  }
  return spans.sort((a, b) => a.start - b.start);
}

/** Joins ranges that overlap or touch. */
export function mergeRanges<T extends { start: number; end: number }>(ranges: T[]): { start: number; end: number }[] {
  const sorted = ranges.filter((r) => r.end > r.start).map((r) => ({ start: r.start, end: r.end })).sort((a, b) => a.start - b.start);
  const out: { start: number; end: number }[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end + 0.001) last.end = Math.max(last.end, r.end);
    else out.push(r);
  }
  return out;
}

export function findCuts(captions: Caption[], opts: FindCutsOptions): TightenCut[] {
  const spans = speechSpans(captions);
  const cuts: TightenCut[] = [];
  if (spans.length === 0) return cuts;

  if (opts.detectFillers) {
    const set = new Set(opts.fillers.map(normalizeFiller).filter(Boolean));
    spans.forEach((s, i) => {
      if (s.isWord && s.end > s.start && set.has(normalizeFiller(s.text))) {
        cuts.push({ id: `filler-${i}-${s.start.toFixed(2)}`, kind: 'filler', start: s.start, end: s.end, label: s.text });
      }
    });
  }

  if (opts.detectGaps) {
    // Silence before the first word counts too
    const edges: { from: number; to: number }[] = [{ from: 0, to: spans[0].start }];
    let reach = spans[0].end;
    for (let i = 1; i < spans.length; i++) {
      if (spans[i].start > reach) edges.push({ from: reach, to: spans[i].start });
      reach = Math.max(reach, spans[i].end);
    }
    for (const e of edges) {
      if (e.to - e.from < opts.minGap) continue;
      // The start of the clip has nothing to keep on its left side
      const start = e.from <= 0.001 ? 0 : e.from + opts.keep;
      const end = e.to - opts.keep;
      if (end - start >= MIN_PIECE) {
        cuts.push({ id: `gap-${e.from.toFixed(2)}`, kind: 'gap', start: round3(start), end: round3(end), label: '' });
      }
    }
  }

  return cuts.sort((a, b) => a.start - b.start);
}

/** Total seconds removed by these cuts (overlaps counted once). */
export function cutDuration(cuts: { start: number; end: number }[]): number {
  return mergeRanges(cuts).reduce((sum, r) => sum + (r.end - r.start), 0);
}

/** Where time t lands after the ranges (sorted, merged) are removed. */
export function mapTime(ranges: { start: number; end: number }[], t: number): number {
  let removed = 0;
  for (const r of ranges) {
    if (t <= r.start) break;
    removed += Math.min(t, r.end) - r.start;
  }
  return round3(t - removed);
}

function rippleClips<T extends MediaClip>(clips: T[], ranges: { start: number; end: number }[], makeId: () => string): T[] {
  const out: T[] = [];
  for (const c of clips) {
    const end = clipEnd(c);
    // Pieces of the clip that survive
    const pieces: { a: number; b: number }[] = [];
    let cursor = c.start;
    for (const r of ranges) {
      if (r.end <= cursor) continue;
      if (r.start >= end) break;
      if (r.start > cursor) pieces.push({ a: cursor, b: Math.min(r.start, end) });
      cursor = Math.max(cursor, r.end);
    }
    if (cursor < end) pieces.push({ a: cursor, b: end });
    const kept = pieces.filter((p) => p.b - p.a >= MIN_PIECE);
    kept.forEach((p, i) => {
      const inPoint = round3(c.inPoint + (p.a - c.start));
      const piece: T = {
        ...c,
        id: i === 0 ? c.id : makeId(),
        start: mapTime(ranges, p.a),
        inPoint,
        outPoint: round3(inPoint + (p.b - p.a)),
      };
      const anyPiece = piece as unknown as Record<string, unknown>;
      if (i > 0) {
        if ('fadeIn' in anyPiece) anyPiece.fadeIn = undefined;
        if ('transition' in anyPiece) anyPiece.transition = undefined;
      }
      if (i < kept.length - 1 && 'fadeOut' in anyPiece) anyPiece.fadeOut = undefined;
      out.push(piece);
    });
  }
  return out;
}

function rippleSpan<T extends { start: number; end: number }>(item: T, ranges: { start: number; end: number }[]): T | null {
  const start = mapTime(ranges, item.start);
  const end = mapTime(ranges, item.end);
  return end - start >= MIN_PIECE ? { ...item, start, end } : null;
}

function rippleCaption(c: Caption, ranges: { start: number; end: number }[]): Caption | null {
  if (!c.words || c.words.length === 0) return rippleSpan(c, ranges);
  const inCut = (w: Word) => {
    const len = w.end - w.start;
    if (len <= 0) return false;
    let covered = 0;
    for (const r of ranges) covered += Math.max(0, Math.min(w.end, r.end) - Math.max(w.start, r.start));
    return covered / len > 0.5;
  };
  const kept = c.words.filter((w) => !inCut(w));
  if (kept.length === 0) return null;
  const words = kept.map((w) => ({ ...w, start: mapTime(ranges, w.start), end: mapTime(ranges, w.end) }));
  if (kept.length === c.words.length) {
    return { ...c, start: mapTime(ranges, c.start), end: mapTime(ranges, c.end), words };
  }
  return {
    ...c,
    text: words.map((w) => w.text).join(' '),
    start: Math.min(...words.map((w) => w.start)),
    end: Math.max(...words.map((w) => w.end)),
    words,
  };
}

export interface ApplyCutsOptions {
  /** Also cut the voice-over (music is never touched). */
  includeVoice: boolean;
  makeId: () => string;
}

/** Removes the cuts from the footage and moves captions, words and emoji segments earlier. */
export function applyCuts(project: CaptionsProject, cuts: { start: number; end: number }[], opts: ApplyCutsOptions): CaptionsProject {
  const ranges = mergeRanges(cuts);
  if (ranges.length === 0) return project;
  const p = materialize(project);

  const clips: VideoClip[] = rippleClips(resolveVideoClips(p), ranges, opts.makeId);
  const audio: AudioClip[] = resolveAudioClips(p);
  const audioClips = opts.includeVoice
    ? [...rippleClips(audio.filter((a) => a.role === 'voice'), ranges, opts.makeId), ...audio.filter((a) => a.role !== 'voice')]
    : audio;

  const captions = p.captions.flatMap((c) => {
    const r = rippleCaption(c, ranges);
    return r ? [r] : [];
  });
  const words = (p.words ?? []).flatMap((w) => {
    const r = rippleSpan(w, ranges);
    return r ? [r] : [];
  });
  const emojiSegments = p.emojiSegments.flatMap((e) => {
    const r = rippleSpan(e, ranges);
    return r ? [r] : [];
  });
  // A "Follow face" track is in timeline seconds too: points inside a cut go, the rest move up
  const rippleTrack = <T extends { track?: { t: number; cx: number; cy: number }[] }>(b: T): T => {
    if (!b.track) return b;
    const track = b.track
      .filter((k) => !ranges.some((r) => k.t > r.start && k.t < r.end))
      .map((k) => ({ ...k, t: mapTime(ranges, k.t) }));
    return { ...b, track };
  };
  const blurRegions = p.video.blurRegions?.flatMap((b) => {
    if (b.start === undefined || b.end === undefined) return [rippleTrack(b)];
    const r = rippleSpan({ ...b, start: b.start, end: b.end }, ranges);
    return r ? [rippleTrack(r)] : [];
  });

  return {
    ...p,
    video: blurRegions ? { ...p.video, blurRegions } : p.video,
    clips,
    audioClips,
    captions,
    words,
    emojiSegments,
  };
}

export type { MediaClip };

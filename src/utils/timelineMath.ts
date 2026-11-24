import type { Caption } from '../types/studio';

/** Pure timeline maths: dragging, trimming, snapping, nudging, duplicating and zoom. */

export interface TimedItem {
  id: string;
  start: number;
  end: number;
  /** Trimming cannot pull the start earlier than this (e.g. the start of a clip's file). */
  minStart?: number;
  /** Trimming cannot push the end later than this. */
  maxEnd?: number;
}

/** Captions, emojis, footage/pictures, voice-over and music. */
export type TrackId = 'cap' | 'emo' | 'blur' | 'vid' | 'voc' | 'mus';
export type DragMode = 'move' | 'left' | 'right';

/** Identifies a block on a track, e.g. "cap:abc". */
export const itemKey = (track: TrackId, id: string) => `${track}:${id}`;
export function parseItemKey(key: string): { track: TrackId; id: string } {
  const i = key.indexOf(':');
  return { track: key.slice(0, i) as TrackId, id: key.slice(i + 1) };
}

export const round2 = (n: number) => Number(n.toFixed(2));
export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export type Tracks = Partial<Record<TrackId, TimedItem[]>>;

export interface DragInput {
  tracks: Tracks;
  /** The block under the pointer. */
  grabbed: { track: TrackId; id: string };
  /** Every selected block (item keys). Moves take all of them; trims only the grabbed one. */
  selected: ReadonlySet<string>;
  mode: DragMode;
  /** Seconds the pointer moved. */
  delta: number;
  duration: number;
  minLen: number;
  /** Snap edges to these times plus the edges of every block not being moved. Null = no snapping. */
  snap?: { extraTargets: number[]; tolerance: number } | null;
}

export interface DragResult {
  /** New start/end for each changed block, by item key. */
  ranges: Map<string, { start: number; end: number }>;
  /** The time an edge snapped to, for drawing a guide line. */
  snapAt: number | null;
}

/** How far a block may go before touching a block that is not moving (or the clip's ends). */
function roomFor(item: TimedItem, list: TimedItem[], moving: (id: string) => boolean, duration: number, allowOverlap = false) {
  let low = 0;
  let high = duration;
  if (allowOverlap) return { low, high };
  for (const other of list) {
    if (other.id === item.id || moving(other.id)) continue;
    if (other.start < item.start) low = Math.max(low, Math.min(other.end, item.start));
    else high = Math.min(high, Math.max(other.start, item.end));
  }
  return { low, high };
}

function nearestSnap(times: number[], targets: number[], tolerance: number): { shift: number; at: number } | null {
  let best: { shift: number; at: number } | null = null;
  for (const t of times) {
    for (const target of targets) {
      const d = target - t;
      if (Math.abs(d) <= tolerance && (!best || Math.abs(d) < Math.abs(best.shift))) best = { shift: d, at: target };
    }
  }
  return best;
}

export function computeDrag(input: DragInput): DragResult {
  const { tracks, grabbed, selected, mode, duration, minLen } = input;
  const ranges = new Map<string, { start: number; end: number }>();
  const grabbedItem = (tracks[grabbed.track] ?? []).find((x) => x.id === grabbed.id);
  if (!grabbedItem) return { ranges, snapAt: null };

  const movingKeys = mode === 'move' ? new Set([...selected, itemKey(grabbed.track, grabbed.id)]) : new Set([itemKey(grabbed.track, grabbed.id)]);
  const targets = input.snap
    ? [
        ...input.snap.extraTargets,
        ...(Object.keys(tracks) as TrackId[]).flatMap((track) =>
          (tracks[track] ?? []).filter((x) => !movingKeys.has(itemKey(track, x.id))).flatMap((x) => [x.start, x.end])
        ),
      ]
    : [];

  if (mode === 'move') {
    let minDelta = -Infinity;
    let maxDelta = Infinity;
    const moving: { track: TrackId; item: TimedItem }[] = [];
    for (const track of Object.keys(tracks) as TrackId[]) {
      const list = tracks[track] ?? [];
      const isMoving = (id: string) => movingKeys.has(itemKey(track, id));
      for (const item of list) {
        if (!isMoving(item.id)) continue;
        moving.push({ track, item });
        const { low, high } = roomFor(item, list, isMoving, duration, track === 'blur');
        minDelta = Math.max(minDelta, low - item.start);
        maxDelta = Math.min(maxDelta, high - item.end);
      }
    }
    if (minDelta > maxDelta) {
      minDelta = 0;
      maxDelta = 0;
    }
    let delta = input.delta;
    let snapAt: number | null = null;
    if (input.snap) {
      const s = nearestSnap([grabbedItem.start + delta, grabbedItem.end + delta], targets, input.snap.tolerance);
      if (s) {
        delta += s.shift;
        snapAt = s.at;
      }
    }
    const clamped = clamp(delta, minDelta, maxDelta);
    if (clamped !== delta) snapAt = null;
    for (const { track, item } of moving) {
      ranges.set(itemKey(track, item.id), { start: round2(item.start + clamped), end: round2(item.end + clamped) });
    }
    return { ranges, snapAt };
  }

  const list = tracks[grabbed.track] ?? [];
  const { low, high } = roomFor(grabbedItem, list, () => false, duration, grabbed.track === 'blur');
  let snapAt: number | null = null;
  const snapOne = (t: number) => {
    if (!input.snap) return t;
    const s = nearestSnap([t], targets, input.snap.tolerance);
    if (!s) return t;
    snapAt = s.at;
    return s.at;
  };
  let start = grabbedItem.start;
  let end = grabbedItem.end;
  if (mode === 'left') {
    const want = snapOne(grabbedItem.start + input.delta);
    start = clamp(want, Math.max(low, grabbedItem.minStart ?? -Infinity), grabbedItem.end - minLen);
    if (start !== want) snapAt = null;
  } else {
    const want = snapOne(grabbedItem.end + input.delta);
    end = clamp(want, grabbedItem.start + minLen, Math.min(high, grabbedItem.maxEnd ?? Infinity));
    if (end !== want) snapAt = null;
  }
  ranges.set(itemKey(grabbed.track, grabbed.id), { start: round2(start), end: round2(end) });
  return { ranges, snapAt };
}

/**
 * Copies the selected blocks to just after the selection. Returns the copies per track,
 * or null when they would run past the end or onto another block.
 */
export function duplicateAfter(
  tracks: Tracks,
  selected: ReadonlySet<string>,
  duration: number,
  makeId: () => string
): Record<TrackId, { from: string; start: number; end: number; id: string }[]> | null {
  const chosen = (Object.keys(tracks) as TrackId[]).flatMap((track) =>
    (tracks[track] ?? []).filter((x) => selected.has(itemKey(track, x.id))).map((item) => ({ track, item }))
  );
  if (chosen.length === 0) return null;
  const groupStart = Math.min(...chosen.map((c) => c.item.start));
  const groupEnd = Math.max(...chosen.map((c) => c.item.end));
  const shift = groupEnd - groupStart;
  const out: Record<TrackId, { from: string; start: number; end: number; id: string }[]> = { cap: [], emo: [], blur: [], vid: [], voc: [], mus: [] };
  for (const { track, item } of chosen) {
    const start = round2(item.start + shift);
    const end = round2(item.end + shift);
    if (end > duration + 0.001) return null;
    if (track !== 'blur' && (tracks[track] ?? []).some((x) => x.start < end - 0.001 && x.end > start + 0.001)) return null;
    out[track].push({ from: item.id, start, end, id: makeId() });
  }
  return out;
}

/** Item keys of blocks on the given tracks that overlap the time range. */
export function itemsInRange(
  tracks: Tracks,
  t0: number,
  t1: number
): string[] {
  const lo = Math.min(t0, t1);
  const hi = Math.max(t0, t1);
  const keys: string[] = [];
  for (const track of Object.keys(tracks) as TrackId[]) {
    for (const x of tracks[track] ?? []) if (x.end > lo && x.start < hi) keys.push(itemKey(track, x.id));
  }
  return keys;
}

/** Re-time a caption's words so they keep their relative position inside the new range. */
export function retimeCaption(c: Caption, start: number, end: number): Caption {
  const oldLen = Math.max(0.01, c.end - c.start);
  const scale = (end - start) / oldLen;
  return {
    ...c,
    start,
    end,
    words: c.words?.map((w) => ({
      ...w,
      start: round2(start + (w.start - c.start) * scale),
      end: round2(start + (w.end - c.start) * scale),
    })),
  };
}

export const MAX_ZOOM = 24;

/** Zoom slider (0-100) to zoom (1 to MAX_ZOOM), evenly spaced on a log scale. */
export function sliderToZoom(v: number): number {
  return Math.pow(MAX_ZOOM, clamp(v, 0, 100) / 100);
}
export function zoomToSlider(z: number): number {
  return (Math.log(clamp(z, 1, MAX_ZOOM)) / Math.log(MAX_ZOOM)) * 100;
}

export function pickTickStep(pxPerSec: number): number {
  const steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120];
  return steps.find((s) => s * pxPerSec >= 56) ?? 120;
}

export function formatTick(t: number): string {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  const sText = Number.isInteger(s) ? String(s).padStart(2, '0') : s.toFixed(1).padStart(4, '0');
  return `${m}:${sText}`;
}

/** Index of the item playing at time t in a list sorted by start, or -1. Binary search, so it is cheap every frame. */
export function findActiveIndex(sorted: TimedItem[], t: number): number {
  let lo = 0;
  let hi = sorted.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid].start <= t) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found >= 0 && t <= sorted[found].end ? found : -1;
}

/* ------------------------------------------------------------------ */
/* Word boundaries (the ticks inside a caption block)                   */
/* ------------------------------------------------------------------ */

/** Keeps every word at least this long when a boundary is dragged. */
export const MIN_WORD_SEC = 0.05;

/**
 * Where the boundary before word `idx` (between word idx-1 and word idx) may go: after the start of
 * the word before it and before the end of word idx, each kept at least MIN_WORD_SEC long.
 */
export function wordBoundaryLimits(caption: Pick<Caption, 'start' | 'end' | 'words'>, idx: number): { lo: number; hi: number } | null {
  const words = caption.words;
  if (!words || idx < 1 || idx >= words.length) return null;
  const lo = (words[idx - 1]?.start ?? caption.start) + MIN_WORD_SEC;
  const hi = (words[idx]?.end ?? caption.end) - MIN_WORD_SEC;
  return { lo, hi: Math.max(lo, hi) };
}

/** The boundary time for a drag to time t (rounded to 0.01 s, inside the limits). */
export function dragWordBoundary(caption: Pick<Caption, 'start' | 'end' | 'words'>, idx: number, t: number): number | null {
  const lim = wordBoundaryLimits(caption, idx);
  return lim ? round2(clamp(t, lim.lo, lim.hi)) : null;
}

/**
 * Moves the boundary before word `idx` of caption `capId` to t: the word before ends there, word idx
 * starts there, and both count as checked against the audio (confidence 0.95). A boundary that did
 * not move (a click on the tick) changes nothing and returns the same array.
 */
export function setWordBoundary<C extends Caption>(captions: C[], capId: string, idx: number, t: number): C[] {
  const c = captions.find((x) => x.id === capId);
  const at = c ? dragWordBoundary(c, idx, t) : null;
  if (!c || at === null || !c.words) return captions;
  if (Math.abs(c.words[idx].start - at) < 0.005 && Math.abs(c.words[idx - 1].end - at) < 0.005) return captions;
  const checked = (conf: number | undefined) => Math.max(conf ?? 0, 0.95);
  return captions.map((x) =>
    x.id !== capId || !x.words
      ? x
      : {
          ...x,
          words: x.words.map((w, i) =>
            i === idx - 1 ? { ...w, end: at, confidence: checked(w.confidence) } : i === idx ? { ...w, start: at, confidence: checked(w.confidence) } : w
          ),
        }
  );
}

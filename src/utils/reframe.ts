import type { BlurRegion, FrameRect, ReframeKey, ReframeSettings, VideoFitMode } from '../types/studio';
import { computeVideoBox, sanitizeCrop } from './frameGeometry';

/**
 * Auto-reframe and face following: pure maths (sampling plan, cut detection, subject choice,
 * smoothing, reading a track at a time, turning a focus point into a pan). The browser side that
 * seeks the video and runs the face detector lives in `faceDetect.ts`. See docs/auto-reframe-plan.md.
 */

/** Samples per second for auto-reframe and for blur areas that follow a face. */
export const REFRAME_FPS = 4;
export const FOLLOW_FPS = 6;
/** Most samples taken from one file (long files are sampled more thinly). */
export const MAX_SAMPLES = 1500;
/** Mean grey difference (0-1) between two neighbouring thumbnails that counts as a scene change. */
export const CUT_THRESHOLD = 0.18;
/** Pattern change (0-1, from the correlation of the thumbnails) that counts as a scene change. Brightness
 *  changes such as fades do not change it, so a fade is never taken for a cut. */
export const PATTERN_THRESHOLD = 0.3;
/** Thumbnail size used for cut detection. */
export const THUMB_W = 32;
export const THUMB_H = 18;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round4 = (v: number) => Math.round(v * 10000) / 10000;

/** A face found by the detector, in fractions of the original picture. */
export interface FaceBox {
  x: number;
  y: number;
  w: number;
  h: number;
  score: number;
}

/** One analysed moment of a file. `cutAt` = a scene change happened at that time, before this sample. */
export interface FaceSample {
  t: number;
  faces: FaceBox[];
  cutAt?: number;
}

/* ------------------------------------------------------------------ */
/* Sampling plan                                                        */
/* ------------------------------------------------------------------ */

/** Joins overlapping or touching [start, end] ranges and drops empty ones. */
export function mergeRanges(ranges: [number, number][]): [number, number][] {
  const sorted = ranges
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a)
    .map(([a, b]) => [Math.max(0, a), b] as [number, number])
    .sort((p, q) => p[0] - q[0]);
  const out: [number, number][] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r[0] <= last[1] + 1e-6) last[1] = Math.max(last[1], r[1]);
    else out.push([r[0], r[1]]);
  }
  return out;
}

/** Times to look at: every 1/fps seconds inside each range (thinner when there would be more than `max`). */
export function planSamples(ranges: [number, number][], fps = REFRAME_FPS, max = MAX_SAMPLES): number[] {
  const merged = mergeRanges(ranges);
  const total = merged.reduce((s, [a, b]) => s + (b - a), 0);
  if (total <= 0) return [];
  const step = Math.max(1 / Math.max(0.1, fps), total / Math.max(1, max));
  const times: number[] = [];
  for (const [a, b] of merged) {
    // A hair inside the end, so the frame belongs to the range
    const last = Math.max(a, b - 0.02);
    for (let t = a; t <= last + 1e-9; t += step) times.push(round4(t));
    if (times[times.length - 1] < last - step / 2) times.push(round4(last));
  }
  return times;
}

/* ------------------------------------------------------------------ */
/* Scene changes                                                        */
/* ------------------------------------------------------------------ */

/** Mean absolute difference of two grey thumbnails (values 0-255), as 0-1. */
export function frameDifference(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const n = Math.min(a.length, b.length);
  if (!n) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += Math.abs(a[i] - b[i]);
  return sum / n / 255;
}

/**
 * How different the *pattern* of two grey thumbnails is, 0 (same) to 1 (opposite), from their correlation.
 * Unaffected by brightness and contrast (fades); 0 when either is nearly flat (black), which says nothing.
 */
export function patternDifference(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const n = Math.min(a.length, b.length);
  if (!n) return 0;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i++) {
    ma += a[i];
    mb += b[i];
  }
  ma /= n;
  mb /= n;
  let va = 0;
  let vb = 0;
  let cov = 0;
  for (let i = 0; i < n; i++) {
    va += (a[i] - ma) ** 2;
    vb += (b[i] - mb) ** 2;
    cov += (a[i] - ma) * (b[i] - mb);
  }
  const sa = Math.sqrt(va / n);
  const sb = Math.sqrt(vb / n);
  if (sa < 4 || sb < 4) return 0;
  return clamp((1 - cov / n / (sa * sb)) / 2, 0, 1);
}

/** Scene-change score: above 1 means a cut (either the grey levels or the pattern changed a lot). */
export function cutScore(a: ArrayLike<number>, b: ArrayLike<number>): number {
  return Math.max(frameDifference(a, b) / CUT_THRESHOLD, patternDifference(a, b) / PATTERN_THRESHOLD);
}

export function isCut(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  return cutScore(a, b) > 1;
}

/** While narrowing down a cut between `left` and `right`: is the frame in the middle still the old scene? */
export function midIsBeforeCut(left: ArrayLike<number>, mid: ArrayLike<number>, right: ArrayLike<number>): boolean {
  return cutScore(left, mid) <= cutScore(mid, right);
}

/** Grey thumbnail from RGBA pixels (as from getImageData). */
export function toGrey(rgba: ArrayLike<number>): Uint8Array {
  const n = Math.floor(rgba.length / 4);
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = Math.round(0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Subject                                                              */
/* ------------------------------------------------------------------ */

export interface Point {
  cx: number;
  cy: number;
}

/** Where to aim for a face: its middle across, a little below its middle (so the head sits high, with room for the body). */
export function faceFocus(f: FaceBox): Point {
  return { cx: f.x + f.w / 2, cy: f.y + f.h * 0.9 };
}

/**
 * The face to follow: the biggest and surest one, with a bonus for being near the previous subject,
 * so the frame does not flip between two people of similar size.
 */
export function pickFace(faces: FaceBox[], prev: Point | null): FaceBox | null {
  let best: FaceBox | null = null;
  let bestScore = 0;
  for (const f of faces) {
    if (!(f.w > 0 && f.h > 0)) continue;
    let s = f.w * f.h * clamp(f.score, 0.05, 1);
    if (prev) {
      const p = faceFocus(f);
      const d = Math.hypot(p.cx - prev.cx, p.cy - prev.cy);
      s *= 1 + 2 * Math.max(0, 1 - d / 0.2);
    }
    if (s > bestScore) {
      bestScore = s;
      best = f;
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Smoothing                                                            */
/* ------------------------------------------------------------------ */

/** Median of the values around each one (window of 2*radius+1); removes single bad detections. */
export function medianFilter(values: number[], radius = 2): number[] {
  return values.map((_, i) => {
    const w = values.slice(Math.max(0, i - radius), i + radius + 1).sort((a, b) => a - b);
    return w[Math.floor(w.length / 2)];
  });
}

/**
 * Dead zone: the target stays where it is until the subject leaves ±`zone` around it, then it
 * re-centres on the subject (like a camera operator who only moves when they have to).
 */
export function deadZone(values: number[], zone: number): number[] {
  if (!values.length) return [];
  let anchor = values[0];
  return values.map((v) => {
    if (Math.abs(v - anchor) > zone) anchor = v;
    return anchor;
  });
}

/** Exponential easing run forwards and then backwards, so the result does not lag behind (zero phase). */
export function zeroPhaseEase(times: number[], values: number[], tau: number): number[] {
  const n = values.length;
  if (n < 2 || tau <= 0) return values.slice();
  const fwd = values.slice();
  for (let i = 1; i < n; i++) {
    const a = 1 - Math.exp(-Math.max(0, times[i] - times[i - 1]) / tau);
    fwd[i] = fwd[i - 1] + a * (values[i] - fwd[i - 1]);
  }
  const out = fwd.slice();
  for (let i = n - 2; i >= 0; i--) {
    const a = 1 - Math.exp(-Math.max(0, times[i + 1] - times[i]) / tau);
    out[i] = out[i + 1] + a * (fwd[i] - out[i + 1]);
  }
  return out;
}

/** Keeps the movement under `maxSpeed` (units per second). */
export function limitSpeed(times: number[], values: number[], maxSpeed: number): number[] {
  const out = values.slice();
  for (let i = 1; i < out.length; i++) {
    const step = maxSpeed * Math.max(0, times[i] - times[i - 1]);
    out[i] = clamp(out[i], out[i - 1] - step, out[i - 1] + step);
  }
  return out;
}

/** Fills missing values (null) by holding the last known one; leading gaps take the first known one. */
export function fillGaps(values: (number | null)[], fallback: number): number[] {
  const first = values.find((v): v is number => v !== null);
  let last = first ?? fallback;
  return values.map((v) => {
    if (v !== null) last = v;
    return last;
  });
}

/** One axis of one scene: gaps filled, median, dead zone, easing, speed limit; or locked still when it barely moves. */
export function smoothAxis(times: number[], raw: (number | null)[], zone: number, opts: { tau?: number; maxSpeed?: number } = {}): number[] {
  const filled = fillGaps(raw, 0.5);
  if (!filled.length) return [];
  const med = medianFilter(filled, 2);
  const lo = Math.min(...med);
  const hi = Math.max(...med);
  if (hi - lo <= zone * 2) {
    const mean = med.reduce((s, v) => s + v, 0) / med.length;
    return med.map(() => mean);
  }
  const held = deadZone(med, zone);
  const eased = zeroPhaseEase(times, held, opts.tau ?? 0.45);
  return limitSpeed(times, eased, opts.maxSpeed ?? 0.6);
}

/* ------------------------------------------------------------------ */
/* Building a track                                                     */
/* ------------------------------------------------------------------ */

export interface TrackOptions {
  /** Share of the picture's width / height that the frame shows (sets the dead zone). */
  windowW: number;
  windowH: number;
  /** Dead zone as a share of the visible window (default 0.1 = ±10 %). */
  deadZone?: number;
}

/** Splits samples into scenes at every cut. */
export function splitAtCuts(samples: FaceSample[]): FaceSample[][] {
  const scenes: FaceSample[][] = [];
  for (const s of samples) {
    if (!scenes.length || typeof s.cutAt === 'number') scenes.push([]);
    scenes[scenes.length - 1].push(s);
  }
  return scenes;
}

/** The subject at each sample (null = no face), following one person and starting afresh at every cut. */
function subjectsOf(samples: FaceSample[]): (Point | null)[] {
  let prev: Point | null = null;
  return samples.map((s) => {
    if (typeof s.cutAt === 'number') prev = null;
    const f = pickFace(s.faces, prev);
    if (f) prev = faceFocus(f);
    return f ? faceFocus(f) : null;
  });
}

/**
 * Cuts the picture alone can miss (two shots that look alike): the subject jumps further than a person
 * moves between two samples and stays there. Returns the samples with `cutAt` added there (midway).
 */
export function markSubjectJumps(samples: FaceSample[], jump: number): FaceSample[] {
  const subj = subjectsOf(samples);
  return samples.map((s, i) => {
    if (i === 0 || typeof s.cutAt === 'number') return s;
    const a = subj[i - 1];
    const b = subj[i];
    if (!a || !b || s.t - samples[i - 1].t > 1) return s;
    if (Math.hypot(b.cx - a.cx, b.cy - a.cy) <= jump) return s;
    // Not a single bad detection: the sample before agrees with the old spot and the next one (if any)
    // with the new spot
    const z = i > 1 ? subj[i - 2] : null;
    if (z && Math.hypot(z.cx - a.cx, z.cy - a.cy) > jump / 2) return s;
    const c = subj[i + 1];
    if (c && Math.hypot(c.cx - b.cx, c.cy - b.cy) > jump / 2) return s;
    return { ...s, cutAt: round4((samples[i - 1].t + s.t) / 2) };
  });
}

/**
 * Turns face samples (times in the file's own seconds) into a smooth focus track. Each scene is
 * smoothed on its own; the first key of a new scene has `cut: true` and sits at the scene change.
 */
export function buildReframeTrack(samples: FaceSample[], opts: TrackOptions): ReframeKey[] {
  const jump = Math.max(0.12, clamp(opts.windowW, 0.01, 1) * 0.5);
  const sorted = markSubjectJumps([...samples].sort((a, b) => a.t - b.t), jump);
  const zone = opts.deadZone ?? 0.1;
  const keys: ReframeKey[] = [];
  for (const scene of splitAtCuts(sorted)) {
    const subj = subjectsOf(scene);
    const xs = subj.map((p) => (p ? p.cx : null));
    const ys = subj.map((p) => (p ? p.cy : null));
    const times = scene.map((s) => s.t);
    const cx = smoothAxis(times, xs, zone * clamp(opts.windowW, 0.01, 1));
    const cy = smoothAxis(times, ys, zone * clamp(opts.windowH, 0.01, 1));
    scene.forEach((s, i) => {
      const key: ReframeKey = { t: round4(s.t), cx: round4(clamp(cx[i], 0, 1)), cy: round4(clamp(cy[i], 0, 1)) };
      if (i === 0 && keys.length) {
        key.cut = true;
        if (typeof s.cutAt === 'number' && s.cutAt <= s.t && s.cutAt > keys[keys.length - 1].t) key.t = round4(s.cutAt);
      }
      keys.push(key);
    });
  }
  return simplifyTrack(keys);
}

/** Drops keys that the straight line between their neighbours already gives (within `tolerance`). */
export function simplifyTrack(keys: ReframeKey[], tolerance = 0.0015): ReframeKey[] {
  if (keys.length < 3) return keys.slice();
  const out: ReframeKey[] = [keys[0]];
  for (let i = 1; i < keys.length - 1; i++) {
    const a = out[out.length - 1];
    const k = keys[i];
    const b = keys[i + 1];
    if (k.cut || b.cut || k.zoom !== undefined) {
      out.push(k);
      continue;
    }
    const f = b.t > a.t ? (k.t - a.t) / (b.t - a.t) : 0;
    const ex = a.cx + (b.cx - a.cx) * f;
    const ey = a.cy + (b.cy - a.cy) * f;
    if (Math.abs(ex - k.cx) > tolerance || Math.abs(ey - k.cy) > tolerance) out.push(k);
  }
  out.push(keys[keys.length - 1]);
  return out;
}

/* ------------------------------------------------------------------ */
/* Reading a track                                                      */
/* ------------------------------------------------------------------ */

/** The focus at time t: straight line between keys, a jump at a `cut` key, held outside the track. */
export function trackAt(keys: ReadonlyArray<ReframeKey> | undefined | null, t: number): ReframeKey | null {
  if (!keys || !keys.length) return null;
  if (t <= keys[0].t) return keys[0];
  const last = keys[keys.length - 1];
  if (t >= last.t) return last;
  let lo = 0;
  let hi = keys.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (keys[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = keys[lo];
  const b = keys[hi];
  if (b.cut) return a;
  const f = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0;
  const out: ReframeKey = { t, cx: a.cx + (b.cx - a.cx) * f, cy: a.cy + (b.cy - a.cy) * f };
  if (a.zoom !== undefined || b.zoom !== undefined) {
    const za = a.zoom ?? 1;
    const zb = b.zoom ?? 1;
    out.zoom = za + (zb - za) * f;
  }
  return out;
}

/** The track to use for a file, or null when auto-reframe is off or the file has none. */
export function reframeTrackFor(settings: ReframeSettings | undefined, mediaId: string | undefined): ReframeKey[] | null {
  if (!settings || settings.enabled === false || !mediaId) return null;
  const keys = settings.tracks?.[mediaId];
  return Array.isArray(keys) && keys.length ? keys : null;
}

/** A blur area's follow track from a file: well-formed points only, in time order (undefined when none). */
export function sanitizeFollowTrack(raw: unknown): { t: number; cx: number; cy: number }[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const ok = raw
    .filter((k) => k && [k.t, k.cx, k.cy].every((n) => typeof n === 'number' && Number.isFinite(n)))
    .map((k) => ({ t: k.t as number, cx: clamp(k.cx, -3, 4), cy: clamp(k.cy, -3, 4) }))
    .sort((a, b) => a.t - b.t);
  return ok.length ? ok : undefined;
}

/** Old or hand-edited files: keeps only well-formed keys, in time order. */
export function sanitizeReframe(settings: unknown): ReframeSettings | undefined {
  if (!settings || typeof settings !== 'object') return undefined;
  const s = settings as Partial<ReframeSettings>;
  const tracks: Record<string, ReframeKey[]> = {};
  for (const [id, keys] of Object.entries(s.tracks ?? {})) {
    if (!Array.isArray(keys)) continue;
    const ok = keys
      .filter((k) => k && [k.t, k.cx, k.cy].every((n) => typeof n === 'number' && Number.isFinite(n)))
      .map((k) => {
        const key: ReframeKey = { t: k.t, cx: clamp(k.cx, 0, 1), cy: clamp(k.cy, 0, 1) };
        if (typeof k.zoom === 'number' && Number.isFinite(k.zoom)) key.zoom = clamp(k.zoom, 0.5, 3);
        if (k.cut) key.cut = true;
        return key;
      })
      .sort((a, b) => a.t - b.t);
    if (ok.length) tracks[id] = ok;
  }
  if (!Object.keys(tracks).length) return undefined;
  return { enabled: s.enabled !== false, tracks };
}

/* ------------------------------------------------------------------ */
/* Applying a track                                                     */
/* ------------------------------------------------------------------ */

export interface FramingInput {
  frameW: number;
  frameH: number;
  srcW: number;
  srcH: number;
  crop?: FrameRect | null;
  fitMode: VideoFitMode;
  zoom: number;
}

/** Auto-reframe only matters with Fill and when the frame's shape differs from the (cropped) picture's. */
export function shouldReframe(o: Pick<FramingInput, 'frameW' | 'frameH' | 'srcW' | 'srcH' | 'crop' | 'fitMode'>): boolean {
  if (o.fitMode !== 'cover') return false;
  const c = sanitizeCrop(o.crop);
  const pic = (c.w * o.srcW) / Math.max(1, c.h * o.srcH);
  const frame = o.frameW / Math.max(1, o.frameH);
  return Math.abs(pic - frame) / frame > 0.03;
}

/** How much of the picture (fractions of its width and height) the frame shows with Fill. */
export function visibleWindow(o: FramingInput): { w: number; h: number } {
  const box = computeVideoBox({ ...o, fitMode: 'cover', panX: 0, panY: 0 });
  return {
    w: clamp((box.sw * (o.frameW / box.dw)) / o.srcW, 0, 1),
    h: clamp((box.sh * (o.frameH / box.dh)) / o.srcH, 0, 1),
  };
}

/** Pan (in % of the frame, like `video.panX/panY`) that keeps the picture covering the frame. */
export function clampPan(o: FramingInput, panX: number, panY: number): { panX: number; panY: number } {
  const box = computeVideoBox({ ...o, panX: 0, panY: 0 });
  // With pan p (in %), the picture's left edge is d + p/100*frame: it must stay <= 0, and its right
  // edge (left + size) >= frame. A picture smaller than the frame on an axis stays centred there.
  const range = (d: number, size: number, frame: number): [number, number] =>
    size <= frame ? [0, 0] : [((frame - size - d) / frame) * 100, (-d / frame) * 100];
  const [xLo, xHi] = range(box.dx, box.dw, o.frameW);
  const [yLo, yHi] = range(box.dy, box.dh, o.frameH);
  return { panX: clamp(panX, xLo, xHi), panY: clamp(panY, yLo, yHi) };
}

/** Pan that puts the focus point (fractions of the original picture) in the middle of the frame, without bare edges. */
export function panForFocus(o: FramingInput, focus: Point): { panX: number; panY: number } {
  const box = computeVideoBox({ ...o, panX: 0, panY: 0 });
  const kx = box.dw / box.sw;
  const ky = box.dh / box.sh;
  const fx = box.dx + (focus.cx * o.srcW - box.sx) * kx;
  const fy = box.dy + (focus.cy * o.srcH - box.sy) * ky;
  const panX = ((o.frameW / 2 - fx) / o.frameW) * 100;
  const panY = ((o.frameH / 2 - fy) / o.frameH) * 100;
  return clampPan(o, panX, panY);
}

/**
 * Final framing for one picture at one moment: with a track (and Fill, and a different shape) the
 * focus point is centred, the manual zoom still applies and the manual pan is added on top as a
 * nudge. Without one, the manual values are used as they are.
 */
export function reframedFraming(
  o: FramingInput & { panX: number; panY: number },
  key: ReframeKey | null
): { zoom: number; panX: number; panY: number; reframed: boolean } {
  if (!key || !shouldReframe(o)) return { zoom: o.zoom, panX: o.panX, panY: o.panY, reframed: false };
  const zoom = clamp(o.zoom * (key.zoom ?? 1), 0.5, 4);
  const z = { ...o, zoom };
  const base = panForFocus(z, key);
  const total = clampPan(z, base.panX + o.panX, base.panY + o.panY);
  return { zoom, ...total, reframed: true };
}

/* ------------------------------------------------------------------ */
/* Blur areas that follow a face                                        */
/* ------------------------------------------------------------------ */

/**
 * Follows one face through timeline samples, starting from the one nearest `start`: each sample takes
 * the face nearest the previous position (within `maxJump` of the picture); otherwise it holds.
 * Lightly smoothed, without a dead zone, so the blur stays on the face.
 */
export function buildFollowTrack(samples: FaceSample[], start: Point, maxJump = 0.2): { t: number; cx: number; cy: number }[] {
  const sorted = [...samples].sort((a, b) => a.t - b.t);
  let pos: Point = start;
  let seen = false;
  const xs: number[] = [];
  const ys: number[] = [];
  for (const s of sorted) {
    let best: Point | null = null;
    let bestD = seen ? maxJump : maxJump * 1.5;
    for (const f of s.faces) {
      const c = { cx: f.x + f.w / 2, cy: f.y + f.h / 2 };
      const d = Math.hypot(c.cx - pos.cx, c.cy - pos.cy);
      if (d <= bestD) {
        bestD = d;
        best = c;
      }
    }
    if (best) {
      pos = best;
      seen = true;
    }
    xs.push(pos.cx);
    ys.push(pos.cy);
  }
  const times = sorted.map((s) => s.t);
  const sx = zeroPhaseEase(times, medianFilter(xs, 1), 0.12);
  const sy = zeroPhaseEase(times, medianFilter(ys, 1), 0.12);
  return simplifyTrack(
    times.map((t, i) => ({ t: round4(t), cx: round4(sx[i]), cy: round4(sy[i]) })),
    0.002
  ).map(({ t, cx, cy }) => ({ t, cx, cy }));
}

/** Where a blur area is at time t: its own box, moved so its centre follows its track when it has one. */
export function blurRectAt(region: Pick<BlurRegion, 'x' | 'y' | 'w' | 'h' | 'track'>, t: number): FrameRect {
  const at = trackAt(region.track, t);
  if (!at) return { x: region.x, y: region.y, w: region.w, h: region.h };
  return { x: at.cx - region.w / 2, y: at.cy - region.h / 2, w: region.w, h: region.h };
}

/**
 * Follows the face under a blur area from the moment `at` (where the person placed it) both ways:
 * forwards to the end and backwards to the start, so it is anchored where it was drawn.
 */
export function buildFollowTrackFrom(samples: FaceSample[], start: Point, at: number): { t: number; cx: number; cy: number }[] {
  const after = samples.filter((s) => s.t >= at);
  const before = samples.filter((s) => s.t < at).map((s) => ({ ...s, t: -s.t }));
  const fwd = after.length ? buildFollowTrack(after, start) : [];
  const back = before.length ? buildFollowTrack(before, fwd.length ? { cx: fwd[0].cx, cy: fwd[0].cy } : start) : [];
  return [...back.map((k) => ({ ...k, t: -k.t })).reverse(), ...fwd];
}

/**
 * A tracked blur area was moved or resized by hand at time t: the area takes the new size and its whole
 * track shifts by how far the centre moved, so it keeps following the face from the new spot.
 */
export function moveTrackedRegion(
  region: Pick<BlurRegion, 'x' | 'y' | 'w' | 'h' | 'track'>,
  shown: FrameRect,
  t: number
): Pick<BlurRegion, 'x' | 'y' | 'w' | 'h' | 'track'> {
  if (!region.track?.length) return { x: shown.x, y: shown.y, w: shown.w, h: shown.h };
  const before = blurRectAt(region, t);
  const dx = shown.x + shown.w / 2 - (before.x + before.w / 2);
  const dy = shown.y + shown.h / 2 - (before.y + before.h / 2);
  return {
    x: region.x + dx,
    y: region.y + dy,
    w: shown.w,
    h: shown.h,
    track: region.track.map((k) => ({ t: k.t, cx: round4(k.cx + dx), cy: round4(k.cy + dy) })),
  };
}

/** Timeline moments to look at, grouped by the file (and second in it) that shows there. */
export function timelineSamplePlan(
  clips: ReadonlyArray<{ mediaId: string; start: number; inPoint: number; outPoint: number }>,
  from: number,
  to: number,
  fps = FOLLOW_FPS,
  max = MAX_SAMPLES
): Map<string, { t: number; mediaTime: number }[]> {
  const out = new Map<string, { t: number; mediaTime: number }[]>();
  for (const t of planSamples([[from, to]], fps, max)) {
    const c = clips.find((k) => t >= k.start && t < k.start + (k.outPoint - k.inPoint));
    if (!c) continue;
    const list = out.get(c.mediaId) ?? [];
    list.push({ t, mediaTime: round4(c.inPoint + (t - c.start)) });
    out.set(c.mediaId, list);
  }
  return out;
}

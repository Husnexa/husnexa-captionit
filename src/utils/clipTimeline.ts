import type {
  AudioClip,
  Caption,
  ClipTransition,
  TransitionType,
  CaptionsProject,
  LayerSettings,
  MediaClip,
  MediaItem,
  MediaKind,
  VideoClip,
} from '../types/studio';

/**
 * Pure helpers for projects made of several pieces of footage, pictures, voice-over and music.
 * A project that never had anything added keeps working as before: its uploaded file is the "main"
 * media and plays whole from 0 s.
 */

export const MAIN_MEDIA_ID = 'main';
/** How long a picture stays on screen when it is added. */
export const DEFAULT_IMAGE_SECONDS = 4;
/** Music level while someone speaks, unless the person changed it. */
export const DEFAULT_DUCK_LEVEL = 0.25;

const AUDIO_EXT = /\.(mp3|wav|m4a|aac|ogg|oga|flac|opus|weba)$/i;
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;

const round2 = (n: number) => Number(n.toFixed(2));
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function kindFromName(name: string, mime = ''): MediaKind {
  if (mime.startsWith('image/') || IMAGE_EXT.test(name)) return 'image';
  if (mime.startsWith('audio/') || AUDIO_EXT.test(name)) return 'audio';
  return 'video';
}

/** The uploaded file of the project, as a media item. */
export function mainMedia(p: CaptionsProject): MediaItem | null {
  const saved = p.media?.find((m) => m.id === MAIN_MEDIA_ID);
  if (saved) return saved;
  const v = p.video;
  if (!v?.videoUrl) return null;
  const kind = kindFromName(v.file || '');
  return {
    id: MAIN_MEDIA_ID,
    kind: kind === 'image' ? 'video' : kind,
    file: v.file,
    url: v.videoUrl,
    name: 'Uploaded clip',
    duration: v.duration,
    width: v.nativeWidth,
    height: v.nativeHeight,
    hasAudio: true,
    source: 'upload',
  };
}

export function resolveMedia(p: CaptionsProject): MediaItem[] {
  const list = [...(p.media ?? [])];
  if (!list.some((m) => m.id === MAIN_MEDIA_ID)) {
    const main = mainMedia(p);
    if (main) list.unshift(main);
  }
  return list;
}

export function resolveVideoClips(p: CaptionsProject): VideoClip[] {
  if (p.clips) return p.clips;
  const main = mainMedia(p);
  if (!main || main.kind !== 'video') return [];
  return [{ id: 'main-clip', mediaId: MAIN_MEDIA_ID, start: 0, inPoint: 0, outPoint: main.duration }];
}

export function resolveAudioClips(p: CaptionsProject): AudioClip[] {
  if (p.audioClips) return p.audioClips;
  const main = mainMedia(p);
  if (!main || main.kind !== 'audio') return [];
  return [{ id: 'main-voice', mediaId: MAIN_MEDIA_ID, start: 0, inPoint: 0, outPoint: main.duration, role: 'voice' }];
}

export const clipLength = (c: MediaClip) => Math.max(0, c.outPoint - c.inPoint);
export const clipEnd = (c: MediaClip) => c.start + clipLength(c);

/** True once something was added, moved or trimmed (the project then saves its clips). */
export function hasCustomTimeline(p: CaptionsProject): boolean {
  return !!(p.clips || p.audioClips);
}

/** How long the finished video is: the footage and voice-over (music alone only when nothing else). */
export function timelineLength(p: CaptionsProject): number {
  if (!hasCustomTimeline(p)) return p.video.duration;
  const audio = resolveAudioClips(p);
  const main = [...resolveVideoClips(p), ...audio.filter((c) => c.role === 'voice')];
  const ends = (main.length > 0 ? main : audio).map(clipEnd);
  return round2(Math.max(1, ...ends));
}

/** Writes the clips out explicitly (the first edit of a project), keeping the uploaded file as "main". */
export function materialize(p: CaptionsProject): CaptionsProject {
  if (hasCustomTimeline(p) && p.media?.some((m) => m.id === MAIN_MEDIA_ID)) return p;
  return {
    ...p,
    media: resolveMedia(p),
    clips: resolveVideoClips(p),
    audioClips: resolveAudioClips(p),
  };
}

/** Keeps `video.duration` (used everywhere as the timeline length) in step with the clips. */
export function withTimelineLength(p: CaptionsProject): CaptionsProject {
  if (!hasCustomTimeline(p)) return p;
  const length = timelineLength(p);
  return length === p.video.duration ? p : { ...p, video: { ...p.video, duration: length } };
}

/** The clip playing at time t (clips do not overlap on a layer). */
export function clipAt<T extends MediaClip>(clips: T[], t: number): T | null {
  for (const c of clips) if (t >= c.start && t < clipEnd(c)) return c;
  return null;
}

/** Where in its file a clip is at timeline time t. */
export const mediaTimeAt = (c: MediaClip, t: number) => c.inPoint + (t - c.start);

/** Furthest a clip's edges can be trimmed out to (pictures can be stretched freely). */
export function trimLimits(c: MediaClip, media: MediaItem | undefined): { minStart: number; maxEnd: number } {
  if (!media || media.kind === 'image') return { minStart: 0, maxEnd: Infinity };
  return {
    minStart: c.start - c.inPoint,
    maxEnd: c.start + (Math.max(c.outPoint, media.duration) - c.inPoint),
  };
}

/** Applies a new timeline range to a clip: moving keeps the in point, trimming shifts it. */
export function retimeClip<T extends MediaClip>(c: T, start: number, end: number, mediaKind?: MediaKind): T {
  const oldEnd = clipEnd(c);
  if (Math.abs(end - start - clipLength(c)) < 0.005 && (start !== c.start || end !== oldEnd)) {
    return { ...c, start: round2(start) };
  }
  if (mediaKind === 'image') return { ...c, start: round2(start), inPoint: 0, outPoint: round2(end - start) };
  const inPoint = round2(Math.max(0, c.inPoint + (start - c.start)));
  return { ...c, start: round2(start), inPoint, outPoint: round2(inPoint + (end - start)) };
}

/** Splits a clip at time t into two; null when t is too close to an edge. */
export function splitClip<T extends MediaClip>(c: T, t: number, newId: string, minLen = 0.2): [T, T] | null {
  if (t < c.start + minLen || t > clipEnd(c) - minLen) return null;
  const cut = round2(mediaTimeAt(c, t));
  // The fade at the cut is dropped so the two halves join smoothly
  const left: T = { ...c, outPoint: cut, ...('fadeOut' in c ? { fadeOut: undefined } : {}) };
  const right: T = {
    ...c,
    id: newId,
    start: round2(t),
    inPoint: cut,
    ...('fadeIn' in c ? { fadeIn: undefined } : {}),
    // The transition belongs to the left half's cut, not to the new one in the middle
    ...('transition' in c ? { transition: undefined } : {}),
  };
  return [left, right];
}

/** First free spot of `length` seconds at or after `from` on a layer. */
export function firstGapAt(clips: MediaClip[], from: number, length: number): number {
  const sorted = [...clips].sort((a, b) => a.start - b.start);
  let t = Math.max(0, from);
  for (const c of sorted) {
    if (clipEnd(c) <= t + 0.001) continue;
    if (c.start >= t + length - 0.001) break;
    t = clipEnd(c);
  }
  return round2(t);
}

export type AddTarget = 'video' | 'voice' | 'music';

/**
 * Adds a media item to the timeline. Footage and pictures go at the playhead when there is room,
 * otherwise after the last clip. Voice-over goes at the playhead; music starts at 0 and stops at the end.
 */
export function addMediaToTimeline(
  project: CaptionsProject,
  media: MediaItem,
  target: AddTarget,
  playhead: number,
  newId: string
): { project: CaptionsProject; clipId: string } {
  const p = materialize(project);
  const mediaList = p.media!.some((m) => m.id === media.id) ? p.media! : [...p.media!, media];
  const length = media.kind === 'image' ? DEFAULT_IMAGE_SECONDS : Math.max(0.2, media.duration);

  if (target === 'video') {
    const clips = p.clips!;
    const lastEnd = clips.length ? Math.max(...clips.map(clipEnd)) : 0;
    const atPlayhead = firstGapAt(clips, playhead, length);
    const start = atPlayhead === round2(playhead) ? atPlayhead : round2(lastEnd);
    const clip: VideoClip = { id: newId, mediaId: media.id, start, inPoint: 0, outPoint: round2(length) };
    return { project: withTimelineLength({ ...p, media: mediaList, clips: [...clips, clip] }), clipId: newId };
  }

  const audio = p.audioClips!;
  const sameRole = audio.filter((c) => c.role === target);
  let start: number;
  let out = length;
  if (target === 'music') {
    start = firstGapAt(sameRole, 0, Math.min(length, 1));
    const total = timelineLength(p);
    // Stop the music where the video ends (it can be dragged longer)
    if (start < total) out = Math.min(length, Math.max(1, total - start));
  } else {
    start = firstGapAt(sameRole, playhead, length);
  }
  const clip: AudioClip = {
    id: newId,
    mediaId: media.id,
    start,
    inPoint: 0,
    outPoint: round2(out),
    role: target,
    ...(target === 'music' ? { fadeIn: 0.5, fadeOut: 1.5 } : {}),
  };
  return { project: withTimelineLength({ ...p, media: mediaList, audioClips: [...audio, clip] }), clipId: newId };
}

/** Is someone speaking at time t? Uses the captions (padded a little) as the map of speech. */
export function isSpeakingAt(sortedCaptions: Pick<Caption, 'start' | 'end'>[], t: number, before = 0.15, after = 0.3): boolean {
  let lo = 0;
  let hi = sortedCaptions.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const c = sortedCaptions[mid];
    if (t < c.start - before) hi = mid - 1;
    else if (t > c.end + after) lo = mid + 1;
    else return true;
  }
  return false;
}

/** Fade multiplier (0-1) for a clip at time t. */
export function fadeAt(c: AudioClip, t: number): number {
  const into = t - c.start;
  const left = clipEnd(c) - t;
  let g = 1;
  if (c.fadeIn && c.fadeIn > 0) g = Math.min(g, clamp(into / c.fadeIn, 0, 1));
  if (c.fadeOut && c.fadeOut > 0) g = Math.min(g, clamp(left / c.fadeOut, 0, 1));
  return g;
}

function layerVolume(l: { muted?: boolean; volume?: number } | undefined): number {
  if (l?.muted) return 0;
  const v = l?.volume;
  return typeof v === 'number' && Number.isFinite(v) ? clamp(v, 0, 1) : 1;
}

/** Loudness (0-1) of an audio clip at time t: its volume, its layer, fades and, for music, lowering while speaking. */
export function audioClipGainAt(c: AudioClip, t: number, layers: LayerSettings | undefined, speaking: boolean): number {
  const layer = c.role === 'music' ? layers?.music : layers?.voice;
  let g = clamp(c.volume ?? 1, 0, 1) * layerVolume(layer) * fadeAt(c, t);
  if (c.role === 'music' && speaking && layers?.music?.duck !== false) {
    g *= clamp(layers?.music?.duckLevel ?? DEFAULT_DUCK_LEVEL, 0, 1);
  }
  return g;
}

/** Loudness (0-1) of a footage clip's own sound. */
export function videoClipGainAt(c: VideoClip, layers: LayerSettings | undefined): number {
  return clamp(c.volume ?? 1, 0, 1) * layerVolume(layers?.audio);
}

export interface SpeechMixInput {
  file: string;
  inPoint: number;
  duration: number;
  start: number;
  volume: number;
  fades: SoundFade[];
  fadeCurve: 'linear' | 'equal-power';
}

interface SoundFade {
  start: number;
  end: number;
  direction: 'in' | 'out';
}

/**
 * The sound captions are made from: the footage's own sound and the voice-over, at their places.
 * Music is left out (it only confuses speech recognition).
 */
export function speechMixPlan(p: CaptionsProject): { inputs: SpeechMixInput[]; length: number; isPlainMain: boolean } {
  const media = new Map(resolveMedia(p).map((m) => [m.id, m]));
  const inputs: SpeechMixInput[] = [];
  const footage = resolveVideoClips(p);
  const length = timelineLength(p);
  for (const c of footage) {
    const m = media.get(c.mediaId);
    if (!m || m.kind !== 'video' || m.hasAudio === false) continue;
    const volume = videoClipGainAt(c, p.layers);
    if (volume <= 0) continue;
    const { lead, tail } = footageReach(footage, c);
    const start = Math.max(0, c.start - lead);
    const duration = Math.min(length, clipEnd(c) + tail) - start;
    if (duration <= 0) continue;
    inputs.push({
      file: m.file, inPoint: c.inPoint + start - c.start, duration, start, volume,
      fades: footageFades(footage, c), fadeCurve: 'equal-power',
    });
  }
  const voiceVol = layerVolume(p.layers?.voice);
  for (const c of resolveAudioClips(p)) {
    if (c.role !== 'voice') continue;
    const m = media.get(c.mediaId);
    if (!m || m.kind === 'image' || m.hasAudio === false) continue;
    const volume = clamp(c.volume ?? 1, 0, 1) * voiceVol;
    const duration = clipLength(c);
    if (volume <= 0 || duration <= 0) continue;
    const end = clipEnd(c);
    const fades: SoundFade[] = [];
    if (c.fadeIn && c.fadeIn > 0) fades.push({ start: c.start, end: c.start + c.fadeIn, direction: 'in' });
    if (c.fadeOut && c.fadeOut > 0) fades.push({ start: end - c.fadeOut, end, direction: 'out' });
    inputs.push({ file: m.file, inPoint: c.inPoint, duration, start: c.start, volume, fades, fadeCurve: 'linear' });
  }
  const main = mainMedia(p);
  const isPlainMain =
    inputs.length === 1 &&
    !!main &&
    inputs[0].file === main.file &&
    inputs[0].start === 0 &&
    inputs[0].inPoint === 0 &&
    inputs[0].volume === 1 &&
    inputs[0].fades.length === 0 &&
    Math.abs(inputs[0].duration - main.duration) < 0.05;
  return { inputs, length, isPlainMain };
}

/* ------------------------------------------------------------------ */
/* Transitions between clips on the Video layer                          */
/* ------------------------------------------------------------------ */

export const TRANSITIONS: { id: TransitionType; label: string }[] = [
  { id: 'crossfade', label: 'Crossfade' },
  { id: 'dip-black', label: 'Dip to black' },
  { id: 'dip-white', label: 'Flash white' },
  { id: 'slide-left', label: 'Slide left' },
  { id: 'slide-right', label: 'Slide right' },
  { id: 'slide-up', label: 'Slide up' },
  { id: 'wipe', label: 'Wipe' },
  { id: 'zoom', label: 'Zoom' },
  { id: 'blur', label: 'Blur' },
];
export const DEFAULT_TRANSITION_SECONDS = 0.6;
export const MIN_TRANSITION_SECONDS = 0.2;
export const MAX_TRANSITION_SECONDS = 2;
/** Clips this close count as touching (a cut, where a transition can go). */
const CUT_GAP = 0.05;

export interface Cut {
  prev: VideoClip;
  next: VideoClip;
  /** Time of the cut. */
  at: number;
}

/** Every place where one clip ends and the next starts right away. */
export function cutsOf(clips: VideoClip[]): Cut[] {
  const sorted = [...clips].sort((a, b) => a.start - b.start);
  const cuts: Cut[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const next = sorted[i];
    if (Math.abs(clipEnd(prev) - next.start) <= CUT_GAP) cuts.push({ prev, next, at: next.start });
  }
  return cuts;
}

/** The clip right before this one, when they touch. */
export function previousAtCut(clips: VideoClip[], clipId: string): VideoClip | null {
  return cutsOf(clips).find((c) => c.next.id === clipId)?.prev ?? null;
}

/** Longest transition that fits: half of it plays in each clip. */
export function transitionLimit(prev: MediaClip, next: MediaClip): number {
  return round2(clamp(2 * Math.min(clipLength(prev), clipLength(next)), MIN_TRANSITION_SECONDS, MAX_TRANSITION_SECONDS));
}

export function effectiveTransitionSeconds(cut: Cut): number {
  const t = cut.next.transition;
  if (!t) return 0;
  return clamp(t.duration, MIN_TRANSITION_SECONDS, transitionLimit(cut.prev, cut.next));
}

export interface ActiveTransition {
  cut: Cut;
  type: TransitionType;
  /** 0 at the start of the transition, 1 at its end (0.5 at the cut). */
  progress: number;
  duration: number;
}

/** The transition playing at time t, if any. */
export function transitionAt(clips: VideoClip[], t: number): ActiveTransition | null {
  for (const cut of cutsOf(clips)) {
    if (!cut.next.transition) continue;
    const d = effectiveTransitionSeconds(cut);
    const from = cut.at - d / 2;
    if (t >= from && t < cut.at + d / 2) {
      return { cut, type: cut.next.transition.type, progress: clamp((t - from) / d, 0, 1), duration: d };
    }
  }
  return null;
}

/** Sets (or removes, with null) the transition into a clip. */
export function setClipTransition(clips: VideoClip[], clipId: string, transition: ClipTransition | null): VideoClip[] {
  return clips.map((c) => {
    if (c.id !== clipId) return c;
    if (!transition) {
      const { transition: _gone, ...rest } = c;
      return rest;
    }
    return { ...c, transition: { type: transition.type, duration: round2(transition.duration) } };
  });
}

/** Puts the same transition on every cut (each shortened to fit its clips). */
export function transitionOnAllCuts(clips: VideoClip[], transition: ClipTransition | null): VideoClip[] {
  const targets = new Map(cutsOf(clips).map((c) => [c.next.id, c]));
  return clips.map((c) => {
    const cut = targets.get(c.id);
    if (!cut) return c;
    if (!transition) {
      const { transition: _gone, ...rest } = c;
      return rest;
    }
    return { ...c, transition: { type: transition.type, duration: round2(Math.min(transition.duration, transitionLimit(cut.prev, c))) } };
  });
}

/* ------------------------------------------------------------------ */
/* Sound across transitions                                              */
/* ------------------------------------------------------------------ */

/** Same file and the second clip carries on right where the first stopped (e.g. a split clip). */
function isContinuous(prev: VideoClip, next: VideoClip): boolean {
  return prev.mediaId === next.mediaId && Math.abs(next.inPoint - prev.outPoint) <= CUT_GAP;
}

/**
 * How far a footage clip's sound reaches past its own ends so it can be crossfaded over a cut:
 * `lead` seconds before it starts and `tail` seconds after it ends (half of the transition each).
 * Only where the neighbour is another file (the same file cannot be heard at two places at once)
 * and, for the lead, only as far as the file has sound before the in point.
 */
export function footageReach(clips: VideoClip[], clip: VideoClip): { lead: number; tail: number } {
  let lead = 0;
  let tail = 0;
  for (const cut of cutsOf(clips)) {
    if (!cut.next.transition) continue;
    const half = effectiveTransitionSeconds(cut) / 2;
    if (cut.next.id === clip.id && cut.prev.mediaId !== clip.mediaId) lead = Math.min(half, Math.max(0, clip.inPoint));
    if (cut.prev.id === clip.id && cut.next.mediaId !== clip.mediaId) tail = half;
  }
  return { lead, tail };
}

/**
 * The footage clip of one file whose sound is heard at time t: the clip playing there or, around a
 * cut with a transition, the clip whose sound reaches over it.
 */
export function footageClipAt(clips: VideoClip[], mediaId: string, t: number): VideoClip | null {
  const own = clips.filter((c) => c.mediaId === mediaId);
  const playing = clipAt(own, t);
  if (playing) return playing;
  for (const c of own) {
    const { lead, tail } = footageReach(clips, c);
    if ((lead > 0 && t >= c.start - lead && t < c.start) || (tail > 0 && t >= clipEnd(c) && t < clipEnd(c) + tail)) return c;
  }
  return null;
}

/** Crossfade intervals shared by playback, export, and transcription. */
function footageFades(clips: VideoClip[], clip: VideoClip): SoundFade[] {
  const fades: SoundFade[] = [];
  for (const cut of cutsOf(clips)) {
    if (!cut.next.transition) continue;
    const incoming = cut.next.id === clip.id;
    const outgoing = cut.prev.id === clip.id;
    if (!incoming && !outgoing) continue;
    if (isContinuous(cut.prev, cut.next)) continue;
    const half = effectiveTransitionSeconds(cut) / 2;
    if (half <= 0) continue;
    const sameFile = cut.prev.mediaId === cut.next.mediaId;
    const start = sameFile && incoming ? cut.at : cut.at - half;
    const end = sameFile && outgoing ? cut.at : cut.at + half;
    fades.push({ start, end, direction: incoming ? 'in' : 'out' });
  }
  return fades;
}

/** Equal-power gain for footage sound at time t, centred on the cut. */
export function crossfadeGainAt(clips: VideoClip[], clip: VideoClip, t: number): number {
  return footageFades(clips, clip).reduce((gain, fade) => {
    const elapsed = fade.direction === 'in' ? t - fade.start : fade.end - t;
    const level = clamp(elapsed / (fade.end - fade.start), 0, 1);
    return gain * Math.sin(level * Math.PI / 2);
  }, 1);
}

/** Loudness (0-1) of a footage clip's own sound at time t, including the crossfade over its cuts. */
export function footageGainAt(clips: VideoClip[], clip: VideoClip, t: number, layers: LayerSettings | undefined): number {
  return videoClipGainAt(clip, layers) * crossfadeGainAt(clips, clip, t);
}

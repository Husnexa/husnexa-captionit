/**
 * Helpers for saving a video frame by frame (see the render routes in server.ts):
 * picking the browser's video encoder, packing its output for ffmpeg, and rendering the sound mix
 * offline with the same volumes, fades and ducking as the preview.
 */
import type { CaptionsProject, MediaItem } from '../types/studio';
import {
  audioClipGainAt,
  clipEnd,
  isSpeakingAt,
  resolveAudioClips,
  resolveMedia,
  resolveVideoClips,
  footageGainAt,
  footageReach,
} from './clipTimeline';

export const EXPORT_FPS = 30;

export type EncodedCodec = 'h264' | 'vp9' | 'vp8';

/** The best encoder this browser has for the frame size: H.264 (no re-encode needed), else VP9 / VP8. */
export async function pickVideoEncoder(
  width: number,
  height: number,
  fps: number = EXPORT_FPS
): Promise<{ codec: EncodedCodec; config: VideoEncoderConfig } | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return null;
  const safeFps = Number.isFinite(fps) && fps > 0 ? Math.round(fps) : EXPORT_FPS;
  const pixels = width * height;
  // About 4.4 Mbit/s for 1080x1350 and 6.2 Mbit/s for 1080x1920 at 30fps: sharp, and small enough for WhatsApp
  const bitrateCap = safeFps > EXPORT_FPS ? 16_000_000 : 12_000_000;
  const bitrate = Math.round(Math.min(bitrateCap, Math.max(2_500_000, pixels * 3 * (safeFps / EXPORT_FPS))));
  // latencyMode: 'realtime' forces sequential presentation order without B-frame reordering
  const base = { width, height, bitrate, framerate: safeFps, latencyMode: 'realtime' as const };
  // Level 5.1 covers frames up to 4096x2304
  const options: { codec: EncodedCodec; config: VideoEncoderConfig }[] = [
    { codec: 'h264', config: { ...base, codec: 'avc1.640033', avc: { format: 'annexb' } } },
    { codec: 'h264', config: { ...base, codec: 'avc1.4d0033', avc: { format: 'annexb' } } },
    { codec: 'vp9', config: { ...base, codec: 'vp09.00.51.08' } },
    { codec: 'vp8', config: { ...base, codec: 'vp8' } },
  ];
  // For testing the fallbacks: localStorage['ucs.exportCodec'] = 'vp9' (or 'vp8') skips the others
  let forced: string | null = null;
  try {
    forced = localStorage.getItem('ucs.exportCodec');
  } catch {}
  for (const option of options) {
    if (forced && option.codec !== forced) continue;
    try {
      const { supported } = await VideoEncoder.isConfigSupported(option.config);
      if (supported) return option;
    } catch {}
  }
  return null;
}

/** Collects encoded frames: raw H.264 (Annex B) as is, VP8/VP9 wrapped in an IVF file for ffmpeg. */
export class EncodedVideoSink {
  private parts: BlobPart[] = [];
  private frames = 0;
  private looseBytes = 0;
  private readonly fps: number;
  constructor(private codec: EncodedCodec, private width: number, private height: number, fps: number = EXPORT_FPS) {
    this.fps = Number.isFinite(fps) && fps > 0 ? Math.round(fps) : EXPORT_FPS;
  }

  add(chunk: EncodedVideoChunk) {
    const data = new Uint8Array(chunk.byteLength);
    chunk.copyTo(data);
    if (this.codec !== 'h264') {
      const head = new DataView(new ArrayBuffer(12));
      head.setUint32(0, data.byteLength, true);
      head.setUint32(4, this.frames, true); // timestamp in frames (time base 1/fps)
      head.setUint32(8, 0, true);
      this.parts.push(head.buffer);
    }
    this.parts.push(data);
    this.frames++;
    // Hand finished stretches to the browser's blob store, which can keep them on disk: an hour of
    // video would not fit in the page's own memory
    this.looseBytes += data.byteLength;
    if (this.looseBytes > 32 * 1024 * 1024) {
      this.parts = [new Blob(this.parts)];
      this.looseBytes = 0;
    }
  }

  toBlob(): Blob {
    if (this.codec === 'h264') return new Blob(this.parts, { type: 'video/h264' });
    const header = new DataView(new ArrayBuffer(32));
    'DKIF'.split('').forEach((ch, i) => header.setUint8(i, ch.charCodeAt(0)));
    header.setUint16(4, 0, true);
    header.setUint16(6, 32, true);
    (this.codec === 'vp9' ? 'VP90' : 'VP80').split('').forEach((ch, i) => header.setUint8(8 + i, ch.charCodeAt(0)));
    header.setUint16(12, this.width, true);
    header.setUint16(14, this.height, true);
    header.setUint32(16, this.fps, true);
    header.setUint32(20, 1, true);
    header.setUint32(24, this.frames, true);
    return new Blob([header.buffer, ...this.parts], { type: 'video/x-ivf' });
  }
}

/** How often the volume of each clip is sampled for the offline mix (the preview eases over ~60 ms). */
const GAIN_STEPS_PER_SECOND = 50;

/**
 * The sound of the whole timeline (footage sound, voice-over, music) as a WAV file, mixed offline:
 * same clip volumes, layer volumes, fades and music ducking as the preview, but in a few seconds
 * instead of in real time. Null when there is nothing to hear.
 */
export async function renderSoundMix(project: CaptionsProject, duration: number): Promise<Blob | null> {
  if (typeof OfflineAudioContext === 'undefined' || duration <= 0) return null;
  const media = new Map(resolveMedia(project).map((m) => [m.id, m]));
  const captions = [...project.captions].sort((a, b) => a.start - b.start);
  const layers = project.layers;
  const footageMuted = layers?.audio?.muted;
  const videoClips = resolveVideoClips(project);
  const jobs = [
    ...videoClips
      .filter(() => !footageMuted)
      .map((c) => {
        // Sound reaches half a transition over each cut into another file, as in the preview
        const { lead, tail } = footageReach(videoClips, c);
        return { clip: c, lead, tail, gainAt: (t: number) => footageGainAt(videoClips, c, t, layers) };
      }),
    ...resolveAudioClips(project).map((c) => ({
      clip: c,
      lead: 0,
      tail: 0,
      gainAt: (t: number) => audioClipGainAt(c, t, layers, isSpeakingAt(captions, t)),
    })),
  ].filter(({ clip }) => {
    const m = media.get(clip.mediaId);
    return m && m.kind !== 'image' && m.hasAudio !== false && clip.start < duration;
  });
  if (jobs.length === 0) return null;

  const files = new Map<string, AudioBuffer | null>();
  const totalFrames = Math.ceil(duration * SAMPLE_RATE);
  const pieces: Blob[] = [];
  let heard = false;
  // Mixed a few minutes at a time, so an hour-long video does not need gigabytes of memory
  for (let first = 0; first < totalFrames; first += PIECE_FRAMES) {
    const frames = Math.min(PIECE_FRAMES, totalFrames - first);
    const from = first / SAMPLE_RATE;
    const to = (first + frames) / SAMPLE_RATE;
    const ctx = new OfflineAudioContext(2, frames, SAMPLE_RATE);
    for (const { clip, lead, tail, gainAt } of jobs) {
      const clipFrom = Math.max(0, clip.start - lead);
      const clipTo = Math.min(duration, clipEnd(clip) + tail);
      const start = Math.max(from, clipFrom);
      const end = Math.min(to, clipTo);
      const length = end - start;
      if (clipTo - clipFrom <= 0.01 || length < 1 / SAMPLE_RATE) continue;
      const m = media.get(clip.mediaId)!;
      const sound = await soundPiece(ctx, m, clip.inPoint + (start - clip.start), length, files);
      if (!sound) continue;
      const src = ctx.createBufferSource();
      src.buffer = sound.buffer;
      const gain = ctx.createGain();
      const steps = Math.max(2, Math.ceil(length * GAIN_STEPS_PER_SECOND));
      const curve = new Float32Array(steps);
      for (let i = 0; i < steps; i++) curve[i] = Math.max(0, gainAt(start + (i / (steps - 1)) * length));
      // (another automation event inside the curve's time span would make the browser refuse the curve)
      gain.gain.value = curve[0];
      gain.gain.setValueCurveAtTime(curve, start - from, length);
      src.connect(gain).connect(ctx.destination);
      src.start(start - from, sound.offset, length);
      heard = true;
    }
    pieces.push(new Blob([toPcm(await ctx.startRendering())]));
  }
  return heard ? new Blob([wavHeader(totalFrames * 4), ...pieces], { type: 'audio/wav' }) : null;
}

const SAMPLE_RATE = 48000;
const PIECE_FRAMES = SAMPLE_RATE * 240;

/** The sound of a file around [at, at + length] seconds, and where `at` is inside it. Null = no sound. */
async function soundPiece(
  ctx: OfflineAudioContext,
  m: MediaItem,
  at: number,
  length: number,
  wholeFiles: Map<string, AudioBuffer | null>
): Promise<{ buffer: AudioBuffer; offset: number } | null> {
  // Uploaded files come as WAV from the server (ffmpeg reads every format; the browser does not)
  const uploaded = m.url.startsWith('/media/');
  if (!uploaded && wholeFiles.has(m.url)) {
    const known = wholeFiles.get(m.url);
    return known ? { buffer: known, offset: at } : null;
  }
  const from = uploaded ? Math.max(0, Math.floor(at * SAMPLE_RATE)) : 0;
  const count = Math.ceil(length * SAMPLE_RATE) + 2;
  const res = await fetch(uploaded ? `/api/media-audio/${m.url.slice('/media/'.length)}?from=${from}&count=${count}` : m.url);
  let buffer: AudioBuffer | null = null;
  if (res.status !== 204) {
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Could not read the sound of ${m.name || 'a clip'}.`);
    try {
      buffer = await ctx.decodeAudioData(await res.arrayBuffer());
    } catch {
      // Never save a silent video by mistake when the clip should have sound
      if (m.hasAudio) throw new Error(`Could not read the sound of ${m.name || 'a clip'}.`);
    }
  }
  if (!uploaded) wholeFiles.set(m.url, buffer);
  return buffer ? { buffer, offset: at - from / SAMPLE_RATE } : null;
}

/** Header of a 48 kHz stereo 16-bit WAV file. */
function wavHeader(dataBytes: number): ArrayBuffer {
  const view = new DataView(new ArrayBuffer(44));
  const text = (offset: number, s: string) => s.split('').forEach((ch, i) => view.setUint8(offset + i, ch.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, dataBytes, true);
  return view.buffer as ArrayBuffer;
}

/** Stereo sound as interleaved 16-bit samples. */
function toPcm(buffer: AudioBuffer): ArrayBuffer {
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  const out = new Int16Array(buffer.length * 2);
  const sample = (v: number) => {
    const s = Math.max(-1, Math.min(1, v));
    return s < 0 ? s * 0x8000 : s * 0x7fff;
  };
  for (let i = 0; i < buffer.length; i++) {
    out[i * 2] = sample(left[i]);
    out[i * 2 + 1] = sample(right[i]);
  }
  return out.buffer;
}

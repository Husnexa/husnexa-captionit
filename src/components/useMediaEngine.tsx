import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import type { AudioClip, CaptionsProject, MediaItem, VideoClip } from '../types/studio';
import {
  audioClipGainAt,
  clipAt,
  clipEnd,
  isSpeakingAt,
  MAIN_MEDIA_ID,
  mediaTimeAt,
  resolveAudioClips,
  resolveMedia,
  resolveVideoClips,
  videoClipGainAt,
} from '../utils/clipTimeline';

/**
 * Plays a project made of several clips: one hidden <video>/<audio> per file, kept in step with the
 * playhead, and one Web Audio mix (clip volumes, layer volumes, fades, music lowered while someone
 * speaks). The same mix feeds the speakers and Save Video, so what you hear is what gets saved.
 */

interface AudioGraph {
  ctx: AudioContext;
  preview: GainNode;
  record: MediaStreamAudioDestinationNode;
  nodes: Map<HTMLMediaElement, GainNode>;
}

export interface Visual {
  source: CanvasImageSource;
  width: number;
  height: number;
}

export function useMediaEngine(
  project: CaptionsProject,
  opts: { previewMuted: boolean; onFrameReady: () => void; onMainMetadata?: (el: HTMLVideoElement) => void }
) {
  const media = useMemo(() => resolveMedia(project), [project]);
  const videoClips = useMemo(() => resolveVideoClips(project), [project]);
  const audioClips = useMemo(() => resolveAudioClips(project), [project]);
  const sortedCaptions = useMemo(() => [...project.captions].sort((a, b) => a.start - b.start), [project.captions]);
  const mediaById = useMemo(() => new Map(media.map((m) => [m.id, m])), [media]);

  // Only files that are actually on the timeline get a player
  const usedMedia = useMemo(() => {
    const ids = new Set([...videoClips, ...audioClips].map((c) => c.mediaId));
    return media.filter((m) => ids.has(m.id));
  }, [media, videoClips, audioClips]);

  const elements = useRef(new Map<string, HTMLMediaElement>());
  const images = useRef(new Map<string, HTMLImageElement>());
  const graph = useRef<AudioGraph | null>(null);
  const latest = useRef({ project, videoClips, audioClips, sortedCaptions, mediaById, opts });
  latest.current = { project, videoClips, audioClips, sortedCaptions, mediaById, opts };

  // Pictures
  useEffect(() => {
    for (const m of usedMedia) {
      if (m.kind !== 'image' || images.current.has(m.id)) continue;
      const img = new Image();
      img.onload = () => latest.current.opts.onFrameReady();
      img.src = m.url;
      images.current.set(m.id, img);
    }
  }, [usedMedia]);

  const attach = (el: HTMLMediaElement) => {
    const g = graph.current;
    if (!g || g.nodes.has(el)) return;
    try {
      const src = g.ctx.createMediaElementSource(el);
      const gain = g.ctx.createGain();
      gain.gain.value = 0;
      src.connect(gain);
      gain.connect(g.preview);
      gain.connect(g.record);
      g.nodes.set(el, gain);
      el.volume = 1;
      el.muted = false;
    } catch {
      // Already attached elsewhere or not allowed: it keeps playing on its own volume
    }
  };

  /** Starts the sound mix (needs a click first, so it is called on Play and Save Video). */
  const ensureAudio = useCallback(() => {
    if (typeof AudioContext === 'undefined') return null;
    if (!graph.current) {
      const ctx = new AudioContext();
      const preview = ctx.createGain();
      preview.connect(ctx.destination);
      graph.current = { ctx, preview, record: ctx.createMediaStreamDestination(), nodes: new Map() };
      for (const el of elements.current.values()) attach(el);
    }
    if (graph.current.ctx.state === 'suspended') void graph.current.ctx.resume().catch(() => {});
    return graph.current;
  }, []);

  useEffect(
    () => () => {
      void graph.current?.ctx.close().catch(() => {});
      graph.current = null;
    },
    []
  );

  const refCallbacks = useRef(new Map<string, (el: HTMLMediaElement | null) => void>());
  const refFor = (id: string) => {
    let cb = refCallbacks.current.get(id);
    if (!cb) {
      cb = (el) => {
        if (el) {
          elements.current.set(id, el);
          attach(el);
        } else elements.current.delete(id);
      };
      refCallbacks.current.set(id, cb);
    }
    return cb;
  };

  /** Puts every player at the right spot for time t, plays or pauses it, and sets its loudness. */
  const sync = useCallback((t: number, playing: boolean) => {
    const { videoClips: vClips, audioClips: aClips, sortedCaptions: caps, project: p, opts: o } = latest.current;
    const g = graph.current;
    const speaking = isSpeakingAt(caps, t);
    if (g) g.preview.gain.setTargetAtTime(o.previewMuted ? 0 : 1, g.ctx.currentTime, 0.02);

    for (const [id, el] of elements.current) {
      const isVideo = el instanceof HTMLVideoElement;
      const vClip = isVideo ? clipAt(vClips.filter((c) => c.mediaId === id), t) : null;
      const aClip = clipAt(aClips.filter((c) => c.mediaId === id), t);
      const clip: VideoClip | AudioClip | null = vClip ?? aClip;
      let gain = 0;
      if (clip) {
        const want = mediaTimeAt(clip, t);
        const drift = Math.abs(el.currentTime - want);
        if (playing) {
          if (el.paused) {
            if (drift > 0.05) el.currentTime = want;
            void el.play().catch(() => {});
          } else if (drift > 0.3) el.currentTime = want;
        } else {
          if (!el.paused) el.pause();
          if (drift > 0.03) el.currentTime = want;
        }
        gain = vClip ? videoClipGainAt(vClip, p.layers) : audioClipGainAt(aClip!, t, p.layers, speaking);
      } else {
        if (!el.paused) el.pause();
        // Get the next clip of this file ready so it starts without a stall
        const next = [...vClips, ...aClips]
          .filter((c) => c.mediaId === id && c.start > t && c.start - t < 1.5)
          .sort((a, b) => a.start - b.start)[0];
        if (next && Math.abs(el.currentTime - next.inPoint) > 0.05 && !el.seeking) el.currentTime = next.inPoint;
      }
      const node = g?.nodes.get(el);
      if (node) node.gain.setTargetAtTime(gain, g!.ctx.currentTime, 0.06);
      else {
        el.volume = Math.max(0, Math.min(1, gain));
        el.muted = o.previewMuted || gain === 0;
      }
    }
  }, []);

  /** While playing, the playing footage is the clock (keeps lips and captions in step). */
  const clockFrom = useCallback((t: number): number | null => {
    const clip = clipAt(latest.current.videoClips, t);
    if (!clip) return null;
    const el = elements.current.get(clip.mediaId);
    if (!el || el.paused || el.readyState < 2 || el.seeking) return null;
    const derived = clip.start + (el.currentTime - clip.inPoint);
    return Math.abs(derived - t) < 0.3 && derived < clipEnd(clip) ? derived : null;
  }, []);

  /** What picture to draw at time t (null = nothing on the Video layer there). */
  const visualAt = useCallback((t: number): Visual | null => {
    const clip = clipAt(latest.current.videoClips, t);
    if (!clip) return null;
    const m = latest.current.mediaById.get(clip.mediaId);
    if (m?.kind === 'image') {
      const img = images.current.get(clip.mediaId);
      return img && img.complete && img.naturalWidth ? { source: img, width: img.naturalWidth, height: img.naturalHeight } : null;
    }
    const el = elements.current.get(clip.mediaId) as HTMLVideoElement | undefined;
    if (!el || el.readyState < 2 || !el.videoWidth) return null;
    return { source: el, width: el.videoWidth, height: el.videoHeight };
  }, []);

  const pauseAll = useCallback(() => {
    for (const el of elements.current.values()) if (!el.paused) el.pause();
  }, []);

  /** The mixed sound for Save Video (starts the mix if needed). */
  const recordingStream = useCallback((): MediaStream | null => ensureAudio()?.record.stream ?? null, [ensureAudio]);

  const players = (
    <>
      {usedMedia.map((m: MediaItem) =>
        m.kind === 'video' ? (
          <video
            key={m.id}
            ref={refFor(m.id) as React.Ref<HTMLVideoElement>}
            src={m.url}
            preload="auto"
            playsInline
            onLoadedMetadata={m.id === MAIN_MEDIA_ID ? (e) => opts.onMainMetadata?.(e.currentTarget) : undefined}
            onSeeked={opts.onFrameReady}
            onLoadedData={opts.onFrameReady}
            className="hidden"
          />
        ) : m.kind === 'audio' ? (
          <audio key={m.id} ref={refFor(m.id) as React.Ref<HTMLAudioElement>} src={m.url} preload="auto" className="hidden" />
        ) : null
      )}
    </>
  );

  return {
    media,
    videoClips,
    audioClips,
    hasPicture: videoClips.length > 0,
    players,
    sync,
    clockFrom,
    visualAt,
    ensureAudio,
    pauseAll,
    recordingStream,
  };
}

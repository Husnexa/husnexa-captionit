import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import type { AudioClip, CaptionsProject, MediaItem, TransitionType, VideoClip } from '../types/studio';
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
  transitionAt as findTransition,
  cutsOf,
  footageClipAt,
  footageGainAt,
} from '../utils/clipTimeline';
import { holdClockForSeek, shouldSeekWhilePlaying } from '../utils/playbackSync';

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
  /** Which file this picture is from and at what second of it (auto-reframe reads its track there). */
  mediaId?: string;
  mediaTime?: number;
}

/** What to draw during a transition: the clip that ends, the clip that starts, and how far along it is. */
export interface TransitionFrame {
  type: TransitionType;
  progress: number;
  from: Visual | null;
  to: Visual | null;
}

/** How many still frames (for transitions) are kept in memory. */
const MAX_STILLS = 80;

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
  /** When play() was last asked of each player (it takes a moment to really start). */
  const playAskedAt = useRef(new WeakMap<HTMLMediaElement, number>());
  const startingPlayers = useRef(new WeakSet<HTMLMediaElement>());
  /** When each player was last moved (seeked) while playing; the clock waits for it to land. */
  const seekAskedAt = useRef(new WeakMap<HTMLMediaElement, number>());
  const images = useRef(new Map<string, HTMLImageElement>());
  const graph = useRef<AudioGraph | null>(null);
  const latest = useRef({ project, videoClips, audioClips, sortedCaptions, mediaById, opts });
  latest.current = { project, videoClips, audioClips, sortedCaptions, mediaById, opts };

  // ---- Still frames: the last frame before a cut and the first frame after it ----
  // During a transition only one of the two clips is playing; the other is shown as a still.
  // A separate hidden player grabs them, so it never disturbs playback.
  const stills = useRef(new Map<string, HTMLCanvasElement>());
  const pendingStills = useRef(new Set<string>());
  const grabbers = useRef(new Map<string, { video: HTMLVideoElement; queue: Promise<void> }>());

  const stillFrame = useCallback((m: MediaItem | undefined, time: number): Visual | null => {
    if (!m) return null;
    if (m.kind === 'image') {
      const img = images.current.get(m.id);
      return img && img.complete && img.naturalWidth
        ? { source: img, width: img.naturalWidth, height: img.naturalHeight, mediaId: m.id, mediaTime: 0 }
        : null;
    }
    if (m.kind !== 'video') return null;
    const at = Math.max(0, time);
    const key = `${m.url}@${at.toFixed(2)}`;
    const ready = stills.current.get(key);
    if (ready) return { source: ready, width: ready.width, height: ready.height, mediaId: m.id, mediaTime: at };
    if (pendingStills.current.has(key)) return null;
    pendingStills.current.add(key);
    let g = grabbers.current.get(m.url);
    if (!g) {
      const video = document.createElement('video');
      video.muted = true;
      video.preload = 'auto';
      video.src = m.url;
      g = { video, queue: Promise.resolve() };
      grabbers.current.set(m.url, g);
    }
    const grabber = g;
    const waitFor = (event: string, ms: number) =>
      new Promise<void>((resolve) => {
        const done = () => {
          grabber.video.removeEventListener(event, done);
          window.clearTimeout(timer);
          resolve();
        };
        const timer = window.setTimeout(done, ms);
        grabber.video.addEventListener(event, done);
      });
    grabber.queue = grabber.queue.then(async () => {
      const v = grabber.video;
      if (v.readyState < 1) await waitFor('loadedmetadata', 15000);
      if (!v.videoWidth) {
        pendingStills.current.delete(key);
        return;
      }
      v.currentTime = Math.min(at, Math.max(0, (v.duration || at) - 0.04));
      await waitFor('seeked', 5000);
      const c = document.createElement('canvas');
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      c.getContext('2d')?.drawImage(v, 0, 0);
      stills.current.set(key, c);
      pendingStills.current.delete(key);
      if (stills.current.size > MAX_STILLS) {
        const oldest = stills.current.keys().next().value as string;
        stills.current.delete(oldest);
      }
      latest.current.opts.onFrameReady();
    });
    return null;
  }, []);

  const cutFrames = useCallback(
    (prev: VideoClip, next: VideoClip) => {
      const { mediaById: byId } = latest.current;
      return {
        // A hair inside each clip so the frame really belongs to it
        last: stillFrame(byId.get(prev.mediaId), Math.max(prev.inPoint, prev.outPoint - 0.05)),
        first: stillFrame(byId.get(next.mediaId), next.inPoint + 0.02),
      };
    },
    [stillFrame]
  );

  // Grab the frames around every cut that has a transition, before they are needed
  useEffect(() => {
    for (const cut of cutsOf(videoClips)) if (cut.next.transition) cutFrames(cut.prev, cut.next);
  }, [videoClips, cutFrames]);

  useEffect(
    () => () => {
      for (const g of grabbers.current.values()) {
        g.video.removeAttribute('src');
        g.video.load();
      }
      grabbers.current.clear();
    },
    []
  );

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

  /**
   * Puts every player at the right spot for time t, plays or pauses it, and sets its loudness.
   * `jumped` = the person moved the playhead (timeline click, slider, keys): playing players move at once.
   */
  const sync = useCallback((t: number, playing: boolean, jumped = false) => {
    const { videoClips: vClips, audioClips: aClips, sortedCaptions: caps, project: p, opts: o } = latest.current;
    const g = graph.current;
    const speaking = isSpeakingAt(caps, t);
    if (g) g.preview.gain.setTargetAtTime(o.previewMuted ? 0 : 1, g.ctx.currentTime, 0.02);

    for (const [id, el] of elements.current) {
      const isVideo = el instanceof HTMLVideoElement;
      const vClip = isVideo ? footageClipAt(vClips, id, t) : null;
      const aClip = clipAt(aClips.filter((c) => c.mediaId === id), t);
      const clip: VideoClip | AudioClip | null = vClip ?? aClip;
      let gain = 0;
      if (clip) {
        const want = mediaTimeAt(clip, t);
        const drift = Math.abs(el.currentTime - want);
        if (playing) {
          if (el.paused) {
            if (!startingPlayers.current.has(el)) {
              if (drift > 0.05) {
                el.currentTime = want;
                seekAskedAt.current.set(el, performance.now());
              }
              // Ask once and remember when; a refused start (e.g. autoplay rules) clears it so the
              // clock does not wait for a player that will not start
              startingPlayers.current.add(el);
              playAskedAt.current.set(el, performance.now());
              el.play()
                .catch(() => playAskedAt.current.set(el, 0))
                .finally(() => startingPlayers.current.delete(el));
            }
          } else if (
            shouldSeekWhilePlaying({
              drift,
              seeking: el.seeking,
              msSinceLastSeek: performance.now() - (seekAskedAt.current.get(el) ?? 0),
              force: jumped,
            })
          ) {
            el.currentTime = want;
            seekAskedAt.current.set(el, performance.now());
          }
        } else {
          if (!el.paused) el.pause();
          if (drift > 0.03) el.currentTime = want;
        }
        gain = vClip ? footageGainAt(vClips, vClip, t, p.layers) : audioClipGainAt(aClip!, t, p.layers, speaking);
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

  /** Prefer the single audible voice-over when the picture has no audible sound. */
  const clockFrom = useCallback((t: number, previous: number): number | null => {
    const { project: p, videoClips: footage, audioClips: audio, mediaById: byId } = latest.current;
    const video = clipAt(footage, previous) ?? clipAt(footage, t);
    const footageHasSound = video && byId.get(video.mediaId)?.kind === 'video' &&
      byId.get(video.mediaId)?.hasAudio !== false && footageGainAt(footage, video, t, p.layers) > 0;
    const voices = footageHasSound ? [] : audio.filter((c) =>
      c.role === 'voice' && c.start <= previous && t < clipEnd(c) && audioClipGainAt(c, t, p.layers, false) > 0
    );
    const clip = voices.length === 1 ? voices[0] : video;
    if (!clip) return null;
    const el = elements.current.get(clip.mediaId);
    if (!el) return null;
    // Just asked to play but not running yet: hold the clock instead of running ahead of the
    // picture (running ahead forces a seek, and a seek shows a blank frame)
    const asked = playAskedAt.current.get(el) ?? 0;
    const starting = performance.now() - asked < 700;
    if ((el.paused || el.readyState < 3) && starting && previous >= clip.start) return previous;
    // Just moved (a click on the timeline while playing): wait for it to land and play, or the
    // playhead runs ahead, the player is moved again, and the picture never catches up
    const moved = holdClockForSeek({
      msSinceSeek: performance.now() - (seekAskedAt.current.get(el) ?? 0),
      seeking: el.seeking,
      readyState: el.readyState,
    });
    if (moved && previous >= clip.start) return previous;
    if (el.paused || el.readyState < 2 || el.seeking) return null;
    const derived = clip.start + (el.currentTime - clip.inPoint);
    if (derived >= clipEnd(clip)) return null;
    return Math.abs(derived - t) < (starting ? 1 : 0.3) ? Math.max(previous, derived) : null;
  }, []);

  /** Is a clip on the Video layer at time t (even if its picture is not ready yet)? */
  const hasClipAt = useCallback((t: number) => !!clipAt(latest.current.videoClips, t), []);

  /** What picture to draw at time t (null = nothing on the Video layer there). */
  const visualAt = useCallback((t: number): Visual | null => {
    const clip = clipAt(latest.current.videoClips, t);
    if (!clip) return null;
    const m = latest.current.mediaById.get(clip.mediaId);
    if (m?.kind === 'image') {
      const img = images.current.get(clip.mediaId);
      return img && img.complete && img.naturalWidth
        ? { source: img, width: img.naturalWidth, height: img.naturalHeight, mediaId: clip.mediaId, mediaTime: 0 }
        : null;
    }
    const el = elements.current.get(clip.mediaId) as HTMLVideoElement | undefined;
    if (!el || el.readyState < 2 || !el.videoWidth) return null;
    // The time the player is really showing (it can trail the playhead by a frame while playing)
    return { source: el, width: el.videoWidth, height: el.videoHeight, mediaId: clip.mediaId, mediaTime: el.currentTime };
  }, []);

  /** The two pictures of a transition playing at time t, or null when none is. */
  const transitionAt = useCallback(
    (t: number): TransitionFrame | null => {
      const tr = findTransition(latest.current.videoClips, t);
      if (!tr) return null;
      const { last, first } = cutFrames(tr.cut.prev, tr.cut.next);
      const live = visualAt(t);
      const liveOk = live && !(live.source instanceof HTMLVideoElement && live.source.seeking) ? live : null;
      return t < tr.cut.at
        ? { type: tr.type, progress: tr.progress, from: liveOk ?? last, to: first }
        : { type: tr.type, progress: tr.progress, from: last, to: liveOk ?? first };
    },
    [cutFrames, visualAt]
  );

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
    transitionAt,
    hasClipAt,
    ensureAudio,
    pauseAll,
    recordingStream,
  };
}

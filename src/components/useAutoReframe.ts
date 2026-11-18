import { useCallback, useRef, useState } from 'react';
import type { BlurRegion, MediaItem, ReframeKey, VideoClip, VideoMetadata } from '../types/studio';
import { AnalysisCancelled, analyseFaces } from '../utils/faceDetect';
import {
  blurRectAt,
  buildFollowTrackFrom,
  buildReframeTrack,
  FaceSample,
  FOLLOW_FPS,
  planSamples,
  REFRAME_FPS,
  timelineSamplePlan,
  visibleWindow,
} from '../utils/reframe';

export interface FaceJob {
  kind: 'reframe' | 'follow';
  progress: number;
  label: string;
}

/**
 * Runs face finding for "Auto-reframe" (every footage file on the Video layer) and "Follow face"
 * (one blur area), with progress and Cancel. The result is written to the project through
 * `onUpdateVideoMeta`, as one change.
 */
export function useAutoReframe(opts: {
  clips: VideoClip[];
  media: MediaItem[];
  video: VideoMetadata;
  duration: number;
  frameFor: (aspect: VideoMetadata['aspect']) => { width: number; height: number };
  onUpdateVideoMeta?: (patch: Partial<VideoMetadata>) => void;
}) {
  const [job, setJob] = useState<FaceJob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cancelRef = useRef(false);
  const latest = useRef(opts);
  latest.current = opts;

  const cancel = useCallback(() => {
    cancelRef.current = true;
  }, []);

  const failed = (err: unknown) => {
    if (err instanceof AnalysisCancelled) return;
    console.warn('Face finding failed:', err);
    setError(err instanceof Error && err.message ? err.message : 'Faces could not be found in this video.');
  };

  /** Finds the faces in every footage file and stores a smooth track per file. */
  const runReframe = useCallback(async () => {
    const { clips, media, video } = latest.current;
    const byId = new Map(media.map((m) => [m.id, m]));
    const ranges = new Map<string, [number, number][]>();
    for (const c of clips) {
      const m = byId.get(c.mediaId);
      if (!m || (m.kind !== 'video' && m.kind !== 'image')) continue;
      ranges.set(c.mediaId, [...(ranges.get(c.mediaId) ?? []), [c.inPoint, c.outPoint]]);
    }
    if (!ranges.size) return;
    const plans = [...ranges].map(([id, r]) => ({ m: byId.get(id)!, times: byId.get(id)!.kind === 'image' ? [0] : planSamples(r, REFRAME_FPS) }));
    const total = plans.reduce((s, p) => s + p.times.length, 0) || 1;

    // Shape to reframe for: a portrait frame unless one that differs from the footage is chosen already
    const footage = byId.get(clips[0]?.mediaId);
    const fw = footage?.width || video.nativeWidth || video.width;
    const fh = footage?.height || video.nativeHeight || video.height;
    const sameShape = video.aspect === 'original' || (video.aspect === '16:9' && fw > fh);
    const aspect = sameShape ? (fw >= fh ? '9:16' : '1:1') : video.aspect;
    const frame = latest.current.frameFor(aspect);

    cancelRef.current = false;
    setError(null);
    setJob({ kind: 'reframe', progress: 0, label: 'Getting the face finder ready…' });
    try {
      const tracks: Record<string, ReframeKey[]> = {};
      let done = 0;
      for (const [i, p] of plans.entries()) {
        const label = plans.length > 1 ? `Finding faces (clip ${i + 1} of ${plans.length})…` : 'Finding faces…';
        setJob({ kind: 'reframe', progress: done / total, label });
        const res = await analyseFaces(p.m.url, p.m.kind as 'video' | 'image', p.times, {
          isCancelled: () => cancelRef.current,
          onProgress: (f) => setJob({ kind: 'reframe', progress: (done + f * p.times.length) / total, label }),
        });
        done += p.times.length;
        if (!res.samples.length || !res.width) continue;
        const win = visibleWindow({
          frameW: frame.width,
          frameH: frame.height,
          srcW: res.width,
          srcH: res.height,
          crop: video.crop,
          fitMode: 'cover',
          zoom: video.zoom ?? 1,
        });
        tracks[p.m.id] = buildReframeTrack(res.samples, { windowW: win.w, windowH: win.h });
      }
      if (cancelRef.current) return;
      if (!Object.keys(tracks).length) throw new Error('No picture could be read for face finding.');
      latest.current.onUpdateVideoMeta?.({
        reframe: { enabled: true, tracks },
        fitMode: 'cover',
        panX: 0,
        panY: 0,
        ...(aspect !== video.aspect ? { aspect, width: frame.width, height: frame.height } : {}),
      });
    } catch (err) {
      failed(err);
    } finally {
      setJob(null);
    }
  }, []);

  /** Makes one blur area follow the face it covers at time `at`, over the area's time range. */
  const runFollow = useCallback(async (region: BlurRegion, at: number) => {
    const { clips, media, duration } = latest.current;
    const byId = new Map(media.map((m) => [m.id, m]));
    const footage = clips.filter((c) => byId.get(c.mediaId)?.kind === 'video' || byId.get(c.mediaId)?.kind === 'image');
    const plan = timelineSamplePlan(footage, region.start ?? 0, Math.min(duration, region.end ?? duration), FOLLOW_FPS);
    const total = [...plan.values()].reduce((s, l) => s + l.length, 0);
    if (!total) return;
    const shown = blurRectAt(region, at);
    cancelRef.current = false;
    setError(null);
    setJob({ kind: 'follow', progress: 0, label: 'Getting the face finder ready…' });
    try {
      const all: FaceSample[] = [];
      let done = 0;
      for (const [mediaId, list] of plan) {
        const m = byId.get(mediaId)!;
        const res = await analyseFaces(m.url, m.kind as 'video' | 'image', list.map((s) => s.mediaTime), {
          findCuts: false,
          isCancelled: () => cancelRef.current,
          onProgress: (f) => setJob({ kind: 'follow', progress: (done + f * list.length) / total, label: 'Following the face…' }),
        });
        done += list.length;
        // Back to timeline time (a picture is looked at once and holds for its whole clip)
        list.forEach((s, i) => {
          const found = res.samples[Math.min(i, res.samples.length - 1)];
          if (found) all.push({ t: s.t, faces: found.faces });
        });
      }
      if (cancelRef.current) return;
      const track = buildFollowTrackFrom(all, { cx: shown.x + shown.w / 2, cy: shown.y + shown.h / 2 }, at);
      if (!track.length) throw new Error('No face was found under this area.');
      const regions = latest.current.video.blurRegions ?? [];
      latest.current.onUpdateVideoMeta?.({
        blurRegions: regions.map((r) => (r.id === region.id ? { ...r, x: shown.x, y: shown.y, track } : r)),
      });
    } catch (err) {
      failed(err);
    } finally {
      setJob(null);
    }
  }, []);

  return { job, error, clearError: () => setError(null), cancel, runReframe, runFollow };
}

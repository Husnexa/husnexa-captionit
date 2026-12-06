import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Scissors,
  Trash2,
  PlusCircle,
  Maximize2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Magnet,
  Copy,
  Type,
  Smile,
  VolumeX,
  Mic,
  Music,
  AudioLines,
  Blend,
  Droplets,
  Undo2,
  Redo2,
  ArrowLeftToLine,
} from 'lucide-react';
import { AudioClip, BlurRegion, Caption, EmojiSegment, LayerSettings, MediaItem, OverlayConfig, VideoClip, Word } from '../types/studio';
import { TITLE_MIN_S, titleEnd } from '../utils/titleCard';
import { captionNeedsCheck } from './CaptionEditorPanel';
import { mergeCaptionWithNext } from '../utils/urduSegmenter';
import {
  clamp,
  computeDrag,
  DragMode,
  duplicateAfter,
  findActiveIndex,
  formatTick,
  itemKey,
  itemsInRange,
  MAX_ZOOM,
  parseItemKey,
  pickTickStep,
  retimeCaption,
  rippleDeleteBlocks,
  round2,
  shiftBlurTrack,
  sliderToZoom,
  TimedItem,
  TrackId,
  Tracks,
  zoomToSlider,
  dragWordBoundary,
  setWordBoundary,
} from '../utils/timelineMath';
import {
  clipEnd,
  cutsOf,
  DEFAULT_DUCK_LEVEL,
  DEFAULT_TRANSITION_SECONDS,
  effectiveTransitionSeconds,
  MIN_TRANSITION_SECONDS,
  previousAtCut,
  retimeClip,
  setClipTransition,
  splitClip,
  transitionLimit,
  transitionOnAllCuts,
  TRANSITIONS,
  trimLimits,
} from '../utils/clipTimeline';
import type { ClipTransition, TransitionType } from '../types/studio';

export interface TimelinePatch {
  captions?: Caption[];
  customCaptions?: Caption[];
  emojiSegments?: EmojiSegment[];
  layers?: LayerSettings;
  clips?: VideoClip[];
  audioClips?: AudioClip[];
  media?: MediaItem[];
  blurRegions?: BlurRegion[];
  overlay?: Partial<OverlayConfig>;
}

interface TimelineScrubberProps {
  jobId?: string;
  duration: number;
  currentTime: number;
  isPlaying?: boolean;
  captions: Caption[];
  customCaptions?: Caption[];
  emojiSegments: EmojiSegment[];
  layers?: LayerSettings;
  /** Every file in the project (with the uploaded clip as "main"). */
  media: MediaItem[];
  videoClips: VideoClip[];
  audioClips: AudioClip[];
  blurRegions?: BlurRegion[];
  overlay?: OverlayConfig;
  onSeek: (timeSec: number) => void;
  /** One change to the timeline (as one undo step). */
  onUpdateTimeline: (patch: TimelinePatch) => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  /** Context-aware inspector auto-switching on timeline track selection */
  onSelectTrack?: (track: TrackId) => void;
  /** "+ Add" under the tracks: start a blur area, title card, custom caption, or add a voice-over / music (Media tab). */
  onAddTrack?: (track: 'blur' | 'title' | 'custom' | 'voc' | 'mus') => void;
}

type RowId = 'title' | 'custom' | 'cap' | 'emo' | 'blur' | 'vid' | 'aud' | 'voc' | 'mus';
const ROWS: RowId[] = ['title', 'custom', 'cap', 'emo', 'blur', 'vid', 'aud', 'voc', 'mus'];
const DEFAULT_ROW_H: Record<RowId, number> = { title: 28, custom: 34, cap: 50, emo: 28, blur: 28, vid: 44, aud: 30, voc: 34, mus: 34 };
const CLIP_TRACKS: TrackId[] = ['vid', 'voc', 'mus'];
const RULER_H = 24;

const MIN_LEN = 0.3;
const MIN_BODY_H = 96;
const MAX_BODY_H = 520;
function defaultBodyHeight(): number {
  try {
    return window.innerHeight < 820 ? 150 : 240;
  } catch {
    return 200;
  }
}
const HEIGHT_KEY = 'ucs.timeline.height';
const COLLAPSED_KEY = 'ucs.timeline.collapsed';
const SNAP_KEY = 'ucs.timeline.snap';

function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeStored(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {}
}

const READABLE_BLOCK_PX = 110;
const MIN_VISIBLE_SEC = 20;

const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

/* ------------------------------------------------------------------ */
/* Frame strips (one per video file, made in the browser)               */
/* ------------------------------------------------------------------ */

interface Filmstrip {
  sprite: HTMLCanvasElement;
  count: number;
  done: number;
  duration: number;
  tileW: number;
  tileH: number;
  listeners: Set<() => void>;
  cancelled: boolean;
}
const filmCache = new Map<string, Filmstrip>();

function waitFor(el: HTMLMediaElement, event: string, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      el.removeEventListener(event, done);
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(done, ms);
    el.addEventListener(event, done);
  });
}

async function buildFilmstrip(url: string, film: Filmstrip) {
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  video.src = url;
  await waitFor(video, 'loadeddata', 15000);
  if (!video.videoWidth || film.cancelled) return;
  film.tileH = 54;
  film.tileW = Math.max(24, Math.round((54 * video.videoWidth) / video.videoHeight));
  film.sprite.width = film.tileW * film.count;
  film.sprite.height = film.tileH;
  const ctx = film.sprite.getContext('2d');
  if (!ctx) return;
  for (let i = 0; i < film.count; i++) {
    if (film.cancelled) break;
    video.currentTime = Math.min(film.duration - 0.05, ((i + 0.5) * film.duration) / film.count);
    await waitFor(video, 'seeked', 4000);
    ctx.drawImage(video, i * film.tileW, 0, film.tileW, film.tileH);
    film.done = i + 1;
    if (film.done % 4 === 0 || film.done === film.count) film.listeners.forEach((fn) => fn());
  }
  video.removeAttribute('src');
  video.load();
}

function getFilmstrip(url: string, duration: number): Filmstrip {
  let f = filmCache.get(url);
  if (f) return f;
  f = {
    sprite: document.createElement('canvas'),
    count: Math.round(clamp(duration / 2, 6, 100)),
    done: 0,
    duration,
    tileW: 96,
    tileH: 54,
    listeners: new Set(),
    cancelled: false,
  };
  filmCache.set(url, f);
  if (filmCache.size > 12) {
    const oldest = filmCache.keys().next().value as string;
    const old = filmCache.get(oldest);
    if (old && old !== f) old.cancelled = true;
    filmCache.delete(oldest);
  }
  void buildFilmstrip(url, f).catch(() => {});
  return f;
}

/** Frame strips for the given video files; `version` changes as they fill in. */
function useFilmstrips(videos: MediaItem[]): { strips: Map<string, Filmstrip>; version: number } {
  const [version, setVersion] = useState(0);
  const key = videos.map((m) => m.url).join('|');
  const strips = useMemo(() => {
    const map = new Map<string, Filmstrip>();
    if (typeof document === 'undefined') return map;
    for (const m of videos) if (m.duration > 0) map.set(m.id, getFilmstrip(m.url, m.duration));
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    const fn = () => setVersion((v) => v + 1);
    for (const s of strips.values()) s.listeners.add(fn);
    return () => {
      for (const s of strips.values()) s.listeners.delete(fn);
    };
  }, [strips]);
  return { strips, version };
}

/* ---------------- Loudness of each sound file ---------------- */

const peaksCache = new Map<string, Promise<Uint8Array | null>>();
function loadPeaks(file: string): Promise<Uint8Array | null> {
  let p = peaksCache.get(file);
  if (!p) {
    p = fetch(`/api/media-waveform/${encodeURIComponent(file)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => (Array.isArray(data?.peaks) && data.peaks.length > 0 ? Uint8Array.from(data.peaks) : null))
      .catch(() => null);
    peaksCache.set(file, p);
  }
  return p;
}
const PEAKS_PER_SECOND = 100;

function usePeaks(media: MediaItem[]): Map<string, Uint8Array> {
  const [peaks, setPeaks] = useState<Map<string, Uint8Array>>(() => new Map());
  const key = media.map((m) => m.file).join('|');
  useEffect(() => {
    let cancelled = false;
    for (const m of media) {
      if (peaks.has(m.id)) continue;
      void loadPeaks(m.file).then((p) => {
        if (!cancelled && p) setPeaks((prev) => new Map(prev).set(m.id, p));
      });
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return peaks;
}

/* ------------------------------------------------------------------ */
/* Blocks (memoised so playback and dragging only redraw what changed)   */
/* ------------------------------------------------------------------ */

interface BlockApi {
  down: (e: React.PointerEvent<HTMLElement>, track: TrackId, id: string, mode: DragMode) => void;
  tickDown: (e: React.PointerEvent<HTMLElement>, capId: string, idx: number) => void;
}

interface BlockProps {
  track: TrackId;
  id: string;
  start: number;
  end: number;
  pxPerSec: number;
  selected: boolean;
  active: boolean;
  locked: boolean;
  hidden: boolean;
  rough: boolean;
  label: string;
  title: string;
  words?: Word[];
  origStart: number;
  origEnd: number;
  wordDragIdx: number;
  wordDragT: number;
  api: BlockApi;
}

const TONES: Record<TrackId, { base: string; active: string; selected: string }> = {
  cap: {
    base: 'bg-sky-500/20 border-sky-500/50 text-sky-100 hover:bg-sky-500/30',
    active: 'bg-amber-500/25 border-amber-400 text-amber-100',
    selected: 'bg-amber-500/35 border-amber-300 text-amber-50 ring-1 ring-amber-300 z-10',
  },
  custom: {
    base: 'bg-violet-500/20 border-violet-500/50 text-violet-100 hover:bg-violet-500/30',
    active: 'bg-violet-500/35 border-violet-300 text-violet-50',
    selected: 'bg-violet-500/45 border-amber-300 text-violet-50 ring-2 ring-amber-300 z-10',
  },
  emo: {
    base: 'bg-emerald-500/10 border-emerald-500/40 hover:bg-emerald-500/20',
    active: 'bg-emerald-500/30 border-emerald-400',
    selected: 'bg-emerald-500/35 border-emerald-300 ring-1 ring-emerald-300 z-10',
  },
  blur: {
    base: 'bg-cyan-500/20 border-cyan-400/60 text-cyan-100 hover:bg-cyan-500/30',
    active: 'bg-cyan-500/35 border-cyan-300 text-cyan-50',
    selected: 'bg-cyan-500/40 border-amber-300 text-cyan-50 ring-2 ring-amber-300 z-10',
  },
  title: {
    base: 'bg-amber-500/20 border-amber-400/60 text-amber-100 hover:bg-amber-500/30',
    active: 'bg-amber-500/35 border-amber-300 text-amber-50',
    selected: 'bg-amber-500/45 border-amber-200 text-amber-50 ring-2 ring-amber-300 z-10',
  },
  vid: {
    base: 'bg-transparent border-violet-400/60 text-ink hover:border-violet-300',
    active: 'bg-transparent border-violet-300 text-ink',
    selected: 'bg-violet-500/10 border-amber-300 text-ink ring-2 ring-amber-300 z-10',
  },
  voc: {
    base: 'bg-rose-500/10 border-rose-400/50 text-rose-100 hover:bg-rose-500/20',
    active: 'bg-rose-500/20 border-rose-300 text-rose-50',
    selected: 'bg-rose-500/25 border-amber-300 text-rose-50 ring-2 ring-amber-300 z-10',
  },
  mus: {
    base: 'bg-fuchsia-500/10 border-fuchsia-400/50 text-fuchsia-100 hover:bg-fuchsia-500/20',
    active: 'bg-fuchsia-500/20 border-fuchsia-300 text-fuchsia-50',
    selected: 'bg-fuchsia-500/25 border-amber-300 text-fuchsia-50 ring-2 ring-amber-300 z-10',
  },
};

const Block = memo(function Block(p: BlockProps) {
  const width = Math.max(8, (p.end - p.start) * p.pxPerSec);
  const isCap = p.track === 'cap';
  const isClip = p.track === 'vid' || p.track === 'voc' || p.track === 'mus';
  const tones = TONES[p.track];
  const tone = p.selected ? tones.selected : p.active ? tones.active : isCap && p.rough
    ? 'bg-amber-500/10 border-amber-400/70 border-dashed text-amber-100 hover:bg-amber-500/20'
    : tones.base;
  return (
    <div
      style={{ left: p.start * p.pxPerSec, width }}
      title={p.title}
      onPointerDown={(e) => p.api.down(e, p.track, p.id, 'move')}
      className={`absolute top-1 bottom-1 rounded-md border touch-none overflow-hidden flex items-center ${tone} ${
        p.locked ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'
      } ${p.hidden ? 'opacity-40' : ''} ${isCap || isClip ? '' : 'justify-center'}`}
    >
      {/* CapCut Left Trim Bracket */}
      {!p.locked && (
        <div
          onPointerDown={(e) => p.api.down(e, p.track, p.id, 'left')}
          className={`absolute top-0 bottom-0 left-0 z-20 flex items-center justify-center cursor-ew-resize transition-opacity ${
            p.selected
              ? 'w-3 bg-amber-400 text-slate-950 shadow-md rounded-l-[5px]'
              : 'w-2 hover:w-2.5 bg-ink/10 hover:bg-amber-400/80 rounded-l-[5px]'
          }`}
          title="Drag to trim start"
        >
          {p.selected && (
            <div className="flex flex-col gap-0.5 pointer-events-none opacity-80" aria-hidden="true">
              <span className="w-1 h-1 rounded-full bg-slate-950" />
              <span className="w-1 h-1 rounded-full bg-slate-950" />
            </div>
          )}
        </div>
      )}
      {isCap &&
        !p.locked &&
        p.words &&
        p.words.length > 1 &&
        width > 70 &&
        p.words.slice(1).map((w, wi) => {
          const idx = wi + 1;
          const t = p.wordDragIdx === idx ? p.wordDragT : w.start;
          return (
            <span
              key={`tick-${wi}`}
              title="Drag to move the boundary between these two words"
              onPointerDown={(e) => p.api.tickDown(e, p.id, idx)}
              style={{ left: `${clamp(((t - p.origStart) / Math.max(0.01, p.origEnd - p.origStart)) * 100, 0, 100)}%` }}
              className="absolute top-0 bottom-0 z-[5] -ml-1.5 w-3 cursor-col-resize touch-none"
            >
              <span aria-hidden="true" className="absolute left-1/2 top-1 bottom-1 w-px bg-ink/25 pointer-events-none" />
            </span>
          );
        })}
      {isCap ? (
        width >= 44 ? (
          <span className="relative font-urdu text-[14px] leading-6 truncate w-full px-3 text-right pointer-events-none drop-shadow" dir="rtl" lang="ur">
            {p.label}
          </span>
        ) : (
          <span className="w-full text-center text-[11px] text-sky-200/70 pointer-events-none">…</span>
        )
      ) : isClip ? (
        width >= 40 && (
          <span className="absolute left-3.5 top-0.5 max-w-[calc(100%-1.75rem)] truncate rounded bg-slate-950/65 px-1 text-[11px] font-medium pointer-events-none">
            {p.label}
          </span>
        )
      ) : (
        <span className="text-xs truncate pointer-events-none">{p.label}</span>
      )}
      {/* CapCut Right Trim Bracket */}
      {!p.locked && (
        <div
          onPointerDown={(e) => p.api.down(e, p.track, p.id, 'right')}
          className={`absolute top-0 bottom-0 right-0 z-20 flex items-center justify-center cursor-ew-resize transition-opacity ${
            p.selected
              ? 'w-3 bg-amber-400 text-slate-950 shadow-md rounded-r-[5px]'
              : 'w-2 hover:w-2.5 bg-ink/10 hover:bg-amber-400/80 rounded-r-[5px]'
          }`}
          title="Drag to trim end"
        >
          {p.selected && (
            <div className="flex flex-col gap-0.5 pointer-events-none opacity-80" aria-hidden="true">
              <span className="w-1 h-1 rounded-full bg-slate-950" />
              <span className="w-1 h-1 rounded-full bg-slate-950" />
            </div>
          )}
        </div>
      )}
    </div>
  );
});

/* ------------------------------------------------------------------ */
/* Timeline                                                             */
/* ------------------------------------------------------------------ */

type Drag =
  | {
      type: 'block';
      track: TrackId;
      id: string;
      mode: DragMode;
      startX: number;
      startScroll: number;
      moved: boolean;
      collapseOnClick: boolean;
    }
  | { type: 'tick'; capId: string; idx: number }
  | { type: 'scrub' }
  | { type: 'marquee'; startT: number; startY: number; startX: number; moved: boolean; base: Set<string> };

const TRACK_ROW: Record<TrackId, RowId> = { title: 'title', custom: 'custom', cap: 'cap', emo: 'emo', blur: 'blur', vid: 'vid', voc: 'voc', mus: 'mus' };

export const TimelineScrubber: React.FC<TimelineScrubberProps> = ({
  jobId,
  duration,
  currentTime,
  isPlaying = false,
  captions,
  customCaptions = [],
  emojiSegments,
  layers,
  media,
  videoClips,
  audioClips,
  blurRegions = [],
  overlay,
  onSeek,
  onUpdateTimeline,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onSelectTrack,
  onAddTrack,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<Drag | null>(null);

  const safeDuration = Math.max(1, duration);
  const [containerWidth, setContainerWidth] = useState(1000);
  const compact = containerWidth < 640;
  const HEADER_W = compact ? 44 : 156;
  const viewWidth = Math.max(160, containerWidth - HEADER_W);

  const [zoom, setZoom] = useState(1);
  const [scrollX, setScrollX] = useState(0);
  const [selection, setSelection] = useState<Set<string>>(() => new Set());
  const [draft, setDraft] = useState<Map<string, { start: number; end: number }> | null>(null);
  const [snapAt, setSnapAt] = useState<number | null>(null);
  const [snapOn, setSnapOn] = useState<boolean>(() => readStored(SNAP_KEY) !== '0');
  const [hoverT, setHoverT] = useState<number | null>(null);
  const [marquee, setMarquee] = useState<{ t0: number; t1: number; y0: number; y1: number } | null>(null);
  const rowH = DEFAULT_ROW_H;
  const [bodyHeight, setBodyHeight] = useState<number>(() => {
    const stored = Number(readStored(HEIGHT_KEY));
    return Number.isFinite(stored) && stored >= MIN_BODY_H ? Math.min(MAX_BODY_H, stored) : defaultBodyHeight();
  });
  const [collapsed, setCollapsed] = useState<boolean>(
    () => captions.length === 0 && videoClips.length === 0 && readStored(COLLAPSED_KEY) === '1'
  );
  const resizeRef = useRef<{ startY: number; startH: number } | null>(null);
  const [wordDrag, setWordDrag] = useState<{ capId: string; idx: number; t: number } | null>(null);

  const titleLayer = layers?.title ?? {};
  const customLayer = layers?.customCaptions ?? {};
  const capLayer = layers?.captions ?? {};
  const emoLayer = layers?.emojis ?? {};
  const blurLayer: { hidden?: boolean; locked?: boolean } = (layers as any)?.blur ?? {};
  const audioLayer = layers?.audio ?? {};
  const vidLayer = layers?.video ?? {};
  const vocLayer = layers?.voice ?? {};
  const musLayer = layers?.music ?? {};
  const isLocked = useCallback(
    (track: TrackId) =>
      track === 'title'
        ? !!layers?.title?.locked
        : track === 'custom'
          ? !!layers?.customCaptions?.locked
          : track === 'cap'
            ? !!layers?.captions?.locked
        : track === 'emo'
        ? !!layers?.emojis?.locked
        : track === 'blur'
        ? !!(layers as any)?.blur?.locked
        : track === 'vid'
        ? !!layers?.video?.locked
        : track === 'voc'
        ? !!layers?.voice?.locked
        : track === 'mus'
        ? !!layers?.music?.locked
        : false,
    [layers]
  );

  const setLayer = (patch: LayerSettings) => {
    const next: LayerSettings = { ...(layers || {}) };
    for (const key of Object.keys(patch) as (keyof LayerSettings)[]) {
      (next as any)[key] = { ...((layers as any)?.[key] || {}), ...(patch as any)[key] };
    }
    onUpdateTimeline({ layers: next });
  };

  // ---- Media lookups, waveforms and frame strips ------------------------
  const mediaById = useMemo(() => new Map(media.map((m) => [m.id, m])), [media]);
  const usedVideoMedia = useMemo(() => {
    const ids = new Set(videoClips.map((c) => c.mediaId));
    return media.filter((m) => ids.has(m.id) && m.kind === 'video');
  }, [media, videoClips]);
  const soundMedia = useMemo(() => {
    const ids = new Set([...videoClips, ...audioClips].map((c) => c.mediaId));
    return media.filter((m) => ids.has(m.id) && m.kind !== 'image' && m.hasAudio !== false);
  }, [media, videoClips, audioClips]);
  const { strips, version: filmVersion } = useFilmstrips(usedVideoMedia);
  const peaks = usePeaks(soundMedia);
  const canvasRefs = useRef<Partial<Record<RowId, HTMLCanvasElement | null>>>({});
  const [picTick, setPicTick] = useState(0);

  useEffect(() => writeStored(COLLAPSED_KEY, collapsed ? '1' : '0'), [collapsed]);
  useEffect(() => writeStored(SNAP_KEY, snapOn ? '1' : '0'), [snapOn]);
  useEffect(() => {
    if (captions.length > 0 || videoClips.length > 0) setCollapsed(false);
  }, [captions.length, videoClips.length]);

  const onResizeDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeRef.current = { startY: e.clientY, startH: bodyHeight };
    if (collapsed) setCollapsed(false);
  };
  const onResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = resizeRef.current;
    if (!r) return;
    setBodyHeight(clamp(r.startH + (r.startY - e.clientY), MIN_BODY_H, MAX_BODY_H));
  };
  const onResizeUp = () => {
    resizeRef.current = null;
    writeStored(HEIGHT_KEY, String(bodyHeight));
  };

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => setContainerWidth(Math.max(240, el.clientWidth));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pxPerSec = (viewWidth / safeDuration) * zoom;
  const contentWidth = Math.max(viewWidth, safeDuration * pxPerSec);

  // ---- Tracks -------------------------------------------------------------
  const sortedCaps = useMemo(() => [...captions].sort((a, b) => a.start - b.start), [captions]);
  const sortedCustom = useMemo(() => [...customCaptions].sort((a, b) => a.start - b.start), [customCaptions]);
  const sortedEmos = useMemo(() => [...emojiSegments].sort((a, b) => a.start - b.start), [emojiSegments]);
  const sortedBlurs = useMemo<TimedItem[]>(
    () =>
      blurRegions.map((b) => ({
        id: b.id,
        start: typeof b.start === 'number' ? b.start : 0,
        end: typeof b.end === 'number' ? b.end : safeDuration,
      })).sort((a, b) => a.start - b.start),
    [blurRegions, safeDuration]
  );
  const clipItems = useCallback(
    (list: (VideoClip | AudioClip)[]): TimedItem[] =>
      [...list]
        .sort((a, b) => a.start - b.start)
        .map((c) => ({ id: c.id, start: c.start, end: round2(clipEnd(c)), ...trimLimits(c, mediaById.get(c.mediaId)) })),
    [mediaById]
  );
  const voiceClips = useMemo(() => audioClips.filter((c) => c.role === 'voice'), [audioClips]);
  const musicClips = useMemo(() => audioClips.filter((c) => c.role === 'music'), [audioClips]);
  const titleItems = useMemo<TimedItem[]>(() => {
    if (!overlay?.titleCard) return [];
    const start = Math.max(0, Math.min(safeDuration - 0.5, overlay.titleStart ?? 0));
    const end = Math.max(start + 0.5, titleEnd(overlay, safeDuration));
    return [{ id: 'opening-title', start, end }];
  }, [overlay, safeDuration]);
  const tracks = useMemo<Tracks>(
    () => ({
      title: titleItems,
      custom: sortedCustom,
      cap: sortedCaps,
      emo: sortedEmos,
      blur: sortedBlurs,
      vid: clipItems(videoClips),
      voc: clipItems(voiceClips),
      mus: clipItems(musicClips),
    }),
    [titleItems, sortedCustom, sortedCaps, sortedEmos, sortedBlurs, clipItems, videoClips, voiceClips, musicClips]
  );
  const activeId = (track: TrackId) => {
    const list = tracks[track] ?? [];
    const i = findActiveIndex(list, currentTime);
    return i >= 0 ? list[i].id : null;
  };
  const activeCapIdx = findActiveIndex(sortedCaps, currentTime);
  const roughIds = useMemo(() => new Set(captions.filter((c) => captionNeedsCheck(c)).map((c) => c.id)), [captions]);

  // Drop selected blocks that no longer exist
  useEffect(() => {
    setSelection((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set(
        [...prev].filter((k) => {
          const { track, id } = parseItemKey(k);
          return (tracks[track] ?? []).some((x) => x.id === id);
        })
      );
      return next.size === prev.size ? prev : next;
    });
  }, [tracks]);

  // ---- Scrolling and zoom ----------------------------------------------
  const onScroll = () => {
    const el = scrollRef.current;
    if (el && el.scrollLeft !== scrollX) setScrollX(el.scrollLeft);
  };
  // Zooming out can pull the scroll back without a scroll event; re-read it so the
  // frame strip and waveforms are drawn for what is really on screen.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && el.scrollLeft !== scrollX) setScrollX(el.scrollLeft);
  });

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || zoom <= 1 || dragRef.current) return;
    const x = currentTime * pxPerSec;
    const margin = 60;
    if (x < el.scrollLeft + margin || x > el.scrollLeft + viewWidth - margin) {
      el.scrollLeft = Math.max(0, x - viewWidth * (isPlaying ? 0.15 : 0.5));
    }
  }, [currentTime, pxPerSec, zoom, isPlaying, viewWidth]);

  const timeFromClientX = useCallback(
    (clientX: number) => {
      const el = scrollRef.current;
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      const x = clientX - rect.left - HEADER_W + el.scrollLeft;
      return round2(clamp(x / pxPerSec, 0, safeDuration));
    },
    [pxPerSec, safeDuration, HEADER_W]
  );

  const zoomAround = useCallback(
    (nextZoom: number, anchorTime: number, anchorOffsetPx: number) => {
      const z = clamp(nextZoom, 1, MAX_ZOOM);
      setZoom(z);
      requestAnimationFrame(() => {
        const el = scrollRef.current;
        if (!el) return;
        const newPps = (Math.max(160, el.clientWidth - HEADER_W) / safeDuration) * z;
        el.scrollLeft = Math.max(0, anchorTime * newPps - anchorOffsetPx);
        setScrollX(el.scrollLeft);
      });
    },
    [safeDuration, HEADER_W]
  );

  const autoZoomedForRef = useRef<string | null>(null);
  useEffect(() => {
    const key = jobId ?? '';
    if (autoZoomedForRef.current === key || captions.length === 0 || viewWidth <= 200) return;
    autoZoomedForRef.current = key;
    const lengths = captions
      .map((c) => c.end - c.start)
      .filter((len) => Number.isFinite(len) && len > 0.05)
      .sort((a, b) => a - b);
    if (lengths.length === 0) return;
    const typical = Math.max(0.8, lengths[Math.floor(lengths.length / 2)]);
    const maxAutoZoom = Math.max(1, safeDuration / MIN_VISIBLE_SEC);
    const nextZoom = clamp(((READABLE_BLOCK_PX / typical) * safeDuration) / viewWidth, 1, Math.min(MAX_ZOOM, maxAutoZoom));
    if (nextZoom > 1.15) zoomAround(nextZoom, currentTime, viewWidth * 0.3);
    else setZoom(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId, captions.length, viewWidth]);

  const zoomToCentre = (z: number) => {
    const el = scrollRef.current;
    const offset = viewWidth / 2;
    const anchor = el ? (el.scrollLeft + offset) / pxPerSec : currentTime;
    zoomAround(z, anchor, offset);
  };

  const wheelRef = useRef<(e: WheelEvent) => void>(() => {});
  wheelRef.current = (e: WheelEvent) => {
    const el = scrollRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const overHeader = e.clientX - rect.left < HEADER_W;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const offset = clamp(e.clientX - rect.left - HEADER_W, 0, viewWidth);
      const anchor = (el.scrollLeft + offset) / pxPerSec;
      zoomAround(zoom * Math.exp(-e.deltaY * 0.0025), anchor, offset);
      return;
    }
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || overHeader || e.shiftKey) return;
    e.preventDefault();
    el.scrollLeft += e.deltaY;
  };
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const fn = (e: WheelEvent) => wheelRef.current(e);
    el.addEventListener('wheel', fn, { passive: false });
    return () => el.removeEventListener('wheel', fn);
  }, [collapsed]);

  // ---- Applying changes ---------------------------------------------------
  const clipPatch = (nextVideo: VideoClip[], nextAudio: AudioClip[]): TimelinePatch => ({
    clips: nextVideo,
    audioClips: nextAudio,
    media,
  });

  const applyRanges = useCallback(
    (ranges: Map<string, { start: number; end: number }>) => {
      const patch: TimelinePatch = {};
      let capChanged = false;
      const nextCaps = captions.map((c) => {
        const r = ranges.get(itemKey('cap', c.id));
        if (!r || (r.start === c.start && r.end === c.end)) return c;
        capChanged = true;
        return retimeCaption(c, r.start, r.end);
      });
      if (capChanged) patch.captions = nextCaps;
      let customChanged = false;
      const nextCustom = customCaptions.map((c) => {
        const r = ranges.get(itemKey('custom', c.id));
        if (!r || (r.start === c.start && r.end === c.end)) return c;
        customChanged = true;
        return retimeCaption(c, r.start, r.end);
      });
      if (customChanged) patch.customCaptions = nextCustom;
      let emoChanged = false;
      const nextEmos = emojiSegments.map((s) => {
        const r = ranges.get(itemKey('emo', s.id));
        if (!r || (r.start === s.start && r.end === s.end)) return s;
        emoChanged = true;
        return { ...s, start: r.start, end: r.end };
      });
      if (emoChanged) patch.emojiSegments = nextEmos;
      let blurChanged = false;
      const nextBlurs = blurRegions.map((b) => {
        const r = ranges.get(itemKey('blur', b.id));
        const curStart = typeof b.start === 'number' ? b.start : 0;
        const curEnd = typeof b.end === 'number' ? b.end : safeDuration;
        if (!r || (r.start === curStart && r.end === curEnd)) return b;
        blurChanged = true;
        // A moved (not trimmed) "Follow face" area takes its face track along in time
        const moved = Math.abs(r.end - r.start - (curEnd - curStart)) < 0.005;
        return {
          ...b,
          start: round2(r.start),
          end: round2(r.end),
          ...(moved && b.track ? { track: shiftBlurTrack(b.track, r.start - curStart) } : {}),
        };
      });
      if (blurChanged) patch.blurRegions = nextBlurs;
      if (overlay?.titleCard) {
        const r = ranges.get(itemKey('title', 'opening-title'));
        const curStart = Math.max(0, Math.min(safeDuration - 0.5, overlay.titleStart ?? 0));
        const curEnd = Math.max(curStart + 0.5, titleEnd(overlay, safeDuration));
        if (r && (r.start !== curStart || r.end !== curEnd)) {
          const moved = Math.abs(r.end - r.start - (curEnd - curStart)) < 0.005;
          patch.overlay = {
            titleStart: round2(r.start),
            ...(moved ? {} : { titleLength: 'seconds', titleSeconds: round2(Math.max(TITLE_MIN_S, r.end - r.start)) }),
          };
        }
      }
      let clipsChanged = false;
      const retime = <T extends VideoClip | AudioClip>(c: T, track: TrackId): T => {
        const r = ranges.get(itemKey(track, c.id));
        if (!r || (r.start === c.start && r.end === round2(clipEnd(c)))) return c;
        clipsChanged = true;
        return retimeClip(c, r.start, r.end, mediaById.get(c.mediaId)?.kind);
      };
      const nextVideo = videoClips.map((c) => retime(c, 'vid'));
      const nextAudio = audioClips.map((c) => retime(c, c.role === 'music' ? 'mus' : 'voc'));
      if (clipsChanged) Object.assign(patch, clipPatch(nextVideo, nextAudio));
      if (Object.keys(patch).length) onUpdateTimeline(patch);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [captions, emojiSegments, blurRegions, videoClips, audioClips, mediaById, media, safeDuration, onUpdateTimeline]
  );

  const editableSelection = useMemo(
    () => new Set([...selection].filter((k) => !isLocked(parseItemKey(k).track))),
    [selection, isLocked]
  );

  // ---- Pointer handling (one capture on the scroll area for every drag) ----
  const capture = (e: React.PointerEvent<HTMLElement>) => {
    try {
      scrollRef.current?.setPointerCapture(e.pointerId);
    } catch {}
  };

  const apiRef = useRef<BlockApi>({ down: () => {}, tickDown: () => {} });
  apiRef.current = {
    down: (e, track, id, mode) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      const key = itemKey(track, id);
      if (isLocked(track)) {
        onSeek(timeFromClientX(e.clientX));
        return;
      }
      const additive = e.shiftKey || e.ctrlKey || e.metaKey;
      let collapseOnClick = false;
      if (additive) {
        const next = new Set(selection);
        if (next.has(key)) {
          next.delete(key);
          setSelection(next);
          return;
        }
        next.add(key);
        setSelection(next);
      } else if (!selection.has(key)) {
        setSelection(new Set([key]));
        onSelectTrack?.(track);
      } else {
        collapseOnClick = selection.size > 1;
        onSelectTrack?.(track);
      }
      capture(e);
      dragRef.current = {
        type: 'block',
        track,
        id,
        mode,
        startX: e.clientX,
        startScroll: scrollRef.current?.scrollLeft ?? 0,
        moved: false,
        collapseOnClick,
      };
    },
    tickDown: (e, capId, idx) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      const c = captions.find((x) => x.id === capId);
      if (!c?.words?.[idx]) return;
      capture(e);
      setSelection(new Set([itemKey('cap', capId)]));
      onSelectTrack?.('cap');
      dragRef.current = { type: 'tick', capId, idx };
      setWordDrag({ capId, idx, t: c.words[idx].start });
    },
  };
  const blockApi = useMemo<BlockApi>(
    () => ({
      down: (...args) => apiRef.current.down(...args),
      tickDown: (...args) => apiRef.current.tickDown(...args),
    }),
    []
  );

  const contentY = (clientY: number) => {
    const el = scrollRef.current;
    if (!el) return 0;
    return clientY - el.getBoundingClientRect().top + el.scrollTop;
  };
  /** Blur, Voice-over and Music rows only show when they have something; "+ Add" brings them in. */
  const hiddenRows = useMemo(() => {
    const out = new Set<RowId>();
    if (!overlay?.titleCard) out.add('title');
    if (customCaptions.length === 0) out.add('custom');
    if (blurRegions.length === 0) out.add('blur');
    if (voiceClips.length === 0) out.add('voc');
    if (musicClips.length === 0) out.add('mus');
    return out;
  }, [overlay?.titleCard, customCaptions.length, blurRegions.length, voiceClips.length, musicClips.length]);

  const rowSpans = useMemo(() => {
    let y = RULER_H;
    const out = {} as Record<RowId, { top: number; bottom: number }>;
    for (const r of ROWS) {
      const h = hiddenRows.has(r) ? 0 : rowH[r];
      out[r] = { top: y, bottom: y + h };
      y += h;
    }
    return out;
  }, [rowH, hiddenRows]);

  const onTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    capture(e);
    const clickT = timeFromClientX(e.clientX);
    onSeek(clickT);
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    dragRef.current = {
      type: 'marquee',
      startT: clickT,
      startY: contentY(e.clientY),
      startX: e.clientX,
      moved: false,
      base: additive ? new Set(selection) : new Set(),
    };
  };

  const onRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    capture(e);
    dragRef.current = { type: 'scrub' };
    onSeek(timeFromClientX(e.clientX));
  };

  const edgeScroll = (clientX: number) => {
    const el = scrollRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const left = rect.left + HEADER_W;
    if (clientX < left + 24) el.scrollLeft -= 18;
    else if (clientX > rect.right - 24) el.scrollLeft += 18;
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) {
      const el = scrollRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const overTrack = e.clientX - rect.left > HEADER_W && e.clientY - rect.top > 0;
      const t = overTrack ? timeFromClientX(e.clientX) : null;
      if (t !== hoverT) setHoverT(t);
      return;
    }
    if (hoverT !== null) setHoverT(null);

    if (drag.type === 'scrub') {
      edgeScroll(e.clientX);
      onSeek(timeFromClientX(e.clientX));
    } else if (drag.type === 'tick') {
      const c = captions.find((x) => x.id === drag.capId);
      const t = c ? dragWordBoundary(c, drag.idx, timeFromClientX(e.clientX)) : null;
      if (t !== null) setWordDrag({ capId: drag.capId, idx: drag.idx, t });
    } else if (drag.type === 'block') {
      if (!drag.moved && Math.abs(e.clientX - drag.startX) < 3) return;
      drag.moved = true;
      edgeScroll(e.clientX);
      const scrollDelta = (scrollRef.current?.scrollLeft ?? 0) - drag.startScroll;
      const delta = (e.clientX - drag.startX + scrollDelta) / pxPerSec;
      const selected = drag.mode === 'move' ? editableSelection : new Set<string>();
      const result = computeDrag({
        tracks,
        grabbed: { track: drag.track, id: drag.id },
        selected,
        mode: drag.mode,
        // Clips can run past the current end (the video gets longer); captions cannot
        duration: CLIP_TRACKS.includes(drag.track) ? safeDuration + 600 : safeDuration,
        delta,
        minLen: MIN_LEN,
        snap: snapOn !== e.altKey ? { extraTargets: [currentTime, 0], tolerance: 8 / pxPerSec } : null,
      });
      setDraft(result.ranges);
      setSnapAt(result.snapAt);
    } else if (drag.type === 'marquee') {
      if (!drag.moved && Math.abs(e.clientX - drag.startX) < 4 && Math.abs(contentY(e.clientY) - drag.startY) < 4) return;
      drag.moved = true;
      edgeScroll(e.clientX);
      const t1 = timeFromClientX(e.clientX);
      const y1 = contentY(e.clientY);
      const lo = Math.min(drag.startY, y1);
      const hi = Math.max(drag.startY, y1);
      const touched: Tracks = {};
      for (const track of Object.keys(TRACK_ROW) as TrackId[]) {
        const span = rowSpans[TRACK_ROW[track]];
        if (span.bottom > lo && span.top < hi && !isLocked(track)) touched[track] = tracks[track];
      }
      const next = new Set(drag.base);
      for (const k of itemsInRange(touched, drag.startT, t1)) next.add(k);
      setSelection(next);
      setMarquee({ t0: drag.startT, t1, y0: lo, y1: hi });
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;
    if (drag.type === 'tick') {
      const d = wordDrag;
      setWordDrag(null);
      if (!d) return;
      const next = setWordBoundary(captions, d.capId, d.idx, d.t);
      if (next !== captions) onUpdateTimeline({ captions: next });
    } else if (drag.type === 'block') {
      const ranges = draft;
      setDraft(null);
      setSnapAt(null);
      if (!drag.moved) {
        const clickT = timeFromClientX(e.clientX);
        onSeek(clickT);
        if (drag.collapseOnClick) setSelection(new Set([itemKey(drag.track, drag.id)]));
        return;
      }
      if (ranges) applyRanges(ranges);
    } else if (drag.type === 'marquee') {
      setMarquee(null);
      if (!drag.moved) {
        if (drag.base.size === 0) setSelection(new Set());
      }
    }
  };

  // ---- Selection helpers ---------------------------------------------------
  const selectedOnly = useMemo(() => {
    if (selection.size !== 1) return null;
    return parseItemKey([...selection][0]);
  }, [selection]);
  const selectedCaption =
    selectedOnly?.track === 'cap' ? captions.find((c) => c.id === selectedOnly.id) : undefined;
  const selectedEmoji =
    selectedOnly?.track === 'emo' ? emojiSegments.find((s) => s.id === selectedOnly.id) : undefined;
  const selectedBlur =
    selectedOnly?.track === 'blur' ? blurRegions.find((b) => b.id === selectedOnly.id) : undefined;
  const selectedClip: { track: TrackId; clip: VideoClip | AudioClip } | null = useMemo(() => {
    if (!selectedOnly || !CLIP_TRACKS.includes(selectedOnly.track)) return null;
    const clip =
      selectedOnly.track === 'vid'
        ? videoClips.find((c) => c.id === selectedOnly.id)
        : audioClips.find((c) => c.id === selectedOnly.id);
    return clip ? { track: selectedOnly.track, clip } : null;
  }, [selectedOnly, videoClips, audioClips]);
  const activeCaption = activeCapIdx >= 0 ? (sortedCaps[activeCapIdx] as Caption) : undefined;

  const cuts = useMemo(() => cutsOf(videoClips), [videoClips]);

  /** Sets (or removes) the transition into a video clip. */
  const updateTransition = (clipId: string, transition: ClipTransition | null) => {
    onUpdateTimeline(clipPatch(setClipTransition(videoClips, clipId, transition), audioClips));
  };

  const updateClip = (id: string, patch: Partial<AudioClip>) => {
    onUpdateTimeline(
      clipPatch(
        videoClips.map((c) => (c.id === id ? { ...c, ...patch } : c)),
        audioClips.map((c) => (c.id === id ? { ...c, ...patch } : c))
      )
    );
  };

  // ---- Toolbar actions ---------------------------------------------------
  const captionSplitTarget =
    selectedCaption && currentTime > selectedCaption.start + MIN_LEN / 2 && currentTime < selectedCaption.end - MIN_LEN / 2
      ? selectedCaption
      : !selectedClip && activeCaption && currentTime > activeCaption.start + MIN_LEN / 2 && currentTime < activeCaption.end - MIN_LEN / 2
      ? activeCaption
      : undefined;
  const blurSplitTarget =
    selectedBlur && !blurLayer.locked && currentTime > (selectedBlur.start ?? 0) + MIN_LEN / 2 && currentTime < (selectedBlur.end ?? safeDuration) - MIN_LEN / 2
      ? selectedBlur
      : undefined;
  const clipSplit = selectedClip && !isLocked(selectedClip.track) ? splitClip(selectedClip.clip, currentTime, 'x') : null;
  const canSplit = (!!captionSplitTarget && !capLayer.locked) || !!clipSplit || !!blurSplitTarget;

  const splitAtPlayhead = useCallback(() => {
    if (selectedClip && !isLocked(selectedClip.track)) {
      const halves = splitClip(selectedClip.clip, round2(currentTime), newId('clip'));
      if (!halves) return;
      const swap = <T extends VideoClip | AudioClip>(list: T[]) =>
        list.flatMap((c) => (c.id === selectedClip.clip.id ? (halves as unknown as T[]) : [c]));
      onUpdateTimeline(clipPatch(swap(videoClips), swap(audioClips)));
      setSelection(new Set([itemKey(selectedClip.track, halves[1].id)]));
      return;
    }
    if (blurSplitTarget) {
      const t = round2(currentTime);
      const left: BlurRegion = {
        ...blurSplitTarget,
        end: t,
        track: blurSplitTarget.track?.filter((k) => k.t <= t),
      };
      const right: BlurRegion = {
        ...blurSplitTarget,
        id: newId('blur'),
        start: t,
        track: blurSplitTarget.track?.filter((k) => k.t >= t),
      };
      onUpdateTimeline({ blurRegions: blurRegions.flatMap((b) => (b.id === blurSplitTarget.id ? [left, right] : [b])) });
      setSelection(new Set([itemKey('blur', right.id)]));
      return;
    }
    const target = captionSplitTarget;
    if (!target || capLayer.locked) return;
    const t = round2(currentTime);
    const tokens = target.text.split(/\s+/).filter(Boolean);
    let n: number;
    if (target.words && target.words.length > 1) {
      n = clamp(target.words.filter((w) => (w.start + w.end) / 2 < t).length, 1, target.words.length - 1);
    } else {
      n = clamp(Math.round(((t - target.start) / (target.end - target.start)) * tokens.length), 1, Math.max(1, tokens.length - 1));
    }
    const leftTokens = tokens.slice(0, n);
    const rightTokens = tokens.slice(n);
    if (leftTokens.length === 0 || rightTokens.length === 0) return;
    const left: Caption = {
      ...target,
      end: t,
      text: leftTokens.join(' '),
      words: target.words?.filter((w) => (w.start + w.end) / 2 < t).slice(0, leftTokens.length),
    };
    const right: Caption = { ...target, id: newId('cap'), start: t, text: rightTokens.join(' '), words: target.words?.slice(leftTokens.length) };
    onUpdateTimeline({ captions: captions.flatMap((c) => (c.id === target.id ? [left, right] : [c])) });
    setSelection(new Set([itemKey('cap', right.id)]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedClip, captionSplitTarget, blurSplitTarget, capLayer.locked, currentTime, captions, blurRegions, videoClips, audioClips, isLocked, onUpdateTimeline]);

  const addCaptionAtPlayhead = useCallback(() => {
    if (customLayer.locked) return;
    const start = round2(Math.max(0, Math.min(safeDuration - MIN_LEN, currentTime)));
    const next = sortedCustom.find((c) => c.start > start);
    const end = round2(Math.min(start + 2.5, next ? next.start : safeDuration));
    if (end - start < MIN_LEN) return;
    const created: Caption = {
      id: newId('custom'),
      start,
      end,
      text: 'نیا کیپشن',
      fadeOut: false,
      posX: 0.5,
      posY: 0.25,
    };
    onUpdateTimeline({ customCaptions: [...customCaptions, created].sort((a, b) => a.start - b.start) });
    setSelection(new Set([itemKey('custom', created.id)]));
    onSeek(start);
  }, [customLayer.locked, currentTime, sortedCustom, safeDuration, customCaptions, onUpdateTimeline, onSeek]);

  const deleteSelected = useCallback(() => {
    if (editableSelection.size === 0) return;
    const gone = (track: TrackId, id: string) => editableSelection.has(itemKey(track, id));
    const patch: TimelinePatch = {};
    if (captions.some((c) => gone('cap', c.id))) patch.captions = captions.filter((c) => !gone('cap', c.id));
    if (customCaptions.some((c) => gone('custom', c.id))) patch.customCaptions = customCaptions.filter((c) => !gone('custom', c.id));
    if (emojiSegments.some((s) => gone('emo', s.id))) patch.emojiSegments = emojiSegments.filter((s) => !gone('emo', s.id));
    if (blurRegions.some((b) => gone('blur', b.id))) patch.blurRegions = blurRegions.filter((b) => !gone('blur', b.id));
    if (overlay?.titleCard && gone('title', 'opening-title')) patch.overlay = { titleCard: false };
    const nextVideo = videoClips.filter((c) => !gone('vid', c.id));
    const nextAudio = audioClips.filter((c) => !gone(c.role === 'music' ? 'mus' : 'voc', c.id));
    if (nextVideo.length !== videoClips.length || nextAudio.length !== audioClips.length) {
      Object.assign(patch, clipPatch(nextVideo, nextAudio));
    }
    onUpdateTimeline(patch);
    setSelection(new Set());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editableSelection, captions, emojiSegments, blurRegions, videoClips, audioClips, onUpdateTimeline]);

  const rippleDeleteSelected = useCallback(() => {
    if (editableSelection.size === 0) return;
    const next = rippleDeleteBlocks({
      captions,
      emojiSegments,
      blurRegions,
      clips: videoClips,
      audioClips,
      selected: editableSelection,
      layers,
      duration: safeDuration,
    });
    if (!next.changed) return;
    const patch: TimelinePatch = {};
    if (next.captions !== captions) patch.captions = next.captions;
    if (next.emojiSegments !== emojiSegments) patch.emojiSegments = next.emojiSegments;
    if (next.blurRegions !== blurRegions) patch.blurRegions = next.blurRegions;
    if (next.clips !== videoClips || next.audioClips !== audioClips) {
      Object.assign(patch, clipPatch(next.clips, next.audioClips));
    }
    onUpdateTimeline(patch);
    setSelection(new Set());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editableSelection, captions, emojiSegments, blurRegions, videoClips, audioClips, layers, safeDuration, media, onUpdateTimeline]);

  const duplicateSelected = useCallback(() => {
    if (editableSelection.size === 0) return false;
    const out = duplicateAfter(tracks, editableSelection, CLIP_TRACKS.some((t) => [...editableSelection].some((k) => k.startsWith(`${t}:`))) ? safeDuration + 600 : safeDuration, () => newId('dup'));
    if (!out) return false;
    const patch: TimelinePatch = {};
    const newKeys: string[] = [];
    if (out.cap.length) {
      const added = out.cap.map((d) => retimeCaption({ ...captions.find((c) => c.id === d.from)!, id: newId('cap') }, d.start, d.end));
      patch.captions = [...captions, ...added].sort((a, b) => a.start - b.start);
      newKeys.push(...added.map((c) => itemKey('cap', c.id)));
    }
    if (out.emo.length) {
      const added = out.emo.map((d) => ({ ...emojiSegments.find((s) => s.id === d.from)!, id: newId('em'), start: d.start, end: d.end }));
      patch.emojiSegments = [...emojiSegments, ...added].sort((a, b) => a.start - b.start);
      newKeys.push(...added.map((s) => itemKey('emo', s.id)));
    }
    if (out.blur.length) {
      const added = out.blur.map((d) => {
        const src = blurRegions.find((b) => b.id === d.from)!;
        const shift = d.start - (src.start ?? 0);
        return { ...src, id: newId('blur'), start: d.start, end: d.end, ...(src.track ? { track: shiftBlurTrack(src.track, shift) } : {}) };
      });
      patch.blurRegions = [...blurRegions, ...added];
      newKeys.push(...added.map((b) => itemKey('blur', b.id)));
    }
    const copyClips = <T extends VideoClip | AudioClip>(list: T[], dups: { from: string; start: number; id: string }[], track: TrackId) => {
      const added = dups.map((d) => ({ ...list.find((c) => c.id === d.from)!, id: newId('clip'), start: d.start }));
      newKeys.push(...added.map((c) => itemKey(track, c.id)));
      return added;
    };
    if (out.vid.length || out.voc.length || out.mus.length) {
      Object.assign(
        patch,
        clipPatch(
          [...videoClips, ...copyClips(videoClips, out.vid, 'vid')],
          [...audioClips, ...copyClips(audioClips, out.voc, 'voc'), ...copyClips(audioClips, out.mus, 'mus')]
        )
      );
    }
    onUpdateTimeline(patch);
    setSelection(new Set(newKeys));
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editableSelection, tracks, safeDuration, captions, emojiSegments, blurRegions, videoClips, audioClips, onUpdateTimeline]);
  const canDuplicate = useMemo(
    () => editableSelection.size > 0 && !!duplicateAfter(tracks, editableSelection, safeDuration + 600, () => 'x'),
    [editableSelection, tracks, safeDuration]
  );

  const nudgeSelected = useCallback(
    (seconds: number) => {
      const keys = [...editableSelection];
      if (keys.length === 0) return;
      const hasClip = keys.some((k) => CLIP_TRACKS.includes(parseItemKey(k).track));
      const result = computeDrag({
        tracks,
        grabbed: parseItemKey(keys[0]),
        selected: editableSelection,
        mode: 'move',
        delta: seconds,
        duration: hasClip ? safeDuration + 600 : safeDuration,
        minLen: MIN_LEN,
        snap: null,
      });
      applyRanges(result.ranges);
    },
    [editableSelection, tracks, safeDuration, applyRanges]
  );

  const setEdgeToPlayhead = useCallback(
    (edge: 'start' | 'end') => {
      if (selectedBlur) {
        const b = selectedBlur;
        const curStart = b.start ?? 0;
        const curEnd = b.end ?? safeDuration;
        const start = edge === 'start' ? clamp(currentTime, 0, curEnd - MIN_LEN) : curStart;
        const end = edge === 'end' ? clamp(currentTime, curStart + MIN_LEN, safeDuration) : curEnd;
        onUpdateTimeline({
          blurRegions: blurRegions.map((x) => (x.id === b.id ? { ...x, start: round2(start), end: round2(end) } : x)),
        });
        return;
      }
      if (!selectedCaption || capLayer.locked) return;
      const idx = sortedCaps.findIndex((c) => c.id === selectedCaption.id);
      const c = selectedCaption;
      const prevEnd = idx > 0 ? sortedCaps[idx - 1].end : 0;
      const nextStart = idx < sortedCaps.length - 1 ? sortedCaps[idx + 1].start : safeDuration;
      const start = edge === 'start' ? clamp(currentTime, prevEnd, c.end - MIN_LEN) : c.start;
      const end = edge === 'end' ? clamp(currentTime, c.start + MIN_LEN, nextStart) : c.end;
      onUpdateTimeline({ captions: captions.map((x) => (x.id === c.id ? retimeCaption(x, round2(start), round2(end)) : x)) });
    },
    [selectedBlur, selectedCaption, capLayer.locked, blurRegions, sortedCaps, safeDuration, currentTime, captions, onUpdateTimeline]
  );

  const mergeSelectedWithNext = useCallback(() => {
    if (!selectedCaption || capLayer.locked) return;
    const list = sortedCaps as Caption[];
    const idx = list.findIndex((c) => c.id === selectedCaption.id);
    if (idx < 0 || idx >= list.length - 1) return;
    const next = mergeCaptionWithNext(list, idx, safeDuration);
    onUpdateTimeline({ captions: next });
    const joined = next.find((c) => c.start === list[idx].start) ?? next[idx];
    if (joined) setSelection(new Set([itemKey('cap', joined.id)]));
  }, [selectedCaption, capLayer.locked, sortedCaps, safeDuration, onUpdateTimeline]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (target?.isContentEditable) return;
      const mod = e.ctrlKey || e.metaKey;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (editableSelection.size > 0) {
          e.preventDefault();
          if (e.shiftKey) rippleDeleteSelected();
          else deleteSelected();
        }
      } else if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        if (editableSelection.size > 0) {
          e.preventDefault();
          nudgeSelected((e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 0.5 : 0.1));
        }
      } else if (mod && (e.key === 'd' || e.key === 'D')) {
        if (editableSelection.size > 0) {
          e.preventDefault();
          duplicateSelected();
        }
      } else if (mod && (e.key === 'a' || e.key === 'A') && !collapsed) {
        e.preventDefault();
        const all = new Set<string>();
        for (const track of Object.keys(tracks) as TrackId[]) {
          if (isLocked(track)) continue;
          for (const x of tracks[track] ?? []) all.add(itemKey(track, x.id));
        }
        setSelection(all);
      } else if (e.key === 'Escape') {
        if (selection.size > 0) setSelection(new Set());
      } else if (mod) {
        return;
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        splitAtPlayhead();
      } else if (e.key === '[') {
        e.preventDefault();
        setEdgeToPlayhead('start');
      } else if (e.key === ']') {
        e.preventDefault();
        setEdgeToPlayhead('end');
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        mergeSelectedWithNext();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    selection,
    editableSelection,
    collapsed,
    tracks,
    isLocked,
    deleteSelected,
    rippleDeleteSelected,
    nudgeSelected,
    duplicateSelected,
    splitAtPlayhead,
    setEdgeToPlayhead,
    mergeSelectedWithNext,
  ]);

  // ---- Frame strips and waveforms: drawn only for the visible part ----------
  const rangeOfClip = useCallback(
    (track: TrackId, c: VideoClip | AudioClip) => {
      const r = draft?.get(itemKey(track, c.id));
      if (!r) return { start: c.start, end: clipEnd(c), inPoint: c.inPoint };
      // While trimming from the left the file's in point moves with the edge
      const moved = Math.abs(r.end - r.start - (clipEnd(c) - c.start)) < 0.005;
      return { start: r.start, end: r.end, inPoint: moved ? c.inPoint : Math.max(0, c.inPoint + (r.start - c.start)) };
    },
    [draft]
  );

  const prepCanvas = (row: RowId) => {
    const canvas = canvasRefs.current[row];
    if (!canvas) return null;
    const w = Math.max(1, Math.round(viewWidth));
    const h = Math.max(8, rowH[row] - 2);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  };

  const drawWave = (
    ctx: CanvasRenderingContext2D,
    h: number,
    w: number,
    p: Uint8Array,
    r: { start: number; end: number; inPoint: number },
    gain: number,
    color: string
  ) => {
    const x0 = Math.max(0, Math.floor(r.start * pxPerSec - scrollX));
    const x1 = Math.min(w, Math.ceil(r.end * pxPerSec - scrollX));
    ctx.fillStyle = color;
    const mid = h / 2;
    for (let x = x0; x < x1; x++) {
      const t0 = (scrollX + x) / pxPerSec - r.start + r.inPoint;
      const t1 = (scrollX + x + 1) / pxPerSec - r.start + r.inPoint;
      const from = Math.floor(t0 * PEAKS_PER_SECOND);
      const to = Math.max(from + 1, Math.floor(t1 * PEAKS_PER_SECOND));
      if (from >= p.length) break;
      let top = 0;
      for (let i = Math.max(0, from); i < to && i < p.length; i++) if (p[i] > top) top = p[i];
      const bar = Math.max(1, (top / 255) * h * 0.9 * gain);
      ctx.fillRect(x, mid - bar / 2, 1, bar);
    }
  };

  useEffect(() => {
    if (collapsed) return;
    // Video: frame pictures of each clip
    const v = prepCanvas('vid');
    if (v) {
      const { ctx, w, h } = v;
      for (const c of videoClips) {
        const r = rangeOfClip('vid', c);
        const m = mediaById.get(c.mediaId);
        const cx0 = r.start * pxPerSec - scrollX;
        const cx1 = r.end * pxPerSec - scrollX;
        if (cx1 < 0 || cx0 > w) continue;
        ctx.save();
        ctx.beginPath();
        ctx.rect(cx0 + 1, 1, cx1 - cx0 - 2, h - 2);
        ctx.clip();
        if (m?.kind === 'image') {
          ctx.fillStyle = 'rgba(139, 92, 246, 0.25)';
          ctx.fillRect(cx0, 0, cx1 - cx0, h);
          const img = pictureCache.get(m.url);
          if (img?.complete && img.naturalWidth) {
            const tileW = Math.max(16, ((h - 4) * img.naturalWidth) / img.naturalHeight);
            for (let x = cx0; x < cx1; x += tileW) ctx.drawImage(img, x, 2, tileW - 1, h - 4);
          } else if (m) loadPicture(m.url, () => setPicTick((n) => n + 1));
        } else {
          const strip = strips.get(c.mediaId);
          const tileH = h - 4;
          const tileW = strip ? Math.max(16, (tileH * strip.tileW) / strip.tileH) : 64;
          for (let x = Math.max(cx0, cx0 + Math.floor((0 - cx0) / tileW) * tileW); x < Math.min(cx1, w); x += tileW) {
            const tFile = r.inPoint + (x + tileW / 2 - cx0) / pxPerSec;
            if (strip && strip.done > 0) {
              const i = Math.min(strip.count - 1, Math.max(0, Math.floor((tFile / strip.duration) * strip.count)));
              if (i < strip.done) {
                ctx.drawImage(strip.sprite, i * strip.tileW, 0, strip.tileW, strip.tileH, x, 2, tileW - 1, tileH);
                continue;
              }
            }
            ctx.fillStyle = 'rgba(51, 65, 85, 0.55)';
            ctx.fillRect(x, 2, tileW - 1, tileH);
          }
        }
        ctx.restore();
      }
    }
    // Clip sound, voice-over and music waveforms
    const footageGain = audioLayer.muted ? 0.25 : 0.35 + 0.65 * clamp(audioLayer.volume ?? 1, 0, 1);
    const a = prepCanvas('aud');
    if (a) {
      for (const c of videoClips) {
        const p = peaks.get(c.mediaId);
        if (p) drawWave(a.ctx, a.h, a.w, p, rangeOfClip('vid', c), footageGain * (c.volume ?? 1), audioLayer.muted ? 'rgba(148,163,184,0.3)' : 'rgba(56, 189, 248, 0.6)');
      }
    }
    for (const [row, list, layer, color] of [
      ['voc', voiceClips, vocLayer, 'rgba(251, 113, 133, 0.7)'],
      ['mus', musicClips, musLayer, 'rgba(232, 121, 249, 0.7)'],
    ] as const) {
      const cv = prepCanvas(row);
      if (!cv) continue;
      const gain = layer.muted ? 0.25 : 0.35 + 0.65 * clamp(layer.volume ?? 1, 0, 1);
      for (const c of list) {
        const p = peaks.get(c.mediaId);
        if (p) drawWave(cv.ctx, cv.h, cv.w, p, rangeOfClip(row as TrackId, c), gain * (c.volume ?? 1), layer.muted ? 'rgba(148,163,184,0.3)' : color);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collapsed, videoClips, voiceClips, musicClips, rangeOfClip, scrollX, pxPerSec, viewWidth, rowH, strips, filmVersion, peaks, mediaById, layers, picTick]);

  // ---- Render ------------------------------------------------------------
  const tickStep = pickTickStep(pxPerSec);
  const rulerTicks = useMemo(() => {
    const out: number[] = [];
    for (let t = 0; t <= safeDuration + 0.001; t += tickStep) out.push(round2(t));
    return out.map((t) => (
      <div
        key={t}
        style={{ left: t * pxPerSec }}
        className="absolute top-0 bottom-0 border-l border-slate-700 pl-1 text-[11px] font-mono tabular-nums text-slate-500 flex items-center pointer-events-none"
      >
        {formatTick(t)}
      </div>
    ));
  }, [safeDuration, tickStep, pxPerSec]);

  const activeCapId = activeCapIdx >= 0 ? sortedCaps[activeCapIdx].id : null;
  const captionBlocks = useMemo(
    () =>
      sortedCaps.map((item) => {
        const c = item as Caption;
        const key = itemKey('cap', c.id);
        const r = draft?.get(key) ?? c;
        const wd = wordDrag && wordDrag.capId === c.id ? wordDrag : null;
        return (
          <Block
            key={c.id}
            track="cap"
            id={c.id}
            start={r.start}
            end={r.end}
            pxPerSec={pxPerSec}
            selected={selection.has(key)}
            active={c.id === activeCapId}
            locked={!!capLayer.locked}
            hidden={!!capLayer.hidden}
            rough={roughIds.has(c.id)}
            label={c.text}
            title={`${c.text}\n${r.start.toFixed(2)}s – ${r.end.toFixed(2)}s${roughIds.has(c.id) ? '\nRough timing: check this line' : ''}`}
            words={c.words}
            origStart={c.start}
            origEnd={c.end}
            wordDragIdx={wd ? wd.idx : -1}
            wordDragT={wd ? wd.t : 0}
            api={blockApi}
          />
        );
      }),
    [sortedCaps, draft, wordDrag, pxPerSec, selection, activeCapId, capLayer.locked, capLayer.hidden, roughIds, blockApi]
  );

  const activeEmoId = activeId('emo');
  const emojiBlocks = useMemo(
    () =>
      sortedEmos.map((item) => {
        const s = item as EmojiSegment;
        const key = itemKey('emo', s.id);
        const r = draft?.get(key) ?? s;
        return (
          <Block
            key={s.id}
            track="emo"
            id={s.id}
            start={r.start}
            end={r.end}
            pxPerSec={pxPerSec}
            selected={selection.has(key)}
            active={s.id === activeEmoId}
            locked={!!emoLayer.locked}
            hidden={!!emoLayer.hidden}
            rough={false}
            label={s.emojis}
            title={`Emojis ${s.emojis}\n${r.start.toFixed(2)}s – ${r.end.toFixed(2)}s`}
            origStart={s.start}
            origEnd={s.end}
            wordDragIdx={-1}
            wordDragT={0}
            api={blockApi}
          />
        );
      }),
    [sortedEmos, draft, pxPerSec, selection, activeEmoId, emoLayer.locked, emoLayer.hidden, blockApi]
  );

  const activeCustomId = activeId('custom');
  const customBlocks = useMemo(
    () =>
      sortedCustom.map((item) => {
        const key = itemKey('custom', item.id);
        const r = draft?.get(key) ?? item;
        const label = item.text.trim() || 'Custom caption';
        return (
          <Block
            key={item.id}
            track="custom"
            id={item.id}
            start={r.start}
            end={r.end}
            label={label}
            title={`Custom caption: ${label} (${r.start.toFixed(1)}s - ${r.end.toFixed(1)}s)`}
            active={activeCustomId === item.id}
            selected={selection.has(key)}
            locked={!!customLayer.locked}
            hidden={!!customLayer.hidden}
            rough={false}
            origStart={item.start}
            origEnd={item.end}
            wordDragIdx={-1}
            wordDragT={0}
            pxPerSec={pxPerSec}
            api={blockApi}
          />
        );
      }),
    [sortedCustom, draft, activeCustomId, selection, customLayer.locked, customLayer.hidden, pxPerSec, blockApi]
  );

  const activeTitleId = activeId('title');
  const titleBlocks = useMemo(
    () =>
      titleItems.map((item) => {
        const key = itemKey('title', item.id);
        const r = draft?.get(key) ?? item;
        const label = overlay?.titleText?.trim() || 'Opening Title';
        return (
          <Block
            key={item.id}
            track="title"
            id={item.id}
            start={r.start}
            end={r.end}
            label={label}
            title={`Title: ${label} (${r.start.toFixed(1)}s - ${r.end.toFixed(1)}s)`}
            active={activeTitleId === item.id}
            selected={selection.has(key)}
            locked={!!titleLayer.locked}
            hidden={!!titleLayer.hidden}
            rough={false}
            origStart={item.start}
            origEnd={item.end}
            wordDragIdx={-1}
            wordDragT={0}
            pxPerSec={pxPerSec}
            api={blockApi}
          />
        );
      }),
    [titleItems, draft, overlay?.titleText, activeTitleId, selection, titleLayer.locked, titleLayer.hidden, pxPerSec, blockApi]
  );

  const activeBlurId = activeId('blur');
  const blurBlocks = useMemo(
    () =>
      sortedBlurs.map((item, idx) => {
        const key = itemKey('blur', item.id);
        const r = draft?.get(key) ?? item;
        const region = blurRegions.find((b) => b.id === item.id);
        const modeLabel = region?.mode === 'pixelate' ? 'Pixelate' : 'Blur';
        const shapeLabel = region?.shape === 'ellipse' ? 'Oval' : 'Box';
        return (
          <Block
            key={item.id}
            track="blur"
            id={item.id}
            start={r.start}
            end={r.end}
            pxPerSec={pxPerSec}
            selected={selection.has(key)}
            active={item.id === activeBlurId}
            locked={!!blurLayer.locked}
            hidden={!!blurLayer.hidden}
            rough={false}
            label={`💧 ${modeLabel} ${idx + 1} (${shapeLabel})`}
            title={`${modeLabel} Area ${idx + 1} (${shapeLabel}): ${r.start.toFixed(1)}s – ${r.end.toFixed(1)}s`}
            origStart={item.start}
            origEnd={item.end}
            wordDragIdx={-1}
            wordDragT={0}
            api={blockApi}
          />
        );
      }),
    [sortedBlurs, draft, pxPerSec, selection, activeBlurId, blurRegions, blurLayer.locked, blurLayer.hidden, blockApi]
  );

  const clipBlocks = (track: TrackId, list: (VideoClip | AudioClip)[], locked: boolean, muted: boolean) =>
    list.map((c) => {
      const key = itemKey(track, c.id);
      const end = clipEnd(c);
      const r = draft?.get(key) ?? { start: c.start, end };
      const m = mediaById.get(c.mediaId);
      const name = m?.name ?? 'Missing file';
      return (
        <Block
          key={c.id}
          track={track}
          id={c.id}
          start={r.start}
          end={r.end}
          pxPerSec={pxPerSec}
          selected={selection.has(key)}
          active={currentTime >= c.start && currentTime < end}
          locked={locked}
          hidden={muted}
          rough={false}
          label={name}
          title={`${name}${m?.credit ? ` (${m.credit})` : ''}\n${r.start.toFixed(2)}s – ${r.end.toFixed(2)}s · from ${c.inPoint.toFixed(1)}s of the file`}
          origStart={c.start}
          origEnd={end}
          wordDragIdx={-1}
          wordDragT={0}
          api={blockApi}
        />
      );
    });

  const playheadX = clamp(currentTime, 0, safeDuration) * pxPerSec;
  const editCount = editableSelection.size;

  const btn =
    'px-2 py-1 text-[11px] font-medium rounded-md border border-slate-700 bg-panel text-slate-200 hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-panel flex items-center gap-1 whitespace-nowrap';
  const iconBtn = (on: boolean) =>
    `p-1 min-h-6 min-w-6 inline-flex items-center justify-center rounded-md transition-colors shrink-0 ${on ? 'text-amber-300 bg-amber-500/15' : 'text-slate-500 hover:text-slate-200 hover:bg-slate-800'}`;

  const header = (row: RowId) => {
    const shell = (children: React.ReactNode) => (
      <div
        style={{ width: HEADER_W, height: rowH[row] }}
        className="sticky left-0 z-30 shrink-0 flex items-center gap-1 border-r border-b border-slate-800 bg-app px-1.5 text-[11px] text-slate-300"
      >
        {children}
      </div>
    );
    const lockBtn = (locked: boolean, name: string, onClick: () => void) =>
      !compact && (
        <button
          type="button"
          onClick={onClick}
          aria-pressed={locked}
          className={iconBtn(locked)}
          title={locked ? `Unlock ${name}` : `Lock ${name} so nothing moves by accident`}
        >
          {locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
        </button>
      );
    const soundControls = (
      layer: { muted?: boolean; volume?: number },
      name: string,
      Icon: React.ComponentType<{ className?: string }>,
      color: string,
      set: (patch: { muted?: boolean; volume?: number }) => void,
      shortLabel?: string
    ) => (
      <>
        <button
          type="button"
          onClick={() => set({ muted: !layer.muted })}
          aria-pressed={!!layer.muted}
          className={iconBtn(!!layer.muted)}
          title={layer.muted ? `Unmute ${name}` : `Mute ${name} in the preview and saved video`}
        >
          {layer.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Icon className={`w-3.5 h-3.5 ${color}`} />}
        </button>
        {!compact && shortLabel && <span className="shrink-0 text-[11px] font-medium text-slate-400">{shortLabel}</span>}
        {!compact && (
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={layer.volume ?? 1}
            disabled={!!layer.muted}
            onChange={(e) => set({ volume: parseFloat(e.target.value) })}
            aria-label={`${name} volume`}
            title={`${name}: ${Math.round((layer.volume ?? 1) * 100)}%`}
            className="min-w-0 flex-1 accent-sky-400 disabled:opacity-40"
          />
        )}
      </>
    );

    if (row === 'title' || row === 'custom' || row === 'cap' || row === 'emo') {
      const layer = row === 'title' ? titleLayer : row === 'custom' ? customLayer : row === 'cap' ? capLayer : emoLayer;
      const Icon = row === 'emo' ? Smile : Type;
      const name = row === 'title' ? 'Title' : row === 'custom' ? 'Custom' : row === 'cap' ? 'Captions' : 'Emojis';
      const badge = row === 'title' ? '🏷️' : row === 'custom' ? '💬' : row === 'cap' ? '🔤' : '✨';
      const toggle = (key: 'hidden' | 'locked') =>
        setLayer(
          row === 'title'
            ? { title: { [key]: !layer[key] } }
            : row === 'custom'
              ? { customCaptions: { [key]: !layer[key] } }
              : row === 'cap'
                ? { captions: { [key]: !layer[key] } }
                : { emojis: { [key]: !layer[key] } }
        );
      if (compact) {
        return shell(
          <button
            type="button"
            onClick={() => toggle('hidden')}
            className={iconBtn(!!layer.hidden)}
            title={`${name}: ${layer.hidden ? 'hidden (click to show)' : 'shown (click to hide)'}`}
          >
            {layer.hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Icon className="w-3.5 h-3.5" />}
          </button>
        );
      }
      return shell(
        <>
          <span className={`px-1.5 py-0.5 rounded text-[11px] font-semibold border shrink-0 ${
            row === 'title'
              ? 'bg-amber-500/15 text-amber-400 border-amber-500/25'
              : row === 'custom'
                ? 'bg-violet-500/15 text-violet-400 border-violet-500/25'
                : row === 'cap'
                  ? 'bg-sky-500/15 text-sky-400 border-sky-500/25'
                  : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25'
          }`}>{badge}</span>
          <span className={`min-w-0 flex-1 truncate font-medium ${layer.hidden ? 'text-slate-500 line-through' : ''}`}>{name}</span>
          <button
            type="button"
            onClick={() => toggle('hidden')}
            aria-pressed={!!layer.hidden}
            className={iconBtn(!!layer.hidden)}
            title={layer.hidden ? `Show ${name.toLowerCase()} (now left out of the video)` : `Hide ${name.toLowerCase()} in the preview and saved video`}
          >
            {layer.hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          </button>
          {lockBtn(!!layer.locked, name.toLowerCase(), () => toggle('locked'))}
        </>
      );
    }
    if (row === 'blur') {
      const toggleBlur = (key: 'hidden' | 'locked') =>
        setLayer({ blur: { [key]: !blurLayer[key] } } as unknown as LayerSettings);
      if (compact) {
        return shell(
          <button
            type="button"
            onClick={() => toggleBlur('hidden')}
            className={iconBtn(!!blurLayer.hidden)}
            title={`Blur: ${blurLayer.hidden ? 'hidden (click to show)' : 'shown (click to hide)'}`}
          >
            {blurLayer.hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Droplets className="w-3.5 h-3.5 text-cyan-400" />}
          </button>
        );
      }
      return shell(
        <>
          <span className="px-1.5 py-0.5 rounded text-[11px] font-semibold border shrink-0 bg-cyan-500/15 text-cyan-400 border-cyan-500/25">💧</span>
          <span className={`min-w-0 flex-1 truncate font-medium ${blurLayer.hidden ? 'text-slate-500 line-through' : ''}`}>Blur</span>
          {blurRegions.length > 0 && (
            <span className="text-[11px] px-1.5 py-0.2 rounded bg-cyan-500/20 text-cyan-300 font-mono">
              {blurRegions.length}
            </span>
          )}
          <button
            type="button"
            onClick={() => toggleBlur('hidden')}
            aria-pressed={!!blurLayer.hidden}
            className={iconBtn(!!blurLayer.hidden)}
            title={blurLayer.hidden ? 'Show blur areas (now left out of the video)' : 'Hide blur areas in the preview and saved video'}
          >
            {blurLayer.hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          </button>
          {lockBtn(!!blurLayer.locked, 'blur areas', () => toggleBlur('locked'))}
        </>
      );
    }
    if (row === 'vid') {
      const making = usedVideoMedia.some((m) => {
        const s = strips.get(m.id);
        return s && s.done < s.count;
      });
      return shell(
        <>
          <span className="px-1.5 py-0.5 rounded text-[11px] font-semibold border shrink-0 bg-violet-500/15 text-violet-400 border-violet-500/25">🎬</span>
          {!compact && <span className="min-w-0 flex-1 truncate font-medium">Video{making ? ' …' : ''}</span>}
          {lockBtn(!!vidLayer.locked, 'the video clips', () => setLayer({ video: { locked: !vidLayer.locked } }))}
        </>
      );
    }
    if (row === 'aud') {
      return shell(soundControls(audioLayer, 'Clip sound', AudioLines, 'text-sky-400', (patch) => setLayer({ audio: patch }), 'Clip'));
    }
    if (row === 'voc') {
      return shell(
        <>
          <span className="px-1 py-0.5 rounded text-[11px] font-semibold border shrink-0 bg-rose-500/15 text-rose-400 border-rose-500/25">🎙️</span>
          {soundControls(vocLayer, 'Voice-over', Mic, 'text-rose-400', (patch) => setLayer({ voice: patch }), 'Voice')}
          {lockBtn(!!vocLayer.locked, 'the voice-over', () => setLayer({ voice: { locked: !vocLayer.locked } }))}
        </>
      );
    }
    const duckOn = musLayer.duck !== false;
    return shell(
      <>
        <span className="px-1 py-0.5 rounded text-[11px] font-semibold border shrink-0 bg-fuchsia-500/15 text-fuchsia-400 border-fuchsia-500/25">🎵</span>
        {soundControls(musLayer, 'Music', Music, 'text-fuchsia-400', (patch) => setLayer({ music: patch }), 'Music')}
        <button
          type="button"
          onClick={() => setLayer({ music: { duck: !duckOn } })}
          aria-pressed={duckOn}
          className={iconBtn(duckOn)}
          title={duckOn ? `Music is turned down to ${Math.round((musLayer.duckLevel ?? DEFAULT_DUCK_LEVEL) * 100)}% while someone speaks (click to turn off)` : 'Turn the music down while someone speaks'}
        >
          <Mic className="w-3.5 h-3.5" />
        </button>
        {lockBtn(!!musLayer.locked, 'the music', () => setLayer({ music: { locked: !musLayer.locked } }))}
      </>
    );
  };

  const rowTrack = (row: RowId, children?: React.ReactNode, withCanvas = false) => hiddenRows.has(row) ? null : (
    <div className="flex">
      {header(row)}
      <div style={{ width: contentWidth, height: rowH[row] }} className="relative shrink-0 border-b border-slate-800/70" onPointerDown={onTrackPointerDown}>
        {withCanvas && (
          <canvas
            ref={(el) => {
              canvasRefs.current[row] = el;
            }}
            aria-hidden="true"
            className="absolute top-0 pointer-events-none"
            style={{ left: scrollX, width: viewWidth, height: rowH[row] - 2 }}
          />
        )}
        {children}
      </div>
    </div>
  );

  // Inspector for one selected clip: its volume, and fades / lowering for music
  const inspector = selectedClip && (() => {
    const { clip, track } = selectedClip;
    const m = mediaById.get(clip.mediaId);
    const isImage = m?.kind === 'image';
    const audio = track !== 'vid' ? (clip as AudioClip) : null;
    const locked = isLocked(track);
    return (
      <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-slate-800 bg-panel px-2.5 py-1.5 text-[11px] text-slate-300">
        <span className="max-w-[16rem] truncate font-semibold text-slate-100" title={m?.name}>
          {track === 'vid' ? (isImage ? '🖼 ' : '🎞 ') : track === 'voc' ? '🎙 ' : '🎵 '}
          {m?.name ?? 'Missing file'}
        </span>
        {m?.credit && (
          <a href={m.pageUrl} target="_blank" rel="noreferrer" className="text-slate-500 underline hover:text-slate-300">
            {m.credit}
          </a>
        )}
        {!isImage && m?.hasAudio !== false && (
          <label className="flex items-center gap-1.5">
            Volume
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              disabled={locked}
              value={clip.volume ?? 1}
              onChange={(e) => updateClip(clip.id, { volume: parseFloat(e.target.value) })}
              className="w-24 accent-amber-500"
            />
            <span className="w-8 tabular-nums text-slate-500">{Math.round((clip.volume ?? 1) * 100)}%</span>
          </label>
        )}
        {track === 'vid' && (() => {
          const vclip = clip as VideoClip;
          const prev = previousAtCut(videoClips, vclip.id);
          if (!prev) {
            return <span className="text-slate-500">Put it right after another clip to add a transition</span>;
          }
          const limit = transitionLimit(prev, vclip);
          const current = vclip.transition;
          const length = current ? effectiveTransitionSeconds({ prev, next: vclip, at: vclip.start }) : 0;
          return (
            <>
              <label className="flex items-center gap-1.5">
                <Blend className="h-3.5 w-3.5 text-amber-300" />
                Transition in
                <select
                  value={current?.type ?? ''}
                  disabled={locked}
                  onChange={(e) =>
                    updateTransition(
                      vclip.id,
                      e.target.value
                        ? { type: e.target.value as TransitionType, duration: current?.duration ?? Math.min(DEFAULT_TRANSITION_SECONDS, limit) }
                        : null
                    )
                  }
                  className="rounded-md border border-slate-700 bg-app px-1.5 py-0.5 text-[11px] text-slate-100"
                >
                  <option value="">None (cut)</option>
                  {TRANSITIONS.map((tr) => (
                    <option key={tr.id} value={tr.id}>
                      {tr.label}
                    </option>
                  ))}
                </select>
              </label>
              {current && (
                <label className="flex items-center gap-1.5" title="Half plays before the cut, half after">
                  Length
                  <input
                    type="range"
                    min={MIN_TRANSITION_SECONDS}
                    max={limit}
                    step="0.1"
                    disabled={locked}
                    value={length}
                    onChange={(e) => updateTransition(vclip.id, { type: current.type, duration: parseFloat(e.target.value) })}
                    className="w-20 accent-amber-500"
                  />
                  <span className="w-8 tabular-nums text-slate-500">{length.toFixed(1)}s</span>
                </label>
              )}
              {cuts.length > 1 && (
                <button
                  type="button"
                  disabled={locked}
                  onClick={() =>
                    onUpdateTimeline(
                      clipPatch(
                        transitionOnAllCuts(videoClips, current ?? { type: 'crossfade', duration: DEFAULT_TRANSITION_SECONDS }),
                        audioClips
                      )
                    )
                  }
                  className="rounded-md border border-slate-700 px-1.5 py-0.5 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                  title={`Use ${current ? 'this' : 'a crossfade'} on all ${cuts.length} cuts`}
                >
                  Use on every cut
                </button>
              )}
            </>
          );
        })()}
        {audio && (
          <>
            <label className="flex items-center gap-1.5">
              Fade in
              <input
                type="range"
                min="0"
                max="5"
                step="0.25"
                disabled={locked}
                value={audio.fadeIn ?? 0}
                onChange={(e) => updateClip(clip.id, { fadeIn: parseFloat(e.target.value) || undefined })}
                className="w-16 accent-amber-500"
              />
              <span className="w-7 tabular-nums text-slate-500">{(audio.fadeIn ?? 0).toFixed(1)}s</span>
            </label>
            <label className="flex items-center gap-1.5">
              Fade out
              <input
                type="range"
                min="0"
                max="5"
                step="0.25"
                disabled={locked}
                value={audio.fadeOut ?? 0}
                onChange={(e) => updateClip(clip.id, { fadeOut: parseFloat(e.target.value) || undefined })}
                className="w-16 accent-amber-500"
              />
              <span className="w-7 tabular-nums text-slate-500">{(audio.fadeOut ?? 0).toFixed(1)}s</span>
            </label>
          </>
        )}
        {audio?.role === 'music' && musLayer.duck !== false && (
          <label className="flex items-center gap-1.5" title="How loud the music stays while someone speaks">
            While speaking
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={musLayer.duckLevel ?? DEFAULT_DUCK_LEVEL}
              onChange={(e) => setLayer({ music: { duckLevel: parseFloat(e.target.value) } })}
              className="w-20 accent-fuchsia-400"
            />
            <span className="w-8 tabular-nums text-slate-500">{Math.round((musLayer.duckLevel ?? DEFAULT_DUCK_LEVEL) * 100)}%</span>
          </label>
        )}
        <span className="ml-auto text-slate-500">S splits at the playhead · Delete removes</span>
      </div>
    );
  })();

  const emojiInspector = selectedEmoji && (
    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-lg border border-slate-800 bg-panel px-2.5 py-1.5 text-[11px] text-slate-300">
      <div className="flex items-center gap-2">
        <span className="text-base select-none">{selectedEmoji.emojis}</span>
        <span className="font-semibold text-slate-100">Emoji Pause</span>
        <span className="font-mono tabular-nums text-slate-400">
          {selectedEmoji.start.toFixed(2)}s – {selectedEmoji.end.toFixed(2)}s ({(selectedEmoji.end - selectedEmoji.start).toFixed(2)}s)
        </span>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={deleteSelected}
          className="p-1 rounded text-red-400 hover:bg-red-500/10 transition-colors"
          title="Delete this emoji pause (Delete)"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );

  const blurInspector = selectedBlur && (
    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-lg border border-slate-800 bg-panel px-2.5 py-1.5 text-[11px] text-slate-300">
      <div className="flex items-center gap-2">
        <span className="text-base select-none">💧</span>
        <span className="font-semibold text-slate-100">
          {selectedBlur.mode === 'pixelate' ? 'Pixelate Area' : 'Blur Area'}
        </span>
        <span className="font-mono tabular-nums text-slate-400">
          {(selectedBlur.start ?? 0).toFixed(2)}s – {(selectedBlur.end ?? safeDuration).toFixed(2)}s (
          {((selectedBlur.end ?? safeDuration) - (selectedBlur.start ?? 0)).toFixed(2)}s)
        </span>
      </div>
      <div className="flex items-center gap-2">
        <label className="flex items-center gap-1.5 text-slate-300">
          Mode
          <select
            value={selectedBlur.mode}
            onChange={(e) => {
              const nextMode = e.target.value as 'blur' | 'pixelate';
              onUpdateTimeline({
                blurRegions: blurRegions.map((b) => (b.id === selectedBlur.id ? { ...b, mode: nextMode } : b)),
              });
            }}
            className="rounded-md border border-slate-700 bg-app px-1.5 py-0.5 text-[11px] text-slate-100"
          >
            <option value="blur">Blur</option>
            <option value="pixelate">Pixelate</option>
          </select>
        </label>
        <button
          type="button"
          onClick={deleteSelected}
          className="p-1 rounded text-red-400 hover:bg-red-500/10 transition-colors"
          title="Delete this blur area (Delete)"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="bg-app border-t border-slate-800 select-none">
      <div
        onPointerDown={onResizeDown}
        onPointerMove={onResizeMove}
        onPointerUp={onResizeUp}
        onPointerCancel={onResizeUp}
        onDoubleClick={() => {
          setBodyHeight(defaultBodyHeight());
          try {
            window.localStorage.removeItem(HEIGHT_KEY);
          } catch {}
        }}
        title="Drag to resize the timeline (double-click to reset)"
        className="h-3 flex items-center justify-center cursor-row-resize touch-none group"
      >
        <div className="w-12 h-1 rounded-full bg-slate-700 group-hover:bg-amber-400 transition-colors" />
      </div>
      <div className="px-3 sm:px-6 pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              className={btn}
              onClick={addCaptionAtPlayhead}
              disabled={!!customLayer.locked}
              title="Add a caption at the playhead"
            >
              <PlusCircle className="w-3.5 h-3.5 text-emerald-400" />
              {!compact && 'Add caption'}
            </button>
            <button
              type="button"
              className={`${btn} ${canSplit ? 'border-amber-400/80 bg-amber-500/15 text-amber-200 font-semibold ring-1 ring-amber-400/30' : ''}`}
              disabled={!canSplit}
              onClick={splitAtPlayhead}
              title="Split the selected clip or caption at the playhead (S)"
            >
              <Scissors className={`w-3.5 h-3.5 ${canSplit ? 'text-amber-300' : 'text-amber-400'}`} />
              {!compact && (
                <>
                  <span>Split</span>
                  <kbd className="text-[11px] font-mono px-1 py-0.2 rounded bg-slate-800 text-slate-400 border border-slate-700">S</kbd>
                </>
              )}
            </button>
            <button
              type="button"
              className={btn}
              disabled={!canDuplicate}
              onClick={duplicateSelected}
              title={
                editCount === 0
                  ? 'Select blocks to duplicate them (Ctrl+D)'
                  : canDuplicate
                  ? 'Copy the selected blocks to just after them (Ctrl+D)'
                  : 'No room right after the selection'
              }
            >
              <Copy className="w-3.5 h-3.5 text-sky-400" />
              {!compact && (
                <>
                  <span>Duplicate</span>
                  <kbd className="text-[11px] font-mono px-1 py-0.2 rounded bg-slate-800 text-slate-400 border border-slate-700">^D</kbd>
                </>
              )}
            </button>
            <button
              type="button"
              className={`${btn} ${editCount > 0 ? 'border-red-500/50 bg-red-500/15 text-red-200 font-semibold' : ''}`}
              disabled={editCount === 0}
              onClick={deleteSelected}
              title="Delete the selected blocks (Delete / Backspace)"
            >
              <Trash2 className="w-3.5 h-3.5 text-red-400" />
              {!compact && (
                <>
                  <span>{editCount > 1 ? `Delete (${editCount})` : 'Delete'}</span>
                  <kbd className="text-[11px] font-mono px-1 py-0.2 rounded bg-slate-800 text-slate-400 border border-slate-700">Del</kbd>
                </>
              )}
            </button>
            {editCount > 0 && (
              <button
                type="button"
                className={`${btn} border-amber-500/50 bg-amber-500/15 text-amber-200 font-semibold`}
                onClick={rippleDeleteSelected}
                title="Ripple delete: remove selected and close the gap (Shift+Delete)"
              >
                <ArrowLeftToLine className="w-3.5 h-3.5 text-amber-400" />
                {!compact && (
                  <>
                    <span>Ripple</span>
                    <kbd className="text-[11px] font-mono px-1 py-0.2 rounded bg-slate-800 text-slate-400 border border-slate-700">⇧Del</kbd>
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              className={iconBtn(snapOn) + ' border border-slate-700'}
              onClick={() => setSnapOn((v) => !v)}
              aria-pressed={snapOn}
              title={
                snapOn
                  ? 'Snapping on: blocks stick to the playhead and other blocks (hold Alt to skip)'
                  : 'Snapping off (hold Alt to snap)'
              }
            >
              <Magnet className="w-3.5 h-3.5" />
            </button>
            {onUndo && (
              <button
                type="button"
                className={btn}
                disabled={!canUndo}
                onClick={onUndo}
                title="Undo last edit (Ctrl+Z)"
              >
                <Undo2 className="w-3.5 h-3.5 text-slate-300" />
                {!compact && 'Undo'}
              </button>
            )}
            {onRedo && (
              <button
                type="button"
                className={btn}
                disabled={!canRedo}
                onClick={onRedo}
                title="Redo edit (Ctrl+Y)"
              >
                <Redo2 className="w-3.5 h-3.5 text-slate-300" />
                {!compact && 'Redo'}
              </button>
            )}
          </div>

          <div className="flex min-w-0 items-center gap-1.5">
            <span className="whitespace-nowrap font-mono tabular-nums text-[11px] text-slate-300 mx-1">
              {currentTime.toFixed(1)}s / {safeDuration.toFixed(1)}s
            </span>
            <input
              type="range"
              min="0"
              max="100"
              step="1"
              value={zoomToSlider(zoom)}
              onChange={(e) => zoomToCentre(sliderToZoom(parseFloat(e.target.value)))}
              aria-label="Timeline zoom"
              title={`Zoom ${Math.round(zoom * 100)}% (Ctrl + scroll)`}
              className="w-20 sm:w-28 accent-amber-500"
            />
            <button type="button" className={btn} onClick={() => zoomAround(1, 0, 0)} disabled={zoom === 1} title="Fit whole clip">
              <Maximize2 className="w-3.5 h-3.5" />
              {!compact && 'Fit'}
            </button>
            <button type="button" className={btn} onClick={() => setCollapsed((c) => !c)} title={collapsed ? 'Show the timeline' : 'Hide the timeline'}>
              {collapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              {!compact && (collapsed ? 'Show' : 'Hide')}
            </button>
          </div>
        </div>

        {!collapsed && (inspector || emojiInspector || blurInspector)}

        <div
          ref={scrollRef}
          onScroll={onScroll}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onPointerLeave={() => hoverT !== null && !dragRef.current && setHoverT(null)}
          style={{ height: bodyHeight, display: collapsed ? 'none' : undefined }}
          className="relative overflow-auto bg-panel border border-slate-800 rounded-lg"
        >
          <div style={{ width: HEADER_W + contentWidth }} className="relative">
            <div className="sticky top-0 z-40 flex" style={{ height: RULER_H }}>
              <div
                style={{ width: HEADER_W }}
                className="sticky left-0 z-50 shrink-0 border-r border-b border-slate-800 bg-app px-1.5 flex items-center text-[11px] font-mono tabular-nums text-amber-300"
              >
                {hoverT !== null ? formatTick(round2(hoverT)) : formatTick(round2(currentTime))}
              </div>
              <div
                onPointerDown={onRulerPointerDown}
                style={{ width: contentWidth }}
                className="relative shrink-0 border-b border-slate-800 bg-app cursor-col-resize touch-none"
              >
                {rulerTicks}
                {/* CapCut Teardrop / Diamond Playhead Marker on Ruler */}
                <div
                  style={{ left: playheadX }}
                  className="absolute bottom-0 -ml-[7px] pointer-events-none z-30 flex flex-col items-center"
                >
                  <div className="w-3.5 h-3.5 rounded-t-sm rounded-b-full bg-gradient-to-b from-amber-300 via-amber-400 to-amber-500 shadow-md shadow-amber-500/40 border border-amber-200/90 flex items-center justify-center">
                    <div className="w-1 h-1 rounded-full bg-slate-950/90" />
                  </div>
                  <div className="w-0 h-0 border-l-[3.5px] border-l-transparent border-r-[3.5px] border-r-transparent border-t-[3.5px] border-t-amber-500" />
                </div>
              </div>
            </div>

            {rowTrack('title', titleBlocks)}
            {rowTrack('custom', customBlocks)}
            {rowTrack(
              'cap',
              <>
                {captions.length === 0 && (
                  <div className="sticky left-0 flex h-full items-center justify-center px-4 pointer-events-none" style={{ width: viewWidth }}>
                    <span className="rounded-lg border border-slate-800 bg-app/80 px-3 py-1 text-center text-[11px] text-slate-500">
                      Caption blocks appear here after transcription.
                    </span>
                  </div>
                )}
                {captionBlocks}
              </>
            )}
            {rowTrack('emo', emojiBlocks)}
            {rowTrack('blur', blurBlocks)}
            {rowTrack(
              'vid',
              <>
                {clipBlocks('vid', videoClips, !!vidLayer.locked, false)}
                {!draft &&
                  cuts.map((cut) => {
                    const d = effectiveTransitionSeconds(cut);
                    const label = d > 0 ? TRANSITIONS.find((x) => x.id === cut.next.transition?.type)?.label : null;
                    return (
                      <React.Fragment key={`cut-${cut.next.id}`}>
                        {d > 0 && (
                          <div
                            aria-hidden="true"
                            style={{ left: (cut.at - d / 2) * pxPerSec, width: d * pxPerSec }}
                            className="absolute top-1 bottom-1 z-[11] rounded-md border-x border-amber-300/60 bg-gradient-to-r from-transparent via-amber-300/35 to-transparent pointer-events-none"
                          />
                        )}
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={() => setSelection(new Set([itemKey('vid', cut.next.id)]))}
                          style={{ left: cut.at * pxPerSec }}
                          className={`absolute top-1/2 z-20 flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-md border shadow ${
                            d > 0
                              ? 'border-amber-300 bg-amber-400 text-on-accent'
                              : 'border-slate-500 bg-slate-900/90 text-slate-300 hover:border-amber-300 hover:text-amber-200'
                          }`}
                          title={label ? `${label} (${d.toFixed(1)}s). Click to change it` : 'Add a transition at this cut'}
                        >
                          <Blend className="h-3 w-3" />
                        </button>
                      </React.Fragment>
                    );
                  })}
              </>,
              true
            )}
            {rowTrack('aud', null, true)}
            {rowTrack('voc', clipBlocks('voc', voiceClips, !!vocLayer.locked, !!vocLayer.muted), true)}
            {rowTrack('mus', clipBlocks('mus', musicClips, !!musLayer.locked, !!musLayer.muted), true)}
            {hiddenRows.size > 0 && onAddTrack && (
              <div className="flex">
                <div
                  style={{ width: HEADER_W }}
                  className="sticky left-0 z-40 shrink-0 border-r border-b border-slate-800/70 bg-app px-2 flex items-center text-[11px] font-medium text-slate-500"
                >
                  {!compact && 'Add'}
                </div>
                <div style={{ width: contentWidth }} className="relative shrink-0 border-b border-slate-800/70">
                  <div className="sticky left-0 flex h-7 items-center gap-1.5 px-2" style={{ width: viewWidth }}>
                    {(
                      [
                        { id: 'title', label: 'Title', icon: <Type className="h-3 w-3 text-amber-400" /> },
                        { id: 'custom', label: 'Custom text', icon: <Type className="h-3 w-3 text-violet-400" /> },
                        { id: 'blur', label: 'Blur area', icon: <Droplets className="h-3 w-3 text-cyan-400" /> },
                        { id: 'voc', label: 'Voice-over', icon: <AudioLines className="h-3 w-3 text-sky-400" /> },
                        { id: 'mus', label: 'Music', icon: <Music className="h-3 w-3 text-pink-400" /> },
                      ] as const
                    )
                      .filter((t) => hiddenRows.has(t.id))
                      .map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => onAddTrack(t.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-dashed border-slate-700 px-2 min-h-6 text-[11px] font-medium text-slate-400 hover:border-amber-500/50 hover:text-amber-200"
                          title={t.id === 'blur' ? 'Draw a blur area on the video (it gets its own row here)' : `Add ${t.label.toLowerCase()} from the Media tab`}
                        >
                          <Plus className="h-3 w-3" />
                          {t.icon}
                          {t.label}
                        </button>
                      ))}
                  </div>
                </div>
              </div>
            )}

            {hoverT !== null && (
              <div style={{ left: HEADER_W + hoverT * pxPerSec, top: RULER_H }} className="absolute bottom-0 w-px bg-slate-300/30 pointer-events-none z-20" />
            )}
            {snapAt !== null && (
              <div style={{ left: HEADER_W + snapAt * pxPerSec, top: RULER_H }} className="absolute bottom-0 border-l border-dashed border-amber-300 pointer-events-none z-20" />
            )}
            {marquee && (
              <div
                style={{
                  left: HEADER_W + Math.min(marquee.t0, marquee.t1) * pxPerSec,
                  width: Math.abs(marquee.t1 - marquee.t0) * pxPerSec,
                  top: marquee.y0,
                  height: marquee.y1 - marquee.y0,
                }}
                className="absolute rounded border border-amber-300/70 bg-amber-400/10 pointer-events-none z-20"
              />
            )}
            {/* CapCut Illuminated Vertical Playhead Needle */}
            <div
              style={{ left: HEADER_W + playheadX, top: RULER_H }}
              className="absolute bottom-0 w-[2px] -ml-[1px] bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.7)] pointer-events-none z-[25]"
            />
          </div>
        </div>
      </div>
    </div>
  );
};

/* Small picture cache for picture clips on the Video layer */
const pictureCache = new Map<string, HTMLImageElement>();
function loadPicture(url: string, onLoad: () => void) {
  if (pictureCache.has(url)) return;
  const img = new Image();
  img.onload = onLoad;
  img.src = url;
  pictureCache.set(url, img);
}

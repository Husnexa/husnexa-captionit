import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Minus,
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
  Film,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Caption, EmojiSegment, LayerSettings, Word } from '../types/studio';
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
  round2,
  sliderToZoom,
  TimedItem,
  TrackId,
  zoomToSlider,
} from '../utils/timelineMath';

interface TimelineScrubberProps {
  /** Used to load the audio waveform for this clip. */
  jobId?: string;
  /** Used to draw the strip of frame pictures on the Video layer. */
  videoUrl?: string;
  duration: number;
  currentTime: number;
  isPlaying?: boolean;
  captions: Caption[];
  emojiSegments: EmojiSegment[];
  layers?: LayerSettings;
  onSeek: (timeSec: number) => void;
  /** One change to the timeline (captions, emojis and/or layer switches together, as one undo step). */
  onUpdateTimeline: (patch: { captions?: Caption[]; emojiSegments?: EmojiSegment[]; layers?: LayerSettings }) => void;
}

type RowId = 'cap' | 'emo' | 'video' | 'audio';
const ROWS: RowId[] = ['cap', 'emo', 'video', 'audio'];
const DEFAULT_ROW_H: Record<RowId, number> = { cap: 52, emo: 30, video: 40, audio: 38 };
const MIN_ROW_H = 24;
const MAX_ROW_H = 160;
const RULER_H = 24;

const MIN_LEN = 0.3;
const MIN_BODY_H = 96;
const MAX_BODY_H = 480;
/** Shorter default on short windows so the caption list keeps enough room. */
function defaultBodyHeight(): number {
  try {
    return window.innerHeight < 820 ? 140 : RULER_H + Object.values(DEFAULT_ROW_H).reduce((a, b) => a + b, 0) + 4;
  } catch {
    return 180;
  }
}
const HEIGHT_KEY = 'ucs.timeline.height';
const COLLAPSED_KEY = 'ucs.timeline.collapsed';
const ROWS_KEY = 'ucs.timeline.rows';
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
function readRowHeights(): Record<RowId, number> {
  try {
    const raw = JSON.parse(readStored(ROWS_KEY) || '{}');
    const out = { ...DEFAULT_ROW_H };
    for (const r of ROWS) if (Number.isFinite(raw?.[r])) out[r] = clamp(raw[r], MIN_ROW_H, MAX_ROW_H);
    return out;
  } catch {
    return { ...DEFAULT_ROW_H };
  }
}

/** A caption block this wide shows a few Urdu words. */
const READABLE_BLOCK_PX = 110;
/** The automatic zoom always keeps at least this much of the clip in view. */
const MIN_VISIBLE_SEC = 20;

const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

/* ------------------------------------------------------------------ */
/* Frame strip for the Video layer (made once per video, in the browser) */
/* ------------------------------------------------------------------ */

interface Filmstrip {
  sprite: HTMLCanvasElement;
  count: number;
  done: number;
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

async function buildFilmstrip(url: string, duration: number, film: Filmstrip) {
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
    video.currentTime = Math.min(duration - 0.05, ((i + 0.5) * duration) / film.count);
    await waitFor(video, 'seeked', 4000);
    ctx.drawImage(video, i * film.tileW, 0, film.tileW, film.tileH);
    film.done = i + 1;
    if (film.done % 4 === 0 || film.done === film.count) film.listeners.forEach((fn) => fn());
  }
  video.removeAttribute('src');
  video.load();
}

function useFilmstrip(url: string | undefined, duration: number): { film: Filmstrip | null; version: number } {
  const [version, setVersion] = useState(0);
  const film = useMemo(() => {
    if (!url || !(duration > 0) || typeof document === 'undefined') return null;
    let f = filmCache.get(url);
    if (!f) {
      f = {
        sprite: document.createElement('canvas'),
        count: Math.round(clamp(duration / 2, 8, 100)),
        done: 0,
        tileW: 96,
        tileH: 54,
        listeners: new Set(),
        cancelled: false,
      };
      filmCache.set(url, f);
      // Keep only a few clips' strips in memory
      if (filmCache.size > 4) {
        const oldest = filmCache.keys().next().value as string;
        const old = filmCache.get(oldest);
        if (old && old !== f) old.cancelled = true;
        filmCache.delete(oldest);
      }
      void buildFilmstrip(url, duration, f).catch(() => {});
    }
    return f;
  }, [url, duration]);
  useEffect(() => {
    if (!film) return;
    const fn = () => setVersion((v) => v + 1);
    film.listeners.add(fn);
    return () => {
      film.listeners.delete(fn);
    };
  }, [film]);
  return { film, version };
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
  /** Caption words, for the draggable word boundaries. */
  words?: Word[];
  origStart: number;
  origEnd: number;
  wordDragIdx: number;
  wordDragT: number;
  api: BlockApi;
}

const Block = memo(function Block(p: BlockProps) {
  const width = Math.max(8, (p.end - p.start) * p.pxPerSec);
  const isCap = p.track === 'cap';
  const tone = isCap
    ? p.selected
      ? 'bg-amber-500/35 border-amber-300 text-amber-50 ring-1 ring-amber-300 z-10'
      : p.active
      ? 'bg-amber-500/25 border-amber-400 text-amber-100'
      : p.rough
      ? 'bg-amber-500/10 border-amber-400/70 border-dashed text-amber-100 hover:bg-amber-500/20'
      : 'bg-sky-500/20 border-sky-500/50 text-sky-100 hover:bg-sky-500/30'
    : p.selected
    ? 'bg-emerald-500/35 border-emerald-300 ring-1 ring-emerald-300 z-10'
    : p.active
    ? 'bg-emerald-500/30 border-emerald-400'
    : 'bg-emerald-500/10 border-emerald-500/40 hover:bg-emerald-500/20';
  const edge = 'absolute top-0 bottom-0 w-2 cursor-ew-resize bg-white/10 hover:bg-white/30 z-10';
  return (
    <div
      style={{ left: p.start * p.pxPerSec, width }}
      title={p.title}
      onPointerDown={(e) => p.api.down(e, p.track, p.id, 'move')}
      className={`absolute top-1 bottom-1 rounded-md border touch-none overflow-hidden flex items-center ${tone} ${
        p.locked ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'
      } ${p.hidden ? 'opacity-40' : ''} ${isCap ? '' : 'justify-center'}`}
    >
      {!p.locked && <div onPointerDown={(e) => p.api.down(e, p.track, p.id, 'left')} className={`${edge} left-0`} />}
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
              <span aria-hidden="true" className="absolute left-1/2 top-1 bottom-1 w-px bg-white/35 pointer-events-none" />
            </span>
          );
        })}
      {isCap ? (
        width >= 44 ? (
          <span className="relative font-urdu text-[14px] leading-6 truncate w-full px-3 text-right pointer-events-none drop-shadow" dir="rtl" lang="ur">
            {p.label}
          </span>
        ) : (
          <span className="w-full text-center text-[10px] text-sky-200/70 pointer-events-none">…</span>
        )
      ) : (
        <span className="text-xs truncate pointer-events-none">{p.label}</span>
      )}
      {!p.locked && <div onPointerDown={(e) => p.api.down(e, p.track, p.id, 'right')} className={`${edge} right-0`} />}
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
      /** Click on an already-selected block of a multi-selection: select just it if it was not dragged. */
      collapseOnClick: boolean;
    }
  | { type: 'tick'; capId: string; idx: number }
  | { type: 'scrub' }
  | {
      type: 'marquee';
      startT: number;
      startY: number;
      startX: number;
      moved: boolean;
      base: Set<string>;
    }
  | { type: 'row'; row: RowId; startY: number; startH: number };

export const TimelineScrubber: React.FC<TimelineScrubberProps> = ({
  jobId,
  videoUrl,
  duration,
  currentTime,
  isPlaying = false,
  captions,
  emojiSegments,
  layers,
  onSeek,
  onUpdateTimeline,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<Drag | null>(null);

  const safeDuration = Math.max(1, duration);
  const [containerWidth, setContainerWidth] = useState(1000);
  const compact = containerWidth < 640;
  const HEADER_W = compact ? 44 : 132;
  const viewWidth = Math.max(160, containerWidth - HEADER_W);

  const [zoom, setZoom] = useState(1);
  const [scrollX, setScrollX] = useState(0);
  const [selection, setSelection] = useState<Set<string>>(() => new Set());
  const [draft, setDraft] = useState<Map<string, { start: number; end: number }> | null>(null);
  const [snapAt, setSnapAt] = useState<number | null>(null);
  const [snapOn, setSnapOn] = useState<boolean>(() => readStored(SNAP_KEY) !== '0');
  const [hoverT, setHoverT] = useState<number | null>(null);
  const [marquee, setMarquee] = useState<{ t0: number; t1: number; y0: number; y1: number } | null>(null);
  const [rowH, setRowH] = useState<Record<RowId, number>>(readRowHeights);
  const [bodyHeight, setBodyHeight] = useState<number>(() => {
    const stored = Number(readStored(HEIGHT_KEY));
    return Number.isFinite(stored) && stored >= MIN_BODY_H ? Math.min(MAX_BODY_H, stored) : defaultBodyHeight();
  });
  const [collapsed, setCollapsed] = useState<boolean>(() => captions.length === 0 && readStored(COLLAPSED_KEY) === '1');
  const resizeRef = useRef<{ startY: number; startH: number } | null>(null);
  const [wordDrag, setWordDrag] = useState<{ capId: string; idx: number; t: number } | null>(null);

  const capLayer = layers?.captions ?? {};
  const emoLayer = layers?.emojis ?? {};
  const audioLayer = layers?.audio ?? {};
  const audioVol = audioLayer.muted ? 0 : clamp(audioLayer.volume ?? 1, 0, 1);
  const isLocked = useCallback(
    (track: TrackId) => (track === 'cap' ? !!layers?.captions?.locked : !!layers?.emojis?.locked),
    [layers]
  );

  const setLayer = (patch: LayerSettings) => {
    onUpdateTimeline({
      layers: {
        captions: { ...capLayer, ...(patch.captions || {}) },
        emojis: { ...emoLayer, ...(patch.emojis || {}) },
        audio: { ...audioLayer, ...(patch.audio || {}) },
      },
    });
  };

  // ---- Audio loudness, on its own layer ---------------------------------
  const [peaks, setPeaks] = useState<Uint8Array | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const filmCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const { film, version: filmVersion } = useFilmstrip(videoUrl, duration);

  useEffect(() => {
    setPeaks(null);
    if (!jobId) return;
    let cancelled = false;
    fetch(`/api/jobs/${jobId}/waveform`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && Array.isArray(data?.peaks) && data.peaks.length > 0) setPeaks(Uint8Array.from(data.peaks));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [jobId]);

  useEffect(() => writeStored(COLLAPSED_KEY, collapsed ? '1' : '0'), [collapsed]);
  useEffect(() => writeStored(SNAP_KEY, snapOn ? '1' : '0'), [snapOn]);
  useEffect(() => {
    if (captions.length > 0) setCollapsed(false);
  }, [captions.length]);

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

  // ---- Sorted lists and what is playing ---------------------------------
  const sortedCaps = useMemo(() => [...captions].sort((a, b) => a.start - b.start), [captions]);
  const sortedEmos = useMemo(() => [...emojiSegments].sort((a, b) => a.start - b.start), [emojiSegments]);
  const tracks = useMemo<Record<TrackId, TimedItem[]>>(() => ({ cap: sortedCaps, emo: sortedEmos }), [sortedCaps, sortedEmos]);
  const activeCapIdx = findActiveIndex(sortedCaps, currentTime);
  const activeEmoIdx = findActiveIndex(sortedEmos, currentTime);
  const activeCapId = activeCapIdx >= 0 ? sortedCaps[activeCapIdx].id : null;
  const activeEmoId = activeEmoIdx >= 0 ? sortedEmos[activeEmoIdx].id : null;
  const roughIds = useMemo(() => new Set(captions.filter((c) => captionNeedsCheck(c)).map((c) => c.id)), [captions]);

  // Drop selected blocks that no longer exist
  useEffect(() => {
    setSelection((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set(
        [...prev].filter((k) => {
          const { track, id } = parseItemKey(k);
          return tracks[track]?.some((x) => x.id === id);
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

  // Keep the playhead in view while playing / zoomed in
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
      });
    },
    [safeDuration, HEADER_W]
  );

  // Open each clip zoomed in far enough that a typical caption block is wide enough to read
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

  // Wheel: scroll the timeline sideways; Ctrl + wheel (or a trackpad pinch) zooms at the pointer.
  // Attached natively so the page itself does not scroll or zoom.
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
    // Trackpads already scroll sideways; the layer names scroll up and down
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
  const applyRanges = useCallback(
    (ranges: Map<string, { start: number; end: number }>) => {
      let capChanged = false;
      let emoChanged = false;
      const nextCaps = captions.map((c) => {
        const r = ranges.get(itemKey('cap', c.id));
        if (!r || (r.start === c.start && r.end === c.end)) return c;
        capChanged = true;
        return retimeCaption(c, r.start, r.end);
      });
      const nextEmos = emojiSegments.map((s) => {
        const r = ranges.get(itemKey('emo', s.id));
        if (!r || (r.start === s.start && r.end === s.end)) return s;
        emoChanged = true;
        return { ...s, start: r.start, end: r.end };
      });
      if (!capChanged && !emoChanged) return;
      onUpdateTimeline({
        ...(capChanged ? { captions: nextCaps } : {}),
        ...(emoChanged ? { emojiSegments: nextEmos } : {}),
      });
    },
    [captions, emojiSegments, onUpdateTimeline]
  );

  /** Selected blocks on layers that are not locked. */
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
        // Locked layers cannot be changed; a click just moves the playhead.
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
      } else {
        collapseOnClick = selection.size > 1;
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
      dragRef.current = { type: 'tick', capId, idx };
      setWordDrag({ capId, idx, t: c.words[idx].start });
    },
  };
  // Stable object for the memoised blocks; it always calls the latest handlers.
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
  /** Top and bottom (content pixels) of each layer row. */
  const rowSpans = useMemo(() => {
    let y = RULER_H;
    const out = {} as Record<RowId, { top: number; bottom: number }>;
    for (const r of ROWS) {
      out[r] = { top: y, bottom: y + rowH[r] };
      y += rowH[r];
    }
    return out;
  }, [rowH]);

  const onTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    capture(e);
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    dragRef.current = {
      type: 'marquee',
      startT: timeFromClientX(e.clientX),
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

  const onRowResizeDown = (e: React.PointerEvent<HTMLDivElement>, row: RowId) => {
    e.stopPropagation();
    capture(e);
    dragRef.current = { type: 'row', row, startY: e.clientY, startH: rowH[row] };
  };

  /** While dragging near the left/right edge, scroll the timeline along. */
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
    } else if (drag.type === 'row') {
      const h = clamp(drag.startH + (e.clientY - drag.startY), MIN_ROW_H, MAX_ROW_H);
      setRowH((prev) => (prev[drag.row] === h ? prev : { ...prev, [drag.row]: h }));
    } else if (drag.type === 'tick') {
      const c = captions.find((x) => x.id === drag.capId);
      if (!c?.words) return;
      const lo = (c.words[drag.idx - 1]?.start ?? c.start) + 0.05;
      const hi = (c.words[drag.idx]?.end ?? c.end) - 0.05;
      setWordDrag({ capId: drag.capId, idx: drag.idx, t: round2(clamp(timeFromClientX(e.clientX), lo, Math.max(lo, hi))) });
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
        delta,
        duration: safeDuration,
        minLen: MIN_LEN,
        snap: snapOn !== e.altKey ? { extraTargets: [currentTime], tolerance: 8 / pxPerSec } : null,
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
      const touched: Partial<Record<TrackId, TimedItem[]>> = {};
      for (const track of ['cap', 'emo'] as TrackId[]) {
        const span = rowSpans[track];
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
    if (drag.type === 'row') {
      writeStored(ROWS_KEY, JSON.stringify(rowH));
    } else if (drag.type === 'tick') {
      const d = wordDrag;
      setWordDrag(null);
      if (!d) return;
      onUpdateTimeline({
        captions: captions.map((x) =>
          x.id !== d.capId || !x.words
            ? x
            : {
                ...x,
                // Timing is now hand-checked, so these words are no longer "rough".
                words: x.words.map((w, i) =>
                  i === d.idx - 1
                    ? { ...w, end: d.t, confidence: Math.max(w.confidence ?? 0, 0.95) }
                    : i === d.idx
                    ? { ...w, start: d.t, confidence: Math.max(w.confidence ?? 0, 0.95) }
                    : w
                ),
              }
        ),
      });
    } else if (drag.type === 'block') {
      const ranges = draft;
      setDraft(null);
      setSnapAt(null);
      if (!drag.moved) {
        // Plain click: jump to the block's start
        const item = tracks[drag.track].find((x) => x.id === drag.id);
        if (item) onSeek(item.start);
        if (drag.collapseOnClick) setSelection(new Set([itemKey(drag.track, drag.id)]));
        return;
      }
      if (ranges) applyRanges(ranges);
    } else if (drag.type === 'marquee') {
      setMarquee(null);
      if (!drag.moved) {
        // Plain click on an empty spot: move the playhead there
        onSeek(timeFromClientX(e.clientX));
        if (drag.base.size === 0) setSelection(new Set());
      }
    }
  };

  // ---- Toolbar actions ---------------------------------------------------
  const selectedCaption = useMemo(() => {
    const keys = [...selection].filter((k) => k.startsWith('cap:'));
    if (keys.length !== 1) return undefined;
    return captions.find((c) => c.id === parseItemKey(keys[0]).id);
  }, [selection, captions]);
  const activeCaption = activeCapIdx >= 0 ? (sortedCaps[activeCapIdx] as Caption) : undefined;

  const splitTarget =
    selectedCaption && currentTime > selectedCaption.start + MIN_LEN / 2 && currentTime < selectedCaption.end - MIN_LEN / 2
      ? selectedCaption
      : activeCaption && currentTime > activeCaption.start + MIN_LEN / 2 && currentTime < activeCaption.end - MIN_LEN / 2
      ? activeCaption
      : undefined;
  const canSplit = !!splitTarget && !capLayer.locked;

  const splitAtPlayhead = useCallback(() => {
    const target = splitTarget;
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
    const right: Caption = {
      ...target,
      id: newId('cap'),
      start: t,
      text: rightTokens.join(' '),
      words: target.words?.slice(leftTokens.length),
    };
    onUpdateTimeline({ captions: captions.flatMap((c) => (c.id === target.id ? [left, right] : [c])) });
    setSelection(new Set([itemKey('cap', right.id)]));
  }, [splitTarget, capLayer.locked, currentTime, captions, onUpdateTimeline]);

  const addCaptionAtPlayhead = useCallback(() => {
    if (capLayer.locked) return;
    let start = round2(currentTime);
    const inside = sortedCaps.find((c) => start >= c.start && start < c.end);
    if (inside) start = inside.end;
    const next = sortedCaps.find((c) => c.start >= start);
    const end = round2(Math.min(start + 2, next ? next.start : safeDuration));
    if (end - start < MIN_LEN) return;
    const created: Caption = { id: newId('cap'), start, end, text: 'نیا کیپشن', fadeOut: false };
    onUpdateTimeline({ captions: [...captions, created].sort((a, b) => a.start - b.start) });
    setSelection(new Set([itemKey('cap', created.id)]));
    onSeek(start);
  }, [capLayer.locked, currentTime, sortedCaps, safeDuration, captions, onUpdateTimeline, onSeek]);

  const deleteSelected = useCallback(() => {
    if (editableSelection.size === 0) return;
    onUpdateTimeline({
      captions: captions.filter((c) => !editableSelection.has(itemKey('cap', c.id))),
      emojiSegments: emojiSegments.filter((s) => !editableSelection.has(itemKey('emo', s.id))),
    });
    setSelection(new Set());
  }, [editableSelection, captions, emojiSegments, onUpdateTimeline]);

  const duplicateSelected = useCallback(() => {
    if (editableSelection.size === 0) return false;
    const out = duplicateAfter(tracks, editableSelection, safeDuration, () => newId('dup'));
    if (!out) return false;
    const newCaps = out.cap.map((d) => {
      const src = captions.find((c) => c.id === d.from)!;
      return retimeCaption({ ...src, id: newId('cap') }, d.start, d.end);
    });
    const newEmos = out.emo.map((d) => {
      const src = emojiSegments.find((s) => s.id === d.from)!;
      return { ...src, id: newId('em'), start: d.start, end: d.end };
    });
    onUpdateTimeline({
      ...(newCaps.length ? { captions: [...captions, ...newCaps].sort((a, b) => a.start - b.start) } : {}),
      ...(newEmos.length ? { emojiSegments: [...emojiSegments, ...newEmos].sort((a, b) => a.start - b.start) } : {}),
    });
    setSelection(new Set([...newCaps.map((c) => itemKey('cap', c.id)), ...newEmos.map((s) => itemKey('emo', s.id))]));
    return true;
  }, [editableSelection, tracks, safeDuration, captions, emojiSegments, onUpdateTimeline]);
  const canDuplicate = useMemo(
    () => editableSelection.size > 0 && !!duplicateAfter(tracks, editableSelection, safeDuration, () => 'x'),
    [editableSelection, tracks, safeDuration]
  );

  /** Alt + arrows: move the selected blocks a little. */
  const nudgeSelected = useCallback(
    (seconds: number) => {
      const keys = [...editableSelection];
      if (keys.length === 0) return;
      const first = parseItemKey(keys[0]);
      const result = computeDrag({
        tracks,
        grabbed: first,
        selected: editableSelection,
        mode: 'move',
        delta: seconds,
        duration: safeDuration,
        minLen: MIN_LEN,
        snap: null,
      });
      applyRanges(result.ranges);
    },
    [editableSelection, tracks, safeDuration, applyRanges]
  );

  /** [ and ]: pull the selected caption's start or end to the playhead. */
  const setEdgeToPlayhead = useCallback(
    (edge: 'start' | 'end') => {
      if (!selectedCaption || capLayer.locked) return;
      const idx = sortedCaps.findIndex((c) => c.id === selectedCaption.id);
      const c = selectedCaption;
      const prevEnd = idx > 0 ? sortedCaps[idx - 1].end : 0;
      const nextStart = idx < sortedCaps.length - 1 ? sortedCaps[idx + 1].start : safeDuration;
      const start = edge === 'start' ? clamp(currentTime, prevEnd, c.end - MIN_LEN) : c.start;
      const end = edge === 'end' ? clamp(currentTime, c.start + MIN_LEN, nextStart) : c.end;
      onUpdateTimeline({ captions: captions.map((x) => (x.id === c.id ? retimeCaption(x, round2(start), round2(end)) : x)) });
    },
    [selectedCaption, capLayer.locked, sortedCaps, safeDuration, currentTime, captions, onUpdateTimeline]
  );

  /** M: join the selected caption with the one after it. */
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
          deleteSelected();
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
        if (!capLayer.locked) captions.forEach((c) => all.add(itemKey('cap', c.id)));
        if (!emoLayer.locked) emojiSegments.forEach((s) => all.add(itemKey('emo', s.id)));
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
    captions,
    emojiSegments,
    capLayer.locked,
    emoLayer.locked,
    deleteSelected,
    nudgeSelected,
    duplicateSelected,
    splitAtPlayhead,
    setEdgeToPlayhead,
    mergeSelectedWithNext,
  ]);

  // ---- Waveform and frame strip: drawn only for the visible part ----------
  useEffect(() => {
    const canvas = waveCanvasRef.current;
    if (!canvas) return;
    const w = Math.max(1, Math.round(viewWidth));
    const h = Math.max(8, rowH.audio - 2);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    if (!peaks) return;
    const perSec = peaks.length / safeDuration;
    const mid = h / 2;
    const gain = audioLayer.muted ? 0.25 : 0.35 + 0.65 * audioVol;
    ctx.fillStyle = audioLayer.muted ? 'rgba(148, 163, 184, 0.25)' : 'rgba(56, 189, 248, 0.55)';
    for (let x = 0; x < w; x++) {
      const from = Math.floor(((scrollX + x) / pxPerSec) * perSec);
      const to = Math.max(from + 1, Math.floor(((scrollX + x + 1) / pxPerSec) * perSec));
      if (from >= peaks.length) break;
      let top = 0;
      for (let i = from; i < to && i < peaks.length; i++) if (peaks[i] > top) top = peaks[i];
      const bar = Math.max(1, (top / 255) * h * 0.92 * gain);
      ctx.fillRect(x, mid - bar / 2, 1, bar);
    }
  }, [peaks, scrollX, pxPerSec, viewWidth, rowH.audio, safeDuration, audioLayer.muted, audioVol, collapsed]);

  useEffect(() => {
    const canvas = filmCanvasRef.current;
    if (!canvas) return;
    const w = Math.max(1, Math.round(viewWidth));
    const h = Math.max(8, rowH.video - 2);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    if (!film) return;
    const tileH = h - 4;
    const tileW = Math.max(16, (tileH * film.tileW) / film.tileH);
    const endX = safeDuration * pxPerSec;
    for (let x = Math.floor(scrollX / tileW) * tileW; x < scrollX + w && x < endX; x += tileW) {
      const t = Math.min(safeDuration, (x + tileW / 2) / pxPerSec);
      const i = Math.min(film.count - 1, Math.floor((t / safeDuration) * film.count));
      const dx = x - scrollX;
      const dw = Math.min(tileW, endX - x) - 1;
      if (i < film.done) {
        const sw = (dw / tileW) * film.tileW;
        ctx.drawImage(film.sprite, i * film.tileW, 0, sw, film.tileH, dx, 2, dw, tileH);
      } else {
        ctx.fillStyle = 'rgba(51, 65, 85, 0.5)';
        ctx.fillRect(dx, 2, dw, tileH);
      }
    }
  }, [film, filmVersion, scrollX, pxPerSec, viewWidth, rowH.video, safeDuration, collapsed]);

  // ---- Render ------------------------------------------------------------
  const tickStep = pickTickStep(pxPerSec);
  const rulerTicks = useMemo(() => {
    const out: number[] = [];
    for (let t = 0; t <= safeDuration + 0.001; t += tickStep) out.push(round2(t));
    return out.map((t) => (
      <div
        key={t}
        style={{ left: t * pxPerSec }}
        className="absolute top-0 bottom-0 border-l border-slate-700 pl-1 text-[10px] font-mono tabular-nums text-slate-500 flex items-center pointer-events-none"
      >
        {formatTick(t)}
      </div>
    ));
  }, [safeDuration, tickStep, pxPerSec]);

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

  const playheadX = clamp(currentTime, 0, safeDuration) * pxPerSec;
  const editCount = editableSelection.size;

  const btn =
    'px-2 py-1 text-[11px] font-medium rounded-md border border-slate-700 bg-[#111827] text-slate-200 hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-[#111827] flex items-center gap-1 whitespace-nowrap';
  const iconBtn = (on: boolean) =>
    `p-1 rounded-md transition-colors ${on ? 'text-amber-300 bg-amber-500/15' : 'text-slate-500 hover:text-slate-200 hover:bg-slate-800'}`;

  const header = (row: RowId) => {
    const resize = (
      <div
        onPointerDown={(e) => onRowResizeDown(e, row)}
        title="Drag to make this layer taller or shorter"
        className="absolute left-0 right-0 bottom-0 h-1.5 cursor-row-resize hover:bg-amber-400/40 touch-none"
      />
    );
    const shell = (children: React.ReactNode) => (
      <div
        style={{ width: HEADER_W, height: rowH[row] }}
        className="sticky left-0 z-30 shrink-0 flex items-center gap-1 border-r border-b border-slate-800 bg-[#0B0F17] px-1.5 text-[11px] text-slate-300"
      >
        {children}
        {resize}
      </div>
    );
    if (row === 'cap' || row === 'emo') {
      const layer = row === 'cap' ? capLayer : emoLayer;
      const Icon = row === 'cap' ? Type : Smile;
      const name = row === 'cap' ? 'Captions' : 'Emojis';
      const toggle = (key: 'hidden' | 'locked') =>
        setLayer(row === 'cap' ? { captions: { [key]: !layer[key] } } : { emojis: { [key]: !layer[key] } });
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
          <Icon className={`w-3.5 h-3.5 shrink-0 ${row === 'cap' ? 'text-sky-400' : 'text-emerald-400'}`} />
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
          <button
            type="button"
            onClick={() => toggle('locked')}
            aria-pressed={!!layer.locked}
            className={iconBtn(!!layer.locked)}
            title={layer.locked ? `Unlock ${name.toLowerCase()}` : `Lock ${name.toLowerCase()} so they cannot be moved by accident`}
          >
            {layer.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
          </button>
        </>
      );
    }
    if (row === 'video') {
      const making = film && film.done < film.count;
      return shell(
        <>
          <Film className="w-3.5 h-3.5 shrink-0 text-violet-400" />
          {!compact && <span className="min-w-0 flex-1 truncate font-medium">Video</span>}
          {!compact && making && (
            <span className="text-[10px] tabular-nums text-slate-500">{Math.round((film!.done / film!.count) * 100)}%</span>
          )}
        </>
      );
    }
    return shell(
      <>
        <button
          type="button"
          onClick={() => setLayer({ audio: { muted: !audioLayer.muted } })}
          aria-pressed={!!audioLayer.muted}
          className={iconBtn(!!audioLayer.muted)}
          title={audioLayer.muted ? 'Unmute the sound' : 'Mute the sound in the preview and saved video'}
        >
          {audioLayer.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5 text-sky-400" />}
        </button>
        {!compact && (
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={audioLayer.volume ?? 1}
            disabled={!!audioLayer.muted}
            onChange={(e) => setLayer({ audio: { volume: parseFloat(e.target.value) } })}
            aria-label="Volume"
            title={`Volume ${Math.round((audioLayer.volume ?? 1) * 100)}%`}
            className="min-w-0 flex-1 accent-sky-400 disabled:opacity-40"
          />
        )}
      </>
    );
  };

  const trackBg = 'relative shrink-0 border-b border-slate-800/70';

  return (
    <div className="bg-[#0B0F17] border-t border-slate-800 select-none">
      {/* Drag this bar up or down to resize the timeline */}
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
            <button type="button" className={btn} onClick={addCaptionAtPlayhead} disabled={!!capLayer.locked} title="Add a caption at the playhead">
              <PlusCircle className="w-3.5 h-3.5 text-emerald-400" />
              {!compact && 'Add caption'}
            </button>
            <button type="button" className={btn} disabled={!canSplit} onClick={splitAtPlayhead} title="Split the caption at the playhead (S)">
              <Scissors className="w-3.5 h-3.5 text-amber-400" />
              {!compact && (
                <>
                  Split <span className="text-slate-500">S</span>
                </>
              )}
            </button>
            <button
              type="button"
              className={btn}
              disabled={!canDuplicate}
              onClick={duplicateSelected}
              title={editCount === 0 ? 'Select blocks to duplicate them (Ctrl+D)' : canDuplicate ? 'Copy the selected blocks to just after them (Ctrl+D)' : 'No room right after the selection'}
            >
              <Copy className="w-3.5 h-3.5 text-sky-400" />
              {!compact && 'Duplicate'}
            </button>
            <button type="button" className={btn} disabled={editCount === 0} onClick={deleteSelected} title="Delete the selected blocks (Delete)">
              <Trash2 className="w-3.5 h-3.5 text-red-400" />
              {!compact && (editCount > 1 ? `Delete ${editCount}` : 'Delete')}
            </button>
            <button
              type="button"
              className={iconBtn(snapOn) + ' border border-slate-700'}
              onClick={() => setSnapOn((v) => !v)}
              aria-pressed={snapOn}
              title={snapOn ? 'Snapping on: blocks stick to the playhead and other blocks (hold Alt to skip)' : 'Snapping off (hold Alt to snap)'}
            >
              <Magnet className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex min-w-0 items-center gap-1.5">
            <span className="hidden xl:inline truncate text-[11px] text-slate-500">
              Click to jump · drag blocks to move, edges to trim · Shift/Ctrl-click or drag a box to select · ? shortcuts
            </span>
            <span className="whitespace-nowrap font-mono tabular-nums text-[11px] text-slate-300 mx-1">
              {currentTime.toFixed(1)}s / {safeDuration.toFixed(1)}s
            </span>
            <button type="button" className={btn} onClick={() => zoomToCentre(zoom * 0.8)} disabled={zoom <= 1} title="Zoom out">
              <Minus className="w-3.5 h-3.5" />
            </button>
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
            <button type="button" className={btn} onClick={() => zoomToCentre(zoom * 1.25)} disabled={zoom >= MAX_ZOOM} title="Zoom in">
              <Plus className="w-3.5 h-3.5" />
            </button>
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

        <div
          ref={scrollRef}
          onScroll={onScroll}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onPointerLeave={() => hoverT !== null && !dragRef.current && setHoverT(null)}
          style={{ height: bodyHeight, display: collapsed ? 'none' : undefined }}
          className="relative overflow-auto bg-[#111827] border border-slate-800 rounded-lg"
        >
          <div style={{ width: HEADER_W + contentWidth }} className="relative">
            {/* Ruler: click or drag to scrub */}
            <div className="sticky top-0 z-40 flex" style={{ height: RULER_H }}>
              <div
                style={{ width: HEADER_W }}
                className="sticky left-0 z-50 shrink-0 border-r border-b border-slate-800 bg-[#0B0F17] px-1.5 flex items-center text-[10px] font-mono tabular-nums text-amber-300"
              >
                {hoverT !== null ? formatTick(round2(hoverT)) : formatTick(round2(currentTime))}
              </div>
              <div
                onPointerDown={onRulerPointerDown}
                style={{ width: contentWidth }}
                className="relative shrink-0 border-b border-slate-800 bg-[#0B0F17] cursor-col-resize touch-none"
              >
                {rulerTicks}
                {/* Playhead handle: drag it to scrub */}
                <div
                  style={{ left: playheadX }}
                  className="absolute bottom-0 -ml-[6px] w-3 h-3 rounded-sm bg-amber-400 shadow pointer-events-none"
                />
              </div>
            </div>

            {/* Captions */}
            <div className="flex">
              {header('cap')}
              <div style={{ width: contentWidth, height: rowH.cap }} className={trackBg} onPointerDown={onTrackPointerDown}>
                {captions.length === 0 && (
                  <div className="sticky left-0 flex h-full items-center justify-center px-4 pointer-events-none" style={{ width: viewWidth }}>
                    <span className="rounded-lg border border-slate-800 bg-[#0B0F17]/80 px-3 py-1 text-center text-[11px] text-slate-500">
                      Caption timing blocks will appear here after transcription.
                    </span>
                  </div>
                )}
                {captionBlocks}
              </div>
            </div>

            {/* Emojis */}
            <div className="flex">
              {header('emo')}
              <div style={{ width: contentWidth, height: rowH.emo }} className={trackBg} onPointerDown={onTrackPointerDown}>
                {emojiBlocks}
              </div>
            </div>

            {/* Video (frame strip) */}
            <div className="flex">
              {header('video')}
              <div style={{ width: contentWidth, height: rowH.video }} className={trackBg} onPointerDown={onTrackPointerDown}>
                <canvas
                  ref={filmCanvasRef}
                  aria-hidden="true"
                  className="absolute top-0 pointer-events-none"
                  style={{ left: scrollX, width: viewWidth, height: rowH.video - 2 }}
                />
              </div>
            </div>

            {/* Audio (waveform) */}
            <div className="flex">
              {header('audio')}
              <div style={{ width: contentWidth, height: rowH.audio }} className={trackBg} onPointerDown={onTrackPointerDown}>
                <canvas
                  ref={waveCanvasRef}
                  aria-hidden="true"
                  className="absolute top-0 pointer-events-none"
                  style={{ left: scrollX, width: viewWidth, height: rowH.audio - 2 }}
                />
              </div>
            </div>

            {/* Lines over the tracks: hover time, snap guide, selection box, playhead */}
            {hoverT !== null && (
              <div
                style={{ left: HEADER_W + hoverT * pxPerSec, top: RULER_H }}
                className="absolute bottom-0 w-px bg-slate-300/30 pointer-events-none z-20"
              />
            )}
            {snapAt !== null && (
              <div
                style={{ left: HEADER_W + snapAt * pxPerSec, top: RULER_H }}
                className="absolute bottom-0 border-l border-dashed border-amber-300 pointer-events-none z-20"
              />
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
            <div
              style={{ left: HEADER_W + playheadX, top: RULER_H }}
              className="absolute bottom-0 w-px bg-amber-400 pointer-events-none z-[25]"
            />
          </div>
        </div>
      </div>
    </div>
  );
};

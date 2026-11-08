import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus, Scissors, Trash2, PlusCircle, Maximize2, ChevronDown, ChevronUp } from 'lucide-react';
import { Caption, EmojiSegment } from '../types/studio';
import { captionNeedsCheck } from './CaptionEditorPanel';
import { mergeCaptionWithNext } from '../utils/urduSegmenter';

interface TimelineScrubberProps {
  /** Used to load the audio waveform for this clip. */
  jobId?: string;
  duration: number;
  currentTime: number;
  isPlaying?: boolean;
  captions: Caption[];
  emojiSegments: EmojiSegment[];
  onSeek: (timeSec: number) => void;
  onUpdateCaptions: (captions: Caption[]) => void;
  onUpdateEmojis: (segments: EmojiSegment[]) => void;
}

type TrackKind = 'cap' | 'emo';
type DragMode = 'move' | 'left' | 'right';

interface DragState {
  kind: TrackKind;
  id: string;
  mode: DragMode;
  startX: number;
  origStart: number;
  origEnd: number;
  moved: boolean;
}

interface Draft {
  kind: TrackKind;
  id: string;
  start: number;
  end: number;
}

const MIN_LEN = 0.3;
const MIN_BODY_H = 96;
const MAX_BODY_H = 420;
const DEFAULT_BODY_H = 150;
/** Shorter default on short windows so the caption list keeps enough room. */
function defaultBodyHeight(): number {
  try {
    return window.innerHeight < 820 ? MIN_BODY_H + 16 : DEFAULT_BODY_H;
  } catch {
    return DEFAULT_BODY_H;
  }
}
const HEIGHT_KEY = 'ucs.timeline.height';
const COLLAPSED_KEY = 'ucs.timeline.collapsed';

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
const MAX_ZOOM = 24;
/** A caption block this wide shows a few Urdu words. */
const READABLE_BLOCK_PX = 110;
/** The automatic zoom always keeps at least this much of the clip in view. */
const MIN_VISIBLE_SEC = 20;
const round2 = (n: number) => Number(n.toFixed(2));
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Re-time a caption's words so they keep their relative position inside the new range. */
function retimeCaption(c: Caption, start: number, end: number): Caption {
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

function pickTickStep(pxPerSec: number): number {
  const steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120];
  return steps.find((s) => s * pxPerSec >= 56) ?? 120;
}

function formatTick(t: number): string {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  const sText = Number.isInteger(s) ? String(s).padStart(2, '0') : s.toFixed(1).padStart(4, '0');
  return `${m}:${sText}`;
}

export const TimelineScrubber: React.FC<TimelineScrubberProps> = ({
  jobId,
  duration,
  currentTime,
  isPlaying = false,
  captions,
  emojiSegments,
  onSeek,
  onUpdateCaptions,
  onUpdateEmojis,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const scrubbingRef = useRef(false);

  const safeDuration = Math.max(1, duration);
  const [viewWidth, setViewWidth] = useState(800);
  const [zoom, setZoom] = useState(1);
  const [selected, setSelected] = useState<{ kind: TrackKind; id: string } | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [bodyHeight, setBodyHeight] = useState<number>(() => {
    const stored = Number(readStored(HEIGHT_KEY));
    return Number.isFinite(stored) && stored >= MIN_BODY_H ? Math.min(MAX_BODY_H, stored) : defaultBodyHeight();
  });
  const [collapsed, setCollapsed] = useState<boolean>(() => captions.length === 0 && readStored(COLLAPSED_KEY) === '1');
  const resizeRef = useRef<{ startY: number; startH: number } | null>(null);

  // Audio loudness, drawn behind the caption blocks so you can see where the voice really is.
  const [peaks, setPeaks] = useState<Uint8Array | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Dragging the marker between two words moves just that boundary.
  const [wordDrag, setWordDrag] = useState<{ capId: string; idx: number; t: number } | null>(null);
  const wordDragRef = useRef<{ capId: string; idx: number } | null>(null);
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
    const update = () => setViewWidth(Math.max(200, el.clientWidth));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pxPerSec = (viewWidth / safeDuration) * zoom;
  const contentWidth = Math.max(viewWidth, safeDuration * pxPerSec);

  // Clear a stale selection when the clip or its items change
  useEffect(() => {
    if (!selected) return;
    const list = selected.kind === 'cap' ? captions : emojiSegments;
    if (!list.some((x) => x.id === selected.id)) setSelected(null);
  }, [captions, emojiSegments, selected]);

  // Keep the playhead visible while playing / zoomed in
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || zoom <= 1 || scrubbingRef.current || dragRef.current) return;
    const x = currentTime * pxPerSec;
    const margin = 60;
    if (x < el.scrollLeft + margin || x > el.scrollLeft + el.clientWidth - margin) {
      el.scrollLeft = Math.max(0, x - el.clientWidth * (isPlaying ? 0.15 : 0.5));
    }
  }, [currentTime, pxPerSec, zoom, isPlaying]);

  const timeFromClientX = useCallback(
    (clientX: number) => {
      const el = scrollRef.current;
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      const x = clientX - rect.left + el.scrollLeft;
      return round2(clamp(x / pxPerSec, 0, safeDuration));
    },
    [pxPerSec, safeDuration]
  );

  // ---- Zoom -------------------------------------------------------------
  const zoomAround = useCallback(
    (nextZoom: number, anchorTime: number, anchorOffsetPx: number) => {
      const z = clamp(nextZoom, 1, MAX_ZOOM);
      setZoom(z);
      requestAnimationFrame(() => {
        const el = scrollRef.current;
        if (!el) return;
        const newPps = (el.clientWidth / safeDuration) * z;
        el.scrollLeft = Math.max(0, anchorTime * newPps - anchorOffsetPx);
      });
    },
    [safeDuration]
  );

  // Open each clip zoomed in far enough that a typical caption block is wide enough to read
  // (instead of squeezing the whole clip into the window). Done once per clip; Fit still shows it all.
  const autoZoomedForRef = useRef<string | null>(null);
  useEffect(() => {
    const key = jobId ?? '';
    const width = scrollRef.current?.clientWidth ?? 0;
    if (autoZoomedForRef.current === key || captions.length === 0 || width <= 200) return;
    autoZoomedForRef.current = key;
    const lengths = captions
      .map((c) => c.end - c.start)
      .filter((len) => Number.isFinite(len) && len > 0.05)
      .sort((a, b) => a - b);
    if (lengths.length === 0) return;
    const typical = Math.max(0.8, lengths[Math.floor(lengths.length / 2)]);
    const readablePxPerSec = READABLE_BLOCK_PX / typical;
    // Never zoom in so far that less than MIN_VISIBLE_SEC of the clip is on screen.
    const maxAutoZoom = Math.max(1, safeDuration / MIN_VISIBLE_SEC);
    const nextZoom = clamp((readablePxPerSec * safeDuration) / width, 1, Math.min(MAX_ZOOM, maxAutoZoom));
    if (nextZoom > 1.15) zoomAround(nextZoom, currentTime, width * 0.3);
    else setZoom(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId, captions.length, viewWidth]);

  const zoomByButton = (factor: number) => {
    const el = scrollRef.current;
    const offset = el ? el.clientWidth / 2 : 0;
    const anchor = el ? (el.scrollLeft + offset) / pxPerSec : currentTime;
    zoomAround(zoom * factor, anchor, offset);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const el = scrollRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const offset = e.clientX - rect.left;
    const anchor = (el.scrollLeft + offset) / pxPerSec;
    zoomAround(zoom * (e.deltaY < 0 ? 1.25 : 0.8), anchor, offset);
  };

  // ---- Scrubbing on the ruler ------------------------------------------
  const onRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    scrubbingRef.current = true;
    onSeek(timeFromClientX(e.clientX));
  };
  const onRulerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbingRef.current) return;
    onSeek(timeFromClientX(e.clientX));
  };
  const onRulerPointerUp = () => {
    scrubbingRef.current = false;
  };

  // ---- Dragging blocks ---------------------------------------------------
  const sortedFor = useCallback(
    (kind: TrackKind) =>
      [...(kind === 'cap' ? captions : emojiSegments)].sort((a, b) => a.start - b.start),
    [captions, emojiSegments]
  );

  const computeDraft = useCallback(
    (drag: DragState, clientX: number): Draft => {
      const delta = (clientX - drag.startX) / pxPerSec;
      const list = sortedFor(drag.kind);
      const idx = list.findIndex((x) => x.id === drag.id);
      const prevEnd = idx > 0 ? Math.min(list[idx - 1].end, drag.origStart) : 0;
      const nextStart =
        idx >= 0 && idx < list.length - 1 ? Math.max(list[idx + 1].start, drag.origEnd) : safeDuration;
      const snapPx = 8 / pxPerSec;
      // Snap to the playhead and to the edges of the other blocks on the same track.
      const targets = [currentTime, ...list.filter((x) => x.id !== drag.id).flatMap((x) => [x.start, x.end])];
      const snap = (t: number) => {
        let best = t;
        let bestDist = snapPx;
        for (const target of targets) {
          const d = Math.abs(t - target);
          if (d <= bestDist) {
            best = target;
            bestDist = d;
          }
        }
        return best;
      };
      const len = drag.origEnd - drag.origStart;

      let start = drag.origStart;
      let end = drag.origEnd;
      if (drag.mode === 'move') {
        let s = drag.origStart + delta;
        const snapped = snap(s);
        s = snapped !== s ? snapped : snap(s + len) !== s + len ? snap(s + len) - len : s;
        start = clamp(s, prevEnd, Math.max(prevEnd, nextStart - len));
        end = start + len;
      } else if (drag.mode === 'left') {
        start = clamp(snap(drag.origStart + delta), prevEnd, drag.origEnd - MIN_LEN);
      } else {
        end = clamp(snap(drag.origEnd + delta), drag.origStart + MIN_LEN, nextStart);
      }
      return { kind: drag.kind, id: drag.id, start: round2(start), end: round2(end) };
    },
    [pxPerSec, sortedFor, safeDuration, currentTime]
  );

  const beginDrag = (
    e: React.PointerEvent<HTMLElement>,
    kind: TrackKind,
    item: { id: string; start: number; end: number },
    mode: DragMode
  ) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setSelected({ kind, id: item.id });
    dragRef.current = {
      kind,
      id: item.id,
      mode,
      startX: e.clientX,
      origStart: item.start,
      origEnd: item.end,
      moved: false,
    };
  };

  const onBlockPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (!drag.moved && Math.abs(e.clientX - drag.startX) < 3) return;
    drag.moved = true;
    setDraft(computeDraft(drag, e.clientX));
  };

  const onBlockPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;
    if (!drag.moved) {
      // plain click: jump the playhead to the block start
      onSeek(drag.origStart);
      setDraft(null);
      return;
    }
    const final = computeDraft(drag, e.clientX);
    setDraft(null);
    if (final.start === drag.origStart && final.end === drag.origEnd) return;
    if (drag.kind === 'cap') {
      onUpdateCaptions(
        captions.map((c) => (c.id === final.id ? retimeCaption(c, final.start, final.end) : c))
      );
    } else {
      onUpdateEmojis(
        emojiSegments.map((s) => (s.id === final.id ? { ...s, start: final.start, end: final.end } : s))
      );
    }
  };

  const rangeOf = (kind: TrackKind, item: { id: string; start: number; end: number }) =>
    draft && draft.kind === kind && draft.id === item.id
      ? { start: draft.start, end: draft.end }
      : { start: item.start, end: item.end };

  // ---- Toolbar actions ---------------------------------------------------
  const selectedCaption =
    selected?.kind === 'cap' ? captions.find((c) => c.id === selected.id) : undefined;
  const activeCaption = captions.find((c) => currentTime >= c.start && currentTime <= c.end);

  const splitAtPlayhead = useCallback(() => {
    const target =
      selectedCaption && currentTime > selectedCaption.start + 0.15 && currentTime < selectedCaption.end - 0.15
        ? selectedCaption
        : activeCaption;
    if (!target) return;
    const t = round2(currentTime);
    if (t < target.start + MIN_LEN / 2 || t > target.end - MIN_LEN / 2) return;

    const tokens = target.text.split(/\s+/).filter(Boolean);
    let leftTokens: string[];
    let rightTokens: string[];
    if (target.words && target.words.length > 1) {
      const leftCount = target.words.filter((w) => (w.start + w.end) / 2 < t).length;
      const n = clamp(leftCount, 1, target.words.length - 1);
      leftTokens = tokens.slice(0, n);
      rightTokens = tokens.slice(n);
    } else {
      const n = clamp(
        Math.round(((t - target.start) / (target.end - target.start)) * tokens.length),
        1,
        Math.max(1, tokens.length - 1)
      );
      leftTokens = tokens.slice(0, n);
      rightTokens = tokens.slice(n);
    }
    if (leftTokens.length === 0 || rightTokens.length === 0) return;

    const left: Caption = {
      ...target,
      end: t,
      text: leftTokens.join(' '),
      words: target.words?.filter((w) => (w.start + w.end) / 2 < t).slice(0, leftTokens.length),
    };
    const right: Caption = {
      ...target,
      id: `cap-${Date.now().toString(36)}`,
      start: t,
      text: rightTokens.join(' '),
      words: target.words?.slice(leftTokens.length),
    };
    onUpdateCaptions(captions.flatMap((c) => (c.id === target.id ? [left, right] : [c])));
    setSelected({ kind: 'cap', id: right.id });
  }, [selectedCaption, activeCaption, currentTime, captions, onUpdateCaptions]);

  const addCaptionAtPlayhead = useCallback(() => {
    const sorted = sortedFor('cap') as Caption[];
    let start = round2(currentTime);
    const inside = sorted.find((c) => start >= c.start && start < c.end);
    if (inside) start = inside.end;
    const next = sorted.find((c) => c.start >= start);
    const limit = next ? next.start : safeDuration;
    const end = round2(Math.min(start + 2, limit));
    if (end - start < MIN_LEN) return;
    const created: Caption = {
      id: `cap-${Date.now().toString(36)}`,
      start,
      end,
      text: 'نیا کیپشن',
      fadeOut: false,
    };
    onUpdateCaptions([...captions, created].sort((a, b) => a.start - b.start));
    setSelected({ kind: 'cap', id: created.id });
    onSeek(start);
  }, [sortedFor, currentTime, safeDuration, captions, onUpdateCaptions, onSeek]);

  const deleteSelected = useCallback(() => {
    if (!selected) return;
    if (selected.kind === 'cap') {
      onUpdateCaptions(captions.filter((c) => c.id !== selected.id));
    } else {
      onUpdateEmojis(emojiSegments.filter((s) => s.id !== selected.id));
    }
    setSelected(null);
  }, [selected, captions, emojiSegments, onUpdateCaptions, onUpdateEmojis]);

  /** [ and ]: pull the selected caption's start or end to the playhead. */
  const setEdgeToPlayhead = useCallback(
    (edge: 'start' | 'end') => {
      if (selected?.kind !== 'cap') return;
      const list = sortedFor('cap') as Caption[];
      const idx = list.findIndex((c) => c.id === selected.id);
      if (idx < 0) return;
      const c = list[idx];
      const prevEnd = idx > 0 ? list[idx - 1].end : 0;
      const nextStart = idx < list.length - 1 ? list[idx + 1].start : safeDuration;
      const start = edge === 'start' ? clamp(currentTime, prevEnd, c.end - MIN_LEN) : c.start;
      const end = edge === 'end' ? clamp(currentTime, c.start + MIN_LEN, nextStart) : c.end;
      onUpdateCaptions(captions.map((x) => (x.id === c.id ? retimeCaption(x, round2(start), round2(end)) : x)));
    },
    [selected, sortedFor, safeDuration, currentTime, captions, onUpdateCaptions]
  );

  /** M: join the selected caption with the one after it. */
  const mergeSelectedWithNext = useCallback(() => {
    if (selected?.kind !== 'cap') return;
    const list = sortedFor('cap') as Caption[];
    const idx = list.findIndex((c) => c.id === selected.id);
    if (idx < 0 || idx >= list.length - 1) return;
    // Same rules as Merge in the caption list.
    const next = mergeCaptionWithNext(list, idx, safeDuration);
    onUpdateCaptions(next);
    const joined = next.find((c) => c.start === list[idx].start) ?? next[idx];
    if (joined) setSelected({ kind: 'cap', id: joined.id });
  }, [selected, sortedFor, safeDuration, onUpdateCaptions]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.target as HTMLElement)?.isContentEditable) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selected) {
          e.preventDefault();
          deleteSelected();
        }
      } else if ((e.key === 's' || e.key === 'S') && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        splitAtPlayhead();
      } else if (e.key === '[' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setEdgeToPlayhead('start');
      } else if (e.key === ']' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setEdgeToPlayhead('end');
      } else if ((e.key === 'm' || e.key === 'M') && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        mergeSelectedWithNext();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, deleteSelected, splitAtPlayhead, setEdgeToPlayhead, mergeSelectedWithNext]);

  const onTickDown = (e: React.PointerEvent<HTMLElement>, c: Caption, idx: number) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    wordDragRef.current = { capId: c.id, idx };
    setSelected({ kind: 'cap', id: c.id });
    setWordDrag({ capId: c.id, idx, t: c.words![idx].start });
  };
  const onTickMove = (e: React.PointerEvent<HTMLElement>, c: Caption) => {
    const d = wordDragRef.current;
    if (!d || d.capId !== c.id || !c.words) return;
    const lo = (c.words[d.idx - 1]?.start ?? c.start) + 0.05;
    const hi = (c.words[d.idx]?.end ?? c.end) - 0.05;
    setWordDrag({ capId: c.id, idx: d.idx, t: round2(clamp(timeFromClientX(e.clientX), lo, Math.max(lo, hi))) });
  };
  const onTickUp = (c: Caption) => {
    const d = wordDragRef.current;
    wordDragRef.current = null;
    const draft = wordDrag;
    setWordDrag(null);
    if (!d || !draft || draft.capId !== c.id || !c.words) return;
    onUpdateCaptions(
      captions.map((x) =>
        x.id !== c.id || !x.words
          ? x
          : {
              ...x,
              // Timing is now hand-checked, so these words are no longer "rough".
              words: x.words.map((w, i) =>
                i === d.idx - 1 ? { ...w, end: draft.t, confidence: Math.max(w.confidence ?? 0, 0.95) }
                : i === d.idx ? { ...w, start: draft.t, confidence: Math.max(w.confidence ?? 0, 0.95) }
                : w
              ),
            }
      )
    );
  };

  // ---- Waveform drawing ---------------------------------------------------
  useEffect(() => {
    const canvas = waveCanvasRef.current;
    if (!canvas || !peaks) return;
    const width = Math.max(200, Math.min(12000, Math.round(contentWidth)));
    const height = 64;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.38)';
    const perPixel = peaks.length / width;
    const mid = height / 2;
    for (let x = 0; x < width; x++) {
      const from = Math.floor(x * perPixel);
      const to = Math.max(from + 1, Math.floor((x + 1) * perPixel));
      let top = 0;
      for (let i = from; i < to && i < peaks.length; i++) if (peaks[i] > top) top = peaks[i];
      const h = Math.max(1, (top / 255) * height * 0.92);
      ctx.fillRect(x, mid - h / 2, 1, h);
    }
  }, [peaks, contentWidth]);

  // ---- Render ------------------------------------------------------------
  const tickStep = pickTickStep(pxPerSec);
  const ticks = useMemo(() => {
    const out: number[] = [];
    for (let t = 0; t <= safeDuration + 0.001; t += tickStep) out.push(round2(t));
    return out;
  }, [safeDuration, tickStep]);

  const playheadX = clamp(currentTime, 0, safeDuration) * pxPerSec;
  const canSplit =
    !!(selectedCaption ?? activeCaption) &&
    (() => {
      const c = selectedCaption && currentTime > selectedCaption.start && currentTime < selectedCaption.end ? selectedCaption : activeCaption;
      return !!c && currentTime > c.start + MIN_LEN / 2 && currentTime < c.end - MIN_LEN / 2;
    })();

  const btn =
    'px-2 py-1 text-[11px] font-medium rounded-md border border-slate-700 bg-[#111827] text-slate-200 hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-[#111827] flex items-center gap-1 whitespace-nowrap';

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
      <div className="px-4 sm:px-6 pb-2">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" className={btn} onClick={addCaptionAtPlayhead} title="Add a caption at the playhead">
            <PlusCircle className="w-3.5 h-3.5 text-emerald-400" />
            Add caption
          </button>
          <button
            type="button"
            className={btn}
            disabled={!canSplit}
            onClick={splitAtPlayhead}
            title="Split the caption at the playhead (S)"
          >
            <Scissors className="w-3.5 h-3.5 text-amber-400" />
            Split <span className="text-slate-500">S</span>
          </button>
          <button
            type="button"
            className={btn}
            disabled={!selected}
            onClick={deleteSelected}
            title="Delete the selected block (Delete)"
          >
            <Trash2 className="w-3.5 h-3.5 text-red-400" />
            Delete
          </button>
        </div>

        <div className="flex min-w-0 items-center gap-1.5">
          {/* Full help on wide screens; just the way to the shortcuts list on narrower ones. */}
          <span className="hidden 2xl:inline truncate text-[11px] text-slate-500">
            Drag a block to move it, its edges to trim. S split · [ ] set start/end at the playhead · M merge · Ctrl + scroll to zoom · ? all shortcuts
          </span>
          <span className="hidden md:inline 2xl:hidden whitespace-nowrap text-[11px] text-slate-500">
            Drag blocks to move or trim · press ? for shortcuts
          </span>
          <span className="whitespace-nowrap font-mono tabular-nums text-[11px] text-slate-300 mx-1">
            {currentTime.toFixed(1)}s / {safeDuration.toFixed(1)}s
          </span>
          <button type="button" className={btn} onClick={() => zoomByButton(0.8)} disabled={zoom <= 1} title="Zoom out">
            <Minus className="w-3.5 h-3.5" />
          </button>
          <span className="text-[11px] text-slate-400 w-9 text-center tabular-nums">{Math.round(zoom * 100)}%</span>
          <button type="button" className={btn} onClick={() => zoomByButton(1.25)} disabled={zoom >= MAX_ZOOM} title="Zoom in">
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button type="button" className={btn} onClick={() => zoomAround(1, 0, 0)} disabled={zoom === 1} title="Fit whole clip">
            <Maximize2 className="w-3.5 h-3.5" />
            Fit
          </button>
          <button
            type="button"
            className={btn}
            onClick={() => setCollapsed((c) => !c)}
            title={collapsed ? 'Show the timeline' : 'Hide the timeline'}
          >
            {collapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            {collapsed ? 'Show' : 'Hide'}
          </button>
        </div>
      </div>

      <div
        ref={scrollRef}
        onWheel={handleWheel}
        style={{ height: bodyHeight, display: collapsed ? 'none' : undefined }}
        className="relative overflow-x-auto overflow-y-hidden bg-[#111827] border border-slate-800 rounded-lg"
      >
        <div style={{ width: contentWidth }} className="relative h-full flex flex-col">
          {/* Ruler: click or drag to scrub */}
          <div
            onPointerDown={onRulerPointerDown}
            onPointerMove={onRulerPointerMove}
            onPointerUp={onRulerPointerUp}
            onPointerCancel={onRulerPointerUp}
            className="relative h-6 shrink-0 border-b border-slate-800 bg-[#0B0F17]/80 cursor-col-resize touch-none"
          >
            {ticks.map((t) => (
              <div
                key={t}
                style={{ left: t * pxPerSec }}
                className="absolute top-0 bottom-0 border-l border-slate-700 pl-1 text-[10px] font-mono tabular-nums text-slate-500 flex items-center pointer-events-none"
              >
                {formatTick(t)}
              </div>
            ))}
          </div>

          {/* Captions track */}
          <div
            className="relative flex-[4] min-h-0 border-b border-slate-800/60"
            onPointerDown={() => setSelected(null)}
          >
            {peaks && (
              <canvas
                ref={waveCanvasRef}
                aria-hidden="true"
                className="absolute inset-0 h-full w-full pointer-events-none"
                style={{ width: contentWidth }}
              />
            )}
            <span className="absolute left-1 top-0.5 text-[9px] uppercase tracking-wide text-slate-600 pointer-events-none z-0">
              Captions
            </span>
            {captions.length === 0 && (
              <div className="absolute inset-0 flex items-center justify-center px-4 pointer-events-none">
                <span className="rounded-lg border border-slate-800 bg-[#0B0F17]/80 px-3 py-2 text-center text-[11px] text-slate-500">
                  Caption timing blocks will appear here after transcription.
                </span>
              </div>
            )}
            {captions.map((c) => {
              const r = rangeOf('cap', c);
              const active = currentTime >= r.start && currentTime <= r.end;
              const isSel = selected?.kind === 'cap' && selected.id === c.id;
              return (
                <div
                  key={c.id}
                  style={{ left: r.start * pxPerSec, width: Math.max(8, (r.end - r.start) * pxPerSec) }}
                  title={`${c.text}\n${r.start.toFixed(2)}s – ${r.end.toFixed(2)}s${captionNeedsCheck(c) ? '\nRough timing: check this line' : ''}`}
                  onPointerDown={(e) => beginDrag(e, 'cap', c, 'move')}
                  onPointerMove={onBlockPointerMove}
                  onPointerUp={onBlockPointerUp}
                  onPointerCancel={onBlockPointerUp}
                  className={`absolute top-1 bottom-1 rounded-md border cursor-grab active:cursor-grabbing touch-none overflow-hidden flex items-center ${
                    isSel
                      ? 'bg-amber-500/35 border-amber-300 text-amber-50 ring-1 ring-amber-300 z-10'
                      : active
                      ? 'bg-amber-500/25 border-amber-400 text-amber-100'
                      : captionNeedsCheck(c)
                      ? 'bg-amber-500/10 border-amber-400/70 border-dashed text-amber-100 hover:bg-amber-500/20'
                      : 'bg-sky-500/20 border-sky-500/50 text-sky-100 hover:bg-sky-500/30'
                  }`}
                >
                  <div
                    onPointerDown={(e) => beginDrag(e, 'cap', c, 'left')}
                    onPointerMove={onBlockPointerMove}
                    onPointerUp={onBlockPointerUp}
                    onPointerCancel={onBlockPointerUp}
                    className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize bg-white/10 hover:bg-white/30 z-10"
                  />
                  {c.words && c.words.length > 1 && (r.end - r.start) * pxPerSec > 70 &&
                    c.words.slice(1).map((w, wi) => {
                      const idx = wi + 1;
                      const t = wordDrag && wordDrag.capId === c.id && wordDrag.idx === idx ? wordDrag.t : w.start;
                      return (
                        <span
                          key={`${c.id}-tick-${wi}`}
                          title="Drag to move the boundary between these two words"
                          onPointerDown={(e) => onTickDown(e, c, idx)}
                          onPointerMove={(e) => onTickMove(e, c)}
                          onPointerUp={() => onTickUp(c)}
                          onPointerCancel={() => onTickUp(c)}
                          style={{ left: `${clamp(((t - c.start) / Math.max(0.01, c.end - c.start)) * 100, 0, 100)}%` }}
                          className="absolute top-0 bottom-0 z-[5] -ml-1.5 w-3 cursor-col-resize touch-none"
                        >
                          <span aria-hidden="true" className="absolute left-1/2 top-1 bottom-1 w-px bg-white/35 pointer-events-none" />
                        </span>
                      );
                    })}
                  {(r.end - r.start) * pxPerSec >= 44 ? (
                    <span className="relative font-urdu text-[14px] leading-6 truncate w-full px-3 text-right pointer-events-none drop-shadow" dir="rtl" lang="ur">
                      {c.text}
                    </span>
                  ) : (
                    <span className="w-full text-center text-[10px] text-sky-200/70 pointer-events-none">…</span>
                  )}
                  <div
                    onPointerDown={(e) => beginDrag(e, 'cap', c, 'right')}
                    onPointerMove={onBlockPointerMove}
                    onPointerUp={onBlockPointerUp}
                    onPointerCancel={onBlockPointerUp}
                    className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize bg-white/10 hover:bg-white/30 z-10"
                  />
                </div>
              );
            })}
          </div>

          {/* Emoji track */}
          <div className="relative flex-[1] min-h-[30px]" onPointerDown={() => setSelected(null)}>
            <span className="absolute left-1 top-0.5 text-[9px] uppercase tracking-wide text-slate-600 pointer-events-none">
              Emoji pauses
            </span>
            {emojiSegments.map((seg) => {
              const r = rangeOf('emo', seg);
              const active = currentTime >= r.start && currentTime <= r.end;
              const isSel = selected?.kind === 'emo' && selected.id === seg.id;
              return (
                <div
                  key={seg.id}
                  style={{ left: r.start * pxPerSec, width: Math.max(8, (r.end - r.start) * pxPerSec) }}
                  title={`Emojis ${seg.emojis}\n${r.start.toFixed(2)}s – ${r.end.toFixed(2)}s`}
                  onPointerDown={(e) => beginDrag(e, 'emo', seg, 'move')}
                  onPointerMove={onBlockPointerMove}
                  onPointerUp={onBlockPointerUp}
                  onPointerCancel={onBlockPointerUp}
                  className={`absolute top-1 bottom-1 rounded-md border cursor-grab active:cursor-grabbing touch-none overflow-hidden flex items-center justify-center ${
                    isSel
                      ? 'bg-emerald-500/35 border-emerald-300 ring-1 ring-emerald-300 z-10'
                      : active
                      ? 'bg-emerald-500/30 border-emerald-400'
                      : 'bg-emerald-500/10 border-emerald-500/40 hover:bg-emerald-500/20'
                  }`}
                >
                  <div
                    onPointerDown={(e) => beginDrag(e, 'emo', seg, 'left')}
                    onPointerMove={onBlockPointerMove}
                    onPointerUp={onBlockPointerUp}
                    onPointerCancel={onBlockPointerUp}
                    className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize bg-white/10 hover:bg-white/30 z-10"
                  />
                  <span className="text-xs truncate pointer-events-none">{seg.emojis}</span>
                  <div
                    onPointerDown={(e) => beginDrag(e, 'emo', seg, 'right')}
                    onPointerMove={onBlockPointerMove}
                    onPointerUp={onBlockPointerUp}
                    onPointerCancel={onBlockPointerUp}
                    className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize bg-white/10 hover:bg-white/30 z-10"
                  />
                </div>
              );
            })}
          </div>

          {/* Playhead */}
          <div
            style={{ left: playheadX }}
            className="absolute top-0 bottom-0 w-px bg-amber-400 pointer-events-none z-20"
          >
            <div className="w-3 h-3 -ml-[5px] rounded-sm bg-amber-400 shadow" />
          </div>
        </div>
      </div>
      </div>
    </div>
  );
};

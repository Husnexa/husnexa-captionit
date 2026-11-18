import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Caption, CaptionsProject, StyleConfig } from '../types/studio';
import { STYLE_CATEGORIES, STYLE_PACKS, StyleCategory, StylePack } from '../utils/stylePacks';
import { drawStylePreview, PREVIEW_HEIGHT, PREVIEW_WIDTH } from '../utils/stylePreview';
import { clipAt, mediaTimeAt, resolveMedia, resolveVideoClips } from '../utils/clipTimeline';

const FALLBACK_TEXT = 'اک ویکھ کے ونگ';

/** What is on the Video layer at timeline time t: which file and which second of it (null = nothing). */
export function pictureAt(project: CaptionsProject, t: number): { url: string; kind: 'video' | 'image'; time: number } | null {
  const clip = clipAt(resolveVideoClips(project), t);
  if (!clip) return null;
  const m = resolveMedia(project).find((x) => x.id === clip.mediaId);
  if (!m?.url || (m.kind !== 'video' && m.kind !== 'image')) return null;
  return { url: m.url, kind: m.kind, time: m.kind === 'image' ? 0 : mediaTimeAt(clip, t) };
}

/**
 * The picture at the playhead, to show behind every preview. It follows the playhead in steps of a
 * second (so playing the video does not redraw the gallery every frame) and keeps the last picture
 * while the next one is being found.
 */
function useVideoFrame(project: CaptionsProject, atTime: number): HTMLCanvasElement | null {
  const [frame, setFrame] = useState<HTMLCanvasElement | null>(null);
  const at = pictureAt(project, atTime);
  const url = at?.url;
  const kind = at?.kind;
  const step = at ? Math.floor(at.time) : -1;
  const players = useRef(new Map<string, HTMLVideoElement>());
  const busy = useRef(false);
  const wanted = useRef<{ url: string; time: number } | null>(null);

  const toCanvas = (src: CanvasImageSource, w: number, h: number) => {
    const canvas = document.createElement('canvas');
    canvas.width = PREVIEW_WIDTH;
    canvas.height = Math.max(1, Math.round((PREVIEW_WIDTH * (h || 9)) / (w || 16)));
    canvas.getContext('2d')?.drawImage(src, 0, 0, canvas.width, canvas.height);
    return canvas;
  };

  useEffect(() => {
    if (!url) {
      setFrame(null);
      return;
    }
    if (kind === 'image') {
      const img = new Image();
      img.onload = () => setFrame(toCanvas(img, img.naturalWidth, img.naturalHeight));
      img.src = url;
      return;
    }
    wanted.current = { url, time: step + 0.5 };
    const run = async () => {
      if (busy.current) return; // the running grab picks up the newest wish when it is done
      busy.current = true;
      try {
        while (wanted.current) {
          const want = wanted.current;
          wanted.current = null;
          let v = players.current.get(want.url);
          if (!v) {
            v = document.createElement('video');
            v.muted = true;
            v.preload = 'auto';
            v.playsInline = true;
            v.src = want.url;
            players.current.set(want.url, v);
          }
          const video = v;
          const once = (event: string) =>
            new Promise<void>((resolve) => {
              const timer = window.setTimeout(resolve, 5000);
              video.addEventListener(event, () => { window.clearTimeout(timer); resolve(); }, { once: true });
            });
          if (video.readyState < 2) await once('loadeddata');
          const last = Math.max(0.1, (video.duration || 1) - 0.1);
          video.currentTime = Math.min(Math.max(0.1, want.time), last);
          await once('seeked');
          try {
            if (video.videoWidth) setFrame(toCanvas(video, video.videoWidth, video.videoHeight));
          } catch {
            // No picture available; previews fall back to a plain dark background.
          }
        }
      } finally {
        busy.current = false;
      }
    };
    void run();
  }, [url, kind, step]);

  useEffect(
    () => () => {
      for (const v of players.current.values()) {
        v.removeAttribute('src');
        v.load();
      }
      players.current.clear();
    },
    []
  );

  return frame;
}

/** Re-draw previews once the caption font has really loaded (canvas silently uses a fallback until then). */
function useFontReady(family: string): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const load = document.fonts?.load(`600 40px "${family}"`, FALLBACK_TEXT);
    load?.then(() => !cancelled && setTick((n) => n + 1)).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [family]);
  return tick;
}

/** Shortens the caption nearest the playhead into sample text for the previews. */
function pickSampleTranslation(captions: Caption[], time: number): string {
  if (captions.length === 0) return '';
  const near =
    captions.find((c) => time >= c.start && time <= c.end) ??
    [...captions].sort((a, b) => Math.abs(a.start - time) - Math.abs(b.start - time))[0];
  return (near.translation ?? '').trim().split(/\s+/).slice(0, 6).join(' ');
}

function pickSampleText(captions: Caption[], time: number): string {
  if (captions.length === 0) return FALLBACK_TEXT;
  const near =
    captions.find((c) => time >= c.start && time <= c.end) ??
    [...captions].sort((a, b) => Math.abs(a.start - time) - Math.abs(b.start - time))[0];
  const words = near.text.trim().split(/\s+/).filter(Boolean);
  return words.length > 0 ? words.slice(0, 4).join(' ') : FALLBACK_TEXT;
}

const StylePreviewCanvas: React.FC<{
  style: Partial<StyleConfig>;
  text: string;
  frame: HTMLCanvasElement | null;
  fontFamily: string;
  fontTick: number;
  translation?: string;
}> = ({ style, text, frame, fontFamily, fontTick, translation }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    drawStylePreview(ctx, { frame, style, text, fontFamily, translation });
  }, [style, text, frame, fontFamily, fontTick, translation]);
  return (
    <canvas
      ref={ref}
      width={PREVIEW_WIDTH}
      height={PREVIEW_HEIGHT}
      aria-hidden="true"
      className="block w-full rounded-md bg-slate-900"
      style={{ aspectRatio: `${PREVIEW_WIDTH} / ${PREVIEW_HEIGHT}` }}
    />
  );
};

export const StyleGallery: React.FC<{
  project: CaptionsProject;
  currentTime: number;
  onApply: (pack: StylePack) => void;
  customPresets: Record<string, StyleConfig>;
  onApplyCustom: (name: string) => void;
  onDeleteCustom: (name: string) => void;
}> = ({ project, currentTime, onApply, customPresets, onApplyCustom, onDeleteCustom }) => {
  const [category, setCategory] = useState<StyleCategory | 'All'>('All');
  const fontFamily = project.style.fontFamily || 'Noto Nastaliq Urdu';
  const fontTick = useFontReady(fontFamily);
  const frame = useVideoFrame(project, currentTime);
  // Fixed once per mount, so previews do not flicker while the video plays behind the panel.
  const text = useMemo(
    () => pickSampleText(project.captions, currentTime),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project.video.videoUrl, project.captions.length]
  );

  const translation = useMemo(
    () => pickSampleTranslation(project.captions, currentTime),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project.video.videoUrl, project.captions.length, project.style.showTranslation]
  );

  const packs = STYLE_PACKS.filter((pack) => category === 'All' || pack.category === category);
  const customNames = Object.keys(customPresets);

  return (
    <div className="space-y-3">
      <div role="tablist" aria-label="Style categories" className="flex flex-wrap items-center gap-1.5">
        {(['All', ...STYLE_CATEGORIES] as const).map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={category === name}
            onClick={() => setCategory(name)}
            className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-colors ${
              category === name ? 'bg-amber-500 text-on-accent' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            {name}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        {packs.map((pack) => {
          const selected = project.style.preset === pack.id;
          return (
            <button
              key={pack.id}
              type="button"
              onClick={() => onApply(pack)}
              aria-pressed={selected}
              className={`rounded-lg border p-2 text-left transition-colors ${
                selected
                  ? 'border-amber-500/60 bg-amber-500/10 ring-1 ring-amber-500/40'
                  : 'border-slate-800 bg-panel hover:border-slate-600'
              }`}
            >
              <StylePreviewCanvas
                style={{ ...pack.style, overlay: pack.overlay, grading: pack.style.grading ?? project.style.grading }}
                text={text}
                frame={frame}
                fontFamily={fontFamily}
                fontTick={fontTick}
                translation={translation}
              />
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <span className="truncate text-xs font-semibold text-ink">{pack.name}</span>
                {selected && <span className="shrink-0 rounded bg-amber-500/20 px-1.5 text-[9px] font-semibold text-amber-300">In use</span>}
              </div>
              <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-slate-400">{pack.hint}</p>
            </button>
          );
        })}
      </div>

      {customNames.length > 0 && (
        <div>
          <p className="mb-1.5 text-[11px] font-medium text-slate-400">My presets</p>
          <div className="grid grid-cols-2 gap-2.5">
            {customNames.map((name) => (
              <div key={name} className="relative">
                <button
                  type="button"
                  onClick={() => onApplyCustom(name)}
                  className="w-full rounded-lg border border-amber-500/30 bg-amber-500/[0.06] p-2 text-left transition-colors hover:bg-amber-500/10"
                >
                  <StylePreviewCanvas style={customPresets[name]} text={text} frame={frame} fontFamily={fontFamily} fontTick={fontTick} translation={translation} />
                  <div className="mt-1.5 truncate pr-6 text-xs font-semibold text-amber-200">{name}</div>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteCustom(name)}
                  className="absolute right-3.5 top-3.5 rounded-md bg-black/55 p-1 text-slate-200 hover:bg-rose-500/80 hover:text-white"
                  title={`Delete preset "${name}"`}
                  aria-label={`Delete preset ${name}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

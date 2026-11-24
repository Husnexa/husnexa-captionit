import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Search, Check, LayoutGrid, Columns, Sparkles, Wand2 } from 'lucide-react';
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
  compact?: boolean;
}> = ({ style, text, frame, fontFamily, fontTick, translation, compact }) => {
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
      className="block w-full rounded bg-slate-900 object-cover"
      style={{ aspectRatio: compact ? '16 / 10' : `${PREVIEW_WIDTH} / ${PREVIEW_HEIGHT}` }}
    />
  );
};

function getPackBadges(pack: StylePack): { label: string; icon: string }[] {
  const badges: { label: string; icon: string }[] = [];
  const ov = pack.overlay;
  if (ov.letterbox && ov.letterbox > 0.005) badges.push({ label: 'Cinema', icon: '🎬' });
  if (ov.progressBar) badges.push({ label: 'Progress', icon: '📊' });
  if (ov.particles && ov.particles !== 'none') badges.push({ label: ov.particles, icon: '✨' });
  if (pack.style.playLabel || pack.style.retro) badges.push({ label: 'Retro VHS', icon: '📼' });
  if (ov.captionLook === 'brush') badges.push({ label: 'Paint Brush', icon: '🖌️' });
  else if (ov.captionLook === 'paper') badges.push({ label: 'Torn Paper', icon: '📜' });
  else if (ov.captionLook === 'noir-brush') badges.push({ label: 'Noir Ink', icon: '✒️' });
  else if (ov.captionLook === 'neon') badges.push({ label: 'Neon Glow', icon: '🔤' });
  else if (ov.captionLook === 'box') badges.push({ label: 'Pill Box', icon: '📦' });
  else if (ov.captionLook === 'outline') badges.push({ label: 'Bold Outline', icon: '🔲' });
  if (ov.wordHighlight || ov.animation === 'word-pop') badges.push({ label: 'Word-Pop', icon: '⚡' });
  if (ov.frameOverlay && ov.frameOverlay !== 'none') badges.push({ label: ov.frameOverlay.toUpperCase(), icon: '🎞️' });
  if (ov.filter && ov.filter !== 'none') badges.push({ label: ov.filter, icon: '🎨' });
  return badges.slice(0, 3);
}

export const StyleGallery: React.FC<{
  project: CaptionsProject;
  currentTime: number;
  onApply: (pack: StylePack) => void;
  customPresets: Record<string, StyleConfig>;
  onApplyCustom: (name: string) => void;
  onDeleteCustom: (name: string) => void;
}> = ({ project, currentTime, onApply, customPresets, onApplyCustom, onDeleteCustom }) => {
  const [category, setCategory] = useState<StyleCategory | 'All'>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [density, setDensity] = useState<'compact' | 'comfort'>(() => {
    try {
      return (localStorage.getItem('ucs_gallery_density') as 'compact' | 'comfort') || 'compact';
    } catch {
      return 'compact';
    }
  });

  const handleSetDensity = (next: 'compact' | 'comfort') => {
    setDensity(next);
    try {
      localStorage.setItem('ucs_gallery_density', next);
    } catch {}
  };

  const fontFamily = project.style.fontFamily || 'Noto Nastaliq Urdu';
  const fontTick = useFontReady(fontFamily);
  const frame = useVideoFrame(project, currentTime);

  const activePack = useMemo(
    () => STYLE_PACKS.find((p) => p.id === project.style.preset),
    [project.style.preset]
  );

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

  const packs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return STYLE_PACKS.filter((pack) => {
      const matchCat = category === 'All' || pack.category === category;
      if (!matchCat) return false;
      if (!q) return true;
      return (
        pack.name.toLowerCase().includes(q) ||
        pack.hint.toLowerCase().includes(q) ||
        pack.category.toLowerCase().includes(q) ||
        (pack.style.emojis && pack.style.emojis.includes(q))
      );
    });
  }, [category, searchQuery]);

  const customNames = Object.keys(customPresets);

  const handleMagicPolish = (presetId: string = 'drama-brush') => {
    const pack = STYLE_PACKS.find((p) => p.id === presetId) || STYLE_PACKS[0];
    onApply(pack);
  };

  return (
    <div className="space-y-2.5">
      {/* 1-Click Magic Polish & Viral Presets Hero Bar */}
      <div className="p-3 rounded-xl bg-gradient-to-r from-amber-500/15 via-rose-500/10 to-indigo-500/15 border border-amber-500/30 space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Wand2 className="w-4 h-4 text-amber-400 animate-pulse" />
            <span className="text-xs font-bold text-amber-200">Magic Polish (1-Click Viral Reels)</span>
          </div>
          <span className="text-[10px] text-amber-300/80 bg-amber-500/15 px-2 py-0.5 rounded-full font-mono border border-amber-500/30">
            CapCut &amp; Reels Grade
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Primary Magic Button */}
          <button
            type="button"
            onClick={() => handleMagicPolish('drama-brush')}
            className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow-md transition-all active:scale-95"
            title="Auto-apply trending Pakistani drama acrylic brush banner, quotes & emojis, and warm cinematic tone"
          >
            <Sparkles className="w-3.5 h-3.5 fill-current" />
            <span>✨ Polish Short</span>
          </button>

          {/* Quick Viral Presets */}
          <button
            type="button"
            onClick={() => handleMagicPolish('drama-brush')}
            className={`px-2 py-1 rounded-md border text-[11px] font-medium flex items-center gap-1 transition-all ${
              activePack?.id === 'drama-brush'
                ? 'bg-amber-500/25 border-amber-400 text-amber-200 font-semibold'
                : 'bg-slate-900/80 hover:bg-slate-800 border-slate-700/80 text-slate-300'
            }`}
            title="Acrylic paint brush banner + quoted emojis"
          >
            <span>🔥</span>
            <span>Drama Brush</span>
          </button>

          <button
            type="button"
            onClick={() => handleMagicPolish('torn-parchment')}
            className={`px-2 py-1 rounded-md border text-[11px] font-medium flex items-center gap-1 transition-all ${
              activePack?.id === 'torn-parchment'
                ? 'bg-amber-500/25 border-amber-400 text-amber-200 font-semibold'
                : 'bg-slate-900/80 hover:bg-slate-800 border-slate-700/80 text-slate-300'
            }`}
            title="Torn deckled parchment for poetry & sad shayari"
          >
            <span>🥀</span>
            <span>Sad Poetry</span>
          </button>

          <button
            type="button"
            onClick={() => handleMagicPolish('viral-podcast-pro')}
            className={`px-2 py-1 rounded-md border text-[11px] font-medium flex items-center gap-1 transition-all ${
              activePack?.id === 'viral-podcast-pro'
                ? 'bg-amber-500/25 border-amber-400 text-amber-200 font-semibold'
                : 'bg-slate-900/80 hover:bg-slate-800 border-slate-700/80 text-slate-300'
            }`}
            title="Clean high-contrast box with word pop highlight"
          >
            <span>🎙️</span>
            <span>Podcast</span>
          </button>

          <button
            type="button"
            onClick={() => handleMagicPolish('cyberpunk-neon')}
            className={`px-2 py-1 rounded-md border text-[11px] font-medium flex items-center gap-1 transition-all ${
              activePack?.id === 'cyberpunk-neon'
                ? 'bg-amber-500/25 border-amber-400 text-amber-200 font-semibold'
                : 'bg-slate-900/80 hover:bg-slate-800 border-slate-700/80 text-slate-300'
            }`}
            title="Cyberpunk glowing neon subtitles"
          >
            <span>✨</span>
            <span>Neon Glow</span>
          </button>

          <button
            type="button"
            onClick={() => handleMagicPolish('golden-hour-cinema')}
            className={`px-2 py-1 rounded-md border text-[11px] font-medium flex items-center gap-1 transition-all ${
              activePack?.id === 'golden-hour-cinema'
                ? 'bg-amber-500/25 border-amber-400 text-amber-200 font-semibold'
                : 'bg-slate-900/80 hover:bg-slate-800 border-slate-700/80 text-slate-300'
            }`}
            title="Golden hour warm cinematic glow with letterbox bars"
          >
            <span>🎬</span>
            <span>Cinema Gold</span>
          </button>
        </div>
      </div>
      {/* Active Template Spotlight Banner */}
      {activePack && (
        <div className="flex items-center justify-between px-3 py-1.5 bg-amber-500/10 border border-amber-500/25 rounded-lg text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0 animate-pulse" />
            <span className="text-slate-400 text-[11px]">Active Style:</span>
            <span className="font-semibold text-amber-200 truncate">{activePack.name}</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-amber-500/20 text-amber-300 font-medium shrink-0">
              {activePack.category}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onApply(activePack)}
            className="text-[10px] text-amber-400 hover:text-amber-300 font-medium shrink-0 underline decoration-amber-400/40"
          >
            Re-apply
          </button>
        </div>
      )}

      {/* Search Bar & Density Switcher */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search templates (e.g. cinema, podcast, noor, retro, rain)..."
            className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-lg text-slate-200 placeholder-slate-500 focus:outline-none focus:border-amber-500/70"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-200 rounded"
              aria-label="Clear search"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Density Switcher */}
        <div className="flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5 shrink-0" title="Switch layout density">
          <button
            type="button"
            onClick={() => handleSetDensity('compact')}
            className={`px-2 py-1 text-[11px] rounded flex items-center gap-1 transition-colors ${
              density === 'compact'
                ? 'bg-amber-500 text-on-accent font-semibold shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
            title="Compact 3-Column Grid (more visible at once)"
          >
            <LayoutGrid className="w-3 h-3" />
            <span className="hidden sm:inline">Compact</span>
          </button>
          <button
            type="button"
            onClick={() => handleSetDensity('comfort')}
            className={`px-2 py-1 text-[11px] rounded flex items-center gap-1 transition-colors ${
              density === 'comfort'
                ? 'bg-amber-500 text-on-accent font-semibold shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
            title="Comfort 2-Column Grid"
          >
            <Columns className="w-3 h-3" />
            <span className="hidden sm:inline">Comfort</span>
          </button>
        </div>
      </div>

      {/* Category Tabs */}
      <div role="tablist" aria-label="Style categories" className="flex flex-wrap items-center gap-1.5">
        {(['All', ...STYLE_CATEGORIES] as const).map((name) => {
          const count = name === 'All' ? STYLE_PACKS.length : STYLE_PACKS.filter((p) => p.category === name).length;
          return (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={category === name}
              onClick={() => setCategory(name)}
              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors flex items-center gap-1.5 ${
                category === name
                  ? 'bg-amber-500 text-on-accent shadow-sm'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              <span>{name}</span>
              <span
                className={`text-[9px] px-1 py-0.2 rounded-full ${
                  category === name ? 'bg-black/20 text-on-accent font-bold' : 'bg-slate-700/60 text-slate-400'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Grid of Templates */}
      {packs.length === 0 ? (
        <div className="text-center py-6 px-4 bg-slate-900/50 rounded-lg border border-slate-800/80">
          <p className="text-xs text-slate-400">No templates found matching &ldquo;{searchQuery}&rdquo;</p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setCategory('All');
            }}
            className="mt-2 text-xs text-amber-400 hover:underline font-medium"
          >
            Reset filter
          </button>
        </div>
      ) : (
        <div className={density === 'compact' ? 'grid grid-cols-2 sm:grid-cols-3 gap-2' : 'grid grid-cols-2 gap-2.5'}>
          {packs.map((pack) => {
            const selected = project.style.preset === pack.id;
            const badges = getPackBadges(pack);
            return (
              <button
                key={pack.id}
                type="button"
                onClick={() => onApply(pack)}
                aria-pressed={selected}
                className={`group relative rounded-lg border text-left transition-all ${
                  density === 'compact' ? 'p-1.5' : 'p-2'
                } ${
                  selected
                    ? 'border-amber-400 bg-amber-500/10 ring-2 ring-amber-400/40 shadow-md shadow-amber-500/10'
                    : 'border-slate-800 bg-panel hover:border-slate-600 hover:bg-slate-800/40'
                }`}
              >
                <div className="relative overflow-hidden rounded">
                  <StylePreviewCanvas
                    style={{
                      ...pack.style,
                      // Brush looks show the person's own credit under the banner (a sample when they have none)
                      credit: project.style.credit?.trim() || '@your_name',
                      creditUnderBanner: project.style.creditUnderBanner,
                      overlay: pack.overlay,
                      grading: pack.style.grading ?? project.style.grading,
                    }}
                    text={text}
                    frame={frame}
                    fontFamily={fontFamily}
                    fontTick={fontTick}
                    translation={translation}
                    compact={density === 'compact'}
                  />
                  {selected && (
                    <span className="absolute top-1 right-1 rounded-full bg-amber-500 text-on-accent p-0.5 shadow-md">
                      <Check className="w-2.5 h-2.5 stroke-[3]" />
                    </span>
                  )}
                  {/* Key highlight micro-badge directly on canvas in compact mode */}
                  {badges[0] && (
                    <span className="absolute bottom-1 left-1 inline-flex items-center gap-0.5 text-[8px] font-semibold px-1 py-0.2 rounded bg-black/80 backdrop-blur-sm text-slate-200 border border-white/10 pointer-events-none">
                      <span aria-hidden="true">{badges[0].icon}</span>
                      <span className="truncate max-w-[65px]">{badges[0].label}</span>
                    </span>
                  )}
                </div>

                <div className="mt-1 flex items-center justify-between gap-1">
                  <span className="truncate text-[11px] font-semibold text-ink group-hover:text-amber-300 transition-colors">
                    {pack.name}
                  </span>
                  {selected && (
                    <span className="shrink-0 rounded bg-amber-500/20 px-1 py-0.2 text-[8px] font-bold text-amber-300 border border-amber-500/30">
                      Active
                    </span>
                  )}
                </div>

                {density === 'comfort' ? (
                  <>
                    <p className="mt-0.5 line-clamp-1 text-[10px] leading-snug text-slate-400">{pack.hint}</p>
                    {badges.length > 0 && (
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        {badges.map((b, idx) => (
                          <span
                            key={idx}
                            className="inline-flex items-center gap-0.5 text-[9px] font-medium px-1.5 py-0.5 rounded bg-slate-800/90 text-slate-300 border border-slate-700/60"
                          >
                            <span aria-hidden="true">{b.icon}</span>
                            <span className="capitalize">{b.label}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <p className="text-[10px] text-slate-400 truncate">{pack.category}</p>
                )}
              </button>
            );
          })}
        </div>
      )}

      {customNames.length > 0 && (
        <div className="pt-2 border-t border-slate-800/80">
          <p className="mb-1.5 text-[11px] font-medium text-slate-400">My presets</p>
          <div className={density === 'compact' ? 'grid grid-cols-2 sm:grid-cols-3 gap-2' : 'grid grid-cols-2 gap-2.5'}>
            {customNames.map((name) => (
              <div key={name} className="relative">
                <button
                  type="button"
                  onClick={() => onApplyCustom(name)}
                  className={`w-full rounded-lg border border-amber-500/30 bg-amber-500/[0.06] text-left transition-colors hover:bg-amber-500/10 ${
                    density === 'compact' ? 'p-1.5' : 'p-2'
                  }`}
                >
                  <StylePreviewCanvas
                    style={customPresets[name]}
                    text={text}
                    frame={frame}
                    fontFamily={fontFamily}
                    fontTick={fontTick}
                    translation={translation}
                    compact={density === 'compact'}
                  />
                  <div className="mt-1 truncate pr-5 text-[11px] font-semibold text-amber-200">{name}</div>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteCustom(name)}
                  className="absolute right-2.5 top-2.5 rounded-md bg-black/60 p-1 text-slate-200 hover:bg-rose-500/80 hover:text-white"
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

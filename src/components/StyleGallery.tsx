import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Search,
  Check,
  LayoutGrid,
  Columns,
  Star,
  Pencil,
  Copy,
  RefreshCw,
} from 'lucide-react';
import { Caption, CaptionsProject, StyleConfig } from '../types/studio';
import { STYLE_CATEGORIES, STYLE_PACKS, StyleCategory, StylePack } from '../utils/stylePacks';
import { drawStylePreview, PREVIEW_HEIGHT, PREVIEW_WIDTH } from '../utils/stylePreview';
import { clipAt, mediaTimeAt, resolveMedia, resolveVideoClips } from '../utils/clipTimeline';
import { CustomTemplateMap } from '../utils/customTemplates';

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
      if (busy.current) return;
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
function pickSampleCaption(captions: Caption[], time: number): Pick<Caption, 'text' | 'translation' | 'translations' | 'verseRef'> {
  if (captions.length === 0) return { text: FALLBACK_TEXT };
  const near =
    captions.find((c) => time >= c.start && time <= c.end) ??
    [...captions].sort((a, b) => Math.abs(a.start - time) - Math.abs(b.start - time))[0];
  const shortLine = (raw: string | undefined, maxWords: number) =>
    (raw ?? '').trim().split(/\s+/).filter(Boolean).slice(0, maxWords).join(' ');
  const translations = near.translations
    ? {
        ...(near.translations.ar ? { ar: shortLine(near.translations.ar, 5) } : {}),
        ...(near.translations.ur ? { ur: shortLine(near.translations.ur, 7) } : {}),
        ...(near.translations.en ? { en: shortLine(near.translations.en, 7) } : {}),
        ...(near.translations.other ? { other: shortLine(near.translations.other, 7) } : {}),
      }
    : undefined;
  return {
    text: shortLine(near.text, 4) || FALLBACK_TEXT,
    ...(near.translation ? { translation: shortLine(near.translation, 6) } : {}),
    ...(translations ? { translations } : {}),
    ...(near.verseRef ? { verseRef: near.verseRef } : {}),
  };
}

const StylePreviewCanvas: React.FC<{
  style: Partial<StyleConfig>;
  caption: Pick<Caption, 'text' | 'translation' | 'translations' | 'verseRef'>;
  frame: HTMLCanvasElement | null;
  fontFamily: string;
  fontTick: number;
  compact?: boolean;
}> = ({ style, caption, frame, fontFamily, fontTick, compact }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    drawStylePreview(ctx, { frame, style, text: caption.text, caption, fontFamily, translation: caption.translation });
  }, [style, caption, frame, fontFamily, fontTick]);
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

type GalleryFilter = StyleCategory | 'All' | 'Favorites' | 'My Presets';

export const StyleGallery: React.FC<{
  project: CaptionsProject;
  currentTime: number;
  onApply: (pack: StylePack) => void;
  customPresets: CustomTemplateMap;
  onApplyCustom: (name: string) => void;
  onUpdateCustom?: (name: string) => void;
  onRenameCustom?: (oldName: string, nextName: string) => void;
  onDuplicateCustom?: (name: string) => void;
  onToggleFavoriteCustom?: (name: string) => void;
  onDeleteCustom: (name: string) => void;
  favoritePackIds?: string[];
  onToggleFavoritePack?: (id: string) => void;
}> = ({
  project,
  currentTime,
  onApply,
  customPresets,
  onApplyCustom,
  onUpdateCustom,
  onRenameCustom,
  onDuplicateCustom,
  onToggleFavoriteCustom,
  onDeleteCustom,
  favoritePackIds = [],
  onToggleFavoritePack,
}) => {
  const [category, setCategory] = useState<GalleryFilter>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [renamingName, setRenamingName] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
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

  const favSet = useMemo(() => new Set(favoritePackIds), [favoritePackIds]);

  const sampleCaption = useMemo(
    () => pickSampleCaption(project.captions, currentTime),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project.video.videoUrl, project.captions.length]
  );

  const customNames = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const names = Object.keys(customPresets).sort((a, b) => {
      const af = customPresets[a]?.favorite ? 1 : 0;
      const bf = customPresets[b]?.favorite ? 1 : 0;
      return bf - af;
    });
    if (!q) return names;
    return names.filter((n) => n.toLowerCase().includes(q));
  }, [customPresets, searchQuery]);

  const packs = useMemo(() => {
    if (category === 'My Presets') return [];
    const q = searchQuery.trim().toLowerCase();
    return STYLE_PACKS.filter((pack) => {
      if (category === 'Favorites' && !favSet.has(pack.id)) return false;
      if (category !== 'All' && category !== 'Favorites' && pack.category !== category) return false;
      if (!q) return true;
      return (
        pack.name.toLowerCase().includes(q) ||
        pack.hint.toLowerCase().includes(q) ||
        pack.category.toLowerCase().includes(q) ||
        (pack.style.emojis && pack.style.emojis.includes(q))
      );
    });
  }, [category, searchQuery, favSet]);

  const favoriteCustomNames = useMemo(
    () => customNames.filter((n) => customPresets[n]?.favorite),
    [customNames, customPresets]
  );

  const totalFavoritesCount = favoritePackIds.length + Object.values(customPresets).filter((c) => c.favorite).length;
  const totalCustomCount = Object.keys(customPresets).length;

  const visibleCustomNames =
    category === 'My Presets' || category === 'All'
      ? customNames
      : category === 'Favorites'
      ? favoriteCustomNames
      : [];

  const commitRename = (oldName: string) => {
    const trimmed = renameDraft.trim();
    if (trimmed && trimmed !== oldName) {
      onRenameCustom?.(oldName, trimmed);
    }
    setRenamingName(null);
  };

  const categoriesList: GalleryFilter[] = [
    'All',
    ...(totalFavoritesCount > 0 ? (['Favorites'] as const) : []),
    ...(totalCustomCount > 0 ? (['My Presets'] as const) : []),
    ...STYLE_CATEGORIES,
  ];

  const activeCustomName = project.style.preset?.startsWith('custom:')
    ? project.style.preset.slice('custom:'.length)
    : null;

  const renderCustomSection = visibleCustomNames.length > 0 && (
    <div className={category === 'My Presets' ? '' : 'pb-2 border-b border-slate-800/80'}>
      <div className="mb-1.5 flex items-center justify-between">
        <p className="text-[11px] font-semibold text-amber-300">My Templates ({visibleCustomNames.length})</p>
      </div>
      <div className={density === 'compact' ? 'grid grid-cols-2 sm:grid-cols-3 gap-2' : 'grid grid-cols-2 gap-2.5'}>
        {visibleCustomNames.map((name) => {
          const entry = customPresets[name];
          const isSelected = activeCustomName === name;
          return (
            <div
              key={name}
              className={`relative rounded-lg border transition-colors ${
                density === 'compact' ? 'p-1.5' : 'p-2'
              } ${
                isSelected
                  ? 'border-amber-400 bg-amber-500/10 ring-2 ring-amber-400/40'
                  : 'border-amber-500/30 bg-amber-500/[0.05] hover:border-amber-400/60'
              }`}
            >
              <button
                type="button"
                onClick={() => onApplyCustom(name)}
                className="w-full text-left"
              >
                <div className="relative overflow-hidden rounded">
                  <StylePreviewCanvas
                    style={{
                      ...entry.style,
                      credit: project.style.credit?.trim() || entry.style.credit || '@your_name',
                      creditUnderBanner: project.style.creditUnderBanner,
                      captionTracks: project.style.captionTracks ?? entry.style.captionTracks,
                      sourceTrack: project.style.sourceTrack,
                      showTranslation: project.style.captionTracks ? project.style.showTranslation : entry.style.showTranslation,
                    }}
                    caption={sampleCaption}
                    frame={frame}
                    fontFamily={entry.style.fontFamily || fontFamily}
                    fontTick={fontTick}
                    compact={density === 'compact'}
                  />
                  {entry.aspect && (
                    <span className="absolute bottom-1 left-1 rounded bg-black/80 px-1 py-0.2 text-[8px] font-semibold text-amber-200 border border-white/10">
                      {entry.aspect}
                    </span>
                  )}
                  {isSelected && (
                    <span className="absolute top-1 left-1 rounded-full bg-amber-500 text-on-accent p-0.5 shadow-md">
                      <Check className="w-2.5 h-2.5 stroke-[3]" />
                    </span>
                  )}
                </div>
              </button>

              {renamingName === name ? (
                <input
                  type="text"
                  autoFocus
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onBlur={() => commitRename(name)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitRename(name);
                    if (e.key === 'Escape') setRenamingName(null);
                  }}
                  className="mt-1 w-full rounded border border-amber-400 bg-app px-1.5 py-0.5 text-[11px] font-semibold text-ink focus:outline-none"
                />
              ) : (
                <div className="mt-1 flex items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={() => onApplyCustom(name)}
                    className="truncate text-left text-[11px] font-semibold text-amber-200 hover:underline"
                    title={name}
                  >
                    {name}
                  </button>
                  {isSelected && (
                    <span className="shrink-0 rounded bg-amber-500/20 px-1 text-[8px] font-bold text-amber-300">
                      Active
                    </span>
                  )}
                </div>
              )}

              {/* Quick actions */}
              <div className="mt-1 flex items-center justify-between gap-0.5 border-t border-slate-800/70 pt-1">
                {onToggleFavoriteCustom && (
                  <button
                    type="button"
                    onClick={() => onToggleFavoriteCustom(name)}
                    title={entry.favorite ? 'Remove from favorites' : 'Favorite template'}
                    className={`rounded p-1 transition-colors ${
                      entry.favorite ? 'text-amber-400' : 'text-slate-400 hover:text-amber-300'
                    }`}
                  >
                    <Star className={`h-3 w-3 ${entry.favorite ? 'fill-amber-400' : ''}`} />
                  </button>
                )}
                {onUpdateCustom && (
                  <button
                    type="button"
                    onClick={() => onUpdateCustom(name)}
                    title="Update this template with your current style"
                    className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-amber-300"
                  >
                    <RefreshCw className="h-3 w-3" />
                  </button>
                )}
                {onRenameCustom && (
                  <button
                    type="button"
                    onClick={() => {
                      setRenamingName(name);
                      setRenameDraft(name);
                    }}
                    title="Rename template"
                    className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                )}
                {onDuplicateCustom && (
                  <button
                    type="button"
                    onClick={() => onDuplicateCustom(name)}
                    title="Duplicate template"
                    className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onDeleteCustom(name)}
                  title={`Delete template "${name}"`}
                  aria-label={`Delete preset ${name}`}
                  className="ml-auto rounded p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-400"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="space-y-2.5">
      {/* Search Bar & Density Switcher */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search templates (e.g. brush, poetry, podcast, retro)..."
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
        {categoriesList.map((name) => {
          const count =
            name === 'All'
              ? STYLE_PACKS.length + totalCustomCount
              : name === 'Favorites'
              ? totalFavoritesCount
              : name === 'My Presets'
              ? totalCustomCount
              : STYLE_PACKS.filter((p) => p.category === name).length;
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
                className={`text-[11px] px-1 py-0.2 rounded-full ${
                  category === name ? 'bg-black/20 text-on-accent font-bold' : 'bg-slate-700/60 text-slate-400'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* My Templates surfaced at the top when viewing All / My Presets / Favorites */}
      {renderCustomSection}

      {/* Grid of Built-in Templates */}
      {category !== 'My Presets' &&
        (packs.length === 0 && visibleCustomNames.length === 0 ? (
          <div className="text-center py-6 px-4 bg-slate-900/50 rounded-lg border border-slate-800/80">
            <p className="text-xs text-slate-400">
              {searchQuery ? `No templates found matching "${searchQuery}"` : 'No templates in this filter yet.'}
            </p>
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
          packs.length > 0 && (
            <div className={density === 'compact' ? 'grid grid-cols-2 sm:grid-cols-3 gap-2' : 'grid grid-cols-2 gap-2.5'}>
              {packs.map((pack) => {
                const selected = project.style.preset === pack.id;
                const isFav = favSet.has(pack.id);
                const badges = getPackBadges(pack);
                return (
                  <div
                    key={pack.id}
                    className={`group relative rounded-lg border text-left transition-colors ${
                      density === 'compact' ? 'p-1.5' : 'p-2'
                    } ${
                      selected
                        ? 'border-amber-400 bg-amber-500/10 ring-2 ring-amber-400/40 shadow-md shadow-amber-500/10'
                        : 'border-slate-800 bg-panel hover:border-slate-600 hover:bg-slate-800/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onApply(pack)}
                      aria-pressed={selected}
                      className="w-full text-left"
                    >
                      <div className="relative overflow-hidden rounded">
                        <StylePreviewCanvas
                          style={{
                            ...pack.style,
                            credit: project.style.credit?.trim() || '@your_name',
                            creditUnderBanner: project.style.creditUnderBanner,
                            captionTracks: project.style.captionTracks,
                            sourceTrack: project.style.sourceTrack,
                            showTranslation: project.style.captionTracks ? project.style.showTranslation : pack.style.showTranslation,
                            overlay: pack.overlay,
                            grading: pack.style.grading ?? project.style.grading,
                          }}
                          caption={sampleCaption}
                          frame={frame}
                          fontFamily={pack.style.fontFamily || fontFamily}
                          fontTick={fontTick}
                          compact={density === 'compact'}
                        />
                        {selected && (
                          <span className="absolute top-1 left-1 rounded-full bg-amber-500 text-on-accent p-0.5 shadow-md">
                            <Check className="w-2.5 h-2.5 stroke-[3]" />
                          </span>
                        )}
                        {badges[0] && (
                          <span className="absolute bottom-1 left-1 inline-flex items-center gap-0.5 text-[8px] font-semibold px-1 py-0.2 rounded bg-black/80 backdrop-blur-sm text-slate-200 border border-white/10 pointer-events-none">
                            <span aria-hidden="true">{badges[0].icon}</span>
                            <span className="truncate max-w-[65px]">{badges[0].label}</span>
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex items-center justify-between gap-1 pr-5">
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
                          <p className="mt-0.5 line-clamp-1 text-[11px] leading-snug text-slate-400">{pack.hint}</p>
                          {badges.length > 0 && (
                            <div className="mt-1 flex flex-wrap items-center gap-1">
                              {badges.map((b, idx) => (
                                <span
                                  key={idx}
                                  className="inline-flex items-center gap-0.5 text-[11px] font-medium px-1.5 py-0.5 rounded bg-slate-800/90 text-slate-300 border border-slate-700/60"
                                >
                                  <span aria-hidden="true">{b.icon}</span>
                                  <span className="capitalize">{b.label}</span>
                                </span>
                              ))}
                            </div>
                          )}
                        </>
                      ) : (
                        <p className="text-[11px] text-slate-400 truncate">{pack.category}</p>
                      )}
                    </button>

                    {onToggleFavoritePack && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleFavoritePack(pack.id);
                        }}
                        title={isFav ? 'Remove from favorites' : 'Pin to favorites'}
                        aria-label={isFav ? `Unfavorite ${pack.name}` : `Favorite ${pack.name}`}
                        className={`absolute right-2 top-2 rounded-full p-1 transition-[color,background-color,opacity] ${
                          isFav
                            ? 'bg-black/75 text-amber-400 opacity-100'
                            : 'bg-black/55 text-slate-300 opacity-0 group-hover:opacity-100 hover:text-amber-300'
                        }`}
                      >
                        <Star className={`h-3 w-3 ${isFav ? 'fill-amber-400' : ''}`} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )
        ))}
    </div>
  );
};

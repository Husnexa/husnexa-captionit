import React, { useState } from 'react';
import {
  RotateCcw,
  Sparkles,
  Palette,
  Film,
  SlidersHorizontal,
  Tv,
  Check,
  X,
  Layers,
  Activity,
  Droplets,
  Sun,
  Video,
  Clock,
  Type,
  Flame,
  Radio,
  SlidersVertical,
  Wand2,
} from 'lucide-react';
import {
  CaptionAnimation,
  CaptionLook,
  CaptionsProject,
  DEFAULT_OVERLAY,
  OverlayConfig,
  OverlayTint,
  resolveOverlay,
} from '../types/studio';
import { cssFilterString, filterRecipe, FILTERS, FRAMES, PARTICLES, FilterId, FrameOverlay, ParticleKind } from '../utils/overlayFx';
import { isBrushLook, showsBannerEmojis } from '../utils/brushBanner';
import { TITLE_INTRO_S, TITLE_MAX_S, TITLE_MIN_S, titleEnd } from '../utils/titleCard';

/** One-tap emoji sets for the row above a brush banner. */
const BANNER_EMOJI_SETS: { label: string; emojis: string }[] = [
  { label: 'Sad', emojis: '🥺❤️‍🩹🥀🙏' },
  { label: 'Broken', emojis: '😭💔🥀' },
  { label: 'Love', emojis: '❤️🌹💕' },
  { label: 'Fire', emojis: '🔥💯👑' },
  { label: 'Dua', emojis: '🤲🕌🌙' },
];

interface OverlayPanelProps {
  project: CaptionsProject;
  onUpdateProject: (next: CaptionsProject) => void;
  onSeek: (timeSec: number) => void;
}

type EffectCategory = 'all' | 'filters' | 'atmosphere' | 'retro' | 'particles' | 'frames' | 'progress' | 'textfx';

const LOOKS: { id: CaptionLook; label: string; hint: string }[] = [
  { id: 'classic', label: 'Classic', hint: 'Clean text with soft shadow' },
  { id: 'box', label: 'Pill Box', hint: 'Translucent backing plate' },
  { id: 'brush', label: 'Paint Brush', hint: 'White artistic brush stroke with dark text' },
  { id: 'paper', label: 'Torn Paper', hint: 'Vintage deckled ripped parchment paper' },
  { id: 'noir-brush', label: 'Noir Brush', hint: 'Obsidian black ink brush with glowing text' },
  { id: 'outline', label: 'Bold Outline', hint: 'Crisp stroke for readability' },
  { id: 'neon', label: 'Neon Glow', hint: 'Luminous glowing accent' },
];

const ANIMATIONS: { id: CaptionAnimation; label: string; hint: string }[] = [
  { id: 'none', label: 'None', hint: 'Appears instantly' },
  { id: 'fade', label: 'Smooth Fade', hint: 'Gentle opacity fade' },
  { id: 'pop', label: 'Punchy Pop', hint: 'Scale spring in' },
  { id: 'bounce', label: 'Bounce', hint: 'Dynamic bounce landing' },
  { id: 'slide-up', label: 'Slide Up', hint: 'Smooth vertical rise' },
  { id: 'slide-in', label: 'Slide In', hint: 'Enters from right' },
  { id: 'word-pop', label: 'Word Pop', hint: 'Active word scales up' },
  { id: 'typewriter', label: 'Typewriter', hint: 'Reveals letter by letter' },
];

const TINTS: { id: OverlayTint; label: string; swatch: string }[] = [
  { id: 'none', label: 'None', swatch: 'bg-slate-700' },
  { id: 'warm', label: 'Warm Sun', swatch: 'bg-amber-500' },
  { id: 'cool', label: 'Cool Cyan', swatch: 'bg-cyan-500' },
  { id: 'rose', label: 'Rose Gold', swatch: 'bg-rose-400' },
  { id: 'sepia', label: 'Sepia Film', swatch: 'bg-amber-700' },
  { id: 'mono', label: 'Monochrome', swatch: 'bg-slate-400' },
];

const COLOR_CHOICES = ['#FFFFFF', '#FACC15', '#FB923C', '#F87171', '#F472B6', '#A78BFA', '#38BDF8', '#34D399'];

const QUICK_LOOKS: {
  name: string;
  icon: string;
  hint: string;
  gradient: string;
  patch: Partial<OverlayConfig>;
  retro?: boolean;
  roundedFrame?: boolean;
  playLabel?: boolean;
}[] = [
  {
    name: 'Cinematic 2.39:1',
    icon: '🎬',
    hint: 'Letterbox bars, dark edges, warm color grade',
    gradient: 'from-amber-950 via-slate-900 to-black',
    patch: { letterbox: 0.1, vignette: 0.45, grain: 0.25, tint: 'warm', tintAmount: 0.2 },
  },
  {
    name: 'Dreamy Glow',
    icon: '✨',
    hint: 'Soft bloom, atmospheric light leaks, rose tint',
    gradient: 'from-pink-950 via-purple-950 to-slate-900',
    patch: { glow: 0.55, lightLeaks: 0.5, tint: 'rose', tintAmount: 0.18, vignette: 0.2 },
  },
  {
    name: 'Retro VHS 1990',
    icon: '📼',
    hint: 'CRT scanlines, tape glitch, TV bezel, blinking PLAY',
    gradient: 'from-emerald-950 via-slate-900 to-indigo-950',
    patch: { grain: 0.35, vignette: 0.3 },
    retro: true,
    roundedFrame: true,
    playLabel: true,
  },
  {
    name: 'Golden Hour',
    icon: '🌇',
    hint: 'Rich sunset warmth, floating dust motes, subtle fade',
    gradient: 'from-amber-900 via-orange-950 to-stone-900',
    patch: { filter: 'golden', filterAmount: 0.8, particles: 'dust', particleAmount: 0.4, grain: 0.25, vignette: 0.35 },
  },
  {
    name: 'Cyberpunk Neon',
    icon: '🌃',
    hint: 'High-contrast cyan & magenta with bokeh lights',
    gradient: 'from-fuchsia-950 via-cyan-950 to-slate-950',
    patch: { filter: 'cyberpunk', filterAmount: 0.9, particles: 'bokeh', particleAmount: 0.6, vignette: 0.35, captionLook: 'neon', accentColor: '#38BDF8' },
  },
  {
    name: 'Winter Tale',
    icon: '❄️',
    hint: 'Desaturated cold tone with gentle falling snow',
    gradient: 'from-sky-950 via-slate-900 to-blue-950',
    patch: { filter: 'cold', filterAmount: 0.85, particles: 'snow', particleAmount: 0.65, vignette: 0.3 },
  },
  {
    name: 'Love Story',
    icon: '💖',
    hint: 'Pastel palette with floating glowing hearts',
    gradient: 'from-rose-950 via-pink-950 to-slate-900',
    patch: { filter: 'pastel', filterAmount: 0.8, particles: 'hearts', particleAmount: 0.45, glow: 0.35 },
  },
  {
    name: '35mm Classic Film',
    icon: '🎞️',
    hint: 'High-contrast black & white with film grain',
    gradient: 'from-stone-900 via-zinc-900 to-black',
    patch: { filter: 'noir', filterAmount: 1, grain: 0.55, vignette: 0.45 },
  },
  {
    name: 'Camcorder VLOG',
    icon: '📹',
    hint: 'Blinking REC overlay, live timecode, vivid punch',
    gradient: 'from-red-950 via-slate-900 to-slate-950',
    patch: { frameOverlay: 'rec', filter: 'vivid', filterAmount: 0.6 },
  },
  {
    name: 'Karaoke Beat',
    icon: '🎤',
    hint: 'Word highlight glow with progress tracking line',
    gradient: 'from-amber-950 via-slate-900 to-yellow-950',
    patch: { wordHighlight: true, captionLook: 'outline', accentColor: '#FACC15', progressBar: true, progressPosition: 'bottom' },
  },
  {
    name: 'Clean & Natural',
    icon: '🌿',
    hint: 'Reset all filters, particles, and frame overlays',
    gradient: 'from-slate-900 to-slate-950',
    patch: {},
    retro: false,
    roundedFrame: false,
    playLabel: false,
  },
];

const signed = (v: number) => (Math.abs(v) < 0.005 ? '0' : `${v > 0 ? '+' : ''}${Math.round(v * 100)}`);

const Swatches: React.FC<{ value: string; onChange: (hex: string) => void }> = ({ value, onChange }) => (
  <div className="flex flex-wrap items-center gap-1.5">
    {COLOR_CHOICES.map((hex) => (
      <button
        key={hex}
        type="button"
        onClick={() => onChange(hex)}
        title={hex}
        style={{ background: hex }}
        className={`w-6 h-6 rounded-full border-2 transition-transform ${
          value.toLowerCase() === hex.toLowerCase() ? 'border-amber-400 scale-110 shadow-sm' : 'border-slate-700 hover:border-slate-400'
        }`}
      />
    ))}
    <label className="relative inline-flex items-center justify-center w-7 h-7 rounded-full border border-slate-700 bg-app cursor-pointer hover:border-slate-400 overflow-hidden">
      <input
        type="color"
        value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff'}
        onChange={(e) => onChange(e.target.value)}
        title="Custom color picker"
        className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
      />
      <span className="text-[10px] text-slate-300 font-bold">#</span>
    </label>
  </div>
);

export const OverlayPanel: React.FC<OverlayPanelProps> = ({ project, onUpdateProject, onSeek }) => {
  const [activeCategory, setActiveCategory] = useState<EffectCategory>('all');
  const [showColorTuning, setShowColorTuning] = useState(false);

  const ov = resolveOverlay(project.style);
  const style = project.style;
  const grading = style.grading ?? {
    scanlines: 0.4,
    scanlineCount: 0.17,
    scanlineSoftness: 1,
    tapeDamage: 0.35,
    tapeTracking: 0.4,
    tapeNoise: 0.25,
    tapeSpeed: 0.5,
    chromaBleed: 0.5,
    chromaticAberration: 0.15,
    filmArtifacts: 0.3,
    vignette: 0.25,
  };

  const patch = (next: Partial<OverlayConfig>) =>
    onUpdateProject({
      ...project,
      style: { ...project.style, overlay: { ...project.style.overlay, ...next } },
    });

  const patchGrading = (next: Partial<typeof grading>) =>
    onUpdateProject({
      ...project,
      style: {
        ...project.style,
        grading: { ...grading, ...next },
      },
    });

  const applyQuickLook = (ql: (typeof QUICK_LOOKS)[number]) => {
    onUpdateProject({
      ...project,
      style: {
        ...project.style,
        retro: ql.retro ?? (ql.name === 'Clean & Natural' ? false : project.style.retro),
        roundedFrame: ql.roundedFrame ?? (ql.name === 'Clean & Natural' ? false : project.style.roundedFrame),
        playLabel: ql.playLabel ?? (ql.name === 'Clean & Natural' ? false : project.style.playLabel),
        overlay: {
          ...DEFAULT_OVERLAY,
          titleCard: ov.titleCard,
          titleText: ov.titleText,
          titleSubtext: ov.titleSubtext,
          titleSeconds: ov.titleSeconds,
          ...(ov.titleLength ? { titleLength: ov.titleLength } : {}),
          ...(ov.titleColor ? { titleColor: ov.titleColor } : {}),
          ...(ov.titleAccentColor ? { titleAccentColor: ov.titleAccentColor } : {}),
          progressBar: ov.progressBar,
          progressColor: ov.progressColor,
          progressPosition: ov.progressPosition,
          progressThickness: ov.progressThickness,
          captionColor: ov.captionColor,
          ...ql.patch,
        },
      },
    });
  };

  // Compute list of active effect badges for the top summary pill ribbon
  const activeBadges: { id: string; label: string; icon: string; onClear: () => void }[] = [];
  if (ov.filter !== 'none') {
    const f = FILTERS.find((x) => x.id === ov.filter);
    activeBadges.push({ id: 'filter', label: `Filter: ${f?.label || ov.filter}`, icon: '🎨', onClear: () => patch({ filter: 'none' }) });
  }
  if (ov.letterbox > 0.005) {
    activeBadges.push({ id: 'letterbox', label: `Cinema Bars (${Math.round(ov.letterbox * 100)}%)`, icon: '🎬', onClear: () => patch({ letterbox: 0 }) });
  }
  if (ov.particles !== 'none') {
    const p = PARTICLES.find((x) => x.id === ov.particles);
    activeBadges.push({ id: 'particles', label: `Particles: ${p?.label || ov.particles}`, icon: '✨', onClear: () => patch({ particles: 'none' }) });
  }
  if (ov.grain > 0.05) {
    activeBadges.push({ id: 'grain', label: `Grain (${Math.round(ov.grain * 100)}%)`, icon: '🎞️', onClear: () => patch({ grain: 0 }) });
  }
  if (ov.lightLeaks > 0.05) {
    activeBadges.push({ id: 'leaks', label: `Light Leaks (${Math.round(ov.lightLeaks * 100)}%)`, icon: '💡', onClear: () => patch({ lightLeaks: 0 }) });
  }
  if (ov.glow > 0.05) {
    activeBadges.push({ id: 'glow', label: `Glow (${Math.round(ov.glow * 100)}%)`, icon: '🌟', onClear: () => patch({ glow: 0 }) });
  }
  if (ov.vignette > 0.05) {
    activeBadges.push({ id: 'vignette', label: `Vignette (${Math.round(ov.vignette * 100)}%)`, icon: '🔲', onClear: () => patch({ vignette: 0 }) });
  }
  if (ov.tint !== 'none') {
    activeBadges.push({ id: 'tint', label: `Tint: ${ov.tint}`, icon: '🎭', onClear: () => patch({ tint: 'none' }) });
  }
  if (ov.frameOverlay !== 'none') {
    activeBadges.push({ id: 'frame', label: `Frame: ${ov.frameOverlay}`, icon: '📹', onClear: () => patch({ frameOverlay: 'none' }) });
  }
  if (ov.progressBar) {
    activeBadges.push({ id: 'prog', label: 'Progress Bar', icon: '📊', onClear: () => patch({ progressBar: false }) });
  }
  if (ov.titleCard) {
    activeBadges.push({ id: 'title', label: 'Title Card', icon: '🏷️', onClear: () => patch({ titleCard: false }) });
  }
  if (project.style.retro) {
    activeBadges.push({
      id: 'retro',
      label: 'Retro VHS Mode',
      icon: '📼',
      onClear: () => onUpdateProject({ ...project, style: { ...project.style, retro: false } }),
    });
  }
  if (project.style.roundedFrame) {
    activeBadges.push({
      id: 'tv',
      label: 'TV Bezel',
      icon: '📺',
      onClear: () => onUpdateProject({ ...project, style: { ...project.style, roundedFrame: false } }),
    });
  }

  const hasColorAdjustments =
    Math.abs(ov.brightness) > 0.01 ||
    Math.abs(ov.contrast) > 0.01 ||
    Math.abs(ov.saturation) > 0.01 ||
    Math.abs(ov.warmth) > 0.01 ||
    ov.fade > 0.01;

  const categories: { id: EffectCategory; label: string; icon: React.ReactNode; count?: number }[] = [
    { id: 'all', label: 'All Effects', icon: <Wand2 className="w-3.5 h-3.5" /> },
    { id: 'filters', label: 'Color Grading', icon: <Palette className="w-3.5 h-3.5" />, count: ov.filter !== 'none' || hasColorAdjustments ? 1 : undefined },
    { id: 'atmosphere', label: 'Atmosphere & Optics', icon: <Sun className="w-3.5 h-3.5" />, count: (ov.letterbox > 0 ? 1 : 0) + (ov.grain > 0 ? 1 : 0) + (ov.lightLeaks > 0 ? 1 : 0) + (ov.glow > 0 ? 1 : 0) + (ov.vignette > 0 ? 1 : 0) || undefined },
    { id: 'retro', label: 'Retro VHS & CRT', icon: <Tv className="w-3.5 h-3.5" />, count: project.style.retro || project.style.roundedFrame ? 1 : undefined },
    { id: 'particles', label: 'Particles', icon: <Sparkles className="w-3.5 h-3.5" />, count: ov.particles !== 'none' ? 1 : undefined },
    { id: 'frames', label: 'Frames', icon: <Film className="w-3.5 h-3.5" />, count: ov.frameOverlay !== 'none' ? 1 : undefined },
    { id: 'progress', label: 'Progress & Title', icon: <Clock className="w-3.5 h-3.5" />, count: (ov.progressBar ? 1 : 0) + (ov.titleCard ? 1 : 0) || undefined },
    { id: 'textfx', label: 'Captions Look', icon: <Type className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="flex flex-col h-full min-h-0 bg-panel text-slate-100 select-none">
      {/* 1. Header & Active Effects Summary Bar */}
      <div className="shrink-0 p-3 sm:p-4 border-b border-slate-800 bg-app/80">
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-ink leading-tight">Video Effects &amp; Grading</h2>
              <p className="text-[11px] text-slate-400">Atmospheric filters, cinema letterbox, VHS, and optical effects</p>
            </div>
          </div>

          {activeBadges.length > 0 && (
            <button
              type="button"
              onClick={() =>
                onUpdateProject({
                  ...project,
                  style: {
                    ...project.style,
                    retro: false,
                    roundedFrame: false,
                    playLabel: false,
                    overlay: DEFAULT_OVERLAY,
                  },
                })
              }
              className="px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:text-amber-200 bg-slate-800/80 hover:bg-slate-700/80 border border-slate-700 rounded-lg flex items-center gap-1.5 transition-colors"
              title="Reset all effects and grading to plain video"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset all</span>
            </button>
          )}
        </div>

        {/* Active Effects Pill Strip */}
        {activeBadges.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider mr-1">Active:</span>
            {activeBadges.map((badge) => (
              <span
                key={badge.id}
                className="inline-flex items-center gap-1.5 pl-2 pr-1 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/15 border border-amber-500/35 text-amber-200 shadow-sm"
              >
                <span>{badge.icon}</span>
                <span>{badge.label}</span>
                <button
                  type="button"
                  onClick={badge.onClear}
                  className="w-4 h-4 rounded-full flex items-center justify-center text-amber-400 hover:bg-amber-500/30 hover:text-ink transition-colors"
                  title={`Remove ${badge.label}`}
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </span>
            ))}
          </div>
        ) : (
          <div className="text-[11px] text-slate-500 italic pt-1">
            No effects currently applied · Pick a 1-click look or category below
          </div>
        )}

        {/* Category Pills Navigation */}
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pt-3 -mb-1">
          {categories.map((cat) => {
            const isSelected = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                className={`px-2.5 py-1 text-xs rounded-lg font-medium transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                  isSelected
                    ? 'bg-amber-500 text-on-accent font-semibold shadow-sm'
                    : 'bg-app hover:bg-slate-800 text-slate-300 border border-slate-800/80'
                }`}
              >
                {cat.icon}
                <span>{cat.label}</span>
                {typeof cat.count === 'number' && (
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                      isSelected ? 'bg-black/25 text-on-accent' : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {cat.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Scrollable Effects Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {/* A. Quick Looks Presets Carousel / Grid */}
        {(activeCategory === 'all' || activeCategory === 'filters') && (
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Wand2 className="w-3.5 h-3.5 text-amber-400" />
                <span>1-Click Cinematic Looks</span>
              </h3>
              <span className="text-[11px] text-slate-500">Instant aesthetic combinations</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {QUICK_LOOKS.map((ql) => (
                <button
                  key={ql.name}
                  type="button"
                  onClick={() => applyQuickLook(ql)}
                  className="group relative text-left p-2.5 rounded-xl border border-slate-800 bg-app hover:border-amber-500/50 hover:bg-slate-800/60 transition-all overflow-hidden flex flex-col justify-between min-h-[76px]"
                >
                  <div className={`absolute inset-0 bg-gradient-to-br ${ql.gradient} opacity-20 group-hover:opacity-30 transition-opacity`} />
                  <div className="relative z-10 flex items-center gap-2">
                    <span className="text-base">{ql.icon}</span>
                    <span className="text-xs font-semibold text-slate-100 group-hover:text-amber-200 transition-colors leading-tight">
                      {ql.name}
                    </span>
                  </div>
                  <span className="relative z-10 text-[10px] text-slate-400 line-clamp-2 mt-1 leading-relaxed">
                    {ql.hint}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* B. Color Filters (LUTs) & Fine Tuning */}
        {(activeCategory === 'all' || activeCategory === 'filters') && (
          <section className="space-y-3 p-4 bg-app/60 border border-slate-800/80 rounded-xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                  <Palette className="w-3.5 h-3.5 text-amber-400" />
                  <span>Color Grading &amp; Filters</span>
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">Tone the color palette of the entire video</p>
              </div>

              {ov.filter !== 'none' && (
                <button
                  type="button"
                  onClick={() => patch({ filter: 'none' })}
                  className="text-[11px] text-amber-400 hover:text-amber-300 font-medium"
                >
                  Remove filter
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              {FILTERS.map((f) => {
                const isSelected = ov.filter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => patch({ filter: f.id })}
                    title={f.hint}
                    className={`group relative text-left rounded-lg overflow-hidden border transition-all ${
                      isSelected
                        ? 'border-amber-500 ring-2 ring-amber-500/30 shadow-md'
                        : 'border-slate-800 hover:border-slate-600 bg-panel'
                    }`}
                  >
                    <div
                      className="h-10 w-full"
                      style={{
                        background: 'linear-gradient(135deg, #f4b183 0%, #e86f5b 30%, #3f8fb0 62%, #1d2b3a 100%)',
                        filter: cssFilterString(filterRecipe({ filter: f.id })),
                      }}
                    />
                    <div className={`p-1.5 text-[11px] font-medium flex items-center justify-between ${
                      isSelected ? 'bg-amber-500/20 text-amber-200 font-semibold' : 'text-slate-300 bg-app'
                    }`}>
                      <span className="truncate">{f.label}</span>
                      {isSelected && <Check className="w-3 h-3 text-amber-400 shrink-0 ml-1" />}
                    </div>
                  </button>
                );
              })}
            </div>

            {ov.filter !== 'none' && (
              <div className="pt-2">
                <div className="flex items-center justify-between text-xs text-slate-300 mb-1">
                  <span>Filter Intensity</span>
                  <span className="font-mono text-amber-300">{Math.round(ov.filterAmount * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={ov.filterAmount}
                  onChange={(e) => patch({ filterAmount: parseFloat(e.target.value) })}
                  className="w-full accent-amber-500 cursor-pointer"
                />
              </div>
            )}

            {/* Pro Color Tuning Accordion / Card */}
            <div className="pt-2 border-t border-slate-800/80">
              <button
                type="button"
                onClick={() => setShowColorTuning((v) => !v)}
                className="w-full py-1.5 flex items-center justify-between text-xs font-semibold text-slate-300 hover:text-amber-200 transition-colors"
              >
                <span className="flex items-center gap-1.5">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
                  <span>Pro Color Adjustments</span>
                  {hasColorAdjustments && <span className="w-2 h-2 rounded-full bg-amber-400 inline-block" />}
                </span>
                <span className="text-[11px] text-slate-500 font-normal">{showColorTuning ? 'Hide ▲' : 'Tune ▼'}</span>
              </button>

              {showColorTuning && (
                <div className="pt-3 space-y-3 pl-1">
                  {[
                    { label: 'Brightness', key: 'brightness', value: ov.brightness, min: -1, max: 1, format: signed },
                    { label: 'Contrast', key: 'contrast', value: ov.contrast, min: -1, max: 1, format: signed },
                    { label: 'Saturation', key: 'saturation', value: ov.saturation, min: -1, max: 1, format: signed },
                    { label: 'Warmth / Temp', key: 'warmth', value: ov.warmth, min: -1, max: 1, format: signed },
                    { label: 'Fade (Shadow Lift)', key: 'fade', value: ov.fade, min: 0, max: 1, format: (v: number) => `${Math.round(v * 100)}%` },
                  ].map((slider) => (
                    <div key={slider.key}>
                      <div className="flex items-center justify-between text-xs text-slate-300 mb-1">
                        <span>{slider.label}</span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-slate-400">{slider.format(slider.value)}</span>
                          {Math.abs(slider.value) > 0.01 && (
                            <button
                              type="button"
                              onClick={() => patch({ [slider.key]: 0 })}
                              className="text-[10px] text-slate-500 hover:text-amber-400"
                              title="Reset to 0"
                            >
                              ↺
                            </button>
                          )}
                        </div>
                      </div>
                      <input
                        type="range"
                        min={slider.min}
                        max={slider.max}
                        step={0.01}
                        value={slider.value}
                        onChange={(e) => patch({ [slider.key]: parseFloat(e.target.value) })}
                        className="w-full accent-amber-500 cursor-pointer"
                      />
                    </div>
                  ))}

                  {hasColorAdjustments && (
                    <button
                      type="button"
                      onClick={() => patch({ brightness: 0, contrast: 0, saturation: 0, warmth: 0, fade: 0 })}
                      className="px-2 py-1 text-[11px] font-medium text-amber-300 hover:text-amber-200 bg-amber-500/10 border border-amber-500/25 rounded-md transition-colors"
                    >
                      Reset All Color Adjustments
                    </button>
                  )}
                </div>
              )}
            </div>
          </section>
        )}

        {/* C. Atmosphere, Optics & Cinema Bars */}
        {(activeCategory === 'all' || activeCategory === 'atmosphere') && (
          <section className="space-y-4 p-4 bg-app/60 border border-slate-800/80 rounded-xl">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Sun className="w-3.5 h-3.5 text-amber-400" />
              <span>Atmospheric Optics &amp; Cinema Bars</span>
            </h3>

            {/* Cinema Letterbox Bars */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span className="font-medium flex items-center gap-1.5">
                  <Film className="w-3.5 h-3.5 text-amber-400" />
                  <span>Cinema Letterbox Bars</span>
                </span>
                <span className="font-mono text-amber-300">
                  {ov.letterbox < 0.005 ? 'Off' : `${Math.round(ov.letterbox * 100)}%`}
                </span>
              </div>

              <div className="flex gap-1.5">
                {[
                  { label: 'Off', val: 0 },
                  { label: 'Slim (5%)', val: 0.05 },
                  { label: 'Classic 2.39:1 (10%)', val: 0.1 },
                  { label: 'Wide (15%)', val: 0.15 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => patch({ letterbox: preset.val })}
                    className={`flex-1 py-1 text-[11px] rounded-md border font-medium transition-colors ${
                      Math.abs(ov.letterbox - preset.val) < 0.01
                        ? 'border-amber-500 bg-amber-500/15 text-amber-200'
                        : 'border-slate-800 bg-panel text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <input
                type="range"
                min={0}
                max={0.2}
                step={0.005}
                value={ov.letterbox}
                onChange={(e) => patch({ letterbox: parseFloat(e.target.value) })}
                className="w-full accent-amber-500 cursor-pointer"
              />
            </div>

            {/* Optical Atmosphere Sliders */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              {[
                { label: 'Film Grain', key: 'grain', value: ov.grain, icon: '🎞️' },
                { label: 'Light Leaks', key: 'lightLeaks', value: ov.lightLeaks, icon: '💡' },
                { label: 'Dreamy Soft Glow', key: 'glow', value: ov.glow, icon: '🌟' },
                { label: 'Vignette (Dark Edges)', key: 'vignette', value: ov.vignette, icon: '🔲' },
              ].map((opt) => (
                <div key={opt.key} className="p-2.5 bg-panel border border-slate-800 rounded-lg">
                  <div className="flex items-center justify-between text-xs text-slate-300 mb-1">
                    <span className="flex items-center gap-1.5">
                      <span>{opt.icon}</span>
                      <span>{opt.label}</span>
                    </span>
                    <span className="font-mono text-slate-400">{Math.round(opt.value * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={opt.value}
                    onChange={(e) => patch({ [opt.key]: parseFloat(e.target.value) })}
                    className="w-full accent-amber-500 cursor-pointer"
                  />
                </div>
              ))}
            </div>

            {/* Color Tint */}
            <div className="space-y-2 pt-2 border-t border-slate-800/80">
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span>Atmospheric Color Tint</span>
                {ov.tint !== 'none' && (
                  <span className="font-mono text-amber-300">{Math.round(ov.tintAmount * 100)}%</span>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {TINTS.map((t) => {
                  const isSelected = ov.tint === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => patch({ tint: t.id })}
                      className={`px-3 py-1.5 text-xs rounded-lg border font-medium flex items-center gap-1.5 transition-colors ${
                        isSelected
                          ? 'border-amber-500 bg-amber-500/15 text-amber-200'
                          : 'border-slate-800 bg-panel text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <span className={`w-2.5 h-2.5 rounded-full ${t.swatch}`} />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>

              {ov.tint !== 'none' && (
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={ov.tintAmount}
                  onChange={(e) => patch({ tintAmount: parseFloat(e.target.value) })}
                  className="w-full accent-amber-500 cursor-pointer mt-1"
                />
              )}
            </div>
          </section>
        )}

        {/* D. Retro VHS & Vintage CRT Deck */}
        {(activeCategory === 'all' || activeCategory === 'retro') && (
          <section className="space-y-3.5 p-4 bg-app/60 border border-slate-800/80 rounded-xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Tv className="w-4 h-4 text-amber-400" />
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">Retro VHS &amp; CRT Video</h3>
                  <p className="text-[11px] text-slate-500">1990s camcorder aesthetic, analog tape glitch, and TV curve</p>
                </div>
              </div>

              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={style.retro}
                  onChange={(e) => onUpdateProject({ ...project, style: { ...style, retro: e.target.checked } })}
                  className="sr-only peer"
                />
                <div className="w-9 h-5 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-amber-500" />
              </label>
            </div>

            {style.retro && (
              <div className="pt-2 space-y-3 border-t border-slate-800">
                <div className="grid grid-cols-2 gap-2">
                  <label className="p-2.5 bg-panel border border-slate-800 rounded-lg flex items-center justify-between cursor-pointer hover:border-slate-700">
                    <span className="text-xs font-medium text-slate-300">📺 Rounded TV Bezel</span>
                    <input
                      type="checkbox"
                      checked={!!style.roundedFrame}
                      onChange={(e) => onUpdateProject({ ...project, style: { ...style, roundedFrame: e.target.checked } })}
                      className="rounded border-slate-700 bg-slate-900 text-amber-500 focus:ring-0"
                    />
                  </label>

                  <label className="p-2.5 bg-panel border border-slate-800 rounded-lg flex items-center justify-between cursor-pointer hover:border-slate-700">
                    <span className="text-xs font-medium text-slate-300">🔴 Blinking PLAY Text</span>
                    <input
                      type="checkbox"
                      checked={!!style.playLabel}
                      onChange={(e) => onUpdateProject({ ...project, style: { ...style, playLabel: e.target.checked } })}
                      className="rounded border-slate-700 bg-slate-900 text-amber-500 focus:ring-0"
                    />
                  </label>
                </div>

                <div className="space-y-2 pt-1">
                  {[
                    { label: 'Scanline Softness', key: 'scanlines', val: grading.scanlines },
                    { label: 'Tape Distortion / Tracking', key: 'tapeTracking', val: grading.tapeTracking },
                    { label: 'Analog Tape Noise', key: 'tapeNoise', val: grading.tapeNoise },
                    { label: 'Chroma Bleed & Aberration', key: 'chromaBleed', val: grading.chromaBleed },
                    { label: 'Film Scratches & Specks', key: 'filmArtifacts', val: grading.filmArtifacts },
                  ].map((g) => (
                    <div key={g.key}>
                      <div className="flex items-center justify-between text-xs text-slate-300 mb-0.5">
                        <span>{g.label}</span>
                        <span className="font-mono text-slate-400">{Math.round(g.val * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.01}
                        value={g.val}
                        onChange={(e) => patchGrading({ [g.key]: parseFloat(e.target.value) })}
                        className="w-full accent-amber-500 cursor-pointer"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* E. Moving Particle Overlays */}
        {(activeCategory === 'all' || activeCategory === 'particles') && (
          <section className="space-y-3 p-4 bg-app/60 border border-slate-800/80 rounded-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <span>Moving Particle Overlays</span>
              </h3>
              {ov.particles !== 'none' && (
                <span className="font-mono text-xs text-amber-300">{Math.round(ov.particleAmount * 100)}%</span>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {PARTICLES.map((p) => {
                const isSelected = ov.particles === p.id;
                const emoji =
                  p.id === 'none' ? '🚫' :
                  p.id === 'snow' ? '❄️' :
                  p.id === 'rain' ? '🌧️' :
                  p.id === 'hearts' ? '💖' :
                  p.id === 'sparkles' ? '✨' :
                  p.id === 'bokeh' ? '🔮' : '🎞️';

                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => patch({ particles: p.id })}
                    title={p.hint}
                    className={`p-2.5 rounded-xl border text-left flex items-center gap-2 transition-all ${
                      isSelected
                        ? 'border-amber-500 bg-amber-500/15 text-amber-200 font-semibold shadow-sm'
                        : 'border-slate-800 bg-panel text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <span className="text-base">{emoji}</span>
                    <div className="min-w-0">
                      <div className="text-xs truncate">{p.label}</div>
                      <div className="text-[10px] text-slate-500 truncate leading-tight">{p.hint}</div>
                    </div>
                  </button>
                );
              })}
            </div>

            {ov.particles !== 'none' && (
              <div className="pt-2">
                <div className="flex items-center justify-between text-xs text-slate-300 mb-1">
                  <span>Particle Density</span>
                  <span className="font-mono text-amber-300">{Math.round(ov.particleAmount * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.01}
                  value={ov.particleAmount}
                  onChange={(e) => patch({ particleAmount: parseFloat(e.target.value) })}
                  className="w-full accent-amber-500 cursor-pointer"
                />
              </div>
            )}
          </section>
        )}

        {/* F. Camera Frames & Screen Borders */}
        {(activeCategory === 'all' || activeCategory === 'frames') && (
          <section className="space-y-3 p-4 bg-app/60 border border-slate-800/80 rounded-xl">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Film className="w-3.5 h-3.5 text-amber-400" />
              <span>Camera Frames &amp; Screen Borders</span>
            </h3>

            <div className="grid grid-cols-3 gap-2">
              {FRAMES.map((f) => {
                const isSelected = ov.frameOverlay === f.id;
                const icon =
                  f.id === 'none' ? '🚫' :
                  f.id === 'rec' ? '📹' : '🎞️';

                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => patch({ frameOverlay: f.id })}
                    title={f.hint}
                    className={`p-3 rounded-xl border text-center transition-all ${
                      isSelected
                        ? 'border-amber-500 bg-amber-500/15 text-amber-200 font-semibold shadow-sm'
                        : 'border-slate-800 bg-panel text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="text-xl mb-1">{icon}</div>
                    <div className="text-xs font-medium">{f.label}</div>
                    <div className="text-[10px] text-slate-500 truncate mt-0.5">{f.hint}</div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* G. Video Progress Bar & Opening Title Card */}
        {(activeCategory === 'all' || activeCategory === 'progress') && (
          <section className="space-y-4 p-4 bg-app/60 border border-slate-800/80 rounded-xl">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-amber-400" />
              <span>Progress Bar &amp; Title Card</span>
            </h3>

            {/* Video Progress Bar */}
            <div className="p-3 bg-panel border border-slate-800 rounded-lg space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-200">Show Video Progress Bar</span>
                <input
                  type="checkbox"
                  checked={ov.progressBar}
                  onChange={(e) => patch({ progressBar: e.target.checked })}
                  className="rounded border-slate-700 bg-slate-900 text-amber-500 focus:ring-0"
                />
              </div>

              {ov.progressBar && (
                <div className="pt-2 space-y-3 border-t border-slate-800/80">
                  <div className="flex gap-2">
                    {(['bottom', 'top'] as const).map((pos) => (
                      <button
                        key={pos}
                        type="button"
                        onClick={() => patch({ progressPosition: pos })}
                        className={`flex-1 py-1 text-xs rounded-md border font-medium transition-colors ${
                          ov.progressPosition === pos
                            ? 'border-amber-500 bg-amber-500/15 text-amber-200'
                            : 'border-slate-800 bg-app text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {pos === 'bottom' ? 'At Bottom' : 'At Top'}
                      </button>
                    ))}
                  </div>

                  <div>
                    <p className="text-[11px] text-slate-400 mb-1.5">Bar Color</p>
                    <Swatches value={ov.progressColor} onChange={(hex) => patch({ progressColor: hex })} />
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs text-slate-300 mb-1">
                      <span>Thickness</span>
                      <span className="font-mono text-slate-400">{ov.progressThickness}px</span>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={14}
                      step={1}
                      value={ov.progressThickness}
                      onChange={(e) => patch({ progressThickness: parseInt(e.target.value, 10) })}
                      className="w-full accent-amber-500 cursor-pointer"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Intro Title Card */}
            <div className="p-3 bg-panel border border-slate-800 rounded-lg space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-200">Show Opening Title Card</span>
                <input
                  type="checkbox"
                  checked={ov.titleCard}
                  onChange={(e) => patch({ titleCard: e.target.checked })}
                  className="rounded border-slate-700 bg-slate-900 text-amber-500 focus:ring-0"
                />
              </div>

              {ov.titleCard && (
                <div className="pt-2 space-y-2.5 border-t border-slate-800/80">
                  <input
                    type="text"
                    value={ov.titleText}
                    onChange={(e) => patch({ titleText: e.target.value })}
                    placeholder="Title text (Urdu or English)"
                    className="w-full px-3 py-2 text-xs bg-app border border-slate-700 rounded-lg text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-amber-500"
                  />
                  <input
                    type="text"
                    value={ov.titleSubtext}
                    onChange={(e) => patch({ titleSubtext: e.target.value })}
                    placeholder="Subtitle / author name (optional)"
                    className="w-full px-3 py-2 text-xs bg-app border border-slate-700 rounded-lg text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-amber-500"
                  />
                  <div>
                    <p className="text-[11px] text-slate-400 mb-1.5">Title colour</p>
                    <Swatches
                      value={ov.titleColor || ov.captionColor}
                      onChange={(hex) => patch({ titleColor: hex })}
                    />
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-400 mb-1.5">Underline &amp; subtitle colour</p>
                    <Swatches
                      value={ov.titleAccentColor || ov.accentColor}
                      onChange={(hex) => patch({ titleAccentColor: hex })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-slate-300">
                      <span>How long it stays</span>
                      <span className="font-mono text-slate-400">
                        {titleEnd(ov, project.video.duration).toFixed(1)}s
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="How long the title stays">
                      {(
                        [
                          { id: 'seconds', label: 'Seconds' },
                          { id: 'half', label: 'Half video' },
                          { id: 'whole', label: 'Whole video' },
                        ] as const
                      ).map((opt) => {
                        const on = (ov.titleLength ?? 'seconds') === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            role="radio"
                            aria-checked={on}
                            onClick={() => patch({ titleLength: opt.id })}
                            className={`py-1 text-[11px] rounded-md border transition-colors ${
                              on
                                ? 'border-amber-500 bg-amber-500/20 text-amber-200 font-semibold'
                                : 'border-slate-700 bg-app text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                    {(ov.titleLength ?? 'seconds') === 'seconds' && (
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={TITLE_MIN_S}
                          max={TITLE_MAX_S}
                          step={0.5}
                          value={ov.titleSeconds}
                          onChange={(e) => patch({ titleSeconds: parseFloat(e.target.value) })}
                          aria-label="Title seconds"
                          className="flex-1 accent-amber-500 cursor-pointer"
                        />
                        <input
                          type="number"
                          min={TITLE_MIN_S}
                          max={TITLE_MAX_S}
                          step={0.5}
                          value={ov.titleSeconds}
                          onChange={(e) => {
                            const v = parseFloat(e.target.value);
                            if (Number.isFinite(v)) patch({ titleSeconds: Math.min(TITLE_MAX_S, Math.max(TITLE_MIN_S, v)) });
                          }}
                          aria-label="Title seconds (type a number)"
                          className="w-14 px-1.5 py-0.5 text-xs font-mono text-right bg-app border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-amber-500"
                        />
                      </div>
                    )}
                    {titleEnd(ov, project.video.duration) > TITLE_INTRO_S + 1.6 && (
                      <p className="text-[11px] text-slate-500">
                        It opens as a big card, then moves to the top of the video and stays there.
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onSeek(0)}
                    className="w-full py-1.5 text-xs font-medium text-amber-300 hover:text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-lg transition-colors flex items-center justify-center gap-1.5"
                  >
                    <span>▶</span>
                    <span>Jump to start to preview</span>
                  </button>
                </div>
              )}
            </div>
          </section>
        )}

        {/* H. Captions Text Styling & Animations (Accessible from Effects panel too) */}
        {(activeCategory === 'all' || activeCategory === 'textfx') && (
          <section className="space-y-4 p-4 bg-app/60 border border-slate-800/80 rounded-xl">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Type className="w-3.5 h-3.5 text-amber-400" />
              <span>Captions Appearance &amp; Animations</span>
            </h3>

            {/* Caption Looks */}
            <div className="space-y-2">
              <p className="text-xs text-slate-400 font-medium">Caption Look</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {LOOKS.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => patch({ captionLook: l.id })}
                    className={`p-2.5 rounded-xl border text-left transition-colors ${
                      ov.captionLook === l.id
                        ? 'border-amber-500 bg-amber-500/15 text-amber-200 font-semibold'
                        : 'border-slate-800 bg-panel text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="text-xs font-medium">{l.label}</div>
                    <div className="text-[10px] text-slate-500 mt-0.5 leading-tight">{l.hint}</div>
                  </button>
                ))}
              </div>

              {isBrushLook(ov.captionLook) && (
                <div className="space-y-2.5 p-3 rounded-xl border border-slate-800 bg-panel">
                  <label className="flex items-center justify-between gap-3 text-xs text-slate-300">
                    <span>Emoji row above the banner</span>
                    <input
                      type="checkbox"
                      checked={showsBannerEmojis(style)}
                      onChange={(e) => onUpdateProject({ ...project, style: { ...style, bannerEmojis: e.target.checked } })}
                      className="accent-amber-500"
                    />
                  </label>
                  {showsBannerEmojis(style) && (
                    <div className="space-y-1.5">
                      <input
                        type="text"
                        aria-label="Emojis above the banner"
                        value={style.emojis ?? ''}
                        onChange={(e) => onUpdateProject({ ...project, style: { ...style, emojis: e.target.value } })}
                        placeholder="🥺❤️‍🩹🥀🙏"
                        className="w-full px-3 py-1.5 text-sm bg-app border border-slate-800 rounded-lg text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-500"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        {BANNER_EMOJI_SETS.map((set) => (
                          <button
                            key={set.label}
                            type="button"
                            onClick={() => onUpdateProject({ ...project, style: { ...style, emojis: set.emojis } })}
                            className={`px-2 py-1 text-[11px] rounded-lg border transition-colors ${
                              style.emojis === set.emojis
                                ? 'border-amber-500 bg-amber-500/15 text-amber-200'
                                : 'border-slate-800 bg-app text-slate-300 hover:border-slate-700'
                            }`}
                          >
                            {set.label} {set.emojis}
                          </button>
                        ))}
                      </div>
                      <p className="text-[10px] text-slate-500">The same emojis also blink in the silent gaps.</p>
                    </div>
                  )}
                  <label className="flex items-center justify-between gap-3 text-xs text-slate-300">
                    <span>Credit line under the banner</span>
                    <input
                      type="checkbox"
                      checked={style.creditUnderBanner !== false}
                      onChange={(e) => onUpdateProject({ ...project, style: { ...style, creditUnderBanner: e.target.checked } })}
                      className="accent-amber-500"
                    />
                  </label>
                  {style.creditUnderBanner !== false && !style.credit?.trim() && (
                    <p className="text-[10px] text-slate-500">Type your handle in Style → Creator Watermark &amp; Handle to show it here.</p>
                  )}
                </div>
              )}
            </div>

            {/* Caption Animations */}
            <div className="space-y-2 pt-2 border-t border-slate-800/80">
              <p className="text-xs text-slate-400 font-medium">Entry Animation</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {ANIMATIONS.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => patch({ animation: a.id })}
                    className={`p-2.5 rounded-xl border text-left transition-colors ${
                      ov.animation === a.id
                        ? 'border-amber-500 bg-amber-500/15 text-amber-200 font-semibold'
                        : 'border-slate-800 bg-panel text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="text-xs font-medium">{a.label}</div>
                    <div className="text-[10px] text-slate-500 mt-0.5 leading-tight">{a.hint}</div>
                  </button>
                ))}
              </div>

              {ov.animation !== 'none' && (
                <div className="pt-2">
                  <div className="flex items-center justify-between text-xs text-slate-300 mb-1">
                    <span>Animation Speed</span>
                    <span className="font-mono text-amber-300">{ov.animationSpeed.toFixed(1)}×</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={2}
                    step={0.05}
                    value={ov.animationSpeed}
                    onChange={(e) => patch({ animationSpeed: parseFloat(e.target.value) })}
                    className="w-full accent-amber-500 cursor-pointer"
                  />
                </div>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};

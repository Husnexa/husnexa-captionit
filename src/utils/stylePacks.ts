import {
  CaptionsProject,
  DEFAULT_RETRO_GRADING,
  OverlayConfig,
  PRESET_STYLES,
  RetroGrading,
  StyleConfig,
} from '../types/studio';

export type StyleCategory = 'Poetry' | 'Social' | 'Clean' | 'Retro';

/** One-click look: caption style, colors, position, effects, grade and emoji set bundled together. */
export interface StylePack {
  id: string;
  name: string;
  hint: string;
  category: StyleCategory;
  style: Partial<StyleConfig>;
  overlay: Partial<OverlayConfig>;
}

/** Grading with every VHS effect off. */
export const NO_GRADING: RetroGrading = {
  ...DEFAULT_RETRO_GRADING,
  scanlines: 0,
  tapeDamage: 0,
  tapeTracking: 0,
  tapeNoise: 0,
  chromaBleed: 0,
  chromaticAberration: 0,
  filmArtifacts: 0,
  vignette: 0,
};

/** Shared by every new style: no VHS, no frame chrome. */
const PLAIN: Partial<StyleConfig> = {
  retro: false,
  emojiBlink: true,
  playLabel: false,
  roundedFrame: false,
  grading: NO_GRADING,
};

const NEW_PACKS: StylePack[] = [
  {
    id: 'ghazal-gold',
    name: 'Ghazal Gold',
    hint: 'Warm gold text, soft glow, cinema bars',
    category: 'Poetry',
    style: { ...PLAIN, emojis: '🥀🕯️✨', position: 0.7, fontScale: 1.1 },
    overlay: {
      captionLook: 'classic',
      captionColor: '#FDE68A',
      accentColor: '#F59E0B',
      glow: 0.3,
      vignette: 0.4,
      tint: 'warm',
      tintAmount: 0.22,
      letterbox: 0.09,
      grain: 0.1,
    },
  },
  {
    id: 'midnight-poetry',
    name: 'Midnight Poetry',
    hint: 'Deep blue night, cool glow',
    category: 'Poetry',
    style: { ...PLAIN, emojis: '🌙✨💫', position: 0.66, fontScale: 1.05 },
    overlay: {
      captionLook: 'classic',
      captionColor: '#E0F2FE',
      accentColor: '#38BDF8',
      glow: 0.35,
      vignette: 0.35,
      tint: 'cool',
      tintAmount: 0.28,
      grain: 0.08,
    },
  },
  {
    id: 'chai-cafe',
    name: 'Chai Café',
    hint: 'Sepia film, cream words on a soft plate',
    category: 'Poetry',
    style: { ...PLAIN, emojis: '☕🥀🌧️', position: 0.72 },
    overlay: {
      captionLook: 'box',
      captionColor: '#FFF7E6',
      accentColor: '#FB923C',
      tint: 'sepia',
      tintAmount: 0.4,
      grain: 0.35,
      vignette: 0.35,
    },
  },
  {
    id: 'rose-dream',
    name: 'Rose Dream',
    hint: 'Soft pink grade, gentle glow and light',
    category: 'Poetry',
    style: { ...PLAIN, emojis: '🌹💖✨', position: 0.64 },
    overlay: {
      captionLook: 'classic',
      captionColor: '#FFF1F5',
      accentColor: '#FB7185',
      glow: 0.5,
      lightLeaks: 0.45,
      tint: 'rose',
      tintAmount: 0.2,
      vignette: 0.2,
    },
  },
  {
    id: 'street-punjabi',
    name: 'Street Punjabi',
    hint: 'Big bold outline, each word lights up',
    category: 'Social',
    style: { ...PLAIN, emojis: '🔥💯🎶', position: 0.7, fontScale: 1.25 },
    overlay: {
      captionLook: 'outline',
      captionColor: '#FFFFFF',
      accentColor: '#FACC15',
      wordHighlight: true,
      progressBar: true,
      progressColor: '#FACC15',
      vignette: 0.15,
    },
  },
  {
    id: 'quiet-minimal',
    name: 'Quiet Minimal',
    hint: 'Small, low and out of the way',
    category: 'Clean',
    style: { ...PLAIN, emojis: '🤍', emojiBlink: false, position: 0.8, fontScale: 0.8 },
    overlay: {
      captionLook: 'classic',
      captionColor: '#F8FAFC',
    },
  },
  {
    id: 'pop-shorts',
    name: 'Pop Shorts',
    hint: 'Captions pop in, each spoken word swells',
    category: 'Social',
    style: { ...PLAIN, emojis: '🔥✨', position: 0.68, fontScale: 1.2 },
    overlay: {
      captionLook: 'outline',
      captionColor: '#FFFFFF',
      accentColor: '#FACC15',
      wordHighlight: true,
      animation: 'word-pop',
      animationSpeed: 1.2,
    },
  },
  {
    id: 'bounce-beat',
    name: 'Bounce Beat',
    hint: 'Boxed captions drop in and bounce',
    category: 'Social',
    style: { ...PLAIN, emojis: '🎶💥', position: 0.7 },
    overlay: {
      captionLook: 'box',
      captionColor: '#FFFFFF',
      accentColor: '#22D3EE',
      animation: 'bounce',
      animationSpeed: 1,
    },
  },
  {
    id: 'soft-fade',
    name: 'Soft Fade',
    hint: 'Gentle fade-in, warm and calm',
    category: 'Poetry',
    style: { ...PLAIN, emojis: '🌙🤍', position: 0.62 },
    overlay: {
      captionLook: 'classic',
      captionColor: '#FFF7ED',
      accentColor: '#FDBA74',
      animation: 'fade',
      animationSpeed: 0.7,
      glow: 0.3,
      tint: 'warm',
      tintAmount: 0.15,
      vignette: 0.2,
    },
  },
  {
    id: 'rise-up',
    name: 'Rise Up',
    hint: 'Clean lines slide up into place',
    category: 'Clean',
    style: { ...PLAIN, emojis: '🤍', emojiBlink: false, position: 0.74, fontScale: 0.95 },
    overlay: {
      captionLook: 'classic',
      captionColor: '#F8FAFC',
      animation: 'slide-up',
      animationSpeed: 1,
    },
  },
  {
    id: 'neon-slide',
    name: 'Neon Slide',
    hint: 'Glowing words slide in from the right',
    category: 'Social',
    style: { ...PLAIN, emojis: '⚡💜', position: 0.66 },
    overlay: {
      captionLook: 'neon',
      captionColor: '#FFFFFF',
      accentColor: '#A78BFA',
      animation: 'slide-in',
      animationSpeed: 1.3,
      vignette: 0.3,
    },
  },
];

/** The three original retro/clean presets, now part of the same gallery. */
const ORIGINAL_PACKS: StylePack[] = Object.entries(PRESET_STYLES).map(([id, preset]) => ({
  id,
  name: preset.name.replace(/ \(Reference\)$/, ''),
  hint: preset.description.length > 70 ? `${preset.description.slice(0, 67).trimEnd()}…` : preset.description,
  category: id === 'clean-minimal-urdu' ? ('Clean' as const) : ('Retro' as const),
  style: preset.style,
  overlay: {},
}));

export const STYLE_PACKS: StylePack[] = [...NEW_PACKS, ...ORIGINAL_PACKS];
export const STYLE_CATEGORIES: StyleCategory[] = ['Poetry', 'Social', 'Clean', 'Retro'];

/**
 * Applies one of the person's saved presets. Like a pack, it replaces the effects and grading of the
 * current style instead of stacking on them; the credit line and captions are left alone.
 */
/** Caption spot to keep: the person's own when they placed captions by hand, else the style's. */
function placement(project: CaptionsProject, from: Partial<StyleConfig>): Partial<StyleConfig> {
  const s = project.style;
  if (s.positionLocked) return { position: s.position, positionX: s.positionX ?? 0.5, positionLocked: true };
  return { position: from.position ?? s.position, positionX: from.positionX ?? 0.5, positionLocked: false };
}

export function applyCustomPreset(project: CaptionsProject, preset: StyleConfig): CaptionsProject {
  return {
    ...project,
    style: {
      ...project.style,
      ...preset,
      ...placement(project, preset),
      credit: project.style.credit,
      creditX: project.style.creditX,
      creditY: project.style.creditY,
      grading: preset.grading ?? NO_GRADING,
      overlay: { ...(preset.overlay || {}) },
    },
  };
}

/**
 * Applies a pack to a project. Effects from the previous style are cleared (overlay and grading are
 * replaced, not merged) so styles never stack up. Font, credit line and captions are left alone.
 */
export function applyStylePack(project: CaptionsProject, pack: StylePack): CaptionsProject {
  return {
    ...project,
    style: {
      ...project.style,
      ...pack.style,
      ...placement(project, pack.style),
      preset: pack.id,
      fontScale: pack.style.fontScale ?? 1,
      grading: pack.style.grading ?? NO_GRADING,
      overlay: { ...pack.overlay },
    },
  };
}

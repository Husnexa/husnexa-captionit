import {
  CaptionsProject,
  DEFAULT_RETRO_GRADING,
  OverlayConfig,
  PRESET_STYLES,
  RetroGrading,
  StyleConfig,
} from '../types/studio';

export type StyleCategory = 'Poetry' | 'Drama' | 'Social' | 'Clean' | 'Retro';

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
  // Poetry: shayari, ghazal and qawwali clips. Slow fades, soft light, moody or golden grades.
  {
    id: 'rainy-shayari',
    name: 'Rainy Shayari',
    hint: 'Moody blue grade, falling rain, slow fade',
    category: 'Poetry',
    style: { ...PLAIN, emojis: '🌧️💔🥀', position: 0.62, fontScale: 1.05 },
    overlay: {
      captionLook: 'classic',
      captionColor: '#F1F5F9',
      accentColor: '#93C5FD',
      animation: 'fade',
      animationSpeed: 0.6,
      filter: 'moody',
      filterAmount: 0.85,
      particles: 'rain',
      particleAmount: 0.45,
      glow: 0.2,
      vignette: 0.45,
      grain: 0.1,
    },
  },
  {
    id: 'noir-shayari',
    name: 'Noir Shayari',
    hint: 'Black and white film, dust and a slow fade',
    category: 'Poetry',
    style: { ...PLAIN, emojis: '🖤🥀', emojiBlink: false, position: 0.66 },
    overlay: {
      captionLook: 'classic',
      captionColor: '#FFFFFF',
      accentColor: '#E5E7EB',
      animation: 'fade',
      animationSpeed: 0.7,
      filter: 'noir',
      particles: 'dust',
      particleAmount: 0.4,
      grain: 0.3,
      vignette: 0.5,
    },
  },
  {
    id: 'sufi-noor',
    name: 'Sufi Noor',
    hint: 'Golden light and sparkles, each word glows gold',
    category: 'Poetry',
    style: { ...PLAIN, emojis: '🤲✨🕯️', position: 0.68, fontScale: 1.1 },
    overlay: {
      captionLook: 'classic',
      captionColor: '#FFF7E0',
      accentColor: '#F5B942',
      wordHighlight: true,
      animation: 'fade',
      animationSpeed: 0.8,
      filter: 'golden',
      filterAmount: 0.8,
      particles: 'sparkles',
      particleAmount: 0.35,
      glow: 0.55,
      lightLeaks: 0.25,
      vignette: 0.35,
    },
  },
  {
    id: 'purani-diary',
    name: 'Purani Diary',
    hint: 'Old film strip, faded colour, words rise up',
    category: 'Poetry',
    style: { ...PLAIN, emojis: '📜🥀', emojiBlink: false, position: 0.7, fontScale: 0.95 },
    overlay: {
      captionLook: 'classic',
      captionColor: '#FFF4DC',
      accentColor: '#D6A86C',
      animation: 'slide-up',
      animationSpeed: 0.7,
      filter: 'vintage',
      particles: 'dust',
      particleAmount: 0.3,
      frameOverlay: 'film',
      grain: 0.3,
      vignette: 0.3,
    },
  },
  {
    id: 'chandni-raat',
    name: 'Chandni Raat',
    hint: 'Cold moonlit grade with soft drifting lights',
    category: 'Poetry',
    style: { ...PLAIN, emojis: '🌙🤍✨', position: 0.64 },
    overlay: {
      captionLook: 'classic',
      captionColor: '#EEF6FF',
      accentColor: '#A5B4FC',
      animation: 'fade',
      animationSpeed: 0.6,
      filter: 'cold',
      filterAmount: 0.8,
      particles: 'bokeh',
      particleAmount: 0.4,
      glow: 0.45,
      vignette: 0.4,
      fade: 0.08,
    },
  },
  {
    id: 'qalam',
    name: 'Qalam',
    hint: 'Each line types out as it is spoken, warm matte film',
    category: 'Poetry',
    style: { ...PLAIN, emojis: '🖋️🥀', emojiBlink: false, position: 0.66, fontScale: 1.05 },
    overlay: {
      captionLook: 'classic',
      captionColor: '#FFF8EC',
      accentColor: '#E9B872',
      animation: 'typewriter',
      animationSpeed: 1,
      filter: 'matte',
      tint: 'warm',
      tintAmount: 0.18,
      glow: 0.2,
      grain: 0.2,
      vignette: 0.4,
    },
  },
  // Drama: scene and dialogue edits. Cinema bars, film grades, subtitle-style or punchy captions.
  {
    id: 'drama-subtitles',
    name: 'Drama Subtitles',
    hint: 'Cinema bars, film grade, yellow subtitles low down',
    category: 'Drama',
    style: { ...PLAIN, emojis: '🎬', emojiBlink: false, position: 0.8, fontScale: 0.9 },
    overlay: {
      captionLook: 'classic',
      captionColor: '#FDE047',
      accentColor: '#FDE047',
      filter: 'teal-orange',
      filterAmount: 0.7,
      letterbox: 0.1,
      vignette: 0.25,
      grain: 0.08,
    },
  },
  {
    id: 'dialogue-punch',
    name: 'Dialogue Punch',
    hint: 'Big bold dialogue, each word pops in red',
    category: 'Drama',
    style: { ...PLAIN, emojis: '😤🔥', position: 0.66, fontScale: 1.3 },
    overlay: {
      captionLook: 'outline',
      captionColor: '#FFFFFF',
      accentColor: '#EF4444',
      wordHighlight: true,
      animation: 'word-pop',
      animationSpeed: 1.2,
      filter: 'drama',
      filterAmount: 0.8,
      vignette: 0.35,
    },
  },
  {
    id: 'heartbreak-scene',
    name: 'Heartbreak Scene',
    hint: 'Cold, quiet grade with thin bars and a slow fade',
    category: 'Drama',
    style: { ...PLAIN, emojis: '💔😢🥀', position: 0.72 },
    overlay: {
      captionLook: 'classic',
      captionColor: '#F8FAFC',
      accentColor: '#94A3B8',
      animation: 'fade',
      animationSpeed: 0.6,
      filter: 'moody',
      tint: 'cool',
      tintAmount: 0.2,
      letterbox: 0.07,
      glow: 0.15,
      grain: 0.15,
      vignette: 0.5,
    },
  },
  {
    id: 'ishq-scene',
    name: 'Ishq Scene',
    hint: 'Warm romantic light with a few floating hearts',
    category: 'Drama',
    style: { ...PLAIN, emojis: '❤️🌸✨', position: 0.7 },
    overlay: {
      captionLook: 'classic',
      captionColor: '#FFF1F2',
      accentColor: '#FB7185',
      animation: 'fade',
      animationSpeed: 0.8,
      filter: 'golden',
      filterAmount: 0.6,
      particles: 'hearts',
      particleAmount: 0.25,
      lightLeaks: 0.4,
      glow: 0.3,
      vignette: 0.25,
    },
  },
  {
    id: 'dark-twist',
    name: 'Dark Twist',
    hint: 'Cold, hard thriller grade, boxed lines slide up',
    category: 'Drama',
    style: { ...PLAIN, emojis: '😨⚡', emojiBlink: false, position: 0.74 },
    overlay: {
      captionLook: 'box',
      captionColor: '#FFFFFF',
      accentColor: '#DC2626',
      animation: 'slide-up',
      animationSpeed: 1.1,
      filter: 'cold',
      contrast: 0.25,
      saturation: -0.35,
      letterbox: 0.1,
      grain: 0.12,
      vignette: 0.55,
    },
  },
  {
    id: 'flashback',
    name: 'Flashback',
    hint: 'Old camcorder memory: REC marks, faded and warm',
    category: 'Drama',
    style: { ...PLAIN, emojis: '📼🥀', emojiBlink: false, position: 0.6, fontScale: 0.95 },
    overlay: {
      captionLook: 'classic',
      captionColor: '#FFFBEB',
      accentColor: '#FCD34D',
      animation: 'fade',
      animationSpeed: 0.8,
      filter: 'fade',
      tint: 'warm',
      tintAmount: 0.25,
      frameOverlay: 'rec',
      grain: 0.35,
      vignette: 0.35,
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
export const STYLE_CATEGORIES: StyleCategory[] = ['Poetry', 'Drama', 'Social', 'Clean', 'Retro'];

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

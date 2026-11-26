import {
  CaptionsProject,
  DEFAULT_RETRO_GRADING,
  OverlayConfig,
  PRESET_STYLES,
  resolveOverlay,
  RetroGrading,
  StyleConfig,
} from '../types/studio';

export type StyleCategory =
  | 'Poetry'
  | 'Drama'
  | 'Social'
  | 'Cinematic'
  | 'Podcast'
  | 'Spiritual'
  | 'Retro'
  | 'Clean';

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
    id: 'drama-brush',
    name: 'Drama Brush',
    hint: 'White brush banner with quoted emojis, bold black text & drama dialogue mood',
    category: 'Drama',
    style: { ...PLAIN, emojis: '🥺❤️‍🩹🥀🙏', position: 0.72, fontScale: 1.05 },
    overlay: {
      captionLook: 'brush',
      captionColor: '#0f0f12',
      accentColor: '#e11d48',
      vignette: 0.35,
      grain: 0.05,
    },
  },
  {
    id: 'shayari-brush',
    name: 'Shayari Brush',
    hint: 'White paint splash stroke with sad broken-heart quote & poetry vignette',
    category: 'Poetry',
    style: { ...PLAIN, emojis: '😭💔🥀🕊️', position: 0.72, fontScale: 1.05 },
    overlay: {
      captionLook: 'brush',
      captionColor: '#0f0f12',
      accentColor: '#f59e0b',
      vignette: 0.4,
      grain: 0.12,
      tint: 'sepia',
      tintAmount: 0.15,
    },
  },
  {
    id: 'torn-parchment',
    name: 'Torn Parchment',
    hint: 'Vintage deckled ripped paper strip with warm parchment tone & dark ink',
    category: 'Poetry',
    style: { ...PLAIN, emojis: '🥀🕯️🖤📖', position: 0.72, fontScale: 1.05 },
    overlay: {
      captionLook: 'paper',
      captionColor: '#1c1917',
      accentColor: '#b45309',
      vignette: 0.35,
      grain: 0.18,
      warmth: 0.2,
    },
  },
  {
    id: 'noir-ink-brush',
    name: 'Noir Ink Splash',
    hint: 'Black obsidian ink splash banner with glowing golden calligraphy',
    category: 'Drama',
    style: { ...PLAIN, emojis: '🔥👑✨💎', position: 0.72, fontScale: 1.05 },
    overlay: {
      captionLook: 'noir-brush',
      captionColor: '#FEF08A',
      accentColor: '#FACC15',
      vignette: 0.45,
      glow: 0.25,
      particles: 'sparkles',
      particleAmount: 0.35,
    },
  },
  {
    id: 'rose-watercolor',
    name: 'Rose Watercolor',
    hint: 'Soft white brush stroke, glowing hearts, romantic pastel mood',
    category: 'Poetry',
    style: { ...PLAIN, emojis: '❤️🌹💕✨', position: 0.72, fontScale: 1.05 },
    overlay: {
      captionLook: 'brush',
      captionColor: '#111827',
      accentColor: '#ec4899',
      tint: 'rose',
      tintAmount: 0.22,
      glow: 0.3,
      particles: 'hearts',
      particleAmount: 0.3,
    },
  },
  {
    id: 'sufi-mystic-paper',
    name: 'Sufi Mystic Paper',
    hint: 'Sacred ripped parchment with mystical blue and gold atmosphere',
    category: 'Spiritual',
    style: { ...PLAIN, emojis: '🙏🤲🕌🌙', position: 0.72, fontScale: 1.05 },
    overlay: {
      captionLook: 'paper',
      captionColor: '#0f172a',
      accentColor: '#0ea5e9',
      vignette: 0.4,
      tint: 'cool',
      tintAmount: 0.2,
      particles: 'dust',
      particleAmount: 0.25,
    },
  },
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

  // Cinematic: 2.35:1 anamorphic bars, Hollywood film grades, subtle grain, and film reel framing
  {
    id: 'hollywood-teal-orange',
    name: 'Hollywood Blockbuster',
    hint: 'Anamorphic cinema bars, movie teal & orange grade, crisp yellow subtitles',
    category: 'Cinematic',
    style: { ...PLAIN, emojis: '🎬🍿📽️', emojiBlink: false, position: 0.78, fontScale: 0.95 },
    overlay: {
      captionLook: 'classic',
      captionColor: '#FFFDE7',
      accentColor: '#FACC15',
      filter: 'teal-orange',
      filterAmount: 0.85,
      letterbox: 0.11,
      vignette: 0.45,
      grain: 0.12,
      animation: 'fade',
      animationSpeed: 0.8,
    },
  },
  {
    id: 'golden-hour-cinema',
    name: 'Golden Hour Cinema',
    hint: 'Warm sunset flares, drifting bokeh lights, gold word tracking',
    category: 'Cinematic',
    style: { ...PLAIN, emojis: '🌅✨🎞️', emojiBlink: true, position: 0.72, fontScale: 1.05, emojiPosition: 0.56 },
    overlay: {
      captionLook: 'classic',
      captionColor: '#FFFBEB',
      accentColor: '#F59E0B',
      wordHighlight: true,
      filter: 'golden',
      filterAmount: 0.8,
      lightLeaks: 0.4,
      glow: 0.35,
      particles: 'bokeh',
      particleAmount: 0.3,
      letterbox: 0.08,
      vignette: 0.3,
      animation: 'fade',
      animationSpeed: 0.85,
    },
  },
  {
    id: 'vintage-35mm-film',
    name: 'Vintage 35mm Film',
    hint: 'Authentic 35mm film border with sprocket holes, dust motes, and warm faded film',
    category: 'Cinematic',
    style: { ...PLAIN, emojis: '🎞️📽️✨', emojiBlink: false, position: 0.72, fontScale: 0.95 },
    overlay: {
      captionLook: 'classic',
      captionColor: '#FFF6E5',
      accentColor: '#EAB308',
      filter: 'vintage',
      filterAmount: 0.8,
      frameOverlay: 'film',
      grain: 0.35,
      particles: 'dust',
      particleAmount: 0.35,
      vignette: 0.4,
      fade: 0.12,
      animation: 'slide-up',
      animationSpeed: 0.75,
    },
  },
  {
    id: 'anamorphic-noir',
    name: 'Anamorphic Noir',
    hint: 'High-contrast monochrome film, heavy rain, deep cinema bars, stark white subtitles',
    category: 'Cinematic',
    style: { ...PLAIN, emojis: '🌧️🖤📽️', emojiBlink: false, position: 0.78, fontScale: 0.9 },
    overlay: {
      captionLook: 'classic',
      captionColor: '#FFFFFF',
      accentColor: '#E2E8F0',
      filter: 'noir',
      filterAmount: 1.0,
      contrast: 0.25,
      letterbox: 0.12,
      grain: 0.3,
      vignette: 0.55,
      particles: 'rain',
      particleAmount: 0.25,
      animation: 'fade',
      animationSpeed: 0.7,
    },
  },

  // Podcast: dialogue pills, word-pop animations, top/bottom progress tracking
  {
    id: 'viral-podcast-pro',
    name: 'Viral Podcast Pro',
    hint: 'Fast word-pop captions in dark pill, top progress bar, high-energy podcast look',
    category: 'Podcast',
    style: { ...PLAIN, emojis: '🎙️🔥⚡', position: 0.68, fontScale: 1.2, emojiPosition: 0.52, emojiScale: 1.15 },
    overlay: {
      captionLook: 'box',
      captionColor: '#FFFFFF',
      accentColor: '#FACC15',
      wordHighlight: true,
      animation: 'word-pop',
      animationSpeed: 1.25,
      filter: 'vivid',
      filterAmount: 0.65,
      contrast: 0.15,
      vignette: 0.2,
      progressBar: true,
      progressPosition: 'top',
      progressColor: '#FACC15',
      progressThickness: 8,
    },
  },
  {
    id: 'studio-interview',
    name: 'Studio Interview',
    hint: 'Clean bold dialogue with sky-blue word tracking and bottom progress bar',
    category: 'Podcast',
    style: { ...PLAIN, emojis: '🎙️💬🎧', position: 0.72, fontScale: 1.15, emojiPosition: 0.56 },
    overlay: {
      captionLook: 'outline',
      captionColor: '#FFFFFF',
      accentColor: '#38BDF8',
      wordHighlight: true,
      animation: 'word-pop',
      animationSpeed: 1.15,
      filter: 'matte',
      filterAmount: 0.7,
      contrast: 0.08,
      vignette: 0.25,
      progressBar: true,
      progressPosition: 'bottom',
      progressColor: '#38BDF8',
      progressThickness: 6,
    },
  },
  {
    id: 'deep-talks-lofi',
    name: 'Deep Talks & Thoughts',
    hint: 'Calm moody conversation grade, soft purple box captions, slim top progress bar',
    category: 'Podcast',
    style: { ...PLAIN, emojis: '💭🎙️✨', position: 0.7, fontScale: 1.05 },
    overlay: {
      captionLook: 'box',
      captionColor: '#F1F5F9',
      accentColor: '#A78BFA',
      animation: 'fade',
      animationSpeed: 0.85,
      filter: 'moody',
      filterAmount: 0.75,
      tint: 'cool',
      tintAmount: 0.18,
      grain: 0.15,
      vignette: 0.4,
      letterbox: 0.06,
      progressBar: true,
      progressPosition: 'top',
      progressColor: '#A78BFA',
      progressThickness: 5,
    },
  },

  // Spiritual: Islamic Quran Tilawat, Naat Sharif, Sufi kalam, Noor sparkles, gold & emerald typography
  {
    id: 'quran-gold',
    name: 'Quran Tilawat Gold',
    hint: 'Royal Islamic gold calligraphy in Amiri font with synchronized Urdu translation and soft celestial glow',
    category: 'Spiritual',
    style: {
      ...PLAIN,
      fontFamily: 'Amiri',
      showTranslation: true,
      translationLanguage: 'Urdu',
      emojis: '📖✨🤲',
      emojiBlink: true,
      position: 0.62,
      fontScale: 1.3,
      emojiPosition: 0.46,
      emojiScale: 1.2,
    },
    overlay: {
      captionLook: 'classic',
      captionColor: '#FEF3C7',
      accentColor: '#F59E0B',
      wordHighlight: true,
      animation: 'fade',
      animationSpeed: 0.8,
      filter: 'golden',
      filterAmount: 0.65,
      glow: 0.6,
      particles: 'sparkles',
      particleAmount: 0.35,
      vignette: 0.4,
    },
  },
  {
    id: 'tilawat-noor',
    name: 'Tilawat Noor',
    hint: 'Celestial golden glow, floating sparkles, sacred typewriter words with gold tracking',
    category: 'Spiritual',
    style: {
      ...PLAIN,
      fontFamily: 'Amiri',
      showTranslation: true,
      translationLanguage: 'Urdu',
      emojis: '🤲✨🕊️',
      emojiBlink: true,
      position: 0.64,
      fontScale: 1.25,
      emojiPosition: 0.48,
      emojiScale: 1.2,
    },
    overlay: {
      captionLook: 'classic',
      captionColor: '#FFFBEB',
      accentColor: '#FBBF24',
      wordHighlight: true,
      animation: 'typewriter',
      animationSpeed: 0.9,
      filter: 'golden',
      filterAmount: 0.75,
      glow: 0.55,
      lightLeaks: 0.3,
      particles: 'sparkles',
      particleAmount: 0.4,
      vignette: 0.35,
    },
  },
  {
    id: 'emerald-madinah',
    name: 'Emerald Madinah',
    hint: 'Emerald green accents, soft spiritual glow, green progress bar, gentle word fade',
    category: 'Spiritual',
    style: { ...PLAIN, emojis: '🕌💚✨', emojiBlink: true, position: 0.66, fontScale: 1.15 },
    overlay: {
      captionLook: 'outline',
      captionColor: '#ECFDF5',
      accentColor: '#34D399',
      wordHighlight: true,
      animation: 'fade',
      animationSpeed: 0.8,
      glow: 0.4,
      particles: 'sparkles',
      particleAmount: 0.25,
      tint: 'warm',
      tintAmount: 0.12,
      vignette: 0.3,
      letterbox: 0.05,
      progressBar: true,
      progressPosition: 'bottom',
      progressColor: '#10B981',
      progressThickness: 5,
    },
  },
  {
    id: 'dua-e-sahar',
    name: 'Dua-e-Sahar',
    hint: 'Early dawn celestial light, soft bokeh, serene mint-white Urdu verses',
    category: 'Spiritual',
    style: { ...PLAIN, emojis: '🌙🤲🤍', emojiBlink: true, position: 0.68, fontScale: 1.1, emojiPosition: 0.52 },
    overlay: {
      captionLook: 'classic',
      captionColor: '#F0FDF4',
      accentColor: '#6EE7B7',
      animation: 'fade',
      animationSpeed: 0.7,
      filter: 'cold',
      filterAmount: 0.65,
      glow: 0.35,
      particles: 'bokeh',
      particleAmount: 0.35,
      vignette: 0.45,
    },
  },

  // Social: TikTok / Reels high-engagement styles, Cyberpunk neon, and aesthetic pastel vlog
  {
    id: 'tiktok-hype-beast',
    name: 'TikTok Hype Beast',
    hint: 'Maximum energy: giant red word-pop outline captions, bold top bar, saturated punch',
    category: 'Social',
    style: { ...PLAIN, emojis: '🔥⚡💯', position: 0.64, fontScale: 1.3, emojiPosition: 0.46, emojiScale: 1.3 },
    overlay: {
      captionLook: 'outline',
      captionColor: '#FFFFFF',
      accentColor: '#EF4444',
      wordHighlight: true,
      animation: 'word-pop',
      animationSpeed: 1.35,
      filter: 'vivid',
      filterAmount: 0.95,
      contrast: 0.2,
      vignette: 0.2,
      progressBar: true,
      progressPosition: 'top',
      progressColor: '#EF4444',
      progressThickness: 8,
    },
  },
  {
    id: 'cyberpunk-neon',
    name: 'Cyberpunk Synthwave',
    hint: 'Electric neon glow, cyan & magenta cyberpunk grade, neon progress bar',
    category: 'Social',
    style: { ...PLAIN, emojis: '⚡👾💜', position: 0.66, fontScale: 1.2, emojiPosition: 0.5 },
    overlay: {
      captionLook: 'neon',
      captionColor: '#FFFFFF',
      accentColor: '#06B6D4',
      wordHighlight: true,
      animation: 'slide-in',
      animationSpeed: 1.3,
      filter: 'cyberpunk',
      filterAmount: 0.85,
      glow: 0.55,
      vignette: 0.4,
      progressBar: true,
      progressPosition: 'bottom',
      progressColor: '#EC4899',
      progressThickness: 6,
    },
  },
  {
    id: 'aesthetic-pastel-vlog',
    name: 'Aesthetic Pastel Vlog',
    hint: 'Dreamy pastel grade, drifting hearts, gentle pop captions in blush box',
    category: 'Social',
    style: { ...PLAIN, emojis: '🌸🎀✨', emojiBlink: true, position: 0.72, fontScale: 1.05, emojiPosition: 0.56 },
    overlay: {
      captionLook: 'box',
      captionColor: '#FFF1F2',
      accentColor: '#F43F5E',
      animation: 'pop',
      animationSpeed: 1.0,
      filter: 'pastel',
      filterAmount: 0.85,
      fade: 0.1,
      particles: 'hearts',
      particleAmount: 0.3,
      vignette: 0.15,
      lightLeaks: 0.3,
    },
  },

  // Retro: 90s Camcorder with blinking PLAY ▶ and REC HUD, late night CRT television
  {
    id: 'vhs-camcorder-1998',
    name: 'VHS Camcorder 1998',
    hint: 'Authentic 90s camcorder: blinking PLAY ▶, REC frame HUD, CRT scanlines, and rounded bezel',
    category: 'Retro',
    style: {
      ...PLAIN,
      emojis: '📼📺✨',
      emojiBlink: true,
      position: 0.6,
      fontScale: 1.05,
      playLabel: true,
      roundedFrame: true,
      retro: true,
      grading: {
        ...DEFAULT_RETRO_GRADING,
        scanlines: 0.35,
        chromaticAberration: 0.28,
        tapeTracking: 0.2,
        tapeNoise: 0.22,
      },
    },
    overlay: {
      captionLook: 'classic',
      captionColor: '#FFFFFF',
      accentColor: '#FDE047',
      animation: 'typewriter',
      animationSpeed: 1.0,
      filter: 'vintage',
      filterAmount: 0.65,
      frameOverlay: 'rec',
      grain: 0.3,
      vignette: 0.35,
    },
  },
  {
    id: 'analog-crt-night',
    name: 'Analog CRT Night',
    hint: 'Late night CRT television aesthetic with heavy scanlines, rounded frame, and chromatic glow',
    category: 'Retro',
    style: {
      ...PLAIN,
      emojis: '🌙📺⚡',
      emojiBlink: true,
      position: 0.64,
      fontScale: 1.05,
      playLabel: true,
      roundedFrame: true,
      retro: true,
      grading: {
        ...DEFAULT_RETRO_GRADING,
        scanlines: 0.45,
        chromaticAberration: 0.38,
        chromaBleed: 0.32,
      },
    },
    overlay: {
      captionLook: 'outline',
      captionColor: '#E0F2FE',
      accentColor: '#38BDF8',
      animation: 'slide-up',
      animationSpeed: 0.9,
      filter: 'moody',
      filterAmount: 0.75,
      grain: 0.35,
      vignette: 0.5,
    },
  },

  // Poetry additions: Heavy rain dusk atmosphere and candlelit mehfil
  {
    id: 'barish-aur-shayari',
    name: 'Barish Aur Shayari',
    hint: 'Heavy rainfall overlay, moody blue dusk grade, anamorphic cinema bars, slow fade words',
    category: 'Poetry',
    style: { ...PLAIN, emojis: '🌧️🥀☕', emojiBlink: true, position: 0.65, fontScale: 1.1, emojiPosition: 0.5 },
    overlay: {
      captionLook: 'classic',
      captionColor: '#F8FAFC',
      accentColor: '#60A5FA',
      wordHighlight: true,
      animation: 'fade',
      animationSpeed: 0.6,
      filter: 'moody',
      filterAmount: 0.85,
      particles: 'rain',
      particleAmount: 0.55,
      vignette: 0.48,
      grain: 0.15,
      tint: 'cool',
      tintAmount: 0.22,
      letterbox: 0.08,
    },
  },
  {
    id: 'mehfil-e-ghazal',
    name: 'Mehfil-e-Ghazal',
    hint: 'Candlelit mehfil atmosphere with dust motes, typewriter Nastaliq, and amber illumination',
    category: 'Poetry',
    style: { ...PLAIN, emojis: '🕯️🥀📜', emojiBlink: true, position: 0.66, fontScale: 1.15, emojiPosition: 0.52 },
    overlay: {
      captionLook: 'classic',
      captionColor: '#FEF3C7',
      accentColor: '#D97706',
      wordHighlight: true,
      animation: 'typewriter',
      animationSpeed: 0.85,
      filter: 'golden',
      filterAmount: 0.75,
      glow: 0.35,
      particles: 'dust',
      particleAmount: 0.3,
      lightLeaks: 0.28,
      vignette: 0.38,
    },
  },

  // Clean additions: Documentary lower third and luxury gold line editorial
  {
    id: 'minimal-documentary',
    name: 'Minimal Documentary',
    hint: 'Clean documentary lower-third box with slim progress bar and high legibility',
    category: 'Clean',
    style: { ...PLAIN, emojis: '🎙️📌', emojiBlink: false, position: 0.76, fontScale: 0.95 },
    overlay: {
      captionLook: 'box',
      captionColor: '#F8FAFC',
      accentColor: '#38BDF8',
      animation: 'slide-up',
      animationSpeed: 0.9,
      filter: 'matte',
      filterAmount: 0.6,
      contrast: 0.06,
      vignette: 0.15,
      progressBar: true,
      progressPosition: 'bottom',
      progressColor: '#94A3B8',
      progressThickness: 4,
    },
  },
  {
    id: 'luxury-editorial',
    name: 'Luxury Editorial',
    hint: 'Deep cinematic blacks, gold word highlight, slim luxury progress gold line',
    category: 'Clean',
    style: { ...PLAIN, emojis: '👑💎✨', emojiBlink: false, position: 0.75, fontScale: 1.0 },
    overlay: {
      captionLook: 'classic',
      captionColor: '#FFFBEB',
      accentColor: '#F59E0B',
      wordHighlight: true,
      animation: 'fade',
      animationSpeed: 0.75,
      filter: 'drama',
      filterAmount: 0.8,
      contrast: 0.18,
      letterbox: 0.09,
      vignette: 0.42,
      progressBar: true,
      progressPosition: 'bottom',
      progressColor: '#F59E0B',
      progressThickness: 3,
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
export const STYLE_CATEGORIES: StyleCategory[] = [
  'Poetry',
  'Drama',
  'Social',
  'Cinematic',
  'Podcast',
  'Spiritual',
  'Retro',
  'Clean',
];

/**
 * Controls which parts of a template (built-in pack or custom preset) are applied.
 * Leaving all true gives the full one-click look; unchecking a group preserves the user's current tweaks.
 */
export interface TemplateApplyScope {
  captionLook: boolean;
  animation: boolean;
  effects: boolean;
  emojis: boolean;
  layout: boolean;
}

export const FULL_APPLY_SCOPE: TemplateApplyScope = {
  captionLook: true,
  animation: true,
  effects: true,
  emojis: true,
  layout: true,
};

const CAPTION_LOOK_KEYS = [
  'captionLook',
  'captionColor',
  'accentColor',
  'wordHighlight',
  'bannerColor',
  'bannerOpacity',
  'bannerPadding',
  'bannerMinWidth',
  'bannerPadY',
  'bannerQuoteGap',
  'boxRadius',
] as const;

const ANIMATION_KEYS = ['animation', 'animationSpeed'] as const;

const EFFECT_KEYS = [
  'filter',
  'filterAmount',
  'brightness',
  'contrast',
  'saturation',
  'warmth',
  'fade',
  'grain',
  'lightLeaks',
  'glow',
  'vignette',
  'tint',
  'tintAmount',
  'letterbox',
  'particles',
  'particleAmount',
  'frameOverlay',
  'progressPosition',
  'progressColor',
  'progressThickness',
] as const;

function mergeScopedOverlay(
  currentRaw: Partial<OverlayConfig> | undefined,
  nextRaw: Partial<OverlayConfig> | undefined,
  personal: Partial<OverlayConfig>,
  scope: TemplateApplyScope
): Partial<OverlayConfig> {
  if (scope.captionLook && scope.animation && scope.effects) {
    return { ...(nextRaw || {}), ...personal };
  }
  const cur = currentRaw || {};
  const nxt = nextRaw || {};
  const out: Partial<OverlayConfig> = {};

  const copyKeys = <K extends keyof OverlayConfig>(src: Partial<OverlayConfig>, keys: readonly K[]) => {
    for (const k of keys) {
      if (src[k] !== undefined) (out as Record<string, unknown>)[k] = src[k];
    }
  };

  copyKeys(scope.captionLook ? nxt : cur, CAPTION_LOOK_KEYS);
  copyKeys(scope.animation ? nxt : cur, ANIMATION_KEYS);
  copyKeys(scope.effects ? nxt : cur, EFFECT_KEYS);

  return { ...out, ...personal };
}

/** Caption spot to keep: the person's own when they placed captions by hand, else the style's. */
function placement(project: CaptionsProject, from: Partial<StyleConfig>, applyLayout = true): Partial<StyleConfig> {
  const s = project.style;
  if (!applyLayout) {
    return {
      position: s.position,
      positionX: s.positionX ?? 0.5,
      positionLocked: s.positionLocked,
    };
  }
  if (s.positionLocked) return { position: s.position, positionX: s.positionX ?? 0.5, positionLocked: true };
  return { position: from.position ?? s.position, positionX: from.positionX ?? 0.5, positionLocked: false };
}

export function applyCustomPreset(
  project: CaptionsProject,
  preset: StyleConfig,
  scope: TemplateApplyScope = FULL_APPLY_SCOPE
): CaptionsProject {
  const s = project.style;
  return {
    ...project,
    style: {
      ...s,
      ...(scope.layout ? { fontFamily: preset.fontFamily, fontScale: preset.fontScale, customFontName: preset.customFontName, customFontUrl: preset.customFontUrl } : {}),
      ...(scope.emojis
        ? {
            emojis: preset.emojis,
            emojiBlink: preset.emojiBlink ?? s.emojiBlink ?? true,
            emojiPosition: preset.emojiPosition,
            emojiPositionX: preset.emojiPositionX,
            emojiScale: preset.emojiScale,
            bannerEmojis: preset.bannerEmojis,
            captionBadge: preset.captionBadge,
          }
        : {}),
      ...(scope.effects
        ? {
            retro: preset.retro,
            roundedFrame: preset.roundedFrame,
            playLabel: s.playLabel || !!preset.playLabel,
            grading: preset.grading ?? NO_GRADING,
          }
        : {}),
      ...placement(project, preset, scope.layout),
      showTranslation: s.captionTracks ? s.showTranslation : (preset.showTranslation ?? s.showTranslation),
      translationLanguage: s.captionTracks ? s.translationLanguage : (preset.translationLanguage ?? s.translationLanguage),
      ...(s.captionTracks ? { captionTracks: s.captionTracks } : {}),
      ...(s.sourceTrack ? { sourceTrack: s.sourceTrack } : {}),
      ...(s.thirdLineScale !== undefined ? { thirdLineScale: s.thirdLineScale } : {}),
      ...(s.thirdLineFont ? { thirdLineFont: s.thirdLineFont } : {}),
      ...(s.thirdLineColor ? { thirdLineColor: s.thirdLineColor } : {}),
      ...(s.thirdLineOutsideBanner !== undefined ? { thirdLineOutsideBanner: s.thirdLineOutsideBanner } : {}),
      ...(s.trackScales ? { trackScales: s.trackScales } : {}),
      preset: preset.preset || s.preset,
      credit: s.credit,
      creditX: s.creditX,
      creditY: s.creditY,
      creditUnderBanner: s.creditUnderBanner,
      creditScale: s.creditScale,
      creditColor: s.creditColor,
      creditFont: s.creditFont,
      creditGap: s.creditGap,
      overlay: mergeScopedOverlay(s.overlay, preset.overlay, personalOverlay(project), scope),
    },
  };
}

/**
 * Applies a pack to a project. Effects from the previous style are cleared (overlay and grading are
 * replaced, not merged) so styles never stack up. Font, credit line and captions are left alone.
 */
/**
 * The parts of the effects that belong to the person, not to a style: the opening title (its text and
 * length) and whether the progress bar is shown. Switching styles keeps them.
 */
function personalOverlay(project: CaptionsProject): Partial<OverlayConfig> {
  const ov = resolveOverlay(project.style);
  return {
    progressBar: ov.progressBar,
    titleCard: ov.titleCard,
    titleText: ov.titleText,
    titleSubtext: ov.titleSubtext,
    titleSeconds: ov.titleSeconds,
    ...(ov.titleLength ? { titleLength: ov.titleLength } : {}),
    ...(ov.titleColor ? { titleColor: ov.titleColor } : {}),
    ...(ov.titleAccentColor ? { titleAccentColor: ov.titleAccentColor } : {}),
    ...(ov.titlePositionY !== undefined ? { titlePositionY: ov.titlePositionY } : {}),
    ...(ov.titlePositionX !== undefined ? { titlePositionX: ov.titlePositionX } : {}),
    ...(ov.titleBar !== undefined ? { titleBar: ov.titleBar } : {}),
    ...(ov.titleBarColor ? { titleBarColor: ov.titleBarColor } : {}),
    ...(ov.titleBarOpacity !== undefined ? { titleBarOpacity: ov.titleBarOpacity } : {}),
    ...(ov.titleBarRadius !== undefined ? { titleBarRadius: ov.titleBarRadius } : {}),
    ...(ov.titleBarPadding !== undefined ? { titleBarPadding: ov.titleBarPadding } : {}),
  };
}

export function applyStylePack(
  project: CaptionsProject,
  pack: StylePack,
  scope: TemplateApplyScope = FULL_APPLY_SCOPE
): CaptionsProject {
  const s = project.style;
  return {
    ...project,
    style: {
      ...s,
      ...(scope.layout
        ? {
            ...(pack.style.fontFamily ? { fontFamily: pack.style.fontFamily } : {}),
            fontScale: pack.style.fontScale ?? 1,
          }
        : {}),
      ...(scope.emojis
        ? {
            emojis: pack.style.emojis ?? s.emojis,
            emojiBlink: pack.style.emojiBlink ?? s.emojiBlink ?? true,
            emojiPosition: pack.style.emojiPosition,
            emojiPositionX: pack.style.emojiPositionX,
            emojiScale: pack.style.emojiScale,
            bannerEmojis: pack.style.bannerEmojis,
            captionBadge: pack.style.captionBadge,
          }
        : {}),
      ...(scope.effects
        ? {
            retro: pack.style.retro ?? false,
            roundedFrame: pack.style.roundedFrame ?? false,
            playLabel: s.playLabel || !!pack.style.playLabel,
            grading: pack.style.grading ?? NO_GRADING,
          }
        : {}),
      ...(s.captionTracks
        ? {
            captionTracks: s.captionTracks,
            showTranslation: s.showTranslation,
            translationLanguage: s.translationLanguage,
          }
        : {
            ...(pack.style.showTranslation !== undefined ? { showTranslation: pack.style.showTranslation } : {}),
            ...(pack.style.translationLanguage !== undefined ? { translationLanguage: pack.style.translationLanguage } : {}),
          }),
      ...(s.sourceTrack ? { sourceTrack: s.sourceTrack } : {}),
      ...(s.thirdLineScale !== undefined ? { thirdLineScale: s.thirdLineScale } : {}),
      ...(s.thirdLineFont ? { thirdLineFont: s.thirdLineFont } : {}),
      ...(s.thirdLineColor ? { thirdLineColor: s.thirdLineColor } : {}),
      ...(s.thirdLineOutsideBanner !== undefined ? { thirdLineOutsideBanner: s.thirdLineOutsideBanner } : {}),
      ...(s.trackScales ? { trackScales: s.trackScales } : {}),
      ...placement(project, pack.style, scope.layout),
      // The credit line is the person's own; a style never changes it or where it sits
      credit: s.credit,
      creditX: s.creditX,
      creditY: s.creditY,
      creditUnderBanner: s.creditUnderBanner,
      creditScale: s.creditScale,
      creditColor: s.creditColor,
      creditFont: s.creditFont,
      creditGap: s.creditGap,
      preset: pack.id,
      overlay: mergeScopedOverlay(s.overlay, pack.overlay, personalOverlay(project), scope),
    },
  };
}

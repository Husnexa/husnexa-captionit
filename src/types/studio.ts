export type AspectRatioPreset = 'original' | '9:16' | '1:1' | '4:5' | '16:9';

export type VideoFitMode = 'contain' | 'cover' | 'stretch';

export type AsrProviderId = 'gemini-free' | 'local-whisper';

export interface Word {
  text: string;
  start: number;
  end: number;
  confidence?: number;
}

export interface Caption {
  id: string;
  start: number;
  end: number;
  text: string;
  fadeOut: boolean;
  words?: Word[];
  /** The line translated into another language (bilingual captions); drawn smaller under the main line. */
  translation?: string;
  /** Optional Quran metadata: e.g. "سورة الإخلاص: 1" or Surah/Ayah reference */
  verseRef?: string;
  /** This caption's own spot (0..1 of the frame, its centre), set by dragging it on the stage.
   *  Left out = the shared caption spot (style.positionX / style.position). */
  posX?: number;
  posY?: number;
}

export interface EmojiSegment {
  id: string;
  start: number;
  end: number;
  emojis: string;
  reason?: string;
  /** Optional per-segment override for vertical placement (0.05 to 0.95) */
  y?: number;
  /** Optional per-segment override for horizontal placement (0.05 to 0.95) */
  x?: number;
}

export interface RetroGrading {
  scanlines: number;
  scanlineCount: number;
  scanlineSoftness: number;
  tapeDamage: number;
  tapeTracking: number;
  tapeNoise: number;
  tapeSpeed: number;
  chromaBleed: number;
  chromaticAberration: number;
  filmArtifacts: number;
  vignette: number;
}

import type { TitleLength } from '../utils/titleCard';
import type { CaptionAnimation } from '../utils/captionAnimation';
import type { FilterId, FrameOverlay, ParticleKind } from '../utils/overlayFx';
export type { CaptionAnimation, FilterId, FrameOverlay, ParticleKind };
export type CaptionLook = 'classic' | 'box' | 'outline' | 'neon' | 'brush' | 'paper' | 'noir-brush';
export type OverlayTint = 'none' | 'warm' | 'cool' | 'sepia' | 'mono' | 'rose';

/** Extra layers drawn on top of the video: effects, a progress bar, a title card and caption looks. */
export interface OverlayConfig {
  captionLook: CaptionLook;
  captionColor: string;
  accentColor: string;
  /** Highlight the word being spoken in the accent color */
  wordHighlight: boolean;
  /** How each caption comes in (or, for 'word-pop', how the spoken word pops). 'none' = as before. */
  animation: CaptionAnimation;
  /** 0.5 (slow) to 2 (fast) */
  animationSpeed: number;
  grain: number; // 0 to 1
  lightLeaks: number; // 0 to 1
  glow: number; // 0 to 1
  vignette: number; // 0 to 1
  tint: OverlayTint;
  tintAmount: number; // 0 to 1
  letterbox: number; // 0 to 0.2 (share of the height covered by each bar)
  progressBar: boolean;
  progressPosition: 'top' | 'bottom';
  progressColor: string;
  progressThickness: number; // 2 to 14 (on a 1080px reference)
  titleCard: boolean;
  titleText: string;
  titleSubtext: string;
  titleSeconds: number; // 1 to 60, used when titleLength is 'seconds'
  /** How long the opening title stays: titleSeconds, half the video, or the whole video.
   *  Left out = 'seconds'. A long title moves to the top after its intro (utils/titleCard.ts). */
  titleLength?: TitleLength;
  /** The opening title's own colours: its text, and its underline + subtitle.
   *  Left out = the caption colour / highlight colour (as before). */
  titleColor?: string;
  titleAccentColor?: string;
  /** Colour filter (see FILTERS in utils/overlayFx.ts) and how strong it is, 0 to 1. */
  filter: FilterId;
  filterAmount: number;
  /** Picture adjustments, -1 to 1 (0 = unchanged); fade 0 to 1 lifts the blacks. */
  brightness: number;
  contrast: number;
  saturation: number;
  warmth: number;
  fade: number;
  /** Moving overlay (snow, rain, hearts, sparkles, bokeh, film dust) and how much of it, 0 to 1. */
  particles: ParticleKind;
  particleAmount: number;
  /** A frame drawn around the picture: camcorder REC marks or a film strip. */
  frameOverlay: FrameOverlay;
}

export const DEFAULT_OVERLAY: OverlayConfig = {
  captionLook: 'classic',
  captionColor: '#FFFFFF',
  accentColor: '#FACC15',
  wordHighlight: false,
  animation: 'none',
  animationSpeed: 1,
  grain: 0,
  lightLeaks: 0,
  glow: 0,
  vignette: 0,
  tint: 'none',
  tintAmount: 0.35,
  letterbox: 0,
  progressBar: true,
  progressPosition: 'bottom',
  progressColor: '#FACC15',
  progressThickness: 6,
  titleCard: false,
  titleText: '',
  titleSubtext: '',
  titleSeconds: 2.5,
  filter: 'none',
  filterAmount: 1,
  brightness: 0,
  contrast: 0,
  saturation: 0,
  warmth: 0,
  fade: 0,
  particles: 'none',
  particleAmount: 0.5,
  frameOverlay: 'none',
};

export function resolveOverlay(style: { overlay?: Partial<OverlayConfig> }): OverlayConfig {
  return { ...DEFAULT_OVERLAY, ...(style.overlay || {}) };
}

export interface StyleConfig {
  overlay?: Partial<OverlayConfig>;
  preset: string;
  retro: boolean;
  emojiBlink: boolean;
  emojis: string;
  credit: string;
  /** Where the credit line sits, as fractions of the frame (its centre). It does not follow the
   *  captions; left out = centred near the bottom (CREDIT_DEFAULT_X / CREDIT_DEFAULT_Y). */
  creditX?: number;
  creditY?: number;
  /** Brush/paper caption looks: the credit sits right under the banner and moves with it (default
   *  true). Dragging the credit or picking a watermark spot sets it false. */
  creditUnderBanner?: boolean;
  /** Brush/paper caption looks: draw `emojis` in quotes above the banner (default true). */
  bannerEmojis?: boolean;
  playLabel: boolean;
  roundedFrame: boolean;
  position: number; // caption height: 0.05 to 0.95 of the frame (styles use 0.15 to 0.80), default 0.58
  /** Caption centre across the frame: 0.05 (left) to 0.95 (right), default 0.5. */
  positionX?: number;
  /** True once the person placed the captions by hand; picking a style then keeps their spot. */
  positionLocked?: boolean;
  /** Draw each caption's translation under it. Left out = shown whenever a caption has one. */
  showTranslation?: boolean;
  /** Language the translations were made in (for the editor label). */
  translationLanguage?: string;
  fontScale?: number; // 0.7 to 1.6, default 1.0
  fontFamily: string;
  customFontUrl?: string;
  customFontName?: string;
  /** Independent vertical placement for silent-gap emojis (0.05 to 0.95 of frame). Left out = follows captions. */
  emojiPosition?: number;
  /** Independent horizontal center for silent-gap emojis (0.05 to 0.95 of frame). Left out = follows captions. */
  emojiPositionX?: number;
  /** Independent scale/size multiplier for silent-gap emojis (0.6 to 2.5, default 1.0). */
  emojiScale?: number;
  grading: RetroGrading;
}

export interface VideoMetadata {
  file: string;
  width: number;
  height: number;
  nativeWidth?: number;
  nativeHeight?: number;
  fps: number;
  duration: number;
  aspect: AspectRatioPreset;
  fitMode?: VideoFitMode;
  blurPadding?: boolean;
  zoom?: number;
  panX?: number;
  panY?: number;
  /** Part of the original picture to use, as fractions (0-1) of its width and height. */
  crop?: FrameRect;
  /** Blur over the whole picture: 0 = off, up to 1 = strongest. */
  blurAll?: number;
  /** Blurred or pixelated areas, placed on the original picture so they stay put when reframing. */
  blurRegions?: BlurRegion[];
  /** Auto-reframe: where to aim the frame over time, per media file. Left out = static framing. */
  reframe?: ReframeSettings;
  videoUrl?: string;
  /** Corner radius for the video frame in pixels (0 = sharp edges, e.g. 24 = modern rounded corners). */
  cornerRadius?: number;
}

/**
 * One moment of an auto-reframe track: the point to keep in the middle of the frame, as fractions of the
 * original picture, at `t` seconds *in the media file* (so splits, trims and moves keep it in place).
 */
export interface ReframeKey {
  t: number;
  cx: number;
  cy: number;
  /** Multiplies the manual zoom (reserved; auto-reframe does not write it yet). */
  zoom?: number;
  /** A scene change happens at `t`: jump here instead of moving from the previous key. */
  cut?: boolean;
}

export interface ReframeSettings {
  /** Default true; false keeps the tracks but frames by hand. */
  enabled?: boolean;
  /** Keyed by media id ("main" = the uploaded clip). */
  tracks: Record<string, ReframeKey[]>;
}

/** A rectangle as fractions (0-1) of something's width and height. */
export interface FrameRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BlurRegion extends FrameRect {
  id: string;
  shape: 'rect' | 'ellipse';
  mode: 'blur' | 'pixelate';
  strength: number; // 0.1 to 1
  /** Seconds; leave out for the whole clip. */
  start?: number;
  end?: number;
  /** "Follow face": where the area's centre is over time (timeline seconds, picture fractions). */
  track?: { t: number; cx: number; cy: number }[];
}

export interface CaptionsProject {
  video: VideoMetadata;
  style: StyleConfig;
  captions: Caption[];
  emojiSegments: EmojiSegment[];
  words: Word[];
  /** Timeline layer switches; left out = everything shown, unlocked and at full volume. */
  layers?: LayerSettings;
  /** Files added to this project (own uploads and stock footage). The uploaded clip itself is "main". */
  media?: MediaItem[];
  /** Pieces of footage/pictures on the Video layer. Left out = the uploaded clip, whole, from 0 s. */
  clips?: VideoClip[];
  /** Voice-over and music pieces. Left out = none (or the uploaded file, when it is sound only). */
  audioClips?: AudioClip[];
  /** Save Video: reduce background noise and even out the loudness of the sound (default off). */
  cleanVoice?: boolean;
}

/** Per-layer switches set from the timeline. Hidden layers are left out of the preview and Save Video. */
export interface LayerSettings {
  captions?: { hidden?: boolean; locked?: boolean };
  emojis?: { hidden?: boolean; locked?: boolean };
  /** The footage's own sound. */
  audio?: { muted?: boolean; volume?: number /* 0 to 1, default 1 */ };
  video?: { locked?: boolean };
  voice?: { muted?: boolean; volume?: number; locked?: boolean };
  music?: {
    muted?: boolean;
    volume?: number;
    locked?: boolean;
    /** Turn the music down while someone speaks (default on). */
    duck?: boolean;
    /** Music level while speaking, 0 to 1 (default 0.25). */
    duckLevel?: number;
  };
}

export type MediaKind = 'video' | 'image' | 'audio';

export interface MediaItem {
  id: string;
  kind: MediaKind;
  /** File name inside the uploads folder. */
  file: string;
  url: string;
  name: string;
  /** Seconds (pictures: 0). */
  duration: number;
  width?: number;
  height?: number;
  hasAudio?: boolean;
  source?: 'upload' | 'pexels';
  /** Who made it and where it came from (stock footage). */
  credit?: string;
  pageUrl?: string;
}

/** A piece of a media file placed on the timeline: plays [inPoint, outPoint] of the file from `start`. */
export interface MediaClip {
  id: string;
  mediaId: string;
  start: number;
  inPoint: number;
  outPoint: number;
  /** 0 to 1 (default 1). */
  volume?: number;
}

export type TransitionType =
  | 'crossfade'
  | 'dip-black'
  | 'dip-white'
  | 'slide-left'
  | 'slide-right'
  | 'slide-up'
  | 'wipe'
  | 'zoom'
  | 'blur';

/** How a clip comes in from the clip that ends right where it starts (centred on the cut). */
export interface ClipTransition {
  type: TransitionType;
  /** Seconds, split evenly before and after the cut. */
  duration: number;
}

export interface VideoClip extends MediaClip {
  transition?: ClipTransition;
}

export interface AudioClip extends MediaClip {
  role: 'voice' | 'music';
  /** Seconds of fade at the start / end. */
  fadeIn?: number;
  fadeOut?: number;
}

export function audioVolume(layers: LayerSettings | undefined): number {
  if (layers?.audio?.muted) return 0;
  const v = layers?.audio?.volume;
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;
}

export interface EmojiSuggestion {
  segmentId?: string;
  start?: number;
  end?: number;
  emojis: string;
  sentimentUrdu: string;
  explanation: string;
}

export interface RenderStatusEvent {
  jobId: string;
  stage: 'idle' | 'extracting_audio' | 'transcribing' | 'segmenting' | 'completed' | 'error';
  progress: number;
  message: string;
}

export interface JobRecord {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  status: RenderStatusEvent['stage'];
  progress: number;
  statusMessage: string;
  asrProvider: AsrProviderId;
  /** Model(s) that wrote the current captions, e.g. "gemini-3.5-flash" or "whisper-small". */
  asrModel?: string;
  /** Language chosen when the current captions were transcribed. */
  asrLanguage?: string;
  windowsShortPath: string;
  sampleType?: 'reference-punjabi' | 'clean-ghazal' | 'noisy-street';
  project: CaptionsProject;
  outputs?: {
    srt?: string;
  };
}

export const DEFAULT_RETRO_GRADING: RetroGrading = {
  scanlines: 0.4,
  scanlineCount: 0.17,
  scanlineSoftness: 1.0,
  tapeDamage: 0.35,
  tapeTracking: 0.4,
  tapeNoise: 0.25,
  tapeSpeed: 0.5,
  chromaBleed: 0.5,
  chromaticAberration: 0.15,
  filmArtifacts: 0.3,
  vignette: 0.25,
};

export const ASPECT_DIMENSIONS: Record<AspectRatioPreset, { width: number; height: number; label: string }> = {
  'original': { width: 1280, height: 720, label: 'Original Video Size' },
  '9:16': { width: 1080, height: 1920, label: '9:16 Vertical (1080×1920)' },
  '1:1': { width: 1080, height: 1080, label: '1:1 Square (1080×1080)' },
  '4:5': { width: 1080, height: 1350, label: '4:5 Portrait (1080×1350)' },
  '16:9': { width: 1920, height: 1080, label: '16:9 Landscape (1920×1080)' },
};

export const PRESET_STYLES: Record<string, { name: string; description: string; style: Partial<StyleConfig> }> = {
  'retro-nastaliq': {
    name: 'Retro VHS Nastaliq (Reference)',
    description: 'Verified 30fps reference look: White Noto Nastaliq at 58%, 5Hz 😭💔🥀 blink, PLAY ▶ chrome, VHS scanlines & chroma bleed.',
    style: {
      preset: 'retro-nastaliq',
      retro: true,
      emojiBlink: true,
      emojis: '😭💔🥀',
      playLabel: true,
      roundedFrame: true,
      position: 0.58,
      grading: { ...DEFAULT_RETRO_GRADING },
    },
  },
  'clean-minimal-urdu': {
    name: 'Clean Modern Nastaliq',
    description: 'Crisp Nastaliq Urdu typography with soft drop shadow, no VHS distortion, subtle 5Hz emoji pauses.',
    style: {
      preset: 'clean-minimal-urdu',
      retro: false,
      emojiBlink: true,
      emojis: '🥺🌙✨',
      playLabel: false,
      roundedFrame: false,
      position: 0.62,
      grading: {
        ...DEFAULT_RETRO_GRADING,
        scanlines: 0,
        tapeDamage: 0,
        tapeTracking: 0,
        tapeNoise: 0,
        chromaBleed: 0,
        chromaticAberration: 0,
        filmArtifacts: 0,
        vignette: 0.15,
      },
    },
  },
  'heavy-crt-archive': {
    name: '90s PTV Tape Archive',
    description: 'Heavy analog tracking noise, warm vignette, and strong RGB chromatic separation for nostalgic ghazal clips.',
    style: {
      preset: 'heavy-crt-archive',
      retro: true,
      emojiBlink: true,
      emojis: '🥀🕯️💔',
      playLabel: true,
      roundedFrame: true,
      position: 0.58,
      grading: {
        scanlines: 0.65,
        scanlineCount: 0.22,
        scanlineSoftness: 0.85,
        tapeDamage: 0.55,
        tapeTracking: 0.6,
        tapeNoise: 0.45,
        tapeSpeed: 0.5,
        chromaBleed: 0.7,
        chromaticAberration: 0.28,
        filmArtifacts: 0.45,
        vignette: 0.4,
      },
    },
  },
};


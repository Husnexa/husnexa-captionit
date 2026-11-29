/**
 * Caption animation maths. Pure: everything depends only on the time passed in, so the live preview,
 * Save Video (frame by frame) and the style previews all draw exactly the same pose.
 */
import type { Caption } from '../types/studio';

export type CaptionAnimation = 'none' | 'fade' | 'pop' | 'bounce' | 'slide-up' | 'slide-in' | 'word-pop' | 'typewriter';

export const CAPTION_ANIMATIONS: CaptionAnimation[] = [
  'none',
  'fade',
  'pop',
  'bounce',
  'slide-up',
  'slide-in',
  'word-pop',
  'typewriter',
];

/** Seconds an entry animation takes at speed 1. */
export const ENTRY_SECONDS = 0.3;
/** Seconds a word takes to pop at speed 1. */
export const WORD_POP_SECONDS = 0.22;

export const MIN_ANIMATION_SPEED = 0.5;
export const MAX_ANIMATION_SPEED = 2;

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Fade only during the hold after speech. Untimed captions keep their usual fade. */
export function captionExitOpacity(caption: Pick<Caption, 'start' | 'end' | 'fadeOut' | 'words'>, t: number): number {
  if (!caption.fadeOut || caption.end - caption.start <= 0.35 || t <= caption.end - 0.3) return 1;
  const fadeStart = caption.words?.reduce((start, word) => Math.max(start, word.end), caption.end - 0.3)
    ?? caption.end - 0.3;
  if (t <= fadeStart || fadeStart >= caption.end) return 1;
  return clamp01((caption.end - t) / (caption.end - fadeStart));
}

export function clampSpeed(speed: number | undefined): number {
  if (typeof speed !== 'number' || !Number.isFinite(speed)) return 1;
  return Math.min(MAX_ANIMATION_SPEED, Math.max(MIN_ANIMATION_SPEED, speed));
}

export function easeOutCubic(p: number): number {
  const x = clamp01(p);
  return 1 - Math.pow(1 - x, 3);
}

/** Overshoots 1 a little, then settles. */
export function easeOutBack(p: number): number {
  const x = clamp01(p);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

export function easeOutBounce(p: number): number {
  const x = clamp01(p);
  const n1 = 7.5625;
  const d1 = 2.75;
  if (x < 1 / d1) return n1 * x * x;
  if (x < 2 / d1) return n1 * (x - 1.5 / d1) * (x - 1.5 / d1) + 0.75;
  if (x < 2.5 / d1) return n1 * (x - 2.25 / d1) * (x - 2.25 / d1) + 0.9375;
  return n1 * (x - 2.625 / d1) * (x - 2.625 / d1) + 0.984375;
}

/** 0 at `start`, 1 after `seconds / speed` (0 before start). */
export function animationProgress(t: number, start: number, seconds: number, speed = 1): number {
  const dur = seconds / clampSpeed(speed);
  if (!(dur > 0)) return 1;
  return clamp01((t - start) / dur);
}

export interface CaptionPose {
  /** Multiplies the caption's opacity */
  alpha: number;
  /** Scale around the caption's centre */
  scale: number;
  /** Offsets in font sizes (1 = one caption font size); positive x is to the right, positive y down */
  dx: number;
  dy: number;
}

export const REST_POSE: CaptionPose = { alpha: 1, scale: 1, dx: 0, dy: 0 };

/** Pose of the whole caption `p` (0 to 1) of the way through its entry. */
export function entryPose(animation: CaptionAnimation | undefined, p: number): CaptionPose {
  const x = clamp01(p);
  switch (animation) {
    case 'fade':
      return { alpha: easeOutCubic(x), scale: 1, dx: 0, dy: 0 };
    case 'pop': {
      const e = easeOutBack(x);
      return { alpha: clamp01(x * 4), scale: 0.4 + 0.6 * e, dx: 0, dy: 0 };
    }
    case 'bounce':
      // Drops in from above and bounces to rest
      return { alpha: clamp01(x * 5), scale: 1, dx: 0, dy: -(1 - easeOutBounce(x)) * 1.4 };
    case 'slide-up':
      return { alpha: easeOutCubic(x), scale: 1, dx: 0, dy: (1 - easeOutCubic(x)) * 0.9 };
    case 'slide-in':
      // Urdu is read right to left, so text arrives from the right
      return { alpha: easeOutCubic(x), scale: 1, dx: (1 - easeOutCubic(x)) * 2.2, dy: 0 };
    default:
      return REST_POSE;
  }
}

/** Caption pose at time `t` for a caption that starts at `captionStart`. */
export function captionPoseAt(animation: CaptionAnimation | undefined, t: number, captionStart: number, speed = 1): CaptionPose {
  if (!animation || animation === 'none' || animation === 'word-pop' || animation === 'typewriter') return REST_POSE;
  return entryPose(animation, animationProgress(t, captionStart, ENTRY_SECONDS, speed));
}

/** Scale of the word that starts at `wordStart`: grows by up to ~28% and settles back. */
export function wordPopScale(t: number, wordStart: number, speed = 1): number {
  const p = animationProgress(t, wordStart, WORD_POP_SECONDS, speed);
  if (p <= 0 || p >= 1) return 1;
  return 1 + 0.28 * Math.sin(Math.PI * easeOutCubic(p));
}

/** Seconds one letter takes to type at speed 1. */
export const TYPE_CHAR_SECONDS = 0.06;
/** Zero-width joiner: keeps the last typed letter in its joined shape while the rest of the word is still to come. */
const ZWJ = '‍';

/** Splits a word into letters, keeping vowel marks (zabar, zer, pesh, shad...) with the letter they sit on. */
export function letterClusters(word: string): string[] {
  return word.match(/\P{M}\p{M}*/gu) ?? [];
}

/**
 * Typewriter: how many letters of each word are showing at `t`. With word timings that match the words, each
 * word types out while it is spoken (so the typing follows the voice); otherwise the letters are spread evenly
 * from the caption's start, finishing within 80% of the caption at most.
 */
export function typewriterCounts(
  t: number,
  caption: { start: number; end: number; words?: { start: number; end: number }[] },
  tokens: string[],
  speed = 1,
): number[] {
  const sizes = tokens.map((tok) => letterClusters(tok).length);
  const sp = clampSpeed(speed);
  const words = caption.words;
  if (words && words.length === tokens.length && tokens.length > 0) {
    return sizes.map((n, i) => {
      const w = words[i];
      const dur = Math.max(0.08, Math.min(Math.max(0, w.end - w.start), (n * TYPE_CHAR_SECONDS) / sp));
      return Math.floor(clamp01((t - w.start) / dur) * n + 1e-9);
    });
  }
  const total = sizes.reduce((a, b) => a + b, 0);
  const span = Math.max(0.01, caption.end - caption.start);
  const dur = Math.max(0.01, Math.min(span * 0.8, (total * TYPE_CHAR_SECONDS) / sp));
  let left = Math.floor(clamp01((t - caption.start) / dur) * total + 1e-9);
  return sizes.map((n) => {
    const shown = Math.min(n, left);
    left -= shown;
    return shown;
  });
}

/** The typed part of a word ('' when none). A half-typed word keeps its joined letter shapes. */
export function typedPart(word: string, count: number): string {
  const letters = letterClusters(word);
  if (count <= 0) return '';
  if (count >= letters.length) return word;
  return letters.slice(0, count).join('') + ZWJ;
}

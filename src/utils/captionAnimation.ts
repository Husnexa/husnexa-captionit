/**
 * Caption animation maths. Pure: everything depends only on the time passed in, so the live preview,
 * Save Video (frame by frame) and the style previews all draw exactly the same pose.
 */
export type CaptionAnimation = 'none' | 'fade' | 'pop' | 'bounce' | 'slide-up' | 'slide-in' | 'word-pop';

export const CAPTION_ANIMATIONS: CaptionAnimation[] = ['none', 'fade', 'pop', 'bounce', 'slide-up', 'slide-in', 'word-pop'];

/** Seconds an entry animation takes at speed 1. */
export const ENTRY_SECONDS = 0.3;
/** Seconds a word takes to pop at speed 1. */
export const WORD_POP_SECONDS = 0.22;

export const MIN_ANIMATION_SPEED = 0.5;
export const MAX_ANIMATION_SPEED = 2;

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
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
  if (!animation || animation === 'none' || animation === 'word-pop') return REST_POSE;
  return entryPose(animation, animationProgress(t, captionStart, ENTRY_SECONDS, speed));
}

/** Scale of the word that starts at `wordStart`: grows by up to ~28% and settles back. */
export function wordPopScale(t: number, wordStart: number, speed = 1): number {
  const p = animationProgress(t, wordStart, WORD_POP_SECONDS, speed);
  if (p <= 0 || p >= 1) return 1;
  return 1 + 0.28 * Math.sin(Math.PI * easeOutCubic(p));
}

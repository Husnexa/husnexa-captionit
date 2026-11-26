/**
 * The opening title: how long it stays and how it looks at each moment.
 *
 * A short title is a full-screen card (dimmed picture, big text in the middle) that fades in and out.
 * A title that stays longer than the intro (half the video, the whole video, or many seconds) plays
 * the same card first, then shrinks into a header at the top, so the video stays visible underneath.
 * Pure functions of t, so the preview and Save Video match frame for frame.
 */

export type TitleLength = 'seconds' | 'half' | 'whole';

/** How long the big card shows before a long title moves to the top. */
export const TITLE_INTRO_S = 2.5;
/** How long the move from the card to the header takes. */
const SETTLE_S = 0.6;
const FADE_IN_S = 0.4;
const FADE_OUT_S = 0.5;
export const TITLE_MIN_S = 1;
export const TITLE_MAX_S = 60;

/** When the title ends, in seconds from the start of the video. */
export function titleEnd(
  ov: { titleLength?: TitleLength; titleSeconds: number; titleStart?: number },
  duration: number
): number {
  const total = Math.max(0, duration);
  const start = Math.max(0, Number.isFinite(ov.titleStart) ? (ov.titleStart as number) : 0);
  if (ov.titleLength === 'whole') return total;
  if (ov.titleLength === 'half') return total > 0 ? Math.min(total, start + total / 2) : start;
  const secs = Math.min(TITLE_MAX_S, Math.max(TITLE_MIN_S, Number.isFinite(ov.titleSeconds) ? ov.titleSeconds : 2.5));
  const end = start + secs;
  return total > 0 ? Math.min(end, total) : end;
}

export interface TitlePose {
  /** Overall opacity, 0..1. */
  alpha: number;
  /** 0 = the big card in the middle, 1 = settled as a header at the top. */
  settle: number;
  /** How far the underline has grown, 0..1. */
  underline: number;
  /** Extra downward slide while it enters, as a share of the full slide (1 at t = 0). */
  enter: number;
}

/** How the title looks at time t, or null when it is not on screen. */
export function titlePoseAt(t: number, end: number, start = 0): TitlePose | null {
  const s = Math.max(0, Number.isFinite(start) ? start : 0);
  const span = Math.max(0.5, end - s);
  const localT = t - s;
  if (localT < 0 || localT > span) return null;
  const fadeIn = Math.min(1, localT / FADE_IN_S);
  const fadeOut = Math.min(1, (span - localT) / FADE_OUT_S);
  const long = span > TITLE_INTRO_S + SETTLE_S + FADE_OUT_S;
  const raw = long ? Math.min(1, Math.max(0, (localT - TITLE_INTRO_S) / SETTLE_S)) : 0;
  // Ease in and out so the move to the top is smooth
  const settle = raw * raw * (3 - 2 * raw);
  return {
    alpha: Math.max(0, Math.min(fadeIn, fadeOut)),
    settle,
    underline: Math.min(1, localT / 0.8),
    enter: 1 - Math.min(1, localT / 0.6),
  };
}

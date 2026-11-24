/**
 * Safe zones: the parts of the frame each app covers with its own buttons and text, so captions
 * placed there are hidden on the phone. All numbers are fractions of the frame (0..1).
 *
 * The apps change their layouts now and then, so these are rounded guide values, not exact pixels:
 * - Instagram and Facebook Reels follow Meta's published guidance (keep text out of the top 14%,
 *   the bottom 35% and 6% at each side).
 * - TikTok and YouTube Shorts use the commonly used 1080×1920 templates.
 * - YouTube (16:9) marks the title bar shown when paused and the player controls, inside 5% action-safe sides.
 */

export type SafeZonePlatform = 'tiktok' | 'ig-reels' | 'fb-reels' | 'yt-shorts' | 'youtube';

export interface ZoneRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CoveredZone {
  id: string;
  /** What the app shows there, e.g. "Caption, name & sound". */
  label: string;
  rect: ZoneRect;
}

export interface SafeZoneSpec {
  id: SafeZonePlatform;
  name: string;
  /** The video shape the app is made for. */
  shape: 'vertical' | 'landscape';
  covered: CoveredZone[];
  /** Where text is never covered. */
  safe: ZoneRect;
}

const rect = (x0: number, y0: number, x1: number, y1: number): ZoneRect => ({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });

/** Meta's guidance is the same for Instagram and Facebook Reels; only the labels differ. */
const metaReels = (id: SafeZonePlatform, name: string, top: string, bottom: string): SafeZoneSpec => ({
  id,
  name,
  shape: 'vertical',
  covered: [
    { id: 'top', label: top, rect: rect(0, 0, 1, 0.14) },
    { id: 'bottom', label: bottom, rect: rect(0, 0.65, 1, 1) },
    { id: 'actions', label: 'Like, comment, share', rect: rect(0.88, 0.45, 1, 0.65) },
    { id: 'left', label: 'Edge', rect: rect(0, 0.14, 0.06, 0.65) },
  ],
  safe: rect(0.06, 0.14, 0.88, 0.65),
});

export const SAFE_ZONES: SafeZoneSpec[] = [
  {
    id: 'tiktok',
    name: 'TikTok',
    shape: 'vertical',
    covered: [
      { id: 'top', label: 'Following · For You', rect: rect(0, 0, 1, 0.08) },
      { id: 'bottom', label: 'Caption, name & sound', rect: rect(0, 0.78, 1, 1) },
      { id: 'actions', label: 'Like, comment, share', rect: rect(0.88, 0.4, 1, 0.78) },
      { id: 'left', label: 'Edge', rect: rect(0, 0.08, 0.06, 0.78) },
    ],
    safe: rect(0.06, 0.08, 0.88, 0.78),
  },
  metaReels('ig-reels', 'Instagram Reels', 'Reels · camera', 'Caption, name & audio'),
  metaReels('fb-reels', 'Facebook Reels', 'Reels header', 'Name, caption & Follow'),
  {
    id: 'yt-shorts',
    name: 'YouTube Shorts',
    shape: 'vertical',
    covered: [
      { id: 'top', label: 'Search & menu', rect: rect(0, 0, 1, 0.1) },
      { id: 'bottom', label: 'Title, channel & Subscribe', rect: rect(0, 0.74, 1, 1) },
      { id: 'actions', label: 'Like, comment, share, remix', rect: rect(0.86, 0.38, 1, 0.74) },
      { id: 'left', label: 'Edge', rect: rect(0, 0.1, 0.05, 0.74) },
    ],
    safe: rect(0.05, 0.1, 0.86, 0.74),
  },
  {
    id: 'youtube',
    name: 'YouTube (16:9)',
    shape: 'landscape',
    covered: [
      { id: 'top', label: 'Title bar (when paused)', rect: rect(0, 0, 1, 0.12) },
      { id: 'bottom', label: 'Player controls', rect: rect(0, 0.88, 1, 1) },
      { id: 'left', label: 'Edge', rect: rect(0, 0.12, 0.05, 0.88) },
      { id: 'right', label: 'Edge', rect: rect(0.95, 0.12, 1, 0.88) },
    ],
    safe: rect(0.05, 0.12, 0.95, 0.88),
  },
];

export function safeZoneSpec(id: SafeZonePlatform): SafeZoneSpec {
  return SAFE_ZONES.find((z) => z.id === id) ?? SAFE_ZONES[0];
}

export function isSafeZonePlatform(value: unknown): value is SafeZonePlatform {
  return typeof value === 'string' && SAFE_ZONES.some((z) => z.id === value);
}

/** The platform to show first for a frame shape: YouTube for wide frames, TikTok otherwise. */
export function defaultSafeZoneFor(width: number, height: number): SafeZonePlatform {
  return width > height * 1.2 ? 'youtube' : 'tiktok';
}

/** True when the frame has the shape the platform is made for (within a few percent). */
export function fitsSafeZoneShape(spec: SafeZoneSpec, width: number, height: number): boolean {
  if (width <= 0 || height <= 0) return false;
  const ratio = width / height;
  return spec.shape === 'vertical' ? Math.abs(ratio - 9 / 16) < 0.03 : Math.abs(ratio - 16 / 9) < 0.06;
}

/** The covered zones a box (fractions of the frame) runs into, ignoring touches under 0.5%. */
export function coveredZonesHit(spec: SafeZoneSpec, box: ZoneRect): CoveredZone[] {
  const eps = 0.005;
  return spec.covered.filter((z) => {
    const ox = Math.min(box.x + box.w, z.rect.x + z.rect.w) - Math.max(box.x, z.rect.x);
    const oy = Math.min(box.y + box.h, z.rect.y + z.rect.h) - Math.max(box.y, z.rect.y);
    return ox > eps && oy > eps;
  });
}

import { clampCenter } from './frameGeometry';

export type WatermarkStyleId = 'clean' | 'outline' | 'pill' | 'neon' | 'stamp' | 'emboss';
export type WatermarkMotionId = 'static' | 'float' | 'bounce' | 'orbit' | 'sweep' | 'corners';

export const WATERMARK_STYLES: { id: WatermarkStyleId; label: string; hint: string }[] = [
  { id: 'clean', label: 'Clean', hint: 'Crisp text with soft shadow' },
  { id: 'pill', label: 'Frosted Pill', hint: 'Rounded dark badge behind text' },
  { id: 'outline', label: 'Bold Outline', hint: 'High-contrast stroked letters' },
  { id: 'neon', label: 'Neon Glow', hint: 'Vibrant glowing aura' },
  { id: 'stamp', label: 'Stamp Box', hint: 'Framed editorial watermark' },
  { id: 'emboss', label: 'Glass Emboss', hint: 'Subtle translucent imprint' },
];

export const WATERMARK_MOTIONS: { id: WatermarkMotionId; label: string; hint: string }[] = [
  { id: 'static', label: 'Still', hint: 'Stays fixed where placed' },
  { id: 'float', label: 'Gentle Float', hint: 'Soft breathing drift' },
  { id: 'bounce', label: 'DVD Bounce', hint: 'Bounces around the whole frame' },
  { id: 'orbit', label: 'Smooth Orbit', hint: 'Glides in a wide loop' },
  { id: 'sweep', label: 'Slow Sweep', hint: 'Pans left-to-right across video' },
  { id: 'corners', label: 'Corner Hop', hint: 'Cycles between the 4 corners' },
];

/**
 * Computes the watermark center (x, y) in frame pixels at time `t` for a given movement preset.
 * Pure function of `t` so preview and Save Video export match frame-for-frame.
 */
export function watermarkPositionAt(opts: {
  motion: WatermarkMotionId | undefined;
  t: number;
  duration: number;
  baseX: number;
  baseY: number;
  boxW: number;
  boxH: number;
  frameW: number;
  frameH: number;
  edgeMargin: number;
}): { x: number; y: number } {
  const { motion = 'static', t, duration, baseX, baseY, boxW, boxH, frameW: W, frameH: H, edgeMargin } = opts;
  const minX = edgeMargin + boxW / 2;
  const maxX = Math.max(minX, W - edgeMargin - boxW / 2);
  const minY = edgeMargin + boxH / 2;
  const maxY = Math.max(minY, H - edgeMargin - boxH / 2);
  const spanX = Math.max(0, maxX - minX);
  const spanY = Math.max(0, maxY - minY);
  const safeT = Math.max(0, t);

  if (motion === 'float') {
    const dx = Math.sin(safeT * 1.4) * Math.min(28, spanX * 0.12);
    const dy = Math.cos(safeT * 1.1) * Math.min(18, spanY * 0.08);
    return {
      x: clampCenter(baseX + dx, boxW, W, edgeMargin),
      y: clampCenter(baseY + dy, boxH, H, edgeMargin),
    };
  }

  if (motion === 'bounce') {
    // Triangle wave (0..1..0) at independent X/Y speeds so it visits the whole frame
    const pingPong = (phase: number) => {
      const m = ((phase % 2) + 2) % 2;
      return m <= 1 ? m : 2 - m;
    };
    const px = pingPong(safeT * 0.19 + 0.25);
    const py = pingPong(safeT * 0.13 + 0.15);
    return {
      x: minX + px * spanX,
      y: minY + py * spanY,
    };
  }

  if (motion === 'orbit') {
    const angle = safeT * 0.55;
    const rx = spanX * 0.36;
    const ry = spanY * 0.34;
    return {
      x: clampCenter(W / 2 + Math.cos(angle) * rx, boxW, W, edgeMargin),
      y: clampCenter(H / 2 + Math.sin(angle) * ry, boxH, H, edgeMargin),
    };
  }

  if (motion === 'sweep') {
    const cycle = Math.max(6, Math.min(14, duration || 10));
    const p = (safeT % cycle) / cycle;
    const x = minX + p * spanX;
    const y = clampCenter(baseY + Math.sin(p * Math.PI * 2) * Math.min(40, spanY * 0.15), boxH, H, edgeMargin);
    return { x, y };
  }

  if (motion === 'corners') {
    const stepDur = 3.2;
    const idx = Math.floor(safeT / stepDur) % 4;
    const corners = [
      { x: minX, y: minY },
      { x: maxX, y: minY },
      { x: maxX, y: maxY },
      { x: minX, y: maxY },
    ];
    return corners[idx];
  }

  return {
    x: clampCenter(baseX, boxW, W, edgeMargin),
    y: clampCenter(baseY, boxH, H, edgeMargin),
  };
}

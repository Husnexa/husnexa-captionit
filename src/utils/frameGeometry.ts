import type { BlurRegion, FrameRect, VideoFitMode } from '../types/studio';

/** Pure maths for framing: crop, where the picture lands, blur areas and caption placement. */

export const FULL_RECT: FrameRect = { x: 0, y: 0, w: 1, h: 1 };

/** Smallest crop or blur area, as a share of the picture's width/height. */
export const MIN_RECT_SIZE = 0.04;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Returns a crop that lies inside the picture and is not too small; anything unusable becomes the full picture. */
export function sanitizeCrop(crop: Partial<FrameRect> | undefined | null): FrameRect {
  if (!crop) return { ...FULL_RECT };
  const nums = [crop.x, crop.y, crop.w, crop.h];
  if (nums.some((n) => typeof n !== 'number' || !Number.isFinite(n))) return { ...FULL_RECT };
  const w = clamp(crop.w as number, MIN_RECT_SIZE, 1);
  const h = clamp(crop.h as number, MIN_RECT_SIZE, 1);
  const x = clamp(crop.x as number, 0, 1 - w);
  const y = clamp(crop.y as number, 0, 1 - h);
  return { x, y, w, h };
}

/** True when the crop keeps (almost) the whole picture. */
export function isFullCrop(crop: FrameRect | undefined | null): boolean {
  if (!crop) return true;
  const c = sanitizeCrop(crop);
  return c.x < 0.001 && c.y < 0.001 && c.w > 0.999 && c.h > 0.999;
}

/** Output size for the "Original" frame shape: the cropped part of the picture, in even pixels. */
export function croppedSize(nativeW: number, nativeH: number, crop: FrameRect | undefined | null) {
  const c = sanitizeCrop(crop);
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  return { width: even(nativeW * c.w), height: even(nativeH * c.h) };
}

export interface VideoBox {
  /** Where the (cropped) picture is drawn on the frame, in frame pixels. */
  dx: number;
  dy: number;
  dw: number;
  dh: number;
  /** Which part of the picture is drawn, in picture pixels. */
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/** Where the cropped picture is drawn, given the frame, fit mode, zoom and pan (pan in % of the frame). */
export function computeVideoBox(opts: {
  frameW: number;
  frameH: number;
  srcW: number;
  srcH: number;
  crop?: FrameRect | null;
  fitMode: VideoFitMode;
  zoom: number;
  panX: number;
  panY: number;
}): VideoBox {
  const { frameW: W, frameH: H } = opts;
  const c = sanitizeCrop(opts.crop);
  const sx = c.x * opts.srcW;
  const sy = c.y * opts.srcH;
  const sw = Math.max(1, c.w * opts.srcW);
  const sh = Math.max(1, c.h * opts.srcH);
  let dw = W;
  let dh = H;
  if (opts.fitMode === 'contain') {
    const s = Math.min(W / sw, H / sh);
    dw = sw * s;
    dh = sh * s;
  } else if (opts.fitMode === 'cover') {
    const s = Math.max(W / sw, H / sh);
    dw = sw * s;
    dh = sh * s;
  }
  dw *= opts.zoom;
  dh *= opts.zoom;
  const dx = (W - dw) / 2 + (opts.panX / 100) * W;
  const dy = (H - dh) / 2 + (opts.panY / 100) * H;
  return { dx, dy, dw, dh, sx, sy, sw, sh };
}

/** Maps a rectangle given in picture fractions to frame pixels, through the drawn box. */
export function pictureRectToFrame(rect: FrameRect, box: VideoBox, srcW: number, srcH: number): FrameRect {
  const kx = box.dw / box.sw;
  const ky = box.dh / box.sh;
  return {
    x: box.dx + (rect.x * srcW - box.sx) * kx,
    y: box.dy + (rect.y * srcH - box.sy) * ky,
    w: rect.w * srcW * kx,
    h: rect.h * srcH * ky,
  };
}

/** How many picture fractions one frame pixel is worth, across and down. */
export function frameToPictureScale(box: VideoBox, srcW: number, srcH: number) {
  return { x: box.sw / box.dw / srcW, y: box.sh / box.dh / srcH };
}

export type RectHandle = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

/**
 * Moves or resizes a rectangle (fractions 0-1) by a drag of (dx, dy) in the same units, keeping it inside 0-1.
 * `aspect` (width / height in these units) keeps the shape while resizing.
 */
export function dragRect(
  start: FrameRect,
  handle: RectHandle,
  dx: number,
  dy: number,
  opts: { aspect?: number; minSize?: number; keepInside?: boolean } = {}
): FrameRect {
  const min = opts.minSize ?? MIN_RECT_SIZE;
  const keepInside = opts.keepInside ?? true;
  if (handle === 'move') {
    let x = start.x + dx;
    let y = start.y + dy;
    if (keepInside) {
      x = clamp(x, 0, 1 - start.w);
      y = clamp(y, 0, 1 - start.h);
    } else {
      x = clamp(x, -start.w + min, 1 - min);
      y = clamp(y, -start.h + min, 1 - min);
    }
    return { x, y, w: start.w, h: start.h };
  }

  let left = start.x;
  let top = start.y;
  let right = start.x + start.w;
  let bottom = start.y + start.h;
  const lo = keepInside ? 0 : -Infinity;
  const hi = keepInside ? 1 : Infinity;
  if (handle.includes('w')) left = clamp(left + dx, lo, right - min);
  if (handle.includes('e')) right = clamp(right + dx, left + min, hi);
  if (handle.includes('n')) top = clamp(top + dy, lo, bottom - min);
  if (handle.includes('s')) bottom = clamp(bottom + dy, top + min, hi);

  if (opts.aspect && opts.aspect > 0) {
    const a = opts.aspect;
    let w = right - left;
    let h = bottom - top;
    const horizontalOnly = handle === 'e' || handle === 'w';
    const verticalOnly = handle === 'n' || handle === 's';
    if (horizontalOnly) h = w / a;
    else if (verticalOnly) w = h * a;
    else if (w / h > a) h = w / a;
    else w = h * a;

    // Fit the shape into the room available from the fixed corner/edge
    const anchorRight = handle.includes('w');
    const anchorBottom = handle.includes('n');
    const cx = (start.x + start.w / 2);
    const cy = (start.y + start.h / 2);
    const roomW = horizontalOnly || !verticalOnly
      ? (anchorRight ? right - lo : hi - left)
      : 2 * Math.min(cx - lo, hi - cx);
    const roomH = verticalOnly || !horizontalOnly
      ? (anchorBottom ? bottom - lo : hi - top)
      : 2 * Math.min(cy - lo, hi - cy);
    const fit = Math.min(1, roomW / w, roomH / h);
    w *= fit;
    h *= fit;
    if (w < min || h < min) {
      const grow = Math.max(min / w, min / h);
      w *= grow;
      h *= grow;
    }

    if (verticalOnly) {
      left = cx - w / 2;
      right = cx + w / 2;
    } else if (anchorRight) left = right - w;
    else right = left + w;
    if (horizontalOnly) {
      top = cy - h / 2;
      bottom = cy + h / 2;
    } else if (anchorBottom) top = bottom - h;
    else bottom = top + h;
  }

  const rect = { x: left, y: top, w: right - left, h: bottom - top };
  return keepInside ? sanitizeCrop(rect) : rect;
}

/** The largest centred crop with the given shape (frame width/height), for a picture of srcW x srcH. */
export function cropForAspect(srcW: number, srcH: number, ratio: number): FrameRect {
  const srcRatio = srcW / srcH;
  if (ratio > srcRatio) {
    const h = srcRatio / ratio;
    return { x: 0, y: (1 - h) / 2, w: 1, h };
  }
  const w = ratio / srcRatio;
  return { x: (1 - w) / 2, y: 0, w, h: 1 };
}

/**
 * Where blur areas may go, in picture fractions: the whole picture plus the whole frame, so an area
 * can also cover the bars beside a letterboxed picture (they show a blurred copy of it). Without
 * this, a box drawn in a bar would be pushed onto the picture, away from where it was drawn.
 */
export function blurBounds(box: VideoBox, srcW: number, srcH: number, frameW: number, frameH: number): FrameRect {
  const k = frameToPictureScale(box, srcW, srcH);
  const fx0 = box.sx / srcW - box.dx * k.x;
  const fy0 = box.sy / srcH - box.dy * k.y;
  const fx1 = fx0 + frameW * k.x;
  const fy1 = fy0 + frameH * k.y;
  const x0 = Math.min(0, fx0);
  const y0 = Math.min(0, fy0);
  return { x: x0, y: y0, w: Math.max(1, fx1) - x0, h: Math.max(1, fy1) - y0 };
}

/** Keeps a rectangle inside `bounds` (same units) and at least `min` in size. */
export function fitRectInto(rect: FrameRect, bounds: FrameRect, min = MIN_RECT_SIZE): FrameRect {
  const nums = [rect.x, rect.y, rect.w, rect.h];
  if (nums.some((n) => !Number.isFinite(n))) return { ...FULL_RECT };
  const w = clamp(rect.w, min, bounds.w);
  const h = clamp(rect.h, min, bounds.h);
  return {
    x: clamp(rect.x, bounds.x, bounds.x + bounds.w - w),
    y: clamp(rect.y, bounds.y, bounds.y + bounds.h - h),
    w,
    h,
  };
}

/** Blur areas loaded from a file: like the editor allows, they may reach past the picture into the bars. */
export function sanitizeBlurRect(rect: Partial<FrameRect> | undefined | null): FrameRect {
  if (!rect) return { ...FULL_RECT };
  const nums = [rect.x, rect.y, rect.w, rect.h];
  if (nums.some((n) => typeof n !== 'number' || !Number.isFinite(n))) return { ...FULL_RECT };
  return fitRectInto(rect as FrameRect, { x: -3, y: -3, w: 7, h: 7 });
}

/** Whether a blur area is shown at time t. */
export function isBlurRegionActive(region: Pick<BlurRegion, 'start' | 'end'>, t: number): boolean {
  if (typeof region.start === 'number' && t < region.start) return false;
  if (typeof region.end === 'number' && t > region.end) return false;
  return true;
}

/**
 * Centre of something `size` wide on a line `length` long, kept `margin` from both ends.
 * When it does not fit, it is centred.
 */
export function clampCenter(center: number, size: number, length: number, margin: number): number {
  const half = size / 2 + margin;
  if (half * 2 >= length) return length / 2;
  return clamp(center, half, length - half);
}

/** Snaps a value to the target when it is within `tolerance`; also says whether it snapped. */
export function snapTo(value: number, target: number, tolerance: number): { value: number; snapped: boolean } {
  return Math.abs(value - target) <= tolerance ? { value: target, snapped: true } : { value, snapped: false };
}

/** Caption placement limits (fractions of the frame). */
export const CAPTION_POS_MIN = 0.05;
export const CAPTION_POS_MAX = 0.95;

export function clampCaptionPos(v: number): number {
  return clamp(Number.isFinite(v) ? v : 0.5, CAPTION_POS_MIN, CAPTION_POS_MAX);
}

/** Where the credit line sits when the person has not moved it: centred, near the bottom. */
export const CREDIT_DEFAULT_X = 0.5;
export const CREDIT_DEFAULT_Y = 0.92;

/** The credit line's centre as frame fractions; it has its own spot and never follows the captions. */
export function creditSpot(style: { creditX?: number; creditY?: number }): { x: number; y: number } {
  return {
    x: clampCaptionPos(style.creditX ?? CREDIT_DEFAULT_X),
    y: clampCaptionPos(style.creditY ?? CREDIT_DEFAULT_Y),
  };
}

/** Whether a point lies in a rectangle grown by `pad` on every side. */
export function pointInRect(px: number, py: number, r: FrameRect, pad = 0): boolean {
  return px >= r.x - pad && px <= r.x + r.w + pad && py >= r.y - pad && py <= r.y + r.h + pad;
}

/**
 * Resolves the effective corner radius for the video frame in frame pixels.
 * Uses the video's explicit cornerRadius if specified, or falls back to style.roundedFrame (24px).
 */
export function resolveVideoRadius(
  cornerRadius: number | undefined,
  roundedFrame: boolean | undefined,
  scale: number
): number {
  const raw = cornerRadius !== undefined ? cornerRadius : (roundedFrame ? 24 : 0);
  return Math.max(0, raw) * scale;
}


/** A caption may have its own spot; left out = the shared caption spot (style.positionX / position). */
export interface CaptionSpotFields {
  id: string;
  /** Own spot across the frame (0..1, centre of the caption). */
  posX?: number;
  /** Own spot down the frame (0..1, centre of the caption). */
  posY?: number;
}

/** Where a caption sits (fractions of the frame): its own spot, else the shared one. */
export function captionSpot(
  style: { positionX?: number; position: number },
  caption?: Partial<CaptionSpotFields> | null
): { x: number; y: number } {
  return {
    x: clampCaptionPos(caption?.posX ?? style.positionX ?? 0.5),
    y: clampCaptionPos(caption?.posY ?? style.position),
  };
}

/** Gives one caption its own spot; the others stay where they are. */
export function placeOneCaption<T extends CaptionSpotFields>(captions: T[], id: string, x: number, y: number): T[] {
  const posX = Math.round(clampCaptionPos(x) * 1000) / 1000;
  const posY = Math.round(clampCaptionPos(y) * 1000) / 1000;
  return captions.map((c) => (c.id === id ? { ...c, posX, posY } : c));
}

/** Sends every caption back to the shared spot (same array when none had its own). */
export function clearCaptionSpots<T extends CaptionSpotFields>(captions: T[]): T[] {
  if (!captions.some((c) => c.posX !== undefined || c.posY !== undefined)) return captions;
  return captions.map((c) => {
    if (c.posX === undefined && c.posY === undefined) return c;
    const { posX: _x, posY: _y, ...rest } = c;
    return rest as T;
  });
}

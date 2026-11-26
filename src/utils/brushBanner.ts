/**
 * Procedural canvas rendering for Pakistani Drama / Reels Brush Stroke captions:
 * - White artistic paint brush banner with jagged acrylic bristles & dry streaks
 * - Torn vintage deckled parchment paper strip
 * - Noir obsidian black ink banner
 * - Quoted emoji row above the banner ("🥺❤️‍🩹🥀🙏"), from style.emojis
 * - The credit line right under the banner (style.creditUnderBanner)
 *
 * Everything is deterministic (no randomness), so the preview, the style gallery and Save Video match.
 * The layout maths below is shared by renderFrame (VideoStageCompositor.tsx) and drawStylePreview.
 */

export type BrushVariant = 'brush' | 'paper' | 'noir-brush';

export function isBrushLook(look?: string): look is BrushVariant {
  return look === 'brush' || look === 'paper' || look === 'noir-brush';
}

/** Space between the text and the banner's ends, at scale 1. */
export const BANNER_PAD_X = 54;

/** Parses a 6-digit hex color into `rgba(r, g, b, alpha)`, falling back to `fallbackRgb`. */
export function hexToRgba(hex: string | undefined, alpha: number, fallbackRgb = '0, 0, 0'): string {
  const clean = (hex ?? '').trim();
  const m = /^#([0-9a-f]{6})$/i.exec(clean);
  const a = Math.min(1, Math.max(0, alpha));
  if (!m) return `rgba(${fallbackRgb}, ${a})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

/** True when a 6-digit hex color is perceptually dark (useful for auto text contrast). */
export function isDarkHex(hex: string | undefined): boolean {
  const m = /^#([0-9a-f]{6})$/i.exec((hex ?? '').trim());
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b < 140;
}

/**
 * The banner's size and centre for a caption whose text is `textW` wide. `mainHalfH` is half the height
 * of the main lines' box (it is centred on the caption anchor); `belowBottom` is how far below the anchor
 * the content ends (the translation can make it reach further than the box). `centerY` is relative to
 * the caption anchor.
 */
export function brushBannerBox(
  textW: number,
  mainHalfH: number,
  belowBottom: number,
  scale: number,
  padX = BANNER_PAD_X,
  padY = 0,
  minW = 0
): { w: number; h: number; centerY: number; top: number; bottom: number } {
  const w = Math.max(minW, textW + padX * scale * 2);
  const extraY = padY * scale;
  const bottom = Math.max(mainHalfH, belowBottom) + extraY;
  const top = -mainHalfH - extraY;
  return { w, h: bottom - top, centerY: (top + bottom) / 2, top, bottom };
}

/** Resolves the quoted emoji text for a brush banner: independent `captionBadge` when defined, else `emojis`. */
export function resolveBannerBadge(style: { captionBadge?: string; emojis?: string }): string {
  return style.captionBadge !== undefined ? style.captionBadge : (style.emojis ?? '');
}

/** The quoted emoji row, or '' for none (an empty emoji set turns the row off). */
export function bannerQuoteText(emojis: string | undefined): string {
  const clean = (emojis ?? '').trim();
  return clean ? `"${clean}"` : '';
}

/** Whether the quoted emoji row is drawn above a brush banner (on unless switched off). */
export function showsBannerEmojis(style: { bannerEmojis?: boolean }): boolean {
  return style.bannerEmojis !== false;
}

/** Whether the credit line sits under the brush banner instead of at its own spot. */
export function creditFollowsBanner(style: { credit?: string; creditUnderBanner?: boolean }, look?: string): boolean {
  return !!(style.credit ?? '').trim() && isBrushLook(look) && style.creditUnderBanner !== false;
}

/** Size of the credit text under the banner, at scale 1. */
export const BANNER_CREDIT_SIZE = 14;
/** Default gap between the banner's bottom and the credit text. */
export const BANNER_CREDIT_GAP = 14;
/** Default gap between the banner's top and the quoted emoji row. */
export const BANNER_QUOTE_GAP = 18;

/**
 * Draws an artistic horizontal banner behind the caption text with organic frayed bristles,
 * deckled edges, dry-brush horizontal streaks and drop shadow.
 */
export function drawBrushBanner(
  ctx: CanvasRenderingContext2D,
  anchorX: number,
  anchorY: number,
  boxW: number,
  boxH: number,
  scale: number,
  variant: BrushVariant,
  opts?: { fillColor?: string; opacity?: number }
): void {
  ctx.save();
  if (typeof opts?.opacity === 'number' && Number.isFinite(opts.opacity)) {
    ctx.globalAlpha *= Math.min(1, Math.max(0.15, opts.opacity));
  }
  const w = Math.max(120 * scale, boxW);
  const h = Math.max(36 * scale, boxH);
  const left = anchorX - w / 2;
  const right = anchorX + w / 2;
  const top = anchorY - h / 2;
  const bottom = anchorY + h / 2;

  // 1. Drop shadow to separate banner from background video
  ctx.shadowColor = variant === 'noir-brush' ? 'rgba(0, 0, 0, 0.7)' : 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = (variant === 'noir-brush' ? 14 : 10) * scale;
  ctx.shadowOffsetY = 3.5 * scale;

  // 2. Base Fill Color
  const customFill = opts?.fillColor?.trim();
  if (customFill) {
    ctx.fillStyle = customFill;
  } else if (variant === 'brush') {
    ctx.fillStyle = '#FFFFFF';
  } else if (variant === 'paper') {
    ctx.fillStyle = '#F8F5EC'; // Warm antique cream parchment
  } else {
    ctx.fillStyle = '#0B0B0E'; // Noir black obsidian ink
  }

  // 3. Draw organic path with torn/frayed edges
  ctx.beginPath();
  // Top edge: slight organic curve
  ctx.moveTo(left, top + 4 * scale);
  ctx.bezierCurveTo(
    left + w * 0.25, top - 2.5 * scale,
    left + w * 0.75, top + 2 * scale,
    right - 8 * scale, top + 1 * scale
  );

  // Right edge: frayed/torn bristles
  if (variant === 'paper') {
    // Deckled torn paper right edge
    const steps = 8;
    for (let i = 0; i <= steps; i++) {
      const py = top + (h * i) / steps;
      const jag = (i % 2 === 0 ? 5 : -3) * scale + Math.sin(i * 3.7) * 2.5 * scale;
      ctx.lineTo(right + jag, py);
    }
  } else {
    // Jagged acrylic paint brush bristle tines
    ctx.lineTo(right + 14 * scale, top + h * 0.15);
    ctx.lineTo(right - 4 * scale, top + h * 0.28);
    ctx.lineTo(right + 20 * scale, top + h * 0.42);
    ctx.lineTo(right - 2 * scale, top + h * 0.58);
    ctx.lineTo(right + 15 * scale, top + h * 0.75);
    ctx.lineTo(right - 5 * scale, top + h * 0.88);
    ctx.lineTo(right + 3 * scale, bottom);
  }

  // Bottom edge: slight organic sweep
  ctx.bezierCurveTo(
    left + w * 0.75, bottom + 3.5 * scale,
    left + w * 0.25, bottom - 2 * scale,
    left + 8 * scale, bottom - 1 * scale
  );

  // Left edge: frayed/torn bristles
  if (variant === 'paper') {
    const steps = 8;
    for (let i = steps; i >= 0; i--) {
      const py = top + (h * i) / steps;
      const jag = (i % 2 === 0 ? -5 : 3) * scale - Math.cos(i * 3.1) * 2.5 * scale;
      ctx.lineTo(left + jag, py);
    }
  } else {
    ctx.lineTo(left - 6 * scale, bottom - h * 0.12);
    ctx.lineTo(left + 2 * scale, bottom - h * 0.28);
    ctx.lineTo(left - 18 * scale, bottom - h * 0.45);
    ctx.lineTo(left + 3 * scale, bottom - h * 0.62);
    ctx.lineTo(left - 13 * scale, bottom - h * 0.78);
    ctx.lineTo(left + 2 * scale, top + h * 0.1);
  }

  ctx.closePath();
  ctx.fill();

  // Reset shadow for internal textures and streaks
  ctx.shadowColor = 'transparent';

  // 4. Subtle dry-brush horizontal streaks & bristle texture
  if (variant === 'brush') {
    ctx.lineWidth = 1.4 * scale;
    // Faint bristle lines across the banner
    [0.24, 0.42, 0.64, 0.82].forEach((r, idx) => {
      ctx.strokeStyle = idx % 2 === 0 ? 'rgba(230, 230, 235, 0.55)' : 'rgba(210, 215, 225, 0.35)';
      ctx.beginPath();
      ctx.moveTo(left + (idx * 16 + 10) * scale, top + h * r);
      ctx.lineTo(right - (idx * 14 + 15) * scale, top + h * r + (idx % 2 === 0 ? 1 : -1) * scale);
      ctx.stroke();
    });

    // Splatter & bristle specks on far edges
    ctx.fillStyle = customFill || 'rgba(255, 255, 255, 0.88)';
    ctx.fillRect(right + 16 * scale, top + h * 0.25, 6 * scale, 1.5 * scale);
    ctx.fillRect(right + 22 * scale, top + h * 0.48, 8 * scale, 2 * scale);
    ctx.fillRect(right + 14 * scale, top + h * 0.7, 5 * scale, 1.5 * scale);
    ctx.fillRect(left - 22 * scale, top + h * 0.35, 7 * scale, 1.8 * scale);
    ctx.fillRect(left - 16 * scale, top + h * 0.55, 5 * scale, 1.5 * scale);
    ctx.fillRect(left - 24 * scale, top + h * 0.72, 8 * scale, 2 * scale);
  } else if (variant === 'paper') {
    // Faint warm paper fibre texture (kept very subtle so small Urdu translation text reads cleanly)
    ctx.strokeStyle = 'rgba(180, 160, 130, 0.11)';
    ctx.lineWidth = 0.8 * scale;
    [0.24, 0.78].forEach((r) => {
      ctx.beginPath();
      ctx.moveTo(left + 18 * scale, top + h * r);
      ctx.lineTo(right - 18 * scale, top + h * r);
      ctx.stroke();
    });
  } else if (variant === 'noir-brush') {
    // Dark ink dry-brush streaks
    ctx.lineWidth = 1.4 * scale;
    ctx.strokeStyle = 'rgba(45, 45, 55, 0.45)';
    [0.32, 0.68].forEach((r) => {
      ctx.beginPath();
      ctx.moveTo(left + 20 * scale, top + h * r);
      ctx.lineTo(right - 20 * scale, top + h * r);
      ctx.stroke();
    });
    // Dark specks on outer edges
    ctx.fillStyle = 'rgba(11, 11, 14, 0.9)';
    ctx.fillRect(right + 16 * scale, top + h * 0.4, 7 * scale, 2 * scale);
    ctx.fillRect(left - 18 * scale, top + h * 0.5, 6 * scale, 2 * scale);
  }

  ctx.restore();
}

/** Draws the quoted emoji row centred just above the brush banner, e.g. "🥺❤️‍🩹🥀🙏". Empty = nothing. */
export function drawBrushTopQuote(
  ctx: CanvasRenderingContext2D,
  anchorX: number,
  bannerTopY: number,
  scale: number,
  emojis: string,
  gapPx = BANNER_QUOTE_GAP
): void {
  const quoteText = bannerQuoteText(emojis);
  if (!quoteText) return;
  const fontSize = Math.round(23 * scale);

  ctx.save();
  // The caption is drawn right to left; emojis keep the order they were typed in
  ctx.direction = 'ltr';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.font = `600 ${fontSize}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
  ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
  ctx.shadowBlur = 8 * scale;
  ctx.shadowOffsetY = 2 * scale;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(quoteText, anchorX, bannerTopY - gapPx * scale);
  ctx.restore();
}

/**
 * Draws the credit line centred just under the brush banner, exactly as typed, and returns where it
 * landed (frame pixels when the context is untransformed) so the stage can let it be dragged.
 */
export function drawBrushBottomCredit(
  ctx: CanvasRenderingContext2D,
  anchorX: number,
  bannerBottomY: number,
  scale: number,
  credit: string,
  opts?: { scale?: number; color?: string; font?: string; gap?: number }
): { x: number; y: number; w: number; h: number } | null {
  const clean = (credit || '').trim();
  if (!clean) return null;
  const creditScale = Math.min(2.2, Math.max(0.6, opts?.scale ?? 1));
  const fontSize = Math.round(BANNER_CREDIT_SIZE * scale * creditScale);
  const gap = (opts?.gap ?? BANNER_CREDIT_GAP) * scale;
  const top = bannerBottomY + gap;
  const family = opts?.font?.trim()
    ? `"${opts.font.trim()}", "Plus Jakarta Sans", "Noto Nastaliq Urdu", sans-serif`
    : '"Plus Jakarta Sans", "Segoe UI", sans-serif';

  ctx.save();
  ctx.direction = 'ltr';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = `700 ${fontSize}px ${family}`;
  ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
  ctx.shadowBlur = 7 * scale;
  ctx.shadowOffsetY = 1.5 * scale;
  ctx.fillStyle = opts?.color?.trim() || 'rgba(255, 255, 255, 0.95)';
  ctx.fillText(clean, anchorX, top);
  const w = ctx.measureText(clean).width;
  ctx.restore();
  return { x: anchorX - w / 2, y: top, w, h: fontSize * 1.35 };
}

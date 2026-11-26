import { Caption, resolveOverlay, StyleConfig, Word } from '../types/studio';
import { drawVideoEffects } from '../components/VideoStageCompositor';
import { normalizeUrduText } from './urduSegmenter';
import { clampCaptionPos, clampCenter } from './frameGeometry';
import {
  layoutSubCaptionBlocks,
  resolveCaptionTrackLines,
  resolvePrimaryFontFamily,
  trackFontScale,
  type ResolvedCaptionLine,
} from './translation';
import {
  BANNER_PAD_X,
  BANNER_QUOTE_GAP,
  creditFollowsBanner,
  drawBrushBanner,
  drawBrushBottomCredit,
  drawBrushTopQuote,
  hexToRgba,
  isBrushLook,
  isDarkHex,
  resolveBannerBadge,
  showsBannerEmojis,
} from './brushBanner';
import {
  ENTRY_SECONDS,
  TYPE_CHAR_SECONDS,
  WORD_POP_SECONDS,
  captionPoseAt,
  clampSpeed,
  letterClusters,
  typedPart,
  typewriterCounts,
  wordPopScale,
} from './captionAnimation';

export const PREVIEW_WIDTH = 520;
export const PREVIEW_HEIGHT = 293;

/**
 * Draws a small preview of a style over a frame of the clip. The effects use the very same drawing code
 * as the stage; the caption follows the stage's rules for each caption look. Keep it in step with
 * `renderFrame` in VideoStageCompositor when a look changes there.
 */
export function drawStylePreview(
  ctx: CanvasRenderingContext2D,
  o: {
    frame: HTMLCanvasElement | null;
    style: Partial<StyleConfig>;
    text: string;
    fontFamily: string;
    translation?: string;
    caption?: Pick<Caption, 'text' | 'translation' | 'translations' | 'verseRef'>;
    words?: Word[];
  }
) {
  const W = PREVIEW_WIDTH;
  const H = PREVIEW_HEIGHT;
  const { style } = o;
  // Previews are small, so type and effects are scaled up from the stage's 1080px reference.
  const scale = H / 320;

  ctx.clearRect(0, 0, W, H);
  if (o.frame && o.frame.width > 0 && o.frame.height > 0) {
    const cover = Math.max(W / o.frame.width, H / o.frame.height);
    const dw = o.frame.width * cover;
    const dh = o.frame.height * cover;
    ctx.drawImage(o.frame, (W - dw) / 2, (H - dh) / 2, dw, dh);
  } else {
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#334155');
    grad.addColorStop(1, '#0b0f17');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  }

  const ov = resolveOverlay({ overlay: style.overlay });
  drawVideoEffects(ctx, W, H, 1.7, scale, ov);

  const g = style.grading;
  const retro = !!style.retro && !!g;
  if (retro && g) {
    if (g.scanlines > 0.02) {
      ctx.fillStyle = `rgba(0,0,0,${Math.min(0.5, 0.12 + g.scanlines * 0.35).toFixed(3)})`;
      const step = Math.max(3, Math.round(4 * scale));
      for (let y = 0; y < H; y += step) ctx.fillRect(0, y, W, Math.max(1, Math.round(scale)));
    }
    if (g.vignette > 0.02) {
      const vig = ctx.createRadialGradient(W / 2, H / 2, W * 0.28, W / 2, H / 2, H * 0.85);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, `rgba(0,0,0,${Math.min(0.85, g.vignette * 1.4).toFixed(3)})`);
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, W, H);
    }
  }

  const resolvedLines: ResolvedCaptionLine[] = o.caption
    ? resolveCaptionTrackLines(o.caption, style)
    : resolveCaptionTrackLines({ text: o.text, translation: o.translation }, style);
  const primaryLine = resolvedLines[0];
  const isPrimaryRtl = primaryLine ? primaryLine.isRtl : true;
  const text = primaryLine
    ? (isPrimaryRtl ? normalizeUrduText(primaryLine.text) : primaryLine.text.trim())
    : normalizeUrduText(o.text);

  if (text) {
    const baseFontSize = Math.round(44 * scale * (style.fontScale ?? 1));
    const fontSize = primaryLine
      ? Math.round(baseFontSize * trackFontScale(style, primaryLine.track))
      : baseFontSize;
    const wantX = W * clampCaptionPos(style.positionX ?? 0.5);
    const wantY = H * clampCaptionPos(style.position ?? 0.6);
    ctx.save();
    ctx.direction = isPrimaryRtl ? 'rtl' : 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${fontSize}px ${resolvePrimaryFontFamily(o.fontFamily, isPrimaryRtl)}`;
    const fullW = ctx.measureText(text).width;
    const maxW = W * 0.88;
    const fit = Math.min(1, maxW / Math.max(1, fullW));
    const tokens = text.split(/\s+/).filter(Boolean);
    // Same rule as the stage: keep the caption inside the frame
    const margin = 14 * scale;

    const mainHalfH = Math.max((fontSize * 1.5) / 2, fontSize * 0.95);
    const mainBottom = fontSize * 0.65;
    const isPlateLook = isBrushLook(ov.captionLook) || ov.captionLook === 'box';
    const padX = ov.bannerPadding ?? (ov.captionLook === 'box' ? 30 : BANNER_PAD_X);
    const padY = ov.bannerPadY ?? 8;
    const minBannerW = Math.min(W * 0.96, Math.max(0, (ov.bannerMinWidth ?? 0) * W));
    const { blocks: subBlocks, bannerGeom: banner, outsideMaxWidth, outsideMaxBottom } = layoutSubCaptionBlocks({
      ctx,
      subTracks: resolvedLines.slice(1, 3),
      style,
      captionFontSize: baseFontSize,
      scale,
      maxWidth: maxW,
      mainBottom,
      mainHalfH,
      mainWidthFit: fullW * fit,
      isPlateLook,
      padX,
      padY,
      minBannerW,
    });
    const hitW = Math.max(banner.w, outsideMaxWidth + 40 * scale, ...subBlocks.map((b) => b.width + 40 * scale));
    const hitH = Math.max(banner.bottom, outsideMaxBottom) - banner.top;

    const anchorX = clampCenter(wantX, hitW, W, margin);
    const anchorY = clampCenter(wantY, hitH, H, margin);

    // A still can't move, so show the animation part-way through (same maths as the stage)
    const speed = clampSpeed(ov.animationSpeed);
    const pose = captionPoseAt(ov.animation, ENTRY_SECONDS * 0.6 / speed, 0, speed);
    ctx.globalAlpha = pose.alpha;
    ctx.translate(anchorX + pose.dx * fontSize, anchorY + pose.dy * fontSize);
    ctx.scale(pose.scale, pose.scale);
    ctx.scale(fit, fit);

    if (ov.captionLook === 'box') {
      const boxRadius = (ov.boxRadius ?? 18) * scale;
      ctx.save();
      ctx.scale(1 / fit, 1 / fit);
      ctx.fillStyle = hexToRgba(ov.bannerColor || '#000000', ov.bannerOpacity ?? 0.64);
      ctx.beginPath();
      ctx.roundRect(-banner.w / 2, banner.top, banner.w, banner.h, boxRadius);
      ctx.fill();
      ctx.restore();
    } else if (isBrushLook(ov.captionLook)) {
      // Same layout as renderFrame; drawn without the caption's fit so the banner, emoji row and credit
      // keep their own size
      ctx.save();
      ctx.scale(1 / fit, 1 / fit);
      drawBrushBanner(ctx, 0, banner.centerY, banner.w, banner.h, scale, ov.captionLook, {
        fillColor: ov.bannerColor,
        opacity: ov.bannerOpacity,
      });
      if (showsBannerEmojis(style)) {
        drawBrushTopQuote(ctx, 0, banner.top, scale, resolveBannerBadge(style), ov.bannerQuoteGap ?? BANNER_QUOTE_GAP);
      }
      if (creditFollowsBanner(style, ov.captionLook)) {
        drawBrushBottomCredit(ctx, 0, Math.max(banner.bottom, outsideMaxBottom), scale, style.credit ?? '', {
          scale: style.creditScale,
          color: style.creditColor,
          font: style.creditFont,
          gap: style.creditGap,
        });
      }
      ctx.restore();
    }

    if (retro && g && g.chromaticAberration > 0.02) {
      const shift = Math.max(1, Math.round(g.chromaticAberration * 12 * scale));
      ctx.fillStyle = 'rgba(255, 50, 80, 0.42)';
      ctx.fillText(text, -shift, 0);
      ctx.fillStyle = 'rgba(0, 230, 255, 0.42)';
      ctx.fillText(text, shift, 0);
    }


    const isBrush = isBrushLook(ov.captionLook);
    const bannerIsLight = ov.captionLook !== 'noir-brush' && (!ov.bannerColor || !isDarkHex(ov.bannerColor));
    const captionColor = (ov.captionLook === 'brush' || ov.captionLook === 'paper') && bannerIsLight
      ? (ov.captionColor === '#FFFFFF' || !ov.captionColor ? '#0f0f12' : ov.captionColor)
      : ov.captionColor;

    const paint = (
      str: string,
      x: number,
      align: CanvasTextAlign,
      color: string,
      y = 0,
      size = fontSize,
      forceVideoShadow = false
    ) => {
      ctx.textAlign = align;
      if (ov.captionLook === 'outline') {
        ctx.save();
        ctx.shadowColor = 'transparent';
        ctx.lineJoin = 'round';
        ctx.lineWidth = size * 0.16;
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.95)';
        ctx.strokeText(str, x, y);
        ctx.restore();
      }
      if (!forceVideoShadow && isBrush && bannerIsLight) {
        ctx.shadowColor = 'rgba(0, 0, 0, 0.12)';
        ctx.shadowBlur = 2 * scale;
        ctx.shadowOffsetY = 1 * scale;
      } else {
        ctx.shadowColor =
          !forceVideoShadow && ov.captionLook === 'neon'
            ? ov.accentColor
            : !forceVideoShadow && ov.captionLook === 'box'
              ? 'rgba(0,0,0,0.35)'
              : 'rgba(0, 0, 0, 0.94)';
        ctx.shadowBlur = (!forceVideoShadow && ov.captionLook === 'neon' ? 26 : !forceVideoShadow && ov.captionLook === 'box' ? 6 : 16) * scale;
        ctx.shadowOffsetY = (!forceVideoShadow && ov.captionLook === 'neon' ? 0 : 3) * scale;
      }
      ctx.fillStyle = color;
      ctx.fillText(str, x, y);
      if (!forceVideoShadow && ov.captionLook === 'neon') ctx.fillText(str, x, y);
    };

    const useWords = primaryLine ? primaryLine.isSourcePrimary : true;
    const wordPop = ov.animation === 'word-pop';
    // Typewriter: a still shows the caption about 60% typed (same maths as the stage)
    const letters = tokens.reduce((n, tok) => n + letterClusters(tok).length, 0);
    const typed =
      useWords && ov.animation === 'typewriter' ? typewriterCounts((0.6 * letters * TYPE_CHAR_SECONDS) / speed, { start: 0, end: 1e6 }, tokens, speed) : null;
    const hasEmphasis = useWords && o.words?.length === tokens.length && o.words.some((w) => w.emphasis === true);
    if (useWords && (ov.wordHighlight || wordPop || typed || hasEmphasis) && tokens.length > 0) {
      const lit = ov.wordHighlight || wordPop ? (tokens.length > 1 ? 1 : 0) : -1;
      tokens.forEach((tok, i) => {
        const shown = typed ? typedPart(tok, typed[i]) : tok;
        if (!shown) return;
        const before = i === 0 ? 0 : ctx.measureText(`${tokens.slice(0, i).join(' ')} `).width;
        const align: CanvasTextAlign = isPrimaryRtl ? 'right' : 'left';
        const anchorWordX = isPrimaryRtl ? fullW / 2 - before : -fullW / 2 + before;
        const isWordEmphasized = o.words?.length === tokens.length && o.words[i]?.emphasis === true;
        const color = (i === lit && ov.wordHighlight) || isWordEmphasized ? ov.accentColor : captionColor;
        const popScale = wordPop && i === lit ? wordPopScale(WORD_POP_SECONDS * 0.4 / speed, 0, speed) : 1;
        if (popScale !== 1) {
          const wordW = ctx.measureText(tok).width;
          ctx.save();
          ctx.translate(isPrimaryRtl ? anchorWordX - wordW / 2 : anchorWordX + wordW / 2, 0);
          ctx.scale(popScale, popScale);
          paint(shown, isPrimaryRtl ? wordW / 2 : -wordW / 2, align, color);
          ctx.restore();
        } else {
          paint(shown, anchorWordX, align, color);
        }
      });
    } else {
      paint(text, 0, 'center', captionColor);
    }
    if (subBlocks.length > 0) {
      const defaultInsideColor = isBrush && bannerIsLight ? captionColor : 'rgba(255, 255, 255, 0.95)';
      subBlocks.forEach((blk) => {
        ctx.save();
        ctx.direction = blk.isRtl ? 'rtl' : 'ltr';
        ctx.font = blk.font;
        // Undo the caption's fit so sub-lines keep their own size
        ctx.scale(1 / fit, 1 / fit);
        const color = blk.explicitColor || (blk.outside ? 'rgba(255, 255, 255, 0.95)' : defaultInsideColor);
        blk.lines.forEach((tl, i) =>
          paint(tl, 0, 'center', color, blk.startY + i * blk.lineH, blk.fontSize, blk.outside)
        );
        ctx.restore();
      });
    }
    ctx.restore();
  }

  if (style.playLabel) {
    ctx.save();
    ctx.font = `700 ${Math.round(11 * scale)}px "Plus Jakarta Sans", "Segoe UI", sans-serif`;
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillText('PLAY ▶', W - 12 * scale, 16 * scale);
    ctx.restore();
  }

  if (ov.progressBar) {
    const py = ov.progressPosition === 'top' ? 2 * scale : H - 5 * scale;
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(0, py, W, 5 * scale);
    ctx.fillStyle = ov.progressColor;
    ctx.fillRect(0, py, W * 0.42, 5 * scale);
  }

  if (style.roundedFrame && typeof ctx.roundRect === 'function') {
    ctx.save();
    ctx.fillStyle = '#000000';
    const inset = 4 * scale;
    const radius = 12 * scale;
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.roundRect(inset, inset, W - inset * 2, H - inset * 2, radius);
    ctx.fill('evenodd');
    ctx.restore();
  }
}

import { resolveOverlay, StyleConfig } from '../types/studio';
import { drawVideoEffects } from '../components/VideoStageCompositor';
import { normalizeUrduText } from './urduSegmenter';
import { clampCaptionPos, clampCenter } from './frameGeometry';
import { wrapTranslation } from './translation';
import {
  brushBannerBox,
  creditFollowsBanner,
  drawBrushBanner,
  drawBrushBottomCredit,
  drawBrushTopQuote,
  isBrushLook,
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
  o: { frame: HTMLCanvasElement | null; style: Partial<StyleConfig>; text: string; fontFamily: string; translation?: string }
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

  const text = normalizeUrduText(o.text);
  if (text) {
    const fontSize = Math.round(44 * scale * (style.fontScale ?? 1));
    const wantX = W * clampCaptionPos(style.positionX ?? 0.5);
    const wantY = H * clampCaptionPos(style.position ?? 0.6);
    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${fontSize}px "${o.fontFamily}", "Noto Nastaliq Urdu", serif`;
    const fullW = ctx.measureText(text).width;
    const maxW = W * 0.88;
    const fit = Math.min(1, maxW / Math.max(1, fullW));
    const tokens = text.split(/\s+/).filter(Boolean);
    // Same rule as the stage: keep the caption inside the frame
    const margin = 14 * scale;

    // Bilingual captions: smaller second line under the caption (same layout as the stage)
    const transText = style.showTranslation === false ? '' : (o.translation ?? '').trim();
    const transSize = Math.round(fontSize * 0.48);
    const isRtlTrans = /[\u0600-\u06FF\u0750-\u077F]/.test(transText || '');
    const transLineH = transSize * (isRtlTrans ? 1.55 : 1.3);
    const transFontFamily = isRtlTrans
      ? '"Jameel Noori Nastaleeq", "Gulzar", "Amiri", "Noto Nastaliq Urdu", serif'
      : '"Plus Jakarta Sans", "Segoe UI", "Noto Sans", sans-serif';
    const transFont = `600 ${transSize}px ${transFontFamily}`;
    let transLines: string[] = [];
    let transWidth = 0;
    if (transText) {
      ctx.save();
      ctx.direction = isRtlTrans ? 'rtl' : 'ltr';
      ctx.font = transFont;
      transLines = wrapTranslation(transText, (str) => ctx.measureText(str).width, maxW);
      transWidth = Math.min(maxW, Math.max(0, ...transLines.map((l) => ctx.measureText(l).width)));
      ctx.restore();
    }
    const mainBottom = fontSize * 0.6;
    const transBottom = transLines.length ? mainBottom + transLines.length * transLineH + transSize * 0.3 : 0;
    const hitH0 = fontSize * 1.5;
    const hitH = hitH0 + Math.max(0, transBottom - hitH0 / 2) * 2;

    const anchorX = clampCenter(wantX, Math.max(fullW * fit, transWidth) + 60 * scale, W, margin);
    const anchorY = clampCenter(wantY, hitH, H, margin);

    // A still can't move, so show the animation part-way through (same maths as the stage)
    const speed = clampSpeed(ov.animationSpeed);
    const pose = captionPoseAt(ov.animation, ENTRY_SECONDS * 0.6 / speed, 0, speed);
    ctx.globalAlpha = pose.alpha;
    ctx.translate(anchorX + pose.dx * fontSize, anchorY + pose.dy * fontSize);
    ctx.scale(pose.scale, pose.scale);
    ctx.scale(fit, fit);

    if (ov.captionLook === 'box') {
      const padX = 30 * scale;
      const boxW = Math.max(fullW, transWidth / fit) + padX * 2;
      const boxH = fontSize * 1.5;
      const boxBottom = Math.max(boxH / 2, (transBottom + 6 * scale) / fit);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.64)';
      ctx.beginPath();
      ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH / 2 + boxBottom, 18 * scale);
      ctx.fill();
    } else if (isBrushLook(ov.captionLook)) {
      // Same layout as renderFrame; drawn without the caption's fit so the banner, emoji row and credit
      // keep their own size
      ctx.save();
      ctx.scale(1 / fit, 1 / fit);
      const banner = brushBannerBox(Math.max(fullW * fit, transWidth), (fontSize * 1.5) / 2, transBottom + 6 * scale, scale);
      drawBrushBanner(ctx, 0, banner.centerY, banner.w, banner.h, scale, ov.captionLook);
      if (showsBannerEmojis(style)) drawBrushTopQuote(ctx, 0, banner.top, scale, style.emojis ?? '');
      if (creditFollowsBanner(style, ov.captionLook)) drawBrushBottomCredit(ctx, 0, banner.bottom, scale, style.credit ?? '');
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
    const captionColor = (ov.captionLook === 'brush' || ov.captionLook === 'paper')
      ? (ov.captionColor === '#FFFFFF' || !ov.captionColor ? '#0f0f12' : ov.captionColor)
      : ov.captionColor;

    const paint = (str: string, x: number, align: CanvasTextAlign, color: string, y = 0, size = fontSize) => {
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
      if (isBrush && (ov.captionLook === 'brush' || ov.captionLook === 'paper')) {
        ctx.shadowColor = 'rgba(0, 0, 0, 0.12)';
        ctx.shadowBlur = 2 * scale;
        ctx.shadowOffsetY = 1 * scale;
      } else {
        ctx.shadowColor = ov.captionLook === 'neon' ? ov.accentColor : ov.captionLook === 'box' ? 'rgba(0,0,0,0.35)' : 'rgba(0, 0, 0, 0.94)';
        ctx.shadowBlur = (ov.captionLook === 'neon' ? 26 : ov.captionLook === 'box' ? 6 : 16) * scale;
        ctx.shadowOffsetY = (ov.captionLook === 'neon' ? 0 : 3) * scale;
      }
      ctx.fillStyle = color;
      ctx.fillText(str, x, y);
      if (ov.captionLook === 'neon') ctx.fillText(str, x, y);
    };

    const wordPop = ov.animation === 'word-pop';
    // Typewriter: a still shows the caption about 60% typed (same maths as the stage)
    const letters = tokens.reduce((n, tok) => n + letterClusters(tok).length, 0);
    const typed =
      ov.animation === 'typewriter' ? typewriterCounts((0.6 * letters * TYPE_CHAR_SECONDS) / speed, { start: 0, end: 1e6 }, tokens, speed) : null;
    if ((ov.wordHighlight || wordPop || typed) && tokens.length > 0) {
      // Urdu reads right to left: the first word sits at the right edge. Show the second word lit.
      const lit = tokens.length > 1 ? 1 : 0;
      tokens.forEach((tok, i) => {
        const shown = typed ? typedPart(tok, typed[i]) : tok;
        if (!shown) return;
        const before = i === 0 ? 0 : ctx.measureText(`${tokens.slice(0, i).join(' ')} `).width;
        const wordRight = fullW / 2 - before;
        const color = i === lit && ov.wordHighlight ? ov.accentColor : captionColor;
        const popScale = wordPop && i === lit ? wordPopScale(WORD_POP_SECONDS * 0.4 / speed, 0, speed) : 1;
        if (popScale !== 1) {
          const wordW = ctx.measureText(tok).width;
          ctx.save();
          ctx.translate(wordRight - wordW / 2, 0);
          ctx.scale(popScale, popScale);
          paint(shown, wordW / 2, 'right', color);
          ctx.restore();
        } else {
          paint(shown, wordRight, 'right', color);
        }
      });
    } else {
      paint(text, 0, 'center', captionColor);
    }
    if (transLines.length > 0) {
      ctx.save();
      ctx.direction = isRtlTrans ? 'rtl' : 'ltr';
      ctx.font = transFont;
      // Undo the caption's fit so the second line keeps its own size
      ctx.scale(1 / fit, 1 / fit);
      const transColor = isBrush && ov.captionLook !== 'noir-brush' ? captionColor : 'rgba(255, 255, 255, 0.95)';
      transLines.forEach((tl, i) => paint(tl, 0, 'center', transColor, mainBottom + transSize * (isRtlTrans ? 0.9 : 0.7) + i * transLineH, transSize));
      ctx.restore();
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

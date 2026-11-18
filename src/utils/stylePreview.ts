import { resolveOverlay, StyleConfig } from '../types/studio';
import { drawVideoEffects } from '../components/VideoStageCompositor';
import { normalizeUrduText } from './urduSegmenter';
import { clampCaptionPos, clampCenter } from './frameGeometry';
import { ENTRY_SECONDS, WORD_POP_SECONDS, captionPoseAt, clampSpeed, wordPopScale } from './captionAnimation';

export const PREVIEW_WIDTH = 520;
export const PREVIEW_HEIGHT = 293;

/**
 * Draws a small preview of a style over a frame of the clip. The effects use the very same drawing code
 * as the stage; the caption follows the stage's rules for each caption look. Keep it in step with
 * `renderFrame` in VideoStageCompositor when a look changes there.
 */
export function drawStylePreview(
  ctx: CanvasRenderingContext2D,
  o: { frame: HTMLCanvasElement | null; style: Partial<StyleConfig>; text: string; fontFamily: string }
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
    const anchorX = clampCenter(wantX, fullW * fit + 60 * scale, W, margin);
    const anchorY = clampCenter(wantY, fontSize * 1.5, H, margin);

    // A still can't move, so show the animation part-way through (same maths as the stage)
    const speed = clampSpeed(ov.animationSpeed);
    const pose = captionPoseAt(ov.animation, ENTRY_SECONDS * 0.6 / speed, 0, speed);
    ctx.globalAlpha = pose.alpha;
    ctx.translate(anchorX + pose.dx * fontSize, anchorY + pose.dy * fontSize);
    ctx.scale(pose.scale, pose.scale);
    ctx.scale(fit, fit);

    if (retro && g && g.chromaticAberration > 0.02) {
      const shift = Math.max(1, Math.round(g.chromaticAberration * 12 * scale));
      ctx.fillStyle = 'rgba(255, 50, 80, 0.42)';
      ctx.fillText(text, -shift, 0);
      ctx.fillStyle = 'rgba(0, 230, 255, 0.42)';
      ctx.fillText(text, shift, 0);
    }

    if (ov.captionLook === 'box') {
      const padX = 30 * scale;
      const boxW = fullW + padX * 2;
      const boxH = fontSize * 1.5;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.64)';
      ctx.beginPath();
      ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, 18 * scale);
      ctx.fill();
    }

    const paint = (str: string, x: number, align: CanvasTextAlign, color: string) => {
      ctx.textAlign = align;
      if (ov.captionLook === 'outline') {
        ctx.save();
        ctx.shadowColor = 'transparent';
        ctx.lineJoin = 'round';
        ctx.lineWidth = fontSize * 0.16;
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.95)';
        ctx.strokeText(str, x, 0);
        ctx.restore();
      }
      ctx.shadowColor = ov.captionLook === 'neon' ? ov.accentColor : ov.captionLook === 'box' ? 'rgba(0,0,0,0.35)' : 'rgba(0, 0, 0, 0.94)';
      ctx.shadowBlur = (ov.captionLook === 'neon' ? 26 : ov.captionLook === 'box' ? 6 : 16) * scale;
      ctx.shadowOffsetY = (ov.captionLook === 'neon' ? 0 : 3) * scale;
      ctx.fillStyle = color;
      ctx.fillText(str, x, 0);
      if (ov.captionLook === 'neon') ctx.fillText(str, x, 0);
    };

    const wordPop = ov.animation === 'word-pop';
    if ((ov.wordHighlight || wordPop) && tokens.length > 0) {
      // Urdu reads right to left: the first word sits at the right edge. Show the second word lit.
      const lit = tokens.length > 1 ? 1 : 0;
      tokens.forEach((tok, i) => {
        const before = i === 0 ? 0 : ctx.measureText(`${tokens.slice(0, i).join(' ')} `).width;
        const wordRight = fullW / 2 - before;
        const color = i === lit && ov.wordHighlight ? ov.accentColor : ov.captionColor;
        const popScale = wordPop && i === lit ? wordPopScale(WORD_POP_SECONDS * 0.4 / speed, 0, speed) : 1;
        if (popScale !== 1) {
          const wordW = ctx.measureText(tok).width;
          ctx.save();
          ctx.translate(wordRight - wordW / 2, 0);
          ctx.scale(popScale, popScale);
          paint(tok, wordW / 2, 'right', color);
          ctx.restore();
        } else {
          paint(tok, wordRight, 'right', color);
        }
      });
    } else {
      paint(text, 0, 'center', ov.captionColor);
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
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(0, H - 5 * scale, W, 5 * scale);
    ctx.fillStyle = ov.progressColor;
    ctx.fillRect(0, H - 5 * scale, W * 0.42, 5 * scale);
  }
}

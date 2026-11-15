import type { TransitionType } from '../types/studio';

/**
 * Draws one moment of a transition: `from` (the clip that ends) and `to` (the clip that starts) are
 * full frames of the finished picture (framing, blur bars and blur areas already applied).
 * `progress` runs 0 → 1 across the transition.
 */
export function drawTransition(
  ctx: CanvasRenderingContext2D,
  from: CanvasImageSource,
  to: CanvasImageSource,
  type: TransitionType,
  progress: number,
  W: number,
  H: number,
  scale = 1
) {
  const p = Math.min(1, Math.max(0, progress));
  // Smooth start and end
  const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
  ctx.save();
  switch (type) {
    case 'dip-black':
    case 'dip-white': {
      ctx.drawImage(p < 0.5 ? from : to, 0, 0, W, H);
      ctx.globalAlpha = p < 0.5 ? p * 2 : (1 - p) * 2;
      ctx.fillStyle = type === 'dip-black' ? '#000000' : '#ffffff';
      ctx.fillRect(0, 0, W, H);
      break;
    }
    case 'slide-left':
      ctx.drawImage(from, -e * W, 0, W, H);
      ctx.drawImage(to, (1 - e) * W, 0, W, H);
      break;
    case 'slide-right':
      ctx.drawImage(from, e * W, 0, W, H);
      ctx.drawImage(to, -(1 - e) * W, 0, W, H);
      break;
    case 'slide-up':
      ctx.drawImage(from, 0, -e * H, W, H);
      ctx.drawImage(to, 0, (1 - e) * H, W, H);
      break;
    case 'wipe': {
      ctx.drawImage(from, 0, 0, W, H);
      const edge = e * W;
      ctx.beginPath();
      ctx.rect(0, 0, edge, H);
      ctx.clip();
      ctx.drawImage(to, 0, 0, W, H);
      ctx.restore();
      ctx.save();
      // A soft bright line on the wiping edge
      if (p > 0 && p < 1) {
        const g = ctx.createLinearGradient(edge - 12 * scale, 0, edge + 2 * scale, 0);
        g.addColorStop(0, 'rgba(255,255,255,0)');
        g.addColorStop(1, 'rgba(255,255,255,0.45)');
        ctx.fillStyle = g;
        ctx.fillRect(edge - 12 * scale, 0, 14 * scale, H);
      }
      break;
    }
    case 'zoom': {
      const zoomed = (src: CanvasImageSource, s: number, alpha: number) => {
        ctx.globalAlpha = alpha;
        const w = W * s;
        const h = H * s;
        ctx.drawImage(src, (W - w) / 2, (H - h) / 2, w, h);
      };
      zoomed(from, 1 + 0.3 * e, 1);
      zoomed(to, 1.3 - 0.3 * e, e);
      break;
    }
    case 'blur': {
      const amount = Math.sin(Math.PI * p) * 26 * scale;
      if (amount > 0.5) ctx.filter = `blur(${amount.toFixed(1)}px)`;
      ctx.drawImage(from, 0, 0, W, H);
      ctx.globalAlpha = e;
      ctx.drawImage(to, 0, 0, W, H);
      break;
    }
    case 'crossfade':
    default:
      ctx.drawImage(from, 0, 0, W, H);
      ctx.globalAlpha = e;
      ctx.drawImage(to, 0, 0, W, H);
      break;
  }
  ctx.restore();
}

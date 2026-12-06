import React, { useEffect, useRef, useState, useCallback } from 'react';
import { activeWordIndex } from '../utils/wordTiming';
import {
  Play,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  Eye,
  Camera,
  Maximize2,
  Move,
  SlidersHorizontal,
  Expand,
  Crop,
  FlipHorizontal2,
  Droplets,
  Trash2,
  Plus,
  ScanFace,
  X,
  Minimize2,
  RectangleHorizontal,
  Smartphone,
  Type,
  MoreHorizontal,
} from 'lucide-react';
import {
  ASPECT_DIMENSIONS,
  AspectRatioPreset,
  BlurRegion,
  Caption,
  CaptionsProject,
  FrameRect,
  OverlayConfig,
  resolveOverlay,
  StyleConfig,
  VideoFitMode,
  VideoMetadata,
} from '../types/studio';
import {
  getEmojiBlinkOpacity,
  normalizeUrduText,
} from '../utils/urduSegmenter';
import { useMediaEngine, Visual, TransitionFrame } from './useMediaEngine';
import { drawTransition } from '../utils/transitionDraw';
import { captionExitOpacity, captionPoseAt, typedPart, typewriterCounts, wordPopScale } from '../utils/captionAnimation';
import {
  layoutSubCaptionBlocks,
  resolveCaptionTrackLines,
  resolvePrimaryFontFamily,
  trackFontScale,
} from '../utils/translation';
import { batchFileName, batchPatch, exportDimensionsFor, framingSnapshot, type ExportFps, type ExportQuality } from '../utils/exportPresets';
import { clipAt, clipEnd, mediaTimeAt, transitionAt as findTransition } from '../utils/clipTimeline';
import { EncodedVideoSink, EXPORT_FPS, pickVideoEncoder, renderSoundMix } from '../utils/exportRender';
import type { VideoClip } from '../types/studio';
import { blurRectAt, moveTrackedRegion, reframedFraming, reframeTrackFor, shouldReframe, trackAt } from '../utils/reframe';
import { useAutoReframe } from './useAutoReframe';
import { round2 } from '../utils/timelineMath';
import { titleEnd, titlePoseAt } from '../utils/titleCard';
import { drawWatermarkBox, measureWatermarkBox, watermarkPositionAt } from '../utils/watermark';
import { cssFilterString, filterRecipe, isNeutralRecipe, particleAt, particleCount, recDotOn, recTimecode } from '../utils/overlayFx';
import type { ParticleKind } from '../utils/overlayFx';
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
} from '../utils/brushBanner';

/** Where renderFrame gets its pictures: the live players (preview) or prepared frames (Save Video). */
interface FrameSource {
  visualAt: (t: number) => Visual | null;
  transitionAt: (t: number) => TransitionFrame | null;
  hasClipAt: (t: number) => boolean;
}

/** Lets the page update between frames. Unlike a timer it is not slowed down in a hidden window. */
const yieldToPage = () =>
  new Promise<void>((resolve) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => resolve();
    ch.port2.postMessage(0);
  });

class ExportCancelled extends Error {}
import {
  blurBounds,
  clampCaptionPos,
  creditSpot,
  fitRectInto,
  clampCenter,
  computeVideoBox,
  cropForAspect,
  croppedSize,
  dragRect,
  frameToPictureScale,
  FULL_RECT,
  isBlurRegionActive,
  isFullCrop,
  pictureRectToFrame,
  pointInRect,
  RectHandle,
  sanitizeCrop,
  snapTo,
  resolveVideoRadius,
  VideoBox,
} from '../utils/frameGeometry';
import { captionSpot, clearCaptionSpots, placeOneCaption } from '../utils/frameGeometry';
import {
  coveredZonesHit,
  defaultSafeZoneFor,
  fitsSafeZoneShape,
  isSafeZonePlatform,
  SAFE_ZONES,
  safeZoneSpec,
  type SafeZonePlatform,
} from '../utils/safeZones';

/** The platform picked for the safe-zone guides (per viewer; left out = chosen from the frame shape). */
const SAFE_ZONE_KEY = 'ucs.safeZone.platform';
function readSafeZoneChoice(): SafeZonePlatform | null {
  try {
    const v = window.localStorage.getItem(SAFE_ZONE_KEY);
    return isSafeZonePlatform(v) ? v : null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Blur areas                                                           */
/* ------------------------------------------------------------------ */

let blurScratch: HTMLCanvasElement | null = null;
let pixelScratch: HTMLCanvasElement | null = null;

function scratchCanvas(which: 'blur' | 'pixel', w: number, h: number): HTMLCanvasElement {
  let c = which === 'blur' ? blurScratch : pixelScratch;
  if (!c) {
    c = document.createElement('canvas');
    if (which === 'blur') blurScratch = c;
    else pixelScratch = c;
  }
  if (c.width !== w) c.width = w;
  if (c.height !== h) c.height = h;
  return c;
}

/** Draws a rounded rectangle path on ctx, clamping radius safely and falling back cleanly if ctx.roundRect is not present. */
function drawRoundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, radius);
  } else {
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }
}

/** Blurs the whole frame and/or the active blur areas, on top of the picture drawn so far. */
function drawBlurEffects(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  t: number,
  scale: number,
  blurAll: number,
  regions: BlurRegion[],
  box: VideoBox,
  srcW: number,
  srcH: number
) {
  if (blurAll > 0.01) {
    const px = Math.max(1, Math.round(blurAll * 40 * scale));
    const s = scratchCanvas('blur', W, H);
    const sctx = s.getContext('2d');
    if (sctx) {
      sctx.clearRect(0, 0, W, H);
      sctx.drawImage(ctx.canvas, 0, 0);
      ctx.save();
      ctx.filter = `blur(${px}px)`;
      // Drawn a little larger so the blurred edges do not fade to the sharp picture underneath
      const m = px * 2;
      ctx.drawImage(s, -m, -m, W + m * 2, H + m * 2);
      ctx.restore();
    }
  }

  for (const r of regions) {
    if (!isBlurRegionActive(r, t)) continue;
    const fr = pictureRectToFrame(blurRectAt(r, t), box, srcW, srcH);
    const x0 = Math.max(0, Math.floor(fr.x));
    const y0 = Math.max(0, Math.floor(fr.y));
    const x1 = Math.min(W, Math.ceil(fr.x + fr.w));
    const y1 = Math.min(H, Math.ceil(fr.y + fr.h));
    if (x1 - x0 < 2 || y1 - y0 < 2) continue;

    ctx.save();
    ctx.beginPath();
    if (r.shape === 'ellipse') {
      ctx.ellipse(fr.x + fr.w / 2, fr.y + fr.h / 2, fr.w / 2, fr.h / 2, 0, 0, Math.PI * 2);
    } else {
      ctx.rect(fr.x, fr.y, fr.w, fr.h);
    }
    ctx.clip();

    const strength = Math.min(1, Math.max(0.1, r.strength));
    if (r.mode === 'pixelate') {
      const cellsAcross = Math.max(4, Math.round(34 - strength * 28));
      const cell = Math.max(2, Math.max(fr.w, fr.h) / cellsAcross);
      const tw = Math.max(1, Math.ceil((x1 - x0) / cell));
      const th = Math.max(1, Math.ceil((y1 - y0) / cell));
      const s = scratchCanvas('pixel', tw, th);
      const sctx = s.getContext('2d');
      if (sctx) {
        sctx.imageSmoothingEnabled = true;
        sctx.clearRect(0, 0, tw, th);
        sctx.drawImage(ctx.canvas, x0, y0, x1 - x0, y1 - y0, 0, 0, tw, th);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(s, 0, 0, tw, th, x0, y0, tw * cell, th * cell);
      }
    } else {
      const px = Math.max(2, Math.round((6 + strength * 44) * scale));
      const m = px * 2;
      const cx0 = Math.max(0, x0 - m);
      const cy0 = Math.max(0, y0 - m);
      const cw = Math.min(W, x1 + m) - cx0;
      const ch = Math.min(H, y1 + m) - cy0;
      const s = scratchCanvas('blur', cw, ch);
      const sctx = s.getContext('2d');
      if (sctx) {
        sctx.clearRect(0, 0, cw, ch);
        sctx.drawImage(ctx.canvas, cx0, cy0, cw, ch, 0, 0, cw, ch);
        ctx.filter = `blur(${px}px)`;
        ctx.drawImage(s, 0, 0, cw, ch, cx0, cy0, cw, ch);
        ctx.filter = 'none';
      }
    }
    ctx.restore();
  }
}

/** The last picture drawn, shown again if the next frame is not ready yet (instead of a black flash). */
let lastPicture: HTMLCanvasElement | null = null;
function rememberPicture(src: HTMLCanvasElement, w: number, h: number) {
  if (!lastPicture) lastPicture = document.createElement('canvas');
  if (lastPicture.width !== w) lastPicture.width = w;
  if (lastPicture.height !== h) lastPicture.height = h;
  lastPicture.getContext('2d')?.drawImage(src, 0, 0);
}

/** Two full-frame layers for the clips on either side of a transition. */
const transitionLayers: HTMLCanvasElement[] = [];
function transitionLayer(i: number, w: number, h: number): CanvasRenderingContext2D | null {
  let c = transitionLayers[i];
  if (!c) {
    c = document.createElement('canvas');
    transitionLayers[i] = c;
  }
  if (c.width !== w) c.width = w;
  if (c.height !== h) c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.filter = 'none';
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, h);
  return ctx;
}

type StageTool = 'move' | 'crop' | 'blur';

const CROP_RATIOS: { id: string; label: string; ratio: number | null }[] = [
  { id: 'free', label: 'Free', ratio: null },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
  { id: '4:5', label: '4:5', ratio: 4 / 5 },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
];

const HANDLES: { id: RectHandle; className: string; cursor: string }[] = [
  { id: 'nw', className: 'left-0 top-0 -translate-x-1/2 -translate-y-1/2', cursor: 'nwse-resize' },
  { id: 'n', className: 'left-1/2 top-0 -translate-x-1/2 -translate-y-1/2', cursor: 'ns-resize' },
  { id: 'ne', className: 'right-0 top-0 translate-x-1/2 -translate-y-1/2', cursor: 'nesw-resize' },
  { id: 'e', className: 'right-0 top-1/2 translate-x-1/2 -translate-y-1/2', cursor: 'ew-resize' },
  { id: 'se', className: 'right-0 bottom-0 translate-x-1/2 translate-y-1/2', cursor: 'nwse-resize' },
  { id: 's', className: 'left-1/2 bottom-0 -translate-x-1/2 translate-y-1/2', cursor: 'ns-resize' },
  { id: 'sw', className: 'left-0 bottom-0 -translate-x-1/2 translate-y-1/2', cursor: 'nesw-resize' },
  { id: 'w', className: 'left-0 top-1/2 -translate-x-1/2 -translate-y-1/2', cursor: 'ew-resize' },
];

function newBlurId(): string {
  return `blur-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/* ------------------------------------------------------------------ */
/* Overlay drawing helpers                                              */
/* ------------------------------------------------------------------ */

let noiseTile: HTMLCanvasElement | null = null;
let glowCanvas: HTMLCanvasElement | null = null;

function getNoiseTile(): HTMLCanvasElement {
  if (!noiseTile) {
    const size = 192;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const x = c.getContext('2d')!;
    const img = x.createImageData(size, size);
    for (let i = 0; i < size * size; i++) {
      const v = Math.floor(Math.random() * 256);
      img.data[i * 4] = v;
      img.data[i * 4 + 1] = v;
      img.data[i * 4 + 2] = v;
      img.data[i * 4 + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    noiseTile = c;
  }
  return noiseTile;
}

const TINT_RGB: Record<string, string> = {
  warm: '255, 150, 60',
  cool: '60, 130, 255',
  rose: '255, 80, 140',
};

let filterScratch: HTMLCanvasElement | null = null;

/** Colour filter and adjustments: the picture redrawn through a canvas filter, then colour layers and lifted blacks. */
function drawFilter(ctx: CanvasRenderingContext2D, W: number, H: number, ov: OverlayConfig) {
  const recipe = filterRecipe(ov);
  if (isNeutralRecipe(recipe)) return;
  const css = cssFilterString(recipe);
  if (css !== 'none') {
    if (!filterScratch) filterScratch = document.createElement('canvas');
    if (filterScratch.width !== W) filterScratch.width = W;
    if (filterScratch.height !== H) filterScratch.height = H;
    const sctx = filterScratch.getContext('2d');
    if (sctx) {
      sctx.clearRect(0, 0, W, H);
      sctx.drawImage(ctx.canvas, 0, 0, W, H, 0, 0, W, H);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'copy';
      ctx.filter = css;
      ctx.drawImage(filterScratch, 0, 0);
      ctx.restore();
    }
  }
  ctx.save();
  for (const layer of recipe.layers) {
    ctx.globalCompositeOperation = layer.mode;
    ctx.globalAlpha = Math.min(1, layer.alpha);
    ctx.fillStyle = `rgb(${layer.rgb.join(',')})`;
    ctx.fillRect(0, 0, W, H);
  }
  if (recipe.fade > 0.005) {
    // Lifted blacks: nothing gets darker than this grey
    const v = Math.round(255 * recipe.fade);
    ctx.globalCompositeOperation = 'lighten';
    ctx.globalAlpha = 1;
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
}

const HEART_COLORS = ['#ff4d6d', '#ff8fab', '#ffffff'];
const BOKEH_COLORS = ['255, 214, 150', '255, 170, 120', '200, 220, 255'];

/** Snow, rain, hearts, sparkles, bokeh or film dust at time t (positions from particleAt, so every frame is reproducible). */
function drawParticles(ctx: CanvasRenderingContext2D, W: number, H: number, t: number, kind: ParticleKind, amount: number) {
  const count = particleCount(kind, amount);
  if (!count) return;
  const short = Math.min(W, H);
  ctx.save();
  for (let i = 0; i < count; i++) {
    const p = particleAt(kind, i, t);
    if (p.alpha <= 0.01) continue;
    const x = p.x * W;
    const y = p.y * H;
    const r = p.size * short;
    ctx.globalAlpha = Math.min(1, p.alpha);
    switch (kind) {
      case 'snow': {
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
        break;
      }
      case 'rain': {
        ctx.strokeStyle = 'rgba(210,225,255,1)';
        ctx.lineWidth = Math.max(1, short / 900);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - r * Math.sin(p.rotation), y - r);
        ctx.stroke();
        break;
      }
      case 'hearts': {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = HEART_COLORS[p.hue % HEART_COLORS.length];
        ctx.shadowColor = 'rgba(255,60,110,0.6)';
        ctx.shadowBlur = r * 0.6;
        ctx.beginPath();
        ctx.moveTo(0, r * 0.35);
        ctx.bezierCurveTo(-r, -r * 0.35, -r * 0.45, -r * 1.05, 0, -r * 0.45);
        ctx.bezierCurveTo(r * 0.45, -r * 1.05, r, -r * 0.35, 0, r * 0.35);
        ctx.fill();
        ctx.restore();
        break;
      }
      case 'sparkles': {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = '#fffbe8';
        ctx.shadowColor = 'rgba(255,240,180,0.9)';
        ctx.shadowBlur = r * 1.5;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const len = k % 2 === 0 ? r : r * 0.22;
          const a = (k / 8) * Math.PI * 2;
          ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        break;
      }
      case 'bokeh': {
        ctx.globalCompositeOperation = 'screen';
        const rgb = BOKEH_COLORS[p.hue % BOKEH_COLORS.length];
        const g = ctx.createRadialGradient(x, y, r * 0.2, x, y, r);
        g.addColorStop(0, `rgba(${rgb},0.9)`);
        g.addColorStop(0.75, `rgba(${rgb},0.55)`);
        g.addColorStop(1, `rgba(${rgb},0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
        break;
      }
      case 'dust': {
        ctx.fillStyle = 'rgba(20,16,10,1)';
        ctx.strokeStyle = 'rgba(235,230,215,1)';
        if (p.hue === 1) {
          // A thin vertical scratch
          ctx.lineWidth = Math.max(1, short / 1100);
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x + Math.sin(p.rotation) * short * 0.02, H);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.ellipse(x, y, r, r * 0.6, p.rotation, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
    }
  }
  ctx.restore();
}

/** Camcorder viewfinder (REC dot, timecode, corner marks) or a film strip down both sides. */
function drawFrameOverlay(ctx: CanvasRenderingContext2D, W: number, H: number, t: number, scale: number, ov: OverlayConfig) {
  if (ov.frameOverlay === 'rec') {
    const m = Math.round(46 * scale);
    const len = Math.round(70 * scale);
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = Math.max(2, Math.round(4 * scale));
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 4 * scale;
    const corner = (x: number, y: number, dx: number, dy: number) => {
      ctx.beginPath();
      ctx.moveTo(x + dx * len, y);
      ctx.lineTo(x, y);
      ctx.lineTo(x, y + dy * len);
      ctx.stroke();
    };
    corner(m, m, 1, 1);
    corner(W - m, m, -1, 1);
    corner(m, H - m, 1, -1);
    corner(W - m, H - m, -1, -1);
    const fs = Math.round(34 * scale);
    ctx.font = `700 ${fs}px "JetBrains Mono", monospace`;
    ctx.textBaseline = 'middle';
    const y = m + len * 0.55;
    if (recDotOn(t)) {
      ctx.fillStyle = '#ff2d2d';
      ctx.beginPath();
      ctx.arc(m + len * 0.45, y, fs * 0.34, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.fillText('REC', m + len * 0.45 + fs * 0.6, y);
    ctx.textAlign = 'right';
    ctx.font = `600 ${Math.round(fs * 0.8)}px "JetBrains Mono", monospace`;
    ctx.fillText(recTimecode(t), W - m - len * 0.3, H - m - len * 0.5);
    // Battery
    const bw = fs * 1.5;
    const bh = fs * 0.75;
    const bx = W - m - len * 0.3 - bw;
    ctx.lineWidth = Math.max(1.5, 2.5 * scale);
    ctx.strokeRect(bx, y - bh / 2, bw, bh);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(bx + bw, y - bh / 4, bh * 0.18, bh / 2);
    ctx.fillRect(bx + 3 * scale, y - bh / 2 + 3 * scale, (bw - 6 * scale) * 0.7, bh - 6 * scale);
    ctx.restore();
  } else if (ov.frameOverlay === 'film') {
    const strip = Math.round(Math.min(W, H) * 0.075);
    const holeW = strip * 0.5;
    const holeH = strip * 0.36;
    const gap = strip * 0.72;
    // The holes run along as if the film were moving
    const offset = (t * gap * 6) % gap;
    ctx.save();
    ctx.fillStyle = '#0b0b0b';
    ctx.fillRect(0, 0, strip, H);
    ctx.fillRect(W - strip, 0, strip, H);
    ctx.fillStyle = 'rgba(238,232,215,0.92)';
    for (let y = -gap + offset; y < H + gap; y += gap) {
      for (const x of [(strip - holeW) / 2, W - strip + (strip - holeW) / 2]) {
        ctx.beginPath();
        ctx.roundRect(x, y, holeW, holeH, holeH * 0.25);
        ctx.fill();
      }
    }
    ctx.restore();
  }
}

/** Filter, tint, glow, light leaks, moving overlay, grain, vignette, cinema bars and frame, drawn over the picture. */
export function drawVideoEffects(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  t: number,
  scale: number,
  ov: OverlayConfig
) {
  drawFilter(ctx, W, H, ov);

  // Color tint
  if (ov.tint !== 'none' && ov.tintAmount > 0.01) {
    ctx.save();
    if (ov.tint === 'mono' || ov.tint === 'sepia') {
      ctx.globalCompositeOperation = 'saturation';
      ctx.globalAlpha = Math.min(1, ov.tint === 'mono' ? ov.tintAmount * 1.4 : ov.tintAmount * 1.6);
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, W, H);
      if (ov.tint === 'sepia') {
        ctx.globalCompositeOperation = 'multiply';
        ctx.globalAlpha = Math.min(1, ov.tintAmount * 1.2);
        ctx.fillStyle = 'rgb(214, 170, 118)';
        ctx.fillRect(0, 0, W, H);
      }
    } else {
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = Math.min(1, ov.tintAmount);
      ctx.fillStyle = `rgb(${TINT_RGB[ov.tint] || TINT_RGB.warm})`;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
  }

  // Soft glow: blur a small copy of the frame and add it back on top
  if (ov.glow > 0.01) {
    const gw = Math.max(64, Math.round(W / 4));
    const gh = Math.max(64, Math.round(H / 4));
    if (!glowCanvas) glowCanvas = document.createElement('canvas');
    if (glowCanvas.width !== gw || glowCanvas.height !== gh) {
      glowCanvas.width = gw;
      glowCanvas.height = gh;
    }
    const gctx = glowCanvas.getContext('2d');
    if (gctx) {
      gctx.clearRect(0, 0, gw, gh);
      gctx.filter = `blur(${Math.max(4, Math.round(10 * scale))}px) contrast(1.35) brightness(0.95)`;
      gctx.drawImage(ctx.canvas, 0, 0, gw, gh);
      gctx.filter = 'none';
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = Math.min(1, ov.glow * 0.8);
      ctx.drawImage(glowCanvas, 0, 0, W, H);
      ctx.restore();
    }
  }

  // Warm light leaks drifting across the frame
  if (ov.lightLeaks > 0.01) {
    const colors = ['255, 120, 40', '255, 60, 120', '255, 200, 90'];
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    colors.forEach((rgb, i) => {
      const cx = W * (0.5 + 0.5 * Math.sin(t * 0.33 + i * 2.1));
      const cy = H * (0.35 + 0.35 * Math.cos(t * 0.27 + i * 1.3));
      const radius = Math.max(W, H) * (0.45 + 0.1 * Math.sin(t * 0.5 + i));
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
      grad.addColorStop(0, `rgba(${rgb}, ${(ov.lightLeaks * 0.5).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${rgb}, 0)`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
    });
    ctx.restore();
  }

  drawParticles(ctx, W, H, t, ov.particles, ov.particleAmount);

  // Film grain
  if (ov.grain > 0.01) {
    const frame = Math.floor(t * 24);
    const ox = (frame * 53) % 192;
    const oy = (frame * 97) % 192;
    const pattern = ctx.createPattern(getNoiseTile(), 'repeat');
    if (pattern) {
      ctx.save();
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = Math.min(1, ov.grain * 0.45);
      ctx.translate(-ox, -oy);
      ctx.fillStyle = pattern;
      ctx.fillRect(ox, oy, W, H);
      ctx.restore();
    }
  }

  // Dark edges
  if (ov.vignette > 0.01) {
    const vig = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.72);
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(1, `rgba(0, 0, 0, ${Math.min(0.9, ov.vignette * 0.9).toFixed(3)})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);
  }

  // Cinema bars
  if (ov.letterbox > 0.005) {
    const bar = Math.round(H * Math.min(0.2, ov.letterbox));
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, W, bar);
    ctx.fillRect(0, H - bar, W, bar);
  }

  if (ov.frameOverlay && ov.frameOverlay !== 'none') drawFrameOverlay(ctx, W, H, t, scale, ov);
}

function drawProgressBar(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  t: number,
  duration: number,
  scale: number,
  ov: OverlayConfig,
  insideFrame: boolean
) {
  const th = Math.max(2, Math.round(ov.progressThickness * scale));
  const margin = insideFrame ? Math.round(30 * scale) : 0;
  const barW = W - margin * 2;
  const y = ov.progressPosition === 'top' ? margin : H - margin - th;
  const ratio = Math.min(1, Math.max(0, t / Math.max(0.1, duration)));
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
  ctx.fillRect(margin, y, barW, th);
  ctx.fillStyle = ov.progressColor;
  ctx.fillRect(margin, y, barW * ratio, th);
  ctx.restore();
}

function drawTitleCard(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  t: number,
  scale: number,
  ov: OverlayConfig,
  fontFamily: string,
  transparentMode: boolean,
  duration: number
) {
  const pose = titlePoseAt(t, titleEnd(ov, duration), ov.titleStart ?? 0);
  if (!pose) return;
  const { alpha, settle } = pose;
  const lerp = (a: number, b: number) => a + (b - a) * settle;
  const title = ov.titleText.trim();
  const sub = ov.titleSubtext.trim();

  ctx.save();
  // The picture is dimmed only while the title is the big card (unless a custom rectangle bar is used or settling)
  if (!transparentMode && settle < 1 && !ov.titleBar) {
    ctx.fillStyle = `rgba(0, 0, 0, ${(0.55 * alpha * (1 - settle)).toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const maxW = W * 0.84;
  const titleSize = Math.round(lerp(76, 50) * scale);
  const subSize = Math.round(lerp(34, 26) * scale);
  const font = `"${fontFamily || 'Noto Nastaliq Urdu'}", "Noto Nastaliq Urdu", "Plus Jakarta Sans", serif`;

  ctx.font = `700 ${titleSize}px ${font}`;
  const textW = Math.min(maxW, ctx.measureText(title).width);
  let subW = 0;
  if (sub) {
    ctx.font = `600 ${subSize}px ${font}`;
    subW = Math.min(maxW, ctx.measureText(sub).width);
    ctx.font = `700 ${titleSize}px ${font}`;
  }

  const padX = (ov.titleBarPadding ?? 28) * scale;
  const boxW = Math.min(W * 0.94, Math.max(textW, subW) + padX * 2);
  const edgeMargin = Math.max(12 * scale, W * 0.03);
  const wantX = W * (ov.titlePositionX ?? 0.5);
  const cx = clampCenter(wantX, boxW, W, edgeMargin);

  // Vertical position: use custom titlePositionY if set, otherwise default 0.42 intro -> 0.18 header
  const enterOffset = pose.enter * 24 * scale * (1 - settle);
  const rawY =
    ov.titlePositionY !== undefined
      ? H * ov.titlePositionY + enterOffset
      : lerp(H * 0.42 + pose.enter * 24 * scale, H * 0.18);
  const topOffset = titleSize * 0.85;
  const bottomOffset = titleSize * 0.85 + (sub ? subSize * 1.45 : 0);
  const boxH = topOffset + bottomOffset;
  const cy = Math.min(H - edgeMargin - bottomOffset, Math.max(edgeMargin + topOffset, rawY));

  // Rectangle bar behind/underneath the title text (either explicit titleBar or default header band when settled)
  const showBar = ov.titleBar || settle > 0;
  if (showBar) {
    const barAlpha = ov.titleBar ? alpha : alpha * settle;
    const barColor = ov.titleBar ? ov.titleBarColor || '#000000' : '#000000';
    const barOpacity = ov.titleBar ? ov.titleBarOpacity ?? 0.72 : 0.45;
    const barRadius = (ov.titleBar ? ov.titleBarRadius ?? 8 : 18) * scale;
    const top = cy - topOffset;
    ctx.globalAlpha = barAlpha;
    ctx.fillStyle = hexToRgba(barColor, barOpacity);
    ctx.beginPath();
    ctx.roundRect(cx - boxW / 2, top, boxW, boxH, barRadius);
    ctx.fill();
  }

  ctx.globalAlpha = alpha;
  ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
  ctx.shadowBlur = 18 * scale;
  ctx.fillStyle = ov.titleColor || ov.captionColor;
  ctx.fillText(title, cx, cy, maxW);

  ctx.shadowBlur = 0;
  const accent = ov.titleAccentColor || ov.accentColor;
  ctx.fillStyle = accent;
  const lineW = textW * pose.underline;
  ctx.fillRect(cx - lineW / 2, cy + titleSize * 0.75, lineW, Math.max(3, lerp(5, 4) * scale));

  if (sub) {
    ctx.font = `600 ${subSize}px ${font}`;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
    ctx.shadowBlur = 10 * scale;
    ctx.fillStyle = accent;
    ctx.fillText(sub, cx, cy + titleSize * 0.75 + subSize * 1.15, maxW);
  }
  ctx.restore();
}

interface VideoStageCompositorProps {
  projectId: string;
  project: CaptionsProject;
  currentTime: number;
  isPlaying: boolean;
  onTimeUpdate: (t: number) => void;
  onTogglePlay: () => void;
  onUpdateVideoMeta?: (patch: Partial<VideoMetadata>) => void;
  /** Used when the captions are dragged on the stage. */
  onUpdateStyle?: (patch: Partial<StyleConfig>) => void;
  /** Moves captions: one caption's own spot, or the shared spot for all (one undo step). */
  onUpdateCaptionPlacement?: (patch: { style?: Partial<StyleConfig>; captions?: Caption[]; customCaptions?: Caption[] }) => void;
  sampleType?: 'reference-punjabi' | 'clean-ghazal' | 'noisy-street';
  onExportBrowserVideo?: (blobUrl: string, mode: 'composite' | 'overlay') => void;
  /** Start an export from outside (e.g. the Export step). A new nonce starts a new export. */
  /** `batch` = aspect ratios to save one after the other (MP4, frame by frame); the project's own shape is put back after. */
  exportRequest?: { nonce: number; mode: 'composite' | 'overlay'; format: 'mp4' | 'webm'; batch?: string[]; quality?: ExportQuality; fps?: ExportFps };
  onExportStateChange?: (state: { recording: boolean; converting: boolean; error?: string; progress?: number; phase?: string }) => void;
  seekRequest?: { time: number; token: number } | null;
  /** Context-aware navigation to studio tabs */
  onSelectTarget?: (target: 'captions' | 'templates' | 'style' | 'effects' | 'emojis' | 'media') => void;
  /** Focus view (F): the video takes the whole workspace. */
  focusMode?: boolean;
  /** A new number opens the Blur tool (the timeline's "+ Blur area"). */
  blurToolRequest?: number;
  onToggleFocus?: () => void;
}

const ASPECT_CHOICES: { id: AspectRatioPreset; label: string; hint: string }[] = [
  { id: 'original', label: 'Original', hint: '' },
  { id: '9:16', label: '9:16', hint: 'Tall: TikTok, Reels, Shorts' },
  { id: '4:5', label: '4:5', hint: 'Portrait: Instagram feed' },
  { id: '1:1', label: '1:1', hint: 'Square' },
  { id: '16:9', label: '16:9', hint: 'Wide: YouTube' },
];

function formatStageClock(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const minutes = Math.floor(safe / 60);
  return `${minutes}:${(safe - minutes * 60).toFixed(1).padStart(4, '0')}`;
}

export const VideoStageCompositor: React.FC<VideoStageCompositorProps> = ({
  projectId,
  project,
  currentTime,
  isPlaying,
  onTimeUpdate,
  onTogglePlay,
  onUpdateVideoMeta,
  onUpdateStyle,
  onUpdateCaptionPlacement,
  sampleType,
  onExportBrowserVideo,
  exportRequest,
  onExportStateChange,
  seekRequest,
  onSelectTarget,
  focusMode,
  onToggleFocus,
  blurToolRequest,
}) => {
  const exportFormatRef = useRef<'mp4' | 'webm'>('webm');
  const exportFpsRef = useRef<ExportFps>(EXPORT_FPS);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const lastTickRef = useRef<number>(performance.now());
  const dragStateRef = useRef<{ startX: number; startY: number; initPanX: number; initPanY: number } | null>(null);
  /** Dragging the captions, emojis, or the credit line (each has its own spot). */
  const captionDragRef = useRef<
    { target: 'caption' | 'custom' | 'emoji' | 'credit' | 'logo'; captionId?: string | null; startX: number; startY: number; initX: number; initY: number } | null
  >(null);
  /** Where the caption was last drawn, in frame pixels, for dragging it. */
  const captionBoxRef = useRef<FrameRect | null>(null);
  /** Which caption the preview is showing (the one a drag moves). */
  const shownCaptionIdRef = useRef<string | null>(null);
  /** Where the custom caption was last drawn, in frame pixels, for dragging it. */
  const customBoxRef = useRef<FrameRect | null>(null);
  const shownCustomIdRef = useRef<string | null>(null);
  /** Where the emoji cluster was last drawn, in frame pixels, for dragging it. */
  const emojiBoxRef = useRef<FrameRect | null>(null);
  /** Where the credit line was last drawn, in frame pixels. */
  const creditBoxRef = useRef<FrameRect | null>(null);
  /** Where the uploaded brand logo was last drawn, in frame pixels, for dragging it. */
  const logoBoxRef = useRef<FrameRect | null>(null);
  const logoImgRef = useRef<{ url: string; img: HTMLImageElement; ready: boolean } | null>(null);
  const captionOutlineRef = useRef<HTMLDivElement | null>(null);
  /** What the pointer is over: the captions, custom caption, emojis, the credit line, the logo, or neither. */
  const captionHoverRef = useRef<'caption' | 'custom' | 'emoji' | 'credit' | 'logo' | null>(null);
  /** Moving or resizing a crop or blur box: what was grabbed and where it started. */
  const boxDragRef = useRef<
    | {
        kind: 'crop' | 'blur' | 'draw';
        handle: RectHandle;
        id?: string;
        startX: number;
        startY: number;
        /** The pointer's spot on the picture (fractions) when the drag began. Moves are measured
         *  against this, not against screen pixels, so the box stays under the pointer even if the
         *  stage changes size while dragging. */
        startPic: { x: number; y: number };
        start: FrameRect;
        moved: boolean;
      }
    | null
  >(null);
  /** True while a crop/blur box is being drawn or dragged; the blur toolbar holds still meanwhile. */
  const [boxDragging, setBoxDragging] = useState<boolean>(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  /** Set by Cancel while a frame-by-frame save runs. */
  const exportCancelRef = useRef<boolean>(false);
  /** How the last frame-by-frame save ended (a batch export stops on anything but 'ok'). */
  const exportOutcomeRef = useRef<'ok' | 'error' | 'cancelled'>('error');
  /** "Video 2 of 3 (1:1): " while a batch export runs. */
  const batchPhasePrefixRef = useRef<string>('');
  const renderWaitersRef = useRef<(() => void)[]>([]);
  const frameExportRef = useRef<(fileName?: string, opts?: { quality?: ExportQuality; fps?: ExportFps }) => Promise<boolean>>(async () => false);
  /** Progress of a frame-by-frame save (null when none is running). */
  const [frameExport, setFrameExport] = useState<{ progress: number; phase: string } | null>(null);
  const recordStopTimerRef = useRef<number | null>(null);
  const recordFrameRef = useRef<((time: number) => void) | null>(null);
  const playingRef = useRef(isPlaying);
  playingRef.current = isPlaying;
  const exportUrlsRef = useRef<Set<string>>(new Set());

  const [overlayOnlyPreview, setOverlayOnlyPreview] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [framingOpen, setFramingOpen] = useState<boolean>(false);
  const [stageMenuOpen, setStageMenuOpen] = useState<boolean>(false);
  const [stageTool, setStageTool] = useState<StageTool>('move');
  const [allCaptionsSelected, setAllCaptionsSelected] = useState(false);
  const [cropDraft, setCropDraft] = useState<FrameRect>(FULL_RECT);
  const [cropRatioId, setCropRatioId] = useState<string>('free');
  const [selectedBlurId, setSelectedBlurId] = useState<string | null>(null);
  const [captionHover, setCaptionHover] = useState<'caption' | 'custom' | 'emoji' | 'credit' | 'logo' | null>(null);
  const [captionGuides, setCaptionGuides] = useState<{ v: boolean; h: boolean } | null>(null);
  // Bumped when the hidden video has a new picture ready, so a paused stage redraws after a seek.
  const [frameTick, setFrameTick] = useState<number>(0);
  const stageRootRef = useRef<HTMLDivElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [showSafeZones, setShowSafeZones] = useState<boolean>(false);
  const [safeZoneChoice, setSafeZoneChoice] = useState<SafeZonePlatform | null>(readSafeZoneChoice);
  /** Ids of the covered zones the caption on screen runs into ("" = none). */
  const [safeZoneHits, setSafeZoneHits] = useState<string>('');

  useEffect(() => {
    setAllCaptionsSelected(false);
  }, [projectId]);

  useEffect(() => {
    const onChange = () => setIsFullscreen(document.fullscreenElement === stageRootRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  // Load uploaded brand logo image so it draws synchronously on the canvas stage & export
  useEffect(() => {
    const url = project.style.logoUrl?.trim();
    if (!url) {
      logoImgRef.current = null;
      return;
    }
    if (logoImgRef.current?.url === url) return;
    const img = new Image();
    const entry = { url, img, ready: false };
    logoImgRef.current = entry;
    img.onload = () => {
      entry.ready = true;
      setFrameTick((n) => n + 1);
    };
    img.onerror = () => {
      if (logoImgRef.current === entry) logoImgRef.current = null;
    };
    img.src = url;
  }, [project.style.logoUrl]);

  const toggleFullscreen = () => {
    const el = stageRootRef.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void el.requestFullscreen?.().catch(() => {});
  };
  const [isRecordingBrowser, setIsRecordingBrowser] = useState<boolean>(false);
  const [recordingMode, setRecordingMode] = useState<'composite' | 'overlay'>('composite');

  useEffect(() => {
    const urls = exportUrlsRef.current;
    return () => {
      for (const url of urls) URL.revokeObjectURL(url);
      urls.clear();
    };
  }, []);

  const { video, style } = project;
  const ov = resolveOverlay(style);
  const activeCaption = project.layers?.captions?.hidden
    ? undefined
    : project.captions.find((c) => currentTime >= c.start && currentTime <= c.end);
  // Latest values for the batch export, which changes the shape and then waits for the new render
  const videoNowRef = useRef(video);
  videoNowRef.current = video;
  const updateMetaRef = useRef(onUpdateVideoMeta);
  updateMetaRef.current = onUpdateVideoMeta;
  useEffect(() => {
    const waiters = renderWaitersRef.current.splice(0);
    waiters.forEach((resolve) => resolve());
  });
  const fitMode: VideoFitMode = video.fitMode || 'contain';
  const zoom = video.zoom ?? 1;
  const panX = video.panX ?? 0;
  const panY = video.panY ?? 0;
  const blurPadding = video.blurPadding ?? true;
  const cropEditing = stageTool === 'crop';
  const savedCrop = isFullCrop(video.crop) ? FULL_RECT : sanitizeCrop(video.crop);
  const blurRegions = video.blurRegions ?? [];
  const blurAll = video.blurAll ?? 0;
  const nativeW = video.nativeWidth || video.width || 1280;
  const nativeH = video.nativeHeight || video.height || 720;

  // Determine active canvas dimensions: "original" uses the video's own size (only the cropped part,
  // except while the crop box is being edited so the whole picture can be seen)
  const dims =
    video.aspect === 'original'
      ? cropEditing
        ? { width: nativeW, height: nativeH }
        : croppedSize(nativeW, nativeH, savedCrop)
      : ASPECT_DIMENSIONS[video.aspect] || ASPECT_DIMENSIONS['9:16'];

  // Detect the uploaded video's real size when it loads
  const handleMainMetadata = (vid: HTMLVideoElement) => {
    if (!vid.videoWidth || !vid.videoHeight) return;
    if (vid.videoWidth !== video.nativeWidth || vid.videoHeight !== video.nativeHeight) {
      onUpdateVideoMeta?.({
        nativeWidth: vid.videoWidth,
        nativeHeight: vid.videoHeight,
        ...(video.aspect === 'original' ? croppedSize(vid.videoWidth, vid.videoHeight, savedCrop) : {}),
      });
    }
  };

  // Plays every clip, picture, voice-over and music piece, and mixes their sound
  const engine = useMediaEngine(project, {
    previewMuted: isMuted,
    onFrameReady: () => setFrameTick((n) => n + 1),
    onMainMetadata: handleMainMetadata,
  });

  /** Size of the picture showing at the playhead. */
  const pictureSize = () => {
    const v = engine.visualAt(currentTime);
    return { srcW: v?.width || nativeW, srcH: v?.height || nativeH, visual: v };
  };

  const duration = video.duration || 42.0;

  /** Gentle slow zoom (1.00x -> 1.08x) across the active clip [clip.start, clipEnd] (or [0, duration]). */
  const kenBurnsZoomAt = (t: number, clip?: VideoClip | null): number => {
    if (!ov.kenBurns) return 1;
    const targetClip = clip ?? clipAt(engine.videoClips, t);
    const start = targetClip ? targetClip.start : 0;
    const end = targetClip ? clipEnd(targetClip) : duration;
    const span = Math.max(0.01, end - start);
    const p = Math.max(0, Math.min(1, (t - start) / span));
    return 1 + 0.08 * p;
  };

  /**
   * Where the picture lands on the frame. While cropping, the whole picture is fitted. With an
   * auto-reframe track for the picture's file, its focus at that second of the file is centred and
   * the manual pan is added on top.
   */
  const currentVideoBox = (
    srcW: number,
    srcH: number,
    at?: Pick<Visual, 'mediaId' | 'mediaTime'> | null,
    t = currentTime,
    clip?: VideoClip | null,
    frameSize: { width: number; height: number } = dims
  ): VideoBox => {
    if (cropEditing) {
      return computeVideoBox({ frameW: frameSize.width, frameH: frameSize.height, srcW, srcH, crop: FULL_RECT, fitMode: 'contain', zoom: 1, panX: 0, panY: 0 });
    }
    const kbZoom = zoom * kenBurnsZoomAt(t, clip);
    const base = { frameW: frameSize.width, frameH: frameSize.height, srcW, srcH, crop: savedCrop, fitMode, zoom: kbZoom, panX, panY };
    const track = reframeTrackFor(video.reframe, at?.mediaId);
    const key = track ? trackAt(track, at?.mediaTime ?? 0) : null;
    return computeVideoBox({ ...base, ...reframedFraming(base, key) });
  };

  // Auto-reframe (follow the face when the frame shape differs from the footage) and "Follow face" blur areas
  const faces = useAutoReframe({
    clips: engine.videoClips,
    media: engine.media,
    video,
    duration,
    frameFor: (aspect) => (aspect === 'original' ? { width: nativeW, height: nativeH } : ASPECT_DIMENSIONS[aspect]),
    onUpdateVideoMeta,
  });
  const reframeTracks = video.reframe?.tracks ?? {};
  const hasReframe = Object.keys(reframeTracks).length > 0;
  const reframeOn = hasReframe && video.reframe?.enabled !== false;
  /** Whether the track is used for the current shape (Fill and a different shape). */
  const reframeApplies =
    reframeOn &&
    shouldReframe({ frameW: dims.width, frameH: dims.height, srcW: nativeW, srcH: nativeH, crop: savedCrop, fitMode });

  // While paused, show the right frame of the right clip; when playing starts, start the sound mix
  useEffect(() => {
    if (isPlaying) engine.ensureAudio();
    else engine.sync(currentTime, false);
  }, [currentTime, isPlaying, project, isMuted, engine.sync, engine.ensureAudio]);

  const [fontReadyTick, setFontReadyTick] = useState(0);

  // Load custom font into document.fonts if configured, or load bundled font so canvas renders immediately
  useEffect(() => {
    let cancelled = false;
    const { customFontUrl, fontFamily } = project.style;
    const font = fontFamily || 'Noto Nastaliq Urdu';

    if (customFontUrl && fontFamily) {
      try {
        const face = new FontFace(fontFamily, `url("${customFontUrl}")`);
        face.load().then((loaded) => {
          document.fonts.add(loaded);
          if (!cancelled) setFontReadyTick((t) => t + 1);
        }).catch(() => {});
      } catch {}
    } else {
      document.fonts?.load(`600 48px "${font}"`, 'یہ ایک خوبصورت اردو فونٹ ہے').then(() => {
        if (!cancelled) setFontReadyTick((t) => t + 1);
      }).catch(() => {});
    }

    return () => {
      cancelled = true;
    };
  }, [project.style.customFontUrl, project.style.fontFamily]);

  // Latest playhead time from the props, read by the play loop to notice seeks while playing
  const playheadRef = useRef(currentTime);
  playheadRef.current = Number(currentTime.toFixed(3));

  const lastHandledSeek = useRef<number>(0);
  const seekTargetRef = useRef<number | null>(null);

  useEffect(() => {
    if (!seekRequest || seekRequest.token === lastHandledSeek.current) return;
    lastHandledSeek.current = seekRequest.token;
    seekTargetRef.current = seekRequest.time;
    engine.sync(seekRequest.time, isPlaying, true);
  }, [seekRequest, isPlaying, engine.sync]);

  useEffect(() => {
    if (!isPlaying) {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      return;
    }

    lastTickRef.current = performance.now();
    let currentLocalTime = currentTime;
    // Times this loop reported recently. A playhead time that is not one of them was set from
    // outside (a click on the timeline, the slider, the arrow keys), so playback jumps there.
    const recent: number[] = [Number(currentTime.toFixed(3))];

    let timer: number | undefined;
    const queueFrame = () => {
      if (recordFrameRef.current) {
        const interval = 1_000 / exportFpsRef.current;
        const delay = Math.max(0, interval - (performance.now() - lastTickRef.current));
        timer = window.setTimeout(() => step(performance.now()), delay);
      } else {
        animFrameRef.current = requestAnimationFrame(step);
      }
    };
    const step = (now: number) => {
      const dt = (now - lastTickRef.current) / 1000;
      lastTickRef.current = now;

      // Handle direct seek requests (e.g. from timeline or scrubber clicks)
      if (seekTargetRef.current !== null) {
        currentLocalTime = Math.max(0, Math.min(seekTargetRef.current, duration));
        seekTargetRef.current = null;
        recent.length = 0;
        recent.push(Number(currentLocalTime.toFixed(3)));
        engine.sync(currentLocalTime, true, true);
        queueFrame();
        return;
      }

      const outside = playheadRef.current;
      if (!recent.includes(outside)) {
        // Only jump if it's a significant outside change (not just batched frame lag <= 0.4s)
        if (Math.abs(outside - currentLocalTime) > 0.4) {
          currentLocalTime = Math.max(0, Math.min(outside, duration));
          recent.length = 0;
          recent.push(outside);
          engine.sync(currentLocalTime, true, true);
          queueFrame();
          return;
        }
      }

      // Follow the media clock when available and use elapsed time between clips.
      const next = currentLocalTime + Math.min(dt, 0.25);
      currentLocalTime = engine.clockFrom(next, currentLocalTime) ?? next;

      if (currentLocalTime >= duration) {
        if (recorderRef.current?.state === 'recording') {
          recorderRef.current.stop();
          engine.pauseAll();
          onTimeUpdate(duration);
          return;
        }
        currentLocalTime = 0;
      }
      engine.sync(currentLocalTime, true);
      recordFrameRef.current?.(currentLocalTime);

      const reported = Number(currentLocalTime.toFixed(3));
      recent.push(reported);
      if (recent.length > 30) recent.shift();
      onTimeUpdate(reported);
      queueFrame();
    };

    queueFrame();
    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [isPlaying, duration, onTimeUpdate, engine.clockFrom, engine.sync, engine.pauseAll]);

  const renderFrame = useCallback(
    (ctx: CanvasRenderingContext2D, t: number, transparentMode: boolean, source?: FrameSource) => {
      const pictures: FrameSource = source ?? engine;
      const W = ctx.canvas?.width || dims.width;
      const H = ctx.canvas?.height || dims.height;
      // Scale typography & UI chrome relative to shorter dimension so both 16:9 and 9:16 look balanced
      const refDim = Math.min(W, H);
      const scale = refDim / 1080;
      const { style, captions, emojiSegments } = project;

      ctx.clearRect(0, 0, W, H);

      // 1. Background Video or Sample Backdrop
      if (!transparentMode) {
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, W, H);

        /** One picture with its framing, blurred bars and blur areas. */
        const drawPicture = (target: CanvasRenderingContext2D, visual: Visual, clipOverride?: VideoClip | null) => {
          const vid = visual.source;
          const srcW = visual.width || W;
          const srcH = visual.height || H;
          const box = currentVideoBox(srcW, srcH, visual, t, clipOverride, { width: W, height: H });
          const srcRatio = box.sw / box.sh;
          const dstRatio = W / H;

          const drawVid = (dx: number, dy: number, dw: number, dh: number) => {
            if (video.mirror) {
              target.save();
              target.translate(dx + dw / 2, dy + dh / 2);
              target.scale(-1, 1);
              target.drawImage(vid, box.sx, box.sy, box.sw, box.sh, -dw / 2, -dh / 2, dw, dh);
              target.restore();
            } else {
              target.drawImage(vid, box.sx, box.sy, box.sw, box.sh, dx, dy, dw, dh);
            }
          };

          // Optional blurred background fill when fitting a video with letterbox/pillarbox bars
          if (!cropEditing && fitMode === 'contain' && blurPadding && Math.abs(srcRatio - dstRatio) > 0.03) {
            target.save();
            target.filter = `blur(${Math.round(28 * scale)}px) brightness(0.45)`;
            const coverScale = Math.max(W / box.sw, H / box.sh) * 1.08;
            const bgW = box.sw * coverScale;
            const bgH = box.sh * coverScale;
            drawVid((W - bgW) / 2, (H - bgH) / 2, bgW, bgH);
            target.restore();
          }

          // The (cropped) picture, placed by fit mode, zoom and pan
          const effectiveRadius = cropEditing
            ? 0
            : resolveVideoRadius(video.cornerRadius, style.roundedFrame, scale);

          if (effectiveRadius > 1) {
            const clipX = Math.max(0, box.dx);
            const clipY = Math.max(0, box.dy);
            const clipW = Math.max(0, Math.min(W, box.dx + box.dw) - clipX);
            const clipH = Math.max(0, Math.min(H, box.dy + box.dh) - clipY);
            if (clipW > 0 && clipH > 0) {
              const isFloating = clipW < W - 4 || clipH < H - 4 || clipX > 2 || clipY > 2;
              if (isFloating) {
                target.save();
                target.shadowColor = 'rgba(0, 0, 0, 0.45)';
                target.shadowBlur = Math.round(20 * scale);
                target.shadowOffsetY = Math.round(4 * scale);
                target.fillStyle = '#000000';
                target.beginPath();
                drawRoundRectPath(target, clipX, clipY, clipW, clipH, effectiveRadius);
                target.fill();
                target.restore();
              }

              target.save();
              target.beginPath();
              drawRoundRectPath(target, clipX, clipY, clipW, clipH, effectiveRadius);
              target.clip();
              drawVid(box.dx, box.dy, box.dw, box.dh);
              if (blurAll > 0.01 || blurRegions.length > 0) {
                drawBlurEffects(target, W, H, t, scale, cropEditing ? 0 : blurAll, blurRegions, box, srcW, srcH);
              }
              target.restore();
            }
          } else {
            drawVid(box.dx, box.dy, box.dw, box.dh);

            if (blurAll > 0.01 || blurRegions.length > 0) {
              drawBlurEffects(target, W, H, t, scale, cropEditing ? 0 : blurAll, blurRegions, box, srcW, srcH);
            }
          }
        };

        // Between two clips with a transition, both pictures are drawn and blended
        const transition = cropEditing ? null : pictures.transitionAt(t);
        const activeTr = transition ? findTransition(engine.videoClips, t) : null;
        const visual = transition ? null : pictures.visualAt(t);
        if (transition) {
          const a = transitionLayer(0, W, H);
          const b = transitionLayer(1, W, H);
          if (a && b) {
            if (transition.from) drawPicture(a, transition.from, activeTr?.cut.prev ?? null);
            if (transition.to) drawPicture(b, transition.to, activeTr?.cut.next ?? null);
            if (transition.from || transition.to) {
              drawTransition(ctx, a.canvas, b.canvas, transition.type, transition.progress, W, H, scale);
              rememberPicture(ctx.canvas, W, H);
            } else if (lastPicture && lastPicture.width === W && lastPicture.height === H) {
              ctx.drawImage(lastPicture, 0, 0);
            }
          }
        } else if (visual) {
          drawPicture(ctx, visual);
          rememberPicture(ctx.canvas, W, H);
        } else if (pictures.hasClipAt(t) && lastPicture && lastPicture.width === W && lastPicture.height === H) {
          // The clip's picture is still loading or seeking: keep the previous one on screen
          ctx.drawImage(lastPicture, 0, 0);
        } else if (!engine.hasPicture) {
          const grad = ctx.createLinearGradient(0, 0, 0, H);
          if (sampleType === 'clean-ghazal') {
            grad.addColorStop(0, '#0f172a');
            grad.addColorStop(0.5, '#1e1b4b');
            grad.addColorStop(1, '#090d16');
          } else if (sampleType === 'noisy-street') {
            grad.addColorStop(0, '#1c1917');
            grad.addColorStop(0.55, '#292524');
            grad.addColorStop(1, '#0c0a09');
          } else if (sampleType === 'reference-punjabi') {
            grad.addColorStop(0, '#14111f');
            grad.addColorStop(0.5, '#1d162b');
            grad.addColorStop(1, '#08070c');
          } else {
            // Neutral dark studio background for uploaded / custom clips
            grad.addColorStop(0, '#0f172a');
            grad.addColorStop(0.5, '#0b0f17');
            grad.addColorStop(1, '#020617');
          }
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, W, H);

          if (sampleType) {
            for (let i = 0; i < 8; i++) {
              const bx = ((Math.sin(i * 2.1 + t * 0.18) + 1) * 0.5) * W;
              const by = ((Math.cos(i * 1.7 + t * 0.12) + 1) * 0.45 + 0.1) * H;
              const radius = (90 + (i % 4) * 45) * scale;
              const bokeh = ctx.createRadialGradient(bx, by, 0, bx, by, radius);
              const hue = sampleType === 'noisy-street' ? '251, 146, 60' : i % 2 === 0 ? '244, 63, 94' : '56, 189, 248';
              bokeh.addColorStop(0, `rgba(${hue}, 0.14)`);
              bokeh.addColorStop(1, 'rgba(0, 0, 0, 0)');
              ctx.fillStyle = bokeh;
              ctx.beginPath();
              ctx.arc(bx, by, radius, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      } else if (!isRecordingBrowser) {
        const tile = Math.round(32 * scale);
        for (let y = 0; y < H; y += tile) {
          for (let x = 0; x < W; x += tile) {
            ctx.fillStyle = (x / tile + y / tile) % 2 === 0 ? 'rgba(30,41,59,0.45)' : 'rgba(15,23,42,0.45)';
            ctx.fillRect(x, y, tile, tile);
          }
        }
      }

      if (!source) {
        captionBoxRef.current = null;
        customBoxRef.current = null;
        shownCustomIdRef.current = null;
        emojiBoxRef.current = null;
        creditBoxRef.current = null;
        logoBoxRef.current = null;
      }
      if (cropEditing && !transparentMode) {
        if (!source && captionOutlineRef.current) captionOutlineRef.current.style.display = 'none';
        return;
      }

      // 1b. Overlay effects that sit on the picture (under the captions)
      const ov = resolveOverlay(style);
      if (!transparentMode) {
        drawVideoEffects(ctx, W, H, t, scale, ov);
      }

      // 2. Active caption and timed emoji overlays
      const fontScale = style.fontScale ?? 1.0;
      const captionFontSize = Math.round(44 * scale * fontScale);
      const creditFontSize = Math.round(22 * scale);
      const maxTextWidth = Math.round(W * 0.88);
      const edgeMargin = 14 * scale;
      // Layers hidden on the timeline are left out of the preview and the saved video
      const activeCaption = project.layers?.captions?.hidden ? undefined : captions.find((c) => t >= c.start && t < c.end);
      if (!source) shownCaptionIdRef.current = activeCaption?.id ?? null;

      // The spot the person chose (this caption's own, else the shared one); each caption is then
      // nudged so it stays fully inside the frame
      const spot = captionSpot(style, activeCaption);
      const wantX = W * spot.x;
      const wantY = H * spot.y;
      let anchorX = clampCenter(wantX, captionFontSize * 3, W, edgeMargin);
      let anchorY = clampCenter(wantY, captionFontSize * 1.6, H, edgeMargin);
      const activeEmojiSeg = project.layers?.emojis?.hidden ? undefined : emojiSegments.find((s) => t >= s.start && t <= s.end);

      const resolvedLines = activeCaption ? resolveCaptionTrackLines(activeCaption, style) : [];
      const primaryLine = resolvedLines[0];
      const primaryFontSize = primaryLine
        ? Math.round(captionFontSize * trackFontScale(style, primaryLine.track))
        : captionFontSize;

      // Where a brush banner ends (frame pixels), for the credit that sits under it
      let bannerBottomY: number | null = null;
      let captionBounds: FrameRect | undefined;
      if (activeCaption && primaryLine) {
        const alpha = captionExitOpacity(activeCaption, t);

        // Entry animation: a pure function of the time passed in, so Save Video matches the preview
        const pose = captionPoseAt(ov.animation, t, activeCaption.start, ov.animationSpeed);
        const isPrimaryRtl = primaryLine.isRtl;
        ctx.save();
        ctx.globalAlpha = alpha * pose.alpha;
        ctx.direction = isPrimaryRtl ? 'rtl' : 'ltr';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `600 ${primaryFontSize}px ${resolvePrimaryFontFamily(style.fontFamily, isPrimaryRtl)}`;

        const cleanPrimary = isPrimaryRtl ? normalizeUrduText(primaryLine.text) : primaryLine.text.trim();
        const tokens = cleanPrimary.split(/\s+/).filter(Boolean);
        const fullW = ctx.measureText(cleanPrimary).width;

        // If caption text is long and overflows maxTextWidth, break into 2 balanced lines
        // instead of scaling the font down to unreadable sizes on mobile screens
        let lines: { text: string; tokens: string[]; width: number; startWordIdx: number }[] = [];
        const shouldWrap = tokens.length >= 4 && fullW > maxTextWidth;

        if (shouldWrap) {
          let bestSplit = Math.ceil(tokens.length / 2);
          let bestMaxW = Number.POSITIVE_INFINITY;
          let bestDiff = Number.POSITIVE_INFINITY;

          for (let i = 2; i <= tokens.length - 2; i++) {
            const s1 = tokens.slice(0, i).join(' ');
            const s2 = tokens.slice(i).join(' ');
            const w1 = ctx.measureText(s1).width;
            const w2 = ctx.measureText(s2).width;
            const maxW = Math.max(w1, w2);
            const diff = Math.abs(w1 - w2);

            if (maxW < bestMaxW || (maxW <= maxTextWidth && diff < bestDiff)) {
              bestSplit = i;
              bestMaxW = maxW;
              bestDiff = diff;
            }
          }

          const l1Tokens = tokens.slice(0, bestSplit);
          const l2Tokens = tokens.slice(bestSplit);
          const l1Text = l1Tokens.join(' ');
          const l2Text = l2Tokens.join(' ');
          lines = [
            { text: l1Text, tokens: l1Tokens, width: ctx.measureText(l1Text).width, startWordIdx: 0 },
            { text: l2Text, tokens: l2Tokens, width: ctx.measureText(l2Text).width, startWordIdx: bestSplit },
          ];
        } else {
          lines = [{ text: cleanPrimary, tokens, width: fullW, startWordIdx: 0 }];
        }

        const lineHeight = Math.round(primaryFontSize * 1.8);
        const totalHeight = lines.length === 1 ? primaryFontSize : lineHeight + primaryFontSize * 0.4;
        const maxLineWidth = Math.max(...lines.map((l) => l.width));
        const overallFit = Math.min(1, maxTextWidth / Math.max(1, maxLineWidth));
        const mainHalfH =
          lines.length === 1
            ? Math.max((totalHeight * 1.5) / 2, primaryFontSize * 0.95)
            : Math.max((totalHeight * 1.5) / 2, lineHeight * 0.5 + primaryFontSize * 0.85);
        // Multi-track captions: layout 2nd & 3rd tracks cleanly in lockstep with drawStylePreview
        const mainBottom = lines.length === 1 ? primaryFontSize * 0.65 : lineHeight * 0.55 + primaryFontSize * 0.5;
        const isPlateLook = isBrushLook(ov.captionLook) || ov.captionLook === 'box';
        const padX = ov.bannerPadding ?? (ov.captionLook === 'box' ? 30 : BANNER_PAD_X);
        const padY = ov.bannerPadY ?? 8;
        const minBannerW = Math.min(W * 0.96, Math.max(0, (ov.bannerMinWidth ?? 0) * W));
        const { blocks: subBlocks, bannerGeom, outsideMaxWidth, outsideMaxBottom } = layoutSubCaptionBlocks({
          ctx,
          subTracks: resolvedLines.slice(1, 3),
          style,
          captionFontSize,
          scale,
          maxWidth: maxTextWidth,
          mainBottom,
          mainHalfH,
          mainWidthFit: maxLineWidth * overallFit,
          isPlateLook,
          padX,
          padY,
          minBannerW,
        });

        const hitW = Math.max(bannerGeom.w, outsideMaxWidth + 40 * scale, ...subBlocks.map((b) => b.width + 40 * scale));
        const hitTop = bannerGeom.top;
        const hitBottom = Math.max(bannerGeom.bottom, outsideMaxBottom);
        const hitH = hitBottom - hitTop;
        anchorX = clampCenter(wantX, hitW, W, edgeMargin);
        anchorY = clampCenter(wantY, hitH, H, edgeMargin);
        captionBounds = { x: anchorX - hitW / 2, y: anchorY + hitTop, w: hitW, h: hitH };
        if (!source) captionBoxRef.current = captionBounds;

        // "Box" look: a rounded plate behind the text
        if (ov.captionLook === 'box') {
          const boxRadius = (ov.boxRadius ?? 18) * scale;
          ctx.save();
          ctx.translate(anchorX + pose.dx * captionFontSize, anchorY + pose.dy * captionFontSize);
          ctx.scale(pose.scale, pose.scale);
          ctx.fillStyle = hexToRgba(ov.bannerColor || '#000000', ov.bannerOpacity ?? 0.64);
          ctx.beginPath();
          ctx.roundRect(-bannerGeom.w / 2, bannerGeom.top, bannerGeom.w, bannerGeom.h, boxRadius);
          ctx.fill();
          ctx.restore();
        } else if (isBrushLook(ov.captionLook)) {
          // Brush / paper banner (and the quoted emoji row) move with the caption's animation.
          // Same layout as drawStylePreview (stylePreview.ts).
          ctx.save();
          ctx.translate(anchorX + pose.dx * captionFontSize, anchorY + pose.dy * captionFontSize);
          ctx.scale(pose.scale, pose.scale);
          drawBrushBanner(ctx, 0, bannerGeom.centerY, bannerGeom.w, bannerGeom.h, scale, ov.captionLook, {
            fillColor: ov.bannerColor,
            opacity: ov.bannerOpacity,
          });
          if (showsBannerEmojis(style)) {
            drawBrushTopQuote(
              ctx,
              0,
              bannerGeom.top,
              scale,
              resolveBannerBadge(style),
              ov.bannerQuoteGap ?? BANNER_QUOTE_GAP
            );
          }
          ctx.restore();
          // The credit (drawn below, at full strength) hangs from the bottom of the banner or outside sub-lines
          bannerBottomY = anchorY + Math.max(bannerGeom.bottom, outsideMaxBottom);
        }

        // Chromatic aberration for retro look (over the plate / banner)
        if (style.retro && style.grading.chromaticAberration > 0.02) {
          const shift = Math.round(style.grading.chromaticAberration * 12 * scale);
          lines.forEach((line, lineIdx) => {
            const yOff = lines.length === 1 ? anchorY : anchorY - lineHeight * 0.45 + lineIdx * lineHeight;
            ctx.fillStyle = 'rgba(255, 50, 80, 0.42)';
            ctx.fillText(line.text, anchorX - shift, yOff, maxTextWidth);
            ctx.fillStyle = 'rgba(0, 230, 255, 0.42)';
            ctx.fillText(line.text, anchorX + shift, yOff, maxTextWidth);
          });
        }


        const isBrush = isBrushLook(ov.captionLook);
        const bannerIsLight = ov.captionLook !== 'noir-brush' && (!ov.bannerColor || !isDarkHex(ov.bannerColor));
        const baseColor = (ov.captionLook === 'brush' || ov.captionLook === 'paper') && bannerIsLight
          ? (ov.captionColor === '#FFFFFF' || !ov.captionColor ? '#0f0f12' : ov.captionColor)
          : ov.captionColor;

        const paint = (
          str: string,
          x: number,
          y: number,
          align: CanvasTextAlign,
          color: string,
          size = primaryFontSize,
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

        const defaultInsideColor = isBrush && bannerIsLight ? baseColor : 'rgba(255, 255, 255, 0.95)';
        const useWords = primaryLine.isSourcePrimary;
        const wordPop = ov.animation === 'word-pop';
        const spokenIdx = useWords && (ov.wordHighlight || wordPop) ? activeWordIndex(activeCaption, tokens.length, t) : -1;
        // Typewriter: letters appear as the words are spoken; words keep their final places so nothing shifts
        const typed = useWords && ov.animation === 'typewriter' ? typewriterCounts(t, activeCaption, tokens, ov.animationSpeed) : null;
        const hasEmphasis =
          useWords &&
          activeCaption.words?.length === tokens.length &&
          activeCaption.words.some((w) => w.emphasis === true);

        lines.forEach((line, lineIdx) => {
          ctx.save();
          const lineY = lines.length === 1 ? anchorY : anchorY - lineHeight * 0.45 + lineIdx * lineHeight;
          const lineFit = Math.min(1, maxTextWidth / Math.max(1, line.width));

          // Whole-caption animation moves the caption around its centre
          ctx.translate(anchorX + pose.dx * captionFontSize, anchorY + pose.dy * captionFontSize);
          ctx.scale(pose.scale, pose.scale);
          ctx.translate(0, lineY - anchorY);
          ctx.scale(lineFit, lineFit);

          if ((spokenIdx >= 0 || typed || hasEmphasis) && line.tokens.length > 0) {
            line.tokens.forEach((tok, i) => {
              const globalWordIdx = line.startWordIdx + i;
              const shown = typed ? typedPart(tok, typed[globalWordIdx] ?? 0) : tok;
              if (!shown) return;
              const isWordSpoken = globalWordIdx === spokenIdx;
              const isWordEmphasized =
                activeCaption.words?.length === tokens.length &&
                activeCaption.words[globalWordIdx]?.emphasis === true;
              const before = i === 0 ? 0 : ctx.measureText(`${line.tokens.slice(0, i).join(' ')} `).width;
              const wordStart = activeCaption.words?.length === tokens.length ? activeCaption.words[globalWordIdx].start : activeCaption.start;
              const popScale = wordPop && isWordSpoken ? wordPopScale(t, wordStart, ov.animationSpeed) : 1;
              const color = (isWordSpoken && ov.wordHighlight) || isWordEmphasized ? ov.accentColor : baseColor;
              const align: CanvasTextAlign = isPrimaryRtl ? 'right' : 'left';
              const anchorWordX = isPrimaryRtl ? line.width / 2 - before : -line.width / 2 + before;
              if (popScale !== 1) {
                const wordW = ctx.measureText(tok).width;
                const cx = isPrimaryRtl ? anchorWordX - wordW / 2 : anchorWordX + wordW / 2;
                ctx.save();
                ctx.translate(cx, 0);
                ctx.scale(popScale, popScale);
                paint(shown, isPrimaryRtl ? wordW / 2 : -wordW / 2, 0, align, color);
                ctx.restore();
              } else {
                paint(shown, anchorWordX, 0, align, color);
              }
            });
          } else {
            paint(line.text, 0, 0, 'center', baseColor);
          }
          ctx.restore();
        });

        subBlocks.forEach((blk) => {
          // Moves and fades with the caption (same pose), never word-highlighted
          ctx.save();
          ctx.direction = blk.isRtl ? 'rtl' : 'ltr';
          ctx.font = blk.font;
          ctx.translate(anchorX + pose.dx * captionFontSize, anchorY + pose.dy * captionFontSize);
          ctx.scale(pose.scale, pose.scale);
          const color = blk.explicitColor || (blk.outside ? 'rgba(255, 255, 255, 0.95)' : defaultInsideColor);
          blk.lines.forEach((tl, i) => {
            paint(tl, 0, blk.startY + i * blk.lineH, 'center', color, blk.fontSize, blk.outside);
          });
          ctx.restore();
        });

        ctx.restore();
      }

      if (activeEmojiSeg) {
        const emojiFontScale = (style.emojiScale ?? 1.0) * fontScale;
        const emojiFontSize = Math.round(46 * scale * emojiFontScale);
        const wantEmojiX = W * clampCaptionPos(activeEmojiSeg.x ?? style.emojiPositionX ?? style.positionX ?? 0.5);
        const emojiPositionY = activeEmojiSeg.y ?? style.emojiPosition;
        const wantEmojiY = H * clampCaptionPos(emojiPositionY ?? style.position);
        const emojiText = activeEmojiSeg.emojis || style.emojis;
        ctx.save();
        ctx.font = `${emojiFontSize}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
        const emojiWidth = ctx.measureText(emojiText).width + 20 * scale;
        const emojiHeight = emojiFontSize * 1.5;
        const emojiX = clampCenter(wantEmojiX, emojiWidth, W, edgeMargin);
        let emojiY = clampCenter(wantEmojiY, emojiHeight, H, edgeMargin);
        // Keep the default emoji position clear of the caption when they overlap.
        if (
          emojiPositionY === undefined && captionBounds &&
          emojiX + emojiWidth / 2 > captionBounds.x && emojiX - emojiWidth / 2 < captionBounds.x + captionBounds.w &&
          emojiY + emojiHeight / 2 > captionBounds.y && emojiY - emojiHeight / 2 < captionBounds.y + captionBounds.h
        ) {
          const inset = edgeMargin + emojiHeight / 2;
          const above = captionBounds.y - inset;
          const below = captionBounds.y + captionBounds.h + inset;
          emojiY = clampCenter(above >= inset ? above : below, emojiHeight, H, edgeMargin);
        }

        const blinkAlpha = getEmojiBlinkOpacity(t, style.emojiBlink);
        if (blinkAlpha > 0) {
          ctx.globalAlpha = blinkAlpha;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
          ctx.shadowBlur = 12 * scale;
          ctx.fillText(emojiText, emojiX, emojiY);
        }
        ctx.restore();
        // Grabbable even while the emoji blinks off
        const emojiHitWidth = Math.max(emojiWidth + 4 * scale, emojiFontSize * 2.5);
        if (!source) emojiBoxRef.current = { x: emojiX - emojiHitWidth / 2, y: emojiY - emojiHeight / 2, w: emojiHitWidth, h: emojiHeight };
      }

      // 2b. Custom Caption Layer (independent of main auto-generated captions)
      const activeCustom = !project.layers?.customCaptions?.hidden
        ? (project.customCaptions ?? []).find((c) => t >= c.start && t <= c.end)
        : undefined;
      if (activeCustom && activeCustom.text.trim()) {
        const isCustomRtl = /[\u0600-\u06FF\u0750-\u077F]/.test(activeCustom.text);
        const customText = isCustomRtl ? normalizeUrduText(activeCustom.text) : activeCustom.text.trim();
        const customSize = captionFontSize;
        ctx.save();
        ctx.direction = isCustomRtl ? 'rtl' : 'ltr';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `600 ${customSize}px ${resolvePrimaryFontFamily(style.fontFamily, isCustomRtl)}`;
        const cw = Math.min(maxTextWidth, ctx.measureText(customText).width);
        const padX = 22 * scale;
        const padY = 10 * scale;
        const boxW = cw + padX * 2;
        const boxH = customSize * 1.45 + padY * 2;
        const cx = clampCenter(W * (activeCustom.posX ?? 0.5), boxW, W, edgeMargin);
        const cy = clampCenter(H * (activeCustom.posY ?? 0.25), boxH, H, edgeMargin);
        ctx.fillStyle = hexToRgba(ov.bannerColor || '#000000', ov.bannerOpacity ?? 0.65);
        ctx.beginPath();
        ctx.roundRect(cx - boxW / 2, cy - boxH / 2, boxW, boxH, (ov.boxRadius ?? 14) * scale);
        ctx.fill();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
        ctx.shadowBlur = 10 * scale;
        ctx.fillStyle = ov.captionColor || '#FFFFFF';
        ctx.fillText(customText, cx, cy, maxTextWidth);
        ctx.restore();
        if (!source) {
          customBoxRef.current = { x: cx - boxW / 2, y: cy - boxH / 2, w: boxW, h: boxH };
          shownCustomIdRef.current = activeCustom.id;
        }
      }

      // 3. Credit Handle Line. With a brush/paper look it hangs under the banner (between lines it stays
      // where a one-line banner would end, so it does not jump); otherwise it has its own spot, so moving
      // the captions never moves it.
      const creditOpts = {
        scale: style.creditScale,
        color: style.creditColor,
        font: style.creditFont,
        gap: style.creditGap,
      };
      if (creditFollowsBanner(style, ov.captionLook)) {
        const bottom = bannerBottomY ?? anchorY + Math.max((captionFontSize * 1.5) / 2, captionFontSize * 0.95) + (ov.bannerPadY ?? 8) * scale;
        const box = drawBrushBottomCredit(ctx, anchorX, bottom, scale, style.credit, creditOpts);
        if (!source) creditBoxRef.current = box;
      } else if (style.credit) {
        const freeCreditSize = Math.round(creditFontSize * Math.min(2.2, Math.max(0.6, style.creditScale ?? 1)));
        const freeCreditFont = style.creditFont?.trim()
          ? `700 ${freeCreditSize}px "${style.creditFont.trim()}", "Plus Jakarta Sans", "Noto Nastaliq Urdu", sans-serif`
          : `700 ${freeCreditSize}px "Plus Jakarta Sans", "Segoe UI", sans-serif`;
        const { text: creditText, boxW, boxH } = measureWatermarkBox(
          ctx,
          style.credit,
          freeCreditFont,
          freeCreditSize,
          scale,
          style.creditStyle
        );
        const spot = creditSpot(style);
        const pos = watermarkPositionAt({
          motion: 'static',
          t,
          duration,
          baseX: W * spot.x,
          baseY: H * spot.y,
          boxW,
          boxH,
          frameW: W,
          frameH: H,
          edgeMargin,
        });
        drawWatermarkBox({
          ctx,
          text: creditText,
          x: pos.x,
          y: pos.y,
          boxW,
          boxH,
          font: freeCreditFont,
          fontSize: freeCreditSize,
          scale,
          fillHex: style.creditColor?.trim() || '#FFFFFF',
          wmStyle: style.creditStyle,
          opacity: style.creditOpacity ?? 0.92,
        });
        if (!source) creditBoxRef.current = { x: pos.x - boxW / 2, y: pos.y - boxH / 2, w: boxW, h: boxH };
      }

      // 3b. Optional 2nd Independent Moving Watermark (while original handle stays still)
      const movingWatermarkRaw = (style.credit2?.trim() || style.credit?.trim() || '').trim();
      if (style.credit2Enabled && movingWatermarkRaw) {
        const wm2Size = Math.round(creditFontSize * Math.min(2.0, Math.max(0.5, style.credit2Scale ?? 0.9)));
        const wm2Font = style.creditFont?.trim()
          ? `700 ${wm2Size}px "${style.creditFont.trim()}", "Plus Jakarta Sans", "Noto Nastaliq Urdu", sans-serif`
          : `700 ${wm2Size}px "Plus Jakarta Sans", "Segoe UI", sans-serif`;
        const wm2Style = style.credit2Style ?? style.creditStyle ?? 'clean';
        const { text: wm2Text, boxW, boxH } = measureWatermarkBox(
          ctx,
          movingWatermarkRaw,
          wm2Font,
          wm2Size,
          scale,
          wm2Style
        );
        const spot = creditSpot(style);
        const pos = watermarkPositionAt({
          motion: style.credit2Motion ?? 'orbit',
          speed: style.credit2Speed,
          t,
          duration,
          baseX: W * spot.x,
          baseY: H * spot.y,
          boxW,
          boxH,
          frameW: W,
          frameH: H,
          edgeMargin,
        });
        drawWatermarkBox({
          ctx,
          text: wm2Text,
          x: pos.x,
          y: pos.y,
          boxW,
          boxH,
          font: wm2Font,
          fontSize: wm2Size,
          scale,
          fillHex: style.creditColor?.trim() || '#FFFFFF',
          wmStyle: wm2Style,
          opacity: style.credit2Opacity ?? 0.35,
        });
      }

      // Uploaded brand logo overlay
      if (style.logoUrl && logoImgRef.current?.ready && logoImgRef.current.url === style.logoUrl) {
        const img = logoImgRef.current.img;
        const iw = img.naturalWidth || 120;
        const ih = img.naturalHeight || 120;
        const baseMax = 140 * scale * Math.min(2.5, Math.max(0.2, style.logoScale ?? 1));
        const ratio = iw / Math.max(1, ih);
        const drawW = ratio >= 1 ? baseMax : baseMax * ratio;
        const drawH = ratio >= 1 ? baseMax / ratio : baseMax;
        const lx = clampCenter(W * (style.logoX ?? 0.15), drawW, W, edgeMargin);
        const ly = clampCenter(H * (style.logoY ?? 0.1), drawH, H, edgeMargin);
        ctx.save();
        ctx.globalAlpha = Math.min(1, Math.max(0.1, style.logoOpacity ?? 1));
        ctx.drawImage(img, lx - drawW / 2, ly - drawH / 2, drawW, drawH);
        ctx.restore();
        if (!source) logoBoxRef.current = { x: lx - drawW / 2, y: ly - drawH / 2, w: drawW, h: drawH };
      } else if (!source) {
        logoBoxRef.current = null;
      }

      // Dashed outline on the stage while the caption, logo or credit line is pointed at or dragged (never part of the video)
      const outline = !source ? captionOutlineRef.current : null;
      if (outline) {
        const target = captionDragRef.current?.target ?? captionHoverRef.current;
        const box =
          target === 'logo'
            ? logoBoxRef.current
            : target === 'credit'
              ? creditBoxRef.current
              : target === 'emoji'
                ? emojiBoxRef.current
                : target === 'custom'
                  ? customBoxRef.current
                  : target === 'caption'
                    ? captionBoxRef.current
                    : null;
        if (box && !transparentMode) {
          outline.style.display = 'block';
          outline.style.left = `${(box.x / W) * 100}%`;
          outline.style.top = `${(box.y / H) * 100}%`;
          outline.style.width = `${(box.w / W) * 100}%`;
          outline.style.height = `${(box.h / H) * 100}%`;
        } else {
          outline.style.display = 'none';
        }
      }

      // 4. PLAY ▶ Top-Right Chrome
      if (style.playLabel) {
        // While playing or exporting, blink at retro ~1.25 Hz (on 0.5s, off 0.3s). While paused, stay steadily visible.
        const isActivelyPlaying = isPlaying || source !== undefined;
        const cycle = ((t % 0.8) + 0.8) % 0.8;
        const isPlayVisible = !isActivelyPlaying || cycle < 0.5;

        if (isPlayVisible) {
          ctx.save();
          const playX = W - Math.round(52 * scale);
          const playY = Math.round(52 * scale);
          ctx.textAlign = 'right';
          ctx.textBaseline = 'top';
          ctx.font = `700 ${Math.round(26 * scale)}px "JetBrains Mono", monospace`;

          ctx.fillStyle = 'rgba(255, 45, 85, 0.85)';
          ctx.fillText('PLAY ▶', playX - 2 * scale, playY);
          ctx.fillStyle = 'rgba(0, 235, 255, 0.85)';
          ctx.fillText('PLAY ▶', playX + 2 * scale, playY);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText('PLAY ▶', playX, playY);
          ctx.restore();
        }
      }

      // 5. Retro VHS / CRT Filter Effects
      if (style.retro && !transparentMode) {
        const g = style.grading;

        if (g.scanlines > 0.02) {
          ctx.save();
          ctx.fillStyle = `rgba(0, 0, 0, ${(g.scanlines * 0.38).toFixed(3)})`;
          const stepY = Math.max(3, Math.round((1 - g.scanlineCount * 0.6) * 7 * scale));
          for (let y = 0; y < H; y += stepY) {
            ctx.fillRect(0, y, W, Math.max(1, Math.round(stepY * 0.45)));
          }
          ctx.restore();
        }

        if (g.tapeTracking > 0.02 || g.tapeDamage > 0.02) {
          const bandY = ((t * (120 + g.tapeSpeed * 180)) % (H + 200)) - 100;
          const bandH = (24 + g.tapeDamage * 40) * scale;
          const bandGrad = ctx.createLinearGradient(0, bandY, 0, bandY + bandH);
          bandGrad.addColorStop(0, 'rgba(255,255,255,0)');
          bandGrad.addColorStop(0.5, `rgba(255,255,255,${(g.tapeTracking * 0.16).toFixed(3)})`);
          bandGrad.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.fillStyle = bandGrad;
          ctx.fillRect(0, bandY, W, bandH);
        }

        if (g.filmArtifacts > 0.05) {
          ctx.save();
          const frameSeed = Math.floor(t * 30);
          const count = Math.floor(g.filmArtifacts * 12);
          ctx.fillStyle = 'rgba(255, 255, 240, 0.35)';
          for (let i = 0; i < count; i++) {
            const dx = ((frameSeed * 193 + i * 389) % 997) / 997 * W;
            const dy = ((frameSeed * 317 + i * 613) % 991) / 991 * H;
            const dr = ((i % 3) + 1) * scale * 1.3;
            ctx.beginPath();
            ctx.arc(dx, dy, dr, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }

        if (g.vignette > 0.02) {
          const vig = ctx.createRadialGradient(W / 2, H / 2, W * 0.28, W / 2, H / 2, H * 0.65);
          vig.addColorStop(0, 'rgba(0,0,0,0)');
          vig.addColorStop(1, `rgba(0,0,0,${Math.min(0.85, g.vignette * 1.4).toFixed(3)})`);
          ctx.fillStyle = vig;
          ctx.fillRect(0, 0, W, H);
        }
      }

      // 6. Rounded-corner black frame
      if (style.roundedFrame && !transparentMode) {
        const inset = Math.round(12 * scale);
        const radius = Math.round(24 * scale);
        ctx.save();
        ctx.fillStyle = '#000000';
        ctx.beginPath();
        ctx.rect(0, 0, W, H);
        ctx.roundRect(inset, inset, W - inset * 2, H - inset * 2, radius);
        ctx.fill('evenodd');
        ctx.restore();
      }

      // 7. Progress bar and title card sit on top of everything
      if (ov.progressBar) {
        drawProgressBar(ctx, W, H, t, duration, scale, ov, style.roundedFrame && !transparentMode);
      }
      if (ov.titleCard && ov.titleText.trim() && !project.layers?.title?.hidden) {
        drawTitleCard(ctx, W, H, t, scale, ov, style.fontFamily, transparentMode, duration);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dims.width, dims.height, project, sampleType, isRecordingBrowser, fitMode, zoom, panX, panY, blurPadding, video, duration, cropEditing, isPlaying]
  );
  const renderFrameRef = useRef(renderFrame);
  renderFrameRef.current = renderFrame;

  useEffect(() => {
    if (recordFrameRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    renderFrame(ctx, currentTime, overlayOnlyPreview);
    // Which app buttons/text would cover the caption that was just drawn
    const cap = captionBoxRef.current;
    const hits =
      showSafeZones && cap && canvas.width > 0 && canvas.height > 0
        ? coveredZonesHit(safeZoneSpec(safeZoneChoice ?? defaultSafeZoneFor(canvas.width, canvas.height)), {
            x: cap.x / canvas.width,
            y: cap.y / canvas.height,
            w: cap.w / canvas.width,
            h: cap.h / canvas.height,
          })
            .map((z) => z.id)
            .join(',')
        : '';
    setSafeZoneHits((prev) => (prev === hits ? prev : hits));
  }, [currentTime, isPlaying, project, overlayOnlyPreview, renderFrame, frameTick, captionHover, captionGuides, fontReadyTick, showSafeZones, safeZoneChoice]);

  /** Pointer position in frame pixels. */
  const toFramePoint = (e: React.MouseEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * dims.width,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * dims.height,
      rect,
    };
  };

  const isOverCaption = (x: number, y: number, rectWidth: number) => {
    const cap = captionBoxRef.current;
    if (!cap) return false;
    // ~8 screen pixels of slack around the text
    return pointInRect(x, y, cap, (8 * dims.width) / Math.max(1, rectWidth));
  };

  const isOverEmoji = (x: number, y: number, rectWidth: number) => {
    const emo = emojiBoxRef.current;
    if (!emo) return false;
    return pointInRect(x, y, emo, (8 * dims.width) / Math.max(1, rectWidth));
  };

  const isOverCredit = (x: number, y: number, rectWidth: number) => {
    const box = creditBoxRef.current;
    return !!box && pointInRect(x, y, box, (8 * dims.width) / Math.max(1, rectWidth));
  };

  const isOverLogo = (x: number, y: number, rectWidth: number) => {
    const box = logoBoxRef.current;
    return !!box && pointInRect(x, y, box, (8 * dims.width) / Math.max(1, rectWidth));
  };

  const isOverCustom = (x: number, y: number, rectWidth: number) => {
    const box = customBoxRef.current;
    return !!box && pointInRect(x, y, box, (8 * dims.width) / Math.max(1, rectWidth));
  };

  /** Which draggable element is under the pointer; captions win where elements overlap. */
  const textUnder = (x: number, y: number, rectWidth: number): 'caption' | 'custom' | 'emoji' | 'credit' | 'logo' | null => {
    if (!onUpdateStyle) return null;
    if (isOverCaption(x, y, rectWidth)) return 'caption';
    if (isOverCustom(x, y, rectWidth)) return 'custom';
    if (isOverEmoji(x, y, rectWidth)) return 'emoji';
    if (isOverLogo(x, y, rectWidth)) return 'logo';
    if (isOverCredit(x, y, rectWidth)) return 'credit';
    return null;
  };

  const setHover = (over: 'caption' | 'custom' | 'emoji' | 'credit' | 'logo' | null) => {
    if (captionHoverRef.current === over) return;
    captionHoverRef.current = over;
    setCaptionHover(over);
  };

  /** Puts every caption at the shared spot (clearing their own spots) in one change. */
  const placeAllCaptions = (patch: Partial<StyleConfig>) => {
    const stylePatch = { ...patch, positionLocked: true };
    if (onUpdateCaptionPlacement) onUpdateCaptionPlacement({ style: stylePatch, captions: clearCaptionSpots(project.captions) });
    else onUpdateStyle?.(stylePatch);
  };

  // Move tool: drag a caption to place it, or move them all with the selection toggle or Ctrl/Cmd.
  const handleStagePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 || isRecordingBrowser) return;
    const p = toFramePoint(e);
    const target = textUnder(p.x, p.y, p.rect.width);
    const box =
      target === 'logo'
        ? logoBoxRef.current
        : target === 'credit'
          ? creditBoxRef.current
          : target === 'emoji'
            ? emojiBoxRef.current
            : target === 'custom'
              ? customBoxRef.current
              : target === 'caption'
                ? captionBoxRef.current
                : null;
    if (target && box) {
      captionDragRef.current = {
        target,
        captionId: target === 'caption' ? shownCaptionIdRef.current : target === 'custom' ? shownCustomIdRef.current : null,
        startX: e.clientX,
        startY: e.clientY,
        // Start from where it is drawn (it may have been nudged in from an edge)
        initX: (box.x + box.w / 2) / dims.width,
        initY: (box.y + box.h / 2) / dims.height,
      };
    } else {
      dragStateRef.current = { startX: e.clientX, startY: e.clientY, initPanX: panX, initPanY: panY };
    }
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const capDrag = captionDragRef.current;
    if (capDrag) {
      let nx = clampCaptionPos(capDrag.initX + (e.clientX - capDrag.startX) / Math.max(1, rect.width));
      let ny = clampCaptionPos(capDrag.initY + (e.clientY - capDrag.startY) / Math.max(1, rect.height));
      let v = false;
      let h = false;
      if (!e.shiftKey) {
        const sx = snapTo(nx, 0.5, 0.02);
        const sy = snapTo(ny, 0.5, 0.02);
        nx = sx.value;
        ny = sy.value;
        v = sx.snapped;
        h = sy.snapped;
      }
      if (!captionGuides || captionGuides.v !== v || captionGuides.h !== h) setCaptionGuides({ v, h });
      if (capDrag.target === 'logo') {
        onUpdateStyle?.({ logoX: Math.round(nx * 1000) / 1000, logoY: Math.round(ny * 1000) / 1000 });
      } else if (capDrag.target === 'custom' && capDrag.captionId && onUpdateCaptionPlacement) {
        onUpdateCaptionPlacement({
          customCaptions: placeOneCaption(project.customCaptions ?? [], capDrag.captionId, nx, ny),
        });
      } else if (capDrag.target === 'credit') {
        // Dragging the credit off a brush banner gives it its own spot from then on
        onUpdateStyle?.({ creditX: Math.round(nx * 1000) / 1000, creditY: Math.round(ny * 1000) / 1000, creditUnderBanner: false });
      } else if (capDrag.target === 'emoji') {
        onUpdateStyle?.({
          emojiPositionX: Math.round(nx * 1000) / 1000,
          emojiPosition: Math.round(ny * 1000) / 1000,
        });
      } else if (capDrag.captionId && onUpdateCaptionPlacement && !(allCaptionsSelected || e.ctrlKey || e.metaKey)) {
        // Only the caption on screen moves; the others keep their spots
        onUpdateCaptionPlacement({ captions: placeOneCaption(project.captions, capDrag.captionId, nx, ny) });
      } else {
        // Put all captions at the new shared spot.
        placeAllCaptions({ positionX: Math.round(nx * 1000) / 1000, position: Math.round(ny * 1000) / 1000 });
      }
      return;
    }
    if (dragStateRef.current) {
      const dxPercent = ((e.clientX - dragStateRef.current.startX) / Math.max(1, rect.width)) * 100;
      const dyPercent = ((e.clientY - dragStateRef.current.startY) / Math.max(1, rect.height)) * 100;
      onUpdateVideoMeta?.({
        panX: Math.round(Math.max(-80, Math.min(80, dragStateRef.current.initPanX + dxPercent))),
        panY: Math.round(Math.max(-80, Math.min(80, dragStateRef.current.initPanY + dyPercent))),
      });
      return;
    }
    const p = toFramePoint(e);
    setHover(textUnder(p.x, p.y, rect.width));
  };

  const handleStagePointerUp = () => {
    dragStateRef.current = null;
    if (captionDragRef.current) {
      captionDragRef.current = null;
      setCaptionGuides(null);
    }
  };

  const handleStageDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const p = toFramePoint(e);
    const target = textUnder(p.x, p.y, p.rect.width);
    if (target === 'caption') {
      onSelectTarget?.('captions');
    } else if (target === 'emoji') {
      onSelectTarget?.('emojis');
    }
  };

  /* ---------------- Crop and blur boxes (drawn as HTML over the canvas) ---------------- */

  const { srcW: pictureW, srcH: pictureH, visual: stageVisual } = pictureSize();
  const stageBox = currentVideoBox(pictureW, pictureH, stageVisual);
  const toFramePct = (r: FrameRect) => {
    const f = pictureRectToFrame(r, stageBox, pictureW, pictureH);
    return {
      left: `${(f.x / dims.width) * 100}%`,
      top: `${(f.y / dims.height) * 100}%`,
      width: `${(f.w / dims.width) * 100}%`,
      height: `${(f.h / dims.height) * 100}%`,
    };
  };
  /** Frame pixel -> picture fraction. */
  const frameToPicture = (fx: number, fy: number) => {
    const k = frameToPictureScale(stageBox, pictureW, pictureH);
    return {
      x: stageBox.sx / pictureW + (fx - stageBox.dx) * k.x,
      y: stageBox.sy / pictureH + (fy - stageBox.dy) * k.y,
    };
  };
  const cropRatio = CROP_RATIOS.find((r) => r.id === cropRatioId)?.ratio ?? null;
  /** Crop shape in picture fractions (width / height). */
  const cropAspect = cropRatio ? (cropRatio * pictureH) / pictureW : undefined;
  const selectedBlur = blurRegions.find((r) => r.id === selectedBlurId) ?? null;
  // What the blur toolbar shows. It holds still while a box is drawn or dragged, because a toolbar
  // that grows mid-drag would shrink the video under the pointer.
  const panelRef = useRef<{ blur: BlurRegion | null; regions: BlurRegion[] }>({ blur: null, regions: [] });
  if (!boxDragging) panelRef.current = { blur: selectedBlur, regions: blurRegions };
  const panelBlur = boxDragging ? (blurRegions.find((r) => r.id === panelRef.current.blur?.id) ?? null) : selectedBlur;
  const panelRegions = boxDragging ? panelRef.current.regions : blurRegions;

  const updateBlurRegion = (id: string, patch: Partial<BlurRegion>) => {
    onUpdateVideoMeta?.({ blurRegions: blurRegions.map((r) => (r.id === id ? { ...r, ...patch } : r)) });
  };

  // The timeline's "+ Blur area" asks for the Blur tool
  useEffect(() => {
    if (blurToolRequest && engine.hasPicture && !isRecordingBrowser) openTool('blur');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blurToolRequest]);

  const openTool = (tool: StageTool) => {
    setFramingOpen(false);
    setHover(null);
    if (tool === 'crop') {
      setCropDraft(savedCrop);
      setCropRatioId('free');
    }
    setStageTool(tool);
  };

  const finishCrop = (apply: boolean) => {
    if (apply) {
      const crop = isFullCrop(cropDraft) ? undefined : sanitizeCrop(cropDraft);
      onUpdateVideoMeta?.({
        crop,
        ...(video.aspect === 'original' ? croppedSize(nativeW, nativeH, crop) : {}),
      });
    }
    setStageTool('move');
  };

  const chooseCropRatio = (id: string) => {
    setCropRatioId(id);
    const ratio = CROP_RATIOS.find((r) => r.id === id)?.ratio;
    if (ratio) setCropDraft(cropForAspect(pictureW, pictureH, ratio));
  };

  /** Blur areas may cover the bars beside the picture too, so a box lands where it is drawn. */
  const blurArea = blurBounds(stageBox, pictureW, pictureH, dims.width, dims.height);
  const makeBlurRegion = (rect: FrameRect): BlurRegion => {
    const start = round2(currentTime);
    const end = round2(Math.min(duration, currentTime + 3.5));
    return {
      id: newBlurId(),
      ...fitRectInto(rect, blurArea),
      shape: 'rect',
      mode: 'blur',
      strength: 0.6,
      start,
      end: end > start + 0.5 ? end : round2(Math.min(duration, start + 3)),
    };
  };

  const addBlurRegion = () => {
    // A box in the middle of what is visible on the frame
    const c = frameToPicture(dims.width / 2, dims.height / 2);
    const k = frameToPictureScale(stageBox, pictureW, pictureH);
    const w = Math.min(0.9, dims.width * 0.3 * k.x);
    const h = Math.min(0.9, dims.height * 0.18 * k.y);
    const region = makeBlurRegion({ x: c.x - w / 2, y: c.y - h / 2, w, h });
    onUpdateVideoMeta?.({ blurRegions: [...blurRegions, region] });
    setSelectedBlurId(region.id);
  };

  const removeBlurRegion = (id: string) => {
    onUpdateVideoMeta?.({ blurRegions: blurRegions.filter((r) => r.id !== id) });
    if (selectedBlurId === id) setSelectedBlurId(null);
  };

  /** The pointer's spot on the picture (fractions), from where the stage is on screen right now. */
  const pointerOnPicture = (e: React.PointerEvent<HTMLElement>) => {
    const p = toFramePoint(e);
    return frameToPicture(p.x, p.y);
  };

  const handleBoxPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-box]');
    const handle = (target?.dataset.handle as RectHandle | undefined) ?? 'move';
    const startPic = pointerOnPicture(e);
    const base = { startX: e.clientX, startY: e.clientY, startPic, handle, moved: false };
    if (stageTool === 'crop') {
      if (!target) return;
      boxDragRef.current = { ...base, kind: 'crop', start: cropDraft };
    } else if (target) {
      const region = blurRegions.find((r) => r.id === target.dataset.box);
      if (!region) return;
      setSelectedBlurId(region.id);
      boxDragRef.current = { ...base, kind: 'blur', id: region.id, start: blurRectAt(region, currentTime) };
    } else {
      // On empty space: a click blurs that spot, a drag draws a new blur area
      boxDragRef.current = { ...base, kind: 'draw', handle: 'se', start: { x: startPic.x, y: startPic.y, w: 0, h: 0 } };
    }
    setBoxDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
  };

  const handleBoxPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = boxDragRef.current;
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 4) return;
    drag.moved = true;
    const now = pointerOnPicture(e);
    const dx = now.x - drag.startPic.x;
    const dy = now.y - drag.startPic.y;

    if (drag.kind === 'crop') {
      setCropDraft(dragRect(drag.start, drag.handle, dx, dy, { aspect: cropAspect }));
    } else if (drag.kind === 'blur' && drag.id) {
      const region = blurRegions.find((r) => r.id === drag.id);
      const moved = fitRectInto(dragRect(drag.start, drag.handle, dx, dy, { keepInside: false }), blurArea);
      // A box that follows a face: the whole track moves with it
      updateBlurRegion(drag.id, region?.track ? moveTrackedRegion(region, moved, currentTime) : moved);
    } else if (drag.kind === 'draw') {
      const clampX = (v: number) => Math.max(blurArea.x, Math.min(blurArea.x + blurArea.w, v));
      const clampY = (v: number) => Math.max(blurArea.y, Math.min(blurArea.y + blurArea.h, v));
      const x0 = clampX(drag.start.x);
      const y0 = clampY(drag.start.y);
      const x1 = clampX(drag.start.x + dx);
      const y1 = clampY(drag.start.y + dy);
      const region = makeBlurRegion({ x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) });
      onUpdateVideoMeta?.({ blurRegions: [...blurRegions, region] });
      setSelectedBlurId(region.id);
      // Keep resizing the new box from the corner under the pointer
      const corner = `${y1 < y0 ? 'n' : 's'}${x1 < x0 ? 'w' : 'e'}` as RectHandle;
      boxDragRef.current = {
        kind: 'blur',
        id: region.id,
        handle: corner,
        startX: e.clientX,
        startY: e.clientY,
        startPic: now,
        start: region,
        moved: true,
      };
    }
  };

  const handleBoxPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = boxDragRef.current;
    boxDragRef.current = null;
    setBoxDragging(false);
    if (drag && !drag.moved && drag.kind === 'draw' && e.type === 'pointerup') {
      // A click (no drag) blurs the spot that was clicked, with a box centred on it
      const k = frameToPictureScale(stageBox, pictureW, pictureH);
      const w = Math.min(0.9, dims.width * 0.24 * k.x);
      const h = Math.min(0.9, dims.height * 0.14 * k.y);
      const region = makeBlurRegion({ x: drag.startPic.x - w / 2, y: drag.startPic.y - h / 2, w, h });
      onUpdateVideoMeta?.({ blurRegions: [...blurRegions, region] });
      setSelectedBlurId(region.id);
    }
  };

  const handleSnapshot = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `snapshot_${currentTime.toFixed(1)}s.png`;
    a.click();
  };

  const handleStopBrowserExport = () => {
    exportCancelRef.current = true;
    if (recordStopTimerRef.current) {
      window.clearTimeout(recordStopTimerRef.current);
      recordStopTimerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop();
    }
  };

  const trackExportUrl = (url: string) => {
    exportUrlsRef.current.add(url);
    // Keep the URL alive long enough for the download to start, then release it.
    window.setTimeout(() => {
      if (!exportUrlsRef.current.delete(url)) return;
      URL.revokeObjectURL(url);
    }, 60_000);
    return url;
  };

  const handleBrowserExport = (mode: 'composite' | 'overlay') => {
    const canvas = canvasRef.current;
    if (!canvas || isRecordingBrowser) return;
    if (typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function') {
      onExportStateChange?.({
        recording: false,
        converting: false,
        error: 'This browser cannot record video. Please use Chrome or Edge.',
      });
      return;
    }

    setStageTool('move');
    setRecordingMode(mode);
    setOverlayOnlyPreview(mode === 'overlay');
    setIsRecordingBrowser(true);

    // Restart from 0s so full clip is captured cleanly
    seekTargetRef.current = 0;
    onTimeUpdate(0);
    engine.sync(0, false);

    const canvasStream = canvas.captureStream(0);
    const videoTrack = canvasStream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack;
    // Record the same sound mix you hear: footage, voice-over and music with their volumes and fades
    if (mode === 'composite' && engine.videoClips.length + engine.audioClips.length > 0) {
      try {
        engine.recordingStream()?.getAudioTracks().forEach((track) => canvasStream.addTrack(track));
      } catch {}
    }

    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
      ? 'video/webm;codecs=vp9'
      : 'video/webm';
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(canvasStream, { mimeType, videoBitsPerSecond: 6_000_000 });
    } catch {
      videoTrack.stop();
      onExportStateChange?.({
        recording: false,
        converting: false,
        error: 'This browser could not start recording. Please use Chrome or Edge.',
      });
      setIsRecordingBrowser(false);
      return;
    }
    recorderRef.current = recorder;
    const chunks: BlobPart[] = [];

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    recorder.onstop = async () => {
      recordFrameRef.current = null;
      videoTrack.stop();
      if (playingRef.current) onTogglePlay();
      if (recordStopTimerRef.current !== null) {
        window.clearTimeout(recordStopTimerRef.current);
        recordStopTimerRef.current = null;
      }
      const blob = new Blob(chunks, { type: mimeType });
      setIsRecordingBrowser(false);
      const save = (href: string, fileName: string) => {
        const a = document.createElement('a');
        a.href = href;
        a.download = fileName;
        a.click();
      };

      // MP4 plays everywhere (phones, editors, social apps); the overlay stays .webm to keep transparency
      if (exportFormatRef.current === 'mp4' && mode === 'composite') {
        onExportStateChange?.({ recording: false, converting: true });
        try {
          const res = await fetch('/api/convert-mp4', { method: 'POST', body: blob });
          if (!res.ok) throw new Error('convert failed');
          const mp4Url = trackExportUrl(URL.createObjectURL(await res.blob()));
          onExportStateChange?.({ recording: false, converting: false });
          onExportBrowserVideo?.(mp4Url, mode);
          save(mp4Url, 'urdu_captioned_video.mp4');
          return;
        } catch {
          onExportStateChange?.({
            recording: false,
            converting: false,
            error: 'MP4 conversion failed, so the video was saved as .webm instead.',
          });
        }
      } else {
        onExportStateChange?.({ recording: false, converting: false });
      }

      const url = trackExportUrl(URL.createObjectURL(blob));
      onExportBrowserVideo?.(url, mode);
      save(url, mode === 'overlay' ? 'overlay_alpha.webm' : 'urdu_captioned_video.webm');
    };

    const ctx = canvas.getContext('2d');
    recordFrameRef.current = (time) => {
      if (ctx) renderFrameRef.current(ctx, time, mode === 'overlay');
      videoTrack.requestFrame();
    };
    recorder.start(250);
    recordFrameRef.current(0);
    onExportStateChange?.({ recording: true, converting: false });
    if (!playingRef.current) onTogglePlay();

    // Stop on timeline completion. The timer bounds a recording if playback is suspended.
    const recordDurationMs = Math.max(3000, Math.round(duration * 1000)) + 5000;
    recordStopTimerRef.current = window.setTimeout(() => {
      if (recorder.state === 'recording') {
        recorder.stop();
      }
    }, recordDurationMs);
  };

  /**
   * Saves the MP4 frame by frame: ffmpeg prepares the footage frames, each frame is drawn with
   * renderFrame (same as the preview) and encoded by the browser, the sound is mixed offline, and
   * ffmpeg joins them. Faster than real time, and no frames are lost if the window is hidden or busy.
   * Returns false when this way is not possible here (old browser, no ffmpeg, sample backdrop...),
   * so the caller can fall back to recording in real time.
   */
  const handleFrameExport = async (
    fileName = 'urdu_captioned_video.mp4',
    opts?: { quality?: ExportQuality; fps?: ExportFps }
  ): Promise<boolean> => {
    exportOutcomeRef.current = 'error';
    const quality: ExportQuality = opts?.quality ?? '1080p';
    const requestedFps: ExportFps = opts?.fps ?? EXPORT_FPS;
    const { width: W, height: H } = exportDimensionsFor(dims, quality);
    const clips: VideoClip[] = engine.videoClips;
    const mediaById = new Map(engine.media.map((m) => [m.id, m]));
    const footage = clips.filter((c) => mediaById.get(c.mediaId)?.kind === 'video');
    if (!engine.hasPicture || W % 2 || H % 2) return false;
    if (footage.some((c) => !mediaById.get(c.mediaId)!.url.startsWith('/media/'))) return false;
    let initialFps: number = requestedFps;
    let initialEncoderChoice = await pickVideoEncoder(W, H, requestedFps);
    if (!initialEncoderChoice && requestedFps !== EXPORT_FPS) {
      initialFps = EXPORT_FPS;
      initialEncoderChoice = await pickVideoEncoder(W, H, EXPORT_FPS);
    }
    if (!initialEncoderChoice) return false;

    exportCancelRef.current = false;
    setStageTool('move');
    if (isPlaying) onTogglePlay();
    setRecordingMode('composite');
    setIsRecordingBrowser(true);
    const report = (progress: number, phase: string) => {
      const shownPhase = `${batchPhasePrefixRef.current}${phase}`;
      setFrameExport({ progress, phase: shownPhase });
      onExportStateChange?.({ recording: true, converting: false, progress, phase: shownPhase });
    };
    report(0, 'Getting the video ready…');
    try {
      const activeFont = project.style.fontFamily || 'Noto Nastaliq Urdu';
      await document.fonts?.load(`600 48px "${activeFont}"`, 'یہ ایک خوبصورت اردو فونٹ ہے');
      await document.fonts?.ready;
    } catch {}

    let renderId: string | null = null;
    let encoder: VideoEncoder | null = null;
    const bitmaps = new Map<string, Promise<ImageBitmap | null>>();
    let started = false;
    try {
      // 1. Footage frames, prepared once by ffmpeg
      const startRes = await fetch('/api/render/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fps: requestedFps,
          clips: footage.map((c) => ({
            file: decodeURIComponent(mediaById.get(c.mediaId)!.url.slice('/media/'.length)),
            inPoint: c.inPoint,
            outPoint: c.outPoint,
          })),
        }),
      });
      const startData = await startRes.json().catch(() => ({}));
      if (!startRes.ok || !startData.id) throw new Error(startData.error || 'Could not read the video frames.');
      renderId = startData.id as string;
      // server.ts currently extracts frames and muxes raw H.264 at fixed RENDER_FPS = 30; honor
      // startData.fps so frame indexing and mux framerate stay in lockstep until server fps support lands.
      const serverFps = Number(startData.fps) > 0 ? Number(startData.fps) : EXPORT_FPS;
      const encodeFps = serverFps === requestedFps && initialFps === requestedFps ? requestedFps : serverFps;
      const encoderChoice =
        encodeFps === initialFps
          ? initialEncoderChoice
          : ((await pickVideoEncoder(W, H, encodeFps)) ?? initialEncoderChoice);
      const frameCounts: number[] = startData.frames ?? [];
      const clipIndex = new Map(footage.map((c, i) => [c.id, i]));

      /** Key of the prepared frame of a clip at a time in its file (null for pictures). */
      const frameKey = (c: VideoClip, fileTime: number): string | null => {
        const i = clipIndex.get(c.id);
        if (i === undefined || !frameCounts[i]) return null;
        const n = Math.max(0, Math.min(frameCounts[i] - 1, Math.round((fileTime - c.inPoint) * serverFps)));
        return `${i}/${n}`;
      };
      const load = (key: string) => {
        let p = bitmaps.get(key);
        if (!p) {
          p = fetch(`/api/render/${renderId}/frame/${key}`)
            .then((r) => (r.ok ? r.blob() : null))
            .then((b) => (b ? createImageBitmap(b) : null))
            .catch(() => null);
          bitmaps.set(key, p);
        }
        return p;
      };
      /** Every prepared frame needed to draw timeline time t. */
      const keysFor = (t: number): string[] => {
        const keys: string[] = [];
        const live = clipAt(clips, t);
        if (live) keys.push(frameKey(live, mediaTimeAt(live, t)) ?? '');
        const tr = findTransition(clips, t);
        if (tr) {
          keys.push(frameKey(tr.cut.prev, Math.max(tr.cut.prev.inPoint, tr.cut.prev.outPoint - 0.05)) ?? '');
          keys.push(frameKey(tr.cut.next, tr.cut.next.inPoint + 0.02) ?? '');
        }
        return keys.filter(Boolean);
      };

      const ready = new Map<string, ImageBitmap | null>();
      const asVisual = (b: ImageBitmap | null | undefined): Visual | null => (b ? { source: b, width: b.width, height: b.height } : null);
      /** A clip's picture at a time in its file: a prepared frame, or the picture itself. */
      const clipPicture = (c: VideoClip, fileTime: number, timelineTime: number): Visual | null => {
        const key = frameKey(c, fileTime);
        if (!key) return engine.visualAt(timelineTime);
        const v = asVisual(ready.get(key));
        return v ? { ...v, mediaId: c.mediaId, mediaTime: fileTime } : null;
      };
      const source: FrameSource = {
        visualAt: (t) => {
          const c = clipAt(clips, t);
          return c ? clipPicture(c, mediaTimeAt(c, t), t) : null;
        },
        transitionAt: (t) => {
          const tr = findTransition(clips, t);
          if (!tr) return null;
          const { prev, next, at } = tr.cut;
          const last = clipPicture(prev, Math.max(prev.inPoint, prev.outPoint - 0.05), clipEnd(prev) - 0.01);
          const first = clipPicture(next, next.inPoint + 0.02, next.start + 0.01);
          const live = source.visualAt(t);
          return t < at
            ? { type: tr.type, progress: tr.progress, from: live ?? last, to: first }
            : { type: tr.type, progress: tr.progress, from: last, to: live ?? first };
        },
        hasClipAt: (t) => !!clipAt(clips, t),
      };

      // 2. Draw and encode every frame
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Could not draw the frames.');
      const sink = new EncodedVideoSink(encoderChoice.codec, W, H, encodeFps);
      let encodeError: unknown = null;
      encoder = new VideoEncoder({ output: (chunk) => sink.add(chunk), error: (e) => (encodeError = e) });
      encoder.configure(encoderChoice.config);
      const total = Math.max(1, Math.ceil(duration * encodeFps));
      const AHEAD = 10;
      started = true;
      for (let i = 0; i < total; i++) {
        if (exportCancelRef.current) throw new ExportCancelled();
        if (encodeError) throw encodeError;
        const t = i / encodeFps;
        for (let j = i; j < Math.min(total, i + AHEAD); j++) for (const key of keysFor(j / encodeFps)) void load(key);
        const needed = keysFor(t);
        for (const key of needed) ready.set(key, await load(key));
        renderFrame(ctx, t, false, source);
        const frame = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / encodeFps), duration: Math.round(1e6 / encodeFps) });
        encoder.encode(frame, { keyFrame: i % (encodeFps * 2) === 0 });
        frame.close();
        // Let go of frames that are behind us
        const keep = new Set<string>();
        for (let j = i; j < Math.min(total, i + AHEAD); j++) for (const key of keysFor(j / encodeFps)) keep.add(key);
        for (const [key, p] of bitmaps) {
          if (keep.has(key)) continue;
          bitmaps.delete(key);
          ready.delete(key);
          void p.then((b) => b?.close());
        }
        while (encoder.encodeQueueSize > 8) await yieldToPage();
        if (i % 6 === 0) {
          report(0.03 + 0.85 * (i / total), 'Saving the frames…');
          await yieldToPage();
        }
      }
      await encoder.flush();
      encoder.close();
      encoder = null;
      if (encodeError) throw encodeError;

      // 3. Sound, mixed offline
      report(0.9, 'Mixing the sound…');
      const wav = await renderSoundMix(project, duration);
      if (exportCancelRef.current) throw new ExportCancelled();

      // 4. Join picture and sound into the MP4
      report(0.94, 'Making your MP4…');
      const up = await fetch(`/api/render/${renderId}/upload/video`, { method: 'POST', body: sink.toBlob() });
      if (!up.ok) throw new Error('Could not hand over the video.');
      if (wav) {
        const upA = await fetch(`/api/render/${renderId}/upload/audio`, { method: 'POST', body: wav });
        if (!upA.ok) throw new Error('Could not hand over the sound.');
      }
      const fin = await fetch(`/api/render/${renderId}/finish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codec: encoderChoice.codec, cleanVoice: !!project.cleanVoice && !!wav, fps: encodeFps }),
      });
      if (!fin.ok) throw new Error((await fin.json().catch(() => ({}))).error || 'Could not make the MP4.');
      renderId = null; // the server removes it after sending
      const mp4Url = trackExportUrl(URL.createObjectURL(await fin.blob()));
      onExportStateChange?.({ recording: false, converting: false });
      onExportBrowserVideo?.(mp4Url, 'composite');
      const a = document.createElement('a');
      a.href = mp4Url;
      a.download = fileName;
      a.click();
      exportOutcomeRef.current = 'ok';
      return true;
    } catch (err) {
      if (err instanceof ExportCancelled) {
        exportOutcomeRef.current = 'cancelled';
        onExportStateChange?.({ recording: false, converting: false });
        return true;
      }
      console.warn('Frame-by-frame save failed:', err);
      if (!started) return false; // nothing done yet: record in real time instead
      onExportStateChange?.({
        recording: false,
        converting: false,
        error: `Saving stopped: ${err instanceof Error ? err.message : String(err)}`,
      });
      return true;
    } finally {
      try {
        encoder?.close();
      } catch {}
      for (const p of bitmaps.values()) void p.then((b) => b?.close());
      if (renderId) void fetch(`/api/render/${renderId}`, { method: 'DELETE' }).catch(() => {});
      setFrameExport(null);
      setIsRecordingBrowser(false);
    }
  };

  frameExportRef.current = handleFrameExport;

  /**
   * Saves several aspect ratios one after the other with the frame-by-frame saver: each ratio is applied to
   * the project, the stage re-renders, one MP4 is saved, and the project's own shape is restored at the end.
   */
  const runBatchExport = async (ratios: string[], opts?: { quality?: ExportQuality; fps?: ExportFps }) => {
    const targets = ratios.filter((r): r is '9:16' | '1:1' | '4:5' | '16:9' => r in ASPECT_DIMENSIONS && r !== 'original');
    if (targets.length === 0) return;
    const original = framingSnapshot(videoNowRef.current);
    const waitFor = async (ready: () => boolean) => {
      const until = Date.now() + 3000;
      while (!ready() && Date.now() < until) {
        await new Promise<void>((resolve) => {
          renderWaitersRef.current.push(resolve);
          setTimeout(resolve, 250);
        });
      }
      // Let the canvas settle at its new size
      await new Promise((r) => setTimeout(r, 60));
    };
    let saved = 0;
    let failed = '';
    try {
      for (let i = 0; i < targets.length; i++) {
        const ratio = targets[i];
        const patch = batchPatch(ratio);
        updateMetaRef.current?.(patch);
        await waitFor(() => videoNowRef.current.aspect === ratio && videoNowRef.current.width === patch.width && videoNowRef.current.height === patch.height);
        batchPhasePrefixRef.current = `Video ${i + 1} of ${targets.length} (${ratio}): `;
        const done = await frameExportRef.current(batchFileName(ratio), opts);
        const outcome = exportOutcomeRef.current;
        if (outcome === 'ok') {
          saved++;
          continue;
        }
        if (outcome === 'error' && !done) failed = 'The one-by-one saver is not available here, so several sizes cannot be saved at once.';
        break;
      }
    } finally {
      batchPhasePrefixRef.current = '';
      updateMetaRef.current?.(original);
      if (failed) onExportStateChange?.({ recording: false, converting: false, error: failed });
      else if (saved > 0 && saved < targets.length) {
        onExportStateChange?.({ recording: false, converting: false, error: `Saved ${saved} of ${targets.length} videos.` });
      }
    }
  };

  // Start an export asked for from the Export step. The MP4 is saved frame by frame; the overlay
  // (transparent WebM) and plain WebM keep the real-time recorder.
  const lastExportNonceRef = useRef<number>(exportRequest?.nonce ?? 0);
  useEffect(() => {
    if (!exportRequest || exportRequest.nonce === lastExportNonceRef.current) return;
    lastExportNonceRef.current = exportRequest.nonce;
    exportFormatRef.current = exportRequest.format;
    const quality: ExportQuality = exportRequest.quality ?? '1080p';
    const fps: ExportFps = exportRequest.fps ?? EXPORT_FPS;
    exportFpsRef.current = fps;
    const { mode: wanted, format } = exportRequest;
    if (wanted === 'composite' && format === 'mp4' && exportRequest.batch && exportRequest.batch.length > 0) {
      void runBatchExport(exportRequest.batch, { quality, fps });
    } else if (wanted === 'composite' && format === 'mp4') {
      void handleFrameExport('urdu_captioned_video.mp4', { quality, fps }).then((done) => {
        if (!done) handleBrowserExport('composite');
      });
    } else {
      handleBrowserExport(wanted);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exportRequest?.nonce]);

  const isLandscapeCanvas = dims.width > dims.height;

  const safeZonePlatform = safeZoneChoice ?? defaultSafeZoneFor(dims.width, dims.height);
  const safeZoneSpec_ = safeZoneSpec(safeZonePlatform);
  const safeShapeFits = fitsSafeZoneShape(safeZoneSpec_, dims.width, dims.height);
  const safeHitIds = safeZoneHits ? safeZoneHits.split(',') : [];

  // The caption strip under the Play bar (hidden only while cropping or drawing blur boxes)
  const showQuickBar = !cropEditing && stageTool !== 'blur' && project.captions.length > 0;

  const applyAspect = (aspect: AspectRatioPreset) => {
    const targetDims =
      aspect === 'original'
        ? croppedSize(video.nativeWidth || 1280, video.nativeHeight || 720, savedCrop)
        : ASPECT_DIMENSIONS[aspect];
    onUpdateVideoMeta?.({ aspect, width: targetDims.width, height: targetDims.height });
  };

  return (
    <div ref={stageRootRef} className="flex flex-col h-full min-h-0 bg-panel border border-slate-800 rounded-xl overflow-hidden">
      {/* One slim toolbar: frame shape on the left, framing + quick tools on the right.
          The Crop and Blur bars take its place while they are open, so the video keeps its size. */}
      <div hidden={cropEditing || stageTool === 'blur'} className="@container relative shrink-0 flex items-center justify-between gap-2 px-3 py-1.5 border-b border-slate-800 bg-app/80">
        <label className="flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-700 bg-panel pl-2 pr-1 py-0.5 focus-within:border-amber-500 focus-within:ring-1 focus-within:ring-amber-500/50" title="Frame shape">
          <RectangleHorizontal className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
          <span className="sr-only">Frame shape</span>
          <select
            value={video.aspect || 'original'}
            onChange={(e) => applyAspect(e.target.value as AspectRatioPreset)}
            className="bg-transparent py-0.5 pr-0.5 text-[11px] font-semibold text-slate-100 focus:outline-none cursor-pointer"
          >
            {ASPECT_CHOICES.map((choice) => (
              <option key={choice.id} value={choice.id}>
                {choice.id === 'original'
                  ? `Original (${video.nativeWidth || video.width}×${video.nativeHeight || video.height})`
                  : `${choice.label}${choice.hint ? ` · ${choice.hint.split(':')[0]}` : ''}`}
              </option>
            ))}
          </select>
        </label>

        <div className="flex min-w-0 items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setStageMenuOpen(false);
              setFramingOpen((open) => !open);
            }}
            aria-expanded={framingOpen}
            className={`px-2 py-1 text-xs font-medium rounded-md border flex items-center gap-1 whitespace-nowrap transition-colors ${
              framingOpen || zoom !== 1 || panX !== 0 || panY !== 0 || fitMode !== 'contain' || !!video.mirror || reframeOn || faces.job?.kind === 'reframe'
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                : 'border-slate-700 text-slate-300 hover:bg-slate-800'
            }`}
            title="How the video sits inside the frame: fit, zoom, mirror and auto-reframe"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden @2xl:inline">Framing</span>
          </button>

          <button
            type="button"
            onClick={() => (cropEditing ? finishCrop(true) : openTool('crop'))}
            aria-pressed={cropEditing}
            disabled={!engine.hasPicture || isRecordingBrowser}
            className={`px-2 py-1 text-xs font-medium rounded-md border flex items-center gap-1 whitespace-nowrap transition-colors disabled:opacity-40 ${
              cropEditing || !isFullCrop(video.crop)
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                : 'border-slate-700 text-slate-300 hover:bg-slate-800'
            }`}
            title={engine.hasPicture ? 'Cut away part of the picture' : 'Add footage to crop it'}
          >
            <Crop className="w-3.5 h-3.5" />
            <span className="hidden @2xl:inline">Crop</span>
          </button>

          <button
            type="button"
            onClick={() => (stageTool === 'blur' ? setStageTool('move') : openTool('blur'))}
            aria-pressed={stageTool === 'blur'}
            disabled={!engine.hasPicture || isRecordingBrowser}
            className={`px-2 py-1 text-xs font-medium rounded-md border flex items-center gap-1 whitespace-nowrap transition-colors disabled:opacity-40 ${
              stageTool === 'blur' || blurAll > 0.01 || blurRegions.length > 0
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                : 'border-slate-700 text-slate-300 hover:bg-slate-800'
            }`}
            title={engine.hasPicture ? 'Blur the whole video or parts of it' : 'Add footage to blur it'}
          >
            <Droplets className="w-3.5 h-3.5" />
            <span className="hidden @2xl:inline">Blur</span>
          </button>

          <button
            type="button"
            onClick={() => setShowSafeZones((v) => !v)}
            aria-pressed={showSafeZones}
            className={`px-2 py-1 text-xs font-medium rounded-md border flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              showSafeZones
                ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300 shadow-sm'
                : 'border-slate-700 text-slate-300 hover:bg-slate-800'
            }`}
            title={showSafeZones ? 'Hide the safe zone guides' : 'Show where TikTok, Reels or YouTube cover the video with their own buttons and text'}
          >
            <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden @2xl:inline">Safe Zones</span>
          </button>
          {showSafeZones && (
            <select
              value={safeZonePlatform}
              onChange={(e) => {
                const next = e.target.value;
                if (!isSafeZonePlatform(next)) return;
                setSafeZoneChoice(next);
                try {
                  window.localStorage.setItem(SAFE_ZONE_KEY, next);
                } catch {}
              }}
              aria-label="Safe zones for which app"
              title="Safe zones for which app"
              className="rounded-md border border-emerald-500/50 bg-app px-1.5 py-1 text-xs font-medium text-slate-200 focus:outline-none focus:border-emerald-400"
            >
              {SAFE_ZONES.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name}
                </option>
              ))}
            </select>
          )}

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setFramingOpen(false);
                setStageMenuOpen((open) => !open);
              }}
              aria-expanded={stageMenuOpen}
              aria-haspopup="menu"
              className={`p-1.5 rounded-md border transition-colors ${
                stageMenuOpen || overlayOnlyPreview || isFullscreen
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                  : 'text-slate-300 hover:text-ink bg-slate-800/80 hover:bg-slate-800 border-slate-700'
              }`}
              title="Stage view options: captions-only preview, snapshot, fullscreen"
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </button>
            {stageMenuOpen && (
              <>
                <div className="fixed inset-0 z-30" onMouseDown={() => setStageMenuOpen(false)} aria-hidden="true" />
                <div
                  role="menu"
                  className="absolute right-0 top-full z-40 mt-1.5 w-48 rounded-xl border border-slate-700 bg-panel p-1 shadow-2xl"
                >
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={overlayOnlyPreview}
                    onClick={() => {
                      setOverlayOnlyPreview((v) => !v);
                      setStageMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-left transition-colors ${
                      overlayOnlyPreview
                        ? 'bg-emerald-500/15 text-emerald-300 font-medium'
                        : 'text-slate-200 hover:bg-slate-800'
                    }`}
                    title={overlayOnlyPreview ? 'Showing captions only (transparent). Click for the full video.' : 'Show captions only, without the video'}
                  >
                    <Eye className="w-3.5 h-3.5 shrink-0" />
                    <span>Overlay-only</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      handleSnapshot();
                      setStageMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-slate-200 hover:bg-slate-800 text-left transition-colors"
                    title="Save this frame as a PNG picture"
                  >
                    <Camera className="w-3.5 h-3.5 shrink-0" />
                    <span>Snapshot</span>
                  </button>
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={isFullscreen}
                    onClick={() => {
                      toggleFullscreen();
                      setStageMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-left transition-colors ${
                      isFullscreen
                        ? 'bg-amber-500/15 text-amber-200 font-medium'
                        : 'text-slate-200 hover:bg-slate-800'
                    }`}
                    title={isFullscreen ? 'Leave full screen (Esc)' : 'Watch full screen'}
                  >
                    <Expand className="w-3.5 h-3.5 shrink-0" />
                    <span>{isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}</span>
                  </button>
                </div>
              </>
            )}
          </div>

          {onToggleFocus && (
            <button
              type="button"
              onClick={onToggleFocus}
              aria-pressed={!!focusMode}
              className={`p-1.5 rounded-md border transition-colors ${
                focusMode
                  ? 'border-amber-500/60 bg-amber-500/20 text-amber-300'
                  : 'text-slate-300 hover:text-ink bg-slate-800/80 hover:bg-slate-800 border-slate-700'
              }`}
              title={focusMode ? 'Back to the normal view (F or Esc)' : 'Focus view: only the video and the timeline (F)'}
            >
              {focusMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>

        {framingOpen && (
          <>
            <div className="fixed inset-0 z-30" onMouseDown={() => setFramingOpen(false)} aria-hidden="true" />
            <div className="absolute right-3 top-full z-40 mt-1.5 w-[min(92vw,300px)] rounded-xl border border-slate-700 bg-panel p-3 shadow-2xl">
              <label className="block text-[11px] font-medium text-slate-300">
                How the video fits the frame
                <select
                  value={fitMode}
                  onChange={(e) => onUpdateVideoMeta?.({ fitMode: e.target.value as VideoFitMode })}
                  className="mt-1 w-full px-2 py-1.5 text-xs bg-app border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-amber-500"
                >
                  <option value="contain">Fit (whole video, no crop)</option>
                  <option value="cover">Fill (crop to the frame)</option>
                  <option value="stretch">Stretch to the frame</option>
                </select>
              </label>

              {fitMode === 'contain' && (
                <label className="mt-2.5 flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={blurPadding}
                    onChange={(e) => onUpdateVideoMeta?.({ blurPadding: e.target.checked })}
                    className="rounded border-slate-600 bg-slate-900 text-amber-500"
                  />
                  Blur the empty bars
                </label>
              )}

              <label className="mt-3 block text-[11px] font-medium text-slate-300">
                <span className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5"><Maximize2 className="w-3 h-3 text-amber-400" /> Zoom</span>
                  <span className="font-mono tabular-nums text-slate-400">{Math.round(zoom * 100)}%</span>
                </span>
                <input
                  type="range"
                  min="0.5"
                  max="2.5"
                  step="0.05"
                  value={zoom}
                  onChange={(e) => onUpdateVideoMeta?.({ zoom: parseFloat(e.target.value) })}
                  className="mt-1 w-full accent-amber-500"
                />
              </label>

              <p className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-500">
                <Move className="w-3 h-3 shrink-0" /> Drag the picture to move it ({panX}%, {panY}%)
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                Drag a caption to move all captions there. Hold Shift to skip the centre snap.
              </p>

              <div className="mt-3 border-t border-slate-800/80 pt-2.5 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onUpdateVideoMeta?.({ mirror: !video.mirror })}
                  aria-pressed={!!video.mirror}
                  disabled={!engine.hasPicture || isRecordingBrowser}
                  className={`flex-1 px-2 py-1.5 text-[11px] font-medium rounded-md border flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 ${
                    video.mirror
                      ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                      : 'border-slate-700 bg-app text-slate-300 hover:bg-slate-800'
                  }`}
                  title="Mirror (flip) the video horizontally"
                >
                  <FlipHorizontal2 className="w-3.5 h-3.5" />
                  Mirror
                </button>
                <button
                  type="button"
                  onClick={() => (faces.job ? faces.cancel() : void faces.runReframe())}
                  disabled={!engine.hasPicture || isRecordingBrowser || (!!faces.job && faces.job.kind !== 'reframe')}
                  aria-pressed={reframeOn}
                  className={`flex-1 px-2 py-1.5 text-[11px] font-medium rounded-md border flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 ${
                    reframeOn || faces.job?.kind === 'reframe'
                      ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                      : 'border-slate-700 bg-app text-slate-300 hover:bg-slate-800'
                  }`}
                  title={
                    faces.job?.kind === 'reframe'
                      ? 'Stop finding faces'
                      : hasReframe
                        ? 'Find the faces again (after adding or changing footage)'
                        : "Keep the speaker's face in the frame: finds faces in the footage and moves the frame with them (turns a landscape clip into a 9:16 one)"
                  }
                >
                  {faces.job?.kind === 'reframe' ? <X className="w-3.5 h-3.5" /> : <ScanFace className="w-3.5 h-3.5" />}
                  {faces.job?.kind === 'reframe' ? `${Math.round(faces.job.progress * 100)}%` : 'Auto-reframe'}
                </button>
              </div>

              {hasReframe && (
                <div className="mt-3 rounded-lg border border-slate-700 bg-app p-2 text-[11px] text-slate-300">
                  <label className="flex items-center gap-2 cursor-pointer font-medium">
                    <input
                      type="checkbox"
                      checked={reframeOn}
                      onChange={(e) => onUpdateVideoMeta?.({ reframe: { tracks: reframeTracks, enabled: e.target.checked } })}
                      className="rounded border-slate-600 bg-slate-900 text-amber-500"
                    />
                    <ScanFace className="w-3 h-3 text-amber-400" /> Follow faces (auto-reframe)
                  </label>
                  <p className="mt-1 text-slate-500">
                    {!reframeOn
                      ? 'Off: the video is framed by hand.'
                      : reframeApplies
                        ? 'Dragging the picture nudges it on top of the face tracking.'
                        : fitMode !== 'cover'
                          ? 'Used with "Fill" only: pick Fill above to follow the faces.'
                          : "Not needed: the frame already has the footage's shape."}
                  </p>
                  <button
                    type="button"
                    onClick={() => onUpdateVideoMeta?.({ reframe: undefined })}
                    className="mt-1.5 text-amber-300 hover:text-amber-200 font-medium"
                  >
                    Clear auto-reframe
                  </button>
                </div>
              )}

              {(zoom !== 1 || panX !== 0 || panY !== 0) && (
                <button
                  type="button"
                  onClick={() => onUpdateVideoMeta?.({ zoom: 1, panX: 0, panY: 0 })}
                  className="mt-2 w-full px-2 py-1.5 text-[11px] font-medium text-amber-300 hover:text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-md"
                >
                  Reset zoom and position
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {cropEditing && (
        // Takes the place of the main toolbar while open, so the video keeps its size
        <div className="shrink-0 flex flex-wrap items-center gap-2 px-3 py-2 border-b border-slate-800 bg-amber-500/5 text-[11px] text-slate-300">
          <span className="flex items-center gap-1 font-semibold text-amber-200" title="Drag the box or its handles">
            <Crop className="w-3.5 h-3.5" /> Crop
          </span>
          <div role="radiogroup" aria-label="Crop shape" className="flex items-center rounded-lg border border-slate-700 bg-panel p-0.5">
            {CROP_RATIOS.map((r) => (
              <button
                key={r.id}
                type="button"
                role="radio"
                aria-checked={cropRatioId === r.id}
                onClick={() => chooseCropRatio(r.id)}
                className={`rounded-md px-2 py-0.5 font-semibold ${
                  cropRatioId === r.id ? 'bg-amber-500 text-on-accent' : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
          <span className="font-mono tabular-nums text-slate-500">
            {Math.round(cropDraft.w * pictureW)}×{Math.round(cropDraft.h * pictureH)}
          </span>
          <div className="ml-auto flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setCropRatioId('free');
                setCropDraft(FULL_RECT);
              }}
              className="px-2 py-1 rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800"
            >
              Reset
            </button>
            <button
              type="button"
              onClick={() => finishCrop(false)}
              className="px-2 py-1 rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => finishCrop(true)}
              className="px-2.5 py-1 rounded-md bg-amber-500 hover:bg-amber-400 text-on-accent font-semibold"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {stageTool === 'blur' && (
        // Takes the place of the main toolbar while open (two short rows), so the video barely changes size.
        // Both rows keep their layout while a box is drawn or dragged, so nothing moves under the pointer.
        <div className="shrink-0 flex flex-col gap-1.5 px-3 py-1.5 border-b border-slate-800 bg-amber-500/5 text-[11px] text-slate-300">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
            <span className="flex items-center gap-1 font-semibold text-amber-200">
              <Droplets className="w-3.5 h-3.5" /> Blur
            </span>
            <label className="flex items-center gap-1.5 cursor-pointer" title="Blur the whole video">
              <input
                type="checkbox"
                checked={blurAll > 0.01}
                onChange={(e) => onUpdateVideoMeta?.({ blurAll: e.target.checked ? 0.4 : 0 })}
                className="rounded border-slate-600 bg-slate-900 text-amber-500"
              />
              Whole video
            </label>
            {blurAll > 0.01 && (
              <input
                type="range"
                min="0.05"
                max="1"
                step="0.05"
                value={blurAll}
                onChange={(e) => onUpdateVideoMeta?.({ blurAll: parseFloat(e.target.value) })}
                className="w-20 accent-amber-500"
                aria-label="Whole video blur strength"
                title="How strong the whole-video blur is"
              />
            )}
            <span className="h-4 w-px bg-slate-700" aria-hidden="true" />
            <button
              type="button"
              onClick={addBlurRegion}
              className="px-2 py-0.5 rounded-md border border-slate-700 text-slate-200 hover:bg-slate-800 flex items-center gap-1"
              title="Add a blur box in the middle of the video"
            >
              <Plus className="w-3 h-3" /> Area
            </button>
            {panelRegions.length === 0 ? (
              <span className="text-slate-500">or click / drag on the video</span>
            ) : (
              panelRegions.map((r, i) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedBlurId(r.id)}
                  aria-pressed={r.id === selectedBlurId}
                  className={`px-2 py-0.5 rounded-md border ${
                    r.id === selectedBlurId
                      ? 'border-amber-500 bg-amber-500/15 text-amber-100'
                      : 'border-slate-700 text-slate-400 hover:bg-slate-800'
                  }`}
                >
                  {i + 1}
                </button>
              ))
            )}
            <button
              type="button"
              onClick={() => setStageTool('move')}
              className="ml-auto px-2.5 py-0.5 rounded-md bg-amber-500 hover:bg-amber-400 text-on-accent font-semibold"
            >
              Done
            </button>
          </div>

          {/* Settings of the picked area; greyed out (same size) when none is picked */}
          {(() => {
            const shownBlur: BlurRegion = panelBlur ?? { id: '', x: 0, y: 0, w: 0, h: 0, shape: 'rect', mode: 'blur', strength: 0.6 };
            const seg = (on: boolean) => `rounded px-1.5 py-0.5 font-semibold ${on ? 'bg-amber-500 text-on-accent' : 'text-slate-300 hover:bg-slate-800'}`;
            return (
            <fieldset
              disabled={!panelBlur}
              title={panelBlur ? undefined : 'Click a spot on the video, or pick an area, to change its settings'}
              className={`m-0 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5 border-0 p-0 ${panelBlur ? '' : 'opacity-45'}`}
            >
              <div className="flex items-center rounded-md border border-slate-700 bg-panel p-0.5" role="radiogroup" aria-label="Area shape">
                {(['rect', 'ellipse'] as const).map((shape) => (
                  <button key={shape} type="button" role="radio" aria-checked={shownBlur.shape === shape}
                    onClick={() => updateBlurRegion(shownBlur.id, { shape })} className={seg(shownBlur.shape === shape)}>
                    {shape === 'rect' ? 'Box' : 'Oval'}
                  </button>
                ))}
              </div>
              <div className="flex items-center rounded-md border border-slate-700 bg-panel p-0.5" role="radiogroup" aria-label="Area effect">
                {(['blur', 'pixelate'] as const).map((mode) => (
                  <button key={mode} type="button" role="radio" aria-checked={shownBlur.mode === mode}
                    onClick={() => updateBlurRegion(shownBlur.id, { mode })} className={seg(shownBlur.mode === mode)}>
                    {mode === 'blur' ? 'Blur' : 'Pixelate'}
                  </button>
                ))}
              </div>
              <input
                type="range"
                min="0.1"
                max="1"
                step="0.05"
                value={shownBlur.strength}
                onChange={(e) => updateBlurRegion(shownBlur.id, { strength: parseFloat(e.target.value) })}
                className="w-20 accent-amber-500"
                aria-label="Strength"
                title="Strength"
              />
              <span className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => updateBlurRegion(shownBlur.id, { start: Math.min(currentTime, shownBlur.end ?? Infinity) })}
                  className="px-1.5 py-0.5 rounded border border-slate-700 hover:bg-slate-800"
                  title="Start showing this area at the playhead"
                >
                  {typeof shownBlur.start === 'number' ? formatStageClock(shownBlur.start) : 'Start'}
                </button>
                <span className="text-slate-500">–</span>
                <button
                  type="button"
                  onClick={() => updateBlurRegion(shownBlur.id, { end: Math.max(currentTime, shownBlur.start ?? 0) })}
                  className="px-1.5 py-0.5 rounded border border-slate-700 hover:bg-slate-800"
                  title="Stop showing this area at the playhead"
                >
                  {typeof shownBlur.end === 'number' ? formatStageClock(shownBlur.end) : 'End'}
                </button>
                {(typeof shownBlur.start === 'number' || typeof shownBlur.end === 'number') && (
                  <button
                    type="button"
                    onClick={() => updateBlurRegion(shownBlur.id, { start: undefined, end: undefined })}
                    className="px-1 py-0.5 rounded text-amber-300 hover:text-amber-200"
                    title="Show this area for the whole clip"
                  >
                    All
                  </button>
                )}
              </span>
              {faces.job?.kind === 'follow' ? (
                <button
                  type="button"
                  onClick={faces.cancel}
                  className="px-1.5 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-amber-200 flex items-center gap-1"
                  title="Stop following the face"
                >
                  <X className="w-3 h-3" /> {Math.round(faces.job.progress * 100)}%
                </button>
              ) : (
                <button
                  type="button"
                  role="switch"
                  aria-checked={!!shownBlur.track}
                  disabled={!!faces.job}
                  onClick={() =>
                    shownBlur.track
                      ? updateBlurRegion(shownBlur.id, { ...blurRectAt(shownBlur, currentTime), track: undefined })
                      : void faces.runFollow(shownBlur, currentTime)
                  }
                  className={`px-1.5 py-0.5 rounded border flex items-center gap-1 ${
                    shownBlur.track ? 'border-amber-500 bg-amber-500/15 text-amber-100' : 'border-slate-700 hover:bg-slate-800'
                  }`}
                  title={
                    shownBlur.track
                      ? 'Following a face. Click to keep the area still again (after changing its times, switch off and on to follow again).'
                      : 'Put the area on a face at the playhead, then click: the area moves with that face'
                  }
                >
                  <ScanFace className="w-3 h-3" /> Follow face
                </button>
              )}
              <button
                type="button"
                onClick={() => removeBlurRegion(shownBlur.id)}
                className="ml-auto p-1 rounded-md border border-red-500/30 text-red-300 hover:bg-red-500/10"
                title="Delete this area"
                aria-label="Delete this area"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </fieldset>
            );
          })()}
        </div>
      )}

      {/* Video Canvas Area — fills available stage cleanly & supports drag-to-pan */}
      <div className="relative flex-1 min-h-0 flex items-center justify-center p-2 ucs-stage-matte overflow-hidden">
        {engine.players}

        <div
          className="relative flex items-center justify-center shadow-2xl border border-slate-800/80 rounded-lg overflow-hidden bg-black"
          style={{
            aspectRatio: `${dims.width} / ${dims.height}`,
            height: isLandscapeCanvas ? 'auto' : '100%',
            width: isLandscapeCanvas ? '100%' : 'auto',
            maxHeight: '100%',
            maxWidth: '100%',
          }}
        >
          <canvas
            ref={canvasRef}
            width={dims.width}
            height={dims.height}
            onPointerDown={handleStagePointerDown}
            onPointerMove={handleStagePointerMove}
            onPointerUp={handleStagePointerUp}
            onPointerCancel={handleStagePointerUp}
            onPointerLeave={() => setHover(null)}
            onDoubleClick={handleStageDoubleClick}
            className={`w-full h-full object-contain block touch-none ${
              captionGuides || captionHover ? 'cursor-move' : 'cursor-grab active:cursor-grabbing'
            }`}
            title={
              captionHover === 'caption'
                ? 'Drag to move this caption (hold Ctrl to move every caption)'
                : captionHover === 'emoji'
                  ? 'Drag to place emojis'
                  : captionHover === 'credit'
                    ? 'Drag to move the credit line (it stays put when you move the captions)'
                    : 'Drag to move the picture'
            }
          />

          {/* Caption outline and centre guides while placing captions (not part of the video) */}
          <div
            ref={captionOutlineRef}
            aria-hidden="true"
            className="pointer-events-none absolute rounded-md border border-dashed border-amber-300/80"
            style={{ display: 'none' }}
          />
          {captionGuides?.v && (
            <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-amber-400/80" />
          )}
          {captionGuides?.h && (
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-amber-400/80" />
          )}

          {/* Safe zones: where the chosen app covers the video (guide only, never exported) */}
          {showSafeZones && (
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 overflow-hidden select-none">
              {safeZoneSpec_.covered.map((z) => {
                const hit = safeHitIds.includes(z.id);
                const edge = z.label === 'Edge';
                return (
                  <div
                    key={z.id}
                    className={`absolute flex items-center justify-center ${
                      hit ? 'bg-rose-500/35 border border-rose-400' : edge ? 'bg-rose-500/10' : 'bg-rose-500/15 border border-dashed border-rose-400/50'
                    }`}
                    style={{ left: `${z.rect.x * 100}%`, top: `${z.rect.y * 100}%`, width: `${z.rect.w * 100}%`, height: `${z.rect.h * 100}%` }}
                  >
                    {!edge && (
                      <span
                        className={`text-[11px] font-medium text-white bg-black/80 px-1.5 py-0.5 rounded whitespace-nowrap ${
                          z.id === 'actions' ? '-rotate-90' : ''
                        }`}
                      >
                        {z.label}
                      </span>
                    )}
                  </div>
                );
              })}
              <div
                className="absolute border border-emerald-400/70 rounded-md"
                style={{
                  left: `${safeZoneSpec_.safe.x * 100}%`,
                  top: `${safeZoneSpec_.safe.y * 100}%`,
                  width: `${safeZoneSpec_.safe.w * 100}%`,
                  height: `${safeZoneSpec_.safe.h * 100}%`,
                }}
              >
                <span className="absolute top-1 left-1 text-[11px] font-semibold text-white bg-black/80 border border-emerald-400/60 px-1.5 py-0.5 rounded whitespace-nowrap">
                  ✓ Safe on {safeZoneSpec_.name}
                </span>
                {(safeHitIds.length > 0 || !safeShapeFits) && (
                  <span className="absolute bottom-1 inset-x-1 text-center text-[11px] font-medium text-white bg-black/80 border border-amber-400/70 px-1.5 py-1 rounded">
                    {safeHitIds.length > 0
                      ? `Captions run under: ${safeZoneSpec_.covered.filter((z) => safeHitIds.includes(z.id)).map((z) => z.label).join(', ')}`
                      : `${safeZoneSpec_.name} is made for ${safeZoneSpec_.shape === 'vertical' ? '9:16' : '16:9'} video`}
                  </span>
                )}
              </div>
            </div>
          )}


          {cropEditing && (
            <div
              className="absolute inset-0 overflow-hidden touch-none"
              onPointerDown={handleBoxPointerDown}
              onPointerMove={handleBoxPointerMove}
              onPointerUp={handleBoxPointerUp}
              onPointerCancel={handleBoxPointerUp}
            >
              <div
                data-box="crop"
                className="absolute cursor-move border-2 border-amber-400"
                style={{ ...toFramePct(cropDraft), boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.6)' }}
              >
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                  {Array.from({ length: 9 }).map((_, i) => (
                    <div key={i} className="border border-white/15" />
                  ))}
                </div>
                {HANDLES.map((h) => (
                  <div
                    key={h.id}
                    data-box="crop"
                    data-handle={h.id}
                    className={`absolute h-3.5 w-3.5 rounded-sm border-2 border-slate-950 bg-amber-400 ${h.className}`}
                    style={{ cursor: h.cursor }}
                  />
                ))}
              </div>
            </div>
          )}

          {stageTool === 'blur' && (
            <div
              className="absolute inset-0 overflow-hidden touch-none cursor-crosshair"
              onPointerDown={handleBoxPointerDown}
              onPointerMove={handleBoxPointerMove}
              onPointerUp={handleBoxPointerUp}
              onPointerCancel={handleBoxPointerUp}
            >
              {blurRegions.map((r, i) => {
                const selected = r.id === selectedBlurId;
                const active = isBlurRegionActive(r, currentTime);
                return (
                  <div
                    key={r.id}
                    data-box={r.id}
                    className={`absolute cursor-move border-2 ${r.shape === 'ellipse' ? 'rounded-[50%]' : 'rounded-sm'} ${
                      selected ? 'border-amber-400' : 'border-dashed border-white/70'
                    } ${active ? '' : 'opacity-40'}`}
                    style={toFramePct(blurRectAt(r, currentTime))}
                    title={active ? `Area ${i + 1}${r.track ? ' (follows a face)' : ''}` : `Area ${i + 1} (not shown at this moment)`}
                  >
                    <span className="pointer-events-none absolute left-1 top-0.5 rounded bg-slate-950/70 px-1 text-[11px] font-semibold text-amber-100">
                      {i + 1}
                    </span>
                    {selected &&
                      HANDLES.map((h) => (
                        <div
                          key={h.id}
                          data-box={r.id}
                          data-handle={h.id}
                          className={`absolute h-3 w-3 rounded-sm border-2 border-slate-950 bg-amber-400 ${h.className}`}
                          style={{ cursor: h.cursor }}
                        />
                      ))}
                  </div>
                );
              })}
            </div>
          )}

          {(faces.job || faces.error) && !frameExport && (
            <div className="absolute inset-x-3 top-3 z-20 rounded-lg bg-panel/95 px-3 py-2 text-xs text-slate-200 shadow-lg" role="status">
              {faces.job ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium flex items-center gap-1.5">
                      <ScanFace className="w-3.5 h-3.5 text-amber-400" /> {faces.job.label}
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="font-mono tabular-nums text-slate-400">{Math.round(faces.job.progress * 100)}%</span>
                      <button type="button" onClick={faces.cancel} className="px-2 py-0.5 rounded-md border border-slate-700 hover:bg-slate-800">
                        Cancel
                      </button>
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-800">
                    <div className="h-full bg-amber-500 transition-[width]" style={{ width: `${Math.round(faces.job.progress * 100)}%` }} />
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-red-300">{faces.error}</span>
                  <button type="button" onClick={faces.clearError} className="p-0.5 rounded hover:bg-slate-800" aria-label="Close">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}

          {frameExport && (
            <div className="absolute inset-x-3 top-3 rounded-lg bg-panel/95 px-3 py-2 text-xs text-slate-200 shadow-lg">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{frameExport.phase}</span>
                <span className="font-mono tabular-nums text-slate-400">{Math.round(frameExport.progress * 100)}%</span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-800">
                <div className="h-full bg-amber-500 transition-[width]" style={{ width: `${Math.round(frameExport.progress * 100)}%` }} />
              </div>
            </div>
          )}
          {isRecordingBrowser && !frameExport && (
            <div className="absolute top-3 left-3 px-2.5 py-1.5 rounded-lg bg-red-600/95 text-white text-xs font-mono flex items-center gap-2 shadow-lg">
              <span>
                Recording {recordingMode === 'overlay' ? 'Overlay' : 'Video'} ({currentTime.toFixed(1)}s / {duration.toFixed(1)}s)
              </span>
              <button
                type="button"
                onClick={handleStopBrowserExport}
                className="px-2 py-0.5 bg-white text-red-700 font-sans font-semibold rounded hover:bg-slate-100"
              >
                Stop &amp; Save Now
              </button>
            </div>
          )}

        </div>

      </div>

      {/* Transport: play, scrub and time. Saving the video lives in the export step. */}
      <div className="shrink-0 px-3 sm:px-4 py-2.5 bg-panel border-t border-slate-800 flex items-center gap-2.5">
        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'Pause video (Space)' : 'Play video (Space)'}
          title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
          className={`w-[84px] py-1.5 text-xs font-semibold rounded-lg transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 shadow-sm ${
            isPlaying
              ? 'bg-amber-500 hover:bg-amber-400 text-on-accent ring-2 ring-amber-400/60 ring-offset-1 ring-offset-panel shadow-amber-500/25'
              : 'bg-amber-500 hover:bg-amber-400 text-on-accent'
          }`}
        >
          {isPlaying ? (
            <>
              <Pause className="w-3.5 h-3.5 fill-current shrink-0" />
              <span>Pause</span>
            </>
          ) : (
            <>
              <Play className="w-3.5 h-3.5 fill-current shrink-0" />
              <span>Play</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => onTimeUpdate(0)}
          className="p-1.5 text-slate-400 hover:text-slate-200 bg-slate-800/70 hover:bg-slate-800 rounded-lg transition-colors shrink-0"
          title="Back to the start"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>

        {engine.videoClips.length + engine.audioClips.length > 0 && (
          <button
            type="button"
            onClick={() => setIsMuted((m) => !m)}
            className="p-1.5 text-slate-400 hover:text-slate-200 bg-slate-800/70 hover:bg-slate-800 rounded-lg transition-colors shrink-0"
            title={isMuted ? 'Unmute' : 'Mute'}
          >
            {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
        )}

        <input
          type="range"
          min={0}
          max={duration}
          step={0.05}
          value={Math.min(currentTime, duration)}
          onChange={(e) => {
            const t = parseFloat(e.target.value);
            seekTargetRef.current = t;
            onTimeUpdate(t);
            engine.sync(t, isPlaying);
          }}
          aria-label="Position in the video"
          className="min-w-0 flex-1 accent-amber-500"
        />

        <div className="shrink-0 flex items-center gap-1.5 text-xs font-mono tabular-nums text-slate-400">
          <span
            className={`inline-block h-2 w-2 rounded-full transition-colors ${
              isPlaying ? 'bg-amber-400 animate-pulse' : 'bg-slate-600'
            }`}
            title={isPlaying ? 'Playing' : 'Paused'}
          />
          <span>
            {formatStageClock(currentTime)} / {formatStageClock(duration)}
          </span>
        </div>

        {isRecordingBrowser && (
          <button
            type="button"
            onClick={handleStopBrowserExport}
            className="px-3 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {frameExport ? 'Cancel' : 'Stop & Download Now'}
          </button>
        )}
      </div>
      {/* Caption quick-bar: its own strip under the Play bar, never over the video. Font, size, look and
          position apply to every caption, so it stays in place the whole time (no layout jumps). */}
      {showQuickBar && (
        <div
          className="@container shrink-0 flex flex-wrap items-center justify-center gap-1 px-2 py-1 bg-panel border-t border-slate-800 text-xs text-slate-200 select-none"
          aria-label="Caption quick settings"
        >
          {/* Urdu Font Selector */}
          <div className="flex items-center gap-1 border-r border-slate-700/80 pr-1.5">
            <Type className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <select
              value={style.fontFamily}
              onChange={(e) => onUpdateStyle?.({ fontFamily: e.target.value })}
              className="bg-slate-800/90 hover:bg-slate-800 text-slate-100 text-[11px] font-medium rounded-lg px-2 py-1 border border-slate-700 focus:outline-none focus:border-amber-400 cursor-pointer max-w-[96px] truncate"
              title="Quick change Urdu font"
            >
              <option value="Noto Nastaliq Urdu">Noto Nastaliq</option>
              <option value="Jameel Noori Nastaleeq">Jameel Noori</option>
              <option value="Gulzar">Gulzar</option>
              <option value="Amiri">Amiri</option>
              <option value="Noto Sans Arabic">Modern Sans</option>
            </select>
          </div>

          {/* Font Size Steppers */}
          <div className="flex items-center gap-0.5 bg-slate-800/80 rounded-lg p-0.5 border border-slate-700/80">
            <button
              type="button"
              onClick={() => {
                const cur = style.fontScale ?? 1.0;
                const next = Math.max(0.7, Math.round((cur - 0.05) * 20) / 20);
                onUpdateStyle?.({ fontScale: next });
              }}
              title="Decrease font size (A-)"
              className="px-2 min-h-7 rounded text-[11px] font-bold text-slate-300 hover:text-amber-400 hover:bg-slate-700/80 transition-colors"
            >
              A⁻
            </button>
            <span className="px-1 text-[11px] font-mono font-medium text-amber-300 min-w-[32px] text-center">
              {Math.round((style.fontScale ?? 1.0) * 100)}%
            </span>
            <button
              type="button"
              onClick={() => {
                const cur = style.fontScale ?? 1.0;
                const next = Math.min(1.6, Math.round((cur + 0.05) * 20) / 20);
                onUpdateStyle?.({ fontScale: next });
              }}
              title="Increase font size (A+)"
              className="px-2 min-h-7 rounded text-[11px] font-bold text-slate-300 hover:text-amber-400 hover:bg-slate-700/80 transition-colors"
            >
              A⁺
            </button>
          </div>

          {onUpdateCaptionPlacement && (
            <button
              type="button"
              aria-pressed={allCaptionsSelected}
              onClick={() => setAllCaptionsSelected((selected) => !selected)}
              title={allCaptionsSelected ? 'Drag any caption to move them all. Click again to move one caption at a time.' : 'Select all captions for positioning'}
              className={`px-2 py-1 rounded-lg border text-[11px] font-semibold whitespace-nowrap transition-colors ${
                allCaptionsSelected
                  ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                  : 'bg-slate-800/80 border-slate-700 text-slate-200 hover:text-amber-300'
              }`}
            >
              {allCaptionsSelected ? 'All captions selected' : 'Select all captions'}
            </button>
          )}

          {/* Position Snap Buttons (Top / Mid / Bot) */}
          <div className="flex items-center gap-0.5 bg-slate-800/80 rounded-lg p-0.5 border border-slate-700/80">
            <button
              type="button"
              onClick={() => placeAllCaptions({ position: 0.20 })}
              title="Put every caption at the top"
              className={`px-2 min-h-7 rounded text-[11px] font-semibold transition-colors ${
                Math.abs((style.position ?? 0.58) - 0.20) < 0.05
                  ? 'bg-amber-500/30 text-amber-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Top
            </button>
            <button
              type="button"
              onClick={() => placeAllCaptions({ position: 0.50 })}
              title="Put every caption in the middle"
              className={`px-2 min-h-7 rounded text-[11px] font-semibold transition-colors ${
                Math.abs((style.position ?? 0.58) - 0.50) < 0.05
                  ? 'bg-amber-500/30 text-amber-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Mid
            </button>
            <button
              type="button"
              onClick={() => placeAllCaptions({ position: 0.75 })}
              title="Put every caption at the bottom"
              className={`px-2 min-h-7 rounded text-[11px] font-semibold transition-colors ${
                Math.abs((style.position ?? 0.58) - 0.75) < 0.05
                  ? 'bg-amber-500/30 text-amber-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Bot
            </button>
          </div>

          {/* This caption has its own spot: send it back, or use the spot for every caption */}
          {activeCaption && (activeCaption.posX !== undefined || activeCaption.posY !== undefined) && onUpdateCaptionPlacement && (
            <div className="flex items-center gap-0.5 bg-slate-800/80 rounded-lg p-0.5 border border-amber-500/40">
              <span className="px-1 text-[11px] text-amber-300">Own spot</span>
              <button
                type="button"
                onClick={() =>
                  onUpdateCaptionPlacement({
                    captions: project.captions.map((c) => {
                      if (c.id !== activeCaption.id) return c;
                      const { posX: _x, posY: _y, ...rest } = c;
                      return rest;
                    }),
                  })
                }
                title="Put this caption back where the others are"
                className="px-2 min-h-7 rounded text-[11px] font-semibold text-slate-300 hover:text-amber-300"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={() => {
                  const spot = captionSpot(style, activeCaption);
                  placeAllCaptions({ positionX: spot.x, position: spot.y });
                }}
                title="Move every caption to this caption's spot"
                className="px-2 min-h-7 rounded text-[11px] font-semibold text-slate-300 hover:text-amber-300"
              >
                Use for all
              </button>
            </div>
          )}

          {/* More styles */}
          {onSelectTarget && (
            <button
              type="button"
              onClick={() => onSelectTarget('style')}
              className="px-2 min-h-7 rounded-md text-[11px] font-semibold bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 flex items-center gap-1 transition-colors"
              title="Open full caption style controls"
            >
              <span>More styles →</span>
            </button>
          )}

        </div>
      )}
    </div>
  );
};

import React, { useEffect, useRef, useState, useCallback } from 'react';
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
} from 'lucide-react';
import {
  ASPECT_DIMENSIONS,
  AspectRatioPreset,
  Caption,
  CaptionsProject,
  OverlayConfig,
  resolveOverlay,
  VideoFitMode,
  VideoMetadata,
} from '../types/studio';
import {
  getEmojiBlinkOpacity,
  normalizeUrduText,
} from '../utils/urduSegmenter';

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

/** Film grain, light leaks, glow, tint, vignette and cinema bars, drawn over the picture. */
export function drawVideoEffects(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  t: number,
  scale: number,
  ov: OverlayConfig
) {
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
  transparentMode: boolean
) {
  const total = Math.max(0.5, ov.titleSeconds);
  if (t < 0 || t > total) return;
  const fadeIn = Math.min(1, t / 0.4);
  const fadeOut = Math.min(1, (total - t) / 0.5);
  const alpha = Math.max(0, Math.min(fadeIn, fadeOut));
  const slide = (1 - Math.min(1, t / 0.6)) * 24 * scale;

  ctx.save();
  if (!transparentMode) {
    ctx.fillStyle = `rgba(0, 0, 0, ${(0.55 * alpha).toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.globalAlpha = alpha;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const maxW = W * 0.84;
  const titleSize = Math.round(76 * scale);
  ctx.font = `700 ${titleSize}px "${fontFamily || 'Noto Nastaliq Urdu'}", "Noto Nastaliq Urdu", "Plus Jakarta Sans", serif`;
  ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
  ctx.shadowBlur = 18 * scale;
  ctx.fillStyle = ov.captionColor;
  const cy = H * 0.42 + slide;
  ctx.fillText(ov.titleText.trim(), W / 2, cy, maxW);

  const textW = Math.min(maxW, ctx.measureText(ov.titleText.trim()).width);
  ctx.shadowBlur = 0;
  ctx.fillStyle = ov.accentColor;
  const lineW = textW * Math.min(1, t / 0.8);
  ctx.fillRect(W / 2 - lineW / 2, cy + titleSize * 0.75, lineW, Math.max(3, 5 * scale));

  if (ov.titleSubtext.trim()) {
    ctx.font = `600 ${Math.round(34 * scale)}px "${fontFamily || 'Noto Nastaliq Urdu'}", "Noto Nastaliq Urdu", "Plus Jakarta Sans", sans-serif`;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
    ctx.shadowBlur = 10 * scale;
    ctx.fillStyle = ov.accentColor;
    ctx.fillText(ov.titleSubtext.trim(), W / 2, cy + titleSize * 1.45, maxW);
  }
  ctx.restore();
}

/** Which word of the caption is being spoken right now (by word timing when it matches, else evenly). */
function activeWordIndex(caption: Caption, tokenCount: number, t: number): number {
  if (tokenCount <= 0) return -1;
  const words = caption.words;
  if (words && words.length === tokenCount) {
    const found = words.findIndex((w) => t >= w.start && t <= w.end);
    if (found >= 0) return found;
    // between words: keep the last one that already started
    let last = -1;
    words.forEach((w, i) => {
      if (t > w.end) last = i;
    });
    return Math.max(0, last);
  }
  const span = Math.max(0.01, caption.end - caption.start);
  return Math.min(tokenCount - 1, Math.max(0, Math.floor(((t - caption.start) / span) * tokenCount)));
}

interface VideoStageCompositorProps {
  project: CaptionsProject;
  currentTime: number;
  isPlaying: boolean;
  onTimeUpdate: (t: number) => void;
  onTogglePlay: () => void;
  onUpdateVideoMeta?: (patch: Partial<VideoMetadata>) => void;
  sampleType?: 'reference-punjabi' | 'clean-ghazal' | 'noisy-street';
  onExportBrowserVideo?: (blobUrl: string, mode: 'composite' | 'overlay') => void;
  /** Start an export from outside (e.g. the Export step). A new nonce starts a new export. */
  exportRequest?: { nonce: number; mode: 'composite' | 'overlay'; format: 'mp4' | 'webm' };
  onExportStateChange?: (state: { recording: boolean; converting: boolean; error?: string }) => void;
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
  project,
  currentTime,
  isPlaying,
  onTimeUpdate,
  onTogglePlay,
  onUpdateVideoMeta,
  sampleType,
  onExportBrowserVideo,
  exportRequest,
  onExportStateChange,
}) => {
  const exportFormatRef = useRef<'mp4' | 'webm'>('webm');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const lastTickRef = useRef<number>(performance.now());
  const dragStateRef = useRef<{ startX: number; startY: number; initPanX: number; initPanY: number } | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordStopTimerRef = useRef<number | null>(null);
  const exportUrlsRef = useRef<Set<string>>(new Set());

  const [overlayOnlyPreview, setOverlayOnlyPreview] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [framingOpen, setFramingOpen] = useState<boolean>(false);
  // Bumped when the hidden video has a new picture ready, so a paused stage redraws after a seek.
  const [frameTick, setFrameTick] = useState<number>(0);
  const stageRootRef = useRef<HTMLDivElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  useEffect(() => {
    const onChange = () => setIsFullscreen(document.fullscreenElement === stageRootRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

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

  const { video } = project;
  const fitMode: VideoFitMode = video.fitMode || 'contain';
  const zoom = video.zoom ?? 1;
  const panX = video.panX ?? 0;
  const panY = video.panY ?? 0;
  const blurPadding = video.blurPadding ?? true;

  // Determine active canvas dimensions: if "original", use native video resolution
  const dims =
    video.aspect === 'original'
      ? {
          width: video.nativeWidth || video.width || 1280,
          height: video.nativeHeight || video.height || 720,
        }
      : ASPECT_DIMENSIONS[video.aspect] || ASPECT_DIMENSIONS['9:16'];

  const duration = video.duration || 42.0;

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !video.videoUrl) return;
    if (Math.abs(vid.currentTime - currentTime) > 0.25) {
      vid.currentTime = currentTime;
    }
  }, [currentTime, video.videoUrl]);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !video.videoUrl) return;
    if (isPlaying) {
      vid.play().catch(() => {});
    } else {
      vid.pause();
    }
  }, [isPlaying, video.videoUrl]);

  // Load custom font into document.fonts if customFontUrl is configured
  useEffect(() => {
    const { customFontUrl, fontFamily } = project.style;
    if (!customFontUrl || !fontFamily) return;
    try {
      const face = new FontFace(fontFamily, `url("${customFontUrl}")`);
      face.load().then((loaded) => {
        document.fonts.add(loaded);
      }).catch(() => {});
    } catch {}
  }, [project.style.customFontUrl, project.style.fontFamily]);

  // Detect real video dimensions when metadata loads
  const handleLoadedMetadata = () => {
    const vid = videoRef.current;
    if (!vid || !vid.videoWidth || !vid.videoHeight) return;
    if (vid.videoWidth !== video.nativeWidth || vid.videoHeight !== video.nativeHeight) {
      onUpdateVideoMeta?.({
        nativeWidth: vid.videoWidth,
        nativeHeight: vid.videoHeight,
        ...(video.aspect === 'original'
          ? { width: vid.videoWidth, height: vid.videoHeight }
          : {}),
      });
    }
  };

  useEffect(() => {
    if (!isPlaying) {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      return;
    }

    lastTickRef.current = performance.now();
    let currentLocalTime = currentTime;

    const step = (now: number) => {
      const dt = (now - lastTickRef.current) / 1000;
      lastTickRef.current = now;

      if (video.videoUrl && videoRef.current && !videoRef.current.paused) {
        currentLocalTime = videoRef.current.currentTime;
      } else {
        currentLocalTime += dt;
      }

      if (currentLocalTime >= duration) {
        currentLocalTime = 0;
        if (videoRef.current) videoRef.current.currentTime = 0;
      }

      onTimeUpdate(Number(currentLocalTime.toFixed(3)));
      animFrameRef.current = requestAnimationFrame(step);
    };

    animFrameRef.current = requestAnimationFrame(step);
    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [isPlaying, duration, video.videoUrl, onTimeUpdate]);

  const renderFrame = useCallback(
    (ctx: CanvasRenderingContext2D, t: number, transparentMode: boolean) => {
      const W = dims.width;
      const H = dims.height;
      // Scale typography & UI chrome relative to shorter dimension so both 16:9 and 9:16 look balanced
      const refDim = Math.min(W, H);
      const scale = refDim / 1080;
      const { style, captions, emojiSegments } = project;

      ctx.clearRect(0, 0, W, H);

      // 1. Background Video or Sample Backdrop
      if (!transparentMode) {
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, W, H);

        if (video.videoUrl && videoRef.current && videoRef.current.readyState >= 2) {
          const vid = videoRef.current;
          const srcW = vid.videoWidth || video.nativeWidth || W;
          const srcH = vid.videoHeight || video.nativeHeight || H;
          const srcRatio = srcW / srcH;
          const dstRatio = W / H;

          // Optional blurred background fill when fitting a video with letterbox/pillarbox bars
          if (fitMode === 'contain' && blurPadding && Math.abs(srcRatio - dstRatio) > 0.03) {
            ctx.save();
            ctx.filter = `blur(${Math.round(28 * scale)}px) brightness(0.45)`;
            const coverScale = Math.max(W / srcW, H / srcH) * 1.08;
            const bgW = srcW * coverScale;
            const bgH = srcH * coverScale;
            ctx.drawImage(vid, (W - bgW) / 2, (H - bgH) / 2, bgW, bgH);
            ctx.restore();
          }

          // Compute destination box based on user's chosen fitMode, zoom, and panX/panY
          let drawW = W;
          let drawH = H;
          if (fitMode === 'contain') {
            const fitScale = Math.min(W / srcW, H / srcH);
            drawW = srcW * fitScale;
            drawH = srcH * fitScale;
          } else if (fitMode === 'cover') {
            const coverScale = Math.max(W / srcW, H / srcH);
            drawW = srcW * coverScale;
            drawH = srcH * coverScale;
          }

          drawW *= zoom;
          drawH *= zoom;
          const offsetX = (W - drawW) / 2 + (panX / 100) * W;
          const offsetY = (H - drawH) / 2 + (panY / 100) * H;

          ctx.save();
          ctx.drawImage(vid, offsetX, offsetY, drawW, drawH);
          ctx.restore();
        } else {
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

      // 1b. Overlay effects that sit on the picture (under the captions)
      const ov = resolveOverlay(style);
      if (!transparentMode) {
        drawVideoEffects(ctx, W, H, t, scale, ov);
      }

      // 2. Active Urdu Caption OR 5Hz Blinking Emoji Cluster
      const anchorY = H * style.position;
      const fontScale = style.fontScale ?? 1.0;
      const captionFontSize = Math.round(44 * scale * fontScale);
      const emojiFontSize = Math.round(46 * scale * fontScale);
      const creditFontSize = Math.round(22 * scale);
      const maxTextWidth = Math.round(W * 0.88);

      const activeCaption = captions.find((c) => t >= c.start && t <= c.end);
      const activeEmojiSeg = emojiSegments.find((s) => t >= s.start && t <= s.end);

      if (activeCaption) {
        let alpha = 1.0;
        if (activeCaption.fadeOut && activeCaption.end - t <= 0.3 && activeCaption.end - activeCaption.start > 0.35) {
          alpha = Math.max(0, (activeCaption.end - t) / 0.3);
        }

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.direction = 'rtl';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `600 ${captionFontSize}px "${style.fontFamily || 'Noto Nastaliq Urdu'}", "Noto Nastaliq Urdu", serif`;

        const cleanUrdu = normalizeUrduText(activeCaption.text);
        const tokens = cleanUrdu.split(/\s+/).filter(Boolean);
        const fullW = ctx.measureText(cleanUrdu).width;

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
          lines = [{ text: cleanUrdu, tokens, width: fullW, startWordIdx: 0 }];
        }

        const lineHeight = Math.round(captionFontSize * 1.8);
        const totalHeight = lines.length === 1 ? captionFontSize : lineHeight + captionFontSize * 0.4;
        const maxLineWidth = Math.max(...lines.map((l) => l.width));
        const overallFit = Math.min(1, maxTextWidth / Math.max(1, maxLineWidth));

        // Chromatic aberration for retro look
        if (style.retro && style.grading.chromaticAberration > 0.02) {
          const shift = Math.round(style.grading.chromaticAberration * 12 * scale);
          lines.forEach((line, lineIdx) => {
            const yOff = lines.length === 1 ? anchorY : anchorY - lineHeight * 0.45 + lineIdx * lineHeight;
            ctx.fillStyle = 'rgba(255, 50, 80, 0.42)';
            ctx.fillText(line.text, W / 2 - shift, yOff, maxTextWidth);
            ctx.fillStyle = 'rgba(0, 230, 255, 0.42)';
            ctx.fillText(line.text, W / 2 + shift, yOff, maxTextWidth);
          });
        }

        // "Box" look: a rounded dark plate behind the text
        if (ov.captionLook === 'box') {
          const padX = 30 * scale;
          const boxW = maxLineWidth * overallFit + padX * 2;
          const boxH = totalHeight * 1.5;
          ctx.save();
          ctx.fillStyle = 'rgba(0, 0, 0, 0.64)';
          ctx.beginPath();
          ctx.roundRect(W / 2 - boxW / 2, anchorY - boxH / 2, boxW, boxH, 18 * scale);
          ctx.fill();
          ctx.restore();
        }

        const baseColor = ov.captionColor;
        const paint = (str: string, x: number, y: number, align: CanvasTextAlign, color: string) => {
          ctx.textAlign = align;
          if (ov.captionLook === 'outline') {
            ctx.save();
            ctx.shadowColor = 'transparent';
            ctx.lineJoin = 'round';
            ctx.lineWidth = captionFontSize * 0.16;
            ctx.strokeStyle = 'rgba(0, 0, 0, 0.95)';
            ctx.strokeText(str, x, y);
            ctx.restore();
          }
          ctx.shadowColor =
            ov.captionLook === 'neon' ? ov.accentColor : ov.captionLook === 'box' ? 'rgba(0,0,0,0.35)' : 'rgba(0, 0, 0, 0.94)';
          ctx.shadowBlur = (ov.captionLook === 'neon' ? 26 : ov.captionLook === 'box' ? 6 : 16) * scale;
          ctx.shadowOffsetY = (ov.captionLook === 'neon' ? 0 : 3) * scale;
          ctx.fillStyle = color;
          ctx.fillText(str, x, y);
          if (ov.captionLook === 'neon') ctx.fillText(str, x, y);
        };

        const spokenIdx = ov.wordHighlight ? activeWordIndex(activeCaption, tokens.length, t) : -1;

        lines.forEach((line, lineIdx) => {
          ctx.save();
          const lineY = lines.length === 1 ? anchorY : anchorY - lineHeight * 0.45 + lineIdx * lineHeight;
          const lineFit = Math.min(1, maxTextWidth / Math.max(1, line.width));

          ctx.translate(W / 2, lineY);
          ctx.scale(lineFit, lineFit);

          if (spokenIdx >= 0 && line.tokens.length > 0) {
            // Urdu reads right to left: first word sits at the right edge
            line.tokens.forEach((tok, i) => {
              const globalWordIdx = line.startWordIdx + i;
              const isWordSpoken = globalWordIdx === spokenIdx;
              const before = i === 0 ? 0 : ctx.measureText(`${line.tokens.slice(0, i).join(' ')} `).width;
              paint(tok, line.width / 2 - before, 0, 'right', isWordSpoken ? ov.accentColor : baseColor);
            });
          } else {
            paint(line.text, 0, 0, 'center', baseColor);
          }
          ctx.restore();
        });

        ctx.restore();
      } else if (activeEmojiSeg) {
        const blinkAlpha = getEmojiBlinkOpacity(t, style.emojiBlink);
        if (blinkAlpha > 0) {
          ctx.save();
          ctx.globalAlpha = blinkAlpha;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = `${emojiFontSize}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
          ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
          ctx.shadowBlur = 12 * scale;
          ctx.fillText(activeEmojiSeg.emojis || style.emojis, W / 2, anchorY);
          ctx.restore();
        }
      }

      // 3. Credit Handle Line
      if (style.credit) {
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `700 ${creditFontSize}px "Plus Jakarta Sans", "Segoe UI", sans-serif`;
        ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
        ctx.shadowBlur = 8 * scale;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.fillText(style.credit, W / 2, anchorY + captionFontSize * 1.55);
        ctx.restore();
      }

      // 4. PLAY ▶ Top-Right Chrome
      if (style.playLabel) {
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
      if (ov.titleCard && ov.titleText.trim()) {
        drawTitleCard(ctx, W, H, t, scale, ov, style.fontFamily, transparentMode);
      }
    },
    [dims, project, sampleType, isRecordingBrowser, fitMode, zoom, panX, panY, blurPadding, video, duration]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    renderFrame(ctx, currentTime, overlayOnlyPreview);
  }, [currentTime, project, overlayOnlyPreview, renderFrame, frameTick]);

  // Mouse drag on canvas to pan the video manually
  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    dragStateRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      initPanX: panX,
      initPanY: panY,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!dragStateRef.current || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const dxPercent = ((e.clientX - dragStateRef.current.startX) / Math.max(1, rect.width)) * 100;
    const dyPercent = ((e.clientY - dragStateRef.current.startY) / Math.max(1, rect.height)) * 100;

    onUpdateVideoMeta?.({
      panX: Math.round(Math.max(-80, Math.min(80, dragStateRef.current.initPanX + dxPercent))),
      panY: Math.round(Math.max(-80, Math.min(80, dragStateRef.current.initPanY + dyPercent))),
    });
  };

  const handleMouseUp = () => {
    dragStateRef.current = null;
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

    setRecordingMode(mode);
    setOverlayOnlyPreview(mode === 'overlay');
    setIsRecordingBrowser(true);

    // Restart from 0s so full clip is captured cleanly
    onTimeUpdate(0);
    if (videoRef.current) {
      videoRef.current.currentTime = 0;
    }

    const canvasStream = canvas.captureStream(30);
    // Attach audio track from video element when exporting composite video
    if (mode === 'composite' && videoRef.current) {
      try {
        const vidAny = videoRef.current as any;
        const vidStream: MediaStream | undefined =
          typeof vidAny.captureStream === 'function'
            ? vidAny.captureStream()
            : typeof vidAny.mozCaptureStream === 'function'
            ? vidAny.mozCaptureStream()
            : undefined;
        if (vidStream) {
          vidStream.getAudioTracks().forEach((track) => canvasStream.addTrack(track));
        }
      } catch {}
    }

    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
      ? 'video/webm;codecs=vp9'
      : 'video/webm';
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(canvasStream, { mimeType, videoBitsPerSecond: 6_000_000 });
    } catch {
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

    recorder.start(250);
    onExportStateChange?.({ recording: true, converting: false });
    if (!isPlaying) onTogglePlay();

    const recordDurationMs = Math.max(3000, Math.round(duration * 1000));
    recordStopTimerRef.current = window.setTimeout(() => {
      if (recorder.state === 'recording') {
        recorder.stop();
      }
    }, recordDurationMs);
  };

  // Start an export asked for from the Export step
  const lastExportNonceRef = useRef<number>(exportRequest?.nonce ?? 0);
  useEffect(() => {
    if (!exportRequest || exportRequest.nonce === lastExportNonceRef.current) return;
    lastExportNonceRef.current = exportRequest.nonce;
    exportFormatRef.current = exportRequest.format;
    handleBrowserExport(exportRequest.mode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exportRequest?.nonce]);

  const isLandscapeCanvas = dims.width > dims.height;

  const applyAspect = (aspect: AspectRatioPreset) => {
    const targetDims =
      aspect === 'original'
        ? { width: video.nativeWidth || 1280, height: video.nativeHeight || 720 }
        : ASPECT_DIMENSIONS[aspect];
    onUpdateVideoMeta?.({ aspect, width: targetDims.width, height: targetDims.height });
  };

  return (
    <div ref={stageRootRef} className="flex flex-col h-full min-h-0 bg-[#111827] border border-slate-800 rounded-xl overflow-hidden">
      {/* One slim toolbar: frame shape on the left, framing + quick tools on the right */}
      <div className="relative shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-slate-800 bg-[#0B0F17]/80">
        <div role="radiogroup" aria-label="Frame shape" className="flex items-center rounded-lg border border-slate-700 bg-[#111827] p-0.5">
          {ASPECT_CHOICES.map((choice) => {
            const selected = video.aspect === choice.id;
            return (
              <button
                key={choice.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => applyAspect(choice.id)}
                title={
                  choice.id === 'original'
                    ? `Keep the video's own shape (${video.nativeWidth || video.width}×${video.nativeHeight || video.height})`
                    : choice.hint
                }
                className={`rounded-md px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                  selected ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                {choice.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setFramingOpen((open) => !open)}
            aria-expanded={framingOpen}
            className={`px-2 py-1 text-xs font-medium rounded-md border flex items-center gap-1 whitespace-nowrap transition-colors ${
              framingOpen || zoom !== 1 || panX !== 0 || panY !== 0 || fitMode !== 'contain'
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                : 'border-slate-700 text-slate-300 hover:bg-slate-800'
            }`}
            title="How the video sits inside the frame: fit, zoom and position"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Framing
          </button>

          <button
            type="button"
            onClick={() => setOverlayOnlyPreview((v) => !v)}
            aria-pressed={overlayOnlyPreview}
            className={`p-1.5 rounded-md transition-colors border ${
              overlayOnlyPreview
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                : 'text-slate-400 hover:text-slate-200 border-slate-800'
            }`}
            title={overlayOnlyPreview ? 'Showing captions only (transparent). Click for the full video.' : 'Show captions only, without the video'}
          >
            <Eye className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleSnapshot}
            className="p-1.5 text-slate-300 hover:text-white bg-slate-800/80 hover:bg-slate-800 border border-slate-700 rounded-md transition-colors"
            title="Save this frame as a PNG picture"
          >
            <Camera className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            aria-pressed={isFullscreen}
            className="p-1.5 text-slate-300 hover:text-white bg-slate-800/80 hover:bg-slate-800 border border-slate-700 rounded-md transition-colors"
            title={isFullscreen ? 'Leave full screen (Esc)' : 'Watch full screen'}
          >
            <Expand className="w-3.5 h-3.5" />
          </button>
        </div>

        {framingOpen && (
          <>
            <div className="fixed inset-0 z-30" onMouseDown={() => setFramingOpen(false)} aria-hidden="true" />
            <div className="absolute right-3 top-full z-40 mt-1.5 w-[min(92vw,300px)] rounded-xl border border-slate-700 bg-[#111827] p-3 shadow-2xl">
              <label className="block text-[11px] font-medium text-slate-300">
                How the video fits the frame
                <select
                  value={fitMode}
                  onChange={(e) => onUpdateVideoMeta?.({ fitMode: e.target.value as VideoFitMode })}
                  className="mt-1 w-full px-2 py-1.5 text-xs bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-amber-500"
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

      {/* Video Canvas Area — fills available stage cleanly & supports drag-to-pan */}
      <div className="relative flex-1 min-h-0 flex items-center justify-center p-3 bg-[#070A0F] overflow-hidden">
        {video.videoUrl && (
          <video
            ref={videoRef}
            src={video.videoUrl}
            muted={isMuted}
            playsInline
            onLoadedMetadata={handleLoadedMetadata}
            onSeeked={() => setFrameTick((n) => n + 1)}
            onLoadedData={() => setFrameTick((n) => n + 1)}
            className="hidden"
          />
        )}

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
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
            className="w-full h-full object-contain block cursor-grab active:cursor-grabbing"
            title="Drag to adjust video position"
          />

          {isRecordingBrowser && (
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
      <div className="shrink-0 px-3 sm:px-4 py-2.5 bg-[#111827] border-t border-slate-800 flex items-center gap-2.5">
        <button
          type="button"
          onClick={onTogglePlay}
          className="px-3.5 py-1.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          {isPlaying ? 'Pause' : 'Play'}
        </button>

        <button
          type="button"
          onClick={() => onTimeUpdate(0)}
          className="p-1.5 text-slate-400 hover:text-slate-200 bg-slate-800/70 hover:bg-slate-800 rounded-lg transition-colors shrink-0"
          title="Back to the start"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>

        {video.videoUrl && (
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
          onChange={(e) => onTimeUpdate(parseFloat(e.target.value))}
          aria-label="Position in the video"
          className="min-w-0 flex-1 accent-amber-500"
        />

        <span className="shrink-0 text-xs font-mono tabular-nums text-slate-400">
          {formatStageClock(currentTime)} / {formatStageClock(duration)}
        </span>

        {isRecordingBrowser && (
          <button
            type="button"
            onClick={handleStopBrowserExport}
            className="px-3 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Stop &amp; Download Now
          </button>
        )}
      </div>
    </div>
  );
};

import { ASPECT_DIMENSIONS } from '../types/studio';
import type { AspectRatioPreset, VideoFitMode, VideoMetadata } from '../types/studio';

/** One-click export presets and the helpers for saving several aspect ratios in one go. */

export interface ExportPreset {
  id: string;
  label: string;
  hint: string;
  aspect: Exclude<AspectRatioPreset, 'original'>;
  fitMode: VideoFitMode;
  blurPadding: boolean;
}

export const EXPORT_PRESETS: ExportPreset[] = [
  { id: 'tiktok', label: 'TikTok', hint: '9:16, fills the screen', aspect: '9:16', fitMode: 'cover', blurPadding: true },
  { id: 'reels', label: 'Instagram Reels', hint: '9:16, fills the screen', aspect: '9:16', fitMode: 'cover', blurPadding: true },
  { id: 'shorts', label: 'YouTube Shorts', hint: '9:16, fills the screen', aspect: '9:16', fitMode: 'cover', blurPadding: true },
  { id: 'youtube', label: 'YouTube 16:9', hint: 'Landscape, whole picture', aspect: '16:9', fitMode: 'contain', blurPadding: true },
];

/** The shapes offered in the batch export. */
export const BATCH_RATIOS: Exclude<AspectRatioPreset, 'original'>[] = ['9:16', '1:1', '4:5', '16:9'];

/** What a preset changes in the project's video settings: shape and framing; zoom and pan start fresh. */
export function presetPatch(preset: Pick<ExportPreset, 'aspect' | 'fitMode' | 'blurPadding'>): Partial<VideoMetadata> {
  const dims = ASPECT_DIMENSIONS[preset.aspect];
  return {
    aspect: preset.aspect,
    width: dims.width,
    height: dims.height,
    fitMode: preset.fitMode,
    blurPadding: preset.blurPadding,
    zoom: 1,
    panX: 0,
    panY: 0,
  };
}

/** The fields a batch export changes; copied before the first ratio so they can be put back after the last. */
export function framingSnapshot(video: VideoMetadata): Partial<VideoMetadata> {
  return {
    aspect: video.aspect,
    width: video.width,
    height: video.height,
    fitMode: video.fitMode,
    blurPadding: video.blurPadding,
    zoom: video.zoom,
    panX: video.panX,
    panY: video.panY,
    cornerRadius: video.cornerRadius,
  };
}

/** Which ratios to save, in a stable order, without repeats or unknown values. */
export function normalizeBatchRatios(ratios: string[]): Exclude<AspectRatioPreset, 'original'>[] {
  return BATCH_RATIOS.filter((r) => ratios.includes(r));
}

/** File name for one ratio of a batch, e.g. urdu_captioned_video_9x16.mp4. */
export function batchFileName(aspect: string, base = 'urdu_captioned_video'): string {
  return `${base}_${aspect.replace(':', 'x')}.mp4`;
}

/** The patch to apply for one ratio of a batch: that shape with sensible framing (portrait/square fill, landscape fits). */
export function batchPatch(aspect: Exclude<AspectRatioPreset, 'original'>): Partial<VideoMetadata> {
  return presetPatch({ aspect, fitMode: aspect === '16:9' ? 'contain' : 'cover', blurPadding: true });
}

export type ExportQuality = '720p' | '1080p';
export type ExportFps = 30 | 60;

const evenDimension = (n: number): number =>
  Number.isFinite(n) ? Math.max(2, Math.round(n / 2) * 2) : 2;

/** Pixel dimensions for the chosen export quality, rounded to the nearest even integer (minimum 2). */
export function exportDimensionsFor(
  video: Pick<VideoMetadata, 'width' | 'height'>,
  quality: ExportQuality
): { width: number; height: number } {
  const shortSide = Math.min(video.width, video.height);
  if (quality === '720p' && Number.isFinite(shortSide) && shortSide > 720) {
    const scale = 720 / shortSide;
    return {
      width: evenDimension(video.width * scale),
      height: evenDimension(video.height * scale),
    };
  }
  return {
    width: evenDimension(video.width),
    height: evenDimension(video.height),
  };
}

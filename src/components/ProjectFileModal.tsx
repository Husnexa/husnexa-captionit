import React, { useRef, useState } from 'react';
import { sanitizeFollowTrack, sanitizeReframe } from '../utils/reframe';
import { CheckCircle2, Download, FolderUp, X } from 'lucide-react';
import {
  Caption,
  CaptionTranslationsMap,
  CaptionsProject,
  DEFAULT_OVERLAY,
  DEFAULT_RETRO_GRADING,
  EmojiSegment,
  FrameRect,
  LayerSettings,
  MediaItem,
  RetroGrading,
  TransitionType,
  StyleConfig,
  Word,
} from '../types/studio';
import { normalizeTrackList } from '../utils/translation';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import { clampCaptionPos, isFullCrop, sanitizeBlurRect, sanitizeCrop } from '../utils/frameGeometry';
import { TRANSITIONS } from '../utils/clipTimeline';
import { repairCaptionLeadCutoffs } from '../utils/urduSegmenter';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-on-accent shadow-lg">
      <span className="h-2 w-2 animate-pulse rounded-full bg-slate-950" />
      Offline mode
    </div>
  );
};

interface ProjectFileModalProps {
  isOpen: boolean;
  onClose: () => void;
  jobTitle: string;
  project: CaptionsProject;
  /** Why a project file cannot be opened right now (no own video open), or null. */
  importBlocked: string | null;
  onImportProject: (imported: CaptionsProject, fileName: string) => Promise<void>;
}

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : null;
}

/** Media files and clips of a project made of several pieces (kept only when they look right). */
function sanitizeTimeline(raw: JsonRecord): Pick<CaptionsProject, 'media' | 'clips' | 'audioClips'> {
  const out: Pick<CaptionsProject, 'media' | 'clips' | 'audioClips'> = {};
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
  if (Array.isArray(raw.media)) {
    out.media = raw.media.flatMap((entry) => {
      const m = asRecord(entry);
      const kind = asString(m?.kind);
      if (!m || !asString(m.id) || !asString(m.file) || !['video', 'image', 'audio'].includes(kind)) return [];
      // File name only (no folders), whichever slash the path used
      const file = asString(m.file).split(/[\\/]/).pop() || '';
      if (!file) return [];
      return [{
        id: asString(m.id),
        kind: kind as MediaItem['kind'],
        file,
        url: `/media/${file}`,
        name: asString(m.name, file),
        duration: Math.max(0, asNumber(m.duration, 0)),
        ...(Number.isFinite(num(m.width)) ? { width: num(m.width) } : {}),
        ...(Number.isFinite(num(m.height)) ? { height: num(m.height) } : {}),
        hasAudio: m.hasAudio !== false,
        ...(m.source === 'pexels' ? { source: 'pexels' as const } : { source: 'upload' as const }),
        ...(asString(m.credit) ? { credit: asString(m.credit) } : {}),
        ...(/^https:\/\/(www\.)?pexels\.com\//.test(asString(m.pageUrl)) ? { pageUrl: asString(m.pageUrl) } : {}),
      }];
    });
  }
  const clip = (entry: unknown) => {
    const c = asRecord(entry);
    if (!c || !asString(c.id) || !asString(c.mediaId)) return null;
    const start = num(c.start);
    const inPoint = num(c.inPoint);
    const outPoint = num(c.outPoint);
    if (![start, inPoint, outPoint].every(Number.isFinite) || outPoint <= inPoint || start < 0 || inPoint < 0) return null;
    return {
      id: asString(c.id),
      mediaId: asString(c.mediaId),
      start,
      inPoint,
      outPoint,
      ...(Number.isFinite(num(c.volume)) ? { volume: Math.min(1, Math.max(0, num(c.volume))) } : {}),
    };
  };
  if (Array.isArray(raw.clips)) {
    out.clips = raw.clips.flatMap((e) => {
      const base = clip(e);
      if (!base) return [];
      const tr = asRecord(asRecord(e)?.transition);
      const type = asString(tr?.type);
      const duration = num(tr?.duration);
      const valid = TRANSITIONS.some((x) => x.id === type) && Number.isFinite(duration) && duration > 0;
      return [{ ...base, ...(valid ? { transition: { type: type as TransitionType, duration: Math.min(2, duration) } } : {}) }];
    });
  }
  if (Array.isArray(raw.audioClips)) {
    out.audioClips = raw.audioClips.flatMap((e) => {
      const base = clip(e);
      const c = asRecord(e)!;
      if (!base) return [];
      return [{
        ...base,
        role: c.role === 'music' ? ('music' as const) : ('voice' as const),
        ...(Number.isFinite(num(c.fadeIn)) ? { fadeIn: Math.max(0, num(c.fadeIn)) } : {}),
        ...(Number.isFinite(num(c.fadeOut)) ? { fadeOut: Math.max(0, num(c.fadeOut)) } : {}),
      }];
    });
  }
  return out;
}

type Motion = NonNullable<StyleConfig['creditMotion']>;
const MOTIONS: unknown[] = ['static', 'float', 'bounce', 'orbit', 'sweep', 'corners'] satisfies Motion[];
function isMotion(value: unknown): value is Motion {
  return MOTIONS.includes(value);
}

function sanitizeTrackScales(raw: JsonRecord): NonNullable<StyleConfig['trackScales']> {
  const out: NonNullable<StyleConfig['trackScales']> = {};
  for (const track of ['ar', 'ur', 'en', 'other'] as const) {
    const scale = raw[track];
    if (typeof scale === 'number' && Number.isFinite(scale)) out[track] = Math.min(2, Math.max(0.5, scale));
  }
  return out;
}

function sanitizeLayers(raw: JsonRecord): LayerSettings {
  const flags = (v: unknown) => {
    const r = asRecord(v) ?? {};
    return { hidden: r.hidden === true, locked: r.locked === true };
  };
  const sound = (v: unknown) => {
    const r = asRecord(v) ?? {};
    return { muted: r.muted === true, volume: Math.min(1, Math.max(0, asNumber(r.volume, 1))) };
  };
  const music = asRecord(raw.music);
  return {
    captions: flags(raw.captions),
    emojis: flags(raw.emojis),
    audio: sound(raw.audio),
    ...(asRecord(raw.title) ? { title: flags(raw.title) } : {}),
    ...(asRecord(raw.customCaptions) ? { customCaptions: flags(raw.customCaptions) } : {}),
    ...(asRecord(raw.video) ? { video: { locked: asRecord(raw.video)!.locked === true } } : {}),
    ...(asRecord(raw.voice) ? { voice: { ...sound(raw.voice), locked: asRecord(raw.voice)!.locked === true } } : {}),
    ...(music
      ? {
          music: {
            ...sound(music),
            locked: music.locked === true,
            duck: music.duck !== false,
            ...(typeof music.duckLevel === 'number' ? { duckLevel: Math.min(1, Math.max(0, asNumber(music.duckLevel, 0.25))) } : {}),
          },
        }
      : {}),
  };
}

function asNumber(value: unknown, fallback: number): number {
  const result = Number(value);
  return Number.isFinite(result) ? result : fallback;
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

type TimingSource = NonNullable<Word['timingSource']>;
const TIMING_SOURCES: TimingSource[] = ['mms', 'whisper', 'anchored', 'estimated', 'manual', 'unresolved'];

function normaliseWord(value: unknown): Word | null {
  const word = asRecord(value);
  if (!word) return null;
  const text = asString(word.text).trim();
  const start = Number(word.start);
  const end = Number(word.end);
  if (!text || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  return {
    text,
    start: Math.max(0, start),
    end: Math.max(start + 0.01, end),
    ...(Number.isFinite(Number(word.confidence)) ? { confidence: Number(word.confidence) } : {}),
    ...(word.emphasis === true ? { emphasis: true } : {}),
    ...(TIMING_SOURCES.includes(word.timingSource as TimingSource) ? { timingSource: word.timingSource as TimingSource } : {}),
    ...(typeof word.timingReviewed === 'boolean' ? { timingReviewed: word.timingReviewed } : {}),
    ...(Number.isInteger(word.phraseIndex) ? { phraseIndex: word.phraseIndex as number } : {}),
  };
}

/** Repairs partially written or older .ucs.json files instead of letting undefined fields reach the renderer. */
export function normaliseImportedProject(value: unknown): CaptionsProject {
  const raw = asRecord(value);
  if (!raw) throw new Error('This file is not a valid Husnexa Captionit project.');

  const rawCaptions = Array.isArray(raw.captions) ? raw.captions : null;
  if (!rawCaptions) throw new Error('This project has no caption list.');

  const readCaption = (entry: unknown, index: number): Caption => {
    const caption = asRecord(entry);
    if (!caption) throw new Error(`Caption ${index + 1} is not valid.`);
    const start = Number(caption.start);
    const end = Number(caption.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      throw new Error(`Caption ${index + 1} has invalid start/end times.`);
    }
    const words = Array.isArray(caption.words)
      ? caption.words.map(normaliseWord).filter((word): word is Word => Boolean(word))
      : undefined;
    const rawMap = asRecord(caption.translations);
    const translations: CaptionTranslationsMap = {};
    if (rawMap) {
      for (const key of ['ar', 'ur', 'en', 'other'] as const) {
        const val = asString(rawMap[key]).trim();
        if (val) translations[key] = asString(rawMap[key]);
      }
    }
    return {
      id: asString(caption.id) || `cap-import-${index + 1}`,
      start: Math.max(0, start),
      end,
      text: asString(caption.text),
      fadeOut: Boolean(caption.fadeOut),
      ...(asString(caption.translation).trim() ? { translation: asString(caption.translation) } : {}),
      ...(Object.keys(translations).length > 0 ? { translations } : {}),
      ...(asString(caption.verseRef).trim() ? { verseRef: asString(caption.verseRef).slice(0, 80) } : {}),
      ...(typeof caption.posX === 'number' && Number.isFinite(caption.posX) ? { posX: clampCaptionPos(caption.posX) } : {}),
      ...(typeof caption.posY === 'number' && Number.isFinite(caption.posY) ? { posY: clampCaptionPos(caption.posY) } : {}),
      ...(words && words.length > 0 ? { words } : {}),
    };
  };
  const captions = rawCaptions.map(readCaption);
  const customCaptions = Array.isArray(raw.customCaptions) ? raw.customCaptions.map(readCaption) : undefined;

  const rawVideo = asRecord(raw.video);
  if (!rawVideo) throw new Error('This project has no video information.');
  const duration = Number(rawVideo.duration);
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error('This project has no valid video duration.');
  }
  const aspect = ['original', '9:16', '1:1', '4:5', '16:9'].includes(asString(rawVideo.aspect))
    ? (asString(rawVideo.aspect) as CaptionsProject['video']['aspect'])
    : 'original';
  const width = Math.max(1, asNumber(rawVideo.width, aspect === '9:16' ? 1080 : 1280));
  const height = Math.max(1, asNumber(rawVideo.height, aspect === '9:16' ? 1920 : 720));
  const fitMode = ['contain', 'cover', 'stretch'].includes(asString(rawVideo.fitMode))
    ? (asString(rawVideo.fitMode) as CaptionsProject['video']['fitMode'])
    : 'contain';

  const rawStyle = asRecord(raw.style) ?? {};
  const rawOverlay = asRecord(rawStyle.overlay) ?? {};
  const rawGrading = asRecord(rawStyle.grading) ?? {};
  const grading: RetroGrading = { ...DEFAULT_RETRO_GRADING };
  for (const key of Object.keys(DEFAULT_RETRO_GRADING) as (keyof RetroGrading)[]) {
    grading[key] = Math.min(1, Math.max(0, asNumber(rawGrading[key], DEFAULT_RETRO_GRADING[key])));
  }
  const style: StyleConfig = {
    preset: asString(rawStyle.preset, 'retro-nastaliq'),
    retro: rawStyle.retro !== false,
    emojiBlink: rawStyle.emojiBlink !== false,
    emojis: asString(rawStyle.emojis, '😭💔🥀'),
    credit: asString(rawStyle.credit),
    ...(typeof rawStyle.creditX === 'number' && Number.isFinite(rawStyle.creditX)
      ? { creditX: Math.min(0.95, Math.max(0.05, rawStyle.creditX)) }
      : {}),
    ...(typeof rawStyle.creditY === 'number' && Number.isFinite(rawStyle.creditY)
      ? { creditY: Math.min(0.95, Math.max(0.05, rawStyle.creditY)) }
      : {}),
    ...(rawStyle.creditUnderBanner === false ? { creditUnderBanner: false } : {}),
    ...(typeof rawStyle.creditScale === 'number' && Number.isFinite(rawStyle.creditScale)
      ? { creditScale: Math.min(2.2, Math.max(0.6, rawStyle.creditScale)) }
      : {}),
    ...(asString(rawStyle.creditColor) ? { creditColor: asString(rawStyle.creditColor).slice(0, 32) } : {}),
    ...(asString(rawStyle.creditFont) ? { creditFont: asString(rawStyle.creditFont).slice(0, 80) } : {}),
    ...(typeof rawStyle.creditGap === 'number' && Number.isFinite(rawStyle.creditGap)
      ? { creditGap: Math.min(48, Math.max(4, rawStyle.creditGap)) }
      : {}),
    ...(rawStyle.creditStyle === 'clean' ||
    rawStyle.creditStyle === 'outline' ||
    rawStyle.creditStyle === 'pill' ||
    rawStyle.creditStyle === 'neon' ||
    rawStyle.creditStyle === 'stamp' ||
    rawStyle.creditStyle === 'emboss'
      ? { creditStyle: rawStyle.creditStyle }
      : {}),
    ...(typeof rawStyle.creditOpacity === 'number' && Number.isFinite(rawStyle.creditOpacity)
      ? { creditOpacity: Math.min(1, Math.max(0.1, rawStyle.creditOpacity)) }
      : {}),
    ...(isMotion(rawStyle.creditMotion) ? { creditMotion: rawStyle.creditMotion } : {}),
    ...(/^(data:image\/|https?:\/\/|\/)/.test(asString(rawStyle.logoUrl)) ? { logoUrl: asString(rawStyle.logoUrl) } : {}),
    ...(typeof rawStyle.logoX === 'number' && Number.isFinite(rawStyle.logoX) ? { logoX: Math.min(0.95, Math.max(0.05, rawStyle.logoX)) } : {}),
    ...(typeof rawStyle.logoY === 'number' && Number.isFinite(rawStyle.logoY) ? { logoY: Math.min(0.95, Math.max(0.05, rawStyle.logoY)) } : {}),
    ...(typeof rawStyle.logoScale === 'number' && Number.isFinite(rawStyle.logoScale) ? { logoScale: Math.min(2.5, Math.max(0.2, rawStyle.logoScale)) } : {}),
    ...(typeof rawStyle.logoOpacity === 'number' && Number.isFinite(rawStyle.logoOpacity) ? { logoOpacity: Math.min(1, Math.max(0.1, rawStyle.logoOpacity)) } : {}),
    ...(typeof rawStyle.emojiPosition === 'number' && Number.isFinite(rawStyle.emojiPosition) ? { emojiPosition: Math.min(0.95, Math.max(0.05, rawStyle.emojiPosition)) } : {}),
    ...(typeof rawStyle.emojiPositionX === 'number' && Number.isFinite(rawStyle.emojiPositionX) ? { emojiPositionX: Math.min(0.95, Math.max(0.05, rawStyle.emojiPositionX)) } : {}),
    ...(typeof rawStyle.emojiScale === 'number' && Number.isFinite(rawStyle.emojiScale) ? { emojiScale: Math.min(2.5, Math.max(0.6, rawStyle.emojiScale)) } : {}),
    ...(asRecord(rawStyle.trackScales) ? { trackScales: sanitizeTrackScales(asRecord(rawStyle.trackScales)!) } : {}),
    ...(typeof rawStyle.credit2Enabled === 'boolean' ? { credit2Enabled: rawStyle.credit2Enabled } : {}),
    ...(asString(rawStyle.credit2) ? { credit2: asString(rawStyle.credit2).slice(0, 120) } : {}),
    ...(isMotion(rawStyle.credit2Motion)
      ? { credit2Motion: rawStyle.credit2Motion }
      : {}),
    ...(typeof rawStyle.credit2Speed === 'number' && Number.isFinite(rawStyle.credit2Speed)
      ? { credit2Speed: Math.min(3, Math.max(0.25, rawStyle.credit2Speed)) }
      : {}),
    ...(rawStyle.credit2Style === 'clean' ||
    rawStyle.credit2Style === 'outline' ||
    rawStyle.credit2Style === 'pill' ||
    rawStyle.credit2Style === 'neon' ||
    rawStyle.credit2Style === 'stamp' ||
    rawStyle.credit2Style === 'emboss'
      ? { credit2Style: rawStyle.credit2Style }
      : {}),
    ...(typeof rawStyle.credit2Opacity === 'number' && Number.isFinite(rawStyle.credit2Opacity)
      ? { credit2Opacity: Math.min(1, Math.max(0.1, rawStyle.credit2Opacity)) }
      : {}),
    ...(typeof rawStyle.credit2Scale === 'number' && Number.isFinite(rawStyle.credit2Scale)
      ? { credit2Scale: Math.min(2, Math.max(0.5, rawStyle.credit2Scale)) }
      : {}),
    ...(rawStyle.bannerEmojis === false ? { bannerEmojis: false } : {}),
    ...(typeof rawStyle.captionBadge === 'string' ? { captionBadge: rawStyle.captionBadge } : {}),
    playLabel: rawStyle.playLabel !== false,
    roundedFrame: rawStyle.roundedFrame !== false,
    position: Math.min(0.95, Math.max(0.05, asNumber(rawStyle.position, 0.58))),
    positionX: Math.min(0.95, Math.max(0.05, asNumber(rawStyle.positionX, 0.5))),
    positionLocked: rawStyle.positionLocked === true,
    fontScale: Math.min(1.6, Math.max(0.7, asNumber(rawStyle.fontScale, 1))),
    fontFamily: asString(rawStyle.fontFamily, 'Noto Nastaliq Urdu'),
    overlay: { ...DEFAULT_OVERLAY, ...rawOverlay },
    grading,
    ...(asString(rawStyle.customFontUrl) ? { customFontUrl: asString(rawStyle.customFontUrl) } : {}),
    ...(asString(rawStyle.customFontName) ? { customFontName: asString(rawStyle.customFontName) } : {}),
    ...(typeof rawStyle.showTranslation === 'boolean' ? { showTranslation: rawStyle.showTranslation } : {}),
    ...(normalizeTrackList(rawStyle.captionTracks) ? { captionTracks: normalizeTrackList(rawStyle.captionTracks) } : {}),
    ...(rawStyle.sourceTrack === 'ar' || rawStyle.sourceTrack === 'ur' || rawStyle.sourceTrack === 'en' || rawStyle.sourceTrack === 'other'
      ? { sourceTrack: rawStyle.sourceTrack }
      : {}),
    ...(asString(rawStyle.translationLanguage) ? { translationLanguage: asString(rawStyle.translationLanguage).slice(0, 40) } : {}),
    ...(typeof rawStyle.translationScale === 'number' && Number.isFinite(rawStyle.translationScale)
      ? { translationScale: Math.min(1, Math.max(0.35, rawStyle.translationScale)) }
      : {}),
    ...(asString(rawStyle.translationFont) ? { translationFont: asString(rawStyle.translationFont).slice(0, 80) } : {}),
    ...(asString(rawStyle.translationColor) ? { translationColor: asString(rawStyle.translationColor).slice(0, 32) } : {}),
    ...(typeof rawStyle.translationGap === 'number' && Number.isFinite(rawStyle.translationGap)
      ? { translationGap: Math.min(48, Math.max(0, rawStyle.translationGap)) }
      : {}),
    ...(rawStyle.translationOutsideBanner === true ? { translationOutsideBanner: true } : {}),
    ...(typeof rawStyle.thirdLineScale === 'number' && Number.isFinite(rawStyle.thirdLineScale)
      ? { thirdLineScale: Math.min(0.85, Math.max(0.3, rawStyle.thirdLineScale)) }
      : {}),
    ...(asString(rawStyle.thirdLineFont) ? { thirdLineFont: asString(rawStyle.thirdLineFont).slice(0, 80) } : {}),
    ...(asString(rawStyle.thirdLineColor) ? { thirdLineColor: asString(rawStyle.thirdLineColor).slice(0, 32) } : {}),
    ...(rawStyle.thirdLineOutsideBanner === true ? { thirdLineOutsideBanner: true } : {}),
  };

  const emojiSegments: EmojiSegment[] = (Array.isArray(raw.emojiSegments) ? raw.emojiSegments : [])
    .flatMap((entry, index) => {
      const segment = asRecord(entry);
      if (!segment) return [];
      const start = Number(segment.start);
      const end = Number(segment.end);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return [];
      return [{
        id: asString(segment.id) || `em-import-${index + 1}`,
        start: Math.max(0, start),
        end,
        emojis: asString(segment.emojis, style.emojis),
        ...(asString(segment.reason) ? { reason: asString(segment.reason) } : {}),
        ...(typeof segment.x === 'number' && Number.isFinite(segment.x) ? { x: Math.min(0.95, Math.max(0.05, segment.x)) } : {}),
        ...(typeof segment.y === 'number' && Number.isFinite(segment.y) ? { y: Math.min(0.95, Math.max(0.05, segment.y)) } : {}),
      }];
    });

  const words = (Array.isArray(raw.words) ? raw.words : [])
    .map(normaliseWord)
    .filter((word): word is Word => Boolean(word));
  const fallbackWords = captions.flatMap((caption) => caption.words ?? []);

  return {
    video: {
      file: asString(rawVideo.file, 'input.mp4'),
      width,
      height,
      nativeWidth: Math.max(1, asNumber(rawVideo.nativeWidth, width)),
      nativeHeight: Math.max(1, asNumber(rawVideo.nativeHeight, height)),
      fps: Math.max(1, asNumber(rawVideo.fps, 30)),
      duration,
      aspect,
      fitMode,
      blurPadding: rawVideo.blurPadding !== false,
      ...(typeof rawVideo.mirror === 'boolean' ? { mirror: rawVideo.mirror } : {}),
      zoom: Math.min(2.5, Math.max(0.5, asNumber(rawVideo.zoom, 1))),
      panX: Math.min(80, Math.max(-80, asNumber(rawVideo.panX, 0))),
      panY: Math.min(80, Math.max(-80, asNumber(rawVideo.panY, 0))),
      ...(typeof rawVideo.cornerRadius === 'number' && Number.isFinite(rawVideo.cornerRadius)
        ? { cornerRadius: Math.max(0, Math.min(100, rawVideo.cornerRadius)) }
        : {}),
      ...(asRecord(rawVideo.crop) && !isFullCrop(sanitizeCrop(asRecord(rawVideo.crop) as Partial<FrameRect>))
        ? { crop: sanitizeCrop(asRecord(rawVideo.crop) as Partial<FrameRect>) }
        : {}),
      blurAll: Math.min(1, Math.max(0, asNumber(rawVideo.blurAll, 0))),
      blurRegions: (Array.isArray(rawVideo.blurRegions) ? rawVideo.blurRegions : []).flatMap((entry, index) => {
        const r = asRecord(entry);
        if (!r) return [];
        const rect = sanitizeBlurRect(r as Partial<FrameRect>);
        const start = Number(r.start);
        const end = Number(r.end);
        return [{
          id: asString(r.id) || `blur-import-${index + 1}`,
          ...rect,
          shape: r.shape === 'ellipse' ? ('ellipse' as const) : ('rect' as const),
          mode: r.mode === 'pixelate' ? ('pixelate' as const) : ('blur' as const),
          strength: Math.min(1, Math.max(0.1, asNumber(r.strength, 0.6))),
          ...(Number.isFinite(start) && r.start !== null && r.start !== undefined ? { start: Math.max(0, start) } : {}),
          ...(Number.isFinite(end) && r.end !== null && r.end !== undefined ? { end: Math.max(0, end) } : {}),
          ...(sanitizeFollowTrack(r.track) ? { track: sanitizeFollowTrack(r.track) } : {}),
        }];
      }),
      ...(sanitizeReframe(rawVideo.reframe) ? { reframe: sanitizeReframe(rawVideo.reframe) } : {}),
      ...(asString(rawVideo.videoUrl) ? { videoUrl: asString(rawVideo.videoUrl) } : {}),
    },
    style,
    captions: repairCaptionLeadCutoffs(captions),
    ...(customCaptions ? { customCaptions } : {}),
    ...(typeof raw.cleanVoice === 'boolean' ? { cleanVoice: raw.cleanVoice } : {}),
    emojiSegments,
    words: words.length > 0 ? words : fallbackWords,
    ...(asRecord(raw.layers) ? { layers: sanitizeLayers(asRecord(raw.layers)!) } : {}),
    ...sanitizeTimeline(raw),
  };
}

export const ProjectFileModal: React.FC<ProjectFileModalProps> = ({
  isOpen,
  onClose,
  jobTitle,
  project,
  importBlocked,
  onImportProject,
}) => {
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  /** A project file that was read and waits for "Replace". */
  const [waiting, setWaiting] = useState<{ project: CaptionsProject; name: string } | null>(null);

  if (!isOpen) return null;

  const handleExport = () => {
    const payload = JSON.stringify(project, null, 2);
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    const cleanName = (jobTitle || 'project')
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]/g, '_');
    anchor.href = url;
    anchor.download = `${cleanName}.ucs.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    setFeedback('Project file saved.');
  };

  const handleImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const imported = normaliseImportedProject(JSON.parse(await file.text()));
      setFeedback(null);
      setWaiting({ project: imported, name: file.name.replace(/\.ucs\.json$|\.json$/i, '') });
    } catch (error: any) {
      setFeedback(error?.message || 'Could not open this project file.');
    } finally {
      if (importInputRef.current) importInputRef.current.value = '';
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f172a]/40 p-4" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section role="dialog" aria-modal="true" aria-labelledby="project-file-title" className="w-full max-w-md rounded-2xl border border-slate-700 bg-panel shadow-2xl">
        <header className="flex items-start justify-between border-b border-slate-800 px-5 py-4">
          <div>
            <h2 id="project-file-title" className="text-base font-semibold text-ink">Project file</h2>
            <p className="mt-1 text-xs text-slate-400">Save or reopen your captions, timing, and style.</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-ink" aria-label="Close project file dialog"><X className="h-4 w-4" /></button>
        </header>
        <div className="space-y-3 p-5">
          <button type="button" onClick={handleExport} className="flex w-full items-center gap-3 rounded-xl border border-slate-700 bg-app p-4 text-left hover:border-amber-500/50 hover:bg-slate-900">
            <Download className="h-4 w-4 text-amber-400" />
            <span><span className="block text-sm font-medium text-ink">Save project file</span><span className="mt-0.5 block text-xs text-slate-400">Creates a .ucs.json backup</span></span>
          </button>
          <button type="button" disabled={importBlocked !== null} onClick={() => importInputRef.current?.click()} className="flex w-full items-center gap-3 rounded-xl border border-slate-700 bg-app p-4 text-left hover:border-emerald-500/50 hover:bg-slate-900 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-slate-700">
            <FolderUp className="h-4 w-4 text-emerald-400" />
            <span><span className="block text-sm font-medium text-ink">Open project file</span><span className="mt-0.5 block text-xs text-slate-400">{importBlocked ?? 'Puts a .ucs.json backup onto the open project'}</span></span>
          </button>
          <input ref={importInputRef} type="file" accept=".json,.ucs.json" onChange={handleImport} className="hidden" />
          {waiting && (
            <div role="alertdialog" aria-label="Replace this project's captions?" className="rounded-xl border border-amber-500/40 bg-app p-4">
              <p className="text-sm text-ink">
                Replace the captions, timing and style of “{jobTitle}” with “{waiting.name}” ({waiting.project.captions.length} lines)?
              </p>
              <p className="mt-1 text-xs text-slate-400">The video stays the same. Undo (Ctrl+Z) brings the old captions back.</p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setWaiting(null);
                    void onImportProject(waiting.project, waiting.name).then(() => setFeedback('Project file loaded.'));
                  }}
                  className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-on-accent hover:bg-amber-400"
                >
                  Replace
                </button>
                <button type="button" onClick={() => setWaiting(null)} className="rounded-lg px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800">
                  Cancel
                </button>
              </div>
            </div>
          )}
          {feedback && <p className="flex items-center gap-2 rounded-lg bg-emerald-500/10 p-3 text-xs text-emerald-200" role="status"><CheckCircle2 className="h-4 w-4 shrink-0" />{feedback}</p>}
        </div>
      </section>
    </div>
  );
};

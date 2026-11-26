import type { Caption, CaptionTrackId, CaptionTranslationsMap, StyleConfig } from '../types/studio';
import { brushBannerBox } from './brushBanner';

/** Pure helpers for multi-language caption tracks (Arabic, Urdu, English, + other):
 *  track resolution, presets, non-destructive merging, parsing model replies, and wrapping. */

export const TRANSLATION_LANGUAGES = [
  'English',
  'Urdu',
  'Hindi',
  'Arabic',
  'Spanish',
  'French',
  'Turkish',
  'Indonesian',
] as const;
export const DEFAULT_TRANSLATION_LANGUAGE = 'English';
/** How many lines are sent to the model in one request. */
export const TRANSLATION_BATCH = 40;

export const CAPTION_TRACK_ORDER: CaptionTrackId[] = ['ar', 'ur', 'en', 'other'];

export const CAPTION_TRACK_LABELS: Record<
  CaptionTrackId,
  { id: CaptionTrackId; label: string; short: string; native: string }
> = {
  ar: { id: 'ar', label: 'Arabic', short: 'Ar', native: 'عربی' },
  ur: { id: 'ur', label: 'Urdu', short: 'Ur', native: 'اردو' },
  en: { id: 'en', label: 'English', short: 'En', native: 'EN' },
  other: { id: 'other', label: 'Other', short: 'Alt', native: '' },
};

export interface CaptionTrackPreset {
  id: string;
  label: string;
  shortLabel: string;
  tracks: CaptionTrackId[];
}

export const CAPTION_TRACK_PRESETS: CaptionTrackPreset[] = [
  { id: 'ar', label: 'Arabic only', shortLabel: 'Ar', tracks: ['ar'] },
  { id: 'ar-ur', label: 'Arabic + Urdu', shortLabel: 'Ar + Ur', tracks: ['ar', 'ur'] },
  { id: 'ar-en', label: 'Arabic + English', shortLabel: 'Ar + En', tracks: ['ar', 'en'] },
  { id: 'ar-ur-en', label: 'Arabic + Urdu + English', shortLabel: 'All 3', tracks: ['ar', 'ur', 'en'] },
  { id: 'ur-en', label: 'Urdu + English', shortLabel: 'Ur + En', tracks: ['ur', 'en'] },
  { id: 'ur', label: 'Urdu only', shortLabel: 'Urdu', tracks: ['ur'] },
  { id: 'en', label: 'English only', shortLabel: 'English', tracks: ['en'] },
];

export interface TranslationItem {
  id: string;
  translation: string;
}

export interface ResolvedCaptionLine {
  track: CaptionTrackId;
  text: string;
  isSourcePrimary: boolean;
  isRtl: boolean;
}

export function isRtlScript(text: string): boolean {
  return /[\u0600-\u06FF\u0750-\u077F]/.test(text);
}

/** Validates and sorts a track array canonically (ar -> ur -> en -> other). */
export function normalizeTrackList(input: unknown): CaptionTrackId[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const set = new Set<CaptionTrackId>();
  for (const item of input) {
    if (item === 'ar' || item === 'ur' || item === 'en' || item === 'other') set.add(item);
  }
  if (set.size === 0) return undefined;
  return CAPTION_TRACK_ORDER.filter((t) => set.has(t));
}

export function sameTrackOrder(a: readonly CaptionTrackId[], b: readonly CaptionTrackId[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/** Only languages from the list are accepted (the name goes into a prompt); anything else becomes English. */
export function normalizeTargetLanguage(input: unknown): string {
  const wanted = String(input ?? '').trim().toLowerCase();
  const found = TRANSLATION_LANGUAGES.find((l) => l.toLowerCase() === wanted);
  return found ?? DEFAULT_TRANSLATION_LANGUAGE;
}

/** Maps a translation language name (e.g. 'English', 'Urdu', 'Arabic') to its track key. */
export function targetTrackForLanguage(language: string | undefined): CaptionTrackId {
  const norm = String(language ?? '').trim().toLowerCase();
  if (!norm || norm === 'english' || norm === 'en') return 'en';
  if (norm === 'urdu' || norm === 'ur') return 'ur';
  if (norm === 'arabic' || norm === 'ar' || norm === 'quran' || norm === 'ar-dua') return 'ar';
  return 'other';
}

export function languageNameForTrack(track: CaptionTrackId, fallbackOther = 'English'): string {
  if (track === 'ar') return 'Arabic';
  if (track === 'ur') return 'Urdu';
  if (track === 'en') return 'English';
  return fallbackOther;
}

/** Infers whether `caption.text` holds Arabic recitation, Urdu/Punjabi, English, or another language. */
export function inferSourceTrack(
  style?: Pick<StyleConfig, 'sourceTrack' | 'translationLanguage'>,
  captions: Pick<Caption, 'text' | 'verseRef' | 'translations'>[] = []
): 'ar' | 'ur' | 'en' | 'other' {
  if (
    style?.sourceTrack === 'ar' ||
    style?.sourceTrack === 'ur' ||
    style?.sourceTrack === 'en' ||
    style?.sourceTrack === 'other'
  ) {
    return style.sourceTrack;
  }
  const sample = captions.slice(0, 8);
  if (sample.some((c) => Boolean(c.verseRef))) return 'ar';
  const transLang = style?.translationLanguage?.trim().toLowerCase();
  if (transLang === 'urdu') return 'ar';
  if (sample.some((c) => /[پچڈڑژگںھٹہئے]/.test(c.text))) return 'ur';
  if (sample.some((c) => /[\u064B-\u0652\u0670\u06D6-\u06ED]/.test(c.text))) return 'ar';
  return 'ur';
}

function legacyTranslationTrack(source: 'ar' | 'ur' | 'en' | 'other', translationLanguage?: string): CaptionTrackId {
  if (translationLanguage?.trim()) return targetTrackForLanguage(translationLanguage);
  return source === 'ar' || source === 'en' ? 'ur' : 'en';
}

/** Reads the text for a specific language track from a caption (non-destructively). */
export function getCaptionTrackText(
  caption: Pick<Caption, 'text' | 'translation' | 'translations' | 'verseRef'>,
  track: CaptionTrackId,
  style?: Pick<StyleConfig, 'sourceTrack' | 'translationLanguage'>,
  sourceHint?: 'ar' | 'ur' | 'en' | 'other'
): string {
  const fromMap = caption.translations?.[track]?.trim();
  if (fromMap) return fromMap;
  const src = sourceHint ?? inferSourceTrack(style, [caption]);
  if (track === src) return caption.text?.trim() ?? '';
  const legacyTrack = legacyTranslationTrack(src, style?.translationLanguage);
  if (track === legacyTrack && caption.translation?.trim()) return caption.translation.trim();
  return '';
}

export function hasTrackText(
  captions: Pick<Caption, 'text' | 'translation' | 'translations' | 'verseRef'>[],
  track: CaptionTrackId,
  style?: Pick<StyleConfig, 'sourceTrack' | 'translationLanguage'>,
  sourceHint?: 'ar' | 'ur' | 'en' | 'other'
): boolean {
  const src = sourceHint ?? inferSourceTrack(style, captions);
  return captions.some((c) => Boolean(getCaptionTrackText(c, track, style, src)));
}

/** Returns the active ordered track list currently shown for a style/project. */
export function activeTracksFromStyle(
  style?: Pick<StyleConfig, 'captionTracks' | 'showTranslation' | 'translationLanguage' | 'sourceTrack'>,
  captions: Pick<Caption, 'text' | 'translation' | 'translations' | 'verseRef'>[] = []
): CaptionTrackId[] {
  const explicit = normalizeTrackList(style?.captionTracks);
  if (explicit) return explicit;
  const src = inferSourceTrack(style, captions);
  if (style?.showTranslation === false) return [src];
  const legacyTrack = legacyTranslationTrack(src, style?.translationLanguage);
  const hasSub = captions.some((c) => Boolean(getCaptionTrackText(c, legacyTrack, style, src)));
  if (hasSub && legacyTrack !== src) return CAPTION_TRACK_ORDER.filter((t) => t === src || t === legacyTrack);
  return [src];
}

/** Resolves the ordered lines (up to 3) to render/export for one caption. */
export function resolveCaptionTrackLines(
  caption: Pick<Caption, 'text' | 'translation' | 'translations' | 'verseRef'>,
  style?: Pick<StyleConfig, 'captionTracks' | 'showTranslation' | 'translationLanguage' | 'sourceTrack'>,
  sourceHint?: 'ar' | 'ur' | 'en' | 'other'
): ResolvedCaptionLine[] {
  const src = sourceHint ?? inferSourceTrack(style, [caption]);
  const explicit = normalizeTrackList(style?.captionTracks);
  if (explicit) {
    const out: ResolvedCaptionLine[] = [];
    for (const track of explicit) {
      const text = getCaptionTrackText(caption, track, style, src);
      if (!text) continue;
      out.push({
        track,
        text,
        isSourcePrimary: out.length === 0 && track === src,
        isRtl: isRtlScript(text),
      });
      if (out.length >= 3) break;
    }
    return out;
  }

  const out: ResolvedCaptionLine[] = [];
  const main = caption.text?.trim() ?? '';
  if (main) {
    out.push({ track: src, text: main, isSourcePrimary: true, isRtl: isRtlScript(main) });
  }
  const sub = translationToShow(caption, style?.showTranslation);
  if (sub) {
    const subTrack = legacyTranslationTrack(src, style?.translationLanguage);
    out.push({ track: subTrack, text: sub, isSourcePrimary: false, isRtl: isRtlScript(sub) });
  }
  return out;
}

/** Builds a StyleConfig patch for a chosen track selection while keeping `showTranslation` in sync. */
export function stylePatchForTracks(
  style: Pick<StyleConfig, 'sourceTrack' | 'translationLanguage'>,
  tracks: readonly CaptionTrackId[],
  captions: Pick<Caption, 'text' | 'verseRef' | 'translations'>[] = []
): Partial<StyleConfig> {
  const ordered = normalizeTrackList(tracks) ?? [inferSourceTrack(style, captions)];
  const second = ordered[1];
  const patch: Partial<StyleConfig> = {
    captionTracks: ordered,
    showTranslation: ordered.length > 1,
  };
  if (second === 'ur') patch.translationLanguage = 'Urdu';
  else if (second === 'en') patch.translationLanguage = 'English';
  else if (second === 'ar') patch.translationLanguage = 'Arabic';
  return patch;
}

/** Splits lines into requests of at most `size`, keeping order. */
export function batchLines<T>(lines: T[], size = TRANSLATION_BATCH): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < lines.length; i += size) out.push(lines.slice(i, i + size));
  return out;
}

/**
 * Reads the model's JSON reply (an array of { id, translation }, possibly inside a code fence).
 * Keeps only ids that were asked for, once each, with non-empty text.
 */
export function parseTranslationReply(raw: string, ids: string[]): TranslationItem[] {
  const allowed = new Set(ids);
  const text = String(raw ?? '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  const list = Array.isArray(data) ? data : Array.isArray((data as any)?.translations) ? (data as any).translations : [];
  const seen = new Set<string>();
  const out: TranslationItem[] = [];
  for (const item of list) {
    const id = typeof item?.id === 'string' ? item.id : item?.id != null ? String(item.id) : '';
    const translation = typeof item?.translation === 'string' ? item.translation.trim() : '';
    if (!id || !translation || !allowed.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, translation });
  }
  return out;
}

/** Sets each caption's translation from the items with the same id. Other captions are untouched. */
export function mergeTranslations(captions: Caption[], items: TranslationItem[]): Caption[] {
  const byId = new Map(items.map((i) => [i.id, i.translation]));
  return captions.map((c) => (byId.has(c.id) ? { ...c, translation: byId.get(c.id) } : c));
}

/**
 * Merges translated items into `caption.translations[targetTrack]` without overwriting other languages
 * (migrating any legacy `caption.translation` into its own track slot first).
 */
export function mergeTrackTranslations(
  captions: Caption[],
  items: TranslationItem[],
  targetLanguage: string,
  style?: Pick<StyleConfig, 'sourceTrack' | 'translationLanguage'>
): Caption[] {
  const byId = new Map(items.map((i) => [i.id, i.translation]));
  const targetTrack = targetTrackForLanguage(targetLanguage);
  const src = inferSourceTrack(style, captions);
  const prevLegacyTrack = legacyTranslationTrack(src, style?.translationLanguage);

  return captions.map((c) => {
    const incoming = byId.get(c.id);
    if (!incoming) return c;
    const nextMap: CaptionTranslationsMap = { ...(c.translations ?? {}) };
    if (c.text?.trim() && !nextMap[src]) nextMap[src] = c.text.trim();
    if (c.translation?.trim() && prevLegacyTrack !== targetTrack && !nextMap[prevLegacyTrack]) {
      nextMap[prevLegacyTrack] = c.translation.trim();
    }
    nextMap[targetTrack] = incoming;
    return {
      ...c,
      translations: nextMap,
      // Keep single `translation` field populated for single-line / legacy readers
      ...(targetTrack !== src ? { translation: incoming } : {}),
    };
  });
}

/** Sets or clears (empty text) one caption's translation. */
export function setTranslation(captions: Caption[], id: string, text: string): Caption[] {
  const clean = text.trim();
  return captions.map((c) => {
    if (c.id !== id) return c;
    const { translation: _old, ...rest } = c;
    return clean ? { ...rest, translation: text } : rest;
  });
}

/** Sets or clears one specific language track (`ar`, `ur`, `en`, `other`) cleanly. */
export function setTrackTranslation(
  captions: Caption[],
  id: string,
  track: CaptionTrackId,
  text: string,
  style?: Pick<StyleConfig, 'sourceTrack' | 'translationLanguage'>
): Caption[] {
  const src = inferSourceTrack(style, captions);
  const legacyTrack = legacyTranslationTrack(src, style?.translationLanguage);
  const clean = text.trim();

  return captions.map((c) => {
    if (c.id !== id) return c;
    if (track === src) {
      const nextMap: CaptionTranslationsMap | undefined = c.translations
        ? { ...c.translations, [src]: text }
        : undefined;
      if (nextMap && !clean) delete nextMap[src];
      return {
        ...c,
        text,
        ...(nextMap ? { translations: nextMap } : {}),
      };
    }

    const nextMap: CaptionTranslationsMap = { ...(c.translations ?? {}) };
    if (c.text?.trim() && !nextMap[src]) nextMap[src] = c.text.trim();
    if (c.translation?.trim() && legacyTrack !== track && !nextMap[legacyTrack]) {
      nextMap[legacyTrack] = c.translation.trim();
    }
    if (clean) nextMap[track] = text;
    else delete nextMap[track];

    const out: Caption = { ...c };
    if (Object.keys(nextMap).length > 0) out.translations = nextMap;
    else delete out.translations;

    if (track === legacyTrack || c.translation !== undefined) {
      const fallbackSub = nextMap[legacyTrack] ?? nextMap.ur ?? nextMap.en ?? nextMap.other;
      if (track === legacyTrack) {
        if (clean) out.translation = text;
        else if (fallbackSub) out.translation = fallbackSub;
        else delete out.translation;
      } else if (clean && !out.translation) {
        out.translation = text;
      }
    }
    return out;
  });
}

export function countTranslated(
  captions: Caption[],
  style?: Pick<StyleConfig, 'sourceTrack' | 'translationLanguage'>
): number {
  const src = inferSourceTrack(style, captions);
  return captions.filter((c) => {
    if (c.translation?.trim()) return true;
    const map = c.translations;
    if (!map) return false;
    return Object.entries(map).some(([k, v]) => k !== src && Boolean(v?.trim()));
  }).length;
}

/** The translation to draw for a caption, or '' when there is none or translations are switched off. */
export function translationToShow(caption: Pick<Caption, 'translation'>, show: boolean | undefined): string {
  if (show === false) return '';
  return caption.translation?.trim() ?? '';
}

/** Greedy word wrap into at most `maxLines` lines; the last line keeps whatever is left. */
export function wrapTranslation(text: string, measure: (s: string) => number, maxWidth: number, maxLines = 2): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  if (measure(words.join(' ')) <= maxWidth || maxLines <= 1) return [words.join(' ')];
  const lines: string[] = [];
  let current = '';
  let i = 0;
  for (; i < words.length; i++) {
    const next = current ? `${current} ${words[i]}` : words[i];
    if (current && measure(next) > maxWidth && lines.length < maxLines - 1) {
      lines.push(current);
      current = words[i];
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}

const RTL_SCRIPT_FONTS = new Set([
  'Noto Nastaliq Urdu',
  'Jameel Noori Nastaleeq',
  'Gulzar',
  'Amiri',
  'Noto Sans Arabic',
]);

export function resolvePrimaryFontFamily(fontFamily: string | undefined, isRtl: boolean): string {
  const chosen = fontFamily?.trim();
  if (isRtl) {
    return `"${chosen || 'Noto Nastaliq Urdu'}", "Noto Nastaliq Urdu", serif`;
  }
  if (chosen && !RTL_SCRIPT_FONTS.has(chosen)) {
    return `"${chosen}", "Plus Jakarta Sans", "Segoe UI", "Noto Sans", sans-serif`;
  }
  return '"Plus Jakarta Sans", "Segoe UI", "Noto Sans", sans-serif';
}

export function resolveSubLineFontFamily(explicitFont: string | undefined, isRtl: boolean): string {
  const chosen = explicitFont?.trim();
  if (chosen) {
    return isRtl
      ? `"${chosen}", "Jameel Noori Nastaleeq", "Noto Nastaliq Urdu", serif`
      : `"${chosen}", "Plus Jakarta Sans", "Segoe UI", "Noto Sans", sans-serif`;
  }
  return isRtl
    ? '"Jameel Noori Nastaleeq", "Gulzar", "Amiri", "Noto Nastaliq Urdu", serif'
    : '"Plus Jakarta Sans", "Segoe UI", "Noto Sans", sans-serif';
}

/** Per-language font size multiplier (0.5 to 2.0, default 1.0). */
export function trackFontScale(
  style: Pick<StyleConfig, 'trackScales'> | undefined,
  track: CaptionTrackId
): number {
  const v = style?.trackScales?.[track];
  if (typeof v !== 'number' || !Number.isFinite(v)) return 1;
  return Math.min(2, Math.max(0.5, v));
}

export interface LaidOutSubBlock {
  track: CaptionTrackId;
  lines: string[];
  width: number;
  font: string;
  fontSize: number;
  lineH: number;
  isRtl: boolean;
  outside: boolean;
  startY: number;
  endY: number;
  explicitColor?: string;
}

/**
 * Shared sub-line (2nd & 3rd track) geometry calculator used by both the stage/export renderer
 * and the template thumbnail renderer so multi-track captions stay aligned everywhere.
 */
export function layoutSubCaptionBlocks(opts: {
  ctx: CanvasRenderingContext2D;
  subTracks: ResolvedCaptionLine[];
  style: Partial<StyleConfig>;
  captionFontSize: number;
  scale: number;
  maxWidth: number;
  mainBottom: number;
  mainHalfH: number;
  mainWidthFit: number;
  isPlateLook: boolean;
  padX: number;
  padY: number;
  minBannerW: number;
}): {
  blocks: LaidOutSubBlock[];
  bannerGeom: { w: number; h: number; top: number; bottom: number; centerY: number };
  outsideMaxWidth: number;
  outsideMaxBottom: number;
} {
  const {
    ctx,
    subTracks,
    style,
    captionFontSize,
    scale,
    maxWidth,
    mainBottom,
    mainHalfH,
    mainWidthFit,
    isPlateLook,
    padX,
    padY,
    minBannerW,
  } = opts;
  const transGap = (style.translationGap ?? 14) * scale;
  const transOutside = style.translationOutsideBanner === true && isPlateLook;
  const thirdOutside = transOutside || (style.thirdLineOutsideBanner === true && isPlateLook);

  const blocks: LaidOutSubBlock[] = [];
  subTracks.slice(0, 2).forEach((sub, idx) => {
    const isSecond = idx === 0;
    const rawScale = isSecond ? style.translationScale ?? 0.5 : style.thirdLineScale ?? 0.42;
    const clampedScale = isSecond ? Math.min(1, Math.max(0.35, rawScale)) : Math.min(0.85, Math.max(0.3, rawScale));
    const fontSize = Math.round(captionFontSize * clampedScale * trackFontScale(style, sub.track));
    const lineH = fontSize * (sub.isRtl ? 1.55 : 1.3);
    const font = `600 ${fontSize}px ${resolveSubLineFontFamily(
      isSecond ? style.translationFont : style.thirdLineFont,
      sub.isRtl
    )}`;
    ctx.save();
    ctx.direction = sub.isRtl ? 'rtl' : 'ltr';
    ctx.font = font;
    const wrapped = wrapTranslation(sub.text, (s) => ctx.measureText(s).width, maxWidth);
    const width = Math.min(maxWidth, Math.max(0, ...wrapped.map((l) => ctx.measureText(l).width)));
    ctx.restore();
    if (wrapped.length === 0) return;

    blocks.push({
      track: sub.track,
      lines: wrapped,
      width,
      font,
      fontSize,
      lineH,
      isRtl: sub.isRtl,
      outside: isSecond ? transOutside : thirdOutside,
      startY: 0,
      endY: 0,
      explicitColor: (isSecond ? style.translationColor : style.thirdLineColor)?.trim() || undefined,
    });
  });

  const insideBlocks = blocks.filter((b) => !b.outside);
  const outsideBlocks = blocks.filter((b) => b.outside);

  let cursorInside = mainBottom;
  insideBlocks.forEach((b, idx) => {
    const gap = idx === 0 ? transGap : Math.max(6 * scale, transGap * 0.72);
    b.startY = cursorInside + gap + b.fontSize * (b.isRtl ? 0.45 : 0.35);
    b.endY = b.startY + (b.lines.length - 1) * b.lineH + b.fontSize * 0.65;
    cursorInside = b.endY;
  });

  const insideContentW = Math.max(mainWidthFit, ...insideBlocks.map((b) => b.width));
  const belowBottom = Math.max(
    mainBottom + 6 * scale,
    insideBlocks.length > 0 ? cursorInside + 8 * scale : 0
  );
  const bannerGeom = brushBannerBox(
    insideContentW,
    mainHalfH,
    belowBottom,
    scale,
    padX,
    isPlateLook ? padY : 0,
    isPlateLook ? minBannerW : 0
  );

  let cursorOutside = bannerGeom.bottom;
  let outsideMaxWidth = 0;
  let outsideMaxBottom = 0;
  outsideBlocks.forEach((b, idx) => {
    const gap = idx === 0 ? transGap : Math.max(6 * scale, transGap * 0.72);
    b.startY = cursorOutside + gap + b.fontSize * (b.isRtl ? 0.5 : 0.4);
    b.endY = b.startY + (b.lines.length - 1) * b.lineH + b.fontSize * 0.65;
    cursorOutside = b.endY;
    outsideMaxWidth = Math.max(outsideMaxWidth, b.width);
    outsideMaxBottom = Math.max(outsideMaxBottom, b.endY);
  });

  return { blocks, bannerGeom, outsideMaxWidth, outsideMaxBottom };
}

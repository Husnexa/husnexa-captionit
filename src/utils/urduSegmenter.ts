import { Caption, CaptionTrackId, CaptionTranslationsMap, EmojiSegment, StyleConfig, Word } from '../types/studio';
import { CAPTION_TRACK_ORDER, resolveCaptionTrackLines } from './translation';

/**
 * Rule 7: Normalise to NFC before rendering; strip stray LRM/RLM controls unless intentional.
 * Keep Urdu punctuation (۔ ، ؟ !) attached properly.
 */
export function normalizeUrduText(input: string): string {
  if (!input) return '';
  return input
    .normalize('NFC')
    .replace(/[\u200E\u200F\u202A-\u202E]/g, '') // Strip stray LRM/RLM directional marks
    .replace(/\s+/g, ' ')
    .replace(/\s+([۔،؟!])/g, '$1') // Keep Urdu punctuation tightly attached to preceding word
    .trim();
}

/**
 * Fast offline dictionary + phonetic fallback for common Roman Urdu / Punjabi words
 */
export const COMMON_ROMAN_DICT: Record<string, string> = {
  vekh: 'ویکھ',
  waikh: 'ویکھ',
  dekh: 'دیکھ',
  ke: 'کے',
  kay: 'کے',
  dang: 'دنگ',
  tai: 'تئی',
  thei: 'تھی',
  thi: 'تھی',
  gaiyan: 'گئیاں',
  gayan: 'گئیاں',
  gayi: 'گئی',
  pehli: 'پہلی',
  war: 'وار',
  waar: 'وار',
  malang: 'ملنگ',
  te: 'تے',
  tay: 'تے',
  tere: 'تیرے',
  mere: 'میرے',
  dil: 'دل',
  di: 'دی',
  da: 'دا',
  de: 'دے',
  mahi: 'ماہی',
  sajna: 'سجنا',
  chan: 'چن',
  raat: 'رات',
  ishq: 'عشق',
  pyar: 'پیار',
  yaar: 'یار',
  kadi: 'کدی',
  kade: 'کدے',
  na: 'نہ',
  nahi: 'نہیں',
  main: 'میں',
  tu: 'تو',
  tusi: 'تسی',
  asi: 'اسی',
  menu: 'مینوں',
  tenu: 'تینوں',
  sada: 'ساڈا',
  tera: 'تیرا',
  mera: 'میرا',
  allah: 'اللہ',
  rab: 'رب',
  khuda: 'خدا',
  zindagi: 'زندگی',
  gham: 'غم',
  khushi: 'خوشی',
  akhiyan: 'اکھیاں',
  ankhen: 'آنکھیں',
  sham: 'شام',
  subha: 'صبح',
  hawa: 'ہوا',
  dua: 'دعا',
  sadaa: 'صدا',
  kuch: 'کچھ',
  sb: 'سب',
  sab: 'سب',
  ho: 'ہو',
  hai: 'ہے',
  hain: 'ہیں',
  tha: 'تھا',
  the: 'تھے',
  aur: 'اور',
  ya: 'یا',
  se: 'سے',
  ko: 'کو',
  mein: 'میں',
  par: 'پر',
  bhi: 'بھی',
  to: 'تو',
  jo: 'جو',
  wo: 'وہ',
  woh: 'وہ',
  yeh: 'یہ',
  ye: 'یہ',
  ab: 'اب',
  phir: 'پھر',
  kyun: 'کیوں',
  kya: 'کیا',
};

export function localRomanToUrdu(input: string): string {
  const words = input.trim().split(/\s+/);
  return words
    .map((w) => {
      const clean = w.toLowerCase().replace(/[^a-z]/g, '');
      if (COMMON_ROMAN_DICT[clean]) return COMMON_ROMAN_DICT[clean];
      return clean
        .replace(/kh/g, 'کھ')
        .replace(/gh/g, 'گھ')
        .replace(/ch/g, 'چ')
        .replace(/sh/g, 'ش')
        .replace(/th/g, 'تھ')
        .replace(/ph/g, 'پھ')
        .replace(/bh/g, 'بھ')
        .replace(/dh/g, 'دھ')
        .replace(/rh/g, 'ڑھ')
        .replace(/aa/g, 'ا')
        .replace(/ee/g, 'ی')
        .replace(/oo/g, 'و')
        .replace(/ai/g, 'ے')
        .replace(/ay/g, 'ے')
        .replace(/a/g, 'ا')
        .replace(/b/g, 'ب')
        .replace(/p/g, 'پ')
        .replace(/t/g, 'ت')
        .replace(/j/g, 'ج')
        .replace(/d/g, 'د')
        .replace(/r/g, 'ر')
        .replace(/z/g, 'ز')
        .replace(/s/g, 'س')
        .replace(/f/g, 'ف')
        .replace(/q/g, 'ق')
        .replace(/k/g, 'ک')
        .replace(/g/g, 'گ')
        .replace(/l/g, 'ل')
        .replace(/m/g, 'م')
        .replace(/n/g, 'ن')
        .replace(/w/g, 'و')
        .replace(/v/g, 'و')
        .replace(/h/g, 'ہ')
        .replace(/y/g, 'ی')
        .replace(/i/g, 'ی')
        .replace(/u/g, 'و')
        .replace(/o/g, 'و')
        .replace(/e/g, 'ے') || w;
    })
    .join(' ');
}

/**
 * Short words that belong to the word before them (postpositions, helping verbs, Punjabi
 * particles). A caption line should not start with one of them when the break is only because the
 * line got long.
 */
export const TRAILING_PARTICLES = new Set([
  'کا', 'کی', 'کے', 'کو', 'سے', 'نے', 'میں', 'پر', 'تک', 'ہے', 'ہیں', 'تھا', 'تھی', 'تھے', 'ہوں',
  'گا', 'گی', 'گے', 'دا', 'دی', 'دے', 'نوں', 'توں', 'وچ',
]);

function isTrailingParticle(text: string): boolean {
  return TRAILING_PARTICLES.has(text.replace(/[۔،؟!.,?]+$/u, ''));
}

/** Extra characters a line may take to keep a trailing particle with the word before it. */
const PARTICLE_EXTRA_CHARS = 6;

export interface SegmentationOptions {
  mode?: 'classic' | 'punchy';
  maxWords?: number;
  maxChars?: number;
  maxDurationSec?: number;
  pauseThresholdSec?: number;
}

/**
 * Phase 2: Caption segmentation
 * - Convert words to caption lines:
 *   - 'classic' mode (default): max ~7 words OR ~28 characters OR a pause > 0.35 s
 *   - 'punchy' mode (Shorts/Reels): max ~3 words OR ~16 characters OR a pause > 0.25 s
 * - Never split in the middle of a word; keep punctuation (Urdu full stop ۔, ،, ؟)
 * - Do not start a line with a trailing particle (کا، کی، ہے، دا، نوں…) when the break is only
 *   because the line got long: it stays on the line before (one extra word, up to 6 characters).
 * - Each caption start = first word start (minus 0.05 s lead), end = last word end (+0.1 s hold),
 *   clamped so captions do not overlap; a line is never cut short while its words are heard.
 */
export function segmentWordsToCaptions(
  rawWords: Word[],
  videoDuration = 42.0,
  options?: SegmentationOptions
): Caption[] {
  if (!rawWords || rawWords.length === 0) return [];

  const isPunchy = options?.mode === 'punchy';
  const maxWords = options?.maxWords ?? (isPunchy ? 3 : 7);
  const maxChars = options?.maxChars ?? (isPunchy ? 16 : 28);
  const maxDuration = options?.maxDurationSec ?? (isPunchy ? 1.8 : 3.35);
  const pauseThreshold = options?.pauseThresholdSec ?? (isPunchy ? 0.25 : 0.35);

  const words = rawWords
    .map((w) => ({
      ...w,
      text: normalizeUrduText(w.text),
    }))
    .filter((w) => w.text.length > 0)
    .sort((a, b) => a.start - b.start);

  const groups: Word[][] = [];
  let currentGroup: Word[] = [];
  let currentCharCount = 0;

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const prevWord = currentGroup[currentGroup.length - 1];

    if (prevWord) {
      const pause = word.start - prevWord.end;
      const prospectiveWords = currentGroup.length + 1;
      const prospectiveChars = currentCharCount + 1 + word.text.length;
      const prospectiveDuration = word.end - currentGroup[0].start;
      const endsWithTerminalPunct = /[۔؟!]$/.test(prevWord.text);
      const naturalBreak = pause > pauseThreshold || endsWithTerminalPunct;
      const tooLong =
        prospectiveWords > maxWords || prospectiveChars > maxChars || prospectiveDuration > maxDuration;

      if (!naturalBreak && tooLong && isTrailingParticle(word.text) &&
        prospectiveWords <= maxWords + 1 && prospectiveChars <= maxChars + PARTICLE_EXTRA_CHARS) {
        // Keep the particle with the word it belongs to, then end the line.
        currentGroup.push(word);
        groups.push(currentGroup);
        currentGroup = [];
        currentCharCount = 0;
        continue;
      }

      if (naturalBreak || tooLong) {
        groups.push(currentGroup);
        currentGroup = [word];
        currentCharCount = word.text.length;
        continue;
      }
    }

    currentGroup.push(word);
    currentCharCount += (currentGroup.length > 1 ? 1 : 0) + word.text.length;
  }

  if (currentGroup.length > 0) {
    groups.push(currentGroup);
  }

  // Build captions with -0.05s lead and +0.10s hold, clamped to prevent overlaps
  const captions: Caption[] = groups.map((group, idx) => {
    const rawStart = Math.max(0, group[0].start - 0.05);
    let rawEnd = Math.min(videoDuration, group[group.length - 1].end + 0.1);

    // A line stays on screen while its words are heard (a long sung word can make it long), but
    // never flashes by too fast to read.
    const capMinDur = isPunchy ? 0.3 : 0.5;
    if (rawEnd - rawStart < capMinDur) {
      rawEnd = Math.min(videoDuration, rawStart + capMinDur);
    }

    const joinedText = normalizeUrduText(group.map((w) => w.text).join(' '));
    // Check if last caption of a section (followed by pause > 1.2s or last caption overall)
    const nextGroup = groups[idx + 1];
    const gapAfter = nextGroup ? nextGroup[0].start - group[group.length - 1].end : 2.0;

    return {
      id: `c${idx + 1}`,
      start: Number(rawStart.toFixed(2)),
      end: Number(rawEnd.toFixed(2)),
      text: joinedText,
      fadeOut: gapAfter > 1.2,
      words: group,
    };
  });

  return repairCaptionLeadCutoffs(clampNonOverlappingCaptions(captions, videoDuration));
}

/** Give back any word time taken by the next caption's automatic 50 ms lead. */
export function repairCaptionLeadCutoffs(captions: Caption[]): Caption[] {
  let repaired = captions;
  for (let i = 1; i < captions.length; i++) {
    const previous = repaired[i - 1];
    const next = repaired[i];
    if (previous.end !== next.start || !previous.words?.length || !next.words?.length) continue;

    const firstWordStart = next.words.reduce((start, word) => Math.min(start, word.start), Infinity);
    const lastWordEnd = previous.words.reduce((end, word) => Math.max(end, word.end), 0);
    const autoStart = Number(Math.max(0, firstWordStart - 0.05).toFixed(2));
    if (next.start !== autoStart || lastWordEnd <= previous.end ||
        lastWordEnd > firstWordStart || lastWordEnd >= next.end) continue;

    if (repaired === captions) repaired = [...captions];
    repaired[i - 1] = { ...previous, end: lastWordEnd };
    repaired[i] = { ...next, start: lastWordEnd };
  }
  return repaired;
}

/**
 * Joins caption `index` with the one after it (used by the caption list and the timeline's M key).
 * The joined line keeps the first line's start and the second line's end and fade, and ids are
 * renumbered afterwards.
 */
export function mergeCaptionWithNext(captions: Caption[], index: number, videoDuration: number): Caption[] {
  if (index < 0 || index >= captions.length - 1) return captions;
  const current = captions[index];
  const nextCap = captions[index + 1];
  const merged: Caption = {
    id: current.id,
    start: current.start,
    end: nextCap.end,
    text: normalizeUrduText(`${current.text} ${nextCap.text}`),
    fadeOut: nextCap.fadeOut,
    words: current.words && nextCap.words ? [...current.words, ...nextCap.words] : undefined,
  };
  const joinedTranslation = [current.translation, nextCap.translation].map((t) => t?.trim()).filter(Boolean).join(' ');
  if (joinedTranslation) merged.translation = joinedTranslation;
  if (current.translations || nextCap.translations) {
    const joinedMap: CaptionTranslationsMap = {};
    for (const track of CAPTION_TRACK_ORDER) {
      const part = [current.translations?.[track], nextCap.translations?.[track]]
        .map((t) => t?.trim())
        .filter(Boolean)
        .join(' ');
      if (part) joinedMap[track] = part;
    }
    if (Object.keys(joinedMap).length > 0) merged.translations = joinedMap;
  }
  // The joined line stays where the first one was placed
  if (current.posX !== undefined) merged.posX = current.posX;
  if (current.posY !== undefined) merged.posY = current.posY;
  const nextList = [...captions];
  nextList.splice(index, 2, merged);
  return clampNonOverlappingCaptions(nextList, videoDuration).map((c, idx) => ({ ...c, id: `c${idx + 1}` }));
}

/**
 * Ensures captions never overlap and stay ordered within [0, videoDuration]
 */
export function clampNonOverlappingCaptions(captions: Caption[], videoDuration: number): Caption[] {
  if (captions.length === 0) return [];
  const sorted = [...captions].sort((a, b) => a.start - b.start);
  const minDuration = 0.15;
  const maxTime = Math.max(0.5, videoDuration);

  for (let i = 0; i < sorted.length; i++) {
    sorted[i].text = normalizeUrduText(sorted[i].text);

    // Ensure start is non-negative
    let start = Math.max(0, Number(sorted[i].start.toFixed(2)));

    // Prevent collision with previous caption's end
    if (i > 0 && start < sorted[i - 1].end) {
      start = Number(sorted[i - 1].end.toFixed(2));
    }
    sorted[i].start = start;

    // Default duration if missing or invalid
    let end = Number(sorted[i].end.toFixed(2));
    if (end <= start) {
      end = Number(Math.min(maxTime, start + 0.5).toFixed(2));
    }

    // Check with next caption if it exists
    if (i < sorted.length - 1) {
      const nextRawStart = Number(sorted[i + 1].start.toFixed(2));
      if (nextRawStart > start + minDuration) {
        // Clamp end cleanly to not exceed next.start
        end = Number(Math.min(end, nextRawStart).toFixed(2));
      } else {
        // Push next caption start to prevent overlap
        end = Number(Math.min(maxTime, start + minDuration).toFixed(2));
        sorted[i + 1].start = end;
      }
    }

    // Ensure within max videoDuration
    sorted[i].end = Number(Math.min(maxTime, Math.max(start + minDuration, end)).toFixed(2));
  }

  // Second pass: final strict guarantee that end <= next.start
  for (let i = 0; i < sorted.length - 1; i++) {
    if (sorted[i].end > sorted[i + 1].start) {
      sorted[i].end = sorted[i + 1].start;
      if (sorted[i].end <= sorted[i].start) {
        sorted[i].start = Math.max(0, Number((sorted[i].end - 0.05).toFixed(2)));
      }
    }
  }

  return sorted;
}

/**
 * Automatically finds silent gaps (>= 1.2s) between captions where blinking emojis should appear
 */
export function detectSilentGapsForEmojis(
  captions: Caption[],
  videoDuration: number,
  defaultEmojis = '😭💔🥀'
): EmojiSegment[] {
  const segments: EmojiSegment[] = [];
  const sorted = [...captions].sort((a, b) => a.start - b.start);

  if (sorted.length === 0) {
    return [
      {
        id: 'em-1',
        start: 0.5,
        end: Math.min(videoDuration, 10.0),
        emojis: defaultEmojis,
        reason: 'Full instrumental / silent interval',
      },
    ];
  }

  // Leading gap
  if (sorted[0].start >= 1.5) {
    segments.push({
      id: `em-intro`,
      start: 0.2,
      end: Number((sorted[0].start - 0.1).toFixed(2)),
      emojis: defaultEmojis,
      reason: 'Intro instrumental beat before speech',
    });
  }

  // Inter-caption gaps
  for (let i = 0; i < sorted.length - 1; i++) {
    const gapStart = sorted[i].end;
    const gapEnd = sorted[i + 1].start;
    if (gapEnd - gapStart >= 1.2) {
      segments.push({
        id: `em-${i + 1}`,
        start: Number((gapStart + 0.05).toFixed(2)),
        end: Number((gapEnd - 0.05).toFixed(2)),
        emojis: defaultEmojis,
        reason: `Poetic pause after "${sorted[i].text.slice(0, 18)}..."`,
      });
    }
  }

  // Outro gap
  const lastEnd = sorted[sorted.length - 1].end;
  if (videoDuration - lastEnd >= 1.5) {
    segments.push({
      id: `em-outro`,
      start: Number((lastEnd + 0.1).toFixed(2)),
      end: Number((videoDuration - 0.3).toFixed(2)),
      emojis: defaultEmojis,
      reason: 'Outro emotional instrumental section',
    });
  }

  return segments;
}

/**
 * Section 2 VERIFIED Spec:
 * Blink at 5 Hz: per 0.2 s cycle = on ~0.1 s, 70% opacity ~0.033 s, off ~0.067 s.
 * Verified by pixel analysis at 30 fps (repeating 6-frame pattern: 3 frames 1.0, 1 frame 0.7, 2 frames 0.0).
 */
export function getEmojiBlinkOpacity(timeSec: number, blinkEnabled = true): number {
  if (!blinkEnabled) return 1.0;
  // Deterministic frame index at 30 fps
  const frameIndex = Math.floor(Math.max(0, timeSec) * 30 + 1e-6);
  const cycleFrame = frameIndex % 6; // 6 frames = 0.200s at 30fps (5 Hz)
  if (cycleFrame < 3) return 1.0; // frames 0, 1, 2 (~0.100s)
  if (cycleFrame === 3) return 0.7; // frame 3 (~0.033s)
  return 0.0; // frames 4, 5 (~0.067s)
}

/**
 * Generates SRT subtitle file content from captions.json
 */
export function generateSrtContent(
  captions: Caption[],
  opts: { bilingual?: boolean; style?: Partial<StyleConfig>; tracks?: CaptionTrackId[] } = {}
): string {
  const formatSrtTime = (sec: number): string => {
    const hrs = Math.floor(sec / 3600);
    const mins = Math.floor((sec % 3600) / 60);
    const secs = Math.floor(sec % 60);
    const ms = Math.round((sec - Math.floor(sec)) * 1000);
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
  };

  const trackStyle =
    opts.tracks && opts.tracks.length > 0
      ? { ...(opts.style || {}), captionTracks: opts.tracks }
      : opts.style;

  return captions
    .map((cap, i) => {
      if (trackStyle) {
        const activeLines = resolveCaptionTrackLines(cap, trackStyle);
        const formatted = activeLines
          .map((l) => {
            const cleaned = l.isRtl ? normalizeUrduText(l.text) : l.text.replace(/\s*\r?\n\s*/g, ' ').trim();
            return l.isRtl ? `\u202B${cleaned}\u202C` : cleaned;
          })
          .join('\n');
        return `${i + 1}\n${formatSrtTime(cap.start)} --> ${formatSrtTime(cap.end)}\n${formatted || `\u202B${normalizeUrduText(cap.text)}\u202C`}\n`;
      }
      const translation = opts.bilingual ? cap.translation?.replace(/\s*\r?\n\s*/g, ' ').trim() : '';
      return `${i + 1}\n${formatSrtTime(cap.start)} --> ${formatSrtTime(cap.end)}\n\u202B${normalizeUrduText(cap.text)}\u202C\n${translation ? `${translation}\n` : ''}`;
    })
    .join('\n');
}

/**
 * Parses SRT or WebVTT content into an array of Captions with normalized Urdu text
 */
export function parseSrtOrVtt(content: string, videoDuration = 42.0): Caption[] {
  if (!content || !content.trim()) return [];

  const parseTimestamp = (ts: string): number => {
    const clean = ts.trim().replace(',', '.');
    const parts = clean.split(':').map(parseFloat);
    if (parts.length === 3) {
      return parts[0] * 3600 + parts[1] * 60 + parts[2];
    } else if (parts.length === 2) {
      return parts[0] * 60 + parts[1];
    }
    return parseFloat(clean) || 0;
  };

  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const captions: Caption[] = [];
  let currentStart: number | null = null;
  let currentEnd: number | null = null;
  let currentTextLines: string[] = [];

  const flush = () => {
    if (currentStart !== null && currentEnd !== null && currentTextLines.length > 0) {
      const text = normalizeUrduText(currentTextLines.join(' '));
      if (text.length > 0) {
        const tokens = text.split(/\s+/).filter(Boolean);
        const duration = Math.max(0.1, currentEnd - currentStart);
        const step = duration / Math.max(1, tokens.length);
        const words: Word[] = tokens.map((tok, idx) => ({
          text: tok,
          start: Number((currentStart! + idx * step).toFixed(2)),
          end: Number((currentStart! + (idx + 0.9) * step).toFixed(2)),
          confidence: 0.95,
        }));

        captions.push({
          id: `c${captions.length + 1}`,
          start: Number(currentStart.toFixed(2)),
          end: Number(currentEnd.toFixed(2)),
          text,
          fadeOut: false,
          words,
        });
      }
    }
    currentStart = null;
    currentEnd = null;
    currentTextLines = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('WEBVTT') || line.startsWith('NOTE')) {
      if (!line) flush();
      continue;
    }

    const timeMatch = line.match(/((?:\d+:)?\d+:\d+[,.]\d+)\s*-->\s*((?:\d+:)?\d+:\d+[,.]\d+)/);
    if (timeMatch) {
      flush();
      currentStart = parseTimestamp(timeMatch[1]);
      currentEnd = parseTimestamp(timeMatch[2]);
      continue;
    }

    if (/^\d+$/.test(line) && currentStart === null) {
      continue;
    }

    if (currentStart !== null) {
      const cleanText = line.replace(/<[^>]+>/g, '').trim();
      if (cleanText) currentTextLines.push(cleanText);
    }
  }

  flush();
  return clampNonOverlappingCaptions(captions, videoDuration);
}

interface ExtractedWord {
  word: Word;
  origIdx: number;
}

/** Extracts timed words across captions, falling back to even spacing when word counts differ. */
function extractTimedWords(sortedCaptions: Caption[]): ExtractedWord[] {
  const entries: ExtractedWord[] = [];
  for (let origIdx = 0; origIdx < sortedCaptions.length; origIdx++) {
    const c = sortedCaptions[origIdx];
    const tokens = normalizeUrduText(c.text).split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;

    if (c.words && c.words.length === tokens.length) {
      for (let i = 0; i < tokens.length; i++) {
        const w = c.words[i];
        entries.push({
          origIdx,
          word: {
            text: tokens[i],
            start: w.start,
            end: w.end,
            ...(w.confidence !== undefined ? { confidence: w.confidence } : {}),
            ...(w.emphasis === true ? { emphasis: true } : {}),
          },
        });
      }
      continue;
    }

    const start = Math.max(0, c.start);
    const span = Math.max(0.05, c.end - start);
    const step = span / tokens.length;
    for (let i = 0; i < tokens.length; i++) {
      entries.push({
        origIdx,
        word: {
          text: tokens[i],
          start: Number((start + i * step).toFixed(2)),
          end: Number((start + (i + 1) * step).toFixed(2)),
          confidence: c.words?.[0]?.confidence ?? 0.5,
        },
      });
    }
  }
  return entries.sort((a, b) => a.word.start - b.word.start);
}

function captionOverlap(a: { start: number; end: number }, b: { start: number; end: number }): number {
  return Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));
}

function pickPrimaryOrigin(
  uniqueOrigins: number[],
  counts: Map<number, number>,
  newCap: Caption,
  sortedOrig: Caption[]
): number {
  let bestIdx = uniqueOrigins[0];
  let bestCount = -1;
  let bestOverlap = -1;
  for (const origIdx of uniqueOrigins) {
    const count = counts.get(origIdx) ?? 0;
    const overlap = captionOverlap(newCap, sortedOrig[origIdx]);
    if (count > bestCount || (count === bestCount && overlap > bestOverlap)) {
      bestCount = count;
      bestOverlap = overlap;
      bestIdx = origIdx;
    }
  }
  return bestIdx;
}

function resolveRewrapTrack(
  uniqueOrigins: number[],
  newIdx: number,
  primaryOrig: Caption,
  primaryNewForOrig: Map<number, number>,
  sortedOrig: Caption[],
  pick: (c: Caption) => string | undefined
): string | undefined {
  const parts: string[] = [];
  for (const origIdx of uniqueOrigins) {
    const t = pick(sortedOrig[origIdx])?.trim();
    if (!t) continue;
    if (uniqueOrigins.length === 1 || primaryNewForOrig.get(origIdx) === newIdx) {
      if (parts[parts.length - 1] !== t) parts.push(t);
    }
  }
  if (parts.length > 0) return parts.join(' ');
  const primaryVal = pick(primaryOrig)?.trim();
  return primaryVal || undefined;
}

function resolveRewrapTracksMap(
  uniqueOrigins: number[],
  newIdx: number,
  primaryOrig: Caption,
  primaryNewForOrig: Map<number, number>,
  sortedOrig: Caption[]
): CaptionTranslationsMap | undefined {
  const hasAny = uniqueOrigins.some((origIdx) => Boolean(sortedOrig[origIdx].translations));
  if (!hasAny) return undefined;
  const out: CaptionTranslationsMap = {};
  for (const track of CAPTION_TRACK_ORDER) {
    const val = resolveRewrapTrack(
      uniqueOrigins,
      newIdx,
      primaryOrig,
      primaryNewForOrig,
      sortedOrig,
      (c) => c.translations?.[track]
    );
    if (val) out[track] = val;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Re-segments existing captions into 'punchy' or 'classic' line lengths while preserving
 * per-word timings, emphasis, and line metadata (translation, fadeOut, posX/posY, verseRef).
 */
export function rewrapCaptions(captions: Caption[], mode: 'punchy' | 'classic'): Caption[] {
  if (!captions || captions.length === 0) return [];
  const sortedOrig = [...captions].sort((a, b) => a.start - b.start);
  const entries = extractTimedWords(sortedOrig);
  if (entries.length === 0) return [];

  const allWords = entries.map((e) => e.word);
  const videoDuration = Math.max(
    0.5,
    ...sortedOrig.map((c) => c.end),
    ...allWords.map((w) => w.end)
  );
  const segmented = segmentWordsToCaptions(allWords, videoDuration, { mode });

  let cursor = 0;
  const wordCountByNew = new Map<number, Map<number, number>>();
  const lastNewForOrig = new Map<number, number>();
  segmented.forEach((cap, newIdx) => {
    const len = cap.words?.length ?? 0;
    const counts = new Map<number, number>();
    for (const entry of entries.slice(cursor, cursor + len)) {
      counts.set(entry.origIdx, (counts.get(entry.origIdx) ?? 0) + 1);
      lastNewForOrig.set(entry.origIdx, newIdx);
    }
    cursor += len;
    wordCountByNew.set(newIdx, counts);
  });

  const primaryNewForOrig = new Map<number, number>();
  for (let origIdx = 0; origIdx < sortedOrig.length; origIdx++) {
    let bestNew = -1;
    let bestCount = 0;
    for (let newIdx = 0; newIdx < segmented.length; newIdx++) {
      const count = wordCountByNew.get(newIdx)?.get(origIdx) ?? 0;
      if (count > bestCount) {
        bestCount = count;
        bestNew = newIdx;
      }
    }
    if (bestNew >= 0) primaryNewForOrig.set(origIdx, bestNew);
  }

  return segmented.map((cap, newIdx) => {
    const counts = wordCountByNew.get(newIdx) ?? new Map<number, number>();
    const uniqueOrigins = [...counts.keys()];
    if (uniqueOrigins.length === 0) return cap;

    const primaryOrig = sortedOrig[pickPrimaryOrigin(uniqueOrigins, counts, cap, sortedOrig)];
    const lastOrigIdx = uniqueOrigins[uniqueOrigins.length - 1];
    const endsOrig = lastNewForOrig.get(lastOrigIdx) === newIdx;
    const fadeOut = cap.fadeOut || (endsOrig && sortedOrig[lastOrigIdx].fadeOut);
    const translation = resolveRewrapTrack(
      uniqueOrigins,
      newIdx,
      primaryOrig,
      primaryNewForOrig,
      sortedOrig,
      (c) => c.translation
    );
    const translations = resolveRewrapTracksMap(
      uniqueOrigins,
      newIdx,
      primaryOrig,
      primaryNewForOrig,
      sortedOrig
    );

    const spotOrig =
      primaryOrig.posX !== undefined || primaryOrig.posY !== undefined
        ? primaryOrig
        : uniqueOrigins.map((i) => sortedOrig[i]).find((c) => c.posX !== undefined || c.posY !== undefined);
    const verseOrig =
      primaryOrig.verseRef !== undefined
        ? primaryOrig
        : uniqueOrigins.map((i) => sortedOrig[i]).find((c) => c.verseRef !== undefined);

    return {
      ...cap,
      fadeOut,
      ...(translation !== undefined ? { translation } : {}),
      ...(translations ? { translations } : {}),
      ...(verseOrig?.verseRef !== undefined ? { verseRef: verseOrig.verseRef } : {}),
      ...(spotOrig?.posX !== undefined ? { posX: spotOrig.posX } : {}),
      ...(spotOrig?.posY !== undefined ? { posY: spotOrig.posY } : {}),
    };
  });
}

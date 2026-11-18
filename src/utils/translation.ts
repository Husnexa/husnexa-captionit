import type { Caption } from '../types/studio';

/** Pure helpers for bilingual captions: language list, parsing the model's reply, merging by id, wrapping. */

export const TRANSLATION_LANGUAGES = ['English', 'Hindi', 'Arabic', 'Spanish', 'French', 'Turkish', 'Indonesian'] as const;
export const DEFAULT_TRANSLATION_LANGUAGE = 'English';
/** How many lines are sent to the model in one request. */
export const TRANSLATION_BATCH = 40;

export interface TranslationItem {
  id: string;
  translation: string;
}

/** Only languages from the list are accepted (the name goes into a prompt); anything else becomes English. */
export function normalizeTargetLanguage(input: unknown): string {
  const wanted = String(input ?? '').trim().toLowerCase();
  const found = TRANSLATION_LANGUAGES.find((l) => l.toLowerCase() === wanted);
  return found ?? DEFAULT_TRANSLATION_LANGUAGE;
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

/** Sets or clears (empty text) one caption's translation. */
export function setTranslation(captions: Caption[], id: string, text: string): Caption[] {
  const clean = text.trim();
  return captions.map((c) => {
    if (c.id !== id) return c;
    const { translation: _old, ...rest } = c;
    return clean ? { ...rest, translation: text } : rest;
  });
}

export function countTranslated(captions: Caption[]): number {
  return captions.filter((c) => !!c.translation?.trim()).length;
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

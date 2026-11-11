import { normalizeUrduText } from './urduSegmenter.ts';

/**
 * "My words": names, brands and dialect words the speech engines keep misspelling. They are saved
 * in the app settings and given to Gemini (in the prompt) and Whisper (in its initial prompt).
 */

export const MAX_MY_WORDS = 60;
export const MAX_MY_WORD_LENGTH = 40;
/** Fired on window after the list is saved, so every editor shows the new list. */
export const MY_WORDS_EVENT = 'ucs-my-words-changed';

/** Trims, normalizes, drops empty/too-long entries and duplicates, and caps the list. */
export function sanitizeMyWords(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of input) {
    if (typeof item !== 'string') continue;
    const word = normalizeUrduText(item.replace(/[\r\n\t]+/g, ' '));
    if (!word || word.length > MAX_MY_WORD_LENGTH || seen.has(word)) continue;
    seen.add(word);
    out.push(word);
    if (out.length >= MAX_MY_WORDS) break;
  }
  return out;
}

/** Short stable tag for a list (order does not matter), used in transcript cache keys. */
export function myWordsTag(words: string[]): string {
  if (words.length === 0) return '';
  const text = [...words].sort().join('\n');
  let h = 0x811c9dc5; // FNV-1a
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `w${(h >>> 0).toString(36)}`;
}

// ---- Browser side ----------------------------------------------------------------------------

export async function fetchMyWords(): Promise<string[]> {
  const res = await fetch('/api/app-settings');
  if (!res.ok) throw new Error('Could not load My words.');
  const data = await res.json();
  return sanitizeMyWords(data?.customWords);
}

export async function saveMyWords(words: string[]): Promise<string[]> {
  const res = await fetch('/api/app-settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ customWords: sanitizeMyWords(words) }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || 'Could not save My words.');
  const saved = sanitizeMyWords(data?.customWords);
  window.dispatchEvent(new CustomEvent(MY_WORDS_EVENT, { detail: saved }));
  return saved;
}

/** Adds one word to the saved list. Returns false when the list is full. */
export async function addMyWord(word: string): Promise<boolean> {
  const current = await fetchMyWords();
  const clean = sanitizeMyWords([word])[0];
  if (!clean) return false;
  if (current.includes(clean)) return true;
  if (current.length >= MAX_MY_WORDS) return false;
  await saveMyWords([...current, clean]);
  return true;
}

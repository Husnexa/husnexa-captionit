/**
 * The language and script a video's captions are written in. It decides the AI's instructions,
 * the timing aligner's language and (for Quran Tilawat) the check against the Tanzil text,
 * so the app asks for it on every upload instead of guessing.
 */

export type CaptionLanguage = 'ur' | 'en' | 'pa-Arab' | 'pa-Guru' | 'quran' | 'ar-dua' | 'hi' | 'auto' | 'pa';

export const CAPTION_LANGUAGES: { id: CaptionLanguage; label: string; native: string; hint: string }[] = [
  { id: 'ur', label: 'Urdu', native: 'اردو', hint: 'Urdu speech, written in Urdu script' },
  { id: 'en', label: 'English', native: 'EN', hint: 'English speech, written in English' },
  { id: 'pa-Arab', label: 'Punjabi (Shahmukhi)', native: 'پنجابی', hint: 'Punjabi speech in Urdu-style script' },
  { id: 'pa-Guru', label: 'Punjabi (Gurmukhi)', native: 'ਪੰਜਾਬੀ', hint: 'Punjabi speech in Gurmukhi script' },
  { id: 'quran', label: 'Quran Tilawat', native: 'تلاوتِ قرآن', hint: 'Verified Quran text, Urdu translation, ayah numbers' },
  { id: 'ar-dua', label: 'Arabic Dua / Naat', native: 'عربی دعا', hint: 'Arabic with full اعراب and Urdu translation' },
  { id: 'hi', label: 'Hindi', native: 'हिन्दी', hint: 'Hindi speech, written in Devanagari' },
  { id: 'auto', label: 'Auto', native: '', hint: 'Let the AI decide (less accurate)' },
];

export function isCaptionLanguage(value: unknown): value is CaptionLanguage {
  return typeof value === 'string' && (value === 'pa' || CAPTION_LANGUAGES.some((l) => l.id === value));
}

/** Short name for a language id (projects saved before may use 'pa'). */
export function languageLabel(id: string | undefined): string | null {
  if (!id) return null;
  if (id === 'pa') return 'Punjabi';
  return CAPTION_LANGUAGES.find((l) => l.id === id)?.label ?? null;
}

/** The last choice is remembered on this computer and offered first next time. */
export const LAST_LANGUAGE_KEY = 'ucs.captionLanguage';

/**
 * A guess from the file name, offered as a suggestion only (never used without asking).
 * Roman spellings vary a lot, so each list holds the common ones.
 */
export function suggestLanguageFromName(fileName: string): { id: CaptionLanguage; why: string } | null {
  const name = fileName.toLowerCase().replace(/[_\-.]+/g, ' ');
  const has = (words: string[]) => words.find((w) => new RegExp(`(^|[^a-z])${w}([^a-z]|$)`).test(name));
  const quran = has(['surah', 'surat', 'sura', 'tilawat', 'tilawah', 'tilaawat', 'quran', 'qur an', 'koran', 'ayat', 'ayah', 'aayat', 'qirat', 'qirat', 'qiraat', 'recitation', 'yaseen', 'yasin', 'kahf', 'fatiha', 'baqarah', 'ikhlas']);
  if (quran || /سورۃ|سورة|تلاوت|قرآن/.test(fileName)) return { id: 'quran', why: `the name has "${quran ?? 'تلاوت'}"` };
  const dua = has(['dua', 'duaa', 'allahumma', 'naat', 'naats', 'nasheed', 'durood', 'darood', 'zikr', 'dhikr', 'hamd', 'manqabat', 'qasida', 'salawat']);
  if (dua || /دعا|نعت|درود|اللهم/.test(fileName)) return { id: 'ar-dua', why: `the name has "${dua ?? 'دعا'}"` };
  const punjabi = has(['punjabi', 'panjabi', 'saraiki', 'pothwari', 'pahari']);
  if (punjabi || /پنجابی/.test(fileName)) return { id: 'pa-Arab', why: `the name has "${punjabi ?? 'پنجابی'}"` };
  return null;
}

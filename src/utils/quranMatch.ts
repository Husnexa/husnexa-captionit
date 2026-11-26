/**
 * Finds which part of the Quran a heard line is, so Quran Tilawat captions show the verified
 * Tanzil text (public/quran/quran-uthmani.txt) instead of what the AI wrote from memory.
 *
 * The AI's own Arabic is only used to look the line up: letters are reduced to a skeleton
 * (no vowel marks, no alef/hamza forms, one form per letter), so differences between Uthmani and
 * simple spelling, or a missing mark, do not matter. The line is compared word by word with the
 * Quran; it may start or end inside an ayah or run across two. The result is a slice of the
 * Tanzil words, exactly as written there. A line that matches nothing well (a dua, the
 * isti'adha, a mistake) is reported as not found, never forced onto a verse.
 *
 * Pure functions; the server reads the files and calls these.
 */

export interface QuranWord {
  /** The word exactly as in the Tanzil text. */
  text: string;
  /** Skeleton used for matching. */
  key: string;
  sura: number;
  /** 0 = the Bismillah that this export puts before the first ayah of a surah. */
  aya: number;
  /** Last word of its ayah (or of the Bismillah). */
  ayaEnd: boolean;
}

export interface QuranCorpus {
  words: QuranWord[];
  /** Word positions for each skeleton (only for lookups). */
  index: Map<string, number[]>;
  /** First word of each ayah, by "sura:aya". */
  ayaStart: Map<string, number>;
  /** Urdu translation by "sura:aya" ("1:1" is also used for a separate Bismillah). */
  translation: Map<string, string>;
  /** English translation by "sura:aya" ("1:1" is also used for a separate Bismillah). */
  translationEn: Map<string, string>;
}

export interface QuranMatch {
  /** The Tanzil words of the matched span, with ۝ + the ayah number joined to the last word of every
   *  ayah that ends in it (joined, so the word count stays the same for karaoke and timing). */
  text: string;
  /** The same Tanzil words without the ayah signs (what the timing aligner reads). */
  plain: string;
  /** "2:255", "2:255-256", or "بسم اللہ" for the Bismillah alone. */
  ref: string;
  /** Urdu translation of every ayah the span touches (the whole ayah, also for a part of it). */
  translation: string;
  /** English translation of every ayah the span touches (the whole ayah, also for a part of it). */
  translationEn: string;
  /** Share of the heard words that matched, 0..1. */
  score: number;
  /** Word positions [start, end) in the corpus, for continuing with the next line. */
  start: number;
  end: number;
}

const BISMILLAH_WORDS = 4;

/** Reduces an Arabic (or Urdu-spelled) word to a skeleton for matching. */
export function arabicKey(word: string): string {
  return word
    .normalize('NFC')
    .replace(/[ً-ٰٟۖ-ۭـ࣓-ࣿ]/g, '') // vowel marks, Quranic marks, tatweel
    .replace(/[ؤ]/g, 'و')
    .replace(/[ئىیيۍې]/g, 'ي')
    .replace(/[ةۃہھ]/g, 'ه')
    .replace(/[کك]/g, 'ك')
    .replace(/[ٱأإآاٲٳءٵ]/g, '') // alef and hamza forms (Uthmani and simple spelling differ most here)
    .replace(/[^ء-ي]/g, '');
}

function splitWords(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

function parseTranslationMap(rawText: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of rawText.split(/\r?\n/)) {
    const m = /^(\d+)\|(\d+)\|(.+)$/.exec(line.trim());
    if (m) map.set(`${m[1]}:${m[2]}`, m[3].trim());
  }
  return map;
}

/** Reads the Tanzil "sura|aya|text" files (comment lines start with #). */
export function buildQuranCorpus(quranText: string, translationText = '', translationEnText = ''): QuranCorpus {
  const words: QuranWord[] = [];
  const index = new Map<string, number[]>();
  const ayaStart = new Map<string, number>();
  let bismillah: string[] | null = null;

  const push = (w: Omit<QuranWord, 'key'>) => {
    const key = arabicKey(w.text);
    const pos = words.length;
    words.push({ ...w, key });
    if (key) {
      const list = index.get(key);
      if (list) list.push(pos);
      else index.set(key, [pos]);
    }
  };

  for (const line of quranText.split(/\r?\n/)) {
    const m = /^(\d+)\|(\d+)\|(.+)$/.exec(line.trim());
    if (!m) continue;
    const sura = Number(m[1]);
    const aya = Number(m[2]);
    let ws = splitWords(m[3]);
    if (sura === 1 && aya === 1) bismillah = ws.slice(0, BISMILLAH_WORDS);
    // This export puts the Bismillah in front of ayah 1 of every surah but 1 and 9: keep it separate
    if (aya === 1 && sura !== 1 && sura !== 9 && bismillah && ws.length > BISMILLAH_WORDS && bismillah.every((b, i) => ws[i] === b)) {
      ws.slice(0, BISMILLAH_WORDS).forEach((text, i) => push({ text, sura, aya: 0, ayaEnd: i === BISMILLAH_WORDS - 1 }));
      ws = ws.slice(BISMILLAH_WORDS);
    }
    ayaStart.set(`${sura}:${aya}`, words.length);
    ws.forEach((text, i) => push({ text, sura, aya, ayaEnd: i === ws.length - 1 }));
  }
  const translation = parseTranslationMap(translationText);
  const translationEn = parseTranslationMap(translationEnText);
  return { words, index, ayaStart, translation, translationEn };
}

function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (!a || !b) return 0;
  const prev = new Array(b.length + 1).fill(0).map((_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return 1 - prev[b.length] / Math.max(a.length, b.length);
}

const WORD_MATCH = 0.6;

/**
 * Best local alignment of the heard words against corpus words [from, to): returns the matched
 * corpus span and how many heard words matched.
 */
function alignAt(corpus: QuranCorpus, heard: string[], from: number, to: number) {
  const W = corpus.words;
  const n = heard.length;
  const m = Math.max(0, to - from);
  if (n === 0 || m === 0) return null;
  // score[i][j]: best score aligning heard[..i) ending at window word j (free start in both)
  const score: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  const hits: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  const startAt: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(-1));
  let best = { s: 0, i: 0, j: 0 };
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const sim = similarity(heard[i - 1], W[from + j - 1].key);
      const ok = sim >= WORD_MATCH;
      const diagScore = score[i - 1][j - 1] + (ok ? sim : -0.6);
      const up = score[i - 1][j] - 0.5; // a heard word that is not in the text
      const left = score[i][j - 1] - 0.5; // a text word that was not heard (or not written)
      let s = 0;
      let h = 0;
      let st = -1;
      if (diagScore > s) {
        s = diagScore;
        h = hits[i - 1][j - 1] + (ok ? 1 : 0);
        st = startAt[i - 1][j - 1] >= 0 ? startAt[i - 1][j - 1] : j - 1;
      }
      if (up > s) {
        s = up;
        h = hits[i - 1][j];
        st = startAt[i - 1][j];
      }
      if (left > s) {
        s = left;
        h = hits[i][j - 1];
        st = startAt[i][j - 1];
      }
      score[i][j] = s;
      hits[i][j] = h;
      startAt[i][j] = st;
      if (s > best.s) best = { s, i, j };
    }
  }
  if (best.s <= 0) return null;
  const start = from + Math.max(0, startAt[best.i][best.j]);
  const end = from + best.j;
  return { start, end, hits: hits[best.i][best.j], score: best.s };
}

/**
 * Said around a recitation but not part of the Quran. The isti'adha shares 4 of its 5 words with
 * 16:98, so without this it would be put on that verse.
 */
const NOT_QURAN = ['اعوذ بالله من الشيطان الرجيم', 'صدق الله العظيم'].map((p) => splitWords(p).map(arabicKey));

/** True when the line contains one of the NOT_QURAN phrases (nearly word for word). */
function containsNotQuran(heard: string[]): boolean {
  return NOT_QURAN.some((phrase) => {
    for (let s = 0; s + phrase.length <= heard.length; s++) {
      // Every word must be there (16:98 says "fasta'idh billahi min ash-shaytanir rajim", which is Quran)
      if (phrase.every((k, i) => similarity(k, heard[s + i]) >= 0.7)) return true;
    }
    return false;
  });
}

/** Very common words (الله, من, في …) say little about where a line is; skip them for lookups. */
const MAX_LOOKUP_POSITIONS = 400;

/**
 * Finds the heard line in the Quran.
 * `expect` = where the previous line ended (recitation usually goes on from there);
 * `hint` = the AI's own "sura:aya" for the line, if any. Both are only tie-breakers.
 */
export function matchQuranLine(
  corpus: QuranCorpus,
  heardText: string,
  opts: { expect?: number; hint?: string } = {}
): QuranMatch | null {
  const heard = splitWords(heardText).map(arabicKey).filter(Boolean);
  const n = heard.length;
  if (n === 0 || containsNotQuran(heard)) return null;

  // Candidate starting points: votes from exact word lookups, where the last line ended, the AI's hint
  const votes = new Map<number, number>();
  heard.forEach((k, i) => {
    const list = corpus.index.get(k);
    if (!list || list.length > MAX_LOOKUP_POSITIONS) return;
    for (const p of list) votes.set(p - i, (votes.get(p - i) ?? 0) + 1);
  });
  const starts = [...votes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([p]) => p);
  if (opts.expect !== undefined) starts.unshift(opts.expect);
  const hintPos = opts.hint ? hintStart(corpus, opts.hint) : undefined;
  if (hintPos !== undefined) starts.unshift(hintPos);

  let best: { start: number; end: number; hits: number; score: number; bonus: number; context: boolean } | null = null;
  const seen = new Set<number>();
  for (const s0 of starts) {
    const from = Math.max(0, s0 - 3);
    if (seen.has(from)) continue;
    seen.add(from);
    const to = Math.min(corpus.words.length, s0 + n + 4);
    const a = alignAt(corpus, heard, from, to);
    if (!a) continue;
    // Prefer going on from the last line, then the AI's own reference, when scores are equal
    const W = corpus.words;
    const wholeAyah =
      (a.start === 0 || W[a.start - 1].ayaEnd ? 0.1 : 0) + (W[a.end - 1]?.ayaEnd ? 0.1 : 0); // a line that is a whole ayah is likelier that ayah
    const bonus =
      (opts.expect !== undefined && a.start === opts.expect ? 0.3 : 0) +
      (hintPos !== undefined && Math.abs(a.start - hintPos) < n + 3 ? 0.2 : 0) +
      wholeAyah;
    const context = bonus - wholeAyah > 0;
    if (!best || a.score + bonus > best.score + best.bonus) best = { ...a, bonus, context };
  }
  if (!best) return null;
  const share = best.hits / n;
  // One or two words could be anywhere: accept them only where the recitation was going anyway
  // Short lines must match closely; a long line may have a word or two misheard
  const enough = n <= 2 ? share === 1 && best.context : share >= (n <= 8 ? 0.75 : 0.65);
  if (!enough) return null;
  return describeSpan(corpus, best.start, best.end, share);
}

function hintStart(corpus: QuranCorpus, hint: string): number | undefined {
  const m = /(\d{1,3})\s*[:：٫,.\-]\s*(\d{1,3})/.exec(hint.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))));
  return m ? corpus.ayaStart.get(`${Number(m[1])}:${Number(m[2])}`) : undefined;
}

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const arabicNumber = (n: number) => String(n).replace(/\d/g, (d) => ARABIC_DIGITS[Number(d)]);

/** The Tanzil words of [start, end), the reference and the translation. */
export function describeSpan(corpus: QuranCorpus, start: number, end: number, score = 1): QuranMatch {
  const span = corpus.words.slice(start, end);
  const parts: string[] = [];
  const ayas: { sura: number; aya: number }[] = [];
  for (const w of span) {
    parts.push(w.ayaEnd && w.aya > 0 ? `${w.text}۝${arabicNumber(w.aya)}` : w.text);
    const last = ayas[ayas.length - 1];
    if (!last || last.sura !== w.sura || last.aya !== w.aya) ayas.push({ sura: w.sura, aya: w.aya });
  }
  const verses = ayas.filter((a) => a.aya > 0);
  let ref = 'بسم اللہ';
  if (verses.length > 0) {
    const first = verses[0];
    const last = verses[verses.length - 1];
    ref =
      first.sura !== last.sura
        ? `${first.sura}:${first.aya}-${last.sura}:${last.aya}`
        : first.aya === last.aya
        ? `${first.sura}:${first.aya}`
        : `${first.sura}:${first.aya}-${last.aya}`;
  }
  const joinMap = (map: Map<string, string>) =>
    ayas
      .map((a) => map.get(a.aya === 0 ? '1:1' : `${a.sura}:${a.aya}`))
      .filter((t): t is string => Boolean(t))
      .join(' ');
  const translation = joinMap(corpus.translation);
  const translationEn = joinMap(corpus.translationEn);
  return { text: parts.join(' '), plain: span.map((w) => w.text).join(' '), ref, translation, translationEn, score, start, end };
}

/**
 * Matches the lines of a recitation in order. Lines that are not found keep the AI's text
 * and get `matched: false`; found lines get the Tanzil words as `text`, the same with ayah signs
 * as `display`, the reference and the Urdu & English translations.
 */
export function matchQuranLines<T extends { text: string; translation?: string; translationEn?: string; verseRef?: string; display?: string }>(
  corpus: QuranCorpus,
  lines: T[]
): (T & { matched: boolean; display?: string; translation?: string; translationEn?: string; verseRef?: string })[] {
  const W = corpus.words;
  const keysOf = (text: string) => splitWords(text).map(arabicKey).filter(Boolean);
  const sameAt = (keys: string[], at: number) =>
    at >= 0 && at + keys.length <= W.length && keys.every((k, i) => W[at + i].key === k);
  const bismillahKeys = W.slice(0, BISMILLAH_WORDS).map((w) => w.key); // 1:1 is the Bismillah
  /** A Bismillah said before a surah (the one Tanzil puts in front of 2:1). */
  const surahBismillah = (corpus.ayaStart.get('2:1') ?? BISMILLAH_WORDS) - BISMILLAH_WORDS;
  const isBismillah = (m: QuranMatch) => m.end - m.start === BISMILLAH_WORDS && sameAt(bismillahKeys, m.start);

  // 1) Each line in order, going on from where the last one ended
  const found: (QuranMatch | null)[] = [];
  let expect: number | undefined;
  for (const line of lines) {
    const m = matchQuranLine(corpus, line.text, { expect, hint: line.verseRef });
    found.push(m);
    // After a Bismillah any surah may follow, so there is nothing to expect
    if (m) expect = isBismillah(m) ? undefined : m.end;
  }

  // 2) Short lines nothing could place (الم, طه …): settle them from the line after or before,
  //    again and again, so a run of short lines (يس / والقرآن الحكيم) is settled from either end
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = 0; i < lines.length; i++) {
      if (found[i]) continue;
      const keys = keysOf(lines[i].text);
      if (keys.length === 0 || keys.length > 3) continue;
      const next = found[i + 1];
      const prev = found[i - 1];
      if (next && sameAt(keys, next.start - keys.length)) found[i] = describeSpan(corpus, next.start - keys.length, next.start);
      else if (prev && !isBismillah(prev) && sameAt(keys, prev.end)) found[i] = describeSpan(corpus, prev.end, prev.end + keys.length);
      if (found[i]) changed = true;
    }
  }

  // 3) A Bismillah is Al-Fatiha's first ayah only when Al-Fatiha follows; otherwise it opens a surah
  for (let i = 0; i < lines.length; i++) {
    const m = found[i];
    if (!m || !isBismillah(m)) continue;
    const fatihaNext = found[i + 1]?.ref.startsWith('1:2');
    found[i] = fatihaNext ? describeSpan(corpus, 0, BISMILLAH_WORDS) : describeSpan(corpus, surahBismillah, surahBismillah + BISMILLAH_WORDS);
  }

  return lines.map((line, i) => {
    const m = found[i];
    if (!m) return { ...line, verseRef: undefined, matched: false };
    // text = Tanzil words (timing reads these); display = the same with the ayah signs (captions show this)
    return {
      ...line,
      text: m.plain,
      display: m.text,
      translation: m.translation || line.translation,
      ...(m.translationEn || line.translationEn ? { translationEn: m.translationEn || line.translationEn } : {}),
      verseRef: m.ref,
      matched: true,
    };
  });
}

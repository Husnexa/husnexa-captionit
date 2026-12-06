import { scoringTokens, wordErrorRate } from './src/utils/accuracyScore.ts';

/**
 * Aligns Gemini's phrases (good Urdu text, rough times) with Whisper's word times
 * (garbled text, but real speech timing) so each caption lands where it is actually heard.
 */

export interface GeminiPhrase {
  start: number;
  end: number;
  tokens: string[];
}

export interface WhisperWord {
  s: number;
  e: number;
  text?: string;
}

export interface AlignedWord {
  text: string;
  start: number;
  end: number;
  direct?: boolean;
}

export interface AlignResult {
  /** One entry per input phrase, in order. Phrases Whisper could not place come back unmatched. */
  words: AlignedWord[][];
  matched: boolean[];
}

const SKIP_COST = 0.15; // per Whisper word we decide not to use
const UNMATCHED_COST = 4.0; // as if the phrase were 4 seconds off
const COUNT_WEIGHT = 0.6; // seconds-equivalent per word of count mismatch
const SEARCH_WINDOW = 10; // only look at Whisper words within 10s of Gemini's guess

export function alignPhrasesToWhisper(phrases: GeminiPhrase[], whisper: WhisperWord[]): AlignResult {
  const K = phrases.length;
  const M = whisper.length;
  const unmatchedAll: AlignResult = {
    words: phrases.map(() => []),
    matched: phrases.map(() => false),
  };
  if (K === 0 || M === 0) return unmatchedAll;

  const totalTokens = phrases.reduce((n, p) => n + p.tokens.length, 0);
  const ratio = Math.min(2, Math.max(0.5, M / Math.max(1, totalTokens)));
  const key = (text: string) => scoringTokens(text).join(' ');
  const whisperKeys = whisper.map((w) => key(w.text ?? ''));

  type Back = { kind: 'match'; a: number; j: number } | { kind: 'skip' };
  const INF = Number.POSITIVE_INFINITY;
  // dp[k][j]: best cost after placing phrases 0..k-1 with the next free Whisper word being j
  const dp: Float64Array[] = Array.from({ length: K + 1 }, () => new Float64Array(M + 1).fill(INF));
  const back: (Back | null)[][] = Array.from({ length: K + 1 }, () => new Array(M + 1).fill(null));
  dp[0][0] = 0;

  for (let k = 0; k < K; k++) {
    const p = phrases[k];
    const n = p.tokens.length;
    const keys = p.tokens.map(key);
    const expected = ratio * n;
    const maxLen = Math.max(2, Math.ceil(expected * 2) + 2);

    // best[a] = cheapest way to arrive at Whisper word a (skipping words in between if needed)
    const best = new Float64Array(M + 1).fill(INF);
    const bestJ = new Int32Array(M + 1).fill(-1);
    for (let a = 0; a <= M; a++) {
      if (dp[k][a] < best[a]) {
        best[a] = dp[k][a];
        bestJ[a] = a;
      }
      if (a > 0 && best[a - 1] + SKIP_COST < best[a]) {
        best[a] = best[a - 1] + SKIP_COST;
        bestJ[a] = bestJ[a - 1];
      }
    }

    for (let a = 0; a < M; a++) {
      if (best[a] === INF) continue;
      if (Math.abs(whisper[a].s - p.start) > SEARCH_WINDOW) continue;
      for (let len = 1; len <= maxLen && a + len <= M; len++) {
        const b = a + len;
        const timeCost = Math.abs(whisper[a].s - p.start) + Math.abs(whisper[b - 1].e - p.end);
        const exactSequence = len === n && keys.every((word, i) => word && word === whisperKeys[a + i]);
        const cost = best[a] + timeCost + COUNT_WEIGHT * Math.abs(len - expected) - (exactSequence ? 2 : 0);
        if (cost < dp[k + 1][b]) {
          dp[k + 1][b] = cost;
          back[k + 1][b] = { kind: 'match', a, j: bestJ[a] };
        }
      }
    }
    // The phrase may simply not exist in Whisper's output
    for (let j = 0; j <= M; j++) {
      if (dp[k][j] === INF) continue;
      const cost = dp[k][j] + UNMATCHED_COST;
      if (cost < dp[k + 1][j]) {
        dp[k + 1][j] = cost;
        back[k + 1][j] = { kind: 'skip' };
      }
    }
  }

  // Pick the cheapest end state and walk back
  let endJ = 0;
  for (let j = 0; j <= M; j++) if (dp[K][j] < dp[K][endJ]) endJ = j;
  if (dp[K][endJ] === INF) return unmatchedAll;

  const ranges: ({ a: number; b: number } | null)[] = new Array(K).fill(null);
  let j = endJ;
  for (let k = K; k >= 1; k--) {
    const step = back[k][j];
    if (!step) return unmatchedAll;
    if (step.kind === 'skip') {
      ranges[k - 1] = null;
    } else {
      ranges[k - 1] = { a: step.a, b: j };
      j = step.j;
    }
  }

  const result: AlignResult = unmatchedAll;
  for (let k = 0; k < K; k++) {
    const r = ranges[k];
    if (!r) continue;
    const phrase = phrases[k];
    const tokens = phrase.tokens.map(key);
    const candidate = whisperKeys.slice(r.a, r.b);
    const nearby = whisperKeys.slice(
      Math.max(0, r.a - tokens.length),
      Math.min(M, r.b + tokens.length)
    );
    const mapped = spreadTokens(phrase.tokens, whisper, r.a, r.b);
    for (const match of wordErrorRate(tokens, candidate).pairs) {
      const token = tokens[match.ref];
      if (!match.same || !token || tokens.filter((w) => w === token).length !== 1 ||
          nearby.filter((w) => w === token).length !== 1) continue;
      const word = whisper[r.a + match.hyp];
      mapped[match.ref] = { text: phrase.tokens[match.ref], start: word.s, end: word.e, direct: true };
    }
    result.words[k] = mapped;
    result.matched[k] = true;
  }
  return result;
}

/** Spread a phrase's tokens over the Whisper words [a, b), following Whisper's real word times. */
function spreadTokens(tokens: string[], whisper: WhisperWord[], a: number, b: number): AlignedWord[] {
  const count = b - a;
  const n = tokens.length;
  if (count <= 0 || n <= 0) return [];

  const out: AlignedWord[] = [];
  for (let i = 0; i < n; i++) {
    // Left boundary: start of token i
    let start: number;
    if (i === 0) {
      start = whisper[a].s;
    } else {
      const xStart = (i / n) * count;
      const idxStart = Math.min(count - 1, Math.floor(xStart));
      const fracStart = xStart - idxStart;
      const wStart = whisper[a + idxStart];
      start = wStart.s + fracStart * (wStart.e - wStart.s);
    }

    // Right boundary: end of token i (approached from the left)
    let end: number;
    if (i === n - 1) {
      end = whisper[b - 1].e;
    } else {
      const xEnd = ((i + 1) / n) * count;
      const idxEnd = Math.min(count - 1, Math.floor(xEnd - 1e-9));
      const fracEnd = xEnd - idxEnd;
      const wEnd = whisper[a + idxEnd];
      end = wEnd.s + fracEnd * (wEnd.e - wEnd.s);
    }

    out.push({
      text: tokens[i],
      start,
      end,
    });
  }
  return out;
}

/**
 * Helpers for Gemini's free daily quota. Google counts it per day in Pacific time (it resets at
 * midnight there), so the app's counter uses the same day, not the computer's own date.
 */
export const GEMINI_QUOTA_TIME_ZONE = 'America/Los_Angeles';

export function quotaDateKey(at = new Date()): string {
  try {
    return at.toLocaleDateString('en-CA', { timeZone: GEMINI_QUOTA_TIME_ZONE });
  } catch {
    return at.toLocaleDateString('en-CA');
  }
}

/** When the free daily quota starts again: the next midnight in Pacific time. */
export function geminiQuotaResetsAt(now = new Date()): Date {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: GEMINI_QUOTA_TIME_ZONE,
      hourCycle: 'h23',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    }).formatToParts(now);
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
    const secondsIntoDay = get('hour') * 3600 + get('minute') * 60 + get('second');
    return new Date(now.getTime() - now.getMilliseconds() + (86_400 - secondsIntoDay) * 1000);
  } catch {
    const next = new Date(now);
    next.setHours(24, 0, 0, 0);
    return next;
  }
}

function errorText(err: any): string {
  let text = `${err?.message || ''} ${String(err ?? '')}`;
  try {
    const parsed = JSON.parse(err?.message || '');
    text += ` ${JSON.stringify(parsed)}`;
  } catch {}
  try {
    if (err?.error || err?.errorDetails) text += ` ${JSON.stringify(err.error || err.errorDetails)}`;
  } catch {}
  return text.toLowerCase();
}

/**
 * True when Google says the free *daily* quota is used up. A short per-minute limit returns false:
 * that one clears by itself after a moment.
 */
export function isGeminiDailyLimitError(err: any): boolean {
  const text = errorText(err);
  const isQuota = text.includes('resource_exhausted') || text.includes('quota') || /\b429\b/.test(text);
  if (!isQuota) return false;
  if (text.includes('perminute') || text.includes('per minute') || text.includes('per_minute')) return false;
  return (
    text.includes('perday') ||
    text.includes('per day') ||
    text.includes('per_day') ||
    text.includes('daily') ||
    text.includes('limit: 20')
  );
}

/** Longest wait for one Gemini answer with no audio (translation, Roman-to-Urdu, emoji ideas). */
export const GEMINI_TEXT_TIMEOUT_MS = 45_000;
/** How long a model that took too long is left out before it is tried again. */
export const GEMINI_SLOW_SKIP_MS = 5 * 60_000;

/**
 * Longest wait for one Gemini answer. A healthy model answers a 30 s part in well under a minute;
 * when Google's servers are overloaded a request can hang for minutes instead of failing, so the
 * app gives up on it and moves to the next model.
 */
export function geminiCallTimeoutMs(audioSec?: number): number {
  if (!audioSec || !Number.isFinite(audioSec) || audioSec <= 0) return GEMINI_TEXT_TIMEOUT_MS;
  return Math.round(Math.min(90_000, Math.max(45_000, 30_000 + audioSec * 1_000)));
}

/** Remembers models that just took too long, so the next parts of a clip go straight to another one. */
export class SlowModels {
  private until = new Map<string, number>();

  constructor(private skipMs = GEMINI_SLOW_SKIP_MS) {}

  markSlow(model: string, now = Date.now()): void {
    this.until.set(model, now + this.skipMs);
  }

  /** A model that answered again is no longer slow. */
  markOk(model: string): void {
    this.until.delete(model);
  }

  isSlow(model: string, now = Date.now()): boolean {
    const until = this.until.get(model);
    if (until === undefined) return false;
    if (now >= until) {
      this.until.delete(model);
      return false;
    }
    return true;
  }
}

/** Thrown when Gemini did not answer within the time limit. */
export class GeminiTimeoutError extends Error {
  constructor(public model: string, public timeoutMs: number) {
    super(`${model} did not answer within ${Math.round(timeoutMs / 1000)} s (Google's servers are busy).`);
    this.name = 'GeminiTimeoutError';
  }
}

/**
 * Runs one request with a time limit. `run` gets a signal that is aborted when the time is up, so
 * the request itself is cancelled too.
 */
export async function withGeminiTimeout<T>(
  model: string,
  timeoutMs: number,
  run: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      // Reject first: aborting makes the request fail at once with its own error, which would win.
      reject(new GeminiTimeoutError(model, timeoutMs));
      controller.abort();
    }, timeoutMs);
  });
  try {
    return await Promise.race([run(controller.signal), timedOut]);
  } finally {
    clearTimeout(timer);
  }
}

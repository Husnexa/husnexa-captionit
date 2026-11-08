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

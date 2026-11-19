import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  GEMINI_TEXT_TIMEOUT_MS,
  GeminiTimeoutError,
  geminiCallTimeoutMs,
  geminiQuotaResetsAt,
  isGeminiDailyLimitError,
  quotaDateKey,
  SlowModels,
  withGeminiTimeout,
} from '../utils/geminiQuota.ts';

describe('Gemini daily quota', () => {
  it('resets at the next midnight in California', () => {
    // 2026-11-09 10:30 UTC = 02:30 PST (UTC-8), so the reset is 21.5 hours later, at 08:00 UTC.
    const reset = geminiQuotaResetsAt(new Date('2026-11-09T10:30:00.000Z'));
    assert.equal(reset.toISOString(), '2026-11-10T08:00:00.000Z');
  });

  it('follows summer time too', () => {
    // 2026-07-01 06:59 UTC = 23:59 PDT (UTC-7): one minute to go.
    const reset = geminiQuotaResetsAt(new Date('2026-07-01T06:59:00.000Z'));
    assert.equal(reset.toISOString(), '2026-07-01T07:00:00.000Z');
  });

  it('counts by the California date, not the UTC date', () => {
    assert.equal(quotaDateKey(new Date('2026-11-10T05:00:00.000Z')), '2026-11-09');
  });

  it('recognises the daily limit error', () => {
    const err = new Error(
      JSON.stringify({
        error: {
          code: 429,
          status: 'RESOURCE_EXHAUSTED',
          message: 'You exceeded your current quota.',
          details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }],
        },
      })
    );
    assert.equal(isGeminiDailyLimitError(err), true);
  });

  it('does not treat the per-minute limit or other errors as the daily limit', () => {
    const perMinute = new Error('429 RESOURCE_EXHAUSTED quota GenerateRequestsPerMinutePerProjectPerModel-FreeTier');
    assert.equal(isGeminiDailyLimitError(perMinute), false);
    assert.equal(isGeminiDailyLimitError(new Error('503 The model is overloaded')), false);
    assert.equal(isGeminiDailyLimitError(new Error('API key not valid')), false);
  });
});

describe('Gemini time limit', () => {
  it('gives longer audio more time, within 45-90 s', () => {
    assert.equal(geminiCallTimeoutMs(), GEMINI_TEXT_TIMEOUT_MS);
    assert.equal(geminiCallTimeoutMs(5), 45_000);
    assert.equal(geminiCallTimeoutMs(24.5), 54_500);
    assert.equal(geminiCallTimeoutMs(31.5), 61_500);
    assert.equal(geminiCallTimeoutMs(600), 90_000);
  });

  it('gives up on a request that hangs and cancels it', async () => {
    let aborted = false;
    await assert.rejects(
      withGeminiTimeout('m', 20, (signal) => new Promise((_, reject) => {
        signal.addEventListener('abort', () => { aborted = true; reject(new Error('aborted')); });
      })),
      (err) => err instanceof GeminiTimeoutError && err.model === 'm'
    );
    assert.equal(aborted, true);
  });

  it('passes a quick answer through, and its own errors', async () => {
    assert.equal(await withGeminiTimeout('m', 1000, async () => 'ok'), 'ok');
    await assert.rejects(withGeminiTimeout('m', 1000, async () => { throw new Error('503'); }), /503/);
  });

  it('skips a slow model for a while, then tries it again', () => {
    const slow = new SlowModels(1000);
    slow.markSlow('a', 0);
    assert.equal(slow.isSlow('a', 500), true);
    assert.equal(slow.isSlow('b', 500), false);
    assert.equal(slow.isSlow('a', 1000), false);
    slow.markSlow('a', 2000);
    slow.markOk('a');
    assert.equal(slow.isSlow('a', 2100), false);
  });
});

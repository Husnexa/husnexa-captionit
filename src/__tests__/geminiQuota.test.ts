import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { geminiQuotaResetsAt, isGeminiDailyLimitError, quotaDateKey } from '../utils/geminiQuota.ts';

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

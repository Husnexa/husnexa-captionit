import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { holdClockForSeek, RESEEK_GAP_MS, SEEK_HOLD_MS, shouldSeekWhilePlaying } from '../utils/playbackSync.ts';

describe('keeping players in step while playing', () => {
  it('always moves the player when the person jumps', () => {
    assert.ok(shouldSeekWhilePlaying({ drift: 12, seeking: true, msSinceLastSeek: 10, force: true }));
    assert.ok(!shouldSeekWhilePlaying({ drift: 0.01, seeking: false, msSinceLastSeek: 10, force: true }), 'already there');
  });

  it('does not move a player again while its last move is still landing (the seek loop)', () => {
    // Clicked the timeline, the seek took 400 ms, the playhead is now 0.4 s ahead
    assert.ok(!shouldSeekWhilePlaying({ drift: 0.4, seeking: false, msSinceLastSeek: 400, force: false }));
    assert.ok(!shouldSeekWhilePlaying({ drift: 0.4, seeking: true, msSinceLastSeek: 5000, force: false }));
  });

  it('still corrects real drift once the last move has landed', () => {
    assert.ok(shouldSeekWhilePlaying({ drift: 0.4, seeking: false, msSinceLastSeek: RESEEK_GAP_MS, force: false }));
    assert.ok(!shouldSeekWhilePlaying({ drift: 0.1, seeking: false, msSinceLastSeek: 99999, force: false }), 'small drift is fine');
  });

  it('holds the clock until a moved player shows pictures again, but not forever', () => {
    assert.ok(holdClockForSeek({ msSinceSeek: 100, seeking: true, readyState: 1 }));
    assert.ok(holdClockForSeek({ msSinceSeek: 600, seeking: false, readyState: 2 }), 'landed but still buffering');
    assert.ok(!holdClockForSeek({ msSinceSeek: 600, seeking: false, readyState: 4 }), 'playing again');
    assert.ok(!holdClockForSeek({ msSinceSeek: SEEK_HOLD_MS, seeking: true, readyState: 1 }), 'gives up after the limit');
  });
});

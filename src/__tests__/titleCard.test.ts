import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { TITLE_INTRO_S, titleEnd, titlePoseAt } from '../utils/titleCard.ts';

describe('opening title', () => {
  it('lasts the seconds chosen, half the video or the whole video', () => {
    assert.equal(titleEnd({ titleSeconds: 4 }, 60), 4, 'old projects have no titleLength: seconds');
    assert.equal(titleEnd({ titleLength: 'seconds', titleSeconds: 20 }, 60), 20);
    assert.equal(titleEnd({ titleLength: 'half', titleSeconds: 2 }, 60), 30);
    assert.equal(titleEnd({ titleLength: 'whole', titleSeconds: 2 }, 60), 60);
  });

  it('never runs past the end of the video and keeps the seconds in range', () => {
    assert.equal(titleEnd({ titleLength: 'seconds', titleSeconds: 20 }, 8), 8);
    assert.equal(titleEnd({ titleLength: 'seconds', titleSeconds: 0.1 }, 60), 1);
    assert.equal(titleEnd({ titleLength: 'seconds', titleSeconds: 500 }, 600), 60);
    assert.equal(titleEnd({ titleLength: 'seconds', titleSeconds: Number.NaN }, 60), 2.5);
  });

  it('shows a short title as the card the whole time', () => {
    for (const t of [0.5, 1.5, 2.4]) assert.equal(titlePoseAt(t, 2.5)?.settle, 0);
    assert.equal(titlePoseAt(2.6, 2.5), null, 'gone after its end');
    assert.equal(titlePoseAt(-0.1, 2.5), null);
  });

  it('moves a long title to the top after the intro and keeps it there', () => {
    assert.equal(titlePoseAt(1, 60)?.settle, 0, 'card during the intro');
    const moving = titlePoseAt(TITLE_INTRO_S + 0.3, 60)!.settle;
    assert.ok(moving > 0 && moving < 1, 'moving to the top');
    assert.equal(titlePoseAt(30, 60)?.settle, 1, 'header for the rest');
    assert.equal(titlePoseAt(30, 60)?.alpha, 1);
  });

  it('fades in at the start and out at its end', () => {
    assert.ok(titlePoseAt(0.1, 60)!.alpha < 0.5);
    assert.ok(titlePoseAt(59.9, 60)!.alpha < 0.5);
    assert.equal(titlePoseAt(60, 60)?.alpha, 0);
  });

  it('supports a custom titleStart offset on the timeline', () => {
    assert.equal(titleEnd({ titleStart: 5, titleLength: 'seconds', titleSeconds: 4 }, 60), 9);
    assert.equal(titlePoseAt(4.9, 9, 5), null);
    assert.ok((titlePoseAt(5.2, 9, 5)?.alpha ?? 0) > 0);
    assert.equal(titlePoseAt(7, 9, 5)?.settle, 0, '4s span stays a card');
    assert.equal(titlePoseAt(9.1, 9, 5), null);
  });
});

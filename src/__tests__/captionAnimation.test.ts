import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  animationProgress,
  captionPoseAt,
  clampSpeed,
  easeOutBack,
  easeOutBounce,
  easeOutCubic,
  entryPose,
  wordPopScale,
  CAPTION_ANIMATIONS,
  REST_POSE,
} from '../utils/captionAnimation.ts';

const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

describe('easing', () => {
  it('starts at 0 and ends at 1', () => {
    for (const f of [easeOutCubic, easeOutBack, easeOutBounce]) {
      near(f(0), 0);
      near(f(1), 1);
      near(f(-3), 0);
      near(f(5), 1);
    }
  });
  it('back overshoots, cubic does not', () => {
    assert.ok(easeOutBack(0.6) > 1);
    assert.ok(easeOutCubic(0.6) < 1);
  });
});

describe('progress from time', () => {
  it('is 0 before the start and 1 after the duration', () => {
    near(animationProgress(0.5, 1, 0.3), 0);
    near(animationProgress(1.15, 1, 0.3), 0.5);
    near(animationProgress(2, 1, 0.3), 1);
  });
  it('speed shortens or lengthens the animation and is clamped', () => {
    near(animationProgress(1.15, 1, 0.3, 2), 1);
    near(animationProgress(1.15, 1, 0.3, 0.5), 0.25);
    assert.equal(clampSpeed(99), 2);
    assert.equal(clampSpeed(0), 0.5);
    assert.equal(clampSpeed(undefined), 1);
  });
});

describe('caption pose', () => {
  it('rests exactly at the end of every animation', () => {
    for (const a of CAPTION_ANIMATIONS) {
      const pose = captionPoseAt(a, 10, 1);
      near(pose.alpha, 1);
      near(pose.scale, 1);
      near(pose.dx, 0);
      near(pose.dy, 0);
    }
  });
  it('none and old projects never move', () => {
    assert.deepEqual(captionPoseAt('none', 1.01, 1), REST_POSE);
    assert.deepEqual(captionPoseAt(undefined, 1.01, 1), REST_POSE);
    assert.deepEqual(captionPoseAt('word-pop', 1.01, 1), REST_POSE);
  });
  it('starts hidden or displaced', () => {
    assert.equal(entryPose('fade', 0).alpha, 0);
    assert.ok(entryPose('pop', 0).scale < 1);
    assert.ok(entryPose('bounce', 0).dy < 0);
    assert.ok(entryPose('slide-up', 0).dy > 0);
    assert.ok(entryPose('slide-in', 0).dx > 0);
  });
  it('is a pure function of time (preview and export agree)', () => {
    assert.deepEqual(captionPoseAt('pop', 1.1, 1, 1.5), captionPoseAt('pop', 1.1, 1, 1.5));
  });
});

describe('word pop', () => {
  it('is 1 before, peaks during and is 1 after', () => {
    near(wordPopScale(0.9, 1), 1);
    assert.ok(wordPopScale(1.08, 1) > 1.1);
    near(wordPopScale(1.5, 1), 1);
  });
});

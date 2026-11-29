import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  animationProgress,
  captionExitOpacity,
  captionPoseAt,
  clampSpeed,
  easeOutBack,
  easeOutBounce,
  easeOutCubic,
  entryPose,
  wordPopScale,
  letterClusters,
  typedPart,
  typewriterCounts,
  TYPE_CHAR_SECONDS,
  CAPTION_ANIMATIONS,
  REST_POSE,
} from '../utils/captionAnimation.ts';

const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

describe('captionExitOpacity', () => {
  it('waits for the last timed word even if the word overlaps the usual fade window', () => {
    const line = { start: 1, end: 2, fadeOut: true, words: [{ text: 'word', start: 1.65, end: 1.9 }] };
    near(captionExitOpacity(line, 1.8), 1);
    near(captionExitOpacity(line, 1.9), 1);
    near(captionExitOpacity(line, 1.95), 0.5);
    near(captionExitOpacity(line, 2), 0);
  });

  it('keeps the line opaque when no post-speech time remains, and retains fades for untimed text', () => {
    const line = { start: 1, end: 2, fadeOut: true };
    near(captionExitOpacity({ ...line, words: [{ text: 'word', start: 1.65, end: 2 }] }, 1.99), 1);
    near(captionExitOpacity(line, 1.85), 0.5);
  });
});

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

describe('typewriter', () => {
  it('keeps vowel marks with their letter', () => {
    // mim + shad + zabar, then alif
    assert.deepEqual(letterClusters('مَّا'), ['مَّ', 'ا']);
    assert.deepEqual(letterClusters(''), []);
  });

  it('a half-typed word keeps its joined shape, a whole word is unchanged', () => {
    const word = 'دیکھ'; // dekh
    assert.equal(typedPart(word, 0), '');
    assert.equal(typedPart(word, 2), 'دی‍');
    assert.equal(typedPart(word, 4), word);
    assert.equal(typedPart(word, 9), word);
  });

  it('types each word while it is spoken when the timings match the words', () => {
    const tokens = ['آنکھ', 'دیکھ'];
    const caption = { start: 1, end: 3, words: [{ start: 1, end: 1.8 }, { start: 2, end: 3 }] };
    assert.deepEqual(typewriterCounts(0.9, caption, tokens), [0, 0]);
    const mid = typewriterCounts(1 + 2 * TYPE_CHAR_SECONDS, caption, tokens);
    assert.equal(mid[0], 2);
    assert.equal(mid[1], 0, 'the next word waits until it is spoken');
    assert.deepEqual(typewriterCounts(1.9, caption, tokens), [4, 0]);
    assert.deepEqual(typewriterCounts(3, caption, tokens), [4, 4]);
  });

  it('spreads letters evenly without word timings and finishes inside the caption', () => {
    const tokens = ['اب', 'تثج'];
    const caption = { start: 0, end: 0.2 };
    assert.deepEqual(typewriterCounts(0, caption, tokens), [0, 0]);
    assert.deepEqual(typewriterCounts(0.16, caption, tokens), [2, 3], 'done by 80% of a short caption');
    const slow = { start: 0, end: 10 };
    assert.deepEqual(typewriterCounts(3 * TYPE_CHAR_SECONDS, slow, tokens), [2, 1]);
    assert.deepEqual(typewriterCounts(3 * TYPE_CHAR_SECONDS / 2, slow, tokens, 2), [2, 1], 'speed 2 types twice as fast');
  });

  it('is pure: the same time gives the same letters, and it never moves the caption', () => {
    const tokens = ['ابپ'];
    const caption = { start: 0, end: 2 };
    assert.deepEqual(typewriterCounts(0.1, caption, tokens), typewriterCounts(0.1, caption, tokens));
    assert.deepEqual(captionPoseAt('typewriter', 0.01, 0), REST_POSE);
    assert.ok(CAPTION_ANIMATIONS.includes('typewriter'));
  });
});

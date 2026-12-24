import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normaliseImportedProject } from '../components/ProjectFileModal';
import { DEFAULT_OVERLAY, DEFAULT_RETRO_GRADING, type CaptionsProject } from '../types/studio';
import { mergeImportedProject } from '../utils/projectImport';
import { clampNonOverlappingCaptions } from '../utils/urduSegmenter';

const word = { text: 'سلام', start: 1, end: 2, confidence: 0.95, timingSource: 'mms' as const, timingReviewed: true, phraseIndex: 0 };
const full: CaptionsProject = {
  video: {
    file: 'old.mp4', videoUrl: '/media/old.mp4', width: 1080, height: 1920, nativeWidth: 1080, nativeHeight: 1920, fps: 30,
    duration: 20, aspect: '9:16', fitMode: 'cover', blurPadding: true, mirror: true, zoom: 1.2, panX: 3, panY: -4, blurAll: 0, blurRegions: [],
  },
  style: {
    preset: 'retro-nastaliq', retro: true, emojiBlink: true, emojis: '🌙', credit: '@me', creditMotion: 'orbit',
    credit2Motion: 'sweep', logoUrl: 'data:image/png;base64,AA==', logoX: 0.2, logoY: 0.3, logoScale: 1.5, logoOpacity: 0.7,
    emojiPosition: 0.3, emojiPositionX: 0.4, emojiScale: 1.8, trackScales: { ur: 1.2, en: 0.8 }, sourceTrack: 'en',
    playLabel: true, roundedFrame: true, position: 0.6, positionX: 0.5, positionLocked: true, fontScale: 1.1,
    fontFamily: 'Gulzar', overlay: { ...DEFAULT_OVERLAY, titleCard: true, titleText: 'عنوان' }, grading: { ...DEFAULT_RETRO_GRADING },
  },
  captions: [{ id: 'a', start: 1, end: 2, text: 'سلام', fadeOut: false, words: [word] }],
  customCaptions: [{ id: 't', start: 3, end: 5, text: 'اضافی', fadeOut: true, posX: 0.5, posY: 0.2 }],
  emojiSegments: [{ id: 'e', start: 2, end: 3, emojis: '🌙', x: 0.2, y: 0.8 }],
  words: [word],
  cleanVoice: true,
  layers: {
    title: { hidden: true, locked: false }, captions: { hidden: false, locked: true }, customCaptions: { hidden: false, locked: true },
    emojis: { hidden: true, locked: false }, audio: { muted: true, volume: 0.4 }, video: { locked: true },
    voice: { muted: false, volume: 0.8, locked: true }, music: { muted: false, volume: 0.3, locked: false, duck: false, duckLevel: 0.1 },
  },
  media: [
    { id: 'main', kind: 'video', file: 'old.mp4', url: '/media/old.mp4', name: 'old', duration: 20, hasAudio: true, source: 'upload' },
    { id: 'm2', kind: 'audio', file: 'song.mp3', url: '/media/song.mp3', name: 'song', duration: 60, hasAudio: true, source: 'upload' },
  ],
  clips: [{ id: 'c1', mediaId: 'main', start: 0, inPoint: 0, outPoint: 20, volume: 1 }],
  audioClips: [{ id: 's1', mediaId: 'm2', start: 0, inPoint: 0, outPoint: 20, volume: 0.5, role: 'music', fadeIn: 1, fadeOut: 2 }],
};
const current: CaptionsProject = {
  ...full,
  video: { ...full.video, file: 'new.mp4', videoUrl: '/media/new.mp4', duration: 18 },
  captions: [], media: undefined, clips: undefined, audioClips: undefined,
};

describe('project file', () => {
  it('comes back exactly as it was saved', () => {
    assert.deepEqual(normaliseImportedProject(JSON.parse(JSON.stringify(full))), full);
  });
  it('keeps the open video, and added media only when its files are here', () => {
    const without = mergeImportedProject(current, full, new Set());
    assert.equal(without.droppedMedia, true);
    assert.equal(without.project.video.file, 'new.mp4');
    assert.equal(without.project.video.duration, 18);
    assert.equal(without.project.clips, undefined);
    assert.equal(without.project.captions.length, 1);
    const withFiles = mergeImportedProject(current, full, new Set(['song.mp3']));
    assert.equal(withFiles.droppedMedia, false);
    assert.equal(withFiles.project.media?.[0].url, '/media/new.mp4');
    assert.equal(withFiles.project.audioClips?.length, 1);
  });
});

describe('clampNonOverlappingCaptions', () => {
  it('never changes the captions it was given (they are also in the undo history)', () => {
    const before = [
      { id: 'a', start: 0, end: 5, text: 'a  b', fadeOut: false },
      { id: 'b', start: 4, end: 6, text: 'c', fadeOut: false },
    ];
    const copy = structuredClone(before);
    clampNonOverlappingCaptions(before, 10);
    assert.deepEqual(before, copy);
  });
});

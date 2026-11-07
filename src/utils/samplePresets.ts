import {
  DEFAULT_OVERLAY,
  DEFAULT_RETRO_GRADING,
  JobRecord,
  Word,
} from '../types/studio';
import {
  segmentWordsToCaptions,
  verifyHyperframesComposition,
} from './urduSegmenter';

export const REFERENCE_PUNJABI_WORDS: Word[] = [
  { text: 'تسی', start: 0.65, end: 1.0, confidence: 0.76 },
  { text: 'شعر', start: 1.02, end: 1.38, confidence: 0.98 },
  { text: 'سنایا', start: 1.4, end: 1.72, confidence: 0.95 },
  { text: 'نا۔', start: 1.73, end: 1.95, confidence: 0.94 },

  { text: 'ایڈی', start: 2.45, end: 2.8, confidence: 0.72 },
  { text: 'وی', start: 2.82, end: 3.05, confidence: 0.84 },
  { text: 'او', start: 3.08, end: 3.3, confidence: 0.81 },
  { text: 'سونی', start: 3.32, end: 3.75, confidence: 0.88 },
  { text: 'نہیں', start: 3.78, end: 4.15, confidence: 0.96 },

  { text: 'میں', start: 4.55, end: 4.82, confidence: 0.97 },
  { text: 'فیر', start: 4.85, end: 5.18, confidence: 0.79 },
  { text: 'اودے', start: 5.2, end: 5.6, confidence: 0.74 },
  { text: 'تے', start: 5.62, end: 5.88, confidence: 0.86 },
  { text: 'رہ', start: 5.9, end: 6.18, confidence: 0.93 },
  { text: 'گیا۔', start: 6.2, end: 6.65, confidence: 0.95 },

  { text: 'دل', start: 7.2, end: 7.52, confidence: 0.98 },
  { text: 'ٹٹیا', start: 7.55, end: 8.02, confidence: 0.77 },
  { text: 'تے', start: 8.05, end: 8.3, confidence: 0.89 },
  { text: 'آواز', start: 8.35, end: 8.85, confidence: 0.97 },
  { text: 'وی', start: 8.88, end: 9.12, confidence: 0.84 },
  { text: 'نہ', start: 9.15, end: 9.4, confidence: 0.96 },
  { text: 'آئی۔', start: 9.42, end: 9.95, confidence: 0.95 },

  { text: 'راتاں', start: 10.5, end: 11.0, confidence: 0.82 },
  { text: 'نوں', start: 11.05, end: 11.38, confidence: 0.78 },
  { text: 'جاگ', start: 11.4, end: 11.82, confidence: 0.94 },
  { text: 'کے', start: 11.85, end: 12.1, confidence: 0.96 },
  { text: 'لکھیا', start: 12.15, end: 12.68, confidence: 0.91 },
  { text: 'سی', start: 12.7, end: 13.0, confidence: 0.85 },
  { text: 'خط۔', start: 13.05, end: 13.55, confidence: 0.95 },

  // Note: 13.8s to 34.9s is the verified reference emoji blink interval (😭💔🥀)
  { text: 'ہن', start: 35.1, end: 35.45, confidence: 0.81 },
  { text: 'کتھے', start: 35.48, end: 35.95, confidence: 0.79 },
  { text: 'گئے', start: 35.98, end: 36.35, confidence: 0.92 },
  { text: 'اوہ', start: 36.38, end: 36.75, confidence: 0.88 },
  { text: 'وعدے', start: 36.78, end: 37.35, confidence: 0.96 },
  { text: 'سارے؟', start: 37.38, end: 37.95, confidence: 0.94 },

  { text: 'سب', start: 38.45, end: 38.8, confidence: 0.97 },
  { text: 'خواب', start: 38.82, end: 39.35, confidence: 0.98 },
  { text: 'سی', start: 39.38, end: 39.7, confidence: 0.86 },
  { text: 'تے', start: 39.72, end: 40.0, confidence: 0.89 },
  { text: 'مک', start: 40.02, end: 40.42, confidence: 0.75 },
  { text: 'گیا۔', start: 40.45, end: 41.1, confidence: 0.95 },
];

export const CLEAN_GHAZAL_WORDS: Word[] = [
  { text: 'ہم', start: 0.8, end: 1.15, confidence: 0.99 },
  { text: 'کو', start: 1.18, end: 1.45, confidence: 0.99 },
  { text: 'معلوم', start: 1.48, end: 2.05, confidence: 0.98 },
  { text: 'ہے', start: 2.08, end: 2.38, confidence: 0.99 },
  { text: 'جنت', start: 2.42, end: 2.9, confidence: 0.97 },
  { text: 'کی', start: 2.92, end: 3.2, confidence: 0.99 },
  { text: 'حقیقت', start: 3.22, end: 3.85, confidence: 0.98 },
  { text: 'لیکن،', start: 3.88, end: 4.45, confidence: 0.97 },

  { text: 'دل', start: 5.1, end: 5.45, confidence: 0.99 },
  { text: 'کے', start: 5.48, end: 5.75, confidence: 0.99 },
  { text: 'خوش', start: 5.78, end: 6.22, confidence: 0.98 },
  { text: 'رکھنے', start: 6.25, end: 6.78, confidence: 0.97 },
  { text: 'کو', start: 6.8, end: 7.1, confidence: 0.99 },

  { text: 'غالب', start: 7.55, end: 8.15, confidence: 0.96 },
  { text: 'یہ', start: 8.18, end: 8.48, confidence: 0.99 },
  { text: 'خیال', start: 8.5, end: 9.05, confidence: 0.98 },
  { text: 'اچھا', start: 9.08, end: 9.55, confidence: 0.99 },
  { text: 'ہے۔', start: 9.58, end: 10.1, confidence: 0.99 },
];

export const NOISY_STREET_WORDS: Word[] = [
  { text: 'رات', start: 0.7, end: 1.1, confidence: 0.94 },
  { text: 'دے', start: 1.12, end: 1.4, confidence: 0.81 },
  { text: 'دو', start: 1.42, end: 1.72, confidence: 0.95 },
  { text: 'وجے', start: 1.75, end: 2.2, confidence: 0.76 },
  { text: 'لہور', start: 2.25, end: 2.78, confidence: 0.74 },
  { text: 'دی', start: 2.8, end: 3.1, confidence: 0.83 },
  { text: 'سڑکاں', start: 3.12, end: 3.7, confidence: 0.78 },

  { text: 'تے', start: 4.15, end: 4.45, confidence: 0.85 },
  { text: 'چائے', start: 4.48, end: 4.95, confidence: 0.95 },
  { text: 'دا', start: 4.98, end: 5.25, confidence: 0.84 },
  { text: 'اپنا', start: 5.28, end: 5.7, confidence: 0.94 },
  { text: 'ای', start: 5.72, end: 6.0, confidence: 0.77 },
  { text: 'مزہ', start: 6.02, end: 6.45, confidence: 0.93 },
  { text: 'اے', start: 6.48, end: 6.78, confidence: 0.82 },
  { text: 'یار۔', start: 6.8, end: 7.35, confidence: 0.92 },
];

export function createInitialSampleJobs(): JobRecord[] {
  const refCaptions = segmentWordsToCaptions(REFERENCE_PUNJABI_WORDS, 42.0);
  const refProject = {
    video: {
      file: 'reference_punjabi_shairi.mp4',
      width: 1080,
      height: 1920,
      nativeWidth: 1080,
      nativeHeight: 1920,
      fps: 30,
      duration: 42.0,
      aspect: '9:16' as const,
      fitMode: 'contain' as const,
      blurPadding: true,
      zoom: 1,
      panX: 0,
      panY: 0,
    },
    style: {
      preset: 'retro-nastaliq',
      retro: true,
      emojiBlink: true,
      emojis: '😭💔🥀',
      credit: '✨TIKTOK •@URDUSTUDIO✨',
      playLabel: true,
      roundedFrame: true,
      position: 0.58,
      fontFamily: 'Noto Nastaliq Urdu',
      overlay: { ...DEFAULT_OVERLAY },
      grading: { ...DEFAULT_RETRO_GRADING },
    },
    captions: refCaptions,
    emojiSegments: [
      {
        id: 'em-ref-1',
        start: 13.8,
        end: 34.9,
        emojis: '😭💔🥀',
        reason: 'Verified 21.1s instrumental interlude (5 Hz blink cadence)',
      },
    ],
    words: REFERENCE_PUNJABI_WORDS,
  };

  const ghazalCaptions = segmentWordsToCaptions(CLEAN_GHAZAL_WORDS, 16.0);
  const ghazalProject = {
    video: {
      file: 'ghalib_studio_recital.mp4',
      width: 1080,
      height: 1920,
      nativeWidth: 1080,
      nativeHeight: 1920,
      fps: 30,
      duration: 16.0,
      aspect: '9:16' as const,
      fitMode: 'contain' as const,
      blurPadding: true,
      zoom: 1,
      panX: 0,
      panY: 0,
    },
    style: {
      preset: 'clean-minimal-urdu',
      retro: false,
      emojiBlink: true,
      emojis: '🥺🌙✨',
      credit: '✨TIKTOK •@URDUSTUDIO✨',
      playLabel: false,
      roundedFrame: true,
      position: 0.6,
      fontFamily: 'Noto Nastaliq Urdu',
      overlay: { ...DEFAULT_OVERLAY },
      grading: { ...DEFAULT_RETRO_GRADING, scanlines: 0, tapeDamage: 0, chromaBleed: 0 },
    },
    captions: ghazalCaptions,
    emojiSegments: [
      {
        id: 'em-ghazal-1',
        start: 10.3,
        end: 15.6,
        emojis: '🥺🌙✨',
        reason: 'Outro reflection after Ghalib couplet',
      },
    ],
    words: CLEAN_GHAZAL_WORDS,
  };

  const streetCaptions = segmentWordsToCaptions(NOISY_STREET_WORDS, 14.0);
  const streetProject = {
    video: {
      file: 'lahore_chai_night.mp4',
      width: 1080,
      height: 1350,
      nativeWidth: 1080,
      nativeHeight: 1350,
      fps: 30,
      duration: 14.0,
      aspect: '4:5' as const,
      fitMode: 'contain' as const,
      blurPadding: true,
      zoom: 1,
      panX: 0,
      panY: 0,
    },
    style: {
      preset: 'heavy-crt-archive',
      retro: true,
      emojiBlink: true,
      emojis: '☕🌙🔥',
      credit: '✨REELS •@URDUSTUDIO✨',
      playLabel: true,
      roundedFrame: true,
      position: 0.58,
      fontFamily: 'Noto Nastaliq Urdu',
      overlay: { ...DEFAULT_OVERLAY },
      grading: { ...DEFAULT_RETRO_GRADING, scanlines: 0.55, chromaBleed: 0.65 },
    },
    captions: streetCaptions,
    emojiSegments: [
      {
        id: 'em-street-1',
        start: 7.6,
        end: 13.5,
        emojis: '☕🌙🔥',
        reason: 'Late-night Lahore street atmosphere',
      },
    ],
    words: NOISY_STREET_WORDS,
  };

  return [
    {
      id: 'job-ref-42s',
      title: '01. Punjabi-Urdu Reference Shairi (42s)',
      createdAt: new Date(Date.now() - 3600_000).toISOString(),
      updatedAt: new Date().toISOString(),
      status: 'completed',
      progress: 100,
      statusMessage: 'Verified 30fps reference timings & 5Hz emoji cadence ready',
      asrProvider: 'gemini-free',
      windowsShortPath: 'C:\\ucs\\jobs\\job-ref-42s',
      sampleType: 'reference-punjabi',
      project: refProject,
      checkResult: verifyHyperframesComposition(refProject),
      outputs: {
        srt: '/api/jobs/job-ref-42s/download/captions.srt',
      },
    },
    {
      id: 'job-ghazal-16s',
      title: '02. Clean Studio Urdu Ghazal (16s)',
      createdAt: new Date(Date.now() - 2400_000).toISOString(),
      updatedAt: new Date().toISOString(),
      status: 'completed',
      progress: 100,
      statusMessage: 'Segmented with zero overlaps',
      asrProvider: 'gemini-free',
      windowsShortPath: 'C:\\ucs\\jobs\\job-ghazal-16s',
      sampleType: 'clean-ghazal',
      project: ghazalProject,
      checkResult: verifyHyperframesComposition(ghazalProject),
      outputs: {
        srt: '/api/jobs/job-ghazal-16s/download/captions.srt',
      },
    },
    {
      id: 'job-lahore-14s',
      title: '03. Noisy Lahore Street Chai (14s)',
      createdAt: new Date(Date.now() - 1200_000).toISOString(),
      updatedAt: new Date().toISOString(),
      status: 'completed',
      progress: 100,
      statusMessage: 'Punjabi street idioms highlighted for review',
      asrProvider: 'local-whisper',
      windowsShortPath: 'C:\\ucs\\jobs\\job-lahore-14s',
      sampleType: 'noisy-street',
      project: streetProject,
      checkResult: verifyHyperframesComposition(streetProject),
      outputs: {
        srt: '/api/jobs/job-lahore-14s/download/captions.srt',
      },
    },
  ];
}

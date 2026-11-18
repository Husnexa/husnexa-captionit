import type { FaceDetector } from '@mediapipe/tasks-vision';
import { FaceBox, FaceSample, isCut, midIsBeforeCut, THUMB_H, THUMB_W, toGrey } from './reframe';

/**
 * Browser side of auto-reframe: runs the MediaPipe face detector (WASM, shipped with the app under
 * /mediapipe/ and /models/, so it works offline) on frames of a file, seeking a hidden player of its
 * own so playback is never disturbed. The maths is in reframe.ts.
 */

let detectorPromise: Promise<FaceDetector> | null = null;

/** Loads the detector once (about 10 MB of WASM, from the app itself). */
export function loadFaceDetector(): Promise<FaceDetector> {
  if (!detectorPromise) {
    detectorPromise = (async () => {
      const { FaceDetector } = await import('@mediapipe/tasks-vision');
      const base = new URL('/mediapipe/', window.location.href).href;
      const fileset = {
        wasmLoaderPath: `${base}vision_wasm_internal.js`,
        wasmBinaryPath: `${base}vision_wasm_internal.wasm`,
      };
      const modelAssetPath = new URL('/models/blaze_face_short_range.tflite', window.location.href).href;
      try {
        return await FaceDetector.createFromOptions(fileset, {
          baseOptions: { modelAssetPath, delegate: 'GPU' },
          runningMode: 'IMAGE',
          minDetectionConfidence: 0.5,
        });
      } catch {
        // No WebGL2 / GPU: the CPU is fast enough for this model
        return FaceDetector.createFromOptions(fileset, {
          baseOptions: { modelAssetPath, delegate: 'CPU' },
          runningMode: 'IMAGE',
          minDetectionConfidence: 0.5,
        });
      }
    })();
    detectorPromise.catch(() => {
      detectorPromise = null;
    });
  }
  return detectorPromise;
}

export class AnalysisCancelled extends Error {}

/** A frame source that can show any moment of one file. */
interface Seeker {
  width: number;
  height: number;
  /** Shows the frame at time t (seconds in the file); resolves when it can be drawn. */
  seek: (t: number) => Promise<void>;
  image: CanvasImageSource;
  close: () => void;
}

function waitFor(el: HTMLMediaElement, event: string, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const done = (ok: boolean) => {
      el.removeEventListener(event, onEvent);
      el.removeEventListener('error', onError);
      window.clearTimeout(timer);
      resolve(ok);
    };
    const onEvent = () => done(true);
    const onError = () => done(false);
    const timer = window.setTimeout(() => done(false), ms);
    el.addEventListener(event, onEvent);
    el.addEventListener('error', onError);
  });
}

async function openSeeker(url: string, kind: 'video' | 'image'): Promise<Seeker> {
  if (kind === 'image') {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { width: img.naturalWidth, height: img.naturalHeight, seek: async () => {}, image: img, close: () => {} };
  }
  const v = document.createElement('video');
  v.muted = true;
  v.preload = 'auto';
  v.playsInline = true;
  v.src = url;
  if (v.readyState < 2 && !(await waitFor(v, 'loadeddata', 20000))) throw new Error('This video could not be opened for face finding.');
  return {
    width: v.videoWidth,
    height: v.videoHeight,
    image: v,
    seek: async (t: number) => {
      const at = Math.max(0, Math.min(t, (v.duration || t) - 0.04));
      if (Math.abs(v.currentTime - at) < 0.001 && v.readyState >= 2) return;
      v.currentTime = at;
      await waitFor(v, 'seeked', 5000);
    },
    close: () => {
      v.removeAttribute('src');
      v.load();
    },
  };
}

/** Longest side of the frame given to the detector. */
const DETECT_SIZE = 640;

/**
 * Finds faces at the given times of one file (seconds in the file), with scene changes between
 * samples narrowed down to ~30 ms. `onProgress` gets 0-1; `isCancelled` is checked between frames.
 */
export async function analyseFaces(
  url: string,
  kind: 'video' | 'image',
  times: number[],
  opts: { onProgress?: (p: number) => void; isCancelled?: () => boolean; findCuts?: boolean } = {}
): Promise<{ samples: FaceSample[]; width: number; height: number }> {
  const detector = await loadFaceDetector();
  const seeker = await openSeeker(url, kind);
  try {
    const empty = { samples: [], width: seeker.width, height: seeker.height };
    if (!seeker.width || !seeker.height) return empty;
    const k = Math.min(1, DETECT_SIZE / Math.max(seeker.width, seeker.height));
    const dw = Math.max(2, Math.round(seeker.width * k));
    const dh = Math.max(2, Math.round(seeker.height * k));
    const frame = document.createElement('canvas');
    frame.width = dw;
    frame.height = dh;
    const fctx = frame.getContext('2d', { willReadFrequently: true });
    const thumb = document.createElement('canvas');
    thumb.width = THUMB_W;
    thumb.height = THUMB_H;
    const tctx = thumb.getContext('2d', { willReadFrequently: true });
    if (!fctx || !tctx) return empty;

    const grab = async (t: number) => {
      if (opts.isCancelled?.()) throw new AnalysisCancelled();
      await seeker.seek(t);
      fctx.drawImage(seeker.image, 0, 0, dw, dh);
      tctx.drawImage(frame, 0, 0, THUMB_W, THUMB_H);
      return toGrey(tctx.getImageData(0, 0, THUMB_W, THUMB_H).data);
    };
    const detect = (): FaceBox[] =>
      detector.detect(frame).detections.flatMap((d) => {
        const b = d.boundingBox;
        if (!b) return [];
        return [{ x: b.originX / dw, y: b.originY / dh, w: b.width / dw, h: b.height / dh, score: d.categories?.[0]?.score ?? 0.5 }];
      });

    const list = kind === 'image' ? times.slice(0, 1) : times;
    const samples: FaceSample[] = [];
    let prevThumb: Uint8Array | null = null;
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      const grey = await grab(t);
      const faces = detect();
      const sample: FaceSample = { t, faces };
      // Neighbouring samples that look very different: a scene change somewhere between them
      if (opts.findCuts !== false && prevThumb && i > 0 && t - list[i - 1] < 1.5 && isCut(prevThumb, grey)) {
        let lo = list[i - 1];
        let hi = t;
        let loThumb = prevThumb;
        let hiThumb = grey;
        for (let step = 0; step < 3; step++) {
          const mid = (lo + hi) / 2;
          const midThumb = await grab(mid);
          if (midIsBeforeCut(loThumb, midThumb, hiThumb)) {
            lo = mid;
            loThumb = midThumb;
          } else {
            hi = mid;
            hiThumb = midThumb;
          }
        }
        sample.cutAt = Math.round(hi * 1000) / 1000;
      }
      samples.push(sample);
      prevThumb = grey;
      opts.onProgress?.((i + 1) / list.length);
    }
    return { samples, width: seeker.width, height: seeker.height };
  } finally {
    seeker.close();
  }
}

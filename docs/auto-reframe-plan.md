# Auto-reframe and face tracking — design spike

Goal: turn a landscape clip into a 9:16 (or 1:1 / 4:5) video that keeps the speaker's face in the
frame, without jitter, in the live preview **and** in the frame-by-frame Save Video; and let blur
areas follow a face. Everything must work offline in the packaged Windows installer.

## (a) Face detection: in the browser, MediaPipe Face Detector

| | Browser: `@mediapipe/tasks-vision` (WASM) | Python script (`scripts/` venv) |
| --- | --- | --- |
| Licence | Apache-2.0 (library and BlazeFace model) | depends on the model (OpenCV YuNet MIT, insightface non-commercial…) |
| Size added | ~9.6 MB SIMD WASM + 0.23 MB model | a venv with OpenCV/onnxruntime: 60–200 MB, plus an install step |
| Setup for the user | none | another "Install" button in System Setup |
| Speed | BlazeFace short-range ~3–10 ms per 640 px frame on CPU | similar, plus process start-up |
| Reads every container? | only what Chromium decodes (same limit as the preview itself) | anything ffmpeg reads |

**Pick: browser MediaPipe.** It needs no install, no Python, no extra process, and it sees exactly
the frames the preview draws (same decoder, same size), so a face found at media time *t* lines up
with what `renderFrame` paints at *t*. Anything the preview can play, it can analyse.

Offline bundling:
- `@mediapipe/tasks-vision` is an npm dependency (pinned 0.10.21). Its JS is bundled by Vite.
- Only the SIMD WASM pair (`vision_wasm_internal.js/.wasm`) is shipped; Electron 33 / every current
  Chromium has WASM SIMD, so the no-SIMD copy (another 9.4 MB) is left out. A small Vite plugin
  (`mediapipeWasm` in `vite.config.ts`) serves it at `/mediapipe/` from `node_modules` in dev and
  emits it into `dist/mediapipe/` in the build, so it is in the installer once (not in `public/`,
  which the installer also copies whole).
- The model `public/models/blaze_face_short_range.tflite` (230 KB, Apache-2.0) is committed.
- Nothing is fetched from the internet: `FilesetResolver` is not used; the fileset paths are given
  directly. The PWA caches both at runtime (CacheFirst) so the browser version also works offline
  once used.

The short-range model is made for faces within ~2 m of the camera (talking heads, vlogs, podcasts),
the main use. Very small faces in wide shots are missed; the track then holds the last framing or
the centre, which is the same as today.

## (b) Keyframe model

Today `video.panX/panY/zoom` and `blurRegions` are static. New optional fields, old projects unaffected:

```ts
video.reframe?: {
  enabled?: boolean;                     // default true; off = the track is kept but not used
  tracks: Record<string, ReframeKey[]>;  // per media file id ("main", stock clips…)
}
interface ReframeKey { t: number; cx: number; cy: number; zoom?: number; cut?: boolean }

blurRegion.track?: { t: number; cx: number; cy: number }[]   // timeline seconds
```

- **Reframe tracks are keyed by media file, in the file's own seconds**, not by timeline clip. Splits,
  trims, moves, "Tighten clip" ripple cuts and duplicates all keep pointing at the same moments of
  the file, so the track never needs re-running after an edit (a per-clip track would break on every
  split). `cx, cy` are the point to keep in the middle of the frame, as fractions of the *original*
  picture (like blur areas), so a crop change keeps working too.
- `cut: true` on a key = a scene change just before it: no interpolation from the previous key.
- `zoom` is reserved (multiplies the manual zoom); auto-reframe does not write it yet.
- **Blur tracks are in timeline seconds**, because blur areas already live on the timeline
  (`start`/`end`). The area keeps its size and moves its centre.

Applying it (`renderFrame` → `drawPicture`): each `Visual` now carries `mediaId` and `mediaTime`
(set by the engine, the transition stills and the Save Video frame source), so both sides of a
transition use their own file's track. When a track exists, is enabled, fit is **Fill** and the
frame shape differs from the (cropped) picture by more than 3 %, the focus point at `mediaTime` is
turned into a pan (`panForFocus`) that centres it, clamped so no black edge shows. The manual
`panX/panY` are added on top as an offset (so dragging the picture still nudges it) and the manual
zoom still applies; "Clear auto-reframe" removes the tracks.

## (c) Smoothing and cuts

All pure, in `src/utils/reframe.ts`, unit tested (`src/__tests__/reframe.test.ts`):

1. **Sampling plan** (`planSamples`): the parts of each file that are on the timeline (merged), at
   4 fps (blur follow: 6 fps), at most 1 500 samples per file.
2. **Cut detection from the picture** (`cutScore`): every sample also keeps a 32×18 grey thumbnail.
   Two scores are compared with the previous sample: the mean grey difference (> 0.18 = cut) and a
   *pattern* difference from the thumbnails' correlation (> 0.3 = cut). The pattern score ignores
   brightness and contrast, so a fade to black is never a cut, and it catches dark-on-dark cuts that
   the grey difference misses (measured on a test clip: 1.36 at the real cut, ≤ 0.36 elsewhere).
   The cut time is then narrowed by three bisecting seeks (~30 ms).
3. **Cut detection from the subject** (`markSubjectJumps`): two shots that look alike can still put
   the face somewhere else. A face that jumps more than `max(0.12, half the visible width)` between
   two samples, after a steady sample and followed by one that agrees, is a cut (midway).
4. **Subject choice** (`pickFace`): biggest × surest face, with up to 3× bonus for being near the
   previous subject (stops flipping between two people of similar size); reset at a cut.
5. **Gaps**: samples without a face hold the last subject (leading gaps take the first one); a scene
   with no face at all is centred.
6. **Smoothing per scene** (between cuts): median of 5 (drops single bad detections) → **lock still**
   if the whole scene moves less than the dead zone, like a camera operator would → otherwise **dead
   zone** (the target stays until the face leaves ±10 % of the visible window, then re-centres) →
   **zero-phase easing** (exponential, τ = 0.45 s, run forwards and backwards so it does not lag) →
   speed limit (0.6 picture-widths per second). Easing never crosses a cut, so the frame jumps there.
7. **Reading** (`trackAt`): linear between keys, held before a `cut` key and jumps at it, held
   before the first and after the last key. Straight runs are thinned (`simplifyTrack`), so a locked
   scene is two keys.
8. **Blur follow** (`buildFollowTrackFrom`): from where the area sits at the playhead, forwards and
   backwards, take the face nearest the previous spot (within 0.2 of the picture, else hold), light
   median + easing (τ = 0.12 s), no dead zone. Moving a tracked area by hand shifts its whole track
   (`moveTrackedRegion`); Tighten clip ripples the track times like the area's own times.

## Risks

- Seeking a hidden `<video>` is the slow part (~20–60 ms per sample): a 60 s clip ≈ 240 samples ≈
  10 s. Progress and Cancel are shown; results are stored with the project so it runs once.
- Codecs Chromium cannot decode (rare; the preview would not play them either) get no track.
- Wide shots with tiny faces: no detections → centred (no worse than today).

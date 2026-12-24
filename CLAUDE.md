# CLAUDE.md — Husnexa Captionit Architecture Guide

> **Project**: Husnexa Captionit, formerly Urdu Caption Studio (package `urdu-caption-studio`). The desktop app keeps its data in `%APPDATA%\Husnexa Captionit` (`app.setPath('userData', …)` in `electron-main.cjs`), apart from the older Urdu Caption Studio, so both can be installed; keep `appId` unchanged so new installers upgrade old installs. The header and opening splash use `public/logo.png`. The Windows and web app icons use `public/pwa-*.png` and `public/favicon.ico`.
> **Theme**: light. `src/index.css` `@theme` turns the slate and accent scales around (step 500 stays put), so the dark-era class names render light; use `bg-app` / `bg-panel` / `bg-panel-2` / `text-ink` / `text-on-accent` (text on orange buttons) for new UI, never fixed dark hex colours.
> **Purpose**: Local-first video captioning studio for spoken **Urdu & Punjabi** short-form and long-form clips with **RTL Nastaliq** typography (`Noto Nastaliq Urdu`, `Jameel Noori Nastaleeq`, custom `.ttf`/`.otf`), **5 Hz blinking emojis** during silent gaps, **Retro VHS grading**, manual aspect ratio & framing controls, Roman-to-Urdu/Punjabi transliteration, and a **canvas video exporter** (30fps canvas + audio recorded in the browser, converted to MP4 with ffmpeg).

---

## 1. Quick Start & Commands (Claude Code Reference)

```bash
# Install dependencies (uses .npmrc with legacy-peer-deps=true)
npm install

# Run full-stack development server (Express + Vite middleware on http://localhost:3000)
npm run dev

# Type-check TypeScript (frontend + server)
npm run lint

# Build production frontend (dist/) and bundled CJS backend (dist-server/server.cjs)
npm run build
npm run build:server

# Build frontend/backend bundles and run the native Electron desktop window
npm run desktop

# Package the official Windows NSIS installer (`dist-desktop/Husnexa-Captionit-Setup-<version>.exe`).
# IMPORTANT FOR ALL AGENTS: When asked to "ready the build", "rebuild", or "build the desktop app",
# ALWAYS run `npm run desktop:exe` (or `npm.cmd run desktop:exe` in PowerShell). NEVER build a portable
# exe, pass `--dir`, or stop at `predesktop` / `win-unpacked`.
# scripts/bump-version.ts first raises the patch number (1.2.0 -> 1.2.1) when an installer for the
# current version is already there, or when the app installed on this PC already has this version or
# a newer one (built from another folder/branch), so every install is an upgrade (logic in src/utils/versioning.ts, tested).
# For a bigger step set it yourself first: npm version 1.3.0 --no-git-tag-version
npm run desktop:exe

# Score caption accuracy against hand-corrected clips in eval/clips/ (needs npm run dev running; see eval/README.md)
npm run eval
```

### Windows One-Click Batch Scripts
- `Start-Urdu-Caption-Studio.bat`: Opens the packaged desktop app when available, otherwise runs the Electron desktop build from the project.
- `Build-Windows-Desktop-EXE.bat`: Installs locked project dependencies and builds the Windows installer into `dist-desktop\`.

---

## 2. Tech Stack & Architecture

- **Frontend**: React 19 + TypeScript + Tailwind CSS v4 (`@tailwindcss/vite`) + Lucide Icons + Vite PWA (`vite-plugin-pwa`).
- **Backend (`server.ts`)**: Express 4 + Multer (video/picture/sound/font uploads) + Pexels API (free stock footage, optional key) + `@google/genai` (Gemini 2.5 Flash free-tier audio/video transcription & Roman-to-Urdu/Punjabi transliteration) + local `whisper` CLI fallback (`whisper-ctranslate2` or `whisper`) + `ffmpeg` (MP4 conversion, waveform).
- **Desktop Packaging**:
  1. **Electron (`electron-main.cjs` + `electron-builder.json`)**: Starts the bundled `dist-server/server.cjs` on loopback port 47322 every time (`UCS_PORT_FALLBACK=1`: any free port if it is busy), so the page's origin, and with it `localStorage` (timeline layout, snapping), stays the same between launches. With `UCS_DESKTOP=1` the server switches the PWA service worker off (`/registerSW.js` unregisters any old one, `/sw.js` is 404), so an update can never be hidden behind a cached old version. It stores writable user data under Electron's user-data directory (`UCS_USER_DATA_DIR`), and opens a native desktop `BrowserWindow`. The installer ships only `dist/`, `dist-server/` (a self-contained esbuild bundle), `public/`, the Python scripts and `electron-main.cjs`: `node_modules` is excluded in `electron-builder.json` (the server bundle needs only Node built-ins; `vite` is used only by `npm run dev`), and only the `en-US` Electron locale is kept. If the server ever needs a package that esbuild cannot bundle, mark it external and add it back to `files`.
  2. **Project files**: Save or reopen caption projects as `.ucs.json` backups.
  3. **PWA (`vite.config.ts`)**: Browser version supports offline service worker caching and browser installation.

---

## 3. Repository File Map

```text
├── CLAUDE.md                        # This architecture guide for Claude Code
├── package.json                     # Scripts, dependencies, Electron entry ("main": "electron-main.cjs")
├── .npmrc                           # legacy-peer-deps=true for clean Windows npm installs
├── .env.example                     # GEMINI_API_KEY and APP_URL template
├── server.ts                        # Express backend: ASR pipeline and transliteration
├── electron-main.cjs                # Electron main process for standalone Windows/Desktop .exe
├── electron-preload.cjs             # Preload: exposes window.ucsDesktop.update (check / download / install / onState) to the page
├── desktop/updater.cjs              # In-app updates (electron-updater, GitHub Releases); bundled by esbuild into dist-server/updater.cjs
├── scripts/mms_align.py             # MMS forced aligner: exact word timings for Gemini's text
├── scripts/mms_align_setup.py       # Downloads/verifies the aligner model
├── scripts/eval-accuracy.ts         # npm run eval: transcribes eval/clips/* and scores them (WER, timing error)
├── eval/README.md                   # How to add reference clips (clips and results are git-ignored)
├── docs/accuracy-master-plan.md     # Caption accuracy plan (all 9 phases done; kept for the reasoning)
├── docs/auto-reframe-plan.md        # Auto-reframe / face tracking design (detector choice, keyframe model, smoothing, cuts)
├── public/models/blaze_face_short_range.tflite  # Face detector model (Apache-2.0, 230 KB) for auto-reframe
├── public/quran/                    # Tanzil Quran text (Uthmani) + ur.jalandhry translation, byte-for-byte as downloaded (.gitattributes -text); credit + link in the ⋯ menu (licence); left out of dist/ in the installer
├── public/fonts/                    # Bundled fonts: Noto Nastaliq Urdu (captions) and the UI fonts DM Sans, Plus Jakarta Sans, JetBrains Mono (woff2, Latin; SIL OFL), so nothing loads from Google
├── electron-builder.json            # Electron Builder config targeting the Windows NSIS installer
├── Start-Urdu-Caption-Studio.bat    # Windows 1-click desktop launcher
├── Build-Windows-Desktop-EXE.bat    # Windows 1-click .exe builder
├── vite.config.ts                   # Vite + Tailwind v4 + VitePWA configuration
└── src/
    ├── App.tsx                      # Root studio layout, job state, SSE listener, keyboard shortcuts (Space, Arrows)
    ├── types/studio.ts              # Core data contracts: CaptionsProject, Caption, Word, StyleConfig, OverlayConfig, JobRecord
    ├── utils/
    │   ├── urduSegmenter.ts         # RTL word-to-caption segmenter (keeps trailing particles like کا/ہے on the line before; never cuts a line while it is heard), silent gap emoji detector, SRT import/export, caption merge
    │   ├── accuracyScore.ts         # Word error rate + timing error against a reference (used by npm run eval)
    │   ├── stylePacks.ts            # One-click styles (caption look + colours + position + effects + grade) and applyStylePack()
    │   ├── stylePreview.ts          # Draws a style preview onto a canvas (shares drawVideoEffects with the stage)
    │   ├── overlayFx.ts             # Filters (FILTERS, filterRecipe, cssFilterString), moving overlays (particleAt, deterministic in t) and frames (recTimecode) (tested)
    │   ├── clipTimeline.ts          # Footage/picture/voice/music clips: defaults for old projects, add/split/trim, fades, music lowered while speaking, speech-mix plan (tested)
    │   ├── transitionDraw.ts        # Draws one moment of a clip transition (crossfade, dips, slides, wipe, zoom, blur)
    │   ├── timelineMath.ts          # Pure timeline maths: group drag/trim with snapping, nudge, duplicate, box select, zoom slider (tested)
    │   ├── frameGeometry.ts         # Pure framing maths: crop, where the picture lands, blur areas, caption placement (tested)
    │   ├── reframe.ts               # Pure auto-reframe maths: sampling plan, cut scores, subject choice, smoothing, trackAt, panForFocus, blur follow (tested)
    │   ├── faceDetect.ts            # Browser side: MediaPipe face detector (offline WASM) on a hidden player, samples + refined cut times
    │   ├── translation.ts           # Bilingual captions: language list, parse the model's JSON reply, mergeTranslations / setTranslation by caption id, wrapTranslation (tested)
    │   ├── exportPresets.ts         # One-click export presets (TikTok, Reels, Shorts, YouTube 16:9), batch ratios, framingSnapshot / batchPatch / batchFileName (tested)
    │   ├── safeZones.ts             # Safe-zone guides per app (TikTok, Instagram/Facebook Reels = Meta's 14% top / 35% bottom / 6% sides, YouTube Shorts, YouTube 16:9) and coveredZonesHit for the "Captions run under" warning; stage toolbar → Safe Zones + app picker (choice in localStorage `ucs.safeZone.platform`) (tested)
    │   ├── tightenClip.ts           # "Tighten clip": findCuts (silent gaps + filler words from word timings) and applyCuts (ripple-cuts footage, optional voice-over, captions, words, emoji; music untouched; tested). UI: TightenClipPanel.tsx from the caption tool row
    │   ├── quranMatch.ts            # Quran Tilawat: finds heard lines in the Tanzil text (skeleton keys, word alignment, Bismillah, short openings, not-Quran phrases) (tested on all 6236 ayahs)
    │   ├── captionLanguage.ts       # The caption languages, labels, remembered choice key and file-name suggestions (tested)
    │   ├── chunkPlan.ts             # Silence-based parts for Gemini (planChunks) and merging their phrases
    │   ├── myWords.ts               # "My words" list: sanitize, cache tag, load/save from the browser
    │   └── samplePresets.ts         # Built-in reference clips/captions
    ├── server/
    │   └── asr.ts                   # Pure ASR helpers used by server.ts (phrases, word refinement, cache keys, legacy confidence)
    ├── hooks/
    │   └── usePWAInstall.ts         # PWA install prompt & offline status hooks
    └── components/
        ├── BeginnerKit.tsx          # Step bar, export step, first-run tour, help menu
        ├── VideoStageCompositor.tsx # Interactive HTML5 Canvas stage: aspect ratios, Fit/Fill/Stretch, blur bars, zoom/pan, crop, blur areas, caption dragging, 30fps WebM+Audio recorder
        ├── CaptionEditorPanel.tsx   # RTL Nastaliq line editor, clickable word chips, tool row (Urdu keyboard = Roman-to-Urdu converter + character pad, Find & replace, My words, Add caption), Split/Merge; the list follows the playhead
        ├── MyWordsPanel.tsx         # Editor for the "My words" list
        ├── StyleAndEmojiPanel.tsx   # Typography presets, font scale (70%–160%), custom .ttf/.otf font upload, caption height/across, 5 Hz emojis, VHS sliders
        ├── OverlayPanel.tsx         # Quick looks, Filters (12 looks + Brightness/Contrast/Saturation/Warmth/Fade), Overlays (snow, rain, hearts, sparkles, bokeh, film dust; Camcorder / Film strip frames), caption look, tint, grain, light leaks, progress bar, title card
        ├── TimelineScrubber.tsx     # Layered timeline: Captions, Emojis, Video clips (frame strips), Clip sound, Voice-over, Music; multi-select, snapping, clip inspector
        ├── useAutoReframe.ts        # Runs face finding for Auto-reframe / Follow face with progress and Cancel, writes the tracks
        ├── useMediaEngine.tsx       # Plays every clip (one hidden <video>/<audio> per file) and mixes the sound with Web Audio for preview and Save Video
        ├── MediaPanel.tsx           # Media tab: upload own files, Pexels search/import, add to Video / Voice-over / Music
        ├── SystemSetupModal.tsx     # Gemini key, Python/Whisper/ffmpeg status and installer
        ├── StyleGallery.tsx         # Styles gallery: previews on a real frame of the clip, categories, My presets
        ├── ShortcutsModal.tsx       # Keyboard shortcut cheat sheet (press ?, or ⋯ menu → Keyboard shortcuts)
        ├── ProjectsModal.tsx        # Saved clips list (open/delete), storage use, "delete my clips on exit" switch
        └── ProjectFileModal.tsx     # Import and export .ucs.json project files
```

---

## 4. Core Data Models (`src/types/studio.ts`)

- **`CaptionsProject`**:
  - `video`: `{ file, width, height, nativeWidth, nativeHeight, fps, duration, aspectPreset ('original' | '9:16' | '1:1' | '4:5' | '16:9'), fitMode ('contain' | 'cover' | 'stretch'), blurPadding, zoom (0.5–2.5), panX, panY, crop?, blurAll?, blurRegions?, reframe? }`
    - `crop`: `{ x, y, w, h }` fractions of the original picture (left out = whole picture). With `original` the frame is the cropped size.
    - `blurAll`: 0 (off) to 1. `blurRegions`: `{ id, x, y, w, h, shape ('rect' | 'ellipse'), mode ('blur' | 'pixelate'), strength, start?, end?, track? }`, placed in picture fractions so they stay on the same spot when crop/zoom/pan change. `track`: `{ t, cx, cy }[]` ("Follow face"), the area's centre over **timeline** seconds; the area keeps its size.
    - `reframe`: `{ enabled? (default true), tracks: { [mediaId]: ReframeKey[] } }`, `ReframeKey` = `{ t, cx, cy, zoom?, cut? }`: the point to keep in the middle of the frame (original-picture fractions) at `t` seconds **of that media file**, so splits/trims/moves/Tighten clip never invalidate it. `cut` = jump there instead of moving from the previous key. `zoom` is reserved (multiplies the manual zoom). Left out = static framing as before.
  - `style`: `{ preset ('Yellow Pop' | 'White Clean' | 'Cyan Glow' | 'Red Alert'), fontFamily, customFontUrl, customFontName, fontSize, fontScale (0.7–1.6), position (caption height 0.05–0.95), positionX (across, default 0.5), positionLocked, showEmojis, emojis[], vhs: { scanlines, rgbShift, noise, vignette, warmTint } }`
  - `words`: `Word[]` (`{ text, start, end, confidence }`)
  - `captions`: `Caption[]` (`{ id, index, text, start, end, words[], activeWordHighlight, translation? }`). `translation` is the line in another language (bilingual captions); old projects simply lack it.
  - `style.showTranslation?` (default shown whenever a caption has a translation) and `style.translationLanguage?` (label only) belong to the same feature.
  - `emojiSegments`: `EmojiSegment[]` (`{ id, emoji, start, end, frequencyHz: 5 }`)
  - `layers?`: `{ captions?, emojis?: { hidden, locked }, audio? (footage sound): { muted, volume }, video?: { locked }, voice?: { muted, volume, locked }, music?: { muted, volume, locked, duck, duckLevel } }`. Hidden layers are not drawn in the preview or Save Video.
  - `media?`: `MediaItem[]` (`{ id, kind: 'video'|'image'|'audio', file, url, name, duration, width?, height?, hasAudio?, source, credit?, pageUrl? }`); the uploaded clip is `id: 'main'`.
  - `clips?` (Video layer; a clip may have `transition?: { type, duration }`, the transition *into* it from the clip that ends where it starts) and `audioClips?` (`role: 'voice'|'music'`, `fadeIn?`, `fadeOut?`): `{ id, mediaId, start, inPoint, outPoint, volume? }`. When both are left out the project behaves as before: the uploaded file plays whole from 0 s (`resolveVideoClips` / `resolveAudioClips`). The first edit writes them out (`materialize`), and `withTimelineLength` keeps `video.duration` = end of the footage/voice-over.

---

## 5. Key Subsystems & Implementation Details

### A. Zero-Cost ASR Pipeline (`server.ts`)
1. **Primary (`gemini-free`)**: Uses `@google/genai` with the models in `DEFAULT_GEMINI_MODELS` (newest first) to transcribe the audio into pipe-delimited timestamped phrases (`start|end|phrase`), parsed into word-level timestamps. The prompt follows the language menu (`scriptRulesFor`: Urdu/Shahmukhi, Hindi Devanagari, or Gurmukhi) and adds the clip title as context unless it is just a file name. 2.x models run at temperature 0; Gemini 3 models keep their default (Google warns lower values can make them loop). Gemini is never asked without audio. Clips over 36 s are split by `planChunks` (`src/utils/chunkPlan.ts`) into ~30 s parts cut in the middle of a silence from ffmpeg `silencedetect`; where there is no silence the cut moves to the quietest moment in reach (`quietestPoint`, loudness from `audio-16k.wav` via `readWavPcm16` + `loudnessEnvelope`), the part still gets 1.5 s of extra audio and `mergeChunkPhrases` removes the words both parts heard.
2. **SHA-256 Transcript Cache**: Results are kept in memory under `transcriptCacheKey(hash, { provider, language, timing })` (`timing` = `mms` | `whisper` | `rough`), so another engine, language or timing source is a fresh result. A result is cached only when it is complete and the expected timing source worked. `POST /api/jobs/:id/transcribe` with `force: true` skips the cache (the app sends it when the clip already has captions). `forgetTranscripts(hash)` clears every key of a file when its job is deleted.
3. **Exact word timing (MMS forced aligner, optional but recommended)**: `scripts/mms_align.py` takes Gemini's phrases (right words, rough times) and finds when each word is spoken, using the free `MahmoudAshraf/mms-300m-1130-forced-aligner` CTC model (~1.2 GB) with a small pure-Python/numpy CTC Viterbi (no C++ compiler needed, so it installs on any Windows PC). The model reads the whole recording once; the text is then aligned five times with different window sizes and randomly jittered rough times, and a phrase is trusted only when a majority of passes agree on every word (so its result does not depend on Gemini's guess) and phrases stay in spoken order. Phrases that fail get a second chance (`anchor_rejected`): each run of rejected phrases is aligned once inside the gap between the trusted phrases around it and returned as `anchored` (used with confidence `0.55`, still "rough timing"); only phrases that fail that too fall back to Gemini's times. Text is romanized with `uroman`. It lives in its own venv (`runtime/aligner-venv`) with its model cache in `runtime/aligner-hf`, installed from System Setup (`POST /api/system/setup/install-aligner`). When it is ready, Whisper is not used for timing.
4. **Offline Fallback (`local-whisper`)**: Runs `scripts/whisper_words.py` (beam size 5, pauses under 0.4 s are not silence) with a Python interpreter that can import `faster-whisper`, either the isolated venv installed by System Setup or a system-wide install. Large v3 Turbo is the recommended model. When the MMS aligner is installed, Whisper's words are grouped into phrases (`wordsToPhrases`) and aligned too; phrases it rejects keep Whisper's times.
5. **Clean audio**: the transcribe route writes `audio.mp3` (48 kbps, for Gemini) and a temporary lossless `audio-16k.wav` from the original in one ffmpeg run. The aligner, Whisper and Gemini's parts read the WAV; it is deleted when the run ends (and on startup if left behind).
6. **My words**: `appSettings.customWords` (max 60, edited from the caption tool row → My words, or "+ My words" on a word chip). Gemini's prompt asks it to spell them exactly; Whisper gets them in its initial prompt and as `hotwords` when supported. The list is part of the cache key.
7. **Arabic modes** (`isArabicVerseMode`): `quran` (Quran Tilawat: the AI only writes what it hears plus `surah:ayah`; `matchQuranLines` in `src/utils/quranMatch.ts` then finds each line in the bundled Tanzil text (`public/quran`, see its README) and swaps in the exact Uthmani words (`text` for the timing aligner, `display` with ۝n joined to an ayah's last word for the caption), the reference (`caption.verseRef`, e.g. `2:255`, `بسم اللہ`) and the Jalandhry Urdu translation. Matching is by letter skeleton (`arabicKey`), so spelling and vowel marks do not matter; the AI's reference and the previous line only break ties; a line that matches nothing (a dua, the isti'adha, "sadaqallah") keeps the AI's text with no reference and a warning. Tested on every ayah: 99.9% right in a full recitation without the AI's reference) and `ar-dua` (Arabic Dua / Naat: Arabic with full Tashkeel + Urdu translation, no reference, repeated lines written each time). Gemini answers `start|end|arabic|urdu[|ref]`; the route makes one caption per line, gives each timed word to one line, applies the `quran-gold` style the first time, and warns that the AI wrote the text. Whisper has no translation in these modes.
8. **Asking the language**: every upload (`processFiles`) and Redo captions first show `LanguagePickerModal` ("What's in this video?": Urdu, Punjabi with a Shahmukhi/Gurmukhi switch, Quran Tilawat, Arabic Dua / Naat, More → Hindi/Auto, plus the engine). The last choice is preselected (`localStorage` `ucs.captionLanguage`), a file-name hint can preselect another (`suggestLanguageFromName` in `src/utils/captionLanguage.ts`, tested; shown as "Suggested because…"), opening a project selects its own `asrLanguage`, and the top bar shows that language as a chip that opens Redo. Cancel uploads nothing.
9. **Which model wrote it**: `job.asrModel` / `job.asrLanguage` are saved after each run; when a "lite" Gemini model wrote part of a clip, the caption panel shows a dismissible note.

### A2. Saving & projects
- Clips, captions and edits persist between sessions under `data/jobs` and `data/uploads` (userData folder in the desktop app, so installing a new version keeps them). `clearDesktopSessionData()` only erases them when the `clearOnExit` app setting is on.
- The open project is saved as `appSettings.lastJobId` (`PUT /api/app-settings`, only ids that exist) and reopened on start; otherwise the most recently edited uploaded project opens.
- Project files (`job.meta.json`, `captions.json`) are written atomically (temp file, fsync, rename).
- The client debounces edits (280 ms), shows Saving / Saved / "Can't save — retrying" in the top bar, retries failed saves with backoff (2 s … 30 s), and flushes unsaved edits on `pagehide`. A save never replaces the project on screen with the server's copy (that deleted the space being typed). The desktop app calls `window.ucsBeforeClose()` before it closes or installs an update (`readyToClose` in `electron-main.cjs`): it saves, and the app asks first when an upload, caption run or export is still going.
- Opening a `.ucs.json` asks first and goes through `mergeImportedProject` (`src/utils/projectImport.ts`, tested): the open project keeps its own video, and added media comes along only when its files are here. A new field in `CaptionsProject` must also be added to `normaliseImportedProject`; `projectImport.test.ts` checks the round trip.

### A2b. Local server safety
`refusalReason` (`src/server/requestGuard.ts`, tested) runs before every route: the Host header must be this computer (or `HOST` / `APP_URL`), and a change from another website's Origin is refused. Helper programs are started through `execFileAsync` or `trackChild(spawn(…))` so `stopChildProcesses` can end them when the app closes. `POST /api/jobs/:id/cancel-transcribe` stops a caption run (the Stop button on the progress card).

### A3. Word timing confidence
`Word.confidence` now means *how sure the timing is*: `0.95` = measured against the audio by the aligner (Whisper words get `0.9`), `0.55` = placed between trusted neighbours by the aligner's second pass, `0.5` = rough (Gemini's own times, or spread evenly across its guess). Projects saved before this are upgraded on load (`upgradeLegacyConfidence` in `src/server/asr.ts`), which maps `0.6`–`0.7` to `0.95`, so never write a new value in that range. A caption with any word below `0.7` is flagged "rough timing" in the list (⚠, "Next to check", "Show only these") and drawn with a dashed amber block on the timeline. Dragging a word boundary on the timeline marks both neighbouring words as checked (`0.95`); editing a line's start/end, or pressing "Timing is fine", marks the whole line checked.

### A4. Karaoke
`style.overlay.wordHighlight` colours the spoken word with `accentColor`, from the per-word times. The canvas preview and Save Video draw it directly.
**Typewriter** (`overlay.animation: 'typewriter'`, used by the "Qalam" poetry style): `typewriterCounts` in `captionAnimation.ts` gives how many letters of each word show at `t` (each word types out while it is spoken when the word timings match the words, else evenly from the caption start, done within 80% of it); `typedPart` keeps vowel marks with their letter and adds a zero-width joiner so a half-typed word keeps its joined Nastaliq shapes. Words keep their final places, so nothing shifts while typing. The translation line is not typed.

### A4b. Filters and overlays (`style.overlay`)
`OverlayConfig` also holds `filter` (`FilterId`) + `filterAmount`, adjustments `brightness`/`contrast`/`saturation`/`warmth` (-1..1) and `fade` (0..1), `particles` (`ParticleKind`) + `particleAmount`, and `frameOverlay` (`'none' | 'rec' | 'film'`); old projects get the defaults (all off) from `DEFAULT_OVERLAY`. `drawVideoEffects` draws, in order: filter (the picture redrawn through a canvas `filter` string, then soft-light/multiply colour layers and lifted blacks), tint, glow, light leaks, moving overlay, grain, vignette, cinema bars, frame; captions come after. Particle positions and the REC blink/timecode are pure functions of t, so the preview, Save Video and style previews match frame for frame. To add a filter, add an entry to `FILTERS` (a partial `FilterRecipe`).
**Progress bar and opening title** belong to the person, not to a style: `progressBar` is on by default (`DEFAULT_OVERLAY`), and `applyStylePack` / `applyCustomPreset` / quick looks keep it and the title fields (`personalOverlay`). The title lasts `titleLength` = `'seconds'` (`titleSeconds`, 1–60) / `'half'` / `'whole'` of the video (`titleEnd` in `src/utils/titleCard.ts`); a title longer than the 2.5 s intro plays as the dimmed centre card first, then eases into a header at 18% height on a dark band (`titlePoseAt`, pure in t, tested).

### A4c. Brush / paper banners (`src/utils/brushBanner.ts`)
Caption looks `brush`, `paper` and `noir-brush` draw a procedural (deterministic) banner behind the caption, sized by `brushBannerBox` and moving with the caption's animation pose. Above it, `style.emojis` in quotes (`style.bannerEmojis === false` hides the row; empty emojis = no row; drawn LTR so the order is as typed). The credit sits under the banner (`creditFollowsBanner`; `style.creditUnderBanner === false` gives it back its own spot, which dragging it or picking a watermark spot does); between captions it stays where a one-line banner would end. Styles never set or change the credit (`applyStylePack` keeps it). Switches and emoji sets: Effects → Caption Look. Plan for more looks: `docs/caption-templates-plan.md`.

### A5. Styles
A style is a `StylePack` in `src/utils/stylePacks.ts`. `applyStylePack()` (and `applyCustomPreset()` for My presets) *replaces* overlay and grading (never merges) so styles don't stack; the person's font, credit line and captions are untouched. To add a style, add an entry to `NEW_PACKS` (keep `position` within 0.15-0.8). The gallery draws previews with `drawStylePreview` over the picture at the playhead (`pictureAt` + `useVideoFrame` in `StyleGallery.tsx`: whichever clip or picture is on the Video layer, updated in 1 s steps by a hidden player of its own); its caption rules mirror `renderFrame` in `VideoStageCompositor.tsx`, so change both together. Everything (effects, caption looks, grading, karaoke) is drawn by the canvas, so the preview and Save Video always match.

### A6. Gemini free-tier usage
`src/utils/geminiQuota.ts` + `server.ts`: every Gemini request is counted per *quota day* (Google resets the free quota at midnight Pacific time) in `appSettings.geminiUsage`. When Google answers that a model's free *daily* quota is used up (`isGeminiDailyLimitError`; per-minute limits don't count), that model is skipped until the reset; when all models are used up, requests fail at once with a plain message and the local reset time. `GET /api/app-settings` returns `geminiUsage` (`callsToday`, `limitedModels`, `totalModels`, `dailyLimitReached`, `resetsAt`). The top bar shows "N today", "limit near" when some models are used up, and "Limit reached · back <time>"; Transcribe and upload then offer Offline Whisper instead. Saving or removing the API key forgets the used-up models (a new key has its own quota).
**Time limit**: when Google is overloaded a request can hang for minutes instead of failing (seen: 208 s for one 24 s clip), so every call in `generateWithFallback` runs under `withGeminiTimeout` (45 s for text, 30 s + 1 s per audio second for audio, 45–90 s; `geminiCallTimeoutMs`), which also aborts the request. A model that times out goes into `SlowModels` and is skipped for 5 minutes, so a clip's other parts go straight to the next model; when every model is slow, requests fail at once with a plain "Gemini is very slow right now" message.

### A7. No HTML export
The old Hyperframes HTML/CLI export (generated `index.html`, `render-windows.cmd`, `/api/jobs/:id/render`) was removed; nothing in the UI used it. The cleanup of those generated files was dropped once old installs had been upgraded; `removeStaleTimingAudio()` still deletes a leftover `audio-16k.wav` on start. Job folders now hold only `job.meta.json`, `captions.json`, `transcript.json` and `captions.srt` (an old `waveform.json` may remain from earlier versions and is unused).

### A8. Timeline (`TimelineScrubber.tsx`)
- One scroll area with a sticky layer-header column and ruler. Rows: Captions, Emojis, Blur, Video (clips + frame strips), Clip sound (the footage's own audio), Voice-over, Music; Blur, Voice-over and Music only show when they have something (`hiddenRows`, also left out of `rowSpans`), and an "Add" strip under the tracks offers them (`onAddTrack`: Blur opens the stage's Blur tool via `blurToolRequest`, Voice-over/Music open the Media tab); each row height is draggable (saved in `localStorage` as `ucs.timeline.rows.v2`), as is the whole panel. Track ids in `timelineMath.ts`: `cap`, `emo`, `vid`, `voc`, `mus` (Clip sound has no blocks of its own; it follows the Video clips).
- Blocks are memoised (`Block`) and get stable handlers through `apiRef`, so playback (a new `currentTime` every frame) only moves the playhead; the waveform and frame strip are drawn only for the visible part on scroll/zoom.
- Every drag is captured on the scroll area (`dragRef`: block, word tick, scrub, box select, row resize). Moves take all selected blocks across every track; trims change only the grabbed block and stop at the ends of a clip's file (`minStart`/`maxEnd` from `trimLimits`; pictures stretch freely). Clip drags may run past the current end, which makes the video longer. All maths is in `timelineMath.ts` and `clipTimeline.ts` (`retimeClip`, `splitClip`); word-boundary ticks use `dragWordBoundary` / `setWordBoundary` (a click without a move changes nothing).
- Changes go through `onUpdateTimeline({ captions?, emojiSegments?, layers?, clips?, audioClips?, media? })` (App runs it through `withTimelineLength`), so a move across tracks is one undo step. Clip changes always send `media` too, so the uploaded file is saved as `main`.
- With one clip selected, an inspector strip above the tracks sets its volume, and for voice-over/music its fades; for music it also sets the level while speaking. S splits the selected clip (or the caption) at the playhead.
- Wheel scrolls sideways; Ctrl + wheel / pinch zooms at the pointer (native non-passive listener). Alt + ←/→ nudges (App's arrow seek ignores Alt), Ctrl+D duplicates, Ctrl+A selects all, Esc clears.
- Frame strips are made in the browser by seeking a hidden `<video>` per video file (`useFilmstrips`, up to 12 files cached); waveforms come from `GET /api/media-waveform/:file` (`usePeaks`). Both are drawn on one canvas per row covering only the visible part; the drawn scroll position is re-read every render because zooming out can clamp the scroll without a scroll event.

### A9. Footage, pictures, voice-over and music
- **Media tab** (`MediaPanel.tsx`): own files via `POST /api/jobs/:id/media` (ffmpeg reads length/size/sound); Pexels via `GET /api/stock/pexels` and `POST /api/jobs/:id/stock-import` (downloads only from `*.pexels.com`, credit kept). The Pexels key is stored like the Gemini key (`PUT/DELETE /api/app-settings/pexels-api-key`, or `PEXELS_API_KEY` in `.env`).
- **Playback** (`useMediaEngine.tsx`): one hidden player per file; `sync(t, playing)` seeks/plays/pauses each and sets its gain; while playing, the active footage is the clock. Sound goes through one Web Audio graph (per-file gain → speakers and a `MediaStreamDestination`), so clip/layer volumes, fades and ducking are the same in the preview and in Save Video. Pictures are drawn from `Image` objects. Crop, blur areas and framing apply to whichever picture is showing.
- **Transitions** (`clipTimeline.ts`: `cutsOf`, `transitionAt`, `transitionLimit`; drawing in `transitionDraw.ts`): stored on the clip that comes in, only active where two clips touch (within 0.05 s), centred on the cut (half before, half after; at most 2 s and twice the shorter clip). Timing never changes. During a transition the clip that is not playing is shown as a still (its last frame before the cut / first frame after it), grabbed ahead of time by a separate hidden player (`stillFrame`), so it works for the two halves of a split clip too. `renderFrame` draws each side with its framing into a layer canvas and blends them. Splitting a clip drops the transition from the new right half. Timeline: a marker on every cut (click to select the incoming clip), a shaded band for the transition, and Transition in / Length / Use on every cut in the clip inspector.
- **No blank frames**: when play is asked of a player, the clock waits (up to 0.7 s) for it to really start instead of running ahead and forcing a seek; a refused start clears the wait. If a frame is still missing (a seek in progress), the stage draws the last picture again (`lastPicture`).
- **Sound across transitions** (`clipTimeline.ts`: `footageReach`, `footageClipAt`, `crossfadeGainAt`, `footageGainAt`; used by `useMediaEngine.tsx` and `renderSoundMix`): at a cut with a transition into another file, the footage sound crossfades with equal-power curves over the transition's length, centred on the cut. Each clip's sound reaches half the transition past its own end (and before its start, as far as its in point allows), so both are heard at the cut. Same-file neighbours cannot overlap, so they only fade inside their own half; a split clip that continues exactly (same file, in point = previous out point) is left alone. Preview and Save Video use the same functions.
- **Ducking**: music is lowered to `layers.music.duckLevel` (default 25%) while `isSpeakingAt` the captions (padded 0.15 s before / 0.3 s after).
- **Captions from the edit**: when the project is not just its uploaded file, the transcribe route builds `speech-mix.wav` with ffmpeg from the footage's sound and the voice-over at their places (`speechMixPlan`, music left out) and runs the usual pipeline on it. The app saves any waiting edit before it asks for captions.
- Deleting a project deletes every file it uses unless another project uses it (`jobMediaFiles`). Per-file waveforms are cached in `data/waveforms`.

### A10. Bilingual captions
- **Translate** (caption tool row: language menu + Translate, then a Shown/Hidden switch): `CaptionEditorPanel` posts the current lines to `/api/jobs/:id/translate` and merges the reply into the *newest* project by caption id (`mergeTranslations`), setting `style.showTranslation` and `style.translationLanguage`. Once any line has a translation, every expanded line shows an editable translation field. Splitting a line drops the translation of both halves; merging joins them (`mergeCaptionWithNext`).
- **Drawing**: `renderFrame` draws the translation as a smaller (50%) left-to-right second line under the main caption (up to two lines via `wrapTranslation`, within the same 88% width clamp), using the caption's animation pose, alpha, look (outline/neon/box; the box grows to hold it) and the frame clamp; it is never karaoke-highlighted. `drawStylePreview` mirrors it (A5: change both together); the style gallery previews the sample caption's translation.
- **Files**: `.ucs.json` import keeps `translation` (`normaliseImportedProject`). `generateSrtContent(captions, { bilingual: true })` adds the translation line under each Urdu line; the export step's "Two-language file (.srt)" button builds it in the browser. The server's own `captions.srt` stays Urdu only.

### A11. Export presets and batch export
- **Presets** (`exportPresets.ts`, export step "Made for"): TikTok / Instagram Reels / YouTube Shorts (9:16, Fill + blur bars) and YouTube 16:9 (Fit); `presetPatch` sets shape, size, fit and blur bars and resets zoom/pan.
- **Batch** ("Save several sizes at once", ticks from 9:16 / 1:1 / 4:5 / 16:9): `exportRequest.batch` makes `VideoStageCompositor.runBatchExport` apply each ratio (`batchPatch`), wait for the stage to re-render with the new size, run `handleFrameExport(fileName)` (via `frameExportRef`, so it uses the fresh closure) and download `urdu_captioned_video_<ratio>.mp4`; afterwards `framingSnapshot` puts the original shape and framing back. It stops at the first failure or Cancel (`exportOutcomeRef`) and needs the frame-by-frame saver (no real-time fallback). Progress text is prefixed "Video 2 of 3 (1:1): ".

### A12. Layout
- Top bar: project menu, language chip, Projects, Saved, step pills (only from 1540 px wide; "Next: Save video" covers narrower windows), Undo/Redo, Redo captions, Help, ⋯ (Delete project lives in ⋯). "Out of sync?" (`SyncHelper`) is in the caption tool row (`CaptionEditorPanel` `extraTools`).
- Video toolbar: one row, a container query (`@container`, labels from `@2xl`) shows the words only when there is room: frame shape dropdown (`applyAspect`, sets the frame size too), Framing, Auto-reframe, Crop, Blur, Safe Zones, captions-only, snapshot, full screen, Focus view (F; `focusMode`/`onToggleFocus` from App). Nothing floats over the video (the old shape chip and PLAYING badge were removed).
- Motion: `.ucs-fade-in` (editor panel, keyed by tab) and every `[role='dialog']` get a short entrance in `index.css`, off with `prefers-reduced-motion`. The progress view names the language being written (`languageName`).
- Opening splash music: `public/audio/intro.mp3` (original, made by `scripts/make-intro-music.py`, santoor, tanpura, soft tabla and strings in D; the splash lasts 4.0 s, the clapper shuts at 0.52 s, the phrase comes home at 2.92 s), played by `SplashIntro.tsx` and faded with the splash. Works in the desktop app; a normal browser may block it before the first click. Change the splash timing and the script together.
- Header logo (`BrandWordmark`): every 4 s a one-shot Web Animations clap (`transform` only), nothing runs in between; off in hidden windows and with `prefers-reduced-motion`.
- Start-up: the built app shows its first screen in ~0.2 s (measured: `/api/jobs` asked at 0.14 s); the long "Getting your studio ready" spinner is only the dev server compiling.
- The video and the editor split the width 50/50 by default (`STAGE_PCT_DEFAULT`; the divider is remembered in `ucs.layout.stagePct`, double-click resets it).

### A13. In-app updates (desktop app only)
- **Where it shows**: a card at the bottom right (`UpdateNotice.tsx`, mounted in `main.tsx`: "A new version is ready → Update now / Later", then progress, then "Restart & install") and a "Check for updates" line in the ⋯ menu (`BeginnerKit.tsx`, `HelpAndMore`). Both use `useDesktopUpdate` / `updateLabel` in `src/utils/desktopUpdate.ts` (tested). In a browser or the dev server there is no `window.ucsDesktop`, so nothing shows; when the update link is not set up the status is `disabled` and the menu line is hidden.
- **How it works**: `desktop/updater.cjs` (bundled to `dist-server/updater.cjs` by `build:server`; the installer has no `node_modules`) wraps `electron-updater` with `autoDownload = false`. It checks 8 s after start and every 6 h (silent: errors are not shown), or on the menu line (errors are shown). Nothing downloads or installs without the button. IPC is `ucs-update:get|check|download|install` plus the pushed `ucs-update:state`; handlers answer only the app's own page (`http://127.0.0.1:` / `localhost`). Installing uses `quitAndInstall(true, true)` (silent, reopens the app); saved clips live in `%APPDATA%\Husnexa Captionit`, so an update keeps them.
- **Update source**: the `publish` block in `electron-builder.json` (GitHub Releases: `owner` / `repo`). `owner` is `Husnexa` (repo `husnexa-captionit`); if it is ever set back to the placeholder `YOUR-GITHUB-USERNAME`, the updater stays `disabled`. `desktop:exe` passes `--publish never` (it only builds; it never uploads) and writes `dist-desktop/latest.yml` next to the installer.
- **One command**: after committing your changes run `powershell -ExecutionPolicy Bypass -File scripts\release-update.ps1 -Notes "What changed"` (`scripts/release-update.ps1`: run it from a branch: tests, builds, commits the version bump, opens a pull request, waits for CI, fast-forwards `master`, creates the Release with the three files; stops if other changes are uncommitted).
- **To release an update by hand**: raise the version (`npm run desktop:exe` does it), then create a GitHub Release tagged `v<version>` and upload `Husnexa-Captionit-Setup-<version>.exe`, its `.blockmap` and `latest.yml` from `dist-desktop/`. Running copies see it on their next check. The repo must be public (or the app would need a token). Updates only work from an installed app that was built with the real `owner`/`repo`.

### B. Manual Video Aspect Ratio & Framing (`VideoStageCompositor.tsx` & `StyleAndEmojiPanel.tsx`)
- Uploaded videos default to **`original`** (preserving their exact native width & height without forced 9:16 cropping).
- Users can switch at any time between `Original`, `9:16`, `1:1`, `4:5`, and `16:9`.
- Framing controls include **Fit (`contain`)**, **Fill (`cover`)**, **Stretch (`stretch`)**, **Blur Background Bars**, **Zoom (`50%–250%`)**, and **Drag-on-Canvas Panning (`panX`, `panY`)**.
- **Crop** (toolbar): drag a box over the whole picture (Free, 9:16, 4:5, 1:1, 16:9); applied as the `drawImage` source rect before fit/zoom/pan.
- **Blur** (toolbar): whole-video blur plus blur/pixelate areas (box or oval, optional time range); drawn on the picture before effects and captions. **Follow face** (per area): finds faces at 6 fps over the area's time range, starting from the face under the area at the playhead (forwards and backwards), and stores `track`; drawing reads `blurRectAt(region, t)`. Dragging a tracked area shifts its whole track (`moveTrackedRegion`); switching it off keeps the area where it is at the playhead.
- **Auto-reframe** (toolbar button, design in `docs/auto-reframe-plan.md`): `useAutoReframe` samples every footage file's used ranges at 4 fps with the MediaPipe face detector (`faceDetect.ts`, own hidden player, progress + Cancel over the stage), detects cuts (grey + correlation score, refined by bisecting seeks, plus sudden persistent face jumps) and builds a smooth track per file (`buildReframeTrack`: median, lock-still / dead zone, zero-phase easing, speed limit, never easing across a cut). It switches to Fill, resets pan, and picks 9:16 when the frame had the footage's shape. `renderFrame` → `currentVideoBox(srcW, srcH, visual)`: each `Visual` carries `mediaId`/`mediaTime` (engine players, transition stills, and the Save Video `FrameSource`), and `reframedFraming` centres `trackAt(track, mediaTime)` when fit is Fill and the shape differs (`shouldReframe`), clamped so no bare edge shows; the manual pan is added on top as a nudge and the manual zoom still applies. Framing popover: "Follow faces" switch (`reframe.enabled`) and "Clear auto-reframe". Batch export uses the same track for every ratio.
- **Offline face detector**: `@mediapipe/tasks-vision` (Apache-2.0, pinned) is bundled by Vite; only its SIMD WASM pair is shipped, by the `mediapipeWasm` plugin in `vite.config.ts` (served at `/mediapipe/` from `node_modules` in dev, written to `dist/mediapipe/` by the build, ~9.8 MB). The model is `public/models/blaze_face_short_range.tflite`. No CDN, no `FilesetResolver`. The PWA caches both at runtime. `server.ts` answers a missing `.wasm`/`.tflite` with 404, not `index.html`.
- **Caption dragging**: in the default tool, dragging a caption moves only that caption (`caption.posX`/`posY`, its own spot; `captionSpot` in `frameGeometry.ts` falls back to the shared `style.positionX`/`position`). The caption quick-bar (font, size, look, Top/Mid/Bot, alignment, Edit Text, own-spot Reset / Use for all) is a fixed strip under the Play bar, never over the video; it wraps on narrow panels and is hidden only while cropping or drawing blur boxes. Ctrl/Cmd + drag, the quick-bar's Top/Mid/Bot and left/centre/right buttons, and its "Use for all" set the shared spot and clear every caption's own spot (`clearCaptionSpots`); "Reset" sends one caption back. Merging keeps the first line's spot; a split copies it to both halves. Snaps to centre; Shift skips the snap. Each caption is nudged to stay inside the frame (`clampCenter`). Placing captions by hand sets `positionLocked`, so `applyStylePack`/`applyCustomPreset` keep the spot; "Let styles place captions" clears it. Crop/blur boxes and the caption outline are HTML over the canvas, so they never reach the export.
- All framing settings are shared by the live canvas preview and the Save Video export.

### C. Urdu & Punjabi Word Correction Suite (`CaptionEditorPanel.tsx`)
- **Direct RTL Nastaliq Input**: Full line editing with automatic word-token resync (`syncWordsFromText`).
- **Clickable Word Chips**: Click any individual word chip below a caption line to open an inline editor where you can fix that single word or click **"All Lines"** to replace that misspelled word across the entire project.
- **Roman-to-Urdu / Punjabi Transliteration Bar**: Type Roman script (e.g., `kya haal hai`, `tussi kithe ho`) and convert via `/api/transliterate` (Gemini 2.5 Flash) with an instant offline dictionary + phonetic fallback.
- **Urdu / Punjabi Character Pad** (`CHAR_PAD_GROUPS`): 1-click insertion, in four groups: all 46 Urdu letters; vowel marks (zabar, zer, pesh, shad, jazm, khari zabar, tanween, hamza, ulta pesh, khari zer; shown on a dotted circle and written as `\u` escapes in the source); Punjabi/Saraiki letters (`ݨ ڻ ٻ ڄ ݙ ڳ ڵ ۏ`); punctuation and Urdu digits.
- **Find & replace**: bulk word replacement across all lines. Moving every caption earlier/later is the top bar's "Out of sync?" button (`SyncHelper`); subtitle files are imported from the ⋯ menu ("Import subtitles (SRT / VTT)", handled in `App.tsx`).

### D. Canvas Compositor & Browser Video Exporter (`VideoStageCompositor.tsx`)
- Renders the picture of the clip at the playhead (`engine.visualAt`; gaps between clips are black, a project with no picture shows the sample backdrop) + blurred letterbox backdrop + VHS grading (`applyVhsGradingToCanvas`) + RTL Nastaliq caption pill with automatic horizontal width clamping (`maxTextWidth = width * 0.88`) + 5 Hz blinking emoji overlay (`Math.floor(currentTime * 10) % 2 === 0`).
- **Save video (MP4), frame by frame** (`handleFrameExport` in `VideoStageCompositor.tsx`, helpers in `src/utils/exportRender.ts`, routes `/api/render/*` and `/api/media-audio/:file` in `server.ts`): ffmpeg pulls 30 fps JPEG frames out of every footage clip once (`data/tmp/render/<id>`); each frame is drawn with `renderFrame(ctx, t, false, source)` (a `FrameSource` that serves those frames instead of the live players, so transitions, blur, captions and effects match the preview) and encoded by WebCodecs (H.264 Annex B, else VP9/VP8 in IVF; `latencyMode: 'realtime'` so frames come out in order without B-frame reordering; `localStorage['ucs.exportCodec']` forces one for testing); the sound mix is rendered offline (`renderSoundMix`: same gain functions as the preview, every file's sound fetched as WAV from ffmpeg because the browser cannot read every container) and ffmpeg joins them, always re-encoding the picture with libx264 (`veryfast`, CRF 18, yuv420p) so the MP4 has clean timestamps and keyframes and does not freeze in some players (the WebCodecs H.264 used to be copied as is). Never `-shortest` with raw H.264 input, it drops the sound. The 3× real-time speed for a 1080×1350 clip was measured with the old copy; the re-encode makes the final join slower (not re-measured). It works in a hidden window, Cancel cleans up. Falls back to the real-time recorder when it cannot start (no WebCodecs, no ffmpeg, sample backdrop).
- **Clean up voice** (`project.cleanVoice`, switch on the export step): `/api/render/:id/finish` gets `cleanVoice` and runs the whole sound mix through `afftdn` (noise reduction) and `loudnorm` (-16 LUFS) while encoding the AAC track. MP4 only; the real-time recorder ignores it.
- **Real-time recorder** (WebM, transparent overlay, and the fallback): `canvas.captureStream(30)` plus the Web Audio mix (`engine.recordingStream()`) into `.webm`, converted to `.mp4` through `/api/convert-mp4` when asked. The current object URL is released automatically after the download starts.

---

## 6. API Endpoints (`server.ts`)

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/jobs` | List all jobs & environment details |
| `POST` | `/api/jobs` | Upload video (`multipart/form-data`) and create a job |
| `POST` | `/api/jobs/:id/transcribe` | Run Gemini or local Whisper ASR for a job |
| `PUT` | `/api/jobs/:id/captions` | Save the updated `CaptionsProject` & regenerate artifacts |
| `DELETE` | `/api/jobs/:id` | Delete a job and its uploaded media/artifacts from `data/` and `uploads/` |
| `POST` | `/api/system/setup/install-aligner` | Install the MMS aligner (venv + CPU PyTorch + model); progress is in `GET /api/system/setup` → `aligner` |
| `POST` | `/api/system/setup/cancel-aligner` | Cancel a running aligner install (downloaded files are kept) |
| `POST` | `/api/jobs/:id/media` | Upload a video, picture or sound file into a project's library (returns a `MediaItem`) |
| `GET` | `/api/stock/pexels` | Search Pexels videos/photos (`q`, `type`, `orientation`, `page`) |
| `POST` | `/api/jobs/:id/stock-import` | Download a Pexels file into the project (returns a `MediaItem`) |
| `GET` | `/api/media-waveform/:file` | Loudness peaks of any uploaded file (cached) |
| `PUT` / `DELETE` | `/api/app-settings/pexels-api-key` | Save (encrypted, desktop app only) or remove the Pexels key |
| `GET` | `/api/storage` | Saved-clip count, disk use, and clips whose video file is missing |
| `PUT` | `/api/app-settings` | Update `tourSeen` / `clearOnExit` (when `true`, uploaded clips are erased on app quit and next start; default `false`) / `hideSamples` (default `true`: the built-in sample clips are left out of the clip menu; "Try a sample video" on the start screen turns them on) / `customWords` (My words) |
| `POST` | `/api/fonts/upload` | Upload custom `.ttf` / `.otf` / `.woff2` Urdu font |
| `POST` | `/api/transliterate` | Convert Roman Urdu/Punjabi text into Urdu Nastaliq script |
| `POST` | `/api/jobs/:id/translate` | Translate caption lines (`{ language?, lines?: {id,text}[] }`, language from `TRANSLATION_LANGUAGES`, default English; `lines` falls back to the saved captions). Text-only Gemini call via `generateWithFallback` (same quota tracking and daily-limit handling), 40 lines per request. Returns `{ language, translations: {id, translation}[], missing }`; the app merges by id and saves with the project |
| `GET` | `/api/jobs/:id/events` | SSE stream for live job progress updates |
| `GET` | `/api/jobs/:id/download/:file` | Download `captions.json`, `transcript.json` or `captions.srt` |

---

## 7. Suggested Next Tasks for Claude Code

When continuing development in Claude Code, common enhancements include:
1. ~~Smaller installer~~ (checked, not worth it): the installer is ~78 MB, but the app's own files are only ~16 MB of the ~244 MB unpacked; the rest is the Electron runtime (only the `en-US` locale is kept already). asar does not compress, and `"compression": "maximum"` gave the same size, so neither helps; asar would also need `asarUnpack` for the Python scripts.
2. **Reference clips for `npm run eval`** (needs the user's own clips): add 10–20 hand-corrected clips to `eval/clips/` (see `eval/README.md`) and record a baseline before changing the pipeline again.
3. **Start a project from stock footage**: every project begins with an upload today (a voice-over file works as the first upload).
4. **Auto-reframe for wide shots**: BlazeFace short-range misses small faces (far from the camera); those scenes are centred. A full-range model or a person detector could cover them.
5. **Backup remote**: the repository has no git remote; add one (e.g. a private GitHub repo) so the history is not only on this PC.

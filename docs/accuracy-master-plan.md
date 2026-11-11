# Master plan: caption accuracy and app quality

Written 2026-11-11 from a read of the code at commit `7cae6d14` (v1.1.5). Nothing here has been
implemented or measured yet. Line numbers refer to that commit and will drift; search for the quoted
names instead.

## Status (2026-11-11)

All nine phases are implemented and committed. Where the code differs from this plan:

- **Temperature (phase 2):** only Gemini 2.x models run at temperature 0. Gemini 3 models keep their
  default, because Google advises against lowering it for them (it can make them loop).
- **Rescued phrases (phase 6):** confidence is `0.55`, not `0.6`. `upgradeLegacyConfidence` turns
  any `0.6`–`0.7` value into `0.95` when a project loads, which would have marked them as measured.
- **Offline Whisper (phase 5):** rescued (anchored) phrases are not used there; Whisper's own times
  are better than an anchored guess.
- **Phase 8:** `generateWithFallback` reports the model through an `onModel` callback instead of
  returning `{ text, model }`, so the other callers did not change.
- **Not verified:** the offline Whisper path (phases 4–5) could not be run here, because Whisper is
  not installed in the development folder. No accuracy numbers exist yet: `eval/clips/` is empty.

## How to use this plan

- Do the phases in order. Each phase is one commit and leaves the app working.
- After every phase run `npm run lint` and `npm test`. Both must pass.
- New logic goes into small pure modules with tests in `src/__tests__/`. Do not do a big-bang split
  of `server.ts`; move a function out only when a phase touches it.
- Do not change the data shapes in `src/types/studio.ts` except where a phase says so. New fields
  must be optional so saved projects still load.
- Keep all user-facing messages in plain, short English like the existing ones.
- Update `CLAUDE.md` at the end of each phase that changes behaviour it describes.
- Do not bump the version or build the installer; the owner does that.
- Gemini's free tier is small. Never add a second Gemini request per chunk, and count every request
  through the existing `generateWithFallback` (it calls `noteGeminiCall`).

## Decisions already made (defaults; change only if the owner says so)

| Question | Default |
| :--- | :--- |
| Words placed by the new "between neighbours" aligner pass | confidence `0.6`, so they stay flagged "rough timing" |
| Pressing Transcribe on a clip that already has captions | skips the cache and asks the engine again |
| "Recommended" offline model | Large v3 Turbo; Small becomes "faster, lower accuracy" |
| Vocal isolation for music clips (Demucs) | out of scope |

---

## Phase 1: A way to measure accuracy

Goal: one command that says whether a change made captions better or worse.

1. Add `src/utils/accuracyScore.ts` (pure, no Node imports):
   - `normalizeForScoring(text)`: `normalizeUrduText`, then strip punctuation (`۔ ، ؟ ! . , ?`),
     diacritics (U+064B–U+0652, U+0670), and unify `ي→ی`, `ك→ک`, `ه/ة→ہ`.
   - `wordErrorRate(reference: string[], hypothesis: string[])`: Levenshtein over words; return
     `{ wer, substitutions, deletions, insertions, pairs }` where `pairs` lists matched word indices.
   - `timingError(refWords: Word[], hypWords: Word[], pairs)`: mean and 90th-percentile absolute
     difference of `start` for matched words, in seconds.
2. Tests in `src/__tests__/accuracyScore.test.ts`: identical text gives 0, one swapped word in ten
   gives 0.1, punctuation and diacritics are ignored, timing error on shifted words.
3. Add `scripts/eval-accuracy.ts` (run with `tsx`). It talks to a running dev server
   (`http://localhost:3000`):
   - Reads `eval/clips/*.{mp4,mp3,wav}` with a matching `<name>.ref.json` (a `captions.json`
     exported from a hand-corrected project; use its `words`).
   - For each clip: `POST /api/jobs`, `POST /api/jobs/:id/transcribe` with
     `{ asrProvider, language, force: true }`, read the job's words, score, then `DELETE` the job.
   - Flags: `--provider gemini-free|local-whisper`, `--language ur`, `--only <name>`.
   - Prints a table (clip, words, WER, mean timing error, share of words below 0.7 confidence) and
     writes `eval/results/<date>-<provider>.json`.
4. Add `"eval": "tsx scripts/eval-accuracy.ts"` to `package.json`. Add `eval/clips/` and
   `eval/results/` to `.gitignore`; commit `eval/README.md` explaining how to add a clip.

Done when: `npm run eval` prints a table for at least one clip the owner supplies. The owner must
provide the reference clips; if none exist yet, finish the code and tests and move on.

## Phase 2: Fix the Gemini request (the quick wins)

All in `geminiFreeAsrProvider.transcribe` and `generateWithFallback` in `server.ts`.

1. **Deterministic output.** In the `generateWithFallback` call inside `transcribeChunk`, add
   `config: { temperature: 0 }`. Check the installed `@google/genai` docs for the exact field name
   before writing it. Do the same for the Devanagari script-repair request.
2. **Use the language choice.** Add `scriptRulesFor(language)` returning the language sentence and
   rule 1 of the prompt:
   - `ur`, `pa-Arab`, `auto`: current Perso-Arabic wording (keep the Punjabi word examples).
   - `hi`: "Hindi, in Devanagari script". `pa`/`pa-Guru`: "Punjabi, in Gurmukhi script".
   Run the Devanagari repair and every `containsDevanagari` cache check only when the language is
   `ur`, `pa-Arab` or `auto`.
3. **Use the hint.** `opts.promptHint` is passed but never read. Append to the prompt:
   `Context (may help with names; do not copy it into the captions): <hint>` when it is non-empty,
   trimmed to 200 characters. Skip it when the hint looks like a file name (ends in a media
   extension or has no spaces).
4. **Never send a prompt without audio.** In `transcribeChunk`, when a path was given but the file
   is missing or over 19 MB, throw `The audio for this part is too large to send. Check that ffmpeg
   is installed, then try again.` instead of sending the prompt alone. Keep the no-path case only if
   a caller really uses it; otherwise throw there too.
5. **Cut chunks at silences, not at fixed 30 s marks.**
   - The audio-extraction step in `POST /api/jobs/:id/transcribe` already runs `silencedetect` but
     reads only the first silence. Parse every `silence_start` / `silence_end` pair and pass the list
     to the provider as `opts.silences: { start: number; end: number }[]`.
   - New pure module `src/utils/chunkPlan.ts`:
     `planChunks(durationSec, silences, targetSec = 30, minSec = 18, maxSec = 40)` returns
     `{ start, end, cleanCut }[]`. For each cut, pick the midpoint of the silence (at least 0.3 s
     long) nearest to `start + targetSec` within `[start + minSec, start + maxSec]`; mark
     `cleanCut: true`. If there is none, cut at `start + targetSec` with `cleanCut: false`.
     Clips up to 36 s stay a single chunk, as now.
   - When a chunk ends on a cut that is not clean, extract 1.5 s of extra audio at its end.
   - `mergeChunkPhrases(chunks)` in the same module: keep phrases in chunk order; at an unclean cut,
     drop from chunk N any phrase starting after the cut, then remove from the first phrase of chunk
     N+1 its longest leading run of words (up to 6) that equals the tail of chunk N's last phrase;
     drop that phrase if it becomes empty.
   - Replace the `CHUNK_SEC` arithmetic (offsets, failed-part labels, progress) with the plan.
   - Tests: clean cut chosen, fallback cut, duplicate words removed, short clip gives one chunk.
6. **One way to reach ffmpeg.** The chunk extraction and the audio-extraction step call `'ffmpeg'`
   directly; use `process.env.FFMPEG_PATH || 'ffmpeg'` like the rest of the file.
7. **Cache keys.** Add one helper and use it everywhere `transcriptHashCache` is read or written:
   `transcriptCacheKey(hash, { provider, language, timing, extra })` →
   `${hash}:${provider}:${language}:${timing}:v3[:extra]` (`timing` is `mms`, `whisper` or `rough`).
   - Stop reading the bare-hash, `:gemini-v1`, `:aligned-v1` and `:aligned-mms-v2` keys in
     `transcribe`. Keep writing the bare hash at startup only for the existing "backfill duplicate
     uploads with empty captions" step.
   - Add `forgetTranscripts(hash)` that deletes every key starting with the hash, and call it from
     the job-delete route (today it misses the `:aligned-mms-v2` key).
   - Read `req.body.force === true` in the transcribe route and pass `opts.force`; both providers
     skip their cache lookup when it is set. In `src/App.tsx`, send `force: true` when the job
     already has captions.

Done when: tests pass; on a clip longer than 40 s the log shows silence-based cut points; choosing
Hindi with Gemini returns Devanagari; pressing Transcribe twice makes a second Gemini request.

## Phase 3: Give the aligner and Whisper clean audio

Today `mediaForAsr` becomes the 32 kbps `audio.mp3`, and both `runMmsAlign` and `runWhisperWords`
convert that MP3 to WAV.

1. In the audio-extraction step, also write `audio-16k.wav` (`-vn -ac 1 -ar 16000 -c:a pcm_s16le`)
   from the uploaded original, in the same ffmpeg run if practical (two outputs).
2. Pass it as `opts.timingAudioPath`. `runMmsAlign` and `runWhisperWords` already skip conversion
   when given a `.wav`; make `runMmsAlign` do the same and make sure neither deletes a WAV it did
   not create.
3. Gemini chunks: cut them from the WAV (or the original), so each chunk is encoded to MP3 once.
   Raise chunk bitrate to 48 kbps; a 40 s chunk is still far below the 19 MB limit.
4. Delete `audio-16k.wav` when transcription ends (success or failure). It is about 1.9 MB per
   minute and job folders must keep only the files listed in CLAUDE.md §A7.

Done when: no `mms-input-*.wav` re-encode from MP3 happens; job folder has no leftover WAV.

## Phase 4: "My words" list

Names, brands and dialect words the engines keep misspelling.

1. `AppSettings` gains `customWords?: string[]` (max 60 entries, each max 40 characters, trimmed,
   de-duplicated). `GET /api/app-settings` returns it; `PUT /api/app-settings` accepts it.
2. Gemini prompt: when the list is non-empty add
   `These names and words may be spoken; when you hear one, spell it exactly like this: a، b، c`.
3. Whisper: pass the list as a fifth argument file (JSON) to `scripts/whisper_words.py` and append
   it to `initial_prompt`. If the installed faster-whisper supports the `hotwords` argument, pass
   it there too; check with `inspect.signature` so older installs keep working.
4. Cache: put a short hash of the sorted list in the `extra` part of `transcriptCacheKey`.
5. UI: a small "My words" editor (chips plus an input, RTL) in `SystemSetupModal.tsx` or the caption
   panel's tools area. In `CaptionEditorPanel.tsx`, add an "Add to My words" button to the
   word-chip editor next to "All Lines".

Done when: a word added to the list appears in the prompt (log it once at debug level) and
survives an app restart.

## Phase 5: Offline Whisper gets exact timing too

1. In `localWhisperAsrProvider.transcribe`, after building `words`, if `isAlignerReady()`:
   - Group words into phrases with a pure helper `wordsToPhrases(words)` (new phrase after a gap
     over 0.5 s, terminal punctuation, or 6 words).
   - Call `runMmsAlign` with those phrases. For phrases with `ok`, use
     `refineAlignedWords(...)` with confidence `0.95`; otherwise keep Whisper's times at `0.9`.
   - Use `timing: 'mms'` in the cache key in that case.
2. `scripts/whisper_words.py`: no change needed for this, but set `beam_size=5` explicitly and add
   `vad_parameters={"min_silence_duration_ms": 400}` so short pauses do not swallow words.
3. Model labels in `WHISPER_MODELS` (`server.ts`) and `SystemSetupModal.tsx`: Large v3 Turbo is
   "recommended, best for Urdu & Punjabi"; Small is "faster, lower accuracy". Do not change which
   model existing users have selected.
4. Test `wordsToPhrases`.

Done when: an offline transcription with the aligner installed logs `MMS timing: placed N of M`.

## Phase 6: Rescue phrases the aligner rejects

Today a rejected phrase falls back to words spread evenly over Gemini's rough times.

1. In `scripts/mms_align.py`, after `enforce_order`, add `anchor_rejected(results, tokens_of, logp,
   blank)`:
   - Find each run of consecutive rejected phrases that have tokens.
   - Window = from the end of the nearest accepted phrase before the run (or 0) minus 0.2 s, to the
     start of the nearest accepted phrase after it (or the clip end) plus 0.2 s.
   - Skip the run if the window is longer than `MAX_WINDOW_SEC`, or shorter than 0.06 s per letter.
   - Run one `ctc_viterbi` over that window with `[-1] + labels + [-1]`. Accept when every word got
     a span and the mean letter probability is at least `MIN_SCORE`.
   - Write the words and set `"anchored": true` while leaving `"ok": false`.
2. In `server.ts`, add `anchored?: boolean` to `MmsPhraseResult`. When a phrase is not `ok` but is
   `anchored` and has words, use those times through `refineAlignedWords` with confidence `0.6`.
   Only when neither applies use `spreadPhraseWords`.
3. Log `anchored K` next to `placed N of M`.

Done when: on a clip where some phrases were rejected, those captions are still flagged "rough
timing" but their words sit between their neighbours instead of being evenly spread. Compare the
timing column of `npm run eval` before and after if reference clips exist.

## Phase 7: Caption line breaks

In `segmentWordsToCaptions` (`src/utils/urduSegmenter.ts`); update `urduSegmenter.test.ts`.

1. **Do not hide a line while it is still spoken.** Remove the `capMaxDur` truncation; keep the
   minimum-duration rule. A group only exceeds the limit when a single word is held long (singing).
2. **Do not start a line with a trailing particle.** When the break is caused only by the word,
   character or duration limit (not by a pause or end punctuation) and the next word is one of
   `کا کی کے کو سے نے میں پر تک ہے ہیں تھا تھی تھے ہوں گا گی گے دا دی دے نوں توں وچ`, keep that
   one word on the current line (allow one extra word and up to 6 extra characters), then break.
3. Tests for both, in classic and punchy modes.

## Phase 8: Say which model wrote the captions

1. `generateWithFallback` returns `{ text, model }`. Collect the model names used across chunks.
2. `JobRecord` gains optional `asrModel?: string` (the names joined with `, `) and
   `asrLanguage?: string`; set both when transcription succeeds and persist them.
3. In `src/App.tsx`, where the engine note is shown, add one line when any name contains `lite`:
   "Some of this clip was transcribed by a lighter Gemini model because the main one was busy.
   Check the words, or transcribe again later."

## Phase 9: Housekeeping

1. Move the pure ASR helpers that earlier phases touched (`parsePipePhrases`, `spreadPhraseWords`,
   `refineAlignedWords`, `upgradeLegacyConfidence`, `transcriptCacheKey`) into `src/server/asr.ts`
   and import them in `server.ts`. Confirm `npm run build:server` still produces one self-contained
   `dist-server/server.cjs`.
2. Add tests for `parsePipePhrases`, `refineAlignedWords` and `upgradeLegacyConfidence`.
3. Update `CLAUDE.md`: pipeline section (silence-based chunks, language-aware prompt, clean WAV,
   anchored phrases, new cache keys, `force`), "My words", `npm run eval`, new files in the file
   map, and remove finished items from "Suggested Next Tasks".

---

## Things to check by hand at the end

- Short clip (under 36 s) and long clip (over 2 min), Gemini with the aligner installed.
- Same clips with Offline Whisper.
- A clip with music under the voice (no silences: exercises the overlap path).
- A clip with 2+ seconds of silence at the start.
- An old saved project still opens and its "rough timing" flags are unchanged.
- Save Video output matches the preview for one clip.

## Known risks

- **Free quota during testing.** `force: true` and the eval script both spend Gemini requests. Use
  one or two short clips while developing.
- **Overlap de-duplication** can remove a word that is truly repeated across a cut ("نہیں نہیں").
  It only applies at unclean cuts and only to an exact run match; accept this.
- **Temperature 0** can make some models repeat a phrase in a loop on noisy audio. If the eval
  shows this, use `0.2`.
- **Cache key change** means every clip is transcribed again the next time the user presses
  Transcribe. Saved captions are not touched.

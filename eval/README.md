# Caption accuracy check

`npm run eval` transcribes a set of clips you have already corrected by hand and reports how close
the app gets: which words are wrong (WER) and how far off the word times are.

## Add a clip

1. Pick a clip with clean or difficult speech. Include at least one long clip to check drift.
2. Transcribe the speech and mark the audible start and end of each word against the waveform.
   Review ambiguous boundaries before freezing the reference. Fixing only the line or text
   leaves generated word timestamps in the reference.
3. Save its captions: **More (⋯) → Import / export project → Save project file** (`.ucs.json`),
   or the `captions.json` download. Either works.
4. Put the video in `eval/clips/` and the captions next to it as `<same name>.ref.json`:

   ```text
   eval/clips/interview-1.mp4
   eval/clips/interview-1.ref.json
   ```

A good set has 10–20 clips: clear speech, music under the voice, Punjabi, fast talkers, a clip
that starts with silence. Clips and results are not committed (they are in `.gitignore`).

## Run it

Start the app first (`npm run dev`), then in another terminal:

```bash
npm run eval
npm run eval -- --provider local-whisper
npm run eval -- --only interview-1 --language pa-Arab
```

Options: `--provider gemini-free|local-whisper` (default `gemini-free`), `--language`
(`ur` default, also `auto`, `hi`, `pa`, `pa-Arab`, `pa-Guru`), `--only <name>`, `--server <url>`
(default `http://localhost:3000`, or `EVAL_SERVER_URL`).

Each clip is uploaded as a new job (named after the file), transcribed, scored and deleted again.
The table is printed and also saved to `eval/results/<date-time>-<provider>.json`.

## Reading the numbers

| Column | Meaning |
| :--- | :--- |
| WER | Word error rate: (wrong + missing + extra words) ÷ reference words. Lower is better. |
| Sub/Del/Ins | Wrong, missing and extra words. |
| Onset mean / p90 | Absolute start-time error on matched words. The JSON also includes the median. |
| Onset bias | Signed mean start-time error. Positive means late. |
| End p90 | 90th-percentile absolute end-time error. The JSON also includes the median. |
| Coverage | Fraction of reference tokens with matching text and a valid predicted word interval. |
| Rough | Share of words the app itself marked "rough timing" (confidence below 0.7). |

Punctuation, short vowel marks (zer, zabar, pesh) and Arabic vs. Urdu letter forms (ي/ی, ك/ک, ه/ہ)
are ignored, so only real word differences count.

## Things to know

- Gemini runs spend free daily quota: about one request per 30 s of audio, plus retries. Use
  `--only` while developing.
- The script sends `force: true`, so every run transcribes again instead of using a saved
  transcript.
- Gemini 3 models give somewhat different words on every run (they run at their default
  temperature). On one test clip the same setup scored 23 % and then 45 %. Run each setup two or
  three times and compare averages, not single runs. Timing numbers were steady (0.01–0.03 s).
- The results file also lists every mistake with its time (`score.mistakes`), the model that
  answered (`model`) and the captions it wrote (`captions`), so you can see whether the app or the
  reference is wrong.
- The JSON includes timing sources and the bias, p90, and match count for each third of the clip.
  Compare the same language, provider, clips, and reference intervals across runs.

## Check exported sync independently of speech recognition

Use a seven-second fixture with four tone bursts at 1.00–1.10, 1.50–1.65, 4.00–4.30 and
6.00–6.30 seconds. Put the first two words in one line spanning 0.95–1.78 seconds so the line
remains visible during the pause. Enable word highlight and pick a distinct accent colour.
Repeat with a separate voice track that starts at 0.75 seconds with a 0.25-second in-point.
In the voice source, place the four bursts 0.50 seconds earlier to preserve their timeline positions.

In the exported MP4, compare the presentation timestamps of the first highlighted frames against the
decoded audio onsets. Include the audio track's start timestamp when measuring from decoded PCM.
Check the regular frame-by-frame export, Clean up voice, and the real-time fallback. In a disposable
test profile, setting `ucs.exportCodec` in local storage to an unsupported value forces the fallback.
For frame-by-frame 30 fps export, use 33.4 ms as the onset tolerance and check that the caption
highlight stays off in the 400 ms pause. Record real-time fallback results separately.

# Caption accuracy check

`npm run eval` transcribes a set of clips you have already corrected by hand and reports how close
the app gets: which words are wrong (WER) and how far off the word times are.

## Add a clip

1. Pick a clip (15 s to 3 min) and caption it in the app.
2. Fix every wrong word, and fix the timing of any line that is off. This is the reference, so take
   care: every mistake left in it counts against the app.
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
| Timing mean / p90 | How far a correct word's start time is from the reference, on average and for the worst 10 %. |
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

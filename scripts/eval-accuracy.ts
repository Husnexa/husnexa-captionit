/**
 * Measures caption accuracy against hand-corrected reference clips.
 *
 *   npm run eval -- [--provider gemini-free|local-whisper] [--language ur] [--only <name>] [--server <url>]
 *
 * Needs the dev server running (npm run dev). For every clip in eval/clips/ that has a matching
 * <name>.ref.json, it uploads the clip, transcribes it, scores the words against the reference,
 * and deletes the job again. See eval/README.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { scoreTranscript, TranscriptScore } from '../src/utils/accuracyScore.ts';
import { Word } from '../src/types/studio.ts';

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLIPS_DIR = path.join(ROOT, 'eval', 'clips');
const RESULTS_DIR = path.join(ROOT, 'eval', 'results');
const MEDIA_EXT = new Set(['.mp4', '.mov', '.mkv', '.webm', '.mp3', '.wav', '.m4a']);
const PROVIDERS = ['gemini-free', 'local-whisper'] as const;
const LANGUAGES = ['auto', 'ur', 'hi', 'pa', 'pa-Arab', 'pa-Guru'];
const MAX_WAIT_MS = 30 * 60_000;

interface Options {
  provider: (typeof PROVIDERS)[number];
  language: string;
  only?: string;
  server: string;
}

function parseArgs(argv: string[]): Options {
  const opts: Options = { provider: 'gemini-free', language: 'ur', server: process.env.EVAL_SERVER_URL || 'http://localhost:3000' };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (flag === '--provider' && value) {
      if (!PROVIDERS.includes(value as any)) fail(`--provider must be one of: ${PROVIDERS.join(', ')}`);
      opts.provider = value as Options['provider'];
      i++;
    } else if (flag === '--language' && value) {
      if (!LANGUAGES.includes(value)) fail(`--language must be one of: ${LANGUAGES.join(', ')}`);
      opts.language = value;
      i++;
    } else if (flag === '--only' && value) {
      opts.only = value;
      i++;
    } else if (flag === '--server' && value) {
      opts.server = value.replace(/\/+$/, '');
      i++;
    } else if (flag === '--help' || flag === '-h') {
      console.log('Usage: npm run eval -- [--provider gemini-free|local-whisper] [--language ur] [--only <name>] [--server <url>]');
      process.exit(0);
    } else {
      fail(`Unknown option: ${flag}`);
    }
  }
  return opts;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

interface Clip {
  name: string;
  mediaPath: string;
  refPath: string;
}

function findClips(only?: string): Clip[] {
  if (!fs.existsSync(CLIPS_DIR)) fail(`No clips folder. Create ${path.relative(ROOT, CLIPS_DIR)} and add clips (see eval/README.md).`);
  const clips: Clip[] = [];
  const skipped: string[] = [];
  for (const file of fs.readdirSync(CLIPS_DIR).sort()) {
    const ext = path.extname(file).toLowerCase();
    if (!MEDIA_EXT.has(ext)) continue;
    const name = path.basename(file, path.extname(file));
    if (only && name !== only) continue;
    const refPath = path.join(CLIPS_DIR, `${name}.ref.json`);
    if (fs.existsSync(refPath)) clips.push({ name, mediaPath: path.join(CLIPS_DIR, file), refPath });
    else skipped.push(file);
  }
  if (skipped.length) console.warn(`Skipping (no .ref.json): ${skipped.join(', ')}`);
  if (clips.length === 0) fail(only ? `No clip named "${only}" with a .ref.json in eval/clips.` : 'No clips with a .ref.json in eval/clips.');
  return clips;
}

/** Reference words from an exported captions.json, a .ucs.json project file, or a plain Word[]. */
function loadReference(refPath: string): Word[] {
  const raw = JSON.parse(fs.readFileSync(refPath, 'utf8'));
  const project = raw?.project ?? raw;
  // Caption words are what people edit, so prefer them over the project's word list.
  const fromCaptions: Word[] = Array.isArray(project?.captions) ? project.captions.flatMap((c: any) => (Array.isArray(c?.words) ? c.words : [])) : [];
  const list: any[] = Array.isArray(raw) ? raw : fromCaptions.length ? fromCaptions : Array.isArray(project?.words) ? project.words : [];
  const words = list
    .filter((w) => w && typeof w.text === 'string' && w.text.trim())
    .map((w) => ({ text: w.text, start: w.start, end: w.end, confidence: w.confidence }))
    .sort((a, b) => a.start - b.start);
  if (words.length === 0) throw new Error(`${path.basename(refPath)} has no words (expected captions[].words, words[], or a word array).`);
  const invalid = words.find((w) => !Number.isFinite(w.start) || !Number.isFinite(w.end) || w.start < 0 || w.end <= w.start);
  if (invalid) throw new Error(`${path.basename(refPath)} has an invalid word interval for "${invalid.text}".`);
  return words;
}

async function probeDuration(mediaPath: string): Promise<number> {
  const ffprobe = process.env.FFPROBE_PATH || 'ffprobe';
  const { stdout } = await execFileAsync(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mediaPath], { windowsHide: true });
  const duration = Number(stdout.trim());
  if (!Number.isFinite(duration) || duration <= 0) throw new Error(`ffprobe could not read the duration of ${path.basename(mediaPath)}.`);
  return duration;
}

async function api<T = any>(server: string, route: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${server}${route}`, init);
  const body: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error || `${init?.method || 'GET'} ${route} answered HTTP ${res.status}`);
  return body as T;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Starts transcription and waits for it. The request can outlive fetch's own timeout on long
 * offline runs, so the job is also polled; once it has been seen working, going back to "idle"
 * means it failed.
 */
async function transcribe(server: string, jobId: string, opts: Options): Promise<any> {
  let outcome: { job?: any; error?: string } | null = null;
  fetch(`${server}/api/jobs/${jobId}/transcribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ asrProvider: opts.provider, language: opts.language, force: true }),
  })
    .then(async (res) => {
      const body: any = await res.json().catch(() => ({}));
      outcome = res.ok ? { job: body } : { error: body?.error || `HTTP ${res.status}` };
    })
    .catch(() => {
      /* request timed out on our side; keep polling */
    });

  const started = Date.now();
  let seenWorking = false;
  let lastMessage = '';
  while (Date.now() - started < MAX_WAIT_MS) {
    await sleep(2000);
    const settled = outcome as { job?: any; error?: string } | null;
    if (settled?.error) throw new Error(settled.error);
    if (settled?.job) return settled.job;
    const job = await api(server, `/api/jobs/${jobId}`).catch(() => null);
    if (!job) continue;
    if (job.statusMessage && job.statusMessage !== lastMessage) {
      lastMessage = job.statusMessage;
      process.stdout.write(`\r  ${String(lastMessage).slice(0, 100).padEnd(100)}`);
    }
    if (job.status === 'completed' && seenWorking) return job;
    if (job.status !== 'idle' && job.status !== 'completed') seenWorking = true;
    else if (job.status === 'idle' && seenWorking) throw new Error(job.statusMessage || 'Transcription failed.');
  }
  throw new Error(`Transcription did not finish within ${MAX_WAIT_MS / 60_000} minutes.`);
}

interface ClipResult {
  clip: string;
  durationSec?: number;
  referenceWords?: number;
  score?: TranscriptScore;
  statusMessage?: string;
  /** Model(s) that wrote the transcript. */
  model?: string;
  /** The transcript, one line per caption, to read the mistakes in context. */
  captions?: { start: number; end: number; text: string }[];
  error?: string;
}

async function runClip(clip: Clip, opts: Options): Promise<ClipResult> {
  let jobId: string | null = null;
  try {
    const reference = loadReference(clip.refPath);
    const durationSec = await probeDuration(clip.mediaPath);
    const form = new FormData();
    form.append('video', await fs.openAsBlob(clip.mediaPath), path.basename(clip.mediaPath));
    // The file name, like the app does: a file name is never sent to Gemini as a hint.
    form.append('title', path.basename(clip.mediaPath));
    form.append('duration', String(durationSec));
    form.append('asrProvider', opts.provider);
    form.append('language', opts.language);
    form.append('aspect', 'original');
    const created = await api(opts.server, '/api/jobs', { method: 'POST', body: form });
    jobId = created.jobId;
    const job = await transcribe(opts.server, jobId!, opts);
    process.stdout.write('\r'.padEnd(102) + '\r');
    const hypothesis: Word[] = Array.isArray(job?.project?.words) ? job.project.words : [];
    return {
      clip: clip.name,
      durationSec: Number(durationSec.toFixed(2)),
      referenceWords: reference.length,
      score: scoreTranscript(reference, hypothesis, durationSec),
      statusMessage: job?.statusMessage,
      model: job?.asrModel,
      captions: (job?.project?.captions || []).map((c: any) => ({ start: c.start, end: c.end, text: c.text })),
    };
  } catch (err: any) {
    process.stdout.write('\r'.padEnd(102) + '\r');
    return { clip: clip.name, error: String(err?.message || err) };
  } finally {
    if (jobId) await api(opts.server, `/api/jobs/${jobId}`, { method: 'DELETE' }).catch(() => {});
  }
}

const pct = (x: number | null | undefined) => (x == null ? '—' : `${(x * 100).toFixed(1)}%`);
const sec = (x: number | null | undefined) => (x == null ? '—' : `${x.toFixed(2)}s`);

function printTable(results: ClipResult[]): void {
  const rows = [
    ['Clip', 'Words', 'WER', 'Sub/Del/Ins', 'Onset mean', 'Onset bias', 'Onset p90', 'End p90', 'Coverage', 'Rough'],
    ...results.map((r) =>
      r.score
        ? [
            r.clip,
            String(r.referenceWords),
            pct(r.score.wer),
            `${r.score.substitutions}/${r.score.deletions}/${r.score.insertions}`,
            sec(r.score.timing.meanSec),
            sec(r.score.timing.biasSec),
            sec(r.score.timing.p90Sec),
            sec(r.score.timing.offsetP90Sec),
            pct(r.score.timing.coverage),
            pct(r.score.roughShare),
          ]
        : [r.clip, '-', 'error', '', '', '', '', '', '', '']
    ),
  ];
  const widths = rows[0].map((_, c) => Math.max(...rows.map((row) => row[c].length)));
  for (const [i, row] of rows.entries()) {
    console.log(row.map((cell, c) => cell.padEnd(widths[c])).join('  '));
    if (i === 0) console.log(widths.map((w) => '-'.repeat(w)).join('  '));
  }
  for (const r of results) if (r.error) console.log(`\n${r.clip}: ${r.error}`);
}

function summarize(results: ClipResult[]) {
  const scored = results.filter((r) => r.score);
  const refWords = scored.reduce((n, r) => n + r.score!.referenceLength, 0);
  const errors = scored.reduce((n, r) => n + r.score!.substitutions + r.score!.deletions + r.score!.insertions, 0);
  const matched = scored.reduce((n, r) => n + r.score!.timing.matched, 0);
  const timingSum = scored.reduce((n, r) => n + (r.score!.timing.meanSec ?? 0) * r.score!.timing.matched, 0);
  return {
    clips: results.length,
    failed: results.length - scored.length,
    referenceWords: refWords,
    wer: refWords ? Number((errors / refWords).toFixed(3)) : null,
    timingMeanSec: matched ? Number((timingSum / matched).toFixed(3)) : null,
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const clips = findClips(opts.only);
  await api(opts.server, '/api/app-settings').catch(() => fail(`Cannot reach the app at ${opts.server}. Start it with npm run dev first.`));

  console.log(`Evaluating ${clips.length} clip(s) with ${opts.provider}, language ${opts.language}\n`);
  const results: ClipResult[] = [];
  for (const clip of clips) {
    console.log(`→ ${clip.name}`);
    results.push(await runClip(clip, opts));
  }

  console.log('');
  printTable(results);
  const summary = summarize(results);
  console.log(`\nOverall: WER ${pct(summary.wer)} over ${summary.referenceWords} words, timing mean ${sec(summary.timingMeanSec)}${summary.failed ? `, ${summary.failed} clip(s) failed` : ''}`);

  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const outPath = path.join(RESULTS_DIR, `${stamp}-${opts.provider}.json`);
  fs.writeFileSync(outPath, JSON.stringify({ ranAt: new Date().toISOString(), options: opts, summary, results }, null, 2), 'utf8');
  console.log(`Saved ${path.relative(ROOT, outPath)}`);
  if (summary.failed === results.length) process.exit(1);
}

main().catch((err) => fail(String(err?.stack || err)));

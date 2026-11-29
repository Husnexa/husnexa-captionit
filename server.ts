import express from 'express';
import multer from 'multer';
import { alignPhrasesToWhisper, WhisperWord } from './alignment';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { execFile, spawn } from 'child_process';
import { promisify } from 'util';
import dotenv from 'dotenv';
import { GoogleGenAI, Type } from '@google/genai';
import {
  ASPECT_DIMENSIONS,
  AspectRatioPreset,
  AsrProviderId,
  CaptionsProject,
  DEFAULT_RETRO_GRADING,
  EmojiSuggestion,
  JobRecord,
  MediaItem,
  MediaKind,
  RenderStatusEvent,
  Caption,
  Word,
} from './src/types/studio';
import { kindFromName, speechMixPlan } from './src/utils/clipTimeline';
import { applyStylePack, STYLE_PACKS } from './src/utils/stylePacks';
import { buildQuranCorpus, matchQuranLines, type QuranCorpus } from './src/utils/quranMatch';
import {
  clampNonOverlappingCaptions,
  detectSilentGapsForEmojis,
  generateSrtContent,
  normalizeUrduText,
  repairCaptionLeadCutoffs,
  segmentWordsToCaptions,
} from './src/utils/urduSegmenter';
import { createInitialSampleJobs, REFERENCE_PUNJABI_WORDS } from './src/utils/samplePresets';
import { GeminiTimeoutError, geminiCallTimeoutMs, geminiQuotaResetsAt, isGeminiDailyLimitError, quotaDateKey, SlowModels, withGeminiTimeout } from './src/utils/geminiQuota';
import { myWordsTag, sanitizeMyWords } from './src/utils/myWords';
import {
  batchLines,
  mergeTrackTranslations,
  normalizeTargetLanguage,
  normalizeTrackList,
  parseTranslationReply,
  stylePatchForTracks,
  TranslationItem,
} from './src/utils/translation';
import {
  clampTime,
  parsePipePhrases,
  RawPhrase,
  refineAlignedWords,
  spreadPhraseWords,
  transcriptCacheKey,
  upgradeLegacyConfidence,
  wordsToPhrases,
} from './src/server/asr';
import { leadingSilence, loudnessEnvelope, mergeChunkPhrases, parseSilenceLog, planChunks, readWavPcm16, Silence } from './src/utils/chunkPlan';

const envPath = process.env.UCS_ENV_PATH || path.resolve(process.env.UCS_USER_DATA_DIR || process.cwd(), '.env');
dotenv.config({ path: envPath });
// Keep the project-local .env workflow working when the desktop app has no user config yet.
if (process.env.UCS_USER_DATA_DIR && !process.env.GEMINI_API_KEY) {
  dotenv.config({ path: path.resolve(process.cwd(), '.env') });
}
const envGeminiApiKey = process.env.GEMINI_API_KEY?.trim() || '';
const envPexelsApiKey = process.env.PEXELS_API_KEY?.trim() || '';

const execFileAsync = promisify(execFile);
const app = express();
app.use(express.json({ limit: '50mb' }));

const STORAGE_BASE = process.env.UCS_USER_DATA_DIR || process.cwd();
const DATA_ROOT = path.resolve(STORAGE_BASE, 'data', 'jobs');
/** Cached loudness peaks of added media files (kept out of the projects folder). */
const WAVEFORM_CACHE_ROOT = path.resolve(STORAGE_BASE, 'data', 'waveforms');
const UPLOAD_ROOT = path.resolve(STORAGE_BASE, 'data', 'uploads');
const FONT_ROOT = path.resolve(STORAGE_BASE, 'data', 'fonts');
const BUNDLED_FONT_ROOT = path.resolve(process.env.UCS_APP_ROOT || process.cwd(), 'public', 'fonts');
/** Tanzil Quran text + Urdu & English translations (public/quran, kept exactly as downloaded). */
const QURAN_ROOT = path.resolve(process.env.UCS_APP_ROOT || process.cwd(), 'public', 'quran');
let quranCorpus: QuranCorpus | null | undefined;
function loadQuranCorpus(): QuranCorpus | null {
  if (quranCorpus !== undefined) return quranCorpus;
  try {
    const text = fs.readFileSync(path.join(QURAN_ROOT, 'quran-uthmani.txt'), 'utf8');
    let translation = '';
    let translationEn = '';
    try {
      translation = fs.readFileSync(path.join(QURAN_ROOT, 'ur.jalandhry.txt'), 'utf8');
    } catch {}
    try {
      translationEn = fs.readFileSync(path.join(QURAN_ROOT, 'en.sahih.txt'), 'utf8');
    } catch {}
    quranCorpus = buildQuranCorpus(text, translation, translationEn);
    console.log(`Quran text loaded: ${quranCorpus.ayaStart.size} ayahs (Tanzil Project)`);
  } catch (err) {
    console.warn('Quran text (public/quran/quran-uthmani.txt) could not be read:', err);
    quranCorpus = null;
  }
  return quranCorpus;
}
const DEFAULT_URDU_FONT = 'NotoNastaliqUrdu.ttf';
const APP_SETTINGS_PATH = path.resolve(STORAGE_BASE, 'data', 'app-settings.json');
fs.mkdirSync(DATA_ROOT, { recursive: true });
fs.mkdirSync(UPLOAD_ROOT, { recursive: true });
fs.mkdirSync(FONT_ROOT, { recursive: true });
try {
  if (fs.existsSync(BUNDLED_FONT_ROOT)) {
    const bundledFiles = fs.readdirSync(BUNDLED_FONT_ROOT);
    for (const file of bundledFiles) {
      const src = path.join(BUNDLED_FONT_ROOT, file);
      const dst = path.join(FONT_ROOT, file);
      if (!fs.existsSync(dst) && fs.statSync(src).isFile()) {
        fs.copyFileSync(src, dst);
      }
    }
  }
} catch {}

type AppSettings = {
  tourSeen: boolean;
  lastJobId?: string;
  geminiApiKeyEncrypted?: string;
  pexelsApiKeyEncrypted?: string;
  whisperPythonPath?: string;
  whisperModel?: string;
  clearOnExit?: boolean;
  hideSamples?: boolean;
  customWords?: string[];
  geminiUsage?: { date: string; calls: number; limitHitModels?: string[] };
  defaultCredit?: string;
  defaultFont?: string;
  defaultAspect?: AspectRatioPreset;
  theme?: 'light' | 'dark';
};

const VALID_ASPECTS: ReadonlySet<AspectRatioPreset> = new Set(['original', '9:16', '1:1', '4:5', '16:9']);

function isValidAspect(value: unknown): value is AspectRatioPreset {
  return typeof value === 'string' && VALID_ASPECTS.has(value as AspectRatioPreset);
}

function isValidTheme(value: unknown): value is 'light' | 'dark' {
  return value === 'light' || value === 'dark';
}

function sanitizeSettingString(value: unknown, maxLen: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLen).trim() : '';
}
const defaultAppSettings: AppSettings = { tourSeen: process.env.UCS_TOUR_DEFAULT_SEEN === '1' };
let appSettings: AppSettings = { ...defaultAppSettings };
try {
  if (fs.existsSync(APP_SETTINGS_PATH)) {
    appSettings = { ...defaultAppSettings, ...JSON.parse(fs.readFileSync(APP_SETTINGS_PATH, 'utf8')) };
  }
} catch {
  appSettings = { ...defaultAppSettings };
}

const whisperVenvDir = path.resolve(STORAGE_BASE, 'runtime', 'whisper-venv');
const bundledWhisperPython = process.platform === 'win32'
  ? path.join(whisperVenvDir, 'Scripts', 'python.exe')
  : path.join(whisperVenvDir, 'bin', 'python');
if (appSettings.whisperPythonPath && fs.existsSync(appSettings.whisperPythonPath)) {
  process.env.PYTHON_CMD = appSettings.whisperPythonPath;
} else if (fs.existsSync(bundledWhisperPython)) {
  process.env.PYTHON_CMD = bundledWhisperPython;
}

type SetupInstallState = {
  active: boolean;
  stage: string;
  message: string;
  downloadedBytes: number;
  totalBytes: number;
  model?: string;
  error?: string;
};
let setupInstallState: SetupInstallState = {
  active: false,
  stage: 'idle',
  message: '',
  downloadedBytes: 0,
  totalBytes: 0,
};
let setupChild: ReturnType<typeof spawn> | null = null;
let setupPauseRequested = false;

function stopSetupChild(): void {
  try {
    setupChild?.kill();
  } catch {}
}
process.once('exit', stopSetupChild);
process.once('SIGINT', () => {
  stopSetupChild();
  process.exit(0);
});
process.once('SIGTERM', () => {
  stopSetupChild();
  process.exit(0);
});

const whisperHubCacheDir = path.resolve(
  process.env.HF_HOME || path.join(process.env.USERPROFILE || process.env.HOME || STORAGE_BASE, '.cache', 'huggingface'),
  'hub'
);
const WHISPER_MODELS: Record<string, { title: string; bytes: number }> = {
  tiny: { title: 'Tiny (fastest, lower accuracy)', bytes: 76 * 1024 * 1024 },
  small: { title: 'Small (faster, lower accuracy)', bytes: 466 * 1024 * 1024 },
  medium: { title: 'Medium (good accuracy, slower)', bytes: 1.5 * 1024 * 1024 * 1024 },
  'large-v3-turbo': { title: 'Large v3 Turbo (recommended, best for Urdu & Punjabi)', bytes: Math.round(1.55 * 1024 * 1024 * 1024) },
};
// faster-whisper downloads most models from Systran; a few aliases live in other repositories.
const WHISPER_REPO_OVERRIDES: Record<string, string> = {
  'large-v3-turbo': 'mobiuslabsgmbh/faster-whisper-large-v3-turbo',
};
function whisperRepoName(modelName: string): string {
  const safe = modelName.replace(/[^a-zA-Z0-9._/-]/g, '').replace(/^\/+|\/+$/g, '');
  return WHISPER_REPO_OVERRIDES[safe] ?? (safe.includes('/') ? safe : `Systran/faster-whisper-${safe}`);
}
const whisperSetupPauseFile = path.join(STORAGE_BASE, '.whisper-download.pause');
const whisperModelSetupScript = path.resolve(
  process.env.UCS_APP_ROOT || process.cwd(),
  'scripts',
  'whisper_model_setup.py'
);
function selectedWhisperModel(): string {
  const candidate = appSettings.whisperModel || process.env.WHISPER_MODEL || 'small';
  return Object.hasOwn(WHISPER_MODELS, candidate) ? candidate : 'small';
}

function directorySizeBytes(dir: string): number {
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const entryPath = path.join(dir, entry.name);
      if (entry.isDirectory()) total += directorySizeBytes(entryPath);
      else if (entry.isFile() || entry.isSymbolicLink()) total += fs.statSync(entryPath).size;
    }
  } catch {}
  return total;
}

function blobProgressBytes(dir: string): number {
  try {
    // A resumable download may briefly have an old and a new partial of the same
    // blob on disk. Count only the largest partial per blob so progress does not jump.
    let total = 0;
    const partials = new Map<string, number>();
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() && !entry.isSymbolicLink()) continue;
      let size = 0;
      try {
        size = fs.statSync(path.join(dir, entry.name)).size;
      } catch {
        continue;
      }
      if (entry.name.endsWith('.incomplete')) {
        const hash = entry.name.split('.', 1)[0];
        partials.set(hash, Math.max(partials.get(hash) ?? 0, size));
      } else {
        total += size;
      }
    }
    for (const size of partials.values()) total += size;
    return total;
  } catch {
    return 0;
  }
}

function cachedWhisperModelBytes(modelName = selectedWhisperModel()): number {
  const modelCacheDir = path.join(whisperHubCacheDir, `models--${whisperRepoName(modelName).replace('/', '--')}`);
  const blobsBytes = blobProgressBytes(path.join(modelCacheDir, 'blobs'));
  const snapshotBytes = directorySizeBytes(path.join(modelCacheDir, 'snapshots'));
  // Without symlink support Hugging Face keeps the finished files in the snapshot
  // folder. Use the larger side so hard links or copies are never counted twice.
  return Math.max(blobsBytes, snapshotBytes) || directorySizeBytes(modelCacheDir);
}

/** Clears a stale install result after a successful model switch so old errors stop showing. */
function resetSetupInstallState(modelName = selectedWhisperModel()): void {
  setupInstallState = {
    active: false,
    stage: 'idle',
    message: '',
    downloadedBytes: cachedWhisperModelBytes(modelName),
    totalBytes: WHISPER_MODELS[modelName]?.bytes ?? 0,
    model: modelName,
  };
}

function isWhisperModelCached(modelName = selectedWhisperModel()): boolean {
  const safeModelName = modelName.replace(/[^a-zA-Z0-9._/-]/g, '').replace(/^\/+|\/+$/g, '');
  if (!safeModelName) return false;
  const repoName = whisperRepoName(safeModelName);
  const snapshotRoot = path.join(whisperHubCacheDir, `models--${repoName.replace('/', '--')}`, 'snapshots');
  try {
    for (const snapshot of fs.readdirSync(snapshotRoot)) {
      const modelFile = path.join(snapshotRoot, snapshot, 'model.bin');
      if (fs.existsSync(modelFile) && fs.statSync(modelFile).size > 1024 * 1024) return true;
    }
  } catch {}
  return false;
}

async function probePython(candidate: { command: string; args: string[] }): Promise<{ path: string; version: string; fasterWhisper: boolean } | null> {
  try {
    const { stdout: versionOut, stderr: versionErr } = await execFileAsync(
      candidate.command,
      [...candidate.args, '--version'],
      { timeout: 5000, windowsHide: true }
    );
    const version = `${versionOut || versionErr}`.trim().split(/\r?\n/)[0];
    const { stdout: executable } = await execFileAsync(
      candidate.command,
      [...candidate.args, '-c', 'import sys; print(sys.executable)'],
      { timeout: 5000, windowsHide: true }
    );
    let fasterWhisper = false;
    try {
      await execFileAsync(candidate.command, [...candidate.args, '-c', 'import faster_whisper'], {
        timeout: 8000,
        windowsHide: true,
      });
      fasterWhisper = true;
    } catch {}
    return { path: executable.trim().split(/\r?\n/)[0], version, fasterWhisper };
  } catch {
    return null;
  }
}

type PythonCandidate = { command: string; args: string[] };

function pythonCandidates(): PythonCandidate[] {
  const candidates: PythonCandidate[] = [];
  const seen = new Set<string>();
  const add = (candidate: PythonCandidate) => {
    const key = `${candidate.command}\0${candidate.args.join('\0')}`;
    if (!seen.has(key)) {
      seen.add(key);
      candidates.push(candidate);
    }
  };

  const configured = process.env.PYTHON_CMD || appSettings.whisperPythonPath;
  if (configured) add({ command: configured, args: [] });
  if (fs.existsSync(bundledWhisperPython)) add({ command: bundledWhisperPython, args: [] });
  if (process.platform === 'win32') {
    add({ command: 'py', args: ['-3'] });
    add({ command: 'python', args: [] });
    add({ command: 'python3', args: [] });
  } else {
    add({ command: 'python3', args: [] });
    add({ command: 'python', args: [] });
  }
  return candidates;
}

let whisperPythonCache: { candidate: PythonCandidate | null; checkedAt: number } | null = null;
const WHISPER_PYTHON_CACHE_MS = 15_000;

/** Finds a Python executable that can actually import faster-whisper, wherever it is installed. */
async function resolveWhisperPython(): Promise<PythonCandidate | null> {
  if (whisperPythonCache && Date.now() - whisperPythonCache.checkedAt < WHISPER_PYTHON_CACHE_MS) {
    return whisperPythonCache.candidate;
  }
  let found: PythonCandidate | null = null;
  for (const candidate of pythonCandidates()) {
    const probed = await probePython(candidate);
    if (probed?.fasterWhisper) {
      found = candidate;
      break;
    }
  }
  whisperPythonCache = { candidate: found, checkedAt: Date.now() };
  return found;
}

function clearWhisperPythonCache(): void {
  whisperPythonCache = null;
}

// ---------------------------------------------------------------------------------------------
// MMS forced aligner: gives Gemini's (accurate) text exact per-word timings, replacing Whisper
// for timing. Lives in its own Python environment so it never disturbs the Whisper install.
// ---------------------------------------------------------------------------------------------
const ALIGNER_MODEL_BYTES = Math.round(1.27 * 1024 * 1024 * 1024); // model.safetensors only
const ALIGNER_PACKAGES_BYTES = 450 * 1024 * 1024; // CPU PyTorch + transformers, approximate
const alignerRuntimeDir = path.resolve(STORAGE_BASE, 'runtime');
const alignerVenvDir = path.join(alignerRuntimeDir, 'aligner-venv');
const alignerPython = process.platform === 'win32'
  ? path.join(alignerVenvDir, 'Scripts', 'python.exe')
  : path.join(alignerVenvDir, 'bin', 'python');
const alignerHfHome = path.join(alignerRuntimeDir, 'aligner-hf');
const alignerReadyMarker = path.join(alignerRuntimeDir, 'aligner-ready.txt');
const alignerScript = path.resolve(process.env.UCS_APP_ROOT || process.cwd(), 'scripts', 'mms_align.py');
const alignerSetupScript = path.resolve(process.env.UCS_APP_ROOT || process.cwd(), 'scripts', 'mms_align_setup.py');

type AlignerInstallState = {
  active: boolean;
  stage: 'idle' | 'preparing' | 'torch' | 'packages' | 'model' | 'complete' | 'error';
  message: string;
  downloadedBytes: number;
  totalBytes: number;
  error?: string;
};
let alignerInstallState: AlignerInstallState = {
  active: false,
  stage: 'idle',
  message: '',
  downloadedBytes: 0,
  totalBytes: ALIGNER_PACKAGES_BYTES + ALIGNER_MODEL_BYTES,
};
let alignerChild: ReturnType<typeof spawn> | null = null;

function isAlignerReady(): boolean {
  if (process.env.ASR_MMS === 'off') return false;
  return fs.existsSync(alignerPython) && fs.existsSync(alignerReadyMarker) && fs.existsSync(alignerScript);
}

/** A manually downloaded copy of the model (model.safetensors + the small .json files) takes priority over downloading. */
function localAlignerModelDir(): string | null {
  const roots = [STORAGE_BASE, process.env.UCS_APP_ROOT || process.cwd()];
  for (const root of roots) {
    const dir = path.join(root, 'models', 'mms-aligner');
    if (fs.existsSync(path.join(dir, 'model.safetensors')) && fs.existsSync(path.join(dir, 'config.json'))) return dir;
  }
  return null;
}

function alignerEnv(): NodeJS.ProcessEnv {
  const localModel = localAlignerModelDir();
  return {
    ...process.env,
    ...(localModel ? { UCS_ALIGNER_MODEL: localModel } : {}),
    HF_HOME: alignerHfHome,
    HF_HUB_DISABLE_SYMLINKS_WARNING: '1',
    HF_HUB_DISABLE_XET: '1', // plain HTTP downloads resume reliably; Xet can hang on some Windows setups
    TOKENIZERS_PARALLELISM: 'false',
    PYTHONIOENCODING: 'utf-8',
  };
}

/** One phrase from scripts/mms_align.py. "anchored": not trusted, but placed between its trusted neighbours. */
type MmsPhraseResult = { ok: boolean; anchored?: boolean; score: number; words: { text: string; start: number; end: number }[] };

/**
 * Runs scripts/mms_align.py: finds when every word of the given phrases is spoken.
 * Returns one result per phrase (same order), or null when the aligner is unavailable or fails.
 */
async function runMmsAlign(
  audioPath: string,
  phrases: RawPhrase[],
  language: string,
  durationSec: number,
  onStatus?: (message: string, progress: number) => void,
  signal?: AbortSignal
): Promise<MmsPhraseResult[] | null> {
  if (!isAlignerReady() || !fs.existsSync(audioPath) || phrases.length === 0) return null;
  const dir = path.dirname(audioPath);
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  // A WAV from the transcribe route is already 16 kHz mono PCM; anything else is converted.
  const ownWav = !audioPath.toLowerCase().endsWith('.wav');
  const wavPath = ownWav ? path.join(dir, `mms-input-${stamp}.wav`) : audioPath;
  const phrasesPath = path.join(dir, `mms-phrases-${stamp}.json`);
  const outPath = path.join(dir, `mms-words-${stamp}.json`);
  try {
    if (ownWav) {
      await execFileAsync(process.env.FFMPEG_PATH || 'ffmpeg', ['-y', '-i', audioPath, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wavPath], { windowsHide: true });
    }
    fs.writeFileSync(phrasesPath, JSON.stringify(phrases.map((p) => ({ start: p.start, end: p.end, text: p.text }))), 'utf8');
    onStatus?.('Matching every word to the audio for exact timing…', 86);
    await new Promise<void>((resolve, reject) => {
      const child = spawn(alignerPython, [alignerScript, wavPath, phrasesPath, outPath, language], {
        windowsHide: true,
        env: alignerEnv(),
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stderr = '';
      // CPU alignment takes roughly a second or two per second of audio at worst; allow generous headroom.
      const timeoutMs = Math.max(120_000, Math.min(30 * 60_000, durationSec * 6_000));
      const timeout = setTimeout(() => killProcessTree(child), timeoutMs);
      const onAbort = () => killProcessTree(child);
      if (signal) {
        if (signal.aborted) onAbort();
        else signal.addEventListener('abort', onAbort, { once: true });
      }
      const finish = () => {
        clearTimeout(timeout);
        signal?.removeEventListener('abort', onAbort);
      };
      child.stdout.on('data', (chunk: Buffer) => {
        const percent = chunk.toString().match(/PROGRESS:(\d{1,3})/g)?.pop()?.match(/(\d{1,3})/);
        if (percent) onStatus?.(`Matching every word to the audio… ${Math.min(100, Number(percent[1]))}%`, 86 + Math.round(Math.min(100, Number(percent[1])) * 0.1));
      });
      child.stderr.on('data', (chunk: Buffer) => { stderr = (stderr + chunk.toString()).slice(-4000); });
      child.once('error', (err) => { finish(); reject(err); });
      child.once('close', (code) => {
        finish();
        if (code === 0) resolve();
        else reject(new Error(stderr.trim().split(/[\r\n]+/).slice(-3).join(' ') || `The aligner exited with code ${code}.`));
      });
    });
    const parsed = JSON.parse(fs.readFileSync(outPath, 'utf8'));
    return Array.isArray(parsed) && parsed.length === phrases.length ? parsed : null;
  } catch (err: any) {
    console.warn('MMS timing unavailable:', String(err?.message || err).split('\n')[0]);
    return null;
  } finally {
    for (const p of [ownWav ? wavPath : '', phrasesPath, outPath]) {
      if (!p) continue;
      try {
        fs.rmSync(p, { force: true });
      } catch {}
    }
  }
}

function killProcessTree(child: ReturnType<typeof spawn> | null | undefined): void {
  if (!child || child.killed) return;
  try {
    if (process.platform === 'win32' && child.pid) {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    } else {
      child.kill('SIGKILL');
    }
  } catch {}
}

async function getSystemSetupStatus() {
  const candidates = process.env.PYTHON_CMD
    ? [{ command: process.env.PYTHON_CMD, args: [] }]
    : process.platform === 'win32'
      ? [{ command: 'py', args: ['-3'] }, { command: 'python', args: [] }]
      : [{ command: 'python3', args: [] }, { command: 'python', args: [] }];
  let python: Awaited<ReturnType<typeof probePython>> = null;
  for (const candidate of candidates) {
    python = await probePython(candidate);
    if (python) break;
  }
  if (python && fs.existsSync(bundledWhisperPython)) {
    const venv = await probePython({ command: bundledWhisperPython, args: [] });
    if (venv) python = venv;
  }

  let ffmpeg: { installed: boolean; version?: string } = { installed: false };
  try {
    const { stdout, stderr } = await execFileAsync(process.env.FFMPEG_PATH || 'ffmpeg', ['-version'], {
      timeout: 5000,
      windowsHide: true,
    });
    ffmpeg = { installed: true, version: `${stdout || stderr}`.trim().split(/\r?\n/)[0] };
  } catch {}

  const modelName = selectedWhisperModel();
  const modelInfo = WHISPER_MODELS[modelName];
  const cachedModelBytes = cachedWhisperModelBytes(modelName);
  const installModelName = setupInstallState.model;
  if (
    setupInstallState.active &&
    (setupInstallState.stage === 'model' || setupInstallState.stage === 'paused') &&
    installModelName &&
    Object.hasOwn(WHISPER_MODELS, installModelName)
  ) {
    // Keep the active download panel in step with the bytes on disk. The stall
    // watcher only refreshes every 10 seconds, which made progress look frozen.
    const installTotal = WHISPER_MODELS[installModelName].bytes;
    setupInstallState.downloadedBytes = Math.min(cachedWhisperModelBytes(installModelName), installTotal);
    setupInstallState.totalBytes = installTotal;
  }
  let freeDiskBytes: number | undefined;
  try { freeDiskBytes = Number(fs.statfsSync(STORAGE_BASE).bavail) * Number(fs.statfsSync(STORAGE_BASE).bsize); } catch {}
  return {
    geminiApiKeyConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    python: python ? { installed: true, path: python.path, version: python.version } : { installed: false },
    fasterWhisper: { installed: Boolean(python?.fasterWhisper), isolated: python?.path === bundledWhisperPython },
    ffmpeg,
    whisperModel: {
      name: `Whisper ${modelName} (multilingual)`,
      model: modelName,
      options: Object.entries(WHISPER_MODELS).map(([id, info]) => {
        const downloadedBytes = Math.min(cachedWhisperModelBytes(id), info.bytes);
        return {
          id,
          label: info.title,
          totalBytes: info.bytes,
          downloadedBytes,
          cached: isWhisperModelCached(id),
        };
      }),
      cached: isWhisperModelCached(modelName),
      downloadedBytes: Math.min(cachedModelBytes, modelInfo.bytes),
      totalBytes: modelInfo.bytes,
      estimated: true,
    },
    freeDiskBytes,
    install: setupInstallState,
    aligner: {
      ready: isAlignerReady(),
      title: 'Exact word timing (MMS aligner)',
      totalBytes: ALIGNER_PACKAGES_BYTES + ALIGNER_MODEL_BYTES,
      downloadedBytes: isAlignerReady() ? ALIGNER_PACKAGES_BYTES + ALIGNER_MODEL_BYTES : alignerInstallState.downloadedBytes,
      install: alignerInstallState,
    },
  };
}

function getSafeStorage(): any | null {
  const storage = (globalThis as any).ucsSafeStorage;
  return storage && typeof storage.isEncryptionAvailable === 'function' ? storage : null;
}

function secureStorageAvailable(): boolean {
  try {
    return !!getSafeStorage()?.isEncryptionAvailable();
  } catch {
    return false;
  }
}

if (appSettings.geminiApiKeyEncrypted && secureStorageAvailable()) {
  try {
    const storage = getSafeStorage();
    process.env.GEMINI_API_KEY = storage.decryptString(
      Buffer.from(appSettings.geminiApiKeyEncrypted, 'base64')
    );
  } catch (err: any) {
    console.warn('Could not decrypt the saved Gemini API key:', String(err?.message || err));
  }
}

/** The saved "My words" list (names and words the engines should spell this way). */
function myWords(): string[] {
  return sanitizeMyWords(appSettings.customWords);
}

function publicAppSettings() {
  return {
    tourSeen: appSettings.tourSeen,
    geminiApiKeyConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    pexelsApiKeyConfigured: Boolean(process.env.PEXELS_API_KEY?.trim()),
    canSecurelyStoreApiKey: secureStorageAvailable(),
    clearOnExit: appSettings.clearOnExit === true,
    // Sample clips are hidden unless the person turns them on
    hideSamples: appSettings.hideSamples !== false,
    // The project that was open last time (reopened on start; kept on disk so it survives restarts)
    lastJobId: appSettings.lastJobId && jobsMap.has(appSettings.lastJobId) ? appSettings.lastJobId : null,
    customWords: myWords(),
    geminiCallsToday: geminiCallsToday(),
    geminiUsage: geminiUsageSummary(),
    defaultCredit: sanitizeSettingString(appSettings.defaultCredit, 80),
    defaultFont: sanitizeSettingString(appSettings.defaultFont, 80),
    defaultAspect: isValidAspect(appSettings.defaultAspect) ? appSettings.defaultAspect : 'original',
    theme: isValidTheme(appSettings.theme) ? appSettings.theme : 'light',
  };
}

function todaysGeminiUsage(): { calls: number; limitHitModels: string[] } {
  const usage = appSettings.geminiUsage;
  if (usage?.date !== quotaDateKey()) return { calls: 0, limitHitModels: [] };
  return { calls: usage.calls || 0, limitHitModels: usage.limitHitModels || [] };
}

/** How many Gemini requests this app has made today (the free tier has a daily limit). */
function geminiCallsToday(): number {
  return todaysGeminiUsage().calls;
}

function saveGeminiUsage(next: { calls: number; limitHitModels: string[] }): void {
  appSettings.geminiUsage = { date: quotaDateKey(), calls: next.calls, limitHitModels: next.limitHitModels };
  try {
    persistAppSettings();
  } catch {}
}

function noteGeminiCall(): void {
  const usage = todaysGeminiUsage();
  saveGeminiUsage({ ...usage, calls: usage.calls + 1 });
}

/** Remembers that a model said its free daily quota is used up, so it is skipped until the reset. */
function noteGeminiDailyLimit(modelName: string): void {
  const usage = todaysGeminiUsage();
  if (usage.limitHitModels.includes(modelName)) return;
  saveGeminiUsage({ ...usage, limitHitModels: [...usage.limitHitModels, modelName] });
}

/** A new key has its own quota, so forget which models were used up. */
function clearGeminiDailyLimits(): void {
  const usage = todaysGeminiUsage();
  if (usage.limitHitModels.length > 0) saveGeminiUsage({ ...usage, limitHitModels: [] });
}

/** For the app's top bar: today's calls and whether every Gemini model is out of free quota. */
function geminiUsageSummary() {
  const usage = todaysGeminiUsage();
  const models = DEFAULT_GEMINI_MODELS;
  const limitedModels = usage.limitHitModels.filter((m) => models.includes(m));
  return {
    callsToday: usage.calls,
    limitedModels: limitedModels.length,
    totalModels: models.length,
    dailyLimitReached: models.length > 0 && limitedModels.length >= models.length,
    resetsAt: geminiQuotaResetsAt().toISOString(),
  };
}

function geminiDailyLimitMessage(): string {
  const resetsAt = geminiQuotaResetsAt();
  let when = '';
  try {
    when = ` It starts again at ${resetsAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} (midnight in California).`;
  } catch {}
  return `Gemini's free daily limit is used up for today.${when} Until then you can choose Offline Whisper, or use a different Gemini API key.`;
}

function persistAppSettings(): void {
  fs.mkdirSync(path.dirname(APP_SETTINGS_PATH), { recursive: true });
  const tempPath = `${APP_SETTINGS_PATH}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(appSettings, null, 2), 'utf8');
  fs.renameSync(tempPath, APP_SETTINGS_PATH);
}

app.use('/media', express.static(UPLOAD_ROOT));
app.use('/fonts', express.static(FONT_ROOT));
app.use('/fonts', express.static(BUNDLED_FONT_ROOT));

const fontUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, FONT_ROOT),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const base = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9_-]/g, '_');
      cb(null, `${base}${ext}`);
    },
  }),
  limits: { fileSize: 40 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (['.ttf', '.otf', '.woff', '.woff2'].includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Only .ttf, .otf, .woff, and .woff2 fonts are supported'));
    }
  },
});

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_ROOT),
    filename: (_req, file, cb) => {
      const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
      cb(null, `${Date.now()}_${safeName}`);
    },
  }),
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const allowedExtensions = new Set([
      '.mp4', '.mov', '.webm', '.mkv', '.m4v', '.avi',
      '.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac',
    ]);
    const looksLikeMedia =
      allowedExtensions.has(ext) ||
      file.mimetype.startsWith('video/') ||
      file.mimetype.startsWith('audio/');
    if (looksLikeMedia) {
      cb(null, true);
    } else {
      const error = new Error('Please upload a video or audio file (MP4, MOV, WebM, MP3, WAV, and similar).') as Error & { statusCode?: number };
      error.statusCode = 400;
      cb(error);
    }
  },
  limits: { fileSize: 250 * 1024 * 1024 },
});

function getGenAIClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(`Gemini API key is missing. Add GEMINI_API_KEY=your_key to ${envPath}, then restart Husnexa Captionit.`);
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function cleanErrorMessage(err: any): string {
  const raw = err?.message || String(err || 'Unknown error');
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.error?.message) return parsed.error.message;
  } catch {}
  return raw;
}

function getFileSha256(filePath: string): string | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    // Hash in fixed-size chunks so a large video never has to fit in memory at once.
    const hash = crypto.createHash('sha256');
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    const fd = fs.openSync(filePath, 'r');
    try {
      let bytesRead = 0;
      while ((bytesRead = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) {
        hash.update(buffer.subarray(0, bytesRead));
      }
    } finally {
      fs.closeSync(fd);
    }
    return hash.digest('hex');
  } catch {
    return null;
  }
}

const jobsMap = new Map<string, JobRecord>();
const transcriptHashCache = new Map<string, Word[]>();
/** Quran mode: the verses (with translation and reference) behind a cached transcript, under the same key. */
const transcriptPhraseCache = new Map<string, RawPhrase[]>();

/** Forgets every saved transcript of one file. */
function forgetTranscripts(hash: string): void {
  for (const key of [...transcriptHashCache.keys()]) {
    if (key === hash || key.startsWith(`${hash}:`)) transcriptHashCache.delete(key);
  }
  for (const key of [...transcriptPhraseCache.keys()]) {
    if (key === hash || key.startsWith(`${hash}:`)) transcriptPhraseCache.delete(key);
  }
}

const sseClients = new Map<string, Set<express.Response>>();

function sanitizeJobOutputs(job: JobRecord): void {
  if (!job.outputs) return;
  const jobDir = path.join(DATA_ROOT, job.id);
  const outputFiles: Record<keyof NonNullable<JobRecord['outputs']>, string[]> = {
    srt: ['captions.srt'],
  };
  // Older versions also listed Hyperframes renders here; those files are no longer offered.
  for (const key of Object.keys(job.outputs)) {
    if (!(key in outputFiles)) delete (job.outputs as Record<string, unknown>)[key];
  }
  for (const key of Object.keys(outputFiles) as (keyof typeof outputFiles)[]) {
    if (!fs.existsSync(path.join(jobDir, ...outputFiles[key]))) delete job.outputs[key];
  }
}

/** Writes via a temp file + rename so a crash or power cut can never leave a half-written project. */
function writeFileAtomic(filePath: string, content: string): void {
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, content, 'utf-8');
  fs.renameSync(tmp, filePath);
}

function persistJobFiles(job: JobRecord): void {
  const jobDir = path.join(DATA_ROOT, job.id);
  fs.mkdirSync(jobDir, { recursive: true });
  writeFileAtomic(path.join(jobDir, 'job.meta.json'), JSON.stringify(job, null, 2));
  writeFileAtomic(path.join(jobDir, 'captions.json'), JSON.stringify(job.project, null, 2));
  fs.writeFileSync(path.join(jobDir, 'transcript.json'), JSON.stringify(job.project.words, null, 2), 'utf-8');
  fs.writeFileSync(path.join(jobDir, 'captions.srt'), generateSrtContent(job.project.captions, { style: job.project.style }), 'utf-8');
}

/** Temporary lossless audio written for one transcription run (see POST /api/jobs/:id/transcribe). */
const TIMING_WAV_NAME = 'audio-16k.wav';

/** Deletes the temporary transcription audio left behind if the app closed mid-transcription. */
function removeStaleTimingAudio(job: JobRecord): void {
  try {
    fs.rmSync(path.join(DATA_ROOT, job.id, TIMING_WAV_NAME), { force: true });
  } catch {}
}

function loadExistingJobsFromDisk(): void {
  for (const sampleJob of createInitialSampleJobs()) {
    jobsMap.set(sampleJob.id, sampleJob);
    persistJobFiles(sampleJob);
    removeStaleTimingAudio(sampleJob);
  }

  try {
    const entries = fs.readdirSync(DATA_ROOT, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const jobId = entry.name;
      if (jobsMap.has(jobId)) continue;

      const metaPath = path.join(DATA_ROOT, jobId, 'job.meta.json');
      const captionsPath = path.join(DATA_ROOT, jobId, 'captions.json');

      let loadedJob: JobRecord | null = null;
      if (fs.existsSync(metaPath)) {
        try {
          loadedJob = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as JobRecord;
        } catch {}
      }

      if (!loadedJob && fs.existsSync(captionsPath)) {
        try {
          const project = JSON.parse(fs.readFileSync(captionsPath, 'utf-8')) as CaptionsProject;
          const cleanTitle = (project.video?.file || jobId).replace(/^\d+_/, '');
          loadedJob = {
            id: jobId,
            title: cleanTitle,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            status: project.captions?.length > 0 ? 'completed' : 'idle',
            progress: project.captions?.length > 0 ? 100 : 0,
            statusMessage:
              project.captions?.length > 0
                ? `Loaded ${project.captions.length} Urdu captions`
                : 'Ready to transcribe',
            asrProvider: 'gemini-free',
            windowsShortPath: `C:\\ucs\\jobs\\${jobId}`,
            project,
          };
        } catch {}
      }

      if (loadedJob) {
        sanitizeJobOutputs(loadedJob);
        // Saved by older versions for the removed HTML export.
        const legacy = loadedJob as JobRecord & { checkResult?: unknown };
        if (legacy.checkResult !== undefined) {
          delete legacy.checkResult;
          try {
            persistJobFiles(loadedJob);
          } catch {}
        }
        removeStaleTimingAudio(loadedJob);
        if (loadedJob.project) {
          const confidenceChanged = upgradeLegacyConfidence(loadedJob.project);
          const captions = loadedJob.project.captions;
          const repaired = Array.isArray(captions) ? repairCaptionLeadCutoffs(captions) : captions;
          if (confidenceChanged || repaired !== captions) {
            loadedJob.project.captions = repaired;
            try {
              persistJobFiles(loadedJob);
            } catch {}
          }
        }
        if (!loadedJob.sampleType && loadedJob.project?.video && !loadedJob.project.video.nativeWidth) {
          loadedJob.project.video.nativeWidth = 1280;
          loadedJob.project.video.nativeHeight = 720;
          loadedJob.project.video.width = 1280;
          loadedJob.project.video.height = 720;
          loadedJob.project.video.aspect = 'original';
          loadedJob.project.video.fitMode = 'contain';
          loadedJob.project.video.blurPadding = true;
          loadedJob.project.video.zoom = 1;
          loadedJob.project.video.panX = 0;
          loadedJob.project.video.panY = 0;
          persistJobFiles(loadedJob);
        }
        jobsMap.set(loadedJob.id, loadedJob);
        // Index any non-empty word transcript by the video file's SHA-256 hash
        if (loadedJob.project?.words?.length > 0 && loadedJob.project?.video?.file) {
          const mediaPath = path.join(UPLOAD_ROOT, loadedJob.project.video.file);
          const hash = getFileSha256(mediaPath);
          if (hash && !containsDevanagari(loadedJob.project.words.map((word) => word.text).join(' '))) {
            transcriptHashCache.set(hash, loadedJob.project.words);
          }
        }
      }
    }

    // Backfill any identical uploaded files (e.g. duplicate Sample.mp4 uploads) that had empty captions due to 503
    for (const job of jobsMap.values()) {
      if (job.project.captions.length === 0 && job.project.video?.file) {
        const mediaPath = path.join(UPLOAD_ROOT, job.project.video.file);
        const hash = getFileSha256(mediaPath);
        const cachedWords = hash ? transcriptHashCache.get(hash) : undefined;
        if (cachedWords && cachedWords.length > 0 && !containsDevanagari(cachedWords.map((word) => word.text).join(' '))) {
          job.project.words = cachedWords;
          job.project.captions = segmentWordsToCaptions(cachedWords, job.project.video.duration);
          job.project.emojiSegments = detectSilentGapsForEmojis(
            job.project.captions,
            job.project.video.duration,
            job.project.style.emojis
          );
          job.status = 'completed';
          job.progress = 100;
          job.statusMessage = `Created ${job.project.captions.length} Urdu captions (${cachedWords.length} words)`;
          persistJobFiles(job);
        }
      }
    }
  } catch {}
}

export function clearDesktopSessionData(): void {
  // Projects are kept between sessions unless the person opted in to clearing them on exit.
  if (appSettings.clearOnExit !== true) return;
  const sampleIds = new Set(createInitialSampleJobs().map((job) => job.id));
  try {
    for (const entry of fs.readdirSync(DATA_ROOT, { withFileTypes: true })) {
      if (entry.isDirectory() && !sampleIds.has(entry.name)) {
        fs.rmSync(path.join(DATA_ROOT, entry.name), { recursive: true, force: true });
      }
    }
    for (const entry of fs.readdirSync(UPLOAD_ROOT, { withFileTypes: true })) {
      fs.rmSync(path.join(UPLOAD_ROOT, entry.name), { recursive: true, force: true });
    }
    fs.rmSync(WAVEFORM_CACHE_ROOT, { recursive: true, force: true });
  } catch (err: any) {
    console.warn('Could not clear the previous desktop session:', String(err?.message || err));
  }
  for (const [id, job] of jobsMap) {
    if (!job.sampleType) jobsMap.delete(id);
  }
  transcriptHashCache.clear();
}

if (process.env.UCS_SESSION_ONLY === '1') clearDesktopSessionData();
loadExistingJobsFromDisk();

function broadcastJobEvent(event: RenderStatusEvent): void {
  const clients = sseClients.get(event.jobId);
  if (!clients) return;
  const payload = `data: ${JSON.stringify(event)}\n\n`;
  for (const res of clients) {
    res.write(payload);
  }
}

function containsDevanagari(text: string): boolean {
  return /[\u0900-\u097F]/u.test(text);
}

/**
 * Asks local Whisper (scripts/whisper_words.py) when each word is spoken. Only the times are used.
 * Returns null when Python / faster-whisper is not installed or anything goes wrong.
 */
async function runWhisperWords(
  audioPath: string,
  language = 'ur',
  onStatus?: (message: string, progress: number) => void,
  pythonOverride?: PythonCandidate,
  signal?: AbortSignal
): Promise<(WhisperWord & { text?: string })[] | null> {
  if (process.env.ASR_WHISPER === 'off') return null;
  const appRoot = process.env.UCS_APP_ROOT || process.cwd();
  const script = path.resolve(appRoot, 'scripts', 'whisper_words.py');
  if (!fs.existsSync(script)) {
    if (onStatus) throw new Error('The local Whisper helper is missing from this installation. Reinstall the app update and try again.');
    console.warn(`Whisper timing unavailable: helper script not found at ${script}`);
    return null;
  }
  if (!fs.existsSync(audioPath)) return null;
  const python = pythonOverride ?? (await resolveWhisperPython());
  if (!python) {
    if (onStatus) {
      throw new Error('Python with faster-whisper was not found. Open More → System setup and install Whisper first.');
    }
    console.warn('Whisper timing unavailable: Python with faster-whisper was not found.');
    return null;
  }
  const dir = path.dirname(audioPath);
  const wavPath = audioPath.toLowerCase().endsWith('.wav') ? audioPath : path.join(dir, 'whisper-input.wav');
  const outPath = path.join(dir, 'whisper-words.json');
  const wordsPath = path.join(dir, 'whisper-my-words.json');
  try {
    if (wavPath !== audioPath) {
      await execFileAsync(process.env.FFMPEG_PATH || 'ffmpeg', ['-y', '-i', audioPath, '-vn', '-ac', '1', '-ar', '16000', wavPath]);
    }
    fs.writeFileSync(wordsPath, JSON.stringify(myWords()), 'utf8');
    onStatus?.('Loading the local Whisper model. The first run can take a few minutes.', 58);
    await new Promise<void>((resolve, reject) => {
      const child = spawn(python.command, [...python.args, script, wavPath, outPath, selectedWhisperModel(), language, wordsPath], {
        windowsHide: true,
        env: process.env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stderr = '';
      const timeout = setTimeout(() => killProcessTree(child), Math.max(60_000, Number(process.env.WHISPER_TIMEOUT_MS) || 20 * 60_000));
      const onAbort = () => killProcessTree(child);
      if (signal) {
        if (signal.aborted) onAbort();
        else signal.addEventListener('abort', onAbort, { once: true });
      }
      const finish = () => {
        clearTimeout(timeout);
        signal?.removeEventListener('abort', onAbort);
      };
      child.stdout.on('data', (chunk: Buffer) => {
        const message = chunk.toString().trim();
        if (message.includes('Transcribing audio')) onStatus?.('Whisper model loaded. Recognizing speech and word timings on this computer…', 68);
        if (message.includes('retrying without the filter')) onStatus?.('Checking again without voice filtering so sung or quiet vocals are not missed…', 75);
        const percent = message.match(/PROGRESS:(\d{1,3})/);
        if (percent) {
          const fraction = Math.min(100, Number(percent[1])) / 100;
          onStatus?.(`Recognizing speech locally… ${Math.round(fraction * 100)}% of the audio processed.`, 68 + Math.round(fraction * 14));
        }
      });
      child.stderr.on('data', (chunk: Buffer) => { stderr = (stderr + chunk.toString()).slice(-4000); });
      child.once('error', (err) => { finish(); reject(err); });
      child.once('close', (code) => {
        finish();
        if (code === 0) resolve();
        else reject(new Error(stderr.trim().split(/[\r\n]+/).slice(-3).join(' ') || (code === null ? 'Whisper took too long and was stopped.' : `Whisper exited with code ${code}.`)));
      });
    });
    const parsed = JSON.parse(fs.readFileSync(outPath, 'utf8'));
    onStatus?.('Whisper finished listening. Building caption lines from its word timings.', 82);
    return Array.isArray(parsed) ? parsed : null;
  } catch (err: any) {
    console.warn('Whisper timing unavailable:', String(err?.message || err).split('\n')[0]);
    if (onStatus) {
      const detail = String(err?.message || '').split(/[\r\n]+/).filter(Boolean).slice(-1)[0];
      throw new Error(detail ? `Whisper could not process this audio: ${detail}` : 'Whisper could not process this audio. Check the model installation and try again.');
    }
    return null;
  } finally {
    for (const p of [outPath, wordsPath, wavPath !== audioPath ? wavPath : '']) {
      if (p) {
        try {
          fs.rmSync(p, { force: true });
        } catch {}
      }
    }
  }
}

/**
 * Parses compact pipe-delimited lines ("start|end|urdu phrase") OR JSON arrays OR plain Urdu text into Word[]
 */
function parseWordsOutput(rawText: string, durationSec: number): Word[] {
  const cleaned = rawText
    .replace(/^```[a-z]*\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  // 1. Check for compact pipe format: start|end|urdu text
  const pipeLines = cleaned
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => /^\d+(\.\d+)?\s*\|\s*\d+(\.\d+)?\s*\|/.test(l));

  if (pipeLines.length > 0) {
    const extractedWords: Word[] = [];
    for (const line of pipeLines) {
      const [startStr, endStr, ...rest] = line.split('|');
      const segStart = Math.max(0, parseFloat(startStr) || 0);
      const segEnd = Math.min(durationSec, Math.max(segStart + 0.3, parseFloat(endStr) || segStart + 1.5));
      const phrase = normalizeUrduText(rest.join('|'));
      const tokens = phrase.split(/\s+/).filter(Boolean);
      if (tokens.length === 0) continue;

      const step = (segEnd - segStart) / tokens.length;
      tokens.forEach((tok, idx) => {
        const wStart = segStart + idx * step;
        const wEnd = wStart + Math.max(0.15, step * 0.92);
        extractedWords.push({
          text: tok,
          start: Number(wStart.toFixed(2)),
          end: Number(wEnd.toFixed(2)),
          confidence: 0.5, // rough timing
        });
      });
    }
    if (extractedWords.length > 0) return extractedWords;
  }

  // 2. Check for JSON array
  const jsonMatch = cleaned.match(/\[[\s\S]*\]/);
  if (jsonMatch) {
    try {
      const arr = JSON.parse(jsonMatch[0]);
      if (Array.isArray(arr) && arr.length > 0) {
        const mapped = arr
          .map((w: any) => ({
            text: normalizeUrduText(String(w.text || w.word || '')),
            start: Number(Number(w.start ?? 0).toFixed(2)),
            end: Number(Number(w.end ?? 0.5).toFixed(2)),
            confidence: 0.5, // Gemini's own times: rough until measured
          }))
          .filter((w) => w.text.length > 0);
        if (mapped.length > 0) return mapped;
      }
    } catch {}
  }

  // 3. Plain Urdu text fallback
  const tokens = normalizeUrduText(cleaned)
    .split(/\s+/)
    .filter((tok) => tok.length > 0 && !/^[a-zA-Z0-9_:[\]{}",.|]+$/.test(tok));

  if (tokens.length > 0) {
    const startOffset = 0.6;
    const usableDur = Math.max(2.0, durationSec - 1.2);
    const step = usableDur / tokens.length;

    return tokens.map((tok, i) => ({
      text: tok,
      start: Number((startOffset + i * step).toFixed(2)),
      end: Number((startOffset + (i + 0.9) * step).toFixed(2)),
      confidence: 0.5, // spread evenly across the clip: rough
    }));
  }

  return [];
}

const DEFAULT_GEMINI_MODELS = [
  ...(process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL] : []),
  // Google retires models for new keys (2.5 is already gone for some), so list newest first and
  // keep the older ones only as last resorts for keys that can still use them.
  'gemini-3.5-flash',
  'gemini-flash-latest',
  'gemini-3.5-flash-lite',
  'gemini-3.7-flash',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
];

/** What the transcription prompt asks for, per language choice. */
/** Arabic modes write Arabic with full Tashkeel and an Urdu translation per line (see the transcribe route). */
function isArabicVerseMode(language: string): boolean {
  return language === 'quran' || language === 'ar-dua';
}

function scriptRulesFor(language: string): {
  spoken: string;
  script: string;
  example: string;
  urduScript: boolean;
  /** Arabic modes: one line per verse/phrase in this format instead of "start|end|phrase". */
  verseFormat?: { unit: string; format: string };
} {
  if (language === 'ar-dua') {
    return {
      spoken: 'recited Arabic (a dua, dhikr, naat, nasheed or hadith; عربی دعا)',
      script:
        'This audio is Arabic recitation such as a dua, dhikr, naat, nasheed or hadith; it is NOT necessarily from the Quran. Write exactly the Arabic words that are heard, in Arabic script with full Tashkeel (اعراب: فتحة، ضمة، كسرة، شدة، سكون، تنوين). Do not add Quran verse markers (۝), Surah names or any reference, and do not replace what is heard with a text you know. When a line is repeated, write it again each time it is heard. Give a simple Urdu translation (ترجمہ) of each line.',
      example:
        '0.4|3.6|اللَّهُمَّ إِنَّكَ عَفُوٌّ تُحِبُّ الْعَفْوَ فَاعْفُ عَنَّا|اے اللہ! تو معاف کرنے والا ہے، معافی کو پسند کرتا ہے، پس ہمیں معاف فرما\n4.1|6.8|سُبْحَانَ اللَّهِ وَبِحَمْدِهِ|اللہ پاک ہے اور اسی کی تعریف ہے',
      urduScript: false,
      verseFormat: { unit: 'phrase as it is recited', format: 'start_seconds|end_seconds|Arabic_With_Tashkeel|Urdu_Translation' },
    };
  }
  if (language === 'quran') {
    return {
      spoken: 'recited Quranic Arabic (تلاوتِ قرآن)',
      script:
        'This audio is a Quran recitation (تلاوتِ قرآن). Write exactly the Arabic words that are heard (vowel marks optional) and, for each line, the Surah and Ayah number as "surah:ayah" (for example 2:255). The app replaces your Arabic with the verified Quran text, so write what is recited, not a text you remember. If a part is NOT from the Quran (the isti\'adha, a dua, a hadith, a naat or speech), still write it and give a short Urdu translation, but leave the reference EMPTY. Never guess a Surah or Ayah you are not sure of: leave it empty instead. Give the Bismillah its own line.',
      example:
        '0.3|3.9|أَعُوذُ بِاللَّهِ مِنَ الشَّيْطَانِ الرَّجِيمِ|میں شیطان مردود سے اللہ کی پناہ مانگتا ہوں|\n4.2|7.6|بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ|شروع اللہ کے نام سے|1:1\n8.0|11.4|الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ|سب تعریفیں اللہ کے لیے ہیں|1:2',
      urduScript: false,
      verseFormat: {
        unit: 'Ayah (split a very long Ayah at a natural pause; a split part keeps the same reference)',
        format: 'start_seconds|end_seconds|Arabic_As_Heard|Urdu_Translation|surah:ayah (empty when not from the Quran)',
      },
    };
  }
  if (language === 'en') {
    return {
      spoken: 'spoken or sung English',
      script: 'Write strictly in standard English (Latin script) with natural punctuation.',
      example: '0.6|2.1|How are you doing today?\n2.4|4.2|I am doing great, thanks!',
      urduScript: false,
    };
  }
  if (language === 'hi') {
    return {
      spoken: 'spoken or sung Hindi',
      script: 'Write strictly in Devanagari script.',
      example: '0.6|2.1|आप कैसे हैं\n2.4|4.2|मैं ठीक हूँ',
      urduScript: false,
    };
  }
  if (language === 'pa' || language === 'pa-Guru') {
    return {
      spoken: 'spoken or sung Punjabi',
      script: 'Write strictly in Gurmukhi script.',
      example: '0.6|2.1|ਤੁਸੀਂ ਕਿੱਥੇ ਹੋ\n2.4|4.2|ਮੈਂ ਘਰ ਹਾਂ',
      urduScript: false,
    };
  }
  return {
    spoken: 'spoken or sung Urdu / Punjabi',
    script: 'Write strictly in Perso-Arabic Urdu (Nastaliq) script. Preserve Punjabi words (تسی، ایڈی، اودے، ویکھ، گئیاں، ملنگ) in Urdu script.',
    example: '0.6|2.1|تسی شعر سنایا نا۔\n2.4|4.2|ایڈی وی او سونی نہیں',
    urduScript: true,
  };
}

/** Whisper's language code for the app's language choice (Shahmukhi Punjabi is written like Urdu). */
function whisperLanguage(language: string): string {
  if (isArabicVerseMode(language)) return 'ar';
  return language === 'pa-Arab' ? 'ur' : language === 'pa-Guru' ? 'pa' : language;
}

/** The clip's title as prompt context, or nothing when it is just a file name. */
function usefulPromptHint(hint: string | undefined): string {
  const text = String(hint || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text || !text.includes(' ')) return '';
  if (/\.(mp4|mov|m4v|mkv|webm|avi|mp3|wav|m4a|aac|ogg|flac)$/i.test(text)) return '';
  return text.slice(0, 200);
}

/**
 * Generation settings for transcription. Older (2.x) models get temperature 0 for steady output.
 * Gemini 3 models are left at their default: Google advises against lowering their temperature,
 * which can make them loop.
 */
function transcriptionConfig(modelName: string): { temperature?: number } {
  return /^gemini-2\./.test(modelName) ? { temperature: 0 } : {};
}

/** Models that just took too long to answer; skipped for a few minutes (see geminiCallTimeoutMs). */
const slowGeminiModels = new SlowModels();

function geminiTooSlowMessage(): string {
  return "Gemini is very slow right now (Google's servers are busy). Try again in a few minutes, or use Offline Whisper.";
}

/**
 * Resilient multi-model caller with exponential backoff across all available free Gemini models.
 * Each request has a time limit (`timeoutMs`); a model that runs past it is left for the next one.
 */
async function generateWithFallback(
  models: string[],
  buildParams: (modelName: string) => any,
  /** Told which model gave the answer (models fall back when one is busy or used up). */
  onModel?: (modelName: string) => void,
  timeoutMs = geminiCallTimeoutMs()
): Promise<string> {
  const ai = getGenAIClient();
  let lastError: any = null;
  // Models that already said their free daily quota is used up are skipped until it resets.
  const usedUp = new Set(todaysGeminiUsage().limitHitModels);
  const notUsedUp = models.filter((m) => !usedUp.has(m));
  if (models.length > 0 && notUsedUp.length === 0) throw new Error(geminiDailyLimitMessage());
  // Models that just ran out of time are skipped for a few minutes, so the other parts of a clip
  // do not wait on them again.
  const available = notUsedUp.filter((m) => !slowGeminiModels.isSlow(m));
  if (available.length === 0) throw new Error(geminiTooSlowMessage());
  let dailyLimitHits = 0;
  let timeouts = 0;

  for (const modelName of available) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const params = buildParams(modelName);
        noteGeminiCall();
        const resp = await withGeminiTimeout(modelName, timeoutMs, (abortSignal) =>
          ai.models.generateContent({ ...params, config: { ...(params.config || {}), abortSignal } })
        );
        if (resp.text && resp.text.trim().length > 0) {
          slowGeminiModels.markOk(modelName);
          onModel?.(modelName);
          return resp.text.trim();
        }
      } catch (err: any) {
        lastError = err;
        if (err instanceof GeminiTimeoutError) {
          console.warn(`Gemini: ${err.message} Trying the next model.`);
          slowGeminiModels.markSlow(modelName);
          timeouts++;
          break;
        }
        if (isGeminiDailyLimitError(err)) {
          noteGeminiDailyLimit(modelName);
          dailyLimitHits++;
          break;
        }
        const msg = cleanErrorMessage(err).toLowerCase();
        // If daily quota or model unavailability is hit, retry is pointless—advance to next model immediately
        const isExhaustedOrNotFound =
          msg.includes('quota') ||
          msg.includes('per day limit') ||
          msg.includes('limit: 20') ||
          msg.includes('not found') ||
          msg.includes('no longer available');
        if (
          !isExhaustedOrNotFound &&
          (msg.includes('high demand') ||
            msg.includes('overloaded') ||
            msg.includes('503') ||
            msg.includes('429') ||
            msg.includes('unavailable'))
        ) {
          await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
          continue;
        }
        break;
      }
    }
  }

  // Every model we tried is out of free quota for today: say so plainly instead of Google's raw error.
  if (dailyLimitHits > 0 && dailyLimitHits === available.length) throw new Error(geminiDailyLimitMessage());
  if (timeouts > 0 && timeouts + dailyLimitHits === available.length) throw new Error(geminiTooSlowMessage());
  throw lastError || new Error('Transcription service temporarily busy');
}

interface AsrProvider {
  id: AsrProviderId;
  transcribe(
    audioOrVideoPath: string | undefined,
    opts: {
      language: 'auto' | 'ur' | 'en' | 'hi' | 'pa' | 'pa-Arab' | 'pa-Guru' | 'quran' | 'ar-dua';
      durationSec: number;
      promptHint?: string;
      originalVideoPath?: string;
      leadingSilenceSec?: number;
      /** Every silence in the clip (from ffmpeg silencedetect), used to cut parts between words. */
      silences?: Silence[];
      /** 16 kHz mono WAV of the original audio, when it could be made: used for timing and for Gemini's parts. */
      timingAudioPath?: string;
      /** Skip the saved transcript and ask the engine again. */
      force?: boolean;
      onProgress?: (doneParts: number, totalParts: number) => void;
      onStatus?: (message: string, progress: number) => void;
      onPhrases?: (phrases: RawPhrase[]) => void;
      /** Providers add the names of the models that wrote the words here. */
      modelsUsed?: string[];
      /** Providers add human-readable problems here (e.g. parts of the clip that failed). */
      warnings?: string[];
    }
  ): Promise<Word[]>;
}

const geminiFreeAsrProvider: AsrProvider = {
  id: 'gemini-free',
  async transcribe(audioOrVideoPath, opts) {
    // 1. Check SHA-256 content cache first so re-transcribing or re-uploading the same clip is instant & never hits 503
    const hashTarget = opts.originalVideoPath || audioOrVideoPath;
    const fileHash = hashTarget ? getFileSha256(hashTarget) : null;
    const alignerReady = isAlignerReady();
    const customWords = myWords();
    // The MMS aligner replaces Whisper as the timing source whenever it is installed.
    const whisperModelReady = !alignerReady && process.env.ASR_WHISPER !== 'off' && (process.env.ASR_WHISPER === 'on' ||
      (fs.existsSync(bundledWhisperPython) && isWhisperModelCached()));
    const expectedTiming = alignerReady ? 'mms' : whisperModelReady ? 'whisper' : 'rough';
    const cacheKeyFor = (timing: 'mms' | 'whisper' | 'rough') =>
      fileHash ? transcriptCacheKey(fileHash, { provider: 'gemini-free', language: opts.language, timing, extra: myWordsTag(customWords) }) : null;
    const cacheKey = cacheKeyFor(expectedTiming);
    if (!opts.force && cacheKey) {
      const cached = transcriptHashCache.get(cacheKey);
      const cachedPhrases = transcriptPhraseCache.get(cacheKey);
      // Quran captions are built from the verses, so a cached result is only usable with them
      if (cached?.length && (!isArabicVerseMode(opts.language) || cachedPhrases?.length)) {
        if (cachedPhrases?.length) opts.onPhrases?.(cachedPhrases.map((p) => ({ ...p })));
        return cached;
      }
    }

    const candidateModels = DEFAULT_GEMINI_MODELS;
    const rules = scriptRulesFor(opts.language);
    const hint = usefulPromptHint(opts.promptHint);

    const transcribeChunk = async (chunkPath: string | undefined, chunkDurationSec: number): Promise<string> => {
      // Never ask Gemini without the audio: it would make captions up.
      if (!chunkPath || !fs.existsSync(chunkPath)) {
        throw new Error('The audio for this clip is missing. Upload the video again.');
      }
      if (fs.statSync(chunkPath).size > 19 * 1024 * 1024) {
        throw new Error('The audio for this part is too large to send. Check that ffmpeg is installed, then try again.');
      }
      const ext = path.extname(chunkPath).toLowerCase();
      const mimeType =
        ext === '.mp3'
          ? 'audio/mp3'
          : ext === '.wav'
          ? 'audio/wav'
          : ext === '.ogg'
          ? 'audio/ogg'
          : ext === '.webm'
          ? 'video/webm'
          : 'video/mp4';
      const mediaPart = { inlineData: { mimeType, data: fs.readFileSync(chunkPath).toString('base64') } };

      // Use ultra-compact pipe format ("start|end|text") so the response is small and fast and avoids 503 timeouts
      const compactPrompt = `Listen to this ${rules.spoken} audio clip (${chunkDurationSec.toFixed(1)}s total) and transcribe every phrase with its start and end timestamp in seconds, measured from the very beginning of THIS clip.
Rules:
1. ${rules.script}
2. Listen for any quiet or silent lead-in. Do not place the first caption at 0 unless a voice is already audible at 0. Start each timestamp when the words are actually heard, not when the clip begins. Never exceed ${chunkDurationSec.toFixed(1)}s.
${rules.verseFormat
  ? `3. Write one line per ${rules.verseFormat.unit}, with timestamps that match when it is actually recited.
4. Output ONLY one line each in this exact format:
${rules.verseFormat.format}`
  : `3. Keep each phrase short (about 2-6 words) and make its timestamps match when it is actually heard.
4. Output ONLY one line per phrase in this exact format:
start_seconds|end_seconds|phrase text`}
5. If nothing is spoken or sung in this clip, output nothing.
Example:
${rules.example}${customWords.length ? `\nThese names and words may be spoken; when you hear one, spell it exactly like this: ${customWords.join('، ')}` : ''}${hint ? `\nContext (may help with names; do not copy it into the captions): ${hint}` : ''}`;

      const transcribed = await generateWithFallback(candidateModels, (modelName) => ({
        model: modelName,
        contents: { parts: [mediaPart, { text: compactPrompt }] },
        config: transcriptionConfig(modelName),
      }), (m) => opts.modelsUsed?.push(m), geminiCallTimeoutMs(chunkDurationSec));

      if (!rules.urduScript || !containsDevanagari(transcribed)) return transcribed;

      // Some models ignore the requested Urdu script and return Hindi/Devanagari.
      // Repair only the script while preserving the recognized words and timestamps.
      console.warn('Transcription returned Devanagari; requesting a script-only Urdu conversion.');
      const scriptRepairPrompt = `Convert the caption text below from Devanagari to Perso-Arabic Urdu/Punjabi script for an Urdu captioning app.
Do not translate, summarize, add, remove, or rephrase any words. Keep the same language and pronunciation, including Punjabi dialect words. Preserve every timestamp and the exact start|end|text line format. Return only the corrected lines.

${transcribed}`;
      const repaired = await generateWithFallback(candidateModels, (modelName) => ({
        model: modelName,
        contents: scriptRepairPrompt,
        config: transcriptionConfig(modelName),
      }));
      const sourceLines = transcribed.split('\n').map((line) => line.trim()).filter((line) => /^\d+(\.\d+)?\s*\|\s*\d+(\.\d+)?\s*\|/.test(line));
      const repairedLines = repaired.split('\n').map((line) => line.trim()).filter((line) => /^\d+(\.\d+)?\s*\|\s*\d+(\.\d+)?\s*\|/.test(line));
      if (sourceLines.length === 0 || sourceLines.length !== repairedLines.length) {
        throw new Error('The transcription model could not convert the captions to Urdu script. Please retry transcription.');
      }
      const scriptCorrected = repairedLines.map((line, index) => {
        const [start, end] = sourceLines[index].split('|');
        const [, , ...caption] = line.split('|');
        return `${start.trim()}|${end.trim()}|${caption.join('|').trim()}`;
      }).join('\n');
      if (containsDevanagari(scriptCorrected)) {
        throw new Error('The transcription model returned Hindi script instead of Urdu. Please retry or choose another transcription provider.');
      }
      return scriptCorrected;
    };

    // Whisper is optional. Skip it unless this app has the Python runtime and the selected
    // model already cached; never make a user wait for a surprise model download mid-transcription.
    // The time budget grows with clip length (it used to be a flat 12s, which most clips exceeded,
    // so Whisper silently fell back to Gemini's rough times).
    const whisperTimeout = Number(process.env.WHISPER_TIMEOUT_MS) > 0
      ? Math.max(1_000, Number(process.env.WHISPER_TIMEOUT_MS))
      : Math.min(120_000, Math.max(12_000, Math.round(opts.durationSec * 1_500)));
    const whisperController = new AbortController();
    let whisperTimer: ReturnType<typeof setTimeout> | undefined;
    const whisperPromise: Promise<WhisperWord[] | null> =
      audioOrVideoPath && whisperModelReady
        ? Promise.race([
            runWhisperWords(opts.timingAudioPath || audioOrVideoPath, whisperLanguage(opts.language), undefined, undefined, whisperController.signal),
            new Promise<null>((resolve) => {
              whisperTimer = setTimeout(() => {
                whisperController.abort();
                resolve(null);
              }, whisperTimeout);
            }),
          ]).finally(() => {
            if (whisperTimer) clearTimeout(whisperTimer);
            whisperController.abort();
          })
        : Promise.resolve(null);

    // Split long audio into parts of about 30 s, cut inside silences where possible, so timestamps
    // stay accurate, no word is cut in half, and the whole clip is covered.
    const audioExists = !!audioOrVideoPath && fs.existsSync(audioOrVideoPath);
    // Parts are cut from the lossless copy when there is one, so each part is encoded only once.
    const partSource = opts.timingAudioPath && fs.existsSync(opts.timingAudioPath) ? opts.timingAudioPath : audioOrVideoPath;
    let plan = audioExists ? planChunks(opts.durationSec, opts.silences ?? []) : [];
    // A cut with no silence near it (music under the voice): move it to the quietest moment, measured
    // from the lossless copy, so it falls between words more often
    if (plan.some((p) => !p.cleanCut) && opts.timingAudioPath && fs.existsSync(opts.timingAudioPath)) {
      try {
        const wav = readWavPcm16(await fs.promises.readFile(opts.timingAudioPath));
        if (wav) plan = planChunks(opts.durationSec, opts.silences ?? [], 30, 18, 40, loudnessEnvelope(wav.samples, wav.rate));
      } catch {}
    }
    const phrases: RawPhrase[] = [];
    let fallbackWords: Word[] | null = null;
    let complete = true;

    if (plan.length > 1) {
      const chunkDir = path.dirname(audioOrVideoPath!);
      let lastError: any = null;
      let succeeded = 0;
      const chunkCount = plan.length;
      const chunkPhrases: (RawPhrase[] | null)[] = plan.map(() => null);
      const failedChunks = new Set<number>();
      const unclean = plan.filter((span, i) => i < plan.length - 1 && !span.cleanCut).length;
      console.log(
        `Transcription: ${chunkCount} parts, cut at ${plan.slice(0, -1).map((s) => `${s.end}s${s.cleanCut ? '' : ' (no silence)'}`).join(', ')}` +
          (unclean ? `; ${unclean} cut(s) overlap` : '')
      );

      const processChunk = async (i: number) => {
        failedChunks.add(i);
        const span = plan[i];
        const chunkDur = span.extractEnd - span.start;
        if (chunkDur < 0.5) {
          failedChunks.delete(i);
          chunkPhrases[i] = [];
          return;
        }
        const chunkPath = path.join(chunkDir, `chunk-${i}.mp3`);
        try {
          await execFileAsync(process.env.FFMPEG_PATH || 'ffmpeg', [
            '-y',
            '-ss',
            String(span.start),
            '-t',
            String(chunkDur),
            '-i',
            partSource!,
            '-vn',
            '-ac',
            '1',
            '-ar',
            '16000',
            '-b:a',
            '48k',
            chunkPath,
          ], { windowsHide: true });
          const text = await transcribeChunk(chunkPath, chunkDur);
          succeeded++;
          failedChunks.delete(i);
          chunkPhrases[i] = parsePipePhrases(text, chunkDur).map((p) => ({
            ...p,
            start: Number((p.start + span.start).toFixed(2)),
            end: Number((p.end + span.start).toFixed(2)),
          }));
        } catch (err) {
          lastError = err;
          console.warn(`Transcription: chunk ${i} failed: ${String((err as any)?.message || err).split('\n')[0].slice(0, 200)}`);
        } finally {
          try {
            fs.unlinkSync(chunkPath);
          } catch {}
          opts.onProgress?.(chunkCount - failedChunks.size, chunkCount);
        }
      };

      // Transcribe a few chunks at a time (kept low to stay inside free-tier rate limits)
      const CONCURRENCY = 2;
      let nextChunk = 0;
      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, chunkCount) }, async () => {
          while (nextChunk < chunkCount) {
            const i = nextChunk++;
            await processChunk(i);
          }
        })
      );
      // Retry any chunk that failed (usually a rate limit), one at a time with a pause
      // Free-tier rate limits clear in seconds, so back off a little longer on each pass.
      for (let attempt = 0; attempt < 3 && failedChunks.size > 0; attempt++) {
        for (const i of [...failedChunks]) {
          await new Promise((r) => setTimeout(r, 5000 * (attempt + 1)));
          await processChunk(i);
        }
      }
      if (failedChunks.size > 0) {
        complete = false;
        const failedList = [...failedChunks].sort((a, b) => a - b).map((i) => `${Math.round(plan[i].start)}–${Math.round(plan[i].end)}s`);
        opts.warnings?.push(
          `${failedChunks.size} of ${chunkCount} parts of the clip could not be transcribed (${failedList.join(', ')}): ${String(lastError?.message || 'Gemini was busy or rate-limited').split('\n')[0].slice(0, 140)}. Press Transcribe again to fill the gaps.`
        );
        console.warn(`Transcription: ${failedChunks.size} chunk(s) failed after retries: ${[...failedChunks].join(', ')}`);
      }
      phrases.push(...mergeChunkPhrases(plan.map((span, i) => ({ span, phrases: chunkPhrases[i] }))));
      if (succeeded === 0) throw lastError || new Error('Transcription service temporarily busy');
    } else {
      const text = await transcribeChunk(audioOrVideoPath, opts.durationSec);
      const parsed = parsePipePhrases(text, opts.durationSec);
      if (parsed.length > 0) phrases.push(...parsed);
      else fallbackWords = parseWordsOutput(text, opts.durationSec);
    }
    phrases.sort((a, b) => a.start - b.start);

    // Some models treat the first voice as t=0 even when the clip starts with silence.
    // FFmpeg detects a true silent lead-in during extraction; use it to correct that global offset.
    if (opts.leadingSilenceSec && opts.leadingSilenceSec >= 0.4 && phrases.length > 0) {
      const firstStart = phrases[0].start;
      if (firstStart < opts.leadingSilenceSec - 0.25) {
        const offset = opts.leadingSilenceSec - firstStart;
        phrases.forEach((phrase) => {
          phrase.start = Number(Math.min(opts.durationSec, phrase.start + offset).toFixed(2));
          phrase.end = Number(Math.min(opts.durationSec, Math.max(phrase.start + 0.3, phrase.end + offset)).toFixed(2));
        });
        console.log(`Transcription: corrected ${offset.toFixed(2)}s of leading silence.`);
      }
    }
    if (opts.language === 'quran' && phrases.length > 0) {
      const corpus = loadQuranCorpus();
      if (!corpus) {
        opts.warnings?.push('The Quran text file is missing, so these verses are as the AI wrote them: check every Ayah against a printed Mushaf.');
      } else {
        const matched = matchQuranLines(corpus, phrases);
        const missed = matched.filter((m) => !m.matched).length;
        phrases.splice(0, phrases.length, ...matched.map(({ matched: _m, ...p }) => p));
        console.log(`Quran text: ${matched.length - missed} of ${matched.length} lines found in the Tanzil text.`);
        if (missed > 0) {
          opts.warnings?.push(
            `${missed} of ${matched.length} lines were not found in the Quran text (a dua, the isti'adha, or a mishearing); they are shown as the AI heard them, without a reference. Check them.`
          );
        }
      }
    }
    opts.onPhrases?.(phrases.map((p) => ({ ...p })));

    // Keep Gemini phrase timestamps unshifted by default; any fixed offset can create drift across a clip.
    // Set ASR_TIMING_OFFSET_SEC explicitly only when a measured source-specific offset exists.
    const envOffset = Number(process.env.ASR_TIMING_OFFSET_SEC);
    const timingOffset = Number.isFinite(envOffset) && process.env.ASR_TIMING_OFFSET_SEC ? envOffset : 0;
    const shiftWord = (w: Word): Word => ({
      ...w,
      start: Number(clampTime(w.start + timingOffset, opts.durationSec).toFixed(2)),
      end: Number(clampTime(w.end + timingOffset, opts.durationSec).toFixed(2)),
    });

    let aligned: Word[];
    let whisperUsable = false;
    let mmsPlaced = 0;
    let mmsAnchored = 0;
    if (fallbackWords) {
      aligned = fallbackWords.map(shiftWord);
    } else {
      opts.onStatus?.('Finding exact word timing...', 86);
      // Preferred timing source: the MMS forced aligner times Gemini's own words directly.
      const mmsResults = alignerReady && audioOrVideoPath && phrases.length > 0
        ? await runMmsAlign(opts.timingAudioPath || audioOrVideoPath, phrases, opts.language, opts.durationSec, opts.onStatus)
        : null;
      const whisperWords = await whisperPromise;
      whisperUsable = !!whisperWords && whisperWords.length > 0;
      const result = whisperUsable
        ? alignPhrasesToWhisper(
            phrases.map((p) => ({
              start: p.start,
              end: p.end,
              tokens: normalizeUrduText(p.text).split(/\s+/).filter(Boolean),
            })),
            whisperWords!
          )
        : null;
      aligned = [];
      let matchedCount = 0;
      phrases.forEach((p, i) => {
        const mms = mmsResults?.[i];
        if (mms?.ok && mms.words.length > 0) {
          mmsPlaced++;
          aligned.push(
            ...refineAlignedWords(
              mms.words.map((w) => ({
                text: w.text,
                start: Number(clampTime(w.start, opts.durationSec).toFixed(2)),
                end: Number(clampTime(w.end, opts.durationSec).toFixed(2)),
                confidence: 0.95, // measured against the audio by the aligner
              })),
              opts.durationSec
            )
          );
        } else if (mms?.anchored && mms.words.length > 0) {
          // Placed inside the gap between trusted phrases: much closer than an even spread, but
          // still flagged rough timing so the person checks it.
          mmsAnchored++;
          aligned.push(
            ...refineAlignedWords(
              mms.words.map((w) => ({
                text: w.text,
                start: Number(clampTime(w.start, opts.durationSec).toFixed(2)),
                end: Number(clampTime(w.end, opts.durationSec).toFixed(2)),
                // 0.55, not 0.6-0.7: upgradeLegacyConfidence turns those into "measured" on load.
                confidence: 0.55,
              })),
              opts.durationSec
            )
          );
        } else if (result?.matched[i]) {
          matchedCount++;
          for (const w of result.words[i]) {
            aligned.push({
              text: w.text,
              start: Number(clampTime(w.start, opts.durationSec).toFixed(2)),
              end: Number(clampTime(w.end, opts.durationSec).toFixed(2)),
              confidence: 0.95,
            });
          }
        } else {
          aligned.push(...spreadPhraseWords(p, opts.durationSec).map(shiftWord));
        }
      });
      aligned.sort((a, b) => a.start - b.start);
      console.log(
        alignerReady
          ? `MMS timing: ${mmsResults ? `placed ${mmsPlaced} of ${phrases.length} phrases, anchored ${mmsAnchored}` : 'failed, used Gemini times'}`
          : `Whisper timing: ${whisperUsable ? `placed ${matchedCount} of ${phrases.length} phrases` : 'not available, used Gemini times'}`
      );
    }

    // Save a complete result for instant retries, but only when the timing source we expected
    // actually worked (a failed aligner run should be tried again next time, not remembered).
    const actualTiming = mmsPlaced > 0 ? 'mms' : whisperModelReady && whisperUsable ? 'whisper' : 'rough';
    if (cacheKey && aligned.length > 0 && complete && actualTiming === expectedTiming) {
      transcriptHashCache.set(cacheKey, aligned);
      if (isArabicVerseMode(opts.language)) transcriptPhraseCache.set(cacheKey, phrases.map((p) => ({ ...p })));
    }
    return aligned;
  },
};

const localWhisperAsrProvider: AsrProvider = {
  id: 'local-whisper',
  async transcribe(audioPath, opts) {
    if (!audioPath || !fs.existsSync(audioPath)) throw new Error('The audio file is missing. Please upload the video again.');
    if (setupInstallState.active) {
      throw new Error('System setup is still downloading a speech model. Wait for it to finish, then try again.');
    }
    const python = await resolveWhisperPython();
    if (!python) {
      throw new Error(
        'Free offline captions are not installed yet. Open More → System setup and install Whisper first (Python with faster-whisper was not found).'
      );
    }
    const modelName = selectedWhisperModel();
    if (!isWhisperModelCached(modelName)) {
      throw new Error(
        `The ${modelName} speech model is not downloaded yet. Open More → System setup → Offline captions and download it, or switch to a model marked Downloaded.`
      );
    }
    const hashTarget = opts.originalVideoPath || audioPath;
    const hash = hashTarget ? getFileSha256(hashTarget) : null;
    // With the aligner installed, Whisper's words get the same exact timing as Gemini's.
    const alignerReady = isAlignerReady();
    const expectedTiming = alignerReady ? 'mms' : 'whisper';
    const cacheKey = hash ? transcriptCacheKey(hash, { provider: 'local-whisper', language: opts.language, timing: expectedTiming, extra: [modelName, myWordsTag(myWords())].filter(Boolean).join('-') }) : null;
    if (cacheKey && !opts.force) {
      const cached = transcriptHashCache.get(cacheKey);
      const cachedPhrases = opts.language === 'quran' ? transcriptPhraseCache.get(cacheKey) : undefined;
      if (cached?.length && (opts.language !== 'quran' || cachedPhrases?.length)) {
        if (cachedPhrases?.length) opts.onPhrases?.(cachedPhrases.map((p) => ({ ...p })));
        return cached;
      }
    }
    const language = whisperLanguage(opts.language);
    const rawWords = await runWhisperWords(opts.timingAudioPath || audioPath, language, opts.onStatus, python);
    if (!rawWords?.length) throw new Error('Whisper could not recognize any words after checking with and without voice filtering. Confirm the selected language and try a clip with clearer vocals.');
    let words: Word[] = rawWords.flatMap((word) => {
      const text = normalizeUrduText(String(word.text || '').trim());
      const start = Number(word.s);
      const end = Number(word.e);
      return text && Number.isFinite(start) && Number.isFinite(end) && end > start
        ? [{ text, start: Math.max(0, start), end: Math.min(opts.durationSec, end), confidence: 0.9 }]
        : [];
    });
    if (words.length === 0) throw new Error('Whisper recognized speech but returned no usable word timings. Please try again.');
    if ((opts.language === 'ur' || opts.language === 'pa-Arab') && containsDevanagari(words.map((word) => word.text).join(' '))) {
      throw new Error('Whisper detected Hindi script for this clip. Choose Hindi or Auto in the language menu, or select Punjabi Shahmukhi if the speaker is using Punjabi.');
    }
    let actualTiming: 'mms' | 'whisper' = 'whisper';
    if (alignerReady) {
      const groups = wordsToPhrases(words);
      const mms = await runMmsAlign(
        opts.timingAudioPath || audioPath,
        groups.map((g) => ({ start: g.start, end: g.end, text: g.text })),
        opts.language,
        opts.durationSec,
        opts.onStatus
      );
      if (mms) {
        let placed = 0;
        words = groups.flatMap((g, i) => {
          const r = mms[i];
          if (!r?.ok || r.words.length !== g.words.length) return g.words; // keep Whisper's own times
          placed++;
          return refineAlignedWords(
            r.words.map((w, j) => ({
              text: g.words[j].text,
              start: Number(clampTime(w.start, opts.durationSec).toFixed(2)),
              end: Number(clampTime(w.end, opts.durationSec).toFixed(2)),
              confidence: 0.95,
            })),
            opts.durationSec
          );
        });
        words.sort((a, b) => a.start - b.start);
        if (placed > 0) actualTiming = 'mms';
        console.log(`MMS timing (offline Whisper): placed ${placed} of ${groups.length} phrases`);
      } else {
        console.log('MMS timing (offline Whisper): failed, used Whisper times');
      }
    }
    if (opts.language === 'quran' && words.length > 0) {
      const corpus = loadQuranCorpus();
      if (!corpus) {
        opts.warnings?.push('The Quran text file is missing, so these verses are as Whisper heard them.');
      } else {
        const grouped = wordsToPhrases(words, 12, 0.7).map((g) => ({
          start: g.start,
          end: g.end,
          text: g.text,
        }));
        const matched = matchQuranLines(corpus, grouped);
        const missed = matched.filter((m) => !m.matched).length;
        const resolvedPhrases: RawPhrase[] = matched.map(({ matched: _m, ...p }) => p);
        opts.onPhrases?.(resolvedPhrases.map((p) => ({ ...p })));
        if (cacheKey && actualTiming === expectedTiming) {
          transcriptPhraseCache.set(cacheKey, resolvedPhrases.map((p) => ({ ...p })));
        }
        console.log(`Quran text (offline Whisper): ${matched.length - missed} of ${matched.length} lines found in the Tanzil text.`);
        if (missed > 0) {
          opts.warnings?.push(
            `${missed} of ${matched.length} lines were not found in the Quran text; they are shown as Whisper heard them.`
          );
        }
      }
    }
    if (cacheKey && actualTiming === expectedTiming) transcriptHashCache.set(cacheKey, words);
    return words;
  },
};

function getAsrProvider(id: AsrProviderId): AsrProvider {
  return id === 'local-whisper' ? localWhisperAsrProvider : geminiFreeAsrProvider;
}

// ============================================================================
// API Routes
// ============================================================================

app.get('/api/app-settings', (_req, res) => {
  res.json(publicAppSettings());
});

app.put('/api/app-settings', (req, res) => {
  if (typeof req.body?.tourSeen === 'boolean') appSettings.tourSeen = req.body.tourSeen;
  if (typeof req.body?.clearOnExit === 'boolean') appSettings.clearOnExit = req.body.clearOnExit;
  if (typeof req.body?.hideSamples === 'boolean') appSettings.hideSamples = req.body.hideSamples;
  if (Array.isArray(req.body?.customWords)) appSettings.customWords = sanitizeMyWords(req.body.customWords);
  if (typeof req.body?.lastJobId === 'string' && jobsMap.has(req.body.lastJobId)) appSettings.lastJobId = req.body.lastJobId;
  if (typeof req.body?.defaultCredit === 'string') appSettings.defaultCredit = sanitizeSettingString(req.body.defaultCredit, 80);
  if (typeof req.body?.defaultFont === 'string') appSettings.defaultFont = sanitizeSettingString(req.body.defaultFont, 80);
  if (isValidAspect(req.body?.defaultAspect)) appSettings.defaultAspect = req.body.defaultAspect;
  if (isValidTheme(req.body?.theme)) appSettings.theme = req.body.theme;
  try {
    persistAppSettings();
    res.json(publicAppSettings());
  } catch (err: any) {
    res.status(500).json({ error: cleanErrorMessage(err) });
  }
});

app.put('/api/app-settings/gemini-api-key', (req, res) => {
  const apiKey = String(req.body?.apiKey || '').trim();
  if (!apiKey) {
    res.status(400).json({ error: 'Paste your Gemini API key first.' });
    return;
  }
  if (!secureStorageAvailable()) {
    res.status(503).json({ error: 'Encrypted key storage is unavailable in this app session.' });
    return;
  }
  try {
    const storage = getSafeStorage();
    appSettings.geminiApiKeyEncrypted = storage.encryptString(apiKey).toString('base64');
    process.env.GEMINI_API_KEY = apiKey;
    persistAppSettings();
    clearGeminiDailyLimits();
    res.json(publicAppSettings());
  } catch (err: any) {
    res.status(500).json({ error: cleanErrorMessage(err) });
  }
});

app.delete('/api/app-settings/gemini-api-key', (_req, res) => {
  delete appSettings.geminiApiKeyEncrypted;
  clearGeminiDailyLimits();
  if (envGeminiApiKey) process.env.GEMINI_API_KEY = envGeminiApiKey;
  else delete process.env.GEMINI_API_KEY;
  try {
    persistAppSettings();
    res.json(publicAppSettings());
  } catch (err: any) {
    res.status(500).json({ error: cleanErrorMessage(err) });
  }
});

app.get('/api/system/setup', async (_req, res) => {
  try {
    res.json(await getSystemSetupStatus());
  } catch (err: any) {
    res.status(500).json({ error: cleanErrorMessage(err) });
  }
});

function runSetupChild(command: string, args: string[], stage: string, modelName = selectedWhisperModel()): Promise<void> {
  return new Promise((resolve, reject) => {
    setupInstallState.stage = stage;
    setupInstallState.message = stage === 'installing' ? 'Installing faster-whisper and its Python packages…' : `Downloading the Whisper ${modelName} model…`;
    const child = spawn(command, args, { windowsHide: true, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
    setupChild = child;
    let outputBuffer = '';
    let errorBuffer = '';
    let modelStallError = '';
    let lastModelBytes = cachedWhisperModelBytes(modelName);
    let lastModelProgressAt = Date.now();
    const stallWatch = stage === 'model' ? setInterval(() => {
      const model = WHISPER_MODELS[modelName];
      const currentBytes = cachedWhisperModelBytes(modelName);
      setupInstallState.downloadedBytes = Math.min(currentBytes, model.bytes);
      setupInstallState.totalBytes = model.bytes;
      if (currentBytes > lastModelBytes) {
        lastModelBytes = currentBytes;
        lastModelProgressAt = Date.now();
      } else if (setupPauseRequested) {
        // A paused download intentionally stops growing; do not treat it as stalled.
        lastModelProgressAt = Date.now();
      } else if (Date.now() - lastModelProgressAt >= 120_000) {
        modelStallError = `The ${modelName} model download has not advanced for 2 minutes (${(currentBytes / (1024 * 1024)).toFixed(1)} MB received). Check that this computer can reach huggingface.co and its file-download host, then retry. Any completed files will be kept.`;
        child.kill();
      }
    }, 10_000) : undefined;
    const consume = (chunk: Buffer, isError: boolean) => {
      const text = chunk.toString();
      outputBuffer = (outputBuffer + text).slice(-12000);
      if (isError) errorBuffer = (errorBuffer + text).slice(-12000);
      const lines = outputBuffer.split(/[\r\n]+/).filter(Boolean);
      const latest = lines[lines.length - 1]?.replace(/\u001b\[[0-9;]*m/g, '').trim();
      if (latest) {
        setupInstallState.message = latest.includes('warnings.warn(message)')
          ? 'Windows cache notice. Download continues normally.'
          : latest.slice(-240);
      }

      const sizeMatch = latest?.match(/Downloading\s+(.+?)\s+\(([\d.]+)\s*(B|kB|MB|GB)\)/i);
      if (sizeMatch) {
        const unit = sizeMatch[3].toLowerCase();
        const multiplier = unit === 'gb' ? 1024 ** 3 : unit === 'mb' ? 1024 ** 2 : unit === 'kb' ? 1024 : 1;
        setupInstallState.message = `Downloading ${sizeMatch[1].split(/[\\/]/).pop()}`;
        setupInstallState.downloadedBytes = 0;
        setupInstallState.totalBytes = Math.round(Number(sizeMatch[2]) * multiplier);
      }
      const percentMatch = latest?.match(/(\d{1,3})%/);
      if (percentMatch && setupInstallState.totalBytes > 0) {
        setupInstallState.downloadedBytes = Math.floor(setupInstallState.totalBytes * Math.min(100, Number(percentMatch[1])) / 100);
      }
      if (stage === 'model') {
        const model = WHISPER_MODELS[modelName];
        setupInstallState.downloadedBytes = Math.min(cachedWhisperModelBytes(modelName), model.bytes);
        setupInstallState.totalBytes = model.bytes;
      }
    };
    child.stdout.on('data', (chunk: Buffer) => consume(chunk, false));
    child.stderr.on('data', (chunk: Buffer) => consume(chunk, true));
    child.once('error', (err) => {
      if (setupChild === child) setupChild = null;
      if (stallWatch) clearInterval(stallWatch);
      reject(err);
    });
    child.once('close', (code) => {
      if (setupChild === child) setupChild = null;
      if (stallWatch) clearInterval(stallWatch);
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(modelStallError || errorBuffer.trim().split(/[\r\n]+/).filter((line) => !line.includes('warnings.warn(message)')).slice(-3).join(' ') || `${stage} process exited with code ${code}`));
    });
  });
}

app.post('/api/system/setup/install-whisper', async (req, res) => {
  if (setupInstallState.active || alignerInstallState.active) {
    res.status(409).json({ error: 'A setup task is already running.' });
    return;
  }

  const requestedModel = String(req.body?.model || selectedWhisperModel());
  if (!Object.hasOwn(WHISPER_MODELS, requestedModel)) {
    res.status(400).json({ error: 'Choose Tiny, Small, Medium, or Large v3 Turbo for the Whisper model.' });
    return;
  }

  const existingPython = await resolveWhisperPython();
  // Selecting a model that is already downloaded should be instant. Re-running the whole
  // installer here made model selection feel broken and could take several minutes.
  if (existingPython && isWhisperModelCached(requestedModel)) {
    appSettings.whisperModel = requestedModel;
    persistAppSettings();
    resetSetupInstallState(requestedModel);
    res.json({ selected: true, status: await getSystemSetupStatus() });
    return;
  }

  if (!fs.existsSync(whisperModelSetupScript)) {
    res.status(500).json({
      error: 'The model download helper is missing from this installation. Reinstall the app update, then try again.',
    });
    return;
  }

  try {
    const stats = fs.statfsSync(STORAGE_BASE);
    const freeBytes = Number(stats.bavail) * Number(stats.bsize);
    const missingModelBytes = Math.max(0, WHISPER_MODELS[requestedModel].bytes - cachedWhisperModelBytes(requestedModel));
    if (freeBytes < missingModelBytes + 300 * 1024 * 1024) {
      res.status(409).json({ error: `There is not enough free space for this model. Free ${Math.ceil((missingModelBytes + 300 * 1024 * 1024 - freeBytes) / (1024 * 1024))} MB, then try again.` });
      return;
    }
  } catch {}

  let sourcePython: PythonCandidate | null = null;
  if (!existingPython) {
    const candidates: PythonCandidate[] = process.platform === 'win32'
      ? [{ command: 'py', args: ['-3'] }, { command: 'python', args: [] }]
      : [{ command: 'python3', args: [] }, { command: 'python', args: [] }];
    for (const candidate of candidates) {
      if (await probePython(candidate)) {
        sourcePython = candidate;
        break;
      }
    }
    if (!sourcePython) {
      res.status(409).json({
        error: 'Python 3 is required before Whisper can be installed. Install Python 3.10–3.13 from python.org, enable “Add python.exe to PATH”, then reopen System Setup.',
        pythonDownloadUrl: 'https://www.python.org/downloads/windows/',
      });
      return;
    }
  }

  try {
    fs.rmSync(whisperSetupPauseFile, { force: true });
  } catch {}
  setupInstallState = {
    active: true,
    stage: 'preparing',
    message: existingPython ? `Preparing the ${requestedModel} model download…` : 'Creating an isolated Whisper environment…',
    downloadedBytes: cachedWhisperModelBytes(requestedModel),
    totalBytes: WHISPER_MODELS[requestedModel].bytes,
    model: requestedModel,
  };
  setupPauseRequested = false;
  setupChild = null;
  res.status(202).json({ started: true });

  void (async () => {
    try {
      const python: PythonCandidate = existingPython ?? { command: bundledWhisperPython, args: [] };
      if (!existingPython) {
        fs.mkdirSync(path.dirname(whisperVenvDir), { recursive: true });
        await runSetupChild(sourcePython!.command, [...sourcePython!.args, '-m', 'venv', whisperVenvDir], 'preparing', requestedModel);
        await runSetupChild(bundledWhisperPython, ['-m', 'pip', 'install', '--upgrade', '--progress-bar', 'on', 'faster-whisper'], 'installing', requestedModel);
        appSettings.whisperPythonPath = bundledWhisperPython;
        process.env.PYTHON_CMD = bundledWhisperPython;
        clearWhisperPythonCache();
      }

      await runSetupChild(
        python.command,
        [...python.args, whisperModelSetupScript, requestedModel, '--pause-file', whisperSetupPauseFile],
        'model',
        requestedModel
      );

      // Only switch the active model after every file is on disk, so a failed or interrupted
      // download never leaves the app pointing at a model it cannot use.
      appSettings.whisperModel = requestedModel;
      persistAppSettings();
      clearWhisperPythonCache();
      setupInstallState = {
        active: false,
        stage: 'complete',
        message: `${WHISPER_MODELS[requestedModel].title} is installed and active.`,
        downloadedBytes: WHISPER_MODELS[requestedModel].bytes,
        totalBytes: WHISPER_MODELS[requestedModel].bytes,
        model: requestedModel,
      };
    } catch (err: any) {
      setupPauseRequested = false;
      setupInstallState = {
        ...setupInstallState,
        active: false,
        stage: 'error',
        error: cleanErrorMessage(err),
        message: 'Whisper setup did not finish. Your previous model is still active.',
      };
    } finally {
      try {
        fs.rmSync(whisperSetupPauseFile, { force: true });
      } catch {}
      setupPauseRequested = false;
    }
  })();
});

/** Runs one installer command for the aligner, keeping alignerInstallState up to date. */
function runAlignerStep(command: string, args: string[], stage: AlignerInstallState['stage'], message: string, baseBytes: number): Promise<void> {
  return new Promise((resolve, reject) => {
    alignerInstallState = { ...alignerInstallState, stage, message, downloadedBytes: baseBytes, error: undefined };
    const child = spawn(command, args, { windowsHide: true, env: alignerEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
    alignerChild = child;
    let errorBuffer = '';
    let lastModelBytes = 0;
    let lastProgressAt = Date.now();
    let stallError = '';
    const watch = setInterval(() => {
      if (stage !== 'model') return;
      const bytes = directorySizeBytes(alignerHfHome);
      alignerInstallState.downloadedBytes = Math.min(ALIGNER_PACKAGES_BYTES + ALIGNER_MODEL_BYTES, baseBytes + bytes);
      if (bytes > lastModelBytes) {
        lastModelBytes = bytes;
        lastProgressAt = Date.now();
      } else if (Date.now() - lastProgressAt >= 180_000) {
        stallError = 'The alignment model download has not advanced for 3 minutes. Check that this computer can reach huggingface.co, then retry. Completed files are kept.';
        child.kill();
      }
    }, 2_000);
    const consume = (chunk: Buffer, isError: boolean) => {
      const text = chunk.toString();
      if (isError) errorBuffer = (errorBuffer + text).slice(-8000);
      if (stage === 'torch' || stage === 'packages') {
        // pip draws progress bars ("-----  3.7/13.1 MB"); show only readable status lines.
        const latest = text.replace(/\u001b\[[0-9;]*m/g, '').split(/[\r\n]+/).map((l) => l.trim()).filter((l) => l && !/[-━╸]{4,}/.test(l)).pop();
        if (latest) alignerInstallState.message = `${message} ${latest.slice(0, 120)}`;
      }
    };
    child.stdout.on('data', (c: Buffer) => consume(c, false));
    child.stderr.on('data', (c: Buffer) => consume(c, true));
    child.once('error', (err) => { clearInterval(watch); if (alignerChild === child) alignerChild = null; reject(err); });
    child.once('close', (code) => {
      clearInterval(watch);
      if (alignerChild === child) alignerChild = null;
      if (code === 0) resolve();
      else reject(new Error(stallError || errorBuffer.trim().split(/[\r\n]+/).filter((l) => !/warn/i.test(l)).slice(-3).join(' ') || `Setup step exited with code ${code}`));
    });
  });
}

app.post('/api/system/setup/install-aligner', async (_req, res) => {
  if (alignerInstallState.active || setupInstallState.active) {
    res.status(409).json({ error: 'A setup task is already running. Wait for it to finish.' });
    return;
  }
  if (isAlignerReady()) {
    res.json({ ready: true, status: await getSystemSetupStatus() });
    return;
  }
  if (!fs.existsSync(alignerSetupScript) || !fs.existsSync(alignerScript)) {
    res.status(500).json({ error: 'The aligner helper scripts are missing from this installation. Reinstall the app update, then try again.' });
    return;
  }
  const needed = ALIGNER_PACKAGES_BYTES + ALIGNER_MODEL_BYTES + 400 * 1024 * 1024;
  try {
    const stats = fs.statfsSync(STORAGE_BASE);
    const freeBytes = Number(stats.bavail) * Number(stats.bsize);
    if (freeBytes < needed) {
      res.status(409).json({ error: `There is not enough free space. Free ${Math.ceil((needed - freeBytes) / (1024 * 1024))} MB, then try again.` });
      return;
    }
  } catch {}

  let sourcePython: PythonCandidate | null = null;
  if (!fs.existsSync(alignerPython)) {
    const candidates: PythonCandidate[] = process.platform === 'win32'
      ? [{ command: 'py', args: ['-3'] }, { command: 'python', args: [] }]
      : [{ command: 'python3', args: [] }, { command: 'python', args: [] }];
    for (const candidate of candidates) {
      if (await probePython(candidate)) {
        sourcePython = candidate;
        break;
      }
    }
    if (!sourcePython) {
      res.status(409).json({
        error: 'Python 3 is required before the aligner can be installed. Install Python 3.10 or newer from python.org, enable “Add python.exe to PATH”, then reopen System Setup.',
        pythonDownloadUrl: 'https://www.python.org/downloads/windows/',
      });
      return;
    }
  }

  alignerInstallState = {
    active: true,
    stage: 'preparing',
    message: 'Preparing a separate Python environment for exact word timing…',
    downloadedBytes: 0,
    totalBytes: ALIGNER_PACKAGES_BYTES + ALIGNER_MODEL_BYTES,
  };
  res.status(202).json({ started: true });

  void (async () => {
    try {
      fs.mkdirSync(alignerRuntimeDir, { recursive: true });
      fs.mkdirSync(alignerHfHome, { recursive: true });
      if (sourcePython) {
        await runAlignerStep(sourcePython.command, [...sourcePython.args, '-m', 'venv', alignerVenvDir], 'preparing', 'Creating the aligner environment…', 0);
      }
      await runAlignerStep(
        alignerPython,
        ['-m', 'pip', 'install', '--upgrade', '--disable-pip-version-check', '--index-url', 'https://download.pytorch.org/whl/cpu', 'torch'],
        'torch',
        'Installing the speech engine (PyTorch, CPU)…',
        20 * 1024 * 1024
      );
      await runAlignerStep(
        alignerPython,
        ['-m', 'pip', 'install', '--upgrade', '--disable-pip-version-check', 'transformers', 'uroman', 'numpy', 'huggingface_hub'],
        'packages',
        'Installing helper packages…',
        ALIGNER_PACKAGES_BYTES * 0.8
      );
      await runAlignerStep(alignerPython, [alignerSetupScript, alignerReadyMarker], 'model', 'Downloading the alignment model…', ALIGNER_PACKAGES_BYTES);
      alignerInstallState = {
        active: false,
        stage: 'complete',
        message: 'Exact word timing is installed and active.',
        downloadedBytes: ALIGNER_PACKAGES_BYTES + ALIGNER_MODEL_BYTES,
        totalBytes: ALIGNER_PACKAGES_BYTES + ALIGNER_MODEL_BYTES,
      };
    } catch (err: any) {
      if (!alignerInstallState.active && alignerInstallState.stage === 'idle') return; // cancelled by the user
      alignerInstallState = {
        ...alignerInstallState,
        active: false,
        stage: 'error',
        error: cleanErrorMessage(err),
        message: 'Exact word timing did not finish installing. Captions still work with the previous timing method.',
      };
    }
  })();
});

app.post('/api/system/setup/cancel-aligner', (_req, res) => {
  if (!alignerInstallState.active) {
    res.json({ cancelled: false });
    return;
  }
  killProcessTree(alignerChild);
  alignerInstallState = { ...alignerInstallState, active: false, stage: 'idle', message: 'Install cancelled. Completed downloads are kept.', error: undefined };
  res.json({ cancelled: true });
});

app.post('/api/system/setup/pause', async (_req, res) => {
  if (!setupInstallState.active) {
    res.status(409).json({ error: 'No setup task is running.' });
    return;
  }
  if (setupInstallState.stage !== 'model') {
    res.status(409).json({ error: 'Pause becomes available once the model download starts.' });
    return;
  }
  const modelName = setupInstallState.model || selectedWhisperModel();
  try {
    fs.writeFileSync(whisperSetupPauseFile, 'paused');
  } catch (err: any) {
    res.status(500).json({ error: `Could not pause the download: ${cleanErrorMessage(err)}` });
    return;
  }
  setupPauseRequested = true;
  const totalBytes = WHISPER_MODELS[modelName].bytes;
  const downloadedBytes = Math.min(cachedWhisperModelBytes(modelName), totalBytes);
  setupInstallState = {
    ...setupInstallState,
    stage: 'paused',
    message: 'Download paused. The partial file is kept and will continue from here.',
    downloadedBytes,
    totalBytes,
  };
  res.json({ paused: true, status: await getSystemSetupStatus() });
});

app.post('/api/system/setup/resume', async (_req, res) => {
  if (!setupInstallState.active || setupInstallState.stage !== 'paused') {
    res.status(409).json({ error: 'There is no paused download to resume.' });
    return;
  }
  if (!setupChild) {
    res.status(409).json({ error: 'The download process is no longer running. Start the download again.' });
    return;
  }
  try {
    fs.rmSync(whisperSetupPauseFile, { force: true });
  } catch {}
  setupPauseRequested = false;
  const modelName = setupInstallState.model || selectedWhisperModel();
  setupInstallState = {
    ...setupInstallState,
    stage: 'model',
    message: `Resuming the Whisper ${modelName} download…`,
  };
  res.json({ resumed: true, status: await getSystemSetupStatus() });
});

app.post('/api/system/setup/use-model', async (req, res) => {
  if (setupInstallState.active) {
    res.status(409).json({ error: 'Wait for the current setup task to finish, then switch models.' });
    return;
  }
  const requestedModel = String(req.body?.model || '');
  if (!Object.hasOwn(WHISPER_MODELS, requestedModel)) {
    res.status(400).json({ error: 'Choose Tiny, Small, Medium, or Large v3 Turbo for the Whisper model.' });
    return;
  }
  if (!isWhisperModelCached(requestedModel)) {
    res.status(409).json({ error: `The ${requestedModel} model is not downloaded yet. Download it first.` });
    return;
  }
  if (!(await resolveWhisperPython())) {
    res.status(409).json({ error: 'Install the offline speech engine before switching models.' });
    return;
  }
  appSettings.whisperModel = requestedModel;
  persistAppSettings();
  resetSetupInstallState(requestedModel);
  res.json({ selected: true, status: await getSystemSetupStatus() });
});

/** Loudness peaks per second for the timeline waveform (see /api/media-waveform/:file). */
const WAVEFORM_PER_SECOND = 100;

/* ------------------------------------------------------------------ */
/* Media library: own uploads, Pexels stock, per-file waveforms          */
/* ------------------------------------------------------------------ */

const mediaUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_ROOT),
    filename: (_req, file, cb) => {
      const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
      cb(null, `${Date.now()}_${safeName}`);
    },
  }),
  limits: { fileSize: 2 * 1024 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok =
      /\.(mp4|mov|webm|mkv|m4v|avi|mp3|wav|m4a|aac|ogg|oga|flac|opus|png|jpe?g|webp|gif|bmp|avif)$/i.test(file.originalname) ||
      /^(video|audio|image)\//.test(file.mimetype);
    if (ok) cb(null, true);
    else cb(new Error('Please choose a video, picture or sound file.'));
  },
});

interface ProbedMedia {
  kind: MediaKind;
  duration: number;
  width?: number;
  height?: number;
  hasAudio: boolean;
}

/** Reads a file's length, size and whether it has sound, from ffmpeg's description of it. */
async function probeMedia(filePath: string, nameHint: string, mimeHint = ''): Promise<ProbedMedia> {
  let log = '';
  try {
    await execFileAsync(process.env.FFMPEG_PATH || 'ffmpeg', ['-hide_banner', '-i', filePath], { windowsHide: true, timeout: 30_000 });
  } catch (err: any) {
    // ffmpeg with no output file always "fails"; the description is on stderr
    log = String(err?.stderr || '');
  }
  const kindGuess = kindFromName(nameHint, mimeHint);
  const dur = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(log);
  const duration = dur ? Number(dur[1]) * 3600 + Number(dur[2]) * 60 + Number(dur[3]) : 0;
  const videoLine = /Stream #[^\n]*Video:[^\n]*/.exec(log)?.[0] || '';
  const size = /,\s*(\d{2,5})x(\d{2,5})/.exec(videoLine);
  const hasAudio = /Stream #[^\n]*Audio:/.test(log);
  const isStill = kindGuess === 'image' || /Video:\s*(png|mjpeg|webp|gif|bmp)/i.test(videoLine) && duration < 0.2;
  const kind: MediaKind = isStill ? 'image' : videoLine ? 'video' : hasAudio ? 'audio' : kindGuess;
  if (!log && kind !== 'image') throw new Error('Could not read this file. Is ffmpeg installed?');
  return {
    kind,
    duration: kind === 'image' ? 0 : Number(duration.toFixed(2)),
    ...(size ? { width: Number(size[1]), height: Number(size[2]) } : {}),
    hasAudio: kind !== 'image' && hasAudio,
  };
}

function newMediaId(): string {
  return `media-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

app.post('/api/jobs/:id/media', (req, res) => {
  const job = jobsMap.get(req.params.id);
  if (!job) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }
  mediaUpload.single('file')(req, res, async (uploadErr: any) => {
    if (uploadErr) {
      res.status(400).json({ error: cleanErrorMessage(uploadErr) });
      return;
    }
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'No file received' });
      return;
    }
    try {
      const probed = await probeMedia(file.path, file.originalname, file.mimetype);
      if (probed.kind !== 'image' && !(probed.duration > 0)) throw new Error('This file seems to be empty or damaged.');
      const item: MediaItem = {
        id: newMediaId(),
        file: file.filename,
        url: `/media/${file.filename}`,
        name: file.originalname,
        source: 'upload',
        ...probed,
      };
      res.json({ media: item });
    } catch (err: any) {
      try {
        fs.rmSync(file.path, { force: true });
      } catch {}
      res.status(400).json({ error: cleanErrorMessage(err) });
    }
  });
});

/** Loudness peaks (0-255, WAVEFORM_PER_SECOND per second) of any media file, cached next to the projects. */
async function filePeaks(mediaPath: string, cachePath: string): Promise<number[]> {
  const stat = fs.statSync(mediaPath);
  const signature = `${stat.size}:${Math.round(stat.mtimeMs)}:${WAVEFORM_PER_SECOND}`;
  try {
    if (fs.existsSync(cachePath)) {
      const cached = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
      if (cached?.signature === signature && Array.isArray(cached.peaks)) return cached.peaks;
    }
  } catch {}
  const sampleRate = 8000;
  const { stdout } = (await execFileAsync(
    process.env.FFMPEG_PATH || 'ffmpeg',
    ['-v', 'error', '-i', mediaPath, '-vn', '-ac', '1', '-ar', String(sampleRate), '-f', 's16le', '-'],
    { encoding: 'buffer', maxBuffer: 512 * 1024 * 1024, timeout: 120_000, windowsHide: true } as any
  )) as unknown as { stdout: Buffer };
  const perBucket = Math.max(1, Math.floor(sampleRate / WAVEFORM_PER_SECOND));
  const buckets = Math.floor(stdout.length / 2 / perBucket);
  const raw = new Float32Array(buckets);
  for (let b = 0; b < buckets; b++) {
    let peak = 0;
    const base = b * perBucket * 2;
    for (let i = 0; i < perBucket; i++) {
      const v = Math.abs(stdout.readInt16LE(base + i * 2));
      if (v > peak) peak = v;
    }
    raw[b] = peak / 32768;
  }
  const sorted = Float32Array.from(raw).sort();
  const ref = Math.max(0.02, sorted[Math.floor(sorted.length * 0.98)] || 0.02);
  const peaks = Array.from(raw, (v) => Math.min(255, Math.round(Math.sqrt(Math.min(1, v / ref)) * 255)));
  try {
    fs.mkdirSync(path.dirname(cachePath), { recursive: true });
    writeFileAtomic(cachePath, JSON.stringify({ signature, peaks }));
  } catch {}
  return peaks;
}

app.get('/api/media-waveform/:file', async (req, res) => {
  const name = path.basename(String(req.params.file || ''));
  const mediaPath = path.join(UPLOAD_ROOT, name);
  if (!name || !fs.existsSync(mediaPath)) {
    res.json({ peaks: [], perSecond: WAVEFORM_PER_SECOND });
    return;
  }
  try {
    const peaks = await filePeaks(mediaPath, path.join(WAVEFORM_CACHE_ROOT, `${name}.json`));
    res.json({ peaks, perSecond: WAVEFORM_PER_SECOND });
  } catch (err: any) {
    console.warn('Waveform unavailable:', String(err?.message || err).split('\n')[0]);
    res.json({ peaks: [], perSecond: WAVEFORM_PER_SECOND });
  }
});

/* ---------------- Pexels (free stock videos and photos) ---------------- */

function pexelsKey(): string {
  return process.env.PEXELS_API_KEY?.trim() || '';
}

if (appSettings.pexelsApiKeyEncrypted && secureStorageAvailable()) {
  try {
    process.env.PEXELS_API_KEY = getSafeStorage().decryptString(Buffer.from(appSettings.pexelsApiKeyEncrypted, 'base64'));
  } catch (err: any) {
    console.warn('Could not decrypt the saved Pexels API key:', String(err?.message || err));
  }
}

app.put('/api/app-settings/pexels-api-key', (req, res) => {
  const apiKey = String(req.body?.apiKey || '').trim();
  if (!apiKey) {
    res.status(400).json({ error: 'Paste your Pexels API key first.' });
    return;
  }
  if (!secureStorageAvailable()) {
    res.status(503).json({ error: 'Encrypted key storage is unavailable in this app session. Set PEXELS_API_KEY in the .env file instead.' });
    return;
  }
  try {
    appSettings.pexelsApiKeyEncrypted = getSafeStorage().encryptString(apiKey).toString('base64');
    process.env.PEXELS_API_KEY = apiKey;
    persistAppSettings();
    res.json(publicAppSettings());
  } catch (err: any) {
    res.status(500).json({ error: cleanErrorMessage(err) });
  }
});

app.delete('/api/app-settings/pexels-api-key', (_req, res) => {
  delete appSettings.pexelsApiKeyEncrypted;
  if (envPexelsApiKey) process.env.PEXELS_API_KEY = envPexelsApiKey;
  else delete process.env.PEXELS_API_KEY;
  try {
    persistAppSettings();
    res.json(publicAppSettings());
  } catch (err: any) {
    res.status(500).json({ error: cleanErrorMessage(err) });
  }
});

interface StockResult {
  id: string;
  kind: 'video' | 'image';
  thumb: string;
  width: number;
  height: number;
  duration: number;
  credit: string;
  pageUrl: string;
  downloadUrl: string;
}

/** Picks the file closest to 1080p (never bigger than needed for a short video). */
function bestPexelsVideoFile(files: any[]): any | null {
  const usable = (files || []).filter((f) => f?.link && /video\/mp4/i.test(f.file_type || 'video/mp4') && f.width && f.height);
  if (usable.length === 0) return null;
  const score = (f: any) => Math.abs(Math.min(f.width, f.height) - 1080) + (Math.min(f.width, f.height) > 1440 ? 2000 : 0);
  return usable.sort((a, b) => score(a) - score(b))[0];
}

app.get('/api/stock/pexels', async (req, res) => {
  const key = pexelsKey();
  if (!key) {
    res.status(400).json({ error: 'Add your free Pexels API key first.', needsKey: true });
    return;
  }
  const q = String(req.query.q || '').trim().slice(0, 100);
  const type = req.query.type === 'photos' ? 'photos' : 'videos';
  const page = Math.max(1, Math.min(50, Number(req.query.page) || 1));
  const orientation = ['portrait', 'landscape', 'square'].includes(String(req.query.orientation)) ? String(req.query.orientation) : '';
  if (!q) {
    res.json({ results: [], page, hasMore: false });
    return;
  }
  const params = new URLSearchParams({ query: q, per_page: '24', page: String(page), ...(orientation ? { orientation } : {}) });
  const url = type === 'videos' ? `https://api.pexels.com/videos/search?${params}` : `https://api.pexels.com/v1/search?${params}`;
  try {
    const r = await fetch(url, { headers: { Authorization: key } });
    if (r.status === 401 || r.status === 403) {
      res.status(400).json({ error: 'Pexels did not accept the API key. Check it in System Setup.', needsKey: true });
      return;
    }
    if (r.status === 429) {
      res.status(429).json({ error: 'Pexels search limit reached for now. Try again in a while.' });
      return;
    }
    if (!r.ok) throw new Error(`Pexels answered ${r.status}`);
    const data: any = await r.json();
    const results: StockResult[] =
      type === 'videos'
        ? (data.videos || []).flatMap((v: any) => {
            const f = bestPexelsVideoFile(v.video_files);
            if (!f) return [];
            return [{
              id: `pexels-video-${v.id}`,
              kind: 'video' as const,
              thumb: v.image || v.video_pictures?.[0]?.picture || '',
              width: f.width,
              height: f.height,
              duration: Number(v.duration) || 0,
              credit: `${v.user?.name || 'Pexels'} on Pexels`,
              pageUrl: v.url || 'https://www.pexels.com',
              downloadUrl: f.link,
            }];
          })
        : (data.photos || []).map((p: any) => ({
            id: `pexels-photo-${p.id}`,
            kind: 'image' as const,
            thumb: p.src?.medium || p.src?.small || '',
            width: p.width,
            height: p.height,
            duration: 0,
            credit: `${p.photographer || 'Pexels'} on Pexels`,
            pageUrl: p.url || 'https://www.pexels.com',
            downloadUrl: p.src?.large2x || p.src?.original || p.src?.large,
          }));
    res.json({ results, page, hasMore: Boolean(data.next_page) });
  } catch (err: any) {
    res.status(502).json({ error: `Could not reach Pexels: ${cleanErrorMessage(err)}` });
  }
});

/** Only files from Pexels' own servers can be imported this way. */
function isPexelsFileUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && /(^|\.)pexels\.com$/i.test(u.hostname);
  } catch {
    return false;
  }
}

app.post('/api/jobs/:id/stock-import', async (req, res) => {
  const job = jobsMap.get(req.params.id);
  if (!job) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }
  const downloadUrl = String(req.body?.downloadUrl || '');
  const kind = req.body?.kind === 'image' ? 'image' : 'video';
  if (!isPexelsFileUrl(downloadUrl)) {
    res.status(400).json({ error: 'Only Pexels files can be imported here.' });
    return;
  }
  const ext = kind === 'image' ? (/\.png(\?|$)/i.test(downloadUrl) ? '.png' : '.jpg') : '.mp4';
  const stockId = String(req.body?.id || 'pexels').replace(/[^a-zA-Z0-9-]/g, '').slice(0, 60);
  const fileName = `${Date.now()}_${stockId}${ext}`;
  const filePath = path.join(UPLOAD_ROOT, fileName);
  try {
    const r = await fetch(downloadUrl, { redirect: 'follow' });
    if (!r.ok || !r.body) throw new Error(`Download failed (${r.status})`);
    // Redirects must stay on Pexels too
    if (r.url && !isPexelsFileUrl(r.url)) throw new Error('The download left Pexels, so it was stopped.');
    const total = Number(r.headers.get('content-length')) || 0;
    if (total > 1024 * 1024 * 1024) throw new Error('This file is too big (over 1 GB).');
    const buf = Buffer.from(await r.arrayBuffer());
    fs.writeFileSync(filePath, buf);
    const probed = await probeMedia(filePath, fileName);
    const item: MediaItem = {
      id: newMediaId(),
      file: fileName,
      url: `/media/${fileName}`,
      name: String(req.body?.name || stockId).slice(0, 120),
      source: 'pexels',
      credit: String(req.body?.credit || 'Pexels').slice(0, 160),
      pageUrl: isPexelsFileUrl(String(req.body?.pageUrl || '')) ? String(req.body.pageUrl) : 'https://www.pexels.com',
      ...probed,
    };
    res.json({ media: item });
  } catch (err: any) {
    try {
      fs.rmSync(filePath, { force: true });
    } catch {}
    res.status(502).json({ error: cleanErrorMessage(err) });
  }
});

/**
 * Mixes the footage's own sound and the voice-over at their places on the timeline into one
 * 16 kHz mono file, for making captions. Music is left out.
 */
async function buildSpeechMix(project: CaptionsProject, outPath: string): Promise<void> {
  const plan = speechMixPlan(project);
  if (plan.inputs.length === 0) {
    throw new Error('There is no speech to make captions from. Add footage with sound or a voice-over first.');
  }
  const args: string[] = ['-hide_banner', '-y'];
  const filters: string[] = [];
  plan.inputs.forEach((input, i) => {
    const mediaPath = path.join(UPLOAD_ROOT, path.basename(input.file));
    if (!fs.existsSync(mediaPath)) throw new Error(`A file used on the timeline is missing: ${input.file}`);
    args.push('-ss', input.inPoint.toFixed(3), '-t', input.duration.toFixed(3), '-i', mediaPath);
    const delayMs = Math.max(0, Math.round(input.start * 1000));
    filters.push(
      `[${i}:a]aresample=16000,aformat=channel_layouts=mono,volume=${input.volume.toFixed(3)},adelay=${delayMs}:all=1[a${i}]`
    );
  });
  const labels = plan.inputs.map((_, i) => `[a${i}]`).join('');
  filters.push(
    `${labels}amix=inputs=${plan.inputs.length}:normalize=0:dropout_transition=0,apad,atrim=0:${plan.length.toFixed(3)}[out]`
  );
  args.push('-filter_complex', filters.join(';'), '-map', '[out]', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', outPath);
  await execFileAsync(process.env.FFMPEG_PATH || 'ffmpeg', args, { windowsHide: true, maxBuffer: 1024 * 1024 * 16 });
}

/** Every uploaded file a project uses. */
function jobMediaFiles(job: JobRecord): string[] {
  const files = new Set<string>();
  if (job.project?.video?.file) files.add(path.basename(job.project.video.file));
  for (const m of job.project?.media ?? []) if (m?.file) files.add(path.basename(m.file));
  return [...files];
}

/** How much disk the saved (non-sample) projects use, so the Projects panel can show it. */
app.get('/api/storage', (_req, res) => {
  const sampleIds = new Set(createInitialSampleJobs().map((job) => job.id));
  let projectBytes = 0;
  let projectCount = 0;
  const missingMedia: string[] = [];
  for (const job of jobsMap.values()) {
    if (sampleIds.has(job.id) || job.sampleType) continue;
    projectCount++;
    projectBytes += directorySizeBytes(path.join(DATA_ROOT, job.id));
    const media = job.project.video?.file ? path.join(UPLOAD_ROOT, path.basename(job.project.video.file)) : '';
    try {
      if (media && fs.existsSync(media)) projectBytes += fs.statSync(media).size;
      else missingMedia.push(job.id);
    } catch {}
  }
  res.json({ projectCount, projectBytes, missingMedia });
});

app.get('/api/jobs', (_req, res) => {
  const list = Array.from(jobsMap.values()).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
  res.json({
    jobs: list,
    environment: {
      windowsShortRoot: process.env.UCS_JOBS_ROOT || DATA_ROOT,
      defaultAsrProvider: process.env.ASR_PROVIDER || 'local-whisper',
    },
  });
});

app.get('/api/jobs/:id', (req, res) => {
  const job = jobsMap.get(req.params.id);
  if (!job) {
    res.status(404).json({ error: 'Job not found' });
    return;
  }
  res.json(job);
});

app.patch('/api/jobs/:id', (req, res) => {
  const job = jobsMap.get(req.params.id);
  if (!job) {
    res.status(404).json({ error: 'Job not found' });
    return;
  }

  const title = sanitizeSettingString(req.body?.title, 120);
  if (!title) {
    res.status(400).json({ error: 'Title must be a non-empty string' });
    return;
  }

  const prevTitle = job.title;
  const prevUpdatedAt = job.updatedAt;
  job.title = title;
  job.updatedAt = new Date().toISOString();
  try {
    persistJobFiles(job);
    res.status(200).json({ job });
  } catch (err: any) {
    job.title = prevTitle;
    job.updatedAt = prevUpdatedAt;
    res.status(500).json({ error: cleanErrorMessage(err) });
  }
});

app.delete('/api/jobs/:id', (req, res) => {
  const jobId = req.params.id;
  const job = jobsMap.get(jobId);
  if (!job) {
    res.status(404).json({ error: 'Job not found' });
    return;
  }
  if (job.sampleType) {
    res.status(400).json({ error: 'Built-in reference sample clips cannot be deleted.' });
    return;
  }
  jobsMap.delete(jobId);
  // Clean up any connected SSE clients for this deleted job
  const clients = sseClients.get(jobId);
  if (clients) {
    for (const client of clients) {
      try {
        client.write(
          `data: ${JSON.stringify({
            jobId,
            stage: 'idle',
            progress: 0,
            message: 'Job was deleted',
          })}\n\n`
        );
        client.end();
      } catch {}
    }
    sseClients.delete(jobId);
  }
  try {
    const jobDir = path.join(DATA_ROOT, jobId);
    if (fs.existsSync(jobDir)) {
      fs.rmSync(jobDir, { recursive: true, force: true });
    }
  } catch {}
  // Forget the cached transcript and remove the uploaded file (unless another clip still uses it),
  // so uploading the same video again starts a brand-new project instead of reviving this one
  try {
    const uploaded = job.project?.video?.file;
    if (uploaded) {
      const hash = getFileSha256(path.join(UPLOAD_ROOT, uploaded));
      if (hash) forgetTranscripts(hash);
    }
    const usedElsewhere = new Set([...jobsMap.values()].flatMap((j) => jobMediaFiles(j)));
    for (const name of jobMediaFiles(job)) {
      const mediaPath = path.join(UPLOAD_ROOT, name);
      if (!usedElsewhere.has(name) && fs.existsSync(mediaPath)) fs.rmSync(mediaPath, { force: true });
    }
  } catch {}
  res.json({ deleted: jobId });
});

/* ------------------------------------------------------------------------------------------------
 * Save Video, frame by frame (faster than real time and never drops frames).
 * 1. POST /api/render/start: ffmpeg pulls 30 fps JPEG frames out of every footage clip once.
 * 2. The page fetches them (GET .../frame/:clip/:n), draws each frame with the same code as the
 *    preview and encodes it with the browser's own encoder (WebCodecs).
 * 3. It uploads the encoded picture and the sound mix (rendered offline), and POST .../finish joins
 *    them into an MP4. Sessions live in data/tmp/render/<id> and are removed when done.
 * ------------------------------------------------------------------------------------------------ */
const RENDER_FPS = 30;
const RENDER_ROOT = path.join(STORAGE_BASE, 'data', 'tmp', 'render');
const renderSessions = new Map<string, { dir: string; created: number; fps: number }>();
try {
  fs.rmSync(RENDER_ROOT, { recursive: true, force: true });
} catch {}

function renderSessionDir(id: string): string | null {
  return /^[a-z0-9-]{6,40}$/.test(id) ? (renderSessions.get(id)?.dir ?? null) : null;
}

function renderSession(id: string): { dir: string; created: number; fps: number } | null {
  return /^[a-z0-9-]{6,40}$/.test(id) ? (renderSessions.get(id) ?? null) : null;
}

function removeRenderSession(id: string) {
  const s = renderSessions.get(id);
  renderSessions.delete(id);
  if (s) {
    try {
      fs.rmSync(s.dir, { recursive: true, force: true });
    } catch {}
  }
}

// Sessions left behind by a closed window are removed after two hours
setInterval(() => {
  for (const [id, s] of renderSessions) if (Date.now() - s.created > 2 * 60 * 60 * 1000) removeRenderSession(id);
}, 10 * 60 * 1000).unref?.();

app.post('/api/render/start', express.json({ limit: '1mb' }), async (req, res) => {
  const clips: unknown[] = Array.isArray(req.body?.clips) ? req.body.clips.slice(0, 300) : [];
  const parsed: { file: string; inPoint: number; outPoint: number }[] = [];
  for (const c of clips) {
    const r = (c ?? {}) as Record<string, unknown>;
    const file = path.basename(String(r.file || ''));
    const inPoint = Number(r.inPoint);
    const outPoint = Number(r.outPoint);
    if (!file || !fs.existsSync(path.join(UPLOAD_ROOT, file)) || !(outPoint > inPoint) || inPoint < 0) {
      res.status(400).json({ error: `A clip's video file is missing: ${file || 'unknown'}` });
      return;
    }
    parsed.push({ file, inPoint, outPoint });
  }
  const requestedFps = Number(req.body?.fps) === 60 ? 60 : RENDER_FPS;
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const dir = path.join(RENDER_ROOT, id);
  fs.mkdirSync(dir, { recursive: true });
  renderSessions.set(id, { dir, created: Date.now(), fps: requestedFps });
  try {
    const frames: number[] = [];
    for (let i = 0; i < parsed.length; i++) {
      const c = parsed[i];
      // Longest side at most 1920 px: plenty for the frame, and quick to load
      const scale = "scale='if(gt(iw,ih),min(1920,iw),-2)':'if(gt(iw,ih),-2,min(1920,ih))'";
      await execFileAsync(
        process.env.FFMPEG_PATH || 'ffmpeg',
        [
          '-v', 'error', '-y',
          '-ss', c.inPoint.toFixed(3),
          '-i', path.join(UPLOAD_ROOT, c.file),
          '-t', (c.outPoint - c.inPoint + 1 / requestedFps).toFixed(3),
          '-an', '-vf', `fps=${requestedFps},${scale}`,
          '-q:v', '3', '-start_number', '0',
          path.join(dir, `c${i}_%06d.jpg`),
        ],
        { windowsHide: true, maxBuffer: 1024 * 1024 * 16, timeout: 15 * 60 * 1000 }
      );
      frames.push(fs.readdirSync(dir).filter((n) => n.startsWith(`c${i}_`)).length);
    }
    res.json({ id, fps: requestedFps, frames });
  } catch (err: any) {
    removeRenderSession(id);
    res.status(500).json({ error: `Could not read the video frames (${cleanErrorMessage(err)}). Is ffmpeg installed?` });
  }
});

app.get('/api/render/:id/frame/:clip/:n', (req, res) => {
  const dir = renderSessionDir(req.params.id);
  const clip = Number(req.params.clip);
  const n = Number(req.params.n);
  if (!dir || !Number.isInteger(clip) || !Number.isInteger(n) || clip < 0 || n < 0) {
    res.status(404).end();
    return;
  }
  const file = path.join(dir, `c${clip}_${String(n).padStart(6, '0')}.jpg`);
  if (!fs.existsSync(file)) {
    res.status(404).end();
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(file);
});

// The encoded picture (kind=video) or the sound mix (kind=audio), streamed straight to disk
app.post('/api/render/:id/upload/:kind', (req, res) => {
  const dir = renderSessionDir(req.params.id);
  const kind = req.params.kind;
  if (!dir || (kind !== 'video' && kind !== 'audio')) {
    res.status(404).json({ error: 'Unknown render' });
    return;
  }
  const out = fs.createWriteStream(path.join(dir, kind === 'video' ? 'video.bin' : 'audio.wav'));
  req.pipe(out);
  out.on('finish', () => res.json({ ok: true }));
  out.on('error', () => res.status(500).json({ error: 'Could not save the upload' }));
  req.on('error', () => out.destroy());
});

app.post('/api/render/:id/finish', express.json(), async (req, res) => {
  const id = req.params.id;
  const session = renderSession(id);
  const dir = session?.dir ?? null;
  const codec = String(req.body?.codec || '');
  if (!dir || !['h264', 'vp8', 'vp9'].includes(codec) || !fs.existsSync(path.join(dir, 'video.bin'))) {
    res.status(400).json({ error: 'Nothing to finish' });
    return;
  }
  const hasAudio = fs.existsSync(path.join(dir, 'audio.wav'));
  // "Clean up voice": FFT noise reduction, then loudness normalisation (-16 LUFS, a common level for
  // phones and social video). loudnorm resamples to 192 kHz, so go back to 48 kHz after it.
  const cleanFilter = hasAudio && req.body?.cleanVoice === true ? ['-af', 'afftdn=nf=-25,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000'] : [];
  const outPath = path.join(dir, 'out.mp4');
  const fps = req.body?.fps === 60 && session?.fps === 60 ? 60 : (session?.fps || RENDER_FPS);
  // Re-encode with libx264 to guarantee standard monotonic timestamps, clean keyframe indices,
  // and universal player compatibility across devices (preventing video freeze at GOP boundaries).
  const videoIn =
    codec === 'h264'
      ? ['-fflags', '+genpts', '-framerate', String(fps), '-f', 'h264', '-i', path.join(dir, 'video.bin')]
      : ['-f', 'ivf', '-i', path.join(dir, 'video.bin')];
  const videoOut = [
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-crf', '18',
    '-pix_fmt', 'yuv420p',
    '-max_muxing_queue_size', '1024',
  ];
  try {
    await execFileAsync(
      process.env.FFMPEG_PATH || 'ffmpeg',
      [
        '-v', 'error', '-y',
        ...videoIn,
        ...(hasAudio ? ['-i', path.join(dir, 'audio.wav')] : []),
        '-map', '0:v:0',
        ...(hasAudio ? ['-map', '1:a:0', '-c:a', 'aac', '-b:a', '160k', ...cleanFilter] : []),
        ...videoOut,
        '-movflags', '+faststart',
        outPath,
      ],
      { windowsHide: true, maxBuffer: 1024 * 1024 * 16, timeout: 15 * 60 * 1000 }
    );
    res.setHeader('Content-Type', 'video/mp4');
    res.sendFile(outPath, () => removeRenderSession(id));
  } catch (err: any) {
    removeRenderSession(id);
    res.status(500).json({ error: `Could not make the MP4 (${cleanErrorMessage(err)})` });
  }
});

// A file's sound as 48 kHz stereo WAV, so the page can mix it whatever the container or codec
// (the browser itself cannot read every format, e.g. sound inside an HEVC .mp4). 204 = no sound.
app.get('/api/media-audio/:file', async (req, res) => {
  const name = path.basename(String(req.params.file || ''));
  const mediaPath = path.join(UPLOAD_ROOT, name);
  if (!name || !fs.existsSync(mediaPath)) {
    res.status(404).end();
    return;
  }
  try {
    const { stdout } = (await execFileAsync(
      process.env.FFMPEG_PATH || 'ffmpeg',
      ['-v', 'error', '-i', mediaPath, '-map', '0:a:0?', '-vn', '-ac', '2', '-ar', '48000', '-c:a', 'pcm_s16le', '-f', 'wav', '-'],
      { encoding: 'buffer', maxBuffer: 1024 * 1024 * 1024, timeout: 5 * 60 * 1000, windowsHide: true } as any
    )) as unknown as { stdout: Buffer };
    // A WAV header alone (no samples) means the file has no sound track
    if (stdout.length <= 44) {
      res.status(204).end();
      return;
    }
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Cache-Control', 'no-store');
    res.send(stdout);
  } catch (err: any) {
    res.status(500).json({ error: `Could not read the sound of ${name} (${cleanErrorMessage(err)})` });
  }
});

app.delete('/api/render/:id', (req, res) => {
  removeRenderSession(req.params.id);
  res.json({ ok: true });
});

// Convert a browser-recorded .webm into a widely supported .mp4 (H.264 + AAC) using local ffmpeg
app.post(
  '/api/convert-mp4',
  express.raw({ type: ['video/*', 'application/octet-stream', 'application/x-binary'], limit: '1gb' }),
  async (req, res) => {
  const body = req.body as Buffer;
  if (!Buffer.isBuffer(body) || body.length === 0) {
    res.status(400).json({ error: 'No video received' });
    return;
  }
  const tmpDir = path.join(STORAGE_BASE, 'data', 'tmp');
  fs.mkdirSync(tmpDir, { recursive: true });
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const inPath = path.join(tmpDir, `in-${stamp}.webm`);
  const outPath = path.join(tmpDir, `out-${stamp}.mp4`);
  try {
    fs.writeFileSync(inPath, body);
    await execFileAsync(
      process.env.FFMPEG_PATH || 'ffmpeg',
      [
        '-y',
        '-i',
        inPath,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '18',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '160k',
        '-movflags',
        '+faststart',
        outPath,
      ],
      { maxBuffer: 1024 * 1024 * 64 }
    );
    res.setHeader('Content-Type', 'video/mp4');
    res.send(fs.readFileSync(outPath));
  } catch {
    res.status(500).json({ error: 'Could not convert to MP4. Is ffmpeg installed?' });
  } finally {
    for (const p of [inPath, outPath]) {
      try {
        fs.rmSync(p, { force: true });
      } catch {}
    }
  }
});

// Upload and serve custom Urdu fonts (.ttf, .otf, .woff, .woff2)
app.post('/api/fonts/upload', fontUpload.single('font'), (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'No font file uploaded' });
    return;
  }
  const ext = path.extname(req.file.originalname);
  const fontName = path.basename(req.file.originalname, ext);
  res.json({
    fontName,
    fileName: req.file.filename,
    fontUrl: `/fonts/${encodeURIComponent(req.file.filename)}`,
    size: req.file.size,
  });
});

app.get('/api/fonts', (_req, res) => {
  try {
    const files = fs.readdirSync(FONT_ROOT).filter((f) => /\.(ttf|otf|woff2?)$/i.test(f));
    const fonts = files.map((fileName) => {
      const ext = path.extname(fileName);
      const fontName = path.basename(fileName, ext);
      return {
        fontName,
        fileName,
        fontUrl: `/fonts/${encodeURIComponent(fileName)}`,
      };
    });
    res.json({ fonts });
  } catch {
    res.json({ fonts: [] });
  }
});

app.post('/api/transliterate', async (req, res) => {
  const romanText = String(req.body?.text || '').trim();
  if (!romanText) {
    res.status(400).json({ error: 'No text provided' });
    return;
  }

  try {
    if (process.env.GEMINI_API_KEY) {
      const transliterateModels = DEFAULT_GEMINI_MODELS;
      const raw = await generateWithFallback(transliterateModels, (modelName) => ({
        model: modelName,
        contents: `Convert this Roman Urdu / Punjabi phrase into accurate Perso-Arabic Urdu/Punjabi Nastaliq script. Preserve Punjabi words (like ویکھ, تئی, گئیاں, ملنگ, کدی, ماہی, سجنا) naturally in Urdu script. Return ONLY the Urdu script text with no quotes or explanation:\n${romanText}`,
      }));
      const out = normalizeUrduText(raw || '');
      if (out) {
        res.json({ urduText: out });
        return;
      }
    }
  } catch {}

  res.status(503).json({ error: 'AI transliteration temporarily busy, using local phonetic converter.' });
});

/** Translates caption lines using Gemini in batches; shared by /translate and multi-track /transcribe. */
async function translateLinesWithGemini(
  source: { id: string; text: string }[],
  language: string,
  sourceKind: 'ar' | 'ur' | 'en' | 'other' = 'ur'
): Promise<TranslationItem[]> {
  const sourceDesc =
    sourceKind === 'ar'
      ? 'Arabic Quranic / dua recitation lines (keep any Quranic or devotional wording accurate, reverent, and concise)'
      : sourceKind === 'en'
        ? 'English video caption lines'
        : 'Urdu / Punjabi / Hindi video caption lines';
  const translations: TranslationItem[] = [];
  for (const batch of batchLines(source)) {
    const raw = await generateWithFallback(DEFAULT_GEMINI_MODELS, (modelName) => ({
      model: modelName,
      contents: `Translate each of these ${sourceDesc} into natural, short ${language} suitable for video subtitles. Keep the meaning, tone and any names. Translate every line on its own and return one item per line with the same id.\n\n${JSON.stringify(batch)}`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING, description: 'The id of the line, unchanged' },
              translation: { type: Type.STRING, description: `The line in ${language}` },
            },
            required: ['id', 'translation'],
          },
        },
      },
    }));
    translations.push(...parseTranslationReply(raw, batch.map((b) => b.id)));
  }
  return translations;
}

// Translate every caption line into another language; the app merges the result by track cleanly.
app.post('/api/jobs/:id/translate', async (req, res) => {
  const job = jobsMap.get(req.params.id);
  if (!job) {
    res.status(404).json({ error: 'Job not found' });
    return;
  }
  if (!process.env.GEMINI_API_KEY) {
    res.status(400).json({ error: 'Translating needs a Gemini key. Add one in System Setup.' });
    return;
  }

  const language = normalizeTargetLanguage(req.body?.language ?? req.body?.target);
  // The app sends its current lines (edits may not be saved yet); otherwise the saved captions are used.
  const sent = Array.isArray(req.body?.lines) ? req.body.lines : null;
  const source: { id: string; text: string }[] = (sent ?? job.project.captions)
    .map((c: any) => ({ id: String(c?.id ?? ''), text: normalizeUrduText(String(c?.text ?? '')).trim() }))
    .filter((c: { id: string; text: string }) => c.id && c.text);
  if (source.length === 0) {
    res.status(400).json({ error: 'There are no captions to translate.' });
    return;
  }

  const reqSrc = req.body?.sourceLanguage;
  const sourceKind: 'ar' | 'ur' | 'en' | 'other' =
    reqSrc === 'ar' || isArabicVerseMode(job.asrLanguage ?? '') || job.project.style.sourceTrack === 'ar'
      ? 'ar'
      : reqSrc === 'en' || job.asrLanguage === 'en' || job.project.style.sourceTrack === 'en'
        ? 'en'
        : reqSrc === 'ur' || job.project.style.sourceTrack === 'ur'
          ? 'ur'
          : 'other';

  try {
    const translations = await translateLinesWithGemini(source, language, sourceKind);
    if (translations.length === 0) {
      res.status(502).json({ error: 'The translation came back empty. Please try again.' });
      return;
    }
    res.json({ language, translations, missing: source.length - translations.length });
  } catch (err: any) {
    res.status(500).json({ error: cleanErrorMessage(err) });
  }
});

app.post('/api/jobs', upload.single('video'), async (req, res) => {
  try {
    const duration = Number(req.body?.duration || 42.0);
    const jobId = `job-${Date.now().toString(36)}`;
    const uploadedFile = req.file;
    const title = req.body?.title || (uploadedFile ? uploadedFile.originalname : `Urdu Clip ${jobId}`);
    const asrProvider: AsrProviderId = req.body?.asrProvider === 'gemini-free' ? 'gemini-free' : 'local-whisper';
    const requestedAspect = typeof req.body?.aspect === 'string' ? req.body.aspect.trim() : '';
    const defaultAspect = isValidAspect(appSettings.defaultAspect) ? appSettings.defaultAspect : 'original';
    const aspect: AspectRatioPreset =
      isValidAspect(requestedAspect) && requestedAspect !== 'original'
        ? requestedAspect
        : defaultAspect !== 'original'
        ? defaultAspect
        : 'original';
    const nativeWidth = Number(req.body?.nativeWidth) || 1280;
    const nativeHeight = Number(req.body?.nativeHeight) || 720;
    const dimensions =
      aspect === 'original'
        ? { width: nativeWidth, height: nativeHeight }
        : ASPECT_DIMENSIONS[aspect];
    const requestedCredit = typeof req.body?.credit === 'string' ? req.body.credit.trim() : '';
    const defaultCredit = sanitizeSettingString(appSettings.defaultCredit, 80);
    const credit = requestedCredit || defaultCredit || '✨TIKTOK •@URDUSTUDIO✨';
    const defaultFont = sanitizeSettingString(appSettings.defaultFont, 80);
    const fontFamily = defaultFont || 'Noto Nastaliq Urdu';

    const videoUrl = uploadedFile ? `/media/${uploadedFile.filename}` : undefined;
    const fileName = uploadedFile ? uploadedFile.filename : 'input.mp4';

    const newProject: CaptionsProject = {
      video: {
        file: fileName,
        width: dimensions.width,
        height: dimensions.height,
        nativeWidth,
        nativeHeight,
        fps: 30,
        duration: Number(duration.toFixed(2)),
        aspect,
        fitMode: 'contain',
        blurPadding: true,
        zoom: 1,
        panX: 0,
        panY: 0,
        videoUrl,
      },
      style: {
        preset: 'retro-nastaliq',
        retro: true,
        emojiBlink: true,
        emojis: '😭💔🥀',
        credit,
        playLabel: true,
        roundedFrame: true,
        position: 0.58,
        fontFamily,
        grading: { ...DEFAULT_RETRO_GRADING },
      },
      captions: [],
      emojiSegments: [],
      words: [],
    };

    const job: JobRecord = {
      id: jobId,
      title,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: 'idle',
      progress: 0,
      statusMessage: 'Uploaded and ready for Urdu transcription',
      asrProvider,
      windowsShortPath: path.join(process.env.UCS_JOBS_ROOT || DATA_ROOT, jobId),
      project: newProject,
    };

    jobsMap.set(jobId, job);
    persistJobFiles(job);

    res.json({ jobId, job });
  } catch (err: any) {
    res.status(500).json({ error: cleanErrorMessage(err) });
  }
});

app.post('/api/jobs/:id/transcribe', async (req, res) => {
  const job = jobsMap.get(req.params.id);
  if (!job) {
    res.status(404).json({ error: 'Job not found. Please re-select or re-upload your clip.' });
    return;
  }

  const providerId: AsrProviderId = req.body?.asrProvider === 'gemini-free' ? 'gemini-free' : 'local-whisper';
  const requestedLanguage = String(req.body?.language || 'ur');
  const language = ['auto', 'ur', 'en', 'hi', 'pa', 'pa-Arab', 'pa-Guru', 'quran', 'ar-dua'].includes(requestedLanguage)
    ? requestedLanguage as 'auto' | 'ur' | 'en' | 'hi' | 'pa' | 'pa-Arab' | 'pa-Guru' | 'quran' | 'ar-dua'
    : 'ur';
  const promptHint: string | undefined = req.body?.promptHint;
  // Which engine wrote the current captions; put back if this run fails so the app's notes stay right.
  const previousProvider = job.asrProvider;
  job.asrProvider = providerId;
  let timingWavPath = '';
  let speechMixPath = '';

  try {
    job.status = 'extracting_audio';
    job.progress = 20;
    job.statusMessage = 'Extracting lightweight 16kHz mono audio...';
    broadcastJobEvent({
      jobId: job.id,
      stage: 'extracting_audio',
      progress: 20,
      message: job.statusMessage,
    });

    const jobDir = path.join(DATA_ROOT, job.id);
    fs.mkdirSync(jobDir, { recursive: true });
    const uploadedMediaPath = path.join(UPLOAD_ROOT, job.project.video.file);
    const mp3OutPath = path.join(jobDir, 'audio.mp3');
    // Lossless 16 kHz copy of the original for the aligner, Whisper and Gemini's parts; deleted
    // when transcription ends.
    timingWavPath = path.join(jobDir, TIMING_WAV_NAME);
    let mediaForAsr: string | undefined = undefined;
    let timingAudioPath: string | undefined = undefined;
    let leadingSilenceSec = 0;
    let silences: Silence[] = [];

    // A project with added footage or voice-over is captioned from the mix of their speech
    const mixPlan = speechMixPlan(job.project);
    let sourceMediaPath = uploadedMediaPath;
    if (!mixPlan.isPlainMain) {
      job.statusMessage = 'Mixing the speech from your footage and voice-over...';
      broadcastJobEvent({ jobId: job.id, stage: 'extracting_audio', progress: 20, message: job.statusMessage });
      speechMixPath = path.join(jobDir, 'speech-mix.wav');
      await buildSpeechMix(job.project, speechMixPath);
      sourceMediaPath = speechMixPath;
    }

    if (fs.existsSync(sourceMediaPath)) {
      mediaForAsr = sourceMediaPath;
      try {
        const { stderr: audioPreparationLog } = await execFileAsync(process.env.FFMPEG_PATH || 'ffmpeg', [
          '-hide_banner',
          '-y',
          '-i',
          sourceMediaPath,
          '-af',
          'silencedetect=noise=-42dB:d=0.25',
          '-vn',
          '-ac',
          '1',
          '-ar',
          '16000',
          '-b:a',
          '48k',
          mp3OutPath,
          '-vn',
          '-ac',
          '1',
          '-ar',
          '16000',
          '-c:a',
          'pcm_s16le',
          timingWavPath,
        ], { windowsHide: true });
        silences = parseSilenceLog(audioPreparationLog, job.project.video.duration);
        leadingSilenceSec = leadingSilence(silences);
        if (fs.existsSync(mp3OutPath)) {
          mediaForAsr = mp3OutPath;
        }
        if (fs.existsSync(timingWavPath)) timingAudioPath = timingWavPath;
      } catch {}
    }

    job.status = 'transcribing';
    job.progress = 55;
    job.statusMessage = providerId === 'local-whisper' ? 'Starting free offline speech recognition…' : 'Sending audio to Gemini for transcription…';
    broadcastJobEvent({
      jobId: job.id,
      stage: 'transcribing',
      progress: 55,
      message: job.statusMessage,
    });

    const provider = getAsrProvider(providerId);
    const warnings: string[] = [];
    const modelsUsed: string[] = [];
    const quranPhrases: RawPhrase[] = [];
    const words = await provider.transcribe(mediaForAsr, {
      warnings,
      modelsUsed,
      language,
      durationSec: job.project.video.duration,
      promptHint: promptHint || job.title,
      originalVideoPath: fs.existsSync(sourceMediaPath) ? sourceMediaPath : undefined,
      leadingSilenceSec,
      silences,
      timingAudioPath,
      force: req.body?.force === true,
      onPhrases: (p) => quranPhrases.push(...p),
      onStatus: (message, progress) => {
        job.progress = progress;
        job.statusMessage = message;
        broadcastJobEvent({ jobId: job.id, stage: 'transcribing', progress, message });
      },
      onProgress: (done, total) => {
        const progress = 55 + Math.round((done / Math.max(1, total)) * 28);
        job.progress = progress;
        job.statusMessage = `Listening to your video... part ${Math.min(done + 1, total)} of ${total}`;
        broadcastJobEvent({
          jobId: job.id,
          stage: 'transcribing',
          progress,
          message: job.statusMessage,
        });
      },
    });

    if (!Array.isArray(words) || words.length === 0) {
      throw new Error(
        'No words were transcribed. Check that the clip has audible speech and that the selected transcription engine is ready.'
      );
    }

    job.status = 'segmenting';
    job.progress = 85;
    job.statusMessage = isArabicVerseMode(language) ? 'Formatting the Arabic lines and Urdu translation...' : 'Segmenting words into Nastaliq lines...';
    broadcastJobEvent({
      jobId: job.id,
      stage: 'segmenting',
      progress: 85,
      message: job.statusMessage,
    });

    let captions: Caption[];
    if (isArabicVerseMode(language) && quranPhrases.length > 0) {
      const verses = [...quranPhrases].sort((a, b) => a.start - b.start);
      // Each timed word goes to the verse whose span holds its middle (else the nearest one), so the
      // aligner's exact times never drop a word or give it to two verses.
      const byVerse: Word[][] = verses.map(() => []);
      for (const w of words) {
        const mid = (w.start + w.end) / 2;
        let best = 0;
        let bestDist = Infinity;
        verses.forEach((v, i) => {
          const d = mid < v.start ? v.start - mid : mid > v.end ? mid - v.end : 0;
          if (d < bestDist) {
            bestDist = d;
            best = i;
          }
        });
        byVerse[best].push(w);
      }
      const requestedTracks = normalizeTrackList(req.body?.captionTracks);
      const sourceTrack: 'ar' | 'ur' | 'other' = isArabicVerseMode(language)
        ? 'ar'
        : language === 'ur' || language === 'pa' || language === 'pa-Arab'
          ? 'ur'
          : 'other';

      captions = verses.map((p, idx) => {
        const own = byVerse[idx];
        const mainText = p.display ?? p.text;
        const displayTokens = normalizeUrduText(mainText).split(/\s+/).filter(Boolean);
        const verseWords =
          own.length > 0 && own.length === displayTokens.length
            ? own
            : spreadPhraseWords(
                {
                  ...p,
                  text: mainText,
                  start: own.length > 0 ? Math.min(...own.map((w) => w.start)) : p.start,
                  end: own.length > 0 ? Math.max(...own.map((w) => w.end)) : p.end,
                },
                job.project.video.duration
              );
        const start = own.length > 0 ? Math.min(...own.map((w) => w.start)) : p.start;
        const end = own.length > 0 ? Math.max(...own.map((w) => w.end)) : p.end;
        const urText = p.translation?.trim();
        const enText = p.translationEn?.trim();
        const preferEnLegacy = requestedTracks?.includes('en') && !requestedTracks.includes('ur');
        return {
          id: `c${idx + 1}`,
          start,
          end,
          text: mainText,
          translation: (preferEnLegacy ? enText : urText) || urText || enText,
          translations: {
            ar: mainText,
            ...(urText ? { ur: urText } : {}),
            ...(enText ? { en: enText } : {}),
          },
          // A dua has no Surah/Ayah; in Quran mode an empty reference stays empty
          ...(language === 'quran' && p.verseRef ? { verseRef: p.verseRef } : {}),
          fadeOut: false,
          words: verseWords,
        };
      });
      // Give the clip the Quran style the first time only, so a re-run keeps the person's own choices.
      const quranPacks = ['quran-gold', 'tilawat-noor'];
      if (!quranPacks.includes(job.project.style.preset)) {
        const pack = STYLE_PACKS.find((p) => p.id === 'quran-gold');
        if (pack) job.project = applyStylePack(job.project, pack);
      }
      job.project.style.sourceTrack = sourceTrack;
      const defaultArabicTracks = requestedTracks ?? ['ar', 'ur'];
      Object.assign(job.project.style, stylePatchForTracks(job.project.style, defaultArabicTracks, captions));
      if (language === 'ar-dua') {
        warnings.push('The Arabic and the translation were written by AI: check them against a trusted book before you publish.');
      }
    } else {
      if (isArabicVerseMode(language)) {
        warnings.push('Arabic with Urdu translation needs the free Gemini engine; these lines have no translation or اعراب.');
      }
      const sourceTrack: 'ar' | 'ur' | 'en' | 'other' =
        isArabicVerseMode(language)
          ? 'ar'
          : language === 'en'
            ? 'en'
            : language === 'ur' || language === 'pa' || language === 'pa-Arab'
              ? 'ur'
              : 'other';
      captions = segmentWordsToCaptions(words, job.project.video.duration);
      job.project.style.sourceTrack = sourceTrack;
      const requestedTracks = normalizeTrackList(req.body?.captionTracks);
      if (requestedTracks) {
        Object.assign(job.project.style, stylePatchForTracks(job.project.style, requestedTracks, captions));
      } else {
        job.project.style.captionTracks = [sourceTrack];
        job.project.style.showTranslation = false;
      }
    }

    const wantedTracks = normalizeTrackList(req.body?.captionTracks) ?? job.project.style.captionTracks ?? [];
    const activeSrc = job.project.style.sourceTrack ?? 'ur';
    const missingEn = activeSrc === 'en' ? [] : captions.filter((c) => !c.translations?.en?.trim());
    if (missingEn.length > 0 && wantedTracks.includes('en')) {
      if (process.env.GEMINI_API_KEY) {
        try {
          job.statusMessage = 'Translating captions into English...';
          broadcastJobEvent({
            jobId: job.id,
            stage: 'segmenting',
            progress: 92,
            message: job.statusMessage,
          });
          const enItems = await translateLinesWithGemini(
            missingEn.map((c) => ({ id: c.id, text: c.text })),
            'English',
            activeSrc
          );
          captions = mergeTrackTranslations(captions, enItems, 'English', job.project.style);
        } catch (err: any) {
          warnings.push(`English translation could not be finished (${cleanErrorMessage(err)}). You can retry in the Captions tab.`);
        }
      } else {
        warnings.push('English translation skipped: add a Gemini key in System Setup to auto-translate.');
      }
    }

    const missingUr = activeSrc === 'ur' ? [] : captions.filter((c) => !c.translations?.ur?.trim());
    if (missingUr.length > 0 && wantedTracks.includes('ur')) {
      if (process.env.GEMINI_API_KEY) {
        try {
          job.statusMessage = 'Translating captions into Urdu...';
          broadcastJobEvent({
            jobId: job.id,
            stage: 'segmenting',
            progress: 95,
            message: job.statusMessage,
          });
          const urItems = await translateLinesWithGemini(
            missingUr.map((c) => ({ id: c.id, text: c.text })),
            'Urdu',
            activeSrc
          );
          captions = mergeTrackTranslations(captions, urItems, 'Urdu', job.project.style);
        } catch (err: any) {
          warnings.push(`Urdu translation could not be finished (${cleanErrorMessage(err)}). You can retry in the Captions tab.`);
        }
      } else {
        warnings.push('Urdu translation skipped: add a Gemini key in System Setup to auto-translate.');
      }
    }

    if (captions.length === 0) {
      throw new Error('Transcription returned no usable caption timings. Try another clip or ASR provider.');
    }
    const emojiSegments = detectSilentGapsForEmojis(
      captions,
      job.project.video.duration,
      job.project.style.emojis
    );

    job.project.words = words;
    job.project.captions = captions;
    job.project.emojiSegments = emojiSegments;
    job.status = 'completed';
    // Which model wrote these captions (a cached result keeps the names from the run that made it).
    if (providerId === 'local-whisper') job.asrModel = `whisper-${selectedWhisperModel()}`;
    else if (modelsUsed.length > 0) job.asrModel = [...new Set(modelsUsed)].join(', ');
    else if (previousProvider !== providerId) job.asrModel = undefined;
    job.asrLanguage = language;
    job.progress = 100;
    job.statusMessage = language === 'ar-dua' && quranPhrases.length > 0
      ? `Created ${captions.length} Arabic lines with Urdu translation (${words.length} words)${warnings.length ? ` — Warning: ${warnings.join(' ')}` : ''}`
      : language === 'quran'
      ? `Created ${captions.length} Quranic verses with Urdu translation (${words.length} words)${warnings.length ? ` — Warning: ${warnings.join(' ')}` : ''}`
      : language === 'en'
      ? `Created ${captions.length} English captions (${words.length} words)${warnings.length ? ` — Warning: ${warnings.join(' ')}` : ''}`
      : `Created ${captions.length} Urdu captions (${words.length} words)${warnings.length ? ` — Warning: ${warnings.join(' ')}` : ''}`;
    job.updatedAt = new Date().toISOString();

    persistJobFiles(job);
    broadcastJobEvent({
      jobId: job.id,
      stage: 'completed',
      progress: 100,
      message: job.statusMessage,
    });

    res.json(job);
  } catch (err: any) {
    const cleanMsg = cleanErrorMessage(err);
    job.asrProvider = previousProvider;
    job.status = 'idle';
    job.progress = 0;
    job.statusMessage = cleanMsg;
    persistJobFiles(job);
    broadcastJobEvent({
      jobId: job.id,
      stage: 'idle',
      progress: 0,
      message: cleanMsg,
    });
    res.status(500).json({ error: cleanMsg });
  } finally {
    for (const temp of [timingWavPath, speechMixPath]) {
      if (!temp) continue;
      try {
        fs.rmSync(temp, { force: true });
      } catch {}
    }
  }
});

app.put('/api/jobs/:id/captions', (req, res) => {
  const job = jobsMap.get(req.params.id);
  if (!job) {
    res.status(404).json({ error: 'Job not found' });
    return;
  }

  const incomingProject: CaptionsProject = req.body.project || req.body;
  if (incomingProject && incomingProject.captions) {
    incomingProject.captions = clampNonOverlappingCaptions(
      incomingProject.captions,
      incomingProject.video?.duration || job.project.video.duration
    );
    job.project = incomingProject;
    job.updatedAt = new Date().toISOString();
    persistJobFiles(job);
  }

  res.json(job);
});

app.post('/api/jobs/:id/suggest-emojis', async (req, res) => {
  const job = jobsMap.get(req.params.id);
  if (!job) {
    res.status(404).json({ error: 'Job not found' });
    return;
  }

  try {
    const linesSummary = job.project.captions
      .map((c) => `[${c.start}s - ${c.end}s]: ${c.text}`)
      .join('\n');

    const rawText = await generateWithFallback(
      DEFAULT_GEMINI_MODELS,
      (modelName) => ({
        model: modelName,
        contents: `Analyze these Urdu / Punjabi poetic video captions:
${linesSummary || 'تسی شعر سنایا نا۔ ایڈی وی او سونی نہیں میں فیر اودے تے رہ گیا۔'}

Suggest 4 distinct 3-emoji clusters (e.g. 😭💔🥀, 🥺🌙💭, 🔥👑✨, 🥀🕯️🖤) that match the emotional mood of these lines.`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                emojis: { type: Type.STRING, description: 'Cluster of 3 emojis' },
                sentimentUrdu: { type: Type.STRING, description: 'Short mood label in Urdu' },
                explanation: { type: Type.STRING, description: 'Brief English explanation' },
              },
              required: ['emojis', 'sentimentUrdu', 'explanation'],
            },
          },
        },
      })
    );

    const suggestions = JSON.parse(rawText) as EmojiSuggestion[];
    res.json({ suggestions });
  } catch (err: any) {
    res.status(500).json({
      error: cleanErrorMessage(err),
    });
  }
});

app.get('/api/jobs/:id/events', (req, res) => {
  const jobId = req.params.id;
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  if (!sseClients.has(jobId)) {
    sseClients.set(jobId, new Set());
  }
  sseClients.get(jobId)!.add(res);

  const job = jobsMap.get(jobId);
  if (job) {
    res.write(
      `data: ${JSON.stringify({
        jobId: job.id,
        stage: job.status,
        progress: job.progress,
        message: job.statusMessage,
      })}\n\n`
    );
  }

  req.on('close', () => {
    sseClients.get(jobId)?.delete(res);
  });
});

app.get('/api/jobs/:id/download/:file', (req, res) => {
  const job = jobsMap.get(req.params.id);
  if (!job) {
    res.status(404).json({ error: 'Job not found' });
    return;
  }

  persistJobFiles(job);
  const jobDir = path.join(DATA_ROOT, job.id);
  const requested = req.params.file;

  const allowedFiles: Record<string, { filePath: string; mime: string; downloadName: string }> = {
    'captions.json': {
      filePath: path.join(jobDir, 'captions.json'),
      mime: 'application/json',
      downloadName: `${job.id}-captions.json`,
    },
    'transcript.json': {
      filePath: path.join(jobDir, 'transcript.json'),
      mime: 'application/json',
      downloadName: `${job.id}-transcript.json`,
    },
    'captions.srt': {
      filePath: path.join(jobDir, 'captions.srt'),
      mime: 'text/plain; charset=utf-8',
      downloadName: `${job.id}.srt`,
    },
  };

  if (allowedFiles[requested] && fs.existsSync(allowedFiles[requested].filePath)) {
    const info = allowedFiles[requested];
    res.setHeader('Content-Type', info.mime);
    res.setHeader('Content-Disposition', `attachment; filename="${info.downloadName}"`);
    res.sendFile(info.filePath);
    return;
  }

  res.status(404).json({ error: `Artifact ${requested} not found` });
});

/** In the desktop app the offline page cache is switched off and any old one removed. */
function disableServiceWorkerForDesktop() {
  if (process.env.UCS_DESKTOP !== '1') return;
  app.get('/registerSW.js', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res
      .type('application/javascript')
      .send("if('serviceWorker' in navigator){navigator.serviceWorker.getRegistrations().then(function(r){r.forEach(function(x){x.unregister()})})}");
  });
  app.get('/sw.js', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(404).end();
  });
}

async function startServer() {
  disableServiceWorkerForDesktop();
  const PORT = Number(process.env.PORT || 3000);
  const HOST = process.env.HOST || '127.0.0.1';
  const distPath = process.env.UCS_DIST_DIR || path.resolve(process.cwd(), 'dist');
  // `npm run dev` always uses the live source (Vite), even when an old dist/ build is lying around;
  // the desktop app (NODE_ENV=production) and `npm start` serve dist/.
  const isDev =
    process.env.NODE_ENV === 'development' ||
    (process.env.NODE_ENV !== 'production' && process.env.npm_lifecycle_event === 'dev');
  console.log(isDev || !fs.existsSync(distPath) ? 'Serving the live source (Vite).' : `Serving the build in ${distPath}.`);

  if (!isDev && fs.existsSync(distPath)) {
    // 1. Explicitly serve hashed assets in /assets with fallthrough: false so missing files return 404, never index.html
    const assetsPath = path.join(distPath, 'assets');
    if (fs.existsSync(assetsPath)) {
      app.use('/assets', express.static(assetsPath, {
        immutable: true,
        maxAge: '1y',
        fallthrough: false,
      }));
    }

    // 2. Serve other static files (icons, manifests, sw.js) with non-caching headers for service worker/html
    app.use(express.static(distPath, {
      setHeaders: (res, filePath) => {
        if (
          filePath.endsWith('.html') ||
          filePath.endsWith('sw.js') ||
          filePath.endsWith('registerSW.js') ||
          filePath.endsWith('.webmanifest')
        ) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          res.setHeader('Pragma', 'no-cache');
          res.setHeader('Expires', '0');
        }
      },
    }));

    // 3. Return 404 for any missing asset or media extension to prevent index.html injection
    app.all(/\.(js|css|png|jpg|jpeg|gif|svg|ico|woff|woff2|ttf|eot|json|map|wasm|tflite)$/, (_req, res) => {
      res.status(404).type('text/plain').send('Asset not found');
    });

    // 4. SPA catch-all for application routes
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    try {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } catch {
      if (fs.existsSync(distPath)) {
        app.use(express.static(distPath));
        app.all(/\.(js|css|png|jpg|jpeg|gif|svg|ico|woff|woff2|ttf|eot|json|map|wasm|tflite)$/, (_req, res) => {
          res.status(404).type('text/plain').send('Asset not found');
        });
        app.get('*', (_req, res) => {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          res.sendFile(path.join(distPath, 'index.html'));
        });
      }
    }
  }

  // Return JSON (not an HTML error page) for upload validation and other middleware errors.
  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (res.headersSent) return;
    const declaredStatus = Number(err?.statusCode ?? err?.status);
    const status = err instanceof multer.MulterError
      ? 400
      : Number.isFinite(declaredStatus) && declaredStatus >= 400 && declaredStatus < 600
      ? declaredStatus
      : 500;
    res.status(status).json({ error: cleanErrorMessage(err) });
  });

  const listenOn = (port: number) =>
    new Promise<ReturnType<typeof app.listen>>((resolve, reject) => {
      const server = app.listen(port, HOST, () => {
        const address = server.address();
        const actualPort = address && typeof address === 'object' ? address.port : port;
        console.log(`Husnexa Captionit server listening on http://${HOST}:${actualPort}`);
        resolve(server);
      });
      server.once('error', reject);
    });
  try {
    return await listenOn(PORT);
  } catch (err: any) {
    // The desktop app asks for the same port every time (so its saved preferences stay); if something
    // else is using it, any free port still works
    if (err?.code === 'EADDRINUSE' && process.env.UCS_PORT_FALLBACK === '1' && PORT !== 0) {
      console.warn(`Port ${PORT} is busy; using another one.`);
      return await listenOn(0);
    }
    throw err;
  }
}

export const serverReady = startServer();

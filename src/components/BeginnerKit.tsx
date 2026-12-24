import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileText,
  HelpCircle,
  Keyboard,
  KeyRound,
  Loader2,
  MoreHorizontal,
  Redo2,
  RefreshCw,
  Settings2,
  Undo2,
  X,
  Trash2,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { updateLabel, useDesktopUpdate } from '../utils/desktopUpdate';
import { BATCH_RATIOS, type ExportFps, type ExportQuality } from '../utils/exportPresets';

/* ------------------------------------------------------------------ */
/* Step bar: 1 Upload -> 2 Check captions -> 3 Export                   */
/* ------------------------------------------------------------------ */

export type FlowStep = 1 | 2 | 3;

export const StepBar: React.FC<{
  step: FlowStep;
  hasCaptions: boolean;
  onGo: (step: FlowStep) => void;
}> = ({ step, hasCaptions, onGo }) => {
  const items: { n: FlowStep; label: string; enabled: boolean }[] = [
    { n: 1, label: 'Upload', enabled: true },
    { n: 2, label: 'Check captions', enabled: true },
    { n: 3, label: 'Save video', enabled: hasCaptions },
  ];
  return (
    <ol className="hidden sm:flex items-center gap-1.5 text-xs">
      {items.map((item, idx) => {
        const done = item.n < step;
        const current = item.n === step;
        return (
          <React.Fragment key={item.n}>
            {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-slate-700" />}
            <li>
              <button
                type="button"
                disabled={!item.enabled}
                onClick={() => onGo(item.n)}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border transition-colors whitespace-nowrap disabled:opacity-40 ${
                  current
                    ? 'bg-amber-500 text-on-accent border-amber-500 font-semibold'
                    : done
                    ? 'text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/10'
                    : 'text-slate-400 border-slate-700 hover:text-slate-200'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full flex items-center justify-center text-[11px] font-bold ${
                    current ? 'bg-slate-950/20' : done ? 'bg-emerald-500/20' : 'bg-slate-800'
                  }`}
                >
                  {done ? <Check className="w-3 h-3" /> : item.n}
                </span>
                {item.label}
              </button>
            </li>
          </React.Fragment>
        );
      })}
    </ol>
  );
};

/* ------------------------------------------------------------------ */
/* Progress card shown while a video is uploading / being transcribed   */
/* ------------------------------------------------------------------ */

const TRANSCRIPTION_STEPS = [
  { id: 'uploading', label: 'Upload video', detail: 'Sending your clip to the studio.' },
  { id: 'extracting_audio', label: 'Prepare audio', detail: 'Extracting sound and checking for silence.' },
  { id: 'transcribing', label: 'Recognize speech', detail: 'Listening for Urdu/Punjabi words and matching their timing.' },
  { id: 'segmenting', label: 'Build caption timeline', detail: 'Grouping the words into readable caption lines.' },
  { id: 'completed', label: 'Finish project', detail: 'Saving the transcript with your video.' },
];

function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.ceil(seconds));
  if (total < 60) return `${total} sec`;
  const minutes = Math.floor(total / 60);
  const remainingSeconds = total % 60;
  return remainingSeconds > 0 ? `${minutes} min ${remainingSeconds} sec` : `${minutes} min`;
}

export const ProgressOverlay: React.FC<{
  visible: boolean;
  uploading: boolean;
  stage?: string;
  message?: string;
  progress?: number;
  videoDurationSec?: number;
  /** The language being written, e.g. "Quran Tilawat" (left out = Urdu/Punjabi). */
  languageName?: string;
  onCancel: () => void;
}> = ({ visible, uploading, stage, message, progress, videoDurationSec = 30, languageName, onCancel }) => {
  const [elapsedSec, setElapsedSec] = useState(0);
  const [stageElapsedSec, setStageElapsedSec] = useState(0);
  const startedAtRef = useRef<number | null>(null);
  const stageStartedAtRef = useRef<number | null>(null);
  const activeStage = uploading ? 'uploading' : stage || 'transcribing';

  useEffect(() => {
    if (!visible) {
      startedAtRef.current = null;
      setElapsedSec(0);
      setStageElapsedSec(0);
      return;
    }
    startedAtRef.current = Date.now();
    const updateElapsed = () => {
      const now = Date.now();
      setElapsedSec(Math.floor((now - (startedAtRef.current || now)) / 1000));
      setStageElapsedSec(Math.floor((now - (stageStartedAtRef.current || now)) / 1000));
    };
    updateElapsed();
    const timer = window.setInterval(updateElapsed, 1000);
    return () => window.clearInterval(timer);
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    stageStartedAtRef.current = Date.now();
    setStageElapsedSec(0);
  }, [visible, activeStage]);

  if (!visible) return null;
  const stepIndex = TRANSCRIPTION_STEPS.findIndex((step) => step.id === activeStage);
  const activeStep = TRANSCRIPTION_STEPS[Math.max(0, stepIndex)];
  const expectedTranscriptionSec = Math.max(25, 12 + videoDurationSec * 0.9);
  let estimatedRemaining: number | null = null;
  if (activeStage === 'transcribing') {
    const chunkProgress = progress === undefined ? 0 : Math.max(0, Math.min(0.95, (progress - 55) / 28));
    estimatedRemaining = chunkProgress > 0.05
      ? stageElapsedSec * (1 - chunkProgress) / chunkProgress
      : expectedTranscriptionSec - stageElapsedSec;
  } else if (activeStage === 'extracting_audio') {
    estimatedRemaining = 8 - stageElapsedSec;
  } else if (activeStage === 'segmenting') {
    estimatedRemaining = 5 - stageElapsedSec;
  }
  const progressKnown = typeof progress === 'number' && Number.isFinite(progress);
  const pct = progressKnown ? Math.max(0, Math.min(100, progress)) : undefined;
  const title = activeStage === 'uploading'
    ? 'Uploading your video'
    : activeStage === 'extracting_audio'
    ? 'Preparing the audio'
    : activeStage === 'segmenting'
    ? 'Building your caption timeline'
    : activeStage === 'completed'
    ? 'Finishing up'
    : `Writing ${languageName ?? 'Urdu/Punjabi'} captions`;
  const detail = message || activeStep?.detail || 'Working on your video.';
  return (
    <div className="fixed inset-0 z-50 bg-app/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-xl rounded-2xl bg-panel border border-slate-700 p-5 sm:p-6 shadow-2xl">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/10">
            <Loader2 className="w-5 h-5 text-amber-400 animate-spin" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold text-ink">{title}</h2>
            <p className="mt-1 text-sm leading-relaxed text-slate-400">{detail}</p>
          </div>
        </div>

        <div className="mt-5 rounded-xl border border-slate-800 bg-app/70 p-4">
          <div className="mb-2 flex items-center justify-between gap-3 text-xs">
            <span className="font-medium text-slate-300">{progressKnown ? 'Overall progress' : 'Working'}</span>
            <span className="font-mono tabular-nums text-slate-400">{progressKnown ? `${Math.round(pct!)}%` : 'In progress'}</span>
          </div>
          <div
            className="relative h-2.5 overflow-hidden rounded-full bg-slate-800"
            role="progressbar"
            aria-label="Transcription progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
          >
            {progressKnown ? (
              <div className="relative h-full rounded-full bg-amber-400 transition-[width] duration-700 ease-out" style={{ width: `${pct}%` }}>
                {activeStage === 'transcribing' && <div className="absolute inset-0 animate-pulse rounded-full bg-white/20" />}
              </div>
            ) : (
              <div className="h-full w-1/3 rounded-full bg-amber-400 animate-[progress-slide_1.6s_ease-in-out_infinite]" />
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs">
            <span className="text-slate-500">Elapsed <span className="ml-1 font-mono tabular-nums text-slate-300">{formatDuration(elapsedSec)}</span></span>
            <span className="text-slate-500">Time left <span className="ml-1 font-mono tabular-nums text-amber-200">
              {uploading ? 'Estimating…' : estimatedRemaining !== null && estimatedRemaining > 0 ? `~${formatDuration(estimatedRemaining)}` : estimatedRemaining !== null ? 'Finishing up' : 'Estimating…'}
            </span></span>
          </div>
          {!uploading && estimatedRemaining !== null && estimatedRemaining <= 0 && (
            <p className="mt-2 text-[11px] text-slate-500">Taking longer than the initial estimate; the app is still working.</p>
          )}
        </div>

        <ol className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {TRANSCRIPTION_STEPS.map((step, index) => {
            const complete = index < stepIndex;
            const current = index === stepIndex;
            return (
              <li key={step.id} className={`flex min-w-0 items-start gap-2.5 rounded-lg border px-3 py-2.5 ${current ? 'border-amber-500/30 bg-amber-500/5' : 'border-slate-800 bg-app/40'}`}>
                <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${complete ? 'bg-emerald-500/15 text-emerald-300' : current ? 'bg-amber-500/15 text-amber-300' : 'bg-slate-800 text-slate-500'}`}>
                  {complete ? <Check className="h-3 w-3" /> : current ? <Loader2 className="h-3 w-3 animate-spin" /> : index + 1}
                </span>
                <span className="min-w-0">
                  <span className={`block text-xs font-medium ${current ? 'text-slate-100' : 'text-slate-400'}`}>{step.label}</span>
                  <span className="mt-0.5 block text-[11px] leading-relaxed text-slate-500">{step.detail}</span>
                </span>
              </li>
            );
          })}
        </ol>
        <div className="mt-4 text-center">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-slate-700 px-4 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
          >
            {uploading ? 'Cancel upload' : 'Stop'}
          </button>
        </div>
        <p className="mt-3 text-center text-[11px] text-slate-500">The remaining time is an estimate and may change with clip length and connection speed.</p>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Undo / redo buttons                                                  */
/* ------------------------------------------------------------------ */

export const UndoRedo: React.FC<{
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
}> = ({ canUndo, canRedo, onUndo, onRedo }) => {
  const cls =
    'p-1.5 rounded-lg border border-slate-700 bg-app text-slate-300 hover:bg-slate-800 disabled:opacity-35 disabled:hover:bg-app';
  return (
    <div className="flex items-center gap-1">
      <button type="button" className={cls} disabled={!canUndo} onClick={onUndo} title="Undo (Ctrl+Z)">
        <Undo2 className="w-3.5 h-3.5" />
      </button>
      <button type="button" className={cls} disabled={!canRedo} onClick={onRedo} title="Redo (Ctrl+Y)">
        <Redo2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* "Captions out of sync?" helper                                       */
/* ------------------------------------------------------------------ */

export const SyncHelper: React.FC<{ onShift: (deltaSec: number) => void; resetKey: string }> = ({
  onShift,
  resetKey,
}) => {
  const [open, setOpen] = useState(false);
  const [total, setTotal] = useState(0);
  const boxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => setTotal(0), [resetKey]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  const nudge = (delta: number) => {
    onShift(delta);
    setTotal((t) => Number((t + delta).toFixed(2)));
  };

  const btn =
    'flex-1 px-3 py-2 text-xs font-medium rounded-lg border border-slate-700 bg-app hover:bg-slate-800 text-slate-100';

  return (
    <div className="relative" ref={boxRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-700 bg-app hover:bg-slate-800 text-slate-200 flex items-center gap-1.5 whitespace-nowrap"
        title="Fix captions that appear too early or too late"
      >
        <Clock className="w-3.5 h-3.5 text-amber-400" />
        <span className="hidden lg:inline">Out of sync?</span>
      </button>
      {open && (
        <div className="absolute left-0 top-full mt-2 z-40 w-72 rounded-xl border border-slate-700 bg-panel p-3 shadow-2xl">
          <p className="text-xs text-slate-300">
            Play the video and listen. Then tell me what you see:
          </p>
          <div className="mt-2.5 space-y-2">
            <div>
              <p className="text-[11px] text-slate-500 mb-1">Captions appear <b>before</b> the voice</p>
              <div className="flex gap-1.5">
                <button type="button" className={btn} onClick={() => nudge(0.1)}>
                  Move later 0.1s
                </button>
                <button type="button" className={btn} onClick={() => nudge(0.5)}>
                  Move later 0.5s
                </button>
              </div>
            </div>
            <div>
              <p className="text-[11px] text-slate-500 mb-1">Captions appear <b>after</b> the voice</p>
              <div className="flex gap-1.5">
                <button type="button" className={btn} onClick={() => nudge(-0.1)}>
                  Move earlier 0.1s
                </button>
                <button type="button" className={btn} onClick={() => nudge(-0.5)}>
                  Move earlier 0.5s
                </button>
              </div>
            </div>
          </div>
          <p className="mt-2.5 text-[11px] text-slate-500">
            Moved so far: <span className="text-slate-300">{total > 0 ? '+' : ''}{total.toFixed(1)}s</span>. Use Undo to
            go back.
          </p>
        </div>
      )}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Export step                                                          */
/* ------------------------------------------------------------------ */

export const ExportStep: React.FC<{
  captionCount: number;
  srtHref: string;
  srtName: string;
  recording: boolean;
  converting: boolean;
  error?: string;
  /** 0-1 while the MP4 is saved frame by frame (undefined while recording in real time). */
  progress?: number;
  phase?: string;
  onSave: (mode: 'composite' | 'overlay', format: 'mp4' | 'webm') => void;
  /** Current canvas shape and dimensions shown as a read-only summary. */
  currentAspect?: string;
  currentWidth?: number;
  currentHeight?: number;
  onBackToEdit?: () => void;
  quality?: ExportQuality;
  onQualityChange?: (q: ExportQuality) => void;
  fps?: ExportFps;
  onFpsChange?: (f: ExportFps) => void;
  /** Saves one MP4 per aspect ratio, one after the other. */
  onBatchExport?: (ratios: string[]) => void;
  /** True when some captions have a translation (offers the bilingual caption file). */
  hasTranslation?: boolean;
  onDownloadBilingualSrt?: () => void;
  cleanVoice?: boolean;
  onCleanVoiceChange?: (on: boolean) => void;
  onBack: () => void;
}> = ({
  captionCount,
  srtHref,
  srtName,
  recording,
  converting,
  error,
  progress,
  phase,
  onSave,
  currentAspect,
  currentWidth,
  currentHeight,
  onBackToEdit,
  quality = '1080p',
  onQualityChange,
  fps = 30,
  onFpsChange,
  onBatchExport,
  hasTranslation,
  onDownloadBilingualSrt,
  cleanVoice,
  onCleanVoiceChange,
  onBack,
}) => {
  const busy = recording || converting;
  const [batchRatios, setBatchRatios] = useState<string[]>(['9:16', '16:9']);
  const toggleRatio = (ratio: string) =>
    setBatchRatios((cur) => (cur.includes(ratio) ? cur.filter((r) => r !== ratio) : [...cur, ratio]));
  const framed = recording && typeof progress === 'number';
  return (
    <div className="h-full overflow-y-auto p-5 sm:p-8">
      <div className="max-w-lg mx-auto text-center">
        <h2 className="text-xl sm:text-2xl font-bold text-ink font-display">Save your captioned video</h2>
        <p className="mt-2 text-sm text-slate-400">
          {captionCount > 0
            ? `${captionCount} captions are ready. Press the button to save the video as an MP4.`
            : 'There are no captions yet. Go back and add some first.'}
        </p>

        <button
          type="button"
          disabled={busy || captionCount === 0}
          onClick={() => onSave('composite', 'mp4')}
          className="mt-6 w-full sm:w-auto px-8 py-4 text-base font-semibold text-on-accent bg-amber-500 hover:bg-amber-400 disabled:opacity-60 rounded-xl transition-colors inline-flex items-center justify-center gap-2.5"
        >
          {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <Download className="w-5 h-5" />}
          {framed
            ? `Saving… ${Math.round((progress ?? 0) * 100)}%`
            : recording
            ? 'Saving... keep this window open'
            : converting
            ? 'Making your MP4...'
            : 'Download video (MP4)'}
        </button>

        <div className="mt-6 flex items-center justify-between gap-3 rounded-xl border border-slate-700/80 bg-app/70 px-4 py-3 text-left">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Canvas size</p>
            <p className="mt-0.5 text-sm font-semibold text-ink tabular-nums">
              {currentAspect || 'Original'}
              {currentWidth && currentHeight ? ` · ${currentWidth}×${currentHeight}` : ''}
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onBackToEdit ?? onBack}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-700 bg-panel hover:bg-slate-800 text-slate-200 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            Change size
          </button>
        </div>

        {(onQualityChange || onFpsChange) && (
          <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-left">
            {onQualityChange && (
              <div>
                <p className="text-xs font-semibold text-slate-300">Quality</p>
                <div className="mt-1.5 grid grid-cols-2 gap-1.5" role="group" aria-label="Export quality">
                  {(
                    [
                      { id: '1080p', label: '1080p Full HD' },
                      { id: '720p', label: '720p Fast' },
                    ] as const
                  ).map((opt) => {
                    const selected = quality === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={busy}
                        aria-pressed={selected}
                        onClick={() => onQualityChange(opt.id)}
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors disabled:opacity-50 ${
                          selected
                            ? 'border-amber-500/60 bg-amber-500/10 text-amber-200 font-semibold'
                            : 'border-slate-700 bg-panel hover:bg-slate-800 text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {onFpsChange && (
              <div>
                <p className="text-xs font-semibold text-slate-300">Frame Rate</p>
                <div className="mt-1.5 grid grid-cols-2 gap-1.5" role="group" aria-label="Export frame rate">
                  {(
                    [
                      { id: 30, label: '30 fps' },
                      { id: 60, label: '60 fps' },
                    ] as const
                  ).map((opt) => {
                    const selected = fps === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={busy}
                        aria-pressed={selected}
                        onClick={() => onFpsChange(opt.id)}
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors disabled:opacity-50 ${
                          selected
                            ? 'border-amber-500/60 bg-amber-500/10 text-amber-200 font-semibold'
                            : 'border-slate-700 bg-panel hover:bg-slate-800 text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {onCleanVoiceChange && (
          <label className="mt-4 inline-flex items-start gap-2 text-left text-sm text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={!!cleanVoice}
              disabled={busy}
              onChange={(e) => onCleanVoiceChange(e.target.checked)}
              className="mt-1 accent-amber-500"
            />
            <span>
              Clean up voice
              <span className="block text-xs text-slate-500">Reduces background noise and evens out the loudness. Used in the MP4 only.</span>
            </span>
          </label>
        )}

        {framed && (
          <div className="mx-auto mt-4 max-w-sm text-left">
            <div className="h-2 overflow-hidden rounded-full bg-slate-800">
              <div className="h-full bg-amber-500 transition-[width]" style={{ width: `${Math.round((progress ?? 0) * 100)}%` }} />
            </div>
            <p className="mt-1.5 text-xs text-slate-500">{phase} You can use other windows meanwhile.</p>
          </div>
        )}

        {error && <p className="mt-3 text-xs text-amber-300">{error}</p>}
        <p className="mt-3 text-xs text-slate-500">
          The MP4 works on phones, WhatsApp, YouTube and most video editors.
        </p>

        <button
          type="button"
          onClick={onBack}
          className="mt-6 inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          Back to check the captions
        </button>

        <div className="mt-8 space-y-3 text-left">
          {onBatchExport && (
            <details className="rounded-xl border border-slate-800 bg-app/60 group">
              <summary className="px-4 py-3 text-sm text-slate-300 cursor-pointer select-none">
                Save several sizes at once
              </summary>
              <div className="px-4 pb-4">
                <p className="text-xs text-slate-500">
                  Saves one MP4 for each size you tick, one after the other, then puts your video back the way it was.
                  Your browser may ask to allow several downloads.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {BATCH_RATIOS.map((ratio) => (
                    <label
                      key={ratio}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border cursor-pointer select-none ${
                        batchRatios.includes(ratio)
                          ? 'border-amber-500/60 bg-amber-500/10 text-amber-200'
                          : 'border-slate-700 bg-panel text-slate-300'
                      }`}
                    >
                      <input
                        type="checkbox"
                        className="accent-amber-500"
                        checked={batchRatios.includes(ratio)}
                        disabled={busy}
                        onChange={() => toggleRatio(ratio)}
                      />
                      {ratio}
                    </label>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={busy || captionCount === 0 || batchRatios.length === 0}
                  onClick={() => onBatchExport(batchRatios)}
                  className="mt-3 px-4 py-2 text-xs font-semibold text-on-accent bg-amber-500 hover:bg-amber-400 disabled:opacity-60 rounded-lg inline-flex items-center gap-2"
                >
                  <Download className="w-3.5 h-3.5" />
                  Save {batchRatios.length} {batchRatios.length === 1 ? 'video' : 'videos'}
                </button>
              </div>
            </details>
          )}

          <details className="rounded-xl border border-slate-800 bg-app/60 group">
            <summary className="px-4 py-3 text-sm text-slate-300 cursor-pointer select-none">
              Other formats
            </summary>
            <div className="px-4 pb-4 grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                disabled={busy || captionCount === 0}
                onClick={() => onSave('composite', 'webm')}
                className="px-3 py-2.5 text-xs rounded-lg border border-slate-700 bg-panel hover:bg-slate-800 disabled:opacity-50 text-slate-200"
              >
                Video as WebM
                <span className="block text-[11px] text-slate-500 mt-0.5">Plays through once while saving</span>
              </button>
              <button
                type="button"
                disabled={busy || captionCount === 0}
                onClick={() => onSave('overlay', 'webm')}
                className="px-3 py-2.5 text-xs rounded-lg border border-slate-700 bg-panel hover:bg-slate-800 disabled:opacity-50 text-slate-200"
              >
                Captions only (transparent)
                <span className="block text-[11px] text-slate-500 mt-0.5">For layering in an editor</span>
              </button>
              <a
                href={srtHref}
                download={srtName}
                className="px-3 py-2.5 text-xs rounded-lg border border-slate-700 bg-panel hover:bg-slate-800 text-slate-200 block"
              >
                <span className="inline-flex items-center gap-1">
                  <FileText className="w-3.5 h-3.5 text-amber-400" />
                  Caption file (.srt)
                </span>
                <span className="block text-[11px] text-slate-500 mt-0.5">Text and timing only</span>
              </a>
              {hasTranslation && onDownloadBilingualSrt && (
                <button
                  type="button"
                  onClick={onDownloadBilingualSrt}
                  className="px-3 py-2.5 text-xs text-left rounded-lg border border-slate-700 bg-panel hover:bg-slate-800 text-slate-200"
                >
                  <span className="inline-flex items-center gap-1">
                    <FileText className="w-3.5 h-3.5 text-amber-400" />
                    Two-language file (.srt)
                  </span>
                  <span className="block text-[11px] text-slate-500 mt-0.5">Active language tracks (Ar / Ur / En)</span>
                </button>
              )}
            </div>
          </details>

        </div>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* First-time tour                                                      */
/* ------------------------------------------------------------------ */

const TOUR_SLIDES: { title: string; text: string }[] = [
  {
    title: 'Welcome! Here is how it works',
    text: 'Upload a video, let the studio write Urdu or Punjabi captions, polish any words or pick a 1-click look in Templates, and save the finished MP4.',
  },
  {
    title: '1. Upload your video',
    text: 'Drop a video on the first screen, or press Upload Video at the top, and say what is in it: Urdu, Punjabi, Quran Tilawat or an Arabic dua. Captions are then written automatically. It takes about a minute.',
  },
  {
    title: '2. Check captions & pick a template',
    text: 'Press Play and read along in Captions & Script. Click a line to fix words, drag blocks on the bottom timeline to adjust timing, or open the 1-click Templates tab for looks, banners, animations, and custom presets. Made a mistake? Press Undo.',
  },
  {
    title: '3. Save your video',
    text: 'Press Next: Save video, choose a platform preset or quality (1080p/720p), and click Download video. If captions are early or late, use "Out of sync?" above the caption list to shift them all at once.',
  },
];

export const TourModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (open) setI(0);
  }, [open]);
  if (!open) return null;
  const slide = TOUR_SLIDES[i];
  const last = i === TOUR_SLIDES.length - 1;
  return (
    <div className="fixed inset-0 z-50 bg-app/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="relative w-full max-w-md rounded-2xl bg-panel border border-slate-700 p-6 shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-3 top-3 p-1 text-slate-500 hover:text-slate-200"
          title="Close"
        >
          <X className="w-4 h-4" />
        </button>
        <h2 className="text-lg font-semibold text-ink pr-6">{slide.title}</h2>
        <p className="mt-2 text-sm text-slate-300 leading-relaxed">{slide.text}</p>
        <div className="mt-6 flex items-center justify-between">
          <div className="flex gap-1.5">
            {TOUR_SLIDES.map((_, idx) => (
              <span
                key={idx}
                className={`w-1.5 h-1.5 rounded-full ${idx === i ? 'bg-amber-400' : 'bg-slate-700'}`}
              />
            ))}
          </div>
          <div className="flex items-center gap-2">
            {i > 0 && (
              <button
                type="button"
                onClick={() => setI(i - 1)}
                className="px-3 py-1.5 text-xs text-slate-300 hover:text-ink"
              >
                Back
              </button>
            )}
            <button
              type="button"
              onClick={() => (last ? onClose() : setI(i + 1))}
              className="px-4 py-1.5 text-xs font-semibold text-on-accent bg-amber-500 hover:bg-amber-400 rounded-lg"
            >
              {last ? 'Got it' : 'Next'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Header: help button + "More" menu                                    */
/* ------------------------------------------------------------------ */

export const HelpAndMore: React.FC<{
  onTour: () => void;
  onOpenProjectFile: () => void;
  /** Load captions from an .srt / .vtt file into the open clip (left out on the start screen). */
  onImportSubtitles?: () => void;
  onOpenShortcuts: () => void;
  onOpenApiSettings: () => void;
  onOpenSystemSetup: () => void;
  onDeleteCurrentProject?: () => void;
}> = ({ onTour, onOpenProjectFile, onImportSubtitles, onOpenShortcuts, onOpenApiSettings, onOpenSystemSetup, onDeleteCurrentProject }) => {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const { isInstallable, isInstalled, install } = usePWAInstall();
  const isElectron = /electron/i.test(window.navigator.userAgent);
  const update = useDesktopUpdate();
  const updateBusy = update.state?.status === 'checking' || update.state?.status === 'downloading';

  /** The menu line follows the update: check, then Update now, then restart. */
  const onUpdateClick = () => {
    const status = update.state?.status;
    if (status === 'available') void update.download();
    else if (status === 'ready') void update.install();
    else void update.check();
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  const item =
    'w-full text-left px-3 py-2 text-xs text-slate-200 hover:bg-slate-800 rounded-md flex items-center gap-2';

  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={onTour}
        className="p-2 rounded-lg border border-slate-700 bg-panel hover:bg-slate-800 text-slate-300"
        title="How does this work?"
      >
        <HelpCircle className="w-4 h-4" />
      </button>
      <div className="relative" ref={boxRef}>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="p-2 rounded-lg border border-slate-700 bg-panel hover:bg-slate-800 text-slate-300"
          title="More"
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>
        {open && (
          <div className="absolute right-0 top-full mt-2 z-40 w-60 rounded-xl border border-slate-700 bg-panel p-1.5 shadow-2xl">
            <button
              type="button"
              className={item}
              onClick={() => {
                setOpen(false);
                onOpenApiSettings();
              }}
            >
              <KeyRound className="w-3.5 h-3.5 text-amber-400" />
              Gemini API key
            </button>
            <button
              type="button"
              className={item}
              onClick={() => {
                setOpen(false);
                onOpenSystemSetup();
              }}
            >
              <Settings2 className="w-3.5 h-3.5 text-sky-300" />
              System setup
            </button>
            {!isElectron && isInstallable && !isInstalled && (
              <button
                type="button"
                className={item}
                onClick={() => {
                  setOpen(false);
                  install();
                }}
              >
                Install as a desktop app
              </button>
            )}
            <button
              type="button"
              className={item}
              onClick={() => {
                setOpen(false);
                onOpenProjectFile();
              }}
            >
              <Download className="w-3.5 h-3.5 text-emerald-300" />
              Import / export project
            </button>
            {onImportSubtitles && (
              <button
                type="button"
                className={item}
                title="Load captions from an existing .srt or .vtt subtitle file"
                onClick={() => {
                  setOpen(false);
                  onImportSubtitles();
                }}
              >
                <FileText className="w-3.5 h-3.5 text-amber-400" />
                Import subtitles (SRT / VTT)
              </button>
            )}
            <button
              type="button"
              className={item}
              onClick={() => {
                setOpen(false);
                onOpenShortcuts();
              }}
            >
              <Keyboard className="w-3.5 h-3.5 text-slate-400" />
              Keyboard shortcuts
              <kbd className="ml-auto rounded border border-slate-600 bg-slate-800 px-1 font-mono text-[11px]">?</kbd>
            </button>
            {onDeleteCurrentProject && (
              <>
                <div className="my-1 border-t border-slate-800" />
                <button
                  type="button"
                  className="w-full text-left px-3 py-2 text-xs text-rose-400 hover:bg-rose-500/10 hover:text-rose-300 rounded-md flex items-center gap-2 transition-colors"
                  onClick={() => {
                    setOpen(false);
                    onDeleteCurrentProject();
                  }}
                >
                  <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                  Delete this project
                </button>
              </>
            )}
            {update.supported && (
              <>
                <button
                  type="button"
                  className={`${item} disabled:opacity-60`}
                  disabled={updateBusy}
                  onClick={onUpdateClick}
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-emerald-300 ${updateBusy ? 'animate-spin' : ''}`} />
                  {updateLabel(update.state)}
                </button>
                {update.state?.status === 'error' && update.state.message && (
                  <p className="px-3 pb-1 text-[11px] leading-snug text-rose-400" role="status">{update.state.message}</p>
                )}
              </>
            )}
            <p className="mt-1 border-t border-slate-800 px-3 pt-2 pb-1 text-[11px] text-slate-500">
              Husnexa Captionit · version {typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev'}
            </p>
            {/* Required by the Tanzil licence: name the source and link to it */}
            <p className="px-3 pb-2 text-[11px] leading-snug text-slate-500">
              Quran text:{' '}
              <a href="https://tanzil.net" target="_blank" rel="noreferrer" className="text-amber-400 hover:underline">
                Tanzil Project
              </a>{' '}
              (CC BY 3.0) · Urdu: Fateh Muhammad Jalandhry · English: Sahih International, via{' '}
              <a href="https://tanzil.net/trans/" target="_blank" rel="noreferrer" className="text-amber-400 hover:underline">
                tanzil.net
              </a>
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  Upload,
  CheckCircle2,
  Loader2,
  AlertCircle,
  SlidersHorizontal,
  Wand2,
  Subtitles,
  FolderOpen,
  Clapperboard,
  X,
  Palette,
  Type,
  Smile,
  Languages,
  Sun,
  Moon,
  Download,
  Pencil,
  Check,
} from 'lucide-react';
import {
  AsrProviderId,
  CaptionTrackId,
  CaptionsProject,
  JobRecord,
  RenderStatusEvent,
  resolveOverlay,
} from './types/studio';
import { createInitialSampleJobs } from './utils/samplePresets';
import { detectSilentGapsForEmojis, generateSrtContent, parseSrtOrVtt } from './utils/urduSegmenter';
import { ExportFps, ExportQuality, normalizeBatchRatios } from './utils/exportPresets';
import { countTranslated } from './utils/translation';
import { VideoStageCompositor } from './components/VideoStageCompositor';
import { CaptionEditorPanel } from './components/CaptionEditorPanel';
import { StyleAndEmojiPanel } from './components/StyleAndEmojiPanel';
import { TemplatesPanel } from './components/TemplatesPanel';
import { OverlayPanel } from './components/OverlayPanel';
import { TimelineScrubber } from './components/TimelineScrubber';
import { MediaPanel } from './components/MediaPanel';
import { resolveAudioClips, resolveMedia, resolveVideoClips, withTimelineLength } from './utils/clipTimeline';
import { STYLE_PACKS } from './utils/stylePacks';
import { isCaptionLanguage, languageLabel, LAST_LANGUAGE_KEY, type CaptionLanguage } from './utils/captionLanguage';
import { LanguagePickerModal } from './components/LanguagePickerModal';
import { SystemSetupModal } from './components/SystemSetupModal';
import { ProjectsModal } from './components/ProjectsModal';
import { HomeScreen } from './components/HomeScreen';
import { APP_NAME, BrandWordmark } from './components/BrandMark';
import { SplashIntro } from './components/SplashIntro';
import { ShortcutsModal } from './components/ShortcutsModal';
import { filesNeeded, mergeImportedProject } from './utils/projectImport';
import { OfflineIndicator, ProjectFileModal } from './components/ProjectFileModal';
import {
  ExportStep,
  FlowStep,
  HelpAndMore,
  ProgressOverlay,
  StepBar,
  SyncHelper,
  TourModal,
  UndoRedo,
} from './components/BeginnerKit';

type WorkspaceTab = 'captions' | 'templates' | 'style' | 'effects' | 'brand' | 'emojis' | 'media';

const TOUR_KEY = 'ucs.tour.v1';
const THEME_KEY = 'ucs.theme.v1';
const HISTORY_LIMIT = 60;

const WHISPER_NOTE_KEY = 'ucs.whisperNote.closed';
const LITE_NOTE_KEY = 'ucs.liteModelNote.closed';
const STAGE_PCT_KEY = 'ucs.layout.stagePct';
const STAGE_PCT_DEFAULT = 50; // the video and the editor share the width equally (was 41.7%)
const STAGE_PCT_MIN = 28;
const STAGE_PCT_MAX = 65;
function clampStagePct(value: number): number {
  return Math.min(STAGE_PCT_MAX, Math.max(STAGE_PCT_MIN, value));
}

function readFlag(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeFlag(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {}
}
function persistTourSeen() {
  writeFlag(TOUR_KEY, '1');
  fetch('/api/app-settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tourSeen: true }),
  }).catch(() => {});
}

/** Today's Gemini use, as reported by the server (the free quota resets at midnight Pacific time). */
type GeminiUsage = {
  callsToday: number;
  limitedModels: number;
  totalModels: number;
  dailyLimitReached: boolean;
  resetsAt: string;
};
const EMPTY_GEMINI_USAGE: GeminiUsage = { callsToday: 0, limitedModels: 0, totalModels: 0, dailyLimitReached: false, resetsAt: '' };

function readGeminiUsage(settings: any): GeminiUsage {
  const u = settings?.geminiUsage;
  return {
    callsToday: Number(u?.callsToday ?? settings?.geminiCallsToday) || 0,
    limitedModels: Number(u?.limitedModels) || 0,
    totalModels: Number(u?.totalModels) || 0,
    dailyLimitReached: u?.dailyLimitReached === true,
    resetsAt: typeof u?.resetsAt === 'string' ? u.resetsAt : '',
  };
}

/** "5:00 AM", or "tomorrow" when the time is unknown. */
function formatResetTime(iso: string): string {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return 'tomorrow';
  return at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/** Same limit as MAX_MEDIA_BYTES in server.ts. */
const MAX_UPLOAD_BYTES = 2 * 1024 ** 3;

declare global {
  interface Window {
    /** Saves waiting edits and says what is still running (called by electron-main.cjs before closing). */
    ucsBeforeClose?: () => Promise<{ saved: boolean; busy: string }>;
  }
}

/** Length and size as the built-in player sees them, or null when it cannot open the file. */
function probeInPlayer(file: File): Promise<{ duration: number; width: number; height: number } | null> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    const url = URL.createObjectURL(file);
    const finish = (result: { duration: number; width: number; height: number } | null) => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(result);
    };
    const timer = window.setTimeout(() => finish(null), 20_000);
    video.preload = 'metadata';
    video.onloadedmetadata = () =>
      finish({ duration: Number.isFinite(video.duration) ? video.duration : 0, width: video.videoWidth, height: video.videoHeight });
    video.onerror = () => finish(null);
    video.src = url;
  });
}

export default function App() {
  const [jobs, setJobs] = useState<JobRecord[]>(() => createInitialSampleJobs());
  const [activeJobId, setActiveJobId] = useState<string>('job-ref-42s');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('captions');
  const [lastVisualTab, setLastVisualTab] = useState<'style' | 'effects' | 'brand'>('style');
  const [lastCaptionTab, setLastCaptionTab] = useState<'captions' | 'emojis'>('captions');
  const [isFocusMode, setIsFocusMode] = useState<boolean>(false);
  /** The language of the captions being written right now (named in the progress view). */
  const [runningLanguage, setRunningLanguage] = useState<CaptionLanguage | null>(null);
  /** Bumped by the timeline's "+ Blur area" to open the Blur tool on the video. */
  const [blurToolRequest, setBlurToolRequest] = useState(0);

  const [currentTime, setCurrentTime] = useState<number>(1.1);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [seekRequest, setSeekRequest] = useState<{ time: number; token: number } | null>(null);

  const handleSeek = useCallback((t: number) => {
    setCurrentTime(t);
    setSeekRequest({ time: t, token: Date.now() + Math.random() });
  }, []);
  const [asrProvider, setAsrProvider] = useState<AsrProviderId>('local-whisper');
  const [transcriptionLanguage, setTranscriptionLanguage] = useState<CaptionLanguage>(() => {
    try {
      const saved = window.localStorage.getItem(LAST_LANGUAGE_KEY);
      return isCaptionLanguage(saved) ? saved : 'ur';
    } catch {
      return 'ur';
    }
  });
  /** "What's in this video?" card: open while it waits for an answer. */
  const [languageAsk, setLanguageAsk] = useState<{
    mode: 'upload' | 'redo';
    fileName?: string;
    initial: CaptionLanguage;
    initialTracks?: CaptionTrackId[];
    resolve: (answer: { language: CaptionLanguage; engine: AsrProviderId; captionTracks?: CaptionTrackId[] } | null) => void;
  } | null>(null);
  const providerTouchedRef = useRef(false);
  const [isTranscribing, setIsTranscribing] = useState<boolean>(false);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [isProjectFileOpen, setIsProjectFileOpen] = useState<boolean>(false);
  const [isSystemSetupOpen, setIsSystemSetupOpen] = useState<boolean>(false);
  const [isApiKeySettingsOpen, setIsApiKeySettingsOpen] = useState<boolean>(false);
  const [apiKeyDraft, setApiKeyDraft] = useState<string>('');
  const [apiKeyConfigured, setApiKeyConfigured] = useState<boolean>(false);
  const [canSecurelyStoreApiKey, setCanSecurelyStoreApiKey] = useState<boolean>(false);
  const [pexelsKeyConfigured, setPexelsKeyConfigured] = useState<boolean>(false);
  const [apiKeyBusy, setApiKeyBusy] = useState<boolean>(false);
  const [apiKeyMessage, setApiKeyMessage] = useState<string>('');
  const [banner, setBanner] = useState<{ type: 'info' | 'error'; text: string } | null>(null);
  const [sseStatus, setSseStatus] = useState<RenderStatusEvent | null>(null);

  const [jobsLoaded, setJobsLoaded] = useState<boolean>(false);
  const [welcomeDismissed, setWelcomeDismissed] = useState<boolean>(false);
  const [welcomePreview, setWelcomePreview] = useState<boolean>(() =>
    new URLSearchParams(window.location.search).has('welcome')
  );
  // The app starts on the Upload screen (new video + recent projects); opening or uploading a project closes it
  const [forceWelcome, setForceWelcome] = useState<boolean>(true);
  // The built-in sample clips are hidden unless turned on in More (remembered in the app's settings)
  const [hideSamples, setHideSamples] = useState<boolean>(true);
  const [flowStage, setFlowStage] = useState<'edit' | 'export'>('edit');
  const [tourOpen, setTourOpen] = useState<boolean>(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => (readFlag(THEME_KEY) === 'dark' ? 'dark' : 'light'));
  const [exportQuality, setExportQuality] = useState<ExportQuality>('1080p');
  const [exportFps, setExportFps] = useState<ExportFps>(30);
  const [renamingHeader, setRenamingHeader] = useState<boolean>(false);
  const [headerTitleDraft, setHeaderTitleDraft] = useState<string>('');
  const [exportRequest, setExportRequest] = useState<{
    nonce: number;
    mode: 'composite' | 'overlay';
    format: 'mp4' | 'webm';
    batch?: string[];
    quality?: ExportQuality;
    fps?: ExportFps;
  }>({ nonce: 0, mode: 'composite', format: 'mp4' });
  const [exportState, setExportState] = useState<{
    recording: boolean;
    converting: boolean;
    error?: string;
    /** 0-1 while the MP4 is saved frame by frame, with what it is doing. */
    progress?: number;
    phase?: string;
  }>({
    recording: false,
    converting: false,
  });

  // Undo / redo history for the active clip
  const historyRef = useRef<{ jobId: string; undo: CaptionsProject[]; redo: CaptionsProject[]; lastPush: number }>({
    jobId: '',
    undo: [],
    redo: [],
    lastPush: 0,
  });
  const [, setHistoryTick] = useState<number>(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const saveTimeoutsRef = useRef<Map<string, number>>(new Map());
  const saveSequenceRef = useRef<Map<string, number>>(new Map());
  // Latest unsaved project per clip, so a retry or a window close never loses an edit.
  const pendingSavesRef = useRef<Map<string, CaptionsProject>>(new Map());
  /** The running upload and the project being captioned, for the Cancel button. */
  const uploadAbortRef = useRef<AbortController | null>(null);
  const transcribingJobRef = useRef<string | null>(null);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  const [isProjectsOpen, setIsProjectsOpen] = useState<boolean>(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState<boolean>(false);
  // Share of the workspace width the video takes on wide screens (the rest is the editor).
  const [stagePct, setStagePct] = useState<number>(() => {
    const stored = Number(readFlag(STAGE_PCT_KEY));
    return Number.isFinite(stored) && stored > 0 ? clampStagePct(stored) : STAGE_PCT_DEFAULT;
  });
  const workspaceRef = useRef<HTMLElement | null>(null);
  const stageDragRef = useRef(false);
  // Clips whose "Whisper is weak for Urdu" note was closed (also remembered in localStorage).
  const [whisperNoteClosed, setWhisperNoteClosed] = useState<Record<string, boolean>>({});
  const [geminiUsage, setGeminiUsage] = useState<GeminiUsage>(EMPTY_GEMINI_USAGE);
  const geminiCallsToday = geminiUsage.callsToday;

  const activeJob = jobs.find((j) => j.id === activeJobId) || jobs[0];
  // Footage, pictures, voice-over and music of the open project (the uploaded clip counts as one)
  const activeProject = activeJob?.project;
  const timelineMedia = React.useMemo(() => (activeProject ? resolveMedia(activeProject) : []), [activeProject]);
  const timelineVideoClips = React.useMemo(() => (activeProject ? resolveVideoClips(activeProject) : []), [activeProject]);
  const timelineAudioClips = React.useMemo(() => (activeProject ? resolveAudioClips(activeProject) : []), [activeProject]);
  // Shown on start, from step 1 in the step bar, and whenever there are no uploaded clips yet
  const showWelcome =
    jobsLoaded &&
    (forceWelcome ||
      welcomePreview ||
      ((!welcomeDismissed || hideSamples) &&
        jobs.every((j) => j.sampleType)));
  const activeProjectRef = useRef<CaptionsProject>(activeJob.project);
  activeProjectRef.current = activeJob.project;
  const activeJobProgress = sseStatus?.jobId === activeJob.id ? sseStatus : null;
  const flowStep: FlowStep = showWelcome ? 1 : flowStage === 'export' ? 3 : 2;
  const hasCaptions = activeJob.project.captions.length > 0;
  // Apply Light / Dark theme class on <html> and persist locally
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    writeFlag(THEME_KEY, theme);
  }, [theme]);

  const toggleTheme = () => {
    const next: 'light' | 'dark' = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    void fetch('/api/app-settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ theme: next }),
    }).catch(() => {});
  };

  // Fold the rename input when another clip opens or transcription runs
  useEffect(() => {
    setRenamingHeader(false);
  }, [isTranscribing, activeJob.id]);

  // Warm up and pre-load all built-in Urdu/Arabic fonts so font switching is instant and visible
  useEffect(() => {
    const fonts = [
      'Noto Nastaliq Urdu',
      'Jameel Noori Nastaleeq',
      'Gulzar',
      'Amiri',
      'Noto Sans Arabic',
    ];
    fonts.forEach((f) => {
      document.fonts?.load(`600 32px "${f}"`, 'یہ ایک خوبصورت اردو فونٹ ہے').catch(() => {});
    });
  }, []);

  useEffect(() => {
    Promise.all([
      fetch('/api/jobs').then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch('/api/app-settings').then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ])
      .then(([data, settings]) => {
        if (Array.isArray(data?.jobs) && data.jobs.length > 0) {
          setJobs((currentJobs) => {
            const loadedById = new Map<string, JobRecord>(data.jobs.map((job: JobRecord) => [job.id, job]));
            for (const current of currentJobs) {
              const loaded = loadedById.get(current.id);
              if (!loaded || Date.parse(current.updatedAt) > Date.parse(loaded.updatedAt)) {
                loadedById.set(current.id, current);
              }
            }
            return [...loadedById.values()];
          });
          // Reopen the project that was open last time; otherwise the one edited most recently
          const remembered =
            typeof settings?.lastJobId === 'string' && data.jobs.some((j: JobRecord) => j.id === settings.lastJobId)
              ? (settings.lastJobId as string)
              : null;
          const lastEdited = [...data.jobs]
            .filter((j: JobRecord) => !j.sampleType)
            .sort((a: JobRecord, b: JobRecord) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0];
          setActiveJobId((currentId) => currentId === 'job-ref-42s'
            ? remembered || lastEdited?.id || data.jobs[0].id
            : currentId);
        }
        const tourSeen =
          typeof settings?.tourSeen === 'boolean' ? settings.tourSeen : readFlag(TOUR_KEY) === '1';
        setTourOpen(!tourSeen);
        setApiKeyConfigured(Boolean(settings?.geminiApiKeyConfigured));
        // Gemini writes far better Urdu/Punjabi than offline Whisper, so start on it whenever a key is
        // set up. This comes from the quick settings check, not the slow system check, so the menu
        // shows the right engine before anyone can press Transcribe.
        if (settings?.geminiApiKeyConfigured && !providerTouchedRef.current) setAsrProvider('gemini-free');
        setGeminiUsage(readGeminiUsage(settings));
        setCanSecurelyStoreApiKey(Boolean(settings?.canSecurelyStoreApiKey));
        setPexelsKeyConfigured(Boolean(settings?.pexelsApiKeyConfigured));
        setHideSamples(settings?.hideSamples !== false);
        if (!readFlag(THEME_KEY) && (settings?.theme === 'dark' || settings?.theme === 'light')) {
          setTheme(settings.theme);
        }
        if (tourSeen) writeFlag(TOUR_KEY, '1');
      })
      .finally(() => setJobsLoaded(true));
  }, []);

  useEffect(() => {
    if (!activeJobId) return;
    setSseStatus(null);
    const evSource = new EventSource(`/api/jobs/${activeJobId}/events`);
    evSource.onmessage = (e) => {
      try {
        const parsed = JSON.parse(e.data) as RenderStatusEvent;
        if (parsed.jobId === activeJobId) setSseStatus(parsed);
      } catch {}
    };
    return () => {
      evSource.close();
    };
  }, [activeJobId]);

  // Remember which project is open, so the app reopens it next time (kept in the app's settings file,
  // which survives restarts and updates)
  useEffect(() => {
    if (!jobsLoaded || !jobs.some((j) => j.id === activeJobId)) return;
    const timer = window.setTimeout(() => {
      void fetch('/api/app-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lastJobId: activeJobId }),
      }).catch(() => {});
    }, 500);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeJobId, jobsLoaded]);

  // Global keyboard shortcuts (Space = Play/Pause, Left/Right = Seek ±1s) when not typing
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      // Space on a keyboard-focused control presses that control; after a mouse click, Space plays/pauses.
      const interactive = target?.closest?.('button, a, summary, [role="button"], [role="radio"], [role="tab"]');
      if (e.code === 'Space' && interactive) {
        let keyboardFocused = false;
        try {
          keyboardFocused = interactive.matches(':focus-visible');
        } catch {
          keyboardFocused = true;
        }
        if (keyboardFocused) return;
      }
      if (e.key === '?') {
        e.preventDefault();
        setIsShortcutsOpen((open) => !open);
      } else if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.altKey) {
        // Alt + arrows nudge the selected timeline blocks (handled by the timeline)
        return;
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        setCurrentTime((t) => Math.max(0, Number((t - (e.shiftKey ? 0.2 : 1.0)).toFixed(2))));
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        setCurrentTime((t) =>
          Math.min(
            activeJob.project.video.duration,
            Number((t + (e.shiftKey ? 0.2 : 1.0)).toFixed(2))
          )
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeJob.project.video.duration]);

  // If the window is closed (or hidden) with an unsaved edit, send it now instead of waiting for the debounce.
  useEffect(() => {
    const flush = () => {
      for (const [jobId, project] of pendingSavesRef.current) {
        try {
          const body = JSON.stringify({ project });
          void fetch(`/api/jobs/${jobId}/captions`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body,
            // Browsers refuse keepalive bodies over 64 KB; the desktop app saves through ucsBeforeClose instead
            keepalive: body.length < 20_000,
          }).catch(() => {});
        } catch {}
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // The desktop app asks this before it closes or installs an update (electron-main.cjs)
  useEffect(() => {
    window.ucsBeforeClose = async () => {
      let saved = true;
      for (const [jobId, project] of [...pendingSavesRef.current]) {
        try {
          const res = await fetch(`/api/jobs/${jobId}/captions`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ project }),
          });
          if (!res.ok) throw new Error();
          if (pendingSavesRef.current.get(jobId) === project) pendingSavesRef.current.delete(jobId);
        } catch {
          saved = false;
        }
      }
      const busy = isUploading
        ? 'A video is still being added.'
        : isTranscribing
          ? 'Captions are still being written.'
          : exportState.recording || exportState.converting
            ? 'Your video is still being saved.'
            : '';
      return { saved, busy };
    };
    return () => {
      delete window.ucsBeforeClose;
    };
  }, [isUploading, isTranscribing, exportState.recording, exportState.converting]);

  // Captions and Save Video both need FFmpeg: on a new computer, open System setup right away
  const ffmpegCheckedRef = useRef(false);
  useEffect(() => {
    if (!jobsLoaded || tourOpen || ffmpegCheckedRef.current) return;
    ffmpegCheckedRef.current = true;
    fetch('/api/system/ffmpeg')
      .then((r) => (r.ok ? r.json() : null))
      .then((status) => {
        if (status?.installed !== false) return;
        setIsSystemSetupOpen(true);
        showMessage('FFmpeg is not installed yet. The app needs it to write captions and save videos.', 'error');
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobsLoaded, tourOpen]);

  /** Shows or hides the built-in sample clips. Hiding them while one is open moves to your newest clip. */
  const changeHideSamples = (hide: boolean) => {
    setHideSamples(hide);
    void fetch('/api/app-settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hideSamples: hide }),
    }).catch(() => {});
  };

  // With samples hidden, never leave a sample open when there is a clip of your own to show
  useEffect(() => {
    if (!hideSamples || !activeJob?.sampleType) return;
    const newest = jobs
      .filter((j) => !j.sampleType)
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0];
    if (newest) {
      setActiveJobId(newest.id);
      setCurrentTime(0);
      setIsPlaying(false);
    }
  }, [hideSamples, activeJob?.id, activeJob?.sampleType, jobs]);

  /** Removes a saved clip from disk and from the list. Throws if the server refuses. */
  const deleteJob = async (job: JobRecord): Promise<void> => {
    if (job.sampleType) return;
    const pendingSave = saveTimeoutsRef.current.get(job.id);
    if (pendingSave) {
      window.clearTimeout(pendingSave);
      saveTimeoutsRef.current.delete(job.id);
    }
    saveSequenceRef.current.set(job.id, (saveSequenceRef.current.get(job.id) || 0) + 1);
    pendingSavesRef.current.delete(job.id);
    if (pendingSavesRef.current.size === 0) setSaveState('saved');
    const res = await fetch(`/api/jobs/${job.id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('delete failed');
    const remaining = jobs.filter((j) => j.id !== job.id);
    setJobs(remaining);
    if (job.id === activeJob.id) {
      const userProjects = remaining.filter((j) => !j.sampleType);
      if (userProjects.length > 0) {
        setActiveJobId(userProjects[0].id);
        setForceWelcome(false);
      } else if (remaining.length > 0) {
        setActiveJobId(remaining[0].id);
        setForceWelcome(true);
      } else {
        setForceWelcome(true);
      }
      setFlowStage('edit');
      setCurrentTime(0);
      setIsPlaying(false);
    }
  };

  const handleRenameHeaderSubmit = async () => {
    const trimmed = headerTitleDraft.trim();
    setRenamingHeader(false);
    if (!trimmed || trimmed === activeJob.title || activeJob.sampleType) return;
    try {
      const res = await fetch(`/api/jobs/${activeJob.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.job) throw new Error(data.error || 'Could not rename project');
      setJobs((prev) => prev.map((j) => (j.id === activeJob.id ? data.job : j)));
      showMessage(`Renamed project to "${data.job.title}".`);
    } catch (err: any) {
      showMessage(err?.message || 'Could not rename project.', 'error');
    }
  };

  /** Prompts confirmation and deletes the currently open user project. */
  const handleDeleteActiveJob = async () => {
    if (activeJob.sampleType) return;
    const title = activeJob.title || 'this project';
    const confirmed = window.confirm(
      `Are you sure you want to delete "${title}"?\n\nThis will permanently remove the video clip, captions, and all edits.`
    );
    if (!confirmed) return;
    try {
      await deleteJob(activeJob);
      showMessage(`Deleted project "${title}".`);
    } catch {
      showMessage(`Could not delete "${title}".`, 'error');
    }
  };

  /** Replaces the open clip's captions with ones from a subtitle file (⋯ menu → Import subtitles). */
  const subtitleInputRef = useRef<HTMLInputElement | null>(null);
  const handleSubtitleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const project = activeJob.project;
      const imported = parseSrtOrVtt(await file.text(), project.video.duration);
      if (imported.length === 0) {
        showMessage('No usable subtitles found in that file. Choose a valid .srt or .vtt file.', 'error');
        return;
      }
      if (project.captions.length > 0 && !window.confirm(`Replace the ${project.captions.length} current captions with the ${imported.length} from "${file.name}"?`)) return;
      const allWords = imported.flatMap((c) => c.words || []);
      handleUpdateProject({
        ...project,
        captions: imported,
        emojiSegments: detectSilentGapsForEmojis(imported, project.video.duration, project.style.emojis),
        words: allWords.length > 0 ? allWords : project.words,
      });
      setActiveTab('captions');
      showMessage(`Loaded ${imported.length} captions from ${file.name}.`);
    } catch {
      showMessage('Could not read that subtitle file.', 'error');
    }
  };

  const showMessage = (text: string, type: 'info' | 'error' = 'info') => {
    setBanner({ type, text });
    setTimeout(() => {
      setBanner((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  };

  const handleUpdateProject = useCallback(
    (nextProject: CaptionsProject, opts?: { record?: boolean }) => {
      const previous = activeProjectRef.current;
      if (nextProject.captions !== previous.captions && nextProject.words === previous.words) {
        nextProject = { ...nextProject, words: nextProject.captions.flatMap((caption) => caption.words ?? []) };
      }
      if (opts?.record !== false) {
        const h = historyRef.current;
        if (h.jobId !== activeJob.id) {
          historyRef.current = { jobId: activeJob.id, undo: [], redo: [], lastPush: 0 };
        }
        const hh = historyRef.current;
        const now = Date.now();
        // Quick successive edits (typing, dragging) count as a single undo step
        if (hh.undo.length === 0 || now - hh.lastPush > 600) {
          hh.undo.push(activeProjectRef.current);
          if (hh.undo.length > HISTORY_LIMIT) hh.undo.shift();
        }
        hh.lastPush = now;
        hh.redo = [];
        setHistoryTick((n) => n + 1);
      }
      setJobs((prev) =>
        prev.map((j) =>
          j.id === activeJob.id
            ? { ...j, project: nextProject, updatedAt: new Date().toISOString() }
            : j
        )
      );

      const jobId = activeJob.id;
      pendingSavesRef.current.set(jobId, nextProject);
      setSaveState('saving');
      const pendingSave = saveTimeoutsRef.current.get(jobId);
      if (pendingSave) {
        window.clearTimeout(pendingSave);
      }
      // Each clip keeps its own debounce. Switching clips must not cancel a pending save.
      const sequence = (saveSequenceRef.current.get(jobId) || 0) + 1;
      saveSequenceRef.current.set(jobId, sequence);
      const attemptSave = async (attempt: number): Promise<void> => {
        saveTimeoutsRef.current.delete(jobId);
        const sentProject = nextProject;
        try {
          const res = await fetch(`/api/jobs/${jobId}/captions`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ project: sentProject }),
          });
          if (res.status === 404 || res.status === 413) {
            // Trying again cannot help: the project is gone, or too big to save
            if (saveSequenceRef.current.get(jobId) !== sequence) return;
            setSaveState('error');
            showMessage(
              res.status === 404
                ? 'This project no longer exists, so your last changes were not saved.'
                : 'This project is too big to save. A large logo picture is the usual reason: use a smaller one.',
              'error'
            );
            return;
          }
          if (!res.ok) throw new Error(`save failed (${res.status})`);
          const updatedJob = (await res.json()) as JobRecord;
          if (!updatedJob?.id) throw new Error('save returned no clip');
          // Ignore out-of-order responses. Only the newest save for this clip may update the UI.
          if (saveSequenceRef.current.get(jobId) !== sequence) return;
          if (pendingSavesRef.current.get(jobId) === sentProject) pendingSavesRef.current.delete(jobId);
          if (pendingSavesRef.current.size === 0) setSaveState('saved');
          setJobs((prev) =>
            prev.map((j) => {
              if (j.id !== jobId) return j;
              // Always keep the project on screen: the server tidies spaces in the text it stores, and
              // taking that back would delete the space just typed and move the cursor.
              return { ...j, ...updatedJob, project: j.project };
            })
          );
        } catch {
          if (saveSequenceRef.current.get(jobId) !== sequence) return;
          // Keep the edit in memory and try again with a growing pause (2s, 4s, 8s ... up to 30s).
          setSaveState('error');
          const retry = window.setTimeout(() => void attemptSave(attempt + 1), Math.min(30_000, 2_000 * 2 ** attempt));
          saveTimeoutsRef.current.set(jobId, retry);
        }
      };
      const timeout = window.setTimeout(() => void attemptSave(0), 280);
      saveTimeoutsRef.current.set(jobId, timeout);
    },
    [activeJob.id]
  );

  const canUndo = historyRef.current.jobId === activeJob.id && historyRef.current.undo.length > 0;
  const canRedo = historyRef.current.jobId === activeJob.id && historyRef.current.redo.length > 0;

  const handleUndo = useCallback(() => {
    const h = historyRef.current;
    if (h.jobId !== activeJob.id || h.undo.length === 0) return;
    const previous = h.undo.pop()!;
    h.redo.push(activeProjectRef.current);
    h.lastPush = 0;
    setHistoryTick((n) => n + 1);
    handleUpdateProject(previous, { record: false });
  }, [activeJob.id, handleUpdateProject]);

  const handleRedo = useCallback(() => {
    const h = historyRef.current;
    if (h.jobId !== activeJob.id || h.redo.length === 0) return;
    const next = h.redo.pop()!;
    h.undo.push(activeProjectRef.current);
    h.lastPush = 0;
    setHistoryTick((n) => n + 1);
    handleUpdateProject(next, { record: false });
  }, [activeJob.id, handleUpdateProject]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) return;
      const key = e.key.toLowerCase();
      if (key === 'escape' && isFocusMode) {
        e.preventDefault();
        setIsFocusMode(false);
        return;
      }
      if (key === 'f' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setIsFocusMode((f) => !f);
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !showWelcome && flowStage === 'edit') {
        if (key === '1') {
          e.preventDefault();
          setActiveTab(lastCaptionTab);
          return;
        }
        if (key === '2') {
          e.preventDefault();
          setActiveTab('templates');
          return;
        }
        if (key === '3') {
          e.preventDefault();
          setActiveTab(lastVisualTab);
          return;
        }
        if (key === '4') {
          e.preventDefault();
          setActiveTab('media');
          return;
        }
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !showWelcome && key === '5' && hasCaptions) {
        e.preventDefault();
        setIsPlaying(false);
        if (flowStage === 'export') {
          setFlowStage('edit');
        } else {
          setIsFocusMode(false);
          setFlowStage('export');
        }
        return;
      }
      if (!(e.ctrlKey || e.metaKey)) return;
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo, isFocusMode, showWelcome, flowStage, hasCaptions, lastVisualTab, lastCaptionTab]);

  // Move every caption (and word / emoji block) earlier or later in one go
  const handleShiftAll = (deltaSec: number) => {
    const p = activeJob.project;
    const dur = p.video.duration;
    const mv = (t: number) => Number(Math.min(dur, Math.max(0, t + deltaSec)).toFixed(2));
    handleUpdateProject({
      ...p,
      captions: p.captions.map((c) => ({
        ...c,
        start: mv(c.start),
        end: mv(c.end),
        words: c.words?.map((w) => ({ ...w, start: mv(w.start), end: mv(w.end) })),
      })),
      words: p.words?.map((w) => ({ ...w, start: mv(w.start), end: mv(w.end) })),
      emojiSegments: p.emojiSegments.map((s) => ({ ...s, start: mv(s.start), end: mv(s.end) })),
    });
  };

  const closeTour = () => {
    setTourOpen(false);
    persistTourSeen();
  };

  const saveGeminiApiKey = async () => {
    setApiKeyBusy(true);
    setApiKeyMessage('');
    try {
      const res = await fetch('/api/app-settings/gemini-api-key', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: apiKeyDraft }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save the API key.');
      setApiKeyConfigured(Boolean(data.geminiApiKeyConfigured));
      if (data.geminiApiKeyConfigured && !providerTouchedRef.current) setAsrProvider('gemini-free');
      setGeminiUsage(readGeminiUsage(data));
      setCanSecurelyStoreApiKey(Boolean(data.canSecurelyStoreApiKey));
      setApiKeyDraft('');
      setApiKeyMessage('Key saved securely. Gemini transcription is ready.');
    } catch (err: any) {
      setApiKeyMessage(err?.message || 'Could not save the API key.');
    } finally {
      setApiKeyBusy(false);
    }
  };

  const removeGeminiApiKey = async () => {
    setApiKeyBusy(true);
    setApiKeyMessage('');
    try {
      const res = await fetch('/api/app-settings/gemini-api-key', { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not remove the saved API key.');
      setApiKeyConfigured(Boolean(data.geminiApiKeyConfigured));
      setGeminiUsage(readGeminiUsage(data));
      setCanSecurelyStoreApiKey(Boolean(data.canSecurelyStoreApiKey));
      setApiKeyMessage(data.geminiApiKeyConfigured ? 'Saved app key removed. An environment key is still active.' : 'Saved key removed.');
    } catch (err: any) {
      setApiKeyMessage(err?.message || 'Could not remove the saved API key.');
    } finally {
      setApiKeyBusy(false);
    }
  };

  // Transcribe a specific job ID (called automatically on upload or manually via button)
  const refreshGeminiUsage = () => {
    fetch('/api/app-settings')
      .then((r) => (r.ok ? r.json() : null))
      .then((settings) => settings && setGeminiUsage(readGeminiUsage(settings)))
      .catch(() => {});
  };

  /**
   * When Gemini's free daily limit is already used up, offer Offline Whisper instead of a request
   * that would only fail. Returns null when the person cancels.
   */
  const pickProviderForRun = (provider: AsrProviderId = asrProvider): AsrProviderId | null => {
    if (provider !== 'gemini-free' || !geminiUsage.dailyLimitReached) return provider;
    const useWhisper = window.confirm(
      [
        `Gemini's free daily limit is used up until ${formatResetTime(geminiUsage.resetsAt)}.`,
        'Write the captions with Offline Whisper instead? (It is weaker for Urdu and Punjabi.)',
        'To keep using Gemini today, add a different API key in System Setup.',
      ].join('\n\n')
    );
    if (!useWhisper) return null;
    providerTouchedRef.current = true;
    setAsrProvider('local-whisper');
    return 'local-whisper';
  };

  // Opening a project selects the language its captions were written in (not saved as the last choice)
  useEffect(() => {
    const own = activeJob.asrLanguage;
    if (isCaptionLanguage(own)) setTranscriptionLanguage(own);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeJob.id]);

  /** Asks "What's in this video?" and waits for the answer (null = cancelled). */
  const lastLanguage = (): CaptionLanguage => {
    try {
      const saved = window.localStorage.getItem(LAST_LANGUAGE_KEY);
      return isCaptionLanguage(saved) ? saved : transcriptionLanguage;
    } catch {
      return transcriptionLanguage;
    }
  };

  const askLanguage = (
    mode: 'upload' | 'redo',
    fileName?: string,
    initial: CaptionLanguage = lastLanguage(),
    initialTracks?: CaptionTrackId[]
  ) =>
    new Promise<{ language: CaptionLanguage; engine: AsrProviderId; captionTracks?: CaptionTrackId[] } | null>((resolve) =>
      setLanguageAsk({ mode, fileName, initial, initialTracks, resolve })
    );

  /** The chosen language is selected first next time, on this computer. */
  const rememberLanguage = (language: CaptionLanguage) => {
    setTranscriptionLanguage(language);
    try {
      window.localStorage.setItem(LAST_LANGUAGE_KEY, language);
    } catch {}
  };

  /** Redo captions: ask the language again (starting from the one this clip used), then transcribe. */
  const redoWithPicker = async () => {
    if (isTranscribing || !jobsLoaded) return;
    const own = activeJob.asrLanguage;
    const answer = await askLanguage(
      'redo',
      activeJob.title,
      isCaptionLanguage(own) ? own : transcriptionLanguage,
      activeJob.project.style.captionTracks
    );
    if (!answer) return;
    rememberLanguage(answer.language);
    if (activeJob.project.captions.length > 0 && !window.confirm('Replace the current captions and edits?')) return;
    const provider = pickProviderForRun(answer.engine);
    if (provider) runTranscriptionForJob(activeJob.id, provider, answer.language, answer.captionTracks);
  };

  const runTranscriptionForJob = async (
    jobId: string,
    provider: AsrProviderId,
    language: CaptionLanguage = transcriptionLanguage,
    captionTracks?: CaptionTrackId[]
  ) => {
    setRunningLanguage(language);
    setIsTranscribing(true);
    transcribingJobRef.current = jobId;
    setSseStatus(null);
    // The server makes captions from the project it has, so send any edit still waiting to be saved
    // (e.g. footage or a voice-over just added).
    const waiting = pendingSavesRef.current.get(jobId);
    if (waiting) {
      try {
        await fetch(`/api/jobs/${jobId}/captions`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ project: waiting }),
        });
      } catch {}
    }
    // Transcribing a clip that already has captions means "try again": skip the saved transcript.
    const force = (jobs.find((j) => j.id === jobId)?.project.captions.length ?? 0) > 0;
    try {
      const res = await fetch(`/api/jobs/${jobId}/transcribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          asrProvider: provider,
          language,
          force,
          ...(captionTracks && captionTracks.length > 0 ? { captionTracks } : {}),
        }),
      });
      const data = await res.json();
      if (data.cancelled) {
        showMessage(data.error);
        return;
      }
      if (!res.ok) throw new Error(data.error || 'Transcription failed');
      if (!Array.isArray(data.project?.captions) || data.project.captions.length === 0) {
        throw new Error(data.statusMessage || 'Transcription returned no captions. Check your ASR setup and try again.');
      }

      setJobs((prev) => {
        const exists = prev.some((job) => job.id === data.id);
        return exists ? prev.map((job) => (job.id === data.id ? data : job)) : [data, ...prev];
      });
      setActiveJobId(data.id);
      setWelcomeDismissed(true);
      setWelcomePreview(false);
      setForceWelcome(false);
      setActiveTab('captions');
      setFlowStage('edit');
      showMessage(
        data.statusMessage || `${data.project.captions.length} captions are ready.`
      );
    } catch (err: any) {
      const message = String(err?.message || 'Could not transcribe audio');
      showMessage(message, 'error');
      // Something still has to be installed or a key added: take the person there
      if (message.includes('System setup')) setIsSystemSetupOpen(true);
    } finally {
      setIsTranscribing(false);
      transcribingJobRef.current = null;
      // The free Gemini tier has a daily limit, so keep the counter in the bar current.
      refreshGeminiUsage();
    }
  };

  /** Cancel on the progress card: stops the upload, or the caption run (the video stays). */
  const cancelCurrentWork = () => {
    if (transcribingJobRef.current) {
      void fetch(`/api/jobs/${transcribingJobRef.current}/cancel-transcribe`, { method: 'POST' }).catch(() => {});
    } else {
      uploadAbortRef.current?.abort();
    }
  };

  // Upload Video & Automatically Generate Urdu Captions
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    return processFiles(Array.from(fileList));
  };

  const processFiles = async (chosen: File[]) => {
    const files = chosen.filter((file) => file.size <= MAX_UPLOAD_BYTES);
    const tooBig = chosen.find((file) => file.size > MAX_UPLOAD_BYTES);
    if (tooBig) {
      showMessage(
        `${tooBig.name} is ${(tooBig.size / 1024 ** 3).toFixed(1)} GB. The largest file the app can take is 2 GB: make it smaller or cut it into parts first.`,
        'error'
      );
    }
    if (files.length === 0) {
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    // Ask what is in the video first: it decides how the captions are written
    const answer = await askLanguage(
      'upload',
      files.length === 1 ? files[0].name : `${files[0].name} and ${files.length - 1} more`
    );
    if (!answer) {
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    const language = answer.language;
    rememberLanguage(language);
    setIsUploading(true);
    setWelcomeDismissed(true);
    setWelcomePreview(false);
    setForceWelcome(false);
    setFlowStage('edit');

    for (const file of files) {
      try {
        const probe = await probeInPlayer(file);
        if (
          !probe &&
          !window.confirm(
            `The preview cannot play "${file.name}": this kind of file is not supported.\n\nCaptions can still be written, but the picture may stay black here. Converting it to MP4 first works best.\n\nAdd it anyway?`
          )
        ) {
          continue;
        }

        const settings = await fetch('/api/app-settings').then((r) => (r.ok ? r.json() : null)).catch(() => null);
        const defaultAspect =
          typeof settings?.defaultAspect === 'string' && settings.defaultAspect !== 'original'
            ? settings.defaultAspect
            : activeJob.sampleType
            ? 'original'
            : activeJob.project.video.aspect;
        const defaultCredit =
          typeof settings?.defaultCredit === 'string' && settings.defaultCredit.trim()
            ? settings.defaultCredit.trim()
            : activeJob.sampleType
            ? ''
            : activeJob.project.style.credit;

        const formData = new FormData();
        formData.append('video', file);
        formData.append('title', file.name);
        // The server reads length and size from the file itself; these are what the player saw
        if (probe?.duration) formData.append('duration', String(probe.duration));
        if (probe?.width && probe.height) {
          formData.append('nativeWidth', String(probe.width));
          formData.append('nativeHeight', String(probe.height));
        }
        formData.append('asrProvider', answer.engine);
        formData.append('language', language);
        formData.append('aspect', defaultAspect);
        formData.append('credit', defaultCredit);

        const abort = new AbortController();
        uploadAbortRef.current = abort;
        const res = await fetch('/api/jobs', {
          method: 'POST',
          body: formData,
          signal: abort.signal,
        });
        const data = await res.json();
        if (!res.ok) {
          showMessage(data.error || `Failed to upload ${file.name}`, 'error');
          continue;
        }

        const createdJob: JobRecord = data.job;
        setJobs((prev) => [createdJob, ...prev]);
        setActiveJobId(createdJob.id);
        setCurrentTime(0);

        // Write the captions right after upload, in the language chosen above
        const provider = pickProviderForRun(answer.engine);
        if (provider) await runTranscriptionForJob(createdJob.id, provider, language, answer.captionTracks);
      } catch (err: any) {
        if (err?.name === 'AbortError') {
          showMessage('Upload cancelled.');
          break;
        }
        showMessage(err?.message || 'Upload failed', 'error');
      } finally {
        uploadAbortRef.current = null;
      }
    }

    setIsUploading(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <div className="min-h-screen lg:h-screen lg:max-h-screen lg:overflow-hidden flex flex-col bg-app text-slate-100">
      <SplashIntro />
      {/* Unified Single-Deck Pro Studio Header */}
      <header className="shrink-0 flex items-center justify-between gap-2 sm:gap-4 px-3 sm:px-5 py-2 border-b border-slate-800 bg-panel shadow-sm min-h-[48px] z-30">
        {/* Zone 1: Brand & Active Project Context */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              setForceWelcome(true);
            }}
            className="whitespace-nowrap shrink-0 text-left rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
            aria-label={`${APP_NAME} — back to Home`}
            title="Back to Home screen"
          >
            <BrandWordmark />
          </button>

          {!showWelcome && (
            <>
              <span className="hidden sm:block h-4 w-px bg-slate-700/60" />
              <div className="flex items-center gap-1.5 min-w-0">
                {renamingHeader && !activeJob.sampleType ? (
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      autoFocus
                      value={headerTitleDraft}
                      onChange={(e) => setHeaderTitleDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) void handleRenameHeaderSubmit();
                        if (e.key === 'Escape') setRenamingHeader(false);
                      }}
                      aria-label="Rename project"
                      className="w-[140px] sm:w-[190px] rounded-lg border border-amber-500 bg-app px-2 py-1 text-xs font-medium text-ink focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void handleRenameHeaderSubmit()}
                      className="rounded-md bg-amber-500 p-1 text-on-accent hover:bg-amber-400"
                      title="Save name"
                      aria-label="Save project name"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setRenamingHeader(false)}
                      className="rounded-md border border-slate-700 p-1 text-slate-400 hover:bg-slate-800 hover:text-ink"
                      title="Cancel rename"
                      aria-label="Cancel rename"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <>
                    <label className="sr-only" htmlFor="active-clip">Current video</label>
                    <select
                      id="active-clip"
                      value={activeJob.id}
                      onChange={(e) => {
                        setActiveJobId(e.target.value);
                        setCurrentTime(0);
                        setIsPlaying(false);
                      }}
                      className="min-w-0 max-w-[120px] sm:max-w-[170px] md:max-w-[210px] truncate rounded-lg border border-slate-700/80 bg-app px-2.5 py-1.5 text-xs font-medium text-slate-100 focus:border-amber-500 focus:outline-none"
                    >
                      {jobs.some((job) => !job.sampleType) && (
                        <optgroup label="My clips">
                          {jobs.filter((job) => !job.sampleType).map((job) => <option key={job.id} value={job.id}>{job.title}</option>)}
                        </optgroup>
                      )}
                      {(!hideSamples || activeJob.sampleType) && (
                        <optgroup label="Samples">
                          {jobs
                            .filter((job) => job.sampleType && (!hideSamples || job.id === activeJob.id))
                            .map((job) => <option key={job.id} value={job.id}>{job.title}</option>)}
                        </optgroup>
                      )}
                    </select>
                    {!activeJob.sampleType && (
                      <button
                        type="button"
                        onClick={() => {
                          setHeaderTitleDraft(activeJob.title);
                          setRenamingHeader(true);
                        }}
                        className="hidden sm:inline-flex shrink-0 items-center justify-center rounded-lg border border-slate-700/80 bg-app p-1.5 text-slate-400 hover:bg-slate-800 hover:text-ink"
                        title="Rename this project"
                        aria-label="Rename this project"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                    )}
                  </>
                )}

                {/* Which language wrote this clip's captions; click to redo them */}
                <button
                  type="button"
                  onClick={redoWithPicker}
                  disabled={isTranscribing || !jobsLoaded}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-500/20 disabled:opacity-60"
                  title="Listen to the video again and write new captions (you can pick another language)"
                >
                  <Languages className="h-3 w-3 text-amber-400" />
                  <span>
                    {languageLabel(activeJob.asrLanguage)
                      ? `${languageLabel(activeJob.asrLanguage)} · Redo`
                      : 'Redo captions'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsProjectsOpen(true)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-700/80 bg-app px-2 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                  title="Your saved clips"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
                  <span className="hidden md:inline">Projects</span>
                </button>

                <span
                  role="status"
                  aria-live="polite"
                  className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full ${
                    saveState === 'error'
                      ? 'text-rose-300 bg-rose-500/10 border border-rose-500/20'
                      : saveState === 'saving'
                      ? 'text-slate-400 bg-slate-800/50'
                      : 'text-emerald-300 bg-emerald-500/10 border border-emerald-500/20'
                  }`}
                  title={saveState === 'error' ? 'Your last change could not be saved. Retrying...' : saveState === 'saving' ? 'Saving changes...' : 'All changes saved automatically'}
                >
                  {saveState === 'saving' && <><Loader2 className="h-2.5 w-2.5 animate-spin" /><span className="hidden xl:inline">Saving…</span></>}
                  {saveState === 'saved' && <><CheckCircle2 className="h-2.5 w-2.5" /><span className="hidden xl:inline">Saved</span></>}
                  {saveState === 'error' && <><AlertCircle className="h-2.5 w-2.5" /><span className="hidden xl:inline">Retrying save</span></>}
                </span>
              </div>
            </>
          )}
        </div>

        {/* Zone 2: Navigation Steps */}
        {!showWelcome && (
          <div className="hidden min-[1540px]:flex items-center justify-center">
            <StepBar
              step={flowStep}
              hasCaptions={hasCaptions}
              onGo={(s) => {
                if (s === 1) {
                  setForceWelcome(true);
                } else {
                  setForceWelcome(false);
                  setWelcomeDismissed(true);
                  setFlowStage(s === 3 ? 'export' : 'edit');
                  setIsPlaying(false);
                }
              }}
            />
          </div>
        )}

        {/* Zone 3: Studio Controls & Actions */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <HelpAndMore
            onTour={() => setTourOpen(true)}
            onOpenProjectFile={() => setIsProjectFileOpen(true)}
            onOpenShortcuts={() => setIsShortcutsOpen(true)}
            onImportSubtitles={showWelcome ? undefined : () => subtitleInputRef.current?.click()}
            onOpenApiSettings={() => {
              setApiKeyDraft('');
              setApiKeyMessage('');
              setIsApiKeySettingsOpen(true);
            }}
            onOpenSystemSetup={() => setIsSystemSetupOpen(true)}
            onDeleteCurrentProject={!showWelcome && !activeJob.sampleType ? handleDeleteActiveJob : undefined}
          />
          <input
            ref={subtitleInputRef}
            type="file"
            accept=".srt,.vtt,text/plain"
            onChange={handleSubtitleFile}
            className="hidden"
            aria-hidden="true"
            tabIndex={-1}
          />

          <button
            type="button"
            onClick={toggleTheme}
            className="p-2 rounded-lg border border-slate-700 bg-panel hover:bg-slate-800 text-slate-300"
            title={theme === 'dark' ? 'Switch to Light theme' : 'Switch to Dark theme'}
            aria-label={theme === 'dark' ? 'Switch to Light theme' : 'Switch to Dark theme'}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-400" />}
          </button>

          {!showWelcome && (
            <button
              type="button"
              disabled={!hasCaptions}
              onClick={() => {
                setIsPlaying(false);
                if (flowStage === 'export') {
                  setFlowStage('edit');
                } else {
                  setIsFocusMode(false);
                  setFlowStage('export');
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                flowStage === 'export'
                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                  : 'border-slate-700 bg-app text-slate-200 hover:bg-slate-800'
              }`}
              title={flowStage === 'export' ? 'Return to editing' : 'Open Export / Save Video'}
            >
              <Download className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden md:inline">{flowStage === 'export' ? 'Back to Edit' : 'Save Video'}</span>
            </button>
          )}

          {!showWelcome && (
            <label className="px-3 py-1.5 text-xs font-semibold text-on-accent bg-amber-500 hover:bg-amber-400 rounded-lg cursor-pointer transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 shadow-sm">
              {isUploading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">{isUploading ? 'Uploading...' : 'Upload Video'}</span>
              <input
                ref={fileInputRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime,audio/*"
                multiple
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>
          )}
        </div>
      </header>

      {/* Clean Status / Feedback Banner */}
      {banner && (
        <div
          className={`shrink-0 px-4 sm:px-6 py-2 border-b flex items-center justify-between text-xs ${
            banner?.type === 'error'
              ? 'bg-red-500/10 border-red-500/30 text-red-200'
              : 'bg-amber-500/10 border-amber-500/20 text-amber-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner?.type === 'error' ? (
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />
            )}
            <span>{banner?.text}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setBanner(null);
              setSseStatus(null);
            }}
            className="text-xs opacity-70 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {showWelcome && (
        <HomeScreen
          jobs={jobs}
          lastOpenId={activeJob.id}
          isUploading={isUploading}
          onFilesChosen={handleFileUpload}
          onFilesDropped={(files) => void processFiles(files)}
          onOpen={(jobId) => {
            setActiveJobId(jobId);
            setCurrentTime(0);
            setIsPlaying(false);
            setWelcomeDismissed(true);
            setWelcomePreview(false);
            setForceWelcome(false);
            setFlowStage('edit');
          }}
          onShowAll={() => setIsProjectsOpen(true)}
          onTrySample={() => {
            if (hideSamples) changeHideSamples(false);
            const sample = jobs.find((j) => j.sampleType);
            if (sample) setActiveJobId(sample.id);
            setCurrentTime(0);
            setIsPlaying(false);
            setWelcomeDismissed(true);
            setWelcomePreview(false);
            setForceWelcome(false);
            setFlowStage('edit');
          }}
        />
      )}

      {/* Main 2-Column Workspace: Strictly viewport-bounded on desktop (min-h-0).
          On wide screens the video and the editor are split by a divider you can drag.
          In Focus Mode, collapses the editor to give expansive full-stage view. */}
      <main
        ref={workspaceRef}
        hidden={showWelcome}
        style={{ ['--stage-pct' as string]: isFocusMode ? '100%' : `${stagePct}%` } as React.CSSProperties}
        className={`flex-1 min-h-0 ${
          isFocusMode
            ? 'flex flex-col p-2 sm:p-4 max-w-5xl'
            : 'grid grid-cols-1 lg:grid-cols-[minmax(0,var(--stage-pct))_auto_minmax(0,1fr)] gap-4 lg:gap-x-1 p-3 sm:p-4 max-w-[1600px]'
        } w-full mx-auto overflow-hidden transition-[max-width,width,padding] duration-200`}
      >
        {/* Left: Video Preview Stage */}
        <div className="h-[500px] sm:h-[560px] lg:h-full min-h-0 flex flex-col overflow-hidden relative">
          <VideoStageCompositor
            projectId={activeJob.id}
            project={activeJob.project}
            currentTime={currentTime}
            isPlaying={isPlaying}
            onTimeUpdate={setCurrentTime}
            onTogglePlay={() => setIsPlaying((p) => !p)}
            seekRequest={seekRequest}
            onUpdateVideoMeta={(patch) =>
              handleUpdateProject({
                ...activeJob.project,
                video: {
                  ...activeJob.project.video,
                  ...patch,
                },
              })
            }
            onUpdateStyle={(patch) =>
              handleUpdateProject({
                ...activeJob.project,
                style: {
                  ...activeJob.project.style,
                  ...patch,
                },
              })
            }
            onUpdateCaptionPlacement={({ style, captions, customCaptions }) =>
              handleUpdateProject({
                ...activeJob.project,
                ...(style ? { style: { ...activeJob.project.style, ...style } } : {}),
                ...(captions ? { captions } : {}),
                ...(customCaptions ? { customCaptions } : {}),
              })
            }
            sampleType={activeJob.sampleType}
            exportRequest={exportRequest}
            onExportStateChange={setExportState}
            onExportBrowserVideo={(_url, mode) =>
              showMessage(
                `Saved! ${mode === 'overlay' ? 'The captions-only file is' : 'Your video is'} in your Downloads folder.`
              )
            }
            onSelectTarget={setActiveTab}
            focusMode={isFocusMode}
            onToggleFocus={() => setIsFocusMode((f) => !f)}
            blurToolRequest={blurToolRequest}
          />
        </div>

        {!isFocusMode && (
          <>
            <div
              role="separator"
          aria-orientation="vertical"
          aria-label="Resize the video and the editor"
          aria-valuemin={STAGE_PCT_MIN}
          aria-valuemax={STAGE_PCT_MAX}
          aria-valuenow={Math.round(stagePct)}
          tabIndex={0}
          title="Drag to make the video bigger or smaller (double-click to reset)"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            stageDragRef.current = true;
          }}
          onPointerMove={(e) => {
            if (!stageDragRef.current || !workspaceRef.current) return;
            const el = workspaceRef.current;
            const rect = el.getBoundingClientRect();
            const style = window.getComputedStyle(el);
            const left = rect.left + parseFloat(style.paddingLeft || '0');
            const width = rect.width - parseFloat(style.paddingLeft || '0') - parseFloat(style.paddingRight || '0');
            if (width > 0) setStagePct(clampStagePct(((e.clientX - left) / width) * 100));
          }}
          onPointerUp={() => {
            stageDragRef.current = false;
            writeFlag(STAGE_PCT_KEY, String(Math.round(stagePct * 10) / 10));
          }}
          onPointerCancel={() => {
            stageDragRef.current = false;
          }}
          onDoubleClick={() => {
            setStagePct(STAGE_PCT_DEFAULT);
            writeFlag(STAGE_PCT_KEY, String(STAGE_PCT_DEFAULT));
          }}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
            e.preventDefault();
            e.stopPropagation();
            const next = clampStagePct(stagePct + (e.key === 'ArrowLeft' ? -2 : 2));
            setStagePct(next);
            writeFlag(STAGE_PCT_KEY, String(next));
          }}
          className="group hidden lg:flex w-3 cursor-col-resize touch-none items-center justify-center rounded focus:outline-none focus-visible:ring-1 focus-visible:ring-amber-500/60"
        >
          <span aria-hidden="true" className="h-12 w-1 rounded-full bg-slate-700 transition-colors group-hover:bg-amber-400/70" />
        </div>

        {/* Right: Independent Scrollable Editor Panel */}
        <div className="h-[600px] lg:h-full min-h-0 flex flex-col bg-panel border border-slate-800 rounded-xl overflow-hidden">
          {flowStage === 'edit' ? (
            <>
              {/* Streamlined Studio Navigation Rail (Templates promoted to a direct 1-click tab) */}
              <div className="shrink-0 flex items-center justify-between gap-1 px-2.5 sm:px-3 py-1.5 border-b border-slate-800 bg-app/90 overflow-x-auto no-scrollbar">
                <div className="flex items-center gap-1 min-w-max">
                  {/* Studio 1: Captions & Script (Lines & Emojis) */}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab(lastCaptionTab);
                    }}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                      activeTab === 'captions' || activeTab === 'emojis'
                        ? 'bg-amber-500 text-on-accent font-semibold shadow-sm'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
                    }`}
                    title="Line-by-line Urdu text editor, diacritics, word rhythm, and silent-gap emojis (Shortcut: 1)"
                  >
                    <Subtitles className="w-3.5 h-3.5" />
                    <span>Captions &amp; Script</span>
                    <span
                      className={`text-[11px] px-1.5 py-0.2 rounded-full font-bold ${
                        activeTab === 'captions' || activeTab === 'emojis'
                          ? 'bg-black/25 text-on-accent'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {activeJob.project.captions.length}
                    </span>
                  </button>

                  {/* Studio 2: Templates (1-click direct tab) */}
                  <button
                    type="button"
                    onClick={() => setActiveTab('templates')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                      activeTab === 'templates'
                        ? 'bg-amber-500 text-on-accent font-semibold shadow-sm'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
                    }`}
                    title="Browse, customize, and save caption & video templates (Shortcut: 2)"
                  >
                    <Palette className="w-3.5 h-3.5" />
                    <span>Templates</span>
                    <span
                      className={`text-[11px] px-1.5 py-0.2 rounded-full font-bold ${
                        activeTab === 'templates'
                          ? 'bg-black/25 text-on-accent'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {STYLE_PACKS.length}
                    </span>
                  </button>

                  {/* Studio 3: Style & FX (Fonts, Layout, Effects, Brand & Intro) */}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab(lastVisualTab);
                    }}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                      activeTab === 'style' || activeTab === 'effects' || activeTab === 'brand'
                        ? 'bg-amber-500 text-on-accent font-semibold shadow-sm'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
                    }`}
                    title="Urdu typography, layout, color grading, visual effects, and brand intro (Shortcut: 3)"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Style &amp; FX</span>
                  </button>

                  {/* Studio 4: Media & Audio (Clips, Music, Voiceover, Stock) */}
                  <button
                    type="button"
                    onClick={() => setActiveTab('media')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                      activeTab === 'media'
                        ? 'bg-amber-500 text-on-accent font-semibold shadow-sm'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
                    }`}
                    title="Video clips, voiceovers, background music, and Pexels stock footage (Shortcut: 4)"
                  >
                    <Clapperboard className="w-3.5 h-3.5" />
                    <span>Media &amp; Audio</span>
                  </button>
                </div>
                <div className="shrink-0 hidden sm:flex items-center pl-2">
                  <UndoRedo
                    canUndo={canUndo}
                    canRedo={canRedo}
                    onUndo={handleUndo}
                    onRedo={handleRedo}
                  />
                </div>
              </div>

              {/* Contextual Sub-Studio Switcher Strip */}
              {(activeTab === 'style' || activeTab === 'effects' || activeTab === 'brand') && (
                <div className="shrink-0 flex items-center gap-1 px-3 py-1.5 bg-slate-900/60 border-b border-slate-800/80 overflow-x-auto no-scrollbar">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('style');
                      setLastVisualTab('style');
                    }}
                    className={`px-2.5 py-1 text-xs rounded-md font-medium flex items-center gap-1.5 transition-colors ${
                      activeTab === 'style'
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 font-semibold shadow-sm'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                    }`}
                  >
                    <Type className="w-3.5 h-3.5 text-amber-400" />
                    <span>Typography &amp; Layout</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('effects');
                      setLastVisualTab('effects');
                    }}
                    className={`px-2.5 py-1 text-xs rounded-md font-medium flex items-center gap-1.5 transition-colors ${
                      activeTab === 'effects'
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 font-semibold shadow-sm'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                    }`}
                  >
                    <Wand2 className="w-3.5 h-3.5 text-amber-400" />
                    <span>Video Effects</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('brand');
                      setLastVisualTab('brand');
                    }}
                    className={`px-2.5 py-1 text-xs rounded-md font-medium flex items-center gap-1.5 transition-colors ${
                      activeTab === 'brand'
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 font-semibold shadow-sm'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                    }`}
                  >
                    <Palette className="w-3.5 h-3.5 text-amber-400" />
                    <span>Brand &amp; Intro</span>
                  </button>
                </div>
              )}

              {(activeTab === 'captions' || activeTab === 'emojis') && (
                <div className="shrink-0 flex items-center gap-1 px-3 py-1.5 bg-slate-900/60 border-b border-slate-800/80 overflow-x-auto no-scrollbar">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('captions');
                      setLastCaptionTab('captions');
                    }}
                    className={`px-2.5 py-1 text-xs rounded-md font-medium flex items-center gap-1.5 transition-colors ${
                      activeTab === 'captions'
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 font-semibold shadow-sm'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                    }`}
                  >
                    <Subtitles className="w-3.5 h-3.5 text-amber-400" />
                    <span>Lines ({activeJob.project.captions.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('emojis');
                      setLastCaptionTab('emojis');
                    }}
                    className={`px-2.5 py-1 text-xs rounded-md font-medium flex items-center gap-1.5 transition-colors ${
                      activeTab === 'emojis'
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 font-semibold shadow-sm'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                    }`}
                  >
                    <Smile className="w-3.5 h-3.5 text-amber-400" />
                    <span>Emojis</span>
                  </button>
                </div>
              )}

              {/* Whisper's Urdu is often wrong even when its timing is fine, so say so after it writes captions. */}
              {activeTab === 'captions' &&
                activeJob.asrProvider === 'local-whisper' &&
                !activeJob.sampleType &&
                activeJob.project.captions.length > 0 &&
                !isTranscribing &&
                !whisperNoteClosed[activeJob.id] &&
                readFlag(`${WHISPER_NOTE_KEY}.${activeJob.id}`) !== '1' && (
                  <div
                    role="note"
                    className="shrink-0 flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 sm:px-4 py-2 border-b border-slate-800 bg-sky-500/[0.07] text-xs text-sky-100"
                  >
                    <span className="flex min-w-0 flex-1 items-start gap-1.5">
                      <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0 text-sky-300" />
                      <span>
                        These captions were written by Offline Whisper, which often gets Urdu and Punjabi words wrong.
                        Read them through{apiKeyConfigured ? ', or transcribe again with Gemini for much better words.' : '.'}
                      </span>
                    </span>
                    {apiKeyConfigured && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!window.confirm('Replace these captions with a new Gemini transcription?')) return;
                          providerTouchedRef.current = true;
                          setAsrProvider('gemini-free');
                          runTranscriptionForJob(activeJob.id, 'gemini-free');
                        }}
                        disabled={geminiUsage.dailyLimitReached}
                        title={geminiUsage.dailyLimitReached ? `Gemini's free daily limit is used up until ${formatResetTime(geminiUsage.resetsAt)}` : undefined}
                        className="shrink-0 rounded-md border border-sky-400/40 bg-sky-500/15 px-2 py-0.5 font-medium text-sky-100 hover:bg-sky-500/25 disabled:opacity-50"
                      >
                        Transcribe with Gemini
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        writeFlag(`${WHISPER_NOTE_KEY}.${activeJob.id}`, '1');
                        setWhisperNoteClosed((prev) => ({ ...prev, [activeJob.id]: true }));
                      }}
                      className="shrink-0 rounded-md px-2 py-0.5 text-sky-200 hover:bg-sky-500/15"
                    >
                      Got it
                    </button>
                  </div>
                )}

              {/* Gemini falls back to a lighter model when the main one is busy or used up: say so. */}
              {activeTab === 'captions' &&
                activeJob.asrProvider === 'gemini-free' &&
                /lite/i.test(activeJob.asrModel || '') &&
                activeJob.project.captions.length > 0 &&
                !isTranscribing &&
                !whisperNoteClosed[`lite:${activeJob.id}:${activeJob.asrModel}`] &&
                readFlag(`${LITE_NOTE_KEY}.${activeJob.id}.${activeJob.asrModel}`) !== '1' && (
                  <div
                    role="note"
                    className="shrink-0 flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 sm:px-4 py-2 border-b border-slate-800 bg-amber-500/[0.07] text-xs text-amber-100"
                  >
                    <span className="flex min-w-0 flex-1 items-start gap-1.5">
                      <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0 text-amber-300" />
                      <span>
                        Some of this clip was transcribed by a lighter Gemini model because the main one was busy.
                        Check the words, or transcribe again later.
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        writeFlag(`${LITE_NOTE_KEY}.${activeJob.id}.${activeJob.asrModel}`, '1');
                        setWhisperNoteClosed((prev) => ({ ...prev, [`lite:${activeJob.id}:${activeJob.asrModel}`]: true }));
                      }}
                      className="shrink-0 rounded-md px-2 py-0.5 text-amber-200 hover:bg-amber-500/15"
                    >
                      Got it
                    </button>
                  </div>
                )}

              {/* Active Panel Body (min-h-0 ensures internal scrolling works without expanding parent).
                  MediaPanel stays mounted and hidden when inactive so Pexels results & prompts persist. */}
              <div className="flex-1 min-h-0 overflow-hidden">
                {activeTab === 'captions' && (
                  <div className="ucs-fade-in h-full">
                    <CaptionEditorPanel
                      extraTools={<SyncHelper onShift={handleShiftAll} resetKey={activeJob.id} />}
                      captions={activeJob.project.captions}
                      videoDuration={activeJob.project.video.duration}
                      currentTime={currentTime}
                      onUpdateCaptions={(nextCaptions) =>
                        handleUpdateProject({
                          ...activeJob.project,
                          captions: nextCaptions,
                        })
                      }
                      onSeek={handleSeek}
                      project={activeJob.project}
                      onApplyProject={(next) => handleUpdateProject(withTimelineLength(next))}
                      jobId={activeJob.id}
                    />
                  </div>
                )}

                {activeTab === 'templates' && (
                  <div className="ucs-fade-in h-full">
                    <TemplatesPanel
                      project={activeJob.project}
                      onUpdateProject={handleUpdateProject}
                      currentTime={currentTime}
                    />
                  </div>
                )}

                {activeTab === 'style' && (
                  <div className="ucs-fade-in h-full">
                    <StyleAndEmojiPanel
                      jobId={activeJob.id}
                      mode="style"
                      project={activeJob.project}
                      onUpdateProject={handleUpdateProject}
                      onSeek={handleSeek}
                      currentTime={currentTime}
                    />
                  </div>
                )}

                {activeTab === 'effects' && (
                  <div className="ucs-fade-in h-full">
                    <OverlayPanel
                      project={activeJob.project}
                      onUpdateProject={handleUpdateProject}
                      onSeek={handleSeek}
                      onOpenTemplates={() => setActiveTab('templates')}
                    />
                  </div>
                )}

                {activeTab === 'brand' && (
                  <div className="ucs-fade-in h-full">
                    <StyleAndEmojiPanel
                      jobId={activeJob.id}
                      mode="brand"
                      project={activeJob.project}
                      onUpdateProject={handleUpdateProject}
                      onSeek={handleSeek}
                      currentTime={currentTime}
                    />
                  </div>
                )}

                {activeTab === 'emojis' && (
                  <div className="ucs-fade-in h-full">
                    <StyleAndEmojiPanel
                      jobId={activeJob.id}
                      mode="emojis"
                      project={activeJob.project}
                      onUpdateProject={handleUpdateProject}
                      onSeek={handleSeek}
                      currentTime={currentTime}
                    />
                  </div>
                )}

                <div className={activeTab === 'media' ? 'ucs-fade-in h-full' : 'hidden'}>
                  <MediaPanel
                    jobId={activeJob.id}
                    project={activeJob.project}
                    currentTime={currentTime}
                    pexelsKeyConfigured={pexelsKeyConfigured}
                    canStoreKey={canSecurelyStoreApiKey}
                    onPexelsKeyChange={setPexelsKeyConfigured}
                    onUpdateProject={(next) => handleUpdateProject(next)}
                    onSeek={handleSeek}
                    onTranscribe={() => {
                      if (activeJob.project.captions.length > 0 && !window.confirm('Make new captions from the new sound? This replaces the current captions and edits.')) return;
                      const provider = pickProviderForRun();
                      if (provider) runTranscriptionForJob(activeJob.id, provider);
                    }}
                    isTranscribing={isTranscribing}
                    showMessage={showMessage}
                  />
                </div>
              </div>
            </>
          ) : (
            <ExportStep
              captionCount={activeJob.project.captions.length}
              srtHref={`/api/jobs/${activeJob.id}/download/captions.srt`}
              srtName={`${activeJob.id}.srt`}
              recording={exportState.recording}
              converting={exportState.converting}
              error={exportState.error}
              progress={exportState.progress}
              phase={exportState.phase}
              onSave={(mode, format) => {
                setExportState({ recording: false, converting: false });
                setExportRequest((r) => ({ nonce: r.nonce + 1, mode, format, quality: exportQuality, fps: exportFps }));
              }}
              quality={exportQuality}
              onQualityChange={setExportQuality}
              fps={exportFps}
              onFpsChange={setExportFps}
              currentAspect={activeJob.project.video.aspect}
              currentWidth={activeJob.project.video.width}
              currentHeight={activeJob.project.video.height}
              onBackToEdit={() => setFlowStage('edit')}
              onBatchExport={(ratios) => {
                setExportState({ recording: false, converting: false });
                setExportRequest((r) => ({
                  nonce: r.nonce + 1,
                  mode: 'composite',
                  format: 'mp4',
                  batch: normalizeBatchRatios(ratios),
                  quality: exportQuality,
                  fps: exportFps,
                }));
              }}
              hasTranslation={countTranslated(activeJob.project.captions, activeJob.project.style) > 0}
              onDownloadBilingualSrt={() => {
                const blob = new Blob(
                  [generateSrtContent(activeJob.project.captions, { style: activeJob.project.style, bilingual: true })],
                  { type: 'application/x-subrip' }
                );
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `${activeJob.id}-bilingual.srt`;
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
              }}
              cleanVoice={!!activeJob.project.cleanVoice}
              onCleanVoiceChange={(on) => handleUpdateProject({ ...activeJob.project, cleanVoice: on })}
              onBack={() => setFlowStage('edit')}
            />
          )}
        </div>
          </>
        )}
      </main>

      {/* Bottom Scrubber Timeline */}
      <div className="shrink-0 sticky bottom-0 z-30" hidden={showWelcome || flowStage === 'export'}>
        <TimelineScrubber
          jobId={activeJob.id}
          duration={activeJob.project.video.duration}
          currentTime={currentTime}
          isPlaying={isPlaying}
          captions={activeJob.project.captions}
          customCaptions={activeJob.project.customCaptions ?? []}
          emojiSegments={activeJob.project.emojiSegments}
          blurRegions={activeJob.project.video.blurRegions ?? []}
          overlay={resolveOverlay(activeJob.project.style)}
          layers={activeJob.project.layers}
          media={timelineMedia}
          videoClips={timelineVideoClips}
          audioClips={timelineAudioClips}
          onSeek={handleSeek}
          onUpdateTimeline={({ blurRegions, overlay, ...patch }) => {
            // Blur areas live on the video settings, not at the top of the project
            const nextVideo = blurRegions !== undefined
              ? { ...activeJob.project.video, blurRegions }
              : activeJob.project.video;
            const nextStyle = overlay
              ? {
                  ...activeJob.project.style,
                  overlay: { ...(activeJob.project.style.overlay || {}), ...overlay },
                }
              : activeJob.project.style;
            handleUpdateProject(withTimelineLength({ ...activeJob.project, ...patch, video: nextVideo, style: nextStyle }));
          }}
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onAddTrack={(track) => {
            if (track === 'custom') {
              const existing = activeJob.project.customCaptions ?? [];
              const start = Number(Math.max(0, Math.min(activeJob.project.video.duration - 0.5, currentTime)).toFixed(2));
              const end = Number(Math.min(activeJob.project.video.duration, start + 2.5).toFixed(2));
              const added = {
                id: `custom-${Date.now().toString(36).slice(-4)}`,
                start,
                end,
                text: 'نیا کیپشن',
                fadeOut: false,
                posX: 0.5,
                posY: 0.25,
              };
              handleUpdateProject({
                ...activeJob.project,
                customCaptions: [...existing, added].sort((a, b) => a.start - b.start),
              });
              setActiveTab('captions');
              return;
            }
            if (track === 'title') {
              const curOv = activeJob.project.style.overlay || {};
              handleUpdateProject({
                ...activeJob.project,
                style: {
                  ...activeJob.project.style,
                  overlay: {
                    ...curOv,
                    titleCard: true,
                    ...(curOv.titleBar === undefined ? { titleBar: true } : {}),
                  },
                },
              });
              setIsFocusMode(false);
              setActiveTab('brand');
              setLastVisualTab('brand');
              return;
            }
            if (track === 'blur') {
              setIsFocusMode(false);
              setBlurToolRequest((n) => n + 1);
            } else {
              setIsFocusMode(false);
              setActiveTab('media');
            }
          }}
          onSelectTrack={(track) => {
            if (track === 'cap') {
              if (activeTab === 'media') setActiveTab('captions');
            } else if (track === 'emo') {
              setActiveTab('emojis');
            } else if (track === 'title') {
              setActiveTab('brand');
              setLastVisualTab('brand');
            } else if (track === 'vid' || track === 'voc' || track === 'mus') {
              setActiveTab('media');
            }
          }}
        />
      </div>

      <ProgressOverlay
        onCancel={cancelCurrentWork}
        visible={isUploading || isTranscribing}
        uploading={isUploading && !isTranscribing}
        stage={isTranscribing
          ? activeJobProgress && activeJobProgress.stage !== 'idle'
            ? activeJobProgress.stage
            : 'extracting_audio'
          : undefined}
        message={activeJobProgress?.message}
        progress={isTranscribing ? activeJobProgress?.progress ?? 20 : undefined}
        videoDurationSec={activeJob.project.video.duration}
        languageName={languageLabel(runningLanguage ?? undefined) ?? undefined}
      />

      {isApiKeySettingsOpen && (
        <div
          className="fixed inset-0 z-[60] bg-[#0f172a]/40 backdrop-blur-sm flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !apiKeyBusy) setIsApiKeySettingsOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="gemini-key-title"
            className="w-full max-w-lg rounded-2xl border border-slate-700 bg-panel p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="gemini-key-title" className="text-lg font-semibold text-ink">Gemini API key</h2>
                <p className="mt-1 text-sm text-slate-400">
                  Add the key used to transcribe Urdu and Punjabi clips.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsApiKeySettingsOpen(false)}
                disabled={apiKeyBusy}
                className="rounded-lg px-2 py-1 text-slate-400 hover:text-ink disabled:opacity-50"
                aria-label="Close API key settings"
              >
                ×
              </button>
            </div>

            <div className="mt-5 rounded-lg border border-slate-700 bg-app px-3 py-2.5 text-sm">
              <span className="text-slate-400">Status: </span>
              <span className={apiKeyConfigured ? 'text-emerald-300' : 'text-amber-300'}>
                {apiKeyConfigured ? 'API key available' : 'API key not configured'}
              </span>
            </div>

            {canSecurelyStoreApiKey ? (
              <>
                <label htmlFor="gemini-api-key" className="mt-5 block text-xs font-medium text-slate-300">
                  Paste your API key
                </label>
                <input
                  id="gemini-api-key"
                  type="password"
                  autoComplete="new-password"
                  value={apiKeyDraft}
                  onChange={(e) => setApiKeyDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && apiKeyDraft.trim() && !apiKeyBusy) saveGeminiApiKey();
                  }}
                  placeholder={apiKeyConfigured ? 'Saved key is hidden; paste a new key to replace it' : 'AIza…'}
                  className="mt-2 w-full rounded-lg border border-slate-700 bg-app px-3 py-2.5 text-sm text-ink outline-none focus:border-amber-400"
                />
                <p className="mt-2 text-xs leading-relaxed text-slate-500">
                  The key is encrypted with Windows secure storage on this account. It is not saved in browser storage or shown again after saving.
                </p>
                <div className="mt-5 flex justify-end gap-2">
                  {apiKeyConfigured && (
                    <button
                      type="button"
                      onClick={removeGeminiApiKey}
                      disabled={apiKeyBusy}
                      className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-50"
                    >
                      Remove saved key
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={saveGeminiApiKey}
                    disabled={apiKeyBusy || !apiKeyDraft.trim()}
                    className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-on-accent hover:bg-amber-400 disabled:opacity-50"
                  >
                    {apiKeyBusy ? 'Saving…' : 'Save key'}
                  </button>
                </div>
              </>
            ) : (
              <p className="mt-5 rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-xs leading-relaxed text-amber-100/80">
                Encrypted storage is unavailable in this session. For the installed Windows app, add <code className="text-amber-200">GEMINI_API_KEY=…</code> to <code className="text-amber-200">%APPDATA%\Husnexa Captionit\.env</code> (the app keeps its data in that folder), then restart the app.
              </p>
            )}

            {apiKeyMessage && (
              <p className="mt-4 text-xs text-slate-300" role="status">{apiKeyMessage}</p>
            )}
          </section>
        </div>
      )}

      {isShortcutsOpen && <ShortcutsModal onClose={() => setIsShortcutsOpen(false)} />}

      {/* "What's in this video?" — asked on every upload and by Redo captions */}
      {languageAsk && (
        <LanguagePickerModal
          mode={languageAsk.mode}
          fileName={languageAsk.fileName}
          initial={languageAsk.initial}
          initialTracks={languageAsk.initialTracks}
          engine={asrProvider}
          onEngineChange={(engine) => {
            providerTouchedRef.current = true;
            setAsrProvider(engine);
          }}
          onPick={(language, captionTracks) => {
            languageAsk.resolve({ language, engine: asrProvider, captionTracks });
            setLanguageAsk(null);
          }}
          onCancel={() => {
            languageAsk.resolve(null);
            setLanguageAsk(null);
          }}
        />
      )}

      {isProjectsOpen && (
        <ProjectsModal
          jobs={jobs}
          activeJobId={activeJob.id}
          onOpen={(jobId) => {
            setActiveJobId(jobId);
            setCurrentTime(0);
            setIsPlaying(false);
            setForceWelcome(false);
            setFlowStage('edit');
          }}
          onDelete={deleteJob}
          onJobUpdated={(updated) => setJobs((prev) => prev.map((j) => (j.id === updated.id ? updated : j)))}
          onClose={() => setIsProjectsOpen(false)}
          samplesShown={!hideSamples}
          onHideSamples={() => changeHideSamples(true)}
        />
      )}

      {isSystemSetupOpen && (
        <SystemSetupModal
          onClose={() => setIsSystemSetupOpen(false)}
          onOpenApiSettings={() => {
            setApiKeyDraft('');
            setApiKeyMessage('');
            setIsApiKeySettingsOpen(true);
          }}
        />
      )}

      <TourModal open={tourOpen} onClose={closeTour} />

      {/* Offline status and project file tools */}
      <OfflineIndicator />
      <ProjectFileModal
        isOpen={isProjectFileOpen}
        onClose={() => setIsProjectFileOpen(false)}
        jobTitle={activeJob.title}
        project={activeJob.project}
        importBlocked={
          showWelcome || activeJob.sampleType ? 'First upload or open the video this backup belongs to' : null
        }
        onImportProject={async (importedProject, fileName) => {
          const here = new Set<string>();
          await Promise.all(
            filesNeeded(importedProject).map(async (file) => {
              const res = await fetch(`/media/${encodeURIComponent(file)}`, { method: 'HEAD' }).catch(() => null);
              // A missing file is answered with the app's own page
              if (res?.ok && !res.headers.get('content-type')?.startsWith('text/html')) here.add(file);
            })
          );
          const { project, droppedMedia } = mergeImportedProject(activeProjectRef.current, importedProject, here);
          handleUpdateProject(project);
          showMessage(
            `Loaded "${fileName}" (${importedProject.captions.length} lines).` +
              (droppedMedia ? ' Its added footage and music are not on this computer, so they were left out.' : '')
          );
        }}
      />
    </div>
  );
}

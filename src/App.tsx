/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  Upload,
  Mic,
  CheckCircle2,
  Loader2,
  AlertCircle,
  Sparkles,
  Subtitles,
  ChevronRight,
  FolderOpen,
  AlertTriangle,
  Clapperboard,
} from 'lucide-react';
import {
  AsrProviderId,
  CaptionsProject,
  JobRecord,
  RenderStatusEvent,
} from './types/studio';
import { createInitialSampleJobs } from './utils/samplePresets';
import { detectSilentGapsForEmojis } from './utils/urduSegmenter';
import { VideoStageCompositor } from './components/VideoStageCompositor';
import { CaptionEditorPanel } from './components/CaptionEditorPanel';
import { StyleAndEmojiPanel } from './components/StyleAndEmojiPanel';
import { OverlayPanel } from './components/OverlayPanel';
import { TimelineScrubber } from './components/TimelineScrubber';
import { MediaPanel } from './components/MediaPanel';
import { resolveAudioClips, resolveMedia, resolveVideoClips, withTimelineLength } from './utils/clipTimeline';
import { SystemSetupModal } from './components/SystemSetupModal';
import { ProjectsModal } from './components/ProjectsModal';
import { ShortcutsModal } from './components/ShortcutsModal';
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

type WorkspaceTab = 'captions' | 'style-emojis' | 'media';

const TOUR_KEY = 'ucs.tour.v1';
const HISTORY_LIMIT = 60;

const WHISPER_NOTE_KEY = 'ucs.whisperNote.closed';
const LITE_NOTE_KEY = 'ucs.liteModelNote.closed';
const STAGE_PCT_KEY = 'ucs.layout.stagePct';
const STAGE_PCT_DEFAULT = 41.7; // the old 5-of-12 columns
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

export default function App() {
  const [jobs, setJobs] = useState<JobRecord[]>(() => createInitialSampleJobs());
  const [activeJobId, setActiveJobId] = useState<string>('job-ref-42s');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('captions');
  const [styleSubTab, setStyleSubTab] = useState<'style' | 'emojis' | 'overlays'>('style');

  const [currentTime, setCurrentTime] = useState<number>(1.1);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [asrProvider, setAsrProvider] = useState<AsrProviderId>('local-whisper');
  const [transcriptionLanguage, setTranscriptionLanguage] = useState<'auto' | 'ur' | 'hi' | 'pa' | 'pa-Arab' | 'pa-Guru'>('ur');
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
  const [forceWelcome, setForceWelcome] = useState<boolean>(false);
  // The built-in sample clips can be hidden from the clip menu (remembered in the app's settings)
  const [hideSamples, setHideSamples] = useState<boolean>(false);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const [flowStage, setFlowStage] = useState<'edit' | 'export'>('edit');
  const [tourOpen, setTourOpen] = useState<boolean>(false);
  const [exportRequest, setExportRequest] = useState<{
    nonce: number;
    mode: 'composite' | 'overlay';
    format: 'mp4' | 'webm';
  }>({ nonce: 0, mode: 'composite', format: 'mp4' });
  const [exportState, setExportState] = useState<{ recording: boolean; converting: boolean; error?: string }>({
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
  // Shown on first open (no uploaded clips yet); add ?welcome to the URL to preview it any time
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
        setHideSamples(settings?.hideSamples === true);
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
      // Space on a focused button or caption row presses that control; it must not also play/pause.
      if (e.code === 'Space' && target?.closest?.('button, a, summary, [role="button"], [role="radio"], [role="tab"]')) return;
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
          void fetch(`/api/jobs/${jobId}/captions`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ project }),
            keepalive: true,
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

  /** Shows or hides the built-in sample clips. Hiding them while one is open moves to your newest clip. */
  const changeHideSamples = (hide: boolean) => {
    setHideSamples(hide);
    void fetch('/api/app-settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hideSamples: hide }),
    }).catch(() => {});
    if (hide) showMessage('Sample videos hidden. Turn them back on from More → Show sample videos.');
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
      if (remaining.length > 0) setActiveJobId(remaining[0].id);
      setForceWelcome(false);
      setFlowStage('edit');
      setCurrentTime(0);
      setIsPlaying(false);
    }
  };

  const handleDeleteActiveJob = async () => {
    if (activeJob.sampleType) return;
    if (!window.confirm(`Remove "${activeJob.title}" and all its captions? This can't be undone.`)) return;
    try {
      await deleteJob(activeJob);
      showMessage(`Removed clip "${activeJob.title}".`);
    } catch {
      showMessage('Failed to remove clip', 'error');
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
              // If the user edited again after this request was sent, keep the newer local project.
              const project = j.project === sentProject ? updatedJob.project : j.project;
              return { ...j, ...updatedJob, project };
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
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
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
  }, [handleUndo, handleRedo]);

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
  const pickProviderForRun = (): AsrProviderId | null => {
    if (asrProvider !== 'gemini-free' || !geminiUsage.dailyLimitReached) return asrProvider;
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

  const runTranscriptionForJob = async (jobId: string, provider: AsrProviderId) => {
    setIsTranscribing(true);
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
        body: JSON.stringify({ asrProvider: provider, language: transcriptionLanguage, force }),
      });
      const data = await res.json();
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
        `Done! ${data.project.captions.length} captions are ready. Press Play to check them, then click Next.`
      );
    } catch (err: any) {
      showMessage(err?.message || 'Could not transcribe audio', 'error');
    } finally {
      setIsTranscribing(false);
      // The free Gemini tier has a daily limit, so keep the counter in the bar current.
      refreshGeminiUsage();
    }
  };

  // Upload Video & Automatically Generate Urdu Captions
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    return processFiles(Array.from(fileList));
  };

  const processFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setIsUploading(true);
    setWelcomeDismissed(true);
    setWelcomePreview(false);
    setForceWelcome(false);
    setFlowStage('edit');

    for (const file of files) {
      try {
        const probeDuration = await new Promise<number>((resolve) => {
          const tempVideo = document.createElement('video');
          tempVideo.preload = 'metadata';
          tempVideo.onloadedmetadata = () => {
            URL.revokeObjectURL(tempVideo.src);
            resolve(Number.isFinite(tempVideo.duration) ? tempVideo.duration : 42.0);
          };
          tempVideo.onerror = () => resolve(42.0);
          tempVideo.src = URL.createObjectURL(file);
        });

        if (probeDuration > 180) {
          showMessage(`"${file.name}" is longer than 3 minutes (180s). Please use a shorter clip.`, 'error');
          continue;
        }

        const formData = new FormData();
        formData.append('video', file);
        formData.append('title', file.name);
        formData.append('duration', String(probeDuration));
        formData.append('asrProvider', asrProvider);
        formData.append('language', transcriptionLanguage);
        formData.append('aspect', activeJob.project.video.aspect);
        formData.append('credit', activeJob.project.style.credit);

        const res = await fetch('/api/jobs', {
          method: 'POST',
          body: formData,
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

        // Automatically start Urdu transcription right after upload
        const provider = pickProviderForRun();
        if (provider) await runTranscriptionForJob(createdJob.id, provider);
      } catch (err: any) {
        showMessage(err?.message || 'Upload failed', 'error');
      }
    }

    setIsUploading(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <div className="min-h-screen lg:h-screen lg:max-h-screen lg:overflow-hidden flex flex-col bg-[#0B0F17] text-slate-100">
      {/* Clean 3-Zone Top Bar Contract */}
      <header className="shrink-0 flex items-center justify-between gap-4 sm:gap-8 px-4 sm:px-6 py-3 border-b border-slate-800 bg-[#0B0F17]">
        {/* Zone 1: Brand Title */}
        <a
          href="#studio"
          className="text-base sm:text-lg font-bold tracking-tight text-white font-display whitespace-nowrap shrink-0"
        >
          Urdu Caption Studio
        </a>

        {!showWelcome && (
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
        )}

        {/* Zone 3: Help + More menu + Upload Video */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          <HelpAndMore
            onTour={() => setTourOpen(true)}
            onOpenProjectFile={() => setIsProjectFileOpen(true)}
            onOpenApiSettings={() => {
              setApiKeyDraft('');
              setApiKeyMessage('');
              setIsApiKeySettingsOpen(true);
            }}
            onOpenSystemSetup={() => setIsSystemSetupOpen(true)}
          />

          {!showWelcome && <label className="px-3.5 sm:px-4 py-2 text-xs font-semibold text-slate-950 bg-amber-500 hover:bg-amber-400 rounded-lg cursor-pointer transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5">
            {isUploading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            <span className="hidden min-[480px]:inline">{isUploading ? 'Uploading...' : 'Upload Video'}</span>
            <input
              ref={fileInputRef}
              type="file"
              accept="video/mp4,video/webm,video/quicktime,audio/*"
              multiple
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>}
        </div>
      </header>

      {/* Clip controls: keep everyday editing tools visible and tuck destructive actions away. */}
      <div hidden={showWelcome || flowStage === 'export'} className="relative z-20 shrink-0 px-4 sm:px-6 py-2 bg-[#101722] border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 sm:gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <label className="sr-only" htmlFor="active-clip">Current video</label>
          <select
            id="active-clip"
            value={activeJob.id}
            onChange={(e) => {
              setActiveJobId(e.target.value);
              setCurrentTime(0);
              setIsPlaying(false);
            }}
            className="min-w-0 max-w-[min(40vw,240px)] rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3 py-2 text-xs font-medium text-slate-100 focus:border-amber-500 focus:outline-none"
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
          <button
            type="button"
            onClick={() => setIsProjectsOpen(true)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
            title="Your saved clips"
          >
            <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
            <span className="hidden sm:inline">Projects</span>
          </button>
          <span
            role="status"
            aria-live="polite"
            className={`hidden md:inline-flex items-center gap-1.5 text-[11px] ${
              saveState === 'error' ? 'text-rose-300' : saveState === 'saving' ? 'text-slate-400' : 'text-emerald-300/80'
            }`}
            title={saveState === 'error' ? 'Your last change could not be saved. Your edits are kept here and the app keeps retrying.' : 'Changes are saved automatically.'}
          >
            {saveState === 'saving' && <><Loader2 className="h-3 w-3 animate-spin" /> Saving…</>}
            {saveState === 'saved' && <><CheckCircle2 className="h-3 w-3" /> Saved</>}
            {saveState === 'error' && <><AlertCircle className="h-3 w-3" /> Can’t save — retrying</>}
          </span>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0B0F17] px-1.5 py-1">
            <UndoRedo canUndo={canUndo} canRedo={canRedo} onUndo={handleUndo} onRedo={handleRedo} />
            <span className="mx-0.5 h-5 w-px bg-slate-800" />
            <SyncHelper onShift={handleShiftAll} resetKey={activeJob.id} />
          </div>
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0B0F17] p-1">
            <label className="sr-only" htmlFor="asr-engine">Transcription engine</label>
            <select
              id="asr-engine"
              value={asrProvider}
              onChange={(event) => {
                providerTouchedRef.current = true;
                setAsrProvider(event.target.value as AsrProviderId);
              }}
              className="rounded-md border border-slate-700/80 bg-[#111827] px-2 py-1.5 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
              title="Gemini writes the best Urdu and Punjabi. Offline Whisper needs no internet but is much weaker."
            >
              <option value="gemini-free">Gemini (best)</option>
              <option value="local-whisper">Offline Whisper</option>
            </select>
            {asrProvider === 'gemini-free' && geminiUsage.dailyLimitReached ? (
              <span
                role="status"
                className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-1.5 py-1 text-[10px] font-medium text-amber-200"
                title={`Gemini's free daily limit is used up (${geminiCallsToday} requests today). It starts again at ${formatResetTime(geminiUsage.resetsAt)}. Until then use Offline Whisper, or add a different API key in System Setup.`}
              >
                <AlertTriangle className="h-3 w-3 text-amber-400" />
                <span className="hidden sm:inline">Limit reached · back {formatResetTime(geminiUsage.resetsAt)}</span>
              </span>
            ) : asrProvider === 'gemini-free' && geminiCallsToday > 0 ? (
              <span
                className={`hidden xl:inline text-[10px] tabular-nums ${geminiUsage.limitedModels > 0 ? 'text-amber-300' : 'text-slate-500'}`}
                title={
                  geminiUsage.limitedModels > 0
                    ? `${geminiCallsToday} Gemini requests today. ${geminiUsage.limitedModels} of ${geminiUsage.totalModels} Gemini models have used up their free daily limit; the app is using the others. Everything starts again at ${formatResetTime(geminiUsage.resetsAt)}.`
                    : `Gemini requests this app made today. The free tier has a daily limit (it starts again at ${formatResetTime(geminiUsage.resetsAt)}); the app will tell you if it runs out.`
                }
              >
                {geminiCallsToday} today{geminiUsage.limitedModels > 0 ? ' · limit near' : ''}
              </span>
            ) : null}
            <label className="sr-only" htmlFor="asr-language">Spoken language and script</label>
            <select
              id="asr-language"
              value={transcriptionLanguage}
              onChange={(event) => setTranscriptionLanguage(event.target.value as typeof transcriptionLanguage)}
              className="rounded-md border border-slate-700/80 bg-[#111827] px-2 py-1.5 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
              title="Language and script the captions are written in"
            >
              <option value="ur">Urdu</option>
              <option value="pa-Arab">Punjabi (Shahmukhi)</option>
              <option value="pa-Guru">Punjabi (Gurmukhi)</option>
              <option value="hi">Hindi</option>
              <option value="auto">Auto detect</option>
            </select>
            <button
              type="button"
              disabled={isTranscribing || !jobsLoaded}
              onClick={() => {
                if (activeJob.project.captions.length > 0 && !window.confirm('Replace the current captions and edits?')) return;
                const provider = pickProviderForRun();
                if (provider) runTranscriptionForJob(activeJob.id, provider);
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-amber-500 px-2.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-60"
              title={activeJob.project.captions.length > 0 ? 'Listen again and write new captions (replaces the current ones)' : 'Listen to the video and write the captions'}
            >
              {isTranscribing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mic className="h-3.5 w-3.5" />}
              <span className="hidden lg:inline">{isTranscribing ? 'Writing…' : activeJob.project.captions.length > 0 ? 'Transcribe again' : 'Transcribe'}</span>
            </button>
          </div>
          <details className="group relative shrink-0">
            <summary className="list-none cursor-pointer select-none rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800">
              More
            </summary>
            <div className="absolute right-0 top-full z-40 mt-2 w-[min(88vw,320px)] rounded-xl border border-slate-700 bg-[#111827] p-3 shadow-2xl">
              <button
                type="button"
                onClick={() => setIsShortcutsOpen(true)}
                className="w-full rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-200 hover:bg-slate-800"
              >
                Keyboard shortcuts <kbd className="ml-1 rounded border border-slate-600 bg-slate-800 px-1 font-mono text-[10px]">?</kbd>
              </button>
              {!activeJob.sampleType && (
                <button type="button" onClick={handleDeleteActiveJob} className="mt-1 w-full rounded-lg px-2.5 py-2 text-left text-xs text-rose-300 hover:bg-rose-500/10">
                  Remove this video
                </button>
              )}
              <label className="mt-1 flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-slate-300 hover:bg-slate-800" title="The built-in example clips. Hiding them only takes them out of the clip menu; your own clips are not touched.">
                <input type="checkbox" checked={!hideSamples} onChange={(e) => changeHideSamples(!e.target.checked)} className="rounded border-slate-700 bg-slate-900 text-amber-500" />
                Show sample videos
              </label>
              <div className="mt-3 border-t border-slate-800 pt-3">
                <p className="mb-2 text-xs font-medium text-slate-300">Appearance</p>
                <label className="mt-3 flex items-center gap-2 text-xs text-slate-300">
                  <input type="checkbox" checked={activeJob.project.style.retro} onChange={(e) => handleUpdateProject({ ...activeJob.project, style: { ...activeJob.project.style, retro: e.target.checked } })} className="rounded border-slate-700 bg-slate-900 text-amber-500" />
                  VHS look
                </label>
                <label className="mt-2 flex items-center gap-2 text-xs text-slate-300">
                  <input type="checkbox" checked={activeJob.project.style.emojiBlink} onChange={(e) => handleUpdateProject({ ...activeJob.project, style: { ...activeJob.project.style, emojiBlink: e.target.checked } })} className="rounded border-slate-700 bg-slate-900 text-amber-500" />
                  Show emojis in silent pauses
                </label>
              </div>
            </div>
          </details>
        </div>
      </div>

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
        <main className="flex-1 min-h-0 flex items-center justify-center p-4 sm:p-8 overflow-auto">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragOver(false);
              processFiles(
                Array.from(e.dataTransfer.files).filter(
                  (f) => f.type.startsWith('video/') || f.type.startsWith('audio/')
                )
              );
            }}
            className={`w-full max-w-2xl text-center rounded-2xl border-2 border-dashed px-6 py-12 sm:py-16 transition-colors ${
              isDragOver
                ? 'border-amber-400 bg-amber-500/10'
                : 'border-slate-700 bg-[#111827]'
            }`}
          >
            <div className="mx-auto w-14 h-14 rounded-full bg-amber-500/15 flex items-center justify-center mb-5">
              <Upload className="w-7 h-7 text-amber-400" />
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-white font-display">
              Add Urdu captions to your video
            </h1>
            <p className="mt-2 text-sm text-slate-400">
              Drop a video here, or choose a file. We listen to it and write the Urdu / Punjabi
              captions for you.
            </p>

            <label className="mt-7 inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-slate-950 bg-amber-500 hover:bg-amber-400 rounded-xl cursor-pointer transition-colors">
              <Upload className="w-4 h-4" />
              Choose video
              <input
                type="file"
                accept="video/mp4,video/webm,video/quicktime,audio/*"
                multiple
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>

            <p className="mt-6 text-xs text-slate-500">MP4, MOV, WebM or audio · Up to 3 minutes</p>

            <button
              type="button"
              onClick={() => {
                if (!forceWelcome && hideSamples) changeHideSamples(false);
                setWelcomeDismissed(true);
                setWelcomePreview(false);
                setForceWelcome(false);
              }}
              className="mt-5 rounded-lg border border-slate-700 px-4 py-2 text-xs text-slate-300 hover:bg-slate-800"
            >
              {forceWelcome ? 'Back to my video' : 'Try a sample video'}
            </button>
          </div>
        </main>
      )}

      {/* Main 2-Column Workspace: Strictly viewport-bounded on desktop (min-h-0).
          On wide screens the video and the editor are split by a divider you can drag. */}
      <main
        ref={workspaceRef}
        hidden={showWelcome}
        style={{ ['--stage-pct' as string]: `${stagePct}%` } as React.CSSProperties}
        className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(0,var(--stage-pct))_auto_minmax(0,1fr)] gap-4 lg:gap-x-1 p-3 sm:p-4 max-w-[1600px] w-full mx-auto overflow-hidden"
      >
        {/* Left: Video Preview Stage */}
        <div className="h-[500px] sm:h-[560px] lg:h-full min-h-0 flex flex-col overflow-hidden">
          <VideoStageCompositor
            project={activeJob.project}
            currentTime={currentTime}
            isPlaying={isPlaying}
            onTimeUpdate={setCurrentTime}
            onTogglePlay={() => setIsPlaying((p) => !p)}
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
            sampleType={activeJob.sampleType}
            exportRequest={exportRequest}
            onExportStateChange={setExportState}
            onExportBrowserVideo={(_url, mode) =>
              showMessage(
                `Saved! ${mode === 'overlay' ? 'The captions-only file is' : 'Your video is'} in your Downloads folder.`
              )
            }
          />
        </div>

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
        <div className="h-[600px] lg:h-full min-h-0 flex flex-col bg-[#111827] border border-slate-800 rounded-xl overflow-hidden">
          {flowStage === 'edit' ? (
            <>
              {/* Two simple tabs: the words, and how they look */}
              <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-1.5 border-b border-slate-800 bg-[#0B0F17]/80">
                <div className="flex items-center gap-1.5 overflow-x-auto">
                  <button
                    type="button"
                    onClick={() => setActiveTab('captions')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                      activeTab === 'captions'
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Subtitles className="w-3.5 h-3.5" />
                    Captions ({activeJob.project.captions.length})
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('style-emojis')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                      activeTab === 'style-emojis'
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Style &amp; effects
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('media')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                      activeTab === 'media'
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                    title="Add your own footage, pictures, voice-over and music, or free stock footage from Pexels"
                  >
                    <Clapperboard className="w-3.5 h-3.5" />
                    Media
                  </button>
                </div>

                {activeTab === 'style-emojis' && (
                  <div className="flex items-center gap-1 bg-[#111827] p-0.5 rounded-lg border border-slate-800 shrink-0">
                    <button
                      type="button"
                      onClick={() => setStyleSubTab('style')}
                      className={`px-2.5 py-1 text-xs rounded-md whitespace-nowrap ${
                        styleSubTab === 'style'
                          ? 'bg-slate-800 text-white font-medium'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Text style
                    </button>
                    <button
                      type="button"
                      onClick={() => setStyleSubTab('emojis')}
                      className={`px-2.5 py-1 text-xs rounded-md whitespace-nowrap ${
                        styleSubTab === 'emojis'
                          ? 'bg-slate-800 text-white font-medium'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Emojis
                    </button>
                    <button
                      type="button"
                      onClick={() => setStyleSubTab('overlays')}
                      className={`px-2.5 py-1 text-xs rounded-md whitespace-nowrap ${
                        styleSubTab === 'overlays'
                          ? 'bg-slate-800 text-white font-medium'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Video effects
                    </button>
                  </div>
                )}
              </div>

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

              {/* Active Panel Body (min-h-0 ensures internal scrolling works without expanding parent) */}
              <div className="flex-1 min-h-0 overflow-hidden">
                {activeTab === 'captions' && (
                  <CaptionEditorPanel
                    captions={activeJob.project.captions}
                    words={activeJob.project.words}
                    videoDuration={activeJob.project.video.duration}
                    currentTime={currentTime}
                    onUpdateCaptions={(nextCaptions) =>
                      handleUpdateProject({
                        ...activeJob.project,
                        captions: nextCaptions,
                      })
                    }
                    onImportCaptions={(importedCaptions) => {
                      const detected = detectSilentGapsForEmojis(
                        importedCaptions,
                        activeJob.project.video.duration,
                        activeJob.project.style.emojis
                      );
                      const allWords = importedCaptions.flatMap((c) => c.words || []);
                      handleUpdateProject({
                        ...activeJob.project,
                        captions: importedCaptions,
                        emojiSegments: detected,
                        words: allWords.length > 0 ? allWords : activeJob.project.words,
                      });
                      showMessage(`Loaded ${importedCaptions.length} captions.`);
                    }}
                    onSeek={(t) => setCurrentTime(t)}
                  />
                )}

                {activeTab === 'media' && (
                  <MediaPanel
                    jobId={activeJob.id}
                    project={activeJob.project}
                    currentTime={currentTime}
                    pexelsKeyConfigured={pexelsKeyConfigured}
                    canStoreKey={canSecurelyStoreApiKey}
                    onPexelsKeyChange={setPexelsKeyConfigured}
                    onUpdateProject={(next) => handleUpdateProject(next)}
                    onSeek={(t) => setCurrentTime(t)}
                    onTranscribe={() => {
                      if (activeJob.project.captions.length > 0 && !window.confirm('Make new captions from the new sound? This replaces the current captions and edits.')) return;
                      const provider = pickProviderForRun();
                      if (provider) runTranscriptionForJob(activeJob.id, provider);
                    }}
                    isTranscribing={isTranscribing}
                    showMessage={showMessage}
                  />
                )}

                {activeTab === 'style-emojis' && styleSubTab === 'overlays' && (
                  <OverlayPanel
                    project={activeJob.project}
                    onUpdateProject={handleUpdateProject}
                    onSeek={(t) => setCurrentTime(t)}
                  />
                )}

                {activeTab === 'style-emojis' && styleSubTab !== 'overlays' && (
                  <StyleAndEmojiPanel
                    jobId={activeJob.id}
                    mode={styleSubTab}
                    project={activeJob.project}
                    onUpdateProject={handleUpdateProject}
                    onSeek={(t) => setCurrentTime(t)}
                    currentTime={currentTime}
                  />
                )}
              </div>

              {/* Big, obvious way forward */}
              <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-2 border-t border-slate-800 bg-[#0B0F17]/80">
                <p className="text-xs text-slate-400 hidden sm:block">
                  Play the video and check the captions. Happy with them?
                </p>
                <button
                  type="button"
                  disabled={!hasCaptions}
                  onClick={() => {
                    setIsPlaying(false);
                    setFlowStage('export');
                  }}
                  className="ml-auto px-4 py-1.5 text-xs font-semibold text-slate-950 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap"
                >
                  Next: Save video
                  <ChevronRight className="w-4 h-4" />
                </button>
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
              onSave={(mode, format) => {
                setExportState({ recording: false, converting: false });
                setExportRequest((r) => ({ nonce: r.nonce + 1, mode, format }));
              }}
              onBack={() => setFlowStage('edit')}
            />
          )}
        </div>
      </main>

      {/* Bottom Scrubber Timeline */}
      <div className="shrink-0 sticky bottom-0 z-30" hidden={showWelcome || flowStage === 'export'}>
        <TimelineScrubber
          jobId={activeJob.id}
          duration={activeJob.project.video.duration}
          currentTime={currentTime}
          isPlaying={isPlaying}
          captions={activeJob.project.captions}
          emojiSegments={activeJob.project.emojiSegments}
          layers={activeJob.project.layers}
          media={timelineMedia}
          videoClips={timelineVideoClips}
          audioClips={timelineAudioClips}
          onSeek={(t) => setCurrentTime(t)}
          onUpdateTimeline={(patch) => handleUpdateProject(withTimelineLength({ ...activeJob.project, ...patch }))}
        />
      </div>

      <ProgressOverlay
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
      />

      {isApiKeySettingsOpen && (
        <div
          className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !apiKeyBusy) setIsApiKeySettingsOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="gemini-key-title"
            className="w-full max-w-lg rounded-2xl border border-slate-700 bg-[#111827] p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="gemini-key-title" className="text-lg font-semibold text-white">Gemini API key</h2>
                <p className="mt-1 text-sm text-slate-400">
                  Add the key used to transcribe Urdu and Punjabi clips.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsApiKeySettingsOpen(false)}
                disabled={apiKeyBusy}
                className="rounded-lg px-2 py-1 text-slate-400 hover:text-white disabled:opacity-50"
                aria-label="Close API key settings"
              >
                ×
              </button>
            </div>

            <div className="mt-5 rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2.5 text-sm">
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
                  className="mt-2 w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2.5 text-sm text-white outline-none focus:border-amber-400"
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
                    className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                  >
                    {apiKeyBusy ? 'Saving…' : 'Save key'}
                  </button>
                </div>
              </>
            ) : (
              <p className="mt-5 rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-xs leading-relaxed text-amber-100/80">
                Encrypted storage is unavailable in this session. For the installed Windows app, add <code className="text-amber-200">GEMINI_API_KEY=…</code> to <code className="text-amber-200">%APPDATA%\Urdu Caption Studio\.env</code>, then restart the app.
              </p>
            )}

            {apiKeyMessage && (
              <p className="mt-4 text-xs text-slate-300" role="status">{apiKeyMessage}</p>
            )}
          </section>
        </div>
      )}

      {isShortcutsOpen && <ShortcutsModal onClose={() => setIsShortcutsOpen(false)} />}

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
          onClose={() => setIsProjectsOpen(false)}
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
        onImportProject={(importedProject, fileName) => {
          handleUpdateProject(importedProject);
          showMessage(`Loaded project "${fileName}" (${importedProject.captions.length} Urdu lines).`);
        }}
      />
    </div>
  );
}

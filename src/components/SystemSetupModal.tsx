import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  Film,
  Gauge,
  HardDrive,
  HardDriveDownload,
  KeyRound,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Settings2,
  Sparkles,
  Terminal,
  X,
  Zap,
} from 'lucide-react';

type ModelOption = {
  id: string;
  label: string;
  totalBytes: number;
  downloadedBytes: number;
  cached: boolean;
};

type SetupStatus = {
  geminiApiKeyConfigured: boolean;
  python: { installed: boolean; path?: string; version?: string };
  fasterWhisper: { installed: boolean; isolated: boolean };
  ffmpeg: { installed: boolean; version?: string };
  whisperModel: {
    name: string;
    model: string;
    options: ModelOption[];
    cached: boolean;
    downloadedBytes: number;
    totalBytes: number;
    estimated: boolean;
  };
  freeDiskBytes?: number;
  install: {
    active: boolean;
    stage: string;
    message: string;
    downloadedBytes: number;
    totalBytes: number;
    model?: string;
    error?: string;
  };
  aligner?: {
    ready: boolean;
    title: string;
    totalBytes: number;
    downloadedBytes: number;
    install: {
      active: boolean;
      stage: string;
      message: string;
      downloadedBytes: number;
      totalBytes: number;
      error?: string;
    };
  };
};

const MODEL_META: Record<string, { name: string; tagline: string; Icon: typeof Zap }> = {
  tiny: { name: 'Tiny', tagline: 'Fastest — best for quick drafts', Icon: Zap },
  small: { name: 'Small', tagline: 'Faster, lower accuracy', Icon: Gauge },
  medium: { name: 'Medium', tagline: 'Good accuracy — slow on CPU', Icon: Sparkles },
  'large-v3-turbo': { name: 'Large v3 Turbo', tagline: 'Best offline accuracy for Urdu & Punjabi', Icon: Sparkles },
};

function modelInfo(id: string | undefined) {
  if (id && MODEL_META[id]) return MODEL_META[id];
  const fallback = id ? id.charAt(0).toUpperCase() + id.slice(1) : 'Whisper';
  return { name: fallback, tagline: 'Speech recognition model', Icon: Gauge };
}

const formatBytes = (bytes: number) => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb.toFixed(1)} MB`;
};

const StatusPill: React.FC<{ ready: boolean; optional?: boolean }> = ({ ready, optional }) => (
  <span
    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
      ready
        ? 'bg-emerald-400/10 text-emerald-300'
        : optional
        ? 'bg-slate-700/70 text-slate-300'
        : 'bg-amber-400/10 text-amber-300'
    }`}
  >
    {ready ? 'Ready' : optional ? 'Optional' : 'Needs attention'}
  </span>
);

const RequirementRow: React.FC<{
  icon: typeof Zap;
  title: string;
  detail: string;
  ready: boolean;
  optional?: boolean;
  meta?: string;
  action?: React.ReactNode;
}> = ({ icon: Icon, title, detail, ready, optional, meta, action }) => (
  <div className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-[#0B0F17] p-4 sm:flex-row sm:items-center">
    <div
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
        ready ? 'bg-emerald-400/10 text-emerald-300' : optional ? 'bg-slate-800 text-slate-300' : 'bg-amber-400/10 text-amber-300'
      }`}
    >
      <Icon className="h-4 w-4" />
    </div>
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-medium text-white">{title}</h3>
        <StatusPill ready={ready} optional={optional} />
      </div>
      <p className="mt-1 break-words text-xs leading-relaxed text-slate-400">{detail}</p>
      {meta && <p className="mt-1 truncate font-mono text-[10px] text-slate-500" title={meta}>{meta}</p>}
    </div>
    {action}
  </div>
);

const EngineChip: React.FC<{
  icon: typeof Zap;
  label: string;
  ready: boolean;
  detail: string;
  action?: React.ReactNode;
}> = ({ icon: Icon, label, ready, detail, action }) => (
  <div
    className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 ${
      ready ? 'border-slate-800 bg-[#0B0F17]' : 'border-amber-400/20 bg-amber-400/5'
    }`}
  >
    <Icon className={`h-4 w-4 shrink-0 ${ready ? 'text-emerald-300' : 'text-amber-300'}`} />
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-1.5">
        <span className="text-[11px] font-medium text-slate-200">{label}</span>
        {ready ? (
          <CheckCircle2 className="h-3 w-3 text-emerald-300" />
        ) : (
          <AlertCircle className="h-3 w-3 text-amber-300" />
        )}
      </div>
      <p className="truncate text-[10px] text-slate-500" title={detail}>{detail}</p>
    </div>
    {action}
  </div>
);

export const SystemSetupModal: React.FC<{
  onClose: () => void;
  onOpenApiSettings: () => void;
}> = ({ onClose, onOpenApiSettings }) => {
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [selectedModel, setSelectedModel] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);
  const [statusError, setStatusError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [copied, setCopied] = useState(false);
  const wasInstallingRef = useRef(false);

  const refresh = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const response = await fetch('/api/system/setup');
      const data = (await response.json()) as SetupStatus & { error?: string };
      if (!response.ok) throw new Error(data.error || 'Could not check system setup.');
      setStatus(data);
      setStatusError('');
      // Keep the user's choice. Only adopt the active model before they have picked one.
      setSelectedModel((current) => current ?? data.whisperModel?.model ?? 'small');
    } catch (err: any) {
      setStatusError(err?.message || 'Could not check system setup.');
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const alignerInstallActive = Boolean(status?.aligner?.install.active);
  useEffect(() => {
    const whisperPolling = status?.install.active && status.install.stage !== 'paused';
    if (!whisperPolling && !alignerInstallActive) return;
    const timer = window.setInterval(() => void refresh(true), 1200);
    return () => window.clearInterval(timer);
  }, [status?.install.active, status?.install.stage, alignerInstallActive, refresh]);

  const wasAlignerInstallingRef = useRef(false);
  useEffect(() => {
    const alignerInstall = status?.aligner?.install;
    if (!alignerInstall) return;
    if (alignerInstall.active) {
      wasAlignerInstallingRef.current = true;
      return;
    }
    if (!wasAlignerInstallingRef.current) return;
    wasAlignerInstallingRef.current = false;
    if (alignerInstall.stage === 'complete') {
      setActionError('');
      setNotice(alignerInstall.message || 'Exact word timing is ready.');
    } else if (alignerInstall.stage === 'error') {
      setActionError(alignerInstall.error || alignerInstall.message || 'Exact word timing did not finish installing.');
    }
  }, [status?.aligner?.install.active, status?.aligner?.install.stage, status?.aligner?.install.error, status?.aligner?.install.message]);

  useEffect(() => {
    if (!status) return;
    if (status.install.active) {
      wasInstallingRef.current = true;
      return;
    }
    if (!wasInstallingRef.current) return;
    wasInstallingRef.current = false;
    if (status.install.stage === 'complete') {
      setActionError('');
      setNotice(status.install.message || 'Setup finished.');
    } else if (status.install.stage === 'error') {
      setActionError(status.install.error || status.install.message || 'Setup did not finish.');
    }
  }, [status?.install.active, status?.install.stage, status?.install.error, status?.install.message]);

  const install = status?.install;
  const aligner = status?.aligner;
  const alignerBusy = Boolean(aligner?.install.active);
  const alignerPercent =
    aligner && aligner.install.totalBytes > 0
      ? Math.min(99, Math.round((aligner.install.downloadedBytes / aligner.install.totalBytes) * 100))
      : 0;
  const setupBusy = Boolean(install?.active) || alignerBusy;
  const busy = setupBusy || actionBusy;

  const activeModel = status?.whisperModel.model ?? 'small';
  const activeMeta = modelInfo(activeModel);
  const options = status?.whisperModel.options ?? [];
  const selected = selectedModel ?? activeModel;
  const selectedMeta = modelInfo(selected);
  const selectedOption = options.find((option) => option.id === selected);
  const selectedCached = Boolean(selectedOption?.cached);
  const activeOption = options.find((option) => option.id === activeModel);
  const activeModelCached = Boolean(activeOption?.cached ?? status?.whisperModel.cached);
  const selectedIsActive = selected === activeModel;

  const pythonReady = Boolean(status?.python.installed);
  const engineReady = Boolean(status?.fasterWhisper.installed);
  const offlineReady = pythonReady && engineReady;

  const selectedTotal = selectedOption?.totalBytes ?? 0;
  const selectedDownloaded = Math.min(selectedOption?.downloadedBytes ?? 0, selectedTotal);
  const selectedRemaining = Math.max(0, selectedTotal - selectedDownloaded);
  const canResumePartial = !selectedCached && selectedDownloaded > 0;

  const requirements = status
    ? [Boolean(status.ffmpeg.installed), pythonReady, engineReady, activeModelCached]
    : [];
  const readyCount = requirements.filter(Boolean).length;
  const readyPercent = requirements.length ? Math.round((readyCount / requirements.length) * 100) : 0;
  const missing = status
    ? ([
        !status.ffmpeg.installed ? 'FFmpeg' : null,
        !pythonReady ? 'Python 3' : null,
        !engineReady ? 'faster-whisper' : null,
        !activeModelCached ? `the ${activeMeta.name} model` : null,
      ].filter(Boolean) as string[])
    : [];
  const allReady = Boolean(status) && missing.length === 0;
  const needsPythonForAction = !pythonReady;

  const installModel = modelInfo(install?.model ?? selected);
  const installPercent =
    (install?.stage === 'model' || install?.stage === 'paused') && install.totalBytes > 0
      ? Math.min(100, Math.round((install.downloadedBytes / install.totalBytes) * 100))
      : null;
  const installStageLabel =
    install?.stage === 'preparing'
      ? 'Preparing the offline speech engine'
      : install?.stage === 'installing'
      ? 'Installing faster-whisper'
      : install?.stage === 'model'
      ? `Downloading the ${installModel.name} model`
      : install?.stage === 'paused'
      ? `${installModel.name} download paused`
      : 'Setting up offline captions';

  const actionTitle = selectedIsActive && selectedCached && offlineReady
    ? `${selectedMeta.name} is active`
    : selectedIsActive && !selectedCached
    ? `${selectedMeta.name} is active but not downloaded`
    : selectedCached
    ? `${selectedMeta.name} is already downloaded`
    : `${selectedMeta.name} needs a one-time download`;
  const actionHint = selectedIsActive && selectedCached && offlineReady
    ? 'This model is ready for offline captions.'
    : selectedCached && offlineReady
    ? 'Already downloaded. Switching models is instant.'
    : selectedCached
    ? 'The model is downloaded; the offline speech engine will be installed.'
    : canResumePartial
    ? `${formatBytes(selectedRemaining)} left. Your previous progress will be reused.`
    : selectedRemaining > 0
    ? `${formatBytes(selectedRemaining)} left to download. Captions run offline afterwards.`
    : 'Downloads once, then captions run offline.';
  const actionLabel = needsPythonForAction
    ? 'Python 3 required'
    : selectedIsActive && selectedCached && offlineReady
    ? 'Active model'
    : selectedCached && offlineReady
    ? `Use ${selectedMeta.name}`
    : selectedCached
    ? 'Install offline captions'
    : canResumePartial
    ? `Resume ${selectedMeta.name} download`
    : offlineReady
    ? `Download ${selectedMeta.name}`
    : `Download ${selectedMeta.name} & install`;
  const actionDisabled = busy || needsPythonForAction || (selectedIsActive && selectedCached && offlineReady);

  const handleModelAction = async () => {
    if (!status || busy || actionDisabled) return;
    setActionError('');
    setNotice('');
    setActionBusy(true);
    const useExisting = selectedCached && offlineReady && !selectedIsActive;
    try {
      const response = await fetch(
        useExisting ? '/api/system/setup/use-model' : '/api/system/setup/install-whisper',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: selected }),
        }
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not update the speech model.');
      if (data.status) setStatus(data.status as SetupStatus);
      if (data.selected) {
        setSelectedModel(selected);
        setNotice(`${selectedMeta.name} is now the active model.`);
      } else {
        await refresh(true);
      }
    } catch (err: any) {
      setActionError(err?.message || 'Could not update the speech model.');
      await refresh(true);
    } finally {
      setActionBusy(false);
    }
  };

  const handlePause = async () => {
    if (!status || actionBusy || status.install.stage !== 'model') return;
    setActionError('');
    setNotice('');
    setActionBusy(true);
    try {
      const response = await fetch('/api/system/setup/pause', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not pause the download.');
      if (data.status) setStatus(data.status as SetupStatus);
      setNotice('Download paused. Files already downloaded are kept.');
    } catch (err: any) {
      setActionError(err?.message || 'Could not pause the download.');
      await refresh(true);
    } finally {
      setActionBusy(false);
    }
  };

  const handleResume = async () => {
    if (!status || actionBusy || status.install.stage !== 'paused') return;
    setActionError('');
    setNotice('');
    setActionBusy(true);
    try {
      const response = await fetch('/api/system/setup/resume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not resume the download.');
      if (data.status) setStatus(data.status as SetupStatus);
      setNotice('Download resumed from where it stopped.');
    } catch (err: any) {
      setActionError(err?.message || 'Could not resume the download.');
      await refresh(true);
    } finally {
      setActionBusy(false);
    }
  };

  const handleInstallAligner = async () => {
    if (!status || busy) return;
    setActionError('');
    setNotice('');
    setActionBusy(true);
    try {
      const response = await fetch('/api/system/setup/install-aligner', { method: 'POST' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not start the install.');
      if (data.status) setStatus(data.status as SetupStatus);
      await refresh(true);
    } catch (err: any) {
      setActionError(err?.message || 'Could not start the install.');
      await refresh(true);
    } finally {
      setActionBusy(false);
    }
  };

  const handleCancelAligner = async () => {
    try {
      await fetch('/api/system/setup/cancel-aligner', { method: 'POST' });
    } catch {}
    await refresh(true);
  };

  const copyFfmpegCommand = async () => {
    await navigator.clipboard.writeText('winget install --id Gyan.FFmpeg.Shared --exact');
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onMouseDown={(event) => event.target === event.currentTarget && !busy && onClose()}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="system-setup-title"
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-[#111827] shadow-2xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-800 px-5 py-4 sm:px-6 sm:py-5">
          <div>
            <div className="flex items-center gap-2 text-amber-400">
              <Settings2 className="h-4 w-4" />
              <span className="text-[10px] font-semibold uppercase tracking-[0.16em]">System setup</span>
            </div>
            <h2 id="system-setup-title" className="mt-1 text-xl font-semibold text-white">Get your studio ready</h2>
            <p className="mt-1 text-xs text-slate-400">Check what is installed and fix anything missing in one place.</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void refresh()}
              disabled={loading || busy}
              className="rounded-lg border border-slate-700 p-2 text-slate-300 hover:bg-slate-800 disabled:opacity-50"
              title="Refresh status"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 p-2 text-slate-300 hover:bg-slate-800"
              aria-label="Close system setup"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
          {loading && !status && (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin" /> Checking this computer…
            </div>
          )}

          {!loading && !status && (
            <div className="rounded-xl border border-rose-400/20 bg-rose-400/5 p-4 text-xs text-rose-200">
              <p>{statusError || 'Could not read the setup status.'}</p>
              <button
                type="button"
                onClick={() => void refresh()}
                className="mt-3 rounded-lg border border-slate-700 px-3 py-2 text-[11px] text-slate-200 hover:bg-slate-800"
              >
                Try again
              </button>
            </div>
          )}

          {status && (
            <>
              <div
                className={`rounded-xl border p-4 ${
                  allReady ? 'border-emerald-400/20 bg-emerald-400/5' : 'border-amber-400/20 bg-amber-400/5'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                      allReady ? 'bg-emerald-400/10 text-emerald-300' : 'bg-amber-400/10 text-amber-300'
                    }`}
                  >
                    {allReady ? <CheckCircle2 className="h-5 w-5" /> : <AlertCircle className="h-5 w-5" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <p className="text-sm font-medium text-white">
                        {allReady ? 'Ready for offline captions' : `${missing.length} item${missing.length === 1 ? '' : 's'} need attention`}
                      </p>
                      <span className="font-mono text-[10px] text-slate-400">{readyCount} of {requirements.length} ready</span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                      {allReady
                        ? 'Whisper, FFmpeg, and the selected model are installed. You can close this window.'
                        : `Missing: ${missing.join(', ')}. Use the actions below to fix each item.`}
                    </p>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full transition-all ${allReady ? 'bg-emerald-400' : 'bg-amber-400'}`}
                        style={{ width: `${readyPercent}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {notice && (
                <div className="rounded-lg border border-emerald-400/20 bg-emerald-400/5 p-3 text-xs text-emerald-200" role="status">
                  {notice}
                </div>
              )}
              {(actionError || statusError || install?.error) && (
                <div className="rounded-lg border border-rose-400/20 bg-rose-400/5 p-3 text-xs leading-relaxed text-rose-200" role="alert">
                  {actionError || statusError || install?.error}
                </div>
              )}

              {aligner && (
                <section className="overflow-hidden rounded-xl border border-slate-800">
                  <div className="flex items-start gap-3 bg-[#0B0F17] p-4">
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                        aligner.ready ? 'bg-emerald-400/10 text-emerald-300' : 'bg-amber-400/10 text-amber-300'
                      }`}
                    >
                      <Sparkles className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-white">Exact word timing</h3>
                        <StatusPill ready={aligner.ready} optional />
                        <span className="rounded bg-amber-400/10 px-1.5 py-0.5 text-[9px] font-semibold text-amber-300">
                          Recommended
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                        Gemini writes the Urdu / Punjabi text; this free on-device model (MMS aligner) then places every
                        word at the moment it is spoken. It replaces Whisper for timing, so captions and word highlights
                        land exactly on the voice. One-time download of about {formatBytes(aligner.totalBytes)}.
                      </p>

                      {alignerBusy && (
                        <div className="mt-3" role="status">
                          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-300">
                            <span className="flex min-w-0 items-center gap-1.5">
                              <Loader2 className="h-3 w-3 shrink-0 animate-spin text-amber-300" />
                              <span className="truncate" title={aligner.install.message}>{aligner.install.message}</span>
                            </span>
                            <span className="font-mono text-slate-400">{alignerPercent}%</span>
                          </div>
                          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-800">
                            <div className="h-full rounded-full bg-amber-400 transition-all" style={{ width: `${alignerPercent}%` }} />
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleCancelAligner()}
                            className="mt-2 rounded-lg border border-slate-700 px-3 py-1.5 text-[11px] text-slate-300 hover:bg-slate-800"
                          >
                            Cancel
                          </button>
                        </div>
                      )}

                      {!aligner.ready && !alignerBusy && (
                        <div className="mt-3 flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            onClick={() => void handleInstallAligner()}
                            disabled={busy || !pythonReady}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Download className="h-3.5 w-3.5" />
                            {pythonReady ? `Install exact word timing (${formatBytes(aligner.totalBytes)})` : 'Python 3 required'}
                          </button>
                          <span className="text-[10px] text-slate-500">Works offline afterwards. Needs the Gemini key for the text.</span>
                        </div>
                      )}
                      {aligner.ready && (
                        <p className="mt-2 flex items-center gap-1.5 text-[11px] text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Active — used automatically with Gemini captions.
                        </p>
                      )}
                    </div>
                  </div>
                </section>
              )}

              <section className="overflow-hidden rounded-xl border border-slate-800">
                <div className="flex items-start gap-3 border-b border-slate-800 bg-[#0B0F17] p-4">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-400/10 text-amber-300">
                    <Cpu className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-white">Offline captions</h3>
                      <StatusPill ready={offlineReady && activeModelCached} />
                      {typeof status.freeDiskBytes === 'number' && (
                        <span className="ml-auto flex items-center gap-1 text-[10px] text-slate-500">
                          <HardDrive className="h-3 w-3" /> {formatBytes(status.freeDiskBytes)} free
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                      Whisper runs on this computer. Pick a model, download it once, and transcription works without internet.
                    </p>
                  </div>
                </div>

                <div className="p-4">
                  <div role="radiogroup" aria-label="Whisper model" className="grid gap-2 sm:grid-cols-2">
                    {options.map((option) => {
                      const meta = modelInfo(option.id);
                      const Icon = meta.Icon;
                      const isActive = option.id === activeModel;
                      const isSelected = option.id === selected;
                      const isPaused = install?.stage === 'paused' && install.model === option.id && !option.cached;
                      const downloaded = Math.min(option.downloadedBytes || 0, option.totalBytes);
                      const partialPercent = option.totalBytes > 0 ? Math.min(100, Math.round((downloaded / option.totalBytes) * 100)) : 0;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          disabled={busy}
                          onClick={() => {
                            setSelectedModel(option.id);
                            setNotice('');
                            setActionError('');
                          }}
                          className={`flex flex-col rounded-xl border p-3 text-left transition-colors ${
                            isSelected
                              ? 'border-amber-400 bg-amber-400/10'
                              : 'border-slate-800 bg-[#0B0F17] hover:border-slate-600'
                          } ${busy ? 'cursor-not-allowed opacity-60' : ''}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span
                              className={`flex h-8 w-8 items-center justify-center rounded-lg ${
                                isSelected ? 'bg-amber-400/15 text-amber-300' : 'bg-slate-800 text-slate-300'
                              }`}
                            >
                              <Icon className="h-4 w-4" />
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[9px] font-semibold ${
                                isPaused
                                  ? 'bg-amber-400/10 text-amber-300'
                                  : isActive
                                  ? 'bg-emerald-400/10 text-emerald-300'
                                  : option.cached
                                  ? 'bg-sky-400/10 text-sky-300'
                                  : 'bg-slate-800 text-slate-400'
                              }`}
                            >
                              {isPaused ? 'Paused' : isActive ? 'Active' : option.cached ? 'Downloaded' : 'Download'}
                            </span>
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-semibold text-white">{meta.name}</span>
                            {option.id === 'large-v3-turbo' && (
                              <span className="rounded bg-amber-400/10 px-1.5 py-0.5 text-[9px] font-semibold text-amber-300">
                                Recommended
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-[10px] leading-snug text-slate-400">{meta.tagline}</p>
                          <div className="mt-auto pt-2">
                            <div className="flex items-center gap-1 text-[10px] text-slate-500">
                              <HardDrive className="h-3 w-3" />
                              {option.cached
                                ? `${formatBytes(option.totalBytes)} installed`
                                : downloaded > 0
                                ? `${formatBytes(downloaded)} of ${formatBytes(option.totalBytes)}`
                                : formatBytes(option.totalBytes)}
                            </div>
                            {!option.cached && downloaded > 0 && (
                              <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-slate-800">
                                <div className="h-full rounded-full bg-amber-400/70" style={{ width: `${partialPercent}%` }} />
                              </div>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {!activeModelCached && !setupBusy && (
                    <p className="mt-3 rounded-lg border border-amber-400/20 bg-amber-400/5 px-3 py-2 text-[11px] leading-relaxed text-amber-100/90">
                      <strong>{activeMeta.name}</strong> is the active model but is not fully downloaded. Offline captions will
                      not run until it finishes or you switch to a downloaded model.
                    </p>
                  )}

                  {setupBusy && install ? (
                    <div className="mt-3 rounded-lg border border-amber-400/20 bg-amber-400/5 p-3" role="status" aria-live="polite">
                      <div className="flex items-start gap-2.5">
                        {install.stage === 'paused' ? (
                          <Pause className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                        ) : (
                          <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-amber-300" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-medium text-amber-100">{installStageLabel}</p>
                            <div className="flex items-center gap-2">
                              {installPercent !== null && (
                                <span className="font-mono text-[10px] text-amber-200">{installPercent}%</span>
                              )}
                              {install.stage === 'model' ? (
                                <button
                                  type="button"
                                  onClick={() => void handlePause()}
                                  disabled={actionBusy}
                                  className="inline-flex items-center gap-1 rounded-md border border-amber-400/30 bg-amber-400/10 px-2 py-1 text-[10px] font-medium text-amber-100 transition-colors hover:bg-amber-400/20 disabled:opacity-50"
                                  title="Pause the model download"
                                >
                                  <Pause className="h-3 w-3" /> Pause
                                </button>
                              ) : install.stage === 'paused' ? (
                                <button
                                  type="button"
                                  onClick={() => void handleResume()}
                                  disabled={actionBusy}
                                  className="inline-flex items-center gap-1 rounded-md border border-emerald-400/30 bg-emerald-400/10 px-2 py-1 text-[10px] font-medium text-emerald-100 transition-colors hover:bg-emerald-400/20 disabled:opacity-50"
                                  title="Resume the model download"
                                >
                                  <Play className="h-3 w-3" /> Resume
                                </button>
                              ) : null}
                            </div>
                          </div>
                          <p className="mt-0.5 break-all text-[10px] text-slate-400">{install.message}</p>
                          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-800">
                            {installPercent !== null ? (
                              <div
                                className="h-full rounded-full bg-amber-400 transition-[width] duration-500"
                                style={{ width: `${installPercent}%` }}
                              />
                            ) : (
                              <div className="h-full w-1/3 rounded-full bg-amber-400 animate-[progress-slide_1.6s_ease-in-out_infinite]" />
                            )}
                          </div>
                          {install.stage === 'model' || install.stage === 'paused' ? (
                            install.totalBytes > 0 && (
                              <div className="mt-1.5 flex justify-between gap-3 text-[10px] text-slate-500">
                                <span>{formatBytes(install.downloadedBytes)} downloaded</span>
                                <span>{formatBytes(Math.max(0, install.totalBytes - install.downloadedBytes))} left</span>
                              </div>
                            )
                          ) : null}
                          <p className="mt-1.5 text-[10px] text-slate-500">
                            {install.stage === 'paused'
                              ? 'Your progress is saved. Resume whenever you are ready.'
                              : install.stage === 'model'
                              ? 'You can close this window. Pausing keeps the files already downloaded.'
                              : 'You can close this window. Setup continues in the background.'}
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-3 flex flex-col gap-2.5 rounded-lg border border-slate-800 bg-[#0B0F17] p-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-100">{actionTitle}</p>
                        <p className="mt-0.5 text-[10px] leading-relaxed text-slate-500">{actionHint}</p>
                      </div>
                      {selectedIsActive && selectedCached && offlineReady ? (
                        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-emerald-400/20 bg-emerald-400/5 px-3 py-2 text-[11px] font-medium text-emerald-200">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Active
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={handleModelAction}
                          disabled={actionDisabled}
                          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-3 py-2 text-[11px] font-semibold text-slate-950 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {canResumePartial ? <Play className="h-3.5 w-3.5" /> : selectedCached ? <ArrowRight className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
                          {actionLabel}
                        </button>
                      )}
                    </div>
                  )}

                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    <EngineChip
                      icon={Terminal}
                      label="Python 3"
                      ready={pythonReady}
                      detail={pythonReady ? status.python.version || 'Installed' : 'Required to run the speech engine'}
                      action={
                        !pythonReady ? (
                          <a
                            href="https://www.python.org/downloads/windows/"
                            target="_blank"
                            rel="noreferrer"
                            className="shrink-0 rounded border border-slate-700 px-2 py-1 text-[10px] text-slate-200 hover:bg-slate-800"
                          >
                            Get Python <ExternalLink className="ml-0.5 inline h-2.5 w-2.5" />
                          </a>
                        ) : undefined
                      }
                    />
                    <EngineChip
                      icon={Cpu}
                      label="faster-whisper"
                      ready={engineReady}
                      detail={
                        engineReady
                          ? status.fasterWhisper.isolated
                            ? 'Installed in the app runtime'
                            : 'Detected in system Python'
                          : pythonReady
                          ? 'Installed by the action above'
                          : 'Needs Python 3 first'
                      }
                    />
                  </div>
                </div>
              </section>

              <section>
                <div className="mb-2 flex items-center gap-2 px-1">
                  <Film className="h-4 w-4 text-slate-400" />
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Video &amp; export</h3>
                </div>
                <RequirementRow
                  icon={Film}
                  title="FFmpeg"
                  ready={Boolean(status.ffmpeg.installed)}
                  detail={
                    status.ffmpeg.installed
                      ? 'Available for extracting audio, converting video, and exporting captions.'
                      : 'Required for audio extraction and MP4 export. Copy the command, run it in PowerShell, then restart and refresh.'
                  }
                  meta={status.ffmpeg.version}
                  action={
                    !status.ffmpeg.installed ? (
                      <div className="flex shrink-0 flex-col items-stretch gap-1.5 sm:items-end">
                        <button
                          type="button"
                          onClick={copyFfmpegCommand}
                          className="rounded-lg bg-amber-500 px-3 py-2 text-[11px] font-semibold text-slate-950 hover:bg-amber-400"
                        >
                          {copied ? (
                            <span className="inline-flex items-center gap-1.5">
                              <Check className="h-3.5 w-3.5" /> Command copied
                            </span>
                          ) : (
                            'Copy install command'
                          )}
                        </button>
                        <a
                          href="https://ffmpeg.org/download.html"
                          target="_blank"
                          rel="noreferrer"
                          className="text-center text-[10px] text-slate-500 hover:text-slate-300"
                        >
                          Download manually <ExternalLink className="ml-0.5 inline h-2.5 w-2.5" />
                        </a>
                      </div>
                    ) : undefined
                  }
                />
              </section>

              <section>
                <div className="mb-2 flex items-center gap-2 px-1">
                  <KeyRound className="h-4 w-4 text-slate-400" />
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Optional online captions</h3>
                </div>
                <RequirementRow
                  icon={KeyRound}
                  title="Gemini API key"
                  ready={Boolean(status.geminiApiKeyConfigured)}
                  optional
                  detail={
                    status.geminiApiKeyConfigured
                      ? 'Saved and available if you choose Gemini instead of offline Whisper.'
                      : 'Not needed for offline captions. Add a key only if you want Gemini transcription.'
                  }
                  action={
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenApiSettings();
                      }}
                      className="shrink-0 rounded-lg border border-slate-700 px-3 py-2 text-[11px] text-slate-200 hover:bg-slate-800"
                    >
                      <KeyRound className="mr-1.5 inline h-3.5 w-3.5" />
                      {status.geminiApiKeyConfigured ? 'Manage key' : 'Add key'}
                    </button>
                  }
                />
              </section>
            </>
          )}
        </div>

        <footer className="flex items-center justify-between gap-4 border-t border-slate-800 px-5 py-3 sm:px-6">
          <p className="flex items-center gap-1.5 text-[10px] text-slate-500">
            <HardDriveDownload className="h-3.5 w-3.5" />
            Models are stored once under this Windows account.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-800 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            Done
          </button>
        </footer>
      </section>
    </div>
  );
};

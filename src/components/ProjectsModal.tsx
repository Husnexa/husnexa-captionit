import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, FolderOpen, HardDrive, Loader2, Trash2, X } from 'lucide-react';
import { JobRecord } from '../types/studio';

type StorageInfo = { projectCount: number; projectBytes: number; missingMedia: string[] };

const formatBytes = (bytes: number) => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb.toFixed(1)} MB`;
};

const formatDuration = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.round(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

function timeAgo(iso: string): string {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return '';
  const seconds = Math.max(0, Math.round((Date.now() - then) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
  return new Date(then).toLocaleDateString();
}

export const ProjectsModal: React.FC<{
  jobs: JobRecord[];
  activeJobId: string;
  onOpen: (jobId: string) => void;
  onDelete: (job: JobRecord) => Promise<void>;
  onClose: () => void;
  /** True while the built-in sample videos are listed in the clip menu. */
  samplesShown?: boolean;
  onHideSamples?: () => void;
}> = ({ jobs, activeJobId, onOpen, onDelete, onClose, samplesShown, onHideSamples }) => {
  const [storage, setStorage] = useState<StorageInfo | null>(null);
  const [clearOnExit, setClearOnExit] = useState<boolean | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const myProjects = jobs
    .filter((job) => !job.sampleType)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));

  const refreshStorage = useCallback(async () => {
    try {
      const response = await fetch('/api/storage');
      if (response.ok) setStorage((await response.json()) as StorageInfo);
    } catch {}
  }, []);

  useEffect(() => {
    void refreshStorage();
    fetch('/api/app-settings')
      .then((response) => (response.ok ? response.json() : null))
      .then((settings) => setClearOnExit(Boolean(settings?.clearOnExit)))
      .catch(() => setClearOnExit(false));
  }, [refreshStorage]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const toggleClearOnExit = async (next: boolean) => {
    setError('');
    setClearOnExit(next);
    try {
      const response = await fetch('/api/app-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clearOnExit: next }),
      });
      if (!response.ok) throw new Error('Could not save this setting.');
    } catch (err: any) {
      setClearOnExit(!next);
      setError(err?.message || 'Could not save this setting.');
    }
  };

  const handleDelete = async (job: JobRecord) => {
    setBusyId(job.id);
    setError('');
    try {
      await onDelete(job);
      await refreshStorage();
    } catch {
      setError('Could not remove that project. Try again.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-[#0f172a]/40 p-4 backdrop-blur-sm"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="projects-title"
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-panel shadow-2xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-800 px-5 py-4 sm:px-6">
          <div>
            <div className="flex items-center gap-2 text-amber-400">
              <FolderOpen className="h-4 w-4" />
              <span className="text-[10px] font-semibold uppercase tracking-[0.16em]">Projects</span>
            </div>
            <h2 id="projects-title" className="mt-1 text-xl font-semibold text-ink">Your saved clips</h2>
            <p className="mt-1 text-xs text-slate-400">Clips and caption edits are saved automatically and are here next time you open the app.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 p-2 text-slate-300 hover:bg-slate-800"
            aria-label="Close projects"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-400/20 bg-rose-400/5 p-3 text-xs text-rose-200" role="alert">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {error}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-app px-4 py-3 text-xs text-slate-300">
            <span className="flex items-center gap-1.5">
              <HardDrive className="h-3.5 w-3.5 text-slate-500" />
              {storage
                ? `${storage.projectCount} saved clip${storage.projectCount === 1 ? '' : 's'} · ${formatBytes(storage.projectBytes)} on this computer`
                : 'Checking storage…'}
            </span>
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-800 bg-app p-4">
            <input
              type="checkbox"
              checked={clearOnExit === true}
              disabled={clearOnExit === null}
              onChange={(event) => void toggleClearOnExit(event.target.checked)}
              className="mt-0.5 rounded border-slate-700 bg-slate-900 text-amber-500"
            />
            <span>
              <span className="block text-sm font-medium text-ink">Delete my clips when the app closes</span>
              <span className="mt-0.5 block text-[11px] leading-relaxed text-slate-400">
                Off by default. Turn it on for a shared computer: every uploaded video and its captions are erased each time you quit.
              </span>
            </span>
          </label>

          {samplesShown && onHideSamples && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-app px-4 py-3 text-xs text-slate-300">
              <span>The sample videos are shown in the clip menu.</span>
              <button
                type="button"
                onClick={onHideSamples}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
              >
                Hide them
              </button>
            </div>
          )}

          {myProjects.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-700 p-8 text-center text-xs text-slate-400">
              No saved clips yet. Upload a video and it will appear here.
            </div>
          ) : (
            <ul className="space-y-2">
              {myProjects.map((job) => {
                const isActive = job.id === activeJobId;
                const missing = storage?.missingMedia.includes(job.id);
                const captionCount = job.project.captions.length;
                return (
                  <li
                    key={job.id}
                    className={`flex flex-col gap-3 rounded-xl border p-3.5 sm:flex-row sm:items-center ${
                      isActive ? 'border-amber-400/50 bg-amber-400/5' : 'border-slate-800 bg-app'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="truncate text-sm font-medium text-ink" title={job.title}>{job.title}</h3>
                        {isActive && <span className="rounded-full bg-amber-400/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">Open now</span>}
                        {missing && (
                          <span className="rounded-full bg-rose-400/10 px-2 py-0.5 text-[10px] font-semibold text-rose-300" title="The video file is gone, so only the captions remain.">
                            Video file missing
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-slate-400">
                        {captionCount > 0 ? `${captionCount} captions` : 'No captions yet'} · {formatDuration(job.project.video.duration)} · edited {timeAgo(job.updatedAt)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        disabled={isActive || busyId === job.id}
                        onClick={() => {
                          onOpen(job.id);
                          onClose();
                        }}
                        className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-on-accent hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        Open
                      </button>
                      <button
                        type="button"
                        disabled={busyId === job.id}
                        onClick={() => {
                          if (window.confirm(`Remove "${job.title}" and all its captions? This can't be undone.`)) void handleDelete(job);
                        }}
                        className="rounded-lg border border-slate-700 p-2 text-slate-400 hover:bg-rose-500/10 hover:text-rose-300 disabled:opacity-40"
                        aria-label={`Remove ${job.title}`}
                        title="Remove this clip"
                      >
                        {busyId === job.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
};

import React, { useState } from 'react';
import { Captions, Clock, Film, FolderOpen, Loader2, Play, Sparkles, Upload } from 'lucide-react';
import { JobRecord } from '../types/studio';

const RECENT_LIMIT = 6;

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
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days} days ago`;
  return new Date(then).toLocaleDateString();
}

const shortDate = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '';
};

/** A still from the clip (the browser loads just enough of the file to show one frame). */
const Thumb: React.FC<{ url?: string; duration: number }> = ({ url, duration }) => {
  const [failed, setFailed] = useState(false);
  // Many clips open on a black frame, so take the still a little way in
  const at = Number.isFinite(duration) && duration > 0 ? Math.min(duration * 0.3, 5) : 1;
  return (
    <div className="relative h-16 w-12 shrink-0 overflow-hidden rounded-lg border border-slate-800 bg-slate-900">
      {url && !failed ? (
        <video
          src={`${url}#t=${at.toFixed(1)}`}
          preload="metadata"
          muted
          playsInline
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-slate-600">
          <Film className="h-5 w-5" />
        </div>
      )}
    </div>
  );
};

export const HomeScreen: React.FC<{
  jobs: JobRecord[];
  lastOpenId: string;
  isUploading: boolean;
  onFilesChosen: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onFilesDropped: (files: File[]) => void;
  onOpen: (jobId: string) => void;
  onShowAll: () => void;
  onTrySample: () => void;
}> = ({ jobs, lastOpenId, isUploading, onFilesChosen, onFilesDropped, onOpen, onShowAll, onTrySample }) => {
  const [isDragOver, setIsDragOver] = useState(false);
  const mine = jobs
    .filter((job) => !job.sampleType)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  const recent = mine.slice(0, RECENT_LIMIT);
  // Two of your clips can share a file name (e.g. "Sample.mp4"); show their upload date so they can be told apart
  const nameCount = new Map<string, number>();
  for (const job of mine) nameCount.set(job.title, (nameCount.get(job.title) || 0) + 1);
  const hasProjects = recent.length > 0;

  const uploadCard = (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOver(false);
        onFilesDropped(
          Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('video/') || f.type.startsWith('audio/'))
        );
      }}
      className={`flex h-full flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-12 text-center transition-colors sm:py-16 ${
        isDragOver ? 'border-amber-400 bg-amber-500/10' : 'border-slate-700 bg-panel'
      }`}
    >
      <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-amber-500/15">
        {isUploading ? <Loader2 className="h-7 w-7 animate-spin text-amber-400" /> : <Upload className="h-7 w-7 text-amber-400" />}
      </div>
      <h2 className="font-display text-2xl font-bold text-ink sm:text-3xl">
        {hasProjects ? 'Start a new video' : 'Add Urdu, Punjabi & Arabic captions'}
      </h2>
      <p className="mt-2 max-w-md text-sm text-slate-400">
        Drop a video here, or choose a file. We listen to it and write the Urdu, Punjabi & Arabic captions for you.
      </p>
      <label
        className={`mt-7 inline-flex items-center gap-2 rounded-xl bg-amber-500 px-6 py-3 text-sm font-semibold text-on-accent transition-colors hover:bg-amber-400 ${
          isUploading ? 'pointer-events-none opacity-60' : 'cursor-pointer'
        }`}
      >
        <Upload className="h-4 w-4" />
        {isUploading ? 'Uploading…' : 'Choose video'}
        <input
          type="file"
          accept="video/mp4,video/webm,video/quicktime,audio/*"
          multiple
          disabled={isUploading}
          onChange={onFilesChosen}
          className="hidden"
        />
      </label>
      <p className="mt-6 text-xs text-slate-500">MP4, MOV, WebM or audio · Up to 3 minutes</p>
      <button
        type="button"
        onClick={onTrySample}
        className="mt-5 inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-4 py-2 text-xs text-slate-300 hover:bg-slate-800"
      >
        <Sparkles className="h-3.5 w-3.5 text-amber-400" />
        Try a sample video
      </button>
    </div>
  );

  if (!hasProjects) {
    return (
      <main className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-4 sm:p-8">
        <div className="w-full max-w-2xl">{uploadCard}</div>
      </main>
    );
  }

  return (
    <main className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-auto p-4 sm:p-8">
      <div className="mb-6 text-center sm:mb-8">
        <h1 className="font-display text-2xl font-bold tracking-tight text-ink sm:text-3xl">Welcome back</h1>
        <p className="mt-1.5 text-sm text-slate-400">Start a new video, or open one of your projects.</p>
      </div>
      <div className="grid w-full max-w-6xl gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        {uploadCard}

        <section aria-labelledby="recent-title" className="flex min-h-0 flex-col rounded-2xl border border-slate-800 bg-panel p-4 shadow-[0_1px_3px_rgba(15,23,42,0.06)] sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 id="recent-title" className="flex items-center gap-2 text-base font-semibold text-ink">
                <Clock className="h-4 w-4 text-amber-400" />
                Recent projects
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">Pick up where you left off. Everything is saved on this computer.</p>
            </div>
            {mine.length > 0 && (
              <button
                type="button"
                onClick={onShowAll}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
              >
                <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
                All projects{mine.length > RECENT_LIMIT ? ` (${mine.length})` : ''}
              </button>
            )}
          </div>

          <ul className="space-y-2">
            {recent.map((job) => {
              const isLast = job.id === lastOpenId;
              const captionCount = job.project.captions.length;
              const sameName = (nameCount.get(job.title) || 0) > 1;
              return (
                <li key={job.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(job.id)}
                    className={`group flex w-full items-center gap-3 rounded-xl border p-2.5 text-left transition-colors ${
                      isLast
                        ? 'border-amber-400/50 bg-amber-400/5 hover:bg-amber-400/10'
                        : 'border-slate-800 bg-app hover:border-slate-600 hover:bg-slate-900'
                    }`}
                  >
                    <Thumb url={job.project.video.videoUrl} duration={job.project.video.duration} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h3 className="truncate text-sm font-medium text-ink" title={job.title}>{job.title}</h3>
                        {isLast && (
                          <span className="shrink-0 rounded-full bg-amber-400/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                            Last open
                          </span>
                        )}
                      </div>
                      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <Captions className="h-3 w-3" />
                          {captionCount > 0 ? `${captionCount} captions` : 'No captions yet'}
                        </span>
                        <span>· {formatDuration(job.project.video.duration)}</span>
                        <span>· edited {timeAgo(job.updatedAt)}</span>
                        {sameName && <span className="text-slate-500">· uploaded {shortDate(job.createdAt)}</span>}
                      </p>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-on-accent opacity-90 group-hover:opacity-100">
                      <Play className="h-3 w-3" />
                      Open
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </main>
  );
};

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, FolderOpen, HardDrive, Loader2, Pencil, Trash2, X } from 'lucide-react';
import { CaptionsProject, JobRecord } from '../types/studio';
import {
  CUSTOM_PRESETS_STORAGE_KEY,
  CustomTemplateMap,
  applyCustomTemplateEntry,
  parseCustomTemplates,
} from '../utils/customTemplates';
import { FULL_APPLY_SCOPE, STYLE_PACKS, applyStylePack } from '../utils/stylePacks';

type StorageInfo = { projectCount: number; projectBytes: number; missingMedia: string[] };

function readCustomTemplates(): CustomTemplateMap {
  try {
    const raw = localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY);
    return raw ? parseCustomTemplates(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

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

export interface ProjectsModalProps {
  jobs: JobRecord[];
  activeJobId: string;
  onOpen: (jobId: string) => void;
  onDelete: (job: JobRecord) => Promise<void>;
  onClose: () => void;
  /** True while the built-in sample videos are listed in the clip menu. */
  samplesShown?: boolean;
  onHideSamples?: () => void;
  onJobUpdated?: (updated: JobRecord) => void;
  onRenameJob?: (jobId: string, nextTitle: string) => Promise<void> | void;
  onApplyTemplateToJobs?: (jobIds: string[], templateName: string) => Promise<void> | void;
}

export const ProjectsModal: React.FC<ProjectsModalProps> = ({
  jobs,
  activeJobId,
  onOpen,
  onDelete,
  onClose,
  samplesShown,
  onHideSamples,
  onJobUpdated,
  onRenameJob,
  onApplyTemplateToJobs,
}) => {
  const [storage, setStorage] = useState<StorageInfo | null>(null);
  const [clearOnExit, setClearOnExit] = useState<boolean | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [localOverrides, setLocalOverrides] = useState<Record<string, JobRecord>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);

  const customTemplates = useMemo(() => readCustomTemplates(), []);
  const customTemplateNames = useMemo(() => Object.keys(customTemplates), [customTemplates]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedTemplate, setSelectedTemplate] = useState<string>(() =>
    customTemplateNames[0] ? `custom:${customTemplateNames[0]}` : STYLE_PACKS[0]?.id ?? ''
  );
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchStatus, setBatchStatus] = useState('');

  const myProjects = useMemo(
    () =>
      jobs
        .filter((job) => !job.sampleType)
        .map((job) => {
          const override = localOverrides[job.id];
          if (!override) return job;
          const propTs = Date.parse(job.updatedAt);
          const overTs = Date.parse(override.updatedAt);
          return Number.isFinite(overTs) && (!Number.isFinite(propTs) || overTs >= propTs) ? override : job;
        })
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
    [jobs, localOverrides]
  );

  const myProjectIds = useMemo(() => new Set(myProjects.map((j) => j.id)), [myProjects]);
  const activeSelectedIds = useMemo(
    () => selectedIds.filter((id) => myProjectIds.has(id)),
    [selectedIds, myProjectIds]
  );

  const selectedTemplateLabel = useMemo(() => {
    if (selectedTemplate.startsWith('custom:')) {
      return selectedTemplate.slice('custom:'.length);
    }
    return STYLE_PACKS.find((p) => p.id === selectedTemplate)?.name ?? selectedTemplate;
  }, [selectedTemplate]);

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
      if (event.key !== 'Escape') return;
      if (editingId) {
        setEditingId(null);
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, editingId]);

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
      setSelectedIds((prev) => prev.filter((id) => id !== job.id));
      await refreshStorage();
    } catch {
      setError('Could not remove that project. Try again.');
    } finally {
      setBusyId(null);
    }
  };

  const startRename = (job: JobRecord) => {
    setError('');
    setEditingId(job.id);
    setDraftTitle(job.title);
  };

  const commitRename = async (job: JobRecord) => {
    const trimmed = draftTitle.trim();
    if (!trimmed) {
      setError('Clip title cannot be empty.');
      return;
    }
    if (trimmed === job.title) {
      setEditingId(null);
      return;
    }
    setRenamingId(job.id);
    setError('');
    try {
      const response = await fetch(`/api/jobs/${job.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: trimmed }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(data?.error || 'Could not rename that project. Try again.');
      }
      const updated: JobRecord = data?.job ?? data;
      if (updated?.id) {
        setLocalOverrides((prev) => ({ ...prev, [updated.id]: updated }));
        onJobUpdated?.(updated);
      }
      await onRenameJob?.(job.id, trimmed);
      setEditingId(null);
    } catch (err: any) {
      setError(err?.message || 'Could not rename that project. Try again.');
    } finally {
      setRenamingId(null);
    }
  };

  const toggleSelectJob = (jobId: string) => {
    setBatchStatus('');
    setSelectedIds((prev) =>
      prev.includes(jobId) ? prev.filter((id) => id !== jobId) : [...prev, jobId]
    );
  };

  const applyTemplateToProject = (project: CaptionsProject, templateKey: string): CaptionsProject | null => {
    if (templateKey.startsWith('custom:')) {
      const name = templateKey.slice('custom:'.length);
      const entry = customTemplates[name];
      return entry ? applyCustomTemplateEntry(project, name, entry, FULL_APPLY_SCOPE) : null;
    }
    const pack = STYLE_PACKS.find((p) => p.id === templateKey);
    return pack ? applyStylePack(project, pack, FULL_APPLY_SCOPE) : null;
  };

  const handleBatchApply = async () => {
    if (activeSelectedIds.length === 0 || !selectedTemplate) return;
    setBatchBusy(true);
    setError('');
    setBatchStatus('');
    try {
      if (onApplyTemplateToJobs) {
        await onApplyTemplateToJobs(activeSelectedIds, selectedTemplate);
        setBatchStatus(
          `Applied "${selectedTemplateLabel}" to ${activeSelectedIds.length} clip${activeSelectedIds.length === 1 ? '' : 's'}.`
        );
        setSelectedIds([]);
        return;
      }

      const targets = myProjects.filter((j) => activeSelectedIds.includes(j.id));
      let appliedCount = 0;
      const failedIds = new Set<string>();
      const failedTitles: string[] = [];

      for (const job of targets) {
        const nextProject = applyTemplateToProject(job.project, selectedTemplate);
        if (!nextProject) {
          failedIds.add(job.id);
          failedTitles.push(job.title);
          continue;
        }
        try {
          const response = await fetch(`/api/jobs/${job.id}/captions`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ project: nextProject }),
          });
          if (!response.ok) throw new Error('Update failed');
          const updated = (await response.json()) as JobRecord;
          if (updated?.id) {
            setLocalOverrides((prev) => ({ ...prev, [updated.id]: updated }));
            onJobUpdated?.(updated);
          }
          appliedCount += 1;
        } catch {
          failedIds.add(job.id);
          failedTitles.push(job.title);
        }
      }

      if (failedTitles.length > 0) {
        setError(`Could not apply template to: ${failedTitles.join(', ')}.`);
      }
      if (appliedCount > 0) {
        setBatchStatus(
          `Applied "${selectedTemplateLabel}" to ${appliedCount} clip${appliedCount === 1 ? '' : 's'}.`
        );
        setSelectedIds((prev) => prev.filter((id) => failedIds.has(id)));
      }
    } catch (err: any) {
      setError(err?.message || 'Could not apply template to selected clips.');
    } finally {
      setBatchBusy(false);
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
              <span className="text-[11px] font-semibold uppercase tracking-[0.16em]">Projects</span>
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
            <div className="space-y-2.5">
              {activeSelectedIds.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs">
                  <span className="font-medium text-amber-200">
                    {activeSelectedIds.length} of {myProjects.length} selected
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      disabled={batchBusy || activeSelectedIds.length === myProjects.length}
                      onClick={() => setSelectedIds(myProjects.map((j) => j.id))}
                      className="font-medium text-amber-300 hover:underline disabled:opacity-40"
                    >
                      Select all
                    </button>
                    <button
                      type="button"
                      disabled={batchBusy}
                      onClick={() => setSelectedIds([])}
                      className="font-medium text-slate-300 hover:text-ink disabled:opacity-40"
                    >
                      Clear
                    </button>
                  </div>
                </div>
              )}

              <ul className="space-y-2">
                {myProjects.map((job) => {
                  const isActive = job.id === activeJobId;
                  const missing = storage?.missingMedia.includes(job.id);
                  const captionCount = job.project.captions.length;
                  const isEditing = editingId === job.id;
                  const isRowBusy = busyId === job.id || renamingId === job.id || batchBusy;
                  const isChecked = activeSelectedIds.includes(job.id);

                  return (
                    <li
                      key={job.id}
                      className={`flex flex-col gap-3 rounded-xl border p-3.5 sm:flex-row sm:items-center ${
                        isActive ? 'border-amber-400/50 bg-amber-400/5' : 'border-slate-800 bg-app'
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={batchBusy}
                          onChange={() => toggleSelectJob(job.id)}
                          aria-label={`Select ${job.title}`}
                          className="mt-1 rounded border-slate-700 bg-slate-900 accent-amber-500"
                        />
                        <div className="min-w-0 flex-1">
                          {isEditing ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={draftTitle}
                                maxLength={120}
                                autoFocus
                                disabled={renamingId === job.id}
                                aria-label={`Rename ${job.title}`}
                                onChange={(e) => setDraftTitle(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                                    e.preventDefault();
                                    void commitRename(job);
                                  } else if (e.key === 'Escape') {
                                    e.stopPropagation();
                                    setEditingId(null);
                                  }
                                }}
                                className="min-w-0 flex-1 rounded-lg border border-amber-500/60 bg-panel px-2.5 py-1 text-sm text-ink focus:outline-none"
                              />
                              <button
                                type="button"
                                disabled={renamingId === job.id || !draftTitle.trim()}
                                onClick={() => void commitRename(job)}
                                aria-label={`Save title for ${job.title}`}
                                title="Save title"
                                className="rounded-lg bg-amber-500 p-1.5 text-on-accent hover:bg-amber-400 disabled:opacity-40"
                              >
                                {renamingId === job.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Check className="h-3.5 w-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                disabled={renamingId === job.id}
                                onClick={() => setEditingId(null)}
                                aria-label="Cancel rename"
                                title="Cancel"
                                className="rounded-lg border border-slate-700 p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="truncate text-sm font-medium text-ink" title={job.title}>{job.title}</h3>
                              {isActive && <span className="rounded-full bg-amber-400/10 px-2 py-0.5 text-[11px] font-semibold text-amber-300">Open now</span>}
                              {missing && (
                                <span className="rounded-full bg-rose-400/10 px-2 py-0.5 text-[11px] font-semibold text-rose-300" title="The video file is gone, so only the captions remain.">
                                  Video file missing
                                </span>
                              )}
                            </div>
                          )}
                          <p className="mt-1 text-[11px] text-slate-400">
                            {captionCount > 0 ? `${captionCount} captions` : 'No captions yet'} · {formatDuration(job.project.video.duration)} · edited {timeAgo(job.updatedAt)}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          disabled={isActive || isRowBusy}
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
                          disabled={isRowBusy || isEditing}
                          onClick={() => startRename(job)}
                          className="rounded-lg border border-slate-700 p-2 text-slate-400 hover:bg-slate-800 hover:text-ink disabled:opacity-40"
                          aria-label={`Rename ${job.title}`}
                          title="Rename this clip"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isRowBusy}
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
            </div>
          )}
        </div>

        {myProjects.length > 0 && (
          <footer className="border-t border-slate-800 bg-app px-5 py-3 sm:px-6">
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="projects-batch-template" className="shrink-0 text-xs font-medium text-slate-300">
                Apply saved template
              </label>
              <select
                id="projects-batch-template"
                value={selectedTemplate}
                disabled={batchBusy}
                onChange={(e) => setSelectedTemplate(e.target.value)}
                className="min-w-[180px] flex-1 rounded-lg border border-slate-700 bg-panel px-2.5 py-1.5 text-xs text-ink focus:border-amber-500 focus:outline-none disabled:opacity-50"
              >
                {customTemplateNames.length > 0 && (
                  <optgroup label="My Saved Templates">
                    {customTemplateNames.map((name) => (
                      <option key={`custom:${name}`} value={`custom:${name}`}>
                        {name}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Built-in Templates">
                  {STYLE_PACKS.map((pack) => (
                    <option key={pack.id} value={pack.id}>
                      {pack.name} ({pack.category})
                    </option>
                  ))}
                </optgroup>
              </select>
              <button
                type="button"
                disabled={batchBusy || activeSelectedIds.length === 0 || !selectedTemplate}
                onClick={() => void handleBatchApply()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-on-accent hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {batchBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>
                  {activeSelectedIds.length > 0 ? `Apply to ${activeSelectedIds.length}` : 'Apply'}
                </span>
              </button>
            </div>
            {batchStatus && (
              <p role="status" className="mt-1.5 text-[11px] font-medium text-emerald-300">
                {batchStatus}
              </p>
            )}
          </footer>
        )}
      </section>
    </div>
  );
};

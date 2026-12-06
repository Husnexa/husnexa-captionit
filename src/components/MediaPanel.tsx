import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Upload,
  Search,
  Film,
  Image as ImageIcon,
  Music,
  Mic,
  Plus,
  Trash2,
  Loader2,
  ExternalLink,
  KeyRound,
  Wand2,
  Play,
  Eye,
  X,
} from 'lucide-react';
import type { CaptionsProject, MediaItem } from '../types/studio';
import {
  addMediaToTimeline,
  AddTarget,
  MAIN_MEDIA_ID,
  materialize,
  resolveAudioClips,
  resolveMedia,
  resolveVideoClips,
  withTimelineLength,
} from '../utils/clipTimeline';

interface MediaPanelProps {
  jobId: string;
  project: CaptionsProject;
  currentTime: number;
  pexelsKeyConfigured: boolean;
  canStoreKey: boolean;
  onPexelsKeyChange: (configured: boolean) => void;
  onUpdateProject: (next: CaptionsProject) => void;
  onSeek: (t: number) => void;
  onTranscribe: () => void;
  isTranscribing: boolean;
  showMessage: (text: string, kind?: 'info' | 'error') => void;
}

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

const newClipId = () => `clip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

function formatDuration(sec: number): string {
  if (!(sec > 0)) return '';
  const m = Math.floor(sec / 60);
  const s = Math.round(sec - m * 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const MediaPanel: React.FC<MediaPanelProps> = ({
  jobId,
  project,
  currentTime,
  pexelsKeyConfigured,
  canStoreKey,
  onPexelsKeyChange,
  onUpdateProject,
  onSeek,
  onTranscribe,
  isTranscribing,
  showMessage,
}) => {
  const [tab, setTab] = useState<'mine' | 'pexels'>('mine');
  const [uploading, setUploading] = useState<string[]>([]);
  const [soundChanged, setSoundChanged] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const media = useMemo(() => resolveMedia(project), [project]);
  const usedIds = useMemo(
    () => new Set([...resolveVideoClips(project), ...resolveAudioClips(project)].map((c) => c.mediaId)),
    [project]
  );

  // ---- Adding to the timeline ------------------------------------------
  const addToTimeline = (item: MediaItem, target: AddTarget, base: CaptionsProject = project) => {
    const { project: next, clipId } = addMediaToTimeline(base, item, target, currentTime, newClipId());
    onUpdateProject(next);
    const placed =
      target === 'video' ? next.clips?.find((c) => c.id === clipId) : next.audioClips?.find((c) => c.id === clipId);
    if (placed) onSeek(placed.start);
    if (target === 'voice' || (target === 'video' && item.hasAudio)) setSoundChanged(true);
    showMessage(
      target === 'video'
        ? `Added to the Video layer at ${placed?.start.toFixed(1)}s.`
        : target === 'voice'
        ? 'Added as voice-over.'
        : 'Added as music. It is turned down while someone speaks.'
    );
  };

  /** Puts a new file in the project's library (without placing it). */
  const addToLibrary = (base: CaptionsProject, item: MediaItem): CaptionsProject => {
    const p = materialize(base);
    return { ...p, media: [...(p.media ?? []), item] };
  };

  // ---- Own files -----------------------------------------------------------
  const uploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    let working = project;
    for (const file of Array.from(files)) {
      setUploading((u) => [...u, file.name]);
      try {
        const form = new FormData();
        form.append('file', file);
        const res = await fetch(`/api/jobs/${jobId}/media`, { method: 'POST', body: form });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.media) throw new Error(data.error || `Could not add ${file.name}`);
        working = addToLibrary(working, data.media as MediaItem);
        onUpdateProject(working);
      } catch (err: any) {
        showMessage(err?.message || `Could not add ${file.name}`, 'error');
      } finally {
        setUploading((u) => u.filter((n) => n !== file.name));
      }
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const removeFromLibrary = (item: MediaItem) => {
    if (usedIds.has(item.id)) {
      showMessage('Remove it from the timeline first.', 'error');
      return;
    }
    const p = materialize(project);
    onUpdateProject(withTimelineLength({ ...p, media: (p.media ?? []).filter((m) => m.id !== item.id) }));
  };

  // ---- Pexels -----------------------------------------------------------
  const [keyDraft, setKeyDraft] = useState('');
  const [keyBusy, setKeyBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [stockType, setStockType] = useState<'videos' | 'photos'>('videos');
  const defaultOrientation =
    project.video.aspect === '9:16' || project.video.aspect === '4:5'
      ? 'portrait'
      : project.video.aspect === '1:1'
      ? 'square'
      : project.video.aspect === '16:9'
      ? 'landscape'
      : '';
  const [orientation, setOrientation] = useState<string>(defaultOrientation);
  const [results, setResults] = useState<StockResult[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [searching, setSearching] = useState(false);
  const [importing, setImporting] = useState<string | null>(null);
  const [stockError, setStockError] = useState('');
  const [previewStock, setPreviewStock] = useState<StockResult | null>(null);
  const previewDialogRef = useRef<HTMLDialogElement | null>(null);
  const pressedOutsideRef = useRef(false);
  const previewTitleId = useId();

  useEffect(() => {
    const dialog = previewDialogRef.current;
    if (!dialog) return;
    if (previewStock) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [previewStock]);

  const isOutsideDialog = (e: React.PointerEvent<HTMLDialogElement>, dialog: HTMLDialogElement) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  const saveKey = async () => {
    setKeyBusy(true);
    try {
      const res = await fetch('/api/app-settings/pexels-api-key', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: keyDraft }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save the key.');
      onPexelsKeyChange(Boolean(data.pexelsApiKeyConfigured));
      setKeyDraft('');
      showMessage('Pexels key saved. Search away!');
    } catch (err: any) {
      showMessage(err?.message || 'Could not save the key.', 'error');
    } finally {
      setKeyBusy(false);
    }
  };

  const removeKey = async () => {
    const res = await fetch('/api/app-settings/pexels-api-key', { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    onPexelsKeyChange(Boolean(data.pexelsApiKeyConfigured));
  };

  const search = async (nextPage = 1, overrideQuery?: string) => {
    const q = (overrideQuery ?? query).trim();
    if (!q) return;
    setSearching(true);
    setStockError('');
    try {
      const params = new URLSearchParams({ q, type: stockType, page: String(nextPage), ...(orientation ? { orientation } : {}) });
      const res = await fetch(`/api/stock/pexels?${params}`);
      const data = await res.json();
      if (!res.ok) {
        if (data.needsKey) onPexelsKeyChange(false);
        throw new Error(data.error || 'Search failed');
      }
      setResults((prev) => (nextPage === 1 ? data.results : [...prev, ...data.results]));
      setPage(nextPage);
      setHasMore(Boolean(data.hasMore));
    } catch (err: any) {
      setStockError(err?.message || 'Search failed');
    } finally {
      setSearching(false);
    }
  };

  const importStock = async (r: StockResult): Promise<boolean> => {
    setImporting(r.id);
    try {
      const res = await fetch(`/api/jobs/${jobId}/stock-import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: r.id,
          kind: r.kind,
          downloadUrl: r.downloadUrl,
          credit: r.credit,
          pageUrl: r.pageUrl,
          name: `${r.kind === 'video' ? 'Pexels video' : 'Pexels photo'} · ${r.credit.replace(/ on Pexels$/, '')}`,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.media) throw new Error(data.error || 'Could not download it');
      const item = data.media as MediaItem;
      addToTimeline(item, 'video', addToLibrary(project, item));
      return true;
    } catch (err: any) {
      showMessage(err?.message || 'Could not add it', 'error');
      return false;
    } finally {
      setImporting(null);
    }
  };

  // ---- Render -------------------------------------------------------------
  const btn =
    'inline-flex items-center gap-1 rounded-md border border-slate-700 bg-app px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50';

  const thumbFor = (m: MediaItem) => {
    if (m.kind === 'image') return <img src={m.url} alt="" className="h-full w-full object-cover" loading="lazy" />;
    if (m.kind === 'video') return <video src={`${m.url}#t=0.5`} muted preload="metadata" className="h-full w-full object-cover" />;
    return (
      <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-fuchsia-500/20 to-rose-500/20">
        <Music className="h-6 w-6 text-fuchsia-500" />
      </div>
    );
  };

  return (
    <div className="flex h-full flex-col">
      <div className="shrink-0 flex items-center gap-1 border-b border-slate-800 px-3 py-2">
        {(['mine', 'pexels'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
              tab === t ? 'bg-slate-700 text-ink' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {t === 'mine' ? 'My media' : 'Stock (Pexels)'}
          </button>
        ))}
      </div>

      {soundChanged && (
        <div className="shrink-0 mx-3 mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
          <span className="flex-1 min-w-[12rem]">The sound changed. Make new captions from the footage and voice-over? (Music is left out.)</span>
          <button
            type="button"
            disabled={isTranscribing}
            onClick={() => {
              setSoundChanged(false);
              onTranscribe();
            }}
            className="inline-flex items-center gap-1 rounded-md bg-amber-500 px-2.5 py-1 font-semibold text-on-accent hover:bg-amber-400 disabled:opacity-60"
          >
            <Wand2 className="h-3.5 w-3.5" /> Make captions
          </button>
          <button type="button" onClick={() => setSoundChanged(false)} className="text-amber-200/70 hover:text-amber-100">
            Later
          </button>
        </div>
      )}

      {tab === 'mine' ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void uploadFiles(e.dataTransfer.files);
            }}
            className="mb-3 flex flex-col items-center gap-2 rounded-xl border border-dashed border-slate-700 bg-app px-4 py-4 text-center"
          >
            <Upload className="h-5 w-5 text-amber-400" />
            <p className="text-xs text-slate-300">Drop videos, pictures, a voice-over or music here</p>
            <button type="button" onClick={() => fileInputRef.current?.click()} className={btn}>
              <Plus className="h-3.5 w-3.5" /> Choose files
            </button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="video/*,audio/*,image/*"
              className="hidden"
              onChange={(e) => void uploadFiles(e.target.files)}
            />
            {uploading.length > 0 && (
              <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <Loader2 className="h-3 w-3 animate-spin" /> Adding {uploading.join(', ')}…
              </p>
            )}
          </div>

          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {media.map((m) => (
              <li key={m.id} className="overflow-hidden rounded-lg border border-slate-800 bg-app">
                <div className="relative aspect-video bg-black">
                  {thumbFor(m)}
                  <span className="absolute left-1.5 top-1.5 flex items-center gap-1 rounded bg-slate-950/75 px-1.5 py-0.5 text-[10px] text-slate-200">
                    {m.kind === 'video' ? <Film className="h-3 w-3" /> : m.kind === 'image' ? <ImageIcon className="h-3 w-3" /> : <Music className="h-3 w-3" />}
                    {m.kind === 'image' ? 'Picture' : formatDuration(m.duration)}
                    {m.kind === 'video' && m.hasAudio === false && ' · no sound'}
                  </span>
                  {usedIds.has(m.id) && (
                    <span className="absolute right-1.5 top-1.5 rounded bg-emerald-500/80 px-1.5 py-0.5 text-[10px] font-semibold text-on-accent">
                      On timeline
                    </span>
                  )}
                </div>
                <div className="space-y-1.5 p-2">
                  <p className="truncate text-xs font-medium text-slate-100" title={m.name}>
                    {m.id === MAIN_MEDIA_ID ? 'Uploaded clip' : m.name}
                  </p>
                  {m.credit && (
                    <a href={m.pageUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 truncate text-[10px] text-slate-500 hover:text-slate-300">
                      {m.credit} <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  )}
                  <div className="flex flex-wrap gap-1">
                    {m.kind !== 'audio' && (
                      <button type="button" className={btn} onClick={() => addToTimeline(m, 'video')} title="Place it on the Video layer at the playhead (or after the last clip)">
                        <Film className="h-3 w-3 text-violet-400" /> Add to video
                      </button>
                    )}
                    {m.kind === 'audio' && (
                      <>
                        <button type="button" className={btn} onClick={() => addToTimeline(m, 'voice')} title="Speech: captions are made from it">
                          <Mic className="h-3 w-3 text-rose-400" /> Voice-over
                        </button>
                        <button type="button" className={btn} onClick={() => addToTimeline(m, 'music')} title="Background music: turned down while someone speaks">
                          <Music className="h-3 w-3 text-fuchsia-400" /> Music
                        </button>
                      </>
                    )}
                    {m.id !== MAIN_MEDIA_ID && !usedIds.has(m.id) && (
                      <button type="button" className={`${btn} text-red-300`} onClick={() => removeFromLibrary(m)} title="Remove from this project">
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
          {media.length === 0 && <p className="mt-2 text-center text-xs text-slate-500">Nothing here yet.</p>}
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {!pexelsKeyConfigured ? (
            <div className="space-y-2 rounded-xl border border-slate-800 bg-app p-4 text-xs text-slate-300">
              <p className="flex items-center gap-1.5 font-semibold text-slate-100">
                <KeyRound className="h-4 w-4 text-amber-400" /> Free Pexels key needed
              </p>
              <p>
                Pexels gives free stock videos and photos you can use in your videos. Get a free key (takes a minute) at{' '}
                <a href="https://www.pexels.com/api/" target="_blank" rel="noreferrer" className="text-amber-300 underline">
                  pexels.com/api
                </a>
                , then paste it here.
              </p>
              {canStoreKey ? (
                <div className="flex gap-1.5">
                  <input
                    type="password"
                    value={keyDraft}
                    onChange={(e) => setKeyDraft(e.target.value)}
                    placeholder="Paste your Pexels API key"
                    className="min-w-0 flex-1 rounded-md border border-slate-700 bg-panel px-2 py-1.5 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                  />
                  <button type="button" disabled={keyBusy || !keyDraft.trim()} onClick={() => void saveKey()} className="rounded-md bg-amber-500 px-3 py-1.5 font-semibold text-on-accent hover:bg-amber-400 disabled:opacity-50">
                    Save
                  </button>
                </div>
              ) : (
                <p className="text-slate-400">
                  In the browser version, add <code className="rounded bg-slate-800 px-1">PEXELS_API_KEY=your_key</code> to the <code className="rounded bg-slate-800 px-1">.env</code> file and restart. The desktop app can save it here securely.
                </p>
              )}
            </div>
          ) : (
            <>
              <form
                className="mb-2 flex flex-wrap gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  void search(1);
                }}
              >
                <div className="flex min-w-[10rem] flex-1 items-center gap-1.5 rounded-md border border-slate-700 bg-app px-2 focus-within:border-amber-500 focus-within:ring-1 focus-within:ring-amber-500/50">
                  <Search className="h-3.5 w-3.5 text-slate-500" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search: rain, city night, tea, mountains…"
                    className="min-w-0 flex-1 bg-transparent py-1.5 text-xs text-slate-100 focus:outline-none"
                  />
                </div>
                <select
                  value={stockType}
                  onChange={(e) => setStockType(e.target.value as 'videos' | 'photos')}
                  className="rounded-md border border-slate-700 bg-app px-2 py-1.5 text-xs text-slate-100"
                >
                  <option value="videos">Videos</option>
                  <option value="photos">Photos</option>
                </select>
                <select
                  value={orientation}
                  onChange={(e) => setOrientation(e.target.value)}
                  className="rounded-md border border-slate-700 bg-app px-2 py-1.5 text-xs text-slate-100"
                >
                  <option value="">Any shape</option>
                  <option value="portrait">Tall</option>
                  <option value="landscape">Wide</option>
                  <option value="square">Square</option>
                </select>
                <button type="submit" disabled={searching || !query.trim()} className="rounded-md bg-amber-500 px-3 py-1.5 text-xs font-semibold text-on-accent hover:bg-amber-400 disabled:opacity-50">
                  {searching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Search'}
                </button>
              </form>

              {/* Quick Inspiration Search Pills */}
              <div className="mb-2.5 flex flex-wrap items-center gap-1">
                <span className="text-[10px] text-slate-500 font-medium mr-0.5">Popular:</span>
                {['rain poetry', 'city night', 'sad sunset', 'coffee & book', 'neon drive', 'candle light'].map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => {
                      setQuery(tag);
                      void search(1, tag);
                    }}
                    className="text-[10px] px-2 py-0.5 rounded bg-slate-800/80 hover:bg-slate-700 text-slate-300 border border-slate-700/60 transition-colors"
                  >
                    {tag}
                  </button>
                ))}
              </div>
              {stockError && <p className="mb-2 text-xs text-red-300">{stockError}</p>}

              <ul className="grid grid-cols-2 gap-2 lg:grid-cols-3">
                {results.map((r) => (
                  <li key={r.id} className="group relative overflow-hidden rounded-lg border border-slate-800 bg-black">
                    <img src={r.thumb} alt="" loading="lazy" className="aspect-video h-full w-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setPreviewStock(r)}
                      aria-label={`Preview ${r.kind === 'video' ? 'video' : 'photo'} by ${r.credit.replace(/ on Pexels$/, '')}`}
                      title={r.kind === 'video' ? 'Preview video' : 'Preview photo'}
                      className="absolute right-1.5 top-1.5 inline-flex items-center gap-1 rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-white transition-colors hover:bg-black/90 focus-visible:outline-2 focus-visible:outline-amber-400"
                    >
                      {r.kind === 'video' ? <Play className="h-2.5 w-2.5 fill-current" /> : <Eye className="h-2.5 w-2.5" />}
                      <span>Preview</span>
                    </button>
                    <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-1 bg-gradient-to-t from-black/85 to-transparent p-1.5">
                      <span className="truncate text-[10px] text-white/90">
                        {r.kind === 'video' ? `${formatDuration(r.duration)} · ` : ''}
                        {r.credit.replace(/ on Pexels$/, '')}
                      </span>
                      <button
                        type="button"
                        disabled={importing !== null}
                        onClick={() => void importStock(r)}
                        className="shrink-0 rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-on-accent hover:bg-amber-400 disabled:opacity-50"
                        title="Download it into this project and put it on the Video layer"
                      >
                        {importing === r.id ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Add'}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              {hasMore && (
                <button type="button" disabled={searching} onClick={() => void search(page + 1)} className={`${btn} mt-2 w-full justify-center`}>
                  More results
                </button>
              )}
              <div className="mt-3 flex items-center justify-between text-[10px] text-slate-500">
                <a href="https://www.pexels.com" target="_blank" rel="noreferrer" className="hover:text-slate-300">
                  Photos and videos provided by Pexels
                </a>
                <button type="button" onClick={() => void removeKey()} className="hover:text-slate-300">
                  Remove key
                </button>
              </div>
            </>
          )}
        </div>
      )}

      <dialog
        ref={previewDialogRef}
        aria-labelledby={previewTitleId}
        onClose={() => setPreviewStock(null)}
        onPointerDown={(e) => {
          if (!('closedBy' in HTMLDialogElement.prototype)) {
            pressedOutsideRef.current = isOutsideDialog(e, e.currentTarget);
          }
        }}
        onPointerUp={(e) => {
          if (!('closedBy' in HTMLDialogElement.prototype) && pressedOutsideRef.current && isOutsideDialog(e, e.currentTarget)) {
            e.currentTarget.close();
          }
          pressedOutsideRef.current = false;
        }}
        {...({ closedby: 'any' } as Record<string, string>)}
        className="m-auto w-[min(92vw,42rem)] max-w-2xl border-0 bg-transparent p-0 text-ink shadow-2xl"
      >
        {previewStock && (
          <div className="flex flex-col overflow-hidden rounded-2xl border border-slate-700 bg-panel">
            <div className="flex items-center justify-between gap-3 border-b border-slate-800 bg-app/80 px-4 py-3">
              <div className="min-w-0">
                <h1 id={previewTitleId} className="truncate text-sm font-semibold text-ink">
                  {previewStock.credit}
                </h1>
                <p className="text-[11px] text-slate-400">
                  {previewStock.kind === 'video' ? 'Stock Video' : 'Stock Photo'}
                  {previewStock.kind === 'video' && previewStock.duration > 0 ? ` · ${formatDuration(previewStock.duration)}` : ''}
                  {previewStock.width > 0 && previewStock.height > 0 ? ` · ${previewStock.width}×${previewStock.height}` : ''}
                </p>
              </div>
              <button
                type="button"
                autoFocus
                onClick={() => setPreviewStock(null)}
                aria-label="Close preview"
                className="shrink-0 rounded-lg border border-slate-700 bg-app p-1.5 text-slate-300 transition-colors hover:bg-slate-800 hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center justify-center bg-black p-2">
              {previewStock.kind === 'video' ? (
                <video
                  key={previewStock.id}
                  controls
                  autoPlay
                  muted
                  playsInline
                  poster={previewStock.thumb || undefined}
                  src={previewStock.downloadUrl}
                  className="max-h-[58vh] w-full rounded-lg object-contain"
                />
              ) : (
                <img
                  src={previewStock.downloadUrl || previewStock.thumb}
                  alt={previewStock.credit}
                  className="max-h-[58vh] w-full rounded-lg object-contain"
                />
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-app/80 px-4 py-3">
              <a
                href={previewStock.pageUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200"
              >
                <span>View on Pexels</span>
                <ExternalLink className="h-3 w-3" />
              </a>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={importing !== null}
                  onClick={() => {
                    void importStock(previewStock).then((ok) => {
                      if (ok) setPreviewStock(null);
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-on-accent hover:bg-amber-400 disabled:opacity-50"
                >
                  {importing === previewStock.id ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Adding…</span>
                    </>
                  ) : (
                    <>
                      <Film className="h-3.5 w-3.5" />
                      <span>Add to video</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
};

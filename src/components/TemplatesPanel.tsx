import React, { useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  ChevronDown,
  ChevronUp,
  Download,
  RotateCcw,
  Sliders,
  Upload,
} from 'lucide-react';
import {
  CaptionAnimation,
  CaptionLook,
  CaptionsProject,
  OverlayConfig,
  resolveOverlay,
  StyleConfig,
} from '../types/studio';
import {
  applyStylePack,
  FULL_APPLY_SCOPE,
  STYLE_PACKS,
  TemplateApplyScope,
} from '../utils/stylePacks';
import {
  APPLY_SCOPE_STORAGE_KEY,
  applyCustomTemplateEntry,
  captureCustomTemplate,
  CUSTOM_PRESETS_STORAGE_KEY,
  CustomTemplateMap,
  FAVORITE_PACKS_STORAGE_KEY,
  mergeImportedTemplates,
  nextDuplicateName,
  parseCustomTemplates,
  renameCustomTemplate,
} from '../utils/customTemplates';
import {
  BANNER_PAD_X,
  BANNER_QUOTE_GAP,
  isBrushLook,
  resolveBannerBadge,
  showsBannerEmojis,
} from '../utils/brushBanner';
import { StyleGallery } from './StyleGallery';

interface TemplatesPanelProps {
  project: CaptionsProject;
  onUpdateProject: (next: CaptionsProject) => void;
  currentTime?: number;
}

const LOOKS: { id: CaptionLook; label: string }[] = [
  { id: 'classic', label: 'Classic' },
  { id: 'box', label: 'Pill Box' },
  { id: 'brush', label: 'Brush' },
  { id: 'paper', label: 'Paper' },
  { id: 'noir-brush', label: 'Noir Brush' },
  { id: 'outline', label: 'Outline' },
  { id: 'neon', label: 'Neon' },
];

const ANIMATIONS: { id: CaptionAnimation; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'fade', label: 'Fade' },
  { id: 'pop', label: 'Pop' },
  { id: 'bounce', label: 'Bounce' },
  { id: 'slide-up', label: 'Slide Up' },
  { id: 'slide-in', label: 'Slide In' },
  { id: 'word-pop', label: 'Word Pop' },
  { id: 'typewriter', label: 'Typewriter' },
];

const TEXT_COLORS = ['#FFFFFF', '#0F0F12', '#FACC15', '#FEF08A', '#FB923C', '#F87171', '#38BDF8', '#34D399'];
const BANNER_COLORS = ['#FFFFFF', '#F8F5EC', '#0B0B0E', '#1E293B', '#DC2626', '#FACC15', '#0EA5E9', '#EC4899'];

const BANNER_EMOJI_SETS: { label: string; emojis: string }[] = [
  { label: 'Sad', emojis: '🥺❤️‍🩹🥀🙏' },
  { label: 'Broken', emojis: '😭💔🥀' },
  { label: 'Love', emojis: '❤️🌹💕' },
  { label: 'Fire', emojis: '🔥💯👑' },
  { label: 'Dua', emojis: '🤲🕌🌙' },
];

const SCOPE_OPTIONS: { key: keyof TemplateApplyScope; label: string }[] = [
  { key: 'captionLook', label: 'Look & Colors' },
  { key: 'animation', label: 'Animation' },
  { key: 'effects', label: 'Effects & Grade' },
  { key: 'emojis', label: 'Emojis' },
  { key: 'layout', label: 'Font, Size & Spot' },
];

function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export const TemplatesPanel: React.FC<TemplatesPanelProps> = ({
  project,
  onUpdateProject,
  currentTime = 0,
}) => {
  const [customPresets, setCustomPresets] = useState<CustomTemplateMap>(() =>
    parseCustomTemplates(readJsonStorage(CUSTOM_PRESETS_STORAGE_KEY, {}))
  );
  const [favoritePackIds, setFavoritePackIds] = useState<string[]>(() => {
    const arr = readJsonStorage<unknown>(FAVORITE_PACKS_STORAGE_KEY, []);
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : [];
  });
  const [applyScope, setApplyScope] = useState<TemplateApplyScope>(() => ({
    ...FULL_APPLY_SCOPE,
    ...readJsonStorage<Partial<TemplateApplyScope>>(APPLY_SCOPE_STORAGE_KEY, {}),
  }));

  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [scopeOpen, setScopeOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');
  const [includeFramingOnSave, setIncludeFramingOnSave] = useState(true);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const style = project.style;
  const ov = resolveOverlay(style);

  const activePack = useMemo(
    () => STYLE_PACKS.find((p) => p.id === style.preset),
    [style.preset]
  );
  const activeCustomName = style.preset?.startsWith('custom:')
    ? style.preset.slice('custom:'.length)
    : null;
  const activeCustomEntry = activeCustomName ? customPresets[activeCustomName] : undefined;

  const flashMsg = (msg: string) => {
    setStatusMsg(msg);
    window.setTimeout(() => setStatusMsg((prev) => (prev === msg ? null : prev)), 2600);
  };

  const persistCustom = (next: CustomTemplateMap) => {
    setCustomPresets(next);
    writeJsonStorage(CUSTOM_PRESETS_STORAGE_KEY, next);
  };

  const updateStyle = (patch: Partial<StyleConfig>) => {
    onUpdateProject({
      ...project,
      style: { ...style, ...patch },
    });
  };

  const updateOverlay = (patch: Partial<OverlayConfig>) => {
    onUpdateProject({
      ...project,
      style: {
        ...style,
        overlay: { ...(style.overlay || {}), ...patch },
      },
    });
  };

  const handleToggleScope = (key: keyof TemplateApplyScope) => {
    const next = { ...applyScope, [key]: !applyScope[key] };
    setApplyScope(next);
    writeJsonStorage(APPLY_SCOPE_STORAGE_KEY, next);
  };

  const handleResetScope = () => {
    setApplyScope(FULL_APPLY_SCOPE);
    writeJsonStorage(APPLY_SCOPE_STORAGE_KEY, FULL_APPLY_SCOPE);
  };

  const handleResetToActiveTemplate = () => {
    if (activePack) {
      onUpdateProject(applyStylePack(project, activePack, FULL_APPLY_SCOPE));
      flashMsg(`Reset to "${activePack.name}" defaults.`);
    } else if (activeCustomName && activeCustomEntry) {
      onUpdateProject(applyCustomTemplateEntry(project, activeCustomName, activeCustomEntry, FULL_APPLY_SCOPE));
      flashMsg(`Reset to "${activeCustomName}".`);
    }
  };

  const handleSaveNewPreset = () => {
    const clean = newPresetName.trim();
    if (!clean) return;
    const entry = captureCustomTemplate(project, {
      includeFraming: includeFramingOnSave,
      favorite: customPresets[clean]?.favorite,
    });
    const next = { ...customPresets, [clean]: entry };
    persistCustom(next);
    updateStyle({ preset: `custom:${clean}` });
    setNewPresetName('');
    setSaveOpen(false);
    flashMsg(`Saved template "${clean}".`);
  };

  const handleUpdateExistingPreset = (name: string) => {
    const prev = customPresets[name];
    const entry = captureCustomTemplate(project, {
      includeFraming: Boolean(prev?.aspect) || includeFramingOnSave,
      favorite: prev?.favorite,
    });
    persistCustom({ ...customPresets, [name]: entry });
    flashMsg(`Updated "${name}".`);
  };

  const handleDeleteCustomPreset = (name: string) => {
    const next = { ...customPresets };
    delete next[name];
    persistCustom(next);
  };

  const handleRenameCustomPreset = (oldName: string, nextName: string) => {
    const renamed = renameCustomTemplate(customPresets, oldName, nextName);
    if (renamed === customPresets) return;
    persistCustom(renamed);
    if (activeCustomName === oldName) {
      updateStyle({ preset: `custom:${nextName.trim()}` });
    }
  };

  const handleDuplicateCustomPreset = (name: string) => {
    const src = customPresets[name];
    if (!src) return;
    const copyName = nextDuplicateName(customPresets, name);
    persistCustom({
      ...customPresets,
      [copyName]: { ...src, favorite: false, updatedAt: new Date().toISOString() },
    });
    flashMsg(`Duplicated as "${copyName}".`);
  };

  const handleToggleFavoriteCustom = (name: string) => {
    const src = customPresets[name];
    if (!src) return;
    persistCustom({
      ...customPresets,
      [name]: { ...src, favorite: !src.favorite },
    });
  };

  const handleToggleFavoritePack = (id: string) => {
    const next = favoritePackIds.includes(id)
      ? favoritePackIds.filter((x) => x !== id)
      : [...favoritePackIds, id];
    setFavoritePackIds(next);
    writeJsonStorage(FAVORITE_PACKS_STORAGE_KEY, next);
  };

  const handleExportCustomPresets = () => {
    const payload = JSON.stringify({ version: 1, templates: customPresets }, null, 2);
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'short-studio-templates.json';
    a.click();
    URL.revokeObjectURL(url);
    flashMsg('Exported custom templates.');
  };

  const handleImportCustomPresets = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const { merged, addedCount } = mergeImportedTemplates(customPresets, parsed);
      persistCustom(merged);
      flashMsg(addedCount > 0 ? `Imported ${addedCount} template${addedCount === 1 ? '' : 's'}.` : 'No templates found in file.');
    } catch {
      flashMsg('Could not read that template file.');
    } finally {
      if (importInputRef.current) importInputRef.current.value = '';
    }
  };

  const activeScopeCount = Object.values(applyScope).filter(Boolean).length;
  const isAllScope = activeScopeCount === SCOPE_OPTIONS.length;
  const hasBannerOrBox = isBrushLook(ov.captionLook) || ov.captionLook === 'box';
  const defaultPad = ov.captionLook === 'box' ? 30 : BANNER_PAD_X;
  const defaultOpacity = ov.captionLook === 'box' ? 0.64 : 1;

  return (
    <div className="p-3 sm:p-4 space-y-3 overflow-y-auto h-full">
      {/* 1. Active Template Header + Quick Actions */}
      <div className="p-3 bg-app border border-slate-800 rounded-xl space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-ink truncate">
                  {activePack?.name ?? activeCustomName ?? 'Custom Look'}
                </span>
                <span className="text-[11px] px-1.5 py-0.2 rounded-full bg-amber-500/15 text-amber-300 font-medium shrink-0">
                  {activePack ? activePack.category : activeCustomEntry ? 'My Template' : 'Edited'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 truncate">
                {activePack?.hint ?? 'Tweak look details below or save as your own template.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {(activePack || activeCustomEntry) && (
              <button
                type="button"
                onClick={handleResetToActiveTemplate}
                title="Revert edits back to this template's defaults"
                className="px-2 py-1 text-[11px] font-medium rounded-lg border border-slate-700 bg-panel text-slate-300 hover:text-amber-300 hover:border-amber-500/40 flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setSaveOpen((v) => !v)}
              className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border flex items-center gap-1 transition-colors ${
                saveOpen
                  ? 'bg-amber-500 text-on-accent border-amber-400'
                  : 'bg-panel border-slate-700 text-slate-200 hover:border-amber-500/50'
              }`}
            >
              <BookmarkPlus className="w-3.5 h-3.5" />
              <span>Save</span>
            </button>
            <button
              type="button"
              onClick={() => setCustomizeOpen((v) => !v)}
              className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border flex items-center gap-1 transition-colors ${
                customizeOpen
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                  : 'bg-panel border-slate-700 text-slate-300 hover:text-slate-100'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Quick Tweak</span>
              {customizeOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
          </div>
        </div>

        {/* Save / Update / Export / Import Drawer */}
        {saveOpen && (
          <div className="pt-2 border-t border-slate-800/80 space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                value={newPresetName}
                onChange={(e) => setNewPresetName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSaveNewPreset()}
                placeholder="Template name (e.g. My Drama 1:1)..."
                className="flex-1 min-w-[160px] px-2.5 py-1.5 text-xs bg-panel border border-slate-700 rounded-lg text-ink focus:outline-none focus:border-amber-500"
              />
              <button
                type="button"
                disabled={!newPresetName.trim()}
                onClick={handleSaveNewPreset}
                className="px-3 py-1.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-on-accent rounded-lg"
              >
                Save New
              </button>
              {activeCustomName && activeCustomEntry && (
                <button
                  type="button"
                  onClick={() => handleUpdateExistingPreset(activeCustomName)}
                  className="px-2.5 py-1.5 text-xs font-medium bg-panel hover:bg-slate-800 text-amber-300 border border-amber-500/40 rounded-lg"
                >
                  Update &ldquo;{activeCustomName}&rdquo;
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeFramingOnSave}
                  onChange={(e) => setIncludeFramingOnSave(e.target.checked)}
                  className="rounded border-slate-700 accent-amber-500"
                />
                <span>Include frame size ({project.video.aspect}) &amp; rounded corners</span>
              </label>

              <div className="flex items-center gap-1.5">
                {Object.keys(customPresets).length > 0 && (
                  <button
                    type="button"
                    onClick={handleExportCustomPresets}
                    className="px-2 py-1 rounded border border-slate-700 bg-panel text-slate-300 hover:text-ink flex items-center gap-1"
                  >
                    <Download className="w-3 h-3" /> Export
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="px-2 py-1 rounded border border-slate-700 bg-panel text-slate-300 hover:text-ink flex items-center gap-1"
                >
                  <Upload className="w-3 h-3" /> Import
                </button>
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".json"
                  onChange={handleImportCustomPresets}
                  className="hidden"
                />
              </div>
            </div>
          </div>
        )}

        {statusMsg && (
          <p className="text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-lg px-2.5 py-1">
            {statusMsg}
          </p>
        )}

        {/* 2. Quick Look Tweaker */}
        {customizeOpen && (
          <div className="pt-2.5 border-t border-slate-800/80 space-y-3">
            {/* Caption Look */}
            <div className="space-y-1">
              <span className="text-[11px] font-medium text-slate-400">Caption Look</span>
              <div className="flex flex-wrap gap-1">
                {LOOKS.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => updateOverlay({ captionLook: l.id })}
                    className={`px-2.5 py-1 text-[11px] rounded-lg border font-medium transition-colors ${
                      ov.captionLook === l.id
                        ? 'bg-amber-500/20 border-amber-500 text-amber-200 font-semibold'
                        : 'bg-panel border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Text & Accent Colors */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <span className="text-[11px] font-medium text-slate-400">Text Color</span>
                <div className="flex flex-wrap items-center gap-1">
                  {TEXT_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => updateOverlay({ captionColor: hex })}
                      style={{ background: hex }}
                      title={hex}
                      className={`w-5 h-5 rounded-full border-2 transition-transform ${
                        ov.captionColor.toLowerCase() === hex.toLowerCase()
                          ? 'border-amber-400 scale-110'
                          : 'border-slate-700 hover:border-slate-400'
                      }`}
                    />
                  ))}
                  <label className="relative inline-flex items-center justify-center w-5 h-5 rounded-full border border-slate-700 bg-panel cursor-pointer text-[11px] text-slate-300 font-bold overflow-hidden">
                    <input
                      type="color"
                      value={/^#[0-9a-f]{6}$/i.test(ov.captionColor) ? ov.captionColor : '#ffffff'}
                      onChange={(e) => updateOverlay({ captionColor: e.target.value })}
                      className="absolute inset-0 opacity-0 cursor-pointer"
                      aria-label="Custom text color"
                    />
                    #
                  </label>
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-[11px] font-medium text-slate-400">Highlight / Accent Color</span>
                <div className="flex flex-wrap items-center gap-1">
                  {TEXT_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => updateOverlay({ accentColor: hex })}
                      style={{ background: hex }}
                      title={hex}
                      className={`w-5 h-5 rounded-full border-2 transition-transform ${
                        ov.accentColor.toLowerCase() === hex.toLowerCase()
                          ? 'border-amber-400 scale-110'
                          : 'border-slate-700 hover:border-slate-400'
                      }`}
                    />
                  ))}
                  <label className="relative inline-flex items-center justify-center w-5 h-5 rounded-full border border-slate-700 bg-panel cursor-pointer text-[11px] text-slate-300 font-bold overflow-hidden">
                    <input
                      type="color"
                      value={/^#[0-9a-f]{6}$/i.test(ov.accentColor) ? ov.accentColor : '#facc15'}
                      onChange={(e) => updateOverlay({ accentColor: e.target.value })}
                      className="absolute inset-0 opacity-0 cursor-pointer"
                      aria-label="Custom accent color"
                    />
                    #
                  </label>
                </div>
              </div>
            </div>

            {/* Banner Color (when Brush / Paper / Pill Box look is active) */}
            {hasBannerOrBox && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-slate-400">
                    {ov.captionLook === 'box' ? 'Box Fill Color' : 'Banner Fill Color'}
                  </span>
                  {ov.bannerColor && (
                    <button
                      type="button"
                      onClick={() => updateOverlay({ bannerColor: undefined })}
                      className="text-amber-400 hover:underline"
                    >
                      Default
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {BANNER_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => updateOverlay({ bannerColor: hex })}
                      style={{ background: hex }}
                      title={hex}
                      className={`w-5 h-5 rounded-full border-2 transition-transform ${
                        ov.bannerColor?.toLowerCase() === hex.toLowerCase()
                          ? 'border-amber-400 scale-110'
                          : 'border-slate-700 hover:border-slate-400'
                      }`}
                    />
                  ))}
                  <label className="relative inline-flex items-center justify-center w-5 h-5 rounded-full border border-slate-700 bg-panel cursor-pointer text-[11px] text-slate-300 font-bold overflow-hidden">
                    <input
                      type="color"
                      value={/^#[0-9a-f]{6}$/i.test(ov.bannerColor || '') ? ov.bannerColor! : '#ffffff'}
                      onChange={(e) => updateOverlay({ bannerColor: e.target.value })}
                      className="absolute inset-0 opacity-0 cursor-pointer"
                      aria-label="Custom banner color"
                    />
                    #
                  </label>
                </div>
              </div>
            )}

            {/* Word Highlight */}
            <label className="flex items-center justify-between p-2 rounded-lg bg-panel border border-slate-800 cursor-pointer">
              <span className="text-xs font-medium text-slate-200">Word-by-word highlight (Karaoke)</span>
              <input
                type="checkbox"
                checked={ov.wordHighlight}
                onChange={(e) => updateOverlay({ wordHighlight: e.target.checked })}
                className="h-4 w-4 accent-amber-500"
              />
            </label>

            {/* Caption Animation */}
            <div className="space-y-1">
              <span className="text-[11px] font-medium text-slate-400">Caption Animation</span>
              <div className="flex flex-wrap gap-1">
                {ANIMATIONS.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => updateOverlay({ animation: a.id })}
                    className={`px-2 py-1 text-[11px] rounded-md border font-medium ${
                      ov.animation === a.id
                        ? 'bg-amber-500/20 border-amber-500 text-amber-200 font-semibold'
                        : 'bg-panel border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Banner Sizing & Extras folded into <details> */}
            {hasBannerOrBox && (
              <details className="p-2.5 rounded-lg bg-panel border border-slate-800">
                <summary className="text-xs font-medium text-slate-200 cursor-pointer select-none flex items-center justify-between">
                  <span>Banner Sizing &amp; Extras</span>
                  <span className="text-[11px] text-slate-400 font-normal">
                    {Math.round((ov.bannerOpacity ?? defaultOpacity) * 100)}% opacity · {Math.round(ov.bannerPadding ?? defaultPad)}px pad
                  </span>
                </summary>

                <div className="pt-2.5 mt-2 border-t border-slate-800/80 space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="flex justify-between text-[11px] mb-0.5">
                        <span className="text-slate-400">Opacity</span>
                        <span className="font-mono text-slate-300">
                          {Math.round((ov.bannerOpacity ?? defaultOpacity) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label="Banner Opacity"
                        min={0.2}
                        max={1}
                        step={0.05}
                        value={ov.bannerOpacity ?? defaultOpacity}
                        onChange={(e) => updateOverlay({ bannerOpacity: parseFloat(e.target.value) })}
                        className="w-full accent-amber-500"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] mb-0.5">
                        <span className="text-slate-400">Side Padding (W)</span>
                        <span className="font-mono text-slate-300">
                          {Math.round(ov.bannerPadding ?? defaultPad)}px
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label="Banner Side Padding"
                        min={16}
                        max={140}
                        step={2}
                        value={ov.bannerPadding ?? defaultPad}
                        onChange={(e) => updateOverlay({ bannerPadding: parseInt(e.target.value, 10) })}
                        className="w-full accent-amber-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="flex justify-between text-[11px] mb-0.5">
                        <span className="text-slate-400">Min Width</span>
                        <span className="font-mono text-slate-300">
                          {ov.bannerMinWidth ? `${Math.round(ov.bannerMinWidth * 100)}%` : 'Auto'}
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label="Banner Min Width"
                        min={0}
                        max={0.95}
                        step={0.05}
                        value={ov.bannerMinWidth ?? 0}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          updateOverlay({ bannerMinWidth: v > 0 ? v : undefined });
                        }}
                        className="w-full accent-amber-500"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] mb-0.5">
                        <span className="text-slate-400">Height (Vert. Pad)</span>
                        <span className="font-mono text-slate-300">
                          {Math.round(ov.bannerPadY ?? 8)}px
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label="Banner Vertical Padding"
                        min={-6}
                        max={54}
                        step={2}
                        value={ov.bannerPadY ?? 8}
                        onChange={(e) => updateOverlay({ bannerPadY: parseInt(e.target.value, 10) })}
                        className="w-full accent-amber-500"
                      />
                    </div>
                  </div>

                  {(ov.bannerMinWidth || ov.bannerPadY !== undefined || ov.bannerPadding !== undefined || ov.bannerQuoteGap !== undefined) && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          updateOverlay({
                            bannerMinWidth: undefined,
                            bannerPadY: undefined,
                            bannerPadding: undefined,
                            bannerQuoteGap: undefined,
                          })
                        }
                        className="text-[11px] text-amber-400 hover:underline"
                      >
                        Reset banner sizing
                      </button>
                    </div>
                  )}

                  {ov.captionLook === 'box' && (
                    <div>
                      <div className="flex justify-between text-[11px] mb-0.5">
                        <span className="text-slate-400">Box Corner Radius</span>
                        <span className="font-mono text-slate-300">{ov.boxRadius ?? 18}px</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={36}
                        step={2}
                        value={ov.boxRadius ?? 18}
                        onChange={(e) => updateOverlay({ boxRadius: parseInt(e.target.value, 10) })}
                        className="w-full accent-amber-500"
                      />
                    </div>
                  )}

                  {isBrushLook(ov.captionLook) && (
                    <div className="p-2.5 rounded-lg bg-app border border-slate-800 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={showsBannerEmojis(style)}
                            onChange={(e) => updateStyle({ bannerEmojis: e.target.checked })}
                            className="accent-amber-500"
                          />
                          <span>Emoji quote above banner</span>
                        </label>
                        {style.captionBadge !== undefined && (
                          <button
                            type="button"
                            onClick={() => updateStyle({ captionBadge: undefined })}
                            className="text-[11px] text-amber-400 hover:underline"
                          >
                            Sync to gap emojis
                          </button>
                        )}
                      </div>
                      {showsBannerEmojis(style) && (
                        <>
                          <input
                            type="text"
                            value={resolveBannerBadge(style)}
                            onChange={(e) => updateStyle({ captionBadge: e.target.value })}
                            placeholder="🥺❤️‍🩹🥀🙏 (leave empty to hide)"
                            className="w-full px-2.5 py-1 text-xs bg-panel border border-slate-700 rounded-md text-ink focus:outline-none focus:border-amber-500"
                          />
                          <div className="flex flex-wrap gap-1">
                            {BANNER_EMOJI_SETS.map((set) => (
                              <button
                                key={set.label}
                                type="button"
                                onClick={() => updateStyle({ captionBadge: set.emojis })}
                                className={`px-1.5 py-0.5 text-[11px] rounded border ${
                                  resolveBannerBadge(style) === set.emojis
                                    ? 'border-amber-500 bg-amber-500/15 text-amber-200'
                                    : 'border-slate-700 bg-panel text-slate-300'
                                }`}
                              >
                                {set.label} {set.emojis}
                              </button>
                            ))}
                          </div>
                          <div>
                            <div className="flex justify-between text-[11px] mb-0.5">
                              <span className="text-slate-400">Quote Gap Above Banner</span>
                              <span className="font-mono text-slate-300">
                                {Math.round(ov.bannerQuoteGap ?? BANNER_QUOTE_GAP)}px
                              </span>
                            </div>
                            <input
                              type="range"
                              aria-label="Quote Gap Above Banner"
                              min={6}
                              max={48}
                              step={2}
                              value={ov.bannerQuoteGap ?? BANNER_QUOTE_GAP}
                              onChange={(e) => updateOverlay({ bannerQuoteGap: parseInt(e.target.value, 10) })}
                              className="w-full accent-amber-500"
                            />
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </details>
            )}
          </div>
        )}
      </div>

      {/* 3. Selective Apply Bar ("What a template changes") */}
      <div className="px-3 py-2 bg-app border border-slate-800 rounded-xl space-y-2">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setScopeOpen((v) => !v)}
            className="flex items-center gap-1.5 text-[11px] font-medium text-slate-300 hover:text-ink"
          >
            <span>When clicking a template:</span>
            <span className="px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-300 font-semibold">
              {isAllScope ? 'Applies Everything' : `Applies ${activeScopeCount}/${SCOPE_OPTIONS.length}`}
            </span>
            {scopeOpen ? <ChevronUp className="w-3 h-3 text-slate-400" /> : <ChevronDown className="w-3 h-3 text-slate-400" />}
          </button>
          {!isAllScope && (
            <button
              type="button"
              onClick={handleResetScope}
              className="text-[11px] text-amber-400 hover:underline font-medium"
            >
              Select all
            </button>
          )}
        </div>

        {scopeOpen && (
          <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-800/80">
            {SCOPE_OPTIONS.map((opt) => {
              const on = applyScope[opt.key];
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => handleToggleScope(opt.key)}
                  aria-pressed={on}
                  className={`px-2 py-1 text-[11px] rounded-lg border font-medium transition-colors ${
                    on
                      ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
                      : 'border-slate-800 bg-panel text-slate-400 line-through'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 4. Visual Template Gallery */}
      <StyleGallery
        project={project}
        currentTime={currentTime}
        onApply={(pack) => onUpdateProject(applyStylePack(project, pack, applyScope))}
        customPresets={customPresets}
        onApplyCustom={(name) => {
          const entry = customPresets[name];
          if (entry) onUpdateProject(applyCustomTemplateEntry(project, name, entry, applyScope));
        }}
        onUpdateCustom={handleUpdateExistingPreset}
        onRenameCustom={handleRenameCustomPreset}
        onDuplicateCustom={handleDuplicateCustomPreset}
        onToggleFavoriteCustom={handleToggleFavoriteCustom}
        onDeleteCustom={handleDeleteCustomPreset}
        favoritePackIds={favoritePackIds}
        onToggleFavoritePack={handleToggleFavoritePack}
      />
    </div>
  );
};

import React, { useState } from 'react';
import {
  Plus,
  Sparkles,
  Trash2,
  Type as TypeIcon,
  Wand2,
  Upload,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Move,
  Languages,
  Film,
} from 'lucide-react';
import {
  CaptionTrackId,
  CaptionsProject,
  DEFAULT_RETRO_GRADING,
  EmojiSegment,
  EmojiSuggestion,
  RetroGrading,
  StyleConfig,
} from '../types/studio';
import {
  CAPTION_TRACK_LABELS,
  activeTracksFromStyle,
  trackFontScale,
} from '../utils/translation';
import { detectSilentGapsForEmojis } from '../utils/urduSegmenter';
import { EmojiPicker } from './EmojiPicker';
import { STYLE_PACKS } from '../utils/stylePacks';
import { HandleAppearanceControls } from './HandleAppearanceControls';
import { LanguageTracksBar } from './LanguageTracksBar';
import { TitleCardControls } from './TitleCardControls';

interface StyleAndEmojiPanelProps {
  jobId: string;
  mode: 'emojis' | 'style';
  project: CaptionsProject;
  onUpdateProject: (next: CaptionsProject) => void;
  onSeek: (timeSec: number) => void;
  currentTime?: number;
}

const POPULAR_EMOJI_CLUSTERS = [
  '😭💔🥀',
  '🥺🌙💭',
  '🥀🕯️🖤',
  '🔥👑✨',
  '☕🌙🔥',
  '💔🌧️🕊️',
  '❤️🌹💕',
  '😍🥰💘',
  '🙏🤲🕌',
  '🌙✨☪️',
  '🎶🎧🎤',
  '😎🔥💯',
  '😂🤣😭',
  '🥳🎉🎊',
  '💪🦁👑',
  '🌅🕊️🌿',
  '🌃🚗🎶',
  '😢🥺🫂',
  '🖤🥀🌑',
  '🍂☕📖',
];

/** The tape effects the VHS "Amount" slider moves together. */
const VHS_FIELDS = ['scanlines', 'tapeDamage', 'tapeTracking', 'tapeNoise', 'chromaBleed', 'chromaticAberration', 'filmArtifacts', 'vignette'] as const;

/** How strong the VHS look is: 1 = the normal look (DEFAULT_RETRO_GRADING), 0 = none, up to 2. */
function vhsAmount(g: RetroGrading): number {
  const ratios = VHS_FIELDS.map((k) => (g[k] ?? 0) / DEFAULT_RETRO_GRADING[k]);
  return Math.min(2, Math.max(0, ratios.reduce((a, b) => a + b, 0) / ratios.length));
}

/** Every tape effect at the given amount of the normal look. */
function vhsAtAmount(amount: number): Partial<RetroGrading> {
  return Object.fromEntries(VHS_FIELDS.map((k) => [k, Math.min(1, Math.round(DEFAULT_RETRO_GRADING[k] * amount * 100) / 100)]));
}

export const StyleAndEmojiPanel: React.FC<StyleAndEmojiPanelProps> = ({
  jobId,
  mode,
  project,
  onUpdateProject,
  onSeek,
  currentTime,
}) => {
  const [suggestions, setSuggestions] = useState<EmojiSuggestion[]>([]);
  const [isSuggesting, setIsSuggesting] = useState(false);
  const [suggestError, setSuggestError] = useState<string | null>(null);
  const [pickerOpenId, setPickerOpenId] = useState<string | null>(null);
  const [savingDefault, setSavingDefault] = useState<'font' | 'credit' | null>(null);
  const [defaultFeedback, setDefaultFeedback] = useState<{
    font?: { msg: string; error?: boolean };
    credit?: { msg: string; error?: boolean };
  }>({});

  const saveAsDefault = async (
    target: 'font' | 'credit',
    payload: { defaultFont?: string; defaultCredit?: string },
    successMsg: string
  ) => {
    setSavingDefault(target);
    try {
      const res = await fetch('/api/app-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error('Save failed');
      setDefaultFeedback((prev) => ({ ...prev, [target]: { msg: successMsg } }));
      window.setTimeout(() => {
        setDefaultFeedback((prev) =>
          prev[target]?.msg === successMsg ? { ...prev, [target]: undefined } : prev
        );
      }, 2600);
    } catch {
      setDefaultFeedback((prev) => ({
        ...prev,
        [target]: { msg: 'Could not save default.', error: true },
      }));
    } finally {
      setSavingDefault((cur) => (cur === target ? null : cur));
    }
  };

  const updateStyle = (patch: Partial<StyleConfig>) => {
    onUpdateProject({
      ...project,
      style: {
        ...project.style,
        ...patch,
      },
    });
  };

  const updateGrading = (patch: Partial<RetroGrading>) => {
    onUpdateProject({
      ...project,
      style: {
        ...project.style,
        grading: {
          ...project.style.grading,
          ...patch,
        },
      },
    });
  };

  const handleAutoDetectGaps = () => {
    const detected = detectSilentGapsForEmojis(
      project.captions,
      project.video.duration,
      project.style.emojis
    );
    onUpdateProject({
      ...project,
      emojiSegments: detected,
    });
  };

  const handleRequestAiSuggestions = async () => {
    setIsSuggesting(true);
    setSuggestError(null);
    try {
      const res = await fetch(`/api/jobs/${jobId}/suggest-emojis`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to get suggestions');
      setSuggestions(data.suggestions || []);
    } catch (err: any) {
      setSuggestError(err?.message || 'Could not fetch AI emoji suggestions');
    } finally {
      setIsSuggesting(false);
    }
  };

  const handleAddEmojiSegment = () => {
    const nextSeg: EmojiSegment = {
      id: `em-${Date.now().toString(36).slice(-4)}`,
      start: 0.5,
      end: Math.min(project.video.duration, 4.5),
      emojis: project.style.emojis || '😭💔🥀',
      reason: 'Manual silent-gap emoji cluster',
    };
    onUpdateProject({
      ...project,
      emojiSegments: [...project.emojiSegments, nextSeg],
    });
  };

  const handleUpdateSegment = (id: string, patch: Partial<EmojiSegment>) => {
    onUpdateProject({
      ...project,
      emojiSegments: project.emojiSegments.map((s) =>
        s.id === id ? { ...s, ...patch } : s
      ),
    });
  };

  const handleDeleteSegment = (id: string) => {
    onUpdateProject({
      ...project,
      emojiSegments: project.emojiSegments.filter((s) => s.id !== id),
    });
  };

  // Load a local custom .ttf / .otf / .woff Nastaliq font into browser FontFace registry and upload to server
  const handleCustomFontUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buffer = await file.arrayBuffer();
      const fontName = file.name.replace(/\.[^.]+$/, '');
      const fontFace = new FontFace(fontName, buffer);
      await fontFace.load();
      document.fonts.add(fontFace);

      // Upload to the backend so the font is still there next time the app opens
      let customFontUrl = '';
      let customFontName = file.name;
      try {
        const formData = new FormData();
        formData.append('font', file);
        const res = await fetch('/api/fonts/upload', {
          method: 'POST',
          body: formData,
        });
        if (res.ok) {
          const data = await res.json();
          customFontUrl = data.fontUrl;
          customFontName = data.fileName;
        }
      } catch (uploadErr) {
        console.warn('Could not persist font to server, using local memory font:', uploadErr);
      }

      updateStyle({
        fontFamily: fontName,
        customFontName,
        ...(customFontUrl ? { customFontUrl } : {}),
      });
    } catch (err) {
      console.error('Failed to load custom TTF font:', err);
    }
  };

  if (mode === 'emojis') {
    return (
      <div className="p-4 space-y-5 overflow-y-auto h-full">
        {/* Default Cluster & 5 Hz Cadence Settings */}
        <div className="p-4 bg-app border border-slate-800 rounded-xl space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Emojis in quiet parts
              </h3>
              <p className="text-xs text-slate-400">
                Shown on the video while nobody is speaking.
              </p>
            </div>

            <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-200">
              <input
                type="checkbox"
                checked={project.style.emojiBlink}
                onChange={(e) => updateStyle({ emojiBlink: e.target.checked })}
                className="rounded border-slate-700 bg-slate-900 text-amber-500 focus:ring-amber-500"
              />
              Blink
            </label>
          </div>

          <div className="pt-1 space-y-3">
            <EmojiPicker
              value={project.style.emojis}
              onChange={(next) => updateStyle({ emojis: next })}
              presets={POPULAR_EMOJI_CLUSTERS}
              maxEmojis={5}
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={project.emojiSegments.length === 0 || !project.style.emojis}
                onClick={() =>
                  onUpdateProject({
                    ...project,
                    emojiSegments: project.emojiSegments.map((s) => ({
                      ...s,
                      emojis: project.style.emojis,
                    })),
                  })
                }
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-on-accent"
              >
                Use on all {project.emojiSegments.length} quiet parts
              </button>
              <span className="text-[11px] text-slate-500">
                New quiet parts get these emojis on their own.
              </span>
            </div>
          </div>
        </div>

        {/* Independent Emoji Screen Placement & Size */}
        <div className="p-4 bg-app border border-slate-800 rounded-xl space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-1.5">
                <span>📍</span> Emoji Screen Placement &amp; Size
              </h3>
              <p className="text-xs text-slate-400">
                Position and resize silent-gap emojis independently of spoken captions.
              </p>
            </div>
          </div>

          {/* Quick presets */}
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11px] font-medium text-slate-400 mr-1">Presets:</span>
            <button
              type="button"
              onClick={() => updateStyle({ emojiPosition: 0.18, emojiPositionX: 0.5 })}
              className="px-2 py-1 text-xs rounded-md bg-panel border border-slate-800 hover:bg-slate-800 text-slate-200"
            >
              Top Center
            </button>
            <button
              type="button"
              onClick={() => updateStyle({ emojiPosition: 0.5, emojiPositionX: 0.5 })}
              className="px-2 py-1 text-xs rounded-md bg-panel border border-slate-800 hover:bg-slate-800 text-slate-200"
            >
              Dead Center
            </button>
            <button
              type="button"
              onClick={() => updateStyle({ emojiPosition: 0.82, emojiPositionX: 0.5 })}
              className="px-2 py-1 text-xs rounded-md bg-panel border border-slate-800 hover:bg-slate-800 text-slate-200"
            >
              Bottom Center
            </button>
            <button
              type="button"
              onClick={() => updateStyle({ emojiPosition: undefined, emojiPositionX: undefined })}
              className="px-2 py-1 text-xs rounded-md bg-panel border border-slate-800 hover:bg-slate-800 text-slate-400"
              title="Align emojis with the caption spot"
            >
              Follow Captions
            </button>
          </div>

          <div className="space-y-3 pt-1">
            {/* Height (Y) */}
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-slate-300 font-medium">Vertical Height (Y)</span>
                <span className="font-mono tabular-nums text-slate-400">
                  {Math.round((project.style.emojiPosition ?? project.style.position) * 100)}%
                </span>
              </div>
              <input
                type="range"
                min="0.10"
                max="0.90"
                step="0.01"
                value={project.style.emojiPosition ?? project.style.position}
                onChange={(e) => updateStyle({ emojiPosition: parseFloat(e.target.value) })}
                className="w-full accent-amber-500"
                aria-label="Emoji vertical placement"
              />
              <div className="flex justify-between text-[10px] text-slate-500 mt-0.5">
                <span>Top (10%)</span>
                <span>Center (50%)</span>
                <span>Bottom (90%)</span>
              </div>
            </div>

            {/* Across (X) */}
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-slate-300 font-medium">Horizontal Position (X)</span>
                <span className="font-mono tabular-nums text-slate-400">
                  {Math.round((project.style.emojiPositionX ?? project.style.positionX ?? 0.5) * 100)}%
                </span>
              </div>
              <input
                type="range"
                min="0.10"
                max="0.90"
                step="0.01"
                value={project.style.emojiPositionX ?? project.style.positionX ?? 0.5}
                onChange={(e) => updateStyle({ emojiPositionX: parseFloat(e.target.value) })}
                className="w-full accent-amber-500"
                aria-label="Emoji horizontal placement"
              />
              <div className="flex justify-between text-[10px] text-slate-500 mt-0.5">
                <span>Left (10%)</span>
                <span>Center (50%)</span>
                <span>Right (90%)</span>
              </div>
            </div>

            {/* Size / Scale */}
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-slate-300 font-medium">Emoji Size</span>
                <span className="font-mono tabular-nums text-slate-400">
                  {Math.round((project.style.emojiScale ?? 1.0) * 100)}%
                </span>
              </div>
              <input
                type="range"
                min="0.6"
                max="2.0"
                step="0.05"
                value={project.style.emojiScale ?? 1.0}
                onChange={(e) => updateStyle({ emojiScale: parseFloat(e.target.value) })}
                className="w-full accent-amber-500"
                aria-label="Emoji size scale"
              />
              <div className="flex justify-between text-[10px] text-slate-500 mt-0.5">
                <span>Small (60%)</span>
                <span>Normal (100%)</span>
                <span>Large (200%)</span>
              </div>
            </div>
          </div>
        </div>

        {/* AI Sentiment Emoji Suggestions (Zero-Cost Gemini 3.8 Flash, Manual Override) */}
        <div className="p-4 bg-app border border-slate-800 rounded-xl space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Emoji ideas from your captions
              </h3>
              <p className="text-xs text-slate-400">
                Gemini reads your lines and suggests emojis that fit. Nothing changes until you pick one.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleAutoDetectGaps}
                className="px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Find quiet parts
              </button>

              <button
                type="button"
                disabled={isSuggesting}
                onClick={handleRequestAiSuggestions}
                className="px-3 py-1.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-on-accent rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Wand2 className="w-3.5 h-3.5" />
                {isSuggesting ? 'Reading your lines…' : 'Suggest emojis'}
              </button>
            </div>
          </div>

          {suggestError && (
            <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
              {suggestError}
            </p>
          )}

          {suggestions.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              {suggestions.map((sug, i) => (
                <div
                  key={i}
                  className="p-3 bg-panel border border-slate-800 rounded-lg flex items-start justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xl">{sug.emojis}</span>
                      <span className="font-urdu text-xs text-amber-300" dir="rtl" lang="ur">
                        {sug.sentimentUrdu}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400">{sug.explanation}</p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      updateStyle({ emojis: sug.emojis });
                      onUpdateProject({
                        ...project,
                        style: { ...project.style, emojis: sug.emojis },
                        emojiSegments: project.emojiSegments.map((seg) => ({
                          ...seg,
                          emojis: sug.emojis,
                        })),
                      });
                    }}
                    className="px-2.5 py-1 text-xs font-medium bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    Use these
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Emoji Segments Timeline List */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-300">
              Quiet parts with emojis ({project.emojiSegments.length})
            </h3>
            <button
              type="button"
              onClick={handleAddEmojiSegment}
              className="px-2.5 py-1 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg transition-colors flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
          </div>

          {project.emojiSegments.map((seg) => (
            <div
              key={seg.id}
              onClick={() => onSeek(seg.start)}
              className="p-3 bg-app border border-slate-800 hover:border-slate-700 rounded-xl flex flex-wrap items-center justify-between gap-3 cursor-pointer"
            >
              <div
                className="flex items-center gap-2"
                onClick={(e) => e.stopPropagation()}
              >
                <input
                  type="text"
                  value={seg.emojis}
                  onChange={(e) => handleUpdateSegment(seg.id, { emojis: e.target.value })}
                  className="w-24 px-2 py-1 bg-panel border border-slate-700 rounded text-base text-center"
                />
                <button
                  type="button"
                  onClick={() => setPickerOpenId((id) => (id === seg.id ? null : seg.id))}
                  className={`px-2 py-1 text-xs rounded border whitespace-nowrap ${
                    pickerOpenId === seg.id
                      ? 'bg-amber-500/20 border-amber-500/50 text-amber-200'
                      : 'bg-panel border-slate-700 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  😀 Pick
                </button>

                <div className="flex items-center gap-1 text-xs font-mono">
                  <input
                    type="number"
                    step="0.1"
                    value={seg.start}
                    onChange={(e) =>
                      handleUpdateSegment(seg.id, { start: parseFloat(e.target.value) || 0 })
                    }
                    className="w-16 px-2 py-1 bg-panel border border-slate-800 rounded text-slate-200 tabular-nums"
                  />
                  <span className="text-slate-500">to</span>
                  <input
                    type="number"
                    step="0.1"
                    value={seg.end}
                    onChange={(e) =>
                      handleUpdateSegment(seg.id, { end: parseFloat(e.target.value) || 0 })
                    }
                    className="w-16 px-2 py-1 bg-panel border border-slate-800 rounded text-slate-200 tabular-nums"
                  />
                  <span className="text-slate-500">s</span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {seg.reason && (
                  <span className="text-xs text-slate-400">{seg.reason}</span>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteSegment(seg.id);
                  }}
                  className="p-1.5 text-slate-400 hover:text-red-400 bg-slate-800/70 rounded-lg transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {pickerOpenId === seg.id && (
                <div className="w-full pt-1" onClick={(e) => e.stopPropagation()}>
                  <EmojiPicker
                    value={seg.emojis}
                    onChange={(next) => handleUpdateSegment(seg.id, { emojis: next })}
                    presets={POPULAR_EMOJI_CLUSTERS}
                    maxEmojis={5}
                    compact
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Same rule as resolveVideoRadius: a set corner radius wins, else the old roundedFrame switch (24 px)
  const cornerPx = project.video.cornerRadius ?? (project.style.roundedFrame ? 24 : 0);
  const roundedOn = cornerPx > 0;

  // mode === 'style': Typography, Nastaliq Font, Layout & Styling Studio
  const FONTS = [
    { id: 'Noto Nastaliq Urdu', name: 'Noto Nastaliq', urdu: 'نستعلیق', hint: 'Default crisp Nastaliq' },
    { id: 'Jameel Noori Nastaleeq', name: 'Jameel Noori', urdu: 'جمیل نوری', hint: 'Classic poetry style' },
    { id: 'Gulzar', name: 'Gulzar', urdu: 'گلزار', hint: 'Stylized display script' },
    { id: 'Amiri', name: 'Amiri (Quran Naskh)', urdu: 'امیری', hint: 'Quranic Naskh with full Tashkeel' },
    { id: 'Noto Sans Arabic', name: 'Modern Sans', urdu: 'جدید بولڈ', hint: 'Punchy reels & social sans' },
  ];

  return (
    <div className="p-4 space-y-4 overflow-y-auto h-full">
      {/* 1. Urdu Typography & Font Picker */}
      <div className="p-4 bg-app border border-slate-800 rounded-xl space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <TypeIcon className="w-4 h-4 text-amber-400" />
            Urdu Font &amp; Script
          </h3>
          <div className="flex flex-wrap items-center gap-1.5">
            {defaultFeedback.font && (
              <span
                role="status"
                className={`text-[11px] font-medium ${
                  defaultFeedback.font.error ? 'text-rose-300' : 'text-emerald-300'
                }`}
              >
                {defaultFeedback.font.msg}
              </span>
            )}
            <button
              type="button"
              disabled={savingDefault === 'font'}
              onClick={() =>
                void saveAsDefault(
                  'font',
                  { defaultFont: project.style.fontFamily || 'Noto Nastaliq Urdu' },
                  'Default font saved.'
                )
              }
              title="Use this font as the default for new projects"
              className="px-2.5 py-1 text-[11px] font-medium bg-panel hover:bg-slate-800 text-slate-200 border border-slate-700 rounded-lg disabled:opacity-50 transition-colors"
            >
              {savingDefault === 'font' ? 'Saving…' : 'Save as default'}
            </button>
            <label
              className="px-2.5 py-1 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg cursor-pointer flex items-center gap-1.5 transition-colors"
              title="Use your own font file (.ttf, .otf or .woff2)"
            >
              <Upload className="w-3.5 h-3.5 text-amber-400" />
              <span>Upload Font</span>
              <input type="file" accept=".ttf,.otf,.woff2" onChange={handleCustomFontUpload} className="hidden" />
            </label>
          </div>
        </div>

        {/* Font Chips */}
        <div className="grid grid-cols-2 gap-2">
          {FONTS.map((font) => {
            const isSelected = project.style.fontFamily === font.id;
            return (
              <button
                key={font.id}
                type="button"
                onClick={() => updateStyle({ fontFamily: font.id })}
                className={`p-2.5 rounded-lg border text-left transition-all ${
                  isSelected
                    ? 'border-amber-400 bg-amber-500/10 ring-1 ring-amber-400/40 shadow-sm'
                    : 'border-slate-800 bg-panel hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-100">{font.name}</span>
                  <span
                    className="text-lg text-amber-300 font-bold leading-none"
                    dir="rtl"
                    lang="ur"
                    style={{ fontFamily: `"${font.id}", "Noto Nastaliq Urdu", serif` }}
                  >
                    {font.urdu}
                  </span>
                </div>
                <p className="text-[10px] text-slate-400 mt-1 truncate">{font.hint}</p>
              </button>
            );
          })}

          {project.style.customFontName && (
            <button
              type="button"
              onClick={() => updateStyle({ fontFamily: project.style.customFontName })}
              className={`p-2.5 rounded-lg border text-left transition-all ${
                project.style.fontFamily === project.style.customFontName
                  ? 'border-amber-400 bg-amber-500/10 ring-1 ring-amber-400/40 shadow-sm'
                  : 'border-slate-800 bg-panel hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-amber-200 truncate">
                  {project.style.customFontName}
                </span>
                <span className="text-[9px] bg-amber-500/20 text-amber-300 px-1.5 py-0.5 rounded font-medium">
                  Custom
                </span>
              </div>
              <p className="text-[10px] text-slate-400 mt-1 truncate">User uploaded font</p>
            </button>
          )}
        </div>

        {/* Live Font Sample Preview */}
        <div className="p-3 bg-panel/70 border border-slate-800/80 rounded-lg space-y-1">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Font Preview</span>
            <span className="font-medium text-amber-400">{project.style.fontFamily || 'Noto Nastaliq Urdu'}</span>
          </div>
          <p
            className="text-xl text-center py-2 text-slate-100 font-medium"
            dir="rtl"
            lang="ur"
            style={{ fontFamily: `"${project.style.fontFamily || 'Noto Nastaliq Urdu'}", "Noto Nastaliq Urdu", serif` }}
          >
            یہ ایک خوبصورت اردو کیپشن کا نمونہ ہے
          </p>
        </div>

        {/* Font Scale / Size */}
        <div className="space-y-2 pt-1 border-t border-slate-800/80">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-300">Caption Font Scale</span>
            <span className="font-mono tabular-nums text-amber-300 font-bold bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
              {Math.round((project.style.fontScale ?? 1) * 100)}%
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {[
              { label: 'Small', scale: 0.85 },
              { label: 'Normal', scale: 1.0 },
              { label: 'Large', scale: 1.2 },
              { label: 'Hero', scale: 1.4 },
            ].map((preset) => {
              const active = Math.abs((project.style.fontScale ?? 1) - preset.scale) < 0.05;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => updateStyle({ fontScale: preset.scale })}
                  className={`py-1 text-xs rounded-lg border font-medium transition-colors ${
                    active
                      ? 'bg-amber-500 text-on-accent border-amber-400 font-semibold'
                      : 'bg-panel border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
          <input
            id="caption-size"
            type="range"
            min="0.70"
            max="1.60"
            step="0.05"
            value={project.style.fontScale ?? 1}
            onChange={(e) => updateStyle({ fontScale: parseFloat(e.target.value) })}
            className="w-full accent-amber-500"
            aria-label="Caption font scale"
          />
        </div>

        {/* Per-Language Size Multipliers */}
        {(() => {
          const tracks = activeTracksFromStyle(project.style, project.captions);
          const hasCustom = Object.values(project.style.trackScales ?? {}).some(
            (v) => typeof v === 'number' && Math.abs(v - 1) > 0.01
          );
          const setTrackScale = (track: CaptionTrackId, val: number) => {
            const next = { ...(project.style.trackScales ?? {}), [track]: val };
            if (Math.abs(val - 1) < 0.01) delete next[track];
            updateStyle({ trackScales: Object.keys(next).length > 0 ? next : undefined });
          };
          return (
            <div className="space-y-2 pt-2 border-t border-slate-800/80">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-300">Individual Language Sizes</span>
                {hasCustom && (
                  <button
                    type="button"
                    onClick={() => updateStyle({ trackScales: undefined })}
                    className="text-[11px] text-amber-400 hover:underline"
                  >
                    Reset all
                  </button>
                )}
              </div>
              <div className="space-y-2">
                {tracks.map((track) => {
                  const label =
                    track === 'other' && project.style.translationLanguage
                      ? project.style.translationLanguage
                      : CAPTION_TRACK_LABELS[track].label;
                  const val = trackFontScale(project.style, track);
                  return (
                    <div key={track} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-300 font-medium">{label}</span>
                        <span className="font-mono tabular-nums text-slate-400">
                          {Math.round(val * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.5}
                        max={2.0}
                        step={0.05}
                        value={val}
                        onChange={(e) => setTrackScale(track, parseFloat(e.target.value))}
                        aria-label={`${label} font size`}
                        className="w-full accent-amber-500 cursor-pointer"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}
      </div>

      {/* 2. Position & Alignment */}
      <div className="p-4 bg-app border border-slate-800 rounded-xl space-y-3.5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <Move className="w-4 h-4 text-amber-400" />
            Position &amp; Alignment
          </h3>
          <span className="text-[11px] text-slate-400">Interactive stage positioning</span>
        </div>

        {/* Quick Position Presets */}
        <div className="space-y-1.5">
          <span className="text-xs font-medium text-slate-300">Vertical Quick Placement</span>
          <div className="grid grid-cols-4 gap-1.5">
            {[
              { label: 'Top (18%)', pos: 0.18 },
              { label: 'Center (50%)', pos: 0.50 },
              { label: 'Bottom (78%)', pos: 0.78 },
            ].map((p) => {
              const active = Math.abs((project.style.position ?? 0.6) - p.pos) < 0.05;
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => updateStyle({ position: p.pos, positionLocked: true })}
                  className={`py-1.5 text-xs rounded-lg border font-medium transition-colors ${
                    active
                      ? 'bg-amber-500 text-on-accent border-amber-400 font-semibold'
                      : 'bg-panel border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() =>
                updateStyle({
                  positionLocked: false,
                  positionX: 0.5,
                  position: STYLE_PACKS.find((p) => p.id === project.style.preset)?.style.position ?? 0.58,
                })
              }
              className="py-1.5 text-xs rounded-lg border border-slate-800 bg-panel text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
              title="Reset to template default position"
            >
              Reset
            </button>
          </div>
        </div>

        {/* Vertical Slider */}
        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="text-slate-300 font-medium">Vertical Height (Y)</span>
            <span className="font-mono tabular-nums text-slate-400">
              {Math.round((project.style.position ?? 0.58) * 100)}%
            </span>
          </div>
          <input
            type="range"
            min="0.10"
            max="0.90"
            step="0.01"
            value={project.style.position ?? 0.58}
            onChange={(e) => updateStyle({ position: parseFloat(e.target.value), positionLocked: true })}
            className="w-full accent-amber-500"
            aria-label="Vertical height position"
          />
        </div>

        {/* Horizontal Alignment */}
        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="text-slate-300 font-medium">Horizontal Position (X)</span>
            <span className="font-mono tabular-nums text-slate-400">
              {Math.round((project.style.positionX ?? 0.5) * 100)}%
            </span>
          </div>
          <div className="flex items-center gap-1.5 mb-1.5">
            <button
              type="button"
              onClick={() => updateStyle({ positionX: 0.25, positionLocked: true })}
              className={`flex-1 py-1 text-xs rounded border transition-colors flex items-center justify-center gap-1 ${
                Math.abs((project.style.positionX ?? 0.5) - 0.25) < 0.05
                  ? 'bg-amber-500 text-on-accent border-amber-400 font-semibold'
                  : 'bg-panel border-slate-800 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <AlignLeft className="w-3 h-3" /> Left
            </button>
            <button
              type="button"
              onClick={() => updateStyle({ positionX: 0.50, positionLocked: true })}
              className={`flex-1 py-1 text-xs rounded border transition-colors flex items-center justify-center gap-1 ${
                Math.abs((project.style.positionX ?? 0.5) - 0.50) < 0.05
                  ? 'bg-amber-500 text-on-accent border-amber-400 font-semibold'
                  : 'bg-panel border-slate-800 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <AlignCenter className="w-3 h-3" /> Center
            </button>
            <button
              type="button"
              onClick={() => updateStyle({ positionX: 0.75, positionLocked: true })}
              className={`flex-1 py-1 text-xs rounded border transition-colors flex items-center justify-center gap-1 ${
                Math.abs((project.style.positionX ?? 0.5) - 0.75) < 0.05
                  ? 'bg-amber-500 text-on-accent border-amber-400 font-semibold'
                  : 'bg-panel border-slate-800 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <AlignRight className="w-3 h-3" /> Right
            </button>
          </div>
          <input
            type="range"
            min="0.10"
            max="0.90"
            step="0.01"
            value={project.style.positionX ?? 0.5}
            onChange={(e) => updateStyle({ positionX: parseFloat(e.target.value), positionLocked: true })}
            className="w-full accent-amber-500"
            aria-label="Horizontal position"
          />
        </div>
      </div>

      {/* 3. Opening Title Card */}
      <TitleCardControls project={project} onUpdateProject={onUpdateProject} onSeek={onSeek} />

      {/* 4. Brand Logo Upload & Placement */}
      <div className="p-4 bg-app border border-slate-800 rounded-xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Upload className="w-4 h-4 text-amber-400" />
              Brand Logo
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Upload a PNG/SVG/JPG logo and drag it anywhere on the video
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <label className="px-2.5 py-1 text-xs font-medium bg-amber-500 hover:bg-amber-400 text-on-accent rounded-lg cursor-pointer flex items-center gap-1.5 transition-colors font-semibold">
              <Upload className="w-3.5 h-3.5" />
              <span>{project.style.logoUrl ? 'Replace Logo' : 'Upload Logo'}</span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => {
                    if (typeof reader.result === 'string') {
                      updateStyle({
                        logoUrl: reader.result,
                        logoX: project.style.logoX ?? 0.15,
                        logoY: project.style.logoY ?? 0.1,
                        logoScale: project.style.logoScale ?? 1,
                        logoOpacity: project.style.logoOpacity ?? 1,
                      });
                    }
                  };
                  reader.readAsDataURL(file);
                  e.target.value = '';
                }}
              />
            </label>
            {project.style.logoUrl && (
              <button
                type="button"
                onClick={() => updateStyle({ logoUrl: undefined })}
                className="px-2 py-1 text-xs font-medium bg-panel hover:bg-rose-500/15 text-slate-300 hover:text-rose-300 border border-slate-700 rounded-lg transition-colors flex items-center gap-1"
                title="Remove logo"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove</span>
              </button>
            )}
          </div>
        </div>

        {project.style.logoUrl && (
          <div className="pt-2.5 space-y-3 border-t border-slate-800/80">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-lg bg-panel border border-slate-800 flex items-center justify-center p-1.5 shrink-0 overflow-hidden">
                <img src={project.style.logoUrl} alt="Uploaded logo" className="max-w-full max-h-full object-contain" />
              </div>
              <div className="flex-1 grid grid-cols-2 gap-3">
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-400">Size</span>
                    <span className="font-mono text-amber-300">{Math.round((project.style.logoScale ?? 1) * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={2.5}
                    step={0.05}
                    value={project.style.logoScale ?? 1}
                    onChange={(e) => updateStyle({ logoScale: parseFloat(e.target.value) })}
                    aria-label="Logo size"
                    className="w-full accent-amber-500"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-400">Opacity</span>
                    <span className="font-mono text-amber-300">{Math.round((project.style.logoOpacity ?? 1) * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={project.style.logoOpacity ?? 1}
                    onChange={(e) => updateStyle({ logoOpacity: parseFloat(e.target.value) })}
                    aria-label="Logo opacity"
                    className="w-full accent-amber-500"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block text-[11px] text-slate-400">Quick placement (or drag directly on video)</span>
              <div className="grid grid-cols-4 gap-1.5">
                {[
                  { label: 'Top Left', x: 0.14, y: 0.1 },
                  { label: 'Top Right', x: 0.86, y: 0.1 },
                  { label: 'Bot Left', x: 0.14, y: 0.9 },
                  { label: 'Bot Right', x: 0.86, y: 0.9 },
                ].map((spot) => {
                  const active =
                    Math.abs((project.style.logoX ?? 0.15) - spot.x) < 0.06 &&
                    Math.abs((project.style.logoY ?? 0.1) - spot.y) < 0.06;
                  return (
                    <button
                      key={spot.label}
                      type="button"
                      onClick={() => updateStyle({ logoX: spot.x, logoY: spot.y })}
                      className={`py-1 text-[11px] rounded-md border font-medium transition-colors ${
                        active
                          ? 'bg-amber-500 text-on-accent border-amber-400 font-semibold'
                          : 'bg-panel border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      {spot.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 5. Creator Branding / Watermark */}
      <div className="p-4 bg-app border border-slate-800 rounded-xl space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-400" />
            Creator Watermark &amp; Handle
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            {project.style.credit && (
              <span className="text-[10px] text-amber-300 font-semibold bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                Active on stage
              </span>
            )}
            {defaultFeedback.credit && (
              <span
                role="status"
                className={`text-[11px] font-medium ${
                  defaultFeedback.credit.error ? 'text-rose-300' : 'text-emerald-300'
                }`}
              >
                {defaultFeedback.credit.msg}
              </span>
            )}
            <button
              type="button"
              disabled={savingDefault === 'credit'}
              onClick={() =>
                void saveAsDefault(
                  'credit',
                  { defaultCredit: project.style.credit ?? '' },
                  'Default handle saved.'
                )
              }
              title="Use this handle as the default for new projects"
              className="px-2.5 py-1 text-[11px] font-medium bg-panel hover:bg-slate-800 text-slate-200 border border-slate-700 rounded-lg disabled:opacity-50 transition-colors"
            >
              {savingDefault === 'credit' ? 'Saving…' : 'Save as default'}
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="credit-line" className="block text-xs font-medium text-slate-300">
            Handle / Signature Bar
          </label>
          <div className="relative">
            <input
              id="credit-line"
              type="text"
              value={project.style.credit ?? ''}
              onChange={(e) => updateStyle({ credit: e.target.value })}
              placeholder="@yourhandle or ✨ REELS • @URDUSTUDIO ✨"
              className="w-full px-3 py-2 text-xs bg-panel border border-slate-800 rounded-lg text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-500"
            />
            {project.style.credit && (
              <button
                type="button"
                onClick={() => updateStyle({ credit: '' })}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 text-xs px-1"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {/* Independent Handle Font, Size, Color & Watermark Placement */}
        <HandleAppearanceControls
          style={project.style}
          look={project.style.overlay?.captionLook}
          onUpdateStyle={updateStyle}
          compact
        />
      </div>

      {/* 4. Subtitles & Visual Extras */}
      <div className="p-4 bg-app border border-slate-800 rounded-xl space-y-3">
        <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
          <Languages className="w-4 h-4 text-amber-400" />
          Subtitles &amp; Visual Accents
        </h3>

        <div className="space-y-2">
          <div className="p-2.5 bg-panel border border-slate-800 rounded-lg space-y-2">
            <div>
              <span className="block text-xs font-semibold text-slate-200">Caption Languages</span>
              <span className="block text-[11px] text-slate-400">
                Switch between Arabic, Urdu, and English combinations non-destructively
              </span>
            </div>
            <LanguageTracksBar project={project} onUpdateStyle={updateStyle} compact />
          </div>

          <label className="flex items-center justify-between p-2.5 bg-panel border border-slate-800 rounded-lg cursor-pointer hover:border-slate-700 transition-colors">
            <div>
              <span className="block text-xs font-semibold text-slate-200">“PLAY ▶” retro label</span>
              <span className="block text-[11px] text-slate-400">
                Small vintage camcorder play indicator in the top-right corner
              </span>
            </div>
            <input
              type="checkbox"
              checked={!!project.style.playLabel}
              onChange={(e) => updateStyle({ playLabel: e.target.checked })}
              className="h-4 w-4 rounded border-slate-700 bg-slate-900 text-amber-500 focus:ring-amber-500"
            />
          </label>

          <div className="p-2.5 bg-panel border border-slate-800 rounded-lg space-y-2">
            <label className="flex items-center justify-between cursor-pointer">
              <div>
                <span className="block text-xs font-semibold text-slate-200">Rounded video corners</span>
                <span className="block text-[11px] text-slate-400">
                  Smooth rounded corners for the video frame
                </span>
              </div>
              <input
                type="checkbox"
                checked={roundedOn}
                onChange={(e) => {
                  const on = e.target.checked;
                  onUpdateProject({
                    ...project,
                    style: { ...project.style, roundedFrame: on },
                    video: { ...project.video, cornerRadius: on ? 28 : 0 },
                  });
                }}
                className="h-4 w-4 rounded border-slate-700 bg-slate-900 text-amber-500 focus:ring-amber-500"
              />
            </label>
            {roundedOn && (
              <div className="pt-2 border-t border-slate-800/80">
                <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                  <span>Corner radius</span>
                  <span className="font-mono text-slate-300">
                    {cornerPx}px
                  </span>
                </div>
                <input
                  type="range"
                  min="4"
                  max="60"
                  step="2"
                  value={cornerPx}
                  onChange={(e) => {
                    const r = parseInt(e.target.value, 10);
                    onUpdateProject({
                      ...project,
                      style: { ...project.style, roundedFrame: r > 0 },
                      video: { ...project.video, cornerRadius: r },
                    });
                  }}
                  className="w-full accent-amber-500"
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 5. Vintage VHS & CRT Atmosphere */}
      <div className="p-4 bg-app border border-slate-800 rounded-xl space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Film className="w-4 h-4 text-amber-400" />
              Vintage VHS &amp; CRT Look
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Retro tape lines, scanlines, color bleed, and noise.
            </p>
          </div>
          <input
            type="checkbox"
            checked={!!project.style.retro}
            onChange={(e) => {
              const on = e.target.checked;
              if (on && vhsAmount(project.style.grading) < 0.05) {
                updateStyle({ retro: true, grading: { ...project.style.grading, ...vhsAtAmount(1) } });
              } else {
                updateStyle({ retro: on });
              }
            }}
            className="h-4 w-4 shrink-0 rounded border-slate-700 bg-slate-900 text-amber-500"
          />
        </div>

        {project.style.retro && (
          <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-300">VHS Intensity</span>
              <span className="font-mono tabular-nums text-amber-300 font-semibold">
                {Math.round(vhsAmount(project.style.grading) * 100)}%
              </span>
            </div>
            <input
              id="vhs-amount"
              type="range"
              min="0.1"
              max="2"
              step="0.05"
              value={Math.max(0.1, vhsAmount(project.style.grading))}
              onChange={(e) => updateGrading(vhsAtAmount(parseFloat(e.target.value)))}
              className="w-full accent-amber-500"
              aria-label="VHS effect amount"
            />
          </div>
        )}

        <p className="text-[11px] text-slate-500 bg-slate-900/60 p-2.5 rounded-lg border border-slate-800/80">
          💡 <strong className="text-slate-300">Effects Tip:</strong> For advanced color grading, 35mm film grain, glowing particles, and cinema letterbox bars, head to the <span className="text-amber-400 font-semibold">Effects</span> tab!
        </p>
      </div>
    </div>
  );
};

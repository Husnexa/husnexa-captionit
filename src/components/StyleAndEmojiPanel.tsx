import React, { useState } from 'react';
import {
  Sparkles,
  Plus,
  Trash2,
  Sliders,
  Type as TypeIcon,
  Wand2,
  Upload,
  BookmarkPlus,
} from 'lucide-react';
import {
  ASPECT_DIMENSIONS,
  AspectRatioPreset,
  CaptionsProject,
  DEFAULT_RETRO_GRADING,
  EmojiSegment,
  EmojiSuggestion,
  RetroGrading,
  StyleConfig,
} from '../types/studio';
import { detectSilentGapsForEmojis } from '../utils/urduSegmenter';
import { EmojiPicker } from './EmojiPicker';
import { StyleGallery } from './StyleGallery';
import { applyStylePack, applyCustomPreset, STYLE_PACKS } from '../utils/stylePacks';

interface StyleAndEmojiPanelProps {
  jobId: string;
  mode: 'emojis' | 'style';
  project: CaptionsProject;
  onUpdateProject: (next: CaptionsProject) => void;
  onSeek: (timeSec: number) => void;
  /** Where the playhead is: the previews use the picture from here when the panel opens. */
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
  const [customPresets, setCustomPresets] = useState<Record<string, StyleConfig>>(() => {
    try {
      const saved = localStorage.getItem('ucs_custom_presets');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });
  const [newPresetName, setNewPresetName] = useState('');
  const [pickerOpenId, setPickerOpenId] = useState<string | null>(null);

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

  const handleAspectChange = (aspect: AspectRatioPreset) => {
    const dims =
      aspect === 'original'
        ? {
            width: project.video.nativeWidth || 1280,
            height: project.video.nativeHeight || 720,
          }
        : ASPECT_DIMENSIONS[aspect];
    onUpdateProject({
      ...project,
      video: {
        ...project.video,
        aspect,
        width: dims.width,
        height: dims.height,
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

  const handleSaveCustomPreset = () => {
    const clean = newPresetName.trim();
    if (!clean) return;
    const next = {
      ...customPresets,
      [clean]: project.style,
    };
    setCustomPresets(next);
    try {
      localStorage.setItem('ucs_custom_presets', JSON.stringify(next));
    } catch {}
    setNewPresetName('');
  };

  const handleDeleteCustomPreset = (name: string) => {
    const next = { ...customPresets };
    delete next[name];
    setCustomPresets(next);
    try {
      localStorage.setItem('ucs_custom_presets', JSON.stringify(next));
    } catch {}
  };

  if (mode === 'emojis') {
    return (
      <div className="p-4 space-y-5 overflow-y-auto h-full">
        {/* Default Cluster & 5 Hz Cadence Settings */}
        <div className="p-4 bg-app border border-slate-800 rounded-xl space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                5 Hz Emoji Blink Cluster (Silent Intervals)
              </h3>
              <p className="text-xs text-slate-400">
                Verified 30fps cadence: 0.2s cycle = 0.1s ON (100%) · 0.033s (70%) · 0.067s OFF (0%)
              </p>
            </div>

            <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-200">
              <input
                type="checkbox"
                checked={project.style.emojiBlink}
                onChange={(e) => updateStyle({ emojiBlink: e.target.checked })}
                className="rounded border-slate-700 bg-slate-900 text-amber-500 focus:ring-amber-500"
              />
              Enable 5 Hz Blink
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
                Use this on all {project.emojiSegments.length} emoji gaps
              </button>
              <span className="text-[11px] text-slate-500">
                New gaps use your pick automatically. This button also changes the gaps already on the timeline.
              </span>
            </div>
          </div>
        </div>

        {/* AI Sentiment Emoji Suggestions (Zero-Cost Gemini 3.8 Flash, Manual Override) */}
        <div className="p-4 bg-app border border-slate-800 rounded-xl space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                AI Poetic Sentiment Emoji Suggestions
              </h3>
              <p className="text-xs text-slate-400">
                Analyzes your Urdu lines and suggests 3-emoji clusters. Never auto-applied silently.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleAutoDetectGaps}
                className="px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Auto-Find Silent Gaps
              </button>

              <button
                type="button"
                disabled={isSuggesting}
                onClick={handleRequestAiSuggestions}
                className="px-3 py-1.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-on-accent rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Wand2 className="w-3.5 h-3.5" />
                {isSuggesting ? 'Analyzing Urdu Verse...' : 'Suggest Emoji Clusters'}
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
                    Apply Cluster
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
              Active Emoji Segments ({project.emojiSegments.length})
            </h3>
            <button
              type="button"
              onClick={handleAddEmojiSegment}
              className="px-2.5 py-1 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg transition-colors flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Segment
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

  // Style, Nastaliq Font & Retro VHS Sliders View
  return (
    <div className="p-4 space-y-5 overflow-y-auto h-full">
      {/* Style Presets & Custom Save */}
      <div className="p-4 bg-app border border-slate-800 rounded-xl space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <Sliders className="w-4 h-4 text-amber-400" />
            Styles & Aspect Ratio
          </h3>
        </div>

        <StyleGallery
          project={project}
          currentTime={currentTime ?? 0}
          onApply={(pack) => onUpdateProject(applyStylePack(project, pack))}
          customPresets={customPresets}
          onApplyCustom={(name) => onUpdateProject(applyCustomPreset(project, customPresets[name]))}
          onDeleteCustom={handleDeleteCustomPreset}
        />

        {/* Aspect Ratio Selector */}
        <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-300">Target Aspect Ratio:</span>
          <div className="flex flex-wrap items-center gap-1.5">
            {(Object.keys(ASPECT_DIMENSIONS) as AspectRatioPreset[]).map((ar) => (
              <button
                key={ar}
                type="button"
                onClick={() => handleAspectChange(ar)}
                className={`px-3 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  project.video.aspect === ar
                    ? 'bg-amber-500 text-on-accent border-amber-400 font-semibold'
                    : 'bg-panel text-slate-300 border-slate-800 hover:border-slate-700'
                }`}
              >
                {ASPECT_DIMENSIONS[ar].label}
              </button>
            ))}
          </div>
        </div>

        {/* Save / Load Custom User Preset */}
        <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={newPresetName}
            onChange={(e) => setNewPresetName(e.target.value)}
            placeholder="Save current style as preset..."
            className="flex-1 min-w-[180px] px-3 py-1.5 text-xs bg-panel border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-amber-500"
          />
          <button
            type="button"
            onClick={handleSaveCustomPreset}
            className="px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <BookmarkPlus className="w-3.5 h-3.5 text-amber-400" />
            Save Preset
          </button>
        </div>
      </div>

      {/* Text: font, size, the name line, caption spot and two small extras */}
      <div className="p-4 bg-app border border-slate-800 rounded-xl space-y-4">
        <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
          <TypeIcon className="w-4 h-4 text-amber-400" />
          Text
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="caption-font" className="block text-xs font-medium text-slate-300">Font</label>
            <div className="flex items-center gap-2">
              <select
                id="caption-font"
                value={project.style.fontFamily}
                onChange={(e) => updateStyle({ fontFamily: e.target.value })}
                className="min-w-0 flex-1 px-3 py-2 text-xs bg-panel border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-amber-500"
              >
                <option value="Noto Nastaliq Urdu">Noto Nastaliq</option>
                <option value="Jameel Noori Nastaleeq">Jameel Noori (if installed)</option>
                {project.style.customFontName && (
                  <option value={project.style.fontFamily}>{project.style.customFontName}</option>
                )}
              </select>
              <label
                className="px-2.5 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0"
                title="Use your own font file (.ttf, .otf or .woff2)"
              >
                <Upload className="w-3.5 h-3.5 text-amber-400" />
                Add font
                <input type="file" accept=".ttf,.otf,.woff2" onChange={handleCustomFontUpload} className="hidden" />
              </label>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="caption-size" className="font-medium text-slate-300">Size</label>
              <span className="font-mono tabular-nums text-slate-400">{Math.round((project.style.fontScale ?? 1) * 100)}%</span>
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
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="credit-line" className="block text-xs font-medium text-slate-300">Your name on the video</label>
            <input
              id="credit-line"
              type="text"
              value={project.style.credit}
              onChange={(e) => updateStyle({ credit: e.target.value })}
              placeholder="@yourname (leave empty for none)"
              className="w-full px-3 py-2 text-xs bg-panel border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-amber-500"
            />
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-300">Position</span>
            <p className="text-[11px] leading-relaxed text-slate-500">
              Drag the captions or your name on the video to move them.
            </p>
            {(project.style.positionLocked ||
              project.style.creditX !== undefined ||
              project.style.creditY !== undefined) && (
              <div className="flex flex-wrap gap-1.5">
                {project.style.positionLocked && (
                  <button
                    type="button"
                    onClick={() =>
                      updateStyle({
                        positionLocked: false,
                        positionX: 0.5,
                        position: STYLE_PACKS.find((p) => p.id === project.style.preset)?.style.position ?? 0.58,
                      })
                    }
                    className="px-2 py-0.5 text-[11px] rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800"
                    title="Put the captions back where the chosen style places them"
                  >
                    Reset captions
                  </button>
                )}
                {(project.style.creditX !== undefined || project.style.creditY !== undefined) && (
                  <button
                    type="button"
                    onClick={() => updateStyle({ creditX: undefined, creditY: undefined })}
                    className="px-2 py-0.5 text-[11px] rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800"
                    title="Put your name back at the bottom centre"
                  >
                    Reset name
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-slate-800 pt-3">
          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer" title="A small “PLAY ▶” label in the top-right corner">
            <input
              type="checkbox"
              checked={project.style.playLabel}
              onChange={(e) => updateStyle({ playLabel: e.target.checked })}
              className="rounded border-slate-700 bg-slate-900 text-amber-500"
            />
            “PLAY ▶” label
          </label>
          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer" title="A thin black frame with rounded corners around the video">
            <input
              type="checkbox"
              checked={project.style.roundedFrame}
              onChange={(e) => updateStyle({ roundedFrame: e.target.checked })}
              className="rounded border-slate-700 bg-slate-900 text-amber-500"
            />
            Rounded corners
          </label>
        </div>
      </div>

      {/* Old VHS tape look: one switch and one amount (all the tape effects move together) */}
      <div className="p-4 bg-app border border-slate-800 rounded-xl space-y-3">
        <label className="flex items-center justify-between gap-3 cursor-pointer">
          <span>
            <span className="block text-sm font-semibold text-slate-100">Old VHS tape look</span>
            <span className="block text-xs text-slate-400">Lines, colour bleed and noise, like an old video tape.</span>
          </span>
          <input
            type="checkbox"
            checked={project.style.retro}
            onChange={(e) => {
              const on = e.target.checked;
              // Styles without VHS keep every effect at 0; switching it on then starts from the normal amount
              if (on && vhsAmount(project.style.grading) < 0.05) updateStyle({ retro: true, grading: { ...project.style.grading, ...vhsAtAmount(1) } });
              else updateStyle({ retro: on });
            }}
            className="h-4 w-4 shrink-0 rounded border-slate-700 bg-slate-900 text-amber-500"
          />
        </label>

        {project.style.retro && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="vhs-amount" className="font-medium text-slate-300">Amount</label>
              <span className="font-mono tabular-nums text-slate-400">{Math.round(vhsAmount(project.style.grading) * 100)}%</span>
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
            />
          </div>
        )}
      </div>
    </div>
  );
};

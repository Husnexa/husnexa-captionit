import React from 'react';
import { Check, Loader2, Sparkles } from 'lucide-react';
import type { CaptionTrackId, CaptionsProject, StyleConfig } from '../types/studio';
import {
  CAPTION_TRACK_LABELS,
  CAPTION_TRACK_PRESETS,
  activeTracksFromStyle,
  hasTrackText,
  inferSourceTrack,
  languageNameForTrack,
  normalizeTrackList,
  sameTrackOrder,
  stylePatchForTracks,
} from '../utils/translation';

interface LanguageTracksBarProps {
  project: CaptionsProject;
  onUpdateStyle: (patch: Partial<StyleConfig>) => void;
  onRequestTranslate?: (targetLanguage: string, desiredTracks: CaptionTrackId[]) => void;
  isTranslating?: boolean;
  translatingLabel?: string | null;
  compact?: boolean;
}

const CORE_TRACKS: CaptionTrackId[] = ['ar', 'ur', 'en'];

/**
 * Instant non-destructive language layer switcher: lets the creator toggle Arabic / Urdu / English
 * individually or pick a 1-click preset (e.g. Arabic only, Ar+Ur, Ar+En, All 3, Ur+En).
 */
export const LanguageTracksBar: React.FC<LanguageTracksBarProps> = ({
  project,
  onUpdateStyle,
  onRequestTranslate,
  isTranslating = false,
  translatingLabel = null,
  compact = false,
}) => {
  const { style, captions } = project;
  const sourceTrack = inferSourceTrack(style, captions);
  const activeTracks = activeTracksFromStyle(style, captions);
  const hasArabic = sourceTrack === 'ar' || hasTrackText(captions, 'ar', style, sourceTrack);
  const hasOther = hasTrackText(captions, 'other', style, sourceTrack);

  const visibleTrackButtons: CaptionTrackId[] = hasOther
    ? [...CORE_TRACKS, 'other']
    : CORE_TRACKS;

  const applyTracks = (wanted: CaptionTrackId[]) => {
    const normalized = normalizeTrackList(wanted) ?? [sourceTrack];
    const missing = normalized.find((t) => {
      if (t === sourceTrack || captions.length === 0) return false;
      return !hasTrackText(captions, t, style, sourceTrack);
    });
    if (missing && onRequestTranslate) {
      const lang = languageNameForTrack(missing, style.translationLanguage || 'English');
      onRequestTranslate(lang, normalized);
      return;
    }
    onUpdateStyle(stylePatchForTracks(style, normalized, captions));
  };

  const toggleSingleTrack = (track: CaptionTrackId) => {
    const isOn = activeTracks.includes(track);
    if (isOn) {
      if (activeTracks.length <= 1) return;
      applyTracks(activeTracks.filter((t) => t !== track));
    } else {
      applyTracks([...activeTracks, track]);
    }
  };

  // Show Arabic presets when Arabic is available (or in Templates before transcribing);
  // always include Urdu + English, Urdu only, English only so creators can switch anytime.
  const presets = CAPTION_TRACK_PRESETS.filter((p) => {
    if (captions.length === 0 || hasArabic) return true;
    return !p.tracks.includes('ar');
  });

  const missingActive = activeTracks.filter(
    (t) => captions.length > 0 && t !== sourceTrack && !hasTrackText(captions, t, style, sourceTrack)
  );

  return (
    <div className={compact ? 'space-y-2' : 'space-y-1.5'}>
      <div className="flex flex-wrap items-center gap-1">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 mr-0.5">
          Tracks
        </span>
        {visibleTrackButtons.map((track) => {
          const info = CAPTION_TRACK_LABELS[track];
          const on = activeTracks.includes(track);
          const ready = captions.length === 0 || hasTrackText(captions, track, style, sourceTrack);
          const isOtherLang = track === 'other' && style.translationLanguage ? style.translationLanguage : info.label;
          return (
            <button
              key={track}
              type="button"
              disabled={isTranslating}
              onClick={() => toggleSingleTrack(track)}
              aria-pressed={on}
              title={
                ready
                  ? `${on ? 'Hide' : 'Show'} ${isOtherLang} line`
                  : `${onRequestTranslate ? 'Generate & show' : 'Show'} ${isOtherLang} line`
              }
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                on
                  ? 'border-amber-500 bg-amber-500/20 text-amber-200 font-semibold'
                  : ready
                    ? 'border-slate-700 bg-app text-slate-300 hover:border-slate-500'
                    : 'border-dashed border-slate-700 bg-app/70 text-slate-400 hover:border-amber-500/50 hover:text-amber-300'
              }`}
            >
              {on ? <Check className="w-2.5 h-2.5 text-amber-400" /> : null}
              <span>{compact ? isOtherLang : info.short}</span>
              {!ready && onRequestTranslate && !on && (
                <Sparkles className="w-2.5 h-2.5 text-amber-400/80" />
              )}
            </button>
          );
        })}

        {isTranslating && (
          <span className="inline-flex items-center gap-1 text-[10px] text-amber-300 ml-1">
            <Loader2 className="w-3 h-3 animate-spin" />
            {translatingLabel || 'Translating…'}
          </span>
        )}
      </div>

      <div className="flex flex-wrap gap-1">
        {presets.map((preset) => {
          const active = sameTrackOrder(activeTracks, preset.tracks);
          return (
            <button
              key={preset.id}
              type="button"
              disabled={isTranslating}
              onClick={() => applyTracks(preset.tracks)}
              aria-pressed={active}
              title={preset.label}
              className={`rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors disabled:opacity-50 ${
                active
                  ? 'border-amber-400 bg-amber-500 text-on-accent font-semibold'
                  : 'border-slate-700/90 bg-panel text-slate-300 hover:border-slate-500'
              }`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      {missingActive.length > 0 && !onRequestTranslate && (
        <p className="text-[10px] text-amber-300/90">
          Selected {missingActive.map((t) => CAPTION_TRACK_LABELS[t].label).join(' / ')} track has no lines yet — open the{' '}
          <strong>Captions</strong> tab toolbar to auto-translate it.
        </p>
      )}
    </div>
  );
};

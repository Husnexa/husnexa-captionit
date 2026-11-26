import React, { useEffect, useRef, useState } from 'react';
import { Languages, Sparkles, X } from 'lucide-react';
import type { AsrProviderId, CaptionTrackId } from '../types/studio';
import { CAPTION_LANGUAGES, type CaptionLanguage, suggestLanguageFromName } from '../utils/captionLanguage';
import { sameTrackOrder } from '../utils/translation';

/**
 * "What's in this video?" — asked for every new video (and by Redo captions), because the
 * language decides how the captions are written: Urdu script, Punjabi, the verified Quran text,
 * or Arabic with اعراب. The last choice is already selected, so Enter is usually enough.
 */

/** The main cards; Punjabi is one card with a script switch. Hindi and Auto sit under "More". */
const MAIN: { id: 'ur' | 'en' | 'pa' | 'quran' | 'ar-dua'; title: string; native: string; hint: string }[] = [
  { id: 'ur', title: 'Urdu', native: 'اردو', hint: 'Urdu speech in Urdu script' },
  { id: 'en', title: 'English', native: 'EN', hint: 'English speech, written in English' },
  { id: 'pa', title: 'Punjabi', native: 'پنجابی', hint: 'Punjabi speech' },
  { id: 'quran', title: 'Quran Tilawat', native: 'تلاوتِ قرآن', hint: 'Verified Quran text, Urdu translation, ayah numbers' },
  { id: 'ar-dua', title: 'Arabic Dua / Naat', native: 'عربی دعا', hint: 'Arabic with full اعراب and Urdu translation' },
];

const cardOf = (lang: CaptionLanguage): string => (lang === 'pa-Arab' || lang === 'pa-Guru' || lang === 'pa' ? 'pa' : lang);

const ARABIC_GENERATION_COMBOS: { id: string; label: string; tracks: CaptionTrackId[] }[] = [
  { id: 'ar', label: 'Arabic only', tracks: ['ar'] },
  { id: 'ar-ur', label: 'Arabic + Urdu', tracks: ['ar', 'ur'] },
  { id: 'ar-en', label: 'Arabic + English', tracks: ['ar', 'en'] },
  { id: 'ar-ur-en', label: 'Arabic + Urdu + English', tracks: ['ar', 'ur', 'en'] },
  { id: 'ur-en', label: 'Urdu + English', tracks: ['ur', 'en'] },
];

export const LanguagePickerModal: React.FC<{
  /** The language already selected (the last choice, or the project's own). */
  initial: CaptionLanguage;
  /** Initial language tracks to include when generating. */
  initialTracks?: CaptionTrackId[];
  /** Shown in the title, and used for the suggestion. */
  fileName?: string;
  mode: 'upload' | 'redo';
  engine: AsrProviderId;
  onEngineChange: (engine: AsrProviderId) => void;
  onPick: (language: CaptionLanguage, captionTracks?: CaptionTrackId[]) => void;
  onCancel: () => void;
}> = ({ initial, initialTracks, fileName, mode, engine, onEngineChange, onPick, onCancel }) => {
  const suggestion = fileName ? suggestLanguageFromName(fileName) : null;
  // A suggestion from the name wins over the last choice on upload; Redo starts from the project's language
  const start = mode === 'upload' && suggestion ? suggestion.id : initial;
  const [choice, setChoice] = useState<CaptionLanguage>(start === 'pa' ? 'pa-Arab' : start);
  const [punjabiScript, setPunjabiScript] = useState<'pa-Arab' | 'pa-Guru'>(start === 'pa-Guru' ? 'pa-Guru' : 'pa-Arab');
  const [arabicTracks, setArabicTracks] = useState<CaptionTrackId[]>(
    initialTracks && initialTracks.length > 0 ? initialTracks : ['ar', 'ur']
  );
  const [speechOutputMode, setSpeechOutputMode] = useState<'source' | 'both' | 'translated'>(() => {
    if (!initialTracks || initialTracks.length === 0) return 'source';
    const srcTrack: CaptionTrackId = start === 'en' ? 'en' : start === 'ur' || start === 'pa' || start === 'pa-Arab' ? 'ur' : 'other';
    const targetTrack: CaptionTrackId = srcTrack === 'en' ? 'ur' : 'en';
    const hasSrc = initialTracks.includes(srcTrack);
    const hasTarget = initialTracks.includes(targetTrack);
    if (hasSrc && hasTarget) return 'both';
    if (!hasSrc && hasTarget) return 'translated';
    return 'source';
  });
  const [showMore, setShowMore] = useState(choice === 'hi' || choice === 'auto');
  const confirmRef = useRef<HTMLButtonElement | null>(null);

  const tracksForSpeech = (lang: CaptionLanguage, outMode: 'source' | 'both' | 'translated'): CaptionTrackId[] | undefined => {
    if (lang === 'quran' || lang === 'ar-dua') return arabicTracks;
    const base: CaptionTrackId =
      lang === 'en' ? 'en' : lang === 'ur' || lang === 'pa' || lang === 'pa-Arab' ? 'ur' : 'other';
    const target: CaptionTrackId = base === 'en' ? 'ur' : 'en';
    if (outMode === 'both') return base === 'en' ? ['ur', 'en'] : [base, target];
    if (outMode === 'translated') return [target];
    return base === 'other' ? undefined : [base];
  };

  const selectedTracks = (): CaptionTrackId[] | undefined => tracksForSpeech(choice, speechOutputMode);

  useEffect(() => {
    confirmRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const pickCard = (id: (typeof MAIN)[number]['id']) => setChoice(id === 'pa' ? punjabiScript : id);
  const label = CAPTION_LANGUAGES.find((l) => l.id === choice)?.label ?? 'Urdu';

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-[#0f172a]/40 p-4 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onCancel()}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="lang-title"
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-700 bg-panel shadow-2xl"
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.target as HTMLElement).tagName !== 'SELECT') {
            e.preventDefault();
            onPick(choice, selectedTracks());
          }
        }}
      >
        <header className="flex items-start justify-between gap-3 border-b border-slate-800 px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-amber-400">
              <Languages className="h-4 w-4" />
              <span className="text-[11px] font-semibold uppercase tracking-wide">
                {mode === 'upload' ? 'New video' : 'Redo captions'}
              </span>
            </div>
            <h2 id="lang-title" className="mt-1 text-base font-semibold text-ink">
              What's in this video?
            </h2>
            {fileName && <p className="mt-0.5 truncate text-xs text-slate-400" title={fileName}>{fileName}</p>}
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="space-y-3 px-5 py-4">
          {suggestion && mode === 'upload' && (
            <p className="flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              Suggested because {suggestion.why}. Pick another if that's wrong.
            </p>
          )}

          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Language of the video">
            {MAIN.map((card) => {
              const on = cardOf(choice) === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => pickCard(card.id)}
                  onDoubleClick={() => {
                    const nextLang = card.id === 'pa' ? punjabiScript : card.id;
                    onPick(nextLang, tracksForSpeech(nextLang, speechOutputMode));
                  }}
                  className={`rounded-xl border p-3 text-left transition-colors ${
                    on ? 'border-amber-500 bg-amber-500/15 ring-1 ring-amber-500/50' : 'border-slate-700 bg-app hover:border-slate-500'
                  }`}
                >
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-semibold text-ink">{card.title}</span>
                    <span dir={card.id === 'en' ? 'ltr' : 'rtl'} lang={card.id === 'en' ? 'en' : card.id === 'ur' || card.id === 'pa' ? 'ur' : 'ar'} className={`${card.id === 'en' ? 'font-mono text-xs font-bold' : 'font-urdu text-base leading-7'} text-amber-300`}>
                      {card.native}
                    </span>
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-snug text-slate-400">{card.hint}</span>
                </button>
              );
            })}
          </div>

          {cardOf(choice) === 'pa' && (
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <span>Write it in</span>
              {(['pa-Arab', 'pa-Guru'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setPunjabiScript(s);
                    setChoice(s);
                  }}
                  aria-pressed={choice === s}
                  className={`rounded-md border px-2 py-0.5 ${
                    choice === s ? 'border-amber-500 bg-amber-500/20 text-amber-200' : 'border-slate-700 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {s === 'pa-Arab' ? 'Shahmukhi (پنجابی)' : 'Gurmukhi (ਪੰਜਾਬੀ)'}
                </button>
              ))}
            </div>
          )}

          <div className="p-2.5 rounded-xl border border-slate-800 bg-app/70 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-300">
                Caption languages to include
              </span>
              {(choice === 'quran' || choice === 'ar-dua') ? arabicTracks.includes('en') && (
                <span className="text-[10px] text-amber-300">Auto-translates English</span>
              ) : speechOutputMode !== 'source' && (
                <span className="text-[10px] text-amber-300">
                  Auto-translates {choice === 'en' ? 'Urdu' : 'English'}
                </span>
              )}
            </div>
            {(choice === 'quran' || choice === 'ar-dua') ? (
              <div className="flex flex-wrap gap-1.5">
                {ARABIC_GENERATION_COMBOS.map((combo) => {
                  const active = sameTrackOrder(arabicTracks, combo.tracks);
                  return (
                    <button
                      key={combo.id}
                      type="button"
                      onClick={() => setArabicTracks(combo.tracks)}
                      aria-pressed={active}
                      className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        active
                          ? 'border-amber-400 bg-amber-500 text-on-accent font-semibold'
                          : 'border-slate-700 bg-panel text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      {combo.label}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {(choice === 'en'
                  ? [
                      { id: 'source' as const, label: 'English only' },
                      { id: 'both' as const, label: 'English + Urdu' },
                      { id: 'translated' as const, label: 'Urdu only' },
                    ]
                  : [
                      { id: 'source' as const, label: `${label} only` },
                      { id: 'both' as const, label: `${label} + English` },
                      { id: 'translated' as const, label: 'English only' },
                    ]
                ).map((opt) => {
                  const active = speechOutputMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSpeechOutputMode(opt.id)}
                      aria-pressed={active}
                      className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        active
                          ? 'border-amber-400 bg-amber-500 text-on-accent font-semibold'
                          : 'border-slate-700 bg-panel text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="text-xs">
            {showMore ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-slate-400">More:</span>
                {(['hi', 'auto'] as const).map((id) => {
                  const l = CAPTION_LANGUAGES.find((x) => x.id === id)!;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setChoice(id)}
                      aria-pressed={choice === id}
                      title={l.hint}
                      className={`rounded-md border px-2 py-0.5 ${
                        choice === id ? 'border-amber-500 bg-amber-500/20 text-amber-200' : 'border-slate-700 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {l.label}
                    </button>
                  );
                })}
              </div>
            ) : (
              <button type="button" onClick={() => setShowMore(true)} className="text-slate-400 underline-offset-2 hover:text-slate-200 hover:underline">
                More languages (Hindi, Auto)
              </button>
            )}
          </div>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-app/60 px-5 py-3">
          <label className="flex items-center gap-1.5 text-[11px] text-slate-400">
            Engine
            <select
              value={engine}
              onChange={(e) => onEngineChange(e.target.value as AsrProviderId)}
              className="rounded-md border border-slate-700 bg-panel px-1.5 py-0.5 text-[11px] text-slate-100 focus:border-amber-500 focus:outline-none"
              title="Gemini writes the best Urdu, Punjabi and Arabic. Offline Whisper needs no internet but is much weaker, and cannot add اعراب or translations."
            >
              <option value="gemini-free">Gemini</option>
              <option value="local-whisper">Whisper (offline)</option>
            </select>
          </label>
          <div className="ml-auto flex items-center gap-2">
            <button type="button" onClick={onCancel} className="rounded-lg px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800">
              Cancel
            </button>
            <button
              ref={confirmRef}
              type="button"
              onClick={() => onPick(choice, selectedTracks())}
              className="rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-on-accent hover:bg-amber-400"
            >
              {mode === 'upload' ? `Write ${label} captions` : `Redo as ${label}`}
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
};

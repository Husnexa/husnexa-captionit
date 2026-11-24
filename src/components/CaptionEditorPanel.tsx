import React, { useRef, useState, useEffect } from 'react';
import {
  Scissors,
  Merge,
  Trash2,
  Plus,
  AlertTriangle,
  Keyboard,
  Replace,
  Check,
  X,
  Sparkles,
  Loader2,
  ChevronUp,
  BookMarked,
  Languages,
  Eye,
  EyeOff,
} from 'lucide-react';
import { MyWordsPanel } from './MyWordsPanel';
import { TightenClipPanel } from './TightenClipPanel';
import { addMyWord } from '../utils/myWords';
import {
  DEFAULT_TRANSLATION_LANGUAGE,
  TRANSLATION_LANGUAGES,
  countTranslated,
  mergeTranslations,
  setTranslation,
  type TranslationItem,
} from '../utils/translation';
import { Caption, CaptionsProject, Word } from '../types/studio';
import {
  clampNonOverlappingCaptions,
  mergeCaptionWithNext,
  localRomanToUrdu,
  normalizeUrduText,
} from '../utils/urduSegmenter';

/** A line needs a human check when any of its word times were only roughly estimated. */
export function captionNeedsCheck(c: Caption): boolean {
  return !!c.words && c.words.length > 0 && c.words.some((w) => (w.confidence ?? 1) < 0.7);
}

/** The person has checked this line's timing by hand, so it is no longer "rough". */
function markTimingChecked(c: Caption): Caption {
  if (!captionNeedsCheck(c)) return c;
  return { ...c, words: c.words!.map((w) => ((w.confidence ?? 1) < 0.7 ? { ...w, confidence: 0.95 } : w)) };
}

/** 75.3 -> "1:15.30" so long clips are easy to read at a glance. */
function formatClock(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const minutes = Math.floor(safe / 60);
  const rest = safe - minutes * 60;
  return `${minutes}:${rest.toFixed(2).padStart(5, '0')}`;
}

interface CaptionEditorPanelProps {
  captions: Caption[];
  videoDuration: number;
  currentTime: number;
  onUpdateCaptions: (next: Caption[]) => void;
  onSeek: (timeSec: number) => void;
  /** Whole project plus a way to replace it in one undo step (enables "Tighten clip"). */
  project?: CaptionsProject;
  onApplyProject?: (next: CaptionsProject) => void;
  /** The open clip's id (needed to translate its captions). */
  jobId?: string;
  /** More tools for the tool row (e.g. "Out of sync?", which lives in the app). */
  extraTools?: React.ReactNode;
}

/** Character pad groups: the whole Urdu alphabet, vowel marks, Punjabi/Saraiki letters, punctuation and digits. */
const CHAR_PAD_GROUPS: { id: string; label: string; chars: { ch: string; name?: string }[] }[] = [
  {
    id: 'letters',
    label: 'Letters',
    chars: [
      'ا', 'آ', 'ب', 'پ', 'ت', 'ٹ', 'ث', 'ج', 'چ', 'ح', 'خ', 'د', 'ڈ', 'ذ', 'ر', 'ڑ', 'ز', 'ژ', 'س', 'ش',
      'ص', 'ض', 'ط', 'ظ', 'ع', 'غ', 'ف', 'ق', 'ک', 'گ', 'ل', 'م', 'ن', 'ں', 'و', 'ہ', 'ھ', 'ء', 'ی', 'ے',
      'ئ', 'ؤ', 'أ', 'ۂ', 'ۃ', 'ۓ',
    ].map((ch) => ({ ch })),
  },
  {
    id: 'marks',
    label: 'Vowel marks',
    chars: [
      { ch: '\u064E', name: 'zabar' },
      { ch: '\u0650', name: 'zer' },
      { ch: '\u064F', name: 'pesh' },
      { ch: '\u0651', name: 'shad (tashdeed)' },
      { ch: '\u0652', name: 'jazm' },
      { ch: '\u0670', name: 'khari zabar' },
      { ch: '\u064B', name: 'do zabar' },
      { ch: '\u064D', name: 'do zer' },
      { ch: '\u064C', name: 'do pesh' },
      { ch: '\u0654', name: 'hamza on top' },
      { ch: '\u0657', name: 'ulta pesh' },
      { ch: '\u0656', name: 'khari zer' },
    ],
  },
  {
    id: 'punjabi',
    label: 'Punjabi / Saraiki',
    chars: [
      { ch: 'ݨ', name: 'nuun with tah (Punjabi ṇ)' },
      { ch: 'ڻ', name: 'nuun with tah (Saraiki)' },
      { ch: 'ٻ', name: 'implosive b' },
      { ch: 'ڄ', name: 'implosive j' },
      { ch: 'ݙ', name: 'implosive d' },
      { ch: 'ڳ', name: 'implosive g' },
      { ch: 'ڵ', name: 'lam with v' },
      { ch: 'ۏ', name: 'waw with dot' },
    ],
  },
  {
    id: 'punct',
    label: 'Punctuation & numbers',
    chars: [
      '۔', '،', '؟', '؛', '٪', '٫', '«', '»', 'ﷺ', '۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹',
    ].map((ch) => ({ ch })),
  },
];

export const CaptionEditorPanel: React.FC<CaptionEditorPanelProps> = ({
  captions,
  videoDuration,
  currentTime,
  onUpdateCaptions,
  onSeek,
  project,
  onApplyProject,
  jobId,
  extraTools,
}) => {
  const cursorMapRef = useRef<Record<string, number>>({});
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const [focusedCapId, setFocusedCapId] = useState<string | null>(null);
  const [showTypingHelper, setShowTypingHelper] = useState<boolean>(false);
  const [showFindReplace, setShowFindReplace] = useState<boolean>(false);
  const [showMyWords, setShowMyWords] = useState<boolean>(false);
  const [showTighten, setShowTighten] = useState<boolean>(false);
  const [padGroup, setPadGroup] = useState<string>('letters');
  /** Feedback for the word chip's "My words" button: the word last added, or a problem. */
  const [myWordNote, setMyWordNote] = useState<string>('');
  const [onlyNeedsCheck, setOnlyNeedsCheck] = useState<boolean>(false);
  const needsCheckCount = captions.filter(captionNeedsCheck).length;
  const showOnlyRough = onlyNeedsCheck && needsCheckCount > 0;

  /** Jump to the next line (after the playhead) whose timing is only a rough guess. */
  const goToNextNeedsCheck = () => {
    const rough = captions.filter(captionNeedsCheck);
    if (rough.length === 0) return;
    const next = rough.find((c) => c.start > currentTime + 0.05) ?? rough[0];
    setFocusedCapId(next.id);
    onSeek(next.start);
  };

  // Bilingual captions: translate every line, show/hide the second line, edit each translation
  const [translateLanguage, setTranslateLanguage] = useState<string>(project?.style.translationLanguage || DEFAULT_TRANSLATION_LANGUAGE);
  const [isTranslating, setIsTranslating] = useState<boolean>(false);
  const [translateNote, setTranslateNote] = useState<{ text: string; error: boolean } | null>(null);
  const projectRef = useRef(project);
  projectRef.current = project;
  const translatedCount = countTranslated(captions);
  const translationShown = project?.style.showTranslation !== false;

  const handleTranslate = async () => {
    if (!jobId || !onApplyProject || isTranslating) return;
    setIsTranslating(true);
    setTranslateNote(null);
    try {
      const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/translate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          language: translateLanguage,
          lines: captions.map((c) => ({ id: c.id, text: c.text })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not translate the captions.');
      const items: TranslationItem[] = Array.isArray(data.translations) ? data.translations : [];
      // Merge into the newest project: the person may have kept editing while this ran
      const latest = projectRef.current;
      if (!latest) return;
      onApplyProject({
        ...latest,
        captions: mergeTranslations(latest.captions, items),
        style: { ...latest.style, showTranslation: true, translationLanguage: translateLanguage },
      });
      setTranslateNote({
        text: data.missing > 0 ? `Translated ${items.length} lines; ${data.missing} could not be translated.` : `Translated ${items.length} lines into ${translateLanguage}.`,
        error: false,
      });
    } catch (err) {
      setTranslateNote({ text: err instanceof Error ? err.message : String(err), error: true });
    } finally {
      setIsTranslating(false);
    }
  };

  const handleToggleTranslation = () => {
    if (!project || !onApplyProject) return;
    onApplyProject({ ...project, style: { ...project.style, showTranslation: !translationShown } });
  };

  // Roman-to-Urdu helper state
  const [romanInput, setRomanInput] = useState<string>('');
  const [isTransliterating, setIsTransliterating] = useState<boolean>(false);

  // Find & Replace across all lines state
  const [findWord, setFindWord] = useState<string>('');
  const [replaceWord, setReplaceWord] = useState<string>('');
  const [replaceFeedback, setReplaceFeedback] = useState<string | null>(null);

  // Inline single-word editor state (click any word chip to fix that specific word)
  const [editingWordChip, setEditingWordChip] = useState<{
    capIdx: number;
    wordIdx: number;
    originalWord: string;
    value: string;
  } | null>(null);

  const activeCaption = captions.find((c) => currentTime >= c.start && currentTime <= c.end);

  // Keep the line being spoken in view while the video plays
  useEffect(() => {
    if (!activeCaption) return;
    const el = rowRefs.current[activeCaption.id];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [activeCaption?.id]);

  // When a collapsed line is opened for editing it grows; make sure all of it is visible.
  useEffect(() => {
    if (!focusedCapId) return;
    const el = rowRefs.current[focusedCapId];
    if (el) window.requestAnimationFrame(() => el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  }, [focusedCapId]);

  const handleTextChange = (id: string, newText: string) => {
    const next = captions.map((c) => {
      if (c.id !== id) return c;
      const updatedTokens = newText.trim().split(/\s+/).filter(Boolean);
      let updatedWords: Word[] | undefined = c.words;

      if (updatedTokens.length === 0) {
        updatedWords = [];
      } else if (c.words && c.words.length === updatedTokens.length) {
        // Same number of words: keep the real speech timings and just swap the text.
        updatedWords = c.words.map((w, idx) => ({ ...w, text: updatedTokens[idx] }));
      } else {
        // Word count changed: spread the new words evenly across this caption's time range
        // so word chips and highlight timings stay aligned with the visible text.
        const span = Math.max(0.1, c.end - c.start);
        const step = span / updatedTokens.length;
        updatedWords = updatedTokens.map((text, idx) => ({
          text,
          start: Number((c.start + idx * step).toFixed(2)),
          end: Number((c.start + (idx + 1) * step).toFixed(2)),
          confidence: c.words?.[0]?.confidence,
        }));
      }

      return { ...c, text: newText, words: updatedWords };
    });
    onUpdateCaptions(next);
  };

  const handleBlurNormalize = () => {
    onUpdateCaptions(clampNonOverlappingCaptions(captions, videoDuration));
  };

  // Insert special Urdu/Punjabi character at cursor in focused caption (or active caption)
  const handleInsertChar = (char: string) => {
    const targetId = focusedCapId || activeCaption?.id || captions[0]?.id;
    if (!targetId) return;
    const targetCap = captions.find((c) => c.id === targetId);
    if (!targetCap) return;

    const pos = cursorMapRef.current[targetId] ?? targetCap.text.length;
    const nextText = targetCap.text.slice(0, pos) + char + targetCap.text.slice(pos);
    handleTextChange(targetId, nextText);

    setTimeout(() => {
      const inp = inputRefs.current[targetId];
      if (inp) {
        inp.focus();
        const newPos = pos + char.length;
        inp.setSelectionRange(newPos, newPos);
        cursorMapRef.current[targetId] = newPos;
      }
    }, 10);
  };

  // Clean and normalize Urdu text (removes accidental tatweels, harmonizes diacritics & punctuation)
  const handleCleanUrdu = (id: string) => {
    const c = captions.find((x) => x.id === id);
    if (!c) return;
    handleTextChange(id, normalizeUrduText(c.text));
  };

  // Convert Roman Urdu/Punjabi to Urdu script and insert/append into active line
  const handleConvertRoman = async (mode: 'insert' | 'replace-line') => {
    if (!romanInput.trim()) return;
    setIsTransliterating(true);
    let urduOut = '';

    try {
      const res = await fetch('/api/transliterate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: romanInput.trim() }),
      });
      const data = await res.json();
      if (res.ok && data.urduText) {
        urduOut = data.urduText;
      } else {
        urduOut = localRomanToUrdu(romanInput);
      }
    } catch {
      urduOut = localRomanToUrdu(romanInput);
    } finally {
      setIsTransliterating(false);
    }

    if (!urduOut) return;

    // If user is currently editing a single word chip, put the converted Urdu into that chip
    if (editingWordChip) {
      setEditingWordChip({ ...editingWordChip, value: urduOut });
      setRomanInput('');
      return;
    }

    const targetId = focusedCapId || activeCaption?.id || captions[0]?.id;
    if (!targetId) return;
    const targetCap = captions.find((c) => c.id === targetId);
    if (!targetCap) return;

    if (mode === 'replace-line') {
      handleTextChange(targetId, urduOut);
    } else {
      const pos = cursorMapRef.current[targetId] ?? targetCap.text.length;
      const prefix = targetCap.text.slice(0, pos);
      const suffix = targetCap.text.slice(pos);
      const sepBefore = prefix.length > 0 && !prefix.endsWith(' ') ? ' ' : '';
      const sepAfter = suffix.length > 0 && !suffix.startsWith(' ') ? ' ' : '';
      handleTextChange(targetId, `${prefix}${sepBefore}${urduOut}${sepAfter}${suffix}`);
    }
    setRomanInput('');
  };

  // Save edited single word chip (in current line only, or across ALL lines in the song)
  const handleApplyWordChipEdit = (replaceAllInSong: boolean) => {
    if (!editingWordChip) return;
    const { capIdx, wordIdx, originalWord, value } = editingWordChip;
    const cleanNewWord = value.trim();
    if (!cleanNewWord) {
      setEditingWordChip(null);
      return;
    }

    if (replaceAllInSong && originalWord) {
      const next = captions.map((c) => {
        const tokens = normalizeUrduText(c.text).split(/\s+/).filter(Boolean);
        const replacedTokens = tokens.map((t) => (t === originalWord ? cleanNewWord : t));
        const nextWords = c.words?.map((w) =>
          w.text === originalWord ? { ...w, text: cleanNewWord, confidence: 0.99 } : w
        );
        return {
          ...c,
          text: replacedTokens.join(' '),
          words: nextWords,
        };
      });
      onUpdateCaptions(next);
    } else {
      const next = captions.map((c, idx) => {
        if (idx !== capIdx) return c;
        const tokens = normalizeUrduText(c.text).split(/\s+/).filter(Boolean);
        if (wordIdx >= 0 && wordIdx < tokens.length) {
          tokens[wordIdx] = cleanNewWord;
        }
        const nextWords = c.words?.map((w, wI) =>
          wI === wordIdx ? { ...w, text: cleanNewWord, confidence: 0.99 } : w
        );
        return {
          ...c,
          text: tokens.join(' '),
          words: nextWords,
        };
      });
      onUpdateCaptions(next);
    }

    setEditingWordChip(null);
  };

  // Batch Find & Replace across all Urdu captions
  const handleFindReplaceAll = () => {
    const target = findWord.trim();
    const replacement = replaceWord.trim();
    if (!target) return;

    let count = 0;
    const next = captions.map((c) => {
      if (!c.text.includes(target)) return c;
      const parts = c.text.split(target);
      count += parts.length - 1;
      const newText = parts.join(replacement);
      const nextWords = c.words?.map((w) =>
        w.text.includes(target)
          ? { ...w, text: w.text.split(target).join(replacement), confidence: 0.99 }
          : w
      );
      return { ...c, text: newText, words: nextWords };
    });

    onUpdateCaptions(next);
    setReplaceFeedback(
      count > 0
        ? `Replaced ${count} occurrence${count > 1 ? 's' : ''} across lines.`
        : `No match found for "${target}".`
    );
    setTimeout(() => setReplaceFeedback(null), 4000);
  };

  const handleNudge = (id: string, field: 'start' | 'end', delta: number) => {
    const next = captions.map((c) => {
      if (c.id !== id) return c;
      const updatedVal = Number((c[field] + delta).toFixed(2));
      return markTimingChecked({
        ...c,
        [field]: Math.max(0, Math.min(videoDuration, updatedVal)),
      });
    });
    onUpdateCaptions(clampNonOverlappingCaptions(next, videoDuration));
  };

  const handleTimeInput = (id: string, field: 'start' | 'end', rawValue: string) => {
    const parsed = parseFloat(rawValue);
    if (Number.isNaN(parsed)) return;
    const next = captions.map((c) =>
      c.id === id ? markTimingChecked({ ...c, [field]: parsed }) : c
    );
    onUpdateCaptions(clampNonOverlappingCaptions(next, videoDuration));
  };

  const handleMarkChecked = (id: string) => {
    onUpdateCaptions(captions.map((c) => (c.id === id ? markTimingChecked(c) : c)));
  };

  const handleToggleFadeOut = (id: string) => {
    const next = captions.map((c) =>
      c.id === id ? { ...c, fadeOut: !c.fadeOut } : c
    );
    onUpdateCaptions(next);
  };

  const handleSplitAtWordIndex = (captionIndex: number, splitAfterWordIdx: number) => {
    const target = captions[captionIndex];
    if (!target) return;

    const tokens = normalizeUrduText(target.text).split(' ').filter(Boolean);
    if (tokens.length < 2 || splitAfterWordIdx < 0 || splitAfterWordIdx >= tokens.length - 1) {
      return;
    }

    const firstText = tokens.slice(0, splitAfterWordIdx + 1).join(' ');
    const secondText = tokens.slice(splitAfterWordIdx + 1).join(' ');

    let splitTime: number;
    let firstWords: Word[] | undefined;
    let secondWords: Word[] | undefined;

    if (target.words && target.words.length === tokens.length) {
      firstWords = target.words.slice(0, splitAfterWordIdx + 1);
      secondWords = target.words.slice(splitAfterWordIdx + 1);
      splitTime = Number(((firstWords[firstWords.length - 1].end + secondWords[0].start) / 2).toFixed(2));
    } else {
      const ratio = (splitAfterWordIdx + 1) / tokens.length;
      splitTime = Number((target.start + (target.end - target.start) * ratio).toFixed(2));
    }

    // Both halves stay where the line was placed
    const spot = {
      ...(target.posX !== undefined ? { posX: target.posX } : {}),
      ...(target.posY !== undefined ? { posY: target.posY } : {}),
    };
    const firstCap: Caption = {
      ...spot,
      id: `${target.id}a`,
      start: target.start,
      end: Number(Math.max(target.start + 0.25, splitTime - 0.02).toFixed(2)),
      text: firstText,
      fadeOut: false,
      words: firstWords,
    };

    const secondCap: Caption = {
      ...spot,
      id: `${target.id}b`,
      start: Number(splitTime.toFixed(2)),
      end: target.end,
      text: secondText,
      fadeOut: target.fadeOut,
      words: secondWords,
    };

    const next = [...captions];
    next.splice(captionIndex, 1, firstCap, secondCap);
    const reindexed = clampNonOverlappingCaptions(next, videoDuration).map((c, idx) => ({
      ...c,
      id: `c${idx + 1}`,
    }));
    onUpdateCaptions(reindexed);
  };

  const handleSplitAtCursor = (captionIndex: number) => {
    const target = captions[captionIndex];
    if (!target) return;

    const clean = normalizeUrduText(target.text);
    const cursorPos = cursorMapRef.current[target.id];

    if (typeof cursorPos === 'number' && cursorPos > 1 && cursorPos < clean.length - 1) {
      const before = clean.slice(0, cursorPos);
      const wordsBefore = before.trim().split(/\s+/).filter(Boolean).length;
      const totalWords = clean.split(/\s+/).filter(Boolean).length;
      const wordIdx = Math.max(0, Math.min(totalWords - 2, wordsBefore - 1));
      handleSplitAtWordIndex(captionIndex, wordIdx);
      return;
    }

    const tokens = clean.split(/\s+/).filter(Boolean);
    if (tokens.length >= 2) {
      handleSplitAtWordIndex(captionIndex, Math.floor(tokens.length / 2) - 1);
    }
  };

  const handleMergeWithNext = (captionIndex: number) => {
    if (captionIndex < 0 || captionIndex >= captions.length - 1) return;
    onUpdateCaptions(mergeCaptionWithNext(captions, captionIndex, videoDuration));
  };

  const handleDeleteCaption = (captionIndex: number) => {
    const nextList = captions.filter((_, i) => i !== captionIndex);
    const reindexed = clampNonOverlappingCaptions(nextList, videoDuration).map((c, idx) => ({
      ...c,
      id: `c${idx + 1}`,
    }));
    onUpdateCaptions(reindexed);
  };

  const handleAddCaption = () => {
    const lastEnd = captions.length > 0 ? captions[captions.length - 1].end : 0.5;
    const newStart = Math.min(videoDuration - 1.0, Number((lastEnd + 0.2).toFixed(2)));
    const newEnd = Math.min(videoDuration, Number((newStart + 2.0).toFixed(2)));

    const added: Caption = {
      id: `c${captions.length + 1}`,
      start: Math.max(0, newStart),
      end: Math.max(0.5, newEnd),
      text: 'نیا اردو مصرعہ یہاں لکھیں۔',
      fadeOut: true,
    };

    onUpdateCaptions(clampNonOverlappingCaptions([...captions, added], videoDuration));
    onSeek(added.start);
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Keep adding a caption simple; less common editing aids stay tucked away. */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2 border-b border-slate-800 bg-app/60">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowTypingHelper((v) => !v)}
            className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors flex items-center gap-1.5 ${
              showTypingHelper
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                : 'bg-slate-800/70 text-slate-300 border-slate-700 hover:text-ink'
            }`}
            title="Type Roman Urdu/Punjabi in English letters or click Urdu characters"
          >
            <Keyboard className="w-3.5 h-3.5" />
            Urdu keyboard
          </button>

          <button
            type="button"
            onClick={() => setShowFindReplace((v) => !v)}
            className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors flex items-center gap-1.5 ${
              showFindReplace
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                : 'bg-slate-800/70 text-slate-300 border-slate-700 hover:text-ink'
            }`}
            title="Find and replace a word across all lines"
          >
            <Replace className="w-3.5 h-3.5" />
            Find &amp; replace
          </button>

          {project && onApplyProject && (
            <button
              type="button"
              onClick={() => setShowTighten((v) => !v)}
              className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors flex items-center gap-1.5 ${
                showTighten
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                  : 'bg-slate-800/70 text-slate-300 border-slate-700 hover:text-ink'
              }`}
              title="Cut silent gaps and filler words out of the video"
            >
              <Scissors className="w-3.5 h-3.5" />
              Tighten clip
            </button>
          )}

          {project && onApplyProject && jobId && (
            <div className="flex items-center gap-1">
              <select
                value={translateLanguage}
                onChange={(e) => setTranslateLanguage(e.target.value)}
                aria-label="Translate into"
                disabled={isTranslating}
                className="px-1.5 py-1 text-xs rounded-lg border border-slate-700 bg-slate-800/70 text-slate-300 focus:outline-none focus:border-amber-500"
              >
                {TRANSLATION_LANGUAGES.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleTranslate}
                disabled={isTranslating || captions.length === 0}
                className="px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors flex items-center gap-1.5 bg-slate-800/70 text-slate-300 border-slate-700 hover:text-ink disabled:opacity-50"
                title="Translate every line and show it as a smaller second line under the caption"
              >
                {isTranslating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Languages className="w-3.5 h-3.5" />}
                {isTranslating ? 'Translating…' : translatedCount > 0 ? 'Translate again' : 'Translate'}
              </button>
              {translatedCount > 0 && (
                <button
                  type="button"
                  onClick={handleToggleTranslation}
                  aria-pressed={translationShown}
                  className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors flex items-center gap-1.5 ${
                    translationShown
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                      : 'bg-slate-800/70 text-slate-300 border-slate-700 hover:text-ink'
                  }`}
                  title={translationShown ? 'Hide the translation in the video' : 'Show the translation in the video'}
                >
                  {translationShown ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  {translationShown ? 'Shown' : 'Hidden'}
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => setShowMyWords((v) => !v)}
            className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors flex items-center gap-1.5 ${
              showMyWords
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                : 'bg-slate-800/70 text-slate-300 border-slate-700 hover:text-ink'
            }`}
            title="Names and words the transcription should always spell your way"
          >
            <BookMarked className="w-3.5 h-3.5" />
            My words
          </button>

          {extraTools}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleAddCaption}
            className="px-3 py-1 text-xs font-medium bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 rounded-lg transition-colors flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add caption
          </button>
        </div>
      </div>

      {/* Collapsible Bar 1: Roman-to-Urdu/Punjabi Phonetic Converter + Special Urdu Character Pad */}
      {showTypingHelper && (
        <div className="shrink-0 px-3 sm:px-4 py-2.5 bg-panel-2 border-b border-slate-800 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-amber-300 flex items-center gap-1 shrink-0">
              <Sparkles className="w-3 h-3" />
              Type Roman Urdu/Punjabi:
            </span>
            <input
              type="text"
              value={romanInput}
              onChange={(e) => setRomanInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleConvertRoman('insert');
                }
              }}
              placeholder={
                editingWordChip
                  ? `Type Roman for "${editingWordChip.originalWord}" & press Enter...`
                  : 'e.g. vekh ke dang tai gaiyan (press Enter to insert Urdu)...'
              }
              className="flex-1 min-w-[200px] px-2.5 py-1 text-xs bg-app border border-slate-700 rounded-md text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-500"
            />
            <button
              type="button"
              disabled={isTransliterating || !romanInput.trim()}
              onClick={() => handleConvertRoman('insert')}
              className="px-2.5 py-1 text-xs font-semibold bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-on-accent rounded-md transition-colors flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              {isTransliterating && <Loader2 className="w-3 h-3 animate-spin" />}
              {editingWordChip ? 'Set Word' : 'Insert Urdu'}
            </button>
            {!editingWordChip && (
              <button
                type="button"
                disabled={isTransliterating || !romanInput.trim()}
                onClick={() => handleConvertRoman('replace-line')}
                className="px-2 py-1 text-xs font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 border border-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
                title="Replace the entire selected caption line with this converted Urdu text"
              >
                Replace Line
              </button>
            )}
          </div>

          {/* One-click Urdu & Punjabi characters, in groups */}
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[11px] text-slate-400 mr-1">Insert:</span>
            <div role="tablist" aria-label="Character groups" className="flex flex-wrap items-center gap-1 mr-1">
              {CHAR_PAD_GROUPS.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  role="tab"
                  aria-selected={padGroup === g.id}
                  onClick={() => setPadGroup(g.id)}
                  className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border ${
                    padGroup === g.id
                      ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                      : 'border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1" dir="rtl">
            {(CHAR_PAD_GROUPS.find((g) => g.id === padGroup) ?? CHAR_PAD_GROUPS[0]).chars.map(({ ch, name }) => {
              // Vowel marks are shown on a dotted circle so they can be seen
              const isMark = /[\u064B-\u065F\u0670]/.test(ch);
              return (
                <button
                  key={ch}
                  type="button"
                  onClick={() => handleInsertChar(ch)}
                  className="min-w-7 h-7 px-1 flex items-center justify-center text-base font-urdu bg-app hover:bg-amber-500/20 text-slate-200 hover:text-amber-300 border border-slate-800 hover:border-amber-500/40 rounded transition-colors"
                  title={name ? `Insert ${name}` : `Insert ${ch} at the cursor`}
                >
                  {isMark ? `\u25CC${ch}` : ch}
                </button>
              );
            })}
          </div>
          <div className="flex">
            <span className="text-[11px] text-slate-500 ml-auto hidden xl:inline">
              Tip: Click any word chip below a line to correct just that word
            </span>
          </div>
        </div>
      )}

      {translateNote && (
        <p className={`shrink-0 px-3 sm:px-4 py-1.5 text-xs border-b border-slate-800 ${translateNote.error ? 'text-amber-300' : 'text-slate-400'}`}>
          {translateNote.text}
        </p>
      )}

      {showMyWords && <MyWordsPanel />}

      {showTighten && project && onApplyProject && (
        <TightenClipPanel project={project} onSeek={onSeek} onApplyProject={onApplyProject} />
      )}

      {/* Collapsible Bar 2: Batch Find & Replace Word Across All Captions */}
      {showFindReplace && (
        <div className="shrink-0 px-3 sm:px-4 py-2 bg-panel-2 border-b border-slate-800 flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-300 font-medium">Find Word:</span>
          <input
            type="text"
            dir="rtl"
            lang="ur"
            value={findWord}
            onChange={(e) => setFindWord(e.target.value)}
            placeholder="غلط لفظ..."
            className="w-28 sm:w-36 px-2.5 py-1 text-sm font-urdu bg-app border border-slate-700 rounded-md text-ink focus:outline-none focus:border-amber-500"
          />
          <span className="text-xs text-slate-400">Replace With:</span>
          <input
            type="text"
            dir="rtl"
            lang="ur"
            value={replaceWord}
            onChange={(e) => setReplaceWord(e.target.value)}
            placeholder="درست لفظ..."
            className="w-28 sm:w-36 px-2.5 py-1 text-sm font-urdu bg-app border border-slate-700 rounded-md text-ink focus:outline-none focus:border-amber-500"
          />
          <button
            type="button"
            onClick={handleFindReplaceAll}
            className="px-3 py-1 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-on-accent rounded-md transition-colors"
          >
            Replace in All Lines
          </button>
          {replaceFeedback && (
            <span className="text-xs text-emerald-300">{replaceFeedback}</span>
          )}
        </div>
      )}

      {needsCheckCount > 0 && (
        <div className="shrink-0 flex flex-wrap items-center gap-x-3 gap-y-1 px-3 sm:px-4 py-1.5 border-b border-slate-800 bg-amber-500/[0.06] text-xs">
          <span className="flex items-center gap-1.5 text-amber-200">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
            {needsCheckCount} line{needsCheckCount === 1 ? '' : 's'} with rough timing
          </span>
          <button
            type="button"
            onClick={goToNextNeedsCheck}
            className="px-2 py-0.5 rounded-md border border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20 font-medium"
          >
            Next to check
          </button>
          <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={onlyNeedsCheck}
              onChange={(e) => setOnlyNeedsCheck(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900 text-amber-500"
            />
            Show only these
          </label>
        </div>
      )}

      {/* Caption Rows (strictly scrollable inside panel) */}
      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-800/80">
        {captions.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm text-slate-300 font-medium mb-1">
              No Urdu captions yet
            </p>
            <p className="text-xs text-slate-500 mb-4">
              Click &ldquo;Auto-Transcribe Urdu&rdquo; above or add a line manually.
            </p>
            <button
              type="button"
              onClick={handleAddCaption}
              className="px-4 py-2 text-xs font-semibold bg-amber-500 text-on-accent rounded-lg hover:bg-amber-400 transition-colors"
            >
              Add First Urdu Line
            </button>
          </div>
        ) : (
          captions.map((cap, idx) => {
            if (showOnlyRough && !captionNeedsCheck(cap)) return null;
            const isActive = currentTime >= cap.start && currentTime <= cap.end;
            const rough = captionNeedsCheck(cap);
            const tokens = normalizeUrduText(cap.text).split(/\s+/).filter(Boolean);
            const isOpen = focusedCapId === cap.id;

            // Lines you are not editing stay on one row, so many captions fit on screen at once.
            if (!isOpen) {
              const openLine = () => {
                setFocusedCapId(cap.id);
                onSeek(cap.start);
              };
              return (
                <div
                  key={cap.id}
                  ref={(el) => {
                    rowRefs.current[cap.id] = el;
                  }}
                  role="button"
                  tabIndex={0}
                  onClick={openLine}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openLine();
                    }
                  }}
                  title="Click to edit this line"
                  className={`flex items-center gap-3 px-3.5 py-1.5 sm:px-4 cursor-pointer transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-amber-500/60 ${
                    isActive ? 'bg-amber-500/[0.10] hover:bg-amber-500/[0.14]' : 'hover:bg-slate-800/40'
                  }`}
                >
                  <span
                    className={`shrink-0 font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded ${
                      isActive ? 'bg-amber-500 text-on-accent' : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    #{idx + 1}
                  </span>
                  <span className="shrink-0 w-[4.4rem] font-mono text-[11px] tabular-nums text-slate-400">
                    {formatClock(cap.start)}
                  </span>
                  {cap.verseRef && (
                    <span
                      dir="rtl"
                      lang="ar"
                      title="Surah and Ayah of this verse"
                      className="shrink-0 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[11px] leading-5 text-emerald-300"
                    >
                      {cap.verseRef}
                    </span>
                  )}
                  <span
                    dir="rtl"
                    lang="ur"
                    className="min-w-0 flex-1 truncate py-1 text-right font-urdu text-lg leading-9 text-slate-100"
                  >
                    {cap.text || <span className="text-xs text-slate-600">(empty line)</span>}
                  </span>
                  {rough && (
                    <span title="Timing is a rough guess. Open the line and check it against the sound." className="shrink-0">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                    </span>
                  )}
                  <span className="shrink-0 font-mono text-[10px] tabular-nums text-slate-500">
                    {Math.max(0, cap.end - cap.start).toFixed(1)}s
                  </span>
                </div>
              );
            }

            return (
              <div
                key={cap.id}
                ref={(el) => {
                  rowRefs.current[cap.id] = el;
                }}
                onClick={() => onSeek(cap.start)}
                className={`p-3.5 sm:p-4 transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-amber-500/[0.08] hover:bg-amber-500/[0.11]'
                    : 'hover:bg-slate-800/40'
                }`}
              >
                {/* Row 1: Line Number, Start/End Timings & Simple Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                  <div className="flex items-center gap-2 text-xs">
                    <span
                      className={`font-mono font-semibold px-2 py-0.5 rounded ${
                        isActive
                          ? 'bg-amber-500 text-on-accent'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      #{idx + 1}
                    </span>
                    {cap.verseRef && (
                      <span
                        dir="rtl"
                        lang="ar"
                        title="Surah and Ayah of this verse"
                        className="shrink-0 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[11px] leading-5 text-emerald-300"
                      >
                        {cap.verseRef}
                      </span>
                    )}

                    <div
                      className="flex items-center bg-app border border-slate-800 rounded-md px-1.5 py-0.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => handleNudge(cap.id, 'start', -0.1)}
                        className="px-1 text-slate-400 hover:text-ink font-mono text-xs"
                        title="-0.1s"
                      >
                        −
                      </button>
                      <input
                        type="number"
                        step="0.1"
                        value={cap.start}
                        onChange={(e) => handleTimeInput(cap.id, 'start', e.target.value)}
                        className="w-13 text-center bg-transparent text-xs font-mono tabular-nums text-slate-200 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleNudge(cap.id, 'start', 0.1)}
                        className="px-1 text-slate-400 hover:text-ink font-mono text-xs"
                        title="+0.1s"
                      >
                        +
                      </button>
                    </div>

                    <span className="text-slate-500">to</span>

                    <div
                      className="flex items-center bg-app border border-slate-800 rounded-md px-1.5 py-0.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => handleNudge(cap.id, 'end', -0.1)}
                        className="px-1 text-slate-400 hover:text-ink font-mono text-xs"
                        title="-0.1s"
                      >
                        −
                      </button>
                      <input
                        type="number"
                        step="0.1"
                        value={cap.end}
                        onChange={(e) => handleTimeInput(cap.id, 'end', e.target.value)}
                        className="w-13 text-center bg-transparent text-xs font-mono tabular-nums text-slate-200 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleNudge(cap.id, 'end', 0.1)}
                        className="px-1 text-slate-400 hover:text-ink font-mono text-xs"
                        title="+0.1s"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  {/* Clean Action Buttons */}
                  <div
                    className="flex items-center gap-1.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleFadeOut(cap.id)}
                      className={`px-2 py-1 text-[11px] font-medium rounded transition-colors ${
                        cap.fadeOut
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                          : 'bg-slate-800/80 text-slate-400 hover:text-slate-200 border border-slate-700/80'
                      }`}
                    >
                      Fade Out
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSplitAtCursor(idx)}
                      disabled={tokens.length < 2}
                      className="px-2 py-1 text-[11px] font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 border border-slate-700 rounded transition-colors flex items-center gap-1"
                    >
                      <Scissors className="w-3 h-3 text-amber-400" />
                      Split
                    </button>

                    {idx < captions.length - 1 && (
                      <button
                        type="button"
                        onClick={() => handleMergeWithNext(idx)}
                        className="px-2 py-1 text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded transition-colors flex items-center gap-1"
                      >
                        <Merge className="w-3 h-3 text-sky-400" />
                        Merge
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setFocusedCapId(null)}
                      className="p-1 text-slate-400 hover:text-ink bg-slate-800/70 hover:bg-slate-800 border border-slate-700/80 rounded transition-colors"
                      title="Done editing this line"
                    >
                      <ChevronUp className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteCaption(idx)}
                      className="p-1 text-slate-400 hover:text-red-400 bg-slate-800/70 hover:bg-slate-800 border border-slate-700/80 rounded transition-colors"
                      title="Delete line"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {rough && (
                  <p className="mb-2 flex items-start gap-1.5 text-[11px] leading-snug text-amber-300" onClick={(e) => e.stopPropagation()}>
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
                    <span className="flex-1">
                      The timing of this line is a rough guess. Play it, then fix it with the − / + buttons or by dragging the word markers in the timeline.
                    </span>
                    <button
                      type="button"
                      onClick={() => handleMarkChecked(cap.id)}
                      className="shrink-0 px-2 py-0.5 rounded-md border border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20 font-medium"
                      title="The timing already matches the sound: stop flagging this line"
                    >
                      Timing is fine
                    </button>
                  </p>
                )}

                {/* Row 2: Editable RTL Nastaliq Urdu Line Box (Type directly here!) */}
                <div onClick={(e) => e.stopPropagation()}>
                  <input
                    ref={(el) => {
                      inputRefs.current[cap.id] = el;
                    }}
                    type="text"
                    dir="rtl"
                    lang="ur"
                    value={cap.text}
                    onFocus={() => setFocusedCapId(cap.id)}
                    onChange={(e) => {
                      cursorMapRef.current[cap.id] = e.target.selectionStart || 0;
                      handleTextChange(cap.id, e.target.value);
                    }}
                    onClick={(e) => {
                      cursorMapRef.current[cap.id] =
                        (e.target as HTMLInputElement).selectionStart || 0;
                    }}
                    onKeyUp={(e) => {
                      cursorMapRef.current[cap.id] =
                        (e.target as HTMLInputElement).selectionStart || 0;
                    }}
                    onBlur={handleBlurNormalize}
                    className="w-full px-4 py-3 bg-app border border-slate-800 focus:border-amber-500/70 rounded-lg text-xl font-urdu text-ink placeholder-slate-600 focus:outline-none transition-colors"
                    placeholder="اردو یا پنجابی مصرعہ یہاں ٹائپ کریں..."
                  />
                </div>

                {/* Quick Contextual Inline Urdu Marks & Ligatures Tray */}
                {(focusedCapId === cap.id || activeCaption?.id === cap.id) && (
                  <div
                    className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-xs bg-slate-900/60 p-1.5 rounded-md border border-slate-800/80"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex flex-wrap items-center gap-1" dir="rtl">
                      {[
                        { ch: 'ؔ', name: 'تخلص (Takhallus)' },
                        { ch: 'ؐ', name: 'صلّی اللہ علیہ والہ وسلّم' },
                        { ch: 'ؑ', name: 'علیہ السلام' },
                        { ch: 'ؓ', name: 'رضی اللہ عنہ' },
                        { ch: 'ء', name: 'ہمزہ (Hamza)' },
                        { ch: 'ۂ', name: 'ۂ (He Hamza)' },
                        { ch: 'ں', name: 'نون غنہ' },
                        { ch: '\u0651', name: 'تشدید' },
                        { ch: '\u064E', name: 'زبر' },
                        { ch: '\u0650', name: 'زیر' },
                        { ch: '\u064F', name: 'پیش' },
                      ].map(({ ch, name }) => (
                        <button
                          key={name}
                          type="button"
                          onClick={() => handleInsertChar(ch)}
                          className="min-w-6 h-6 px-1.5 flex items-center justify-center text-xs font-urdu bg-app hover:bg-amber-500/20 text-slate-300 hover:text-amber-200 border border-slate-800 rounded transition-colors"
                          title={`Insert ${name}`}
                        >
                          {ch === '\u0651' ? 'ـّـ' : ch === '\u064E' ? 'ـَـ' : ch === '\u0650' ? 'ـِـ' : ch === '\u064F' ? 'ـُـ' : ch}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleCleanUrdu(cap.id)}
                      className="px-2 py-0.5 rounded bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-medium transition-colors"
                      title="Remove tatweel (ـ) and normalize Urdu punctuation"
                    >
                      Clean Urdu ✨
                    </button>
                  </div>
                )}

                {/* Translation (second line in the video); shown for every line once any line has one */}
                {(translatedCount > 0 || !!cap.translation) && (
                  <div className="mt-2" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="text"
                      dir="auto"
                      value={cap.translation ?? ''}
                      onChange={(e) => onUpdateCaptions(setTranslation(captions, cap.id, e.target.value))}
                      aria-label={`Translation (${project?.style.translationLanguage || translateLanguage})`}
                      placeholder={`Translation (${project?.style.translationLanguage || translateLanguage})`}
                      className="w-full px-3 py-1.5 bg-app border border-slate-800 focus:border-amber-500/70 rounded-lg text-sm text-ink placeholder-slate-600 focus:outline-none transition-colors"
                    />
                  </div>
                )}

                {/* Row 3: Interactive Word Chips — Click ANY word to correct it or replace across all lines */}
                {tokens.length > 0 && (
                  <div
                    className="mt-2 flex flex-wrap items-center gap-1"
                    dir="rtl"
                    lang="ur"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {tokens.map((wordText, wIdx) => {
                      const wordMeta = cap.words?.[wIdx];
                      const isLowConf = (wordMeta?.confidence ?? 0.95) < 0.85;
                      const isEditingThisChip =
                        editingWordChip?.capIdx === idx &&
                        editingWordChip?.wordIdx === wIdx;

                      return (
                        <React.Fragment key={`${cap.id}-w-${wIdx}`}>
                          {isEditingThisChip ? (
                            <div
                              dir="ltr"
                              className="inline-flex items-center gap-1 bg-slate-900 border border-amber-500 rounded-md px-1.5 py-0.5"
                            >
                              <input
                                type="text"
                                dir="rtl"
                                lang="ur"
                                autoFocus
                                value={editingWordChip.value}
                                onChange={(e) =>
                                  setEditingWordChip({
                                    ...editingWordChip,
                                    value: e.target.value,
                                  })
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleApplyWordChipEdit(false);
                                  } else if (e.key === 'Escape') {
                                    setEditingWordChip(null);
                                  }
                                }}
                                className="w-24 px-1.5 py-0.5 text-sm font-urdu bg-app text-ink rounded focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => handleApplyWordChipEdit(false)}
                                className="px-1.5 py-0.5 text-[10px] font-semibold bg-amber-500 text-on-accent rounded flex items-center gap-0.5"
                                title="Save word in this line (Enter)"
                              >
                                <Check className="w-3 h-3" />
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => handleApplyWordChipEdit(true)}
                                className="px-1.5 py-0.5 text-[10px] font-medium bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 rounded"
                                title="Replace this word in ALL lines of the song"
                              >
                                All Lines
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const word = editingWordChip.value.trim();
                                  if (!word) return;
                                  addMyWord(word)
                                    .then((ok) => setMyWordNote(ok ? `Added ${word} to My words` : 'My words is full'))
                                    .catch(() => setMyWordNote('Could not save My words'));
                                }}
                                className="px-1.5 py-0.5 text-[10px] font-medium bg-sky-500/15 text-sky-300 border border-sky-500/40 rounded"
                                title={myWordNote || 'Add this spelling to My words, so the next transcription spells it this way'}
                              >
                                {myWordNote.startsWith('Added') && myWordNote.includes(editingWordChip.value.trim()) ? 'In My words ✓' : '+ My words'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingWordChip(null)}
                                className="p-0.5 text-slate-400 hover:text-ink"
                                title="Cancel"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                if (wordMeta) onSeek(wordMeta.start);
                                setEditingWordChip({
                                  capIdx: idx,
                                  wordIdx: wIdx,
                                  originalWord: wordText,
                                  value: wordText,
                                });
                              }}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs transition-colors ${
                                isLowConf
                                  ? 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border border-amber-500/35'
                                  : 'bg-slate-800/60 hover:bg-slate-700/80 text-slate-300 border border-transparent hover:border-slate-600'
                              }`}
                              title="Click to edit this word (or replace across all lines)"
                            >
                              <span className="font-urdu text-sm">{wordText}</span>
                              {wordMeta?.end !== undefined && wordMeta?.start !== undefined && (
                                <span className="text-[9px] text-slate-400 font-mono tracking-tighter px-0.5 rounded bg-black/30" dir="ltr">
                                  {(wordMeta.end - wordMeta.start).toFixed(1)}s
                                </span>
                              )}
                              {isLowConf && (
                                <AlertTriangle className="w-2.5 h-2.5 text-amber-400 shrink-0" />
                              )}
                            </button>
                          )}

                          {wIdx < tokens.length - 1 && (
                            <button
                              type="button"
                              onClick={() => handleSplitAtWordIndex(idx, wIdx)}
                              className="px-1 py-0.5 text-[11px] text-slate-500 hover:text-amber-400 hover:bg-amber-500/10 rounded transition-colors"
                              title="Split line here"
                            >
                              ✂
                            </button>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

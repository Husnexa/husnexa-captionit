import React, { useRef, useState, useEffect } from 'react';
import {
  Scissors,
  Merge,
  Trash2,
  Plus,
  AlertTriangle,
  Keyboard,
  Replace,
  Clock,
  Check,
  X,
  Sparkles,
  Loader2,
  FileText,
  Zap,
} from 'lucide-react';
import { Caption, Word } from '../types/studio';
import {
  clampNonOverlappingCaptions,
  localRomanToUrdu,
  normalizeUrduText,
  parseSrtOrVtt,
  segmentWordsToCaptions,
} from '../utils/urduSegmenter';

interface CaptionEditorPanelProps {
  captions: Caption[];
  videoDuration: number;
  currentTime: number;
  onUpdateCaptions: (next: Caption[]) => void;
  onSeek: (timeSec: number) => void;
  words?: Word[];
  onImportCaptions?: (captions: Caption[]) => void;
}

const URDU_PUNJABI_SPECIAL_CHARS = [
  'ٹ',
  'ڈ',
  'ڑ',
  'ں',
  'ہ',
  'ھ',
  'ے',
  'ئ',
  'ؤ',
  'گ',
  'چ',
  'پ',
  'ژ',
  'خ',
  'غ',
  'ق',
  'ع',
  '۔',
];

export const CaptionEditorPanel: React.FC<CaptionEditorPanelProps> = ({
  captions,
  videoDuration,
  currentTime,
  onUpdateCaptions,
  onSeek,
  words,
  onImportCaptions,
}) => {
  const cursorMapRef = useRef<Record<string, number>>({});
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const srtInputRef = useRef<HTMLInputElement | null>(null);

  const [focusedCapId, setFocusedCapId] = useState<string | null>(null);
  const [showTypingHelper, setShowTypingHelper] = useState<boolean>(false);
  const [showMoreTools, setShowMoreTools] = useState<boolean>(false);
  const [showFindReplace, setShowFindReplace] = useState<boolean>(false);
  const [followPlayhead, setFollowPlayhead] = useState<boolean>(true);

  const handleSrtUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseSrtOrVtt(text, videoDuration);
      if (parsed.length === 0) {
        alert('Could not find any usable subtitles in this file. Please verify it is a valid .srt or .vtt file.');
        return;
      }
      if (onImportCaptions) {
        onImportCaptions(parsed);
      } else {
        onUpdateCaptions(parsed);
      }
    } catch {
      alert('Failed to read subtitle file.');
    } finally {
      if (srtInputRef.current) srtInputRef.current.value = '';
    }
  };

  const handleRechunk = (mode: 'punchy' | 'classic') => {
    // Use the words attached to the current captions first. project.words is the original
    // transcript, so relying on it would silently undo text edits made in this panel.
    const wordsFromCaptions = captions.flatMap((c) => {
      if (c.words && c.words.length > 0) return c.words;
      const tokens = c.text.split(/\s+/).filter(Boolean);
      const step = (c.end - c.start) / Math.max(1, tokens.length);
      return tokens.map((text, idx) => ({
        text,
        start: Number((c.start + idx * step).toFixed(2)),
        end: Number((c.start + (idx + 0.9) * step).toFixed(2)),
      }));
    });
    const allWords = wordsFromCaptions.length > 0 ? wordsFromCaptions : words ?? [];
    if (allWords.length === 0) return;
    const rechunked = segmentWordsToCaptions(allWords, videoDuration, { mode });
    if (onImportCaptions) {
      onImportCaptions(rechunked);
    } else {
      onUpdateCaptions(rechunked);
    }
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

  // Auto-scroll active caption into view during playback when Follow Playhead is enabled
  useEffect(() => {
    if (!followPlayhead || !activeCaption) return;
    const el = rowRefs.current[activeCaption.id];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [activeCaption?.id, followPlayhead]);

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
      return {
        ...c,
        [field]: Math.max(0, Math.min(videoDuration, updatedVal)),
      };
    });
    onUpdateCaptions(clampNonOverlappingCaptions(next, videoDuration));
  };

  const handleGlobalShift = (deltaSec: number) => {
    const next = captions.map((c) => ({
      ...c,
      start: Number(Math.max(0, Math.min(videoDuration - 0.3, c.start + deltaSec)).toFixed(2)),
      end: Number(Math.max(0.3, Math.min(videoDuration, c.end + deltaSec)).toFixed(2)),
    }));
    onUpdateCaptions(clampNonOverlappingCaptions(next, videoDuration));
  };

  const handleTimeInput = (id: string, field: 'start' | 'end', rawValue: string) => {
    const parsed = parseFloat(rawValue);
    if (Number.isNaN(parsed)) return;
    const next = captions.map((c) =>
      c.id === id ? { ...c, [field]: parsed } : c
    );
    onUpdateCaptions(clampNonOverlappingCaptions(next, videoDuration));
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

    const firstCap: Caption = {
      id: `${target.id}a`,
      start: target.start,
      end: Number(Math.max(target.start + 0.25, splitTime - 0.02).toFixed(2)),
      text: firstText,
      fadeOut: false,
      words: firstWords,
    };

    const secondCap: Caption = {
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
    const current = captions[captionIndex];
    const nextCap = captions[captionIndex + 1];

    const merged: Caption = {
      id: current.id,
      start: current.start,
      end: nextCap.end,
      text: normalizeUrduText(`${current.text} ${nextCap.text}`),
      fadeOut: nextCap.fadeOut,
      words:
        current.words && nextCap.words
          ? [...current.words, ...nextCap.words]
          : undefined,
    };

    const nextList = [...captions];
    nextList.splice(captionIndex, 2, merged);
    const reindexed = clampNonOverlappingCaptions(nextList, videoDuration).map((c, idx) => ({
      ...c,
      id: `c${idx + 1}`,
    }));
    onUpdateCaptions(reindexed);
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
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2 border-b border-slate-800 bg-[#0B0F17]/60">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowMoreTools((value) => !value)}
            className="rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1.5 text-xs text-slate-300 hover:text-white"
          >
            {showMoreTools ? 'Hide tools' : 'More editing tools'}
          </button>
          {showMoreTools && <>
          <button
            type="button"
            onClick={() => setShowTypingHelper((v) => !v)}
            className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors flex items-center gap-1.5 ${
              showTypingHelper
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                : 'bg-slate-800/70 text-slate-300 border-slate-700 hover:text-white'
            }`}
            title="Type Roman Urdu/Punjabi in English letters or click Urdu characters"
          >
            <Keyboard className="w-3.5 h-3.5" />
            Roman-to-Urdu &amp; Letters
          </button>

          <button
            type="button"
            onClick={() => setShowFindReplace((v) => !v)}
            className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors flex items-center gap-1.5 ${
              showFindReplace
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                : 'bg-slate-800/70 text-slate-300 border-slate-700 hover:text-white'
            }`}
            title="Find and replace a word across all lines"
          >
            <Replace className="w-3.5 h-3.5" />
            Find &amp; Replace Word
          </button>

          <div className="hidden sm:flex items-center gap-1 bg-[#0B0F17] border border-slate-800 rounded-lg px-2 py-0.5 text-[11px] text-slate-400">
            <Clock className="w-3 h-3 text-amber-400" />
            <span>Shift All:</span>
            <button
              type="button"
              onClick={() => handleGlobalShift(-0.2)}
              className="px-1.5 py-0.5 hover:text-white hover:bg-slate-800 rounded font-mono"
              title="Move all captions 0.2s earlier"
            >
              -0.2s
            </button>
            <button
              type="button"
              onClick={() => handleGlobalShift(0.2)}
              className="px-1.5 py-0.5 hover:text-white hover:bg-slate-800 rounded font-mono"
              title="Move all captions 0.2s later"
            >
              +0.2s
            </button>
          </div>
          {/* Subtitle (SRT / VTT) Import */}
          <label
            className="px-2.5 py-1 text-xs font-medium bg-slate-800/70 hover:bg-slate-700/80 text-slate-300 border border-slate-700 rounded-lg cursor-pointer transition-colors flex items-center gap-1.5 whitespace-nowrap"
            title="Import an existing .srt or .vtt subtitle file"
          >
            <FileText className="w-3.5 h-3.5 text-amber-400" />
            Import SRT / VTT
            <input
              ref={srtInputRef}
              type="file"
              accept=".srt,.vtt,text/plain"
              onChange={handleSrtUpload}
              className="hidden"
            />
          </label>

          {/* Chunking Presets */}
          <div className="flex items-center gap-1 bg-[#0B0F17] border border-slate-800 rounded-lg p-0.5 text-[11px]">
            <span className="text-slate-400 px-1.5 flex items-center gap-1">
              <Zap className="w-3 h-3 text-amber-400" /> Style:
            </span>
            <button
              type="button"
              onClick={() => handleRechunk('punchy')}
              className="px-2 py-0.5 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/25 rounded transition-colors whitespace-nowrap"
              title="Re-segment captions into rapid 2-4 word lines (ideal for TikTok & Reels)"
            >
              Shorts (2-3 words)
            </button>
            <button
              type="button"
              onClick={() => handleRechunk('classic')}
              className="px-2 py-0.5 bg-slate-800/70 hover:bg-slate-700 text-slate-300 rounded transition-colors whitespace-nowrap"
              title="Re-segment captions into standard poetic 5-7 word lines"
            >
              Classic (5-7 words)
            </button>
          </div>

          <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 cursor-pointer">
            <input
              type="checkbox"
              checked={followPlayhead}
              onChange={(e) => setFollowPlayhead(e.target.checked)}
              className="rounded border-slate-700 bg-slate-900 text-amber-500"
            />
            Follow video
          </label>
          </>}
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
        <div className="shrink-0 px-3 sm:px-4 py-2.5 bg-[#0D131F] border-b border-slate-800 space-y-2">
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
              className="flex-1 min-w-[200px] px-2.5 py-1 text-xs bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-500"
            />
            <button
              type="button"
              disabled={isTransliterating || !romanInput.trim()}
              onClick={() => handleConvertRoman('insert')}
              className="px-2.5 py-1 text-xs font-semibold bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 rounded-md transition-colors flex items-center gap-1 whitespace-nowrap shrink-0"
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

          {/* One-Click Special Urdu & Punjabi Characters */}
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[11px] text-slate-400 mr-1">Insert Letter:</span>
            {URDU_PUNJABI_SPECIAL_CHARS.map((ch) => (
              <button
                key={ch}
                type="button"
                onClick={() => handleInsertChar(ch)}
                className="w-6 h-6 flex items-center justify-center text-sm font-urdu bg-[#0B0F17] hover:bg-amber-500/20 text-slate-200 hover:text-amber-300 border border-slate-800 hover:border-amber-500/40 rounded transition-colors"
                title={`Insert ${ch} at cursor`}
              >
                {ch}
              </button>
            ))}
            <span className="text-[11px] text-slate-500 ml-auto hidden xl:inline">
              Tip: Click any word chip below a line to correct just that word
            </span>
          </div>
        </div>
      )}

      {/* Collapsible Bar 2: Batch Find & Replace Word Across All Captions */}
      {showFindReplace && (
        <div className="shrink-0 px-3 sm:px-4 py-2 bg-[#0D131F] border-b border-slate-800 flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-300 font-medium">Find Word:</span>
          <input
            type="text"
            dir="rtl"
            lang="ur"
            value={findWord}
            onChange={(e) => setFindWord(e.target.value)}
            placeholder="غلط لفظ..."
            className="w-28 sm:w-36 px-2.5 py-1 text-sm font-urdu bg-[#0B0F17] border border-slate-700 rounded-md text-white focus:outline-none focus:border-amber-500"
          />
          <span className="text-xs text-slate-400">Replace With:</span>
          <input
            type="text"
            dir="rtl"
            lang="ur"
            value={replaceWord}
            onChange={(e) => setReplaceWord(e.target.value)}
            placeholder="درست لفظ..."
            className="w-28 sm:w-36 px-2.5 py-1 text-sm font-urdu bg-[#0B0F17] border border-slate-700 rounded-md text-white focus:outline-none focus:border-amber-500"
          />
          <button
            type="button"
            onClick={handleFindReplaceAll}
            className="px-3 py-1 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-md transition-colors"
          >
            Replace in All Lines
          </button>
          {replaceFeedback && (
            <span className="text-xs text-emerald-300">{replaceFeedback}</span>
          )}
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
              className="px-4 py-2 text-xs font-semibold bg-amber-500 text-slate-950 rounded-lg hover:bg-amber-400 transition-colors"
            >
              Add First Urdu Line
            </button>
          </div>
        ) : (
          captions.map((cap, idx) => {
            const isActive = currentTime >= cap.start && currentTime <= cap.end;
            const tokens = normalizeUrduText(cap.text).split(/\s+/).filter(Boolean);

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
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      #{idx + 1}
                    </span>

                    <div
                      className="flex items-center bg-[#0B0F17] border border-slate-800 rounded-md px-1.5 py-0.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => handleNudge(cap.id, 'start', -0.1)}
                        className="px-1 text-slate-400 hover:text-white font-mono text-xs"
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
                        className="px-1 text-slate-400 hover:text-white font-mono text-xs"
                        title="+0.1s"
                      >
                        +
                      </button>
                    </div>

                    <span className="text-slate-500">to</span>

                    <div
                      className="flex items-center bg-[#0B0F17] border border-slate-800 rounded-md px-1.5 py-0.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => handleNudge(cap.id, 'end', -0.1)}
                        className="px-1 text-slate-400 hover:text-white font-mono text-xs"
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
                        className="px-1 text-slate-400 hover:text-white font-mono text-xs"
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
                      onClick={() => handleDeleteCaption(idx)}
                      className="p-1 text-slate-400 hover:text-red-400 bg-slate-800/70 hover:bg-slate-800 border border-slate-700/80 rounded transition-colors"
                      title="Delete line"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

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
                    className="w-full px-4 py-3 bg-[#0B0F17] border border-slate-800 focus:border-amber-500/70 rounded-lg text-xl font-urdu text-white placeholder-slate-600 focus:outline-none transition-colors"
                    placeholder="اردو یا پنجابی مصرعہ یہاں ٹائپ کریں..."
                  />
                </div>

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
                                className="w-24 px-1.5 py-0.5 text-sm font-urdu bg-[#0B0F17] text-white rounded focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => handleApplyWordChipEdit(false)}
                                className="px-1.5 py-0.5 text-[10px] font-semibold bg-amber-500 text-slate-950 rounded flex items-center gap-0.5"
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
                                onClick={() => setEditingWordChip(null)}
                                className="p-0.5 text-slate-400 hover:text-white"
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

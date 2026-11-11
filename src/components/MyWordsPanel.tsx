import React, { useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { fetchMyWords, saveMyWords, MAX_MY_WORDS, MAX_MY_WORD_LENGTH, MY_WORDS_EVENT } from '../utils/myWords';

/**
 * Editor for "My words": names and words the speech engines should spell exactly like this.
 * Used the next time a clip is transcribed.
 */
export const MyWordsPanel: React.FC = () => {
  const [words, setWords] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  const [status, setStatus] = useState('');

  useEffect(() => {
    let alive = true;
    fetchMyWords()
      .then((list) => alive && setWords(list))
      .catch(() => alive && setStatus('Could not load My words.'));
    const onChange = (event: Event) => setWords(((event as CustomEvent).detail as string[]) || []);
    window.addEventListener(MY_WORDS_EVENT, onChange);
    return () => {
      alive = false;
      window.removeEventListener(MY_WORDS_EVENT, onChange);
    };
  }, []);

  const save = async (next: string[]) => {
    try {
      setWords(await saveMyWords(next));
      setStatus('Saved. Used the next time you transcribe.');
    } catch (err: any) {
      setStatus(err?.message || 'Could not save My words.');
    }
  };

  const add = () => {
    // Several words can be added at once, separated by commas.
    const items = draft.split(/[,،]/).map((w) => w.trim()).filter(Boolean);
    if (items.length === 0) return;
    if (words.length >= MAX_MY_WORDS) {
      setStatus(`The list is full (${MAX_MY_WORDS} words). Remove one first.`);
      return;
    }
    setDraft('');
    void save([...words, ...items]);
  };

  return (
    <div className="shrink-0 px-3 sm:px-4 py-2 bg-[#0D131F] border-b border-slate-800 flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-slate-300 font-medium">My words:</span>
        <input
          type="text"
          dir="rtl"
          value={draft}
          maxLength={MAX_MY_WORD_LENGTH * 4}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') add();
          }}
          placeholder="نام، برانڈ، پنجابی لفظ"
          className="w-48 px-2 py-1 text-sm font-urdu bg-[#0B0F17] border border-slate-700 rounded text-white focus:outline-none focus:border-amber-500"
        />
        <button
          type="button"
          onClick={add}
          className="px-2 py-1 text-xs font-medium bg-amber-500 text-slate-950 rounded flex items-center gap-1"
        >
          <Plus className="w-3 h-3" />
          Add
        </button>
        <span className="text-[11px] text-slate-500">
          Names and words the transcription should spell exactly like this. Separate several with commas.
        </span>
      </div>
      {words.length > 0 && (
        <div className="flex flex-wrap gap-1.5" dir="rtl">
          {words.map((word) => (
            <span key={word} className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-800/70 pl-1 pr-2 py-0.5 text-sm font-urdu text-slate-200">
              {word}
              <button
                type="button"
                onClick={() => void save(words.filter((w) => w !== word))}
                className="p-0.5 text-slate-400 hover:text-white"
                title={`Remove ${word}`}
                aria-label={`Remove ${word}`}
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      {status && <span className="text-[11px] text-slate-400">{status}</span>}
    </div>
  );
};

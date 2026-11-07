import React, { useMemo, useState } from 'react';
import { Bookmark, BookmarkPlus, Delete, Trash2, X } from 'lucide-react';

/** Splits a string into whole emojis (keeps flags, skin tones and joined emojis in one piece). */
export function splitEmojis(value: string): string[] {
  const text = (value || '').trim();
  if (!text) return [];
  const Seg = (Intl as any).Segmenter;
  if (typeof Seg === 'function') {
    return [...new Seg(undefined, { granularity: 'grapheme' }).segment(text)]
      .map((s: any) => s.segment as string)
      .filter((s) => s.trim().length > 0);
  }
  return Array.from(text).filter((s) => s.trim().length > 0);
}

const EMOJI_CATEGORIES: { id: string; label: string; emojis: string[] }[] = [
  {
    id: 'sad',
    label: 'Sad & heartbreak',
    emojis: [
      '😭', '😢', '🥺', '😞', '😔', '😩', '😿', '💔', '🥀', '🖤', '🌧️', '☔', '🌑', '🕯️', '🕊️', '🍂', '🥲', '😪', '🫠', '😶‍🌫️',
      '😓', '🫂', '⛈️', '🌫️', '🪦', '🧿', '🩹', '🫥', '💧', '🌃',
    ],
  },
  {
    id: 'love',
    label: 'Love',
    emojis: [
      '❤️', '💕', '💞', '💓', '💗', '💖', '💘', '💝', '😍', '🥰', '😘', '😻', '💑', '💏', '🌹', '💐', '🫶', '💌', '🩷', '🧡',
      '💛', '💚', '💙', '💜', '🤍', '🤎', '❣️', '😚', '🥹', '🌷',
    ],
  },
  {
    id: 'fire',
    label: 'Fire & power',
    emojis: [
      '🔥', '👑', '✨', '⚡', '💥', '💫', '🌟', '⭐', '💎', '🏆', '🦁', '🐅', '🦅', '🗡️', '⚔️', '🛡️', '💪', '😈', '👊', '🎯',
      '🚀', '💯', '🔱', '🏹', '🐺', '🦂', '🌋', '☄️', '🎖️', '🥇',
    ],
  },
  {
    id: 'faces',
    label: 'Faces',
    emojis: [
      '😀', '😂', '🤣', '😊', '😇', '🙂', '😉', '😎', '🤩', '🥳', '😏', '😌', '🤔', '🙄', '😴', '🤯', '😱', '😤', '😡', '🤭',
      '🫡', '😮', '🥶', '🥵', '🤗', '😬', '🫢', '🤫', '🤐', '😵‍💫',
    ],
  },
  {
    id: 'hands',
    label: 'Hands & gestures',
    emojis: [
      '🙏', '🤲', '👏', '🙌', '👍', '👎', '✌️', '🤞', '🤟', '🤘', '👌', '🤌', '👈', '👉', '☝️', '👆', '👇', '🫰', '🤝', '✋',
      '🖐️', '🤚', '👋', '🫱', '🫲', '💅', '✍️', '🫳', '🫴', '🤙',
    ],
  },
  {
    id: 'spirit',
    label: 'Spiritual & faith',
    emojis: [
      '🌙', '☪️', '🕌', '🕋', '📿', '🤲', '🙏', '☮️', '🪔', '🌅', '🌄', '🌠', '✝️', '🕉️', '☸️', '⭐', '🔯', '🪬', '📖', '🧿',
      '🌌', '🕊️', '🪷', '🌿', '🍃', '☁️', '🌈', '🪽', '👼', '🛐',
    ],
  },
  {
    id: 'night',
    label: 'Night, drinks & mood',
    emojis: [
      '🌙', '🌃', '🌌', '☕', '🍵', '🍷', '🥂', '🍸', '🚬', '🕰️', '⏳', '💭', '🎧', '🎶', '🎵', '🎤', '🎸', '🎹', '🎻', '🥁',
      '📻', '🎼', '🛣️', '🚗', '🏍️', '✈️', '🏙️', '🌆', '🌇', '🧳',
    ],
  },
  {
    id: 'nature',
    label: 'Nature & animals',
    emojis: [
      '🌸', '🌺', '🌻', '🌼', '🌹', '🥀', '🍁', '🌴', '🌊', '🏔️', '🌅', '🌙', '☀️', '🌤️', '🦋', '🐦', '🕊️', '🦚', '🦢', '🐎',
      '🐪', '🐆', '🐯', '🦌', '🐢', '🐝', '🌾', '🌵', '🍀', '🪻',
    ],
  },
  {
    id: 'symbols',
    label: 'Symbols & signs',
    emojis: [
      '✔️', '❌', '❗', '❓', '⚠️', '♾️', '🔔', '📌', '📍', '🔒', '🔑', '💰', '💸', '📞', '📷', '🎬', '🎥', '🎞️', '📺', '📱',
      '🔴', '🟢', '🔵', '🟡', '⚫', '⚪', '🔶', '🔷', '▶️', '⏸️',
    ],
  },
  {
    id: 'celebrate',
    label: 'Celebrate',
    emojis: [
      '🎉', '🎊', '🥳', '🎁', '🎈', '🎂', '🍾', '🎆', '🎇', '🧨', '🪅', '🏅', '👯', '💃', '🕺', '🎭', '🪩', '🎪', '🎠', '🍰',
      '🍬', '🍫', '🍕', '🍔', '🍟', '🍿', '🥤', '🍉', '🍓', '🥭',
    ],
  },
];

const SAVED_KEY = 'ucs.emoji.clusters.v1';

function loadSaved(): string[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(SAVED_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

interface EmojiPickerProps {
  value: string;
  onChange: (next: string) => void;
  /** Longest cluster allowed, so the caption area stays readable. */
  maxEmojis?: number;
  /** Starter combos shown above the grid. */
  presets?: string[];
  compact?: boolean;
}

export const EmojiPicker: React.FC<EmojiPickerProps> = ({
  value,
  onChange,
  maxEmojis = 5,
  presets = [],
  compact = false,
}) => {
  const [category, setCategory] = useState<string>(EMOJI_CATEGORIES[0].id);
  const [saved, setSaved] = useState<string[]>(() => loadSaved());
  const [typed, setTyped] = useState('');
  const picked = useMemo(() => splitEmojis(value), [value]);
  const current = EMOJI_CATEGORIES.find((c) => c.id === category) || EMOJI_CATEGORIES[0];
  const isSaved = value.trim().length > 0 && saved.includes(value.trim());

  const setCluster = (list: string[]) => onChange(list.slice(0, maxEmojis).join(''));
  const add = (emoji: string) => {
    if (picked.length >= maxEmojis) return;
    setCluster([...picked, emoji]);
  };

  const persist = (next: string[]) => {
    setSaved(next);
    try {
      window.localStorage.setItem(SAVED_KEY, JSON.stringify(next));
    } catch {}
  };

  const addTyped = () => {
    const extra = splitEmojis(typed).filter((s) => /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(s));
    if (extra.length === 0) return;
    setCluster([...picked, ...extra]);
    setTyped('');
  };

  const chip = 'px-2 py-1 text-base rounded-lg border bg-[#111827] hover:border-slate-600 border-slate-800';

  return (
    <div className="space-y-3">
      {/* The cluster being built */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-h-[42px] flex-1 min-w-[140px] flex flex-wrap items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-700 bg-[#111827]">
          {picked.length === 0 && <span className="text-xs text-slate-500">Pick emojis below…</span>}
          {picked.map((emoji, i) => (
            <button
              key={`${emoji}-${i}`}
              type="button"
              onClick={() => setCluster(picked.filter((_, idx) => idx !== i))}
              title="Click to remove"
              className="group relative text-2xl leading-none px-1 rounded hover:bg-red-500/15"
            >
              {emoji}
              <X className="hidden group-hover:block absolute -top-1 -right-1 w-3 h-3 text-red-400" />
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setCluster(picked.slice(0, -1))}
          disabled={picked.length === 0}
          title="Remove the last emoji"
          className="p-2 rounded-lg border border-slate-700 bg-[#111827] text-slate-300 hover:bg-slate-800 disabled:opacity-40"
        >
          <Delete className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => onChange('')}
          disabled={picked.length === 0}
          title="Clear all"
          className="p-2 rounded-lg border border-slate-700 bg-[#111827] text-slate-300 hover:bg-slate-800 disabled:opacity-40"
        >
          <Trash2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          disabled={picked.length === 0}
          onClick={() => {
            const v = value.trim();
            persist(isSaved ? saved.filter((s) => s !== v) : [v, ...saved].slice(0, 30));
          }}
          title={isSaved ? 'Remove from My emojis' : 'Save to My emojis'}
          className={`px-2.5 py-2 text-xs rounded-lg border flex items-center gap-1.5 whitespace-nowrap disabled:opacity-40 ${
            isSaved
              ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
              : 'border-slate-700 bg-[#111827] text-slate-200 hover:bg-slate-800'
          }`}
        >
          {isSaved ? <Bookmark className="w-3.5 h-3.5" /> : <BookmarkPlus className="w-3.5 h-3.5" />}
          {isSaved ? 'Saved' : 'Save mine'}
        </button>
      </div>
      <p className="text-[11px] text-slate-500 -mt-1">
        {picked.length}/{maxEmojis} emojis. Click one below to add it, click one above to remove it.
      </p>

      {/* My saved combos */}
      {saved.length > 0 && (
        <div>
          <p className="text-[11px] uppercase tracking-wide text-slate-500 mb-1">My emojis</p>
          <div className="flex flex-wrap gap-1.5">
            {saved.map((cluster) => (
              <span key={cluster} className="inline-flex items-center">
                <button
                  type="button"
                  onClick={() => onChange(cluster)}
                  className={`${chip} ${value.trim() === cluster ? '!border-amber-500/60 bg-amber-500/15' : ''} rounded-r-none`}
                >
                  {cluster}
                </button>
                <button
                  type="button"
                  onClick={() => persist(saved.filter((s) => s !== cluster))}
                  title="Delete this saved combo"
                  className="px-1.5 self-stretch rounded-r-lg border border-l-0 border-slate-800 bg-[#111827] text-slate-500 hover:text-red-400"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Ready-made combos */}
      {presets.length > 0 && (
        <div>
          <p className="text-[11px] uppercase tracking-wide text-slate-500 mb-1">Ready-made combos</p>
          <div className="flex flex-wrap gap-1.5">
            {presets.map((cluster) => (
              <button
                key={cluster}
                type="button"
                onClick={() => onChange(cluster)}
                className={`${chip} ${value.trim() === cluster ? '!border-amber-500/60 bg-amber-500/15' : ''}`}
              >
                {cluster}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Emoji grid */}
      <div>
        <div className="flex flex-wrap gap-1 mb-2">
          {EMOJI_CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategory(c.id)}
              className={`px-2.5 py-1 text-[11px] rounded-full border whitespace-nowrap ${
                c.id === category
                  ? 'bg-amber-500 text-slate-950 border-amber-500 font-semibold'
                  : 'border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
        <div
          className={`grid gap-1 rounded-lg border border-slate-800 bg-[#0B0F17] p-2 ${
            compact ? 'grid-cols-8 sm:grid-cols-10 max-h-36' : 'grid-cols-8 sm:grid-cols-10 max-h-44'
          } overflow-y-auto`}
        >
          {current.emojis.map((emoji, i) => (
            <button
              key={`${emoji}-${i}`}
              type="button"
              onClick={() => add(emoji)}
              disabled={picked.length >= maxEmojis}
              className="text-xl leading-none py-1.5 rounded-md hover:bg-slate-800 disabled:opacity-40"
              title="Add"
            >
              {emoji}
            </button>
          ))}
        </div>
      </div>

      {/* Any other emoji: paste or type */}
      <div className="flex items-center gap-2">
        <input
          type="text"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addTyped();
            }
          }}
          placeholder="Paste any emoji here (Win + . opens the Windows emoji keyboard)"
          className="flex-1 px-3 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded-lg text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-amber-500"
        />
        <button
          type="button"
          onClick={addTyped}
          disabled={typed.trim().length === 0}
          className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-700 bg-[#111827] hover:bg-slate-800 text-slate-200 disabled:opacity-40"
        >
          Add
        </button>
      </div>
    </div>
  );
};

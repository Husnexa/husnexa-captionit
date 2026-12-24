import React, { useState } from 'react';

/**
 * A seconds box that applies the number only when the person is done (Enter, or leaving the box).
 * Applying every key would move the caption to second 1 on the way to typing 13.
 */
export const TimeField: React.FC<{
  value: number;
  max: number;
  label: string;
  onCommit: (seconds: number) => void;
}> = ({ value, max, label, onCommit }) => {
  const [draft, setDraft] = useState<string | null>(null);

  const commit = () => {
    if (draft === null) return;
    const seconds = Number.parseFloat(draft);
    setDraft(null);
    if (Number.isFinite(seconds) && seconds !== value) onCommit(Math.min(max, Math.max(0, seconds)));
  };

  return (
    <input
      type="number"
      step="0.1"
      aria-label={label}
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') setDraft(null);
      }}
      className="w-13 text-center bg-transparent text-xs font-mono tabular-nums text-slate-200 focus:outline-none"
    />
  );
};

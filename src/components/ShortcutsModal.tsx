import React, { useEffect } from 'react';
import { Keyboard, X } from 'lucide-react';

const GROUPS: { title: string; items: { keys: string[]; what: string }[] }[] = [
  {
    title: 'Playing',
    items: [
      { keys: ['Space'], what: 'Play or pause' },
      { keys: ['←', '→'], what: 'Back or forward 1 second' },
      { keys: ['Shift', '← / →'], what: 'Back or forward 0.2 seconds' },
    ],
  },
  {
    title: 'Editing captions',
    items: [
      { keys: ['S'], what: 'Split the caption at the playhead' },
      { keys: ['['], what: 'Start the selected caption at the playhead' },
      { keys: [']'], what: 'End the selected caption at the playhead' },
      { keys: ['M'], what: 'Merge the selected caption with the next one' },
      { keys: ['Delete'], what: 'Delete the selected blocks' },
      { keys: ['Shift', 'Delete'], what: 'Ripple delete selected blocks' },
      { keys: ['Ctrl', 'D'], what: 'Duplicate the selected blocks' },
      { keys: ['Alt', '← / →'], what: 'Nudge the selected blocks 0.1 s (add Shift for 0.5 s)' },
      { keys: ['Ctrl', 'Z'], what: 'Undo' },
      { keys: ['Ctrl', 'Y'], what: 'Redo (or Ctrl + Shift + Z)' },
    ],
  },
  {
    title: 'Timeline',
    items: [
      { keys: ['Scroll'], what: 'Move along the timeline' },
      { keys: ['Ctrl', 'scroll'], what: 'Zoom in or out (or pinch on a trackpad)' },
      { keys: ['Click'], what: 'Jump to that moment' },
      { keys: ['Drag a block'], what: 'Move it (with the other selected blocks); drag its edges to trim' },
      { keys: ['Shift / Ctrl', 'click'], what: 'Add or remove a block from the selection' },
      { keys: ['Drag on empty space'], what: 'Select every block inside the box' },
      { keys: ['Ctrl', 'A'], what: 'Select all unlocked blocks' },
      { keys: ['Alt', 'drag'], what: 'Move without snapping (or snap, when the magnet is off)' },
      { keys: ['Esc'], what: 'Clear the selection' },
      { keys: ['Drag a white line'], what: 'Move the boundary between two words' },
      { keys: ['?'], what: 'Show this list' },
    ],
  },
  {
    title: 'Navigation',
    items: [
      { keys: ['1–4'], what: 'Switch right-panel tabs: Captions & Script, Templates, Style & FX, Media & Audio' },
      { keys: ['5'], what: 'Toggle Save Video (Export) / Back to Edit' },
      { keys: ['F'], what: 'Toggle Focus Mode (expand video preview)' },
    ],
  },
];

export const ShortcutsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-[#0f172a]/40 p-4 backdrop-blur-sm"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        className="flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-700 bg-panel shadow-2xl"
      >
        <header className="flex items-center justify-between gap-4 border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Keyboard className="h-4 w-4 text-amber-400" />
            <h2 id="shortcuts-title" className="text-lg font-semibold text-ink">Keyboard shortcuts</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 p-2 text-slate-300 hover:bg-slate-800"
            aria-label="Close shortcuts"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="space-y-5 overflow-y-auto px-5 py-5">
          {GROUPS.map((group) => (
            <div key={group.title}>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">{group.title}</h3>
              <ul className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-app">
                {group.items.map((item) => (
                  <li key={item.what} className="flex items-center justify-between gap-4 px-3.5 py-2.5 text-xs">
                    <span className="text-slate-300">{item.what}</span>
                    <span className="flex shrink-0 items-center gap-1">
                      {item.keys.map((key) => (
                        <kbd
                          key={key}
                          className="rounded-md border border-slate-600 bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-100"
                        >
                          {key}
                        </kbd>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <p className="text-[11px] text-slate-500">Shortcuts pause while you are typing in a text box.</p>
        </div>
      </section>
    </div>
  );
};

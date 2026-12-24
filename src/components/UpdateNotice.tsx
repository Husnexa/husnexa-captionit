import React, { useState } from 'react';
import { Loader2, RefreshCw, X } from 'lucide-react';
import { useDesktopUpdate } from '../utils/desktopUpdate';

/**
 * A small card at the bottom right of the desktop app when a newer version is found.
 * Nothing downloads or installs until the person presses the button.
 */
export const UpdateNotice: React.FC = () => {
  const { state, download, install } = useDesktopUpdate();
  // "Later" / X hides the card for that version and step; the next step (e.g. downloaded) shows it again
  const [dismissedFor, setDismissedFor] = useState<string | null>(null);

  if (!state) return null;
  const cardId = `${state.status} ${state.version}`;
  const show =
    dismissedFor !== cardId &&
    (state.status === 'available' ||
      state.status === 'downloading' ||
      state.status === 'ready' ||
      (state.status === 'error' && state.version !== null));
  if (!show) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 w-72 rounded-xl border border-slate-700 bg-panel p-3.5 shadow-2xl text-ink"
    >
      <div className="flex items-start gap-2">
        <RefreshCw className="mt-0.5 w-4 h-4 shrink-0 text-emerald-400" />
        <div className="min-w-0 flex-1">
          {state.status === 'available' && (
            <>
              <p className="text-sm font-semibold">A new version is ready</p>
              <p className="mt-0.5 text-xs text-slate-400">
                Version {state.version} is available (you have {state.currentVersion}). Your projects stay as they are.
              </p>
              <div className="mt-2.5 flex gap-2">
                <button
                  type="button"
                  onClick={() => void download()}
                  className="px-3 py-1.5 text-xs font-semibold text-on-accent bg-amber-500 hover:bg-amber-400 rounded-lg"
                >
                  Update now
                </button>
                <button
                  type="button"
                  onClick={() => setDismissedFor(cardId)}
                  className="px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800 rounded-lg"
                >
                  Later
                </button>
              </div>
            </>
          )}
          {state.status === 'downloading' && (
            <>
              <p className="text-sm font-semibold inline-flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Downloading update… {state.percent}%
              </p>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div className="h-full bg-amber-500 transition-[width]" style={{ width: `${state.percent}%` }} />
              </div>
            </>
          )}
          {state.status === 'ready' && (
            <>
              <p className="text-sm font-semibold">Update downloaded</p>
              <p className="mt-0.5 text-xs text-slate-400">
                The app closes for a moment and opens again on version {state.version}.
              </p>
              <button
                type="button"
                onClick={() => void install()}
                className="mt-2.5 px-3 py-1.5 text-xs font-semibold text-on-accent bg-amber-500 hover:bg-amber-400 rounded-lg"
              >
                Restart &amp; install
              </button>
            </>
          )}
          {state.status === 'error' && (
            <>
              <p className="text-sm font-semibold">The update did not finish</p>
              <p className="mt-0.5 text-xs text-slate-400">{state.message}</p>
              <button
                type="button"
                onClick={() => void download()}
                className="mt-2.5 px-3 py-1.5 text-xs font-semibold text-on-accent bg-amber-500 hover:bg-amber-400 rounded-lg"
              >
                Try again
              </button>
            </>
          )}
        </div>
        <button
          type="button"
          aria-label="Hide"
          onClick={() => setDismissedFor(cardId)}
          className="p-1 text-slate-500 hover:text-slate-300"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

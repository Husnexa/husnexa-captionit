import { useCallback, useEffect, useState } from 'react';

/** What the desktop app's updater (desktop/updater.cjs) tells the page. */
export type UpdateStatus = 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'ready' | 'error' | 'disabled';

export interface UpdateState {
  status: UpdateStatus;
  currentVersion: string;
  /** The newer version, once one is found. */
  version: string | null;
  /** Download progress, 0-100. */
  percent: number;
  message: string;
}

export interface DesktopUpdateApi {
  getState: () => Promise<UpdateState | null>;
  check: () => Promise<UpdateState | null>;
  download: () => Promise<UpdateState | null>;
  install: () => Promise<UpdateState | null>;
  onState: (callback: (state: UpdateState) => void) => () => void;
}

declare global {
  interface Window {
    /** Only present in the installed desktop app (electron-preload.cjs). */
    ucsDesktop?: { update?: DesktopUpdateApi };
  }
}

/** The text of the button / menu line for a state (pure, so it can be tested). */
export function updateLabel(state: UpdateState | null): string {
  if (!state) return 'Check for updates';
  switch (state.status) {
    case 'checking':
      return 'Checking for updates…';
    case 'none':
      return 'You have the latest version';
    case 'available':
      return `Update to version ${state.version ?? ''}`.trim();
    case 'downloading':
      return `Downloading update… ${state.percent}%`;
    case 'ready':
      return 'Restart to finish the update';
    case 'error':
      return 'Check for updates again';
    default:
      return 'Check for updates';
  }
}

/** Live update state for the page; `supported` is false in a browser and in the dev server. */
export function useDesktopUpdate() {
  const api = typeof window === 'undefined' ? undefined : window.ucsDesktop?.update;
  const [state, setState] = useState<UpdateState | null>(null);

  useEffect(() => {
    if (!api) return undefined;
    let alive = true;
    api.getState().then((s) => alive && s && setState(s)).catch(() => undefined);
    const stop = api.onState((s) => alive && setState(s));
    return () => {
      alive = false;
      stop();
    };
  }, [api]);

  const run = useCallback(
    async (action: 'check' | 'download' | 'install') => {
      if (!api) return;
      try {
        const next = await api[action]();
        if (next) setState(next);
      } catch {
        // the main process reports problems through the state
      }
    },
    [api],
  );

  return {
    supported: Boolean(api) && state?.status !== 'disabled',
    state,
    check: () => run('check'),
    download: () => run('download'),
    install: () => run('install'),
  };
}

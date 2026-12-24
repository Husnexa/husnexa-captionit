import React, { useCallback, useEffect, useRef, useState } from 'react';
import { APP_NAME, BRAND_LOGO_SRC } from './BrandMark';

/** How long the splash stays before fading out, counted from when the animation really starts. */
const HOLD_MS = 3500;
/** Length of the fade-out (matches the root's transition). */
const EXIT_MS = 500;
/** Start anyway if the logo has not loaded by then. */
const LOAD_TIMEOUT_MS = 1500;
/** Once the file is here, how long to wait for the browser to unpack it. */
const DECODE_TIMEOUT_MS = 200;
/** Music timed to the animation (the clapper shuts at 0.52 s); made by scripts/make-intro-music.py. */
const MUSIC_SRC = '/audio/intro.mp3';
const MUSIC_VOLUME = 0.6;

type Phase = 'wait' | 'enter' | 'exit' | 'done';

/**
 * Full-screen opening splash: animates the Husnexa logo on launch and fades into the studio.
 * The animation waits (paused on its first frame) until the logo is decoded, so it never plays over a blank image.
 */
export const SplashIntro: React.FC = () => {
  const [phase, setPhase] = useState<Phase>(() => {
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return 'done';
    }
    return 'wait';
  });
  const timers = useRef<number[]>([]);
  const music = useRef<HTMLAudioElement | null>(null);

  const later = useCallback((fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  }, []);

  const exit = useCallback(() => {
    setPhase((p) => (p === 'wait' || p === 'enter' ? 'exit' : p));
  }, []);

  // Start once the logo is ready (or after a short time limit).
  useEffect(() => {
    if (phase !== 'wait') return;
    let started = false;
    const start = () => {
      if (started) return;
      started = true;
      setPhase((p) => (p === 'wait' ? 'enter' : p));
    };
    let decodeLimit = 0;
    const img = new Image();
    img.onerror = start;
    img.onload = () => {
      // decode() can take over a second on a busy or hidden window: do not leave an empty screen for that long
      decodeLimit = window.setTimeout(start, DECODE_TIMEOUT_MS);
      img.decode().then(start, start);
    };
    img.src = BRAND_LOGO_SRC;
    const fallback = window.setTimeout(start, LOAD_TIMEOUT_MS);
    return () => {
      window.clearTimeout(fallback);
      window.clearTimeout(decodeLimit);
    };
  }, [phase]);

  // Music: loads while waiting, starts with the animation and fades with the splash (also when skipped).
  useEffect(() => {
    if (phase === 'wait' && !music.current) {
      const audio = new Audio(MUSIC_SRC);
      audio.preload = 'auto';
      audio.volume = MUSIC_VOLUME;
      music.current = audio;
    }
    const audio = music.current;
    if (!audio) return;
    if (phase === 'enter') {
      // A normal browser blocks sound before the first click; the splash then simply plays silently.
      audio.play().catch(() => {});
    }
    if (phase === 'exit') {
      const startedAt = performance.now();
      const fade = window.setInterval(() => {
        audio.volume = MUSIC_VOLUME * Math.max(0, 1 - (performance.now() - startedAt) / EXIT_MS);
      }, 20);
      return () => window.clearInterval(fade);
    }
    if (phase === 'done') audio.pause();
  }, [phase]);

  // Hold, then fade out.
  useEffect(() => {
    if (phase === 'enter') later(exit, HOLD_MS);
    if (phase === 'exit') later(() => setPhase('done'), EXIT_MS);
  }, [phase, later, exit]);

  // Clear every timer on unmount.
  useEffect(
    () => () => {
      timers.current.forEach((id) => window.clearTimeout(id));
      music.current?.pause();
    },
    [],
  );

  // Esc / Enter / Space skip the splash, without reaching the studio's shortcuts (Space = play).
  useEffect(() => {
    if (phase === 'done' || phase === 'exit') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopImmediatePropagation();
        exit();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [phase, exit]);

  if (phase === 'done') return null;

  return (
    <div
      role="status"
      aria-label={`Loading ${APP_NAME}`}
      onClick={exit}
      style={{ transitionDuration: `${EXIT_MS}ms` }}
      className={`ucs-splash fixed inset-0 z-[100] flex flex-col items-center justify-center select-none transition-[opacity,scale] ease-out ${
        phase === 'wait' ? '' : 'ucs-splash-play'
      } ${phase === 'exit' ? 'opacity-0 scale-[1.03] pointer-events-none' : 'opacity-100 scale-100'}`}
    >
      <div className="relative flex flex-col items-center">
        {/* Ambient sky-blue aura behind the logo */}
        <div
          aria-hidden="true"
          className="ucs-splash-glow pointer-events-none absolute -inset-8 rounded-full blur-3xl"
        />

        {/* Logo with animated clapper arm, slate recoil, impact flash, and diagonal sheen */}
        <div className="ucs-splash-logo relative">
          {/* Invisible sizing base so layout dimensions match the full logo */}
          <img src={BRAND_LOGO_SRC} alt="" draggable={false} className="block w-[240px] sm:w-[288px] h-auto opacity-0" />

          {/* Bottom slate body */}
          <img
            src={BRAND_LOGO_SRC}
            alt=""
            draggable={false}
            className="ucs-splash-slate pointer-events-none absolute inset-0 h-full w-full"
            style={{ clipPath: 'polygon(0% 42%, 4% 41.5%, 50% 29%, 100% 18%, 100% 100%, 0% 100%)' }}
          />

          {/* Top clapper arm hinged at the left corner */}
          <img
            src={BRAND_LOGO_SRC}
            alt=""
            draggable={false}
            className="ucs-splash-arm pointer-events-none absolute inset-0 h-full w-full"
            style={{ clipPath: 'polygon(0% 0%, 100% 0%, 100% 18%, 50% 29%, 4% 41.5%, 0% 42%)' }}
          />

          {/* Brief light burst along the seam when the clapper snaps shut */}
          <div
            aria-hidden="true"
            className="ucs-splash-clap-flash pointer-events-none absolute left-[8%] right-[6%] top-[27%] h-3 rounded-full blur-md"
            style={{ background: 'radial-gradient(ellipse at center, rgba(255,255,255,0.95) 0%, rgba(56,189,248,0.7) 45%, transparent 75%)' }}
          />

          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-hidden"
            style={{
              WebkitMaskImage: `url('${BRAND_LOGO_SRC}')`,
              maskImage: `url('${BRAND_LOGO_SRC}')`,
              WebkitMaskSize: '100% 100%',
              maskSize: '100% 100%',
              WebkitMaskRepeat: 'no-repeat',
              maskRepeat: 'no-repeat',
            }}
          >
            <div
              className="ucs-splash-sheen h-full w-1/2"
              style={{ background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.55), transparent)' }}
            />
          </div>
        </div>

        {/* Title, credit and progress bar; follows html.dark so the splash matches the active app theme. */}
        <div className="ucs-splash-text mt-6 flex flex-col items-center text-center">
          <h1 className="ucs-splash-title font-display text-xl sm:text-2xl font-bold tracking-tight">
            Husnexa{' '}
            <span className="ucs-splash-brand bg-clip-text text-transparent">
              Captionit
            </span>
          </h1>
          <p className="ucs-splash-subtitle mt-1 text-[11px] font-medium tracking-wider uppercase">
            by M.Husnan With ❤️
          </p>
          <div className="ucs-splash-track mt-4 h-[3px] w-40 overflow-hidden rounded-full">
            <div
              className="ucs-splash-bar h-full w-full rounded-full"
              style={{ background: 'linear-gradient(90deg, #0ea5e9, #3b82f6, #6366f1)' }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

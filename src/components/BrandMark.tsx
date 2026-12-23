import React, { useEffect, useRef } from 'react';

export const APP_NAME = 'Husnexa Captionit';
export const BRAND_LOGO_SRC = '/logo.png';

/** Transparent clapperboard for the header and opening splash. */
export const BrandLogo: React.FC<{ size?: number; className?: string }> = ({ size = 34, className }) => (
  <img
    src={BRAND_LOGO_SRC}
    alt=""
    aria-hidden="true"
    style={{ height: size, width: 'auto' }}
    className={`object-contain ${className ?? ''}`.trim()}
  />
);

/** Pause between two claps of the header logo. */
const CLAP_EVERY_MS = 4000;
const CLAP_MS = 700;

/** The clapper arm and the slate are the same picture, cut along the seam (same cut as SplashIntro). */
const ARM_CLIP = 'polygon(0% 0%, 100% 0%, 100% 18%, 50% 29%, 4% 41.5%, 0% 42%)';
const SLATE_CLIP = 'polygon(0% 42%, 4% 41.5%, 50% 29%, 100% 18%, 100% 100%, 0% 100%)';

/**
 * Logo + name, used in the top bar. Every few seconds the clapper snaps, the name hops and the heart beats.
 * Each round is a short one-shot animation of `transform` only (no layout or repaint of the page), so nothing
 * runs between rounds; hidden windows and `prefers-reduced-motion` get none.
 */
export const BrandWordmark: React.FC = () => {
  const arm = useRef<HTMLImageElement>(null);
  const name = useRef<HTMLSpanElement>(null);
  const heart = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const timer = window.setInterval(() => {
      if (document.hidden || reduced?.matches) return;
      arm.current?.animate?.(
        [
          { transform: 'rotate(0deg)', easing: 'ease-out' },
          { transform: 'rotate(-14deg)', offset: 0.45, easing: 'ease-in' },
          { transform: 'rotate(3deg)', offset: 0.65 },
          { transform: 'rotate(0deg)' },
        ],
        { duration: CLAP_MS },
      );
      // Both answer the snap (65% of the clap)
      const delay = CLAP_MS * 0.62;
      name.current?.animate?.(
        [{ transform: 'none' }, { transform: 'translateY(-2px)', offset: 0.35 }, { transform: 'none' }],
        { duration: 420, delay, easing: 'ease-out' },
      );
      heart.current?.animate?.(
        [{ transform: 'scale(1)' }, { transform: 'scale(1.3)', offset: 0.35 }, { transform: 'scale(1)' }],
        { duration: 420, delay, easing: 'ease-out' },
      );
    }, CLAP_EVERY_MS);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <span className="flex items-center gap-2.5">
      <span className="relative shrink-0 drop-shadow-sm" aria-hidden="true">
        {/* Invisible copy that gives the box its size */}
        <BrandLogo size={34} className="block opacity-0" />
        <img src={BRAND_LOGO_SRC} alt="" className="absolute inset-0 h-full w-full" style={{ clipPath: SLATE_CLIP }} />
        <img
          ref={arm}
          src={BRAND_LOGO_SRC}
          alt=""
          className="absolute inset-0 h-full w-full"
          style={{ clipPath: ARM_CLIP, transformOrigin: '4% 34%' }}
        />
      </span>
      <span className="flex flex-col leading-none">
        <span ref={name} className="font-display text-[17px] font-bold tracking-tight text-ink sm:text-lg">
          Husnexa{' '}
          <span className="bg-gradient-to-r from-[#4F46E5] to-[#7C3AED] bg-clip-text text-transparent">Captionit</span>
        </span>
        <span className="mt-0.5 text-[11px] font-medium tracking-wide text-slate-500">
          by M.Husnan With <span ref={heart} className="inline-block">❤️</span>
        </span>
      </span>
    </span>
  );
};

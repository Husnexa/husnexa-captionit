import React from 'react';

export const APP_NAME = 'Husnexa Captionit';

/** The app logo: an indigo-violet tile with a caption bubble whose lines run right-to-left, like Urdu text.
 *  Kept in step with public/icon.svg (the window, installer and browser icon). */
export const BrandLogo: React.FC<{ size?: number; className?: string }> = ({ size = 32, className }) => (
  <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true" className={className}>
    <defs>
      <linearGradient id="hc-tile" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#818CF8" />
        <stop offset="55%" stopColor="#6366F1" />
        <stop offset="100%" stopColor="#7C3AED" />
      </linearGradient>
    </defs>
    <rect width="512" height="512" rx="120" fill="url(#hc-tile)" />
    <path
      d="M128 132h256a52 52 0 0 1 52 52v116a52 52 0 0 1-52 52H236l-74 62v-62h-34a52 52 0 0 1-52-52V184a52 52 0 0 1 52-52z"
      fill="#FFFFFF"
    />
    <rect x="176" y="198" width="204" height="30" rx="15" fill="#4F46E5" />
    <rect x="252" y="256" width="128" height="30" rx="15" fill="#7C3AED" opacity="0.78" />
    <circle cx="140" cy="213" r="18" fill="#0F172A" />
  </svg>
);

/** Logo + name, used in the top bar. */
export const BrandWordmark: React.FC = () => (
  <span className="flex items-center gap-2.5">
    <BrandLogo size={34} className="shrink-0 drop-shadow-sm" />
    <span className="flex flex-col leading-none">
      <span className="font-display text-[17px] font-bold tracking-tight text-ink sm:text-lg">
        Husnexa{' '}
        <span className="bg-gradient-to-r from-[#4F46E5] to-[#7C3AED] bg-clip-text text-transparent">Captionit</span>
      </span>
      <span className="mt-1 hidden text-[10px] font-medium uppercase tracking-[0.18em] text-slate-500 sm:block">
        Urdu, Punjabi &amp; Arabic captions
      </span>
    </span>
  </span>
);

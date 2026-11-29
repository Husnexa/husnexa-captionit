import React from 'react';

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

/** Logo + name, used in the top bar. */
export const BrandWordmark: React.FC = () => (
  <span className="flex items-center gap-2.5">
    <BrandLogo size={34} className="shrink-0 drop-shadow-sm" />
    <span className="flex flex-col leading-none">
      <span className="font-display text-[17px] font-bold tracking-tight text-ink sm:text-lg">
        Husnexa{' '}
        <span className="bg-gradient-to-r from-[#4F46E5] to-[#7C3AED] bg-clip-text text-transparent">Captionit</span>
      </span>
      <span className="mt-0.5 text-[10px] font-medium tracking-wide text-slate-500">
        by M.Husnan With ❤️
      </span>
    </span>
  </span>
);

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BANNER_PAD_X,
  bannerQuoteText,
  brushBannerBox,
  creditFollowsBanner,
  hexToRgba,
  isBrushLook,
  isDarkHex,
  resolveBannerBadge,
  showsBannerEmojis,
} from '../utils/brushBanner.ts';
import { STYLE_PACKS, applyStylePack } from '../utils/stylePacks.ts';
import { createInitialSampleJobs } from '../utils/samplePresets.ts';

describe('brush banner layout', () => {
  it('pads the text on both sides and centres a one-line banner on the caption', () => {
    const b = brushBannerBox(400, 50, 30, 2);
    assert.equal(b.w, 400 + BANNER_PAD_X * 2 * 2);
    assert.equal(b.top, -50);
    assert.equal(b.bottom, 50);
    assert.equal(b.h, 100);
    assert.equal(b.centerY, 0);
  });

  it('grows downwards to hold a translation line', () => {
    const b = brushBannerBox(400, 50, 120, 1);
    assert.equal(b.top, -50);
    assert.equal(b.bottom, 120);
    assert.equal(b.h, 170);
    assert.equal(b.centerY, 35);
  });
});

describe('emoji row and credit', () => {
  it('quotes the emojis with plain quotes and draws nothing for an empty set', () => {
    assert.equal(bannerQuoteText('🥺🥀'), '"🥺🥀"');
    assert.equal(bannerQuoteText('  '), '');
    assert.equal(bannerQuoteText(undefined), '');
  });

  it('shows the emoji row unless switched off', () => {
    assert.equal(showsBannerEmojis({}), true);
    assert.equal(showsBannerEmojis({ bannerEmojis: false }), false);
  });

  it('puts the credit under the banner only for brush looks with a credit, unless switched off', () => {
    assert.equal(creditFollowsBanner({ credit: '@me' }, 'brush'), true);
    assert.equal(creditFollowsBanner({ credit: '@me' }, 'noir-brush'), true);
    assert.equal(creditFollowsBanner({ credit: '@me' }, 'box'), false);
    assert.equal(creditFollowsBanner({ credit: '  ' }, 'brush'), false);
    assert.equal(creditFollowsBanner({ credit: '@me', creditUnderBanner: false }, 'paper'), false);
    assert.equal(isBrushLook('classic'), false);
  });
});

describe('styles keep the credit line', () => {
  it('no style sets a credit, and applying one keeps the person\'s credit, typography, and placement', () => {
    for (const pack of STYLE_PACKS) assert.equal(pack.style.credit, undefined, `${pack.id} must not set a credit`);
    const base = createInitialSampleJobs()[0].project;
    const project = {
      ...base,
      style: {
        ...base.style,
        credit: '@my_page',
        creditUnderBanner: false,
        creditScale: 1.4,
        creditColor: '#FACC15',
        creditFont: 'DM Sans',
        creditGap: 22,
      },
    };
    const next = applyStylePack(project, STYLE_PACKS.find((p) => p.id === 'drama-brush')!);
    assert.equal(next.style.credit, '@my_page');
    assert.equal(next.style.creditUnderBanner, false);
    assert.equal(next.style.creditScale, 1.4);
    assert.equal(next.style.creditColor, '#FACC15');
    assert.equal(next.style.creditFont, 'DM Sans');
    assert.equal(next.style.creditGap, 22);
    assert.equal(next.style.overlay?.captionLook, 'brush');
  });
});

describe('custom banner helpers', () => {
  it('supports custom banner padding in brushBannerBox', () => {
    const b = brushBannerBox(300, 40, 20, 2, 70);
    assert.equal(b.w, 300 + 70 * 2 * 2);
  });

  it('resolves independent captionBadge with fallback to emojis', () => {
    assert.equal(resolveBannerBadge({ emojis: '🥺🥀' }), '🥺🥀');
    assert.equal(resolveBannerBadge({ emojis: '🥺🥀', captionBadge: '🔥👑' }), '🔥👑');
    assert.equal(resolveBannerBadge({ emojis: '🥺🥀', captionBadge: '' }), '');
  });

  it('supports custom vertical padding (padY) and minimum width (minW) in brushBannerBox', () => {
    const padded = brushBannerBox(300, 40, 60, 2, 54, 12);
    assert.equal(padded.top, -64);
    assert.equal(padded.bottom, 84);
    assert.equal(padded.h, 148);

    const stretched = brushBannerBox(100, 40, 20, 2, 30, 0, 500);
    assert.equal(stretched.w, 500);

    const widerThanMin = brushBannerBox(400, 40, 20, 2, 50, 0, 500);
    assert.equal(widerThanMin.w, 600);
  });

  it('converts hex colors to rgba and detects dark fills', () => {
    assert.equal(hexToRgba('#DC2626', 0.5), 'rgba(220, 38, 38, 0.5)');
    assert.equal(isDarkHex('#0B0B0E'), true);
    assert.equal(isDarkHex('#FFFFFF'), false);
  });
});

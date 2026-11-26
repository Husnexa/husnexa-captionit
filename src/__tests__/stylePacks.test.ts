import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { STYLE_PACKS, STYLE_CATEGORIES, applyStylePack, applyCustomPreset, NO_GRADING } from '../utils/stylePacks.ts';
import { createInitialSampleJobs } from '../utils/samplePresets.ts';
import { FILTERS, FRAMES, PARTICLES } from '../utils/overlayFx.ts';
import { CAPTION_ANIMATIONS } from '../utils/captionAnimation.ts';

const byId = (id: string) => {
  const pack = STYLE_PACKS.find((p) => p.id === id);
  assert.ok(pack, `missing style pack ${id}`);
  return pack!;
};

describe('style packs', () => {
  it('has unique ids and a valid category for every pack', () => {
    const ids = STYLE_PACKS.map((p) => p.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const pack of STYLE_PACKS) assert.ok(STYLE_CATEGORIES.includes(pack.category), pack.id);
  });

  it('keeps every position inside the range the editor allows', () => {
    for (const pack of STYLE_PACKS) {
      const position = pack.style.position ?? 0.58;
      assert.ok(position >= 0.15 && position <= 0.8, `${pack.id} position ${position}`);
    }
  });

  it('replaces the previous style instead of stacking on it', () => {
    const project = createInitialSampleJobs()[0].project;
    const punchy = applyStylePack(project, byId('street-punjabi'));
    assert.equal(punchy.style.overlay?.wordHighlight, true);
    assert.equal(punchy.style.overlay?.progressBar, true);

    const gold = applyStylePack(punchy, byId('ghazal-gold'));
    assert.equal(gold.style.preset, 'ghazal-gold');
    assert.equal(gold.style.overlay?.wordHighlight, undefined, 'karaoke must not leak into the next style');
    assert.equal(gold.style.overlay?.progressBar, true, "the progress bar is the person's switch, kept across styles");
    assert.equal(gold.style.overlay?.captionLook, 'classic');
  });

  it("uses each style's own emoji blinking but keeps the PLAY label the person turned on", () => {
    const project = createInitialSampleJobs()[0].project;
    const blinking = applyStylePack({ ...project, style: { ...project.style, playLabel: true } }, byId('golden-hour-cinema'));
    assert.equal(blinking.style.emojiBlink, true);
    const still = applyStylePack(blinking, byId('quiet-minimal'));
    assert.equal(still.style.emojiBlink, false, 'the next style must be able to turn blinking off');
    assert.equal(still.style.playLabel, true);
  });

  it('turns VHS off for new styles and restores it for the retro presets', () => {
    const project = createInitialSampleJobs()[0].project;
    const clean = applyStylePack(project, byId('midnight-poetry'));
    assert.equal(clean.style.retro, false);
    assert.deepEqual(clean.style.grading, NO_GRADING);

    const retro = applyStylePack(clean, byId('retro-nastaliq'));
    assert.equal(retro.style.retro, true);
    assert.ok(retro.style.grading.scanlines > 0);
    // Only the person's own parts (title, progress bar switch) are left; no effects from the last style
    const { progressBar, titleCard, titleText, titleSubtext, titleSeconds, ...effects } = retro.style.overlay ?? {};
    assert.deepEqual(effects, {});
    assert.equal(progressBar, true);
    assert.equal(titleCard, false);
    assert.equal(titleText, '');
    assert.equal(titleSubtext, '');
    assert.equal(titleSeconds, 2.5);
  });

  it('keeps the opening title and a progress bar the person switched off when the style changes', () => {
    const base = createInitialSampleJobs()[0].project;
    const project = {
      ...base,
      style: {
        ...base.style,
        overlay: {
          ...base.style.overlay,
          progressBar: false,
          titleCard: true,
          titleText: 'میرا عنوان',
          titleLength: 'whole' as const,
          titleColor: '#FF0000',
          titleAccentColor: '#00FF00',
          titlePositionY: 0.78,
          titlePositionX: 0.25,
          titleBar: true,
          titleBarColor: '#111827',
          titleBarOpacity: 0.85,
          titleBarRadius: 12,
          titleBarPadding: 36,
        },
      },
    };
    for (const id of ['street-punjabi', 'ghazal-gold', 'retro-nastaliq']) {
      const next = applyStylePack(project, byId(id));
      assert.equal(next.style.overlay?.progressBar, false, `${id} turned the progress bar back on`);
      assert.equal(next.style.overlay?.titleCard, true);
      assert.equal(next.style.overlay?.titleText, 'میرا عنوان');
      assert.equal(next.style.overlay?.titleLength, 'whole');
      assert.equal(next.style.overlay?.titleColor, '#FF0000');
      assert.equal(next.style.overlay?.titleAccentColor, '#00FF00');
      assert.equal(next.style.overlay?.titlePositionY, 0.78);
      assert.equal(next.style.overlay?.titlePositionX, 0.25);
      assert.equal(next.style.overlay?.titleBar, true);
      assert.equal(next.style.overlay?.titleBarColor, '#111827');
      assert.equal(next.style.overlay?.titleBarOpacity, 0.85);
      assert.equal(next.style.overlay?.titleBarRadius, 12);
      assert.equal(next.style.overlay?.titleBarPadding, 36);
    }
  });

  it('keeps the person\'s font, credit line and captions', () => {
    const project = createInitialSampleJobs()[0].project;
    const custom = { ...project, style: { ...project.style, fontFamily: 'My Font', credit: '@me' } };
    const next = applyStylePack(custom, byId('chai-cafe'));
    assert.equal(next.style.fontFamily, 'My Font');
    assert.equal(next.style.credit, '@me');
    assert.equal(next.captions, custom.captions);
  });

  it('applies a saved preset without keeping the previous effects', () => {
    const project = createInitialSampleJobs()[0].project;
    const punchy = applyStylePack(project, byId('street-punjabi'));
    const saved = { ...project.style, overlay: undefined, fontFamily: 'Saved Font' };
    const next = applyCustomPreset({ ...punchy, style: { ...punchy.style, credit: '@me' } }, saved as any);
    assert.equal(next.style.overlay?.wordHighlight, undefined);
    assert.equal(next.style.fontFamily, 'Saved Font');
    assert.equal(next.style.credit, '@me');
  });

  it('keeps a caption spot placed by hand, and uses the style spot otherwise', () => {
    const project = createInitialSampleJobs()[0].project;
    const pack = byId('chai-cafe');
    const placed = { ...project, style: { ...project.style, position: 0.2, positionX: 0.3, positionLocked: true } };
    const kept = applyStylePack(placed, pack);
    assert.equal(kept.style.position, 0.2);
    assert.equal(kept.style.positionX, 0.3);
    assert.equal(kept.style.positionLocked, true);

    const loose = { ...placed, style: { ...placed.style, positionLocked: false } };
    const moved = applyStylePack(loose, pack);
    assert.equal(moved.style.position, pack.style.position ?? loose.style.position);
    assert.equal(moved.style.positionX, 0.5);

    const preset = { ...project.style, position: 0.7, positionX: 0.8, positionLocked: true };
    assert.equal(applyCustomPreset(placed, preset).style.position, 0.2);
    const fromPreset = applyCustomPreset(loose, preset);
    assert.equal(fromPreset.style.position, 0.7);
    assert.equal(fromPreset.style.positionX, 0.8);
    assert.equal(fromPreset.style.positionLocked, false);
  });
});

describe('poetry and drama styles', () => {
  it('every category has styles, Drama included', () => {
    for (const category of STYLE_CATEGORIES) {
      assert.ok(STYLE_PACKS.some((p) => p.category === category), `no styles in ${category}`);
    }
    assert.ok(STYLE_PACKS.filter((p) => p.category === 'Drama').length >= 5);
  });

  it('only uses filters, overlays, frames and animations the canvas can draw', () => {
    const filters = new Set(FILTERS.map((f) => f.id));
    const particles = new Set(PARTICLES.map((p) => p.id));
    const frames = new Set(FRAMES.map((f) => f.id));
    for (const pack of STYLE_PACKS) {
      const ov = pack.overlay;
      if (ov.filter) assert.ok(filters.has(ov.filter), `${pack.id} filter ${ov.filter}`);
      if (ov.particles) assert.ok(particles.has(ov.particles), `${pack.id} particles ${ov.particles}`);
      if (ov.frameOverlay) assert.ok(frames.has(ov.frameOverlay), `${pack.id} frame ${ov.frameOverlay}`);
      if (ov.animation) assert.ok(CAPTION_ANIMATIONS.includes(ov.animation), `${pack.id} animation ${ov.animation}`);
      for (const key of ['grain', 'lightLeaks', 'glow', 'vignette', 'tintAmount', 'filterAmount', 'particleAmount', 'fade'] as const) {
        const v = ov[key];
        if (v !== undefined) assert.ok(v >= 0 && v <= 1, `${pack.id} ${key} ${v}`);
      }
      if (ov.letterbox !== undefined) assert.ok(ov.letterbox >= 0 && ov.letterbox <= 0.2, `${pack.id} letterbox`);
    }
  });

  it('a filter, moving overlay and frame do not leak into the next style', () => {
    const project = createInitialSampleJobs()[0].project;
    const diary = applyStylePack(project, byId('purani-diary'));
    assert.equal(diary.style.overlay?.filter, 'vintage');
    assert.equal(diary.style.overlay?.frameOverlay, 'film');
    const next = applyStylePack(diary, byId('drama-subtitles'));
    assert.equal(next.style.overlay?.filter, 'teal-orange');
    assert.equal(next.style.overlay?.particles, undefined);
    assert.equal(next.style.overlay?.frameOverlay, undefined);
  });
});

describe('caption animation in styles', () => {
  it('a style replaces the previous animation', () => {
    const project = createInitialSampleJobs()[0].project;
    const animated = applyStylePack(project, byId('bounce-beat'));
    assert.equal(animated.style.overlay?.animation, 'bounce');
    const next = applyStylePack(animated, byId('quiet-minimal'));
    assert.equal(next.style.overlay?.animation, undefined, 'animation must not leak into the next style');
  });
});

describe('brush and paper banner styles', () => {
  it('includes the drama brush and other brush templates with valid brush looks', () => {
    const drama = byId('drama-brush');
    assert.ok(drama);
    assert.equal(drama.overlay.captionLook, 'brush');
    assert.equal(drama.category, 'Drama');
    assert.equal(drama.style.emojis, '🥺❤️‍🩹🥀🙏');

    const shayari = byId('shayari-brush');
    assert.ok(shayari);
    assert.equal(shayari.overlay.captionLook, 'brush');

    const parchment = byId('torn-parchment');
    assert.ok(parchment);
    assert.equal(parchment.overlay.captionLook, 'paper');

    const noir = byId('noir-ink-brush');
    assert.ok(noir);
    assert.equal(noir.overlay.captionLook, 'noir-brush');
  });
});


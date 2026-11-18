import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { STYLE_PACKS, STYLE_CATEGORIES, applyStylePack, applyCustomPreset, NO_GRADING } from '../utils/stylePacks.ts';
import { createInitialSampleJobs } from '../utils/samplePresets.ts';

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
    assert.equal(gold.style.overlay?.progressBar, undefined);
    assert.equal(gold.style.overlay?.captionLook, 'classic');
  });

  it('turns VHS off for new styles and restores it for the retro presets', () => {
    const project = createInitialSampleJobs()[0].project;
    const clean = applyStylePack(project, byId('midnight-poetry'));
    assert.equal(clean.style.retro, false);
    assert.deepEqual(clean.style.grading, NO_GRADING);

    const retro = applyStylePack(clean, byId('retro-nastaliq'));
    assert.equal(retro.style.retro, true);
    assert.ok(retro.style.grading.scanlines > 0);
    assert.deepEqual(retro.style.overlay, {});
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

describe('caption animation in styles', () => {
  it('a style replaces the previous animation', () => {
    const project = createInitialSampleJobs()[0].project;
    const animated = applyStylePack(project, byId('bounce-beat'));
    assert.equal(animated.style.overlay?.animation, 'bounce');
    const next = applyStylePack(animated, byId('quiet-minimal'));
    assert.equal(next.style.overlay?.animation, undefined, 'animation must not leak into the next style');
  });
});

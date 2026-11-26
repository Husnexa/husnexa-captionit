import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createInitialSampleJobs } from '../utils/samplePresets.ts';
import { STYLE_PACKS, applyStylePack } from '../utils/stylePacks.ts';
import {
  applyCustomTemplateEntry,
  captureCustomTemplate,
  mergeImportedTemplates,
  nextDuplicateName,
  parseCustomTemplates,
  renameCustomTemplate,
} from '../utils/customTemplates.ts';

describe('selective template apply scope', () => {
  it('preserves effects and emojis when only captionLook is enabled', () => {
    const base = createInitialSampleJobs()[0].project;
    const styled = {
      ...base,
      style: {
        ...base.style,
        emojis: '🕊️✨',
        position: 0.25,
        positionLocked: true,
        overlay: {
          ...base.style.overlay,
          filter: 'noir' as const,
          grain: 0.5,
          animation: 'fade' as const,
        },
      },
    };
    const dramaBrush = STYLE_PACKS.find((p) => p.id === 'drama-brush')!;
    const next = applyStylePack(styled, dramaBrush, {
      captionLook: true,
      animation: false,
      effects: false,
      emojis: false,
      layout: false,
    });
    assert.equal(next.style.overlay?.captionLook, 'brush');
    assert.equal(next.style.overlay?.captionColor, '#0f0f12');
    assert.equal(next.style.overlay?.filter, 'noir');
    assert.equal(next.style.overlay?.grain, 0.5);
    assert.equal(next.style.overlay?.animation, 'fade');
    assert.equal(next.style.emojis, '🕊️✨');
    assert.equal(next.style.position, 0.25);
  });
});

describe('custom templates management', () => {
  it('parses both legacy StyleConfig and modern CustomTemplateEntry maps', () => {
    const base = createInitialSampleJobs()[0].project;
    const parsed = parseCustomTemplates({
      LegacyLook: base.style,
      ModernLook: { style: base.style, aspect: '1:1', cornerRadius: 24, favorite: true },
      Broken: 'ignore-me',
    });
    assert.ok(parsed.LegacyLook);
    assert.equal(parsed.LegacyLook.aspect, undefined);
    assert.equal(parsed.ModernLook?.aspect, '1:1');
    assert.equal(parsed.ModernLook?.cornerRadius, 24);
    assert.equal(parsed.ModernLook?.favorite, true);
    assert.equal(parsed.Broken, undefined);
  });

  it('captures and re-applies framing when includeFraming is true', () => {
    const base = createInitialSampleJobs()[0].project;
    const square = {
      ...base,
      video: { ...base.video, aspect: '1:1' as const, width: 1080, height: 1080, cornerRadius: 28 },
    };
    const entry = captureCustomTemplate(square, { includeFraming: true });
    const applied = applyCustomTemplateEntry(base, 'Square Drama', entry);
    assert.equal(applied.style.preset, 'custom:Square Drama');
    assert.equal(applied.video.aspect, '1:1');
    assert.equal(applied.video.width, 1080);
    assert.equal(applied.video.height, 1080);
    assert.equal(applied.video.cornerRadius, 28);
  });

  it('renames, duplicates, and merges imported templates cleanly', () => {
    const base = createInitialSampleJobs()[0].project;
    const map = parseCustomTemplates({
      'My Look': { style: base.style, favorite: true },
    });
    const renamed = renameCustomTemplate(map, 'My Look', 'Drama Edit');
    assert.equal(renamed['My Look'], undefined);
    assert.equal(renamed['Drama Edit']?.favorite, true);

    const dupName = nextDuplicateName(renamed, 'Drama Edit');
    assert.equal(dupName, 'Drama Edit (2)');

    const { merged, addedCount } = mergeImportedTemplates(renamed, {
      templates: {
        'Drama Edit': { style: base.style },
        'New Look': { style: base.style },
      },
    });
    assert.equal(addedCount, 2);
    assert.ok(merged['Drama Edit']);
    assert.ok(merged['Drama Edit (2)']);
    assert.ok(merged['New Look']);
  });
});

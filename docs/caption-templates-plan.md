# Caption templates plan ("drama edit" brush banners and friends)

Goal: one-click templates like the popular Urdu drama / poetry Reels: a square, softly graded clip,
the line in black Nastaliq on a white brush-stroke banner, a quoted emoji row above it
(`"🥺❤️‍🩹🥀🙏"`) and the creator's handle under it (`🔥🥀 NAME 🥀🔥`). Then a family of related looks.

Status (2026-11-23): **Phase 1 done** (Antigravity's brush looks + Claude's fixes: banner follows the
animation, emoji row can be off and keeps its order, credit drawn as typed and anchored under the
banner without jumping, translation readable on light banners, styles never change the credit,
"Malik Edites" renamed "Drama Brush", emoji-set buttons). Phase 3's emoji presets are in too.
Phases 2-4 otherwise not started. The notes below describe the state before that work.

---

## What already exists

Committed:
- Caption looks `classic | box | outline | neon` (`OverlayConfig.captionLook`), drawn in
  `renderFrame` (`VideoStageCompositor.tsx`) and mirrored by `drawStylePreview` (`stylePreview.ts`).
- Animations incl. `word-pop` and `typewriter` (`captionAnimation.ts`).
- Credit line (`style.credit`, placed on its own with `creditX` / `creditY`, draggable).
- Emojis (`style.emojis`, emoji segments that blink at 5 Hz in silent gaps).
- Filters, grain, vignette, fade, particles (hearts, rain, dust…), aspect 1:1, slow framing.

Antigravity, uncommitted:
- `CaptionLook` gains `brush | paper | noir-brush`; labels in `OverlayPanel.tsx`, badges in `StyleGallery.tsx`.
- `src/utils/brushBanner.ts` (untracked): `drawBrushBanner`, `drawBrushTopQuote`, `drawBrushBottomCredit`.
  Deterministic (no `Math.random`), good.
- **Not yet wired in**: nothing calls these functions, no style pack uses the new looks.
- Points to fix when it lands:
  - `drawBrushTopQuote` falls back to a default emoji set when the string is empty, so the row can never be turned off.
  - `drawBrushBottomCredit` adds `🔥🍷` and upper-cases the handle on its own unless it already holds one of a few emojis. It should draw the credit exactly as typed; decoration belongs in the template's default text.
  - The credit under the banner ignores `creditX` / `creditY`; decide which wins (see Phase 1).

---

## Phase 1: finish the brush banner (the screenshots' look)

1. **Wire the looks into drawing.** In `renderFrame` and `drawStylePreview` (change both together, A5 in
   CLAUDE.md): when `isBrushLook(ov.captionLook)`, measure the caption block (all lines + translation),
   call `drawBrushBanner` behind the text, default the text colour to near-black (white for `noir-brush`),
   no outline/shadow on the text. The banner follows the caption's animation pose and alpha.
   Karaoke highlight still works (accent colour on the spoken word).
2. **Emoji row above the banner.** New `style.captionBadge?: string` (the quoted emojis), separate from
   `style.emojis` so the 5 Hz gap emojis keep working. Empty = no row. Drawn by `drawBrushTopQuote`
   anchored to the banner's top-left area (as in the screenshots) or centre (option).
3. **Credit under the banner.** New `style.creditAnchor?: 'free' | 'caption'` (default `free` = today's
   behaviour). With `caption`, the credit sits under the banner and moves with it; dragging the credit
   switches back to `free`. Applies to every look, not only brush.
4. **Wider banner shapes.** Banner width = text width + padding, at least ~60% of the frame, with the ragged
   ends sticking out past the text (the screenshots' banner is wider than the words).
5. **UI.** Caption look picker shows the three looks with small previews; the emoji-row field and
   "Credit under caption" switch appear in the caption style panel.
6. **Templates (style packs)** in `NEW_PACKS`, category "Drama edits":
   - **Drama Brush** (white brush, black text, 1:1-friendly position ~0.72, fade 0.15, grain 0.2, vignette 0.3, badge `🥺❤️‍🩹🥀🙏`)
   - **Torn Paper** (paper, warm filter)
   - **Noir Ink** (noir-brush, white text, mono/desaturated filter)
   Packs set look, colours, badge, grade and credit anchor; they never overwrite the person's credit text.
7. **Project files.** `.ucs.json` import keeps the new fields (`normaliseImportedProject`); old projects
   get the defaults (no badge, `free` credit).
8. **Tests.** Banner geometry (pure maths split out of `drawBrushBanner`: width/height from text box,
   padding, clamping inside the frame) and the credit anchor position.

Done when: picking "Drama Brush" on a 1:1 clip gives the screenshots' look in the preview, the
gallery preview and the saved MP4, frame for frame.

## Phase 2: more banner and label looks (one entry each, same pipeline)

All drawn procedurally on the canvas from a seeded shape so preview and export match:
- **Marker swipe**: highlighter stroke behind each line (yellow, pink, green), slightly tilted.
- **Tape strip**: masking tape across the text, torn ends, small tilt.
- **Double brush**: two offset strokes in two colours.
- **Grunge patch / ink splash**: rough blot behind the text.
- **Chalk underline**: rough line under the caption only.
- **Glass box**: frosted, blurred panel of the picture behind the text.
- **Chat bubble**: WhatsApp-style bubble, alternating sides per line (good for dialogue).
- **Colour variants** of brush (black, red, yellow) as pack settings, not new looks.

## Phase 3: template extras

- **Emoji row presets**: menu of sets ("Sad 🥺💔🥀", "Fire 🔥💯", "Love ❤️🌹", "Dua 🤲🕌") next to the badge field.
- **Two-tone key words**: tap a word chip → "Highlight this word"; stored per word (`Word.emphasis?`), drawn in the accent colour all the time (not karaoke).
- **Slow zoom (Ken Burns)** as a pack setting: gentle zoom-in over each clip, combined with the manual zoom and auto-reframe.
- **Hook text**: a big headline for the first 1-3 s (reuses the title card, new placement + look).
- **Beat flash / shake**: white flash or small shake on loud hits, found from the waveform peaks.
- **Heartbeat pulse**: the picture scales gently with the music loudness.

## Phase 4: workflow

- **Full templates**: My presets saves badge, credit anchor, banner look, grade and framing together, and can be exported/imported as a small file to share.
- **Saved handle**: the credit text is remembered in app settings and filled into every new project.
- **Batch apply**: pick several saved clips, apply one template, save all MP4s (builds on batch export).

---

## Order and size

| Phase | Size | Depends on |
| :--- | :--- | :--- |
| 1 Brush banner | medium (most of it is wiring + 3 packs) | Antigravity's brush work committed |
| 2 More looks | small each | Phase 1 (shared banner geometry) |
| 3 Extras | small to medium each, independent | Phase 1 for the badge presets only |
| 4 Workflow | medium | Phases 1-3 settled |

Suggested first build after Phase 1: Sad-edit pack polish (Phase 3 slow zoom + emoji presets), then
marker swipe and tape (Phase 2), since those are the most posted looks in this niche.

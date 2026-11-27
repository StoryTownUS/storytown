# `src/components/vpb/card` — ONE CARD (owner GO 2026-11-13)

"A card is a container; it should be ONE thing — fix once, every kind gets it."
**Every canvas card is StCard. New kind = StCard + its back.**

## Files
- `StCard.tsx` — `StCard`: every canvas card's root (`data-st-card="<node type>"`). Props: `head` (an `StCardHead`),
  `media` (a `CardMedia`), `back` (given → front/back flip; `flipped`), `children` (handles, overlays, body),
  `selected` / `busy` / `failed` (root classes `is-*`), `light` (zoomed-out look), `faceClass` (a kind's older flip
  classes, e.g. the shot's `segment-flip` / `segment-face`). `StCardHead`: the ONE header line — `num`, `mark`, `parts`
  (`·` between) and trailing children; kinds keep their inner classes (`segment-card__num`, `tool-card__name`…).
- `CardMedia.tsx` — THE ONE PICTURE FRAME. `kind` image|video|audio, `src`, `poster`, `asked` (shape until measured),
  `shapeKey` (vault key so still + video agree), `shape` (a parent's own measure), `measure`, `live` (video mounts only
  for the hovered/selected card by default), `player` (the shot's ▶ play-with-sound, `ShotVideo`), `empty`, overlays as
  children, `bare` (light card: the poster alone, no frame box). Sets `--card-ar`; sound = `<audio controls>` in a slim row.
- `light-box.ts` (light-size round 2, 2026-11-14) — the light box every kind DECLARES with its component: `withLightBox(C,
  fn)` / `lightBoxOf(C)`; `LightBox` = width (CSS var + px) · fixed `rows` · optional `frame` {url, key, asked} · or a fixed
  CSS `h` (`--card-h`); `{ never }` = never a light card (output, sceneAudioNode, groupNode). `HEAD_H` 30, `FRAME_MAX_H` 640,
  `SOUND_ROW_H` 48, `boxPx` (Arrange). Each kind's numbers live next to it (ToolCardShell `TOOL_ROW_H`, MuybridgeSoundNode,
  MuybridgeStickyNote, BibleCardNode `BIBLE_ROWS`, SegmentCard `segmentFrame`); light-size-lock pins each to the CSS.
- `card-active.ts` — `CardActiveContext` / `useCardActive` (set by canvas-speed `withCanvasSpeed`; default true off-canvas);
  `InCardPanelContext` / `useInCardPanel` — true when the Properties bar draws a card's own component (../CardPanel.tsx).
- `observe-size.ts` (open-speed 2026-11-13) — `measureNextFrame(cb)`: ONE per-frame batch for every card that must measure
  (all reads back-to-back = one layout); `observeSize(el, cb)`: ONE shared ResizeObserver. ToolCardShell measures on mount
  + when `rowsSig` changes (batch) and on resize — never after every render, never during mount.
- `st-card.css` — the shared look, scoped `.react-flow__node .st-card …`: header row (FIXED 30px = canvas-speed `HEAD_H`, DM Sans, `--st-sel` underline
  when selected), frame (aspect `--card-ar`, ≤ `--frame-max-h` then narrows, contain, no band), flip, light mode.
- `not-yet-one-card.ts` — phase-2 types still on their own roots (sound, scene audio, sticky, group, the 5 modifiers,
  output, Bible, Coverage). SHRINK-ONLY: the lock pins its count.

## How it connects
- `../canvas-node-types.ts` registers the types; `MuybridgeNodeGraph` wraps them in `speedNodeTypes` (canvas-speed).
- On StCard: `MuybridgeCardNode` (+ `MuybridgeCard` header/poster), `MuybridgeImportNode`, `SegmentCard`, `ToolCardShell`
  (so Refine/Upscale/Fix compression/Merge/Matte/Grade). Light card: `canvas-speed.tsx LightCard` → `<StCard light>`.
- Lock `src/__tests__/one-card-lock.test.tsx`: A every type renders StCard (full + light), B shrink-only list,
  C no `<img>`/`<video>`/`cover` outside CardMedia (phase-2 files + menu/picker thumbs excepted), D same handle ids and
  the same AD canvas read as the pre-StCard code.

## Traps
- No layout read while a card mounts or per render (offsetTop / getBoundingClientRect): join `measureNextFrame` /
  `observeSize`. A test that reads measured handle tops must wait one frame. Lock: `open-speed-lock.test.tsx` (C).
- Handle ids and sides are saved in projects — moving a kind onto StCard must keep every `<Handle id>`; D pins them.
- The shot card's root still carries `--card-ar` (its own measure) — pass `shape` to CardMedia so both agree.
- A tool card's `kind` comes from React Flow's store (`nodeLookup.get(id).type`); outside a canvas it reads 'tool'.
- Light cards are drawn ~1000 at once: no extra DOM per light card (CardMedia `bare`); measure with `scripts/perf-canvas.mjs`.
- One font: `.react-flow__node .st-card[data-st-card]` must out-rank kind rules like `.mb-tool-card.tool-card` (Inter).
- `MuybridgeCardNode` calls hooks after its `isEmpty` early return (pre-existing) — keep the empty branch first.
- The sound row is FIXED 48px (`.st-card__media--sound`): its empty words sit on one line — never let it grow (light box).

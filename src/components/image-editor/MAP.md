# image-editor/ — pieces of the Image editor (ImageEditLightbox) split out of the big file

- `ComposeLayers.tsx` — Local-tab **Layers** tool (Compose step 3).
  - `useComposeLayers({pictureUrl, active, reportError, notify})` — opens a ComposeDoc from the current picture
    (base = picture at real pixels), keeps per-layer picture + mask canvases (real pixels), history, brush settings.
    `flatten()` → every picture/mask `putMediaToBin` (MediaKeys) → `saveComposeDoc` → `flattenComposeDoc` → data URL
    that the lightbox hands to `commitLocal(url, 'Layers', {composeDocKey})` (new version).
  - `ComposeLayersCanvas` — stage overlay showing the live composite; pointer → `clientToPicture` → brush dabs.
  - Panel pieces: `ComposeToolSettings({api, tool})` = PROPERTIES of the picked tool (Move → `ComposeMoveSettings`:
    Auto-select layer On/Off + transform; brushes → `ComposeBrushSettings` Size px / Hardness % / Opacity % / Flow %
    DragNumbers, same four on every brush; Cut out; Match) + `ComposeLayerProps` (picked layer: name + Layer opacity %),
    then `ComposeLayerList` (heading LAYERS, eye, thumb, name, opacity % if < 100; active row = soft gold; double-click
    = rename; drag = reorder; right-click = `ComposeLayerMenu`; word row New · Duplicate · Delete · Merge down · Flatten,
    + Add layer). `ComposeLayersPanel` = all in one (tests). `LOCAL_TOOLS`/`_GROUPS`/`_KEYS`.
  - Job 39 layer commands: hook `runLayerCommand(cmd, id = active)` → `layerCommandBlock` (reason → `notify`) →
    New (empty see-through, above) · Duplicate (copies canvases) · Delete · toggle · rename · forward/backward ·
    `mergeDown` / `flattenImage` (async `rasterize` = `flattenComposeDoc` of the plan's `raster` doc). `reorderTo`,
    `previewLayerOpacity`/`commitLayerOpacity`, `menu`/`openMenu`/`closeMenu`, `layerIdAt` (also Move auto-select).
    `ComposeLayerMenu` portals to <body> (stage is zoom-transformed); opened from rows, the canvas and the handles SVG.
  - Step 4 transform: `ComposeTransformHandles` (SVG over the stage, viewBox = picture px so it fits like the canvas;
    drag inside = move, corner = scale, round handle = rotate (Shift 15°), Perspective = free corners → exact pin);
    `ComposeTransformPanel` (Move · Perspective, X/Y/Scale %/Rotate ° DragNumbers you drag or click to type,
    Flip H · Flip V, Reset corners). Hook gives `previewOp` (live draft, no undo step) + `commitOp` (ONE undo step),
    `viewDoc` (draft ?? doc), `pinWarning`, `layerSize`. Handles hide while a brush is on.
  - Step 5 add layer: ONE `addLayerFromImage(src, name)` (real pixel size, own picture canvas + full mask, `docOp` with
    `px` = one undo step, fit via `fitLayerTransform`). Panel row "+ Add layer · Bin · Take · Computer": Bin =
    `requestBinPick({role:'image'})`; Take = `takePick` on → lightbox version-thumbnail click calls `pickTake(url)`
    (hook prop `takes` = `{url,name}` from `variants`, by url); Computer = hidden file input (object URL revoked).
  - Step 5 **Cut out** (selected layer, base refused): send ≤2048 px → `cutOutImage` (default `removeBackground`) →
    `alphaToMask` (with `keep` = old mask) over the ORIGINAL pixels → `cutOutLayerDoc` (new layer above, source hidden).
    `busy` shows "Adding…"/"Cutting out…".
  - Step 6 **Flatten → Compose version**: `flatten()` also returns `layers` (count); lightbox `handleLayers` →
    `commitLocal(url, 'Compose', …, composeRecipePatch(...))` → strip tag "Compose", recipe line
    `Compose · N layers · W×H`, `options.composeDocKey` rides the recipe into the Bin lineage.
  - Step 6 **reopen**: hook prop `savedDocKey` (lightbox: `savedComposeDocKey(versionRecipe[currentUrl])`) →
    `savedOffer` → panel row "Saved layers: Open · Start fresh". `openSaved` = `loadComposeDoc` →
    `reopenComposeDoc(doc, mediaKeyToPixels)` (lib/compose-reopen.ts; `getMedia` → `createImageBitmap` → ImageData,
    real size) → `setHistory` (ONE starting step). Fail → `reportError` naming the layer, history untouched (fresh).
- `remove-background.ts` — THE one Remove-background call (`/api/studio-bridge`, capability 'remove-background',
  keys from `getProviderConfig()`, `recordUsageFromResponse`). Used by the AI-tab Rem BG button AND Layers → Cut out.
  `pickedRemoveBackgroundOpts()` = the picked engine/provider.
- `bridge-error.ts` — `BridgeError` + `bridgeError(body, fallback)` (friendly bridge errors), moved out of the lightbox.
- Maths: `src/lib/compose-stroke.ts` (Job 38 hand-brush strokes: Photoshop numbers ↔ BrushSettings, `[` `]` steps,
  coverage buffer `accumulateDab` (Flow) + `applyStrokeRect` (Opacity cap, from stroke-start pixels)) ·
  `compose-pick.ts` (`layerAtPoint` = Move auto-select) · `compose-layer-ops.ts` (Job 39: pure New / Duplicate /
  reorder / step / `mergeDownPlan` / `flattenPlan` / `layerCommandBlock` / `LAYER_MENU` / `layerShortcut`) ·
  `compose-selection.ts` (Job 40) · `compose-wand.ts` (Job 41 wand + quick-select masks) · `compose-add-layer.ts` · `compose-brush.ts` (presets, dab
  spacing, Inpaint/AD dabs) · `compose-history.ts` · `compose-doc.ts`.
- `LocalToolColumn.tsx` — `AiLocalSwitch` (AI | Local) + `LocalToolColumn` = Job 38 thin TOOL STRIP: icon buttons only,
  hairline between groups, "Name (Key) — line" tooltip, one `aria-pressed`. `.iel-body.is-local` grid = 1fr 44px 300px.
- Lightbox Local side = ONLY "PROPERTIES <tool>" (options + the tool's own Apply/Save button + its error) then a line
  + LAYERS. Recipe tabs, model picture settings, kept-references note and the pinned footer are AI-only.
- Lightbox wiring: `pickLocalTool`, `localKeyRef` (V/M/L/W/C/E/Y/S), `brushKeysRef` ([ ] size, Shift+[ ] hardness via
  `bracketKey` → `layers.stepBrush`), hook `active = isLocalMode(mode)`, `handleLayers` = "Save as new version",
  `layersKeysRef` (Ctrl+Z routing, stopImmediatePropagation), `layerCmdRef` (Job 39 Ctrl+J / Ctrl+E / Ctrl+] / Ctrl+[ /
  Ctrl+Shift+Alt+N → `layers.runLayerCommand`). `ComposeLayersCanvas autoPick` (Move) → `api.pickAt`.
- Job 13 **Clone**: Alt+click = source (`cloneSource`, per layer); the first stroke fixes the offset (`cloneOff`).
  **Match colour** (selected layer): on/off + "Match %" → `previewColorMatch`/`commitColorMatch` → `colorMatchAction`.
- `ComposeSelection.tsx` — Job 40 **selection** (one mask per doc, doc px, 0–255; maths in `lib/compose-selection.ts`).
  `useComposeSelection` runs INSIDE `useComposeLayers` (spread onto its api): `applySelectionShape` (feather → new/add/
  subtract), `runSelectionKey` (all · deselect · invert · erase · viaCopy · viaCut; false = "no selection, fall through"),
  `beginMoveSelected`/`moveSelected`/`endMoveSelected` (Move + selection), `selFor` (selection in a layer's own px →
  `StrokeTarget.sel`, brushes clip). `ComposeSelectionOverlay` = stage SVG (ants always, draws only with Marquee M /
  Lasso L; Shift = add, Alt = subtract, Shift-drag = square; polygon: click first point / double-click / Enter, Esc
  cancels). `ComposeSelectionSettings` = Properties (shape, Mode, Feather px, size, command words). Lightbox `selCmdRef`
  runs before `layerCmdRef`; Shift+M / Shift+L cycle via `pickLocalTool(t, cycle)`; right-click menu leads with them.
- `ComposeSmartSelect.tsx` — Job 41 **Magic wand / Quick selection** (W, Shift+W switches; maths in `lib/compose-wand.ts`).
  `useComposeSmartSelect` runs inside `useComposeLayers` after `rasterize` (spread onto its api): samples ONE doc-size
  RGBA (Sample all layers = everything visible, else the active layer alone over a see-through base; cached per history
  step), builds a doc-px mask and hands it to `applySelectionShape` → Feather / New·Add·Subtract / ONE step per click or
  stroke. Quick strokes show `quickPreview` ants live; `[` `]` size via `stepQuick`. Overlay + panel in ComposeSelection.tsx.
  Job 43 **Object selection** = third W kind (Shift+W: Magic → Quick → Object). Overlay: picking it calls `prepareObject`
  (first time = model load); press+release = click (point), drag ≥ 5 screen px = box. `objectSelect` composites what
  you SEE (`rasterize(doc)`, cached per doc/pix/masks so selection steps reuse it) → `objectSelectEngine().select`
  (src/services/object-select, worker) → `applySelectionShape(…, 'Object selection')` = ONE step. Properties: kind
  words, `ObjectSelectStatus` ("Getting object selection ready… 40%" / "Reading the picture…" / loud error + Try
  again; model credit → /credits), Mode, shared Feather + commands. Model + hosting: `lib/object-select.ts`.
- `ComposeFreeTransform.tsx` — Job 42 **Free transform** (maths in `lib/compose-free-transform.ts`). `useComposeFreeTransform`
  runs inside `useComposeLayers` (spread onto its api): `startFreeTransform` (selection → `floatSelectionStep` = Layer-via-cut
  step NOT committed, frame = selection bounds; else the active layer's box; base refused loudly), `setFreeState` (draft via
  `setDraftDoc`, no undo step), `applyFreeTransform` (Enter → ONE `commit`: float + transform together; identity = cancel),
  `cancelFreeTransform` (Esc → re-sync `h.present` pixels), `showHandles` (Move option "Show transform controls").
  `ComposeFreeTransformHandles` (live: whole stage; idle with V + controls On: handles / corner rings start a session, inside =
  plain move), `ComposeFreeTransformPanel` (W % · H % · Angle ° + Apply · Cancel) replaces Properties while live.
  Lightbox `freeKeyRef`: Ctrl+T starts; live Enter / Esc / Ctrl+Z own the keys, a tool key / tool click applies first.
  Selection Properties: "Expand / Contract by N px" → `growSelection` (`growSel`, hard edges, ONE step) + Free transform word.
- `CutOutChoice.tsx` — Job 45: `CutOutChoice` (Free (on this computer) default / Paid engine + "Getting cut out ready… N%"
  or red error + Try again + credit), `useCutOutChoice`, `freeCutOutPicture` (AI tab Rem BG free → full-size PNG data URL,
  committed like Crop/Adjust), `checkFreeMask` (empty mask = loud). Layers → Cut out free branch is in `ComposeLayers.cutOut`
  (full-res layer pixels → mask → THE `cutOutAction`, one docOp). Paid path `remove-background.ts` untouched.
- `ComposeRemove.tsx` — Job 44 **Remove** (J, Paint group; maths in `lib/remove-fill.ts`, engine `services/remove-fill`).
  `useComposeRemove` runs inside `useComposeLayers` (spread onto its api): Size / Hardness (`[` `]` via `stepRemove`),
  `removeState` (engine store), `removeStroke(pts)` (brush → `strokeMask`) and `removeSelection()` (the selection's
  mask) both `rasterize(doc)` = what you SEE → `removeEngine().fill` → ONE `docOp` adding a NEW top layer "Remove N"
  (see-through except the fill, full mask, pending `compose-pic:` key → saved like any layer). `ComposeRemoveOverlay`
  (lightbox, only with Remove picked; mounting = `prepareRemove` = first-time model load): ring + red stroke, release =
  fill. `ComposeRemoveSettings`: Size, Hardness, "Remove selected", one status line / loud error + Try again, credit.
- `ComposeDepth.tsx` — Job 46 **Depth** (Picture group; maths `lib/depth.ts`, engine `services/depth`, vault
  `lib/depth-vault.ts`). `useComposeDepth` inside `useComposeLayers` (spread onto its api): `ensureDepth` = depth map of
  THE base picture (memory → vault `depth-map:sha256:<picture file hash>` → model, then saved to the vault).
  `applyDepthBlur` (focus + Blur amount / Near / Far falloff) = `rasterize(doc)` → `depthEngine().blur` → ONE `docOp`
  adding an opaque top layer "Depth blur N". `selectByDepth('near'|'far')` = Otsu split → `applySelectionShape` with the
  selection bar mode. `ComposeDepthOverlay` (only with Depth picked; mount = model load): click = focus, gold ring.
- `VersionsStrip.tsx` (BIBLE CARD VERSIONS, owner 2026-11-26) — THE versions strip (the bottom row: count, missing-takes line, thumbnails with Selected / ✓ / tool tag, recipe button), lifted verbatim out of ImageEditLightbox. Plain props (`variants`, `currentUrl`, `versionTool`, `recipeLines`, `takePick`, `recipeOpenFor`, `onPick`, `onShowRecipe`); the caller decides what a click does. Used by ImageEditLightbox and bible/BiblePictureVersions. Lock `versions-strip-unchanged.test.tsx` (same DOM as the old inline JSX in every state).

## Traps
- The versions strip lives ONLY in `VersionsStrip.tsx`: never re-inline it in the lightbox or copy it for another page; a strip change is checked against the frozen old JSX in versions-strip-unchanged.test.tsx (change that fixture on purpose, in the same commit).
- Drop-downs here are `StSelect` (`@/components/ui/select`, native-like props) — never a native `<select>`, and never a menu look (bg / corners / font) at the call site: the look is st-design.css "ONE MENU LOOK" (lock `one-menu-look-lock.test.ts`).
- The selection lives in `ComposeStep.selection` — every selection change / pixel command is ONE `commit`/`docOp`
  (`px.selection`); never keep it in React state (undo must bring it back). Other ops spread `h.present` so it carries.
- Selection maths are in DOC px; reach a layer only through `selInLayer(sel, transform, lw, lh)` (moved/turned/pinned).
- Move-selected bakes the layer's mask into its pixels (mask reset to full) — expected, one step.
- Chrome keeps Ctrl+Shift+I / Ctrl+Shift+J for DevTools: Shift+F7, the Properties words and the right-click menu cover them.
- The Lightbox Esc/Delete handler runs first: it must step aside while `.iel-sel-poly-live` is on screen.
- Smart selection reads pixels from `rasterize` (async): re-check `historyRef.current.present` before applying, and a
  stroke ended before the sample lands must finish when it lands (`ending`), never drop silently.
- Add / Cut out / Flatten logic lives in `@/lib/compose-actions` (shared with the AD's composeShotPicture) — change it there, not inline.
- Layers hand brushes all go through `compose-stroke.ts` (one rule: out = start + (target − start) · opacity · cov);
  never add a per-tool canvas-composite path back. Inpaint + the AD still use `compose-brush.ts` dabs.
- Strokes read from the stroke-START pixels (`start`, Clone copies from it, Blur from one blurred copy) — reading the
  live canvas smears, and lets Opacity build past its cap. The commit is `s.out` = ONE undo step per stroke.
- Colour match is a layer SETTING applied at Flatten — never bake it into the layer's pixels (stays re-editable).
- In-memory doc keys are `compose-pic:`/`compose-mask:` strings (not blob:), so `assertDurableKey` passes; they only
  become real Bin entries at Flatten. Don't save the doc before Flatten.
- Masks/pictures are full-size; history keeps ImageData per step — cap is 15, keep it. A stroke holds 3 full-size
  buffers (start, out, coverage) only while the pointer is down; never keep them past `onPointerUp`.
- Tool keys (V/C/E/Y/S, [ ]) must skip `isTypingTarget` + Ctrl/Alt (Alt+click = Clone source) and only fire inside `.iel-app`.
- Crop / Adjust still act on the whole flat picture (a new version → layer doc reopens from it); say so, never fake per-layer.
- The base ("Picture") can't be erased or deleted — add a layer first (loud error).
- Render tests: `renderToStaticMarkup` only, no @testing-library/react.
- Transform drags must go through `previewOp` then `commitOp` — calling `docOp` per pointer-move floods the 15-step
  history. A crossed corner shape mid-drag is normal: keep the last good preview + show `pinWarning`, don't toast.
- Cut out = alpha as mask over full-res pixels; the model's picture is smaller. Never use its RGB as the layer.
- Layers have their OWN pixel size (step 5) — size layer canvases / getImageData from the layer canvas, not `doc.width`.
- Never write a second Rem BG fetch — call `removeBackground` (AI tab behaviour must stay the same).
- Brush pointer → layer pixels via `docToLayerPoint` (moved/turned/pinned layers), not raw `clientToPicture`.
- Reopen is all-or-nothing: load EVERY piece through `reopenComposeDoc` before touching the history — never
  `setHistory` layer by layer. Don't keep object URLs for saved pieces (decode from the Blob, revoke any fallback).
- Local tools' recipe facts go in `commitLocal(..., recipePatch)` — otherwise `buildRecipe` stamps the AI panel's
  model/prompt on a picture no model touched.
- Layer commands: decide in `compose-layer-ops` (pure, by id, loud reason), then ONE `docOp` with `px` for any pixels.
  Merge down onto a layer rasters over a SEE-THROUGH base (`matchTo` = the real picture for colour match); the merged
  layer keeps the lower's id + name, resets to identity / 100 %. Merge / flatten are async: re-check `historyRef` after.
- New layer key is Ctrl+Shift+Alt+N — the browser owns Ctrl+Shift+N. Every right-click in the editor stage must
  `preventDefault` (never the browser menu).
- Remove never edits the picture or the active layer: the fill is its own top layer (hide / delete it = undo by hand).
  The fill comes from the composite you see — re-check `historyRef` after the async fill (picture changed = notify, drop).
- Depth map = of the opened PICTURE (base pixels), not the edits — it is the picture's vault companion (Muybridge reads
  it via `findDepthMapFor(mediaKey)`). The blur itself is applied to what you SEE. Same re-check after the async blur.
- Free transform draft vs history: while live, the canvases hold the FLOATED step (not `h.present`) — Esc / a dropped
  session must `syncPixels(h.present)`; never `commitOp` during a session (its draft lacks the float pixels) — the
  step-4 handles, ants and other Properties are hidden while `freeTransform` is set.
- A normal Chrome / Firefox window keeps Ctrl+T (new tab) and never hands it to the page: the Free transform word
  (Move / selection Properties) and V-handle drags are the sure ways in; Ctrl+T works where the browser lets it.
- Object selection click = SAM's mask 0 (whole object): clicking a cup in a hand selects the PERSON. Parts need a box
  (drag) — box = best score. Don't "fix" by picking the best score for clicks: that gives coat-only / seat-top-only.
- In-browser model files are NOT in git: `npm run models:fetch` fills `public/local-ai/{models,ort}` (pinned rev, size +
  SHA-256 checked). Missing files = loud "could not load" in Properties — run the script, never re-enable remote models.

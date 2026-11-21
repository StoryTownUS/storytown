# workflows/ — the ComfyUI recipes (API-format `workflow.json` + `manifest.json` per folder)

## Files
- `<folder>/workflow.json` — the graph ComfyUI runs; `<folder>/manifest.json` — id, capability, inputs by `role`,
  outputs, models, and (LTX, owner rule 2026-11-14) `settings` (maker defaults + doc + range/options + targets),
  `effectivePromptNode` (PreviewAny with the exact words the encoder got), `enhancerSystemPrompt`.
- `ltx-*` + `video-*` / `text-image-to-video*` / `image-to-video*` / `first-last-frame` / `audio-t2a-foley-23` — the LTX
  recipes: built by `scripts/ltx-recipes/build.py` + `maker/*.py` (see that folder's MAP). `*-draft` = single-stage fast drafts.
- `<folder>/maker-diff.json` (LTX recipes) — the differences from LTX's official file we keep, each with a plain reason
  (written by `scripts/ltx-recipes/maker-diff.ts`, checked by `maker-official-match.test.ts`); manifest `source` = the
  official file + revision + doc, `makerDifferences` = those reasons for the settings panel.
- `ltx-extend` / `ltx-long-shot` — Extend / Long shot, BUILT FROM NODE DOCS (`source` in the manifest). `ltx-instant-shave`
  (2.5 V2V graph + 2.3 card), `ltx-cross-eyed` (2.3 V2V graph + stack). `lengthNodes` = PreviewAnys of the length that ran.
- `ltx-pod-snapshot.json` — the GPU's `/object_info` classes + model dropdowns (pod-snapshot.py).
- `LTX-TOOLS-STATUS.md` — per tool: official graph, pod check, smoke, wired. `README.md` — the public recipe index.
- `_archive_ltx23/` — old recipes the loader skips.

## How it connects
`src/lib/ai/comfyui-loader.ts` reads the manifests; `comfyui-run.ts submitWorkflowGraph` injects roles → cuts
omitWhenMissing → applies maker settings (`src/lib/maker-settings.ts`) → submits. The GPU kit ships every LTX folder
(`npm run gen:gpu-kit` after any change). Locks: `maker-recipes-lock.test.ts`, `ltx-gpu-tools.test.ts`, `maker-official-match.test.ts`.

## Traps
- Settings run LAST: a setting overwrites a role on the same field; a setting target an omit can cut THROWS.
- Change an LTX graph through its `scripts/ltx-recipes/maker/*.py` script (re-runnable), not by hand — then run
  `maker/common.py` and `npm run gen:gpu-kit`; the pinned defaults table in `maker-recipes-lock.test.ts` must follow a doc.
- Never hand-edit `maker-diff.json`, `source` or `makerDifferences`: fix the graph (maker/official.py) or the rule, then re-run
  `maker-diff.ts`. A listed value that changes is "stale" and fails the lock.
- A Dev setting must reach EVERY GuiderParameters (video + audio) — one left at stg 1 keeps STG running (`maker-dev-stg-lock`).
- `video-lipsync-ltx25` = LTX-2.5 audio-to-video for ANY scene (music → picture, lip-sync is one use); id kept for saved cards.
  Its Style LoRA slot = node 9500 like text/image-to-video, feeding BOTH guiders (4828, 4964); made in `maker/core.py lipsync()`.
  Lock `a2v-lora-slot-lock.test.ts`.

# vendor/ltx-official/ — the manufacturer's files, unchanged (job maker-official-match)

## Files
- `2.3/`, `2.5/` (+ `2.5/HDR_workflows/`) — Lightricks ComfyUI-LTXVideo `example_workflows` @ ced6bad9.
- `comfy-templates/` — ComfyUI's built-in LTX-2.5 templates (t2v, i2v, flf2v) @ workflow_templates 79b02f4a.
- `hf/<model card>/` — the `.json` workflows LTX model cards ship (Foley = API format; Relight, Layout-To-Render, Slow Motion).
- `nodes/widget-order.json` — node class -> widget input names in order (generated: `scripts/ltx-recipes/widget-order.py`).
- `nodes/node-defaults.json` — node class -> its documented input defaults, for the recipes with NO official file
  (Extend, Long shot; generated: `scripts/ltx-recipes/node-defaults.py`, same pinned sources).
- `README.md` — every source URL + revision (the lock checks they are named).

## How it connects
`src/lib/maker-official-map.ts` pairs each recipe with one of these files; `scripts/ltx-recipes/official-compare.ts` reads
them; `src/__tests__/maker-official-match.test.ts` is the lock.

## Traps
- Never edit a vendored file. A newer revision = copy it in, change README + `OFFICIAL_SOURCES`, re-run the lock.
- An official file that doesn't fit `widget-order.json` (a node with more saved values than its definition) fails loudly:
  regenerate the table from the newer node sources, never pad it by hand.

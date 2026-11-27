# services/depth/ — Job 46 Depth engine (in-browser Depth Anything V2 Small)

- `client.ts` — `depthEngine()` = ONE engine per tab, lazy. `prepare()` makes the module Worker and sends `init`
  (no-op while loading / ready; after an error = Try again). `depth(img)` → full-size depth map 0–255 (255 = nearest);
  `blur(img, depth, focus, opts)` → the Depth blur picture (RGBA, same size). Both wait for ready. `subscribe`/`getState`
  = tiny store for `useSyncExternalStore`: idle · loading{pct} · ready{device, note} · error{error}. Crash / load fail →
  `fail()` rejects every pending call + state error (loud, console too). Host = `objectModelBase` (same rule as Remove).
- `worker.ts` — onnxruntime-web (default build: WebGPU + WASM; `wasmPaths` = our `/local-ai/ort/`). `fetchModel`: our
  host only, byte progress → `progress{pct}`, exact size checked against `DEPTH_MODEL`, kept in the Cache API
  (`story-town-local-ai:<id>@<rev8>`) → instant + offline after. WebGPU if an adapter exists AND a 28×28 test run works,
  else WASM with a `note`. `depth` = `depthInput` → model → `depthToMap`; `blur` = `depthBlur` (lib/depth.ts — the tests
  use the same functions). One job at a time (promise queue).
- Pure maths + model pin: `src/lib/depth.ts`. Vault key: `src/lib/depth-vault.ts`. UI: `components/image-editor/ComposeDepth.tsx`.

## Traps
- Depth Anything V2 **Small only** (Apache-2.0). Base / Large are CC-BY-NC — never pin them.
- The `model_int8.onnx` export uses ConvInteger, which onnxruntime has no kernel for → load error. Use
  `model_quantized.onnx` (same size, 27 MB; runs in onnxruntime-node and -web). q4f16 also loads (19 MB) but needs f16.
- Input is dynamic: shorter side 518, both sides a multiple of 14 (`depthInputSize`); never feed the full picture.
- Output is RELATIVE depth (bigger = nearer), not metres — `depthToMap` stretches it per picture (0.5–99.5 percentile).
- The blur runs in the worker too (seconds on a 2752×1536 picture) — never on the main thread.

# services/remove-fill/ — Job 44 Remove engine (in-browser LaMa)

- `client.ts` — `removeEngine()` = ONE engine per tab, lazy. `prepare()` makes the module Worker and sends `init`
  (no-op while loading / ready; after an error = Try again). `fill(img, hole, hardness)` → soft-edged patch
  `{x,y,w,h,rgba,ms}` (doc px) or null (nothing marked); waits for ready. `subscribe`/`getState` = tiny store for
  `useSyncExternalStore`: idle · loading{pct} · ready{device, note} · error{error}. Crash / load fail → `fail()` rejects
  every pending call + state error (loud, console too). Host = `objectModelBase` (same rule as Object selection).
- `worker.ts` — onnxruntime-web (default build: WebGPU + WASM; `wasmPaths` = our `/local-ai/ort/`). `fetchModel`: our
  host only, byte progress → `progress{pct}`, size checked against `REMOVE_MODEL`, kept in the Cache API
  (`story-town-local-ai:<id>@<rev8>`) → instant + offline after. WebGPU session if an adapter exists AND a blank test run
  works, else WASM with a `note`. `fill` = `removeFill` from `lib/remove-fill.ts` (the tests use the same function).
  Fills run one at a time (promise queue).
- Pure maths + model pin: `src/lib/remove-fill.ts`. UI: `components/image-editor/ComposeRemove.tsx`.
- Types: `src/types/onnxruntime-web.d.ts` (the package's "exports" hides its own types.d.ts).

## Traps
- Model URL is `base + Carve/LaMa-ONNX/lama_fp32.onnx`; revision is NOT in the path — pin it in `REMOVE_MODEL.revision`
  and re-run `npm run models:fetch` when it changes. The cache name carries the revision, so a new pin re-downloads.
- The LaMa export has DFT ops (no WebGPU kernel) — ORT puts them on the CPU; if the GPU path still fails, the test run
  catches it and we fall back to WASM. Never skip that test run.
- Output range differs between LaMa exports (0..1 vs 0..255): `outputScale` reads it off the numbers — keep it.
- The model is fixed 512²: never feed the whole picture; `removeFill` crops round the hole and scales back.
- MI-GAN (MIT) was tried on Maya Test (Job 44): worse than LaMa on every shot (texture smears, ghost edges) — not shipped.

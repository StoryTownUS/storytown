# services/cut-out-free — Job 45 FREE Cut out engine (BiRefNet lite, in the browser)

- `client.ts` — `cutOutEngine()`: ONE lazy worker per tab. `prepare()` (idempotent; after an error = Try again),
  `cut({width,height,data})` → `{ mask (w×h, 0..255), ms }`; tiny store `subscribe/getState` (idle / loading pct / ready / error).
  Host rule = `objectModelBase` (our site or NEXT_PUBLIC_LOCAL_AI_MODELS_URL), wasm from `ortWasmBase`.
- `worker.ts` — onnxruntime-web, **WebGPU only**: checks `navigator.gpu` + `shader-f16`, fetches the file with byte
  progress, size-checked, kept in Cache API `story-town-local-ai:<id>@<rev8>` (offline after), one blank run to prove the
  GPU path, then `freeCutOutMask` (lib/cut-out-free.ts) per job, one at a time.

## Traps
- No WASM/CPU fallback on purpose: the model's input is FIXED at 1024² and needs ~7 GB while running (measured with
  onnxruntime-node, peak RSS 6.9 GB); onnxruntime-web WASM (4 GB cap) fails with a bare number (engine out of memory),
  with every graph-optimisation level. Smaller inputs are refused by the model. Without WebGPU the error says to pick the paid engine.
- Logits must be scaled up BEFORE the sigmoid (maskFromLogits) — sigmoid first then scale = blurry/blocky edge.
- Never fetch from huggingface.co at runtime; `npm run models:fetch` puts the file under public/local-ai/models.

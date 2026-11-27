# services/object-select/ — Job 43 Object selection engine (in-browser SAM 2.1)

- `client.ts` — `objectSelectEngine()` = ONE engine per tab, lazy. `prepare()` makes the module Worker and sends `init`
  (no-op while loading / ready; after an error = retry). `select(img, key, prompt)` → `{w,h,mask 0/255,area}`; waits for
  ready. `subscribe`/`getState` = tiny store for `useSyncExternalStore`: idle · loading{pct} · ready{device, reading,
  note} · error{error}. Worker crash / load fail → `fail()` rejects every pending call + state error (loud, console too).
- `worker.ts` — transformers.js `Sam2Model` + `AutoProcessor`. `init`: `allowRemoteModels=false`, `localModelPath=base`
  (our host), `useBrowserCache=true` (Cache API → instant + offline after), `wasmPaths=ortBase` (our host, not jsDelivr);
  WebGPU (fp16 encoder) if an adapter exists, else / on failure WASM (q8 encoder) with a `note`. Progress = bytes of
  `objectModelBytes(device)` → `progress{pct}`. `select`: re-embeds only when `key` changes (`reading` message), then
  decoder with a point or box → `pickObjectMask` → `upsampleMask` → transfers the mask buffer.
- Pure maths + model list: `src/lib/object-select.ts`. UI: `components/image-editor/ComposeSmartSelect.tsx` +
  `ComposeSelection.tsx` (`ObjectSelectStatus`).

## Traps
- Never set `allowRemoteModels = true` or leave `wasmPaths` unset: transformers.js would then fetch from huggingface.co /
  cdn.jsdelivr.net at runtime (third party). Missing files must fail loudly — run `npm run models:fetch`.
- Local model URLs are `base + <repo id>/<file>`; the revision is NOT in the path — pin it in `OBJECT_MODEL.revision`
  and re-run the fetch script when it changes (old files fail the SHA-256 check).
- Embeddings for a 4 MP picture take ~2–5 s on CPU; never re-embed per click (key = `pictureKey` of the composite).

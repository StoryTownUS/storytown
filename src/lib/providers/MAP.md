# src/lib/providers — MAP

Legacy image-provider dispatch (pre-bridge). `PROVIDER_CATALOG` is the picker/list
surface; each provider module builds the wire call. The Studio Bridge
(`src/lib/studio-bridge/`) is the newer spine — new work goes there.

## Files
- `index.ts` — `PROVIDER_CATALOG` (ids, models[], costPerImage) + lookups. Picker rows must
  name LIVE model ids only; dead ids removed 2026-10-22 (dall-e-2/-3, gpt-image-1,
  imagen-3.0-generate-002, gemini-3.1-flash-image-preview, gemini-3-pro-image-preview).
- `openai.ts` — OpenAI image call (`images/generations`). Default model is now
  `gpt-image-2.5-flare` (was the shut-down `dall-e-3`). `gpt-image*` uses `output_format`;
  legacy dall-e uses `response_format`.
- `google.ts` — Imagen `:predict` endpoint. Default model `imagen-3.0-generate-002` is
  SHUT DOWN (2025-11-10) — this file is outside the 2026-10-22 fix's lane; see the task.

## Traps
- BYOK (ai-switch-offer 2026-11-29): `getAvailableProviders(keyBag)` / `getCapabilityStatus(keyBag)` = the USER's key bag, never
  `process.env` (no bag → nothing available). Lock: `__tests__/ai-switch-offer-lock.test.ts` §4.
- `checkComfyAvailability(url, token)`: the token rides on `/system_stats`; a public address with no token is never probed.
- Prices must come from the maker's page: Google https://ai.google.dev/gemini-api/docs/pricing,
  OpenAI https://developers.openai.com/api/docs/deprecations. Never invent a number.
- A model id in a `models[]` row is user-selectable — a shut-down id there means a broken pick.
  `src/__tests__/no-dead-model-fallbacks.test.ts` guards the registry/manifest side; this
  catalog is checked by the picker-consistency tests.

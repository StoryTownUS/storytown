# src/app/api/bible — MAP

- `extract-individuals/route.ts` — POST `{ imageUrl, groupName, worldContext?, llmKeys? }` → Gemini describes every
  person in the picture → `{ individuals: [...] }`. Caller: `lib/extract-shot-characters.ts` (+ `ImageEditLightbox`).
  Key bag = `resolveLLMKeyBag(req, llmKeysFromBody(body))` (guest-pass aware; reads `llmKeys` → `providerKeys` →
  legacy top-level `googleKey`). No Google key → 400 with the real reason.

## Traps
- Never read one hand-picked key off the body (`googleKey: bodyKey`) — build the bag with `llmKeysFromBody(body)`
  (BRIDGE-S5d). Pinned by `__tests__/bridge-s5d-vpb-gen.test.ts`.

# src/app/api/bible — MAP

- `extract-individuals/route.ts` — POST `{ imageUrl, groupName, worldContext?, llmKeys? }` → `{ individuals, missed? }`.
  The look = `bridgeText` (task `vision-analyzer`, the picture as an image_url part; text Usage row); each portrait
  (≤5) = `route()` text-to-image on Nano Banana (Google `nano-banana`, else `fal-nano-banana`), the group photo as
  reference, 1:1 at `topPictureTier`; ONE image Usage row (`respondWithUsage`, task `extract-characters`, summed cost).
  Caller: `lib/storyboard-doors.ts extractCharactersFromPicture`. Key bag = `resolveLLMKeyBag(req, llmKeysFromBody(body))`
  → `withGuestTag(buildKeyBag(…))`. No Nano Banana key → 400 before anything is spent.

## Traps
- leftovers-bridge (2026-11-26): never a direct maker fetch here (was two Google fetches, a flat $0.02 guess, no Usage
  row). The only `fetch` left downloads an http(s) source picture — that is why this file is not on ROUTE_ONLY.
- A failed portrait goes in `missed` with its reason — never dropped quietly (was `catch { return null }`).
- Never read one hand-picked key off the body (`googleKey: bodyKey`) — build the bag with `llmKeysFromBody(body)`
  (BRIDGE-S5d). Pinned by `__tests__/bridge-s5d-vpb-gen.test.ts`.
- AI failures answer 500 with plain words, never 502 (lock `ai-routes-never-502.test.ts`).

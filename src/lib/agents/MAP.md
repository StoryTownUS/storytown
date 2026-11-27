# src/lib/agents — story agents + the prompt compiler's types

- `types.ts` — agent result types and the PROMPT COMPILER enums/interfaces (`ShotSize`, `CameraAngle`, `CompileContext`…).
  C15: `CompileContext.camera.sizeWords?` = a size's own prompt words (placeholder, untested) that replace the per-engine size phrase.
  `AgentInput.llmKeys?: LLMKeyBag` (BRIDGE-S1a) — the whole key bag; `openaiKey` is `@deprecated`, kept only for old callers.
- `story-vision-agent.ts`, `enrich-story.ts` — story agents (not documented here yet). `index.ts` re-exports.
  Both make ONE writing call through `bridgeText(input.request, { llmKeys: input.llmKeys }, …)` → route()
  (leftovers-bridge 2026-11-26; tasks `vision-analyzer` / `enricher`; one Usage row). Both files are on
  `check:bridge` ROUTE_ONLY. The callers (`/api/check-vision`, `/api/enrich-story`) build the bag via `llmKeysFromBody(body)`
  (never a single key — BRIDGE-S1a bug #6).

## Traps
- `AgentInput.request` (server only) must reach the agent — without it the agent throws (no request = no Usage row to bill).
- Never `generateText` here (the executor without route(): no guest routing, no credit switch) — `bridgeText` only.
  Lock: `__tests__/leftovers-bridge-lock.test.ts`.
- `ShotSize` (7) ≠ saved `Framing` (12). Map them only through `lib/coverage/lining.ts` `promptSizeOf`.

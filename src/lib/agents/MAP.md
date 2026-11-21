# src/lib/agents — story agents + the prompt compiler's types

- `types.ts` — agent result types and the PROMPT COMPILER enums/interfaces (`ShotSize`, `CameraAngle`, `CompileContext`…).
  C15: `CompileContext.camera.sizeWords?` = a size's own prompt words (placeholder, untested) that replace the per-engine size phrase.
  `AgentInput.llmKeys?: LLMKeyBag` (BRIDGE-S1a) — the whole key bag; `openaiKey` is `@deprecated`, kept only for old callers.
- `story-vision-agent.ts`, `enrich-story.ts` — story agents (not documented here yet). `index.ts` re-exports.
  `story-vision-agent.ts`'s `generateText` call uses `llmKeys: input.llmKeys` (never a single `apiKey` field —
  BRIDGE-S1a bug #6: it used to forward only `input.openaiKey`, so an OpenRouter/fal/Anthropic/Google-only user
  always hit MISSING_KEY). The caller (`/api/check-vision`) builds that bag via `llmKeysFromBody(body)`.

## Traps
- `AgentInput.request` (server only) must reach the agent's `generateText` — without it the call is missing from Settings → Usage (`check-vision` passes it).
- `ShotSize` (7) ≠ saved `Framing` (12). Map them only through `lib/coverage/lining.ts` `promptSizeOf`.

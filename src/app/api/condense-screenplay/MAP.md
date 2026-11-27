# src/app/api/condense-screenplay — MAP

- `route.ts` — POST → ONE writing call through `bridgeText` (lib/llm/bridge-text.ts → route()): the body's key bag
  (`llmKeysFromBody` → `resolveLLMKeyBag`, guest pass included), the task's tier model (task `condense-screenplay`), one Usage row.
  Failures = `bridgeTextFailure` (plain words, 500/402, never 502).

## Traps
- leftovers-bridge (2026-11-26): never `generateText` here (the executor without route()) — this file is on
  `check:bridge` ROUTE_ONLY. Lock: `src/__tests__/leftovers-bridge-lock.test.ts`.

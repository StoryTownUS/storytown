# src/services — client fetch helpers (older pipeline)

- `api.ts` — `generateConceptsFromProject` / `generateConcepts` (deprecated) → `/api/generate`; `generateScreenplay` →
  `/api/generate-screenplay`; `condenseScreenplay` → `/api/condense-screenplay`; `saveProjectToServer` /
  `loadProjectFromServer` (project folder on disk). Each AI call sends the key bag + `brain: getSelectedBrain()`.

## How it connects
- Callers: `hooks/use-generation-actions.ts`, `hooks/use-concept-pipeline.ts`, `hooks/use-campaign-actions.ts`.
- ai-switch-offer (2026-11-29): a failed AI call throws `aiBodyError(body, fallback)` (lib/llm/brain-offer.ts) — the
  switch's plain line as the message, the body on `.body`; the hook that catches it calls `offerFromError(err, what,
  retry)` so the pop-up's [Use X] re-runs that same hook action. A good answer's `switched` line → `saySwitched`.

## Traps
- Never show a failed body's `error` alone when it carries `offers` / `fix` — throw `aiBodyError` so the screen can offer the switch.

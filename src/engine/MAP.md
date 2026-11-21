# src/engine — the directing / prompt engine (not Coverage's lane; bridgedev owns the prompt builder)

Turns shots + the Story Bible into model prompts. `prompt-compiler.ts` is LIVE via `hooks/use-vpb-generation.ts`.

## Files (only what Coverage C15 touched — extend when you learn more)
- `prompt-compiler.ts` — `buildCompileContext(shot, index, provider, options)` → `CompileContext` (types in `lib/agents/types.ts`),
  then RULES push words per section. Camera size: `FRAMING_NORMALIZE` (free words → `ShotSize`), `DIALECT_SHOT_SIZE[provider][size]`.
  C15: `options.framingWords` → `ctx.camera.sizeWords`; the `camera-shot-size` rule uses it INSTEAD of the dialect phrase.
  C18: `compilePrompt` puts `sizeWords` FIRST (before the scene text, every engine); `options.framingObjectOnly` → `ctx.camera.sizeObjectOnly`
  empties subject/action/environment/emotion/composition (Macro = the object only).

## Traps
- `ShotSize` has 7 values; the saved `Framing` has 12. The mapping lives ONLY in `lib/coverage/lining.ts` (`promptSizeOf`) — never add a second map here.
- `sizeWords` are the size-proof sentences (internal/model-dictionary.md), filled by `lib/coverage/lining.ts` `fillSizeWords`. Never shorten them: short size labels lose to the scene text.

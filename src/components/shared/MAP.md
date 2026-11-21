# src/components/shared — small pieces several pages use

## Files
- `GenerationProgress.tsx` — the progress overlay of a making job (cards, Bible pictures).
- `PlaySound.tsx` (S24, 2026-11-16) — a tiny ▶ / ■ for one saved sound: a vault `mediaKey` (resolved via media-url-cache at
  click time) or a public `src`; one sound at a time; a failure = a red Bell line. Used by the Bible Voice line, Coverage
  line reads, the Storyboard card's line reads.

## Traps
- Never pass a saved `blob:` URL to PlaySound — give it the MediaKey.

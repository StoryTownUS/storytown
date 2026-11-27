# src/app/dev/speed-test — canvas speed test film (DEV ONLY)

- `page.tsx` — `/dev/speed-test?size=1000|78` (404 outside development): builds a throwaway LOCAL project "Speed Test
  1000" (60 scenes, 1000 shots with takes, ~1350 cards + cables) or "Speed Test 78" (the live AD Full Run shape) with
  `buildSpeedTestFilm` (`src/lib/dev-speed-test.ts`), stores 8 tiny test files ONCE via `putMediaToBin` (reused by
  MediaKey), opens it and goes to /muybridge. No AI, no cost.
- `?size=kinds` (light-size round 2, 2026-11-14): 6 shots + sound shots (with / without sound), a 9:16 shot, an unmade
  shot wired to a 3:2 picture, a sound file, one card of EVERY other kind (6 tools ± result, sound, note, Bible naming +
  an entry "Sal" with a picture, Coverage, 5 modifiers, output → migrated, scene audio → filtered) — full vs light per kind.
- `media/[name]/route.ts` — serves `scripts/speed-test-media/*` (only the known names: 8 + pic32/pic916/clip916/tone; 404 outside development).
- Measure: `node scripts/perf-canvas.mjs --url http://localhost:<port>`; results → `docs/perf/canvas-speed.md`.

## Traps
- Measure a light card NEVER seen full: open at a zoom < 0.4 (fit on a small window), measure light FIRST, then zoom in —
  zooming in first makes every light card wear its last full size and everything "matches".
- The project id starts with `DEV_LOCAL_ID_PREFIX` (`src/lib/dev-local-project.ts`) — that is what keeps it off the
  cloud and out of plan limits. Never build it with a plain `createProject()` id.
- Each wired picture also gets the canvas's own auto picture card on open (the shot's `firstKey`), so cards =
  shots + 2 × pictures + finishing.

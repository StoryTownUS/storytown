# src/components/icons — MAP

- `iconly-picks-data.ts` — `ICONLY_PICKS`: every Iconly Pro pick (key → `/icons/iconly/<file>` gif + png + name). Paid, licensed; files in `public/icons/iconly/` (left out of the public copy).
- `free-icon-picks.ts` — `FREE_ICON_PICKS`: same keys → a lucide-react icon (the public copy's twin). `FREE_ICONS` = the one build flag (`NEXT_PUBLIC_STORYTOWN_ICONS=free`). `freeIconFor(path)` finds the twin by Iconly file path.
- `IconlyHoverIcon.tsx` — page/toolbar icon: still PNG, plays the GIF once on hover of its button. Free mode: the Lucide twin, still.
- `iconly-component.tsx` — `iconly(key)`: a lucide-shaped component for menus (still PNG). Free mode: the Lucide twin.
- `AssistantDirectorIcon.tsx` + `ad-icon.css` — the AD's own icon.

## How it connects
Callers pass `ICONLY_PICKS.x.gif/png` to `IconlyHoverIcon`, or a key to `iconly()`. The release step
(`scripts/release/make-public-copy.sh` 3a) bakes the flag into the copy's next.config.ts. Live site: flag unset → Iconly.
`ErrorLogPanel` bell tone: CSS mask of the Iconly PNG on live, `.error-log-tone--free` + Lucide Bell in free mode.

## Traps
- A new `ICONLY_PICKS` key needs a `FREE_ICON_PICKS` line (lock `free-icon-picks-lock.test.tsx`; tsc also fails).
- Never hard-code an `/icons/iconly/` path elsewhere (CSS `url()` included): the release step fails on it. Go through the picks.
- Two keys may share a file (`merge` uses copy.png): path lookup picks the first key's twin.

# `maker-guides` — each maker's own prompt guide (GENERATED)

Every file here except this map is written by `node scripts/sync-maker-guides.mjs` from
`~/StoryTown/internal/ad-skills/maker-*/SKILL.md` (the makers' words, copied verbatim; owner GO 2026-12-10).

## Files
- `pages.ts` — `MAKER_GUIDE_PAGES`: name, maker (= `makerOf` name), licence (open | maker-reserved), engines (GRID row
  names), source URLs, licence line. Read by `../ad-maker-guides.ts` and `/credits` (`lib/credits.ts` `MAKER_GUIDES`).
- `open/<page>.ts` — one open-licence page body (`export default "<text>"`); `open/index.ts` = `OPEN_GUIDES` lazy loaders.
- `reserved/<page>.ts` + `reserved/index.ts` (`RESERVED_GUIDES`) — maker-reserved pages. Left out of the public copy
  (`scripts/release/stays-private.txt`); `make-public-copy.sh` writes an empty `reserved/index.ts` there.

## How it connects
`openSkill(name | model)` → `ad-maker-guides.openMakerGuide` → `guidesFor` → `import()` of the one page chunk.

## Traps
- Never edit these files by hand (re-run the script). Never mix licences on one page. Lock: `maker-guides-lock.test.ts`.
- The pages name maker hosts and model ids (it is their text): `check-bridge-door.mjs` and `check-model-ids.mjs` skip this
  folder. Code here must never CALL anything — it is text only.

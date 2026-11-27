# Light theme — the recipe (every light-theme job follows this)

Owner decision (2026-11-02): **picking Light turns EVERYTHING light** — every page, window, menu, Settings,
the AD, the image tool, Muybridge. Light = soft slate greys ("Daylight Slate"), never stark pure white,
never moody dark. The app orange `#f97316` is the same in both themes.

**Law #1: dark must not change by a single computed value.** Axon checks every job with a computed-style
snapshot of 8 screens (`~/StoryTown/boards/theme-snap.mjs`) — any changed element in dark = job sent back.
**Law #2: colours only.** No layout, size, spacing, font or behaviour change. No feature work.

## What already exists (don't redo)
- `src/app/globals.css` `:root[data-theme="light"]` = the full light palette, same token names as dark
  (`--bg-*`, `--text-*`, `--border-*`, accents, `--gold-*`). `src/__tests__/theme-token-parity.test.ts` guards it.
- `--tint-rgb`: `255,255,255` in dark, `15,23,42` (slate ink) in light. Every `rgba(255,255,255,a)` in live CSS
  was already converted to `rgba(var(--tint-rgb), a)` (dark identical). Leave those alone.
- Window palettes already have light blocks: Settings `.stw` (`--stw-*`), AD `.ad-panel` (`--ad-*`), image tool
  `.iel-app` (`--iel-*`), shot list (`--sl-*`), Muybridge editor zinc scale (`.ltx-editor`).
- `scripts/theme-audit.py <files>` lists every colour left that will NOT follow the theme. **Your target: 0**,
  or each line left listed in your report with the reason (see "Keep").

## How to convert one hardcoded colour
1. **Find its role** (page background, panel, card, input, hairline, text, muted text…).
2. **If a global token has the same role AND exactly the same dark value**, use it (`var(--bg-card)`).
   Otherwise (the usual case):
3. **Make a file-local token** with the EXACT old value as its dark value, declared at `:root` with a short
   file prefix, and its light value in a `:root[data-theme="light"]` block right below it, near the top of the file:
   ```css
   /* Theme tokens for this file (dark = the old exact values; light = Daylight Slate). */
   :root {
     --mbn-card: #141826;          /* card face */
     --mbn-card-text: #c8cdd8;
   }
   :root[data-theme="light"] {
     --mbn-card: #f8f9fb;
     --mbn-card-text: #2a3140;
   }
   .muybridge-card { background: var(--mbn-card); color: var(--mbn-card-text); }
   ```
   Same old value used in many rules = ONE token. Declare at `:root` (not on the component) so portaled
   menus/popovers still see it. Exact old value means exact: `#141826` stays `#141826`, not `#141827`.
4. **`rgba(0,0,0,a)` used as a FILL** (a panel, a strip, a dim layer that is part of the UI) → local token,
   light value from the table (usually a light surface or `rgba(15,23,42, a/3)`). Shadows may stay as they are.
5. **Colours written in TSX** (`style={{ background: '#141826' }}`): use `var(--token)` in the string, or move
   the rule into the component's CSS file. **Canvas 2D drawing code** (`ctx.fillStyle`) can't read CSS
   variables: leave it and list it in your report for Axon.

## Light values — pick by role (Daylight Slate)
| Role (dark looks like…) | Light value |
|---|---|
| App/page background, canvas bed (`#0b0d12`, `#0f131c`, `#0e1014`…) | `#e8ebef` |
| Sunken strip, timeline bed, well behind pictures | `#dfe3e8` |
| Panel, toolbar, side panel, bottom bar, window (`#12161f`, `#141826`, `#1c1c1f`…) | `#f2f4f6` |
| Card face, menu, popover, raised box (`#1e293b`, `#232327`, `#2a2a2a`…) | `#f8f9fb` |
| Hover on a card/row | `#eef1f4` |
| Input / text field | `#fcfcfd` |
| Hairline / border (`#2f2f2f`, `#34343a`, `#3a3a3a`…) | `rgba(30,41,59,0.16)` (soft: `0.09`) |
| Main text (`#e8ecf4`, `#f1f5f9`, `#e0e0e0`…) | `#1c2330` |
| Secondary text (`#94a3b8`, `#a5a19a`, `#999`…) | `#4a5363` |
| Muted / hint text (`#64748b`, `#666`, `#75716b`…) | `#7b8594` |
| Selected row fill | `rgba(249,115,22,0.10)` + the orange underline (unchanged) |
| Picture/video well (behind media only) | `#d5d9df` (pictures read best on mid-grey) |

Accent colours on light: orange `#f97316` stays. Pale accents used as TEXT (yellow `#fbbf24`, light blue
`#93c5fd`, mint `#34d399`) are unreadable on light → light value one step deeper (`#b45309`, `#2563eb`, `#059669`).

## Keep (do not convert)
- The orange accent and meaning colours: status green/red/amber, Bible type colours (character `#fb923c`,
  location `#34d399`, prop `#a78bfa`), shot-kind colours, `--st-gold`.
- White text/icons ON the orange or another strong colour (buttons, badges).
- Anything drawn ON a picture or video (labels over thumbnails, play button, the dark fade at a card's bottom,
  timecode on a viewer, the playhead). A picture is the same picture in both themes.
- The "Story Town" logo / "Pro" shimmer (`st-brand-shimmer`): identical in both themes.
- Studio (`(studio)`, `components/studio`), `_legacy`, `vendor/` (never edit vendor; theme it from our CSS).

## Done = (the bot's checks)
- `python3 scripts/theme-audit.py <your files>` → 0 left, or every leftover explained in the report.
- `npx vitest run src/__tests__/theme-token-parity.test.ts` + `npx tsc --noEmit` clean.
- `git diff` shows colour changes only (no layout properties touched).
- Folder `MAP.md` updated: one line "theme tokens: `--<prefix>-*` at the top of <file> (light block below)".
- Then Axon: dark snapshot diff = 0 on 8 screens + light screenshots of your area + dark-spot finder.

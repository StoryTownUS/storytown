# src/styles — MAP

Plain global CSS files, one per feature area. Imported from layouts or components.

## Key files
- `generation-progress.css` — the ONE card "being made" look (title · sub · 4 px bar: real / estimate dimmed / sweep / full; red Didn't work). Solid, theme colors.
- `ad-window.css` also holds the Make box (`.ad-box.is-make`, `.mk-*`, result cards `.mk-result.is-ok/.is-unchecked/.is-failed`, chip lists `.mk-pop` with a soft-grey Light variant).
- `st-design.css` — the house look. Overrides with `!important` across the app (dark theme =
  `html:not([data-theme="light"])`). Holds THE one selection look `--st-sel` (orange bottom line +
  faint fill) used by every menu, plus `.st-menu` (Muybridge menus). End of file: `--mm-*` tokens
  (dark = old literals, light block) for the model picker (`.iel-engine-*`, `.iel-model-menu-*` in
  ImageEditLightbox.css) + FILM menus (`.film-menu*`, `.film-settings-pop`), plus light-scoped menu rules.
  Test: `__tests__/light-model-menu-tokens.test.ts`.
- `st-menu.css` — the shared house menu classes. Use these for any new menu.
- `screenplay.css` — Write's script editor (`.spe-*`): the mode menu (`.spe-menu-*`, Beats/Treatment/
  Script/Freeform ▾), the element menu (`.spe-element-*`, ACTION ▾), the script page itself (Courier Prime).
- `muybridge.css` — Muybridge editor.
- `report-bug.css` — `.rbd` = ReportBugDialog colours only (dark navy like ui/dialog; `[data-theme="light"] .rbd`
  = soft greys). Re-points the shared DialogContent's hardcoded dark panel, scoped to `.rbd`.
- `studio.css` — removed: Studio deleted 2026-11-08 (owner OK); in git history.
- `settings-window.css` — the Settings window (Job 48, `.stw*`): its own dark-gray + gold palette and it
  re-points `--accent`/`--gold` to gold INSIDE the window (dark theme's accent is orange). `resize: both`.
  Test: `__tests__/settings-ui.test.ts` (no orange, resizable).
- `welcome.css` — sign-in page + the Storyi living artwork (`.storyi-art*`, bottom of file; look LOCKED).

## Contract tests (read the CSS as text)
- `src/__tests__/write-menu-instant-highlight-css.test.ts` — menu rows: no transition, DM Sans 12px.
- `src/__tests__/muybridge-gold-dots-css.test.ts` — Muybridge card dots.

## Traps
- `st-design.css` "ONE MENU LOOK" block = THE only menu look (`.st-ctx` surface, `.st-ctx-item` row, `.st-select` / `.st-select--text` button, `--st-menu-*` tokens for dark + light). The old `.dv-select` native-picker theming and the separate `.st-ctx` block are gone — edit the one block, never restyle a menu class in a page stylesheet (`one-menu-look-lock.test.ts`).
  FIX N1: a greyed row's reason line (`[data-row-why]`) = 12px, `--st-menu-tx` (readable), set in that block.
  FIX P1 (KC11-2): an OFFERED option row in `.st-ctx` = `--st-menu-tx` (full colour) — the card lists' old .62 white was the same grey as a disabled row, so off rows didn't look greyed.
- Menus: NO fade (house rule). Never put `transition: background …` on a menu row. `--st-sel` is a
  bottom-anchored background gradient, so a background transition slides the line down from the top.
- A rule in `screenplay.css` can be overridden by `st-design.css` (`!important`, dark theme). Check both.
- Menus use the app font `var(--font-sans)` (DM Sans). Only the script page itself uses Courier.
- `--st-sel` is resolved at `:root`: overriding `--st-sel-bg` on a menu does nothing unless you also
  re-declare `--st-sel` on that menu. The shared highlight forces `color:#fff !important` — light menus
  must override it (scoped, higher specificity) or text vanishes on the light fill.
- Some files are CRLF: compare with `git diff --ignore-all-space`.
- Beat/treatment drag grips (`.ws-beat-grip`, `.ws-treatment-grip`) sit TOP-CENTER. Never at right: the ⋯ menu
  lives there and they read as one button. Test: `story-tab-grip-center.test.ts`.
- Storyi art in Safari: anything animated behind it (glow, grain, grid, particles) puts it on its own graphics
  layer and the blends turn into a black box. Fix = `.storyi-art--safari > * { will-change: transform }`
  (Safari only). Check on the real page (the old safari-test.html bench was removed).

- `st-design.css` `.st-take-tag` / `.st-take-stripe` (2026-12-08): a take's DRAFT / Finished tag + the draft clip's amber stripe — `--st-warn` only.

# StoryTown Design System

**The one place for how StoryTown looks.** Before building or restyling anything, read this. Reuse what's
here; don't invent a new color, corner, card or button. If something truly new is needed, add it HERE first,
then use it.

Owner: Axon (headdev) · Decisions: the owner · Started 2026-10-09 · Lives next to `src/app/globals.css`.

---

## 1. The feel (the rules behind every choice)
the owner judges the UI by how it *feels*. These are his words, turned into rules:

| Feels like | Rule |
|---|---|
| "Cheap / glitchy" | Nothing jumps, resizes or flickers between states. Fixed sizes for panels and tools. |
| "Uncomfortable, waste of space" | **Tight corners** (see 3). No pill shapes, no bubbly cards. |
| Glassy, see-through | **Solid surfaces.** No `backdrop-filter` blur on panels, no frosted low-opacity overlays. |
| Muddy / brown | **Vivid, clean color** on dark. Color means something (see 2). |
| Clutter | Buttons appear only when they're useful. Notices never sit on top of buttons. |
| Hidden magic | Show what's happening. Anything sent to an AI that the user didn't type is shown ("Also sent"). |
| Making the user copy | If information belongs somewhere (the prompt, a field), put it there, editable. No "copy into…" buttons. |
| Alive | Things react to the mouse (hover glow, lift). **At rest, nothing moves.** |

---

## 2. Color

### Surfaces (dark, which is how the app runs)
| Use | Value | Token |
|---|---|---|
| App background | `#0f172a` | `--bg-primary` |
| Deep background | `#0b1120` | `--bg-secondary` |
| Panel (editor, side panels) | `#0f131c` / `#12161f` | `--iel-panel`, `--iel-panel2` |
| Tool rail | `#0c0f16` | `--iel-rail` |
| Lines / dividers | `rgba(255,255,255,0.08)` | `--iel-line` |
| Stronger outline (inputs, buttons) | `rgba(127,159,196,0.30)` | `--iel-line2` |

### Text
| Use | Value |
|---|---|
| Main text | `#e8ecf4` (`--iel-txt`) / `#f1f5f9` (`--text-primary`) |
| Secondary | `rgba(232,236,244,0.55)` (`--iel-dim`) |
| Hints / labels | `rgba(232,236,244,0.38)` (`--iel-dim2`) |

### Meaning colors: always the same meaning
| Color | Means | Value |
|---|---|---|
| **Gold** | StoryTown, highlight, "the special one" (website cards, premium moments) | `#d4a853` (bright `#e0b65e`) |
| **Blue** | Prop / object; also action / selected | `#3b82f6` (props) · `#5b7cfa` / `#7d97ff` (actions) |
| **Orange** | Character | `#fb923c` |
| **Green** | Location; also "local / free / done" | `#34d399` |
| **Amber** | Heads-up (not an error) | `#f59e0b` |
| **Red** | Error, delete | `#dc2626` (soft text `#f3a3a3`) |

**One palette, one place.** Character / location / prop / gold live as CSS variables in `src/styles/st-design.css` (`--st-character`, `--st-location`, `--st-prop`, `--st-gold`). Cards, the Bible dock buttons and right-click menu icons all read those variables: never a second shade or a gradient of the same meaning. Entity buttons look like the cards: dark face, thin outline and icon in the entity color, glow only on hover.

Never use `--border-subtle` for neutral lines: it's a brown tint. Use `--iel-line` or `rgba(255,255,255,0.08–0.12)`.

---

## 3. Corners: tight, and the same everywhere
**Decided 2026-10-09: big round corners and pills are out.** App tokens (they drive every Tailwind `rounded-*`):

| Token | px | Use it for |
|---|---|---|
| `--radius-sm` | **3** | Tiny tags, badges, chips inside buttons |
| `--radius-md` | **4** | **Default:** buttons, inputs, dropdowns, notices, menu items |
| `--radius-lg` | **6** | Cards, panels, popovers, modals |
| `--radius-xl` | **8** | Large surfaces only (full-screen sheets) |
| `--radius-2xl` | **10** | Rarely; hero blocks on the website |

Rules:
- **Use the tokens**, not raw numbers. If you must write a number, it's 3, 4 or 6.
- **No `999px` pills, no 12–20px cards.**
- Only true circles stay round (status dots, round × close buttons): `50%`.
- Things inside a card use a **smaller** radius than the card (card 6 → button 4 → tag 3).

---

## 4. Space and size
Spacing steps (`--space-*`): **4 · 8 · 12 · 16 · 24 · 32 · 48**. Don't use in-between values.

| Thing | Size |
|---|---|
| Body text | 12–13px |
| Small labels / hints | 10.5–11px |
| Section headings in panels | 10px UPPERCASE, `letter-spacing: .05em`, dim color |
| Titles | 15–19px, weight 600 |
| Buttons | 28–32px tall; small ones 24px |
| Icon buttons | 30–34px square |

Fonts: **DM Sans** (app), **Playfair Display** (titles and story text when it should feel cinematic), **JetBrains Mono** (code and numbers).

---

## 5. Cards: the Glow Card
**The StoryTown card, from the storytown.us pipeline cards.** Class: **`st-card-glow`** (in `src/styles/st-design.css`).

> Shared design CSS goes in `src/styles/st-design.css`, **not** at the end of `globals.css`: Tailwind's build silently dropped a block placed there (2026-10-09). After adding styles, check they actually reach the page.

- **At rest:** a thin 1px outline in the card's color, steady. **Nothing moves.**
- **On hover:** the outline lights up, a light runs around the border, a soft glow blooms behind, and the card lifts 2px.
- Color per card with `--glow`: gold by default, orange for characters, green for locations, blue for props.
- Respects "reduce motion": no running light, just a steady bright outline.

```tsx
<div className="my-card st-card-glow" style={{ ['--glow' as string]: '#34d399' }}>…</div>
```
Or set `--glow` in the CSS for a type, like the Bible cards do (`[data-cardtype="character"] { --glow: #fb923c; }`).

**Don't** use a colored side stripe (`border-left: 4px`) to mark a type. Use the glow outline.

**Cards with a picture:** the picture fills the whole card (cropped to fill, aimed a little above centre so
faces stay in frame), and the name sits on a dark fade at the bottom. Add the `has-image` class
(Bible cards do). Cards without a picture keep the plain layout.

**Small picture frames** (like the main image in the Bible side panel): 1px quiet outline at rest, and the
outline turns the card's color on hover. It's the small version of the Glow Card, without the running light.

---

## 6. Buttons
| Kind | Look | When |
|---|---|---|
| **Primary** | Solid blue (`#5b7cfa` → `#7d97ff` gradient), white text | The one main action of a panel (Generate) |
| **Secondary** | Dark fill `rgba(9,12,20,0.88)`, 1px `--iel-line2` outline | Everything else (Download, Recipe) |
| **Plain / toolbar** | Solid `#171e2e`, thin neutral outline `rgba(127,159,196,0.30)`, **no color fill, no glow** | Toolbar buttons (Script, Mood Board, Deep Extract) |
| **Highlighted secondary** | Blue-tinted fill, blue outline | A helpful next step (Reuse prompt) |
| **Danger** | Secondary look; red outline and text on hover | Delete (always asks first) |
| **Bar button** | 24px tall, 4px corners, solid `#171e2e`, 1px outline, 11px/600 text. Outline and text may carry the meaning color (amber Film Check, orange Regenerate); the fill never does. Class `.st-btn` | Small buttons in bars: status bar (model picker, Film Check), logline bar (Regenerate) |

One primary button per panel. Disabled = 55% opacity, no hover. Buttons in the same bar share one height and sit vertically centred.

---

## 7. Notices, errors and status
- **Errors:** a plain-English pop-up **and** an entry in the bell (`appToast.error` / `reportError`). Never raw error text dumped on the page. Never a silent failure behind a green state.
- **Short confirmations** ("Recipe loaded", "Image deleted"): small, solid, disappear in about 2–3s. On the image they sit at top-center; they never cover buttons.
- **Status bars on an image** ("Generate makes a new image…"): small, bottom-left, solid background.
- **Background happenings** (seals, anchoring, long jobs): quiet entry in the bell, no pop-up.

---

## 8. Components: reuse, don't rebuild
Use the shared set in **`src/components/ui/`** (49 components): `select`, `dropdown-menu`, `dialog`, `popover`, `tooltip`, `tabs`, `switch`, `slider`, `toggle-group`, `alert-dialog`, `context-menu`, `hover-card`…
- **Every menu is the shared menu; change its look in one place** (owner, 2026-11-14). Drop-downs = `StSelect` from
  `@/components/ui/select` (native-like: `value`, `onChange`, `<option>`). Never a native `<select>`; it opens a white
  system popup. Action menus = `ui/dropdown-menu` / `ui/context-menu` / `ui/menubar`.
- **The menu look** (one block, "ONE MENU LOOK" in `src/styles/st-design.css`): solid dark `#232326` surface, DM Sans
  12px, 6px menu / 4px rows; hover = soft fill; the chosen row = `--st-sel` (orange underline); a disabled row = muted
  `#a1a1aa` (≥ 4.5:1) + its reason as a second line, not clickable. A call site sets layout only (width / margin) —
  never colours, corners or fonts. A pick inside a card header = `variant="text"` (the words + ▾, no box).
- Restyle a shared component to match this guide rather than writing a new one.

---

## 9. Motion
- Hover reactions: 0.15–0.25s ease. Lifts are 2px.
- Running or looping animation **only while hovered or while something is working** (spinner, progress).
- Respect `prefers-reduced-motion`.

---

## 10. Before you ship a UI change (checklist)
- [ ] Corners use `--radius-*` (3 / 4 / 6), no pills
- [ ] Colors come from section 2, and meaning colors keep their meaning
- [ ] Solid surfaces, nothing glassy
- [ ] Nothing changes size when switching tools or tabs
- [ ] Notices don't cover buttons; errors go to the pop-up plus the bell
- [ ] Shared components reused (drop-down = `StSelect`; every menu = the shared menu, look in one place)
- [ ] Cards use `st-card-glow`
- [ ] Looked at in the real dark app, not just a mockup

---

## Changes
- **2026-11-14:** ONE MENU LOOK — all 87 native `<select>`s became `StSelect`; every menu wears one CSS block.
- **2026-10-09:** Created. Corner tokens tightened to 3/4/6/8/10. Glow Card added; Bible cards switched from side stripes to glow outlines. Image editor: notices moved off the buttons, character details written into the prompt.

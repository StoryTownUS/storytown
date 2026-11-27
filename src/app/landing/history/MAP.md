# History magazine

- `page.tsx` — catalog index with four category-specific editorial compositions.
- `_shared/` — catalog, scoped magazine styles, shared article layout; see its map.
- Story slug folders — article routes rendered with `HistoryArticle`.
- Public `/history` is rewritten here by `src/middleware.ts`.

## Traps
- Do not use `.history-card`: globals.css reserves it for the app history panel.
- Stories without catalog photographs use typography, never numbered image placeholders.
- Preserve visible creator, source-page and license links for every image.
- Mobile grids use one column; twelve zero-width tracks still accumulate eleven gaps.

- Article prose uses captioned `HistoryFigure` images; source rights are recorded in `public/history/CREDITS.md`.
- Masthead: gold tagline in a content-sized column close beside History on desktop, directly below on phones; introduction spans both columns.

- Search titles identify the subject while literary H1 headlines stay intact; the shared article shows a Story Town byline and subject breadcrumb.

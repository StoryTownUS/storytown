# Learn (public how-to guides)

Structure after martini.film/learn + /learn/tutorials + /docs; look = ours (landing.css, faq.css prose).

- `content.ts` — `guides` data (id, topic, title, summary, intro, steps[{title, text, image}], tips[{kind tip|note, text}]),
  `TOPICS` (sidebar order), `REFERENCE_LINKS`, `docHref`, `topicsWithGuides` (empty topics dropped), `searchGuides`.
  New guide = data only.
- `layout.tsx` — shell for every /learn page: PublicNav, `LearnBar`, page, PublicFooter. Imports all the CSS.
- `LearnBar.tsx` (client) — tabs Learn · Docs · Tutorials + "Search guides…" ("/" focuses, Esc clears) → result list.
- `what-is-story-town/page.tsx` — "What is Story Town" (claims checked vs code: ~/StoryTown/internal/storytown-facts-checked-2026-11-20.md; rival table stays internal).
- `LearnShot.tsx` — a docs screenshot; click → full screen (native <dialog>).
- `page.tsx` — `/learn` home: Docs/Tutorials cards (lucide icon + arrow), Quick links (Credits), Browse by topic (page counts).
- `docs/page.tsx` — `/learn/docs` → redirect to the first guide.
- `docs/[guide]/page.tsx` — one guide: sidebar (Using Story Town topics as `<details>`, Reference links), ~720px column,
  numbered steps + screenshot (link = full size), tips as callouts, Related pages, Previous/Next.
- `[guide]/page.tsx` — old `/learn/<id>` URL → permanent redirect to `/learn/docs/<id>`.
- `tutorials/page.tsx` — `/learn/tutorials`: no videos yet → one-line empty state, single column (`learn-docs--single`); the lesson list comes with the first video.
- `learn.css` — everything Learn-specific (`learn-*` classes).
- Screenshots live in `public/learn/<guide id>/`. Test: `src/__tests__/learn-content.test.ts`.
- Public `/learn` and `/learn/*` are rewritten here by `src/middleware.ts`; listed in `src/app/sitemap.ts`.

## Traps
- English only, like faq. Not the in-app Academy (`/academy`) — a different thing.
- Images under `/learn/...png` skip the middleware (matcher excludes .png), so the `/learn/` rewrite never catches them.
- Step keys are step titles: keep titles unique within a guide.
- `LearnBar` tab matching uses substrings (`/docs`, `/tutorials`) so it works on both `/learn/...` and the rewritten `/landing/learn/...`.
- No Keyboard shortcuts / Glossary quick links: the shortcuts list is an in-app modal (`KeyboardShortcutsModal`, no
  public URL) and its list is OUT OF DATE (old Wizard keys, no Muybridge keys — ~/StoryTown/docs/how-to/GAPS.md #1), and
  no glossary exists. Never add "coming soon" cards, steps or empty topics.
- The sidebar's dividing line is a background on `.learn-docs` (sticky sidebar is only as tall as its links); keep the
  220px in the gradient position equal to the first grid column.
- Viewing in a worktree: `next dev --webpack` (Turbopack can't find Next via the symlinked node_modules) and set dummy
  `NEXT_PUBLIC_SUPABASE_URL`/`_ANON_KEY` or every page crashes client-side.

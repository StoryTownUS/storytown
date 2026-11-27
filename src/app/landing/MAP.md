# Public marketing pages

- `page.tsx` — bilingual landing page with the time-and-budget promise immediately below the hero; app-entry copy comes from `src/lib/i18n.tsx` except the footer.
- `_shared/` — public navigation, footer, and privacy dialog.
- `api-keys/` — provider setup guide.
- `letter/` — company letter.
- `bill-of-rights/` — creator rights.
- `privacy/` — privacy policy review draft ("The personal copy." section = what the personal copy sends).
- `terms/` — Terms of Service review draft.
- `faq/` — FAQ page and content.
- `learn/` — Learn how-to guides with screenshots; see its map. The hero's Learn button links here.
- Public routes are mapped to these pages by `src/middleware.ts`.

## Traps
- `/terms` is registered in `src/middleware.ts`; no billing or app behavior is changed.
- Legal drafts require operator, billing, privacy and attorney sign-off before launch.
- Every app-entry CTA reads exactly `Open Story Town`, including both landing-page locales, and links to `https://app.storytown.us`.

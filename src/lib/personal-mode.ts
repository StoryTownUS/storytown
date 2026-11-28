/* ═══════════════════════════════════════════════════════════════
   Personal mode — ONE switch (owner decision 2026-11-21).

   Story Town runs as a personal app on one computer: no login, no service parts
   (cloud sync, cloud media, plans, Stripe, teams, guest pass, admin). It is ON when
   NEXT_PUBLIC_STORYTOWN_MODE=personal OR the Supabase URL/key are missing.
   Server and browser read this same rule (NEXT_PUBLIC_* is inlined into the browser
   build, read live on the server). The live SaaS (Supabase set, mode unset) is OFF.

   Every door that would reach our cloud asks isPersonalMode() first and takes the
   local branch — never a second copy of the app.
   ═══════════════════════════════════════════════════════════════ */

/** The one local user. The server guard (auth-guard.ts) returns the same id. */
export const PERSONAL_USER_ID = 'personal';

/** Personal copy, /api/project/* (the ~/StoryTown/projects folder): which account is asking (its raw token — the
 *  server reads only `sub`, local scoping, not security) and whether it claimed the old shared scope (sees the old
 *  top-level folders). Set once by api-auth-fetch.ts; read by projectDisk.ts projectDirsFor(). */
export const PROJECT_ACCOUNT_HEADER = 'x-storytown-account';
export const PROJECT_OLD_HEADER = 'x-storytown-old-projects';
export const PROJECT_NO_ACCOUNT_LINE = 'Sign in to your Story Town account to open or save projects in the projects folder on this computer. Nothing was saved or shown.';

/** The plain line Settings shows. */
export const PERSONAL_MODE_LINE = 'Personal mode — everything is saved on this computer.';

/** Training clips go up to our cloud storage (training-storage.ts) so the rented GPU can fetch them — not here yet. */
export const PERSONAL_TRAINING_LINE = 'Training needs cloud storage — not in personal mode yet.';

/** The rented pod downloads its boot kit from our cloud storage (cloud-gpu/kit-store.ts) — not here yet. */
export const PERSONAL_GPU_LINE = 'Renting a cloud GPU needs its setup kit stored online — not in personal mode yet. Nothing was rented ($0). Your own ComfyUI server still works.';

/** Some video engines need the start picture at a public link (ai/host-frame.ts, our cloud storage) — not here yet. */
export const PERSONAL_HOST_FRAME_LINE = 'This video engine needs the picture at an online link (Story Town cloud storage) — not in personal mode yet. Pick an engine that takes the picture directly.';

export function isPersonalMode(): boolean {
    // Literal process.env.NEXT_PUBLIC_* reads — Next only inlines these exact spellings into the browser.
    if (process.env.NEXT_PUBLIC_STORYTOWN_MODE === 'personal') return true;
    // FAIL CLOSED on the hosted site (Axon review 2026-11-21): on Vercel, missing Supabase settings must NOT
    // open the API as personal mode — it stays the SaaS and errors loudly. Only the explicit flag turns it on there.
    if (process.env.VERCEL || process.env.NEXT_PUBLIC_VERCEL_ENV) return false;
    return !process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
}

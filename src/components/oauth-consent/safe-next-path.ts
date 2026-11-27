/* COPIED VERBATIM from the Supabase UI Library block "oauth-consent-nextjs" (lib/safe-next-path.ts).
   Source: https://supabase.com/ui/docs/nextjs/oauth-consent · registry https://supabase.com/library/r/safe-next-path.json
   Licence: Apache-2.0 (supabase/supabase). Only the import paths are changed (our Button/Card/cn, our Supabase
   client). Credited in src/lib/credits.ts. Do not rewrite — re-copy from the registry to update. */
export const safeNextPath = (path: unknown, fallback = '/', origin?: string) => {
  if (typeof path !== 'string' || !path.startsWith('/')) return fallback

  const currentOrigin = origin ?? window.location.origin

  try {
    const url = new URL(path, currentOrigin)
    return url.origin === currentOrigin ? `${url.pathname}${url.search}${url.hash}` : fallback
  } catch {
    return fallback
  }
}

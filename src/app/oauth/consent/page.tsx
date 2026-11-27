/* "Sign in with Story Town" consent page (Supabase OAuth 2.1 Server → Authorization Path `/oauth/consent`).
   COPIED from the Supabase UI Library block "oauth-consent-nextjs" (app/oauth/consent/page.tsx,
   https://supabase.com/ui/docs/nextjs/oauth-consent, Apache-2.0). Our door: productName, signInPath "/" (the app's
   own sign-in, it honours ?next=), RememberReturn, and a plain line in the personal copy (no Supabase there). */

import { OAuthConsent } from '@/components/oauth-consent/oauth-consent'
import RememberReturn from '@/components/oauth-consent/remember-return'
import { isPersonalMode } from '@/lib/personal-mode'

export default async function ConsentPage({
  searchParams,
}: {
  searchParams: Promise<{ authorization_id?: string }>
}) {
  const { authorization_id } = await searchParams

  if (isPersonalMode()) {
    return <main className="flex min-h-svh items-center justify-center p-6 md:p-10">This page belongs to the online Story Town.</main>
  }

  return (
    <main className="flex min-h-svh items-center justify-center p-6 md:p-10">
      <RememberReturn />
      <OAuthConsent className="w-full max-w-lg" authorizationId={authorization_id} signInPath="/" productName="Story Town" />
    </main>
  )
}

'use client'

/* COPIED VERBATIM from the Supabase UI Library block "oauth-consent-nextjs" (components/oauth-consent.tsx).
   Source: https://supabase.com/ui/docs/nextjs/oauth-consent · registry https://supabase.com/library/r/oauth-consent-nextjs.json
   Licence: Apache-2.0 (supabase/supabase). Only the import paths are changed (our Button/Card/cn, our Supabase
   client). Credited in src/lib/credits.ts. Do not rewrite — re-copy from the registry to update.
   OURS (owner 2026-11-27, "look like part of our application"): restyle + reword only — the Story Town logo and
   wordmark instead of the two initial circles, plain words, and "Not you? Use another account". The logic (the hook,
   approve / deny, the loading / error branches) is the block's, untouched. */

import { useState } from 'react'
import { cn } from '@/lib/utils'
import {
  useOAuthConsent,
  type OAuthConsentDecision,
} from './use-oauth-consent'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { useAuth } from '@/lib/auth'

interface ConsentCardShellProps extends React.ComponentPropsWithoutRef<'div'> {
  clientName: string
  productName: string
}

function ConsentCardShell({
  clientName,
  productName,
  className,
  children,
  ...props
}: ConsentCardShellProps) {
  return (
    <div className={cn('flex flex-col gap-6', className)} {...props}>
      <Card className="border-amber-500/20 bg-black/45 text-left shadow-[0_0_40px_rgba(249,115,22,0.08)] backdrop-blur-md">
        <CardHeader className="items-center space-y-4 text-center">
          <div
            className="flex flex-col items-center gap-2"
            aria-label={`${clientName} connecting to ${productName}`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- the plain brand logo, no optimisation needed */}
            <img src="/logo.svg" alt="" className="h-14 w-auto" />
            <span className="app-header-brand" style={{ margin: 0 }}>
              <span className="app-header-brand__name" style={{ fontSize: 18 }}>{productName}</span>
            </span>
          </div>
          <div className="space-y-1.5">
            <CardTitle className="font-medium text-lg tracking-normal">
              Sign in to your Story Town app?
            </CardTitle>
            <CardDescription>Your Story Town app is asking to use your Story Town account.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">{children}</CardContent>
      </Card>
    </div>
  )
}

export interface OAuthConsentCardProps extends React.ComponentPropsWithoutRef<'div'> {
  clientName: string
  productName?: string
  redirectUri: string
  email: string
  scopes?: string[]
  error?: string | null
  decision?: OAuthConsentDecision | null
  onApprove?: () => void
  onDeny?: () => void
  onUseAnotherAccount?: () => void
}

export function OAuthConsentCard({
  clientName,
  productName = 'Your product',
  redirectUri,
  email,
  scopes = [],
  error = null,
  decision = null,
  onApprove,
  onDeny,
  onUseAnotherAccount,
  ...props
}: OAuthConsentCardProps) {
  return (
    <ConsentCardShell clientName={clientName} productName={productName} {...props}>
      <dl className="divide-y divide-amber-500/10 rounded-lg border border-amber-500/15 text-sm">
        <div className="flex items-center justify-between gap-6 p-4">
          <dt className="text-muted-foreground">App</dt>
          <dd className="min-w-0 break-all text-right font-medium">{clientName}</dd>
        </div>
        <div className="flex items-center justify-between gap-6 p-4">
          <dt className="text-muted-foreground">Goes back to</dt>
          <dd className="min-w-0 break-all text-right font-medium">{redirectUri}</dd>
        </div>
        <div className="flex items-start justify-between gap-6 p-4">
          <dt className="text-muted-foreground">Your account</dt>
          <dd className="min-w-0 text-right">
            <span className="break-all font-medium">{email}</span>
            {onUseAnotherAccount && (
              <button type="button" data-testid="consent-use-another" disabled={decision !== null} onClick={onUseAnotherAccount}
                className="mt-1 block w-full cursor-pointer border-0 bg-transparent p-0 text-right text-xs text-amber-400 underline underline-offset-2">
                Not you? Use another account
              </button>
            )}
          </dd>
        </div>
        {/* The scopes asked for (openid email profile), said plainly. */}
        {scopes.length > 0 && (
          <div className="flex items-center justify-between gap-6 p-4">
            <dt className="text-muted-foreground">Shares</dt>
            <dd className="min-w-0 text-right font-medium">your email and name</dd>
          </div>
        )}
      </dl>
      <p className="text-sm text-muted-foreground">
        Only say yes if you just clicked &ldquo;Sign in with Story Town&rdquo; in your own Story Town app.
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" disabled={decision !== null} onClick={onDeny}>
          {decision === 'deny' ? 'Cancelling…' : 'Cancel'}
        </Button>
        <Button type="button" className="bg-amber-500 font-semibold text-black hover:bg-amber-400" disabled={decision !== null} onClick={onApprove}>
          {decision === 'approve' ? 'Signing you in…' : 'Yes, sign me in'}
        </Button>
      </div>
    </ConsentCardShell>
  )
}

interface OAuthConsentProps extends React.ComponentPropsWithoutRef<'div'> {
  authorizationId?: string | null
  signInPath?: string
  productName?: string
}

export function OAuthConsent({
  authorizationId,
  signInPath = '/auth/login',
  productName = 'Your product',
  ...props
}: OAuthConsentProps) {
  const { details, email, error, isLoading, decision, approve, deny } = useOAuthConsent({
    authorizationId,
    signInPath,
  })
  // Ours: "Not you?" = sign out here, then this same page again → the block sends them to sign in fresh.
  const [switchError, setSwitchError] = useState<string | null>(null)
  const { signOut } = useAuth()
  const switchAccount = async () => {
    try { await signOut() } catch (e) { setSwitchError(`Couldn't sign you out: ${(e as Error).message}`); return }
    window.location.reload()
  }

  if (isLoading || !details || !email) {
    return (
      <ConsentCardShell clientName="Story Town app" productName={productName} {...props}>
        {isLoading ? (
          <p role="status" className="text-center text-sm text-muted-foreground">
            One moment…
          </p>
        ) : (
          <p role="alert" className="text-sm text-destructive">
            {error ??
              'This sign-in could not be loaded. Go back to your Story Town app and click "Sign in with Story Town" again.'}
          </p>
        )}
      </ConsentCardShell>
    )
  }

  return (
    <OAuthConsentCard
      clientName={details.client.name}
      productName={productName}
      redirectUri={details.redirect_uri}
      email={email}
      scopes={details.scope.split(' ').filter(Boolean)}
      error={error ?? switchError}
      decision={decision}
      onApprove={() => void approve()}
      onDeny={() => void deny()}
      onUseAnotherAccount={() => void switchAccount()}
      {...props}
    />
  )
}

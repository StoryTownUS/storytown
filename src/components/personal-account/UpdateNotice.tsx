'use client';

/* Personal copy: "a new version is out" = a small amber dot on the header's "Story Town vX.YY" wordmark (owner
   2026-11-27: "a little bell on the same icon of Storytown … people just click on it"; it replaced the bottom toast
   that sat over the status bar). Click → ui/popover: "Story Town vX is out (you have vY)", the how-to-update steps,
   What's new, Not now (hides THAT version). The check (lib/personal-account/update-check.ts) runs once per launch and
   never blocks: offline / no token → plain wordmark, the reason is in Settings → Authorship. Live site: renders the
   wordmark as it was and checks nothing. */

import { useEffect, useState } from 'react';
import { isPersonalMode } from '@/lib/personal-mode';
import { APP_VERSION } from '@/lib/version';
import { checkForUpdate, dismissUpdate, noticeVersion } from '@/lib/personal-account/update-check';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

/** The public copy's home (scripts/release/make-public-copy.sh PUBLIC_REPO; still private until the release). */
export const UPDATE_GITHUB_URL = 'https://github.com/StoryTownUS/storytown';
/** Each public release is one commit carrying its release note (make-public-copy.sh), so the commit list = what's new. */
export const WHATS_NEW_URL = `${UPDATE_GITHUB_URL}/commits/main`;

export function HowToUpdateSteps() {
    return (
        <div className="space-y-2 text-[12px] leading-relaxed">
            <p>If you got it with git: in the Story Town folder run <code>git pull</code>, then <code>npm install</code>, then <code>npm run build</code>, then restart Story Town (<code>npm start</code>).</p>
            <p>Otherwise: download the newest copy from the <a href={UPDATE_GITHUB_URL} target="_blank" rel="noreferrer" className="underline">Story Town GitHub page</a>.</p>
            <p className="text-muted-foreground">Your projects stay on this computer either way.</p>
        </div>
    );
}

/** Wraps the header wordmark. A newer version → the wordmark becomes a button with an amber dot that opens the steps. */
export function UpdateBrand({ children }: { children: React.ReactNode }) {
    const [latest, setLatest] = useState<string | null>(null);
    useEffect(() => {
        if (!isPersonalMode()) return;
        let live = true;
        void checkForUpdate().then(c => { if (live) setLatest(noticeVersion(c)); });
        return () => { live = false; };
    }, []);
    if (!latest) return <>{children}</>;
    return (
        <Popover>
            <PopoverTrigger asChild>
                <button type="button" data-testid="update-badge" aria-label={`Story Town ${latest} is out`} title={`Story Town ${latest} is out`}
                    className="relative cursor-pointer border-0 bg-transparent p-0">
                    {children}
                    <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.8)]" />
                </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="st-ctx z-[400] w-80 space-y-3 p-3" data-testid="update-popover">
                <p className="text-[13px] font-semibold">Story Town {latest} is out (you have {APP_VERSION})</p>
                <HowToUpdateSteps />
                <div className="flex items-center justify-between">
                    <a href={WHATS_NEW_URL} target="_blank" rel="noreferrer" className="text-[12px] underline" data-testid="update-whats-new">What&apos;s new</a>
                    <Button variant="ghost" size="sm" data-testid="update-dismiss" onClick={() => { dismissUpdate(latest); setLatest(null); }}>Not now</Button>
                </div>
            </PopoverContent>
        </Popover>
    );
}

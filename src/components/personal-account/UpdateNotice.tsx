'use client';

/* Personal copy: the slim "A new version of Story Town is out" line (owner 2026-11-26). Mounted ONCE by
   PersonalAccountGate next to the app. The check (lib/personal-account/update-check.ts) runs once per launch and
   never blocks: offline / no token → nothing here, the reason is in Settings → Authorship. Dismiss = hidden for
   THAT version only. Live site: renders nothing and checks nothing. */

import { useEffect, useState } from 'react';
import { isPersonalMode } from '@/lib/personal-mode';
import { APP_VERSION } from '@/lib/version';
import { checkForUpdate, dismissUpdate, noticeVersion } from '@/lib/personal-account/update-check';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';

/** The public copy's home (scripts/release/make-public-copy.sh PUBLIC_REPO; still private until the release). */
export const UPDATE_GITHUB_URL = 'https://github.com/StoryTownUS/storytown';

export function HowToUpdateDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-lg" data-testid="update-how-dialog">
                <DialogHeader><DialogTitle>How to update Story Town</DialogTitle></DialogHeader>
                <DialogBody>
                    <div className="space-y-3 text-[13px] leading-relaxed">
                        <p>If you got it with git: in the Story Town folder run <code>git pull</code>, then <code>npm install</code>, then restart Story Town.</p>
                        <p>Otherwise: download the newest copy from the <a href={UPDATE_GITHUB_URL} target="_blank" rel="noreferrer" className="underline">Story Town GitHub page</a>.</p>
                        <p className="text-muted-foreground">Your projects stay on this computer either way.</p>
                    </div>
                </DialogBody>
            </DialogContent>
        </Dialog>
    );
}

export default function UpdateNotice() {
    const [latest, setLatest] = useState<string | null>(null);
    const [how, setHow] = useState(false);
    useEffect(() => {
        if (!isPersonalMode()) return;
        let live = true;
        void checkForUpdate().then(c => { if (live) setLatest(noticeVersion(c)); });
        return () => { live = false; };
    }, []);
    if (!latest) return null;
    return (
        <>
            <div role="status" data-testid="update-notice"
                className="fixed bottom-3 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-md border border-border bg-card px-3 py-1.5 text-[12px] text-card-foreground shadow-md">
                <span>A new version of Story Town is out ({latest} — you have {APP_VERSION}).</span>
                <button type="button" className="underline" onClick={() => setHow(true)} data-testid="update-how">How to update</button>
                <Button variant="ghost" size="icon" aria-label="Dismiss" data-testid="update-dismiss"
                    onClick={() => { dismissUpdate(latest); setLatest(null); }}>×</Button>
            </div>
            <HowToUpdateDialog open={how} onOpenChange={setHow} />
        </>
    );
}

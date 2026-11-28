'use client';

/* leo-script-read (owner 2026-11-23) + script-read-on-need (owner 2026-11-27): the ONE script read
   (lib/technical-script/run) for EVERY screenplay — typed, pasted or AD-written — runs only when its result is needed:
   "It only runs once the page is saved, or you're out of the page, or there was a change". NEVER on a typing pause
   (no timer here — lock `script-read-on-need.test.ts`). The four triggers are `AutoReadTrigger`; each one calls
   `readIfScriptChanged`, which reads only the scenes whose words changed, on the middle tier. Mounted once in the app
   shell ((pipeline)/layout) for the two page triggers. No UI. */

import { useEffect, useRef } from 'react';
import { readIfScriptChanged } from '@/lib/technical-script/run';

/** The ONLY reasons the app reads the script on its own. */
export type AutoReadTrigger = 'save' | 'leave-write' | 'open-result-page' | 'ad-job-end';

export function readScriptNow(trigger: AutoReadTrigger): void {
    void readIfScriptChanged().catch((e) => console.error(`[script read] the automatic read (${trigger}) could not start:`, e));
}

/** `onWriteTab` = the Write page is open; `onResultPage` = Storyboard / Story Bible / Coverage (they use the read). */
export function useAutoScriptRead(onWriteTab: boolean, onResultPage: boolean): void {
    const was = useRef(onWriteTab);
    useEffect(() => {
        if (was.current && !onWriteTab) readScriptNow('leave-write');
        was.current = onWriteTab;
    }, [onWriteTab]);

    useEffect(() => {
        if (onResultPage) readScriptNow('open-result-page');
    }, [onResultPage]);
}

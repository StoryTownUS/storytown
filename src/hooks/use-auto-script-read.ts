'use client';

/* leo-script-read (owner 2026-11-23) + script-read-on-need (owner 2026-11-27): the ONE script read
   (lib/technical-script/run) for EVERY screenplay — typed, pasted or AD-written — runs only when its result is needed:
   "It only runs once the page is saved, or you're out of the page, or there was a change". NEVER on a typing pause
   (no timer here — lock `script-read-on-need.test.ts`). The triggers are `AutoReadTrigger`; each one calls
   `readIfScriptChanged`, which reads only the scenes whose words REALLY changed, on the middle tier, and asks before it
   changes the storyboard. Mounted once in the app shell ((pipeline)/layout) for leaving Write. No UI.
   script-read-locks lock 3 (owner 2026-11-30, live Maya Test: the AD's makeShotPicture opened Storyboard → a whole read
   rebuilt 17 shots): OPENING A PAGE OR MAKING A PICTURE NEVER STARTS A READ — there is no page-open trigger. */

import { useEffect, useRef } from 'react';
import { readIfScriptChanged } from '@/lib/technical-script/run';

/** The ONLY reasons the app reads the script on its own (each only after a real word change). */
export type AutoReadTrigger = 'save' | 'leave-write' | 'ad-job-end';

export function readScriptNow(trigger: AutoReadTrigger): void {
    void readIfScriptChanged().catch((e) => console.error(`[script read] the automatic read (${trigger}) could not start:`, e));
}

/** `onWriteTab` = the Write page is open; leaving it reads the changed scenes. */
export function useAutoScriptRead(onWriteTab: boolean): void {
    const was = useRef(onWriteTab);
    useEffect(() => {
        if (was.current && !onWriteTab) readScriptNow('leave-write');
        was.current = onWriteTab;
    }, [onWriteTab]);
}

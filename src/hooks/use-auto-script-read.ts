'use client';

/* leo-script-read (owner 2026-11-23): the ONE script read (lib/technical-script/run) for EVERY screenplay — typed,
   pasted or AD-written, not only imported files. When the screenplay's words stop changing for AUTO_READ_IDLE_MS, or
   the writer leaves the Write tab, `readIfScriptChanged` reads it — only when the words differ from the last read.
   Mounted once in the app shell ((pipeline)/layout), so an AD edit made on another page is caught too. No UI. */

import { useEffect, useRef } from 'react';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { AUTO_READ_IDLE_MS, readIfScriptChanged } from '@/lib/technical-script/run';

const readNow = () => { void readIfScriptChanged().catch((e) => console.error('[script read] the automatic read could not start:', e)); };

export function useAutoScriptRead(onWriteTab: boolean): void {
    useEffect(() => {
        let timer: ReturnType<typeof setTimeout> | null = null;
        const unsub = useScreenplayStore.subscribe((s, prev) => {
            if (s.document?.lines === prev.document?.lines) return;
            if (timer) clearTimeout(timer);
            timer = setTimeout(readNow, AUTO_READ_IDLE_MS);
        });
        return () => { unsub(); if (timer) clearTimeout(timer); };
    }, []);

    const was = useRef(onWriteTab);
    useEffect(() => {
        if (was.current && !onWriteTab) readNow();
        was.current = onWriteTab;
    }, [onWriteTab]);
}

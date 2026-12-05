'use client';

/* app-events: the one mount (Providers). Draws nothing: starts the recorder for the signed-in person and
   notes each section they open. The host is loaded only after sign-in, so public pages don't carry it. */

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { isPersonalMode } from '@/lib/personal-mode';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { sectionOf, SETTINGS_SECTION } from './shape';

const failed = (e: unknown) => {
    void import('@/stores/error-log-store').then((m) => m.bell('The app record could not start.', 'error', e instanceof Error ? e.message : String(e)));
};

export default function AppEventsHost() {
    const { user } = useAuth();
    const pathname = usePathname() ?? '/';
    const settings = usePipelineUIStore((s) => s.showSettings);
    const id = user && !isPersonalMode() ? user.id : null;

    useEffect(() => {
        if (!id) return;
        const host = import('./host');
        void host.then((m) => m.installAppEvents(id)).catch(failed);
        return () => { void host.then((m) => m.uninstallAppEvents()).catch(failed); };
    }, [id]);
    useEffect(() => {
        if (id) void import('./host').then((m) => m.notePage(sectionOf(pathname))).catch(failed);
    }, [id, pathname]);
    useEffect(() => {
        if (id && settings) void import('./host').then((m) => m.notePage(SETTINGS_SECTION, true)).catch(failed);
    }, [id, settings]);
    return null;
}

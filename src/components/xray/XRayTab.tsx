'use client';

/* The X-Ray tab inside /observability. OWNED BY THE X-RAY DEVELOPER (src/components/xray/).
   It receives what GET /api/observability/xray returned (src/lib/xray/tab-data.ts → loadXRayTabData()) and draws
   the same map as /dev/xray (XRayMap), embedded in the tab. Live site: the snapshot shipped with the release;
   a developer's computer: the evidence files themselves. Errors are shown in plain words, never swallowed. */

import { useEffect, useState } from 'react';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import type { XRayTabData } from '@/lib/xray/tab-data';
import XRayMap from './XRayMap';

export function XRayTab() {
    const [state, setState] = useState<{ s: 'loading' } | { s: 'error'; error: string } | { s: 'ok'; tab: XRayTabData }>({ s: 'loading' });
    useEffect(() => {
        let live = true;
        (async () => {
            try {
                const res = await fetch('/api/observability/xray', { headers: await getAuthHeaders(), cache: 'no-store' });
                const body = (await res.json().catch(() => null)) as { ok?: boolean; tab?: XRayTabData; error?: string } | null;
                if (!live) return;
                if (!res.ok || !body?.ok || !body.tab) setState({ s: 'error', error: body?.error ?? `The X-Ray could not load (the server answered ${res.status}).` });
                else setState({ s: 'ok', tab: body.tab });
            } catch (e) {
                if (live) setState({ s: 'error', error: `The X-Ray could not load: ${e instanceof Error ? e.message : String(e)}` });
            }
        })();
        return () => { live = false; };
    }, []);
    if (state.s === 'loading') return <p className="text-[13px] text-muted-foreground">Loading the X-Ray…</p>;
    if (state.s === 'error') return <p className="text-[13px] text-[#f3a3a3]">{state.error}</p>;
    if (!state.tab.ready) return <p className="text-[13px] text-muted-foreground">{state.tab.note}</p>;
    const { data, source } = state.tab;
    const when = data.generatedAt ? new Date(data.generatedAt).toLocaleString() : null;
    return (
        <XRayMap
            data={data}
            embedded
            sourceNote={source === 'snapshot'
                ? `Snapshot shipped with this release${when ? `, taken ${when}` : ''}. New recordings appear after the next release.`
                : 'Live from this computer’s evidence files.'}
        />
    );
}

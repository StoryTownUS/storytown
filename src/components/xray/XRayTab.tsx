'use client';

/* The X-Ray tab inside /observability. OWNED BY THE X-RAY DEVELOPER (src/components/xray/).
   It receives what GET /api/observability/xray returned (src/lib/xray/tab-data.ts → loadXRayTabData()) and draws
   the same map as /dev/xray (XRayMap), embedded in the tab. Live site: the snapshot shipped with the release;
   a developer's computer: the evidence files themselves. Errors are shown in plain words, never swallowed.
   xray-link: for the owner (`onOpenTurn` given) each part also shows what the AD did there in the chosen range —
   GET /api/observability/run-map?days=&parts=1 (owner-only; the run map's own turns + levels). An X-Ray-only
   viewer never asks for it (it is users' data).
   xray-app-events: same for the app's own records — GET /api/observability/app-events?days= (owner-only). */

import { useEffect, useMemo, useState } from 'react';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import type { XRayTabData } from '@/lib/xray/tab-data';
import type { ADTurnCounts, PartUsage } from '@/lib/observability/run-map';
import type { AppUse } from '@/lib/observability/app-events-read';
import { AppNoPart, NO_APP_RECORDS } from './AppRecords';
import XRayMap, { type XRayADUsage, type XRayAppUsage } from './XRayMap';

/** One owner-only read. null = still loading; { error } = said on the page, never shown as 0. */
function useOwnerNumbers<T extends object>(withAD: boolean, url: string, what: string, ready: (b: Partial<T>) => boolean): T | { error: string } | null {
    const [got, setGot] = useState<{ url: string; value: T | { error: string } } | null>(null);
    useEffect(() => {
        if (!withAD) return;
        let live = true;
        (async () => {
            let value: T | { error: string };
            try {
                const res = await fetch(url, { headers: await getAuthHeaders(), cache: 'no-store' });
                const body = (await res.json().catch(() => null)) as ({ ok?: boolean; error?: string } & Partial<T>) | null;
                value = !res.ok || !body?.ok || !ready(body) ? { error: `${what} could not load: ${body?.error ?? `the server answered ${res.status}`}` } : (body as unknown as T);
            } catch (e) {
                value = { error: `${what} could not load: ${e instanceof Error ? e.message : String(e)}` };
            }
            if (live) setGot({ url, value });
        })();
        return () => { live = false; };
    }, [withAD, url, what, ready]);
    return got?.url === url ? got.value : null; // another range's numbers never show under this one
}
const hasParts = (b: { parts?: unknown; turns?: unknown }) => !!b.parts && !!b.turns;
const hasUse = (b: { use?: unknown }) => !!b.use;

const many = (n: number, one: string) => `${n.toLocaleString()} ${one}${n === 1 ? '' : 's'}`;
/** X-2: the top line counts what the numbers below are made from. Not read = said, never 0. */
export function rangeLine(days: 1 | 7 | 30, ad: ADTurnCounts | 'loading' | 'failed', app: Pick<AppUse, 'sessions' | 'events'> | 'loading' | 'failed'): string {
    const adWords = ad === 'loading' ? 'counting AD turns…' : ad === 'failed' ? 'the AD record could not be read' : `${many(ad.turns, 'AD turn')} in ${many(ad.sessions, 'AD session')}`;
    const appWords = app === 'loading' ? 'counting app records…' : app === 'failed' ? 'the app records could not be read' : `${many(app.events, 'app record')} in ${many(app.sessions, 'app session')}`;
    return `Last ${days === 1 ? '24 hours' : `${days} days`}: ${adWords} · ${appWords}`;
}

export function XRayTab({ days = 7, focus = null, onOpenTurn }: {
    days?: 1 | 7 | 30;
    /** open this part's panel (the Run map's "Ran in" link) */
    focus?: string | null;
    /** owner only: a failure reason → the Run map at that turn */
    onOpenTurn?: (sessionId: string, turn: number) => void;
}) {
    const [state, setState] = useState<{ s: 'loading' } | { s: 'error'; error: string } | { s: 'ok'; tab: XRayTabData }>({ s: 'loading' });
    const withAD = !!onOpenTurn;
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
    const parts = useOwnerNumbers<{ parts: PartUsage[]; turns: ADTurnCounts; note: string | null }>(withAD, `/api/observability/run-map?days=${days}&parts=1`, 'What the AD did in each part', hasParts);
    const appRead = useOwnerNumbers<{ use: AppUse }>(withAD, `/api/observability/app-events?days=${days}`, 'What people did in each part', hasUse);
    const ad: XRayADUsage | undefined = useMemo(
        () => (onOpenTurn && parts && 'parts' in parts ? { byPart: new Map(parts.parts.map((p) => [p.part, p])), turns: parts.turns, onOpenTurn } : undefined),
        [parts, onOpenTurn],
    );
    const use = appRead && 'use' in appRead ? appRead.use : undefined;
    const app: XRayAppUsage | undefined = useMemo(
        () => (use ? { byPart: new Map([...use.parts, ...(use.noPart ? [use.noPart] : [])].map((p) => [p.part, p])), events: use.events } : undefined),
        [use],
    );
    if (state.s === 'loading') return <p className="text-[13px] text-muted-foreground">Loading the X-Ray…</p>;
    if (state.s === 'error') return <p className="text-[13px] text-[#f3a3a3]">{state.error}</p>;
    if (!state.tab.ready) return <p className="text-[13px] text-muted-foreground">{state.tab.note}</p>;
    const { data, source } = state.tab;
    const when = data.generatedAt ? new Date(data.generatedAt).toLocaleString() : null;
    const unmapped = ad?.byPart.get('unknown');
    return (
        <>
            {withAD && parts === null && <p className="mb-2 text-[12px] text-muted-foreground">Loading what the AD did in each part…</p>}
            {parts && 'error' in parts && <p className="mb-2 text-[12px] text-[#f3a3a3]" data-testid="xray-ad-error">{parts.error}</p>}
            {parts && 'note' in parts && parts.note && <p className="mb-2 text-[12px] text-muted-foreground">{parts.note}</p>}
            {unmapped && <p className="mb-2 text-[12px] text-amber-400">{unmapped.used} AD step{unmapped.used === 1 ? '' : 's'} in this range used a tool no part is mapped to (a tool since removed).</p>}
            {withAD && appRead === null && <p className="mb-2 text-[12px] text-muted-foreground">Loading what people did in each part…</p>}
            {appRead && 'error' in appRead && <p className="mb-2 text-[12px] text-[#f3a3a3]" data-testid="xray-app-error">{appRead.error}</p>}
            {use?.notes.map((n) => <p key={n} className="mb-2 text-[12px] text-muted-foreground">{n}</p>)}
            {use && use.events === 0 && <p className="mb-2 text-[12px] text-muted-foreground" data-testid="xray-app-empty">{NO_APP_RECORDS}</p>}
            {use?.noPart && <AppNoPart u={use.noPart} onOpenTurn={onOpenTurn} />}
            <XRayMap
                data={data}
                embedded
                ad={ad}
                app={app}
                rangeNote={withAD ? rangeLine(days, parts === null ? 'loading' : 'error' in parts ? 'failed' : parts.turns, appRead === null ? 'loading' : use ?? 'failed') : undefined}
                focusId={focus}
                sourceNote={source === 'snapshot'
                    ? `Snapshot shipped with this release${when ? `, taken ${when}` : ''}. New recordings appear after the next release.`
                    : 'Live from this computer’s evidence files.'}
            />
        </>
    );
}

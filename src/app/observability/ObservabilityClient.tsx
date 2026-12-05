'use client';

/* ═══════════════════════════════════════════════════════════════
   ObservabilityClient — /observability's tabs + controls (AD-O1b).
   The app keeps its sign-in in the browser (Bearer token, no cookie), so
   the page's HTML is an empty shell: EVERY number comes from
   GET /api/observability/ad, and that route decides on the server, from
   the verified token, whether this is the owner. Its 404 → this page
   renders Next's own 404 (notFound()). Nothing shows before the server
   said yes, so there's nothing a non-owner can flip.
   ═══════════════════════════════════════════════════════════════ */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import type { ADReport, ReportRange } from '@/lib/observability/ad-report';
import { ADReportView } from './ADReportView';
import { ConversationsTab, RecordedJobsLinks } from './ConversationsTab';
import { ADStruggles } from './ADStruggles';
import { GuestsView } from './GuestsView';
import { ModelsView } from './ModelsView';
import { AuthorshipView } from './AuthorshipView';
import { RunMapView } from './RunMapView';
import { XRayTab } from '@/components/xray/XRayTab';
import { guestName, type GuestRow } from '@/lib/observability/guests-actions';
import './observability.css';
import { LoadingLine } from '@/components/ui/loading-line';

/** KEY-G2b · The tab order, fixed: AD · People · Guests · Models · Authorship · X-Ray (BRIDGE-S10; obs-authorship).
 *  X-Ray viewers who aren't admins (admin-accounts.ts) get ONLY the X-Ray tab. */
export const OBS_TABS: { id: string; label: string }[] = [
    { id: 'ad', label: 'AD' },
    { id: 'conversations', label: 'People' },
    { id: 'guests', label: 'Guests' },
    { id: 'models', label: 'Models' },
    { id: 'authorship', label: 'Authorship' },
    { id: 'runmap', label: 'Run map' },
    { id: 'xray', label: 'X-Ray' },
];

/** KEY-G2b · The page's own scroll box. globals.css locks html/body (overflow hidden, height 100%) app-wide,
 *  so without this everything below the fold is unreachable. Thin house scrollbar via `.obs-scroll`. */
export function ObsScroll({ children }: { children: ReactNode }) {
    return <div className="obs-scroll h-screen overflow-y-auto">{children}</div>;
}

/** KEY-G2b · Tabs that look like tabs: a full-width row with a 1px bottom line; the open tab wears the house
 *  selection look (`.obs-tab--on` → var(--st-sel)). Must sit inside the page's <Tabs>. */
export function ObsTabsList({ tab, only }: { tab: string; only?: string[] }) {
    return (
        <TabsList className="obs-tabs">
            {OBS_TABS.filter((t) => !only || only.includes(t.id)).map((t) => (
                <TabsTrigger key={t.id} value={t.id} className={tab === t.id ? 'obs-tab obs-tab--on' : 'obs-tab'}>
                    {t.label}
                </TabsTrigger>
            ))}
        </TabsList>
    );
}

const RANGES: { id: ReportRange; label: string }[] = [
    { id: '24h', label: '24 hours' },
    { id: '7d', label: '7 days' },
    { id: '30d', label: '30 days' },
];

type State =
    | { s: 'checking' }
    | { s: 'not-found' }
    | { s: 'xray-only' }
    | { s: 'error'; error: string }
    | { s: 'offline'; error: string }
    | { s: 'ready'; report: ADReport };

export default function ObservabilityClient() {
    const [range, setRange] = useState<ReportRange>('7d');
    const [page, setPage] = useState('all');
    const [state, setState] = useState<State>({ s: 'checking' });
    /** Set once the server answered as for the owner (anything but its 404). */
    const owner = useRef(false);
    const [loading, setLoading] = useState(false);
    // AD-O1c: the Conversations tab, and which recorded session is open in it.
    const [tab, setTab] = useState('ad');
    const [session, setSession] = useState<string | null>(null);
    // OBS-3: the exact turn to scroll to in that conversation (`turn-<seq>` / `call-<id>`; null = the top).
    const [anchor, setAnchor] = useState<string | null>(null);
    // obs-buttons: a moment from the AD tab can be anyone's — drop a Guests-tab person filter, or "←" names the wrong person.
    const openSession = (id: string | null, at: string | null = null) => { setPerson(null); setSession(id); setAnchor(at); setTab('conversations'); };
    // KEY-G2: a guest's name on the Guests tab → the Conversations tab, only that person (same pattern as openSession).
    const [person, setPerson] = useState<{ userId: string; label: string } | null>(null);
    const openGuest = (g: GuestRow) => { setPerson({ userId: g.userId, label: guestName(g) }); setSession(null); setTab('conversations'); };
    // xray-link: Run map "Ran in: <part>" → X-Ray focused on it; an X-Ray failure reason → Run map at that turn.
    const [xrayFocus, setXrayFocus] = useState<string | null>(null);
    const [runAt, setRunAt] = useState<{ sessionId: string; turn: number } | null>(null);
    const openPart = (id: string) => { setXrayFocus(id); setTab('xray'); };
    const openTurn = (sessionId: string, turn: number) => { setRunAt({ sessionId, turn }); setTab('runmap'); };

    // rec-never-silent: the server couldn't reach sign-in (503, said only to an admin's token) → "Try again" re-runs the load.
    const [tries, setTries] = useState(0);
    useEffect(() => {
        let live = true;
        setLoading(true);
        (async () => {
            try {
                const headers = await getAuthHeaders();
                const res = await fetch(`/api/observability/ad?range=${range}&page=${encodeURIComponent(page)}`, { headers, cache: 'no-store' });
                if (!live) return;
                if (res.status === 503) {
                    const b = (await res.json().catch(() => null)) as { error?: string } | null;
                    if (live) setState({ s: 'offline', error: b?.error ?? "StoryTown can't reach sign-in right now." });
                    return;
                }
                if (res.status === 404) {
                    // Not an admin: an X-Ray viewer still gets the X-Ray tab (its own server check), anyone else the 404.
                    const x = await fetch('/api/observability/xray', { headers, cache: 'no-store' }).catch(() => null);
                    if (!live) return;
                    // Owner choice A (2026-12-02): an X-Ray viewer whose check couldn't reach sign-in (503, said only to a
                    // viewer's token) or whose request never reached the server gets the plain "try again" line, never
                    // "page not found". Everyone else still gets the 404.
                    if (!x) { setState({ s: 'offline', error: "Couldn't reach StoryTown — check your connection, then try again." }); return; }
                    if (x.status === 503) {
                        const b = (await x.json().catch(() => null)) as { error?: string } | null;
                        if (live) setState({ s: 'offline', error: b?.error ?? "StoryTown can't reach sign-in right now." });
                        return;
                    }
                    setState(x.status !== 404 ? { s: 'xray-only' } : { s: 'not-found' });
                    return;
                }
                const body = (await res.json().catch(() => null)) as { ok?: boolean; report?: ADReport; error?: string } | null;
                if (!live) return;
                if (!res.ok || !body?.ok || !body.report) {
                    owner.current = true; // only the owner ever gets past the 404
                    setState({ s: 'error', error: body?.error ?? `The report could not load (the server answered ${res.status}).` });
                    return;
                }
                owner.current = true;
                setState({ s: 'ready', report: body.report });
            } catch (e) {
                // Before the server ever said "owner", a failed request shows the same 404 (nothing to give away).
                if (live) setState(owner.current ? { s: 'error', error: `The report could not load: ${e instanceof Error ? e.message : String(e)}` } : { s: 'not-found' });
            } finally {
                if (live) setLoading(false);
            }
        })();
        return () => { live = false; };
    }, [range, page, tries]);

    if (state.s === 'not-found') notFound();
    if (state.s === 'checking') return null;
    if (state.s === 'offline') {
        return (
            <p className="m-8 flex items-center gap-3 text-[13px] text-amber-400">
                {state.error}
                <button type="button" className="underline" onClick={() => { setState({ s: 'checking' }); setTries((n) => n + 1); }}>Try again</button>
            </p>
        );
    }

    if (state.s === 'xray-only') {
        return (
            <ObsScroll>
            <main className="w-full px-8 py-6 text-foreground">
                <h1 className="mb-3 text-[15px] font-semibold">Observability</h1>
                <Tabs value="xray">
                    <ObsTabsList tab="xray" only={['xray']} />
                    <TabsContent value="xray"><XRayTab /></TabsContent>
                </Tabs>
            </main>
            </ObsScroll>
        );
    }

    const pages = state.s === 'ready' ? state.report.pages : [];

    return (
        <ObsScroll>
        <main className="w-full px-8 py-6 text-foreground">
            <h1 className="mb-3 text-[15px] font-semibold">Observability</h1>
            <Tabs value={tab} onValueChange={setTab}>
                <ObsTabsList tab={tab} />
                <TabsContent value="ad">
                  <div className="obs-text-col">
                    <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px]">
                        <span className="flex items-center gap-3">
                            <span className="text-muted-foreground">Last</span>
                            {RANGES.map((r) => (
                                <button
                                    key={r.id}
                                    type="button"
                                    onClick={() => setRange(r.id)}
                                    aria-pressed={range === r.id}
                                    className={range === r.id ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'}
                                >
                                    {r.label}
                                </button>
                            ))}
                        </span>
                        <span className="flex items-center gap-2">
                            <span className="text-muted-foreground">Page</span>
                            <Select value={page} onValueChange={setPage}>
                                <SelectTrigger className="h-auto border-0 bg-transparent px-0 text-[13px] hover:text-foreground">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">All pages</SelectItem>
                                    {[...new Set([...pages, ...(page !== 'all' ? [page] : [])])].map((p) => (
                                        <SelectItem key={p} value={p}>{p}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </span>
                        {loading && <span className="text-muted-foreground"><LoadingLine /></span>}
                    </div>
                    {/* OBS-3: where the AD fails, at the TOP (its own request: shows even if the numbers below fail). */}
                    <ADStruggles range={range} onOpen={(id, at) => openSession(id, at)} />
                    {state.s === 'error' ? (
                        <p className="text-[13px] text-[#f3a3a3]">{state.error}</p>
                    ) : (
                        <>
                            <ADReportView report={state.report} />
                            <RecordedJobsLinks range={range} onOpen={openSession} />
                        </>
                    )}
                  </div>
                </TabsContent>
                <TabsContent value="conversations">
                  <div className="obs-text-col">
                    <div className="mb-4 flex items-center gap-3 text-[13px]">
                        <span className="text-muted-foreground">Last</span>
                        {RANGES.map((r) => (
                            <button
                                key={r.id}
                                type="button"
                                onClick={() => setRange(r.id)}
                                aria-pressed={range === r.id}
                                className={range === r.id ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'}
                            >
                                {r.label}
                            </button>
                        ))}
                    </div>
                    {tab === 'conversations' && (
                        <ConversationsTab
                            range={range}
                            sessionId={session}
                            onOpen={(id) => { setSession(id); setAnchor(null); }}
                            anchor={anchor}
                            userId={person?.userId ?? null}
                            personLabel={person?.label}
                            onClearPerson={() => setPerson(null)}
                        />
                    )}
                  </div>
                </TabsContent>
                <TabsContent value="guests">
                  <div className="obs-text-col">
                    {tab === 'guests' && <GuestsView onOpenGuest={openGuest} />}
                  </div>
                </TabsContent>
                <TabsContent value="models">
                    {tab === 'models' && <ModelsView />}
                </TabsContent>
                <TabsContent value="authorship">
                  <div className="obs-text-col">
                    {tab === 'authorship' && <AuthorshipView />}
                  </div>
                </TabsContent>
                <TabsContent value="runmap">
                    {/* run-map-2: edge to edge (map + timeline need the width); its range = the page's range. */}
                    <div className="mb-3 flex items-center gap-3 text-[13px]">
                        <span className="text-muted-foreground">Last</span>
                        {RANGES.map((r) => (
                            <button key={r.id} type="button" onClick={() => setRange(r.id)} aria-pressed={range === r.id}
                                className={range === r.id ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'}>
                                {r.label}
                            </button>
                        ))}
                    </div>
                    {tab === 'runmap' && <RunMapView days={range === '24h' ? 1 : range === '30d' ? 30 : 7} openAt={runAt} onOpenPart={openPart} />}
                </TabsContent>
                <TabsContent value="xray">
                    {/* xray-link: the same range buttons as the other tabs — the AD's numbers per part follow them. */}
                    <div className="mb-3 flex items-center gap-3 text-[13px]">
                        <span className="text-muted-foreground">Last</span>
                        {RANGES.map((r) => (
                            <button key={r.id} type="button" onClick={() => setRange(r.id)} aria-pressed={range === r.id}
                                className={range === r.id ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'}>
                                {r.label}
                            </button>
                        ))}
                    </div>
                    {tab === 'xray' && <XRayTab days={range === '24h' ? 1 : range === '30d' ? 30 : 7} focus={xrayFocus} onOpenTurn={openTurn} />}
                </TabsContent>
            </Tabs>
        </main>
        </ObsScroll>
    );
}

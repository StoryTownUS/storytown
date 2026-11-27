'use client';

/* ═══════════════════════════════════════════════════════════════
   ADStruggles (OBS-3) — "Where the AD struggles", the TOP of the AD tab.
   useStruggles(range)  fetches GET /api/observability/ad-struggles (owner
                        only, same range as the tab); a failed load says
                        why in red — never an empty list that reads as
                        "no problems".
   StrugglesView        renders it: totals per kind, the 5 tools that fail
                        most, then one plain line per moment, grouped by
                        kind, newest first. A line → onOpen(session, anchor)
                        = the People tab, that conversation, that turn.
   Owner's minimal rule (DaVinci): plain text + numbers, no boxes/badges.
   ═══════════════════════════════════════════════════════════════ */

import { useEffect, useState } from 'react';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import type { ReportRange } from '@/lib/observability/ad-report';
import {
    BUCKET_LABEL, CATEGORY_BUCKET, FAILURE_CATEGORIES, FAILURE_CATEGORY_LABEL, STRUGGLE_BUCKETS, STRUGGLE_KINDS, STRUGGLE_LABEL,
    type FailureCategory, type StruggleBucket, type StruggleKind, type StruggleLine, type StrugglesReport,
} from '@/lib/observability/ad-struggles-shape';
import { when } from './ConversationsView';
import { yourTimeZone } from './PeopleView';

export type StrugglesState = { loading: boolean; error: string | null; report: StrugglesReport | null; notes: string[] };

export function strugglesUrl(range: ReportRange): string {
    return `/api/observability/ad-struggles?range=${range}`;
}

export function useStruggles(range: ReportRange): StrugglesState {
    const [state, setState] = useState<StrugglesState>({ loading: true, error: null, report: null, notes: [] });
    useEffect(() => {
        let live = true;
        setState((s) => ({ ...s, loading: true }));
        (async () => {
            try {
                const res = await fetch(strugglesUrl(range), { headers: await getAuthHeaders(), cache: 'no-store' });
                const body = (await res.json().catch(() => null)) as (StrugglesReport & { ok?: boolean; error?: string; notes?: string[] }) | null;
                if (!live) return;
                if (!res.ok || !body?.ok || !Array.isArray(body.lines)) {
                    setState({ loading: false, error: body?.error ?? `Where the AD struggles could not load (the server answered ${res.status}).`, report: null, notes: [] });
                    return;
                }
                setState({ loading: false, error: null, report: { lines: body.lines, totals: body.totals, buckets: body.buckets ?? zeroBuckets(), topTools: body.topTools ?? [] }, notes: body.notes ?? [] });
            } catch (e) {
                if (live) setState({ loading: false, error: `Where the AD struggles could not load: ${e instanceof Error ? e.message : String(e)}`, report: null, notes: [] });
            }
        })();
        return () => { live = false; };
    }, [range]);
    return state;
}

const int = (n: number) => Math.round(n).toLocaleString('en-US');
/** Lines shown per kind before "Show all". */
export const LINES_PER_KIND = 15;
const HEAD = 'mb-2 text-[10px] font-medium uppercase tracking-[0.05em] text-muted-foreground';
const SUB = 'mt-4 mb-1 text-[11px] text-muted-foreground';

function zeroBuckets(): Record<StruggleBucket, number> {
    return Object.fromEntries(STRUGGLE_BUCKETS.map((b) => [b, 0])) as Record<StruggleBucket, number>;
}

function Line({ l, onOpen }: { l: StruggleLine; onOpen?: (sessionId: string, anchor: string | null) => void }) {
    const body = (
        <>
            <span className="tabular-nums text-muted-foreground">{when(l.at)}</span>
            <span className="text-muted-foreground"> · {l.person} · {l.project} · </span>
            <span>{l.text}</span>
        </>
    );
    return (
        <li data-testid="struggle-line" data-kind={l.kind} data-category={l.category ?? ''} className="py-0.5">
            {l.sessionId
                ? <button type="button" className="text-left hover:underline" onClick={() => onOpen?.(l.sessionId!, l.anchor)}>{body}</button>
                : body}
        </li>
    );
}

/** A plain list of lines under one heading, 15 then "Show all" — shared by kind groups and category groups. */
function LineList({ testId, heading, count, lines, onOpen }: { testId: string; heading: string; count: number; lines: StruggleLine[]; onOpen?: (sessionId: string, anchor: string | null) => void }) {
    const [all, setAll] = useState(false);
    const shown = all ? lines : lines.slice(0, LINES_PER_KIND);
    return (
        <div data-testid={testId}>
            <h3 className={SUB}>{heading} · {int(count)}</h3>
            <ul className="text-[13px]">{shown.map((l, i) => <Line key={`${l.at}-${i}`} l={l} onOpen={onOpen} />)}</ul>
            {lines.length > LINES_PER_KIND && (
                <button type="button" className="text-[12px] text-muted-foreground hover:text-foreground" onClick={() => setAll(!all)}>
                    {all ? 'Show fewer' : `Show all ${int(lines.length)}`}
                </button>
            )}
        </div>
    );
}

function KindGroup({ kind, lines, onOpen }: { kind: StruggleKind; lines: StruggleLine[]; onOpen?: (sessionId: string, anchor: string | null) => void }) {
    return (
        <div data-testid="struggle-group" data-kind={kind}>
            <LineList testId="struggle-kind-lines" heading={`${STRUGGLE_LABEL[kind]}${kind === 'cant' ? ' (looks like)' : ''}`} count={lines.length} lines={lines} onOpen={onOpen} />
        </div>
    );
}

/** OBS-4: the "Tool failed" group, split into its 6 reasons. Test-on-purpose stays out of the DOM
 *  unless the director picked the Tests bucket above — never a quiet "0" hiding real work. */
function ToolFailedGroup({ lines, focus, onOpen }: { lines: StruggleLine[]; focus: StruggleBucket | null; onOpen?: (sessionId: string, anchor: string | null) => void }) {
    return (
        <div data-testid="struggle-group" data-kind="tool-failed">
            <h3 className={SUB}>{STRUGGLE_LABEL['tool-failed']} · {int(lines.length)}</h3>
            {FAILURE_CATEGORIES.map((cat) => {
                const bucket = CATEGORY_BUCKET[cat];
                if (focus ? focus !== bucket : bucket === 'test') return null; // Tests: hidden by default.
                const catLines = lines.filter((l) => (l.category ?? 'app-crash') === cat);
                if (catLines.length === 0) return null;
                return (
                    <div key={cat} data-testid="struggle-category" data-category={cat}>
                        <LineList testId="struggle-category-lines" heading={FAILURE_CATEGORY_LABEL[cat]} count={catLines.length} lines={catLines} onOpen={onOpen} />
                    </div>
                );
            })}
        </div>
    );
}

export function StrugglesView({ state, onOpen }: { state: StrugglesState; onOpen?: (sessionId: string, anchor: string | null) => void }) {
    const r = state.report;
    const [focus, setFocus] = useState<StruggleBucket | null>(null);
    return (
        <section data-testid="ad-struggles" className="mb-8 text-[13px]">
            <h2 className={HEAD}>Where the AD struggles</h2>
            {state.error ? <p data-testid="struggles-error" className="text-[13px] text-[#f3a3a3]">{state.error}</p>
                : !r ? <p className="text-muted-foreground">Loading…</p>
                : (
                    <>
                        {state.notes.map((n) => <p key={n} className="mb-1 text-[12px] text-[#f3a3a3]">{n}</p>)}
                        <p data-testid="struggle-buckets" className="tabular-nums">
                            {STRUGGLE_BUCKETS.map((b, i) => (
                                <span key={b}>
                                    {i > 0 && <span className="text-muted-foreground"> · </span>}
                                    <button
                                        type="button"
                                        data-testid="struggle-bucket"
                                        data-bucket={b}
                                        data-on={focus === b ? 'yes' : 'no'}
                                        className={focus === b ? 'underline' : 'hover:underline'}
                                        onClick={() => setFocus((f) => (f === b ? null : b))}
                                    >
                                        <span className="text-muted-foreground">{BUCKET_LABEL[b]}</span> {int(r.buckets[b] ?? 0)}
                                    </button>
                                </span>
                            ))}
                        </p>
                        <p data-testid="struggle-totals" className="tabular-nums text-[12px] text-muted-foreground">
                            {STRUGGLE_KINDS.map((k, i) => (
                                <span key={k}>{i > 0 && <span> · </span>}{STRUGGLE_LABEL[k]} {int(r.totals[k] ?? 0)}</span>
                            ))}
                        </p>
                        <p className="mb-2 text-[12px] text-muted-foreground">
                            From the recorded conversations (yours, and people with research on). Times in your time zone ({yourTimeZone()}). Click a line to open that moment; click a number above to show just that.
                        </p>
                        {r.lines.length === 0 ? (
                            <p data-testid="struggles-none" className="text-muted-foreground">Nothing went wrong in the recorded conversations in this range.</p>
                        ) : (
                            <>
                                {r.topTools.length > 0 && (!focus || focus === 'real') && (
                                    <>
                                        <h3 className={SUB}>The tools that fail most</h3>
                                        <dl data-testid="struggle-top-tools" className="grid w-fit grid-cols-[auto_auto_auto] gap-x-8 gap-y-0.5">
                                            {r.topTools.map((t) => (
                                                <div key={t.tool} className="contents">
                                                    <dt>{t.label}</dt>
                                                    <dd className="text-right tabular-nums">{int(t.failures)}</dd>
                                                    <dd className="text-muted-foreground">{t.lastReason}</dd>
                                                </div>
                                            ))}
                                        </dl>
                                    </>
                                )}
                                {STRUGGLE_KINDS.map((k) => {
                                    const lines = r.lines.filter((l) => l.kind === k);
                                    if (lines.length === 0) return null;
                                    if (k === 'tool-failed') return <ToolFailedGroup key={k} lines={lines} focus={focus} onOpen={onOpen} />;
                                    // Every other kind is always a real problem (OBS-4): hidden when another bucket is focused.
                                    if (focus && focus !== 'real') return null;
                                    return <KindGroup key={k} kind={k} lines={lines} onOpen={onOpen} />;
                                })}
                            </>
                        )}
                    </>
                )}
        </section>
    );
}

/** The AD tab's section: fetch + render. */
export function ADStruggles({ range, onOpen }: { range: ReportRange; onOpen: (sessionId: string, anchor: string | null) => void }) {
    return <StrugglesView state={useStruggles(range)} onOpen={onOpen} />;
}

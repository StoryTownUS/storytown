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
   OBS-READ (2026-12-01): one quiet card; the counts are summary tiles (the
   Models tab's look; click a tile = show just that); a failure = one scannable
   row (time · who/project · WHAT, bold · dot) with its reason on a muted 2nd
   line, full text on "More"; rows grouped by day.
   ═══════════════════════════════════════════════════════════════ */

import { useEffect, useState } from 'react';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import type { ReportRange } from '@/lib/observability/ad-report';
import {
    ASKED_LABEL, BUCKET_LABEL, bucketOf, CATEGORY_BUCKET, FAILURE_CATEGORIES, FAILURE_CATEGORY_LABEL, STRUGGLE_BUCKETS, STRUGGLE_KINDS, STRUGGLE_LABEL,
    type FailureCategory, type StruggleBucket, type StruggleKind, type StruggleLine, type StrugglesReport,
} from '@/lib/observability/ad-struggles-shape';
import { yourTimeZone } from './PeopleView';
import { LoadingLine } from '@/components/ui/loading-line';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Bar } from './ADReportView';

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
                setState({ loading: false, error: null, report: { lines: body.lines, totals: body.totals, buckets: body.buckets ?? zeroBuckets(), topTools: body.topTools ?? [], asked: body.asked ?? 0 }, notes: body.notes ?? [] });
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

function zeroBuckets(): Record<StruggleBucket, number> {
    return Object.fromEntries(STRUGGLE_BUCKETS.map((b) => [b, 0])) as Record<StruggleBucket, number>;
}

type OnOpen = (sessionId: string, anchor: string | null) => void;

/** The status dot's colour by bucket: real problem = red, quality catch = amber, honest no / test = grey. */
const DOT: Record<StruggleBucket, string> = { real: 'obs-st--bad', quality: 'obs-st--nt', 'honest-no': 'obs-st--nc', test: 'obs-st--nc' };

/** "Make a tool card failed — needs a clip first." → what (bold) + why (2nd line). Look only: the text is unchanged. */
export function splitLine(text: string): { what: string; why: string } {
    const i = text.indexOf(' — ');
    return i < 0 ? { what: text, why: '' } : { what: text.slice(0, i), why: text.slice(i + 3) };
}
const dayOf = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }); };
const timeOf = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '—' : d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); };

function Line({ l, onOpen }: { l: StruggleLine; onOpen?: OnOpen }) {
    const [open, setOpen] = useState(false);
    // OBS-MORE: "More" shows the uncut line (the server sends `full` when the short one was cut).
    const { what, why } = splitLine(open && l.full ? l.full : l.text);
    const body = (
        <>
            <span className="obs-ev-time">{timeOf(l.at)}</span>
            <span className="obs-ev-who" title={`${l.person} · ${l.project}`}>{l.person} · {l.project}</span>
            <span className="obs-ev-what" title={l.text}>{what}</span>
            {why && <span className="obs-ev-why" title={why}>{why}</span>}
        </>
    );
    return (
        <li data-testid="struggle-line" data-kind={l.kind} data-category={l.category ?? ''} className={l.sessionId ? (open ? 'obs-ev--open' : undefined) : 'obs-ev--plain'}>
            <span className={`obs-st obs-ev-dot ${DOT[bucketOf(l)]}`} aria-hidden="true"><i className="mx-dot" /></span>
            {l.sessionId
                ? <button type="button" className="obs-ev-row" title="Open that moment in the conversation" onClick={() => onOpen?.(l.sessionId!, l.anchor)}>{body}</button>
                : <div className="obs-ev-row">{body}</div>}
            {(l.sessionId || l.full) && (
                <button type="button" className="obs-ev-more" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Less' : 'More'}</button>
            )}
        </li>
    );
}

/** A list of lines under one heading, grouped by day, 15 then "Show all" — shared by kind groups and category groups. */
function LineList({ testId, heading, count, lines, onOpen }: { testId: string; heading: string; count: number; lines: StruggleLine[]; onOpen?: OnOpen }) {
    const [all, setAll] = useState(false);
    const shown = all ? lines : lines.slice(0, LINES_PER_KIND);
    const days: { day: string; lines: StruggleLine[] }[] = [];
    for (const l of shown) {
        const day = dayOf(l.at);
        if (days.at(-1)?.day === day) days.at(-1)!.lines.push(l); else days.push({ day, lines: [l] });
    }
    return (
        <div data-testid={testId}>
            <h3 className="obs-h3">{heading}<span className="obs-n">{int(count)}</span></h3>
            {days.map((d, di) => (
                <div key={`${d.day}-${di}`}>
                    <p className="obs-day">{d.day}</p>
                    <ul className="obs-ev">{d.lines.map((l, i) => <Line key={`${l.at}-${i}`} l={l} onOpen={onOpen} />)}</ul>
                </div>
            ))}
            {lines.length > LINES_PER_KIND && (
                <button type="button" className="obs-showall" onClick={() => setAll(!all)}>
                    {all ? 'Show fewer' : `Show all ${int(lines.length)}`}
                </button>
            )}
        </div>
    );
}

function KindGroup({ kind, lines, onOpen }: { kind: StruggleKind; lines: StruggleLine[]; onOpen?: OnOpen }) {
    return (
        <div data-testid="struggle-group" data-kind={kind}>
            <LineList testId="struggle-kind-lines" heading={`${STRUGGLE_LABEL[kind]}${kind === 'cant' ? ' (looks like)' : ''}`} count={lines.length} lines={lines} onOpen={onOpen} />
        </div>
    );
}

/** OBS-4: the "Tool failed" group, split into its 6 reasons. Test-on-purpose stays out of the DOM
 *  unless the director picked the Tests bucket above — never a quiet "0" hiding real work. */
function ToolFailedGroup({ lines, focus, onOpen }: { lines: StruggleLine[]; focus: StruggleBucket | null; onOpen?: OnOpen }) {
    return (
        <div data-testid="struggle-group" data-kind="tool-failed">
            <h3 className="obs-h3" style={{ fontSize: 14 }}>{STRUGGLE_LABEL['tool-failed']}<span className="obs-n">{int(lines.length)}</span></h3>
            {FAILURE_CATEGORIES.map((cat) => {
                const bucket = CATEGORY_BUCKET[cat];
                if (focus ? focus !== bucket : bucket === 'test') return null; // Tests: hidden by default.
                const catLines = lines.filter((l) => (l.category ?? 'app-crash') === cat);
                if (catLines.length === 0) return null;
                return (
                    <div key={cat} data-testid="struggle-category" data-category={cat} className="pl-3">
                        <LineList testId="struggle-category-lines" heading={FAILURE_CATEGORY_LABEL[cat]} count={catLines.length} lines={catLines} onOpen={onOpen} />
                    </div>
                );
            })}
        </div>
    );
}

/** One reason cell: one line, the full text opens in place on click (and on hover, as a tooltip).
 *  obs-buttons: `full` = the uncut reason (the server cuts `text` at 120 chars), shown when open. */
function Reason({ text, full }: { text: string; full?: string }) {
    const [open, setOpen] = useState(false);
    const all = full || text;
    return <button type="button" className="obs-clip" title={all} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? all : text}</button>;
}

/** Tile colour: a problem count > 0 is red (real) / amber (heads-up); zero is quiet. */
const BUCKET_TONE: Record<StruggleBucket, string> = { real: 'obs-sum--bad', quality: 'obs-sum--nt', 'honest-no': '', test: '' };

export function StrugglesView({ state, onOpen }: { state: StrugglesState; onOpen?: OnOpen }) {
    const r = state.report;
    const [focus, setFocus] = useState<StruggleBucket | null>(null);
    // obs-buttons: the small per-kind tiles filter too ("click a number above to show just that"). One filter at a time.
    const [kindFocus, setKindFocus] = useState<StruggleKind | null>(null);
    const maxFail = r ? Math.max(0, ...r.topTools.map((t) => t.failures)) : 0;
    return (
        <section data-testid="ad-struggles" className="obs-card">
            <h2 className="obs-card-title">Where the AD struggles</h2>
            <p className="obs-card-sub">Every time the AD failed, said no, or was asked twice, from the recorded conversations (yours, and people with research on).</p>
            {state.error ? <p data-testid="struggles-error" className="text-[13px] text-[#f3a3a3]">{state.error}</p>
                : !r ? <p className="text-muted-foreground"><LoadingLine /></p>
                : (
                    <>
                        {state.notes.map((n) => <p key={n} className="mb-1 text-[12px] text-[#f3a3a3]">{n}</p>)}
                        <div data-testid="struggle-buckets" className="obs-sum">
                            {STRUGGLE_BUCKETS.map((b) => {
                                const n = r.buckets[b] ?? 0;
                                return (
                                    <div key={b} className={n > 0 ? BUCKET_TONE[b] : 'obs-sum--dim'}>
                                        <button
                                            type="button"
                                            data-testid="struggle-bucket"
                                            data-bucket={b}
                                            data-on={focus === b ? 'yes' : 'no'}
                                            aria-pressed={focus === b}
                                            title={focus === b ? 'Show everything again' : `Show just ${BUCKET_LABEL[b].toLowerCase()}`}
                                            onClick={() => { setKindFocus(null); setFocus((f) => (f === b ? null : b)); }}
                                        >
                                            <b>{int(n)}</b>{BUCKET_LABEL[b]}
                                        </button>
                                    </div>
                                );
                            })}
                            <div className="obs-sum--dim" data-testid="struggle-asked" title="The app asking your yes before a paid job or a change — a question, not a failure">
                                <b>{int(r.asked ?? 0)}</b>{ASKED_LABEL}
                            </div>
                        </div>
                        <div data-testid="struggle-totals" className="obs-sum obs-sum--sm">
                            {STRUGGLE_KINDS.map((k) => {
                                const n = r.totals[k] ?? 0;
                                return (
                                    <div key={k} className={n > 0 ? 'obs-sum--nt' : 'obs-sum--dim'}>
                                        <button
                                            type="button"
                                            data-testid="struggle-total"
                                            data-kind={k}
                                            data-on={kindFocus === k ? 'yes' : 'no'}
                                            aria-pressed={kindFocus === k}
                                            title={kindFocus === k ? 'Show everything again' : `Show just ${STRUGGLE_LABEL[k].toLowerCase()}`}
                                            onClick={() => { setFocus(null); setKindFocus((f) => (f === k ? null : k)); }}
                                        >
                                            <b>{int(n)}</b>{STRUGGLE_LABEL[k]}
                                        </button>
                                    </div>
                                );
                            })}
                        </div>
                        <p className="mb-2 text-[12px] obs-dim2">
                            Times in your time zone ({yourTimeZone()}). Click a line to open that moment; click a number above to show just that.
                        </p>
                        {r.lines.length === 0 ? (
                            <p data-testid="struggles-none" className="obs-quiet">Nothing went wrong in the recorded conversations in this range.</p>
                        ) : (
                            <>
                                {r.topTools.length > 0 && (!focus || focus === 'real') && (!kindFocus || kindFocus === 'tool-failed') && (
                                    <>
                                        <h3 className="obs-h3">The tools that fail most</h3>
                                        <Table data-testid="struggle-top-tools" className="obs-t">
                                            <TableHeader>
                                                <TableRow>
                                                    <TableHead>Tool</TableHead>
                                                    <TableHead className="obs-num">Failures</TableHead>
                                                    <TableHead>Last reason</TableHead>
                                                </TableRow>
                                            </TableHeader>
                                            <TableBody>
                                                {r.topTools.map((t, i) => (
                                                    <TableRow key={t.tool}>
                                                        <TableCell className="whitespace-nowrap font-medium">{t.label}</TableCell>
                                                        <TableCell className="obs-num">{int(t.failures)}<Bar of={maxFail > 0 ? t.failures / maxFail : 0} bad={i === 0} /></TableCell>
                                                        <TableCell className="w-full max-w-0"><Reason text={t.lastReason} full={t.lastFull} /></TableCell>
                                                    </TableRow>
                                                ))}
                                            </TableBody>
                                        </Table>
                                    </>
                                )}
                                {((kindFocus && (r.totals[kindFocus] ?? 0) === 0) || (focus && (r.buckets[focus] ?? 0) === 0)) && (
                                    <p data-testid="struggles-none-kind" className="obs-quiet">
                                        No {(kindFocus ? STRUGGLE_LABEL[kindFocus] : BUCKET_LABEL[focus!]).toLowerCase()} in this range. Click the number again to show everything.
                                    </p>
                                )}
                                {STRUGGLE_KINDS.map((k) => {
                                    if (kindFocus && kindFocus !== k) return null;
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

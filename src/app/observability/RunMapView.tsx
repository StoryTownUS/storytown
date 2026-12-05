'use client';

/* ═══════════════════════════════════════════════════════════════
   Run map tab (run-map-2, owner GO 2026-11-25) — one AD turn as a MAP (Langfuse's
   trace graph, copied: src/vendor/langfuse/trace-graph-view) over a TIMELINE
   (Langfuse's timeline layout(), copied: src/vendor/langfuse/timeline; the rows/bars
   after their TimelineDense). Ours = this glue + lib/observability/run-map-graph.ts.
   Data: GET /api/observability/run-map (owner-only, the plain 404 for anyone else —
   the page itself is already behind ObservabilityClient's owner check).
   run-map-4: dressed in X-Ray's look — its tokens + classes (components/xray/xray.module.css: tokens, stat, dot,
   laneTitle, panelTitle, statusLine/statusChip) and its STATUS_COLORS (xray-colors.ts); styles in observability.css.
   ═══════════════════════════════════════════════════════════════ */

import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import type { RunStep, RunTurn, RunTurnLine } from '@/lib/observability/run-map';
import {
    LEVEL, LEVEL_WORDS, OBSERVATION_TYPE, codeUrl, isProblemLevel, plainName, stepFacts, toAgentGraphData, toObservations, toTimelineRoots, type RunTimelineNode,
} from '@/lib/observability/run-map-graph';
import { TraceGraphView } from '@/vendor/langfuse/trace-graph-view/components/TraceGraphView';
import type { GraphViewMode } from '@/vendor/langfuse/trace-graph-view/types';
import { glowFor as boxGlow, type NodeFacts } from '@/vendor/langfuse/trace-graph-view/components/GraphNode';
import { layout, prepareTimeline, timeCompressionFor } from '@/vendor/langfuse/timeline/layout';
import { resolveDensity } from '@/vendor/langfuse/timeline/density';
import { createTextMeasurer } from '@/vendor/langfuse/timeline/textMeasurer';
import { Button } from '@/components/ui/button';
import xr from '@/components/xray/xray.module.css';
import { STATUS_COLORS } from '@/components/xray/xray-colors';
import { when } from './ConversationsView';
import { LoadingLine } from '@/components/ui/loading-line';
import { ASKED_LABEL } from '@/lib/observability/ad-struggles-shape';

/** obs-honest-counts: the app asking your yes (DEBUG) glows neutral gray — never the warning yellow. */
const glowFor = (id: string, type: string, level?: string) => (level === 'DEBUG' ? STATUS_COLORS.gray.color : boxGlow(id, type, level));

const POLL_MS = 2000;
/** "Live" = the newest turn has no reply yet, or ended < 2 min ago. */
const LIVE_AFTER_END_MS = 2 * 60_000;
/** ponytail: a turn with no reply after 30 min is treated as abandoned (no endless poll on a crashed session). */
const LIVE_MAX_MS = 30 * 60_000;

async function getJson<T>(url: string): Promise<T> {
    const res = await fetch(url, { headers: await getAuthHeaders(), cache: 'no-store' });
    const body = (await res.json().catch(() => null)) as ({ ok?: boolean; error?: string } & T) | null;
    if (res.status === 404 && !body?.error) throw new Error('Only the owner can open the run map.');
    if (!res.ok || !body?.ok) throw new Error(body?.error ?? `The server answered ${res.status}.`);
    return body;
}
const turnKey = (t: { sessionId: string; turn: number }) => `${t.sessionId}#${t.turn}`;
/** run-map-3: a brain call recorded before run-map-1 has no `ms` — its time was never recorded (not "0 ms"). */
export const NO_TIME = 'time not recorded';
export function brainTimeMissing(s: RunStep): boolean {
    const ms = (s.details as { ms?: unknown } | null)?.ms;
    return s.type === 'brain' && !(typeof ms === 'number' && ms > 0);
}
/** run-map-4: X-Ray's colours (ok green, sent back yellow) + the app's danger red for a failure. */
export const LEVEL_GLOW: Record<RunStep['level'], string> = { ok: STATUS_COLORS.green.color, question: STATUS_COLORS.gray.color, warning: STATUS_COLORS.yellow.color, error: 'var(--st-err)' };
const glow = (c: string) => ({ ['--glow' as string]: c, ['--c' as string]: c }) as CSSProperties;
const secs = (n: number | null) => (n == null ? null : `${n < 10 ? n.toFixed(1) : Math.round(n)} s`);
const usd = (n: number | null) => (n == null ? null : `$${n < 0.01 ? n.toFixed(4) : n.toFixed(2)}`);

/** run-map-4: a box's short title + its one quiet fact line — from the record only (stepFacts / the step's own words). */
export function boxFacts(s: RunStep): NodeFacts {
    const f = stepFacts(s);
    const name = plainName(s);
    const after = (head: string) => name.slice(head.length);
    switch (s.type) {
        case 'you': return { title: 'You', fact: after('You: ') };
        case 'reply': return { title: 'Reply', fact: s.message };
        case 'pages': return { title: 'Pages', fact: after('Pages: ') };
        case 'brain': return { fact: brainTimeMissing(s) ? NO_TIME : [secs(f.seconds), usd(f.cost)].filter(Boolean).join(' · ') || null };
        case 'check': {
            const at = name.indexOf(': ');
            return at < 0 ? { fact: s.message } : { title: name.slice(0, at), fact: name.slice(at + 2) };
        }
        default: return { fact: s.message ?? secs(f.seconds) };
    }
}

/** run-map-4: the header's X-Ray-style stat tiles — steps · time · cost · checks passed / caught. */
export function turnStats(steps: readonly RunStep[]) {
    const t = steps.flatMap((s) => [Date.parse(s.start), Date.parse(s.end)]).filter(Number.isFinite);
    const cost = steps.reduce((n, s) => n + (stepFacts(s).cost ?? 0), 0);
    const checks = steps.filter((s) => s.type === 'check');
    return {
        steps: steps.length,
        seconds: t.length ? (Math.max(...t) - Math.min(...t)) / 1000 : null,
        cost: steps.some((s) => stepFacts(s).cost != null) ? cost : null,
        passed: checks.filter((s) => s.level === 'ok').length,
        caught: checks.filter((s) => s.level !== 'ok').length,
        asked: steps.filter((s) => s.type === 'tool' && s.level === 'question').length,
    };
}

export function RunMapView({ days, openAt = null, onOpenPart }: {
    days: 1 | 7 | 30;
    /** xray-link: open this turn (an X-Ray failure reason was clicked) */
    openAt?: { sessionId: string; turn: number } | null;
    /** xray-link: "Ran in: <part>" → the X-Ray tab focused on that part */
    onOpenPart?: (partId: string) => void;
}) {
    const [list, setList] = useState<{ turns: RunTurnLine[]; note: string | null } | null>(null);
    const [listError, setListError] = useState<string | null>(null);
    const [failedOnly, setFailedOnly] = useState(false);
    const [picked, setPicked] = useState<string | null>(null);
    const [run, setRun] = useState<RunTurn | null>(null);
    const [runError, setRunError] = useState<string | null>(null);
    const [selected, setSelected] = useState<string | null>(null);
    const [mode, setMode] = useState<GraphViewMode>('expanded');
    const [visible, setVisible] = useState(() => typeof document === 'undefined' || document.visibilityState === 'visible');

    useEffect(() => {
        const on = () => setVisible(document.visibilityState === 'visible');
        document.addEventListener('visibilitychange', on);
        return () => document.removeEventListener('visibilitychange', on);
    }, []);

    const loadList = useRef<() => void>(() => {});
    useEffect(() => {
        let live = true;
        loadList.current = () => {
            getJson<{ turns: RunTurnLine[]; note: string | null }>(`/api/observability/run-map?days=${days}`)
                .then((b) => { if (live) { setList({ turns: b.turns, note: b.note }); setListError(null); } })
                .catch((e: Error) => { if (live) setListError(`The turns could not load: ${e.message}`); });
        };
        loadList.current();
        return () => { live = false; };
    }, [days]);

    const turns = list?.turns ?? [];
    // obs-buttons: with "Failed only" on and nothing picked, open the first turn IN that list (not a hidden ok one).
    const shown = failedOnly ? turns.filter((t) => isProblemLevel(t.level)) : turns;
    const askedTotal = turns.reduce((n, t) => n + (t.asked ?? 0), 0);
    const current = turns.find((t) => turnKey(t) === picked) ?? shown[0] ?? null;
    const newest = turns[0] ?? null;
    const ended = run ? run.steps.some((s) => s.type === 'reply' || (s.type === 'brain' && s.level === 'error')) : current?.ended ?? true;
    const age = current ? Date.now() - Date.parse(current.at) : Infinity;
    const isLive = !!current && current === newest && (ended ? age < LIVE_AFTER_END_MS : age < LIVE_MAX_MS);

    useEffect(() => {
        if (!current) return;
        let live = true;
        const load = () => getJson<RunTurn>(`/api/observability/run-map?session=${current.sessionId}&turn=${current.turn}`)
            .then((b) => { if (live) { setRun(b); setRunError(null); } })
            .catch((e: Error) => { if (live) setRunError(`This turn could not load: ${e.message}`); });
        void load();
        if (!isLive || !visible) return () => { live = false; };
        const timer = setInterval(() => { void load(); loadList.current(); }, POLL_MS);
        return () => { live = false; clearInterval(timer); };
    }, [current?.sessionId, current?.turn, isLive, visible]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => { setRun(null); setSelected(null); }, [picked]);
    useEffect(() => { if (openAt) { setFailedOnly(false); setPicked(turnKey(openAt)); } }, [openAt]);

    const obs = useMemo(() => toObservations(run?.steps ?? []), [run]);
    const graphData = useMemo(() => toAgentGraphData(obs), [obs]);
    const roots = useMemo(() => toTimelineRoots(obs), [obs]);
    const noTime = useMemo(() => new Set((run?.steps ?? []).filter(brainTimeMissing).map((s) => s.id)), [run]);
    const facts = useMemo(() => Object.fromEntries((run?.steps ?? []).map((s) => [s.id, boxFacts(s)])), [run]);
    const stats = useMemo(() => turnStats(run?.steps ?? []), [run]);
    const step = run?.steps.find((s) => s.id === selected) ?? null;
    const broke = turns.filter((t) => t.level === 'error').slice(0, 5);

    const line = (t: RunTurnLine) => (
        <button key={turnKey(t)} type="button" onClick={() => setPicked(turnKey(t))} data-testid="rm-turn"
            className={current && turnKey(current) === turnKey(t) ? 'rm-turn rm-turn--on' : 'rm-turn'}>
            <i className={xr.dot} style={glow(LEVEL_GLOW[t.level])} aria-label={LEVEL_WORDS[LEVEL[t.level]]} />
            <span className="min-w-0">
                <span className="block truncate">{t.words || '(no words)'}</span>
                <span className="rm-dim block text-[11px]">{when(t.at)}{t.ended ? '' : ' · no reply yet'}</span>
            </span>
        </button>
    );

    return (
        <div className={`obs-runmap ${xr.tokens}`} data-testid="run-map">
            <aside className="rm-col">
                <button type="button" className="rm-chip mb-2" aria-pressed={failedOnly} onClick={() => setFailedOnly((v) => !v)}>Failed only</button>
                {listError && <p className="rm-err">{listError}</p>}
                {list && openAt && picked === turnKey(openAt) && !turns.some((t) => turnKey(t) === picked) && (
                    <p className="rm-err" data-testid="rm-not-in-range">The turn you clicked is not in this range. Pick a longer range above. The turn shown here is another one.</p>
                )}
                {list?.note && <p className="rm-dim text-[12px]">{list.note}</p>}
                {!list && !listError && <p className="rm-dim"><LoadingLine text="Loading the turns…" /></p>}
                {list && turns.length === 0 && <p className="rm-dim">No AD turns recorded in this range.</p>}
                {list && turns.length > 0 && <p className="rm-dim text-[12px]" data-testid="rm-asked">{ASKED_LABEL}: {askedTotal} (questions, not failures)</p>}
                {list && turns.length > 0 && shown.length === 0 && <p className="rm-dim" data-testid="rm-none-failed">No failed turns in this range.</p>}
                <div className="rm-turns">
                    {broke.length > 0 && !failedOnly && (
                        <div className="rm-broke" data-testid="rm-broke">
                            <div className={`${xr.laneTitle} rm-head`}>Where it broke</div>
                            {broke.map(line)}
                        </div>
                    )}
                    {shown.map(line)}
                </div>
            </aside>

            <section className="rm-col">
                {runError && <p className="rm-err mb-2">{runError}</p>}
                {current && (
                    <div className="rm-top">
                        <div className="min-w-0">
                            <div className="rm-words truncate" title={current.words}>{current.words}</div>
                            <div className="rm-dim flex items-center gap-2 text-[11.5px]">
                                {when(current.at)}
                                {isLive && <span className="flex items-center gap-1" data-testid="rm-live"><i className={xr.dot} style={{ ...glow('var(--st-err)'), marginTop: 0 }} /> Live</span>}
                                {run?.code.note && <span>{run.code.note}</span>}
                            </div>
                        </div>
                        {run && run.steps.length > 0 && (
                            <div className={xr.stats} data-testid="rm-stats">
                                <div className={xr.stat}><strong>{stats.steps}</strong>steps</div>
                                <div className={xr.stat}><strong>{secs(stats.seconds) ?? '—'}</strong>time</div>
                                <div className={xr.stat}><strong>{usd(stats.cost) ?? '—'}</strong>cost</div>
                                <div className={xr.stat} style={glow(STATUS_COLORS.green.color)}><strong>{stats.passed}</strong>checks passed</div>
                                <div className={xr.stat} style={glow(stats.caught ? STATUS_COLORS.yellow.color : STATUS_COLORS.gray.color)}><strong>{stats.caught}</strong>caught</div>
                                <div className={xr.stat} style={glow(STATUS_COLORS.gray.color)} data-testid="rm-stat-asked"><strong>{stats.asked}</strong>asked you to approve</div>
                            </div>
                        )}
                    </div>
                )}
                {run && run.steps.length === 0 && <p className="rm-dim">This turn has no recorded steps yet.</p>}
                {run && run.steps.length > 0 && (
                    <>
                        <div className="rm-map">
                            <TraceGraphView agentGraphData={graphData} selectedObservationId={selected} defaultObservationId={null}
                                onSelectedObservationChange={setSelected} viewMode={mode} onViewModeChange={setMode} nodeFacts={facts} />
                        </div>
                        <RunTimeline roots={roots} selected={selected} onSelect={setSelected} noTime={noTime} />
                    </>
                )}
                {!run && !runError && current && <p className="rm-dim"><LoadingLine text="Loading this turn…" /></p>}
            </section>

            <aside className="rm-col rm-panel">
                {step && run ? <StepPanel step={step} run={run} onOpenPart={onOpenPart} /> : <p className="rm-dim">Click a box or a bar to see that step.</p>}
            </aside>
        </div>
    );
}

/** run-map-4: X-Ray's side panel — title, status chip, facts as label/value rows, Code link, Show details. */
function StepPanel({ step, run, onOpenPart }: { step: RunStep; run: RunTurn; onOpenPart?: (partId: string) => void }) {
    const [open, setOpen] = useState(false);
    useEffect(() => setOpen(false), [step.id]);
    const f = stepFacts(step);
    const level = LEVEL[step.level];
    const url = step.code ? codeUrl(run.code, step.code) : null;
    const rows: [string, ReactNode][] = [
        ['When', when(step.start)],
        ['Time', brainTimeMissing(step) ? NO_TIME : secs(f.seconds) ?? 'instant'],
        ...(f.cost != null ? [['Cost', usd(f.cost)] as [string, ReactNode]] : []),
        ...(f.tokens ? [['Tokens', f.tokens] as [string, ReactNode]] : []),
    ];
    return (
        <div data-testid="rm-panel" className="flex flex-col gap-3" style={glow(glowFor(step.id, OBSERVATION_TYPE[step.type], level))}>
            <h2 className={xr.panelTitle}>{plainName(step)}</h2>
            <div className={xr.statusLine} style={{ marginTop: 0 }}><span className={xr.statusChip}>{LEVEL_WORDS[level]}</span></div>
            {step.message && <div className={level === 'ERROR' ? 'rm-err' : ''}>{step.message}</div>}
            <dl className="rm-facts">
                {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
                {/* xray-link: the X-Ray part this tool ran in — its plain name, a click opens the X-Ray there. */}
                {step.part && (
                    <div>
                        <dt>Ran in</dt>
                        <dd>{onOpenPart
                            ? <button type="button" className="rm-link" data-testid="rm-ran-in" title="Open this part in the X-Ray" onClick={() => onOpenPart(step.part!.id)}>{step.part.name}</button>
                            : <span data-testid="rm-ran-in">{step.part.name}</span>}</dd>
                    </div>
                )}
                {step.code && (
                    <div>
                        <dt>Code</dt>
                        <dd>{url ? <a className="rm-link" href={url} target="_blank" rel="noreferrer" data-testid="rm-code">{step.code.file} · {step.code.symbol}</a>
                            : <>{step.code.file} · {step.code.symbol} <span className="rm-dim">(no GitHub link: the repo is not known here)</span></>}</dd>
                    </div>
                )}
            </dl>
            <div>
                <Button variant="secondary" size="sm" onClick={() => setOpen((o) => !o)}>{open ? 'Hide details' : 'Show details'}</Button>
            </div>
            {/* ponytail: Langfuse's PrettyJsonView/CodeJsonViewer need react18-json-view + their media/markdown stack;
                plain pretty JSON until a JSON viewer is a dependency here. */}
            {open && <pre data-testid="rm-details">{JSON.stringify(step.details, null, 2)}</pre>}
        </div>
    );
}

const GUTTER = 210;
const DENSITY = resolveDensity({ pointer: 'fine' });
/** run-map-4: thin rounded bars (X-Ray's evidence-bar weight); an instant step is a dot, never "0ms". */
const BAR_H = 8;

/** The timeline: Langfuse's layout() positions every bar, label, tick and squeezed idle gap; the JSX below is
 *  the row/bar part of their TimelineDense.tsx (name gutter + lane), without its zoom/pan/marquee. */
function RunTimeline({ roots, selected, onSelect, noTime }: { roots: RunTimelineNode[]; selected: string | null; onSelect: (id: string) => void; noTime: ReadonlySet<string> }) {
    const ref = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState(0);
    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        const o = new ResizeObserver(() => setWidth(el.clientWidth));
        o.observe(el);
        return () => o.disconnect();
    }, []);
    const measurer = useMemo(() => createTextMeasurer(`${DENSITY.labelFontPx}px 'DM Sans', ui-sans-serif`), []);
    const prepared = useMemo(() => prepareTimeline(roots), [roots]);
    const box = { width: Math.max(width - GUTTER - 8, 0), height: prepared.rows.length * DENSITY.rowHeight };
    const compression = useMemo(() => timeCompressionFor(prepared, box, true), [prepared, box.width]); // eslint-disable-line react-hooks/exhaustive-deps
    const result = layout({ roots, box, density: DENSITY, measurer, view: null, compress: true, prepared, compression });
    const rh = DENSITY.rowHeight;
    // run-map-4: a thin bar has no room for a label inside — it goes after the bar, else before it, else hidden.
    const labelAt = (n: (typeof result.nodes)[number]) => {
        const w = measurer.measure(n.label);
        if (n.x + n.width + 6 + w <= box.width) return n.x + n.width + 6;
        return n.x - 6 - w >= 0 ? n.x - 6 - w : null;
    };
    return (
        <div ref={ref} className="rm-tl" data-testid="rm-timeline">
            <div className="rm-tl-axis">
                <div className="absolute inset-y-0 overflow-hidden" style={{ left: GUTTER, width: box.width }}>
                    {result.ticks.map((t) => <div key={t.realMs} className="rm-tl-tick" style={{ left: t.x }}><span className="absolute left-1 whitespace-nowrap">{t.label}</span></div>)}
                </div>
            </div>
            <div className="relative" style={{ height: result.contentHeight }}>
                <div className="pointer-events-none absolute inset-y-0" style={{ left: GUTTER, width: box.width }}>
                    {result.ticks.map((t) => <div key={t.realMs} className="rm-tl-tick" style={{ left: t.x }} />)}
                    {result.gaps.map((g) => (
                        <div key={`${g.x}-${g.durationMs}`} className="rm-tl-gap" style={{ left: g.x, width: g.width }}>
                            {g.width >= 14 ? <span className="rotate-90 whitespace-nowrap">{g.label} idle</span> : null}
                        </div>
                    ))}
                </div>
                {result.nodes.map((n) => (
                    // obs-buttons: keyboard like the map's boxes (copied from vendor/langfuse GraphNode.tsx's handlers).
                    <div key={n.id} data-testid="rm-bar-row" onClick={() => onSelect(n.id)} role="button" tabIndex={0}
                        aria-label={n.name} aria-pressed={n.id === selected}
                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(n.id); } }}
                        className={n.id === selected ? 'rm-tl-row rm-tl-row--on' : 'rm-tl-row'} style={{ top: n.index * rh, height: rh }}>
                        <div className="absolute inset-y-0 flex items-center truncate pr-2 text-[12px]" style={{ left: 6 + n.depth * 12, width: GUTTER - 6 - n.depth * 12 }} title={n.name}>
                            <span className="truncate">{n.name}</span>
                        </div>
                        <div className="absolute inset-y-0 overflow-hidden" style={{ left: GUTTER, width: box.width }}>
                            {(() => {
                                const color = glowFor(n.id, n.node.type ?? '', n.node.level);
                                const instant = !!n.node.endTime && n.node.endTime.getTime() - n.node.startTime.getTime() <= 0;
                                if (instant) return <i className="rm-tl-dot" data-level={n.node.level} style={{ left: n.x - 4, top: (rh - 8) / 2, background: color }} title="instant" />;
                                const lx = labelAt(n);
                                return (
                                    <>
                                        <div className="rm-bar" data-level={n.node.level} style={{ left: n.x, width: Math.max(n.width, 3), top: (rh - BAR_H) / 2, height: BAR_H, background: color }} />
                                        {noTime.has(n.id) ? (
                                            <span className="rm-dim absolute whitespace-nowrap text-[11.5px] italic" style={{ left: n.x + n.width + 6, top: (rh - 16) / 2 }}>{NO_TIME}</span>
                                        ) : lx != null && n.labelPlacement !== 'hidden' && (
                                            <span className="rm-dim absolute whitespace-nowrap text-[11.5px]" style={{ left: lx, top: (rh - 16) / 2 }}>{n.label}</span>
                                        )}
                                    </>
                                );
                            })()}
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}

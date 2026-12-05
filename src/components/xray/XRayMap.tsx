'use client';

/* ═══════════════════════════════════════════════════════════════
   X-Ray — the map (job 6, restyled as "the lightbox").
   One Glow Card per system (xray/systems.json), coloured by evidence, wired by imports, laid out in the order a
   filmmaker's request travels. Point at a system: its connections light up and data flows along them. Click it (or
   Tab + Enter): the side panel opens. Search and the status buttons dim everything that doesn't match.
   Developer-only: rendered by src/app/dev/xray/page.tsx, which 404s outside development.
   ═══════════════════════════════════════════════════════════════ */

import { memo, useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
    ReactFlow, Background, BackgroundVariant, Controls, MiniMap, Handle, Position, BaseEdge, getBezierPath,
    type Node, type Edge, type NodeProps, type EdgeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import s from './xray.module.css';
import type { XRayData, XRaySystem, XRayStatus } from '@/lib/xray/xray-data';
import type { ADTurnCounts, PartUsage } from '@/lib/observability/run-map';
import type { AppPartUse } from '@/lib/observability/app-events-read';
import { AppLine, AppTrouble } from './AppRecords';

// The five X-Ray colours live in xray-colors.ts (shared with the Run map, run-map-4).
import { STATUS_COLORS } from './xray-colors';
export { STATUS_COLORS };
const STATUS_ORDER: XRayStatus[] = ['green', 'yellow', 'gray', 'blue', 'purple'];

// Lanes read left → right: how a request travels. Unknown ids go to an extra lane.
const LANES: { title: string; ids: string[] }[] = [
    { title: 'Front doors', ids: ['app-shell', 'public-site', 'academy', 'lab', 'dev-tools', 'owner-observability'] },
    { title: 'Making the film', ids: ['writing', 'story-bible', 'coverage', 'storyboard', 'muybridge', 'image-tools', 'editing-timeline'] },
    { title: 'Engines', ids: ['assistant-director', 'prompt-engine', 'ai-hub', 'decisions', 'authorship'] },
    { title: 'Keeping things', ids: ['projects', 'media-vault', 'accounts', 'legacy'] },
    { title: 'Outside StoryTown', ids: ['supabase', 'ai-providers', 'gpu-render'] },
];
const COL_W = 330, ROW_H = 142, TOP = 70, CARD_W = 250;

type Mark = 'normal' | 'dim';
/** xray-link: what the AD did in each part for the chosen range (owner only; undefined = not shown, e.g. /dev/xray). */
export type XRayADUsage = { byPart: ReadonlyMap<string, PartUsage>; turns: ADTurnCounts; onOpenTurn: (sessionId: string, turn: number) => void };
/** xray-app-events: the app's own records per part for the chosen range (owner only). */
export type XRayAppUsage = { byPart: ReadonlyMap<string | null, AppPartUse>; events: number };
/** The part every AD turn runs in (the AD loop itself): counted in turns, not in its own tools (X-1). */
const AD_PART = 'assistant-director';
type SystemNodeData = { system: XRaySystem; lit: boolean; picked: boolean; mark: Mark; onPick: (id: string) => void; ad?: PartUsage | null; turns?: ADTurnCounts; app?: AppPartUse | null; appEvents?: number };

/** xray-link: "AD used it N times · M failed · K asked you to approve" — failures in the page's red, approvals neutral. */
function ADLine({ u }: { u: PartUsage | null }) {
    if (!u) return <>Not used by the AD in this range</>;
    return (
        <>AD used it <b>{u.used}</b> time{u.used === 1 ? '' : 's'} · <b className={u.failed ? 'text-[#f3a3a3]' : undefined}>{u.failed}</b> failed · <b>{u.asked}</b> asked you to approve</>
    );
}
/** X-1: the AD part's line — the Run map's own turns. */
function TurnsLine({ t }: { t: ADTurnCounts }) {
    if (!t.turns) return <>Not used by the AD in this range</>;
    return (
        <>The AD ran <b>{t.turns}</b> turn{t.turns === 1 ? '' : 's'} · <b className={t.failed ? 'text-[#f3a3a3]' : undefined}>{t.failed}</b> failed · <b>{t.askedTurns}</b> asked you to approve</>
    );
}
type LaneNodeData = { title: string; height: number };
type FlowEdgeData = { from: string; to: string; imports: number; active: boolean; lit: boolean; dim: boolean };

const color = (st: XRayStatus) => (STATUS_COLORS[st] ?? STATUS_COLORS.yellow).color;

function evidenceSplit(sys: XRaySystem) {
    const total = sys.files.length || 1;
    const ran = sys.files.filter((f) => f.ran).length;
    const dead = sys.files.filter((f) => !f.ran && f.unreachable).length;
    return { ran, dead, wired: sys.files.length - ran - dead, total };
}

// ── A system card ──
const SystemNode = memo(function SystemNode({ data }: NodeProps<Node<SystemNodeData>>) {
    const sys = data.system;
    const ev = evidenceSplit(sys);
    const pct = (n: number) => `${(100 * n) / ev.total}%`;
    return (
        <div
            className={`${s.node} st-card-glow`}
            style={{ ['--glow' as string]: color(sys.status) } as CSSProperties}
            data-xray-system={sys.id}
            data-status={sys.status}
            data-lit={data.lit ? 'true' : 'false'}
            data-picked={data.picked ? 'true' : 'false'}
            data-dim={data.mark === 'dim' ? 'true' : 'false'}
            role="button"
            tabIndex={0}
            aria-label={`${sys.name}: ${STATUS_COLORS[sys.status]?.word}. Open details`}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); data.onPick(sys.id); } }}
        >
            <Handle type="target" position={Position.Left} className={s.handle} />
            <div className={s.nodeTop}>
                <i className={s.dot} />
                <div className={s.nodeName}>{sys.name}</div>
            </div>
            <div className={s.nodeWhat}>{sys.whatItDoes}</div>
            <div className={s.nodeFoot}>
                <div className={s.bar} title={`${ev.ran} ran · ${ev.wired} not seen yet · ${ev.dead} unreachable`}>
                    {sys.kind === 'external'
                        ? <i className={s.barExternal} style={{ width: '100%' }} />
                        : <><i className={s.barRan} style={{ width: pct(ev.ran) }} /><i className={s.barWired} style={{ width: pct(ev.wired) }} /><i className={s.barDead} style={{ width: pct(ev.dead) }} /></>}
                </div>
                <span className={s.nodeNums}><b>{sys.files.length}</b> files</span>
            </div>
            {data.ad !== undefined && <div className={s.nodeAD} data-xray-ad={sys.id}>{data.turns ? <TurnsLine t={data.turns} /> : <ADLine u={data.ad} />}</div>}
            {data.app !== undefined && <div className={`${s.nodeAD} ${s.nodeApp}`} data-xray-app={sys.id}><AppLine u={data.app} events={data.appEvents ?? 0} /></div>}
            <Handle type="source" position={Position.Right} className={s.handle} />
        </div>
    );
});

function LaneNode({ data }: NodeProps<Node<LaneNodeData>>) {
    return (
        <div>
            <div className={s.laneTitle} style={{ position: 'absolute', top: -34, left: 10 }}>{data.title}</div>
            <div className={s.lane} style={{ height: data.height }} />
        </div>
    );
}

// ── A connection: a beam from one system's colour to the other's; data flows along it while it's in focus ──
function FlowEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data }: EdgeProps<Edge<FlowEdgeData>>) {
    const d = data!;
    const [path, labelX, labelY] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition, curvature: 0.35 });
    const gid = `xg-${id.replace(/[^\w-]/g, '_')}`;
    const on = d.active || d.lit;
    const width = 0.8 + Math.min(3.2, Math.log2(1 + d.imports) * 0.6);
    return (
        <>
            <defs>
                <linearGradient id={gid} gradientUnits="userSpaceOnUse" x1={sourceX} y1={sourceY} x2={targetX} y2={targetY}>
                    <stop offset="0%" stopColor={d.from} />
                    <stop offset="100%" stopColor={d.to} />
                </linearGradient>
            </defs>
            <BaseEdge
                id={id}
                path={path}
                style={{ stroke: `url(#${gid})`, strokeWidth: on ? width + 0.8 : width, opacity: d.dim ? 0.05 : on ? 0.95 : 0.16, transition: 'opacity .2s ease' }}
                label={d.active ? String(d.imports) : undefined}
                labelX={labelX}
                labelY={labelY}
                labelBgPadding={[4, 2]}
                labelBgBorderRadius={3}
            />
            {on && <path d={path} fill="none" stroke="#fff6dc" strokeWidth={1.4} strokeLinecap="round" className={s.edgeFlow} style={{ opacity: 0.85, pointerEvents: 'none' }} />}
        </>
    );
}

const nodeTypes = { system: SystemNode, lane: LaneNode };
const edgeTypes = { flow: FlowEdge };

export default function XRayMap({ data, litIds = [], embedded = false, sourceNote, ad, app, rangeNote, focusId }: {
    data: XRayData;
    /** systems to light (job 7) */
    litIds?: string[];
    /** inside the /observability X-Ray tab: fits the tab, the details panel slides over the map */
    embedded?: boolean;
    /** where the evidence comes from (snapshot or live), shown under the search */
    sourceNote?: string;
    /** xray-link: the AD record's numbers per part (owner's /observability only) */
    ad?: XRayADUsage;
    /** xray-app-events: the app's own records per part (owner's /observability only) */
    app?: XRayAppUsage;
    /** xray-app-events (X-2): what the page's numbers are counted from, in the chosen range; replaces the recordings count */
    rangeNote?: string;
    /** xray-link: open this part's panel (the Run map's "Ran in" link) */
    focusId?: string | null;
}) {
    const [picked, setPicked] = useState<string | null>(focusId ?? null);
    useEffect(() => { if (focusId) setPicked(focusId); }, [focusId]);
    const [hovered, setHovered] = useState<string | null>(null);
    const [query, setQuery] = useState('');
    const [only, setOnly] = useState<XRayStatus | null>(null);
    const [allEdges, setAllEdges] = useState(false);
    const byId = useMemo(() => new Map(data.systems.map((x) => [x.id, x])), [data.systems]);
    const lit = useMemo(() => new Set(litIds), [litIds]);
    const pick = useCallback((id: string) => setPicked((cur) => (cur === id ? null : id)), []);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPicked(null); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    // Which systems match the search / status filter (null = no filter).
    const matches = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q && !only) return null;
        return new Set(data.systems.filter((x) =>
            (!only || x.status === only) &&
            (!q || x.name.toLowerCase().includes(q) || x.id.includes(q) || x.whatItDoes.toLowerCase().includes(q) || x.files.some((f) => f.path.toLowerCase().includes(q))),
        ).map((x) => x.id));
    }, [query, only, data.systems]);

    const focus = hovered ?? picked;

    const nodes: Node[] = useMemo(() => {
        const out: Node[] = [];
        const placed = new Set<string>();
        const rowH = app ? ROW_H + 40 : ROW_H; // room for the app line (two rows of text)
        const lanes = [...LANES];
        const extra = data.systems.filter((x) => !LANES.some((l) => l.ids.includes(x.id))).map((x) => x.id);
        if (extra.length) lanes.push({ title: 'Other', ids: extra });
        lanes.forEach((lane, ci) => {
            const ids = lane.ids.filter((id) => byId.has(id));
            out.push({
                id: `lane:${ci}`, type: 'lane', position: { x: ci * COL_W - 10, y: TOP - 12 }, selectable: false, draggable: false, focusable: false,
                initialWidth: 270, initialHeight: ids.length * rowH + 6,
                data: { title: lane.title, height: ids.length * rowH + 6 }, zIndex: -1,
            });
            ids.forEach((id, ri) => {
                placed.add(id);
                out.push({
                    id, type: 'system', position: { x: ci * COL_W, y: TOP + ri * rowH }, draggable: false, initialWidth: CARD_W, initialHeight: (ad ? 128 : 112) + (app ? 40 : 0),
                    data: { system: byId.get(id)!, lit: lit.has(id), picked: picked === id, mark: matches && !matches.has(id) ? 'dim' : 'normal', onPick: pick,
                        ad: ad ? ad.byPart.get(id) ?? null : undefined, turns: id === AD_PART ? ad?.turns : undefined,
                        app: app ? app.byPart.get(id) ?? null : undefined, appEvents: app?.events },
                });
            });
        });
        return out;
    }, [data.systems, byId, lit, picked, matches, pick, ad, app]);

    const edges: Edge<FlowEdgeData>[] = useMemo(() => {
        const shown = data.edges.filter((e) => allEdges || (e.imports >= 10 && e.from !== 'legacy') || (focus && (e.from === focus || e.to === focus)));
        return shown.map((e) => {
            const a = byId.get(e.from), b = byId.get(e.to);
            const active = !!focus && (e.from === focus || e.to === focus);
            const dim = (!!focus && !active) || (!!matches && !(matches.has(e.from) && matches.has(e.to)));
            return {
                id: `${e.from}>${e.to}`, source: e.from, target: e.to, type: 'flow', zIndex: 0,
                data: { from: a ? color(a.status) : '#888', to: b ? color(b.status) : '#888', imports: e.imports, active, lit: lit.has(e.from) && lit.has(e.to), dim },
            };
        });
    }, [data.edges, allEdges, focus, byId, matches, lit]);

    const counts = useMemo(() => {
        const c: Record<string, number> = {};
        for (const x of data.systems) c[x.status] = (c[x.status] ?? 0) + 1;
        return c;
    }, [data.systems]);
    const sel = picked ? byId.get(picked) : undefined;
    const filesMapped = data.systems.reduce((n, x) => n + x.files.length, 0);

    return (
        <div className={`${s.root} ${embedded ? s.embedded : ''}`} data-xray-embedded={embedded ? 'true' : undefined}>
            <header className={s.header}>
                <div className={s.brand}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/logo-dark.svg" alt="" />
                    <div className={s.title}>StoryTown <b>X-Ray</b></div>
                </div>
                <div className={s.question}>When I actually use StoryTown, what code wakes up, and where does the request go?</div>
                <div className={s.stats} role="group" aria-label="Show only systems with this status">
                    {STATUS_ORDER.map((st) => (
                        <button
                            key={st}
                            type="button"
                            className={s.stat}
                            style={{ ['--c' as string]: color(st) } as CSSProperties}
                            aria-pressed={only === st}
                            title={STATUS_COLORS[st].meaning}
                            onClick={() => setOnly((cur) => (cur === st ? null : st))}
                        >
                            <strong>{counts[st] ?? 0}</strong>
                            {STATUS_COLORS[st].word}
                        </button>
                    ))}
                </div>
            </header>
            <div className={s.toolbar}>
                <input
                    className={s.search}
                    type="search"
                    placeholder="Find a system or a file…"
                    aria-label="Find a system or a file"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                />
                <span className={s.evidenceNote}>
                    Mapped from <b>{filesMapped.toLocaleString()}</b> source files{rangeNote !== undefined ? <span data-xray-range>. {rangeNote}</span> : <>, <b>{data.coverageSessions.length}</b> recorded session{data.coverageSessions.length === 1 ? '' : 's'} and <b>{data.traces.length}</b> workflow trace{data.traces.length === 1 ? '' : 's'}</>}
                    {sourceNote && <span className={s.source}>{sourceNote}</span>}
                </span>
                <label className={s.toggle}>
                    <input type="checkbox" checked={allEdges} onChange={(e) => setAllEdges(e.target.checked)} />
                    Show every connection
                </label>
            </div>
            {data.problems.length > 0 && <div role="alert" className={s.problems}>{data.problems.join(' ')}</div>}
            <div className={s.body} style={{ position: 'relative' }}>
                <div className={s.stage}>
                    <div className={s.scan} aria-hidden />
                    <ReactFlow
                        nodes={nodes}
                        edges={edges}
                        nodeTypes={nodeTypes}
                        edgeTypes={edgeTypes}
                        onNodeClick={(_, n) => { if (n.type === 'system') pick(n.id); }}
                        onNodeMouseEnter={(_, n) => { if (n.type === 'system') setHovered(n.id); }}
                        onNodeMouseLeave={() => setHovered(null)}
                        onPaneClick={() => setPicked(null)}
                        fitView
                        fitViewOptions={{ padding: 0.06 }}
                        nodesDraggable={false}
                        nodesConnectable={false}
                        elementsSelectable={false}
                        proOptions={{ hideAttribution: true }}
                        minZoom={0.2}
                        colorMode="dark"
                    >
                        <Background variant={BackgroundVariant.Dots} gap={22} size={1} color="rgba(127,159,196,0.16)" />
                        <MiniMap
                            pannable
                            zoomable
                            nodeColor={(n) => (n.type === 'system' ? color((n.data as SystemNodeData).system.status) : 'transparent')}
                            nodeStrokeWidth={0}
                            maskColor="rgba(7,11,20,0.75)"
                            style={{ width: 170, height: 110 }}
                        />
                        <Controls showInteractive={false} />
                    </ReactFlow>
                </div>
                {sel && <SystemPanel key={sel.id} sys={sel} byId={byId} onPick={(id) => setPicked(id)} onClose={() => setPicked(null)} ad={ad} app={app} />}
            </div>
        </div>
    );
}

// ── The side panel ──
function SystemPanel({ sys, byId, onPick, onClose, ad, app }: { sys: XRaySystem; byId: Map<string, XRaySystem>; onPick: (id: string) => void; onClose: () => void; ad?: XRayADUsage; app?: XRayAppUsage }) {
    const [fileQ, setFileQ] = useState('');
    const ev = evidenceSplit(sys);
    const c = color(sys.status);
    const files = fileQ ? sys.files.filter((f) => f.path.toLowerCase().includes(fileQ.toLowerCase())) : sys.files;
    const latest = sys.lastEvents[0];
    const chip = (x: { id: string; imports: number }) => {
        const o = byId.get(x.id);
        return (
            <button key={x.id} type="button" className={s.chip} style={{ ['--c' as string]: o ? color(o.status) : '#888' } as CSSProperties} onClick={() => onPick(x.id)}>
                <i />{o?.name ?? x.id}<small>{x.imports}</small>
            </button>
        );
    };
    return (
        <aside className={s.panel} data-xray-panel={sys.id} style={{ ['--glow' as string]: c } as CSSProperties} aria-label={`${sys.name} details`}>
            <div className={s.panelHead}>
                <h2 className={s.panelTitle}>{sys.name}</h2>
                <button type="button" className={s.close} onClick={onClose} aria-label="Close details">×</button>
            </div>
            <div className={s.statusLine}>
                <span className={s.statusChip}>{STATUS_COLORS[sys.status].word}</span>
                <span>{sys.statusReason}</span>
            </div>
            <p className={s.lede}>{sys.whatItDoes}</p>

            {ad && (() => {
                const u = ad.byPart.get(sys.id) ?? null;
                return (
                    <section className={s.section} data-xray-ad-panel={sys.id}>
                        <h3 className={s.sectionHead}>What the AD did here</h3>
                        {sys.id === AD_PART ? (
                            <>
                                <div className={s.empty}><TurnsLine t={ad.turns} />{ad.turns.asked > 0 && ` (${ad.turns.asked} question${ad.turns.asked === 1 ? '' : 's'})`}</div>
                                {ad.turns.failedTurns.length > 0 && (
                                    <>
                                        <ul className={s.list}>
                                            {ad.turns.failedTurns.map((t) => (
                                                <li key={`${t.sessionId}#${t.turn}`}>
                                                    <button type="button" className={`${s.adReason} text-[#f3a3a3]`} title="Open this turn in the Run map" onClick={() => ad.onOpenTurn(t.sessionId, t.turn)}>
                                                        {t.words || '(no words)'}
                                                    </button>
                                                </li>
                                            ))}
                                        </ul>
                                        <div className={s.hint}>Newest failed turns. Click one to open it in the Run map.</div>
                                    </>
                                )}
                                {u && <div className={s.empty}>Its own tools: <ADLine u={u} /></div>}
                            </>
                        ) : <div className={s.empty}><ADLine u={u} /></div>}
                        {u && u.reasons.length > 0 && (
                            <ul className={s.list}>
                                {u.reasons.map((r) => (
                                    <li key={r.reason}>
                                        <button type="button" className={`${s.adReason} text-[#f3a3a3]`} title="Open this turn in the Run map"
                                            onClick={() => ad.onOpenTurn(r.sessionId, r.turn)}>
                                            {r.reason}{r.count > 1 ? ` (${r.count}×)` : ''}
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                        {u && u.failed > 0 && <div className={s.hint}>Top failure reasons. Click one to open that turn in the Run map.</div>}
                    </section>
                );
            })()}

            {app && (
                <section className={s.section} data-xray-app-panel={sys.id}>
                    <h3 className={s.sectionHead}>What people did here</h3>
                    <div className={s.empty}><AppLine u={app.byPart.get(sys.id) ?? null} events={app.events} /></div>
                    <AppTrouble u={app.byPart.get(sys.id) ?? null} onOpenTurn={ad?.onOpenTurn} />
                </section>
            )}

            {sys.kind !== 'external' && (
                <div className={s.gauges}>
                    <div className={s.gauge} style={{ ['--g' as string]: STATUS_COLORS.green.color } as CSSProperties}><strong>{ev.ran}</strong><span>files ran</span></div>
                    <div className={s.gauge} style={{ ['--g' as string]: STATUS_COLORS.yellow.color } as CSSProperties}><strong>{ev.wired}</strong><span>not seen yet</span></div>
                    <div className={s.gauge} style={{ ['--g' as string]: STATUS_COLORS.gray.color } as CSSProperties}><strong>{ev.dead}</strong><span>unreachable</span></div>
                </div>
            )}

            <section className={s.section}>
                <h3 className={s.sectionHead}>Where it lives <small>{sys.paths.length}</small></h3>
                <ul className={`${s.list} ${s.mono}`} data-xray-paths>{sys.paths.map((p) => <li key={p}>{p}</li>)}</ul>
            </section>

            <section className={s.section}>
                <h3 className={s.sectionHead}>Ways in <small>{sys.entryPoints.length}</small></h3>
                {sys.entryPoints.length
                    ? <ul className={`${s.list} ${s.mono}`}>{sys.entryPoints.map((e) => <li key={e.file}><span className={s.route}>{e.route}</span> {e.file}</li>)}</ul>
                    : <div className={s.empty}>No page or API route of its own. Other systems call into it.</div>}
            </section>

            <section className={s.section}>
                <h3 className={s.sectionHead}>Called by <small>{sys.callers.length}</small></h3>
                {sys.callers.length ? <div className={s.chips}>{sys.callers.map(chip)}</div> : <div className={s.empty}>Nothing imports it.</div>}
            </section>
            <section className={s.section}>
                <h3 className={s.sectionHead}>Calls <small>{sys.callees.length}</small></h3>
                {sys.callees.length ? <div className={s.chips}>{sys.callees.map(chip)}</div> : <div className={s.empty}>It imports no other system.</div>}
                <div className={s.hint}>Numbers count file-to-file imports in the code. Recorded traces show what actually happens at runtime.</div>
            </section>

            <section className={s.section}>
                <h3 className={s.sectionHead}>Last events <small>{sys.lastEvents.length}</small></h3>
                {sys.lastEvents.length ? (
                    <ul className={`${s.list} ${s.events}`}>
                        {sys.lastEvents.map((e) => (
                            <li key={`${e.trace}-${e.seq}`}>
                                <time>+{(e.t / 1000).toFixed(2)}s</time>
                                <span><b>{e.nodeName}</b> · {e.type.replace(':', ' ')} · {e.trace}{e.durationMs ? ` · ${e.durationMs} ms` : ''}</span>
                            </li>
                        ))}
                    </ul>
                ) : <div className={s.empty}>No traced events yet. They appear once the job 5 markers are in and a workflow is recorded.</div>}
            </section>

            {latest && (latest.input || latest.output) ? (
                <section className={s.section}>
                    <h3 className={s.sectionHead}>Latest input and output</h3>
                    <pre className={s.io}>{JSON.stringify({ input: latest.input, output: latest.output }, null, 1)}</pre>
                </section>
            ) : null}

            <section className={s.section}>
                <h3 className={s.sectionHead}>Unused-code suspects</h3>
                <div className={s.empty} style={{ color: 'var(--x-dim)' }}>
                    {sys.knip.unreachableFiles} unreachable file{sys.knip.unreachableFiles === 1 ? '' : 's'} ({sys.knip.unreachableLines.toLocaleString()} lines) and {sys.knip.unusedExports} unused exports. Suspects, not verdicts: nothing here is safe to delete on this alone.
                </div>
            </section>

            <section className={s.section}>
                <h3 className={s.sectionHead}>Files <small>{sys.files.length}</small></h3>
                {sys.files.length > 12 && (
                    <input className={`${s.search} ${s.fileFilter}`} type="search" placeholder="Filter files…" aria-label="Filter files" value={fileQ} onChange={(e) => setFileQ(e.target.value)} />
                )}
                <ul className={`${s.list} ${s.mono}`} data-xray-files>
                    {files.map((f) => (
                        <li key={f.path} className={`${s.file} ${f.unreachable && !f.ran ? s.fileDead : ''}`}>
                            <i style={{ background: f.ran ? STATUS_COLORS.green.color : f.unreachable ? STATUS_COLORS.gray.color : STATUS_COLORS.yellow.color }} title={f.ran ? 'ran in a recorded session' : f.unreachable ? 'unreachable (Knip)' : 'not seen running yet'} />
                            <span>{f.path.replace(/^src\//, '')}</span>
                            <em>{f.lines}{f.unusedExports ? ` · ${f.unusedExports} unused` : ''}</em>
                        </li>
                    ))}
                </ul>
            </section>
        </aside>
    );
}

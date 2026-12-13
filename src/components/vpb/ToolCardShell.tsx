'use client';

import React, { createContext, useCallback, useContext, useLayoutEffect, useRef, useState } from 'react';
import { Handle, Position, useConnection, useNodesData, useReactFlow, useStore } from '@xyflow/react';
import { useMediaUrl, useThumbUrl } from '@/hooks/use-media-url';
import { useCardActive, useBatchedNodeInternals } from './canvas-speed';
import { useInCardPanel } from './card/card-active';
import { useProjectStore } from '@/stores/project-store';
import { toolSourceName } from './tool-card-source-name';
import { observeSize, measureNextFrame } from './card/observe-size';
import { StCard, StCardHead } from './card/StCard';
import { CardMedia } from './card/CardMedia';
import { CARD_W, HEAD_H, dataStr, type LightBoxOf } from './card/light-box';
import { nodeKindFromType, resolveToolInputConnection, type ConnectNodeKind } from './muybridge-connect';

import { StSelect } from '@/components/ui/select';
import ToolExpandOverlay from './ToolExpandOverlay';
/* ═══════════════════════════════════════════════════════════════
   ToolCardShell — the ONE tool card look (TOOLS-B3, 2026-11-07).

   A straight copy of the owner's mockup
   (~/StoryTown/internal/design-refs/tools-nodes/template.html, `.card.tool`):
     head    NAME · TOOL · v2 ▾          (tracked caps, purple tag, dim version right)
     engine  Engine <maker · door ▾>     (optional; list comes from the caller = toolEngines)
     media   16:9 preview                (a vault MediaKey → useMediaUrl; never a blob as durable)
     set     .grp headings + .k/.v rows  (plain text + numbers, units dim — no boxes)
     foot    Properties ……… Make it      (dim left, purple-core go button right)
   Ports: every row that carries a `port` gets its OWN handle on the card's LEFT edge, its
   `top` MEASURED from that row (offsetTop chain up to the card + half its height) — never a
   % guess, so a growing card (error line, pending line) can't push a label over a setting.
   The output handle sits on the RIGHT edge level with the preview's centre.
   The shell owns NO run logic: callers pass values + callbacks.

   TOOLS-B6 — FOLDS (owner 2026-11-07): every group heading (INPUTS, COMPOSITE, SETTINGS — a
   group with no heading is called "Settings") is a LINK with a small arrow (▸ folded, ▾ open)
   and ALL sections start FOLDED, always — no auto-open/auto-fold logic — so every tool card has
   the SAME closed size. Folded = the link + its one-line summary; the rows stay in the DOM but
   `hidden` (values keep, settings survive a fold). Open sections are saved in the card's OWN
   data (`data.openSections`, a list of section keys) so they survive a reload.
   Folded INPUTS: its input handles sit level with the INPUTS link (spread a few px, still
   connectable); the B5 drop zones cover the WHOLE card while a wire is dragged.
   ═══════════════════════════════════════════════════════════════ */

export type ToolPortKind = 'clip' | 'matte';

export interface ToolCardRow {
    /** Stable id for the row (React key + test hook). */
    key: string;
    label: string;
    /** The value — plain text, or a tiny control (select/number) styled as plain text. */
    value: React.ReactNode;
    /** Dim unit after the value (`%`, `px`). */
    unit?: string;
    /** When set, this row is an INPUT: its handle sits on the left edge level with the row. */
    port?: { id: string; kind: ToolPortKind };
    /** Full-width row (e.g. a slider block) — `label`/`value` still render on the first line. */
    wide?: React.ReactNode;
}

export interface ToolCardGroup {
    /** Section link text. Omitted → "Settings". */
    heading?: string;
    rows: ToolCardRow[];
    /** One-line text shown beside the folded link (e.g. "Shot 1 · — · —"). Omitted → the rows'
     *  plain-text values joined with " · " (controls are skipped). */
    summary?: string;
}

/** The card-data field the open sections are saved in (by section key). */
export const TOOL_CARD_OPEN_FIELD = 'openSections';

/** A group's stable section key (saved in `data.openSections`). */
export function toolSectionKey(g: ToolCardGroup, index: number): string {
    const name = (g.heading ?? 'Settings').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');
    return name || `section-${index}`;
}

/** The one-line folded summary of a group. */
export function toolSectionSummary(g: ToolCardGroup): string {
    if (g.summary !== undefined) return g.summary;
    return g.rows
        .map(r => (typeof r.value === 'string' || typeof r.value === 'number') ? `${r.value}${r.unit && r.unit !== 'auto' ? r.unit : ''}` : null)
        .filter((v): v is string => !!v)
        .join(' · ');
}

/** Gap (px) between input handles stacked at a folded INPUTS link. */
export const FOLDED_PORT_SPREAD = 7;

export interface ToolCardEngineOption { id: string; label: string; disabled?: boolean; title?: string }

export interface ToolCardShellProps {
    /** React Flow node id — handles are re-measured into RF when their tops move. */
    nodeId: string;
    name: string;
    /** Extra class on the root (e.g. `merge-node`). */
    className?: string;
    /** Version badge text, e.g. `v2`. Omitted → no badge. */
    version?: { label: string; options?: Array<{ id: string; label: string }>; selectedId?: string; onPick?: (id: string) => void };
    /** Engine row (optional). Options come from the caller's `toolEngines` read. */
    engine?: { options: ToolCardEngineOption[]; selectedId: string; onPick: (id: string) => void; emptyText?: string };
    /** No engine pick (e.g. Merge = FFmpeg in this browser): the engine line's plain text. */
    engineNote?: string;
    /** TOOLS-B7: small plain lines under the engine line (tips / honest notes, e.g. Grade's
     *  "Best results: Decompression → Grade"). */
    engineSub?: string[];
    /** TOOLS-B7: an honest warning (not an error — the card still runs), above the error line. */
    warning?: string;
    /** Preview: a durable vault key (resolved here for display only). */
    preview?: { mediaKey?: string; kind?: 'video' | 'image'; emptyText?: string; busy?: boolean };
    groups: ToolCardGroup[];
    /** Optional standalone input (no INPUTS row, e.g. Alpha Gen's clip in) — sits level with the preview's upper part. */
    inPort?: { id: string; kind: ToolPortKind };
    outPort: { id: string; kind: ToolPortKind };
    footer: {
        left?: React.ReactNode;
        go: { label: string; onClick: () => void; disabled?: boolean; /** Why it's disabled (hover + aria). */ title?: string };
    };
    error?: string;
    pending?: string;
    /** The clip the card works on (durable vault key) — the ⤢ Expand window's "Before". Omitted = result only. */
    sourceKey?: string;
}

/** Layout-space (unscaled by RF zoom) top of `el` relative to `card`: walk the offsetParent chain. */
export function offsetTopWithin(el: HTMLElement, card: HTMLElement): number {
    let top = 0;
    let cur: HTMLElement | null = el;
    while (cur && cur !== card) {
        top += cur.offsetTop;
        const parent = cur.offsetParent as HTMLElement | null;
        if (!parent || !card.contains(parent)) break; // card.contains(card) === true
        cur = parent;
    }
    return top;
}

function portClass(kind: ToolPortKind): string {
    return `tool-card__port tool-card__port--${kind === 'matte' ? 'matte' : 'video'} seg-port seg-port--${kind}`;
}

/* ═══════════════════════════════════════════════════════════════
   TOOLS-B5 — DROP ZONES. While a wire is dragged and the pointer is over this card,
   the card shows each INPUT as a big labelled zone (the SAME list the ports come from:
   every INPUTS row with a `port`, plus a standalone `inPort` = "Clip in"). A zone that
   can't take this wire is greyed with the rule's own sentence. The DECISION is never
   made here: the greyed state asks `resolveToolInputConnection` (muybridge-connect.ts),
   and the drop itself is finished by the canvas (`toolDropAtPoint` below + the rule).
   ═══════════════════════════════════════════════════════════════ */

/** What the canvas tells the shell about the dragged wire's source (its card KIND —
 *  the canvas knows sound shots from picture shots; the type alone can't say). */
export interface ToolDropContextValue { kindOf: (nodeId: string) => ConnectNodeKind }
export const ToolDropContext = createContext<ToolDropContextValue | null>(null);

export interface ToolDropZone { id: string; label: string; kind: ToolPortKind }

/** The card's inputs, in the order the user reads them (rows top→bottom, then the standalone in). */
export function toolDropZones(groups: ToolCardGroup[], inPort?: { id: string; kind: ToolPortKind }): ToolDropZone[] {
    const zones: ToolDropZone[] = groups.flatMap(g => g.rows)
        .filter(r => r.port)
        .map(r => ({ id: r.port!.id, label: r.label, kind: r.port!.kind }));
    if (inPort) zones.push({ id: inPort.id, label: 'Clip in', kind: inPort.kind });
    return zones;
}

/** Where a released wire is, as far as tool cards go: the tool card under the pointer, the
 *  input zone (or the input DOT itself) under it, and the card's input names. `null` = not
 *  over a tool card. DOM read only — the canvas hands the result to `resolveToolDrop`. */
export function toolDropAtPoint(
    pt: { x: number; y: number },
    doc: Document = document,
): { nodeId: string; zoneHandle: string | null; inputLabels: string[] } | null {
    const el = typeof doc.elementFromPoint === 'function' ? doc.elementFromPoint(pt.x, pt.y) : null;
    const card = el?.closest<HTMLElement>('[data-tc-card]');
    if (!el || !card) return null;
    const nodeId = card.dataset.tcCard!;
    const zone = el.closest<HTMLElement>('[data-tc-zone]');
    const dot = el.closest<HTMLElement>('.react-flow__handle.target');
    const zoneHandle = zone?.dataset.tcZone ?? dot?.dataset.handleid ?? null;
    const inputLabels = (card.dataset.tcInputs ?? '').split('|').filter(Boolean);
    return { nodeId, zoneHandle, inputLabels };
}

/** Selector: the dragged wire's source as one stable string (no re-render per mouse move). */
function dragSourceOf(c: { inProgress: boolean; fromNode?: { id: string } | null; fromHandle?: { id?: string | null; type?: string } | null }): string | null {
    if (!c.inProgress || !c.fromNode || c.fromHandle?.type !== 'source') return null;
    return `${c.fromNode.id}\u0000${c.fromHandle.id ?? ''}`;
}

function DropZones({ nodeId, zones, source }: { nodeId: string; zones: ToolDropZone[]; source: string }) {
    const ctx = useContext(ToolDropContext);
    const { getNode } = useReactFlow();
    const [srcId, srcHandle] = source.split('\u0000');
    const sourceKind: ConnectNodeKind = ctx ? ctx.kindOf(srcId) : nodeKindFromType(getNode(srcId)?.type);
    return (
        <div className="tool-card__drop" data-tc-drop={nodeId}>
            {zones.map(z => {
                const res = resolveToolInputConnection({
                    sourceNodeId: srcId, targetNodeId: nodeId, sourceKind, sourceHandle: srcHandle, targetHandle: z.id,
                });
                return (
                    <div
                        key={z.id}
                        className={`tool-card__zone tool-card__zone--${z.kind}${res.ok ? '' : ' is-off'}`}
                        data-tc-zone={z.id}
                        data-off={res.ok ? undefined : ''}
                    >
                        <span className="tool-card__zone-label">{z.label}</span>
                        {!res.ok && <span className="tool-card__zone-why">{res.message}</span>}
                    </div>
                );
            })}
        </div>
    );
}

function Preview({ mediaKey, kind, emptyText, busy }: NonNullable<ToolCardShellProps['preview']>) {
    // Display only: the key is the durable thing (vault); the resolved URL is never stored.
    // Canvas SPEED (2026-11-13): a clip result mounts a <video> only on the hovered/selected card; else its still.
    const active = useCardActive();
    const live = kind === 'image' || active;
    const full = useMediaUrl(live ? mediaKey : null);
    const still = useThumbUrl(live ? null : mediaKey);
    // ONE CARD: the ONE frame (CardMedia) — the result's REAL shape remembered by its vault key (so the still and
    // the video agree); nothing made yet → 16:9 (a tool has no shape of its own to ask for).
    return (
        <CardMedia className={`tool-card__media ${busy ? 'is-busy' : ''}`} data-tc-preview=""
            kind={kind === 'image' ? 'image' : 'video'} src={live ? full : null} poster={live ? null : still}
            shapeKey={mediaKey} asked="16 / 9" live={live}
            empty={<span className="tool-card__media-empty">{mediaKey ? 'loading…' : (emptyText ?? 'nothing made yet')}</span>} />
    );
}

/** The tool card's FIXED rows (muybridge-nodes.css — light-size-lock pins each to the CSS): engine line, one small
 *  line under it, the folded sections strip, one pending / warning / error line, the foot. */
export const TOOL_ROW_H = { engine: 21, sub: 16, set: 78, line: 21, foot: 30 } as const;

/** LIGHT BOX of every ToolCardShell kind (light-size round 2): header + engine + its `subs` lines + the result frame
 *  (16:9 until made) + the folded sections + the data's pending / error line + the foot. An OPENED section isn't a
 *  fixed box (its rows differ per kind) → null = measured fallback. Lines the card derives at render (an engine that
 *  can't run, a stale input, Grade's big-move warning) aren't in data — not counted. */
export function toolCardLightBox({ subs = 0, pending = true }: { subs?: number; pending?: boolean } = {}): LightBoxOf {
    return ({ data }) => {
        const open = data[TOOL_CARD_OPEN_FIELD];
        if (Array.isArray(open) && open.length) return null;
        const lines = (pending && data.pending ? 1 : 0) + (data.error ? 1 : 0);
        return {
            w: CARD_W,
            rows: HEAD_H + TOOL_ROW_H.engine + subs * TOOL_ROW_H.sub + TOOL_ROW_H.set + lines * TOOL_ROW_H.line + TOOL_ROW_H.foot,
            frame: { key: dataStr(data.resultMediaKey), asked: '16 / 9' },
        };
    };
}

/** The ONE tool card: on the canvas the card; inside the Properties bar (CardPanel.tsx) its settings as panel rows. */
export function ToolCardShell(props: ToolCardShellProps) {
    return useInCardPanel() ? <ToolCardPanel {...props} /> : <ToolCardOnCanvas {...props} />;
}

/* ═══ PROPERTIES (owner GO 2026-11-14): the tool's REAL settings in the panel — the SAME row controls the card builds
   (one control, one data field — no copy): engine, version, the source it works on, the result's real W×H, then every
   section OPEN (no folds in the panel), and the pending / warning / error lines. Make it stays on the card. */
function PanelRow({ k, children }: { k: string; children: React.ReactNode }) {
    return <div className="dv-row"><span className="dv-row__k">{k}</span><span className="dv-row__v">{children}</span></div>;
}
function ToolCardPanel({ nodeId, version, engine, engineNote, engineSub, warning, preview, groups, inPort, error, pending }: ToolCardShellProps) {
    // What it works on: the cards wired into its standalone clip input (rows with their own port already name theirs).
    const source = useStore(s => {
        if (!inPort) return '';
        const ids = s.edges.filter(e => e.target === nodeId && e.targetHandle === inPort.id).map(e => e.source);
        return ids.map(id => toolSourceName(id, [...s.nodeLookup.values()])).join(', ');
    });
    const key = preview?.mediaKey;
    const px = useProjectStore(s => (key ? s.project?.mediaShapes?.[key] : undefined));
    const result = !key ? (preview?.emptyText ?? 'not made yet') : px ? `${px[0]} × ${px[1]}` : 'size not measured yet';
    return (
        <div className="tool-panel" data-tool-panel={nodeId}>
            <PanelRow k="Engine">
                {!engine ? <span>{engineNote ?? '—'}</span>
                    : engine.options.length === 0 ? <span>{engine.emptyText ?? 'no engine yet'}</span>
                    : <StSelect style={{ width: '100%' }} aria-label="Engine" value={engine.selectedId} onChange={e => engine.onPick(e.target.value)}>
                        {!engine.selectedId && <option value="">pick one</option>}
                        {engine.options.map(o => <option key={o.id} value={o.id} disabled={o.disabled} title={o.title}>{o.label}</option>)}
                    </StSelect>}
            </PanelRow>
            {engineSub?.map((line, i) => <div key={i} className="dv-note">{line}</div>)}
            {version && (
                <PanelRow k="Version">
                    {version.options && version.options.length > 1 && version.onPick
                        ? <StSelect style={{ width: '100%' }} aria-label="Version" value={version.selectedId ?? ''} onChange={e => version.onPick!(e.target.value)}>
                            {version.options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                        </StSelect>
                        : <span>{version.label}</span>}
                </PanelRow>
            )}
            {inPort && <PanelRow k="Source"><span data-tool-source="">{source || 'nothing wired in'}</span></PanelRow>}
            <PanelRow k="Result"><span data-tool-result="">{result}</span></PanelRow>
            {groups.map((g, gi) => (
                <div key={toolSectionKey(g, gi)} className="dv-sect" data-tc-section={toolSectionKey(g, gi)}>
                    <div className="dv-sect__head"><span>{g.heading ?? 'Settings'}</span></div>
                    {g.rows.map(r => (
                        <div key={r.key} className="tool-panel__row" data-tc-row={r.key}>
                            <PanelRow k={r.label}>{r.value}{r.unit && <u className="tool-panel__unit">{r.unit}</u>}</PanelRow>
                            {r.wide && <div className="tool-panel__wide">{r.wide}</div>}
                        </div>
                    ))}
                </div>
            ))}
            {pending && <div className="seg-notice" role="status">{pending}</div>}
            {warning && <div className="seg-notice is-warn" role="status">{warning}</div>}
            {error && <div className="seg-notice is-warn" role="alert">{error}</div>}
        </div>
    );
}

/* ⤢ EXPAND (owner GO 2026-12-09): the SAME card big — the Properties rows (ToolCardPanel: the SAME controls the card
   builds, one data field each → one state), a big monitor (its clip → Before, its result → After) and Make it. None of
   these engines takes guide frames, so no Guide Frames strip (grid `guideFramesOf` = 0 for every finishing engine). */
function ToolCardExpand(props: ToolCardShellProps & { onClose: () => void }) {
    const result = useMediaUrl(props.preview?.mediaKey ?? null);
    const source = useMediaUrl(props.sourceKey ?? null);
    const { footer } = props;
    return (
        <ToolExpandOverlay name={props.name} onClose={props.onClose} sourceUrl={source ?? undefined} resultUrl={result ?? undefined}
            resultKind={props.preview?.kind === 'image' ? 'image' : 'video'}
            foot={<>
                <span>{footer.left}</span>
                <button type="button" className="tool-card__go mb-tool-card__make-it nodrag" disabled={footer.go.disabled} title={footer.go.title} onClick={footer.go.onClick}>{footer.go.label}</button>
            </>}>
            <ToolCardPanel {...props} />
        </ToolExpandOverlay>
    );
}

function ToolCardOnCanvas(props: ToolCardShellProps) {
    const { nodeId, name, className, version, engine, engineNote, engineSub, warning, preview, groups, inPort, outPort, footer, error, pending } = props;
    const cardRef = useRef<HTMLDivElement>(null);
    // One re-read per frame for all cards (canvas-speed.tsx): a per-card call each mount = the depth crash.
    const updateNodeInternals = useBatchedNodeInternals();
    const [tops, setTops] = useState<Record<string, number>>({});

    const measure = useCallback(() => {
        const card = cardRef.current;
        if (!card) return;
        const next: Record<string, number> = {};
        // Folded section → its port rows are hidden: stack their handles at the section link.
        const folded = new Map<string, HTMLElement[]>();
        card.querySelectorAll<HTMLElement>('[data-tc-port-row]').forEach(row => {
            const id = row.dataset.tcPortRow!;
            const body = row.closest<HTMLElement>('[data-tc-fold-body]');
            if (body && body.hidden) {
                const key = body.dataset.tcFoldBody!;
                folded.set(key, [...(folded.get(key) ?? []), row]);
                return;
            }
            next[id] = offsetTopWithin(row, card) + row.offsetHeight / 2;
        });
        folded.forEach((rows, key) => {
            const link = card.querySelector<HTMLElement>(`[data-tc-fold="${key}"]`);
            if (!link) return;
            const mid = offsetTopWithin(link, card) + link.offsetHeight / 2;
            rows.forEach((row, i) => {
                next[row.dataset.tcPortRow!] = mid + (i - (rows.length - 1) / 2) * FOLDED_PORT_SPREAD;
            });
        });
        const media = card.querySelector<HTMLElement>('[data-tc-preview]');
        const anchor = media ?? card.querySelector<HTMLElement>('.tool-card__head');
        if (anchor) {
            const t = offsetTopWithin(anchor, card);
            next.__out = t + anchor.offsetHeight / 2;
            next.__in = t + anchor.offsetHeight / (media ? 4 : 2);
        }
        setTops(prev => {
            const same = Object.keys(next).length === Object.keys(prev).length
                && Object.keys(next).every(k => prev[k] === next[k]);
            return same ? prev : next;
        });
    }, []);

    // Tell React Flow the handles moved, so cables land on the dots.
    useLayoutEffect(() => { updateNodeInternals(nodeId); }, [tops, nodeId, updateNodeInternals]);

    // TOOLS-B6: which sections are open — saved in the card's own data (survives reload);
    // a local copy keeps the click working when the card isn't in a canvas store.
    const { updateNodeData } = useReactFlow();
    const nodeData = useNodesData(nodeId)?.data as Record<string, unknown> | undefined;
    const savedOpen = nodeData?.[TOOL_CARD_OPEN_FIELD];
    const [localOpen, setLocalOpen] = useState<string[]>([]);
    const open: string[] = Array.isArray(savedOpen) ? savedOpen as string[] : localOpen;
    // open-speed (2026-11-13): NO layout read while the card mounts or re-renders. A measure joins the ONE per-frame
    // batch (card/observe-size) on mount and whenever what moves the rows changes (`rowsSig`: rows, folds, error,
    // pending, preview, engine lines); the ONE shared ResizeObserver catches every other resize (preview loads, fonts).
    // The old measure-after-EVERY-render forced a layout per card per render (1.7–2.5 s opening a 1000-shot film).
    const rowsSig = [groups.map(g => `${g.heading ?? ''}:${g.rows.map(r => r.key + (r.port ? '*' : '') + (r.wide ? 'w' : '')).join(',')}`).join(';'),
        open.join(','), error ?? '', pending ?? '', warning ?? '',
        preview ? `${preview.kind ?? ''}:${preview.mediaKey ?? ''}:${preview.busy ? 1 : 0}` : '', engine ? 'e' : '', engineNote ?? '', engineSub?.join('|') ?? ''].join('#');
    useLayoutEffect(() => measureNextFrame(measure), [measure, rowsSig]);
    useLayoutEffect(() => {
        const card = cardRef.current;
        return card ? observeSize(card, measure) : undefined;
    }, [measure]);
    const toggle = useCallback((key: string) => {
        const next = open.includes(key) ? open.filter(k => k !== key) : [...open, key];
        setLocalOpen(next);
        updateNodeData(nodeId, { [TOOL_CARD_OPEN_FIELD]: next });
    }, [open, nodeId, updateNodeData]);

    const px = (k: string) => (tops[k] !== undefined ? `${tops[k]}px` : undefined);

    // TOOLS-B5: the drop zones — shown only while a wire from ANOTHER card is dragged over this one.
    const zones = toolDropZones(groups, inPort);
    const dragSource = useConnection(dragSourceOf);
    const [over, setOver] = useState(false);
    const showZones = !!dragSource && over && zones.length > 0 && dragSource.split('\u0000')[0] !== nodeId;
    // ONE CARD: the root is StCard, kind = this node's saved type (upscaleNode, mergeNode…).
    const nodeType = useStore(s => s.nodeLookup.get(nodeId)?.type) ?? 'tool';

    return (
        <StCard
            kind={nodeType}
            ref={cardRef}
            failed={!!error}
            busy={!!preview?.busy}
            className={`mb-tool-card tool-card ${className ?? ''}${showZones ? ' is-drop-target' : ''}`}
            data-testid="tool-card"
            data-tc-card={nodeId}
            data-tc-inputs={zones.map(z => z.label).join('|')}
            onMouseEnter={() => setOver(true)}
            onMouseLeave={() => setOver(false)}
        >
            <StCardHead className="tool-card__head" mark={<span className="tool-card__name">{name}</span>}>
                <span className="tool-card__kind">tool</span>
                {version && (
                    version.options && version.options.length > 1 && version.onPick ? (
                        <StSelect variant="text"
                            aria-label={`${name} version`}
                            value={version.selectedId ?? ''}
                            onChange={e => version.onPick!(e.target.value)}
                        >
                            {version.options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                        </StSelect>
                    ) : (
                        <span className="tool-card__ver">{version.label}</span>
                    )
                )}
                <button type="button" className="tool-card__expand nodrag" data-testid="tool-expand-btn" title="Open this card big (Esc closes)"
                    onClick={(e) => { e.stopPropagation(); updateNodeData(nodeId, { expanded: true }); }}>⤢ Expand</button>
            </StCardHead>

            {/* TOOLS-B6: the engine line is ALWAYS drawn (same closed size on every tool card);
                a card with no engine pick says what runs it in plain text (`engineNote`). */}
            {!engine && (
                <div className="tool-card__engine tool-card__engine--fixed">
                    Engine <span className="tool-card__engine-note">{engineNote ?? '—'}</span>
                </div>
            )}
            {engine && (
                <div className="tool-card__engine">
                    Engine{' '}
                    {engine.options.length === 0 ? (
                        <span className="tool-card__engine-empty">{engine.emptyText ?? 'no engine yet'}</span>
                    ) : (
                        <StSelect variant="text"
                            aria-label={`${name} engine`}
                            // Owner 2026-11-08: the first click on the engine must open it, never select/drag the
                            // card — StSelect keeps the press (stops pointer/mouse down) for every drop-down.
                            value={engine.selectedId}
                            onChange={e => engine.onPick(e.target.value)}
                        >
                            {!engine.selectedId && <option value="">pick one</option>}
                            {engine.options.map(o => (
                                <option key={o.id} value={o.id} disabled={o.disabled} title={o.title}>{o.label}</option>
                            ))}
                        </StSelect>
                    )}
                </div>
            )}
            {engineSub?.map((line, i) => (
                <div key={i} className="tool-card__engine-sub" data-tc-engine-sub={i} title={line}>{line}</div>
            ))}

            {preview && (
                <div className="tool-card__media-wrap">
                    <Preview {...preview} />
                </div>
            )}

            <div className="tool-card__set">
                {groups.map((g, gi) => {
                    const key = toolSectionKey(g, gi);
                    const isOpen = open.includes(key);
                    const heading = g.heading ?? 'Settings';
                    const summary = toolSectionSummary(g);
                    return (
                        <div key={key} className={`tool-card__fold ${isOpen ? 'is-open' : 'is-folded'}`} data-tc-section={key}>
                            <div className="tool-card__fold-line">
                                <button
                                    type="button"
                                    className="tool-card__fold-link nodrag"
                                    data-tc-fold={key}
                                    aria-expanded={isOpen}
                                    title={summary ? `${heading} — ${summary}` : heading}
                                    onClick={() => toggle(key)}
                                    onKeyDown={e => {
                                        // Enter/Space toggle once (preventDefault stops the native button click too).
                                        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(key); }
                                    }}
                                >
                                    {heading}<span className="tool-card__fold-arrow" aria-hidden="true">{isOpen ? '▾' : '▸'}</span>
                                </button>
                                {!isOpen && summary && <span className="tool-card__fold-sum" data-tc-summary={key}>{summary}</span>}
                            </div>
                            <div className="tool-card__fold-body" data-tc-fold-body={key} hidden={!isOpen}>
                                {g.rows.map(r => (
                                    <div
                                        key={r.key}
                                        className={`tool-card__row ${r.wide ? 'tool-card__row--wide' : ''}`}
                                        data-tc-row={r.key}
                                        {...(r.port ? { 'data-tc-port-row': r.port.id } : {})}
                                    >
                                        <span className="tool-card__k">{r.label}</span>
                                        <span className="tool-card__v">
                                            {r.value}
                                            {r.unit && <u>{r.unit}</u>}
                                        </span>
                                        {r.wide}
                                    </div>
                                ))}
                            </div>
                        </div>
                    );
                })}
            </div>

            {pending && <div className="tool-card__pending" title={pending}>{pending}</div>}
            {warning && <div className="tool-card__warning" role="status" data-tc-warning="" title={warning}>{warning}</div>}
            {error && <div className="tool-card__error mb-tool-card__error" role="alert" title={error}>{error}</div>}

            <div className="tool-card__foot nodrag">
                <span className="tool-card__foot-left">{footer.left}</span>
                <button
                    type="button"
                    className="tool-card__go mb-tool-card__make-it nodrag"
                    disabled={footer.go.disabled}
                    title={footer.go.title}
                    data-reason={footer.go.title ? '' : undefined}
                    onClick={footer.go.onClick}
                >
                    {footer.go.label}
                </button>
            </div>

            {showZones && <DropZones nodeId={nodeId} zones={zones} source={dragSource!} />}
            {nodeData?.expanded === true && <ToolCardExpand {...props} onClose={() => updateNodeData(nodeId, { expanded: false })} />}

            {/* Handles: one per INPUT row (left, level with that row) + optional standalone in + the out. */}
            {groups.flatMap(g => g.rows).filter(r => r.port).map(r => (
                <Handle
                    key={r.port!.id}
                    type="target"
                    position={Position.Left}
                    id={r.port!.id}
                    data-tc-handle={r.port!.id}
                    style={{ top: px(r.port!.id) }}
                    className={portClass(r.port!.kind)}
                />
            ))}
            {inPort && (
                <Handle type="target" position={Position.Left} id={inPort.id} data-tc-handle={inPort.id}
                    style={{ top: px('__in') }} className={portClass(inPort.kind)} />
            )}
            <Handle type="source" position={Position.Right} id={outPort.id} data-tc-handle={outPort.id}
                style={{ top: px('__out') }} className={portClass(outPort.kind)} />
        </StCard>
    );
}

export default ToolCardShell;

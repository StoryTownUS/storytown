'use client';
/* ═══════════════════════════════════════════════════════════════
   Canvas SPEED (owner GO 2026-11-13, "Muybridge SPEED") — ONE shared layer every card type is
   wrapped in (`withCanvasSpeed`, applied to the whole nodeTypes map in MuybridgeNodeGraph).

   1. LIGHT CARDS WHEN ZOOMED OUT — below `LOD_ZOOM` a card renders as `LightCard`: poster still
      (never a <video>), its name/number, its kind colour and the handles its cables use (same
      ids, so every cable still draws and a drag from a port still connects). LIGHT CARD SIZE (owner 2026-11-13/14,
      "nothing jumps when zooming across the threshold"): EVERY kind declares ONE `lightBox` fn on its component
      (card/light-box.ts — fixed rows + the picture frame from its KNOWN shape, lib/media-shape) and the light card
      wears exactly that box, seen full or not; Arrange/Fit read the same fn (`knownShapedSize`). Only a kind with no
      declaration (or a state it says isn't fixed — an opened tool section) keeps its LAST FULL SIZE (`lastFullSize`,
      by node id), else the kind's biggest, else the layout engine's card fallback — the DOM-measure fallback.
      The zoom is read with a selector that only flips when the threshold is crossed: no re-render
      per zoom tick.
   2. ONE VIDEO PLAYER AT A TIME — `useCardActive()` is true only for the hovered or selected card;
      card videos (SegmentCard `CardVideo`, ToolCardShell `Preview`) mount a <video> only then (or
      while playing), else a poster <img>. Outside the canvas the context defaults to `true`, so any
      other user of those components behaves as before.
   ═══════════════════════════════════════════════════════════════ */

import React, { createContext, memo, useCallback, useContext, useEffect, useRef, type ComponentType } from 'react';
import { create } from 'zustand';
import { Handle, Position, useStore, useStoreApi, useUpdateNodeInternals, type Edge, type NodeProps, type ReactFlowState } from '@xyflow/react';
import { useThumbUrl } from '@/hooks/use-media-url';
import { mediaRole } from '@/lib/bin-grouping';
import { useSegmentWired } from '@/stores/segment-wired-store';
import { useCanvasHidden } from './ltx/CanvasHost';
import { useSegments, segmentById } from '@/stores/segment-store';
import { isSoundJob } from '@/lib/segments';
import { shotJobLabel } from '@/lib/shot-video-plan';
import { Music } from 'lucide-react';
import { CARD_WIDTH, CARD_H_FALLBACK } from './muybridge-row-layout';
import { CardActiveContext, useCardActive } from './card/card-active';
import { StCard } from './card/StCard';
import { CardMedia } from './card/CardMedia';
import { aspectNumber, knownAspect, useMediaAspect } from './card-media-shape';
import { HEAD_H, FRAME_MAX_H, boxPx, lightBoxOf, type LightBoxDecl, type LightBoxIn, type LightBoxOf } from './card/light-box';
import { useOutputAspect } from '@/stores/output-aspect-store';
import './canvas-speed.css';

/** Below this zoom a card is a light box. 0.4 = a 480 px card is ~190 px on screen — its text is
 *  already unreadable, and every control is back the moment you zoom past it. */
export const LOD_ZOOM = 0.4;
const lightSel = (s: ReactFlowState) => s.transform[2] < LOD_ZOOM;

/** The hovered card (React Flow's onNodeMouseEnter/Leave write it). A store, not state in the
 *  graph: each card selects `id === hovered`, so a hover re-renders two cards, not the board. */
export const useCanvasHover = create<{ id: string | null }>(() => ({ id: null }));

/** Is THIS card the one that may mount a real <video>? (hovered or selected) — card/card-active.ts. */
export { useCardActive };

/** Handle ids each node's cables use, so a light card mounts exactly those (by node id). */
export type HandleIds = { source: string[]; target: string[] };
export const CanvasHandlesContext = createContext<Map<string, HandleIds>>(new Map());
export function handlesByNode(edges: ReadonlyArray<Pick<Edge, 'source' | 'target' | 'sourceHandle' | 'targetHandle'>>): Map<string, HandleIds> {
    const m = new Map<string, { source: Set<string>; target: Set<string> }>();
    const at = (id: string) => { let v = m.get(id); if (!v) m.set(id, v = { source: new Set(), target: new Set() }); return v; };
    for (const e of edges) {
        if (e.sourceHandle) at(e.source).source.add(e.sourceHandle);
        if (e.targetHandle) at(e.target).target.add(e.targetHandle);
    }
    return new Map([...m].map(([id, v]) => [id, { source: [...v.source], target: [...v.target] }]));
}

/** ONE handle re-read per frame for EVERY card that asks (crash fix 2026-11-13, "Maximum update depth exceeded").
 *  React Flow's `useUpdateNodeInternals` schedules one rAF + one store write PER CALL. 78–1350 cards flipping
 *  light↔full (or tool cards mounting) at once = that many rAF callbacks in one frame; each store write forces a
 *  sync commit while the canvas's own setNodes (their dimension changes) is still pending, and React counts every
 *  such commit as nested → past 50 it throws. Here every id asked for in the same frame goes out in ONE call. */
const internalsQueue = new Map<unknown, Set<string>>();   // keyed by the canvas's store getState (each card's hook fn AND useStoreApi wrapper are its own)
export function useBatchedNodeInternals(): (id: string) => void {
    const update = useUpdateNodeInternals();
    const canvas = useStoreApi().getState;
    return useCallback((id: string) => {
        let q = internalsQueue.get(canvas);
        if (!q) {
            internalsQueue.set(canvas, q = new Set());
            requestAnimationFrame(() => { const ids = [...(internalsQueue.get(canvas) ?? [])]; internalsQueue.delete(canvas); update(ids); });
        }
        q.add(id);
    }, [update, canvas]);
}

/** Last measured FULL size per node id (and the biggest per kind) — the light box wears it. */
export const lastFullSize = new Map<string, { w: number; h: number }>();
const kindSize = new Map<string, { w: number; h: number }>();
export function lightSizeOf(id: string, type: string | undefined): { w: number; h: number } {
    return lastFullSize.get(id) ?? kindSize.get(type ?? '') ?? { w: CARD_WIDTH, h: CARD_H_FALLBACK };
}
function rememberFullSize(id: string, type: string | undefined, w: number, h: number) {
    lastFullSize.set(id, { w, h });
    const k = kindSize.get(type ?? '');
    kindSize.set(type ?? '', { w: Math.max(k?.w ?? 0, w), h: Math.max(k?.h ?? 0, h) });
}

/** The ONE header line's height and the frame's cap — declared in card/light-box.ts (light-size-lock pins them to the CSS). */
export { HEAD_H, FRAME_MAX_H };

/** LIGHT BOX DECLARATIONS by node type — filled by `speedNodeTypes` from each kind's own `lightBox` (card/light-box.ts),
 *  so Arrange/Fit (`knownShapedSize`) read the SAME fn the light card does. */
const LIGHT_BOXES = new Map<string, LightBoxDecl>();

/** The non-hook input of a kind's light box (Arrange / Fit — outside React, zoomed out, hidden or off-screen). */
function lightBoxInput(type: string, data: Record<string, unknown>): LightBoxIn {
    const seg = type === 'segmentNode' && typeof data.segmentId === 'string' ? segmentById(useSegments.getState().segments, data.segmentId) : undefined;
    return { type, data, soundShot: !!seg && isSoundJob(seg.job), segAspect: seg?.aspect, filmAspect: useOutputAspect.getState().aspect };
}

/** A card's full box from DATA, outside React (Arrange / Fit — zoomed out, hidden or off-screen): its kind's declared
 *  light box (rows + frame from the KNOWN shape: record → measured → asked). null = no fixed box (undeclared kind, or a
 *  state the kind says isn't fixed — an opened section): the caller falls back to the measured size.
 *  `cardW` / `cardH` = the canvas's --card-w / --card-h. */
export function knownShapedSize(type: string | undefined, data: Record<string, unknown>, cardW: number = CARD_WIDTH, cardH: number = CARD_H_FALLBACK): { w: number; h: number } | null {
    const decl = LIGHT_BOXES.get(type ?? '');
    if (!decl || 'never' in decl) return null;
    const box = decl(lightBoxInput(type!, data));
    if (!box) return null;
    return boxPx(box, box.frame ? knownAspect(box.frame.url, box.frame.asked, box.frame.key) : undefined, cardW, cardH);
}

/** Handle side by the owner's rule (MAP "Handles"): story order on the sides, everything else top-in / bottom-out. */
function sideOf(id: string, type: 'source' | 'target'): Position {
    if (id === 'sequence-in' || id === 'audio-in') return Position.Left;
    if (id === 'sequence-out') return Position.Right;
    return type === 'target' ? Position.Top : Position.Bottom;
}

const KIND: Record<string, { name: string; colour: string }> = {
    segmentNode: { name: 'Shot', colour: '#d2a23c' },
    cardNode: { name: 'Shot', colour: '#d2a23c' }, shotCard: { name: 'Shot', colour: '#d2a23c' },
    output: { name: 'Shot', colour: '#d2a23c' },
    importNode: { name: 'Picture', colour: '#7f9fc4' },
    soundNode: { name: 'Sound', colour: '#64d082' }, sceneAudioNode: { name: 'Scene sound', colour: '#64d082' },
    promptNode: { name: 'Prompt', colour: '#b3793a' }, emotionNode: { name: 'Emotion', colour: '#b3793a' },
    fxNode: { name: 'FX', colour: '#b3793a' }, transitionNode: { name: 'Transition', colour: '#b3793a' },
    reframeNode: { name: 'Reframe', colour: '#b3793a' },
    refineNode: { name: 'Refine', colour: '#a06ad0' }, upscaleNode: { name: 'Upscale', colour: '#a06ad0' },
    decompressNode: { name: 'Fix compression', colour: '#a06ad0' }, gradeNode: { name: 'Grade', colour: '#a06ad0' },
    mergeNode: { name: 'Merge', colour: '#a06ad0' }, matteNode: { name: 'Matte', colour: '#a06ad0' },
    stickyNote: { name: 'Note', colour: '#e8d27a' },
    bibleNode: { name: 'Story Bible', colour: '#a3e635' },            // = --mb-bible (BibleCardNode)
    coverageNode: { name: 'Coverage & Blocking', colour: '#f472b6' }, // = --mb-coverage (CoverageCardNode)
    previsNode: { name: 'Previs', colour: '#f472b6' },               // = --mb-coverage (PrevisCardNode)
};

/** The light look follows the FULL card's kind, not just the node type (owner 2026-11-13, "you're calling the
 *  audios shots and they're golden"): a sound shot (its segment's job is a sound job — `isSoundJob`, the SAME rule
 *  SegmentCard / SegmentSettings / the canvas's nodeKindOf use) and an imported sound wear the SOUND look;
 *  an imported video is a Video. `sound` = no picture, a sound mark instead. */
export function liteKind(type: string | undefined, data: Record<string, unknown>, soundShot: boolean): { name: string; colour: string; sound?: boolean } {
    if ((type === 'segmentNode' && soundShot) || (type === 'importNode' && data.mediaType === 'audio')) return { ...KIND.soundNode, sound: true };
    if (type === 'importNode' && data.mediaType === 'video') return { ...KIND.importNode, name: 'Video' };
    return KIND[type ?? ''] ?? { name: 'Card', colour: '#9aa3ad' };
}

const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

/** The light card: poster still (a sound mark for sound), name/number, kind colour, the cable handles. Never a <video>. */
export const LightCard = memo(function LightCard({ id, type, data, still = true, lightBox }: { id: string; type?: string; data: Record<string, unknown>;
    /** The kind's declared light box (card/light-box.ts). */
    lightBox?: LightBoxOf;
    /** false = no picture at all (open-speed 2026-11-13: the canvas is hidden behind Preview — nobody sees it, so no
     *  image is loaded or decoded; name + kind colour + the cable handles stay). */
    still?: boolean }) {
    const handles = useContext(CanvasHandlesContext).get(id);
    const segId = type === 'segmentNode' && typeof data.segmentId === 'string' ? data.segmentId : null;
    const soundShot = useSegments(s => { const x = segmentById(s.segments, segId); return !!x && isSoundJob(x.job); });
    const segAspect = useSegments(s => segmentById(s.segments, segId)?.aspect);
    // GUARD Q2 (KC12-6, Klotho check 12: at fit view a card read only "1A Shot"): a shot's job word, in full, on its own
    // line — THE word (`shotJobLabel`) the full card's header says. Never a short form.
    const jobWord = useSegments(s => { const x = segmentById(s.segments, segId); return x && !isSoundJob(x.job) ? shotJobLabel(x) : undefined; });
    const filmAspect = useOutputAspect(s => s.aspect);
    const kind = liteKind(type, data, soundShot);
    // LIGHT CARD SIZE (round 2, 2026-11-14): EVERY kind's light box = its full box, from the ONE fn the kind declares
    // (card/light-box.ts): fixed rows + the frame from its KNOWN shape (record → measured → asked), in CSS from the same
    // width var as the full card. No declaration / a state that isn't fixed → the measured fallback below.
    const box = lightBox ? lightBox({ type: type ?? '', data, soundShot, segAspect, filmAspect }) : null;
    const known = useMediaAspect(box?.frame?.url, box?.frame?.asked ?? '16 / 9', box?.frame?.key);
    const size = lightSizeOf(id, type);
    // A ready display URL first (the canvas resolved it); else a thumb of the card's own media key.
    const url = str(data.posterUrl) || str(data.wiredStartUrl) || str(data.approvedImageUrl)
        || (data.mediaType === 'image' ? str(data.imageUrl) : undefined);
    const key = str(data.resultMediaKey) || str(data.mediaKey);
    const thumb = useThumbUrl(still && !kind.sound && !url && key && mediaRole(key) !== 'audio' ? key : null);
    const poster = kind.sound || !still ? undefined : url || thumb || undefined;   // sound has no picture
    // A shot's number/letter lives in the wired store (the same one the card + Properties + timeline read).
    const shot = useSegmentWired(s => (typeof data.segmentId === 'string' ? s.byId[data.segmentId] : undefined));
    const num = shot?.label ?? shot?.number ?? data.number;
    const name = str(data.label) || str(data.name) || str(data.title) || kind.name;
    return (
        // ONE CARD: the light look is StCard's light mode; the poster sits in the ONE frame (CardMedia).
        <StCard light kind={type ?? 'card'} className="canvas-lite" data-lite="" style={{ ...(box
                ? { '--lite-w': box.w.css, '--lite-rows': box.h ? box.h.css : `${box.rows}px`, '--lite-hw': box.frame && !box.h ? 1 / aspectNumber(known.aspect) : 0 }
                : { width: size.w, height: size.h }), '--lite-kind': kind.colour } as unknown as React.CSSProperties}
            data-lite-box={box ? '' : undefined} data-lite-shaped={box?.frame && !box.h ? known.aspect : undefined}
            media={poster ? <CardMedia bare kind="image" src={poster} live={false} mediaClassName="canvas-lite__poster" /> : undefined}>
            {kind.sound && <Music className="canvas-lite__sound" aria-hidden />}
            <span className="canvas-lite__name">{num != null && num !== '' ? <b>{String(num)}</b> : null}{name}
                {jobWord && <span className="canvas-lite__job" data-lite-job="">{jobWord}</span>}</span>
            {handles?.target.map(h => <Handle key={`t:${h}`} type="target" id={h} position={sideOf(h, 'target')} className="canvas-lite__port" />)}
            {handles?.source.map(h => <Handle key={`s:${h}`} type="source" id={h} position={sideOf(h, 'source')} className="canvas-lite__port" />)}
        </StCard>
    );
});

/** Wrap a node component: light below LOD_ZOOM, full above; `useCardActive` for its videos. */
export function withCanvasSpeed<P extends NodeProps>(Full: ComponentType<P>): ComponentType<P> {
    const decl = lightBoxOf(Full);
    const lightBox = decl && !('never' in decl) ? decl : undefined;
    const Wrapped = (props: P) => {
        const { id, type, selected } = props;
        // open-speed (2026-11-13): hidden behind Preview (how a film OPENS) every card is the light shell without a
        // picture — a 1000-shot film rendered 1350 FULL cards (164 k layout objects) nobody could see.
        const hidden = useCanvasHidden();
        const light = useStore(lightSel) || hidden;
        const hovered = useCanvasHover(s => s.id === id);
        const api = useStoreApi();
        const wasFull = useRef(false);
        // Leaving full → remember its real size BEFORE the light box is measured (identity by node id).
        if (light && wasFull.current) {
            const m = api.getState().nodeLookup.get(id)?.measured;
            if (m?.width && m.height) rememberFullSize(id, type, m.width, m.height);
        }
        wasFull.current = !light;
        // The handles moved (different shell) → React Flow must re-read them, or cables land on old spots.
        const updateInternals = useBatchedNodeInternals();
        const first = useRef(true);
        useEffect(() => { if (first.current) { first.current = false; return; } updateInternals(id); }, [light, id, updateInternals]);
        if (light) return <LightCard id={id} type={type} data={props.data as Record<string, unknown>} still={!hidden} lightBox={lightBox} />;
        return (
            <CardActiveContext.Provider value={!!selected || hovered}>
                <Full {...props} />
            </CardActiveContext.Provider>
        );
    };
    Wrapped.displayName = `Speed(${Full.displayName || Full.name || 'Node'})`;
    return memo(Wrapped) as unknown as ComponentType<P>;
}

/** Apply `withCanvasSpeed` to a whole nodeTypes map, leaving the listed types (frames) untouched. */
export function speedNodeTypes<T extends Record<string, ComponentType<NodeProps>>>(types: T, keepFull: string[] = []): T {
    const cache = new Map<ComponentType<NodeProps>, ComponentType<NodeProps>>();
    return Object.fromEntries(Object.entries(types).map(([k, C]) => {
        const decl = lightBoxOf(C);
        if (decl) LIGHT_BOXES.set(k, decl);
        if (keepFull.includes(k)) return [k, C];
        if (!cache.has(C)) cache.set(C, withCanvasSpeed(C));
        return [k, cache.get(C)!];
    })) as T;
}

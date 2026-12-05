'use client';
/* ═══════════════════════════════════════════════════════════════
   PROPERTIES — one place, one way, for EVERY card (owner GO 2026-11-14).

   - `panelFollow(nodes, open)`: the canvas's selection → which card Properties shows (card-panel-store). ONE card
     selected → the panel follows it; double-click (`open`) also opens the bar. A shot / sound (segmentNode) keeps
     `useSegments.openId` (SegmentSettings, the AD's "open shot"); any other kind clears it.
   - `CardPanelHost` (mounted INSIDE the canvas's ReactFlowProvider) draws the selected card's panel into the
     Properties bar's slot (VideoEditor) through a portal — so the panel never depends on the card being drawn
     (zoomed-out light cards, off-screen cards still have their panel).
   - The panel body is the kind's OWN component (one control, one store field — never a copy) under
     `InCardPanelContext`: ToolCardShell kinds draw their settings as panel rows (+ the source they work on and the
     result's real W×H); every other kind draws its own controls; its cable dots are hidden in the bar.
   - EVERY registered kind (canvas-node-types.ts) needs a word in `PANEL_KIND_WORD` — tsc + properties-panel-lock fail
     a new kind without a panel.
   ═══════════════════════════════════════════════════════════════ */
import React, { type ComponentType } from 'react';
import { createPortal } from 'react-dom';
import { useNodesData, useStore, type NodeProps } from '@xyflow/react';
import { useCardPanel } from '@/stores/card-panel-store';
import { useSegments } from '@/stores/segment-store';
import { useProjectStore } from '@/stores/project-store';
import { nodeTypes } from './canvas-node-types';
import { InCardPanelContext } from './card/card-active';
import { toolSourceName } from './tool-card-source-name';
import './card-panel.css';

/** The kind's plain name in the panel header — one per registered card type (keys are saved node types). */
export const PANEL_KIND_WORD: Record<keyof typeof nodeTypes, string> = {
    cardNode: 'Picture', shotCard: 'Picture', importNode: 'Picture', output: 'Output',
    promptNode: 'Prompt', emotionNode: 'Emotion', fxNode: 'FX', transitionNode: 'Transition', reframeNode: 'Reframe',
    stickyNote: 'Sticky note', groupNode: 'Group', sceneAudioNode: 'Scene sound', soundNode: 'Sound',
    segmentNode: 'Shot', mergeNode: 'Merge', matteNode: 'Matte', refineNode: 'Refine', upscaleNode: 'Upscale',
    decompressNode: 'Fix compression', gradeNode: 'Grade', bibleNode: 'Story Bible', coverageNode: 'Coverage', previsNode: 'Previs',
};

/** ToolCardShell kinds — their panel is ToolCardShell's panel layout; the rest show their own card controls. */
export const TOOL_PANEL_KINDS: ReadonlySet<string> = new Set(['mergeNode', 'matteNode', 'refineNode', 'upscaleNode', 'decompressNode', 'gradeNode']);

/** Kinds whose card holds no setting of its own (a picture brought in: only actions — + and ✕): the panel shows its
 *  real facts instead of a copy of the card. */
export const FACTS_PANEL_KINDS: ReadonlySet<string> = new Set(['importNode']);

type SelNode = { id: string; type?: string; data?: unknown };

const FactRow = ({ k, children }: { k: string; children: React.ReactNode }) =>
    <div className="dv-row"><span className="dv-row__k">{k}</span><span className="dv-row__v">{children}</span></div>;

/** A picture / video / sound brought onto the canvas: its name, kind, real W×H (the media-shape record) and where it is wired. */
function MediaFacts({ id, data }: { id: string; data: Record<string, unknown> }) {
    const key = typeof data.mediaKey === 'string' ? data.mediaKey : undefined;
    const px = useProjectStore(s => (key ? s.project?.mediaShapes?.[key] : undefined));
    const into = useStore(s => s.edges.filter(e => e.source === id).map(e => toolSourceName(e.target, [...s.nodeLookup.values()] as SelNode[])).join(', '));
    const kind = data.mediaType === 'video' ? 'Video' : data.mediaType === 'audio' ? 'Sound' : 'Picture';
    return (
        <div className="tool-panel" data-media-facts={id}>
            <FactRow k="Name">{typeof data.label === 'string' && data.label ? data.label : kind}</FactRow>
            <FactRow k="Kind">{kind}</FactRow>
            {kind !== 'Sound' && <FactRow k="Size"><span data-media-size="">{!key ? 'no saved file' : px ? `${px[0]} × ${px[1]}` : 'size not measured yet'}</span></FactRow>}
            <FactRow k="Wired into">{into || 'nothing yet'}</FactRow>
        </div>
    );
}

/** The canvas selection → Properties. Not exactly one card (none / many) → the panel keeps what it shows. */
export function panelFollow(nodes: readonly SelNode[], open = false): void {
    if (nodes.length !== 1) return;
    const n = nodes[0];
    const type = n.type ?? 'cardNode';
    const segs = useSegments.getState();
    if (type === 'segmentNode') {
        const sid = (n.data as { segmentId?: string } | undefined)?.segmentId ?? n.id.replace(/^segment-/, '');
        if (segs.openId !== sid) useSegments.setState({ openId: sid });
    } else if (segs.openId) {
        useSegments.setState({ openId: null });
    }
    useCardPanel.getState().show({ id: n.id, type }, open);
}

/** One card's panel: header (kind + name) and the kind's own controls. */
export function CardPanel({ id, type, data }: { id: string; type: string; data: Record<string, unknown> }) {
    const name = useStore(s => toolSourceName(id, [...s.nodeLookup.values()] as SelNode[]));
    const Comp = (nodeTypes as Record<string, ComponentType<NodeProps>>)[type];
    const word = (PANEL_KIND_WORD as Record<string, string>)[type] ?? 'Card';
    const props = { id, type, data, selected: true, dragging: false, zIndex: 0, isConnectable: false, positionAbsoluteX: 0, positionAbsoluteY: 0, draggable: false, selectable: false, deletable: false } as unknown as NodeProps;
    return (
        <div className="seg-settings card-panel" data-panel-for={id} data-panel-kind={type}>
            <div className="seg-settings__head">
                <span className="seg-settings__kind">{word}</span>
                {name !== word && name !== 'Card' && <span className="card-panel__name">{name}</span>}
            </div>
            <div className="seg-settings__body card-panel__body">
                {/* No node-id context here (React Flow doesn't export it): the kind's cable dots render inert (a press
                    on them does nothing) and hidden by card-panel.css; the canvas skips their '010' warning. */}
                {Comp ? (
                    <InCardPanelContext.Provider value={true}>
                        {TOOL_PANEL_KINDS.has(type)
                            ? <Comp {...props} />
                            : FACTS_PANEL_KINDS.has(type) ? <MediaFacts id={id} data={data} />
                            : <div className="react-flow__node card-panel__card"><Comp {...props} /></div>}
                    </InCardPanelContext.Provider>
                ) : <div className="dv-note" role="alert">This card&apos;s kind ({type}) has no Properties yet.</div>}
            </div>
        </div>
    );
}

/** Mounted inside the canvas (ReactFlowProvider): the selected non-shot card's panel, portalled into the bar. */
export function CardPanelHost() {
    const node = useCardPanel(s => s.node);
    const slot = useCardPanel(s => s.slot);
    const live = useNodesData(node && node.type !== 'segmentNode' ? node.id : '');
    if (!slot || !node || node.type === 'segmentNode') return null;
    return createPortal(
        live
            ? <CardPanel key={node.id} id={node.id} type={live.type ?? node.type} data={live.data as Record<string, unknown>} />
            : <div className="seg-settings card-panel" data-panel-for={node.id} data-panel-kind={node.type}>
                <div className="dv-note" role="status">That card is no longer on the canvas.</div>
            </div>,
        slot,
    );
}

import type { Node, Edge } from '@xyflow/react';
import type { OutputNodeData } from './MuybridgeOutputNode';
import type { PromptNodeData, EmotionNodeData, FxNodeData, ReframeNodeData, TransitionNodeData } from './modifier-presets';
import type { StickyNoteData } from './MuybridgeStickyNote';
import type { GroupNodeData } from './MuybridgeGroupNode';
import type { MergeNodeData } from './MuybridgeMergeNode';
import type { MatteNodeData } from './MuybridgeMatteNode';
import type { FinishingNodeData } from './MuybridgeFinishingNode';
import { FINISHING_CARDS, type FinishingKind } from './finishing-cards';
import { GRADE_CARD } from './grade-card';
import { DEFAULT_MERGE_SETTINGS } from '@/lib/compose-merge/merge-graph';
import { useProjectStore } from '@/stores/project-store';
import { nodeKindForTool } from './tool-manifest';

/* ═══════════════════════════════════════════════════════════════════════
   Node factory — the construction bodies of the drawer/context-menu
   "add node" handlers. Each factory builds and RETURNS the node object;
   the component still owns the setNodes/setEdges calls, undo snapshots,
   and the handler-builder closures (M3.2c) passed in here.
   ═══════════════════════════════════════════════════════════════════════ */

/* ── Add Output node ── */
export function makeOutputNode(flowX: number, flowY: number, outputCounter: number, b: {
    buildOutputOnRun: (id: string) => OutputNodeData['onRun'];
    buildOnPromptChange: () => OutputNodeData['onPromptChange'];
    buildOnDurationChange: () => OutputNodeData['onDurationChange'];
    buildOnDismissError: () => OutputNodeData['onDismissError'];
    buildOnLabelChange: () => OutputNodeData['onLabelChange'];
}): Node {
    const id = `output-${Date.now()}`;
    // #48: allocate a stable, monotonic container serial (T-1, T-2, ...) — never reused
    const serial = useProjectStore.getState().getNextTransitionSerial();
    const containerSerial = `T-${serial}`;
    const data: OutputNodeData = {
        label: `Output ${outputCounter + 1}`,
        status: 'idle',
        videoUrl: null,
        prompt: undefined,      // M3.2f: starts with default (rendered by the component)
        durationSeconds: 5,     // M3.2f: default duration
        containerSerial,        // #48: stable identity for free-cable transitions
        onRun: b.buildOutputOnRun(id),
        onPromptChange: b.buildOnPromptChange(),
        onDurationChange: b.buildOnDurationChange(),
        onDismissError: b.buildOnDismissError(),
        onLabelChange: b.buildOnLabelChange(),
    };
    return {
        id,
        type: 'output',
        position: { x: flowX, y: flowY },
        data: data as Record<string, unknown>,
    };
}

/* ── Add Prompt node ── */
export function makePromptNode(flowX: number, flowY: number, b: {
    buildOnTextChange: () => PromptNodeData['onTextChange'];
    buildOnModifierKindChange: () => (nodeId: string, newKind: string, toolKey?: string) => void;
}): Node {
    const id = `prompt-${Date.now()}`;
    const data: PromptNodeData & { modifierKind: string } = {
        text: '',
        label: 'Prompt Modifier',
        modifierKind: 'prompt',
        onTextChange: b.buildOnTextChange(),
        onModifierKindChange: b.buildOnModifierKindChange(),
    };
    return {
        id,
        type: 'promptNode',
        position: { x: flowX, y: flowY },
        data: data as Record<string, unknown>,
    };
}

/* ── Add Sticky Note node ── */
export function makeStickyNode(flowX: number, flowY: number, b: {
    buildOnTextChange: () => StickyNoteData['onTextChange'];
}): Node {
    const id = `sticky-${Date.now()}`;
    const data: StickyNoteData = {
        text: '',
        color: 'rgba(255,235,130,0.85)',
        onTextChange: b.buildOnTextChange(),
    };
    return {
        id,
        type: 'stickyNote',
        position: { x: flowX, y: flowY },
        data: data as Record<string, unknown>,
    };
}

/* ── Add Emotion Expression node ── */
export function makeEmotionNode(flowX: number, flowY: number, b: {
    buildOnEmotionChange: () => EmotionNodeData['onEmotionChange'];
    buildOnModifierKindChange: () => (nodeId: string, newKind: string, toolKey?: string) => void;
}): Node {
    const id = `emotion-${Date.now()}`;
    const data: EmotionNodeData & { modifierKind: string } = {
        emotionId: 'joy',
        intensity: 1,
        modifierKind: 'emotion',
        onEmotionChange: b.buildOnEmotionChange(),
        onModifierKindChange: b.buildOnModifierKindChange(),
    };
    return {
        id,
        type: 'emotionNode',
        position: { x: flowX, y: flowY },
        data: data as Record<string, unknown>,
    };
}

/* ── Add FX Transformer node ── */
export function makeFxNode(flowX: number, flowY: number, b: {
    buildOnFxChange: () => FxNodeData['onFxChange'];
    buildOnModifierKindChange: () => (nodeId: string, newKind: string, toolKey?: string) => void;
}): Node {
    const id = `fx-${Date.now()}`;
    const data: FxNodeData & { modifierKind: string } = {
        presetId: 'warm-grade',
        params: { warmth: 60 },
        modifierKind: 'fx',
        onFxChange: b.buildOnFxChange(),
        onModifierKindChange: b.buildOnModifierKindChange(),
    };
    return {
        id,
        type: 'fxNode',
        position: { x: flowX, y: flowY },
        data: data as Record<string, unknown>,
    };
}

/* ── A1 Phase 2: Add Reframe node ── */
export function makeReframeNode(flowX: number, flowY: number, b: {
    buildOnCropChange: () => ReframeNodeData['onCropChange'];
    buildOnCropRun: () => ReframeNodeData['onCropRun'];
    buildOnModifierKindChange: () => (nodeId: string, newKind: string, toolKey?: string) => void;
}): Node {
    const id = `reframe-${Date.now()}`;
    const defaultCrop = {
        id,
        aspectRatio: '16:9',
        x: 0,
        y: (1 - 9 / 16) / 2,
        w: 1,
        h: 9 / 16,
    };
    const data: ReframeNodeData & { modifierKind: string } = {
        crop: defaultCrop,
        modifierKind: 'reframe',
        onCropChange: b.buildOnCropChange(),
        onCropRun: b.buildOnCropRun(),
        onModifierKindChange: b.buildOnModifierKindChange(),
    };
    return {
        id,
        type: 'reframeNode',
        position: { x: flowX, y: flowY },
        data: data as Record<string, unknown>,
    };
}

/* ── Add Image Import node ── */
export function makeImportNode(flowX: number, flowY: number, b: {
    buildOnDelete: (id: string) => () => void;
}): Node {
    const id = `import-${Date.now()}`;
    return {
        id,
        type: 'importNode',
        position: { x: flowX, y: flowY },
        data: {
            label: 'Import',
            onDelete: b.buildOnDelete(id),
        } as Record<string, unknown>,
    };
}

/* ── Add Transition node ── */
export function makeTransitionNode(flowX: number, flowY: number, b: {
    buildOnTransitionChange: () => TransitionNodeData['onTransitionChange'];
    buildOnModifierKindChange: () => (nodeId: string, newKind: string, toolKey?: string) => void;
}): Node {
    const id = `transition-${Date.now()}`;
    const data: TransitionNodeData & { modifierKind: string } = {
        transitionId: 'dissolve',
        duration: 1.5,
        modifierKind: 'transition',
        onTransitionChange: b.buildOnTransitionChange(),
        onModifierKindChange: b.buildOnModifierKindChange(),
    };
    return {
        id,
        type: 'transitionNode',
        position: { x: flowX, y: flowY },
        data: data as Record<string, unknown>,
    };
}

/* ── Add Group / Region node ── */
export function makeGroupNode(flowX: number, flowY: number, b: {
    buildOnLabelChange: () => GroupNodeData['onLabelChange'];
    buildOnToggleCollapse: () => GroupNodeData['onToggleCollapse'];
}): Node {
    const id = `group-${Date.now()}`;
    const data: GroupNodeData = {
        label: '',
        width: 400,
        height: 280,
        onLabelChange: b.buildOnLabelChange(),
        onToggleCollapse: b.buildOnToggleCollapse(),
    };
    return {
        id,
        type: 'groupNode',
        position: { x: flowX, y: flowY },
        data: data as Record<string, unknown>,
        zIndex: -1,
    };
}

/* ═══════════════════════════════════════════════════════════════
   Phase A2: + auto-wire — card + → pick tool → create modifier
   + edge, positioned above the card (§6a float-above).
   ═══════════════════════════════════════════════════════════════ */

/* ── Dedup (owner, 2026-06-21): if a modifier of this SAME tool is already wired
 * to this card, REUSE it — the component selects + pans to the existing node
 * instead of spawning a duplicate. Re-editing returns to the same place; no
 * accidental clutter. ── */
export function findExistingToolModifier(
    nodes: Node[],
    edges: Edge[],
    cardNodeId: string,
    toolKey: string,
): Node | undefined {
    return nodes.find(n => {
        const nd = n.data as Record<string, unknown> | undefined;
        if (!nd || nd.toolKey !== toolKey) return false;
        return edges.some(e =>
            (e.source === n.id && e.target === cardNodeId) ||
            (e.target === n.id && e.source === cardNodeId));
    });
}

export function makeModifierFromCard(
    cardNodeId: string,
    toolKey: string,
    nodes: Node[],
    edges: Edge[],
    b: {
        buildOnTextChange: () => unknown;
        buildOnEmotionChange: () => unknown;
        buildOnFxChange: () => unknown;
        buildOnTransitionChange: () => unknown;
        buildOnCropChange: () => unknown;
        buildOnCropRun: () => unknown;
        buildOnModifierKindChange: () => unknown;
        buildOnToolParamsChange: () => unknown;
        buildOnModifierRun: () => unknown;
    },
): { node: Node; edge: Edge } {
    // Resolve which legacy kind this tool maps to (for handle routing)
    const kind = nodeKindForTool(toolKey);

    // Find the card node's position + width
    const cardNode = nodes.find(n => n.id === cardNodeId);
    const cardPos = cardNode?.position ?? { x: 0, y: 0 };
    const cardW = (cardNode?.measured?.width as number | undefined) ?? 480;

    // §6a float-BELOW (owner, 2026-06-21): the cascade flows downward, and the
    // dial/+ lives at the card's bottom edge — so a new modifier drops BELOW the
    // card, centered, with a real gap. Spread additional modifiers to the right so
    // multiple don't pile on one spot.
    const MODIFIER_SET = new Set(['promptNode', 'emotionNode', 'fxNode', 'transitionNode', 'reframeNode']);
    const attachedCount = edges.filter(e => {
        const partnerId = e.source === cardNodeId ? e.target : (e.target === cardNodeId ? e.source : null);
        if (!partnerId) return false;
        const partner = nodes.find(n => n.id === partnerId);
        return !!partner && MODIFIER_SET.has(partner.type ?? '');
    }).length;
    const MOD_W = 480;
    const cardH = (cardNode?.measured?.height as number | undefined) ?? 360;
    const GAP_BELOW = 80;   // clearance between the card's bottom and the modifier's top
    const SPREAD_X = 520;   // horizontal spacing for additional modifiers on the same card
    const modifierPos = {
        x: cardPos.x + (cardW - MOD_W) / 2 + attachedCount * SPREAD_X,
        y: cardPos.y + cardH + GAP_BELOW,
    };

    // Mint a unique node ID for the modifier
    const modId = `reframe-${Date.now()}`;

    // Build initial data via the same approach as buildOnModifierKindChange
    const kindDefaults: Record<string, Record<string, unknown>> = {
        prompt: {
            text: '', label: 'Prompt Modifier',
            onTextChange: b.buildOnTextChange(),
        },
        emotion: {
            emotionId: 'joy', intensity: 1,
            onEmotionChange: b.buildOnEmotionChange(),
        },
        fx: {
            presetId: 'warm-grade', params: { warmth: 60 },
            onFxChange: b.buildOnFxChange(),
        },
        transition: {
            transitionId: 'dissolve', duration: 1.5,
            onTransitionChange: b.buildOnTransitionChange(),
        },
        reframe: {
            crop: { id: modId, aspectRatio: '16:9', x: 0, y: (1 - 9 / 16) / 2, w: 1, h: 9 / 16 },
            onCropChange: b.buildOnCropChange(),
            onCropRun: b.buildOnCropRun(),
        },
    };

    const data: Record<string, unknown> = {
        ...(kindDefaults[kind] ?? kindDefaults.reframe),
        modifierKind: kind,
        toolKey,
        onModifierKindChange: b.buildOnModifierKindChange(),
        onToolParamsChange: b.buildOnToolParamsChange(),
        onModifierRun: b.buildOnModifierRun(),
    };

    // Create the modifier node
    const node: Node = {
        id: modId,
        type: 'reframeNode', // all modifiers use the unified shell
        position: modifierPos,
        data,
    };

    // Determine edge source/target handles based on the kind's I/O family
    // image tools: card first-frame (source) → modifier image-in (target)
    // prompt tools: modifier prompt-out (source) → card prompt-in (target)
    // transition:   card sequence-out (source) → modifier sequence-in (target)
    let edgeSource: string;
    let edgeTarget: string;
    let sourceHandle: string;
    let targetHandle: string;

    if (kind === 'prompt' || kind === 'emotion') {
        // Prompt flows INTO the card: modifier → card
        edgeSource = modId;
        edgeTarget = cardNodeId;
        sourceHandle = 'prompt-out';
        targetHandle = 'prompt-in';
    } else if (kind === 'transition') {
        // Sequence: card → modifier
        edgeSource = cardNodeId;
        edgeTarget = modId;
        sourceHandle = 'sequence-out';
        targetHandle = 'sequence-in';
    } else {
        // Image tools: card image-out → modifier image-in
        edgeSource = cardNodeId;
        edgeTarget = modId;
        sourceHandle = 'image-out';
        targetHandle = 'image-in';
    }

    const edgeId = `auto-${edgeSource}-${edgeTarget}-${Date.now()}`;
    const edge: Edge = {
        id: edgeId,
        source: edgeSource,
        target: edgeTarget,
        sourceHandle,
        targetHandle,
        type: 'smoothBezier',
    };

    return { node, edge };
}

/* ═══════════════════════════════════════════════════════════════════════
   newMergeNode — TOOLS-B1 review fix (hole 2): the Merge card's add-menu
   builder. Pure — returns the node shape only, same convention as the rest
   of this file; the component still owns setNodes/undo-snapshot/position.
   ═══════════════════════════════════════════════════════════════════════ */
export function newMergeNode(x: number, y: number): Node<MergeNodeData> {
    return {
        id: `merge-${Date.now()}`,
        type: 'mergeNode',
        position: { x, y },
        // TOOLS-B1 fix 2 (t_efb8dce6): an explicit top-level `width` matching the card's own
        // CSS width (`--card-w`, 480 at 16:9 — muybridge-card-family.css) so React Flow
        // reserves the right-hand space on the VERY FIRST paint. Without it RF has to wait for
        // a ResizeObserver pass to learn the card's real width, and until that fires (often
        // only on the next window resize) the node's right edge reads as clipped.
        width: 480,
        data: { settings: { ...DEFAULT_MERGE_SETTINGS } },
    };
}

/* ═══════════════════════════════════════════════════════════════════════
   newMatteNode — TOOLS-B2: the Matte ("Alpha Gen") card's add-menu builder.
   Pure — returns the node shape only, same convention as `newMergeNode`;
   the component still owns setNodes/undo-snapshot/position.
   ═══════════════════════════════════════════════════════════════════════ */
export function newMatteNode(x: number, y: number): Node<MatteNodeData> {
    return {
        id: `matte-${Date.now()}`,
        type: 'matteNode',
        position: { x, y },
        width: 480, // TOOLS-B1 fix 2 (t_efb8dce6): same first-paint-width fix as newMergeNode.
        data: {},
    };
}

/* ═══════════════════════════════════════════════════════════════════════
   newFinishingNode — TOOLS-B4: Refine Details / Upscale / Decompression.
   Node type + id prefix come from FINISHING_CARDS (finishing-cards.ts) — the
   ONE table; same 480 card width as every other tool card.
   ═══════════════════════════════════════════════════════════════════════ */
export function newFinishingNode(kind: FinishingKind, x: number, y: number): Node<FinishingNodeData> {
    const spec = FINISHING_CARDS[kind];
    return {
        id: `${spec.idPrefix}-${Date.now()}`,
        type: spec.nodeType,
        position: { x, y },
        width: 480,
        data: {},
    };
}

/* newGradeNode — TOOLS-B7: the Grade card (GRADE_CARD, grade-card.ts). Starts on the
   Exact engine (no engine stored = Exact) with neutral settings. */
export function newGradeNode(x: number, y: number): Node<Record<string, unknown>> {
    return {
        id: `${GRADE_CARD.idPrefix}-${Date.now()}`,
        type: GRADE_CARD.nodeType,
        position: { x, y },
        width: 480,
        data: {},
    };
}

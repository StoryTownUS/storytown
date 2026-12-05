/* The canvas's registered card types — ONE map, read by the graph (MuybridgeNodeGraph `speedNodeTypes(nodeTypes)`)
   and by the ONE CARD lock (src/__tests__/one-card-lock.test.tsx), which renders every type here and fails any whose
   root is not StCard (card/StCard.tsx) unless it is on card/not-yet-one-card.ts (phase 2, shrink-only).
   The KEYS are saved in projects (node.type) — never rename one; point it at another component instead. */
import MuybridgeCardNode from './MuybridgeCardNode';
import MuybridgeMergeNode from './MuybridgeMergeNode';
import MuybridgeMatteNode from './MuybridgeMatteNode';
import MuybridgeFinishingNode from './MuybridgeFinishingNode';
import MuybridgeGradeNode from './MuybridgeGradeNode';
import MuybridgeOutputNode from './MuybridgeOutputNode';
import MuybridgeStickyNote from './MuybridgeStickyNote';
import MuybridgeImportNode from './MuybridgeImportNode';
import MuybridgeModifierNode from './MuybridgeModifierNode';
import MuybridgeGroupNode from './MuybridgeGroupNode';
import MuybridgeSceneAudioNode from './MuybridgeSceneAudioNode';
import MuybridgeSegmentNode from './SegmentCard';
import MuybridgeSoundNode from './MuybridgeSoundNode';
import BibleCardNode from './BibleCardNode';
import CoverageCardNode from './CoverageCardNode';
import { BIBLE_NODE_TYPE } from './bible-canvas';
import { COVERAGE_NODE_TYPE } from './coverage-card';
import PrevisCardNode from './PrevisCardNode';
import { PREVIS_NODE_TYPE } from './previs-card';

export const nodeTypes = {
    cardNode: MuybridgeCardNode,              // Phase 1: universal media holder
    shotCard: MuybridgeCardNode,              // backward compat alias (saved layouts may reference 'shotCard')
    output: MuybridgeOutputNode,
    // Phase 2: all 5 modifier type-strings → unified shell (keys preserved for saved wiring)
    promptNode: MuybridgeModifierNode,
    emotionNode: MuybridgeModifierNode,
    fxNode: MuybridgeModifierNode,
    transitionNode: MuybridgeModifierNode,
    reframeNode: MuybridgeModifierNode,
    stickyNote: MuybridgeStickyNote,
    groupNode: MuybridgeGroupNode,
    importNode: MuybridgeImportNode,
    sceneAudioNode: MuybridgeSceneAudioNode,  // #64: one per scene, green ports
    soundNode: MuybridgeSoundNode,            // Sound on the canvas: a green sound card (spec: sound-cards.md)
    segmentNode: MuybridgeSegmentNode,        // Segments: a timed stretch of the timeline (rebuilt from the segment store)
    mergeNode: MuybridgeMergeNode,            // TOOLS-B1: the Merge tool card (Nuke-style fg/bg/matte)
    matteNode: MuybridgeMatteNode,            // TOOLS-B2: the Matte ("Alpha Gen") tool card
    // TOOLS-B4: the three finishing tool cards — ONE component, kind read from the node type
    // (finishing-cards.ts FINISHING_CARDS). Each type is ALSO in TOOL_CARD_TYPES (tool-card-data-write.ts).
    refineNode: MuybridgeFinishingNode,
    upscaleNode: MuybridgeFinishingNode,
    decompressNode: MuybridgeFinishingNode,
    gradeNode: MuybridgeGradeNode,
    [BIBLE_NODE_TYPE]: BibleCardNode,        // Story Bible card: saves only { kind, entityId } (bible-canvas.ts)
    [COVERAGE_NODE_TYPE]: CoverageCardNode,  // Coverage & Blocking card: saves only { sceneId, locationId } (coverage-card.ts)
    [PREVIS_NODE_TYPE]: PrevisCardNode,      // previs-4-card: the Previs card: saves only { shotRowId } (its birth shot; previs-card.ts)
};

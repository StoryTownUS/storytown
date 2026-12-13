/* Which React Flow 'replace' changes the Muybridge canvas must KEEP.
   The canvas drops 'replace' changes because React Flow echoes our own setNodes writes back as
   'replace' (keeping them loops). But tool cards (Merge, Matte, …) save their own settings,
   result and loud errors through updateNodeData — which ALSO arrives as 'replace'. Dropping
   those froze every tool card: settings never stuck and "Make it" errors never showed.
   Rule: keep a replace only for a tool card whose data object really changed. */

// TOOLS-B4: + the three finishing cards (finishing-cards.ts FINISHING_CARDS nodeType). Kept as
// literals so this file stays import-free; tool-card-data-write.test checks they match the table.
// + 'bibleNode' (2026-11-09): the Story Bible card's name step saves the new entry's id with updateNodeData; without
// it here that write was dropped, the card stayed on "Name the new character" and the entry was made anyway.
// + 'coverageNode' (Job 3): the Coverage & Blocking card saves its picked location + loose scene id the same way.
// + the five MuybridgeModifierNode types (2026-12-09): a Change it card (fxNode) saves ⤢ Expand open/closed and its picked
// version (v1 ▾) with updateNodeData — without them here Expand was a dead button on the real canvas.
export const TOOL_CARD_TYPES: ReadonlySet<string> = new Set(['mergeNode', 'matteNode', 'refineNode', 'upscaleNode', 'decompressNode', 'gradeNode', 'bibleNode', 'coverageNode',
    'fxNode', 'reframeNode', 'promptNode', 'emotionNode', 'transitionNode']);

interface NodeLike { id: string; type?: string; data?: unknown }

export function isToolCardDataWrite(item: NodeLike | undefined, current: readonly NodeLike[]): boolean {
    if (!item || !item.type || !TOOL_CARD_TYPES.has(item.type)) return false;
    const now = current.find(n => n.id === item.id);
    if (!now) return false;            // not on the canvas any more — never resurrect it
    return now.data !== item.data;     // an echo of our own write carries the same object
}

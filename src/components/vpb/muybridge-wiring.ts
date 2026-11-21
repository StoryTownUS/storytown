import type { Node, Edge } from '@xyflow/react';
import type { CanvasWiring } from '@/lib/schema';
import { SINGLE_CONSUMER_INPUTS } from './muybridge-edges';

/* ─── Persistence constants ─── */
export const LAYOUT_STORAGE_PREFIX = 'muybridge-layout-';
// #55: Debug flag — gate verbose logging. Enable via: localStorage.setItem('DEBUG_MUYBRIDGE', '1')
export const DEBUG_MUYBRIDGE = typeof window !== 'undefined' && localStorage.getItem('DEBUG_MUYBRIDGE') === '1';

/* ── #51b / #67v6: Persisted wiring uses PERMANENT identity. ──
 * Runtime React Flow nodes still use positional ids (`shot-{index}` — full
 * runtime re-key is a later refactor), but everything PERSISTED (project
 * store, .storytown, what Finish reads) keys shot endpoints by shotRowId:
 * `shotrow-{shotRowId}`. Translation happens at the persistence boundary:
 * save = position → identity · restore = identity → current position.
 * A wire saved this way survives script edits — adding a shot in the
 * writing room can never re-route the cut. */

export const SHOTROW_ID_PREFIX = 'shotrow-';

/** runtime `shot-{idx}` → persisted `shotrow-{rowId}` (non-shot ids pass through) */
export function toPersistedId(runtimeId: string, idxToRow: ReadonlyMap<string, string>): string {
    return idxToRow.get(runtimeId) ?? runtimeId;
}

/** persisted `shotrow-{rowId}` → runtime `shot-{idx}` (returns null if the shot no longer exists) */
export function toRuntimeId(persistedId: string, rowToIdx: Map<string, string>): string | null {
    if (!persistedId.startsWith(SHOTROW_ID_PREFIX)) return persistedId;
    return rowToIdx.get(persistedId) ?? null;
}

/* ─── Persisted-wiring record shapes (the minimal saved schema) ─── */
export type SavedExtra = { id: string; type: string; position: { x: number; y: number }; data: Record<string, unknown> };
export type SavedEdgeRecord = { id: string; source: string; target: string; sourceHandle?: string; targetHandle?: string; type?: string; data?: Record<string, unknown> };

export interface SavedWiring {
    savedPositions: Record<string, { x: number; y: number }> | null;
    savedExtras: SavedExtra[] | null;
    savedEdges: SavedEdgeRecord[] | null;
    needsMigration: boolean;
}

/* ── #67v2 / #51b: Read saved wiring at restore time. ──
 * Order of truth: project store (SSoT) → localStorage fallback (read-only —
 * key is NEVER deleted) → #51 legacy count-keyed salvage. Called by the
 * hydration-gated restore effect in MuybridgeNodeGraph; the effect owns all
 * React state, this owns the reading rules. */
export function readSavedWiring(
    storeWiring: CanvasWiring | undefined,
    projectId: string,
    rowToIdx: Map<string, string>,
): SavedWiring {
    let savedPositions: Record<string, { x: number; y: number }> | null = null;
    let savedExtras: SavedExtra[] | null = null;
    let savedEdges: SavedEdgeRecord[] | null = null;
    let needsMigration = false;

    if (storeWiring && (storeWiring.extras?.length > 0 || storeWiring.edges?.length > 0)) {
        // SSoT: project store has wiring
        if (storeWiring.version === 2) {
            // #51b: v2 keys shots by PERMANENT identity — translate to the
            // current runtime positions. Endpoints whose shot no longer
            // exists translate to null and the edge is dropped (shot deleted).
            const positions: Record<string, { x: number; y: number }> = {};
            for (const [k, v] of Object.entries(storeWiring.positions || {})) {
                const rt = toRuntimeId(k, rowToIdx);
                if (rt) positions[rt] = v;
            }
            savedPositions = positions;
            savedExtras = storeWiring.extras || null;
            savedEdges = (storeWiring.edges || [])
                .map(e => {
                    const source = toRuntimeId(e.source, rowToIdx);
                    const target = toRuntimeId(e.target, rowToIdx);
                    return source && target ? { ...e, source, target } : null;
                })
                .filter((e): e is NonNullable<typeof e> => e !== null);
            DEBUG_MUYBRIDGE && console.log(`[Muybridge] #51b: v2 identity-keyed wiring translated to runtime (${savedEdges.length}/${storeWiring.edges?.length || 0} edges resolved)`);
        } else {
            // v1 legacy: positional ids — read as-is (best effort)
            savedPositions = storeWiring.positions || null;
            savedExtras = storeWiring.extras || null;
            savedEdges = storeWiring.edges || null;
        }
        DEBUG_MUYBRIDGE && console.log(`[Muybridge] #67v2: loaded wiring from project store (${storeWiring.extras?.length || 0} extras, ${storeWiring.edges?.length || 0} edges)`);
    } else {
        // Fallback: try localStorage (read-only — key is NEVER deleted)
        const storageKey = `${LAYOUT_STORAGE_PREFIX}${projectId}`;
        try {
            const raw = localStorage.getItem(storageKey);
            if (raw) {
                const parsed = JSON.parse(raw);
                savedPositions = parsed.positions || null;
                savedExtras = parsed.extras || null;
                savedEdges = parsed.edges || null;
                needsMigration = true;
                DEBUG_MUYBRIDGE && console.log(`[Muybridge] #67v2: fallback read from localStorage (migration pending)`);
            }
        } catch { /* ignore */ }

        // #51: Legacy salvage — recover from count-keyed entries
        if (!savedExtras || savedExtras.length === 0) {
            try {
                let bestN = -1;
                let bestExtras: typeof savedExtras = null;
                let bestPositions: typeof savedPositions = null;
                let bestEdges: typeof savedEdges = null;
                for (let i = 0; i < localStorage.length; i++) {
                    const k = localStorage.key(i);
                    if (!k || !k.startsWith(LAYOUT_STORAGE_PREFIX)) continue;
                    const suffix = k.slice(LAYOUT_STORAGE_PREFIX.length);
                    const n = parseInt(suffix, 10);
                    if (isNaN(n)) continue;
                    if (n > bestN) {
                        const legacyRaw = localStorage.getItem(k);
                        if (legacyRaw) {
                            const legacyParsed = JSON.parse(legacyRaw);
                            if (legacyParsed.extras?.length > 0) {
                                bestN = n;
                                bestExtras = legacyParsed.extras;
                                bestPositions = legacyParsed.positions || null;
                                bestEdges = legacyParsed.edges || null;
                            }
                        }
                    }
                }
                if (bestExtras && bestExtras.length > 0) {
                    savedExtras = bestExtras;
                    if (bestPositions && !savedPositions) savedPositions = bestPositions;
                    if (bestEdges && bestEdges.length > 0 && !savedEdges) savedEdges = bestEdges;
                    needsMigration = true;
                    DEBUG_MUYBRIDGE && console.log(`[Muybridge] #51/#67v2 salvage: recovered ${bestExtras.length} extras from legacy key (N=${bestN})`);
                }
            } catch { /* ignore */ }
        }
    }

    return { savedPositions, savedExtras, savedEdges, needsMigration };
}

/* ── Orphan filter + #67v4 restore sanitizer. ──
 * Called inside the restore effect's setEdges updater. `existingIds` are the
 * edge ids already on the canvas; `validNodeIds` is built by the CALLER from
 * AUTHORITATIVE data (see the #67v3 note at the call site) — never from
 * `nodes` state alone. */
export function sanitizeRestoredEdges(
    savedEdges: SavedEdgeRecord[],
    existingIds: Set<string>,
    validNodeIds: Set<string>,
): SavedEdgeRecord[] {
    let candidates = savedEdges
        .filter(e => !e.id.startsWith('edge-seq-') && !existingIds.has(e.id))
        .filter(e => validNodeIds.has(e.source) && validNodeIds.has(e.target));

    // ⓪ t_b84138da — migrate SAVED picture wires off the legacy first/last/more ports onto
    // the ONE live `pictures` input (role kept as data.frame). MUST run BEFORE the cardinality
    // pass: `first`/`last` are single-consumer slots, so a pre-migration project with several
    // legacy picture wires would otherwise be pruned to one and the feeders LOST. Once every
    // picture wire is on `pictures` (multi-consumer) they all survive.
    const beforePicMigrate = candidates.map(e => e.targetHandle);
    candidates = migratePictureHandles(candidates);
    const migratedPics = candidates.filter((e, i) =>
        e.targetHandle !== beforePicMigrate[i]).length;
    if (DEBUG_MUYBRIDGE && migratedPics > 0) {
        console.log(`[Muybridge] t_b84138da: migrated ${migratedPics} legacy picture wire(s) → 'pictures'`);
    }

    // #67v4 restore sanitizer — saved corruption must not resurrect.
    // ① Drop legacy edges referencing the removed 'motion' handle.
    const beforeMotion = candidates.length;
    candidates = candidates.filter(e => e.sourceHandle !== 'motion' && e.targetHandle !== 'motion');
    const droppedMotion = beforeMotion - candidates.length;

    // ①b t_2f9dcdbe — the CHAIN is gone. Old saved projects may still carry a
    // chain-in / chain-out wire (a shot starting on the previous shot's last frame).
    // The card no longer has those handles, so a restored chain wire is a dangling
    // cable: DROP it on load (the shot opens as a plain shot; the store no longer
    // reads a `chained` fact either). Same one-line rule as the removed 'motion'.
    const beforeChain = candidates.length;
    candidates = candidates.filter(e => e.sourceHandle !== 'chain-out' && e.targetHandle !== 'chain-in');
    const droppedChain = beforeChain - candidates.length;
    if (DEBUG_MUYBRIDGE && droppedChain > 0) {
        console.log(`[Muybridge] t_2f9dcdbe: dropped ${droppedChain} legacy CHAIN wire(s) — the chain was removed`);
    }

    // ② Enforce cardinality — ORDER-NEUTRALLY (#67v5).
    // Sequence edges: dedupe per SOURCE only, keeping the last in saved
    // order — this mirrors exactly what the order-derivation map already
    // does (last-set wins), so pruning can never change the derived cut.
    // Target-side pruning of sequence edges is FORBIDDEN here: dropping
    // another source's incoming cable re-routes the chain — that decision
    // belongs to the user's hand (onConnect re-patch), never to a loader.
    // Non-sequence single-consumer slots don't drive order — full dedupe.
    const keepByInput = new Map<string, typeof candidates[number]>();
    const keepBySeqSource = new Map<string, typeof candidates[number]>();
    for (const e of candidates) {
        const isSeq = e.sourceHandle === 'sequence-out';
        if (isSeq) {
            keepBySeqSource.set(e.source, e);
        } else if (e.targetHandle && SINGLE_CONSUMER_INPUTS.has(e.targetHandle)) {
            keepByInput.set(`${e.target}::${e.targetHandle}`, e);
        }
    }
    const beforeCard = candidates.length;
    candidates = candidates.filter(e => {
        const isSeq = e.sourceHandle === 'sequence-out';
        if (isSeq) return keepBySeqSource.get(e.source) === e;
        if (e.targetHandle && SINGLE_CONSUMER_INPUTS.has(e.targetHandle)
            && keepByInput.get(`${e.target}::${e.targetHandle}`) !== e) return false;
        return true;
    });
    const droppedCard = beforeCard - candidates.length;

    if (DEBUG_MUYBRIDGE && (droppedMotion > 0 || droppedCard > 0)) {
        console.log(`[Muybridge] #67v4 sanitizer: dropped ${droppedMotion} legacy 'motion' edge(s), ${droppedCard} cardinality-violating edge(s)`);
    }

    return candidates;
}

/* ── t_870cf5ae: the ONE Pictures input. ──
 * OWNER RULE: a shot card has ONE centred top input, `id="pictures"`, that takes
 * any number of picture wires. Which wired picture is first / last / extra is
 * chosen INSIDE the card (back face / Properties) — NOT by which dot you wired.
 *
 * Projects saved before the tidy-up carry the legacy ids ('first' / 'last' /
 * 'more'), so EVERY picture handle is read into one ordered list. `pictures` is
 * the live port and is read FIRST (so a fresh wire always sorts ahead of the
 * leftovers); legacy handles follow in their historical order. Identity is the
 * resolved picture KEY (a durable MediaKey or node-derived id), never array
 * position — the same key wired twice collapses to one entry, first wins.
 *
 * This is the pure core of `readShotPicturesNow` in MuybridgeNodeGraph: the
 * caller resolves each edge's source to a key (`pictureKeyOfNode`) and passes
 * the resulting [handle, key] pairs here, so the ordering/dedupe rule lives in
 * one testable place. */
export const PICTURE_HANDLES: ReadonlySet<string> = new Set(['pictures', 'first', 'last', 'more']);

/** Order the live port first, then the legacy ids in their historical order. */
export const PICTURE_HANDLE_ORDER: readonly string[] = ['pictures', 'first', 'last', 'more'];

export function isPictureHandle(handle: string | null | undefined): boolean {
    return !!handle && PICTURE_HANDLES.has(handle);
}

/**
 * Collapse every picture wire landing on a shot card into ONE ordered list.
 * `wires` is [targetHandle, resolvedKey] as read off the live graph, in graph
 * order. Returns the deduped key list in the owner's order (live port first).
 */
export function resolvePictureWires(
    wires: ReadonlyArray<{ handle: string | null | undefined; key: string | null | undefined }>,
): string[] {
    const out: string[] = [];
    for (const handle of PICTURE_HANDLE_ORDER) {
        for (const w of wires) {
            if (w.handle !== handle) continue;
            const k = w.key;
            if (k && !out.includes(k)) out.push(k);   // dedupe by key, first wins
        }
    }
    return out;
}

/**
 * Picture wires into ONE shot, as EDGES, in the canonical order — the companion to
 * `resolvePictureWires` for the readers that work on edges (not resolved keys): the
 * shot-info pass, the corner-name pass. `pictures` first (as the user drew them), then any
 * legacy `first` / `last` / `more` leftovers, each group keeping the order it was saved in.
 * Stable — the caller's array order is preserved inside each group, so identity (the
 * edge/node id) never depends on position.
 */
export function orderedPictureEdges<T extends { targetHandle?: string | null }>(
    intoShot: ReadonlyArray<T>,
): T[] {
    const pics = intoShot.filter(e => isPictureHandle(e.targetHandle));
    return [
        ...pics.filter(e => (e.targetHandle ?? 'pictures') === 'pictures'),
        ...pics.filter(e => e.targetHandle === 'first'),
        ...pics.filter(e => e.targetHandle === 'last'),
        ...pics.filter(e => e.targetHandle === 'more'),
    ];
}

/** The ONE live picture input id — every picture wire is migrated onto it (t_b84138da). */
export const LIVE_PICTURE_HANDLE = 'pictures';

/**
 * t_b84138da — migrate a SAVED picture wire off the legacy `first` / `last` / `more` port
 * onto the ONE live `pictures` input, keeping the old role as `data.frame` (the canvas still
 * shows 1st/last/mid labels off `edge.data.frame`). The legacy handles are then retired, so
 * the shot card has exactly ONE picture input.
 *
 * Pure and idempotent: an edge already on `pictures` (or any non-picture edge) is returned
 * UNCHANGED (same object), so a second pass is a no-op and re-saving never churns the file.
 * Identity is untouched — only `targetHandle` / `data.frame` move.
 */
export function migratePictureHandle<
    T extends { targetHandle?: string | null; data?: Record<string, unknown> },
>(edge: T): T {
    const h = edge.targetHandle;
    if (h !== 'first' && h !== 'last' && h !== 'more') return edge;   // nothing to migrate
    return {
        ...edge,
        targetHandle: LIVE_PICTURE_HANDLE,
        // Keep the role the old dot meant, so the card's 1st/last/extra label survives.
        // An existing `data.frame` (the user's explicit pick) WINS over the port's default.
        data: { ...(edge.data ?? {}), frame: (edge.data?.frame as string | undefined) ?? h },
    };
}

/** Apply `migratePictureHandle` to a whole saved edge list (the restore path). */
export function migratePictureHandles<T extends { targetHandle?: string | null; data?: Record<string, unknown> }>(
    edges: ReadonlyArray<T>,
): T[] {
    return edges.map(migratePictureHandle);
}

/* ── t_65b3e1a8: the ONE feeder reader. ──
 * A FEEDER is any wire the user drew from a PICTURE node (an imported image / a
 * generated still) into a shot card's picture input. This is a pure graph
 * query — it does NOT consult the edge id, and it does NOT consult
 * `sourceHandle`.
 *
 * WHY the edge id is banned here: Fan/Row/Stack used to recognise feeders by
 * `id.startsWith('edge-picwire-')` plus `sourceHandle === 'image-out'` (the
 * handle a PROGRAMMATIC wire carries). But wires the USER draws by hand get the
 * generic React Flow id `edge-<ts>-<hash>` and a NULL source handle, so the
 * live Margaux canvas counted hand-drawn feeders as "loose" pictures and left
 * them interleaved in the storyboard shot-N row while their segment sat 860px
 * below it (fan-live-margaux.json). The ONLY durable signals are the NODE TYPE
 * of the source (a picture/import node) and `isPictureHandle(targetHandle)`.
 *
 * `isPictureNode` is injected by the caller so this module stays free of node
 * shape: the canvas passes a predicate over its own Node union, the tests pass
 * a plain id-prefix check.
 */
export function isPictureFeeder(
    edge: { source: string; target: string; targetHandle?: string | null },
    isPictureNode: (nodeId: string) => boolean,
    isSegmentNode?: (nodeId: string) => boolean,
): boolean {
    if (!isPictureHandle(edge.targetHandle)) return false;
    if (!isPictureNode(edge.source)) return false;
    if (isSegmentNode && !isSegmentNode(edge.target)) return false;
    return true;
}

/**
 * Every feeder edge in `edges`, in graph order — the one reader Fan, Row, Stack
 * and the storyboard `feedsSomething` test all share.
 */
export function feederEdges<T extends { source: string; target: string; targetHandle?: string | null }>(
    edges: ReadonlyArray<T>,
    isPictureNode: (nodeId: string) => boolean,
    isSegmentNode?: (nodeId: string) => boolean,
): T[] {
    return edges.filter(e => isPictureFeeder(e, isPictureNode, isSegmentNode));
}

/** The segment ids that at least one feeder wire lands on (the storyboard's `feedsSomething`). */
export function fedSegmentIds(
    edges: ReadonlyArray<{ source: string; target: string; targetHandle?: string | null }>,
    isPictureNode: (nodeId: string) => boolean,
): Set<string> {
    const out = new Set<string>();
    for (const e of feederEdges(edges, isPictureNode)) out.add(e.target);
    return out;
}

/* ── Rewire = re-edit: derive the story order from the GOLD sequence wires. ──
 * OWNER RULE (t_b6b33bef): the SIDE handles (sequence-in left / sequence-out
 * right, gold) MEAN "what comes next" — the story order. The user cuts a gold
 * wire, moves a picture, reconnects: the order follows the wires.
 *
 * This is the pure core of the order-derivation effect in MuybridgeNodeGraph.
 * It walks the sequence-wire graph shot→shot, hopping transparently over
 * Output (transition) nodes, and returns the derived shot-index order.
 *
 * Returns null (order NOT rewritten) when the graph is not exactly ONE
 * complete chain covering every shot — see the #67v5 GUARD: a PARTIAL graph
 * (e.g. a cold load where only restored user wires exist) must never re-cut
 * the project. A card with no gold wires = not in the sequence: it is
 * excluded from `next` and therefore makes the graph incomplete → null.
 */
export function deriveSequenceOrder(
    edges: Array<{ source: string; target: string; sourceHandle?: string | null; targetHandle?: string | null }>,
    shotIndices: number[],
): number[] | null {
    // Collect ALL sequence wires (shot↔shot AND through Output transition nodes)
    const seqEdges = edges.filter(
        e => (e.sourceHandle === 'sequence-out' || !e.sourceHandle) &&
             (e.targetHandle === 'sequence-in' || !e.targetHandle),
    );
    if (seqEdges.length === 0) return null;

    // Generic node→node adjacency over sequence wires (last-set wins — mirrors
    // the restore sanitizer's per-source dedupe)
    const nodeNext = new Map<string, string>();
    for (const e of seqEdges) nodeNext.set(e.source, e.target);

    // Resolve shot→shot order, hopping transparently over Output (transition) nodes
    const next = new Map<number, number>();
    const hasIncoming = new Set<number>();
    for (const sIdx of shotIndices) {
        let cur: string | undefined = nodeNext.get(`shot-${sIdx}`);
        while (cur && !cur.startsWith('shot-')) cur = nodeNext.get(cur);  // skip Output nodes
        if (cur && cur.startsWith('shot-')) {
            const to = parseInt(cur.replace('shot-', ''), 10);
            if (!isNaN(to)) { next.set(sIdx, to); hasIncoming.add(to); }
        }
    }

    // Find head shots (no incoming sequence link)
    const heads = shotIndices.filter(idx => !hasIncoming.has(idx) && next.has(idx));

    // Walk each chain from head
    const ordered: number[] = [];
    const visited = new Set<number>();
    for (const head of heads) {
        let cur: number | undefined = head;
        while (cur !== undefined && !visited.has(cur)) {
            visited.add(cur);
            ordered.push(cur);
            cur = next.get(cur);
        }
    }

    // #67v5 GUARD: only a single complete chain covering EVERY shot may reorder.
    if (heads.length !== 1 || visited.size !== shotIndices.length) return null;

    return ordered;
}

/* ── Rewire = re-edit, consumer side: apply a derived shot order to the
 * storyboard. This is the pure core of MuybridgePanel's onSequenceChange and
 * exists so the rewire→reorder contract can be tested end-to-end alongside
 * deriveSequenceOrder (t_b6b33bef).
 *
 * Identity is the shot index, NEVER array position: `byIndex` maps each shot to
 * its own record, and `ordered` is read through that map. A shot that the
 * derived order does not name (a card with no gold wires = not in the sequence)
 * keeps its previous relative position, appended in the order it already had.
 */
export function applySequenceOrder<T extends { shotIndex: number }>(
    prev: T[],
    ordered: number[],
): T[] {
    const byIndex = new Map(prev.map(s => [s.shotIndex, s]));
    const reordered = ordered
        .map(idx => byIndex.get(idx))
        .filter((s): s is T => !!s);
    for (const s of prev) {
        if (!ordered.includes(s.shotIndex)) reordered.push(s);
    }
    return reordered;
}

/* ── GOLD = the timeline: which shots are ON it (t_40cabfd0). ──
 *
 * OWNER RULE: "Shots on the timeline get gold cables in timeline order; shots
 * not on the timeline have no gold." A STORYBOARD INGREDIENT — an imported
 * picture, a shot nobody has made yet — is not on the timeline, so it draws NO
 * gold cable. This is the ONE place that decides, so the canvas, the tests and
 * any future door cannot disagree.
 *
 * "On the timeline" = a shot (segment) with a `clipId` (a make really landed
 * there). Identity is the shot's PICTURE KEY — the codebase's own shot↔segment
 * path (the canvas's auto-wire effect uses the same one): the shot's
 * `shotRowId` resolves to a picture key through `shotRows[].media.imageRef`,
 * and the segment that made it carries that key as `firstKey`. NEVER array
 * position.
 *
 * `keyByShotRowId` maps `shotRowId` → the shot's picture key (the caller builds
 * it from the project's shot rows).
 */
export function onTimelineShotIndexes(
    orderedShots: ReadonlyArray<{ shotIndex: number; shotRowId?: string }>,
    segments: ReadonlyArray<{ clipId?: string | null; firstKey?: string | null; madeFromKey?: string | null }>,
    keyByShotRowId: ReadonlyMap<string, string>,
): number[] {
    // The picture keys that are ON the timeline (a made shot with a clip).
    const onTimelineKeys = new Set<string>();
    for (const seg of segments) {
        // H-RT-25: a clip whose first-frame picture was unlinked was still MADE from it (madeFromKey) — still on the timeline.
        const k = seg.firstKey || seg.madeFromKey;
        if (seg.clipId && k) onTimelineKeys.add(k);
    }
    return orderedShots
        .filter(s => {
            const key = s.shotRowId ? keyByShotRowId.get(s.shotRowId) : undefined;
            return !!key && onTimelineKeys.has(key);
        })
        .map(s => s.shotIndex);
}

/* ── GOLD = the timeline (Alejandro): the ONE order function.
 *
 * Both doors go through here:
 *   - the timeline UI (drag a clip) → applyTimelineMove
 *   - a gold cable drawn on the canvas (A → B means "B plays right after A")
 *     → applyPutAfter
 *   - taking a shot off the timeline (delete a gold cable, after the user
 *     confirms) → applyTakeOff
 *
 * Identity is always `shotIndex`, NEVER array position. The array IS the
 * ordered timeline (video track 1, by start time), so reordering = rewiring
 * and there is nothing else to keep in sync.
 */

/** Move the shot at `fromIndex` so it sits at `toIndex`. Out-of-range indices
 *  are a no-op (loudly ignored, never a silent partial move). */
export function applyTimelineMove<T extends { shotIndex: number }>(
    prev: T[],
    fromIndex: number,
    toIndex: number,
): T[] {
    if (fromIndex === toIndex) return prev;
    if (fromIndex < 0 || fromIndex >= prev.length) return prev;
    const next = [...prev];
    const [moved] = next.splice(fromIndex, 1);
    const clamped = Math.max(0, Math.min(toIndex, next.length));
    next.splice(clamped, 0, moved);
    return next;
}

/** Read the shot-identity of an order element: an index array (the same shape
 *  `onSequenceChange` speaks, i.e. the timeline order itself) OR a record with
 *  a `shotIndex`. ONE helper serves both doors — the UI passes indices, the
 *  panel passes records; the walk is identical. */
function orderKey<T extends { shotIndex: number }>(el: T | number): number {
    return typeof el === 'number' ? el : el.shotIndex;
}

/** GOLD cable A → B: place shot `b` on the timeline immediately after shot `a`.
 *
 *  t_fe4e1d17 — DROPPING A CLIP: `a` must be ON the timeline (there is nothing
 *  to follow otherwise), but `b` may still be OFF it — drawing a gold cable to
 *  a card that is not on the timeline is how a shot GETS on it, exactly like
 *  dropping a clip. `b` lands right after `a`.
 *
 *  The refusal that survives is the one the owner kept: a SELF-link (a === b)
 *  changes nothing.
 *
 *  `prev` IS the timeline order (the caller's array). A target that is already
 *  on the timeline is moved; a target that is not is inserted. Identity is the
 *  shot key, never array position. */
export function applyPutAfter<T extends { shotIndex: number }>(
    prev: T[],
    a: number,
    b: number,
    /** Present only when `b` is NOT on the timeline: the entry to INSERT. */
    offTimelineEntry?: T,
): T[];
export function applyPutAfter(prev: number[], a: number, b: number, offTimelineEntry?: number): number[];
export function applyPutAfter(
    prev: (number | { shotIndex: number })[],
    a: number,
    b: number,
    offTimelineEntry?: number | { shotIndex: number },
) {
    if (a === b) return prev;
    const keyOf = (s: number | { shotIndex: number }) => orderKey(s as { shotIndex: number });
    const aIdx = prev.findIndex(s => keyOf(s) === a);
    if (aIdx < 0) return prev;                         // the SOURCE must be on the timeline

    const bIdx = prev.findIndex(s => keyOf(s) === b);
    if (bIdx < 0) {
        // B is OFF the timeline — INSERT it right after A (no entry handed in = refuse).
        if (offTimelineEntry === undefined) return prev;
        const next = [...prev];
        next.splice(aIdx + 1, 0, offTimelineEntry);
        return next;
    }

    // B is already on the timeline — MOVE it right after A.
    const without = prev.filter(s => keyOf(s) !== b);
    const aNow = without.findIndex(s => keyOf(s) === a);
    if (aNow < 0) return prev;
    const next = [...without];
    next.splice(aNow + 1, 0, prev[bIdx]);
    return next;
}

/** Take shot `idx` off the timeline order. Called only AFTER the user (or the
 *  AD on the user's behalf) confirmed "Take shot B off the timeline?". */
export function applyTakeOff<T extends { shotIndex: number }>(
    prev: T[],
    idx: number,
): T[];
export function applyTakeOff(prev: number[], idx: number): number[];
export function applyTakeOff(prev: (number | { shotIndex: number })[], idx: number) {
    return prev.filter(s => orderKey(s as { shotIndex: number }) !== idx);
}

/* ── GOLD = the timeline, TWO DOORS, ONE FUNCTION (Alejandro, t_40cabfd0). ──
 *
 * A "door" is a surface that wants to change the timeline order: the canvas
 * (drawing/deleting a gold cable) and the 1st AD (asking in chat). Both must
 * run the SAME function, or the two can disagree about what the timeline is.
 *
 * This is that function. It takes the CURRENT timeline order (`orderedShots`,
 * which IS the timeline — video track 1, by start time) and one request
 * (`putAfter` / `takeOff` / `move`), and returns the NEW order. Identity is
 * always `shotIndex`, never array position. The pure helpers above do the
 * actual work; this only names the requests in one vocabulary so a new door
 * cannot invent its own.
 *
 * `mode` is REQUIRED and typed — a missing/unknown mode is refused rather than
 * silently treated as a no-op, so a wiring mistake is LOUD (house law). The
 * caller turns `{ ok:false }` into a toast / an AD `ok:false` message.
 */

/** A request to change the timeline order — the ONE vocabulary every door speaks. */
export type TimelineOrderRequest =
    /** A gold cable A → B: B now plays right after A. `entry` is REQUIRED when the
     *  target is not yet on the timeline — it is the shot record to insert (dropping
     *  a clip). The panel passes the shot it owns; a caller with only indices omits it
     *  and an off-timeline target is then refused loudly. */
    | { mode: 'putAfter'; from: number; to: number; entry?: { shotIndex: number } | number }
    /** Take a shot OFF the timeline (only after the user confirmed). */
    | { mode: 'takeOff'; shot: number }
    /** Move the shot currently at `fromIndex` to `toIndex`. */
    | { mode: 'move'; fromIndex: number; toIndex: number };

export interface TimelineOrderResult<T> {
    ok: boolean;
    /** The new order — the SAME array reference when nothing changed. */
    order: T[];
    /** Why it didn't change, in the user's words (empty when ok). */
    reason?: string;
}

/**
 * THE ONE timeline-order door. Both the timeline/canvas and the AD call this;
 * neither re-implements the move. See the block comment above for the contract.
 */
export function applyTimelineRequest<T extends { shotIndex: number }>(
    prev: T[],
    req: TimelineOrderRequest,
): TimelineOrderResult<T>;
export function applyTimelineRequest(
    prev: number[],
    req: TimelineOrderRequest,
): TimelineOrderResult<number>;
export function applyTimelineRequest(
    prev: (number | { shotIndex: number })[],
    req: TimelineOrderRequest,
): TimelineOrderResult<number | { shotIndex: number }> {
    type El = number | { shotIndex: number };
    const key = (el: El) => (typeof el === 'number' ? el : el.shotIndex);
    const has = (i: number) => prev.some(s => key(s) === i);
    // The pure helpers above are typed for ONE shape each; this body is written
    // once over the union and both shapes go through `key()` for identity, so
    // the reorder rule lives in ONE place (never a second copy per shape).
    const refs = prev as unknown as { shotIndex: number }[];
    switch (req.mode) {
        case 'putAfter': {
            if (req.from === req.to) {
                return { ok: false, order: prev, reason: 'A shot cannot follow itself.' };
            }
            if (!has(req.from)) {
                // The SOURCE must be on the timeline — nothing to follow otherwise.
                return { ok: false, order: prev, reason: 'A gold cable starts from a shot that’s on the timeline — that shot isn’t.' };
            }
            if (!has(req.to)) {
                // t_fe4e1d17 DROPPING A CLIP: the TARGET may be OFF the timeline. Drawing a gold
                // cable to a card that isn't on it is how that shot GETS on it — the target lands
                // right after the source. The caller hands in the entry to insert (the panel passes
                // the shot record it owns); without one the request is refused, never a silent drop.
                if (req.entry === undefined) {
                    return { ok: false, order: prev, reason: 'That shot isn’t on the timeline.' };
                }
                const order = applyPutAfter(
                    refs,
                    req.from,
                    req.to,
                    req.entry as { shotIndex: number },
                ) as unknown as El[];
                return { ok: order !== prev, order, reason: order === prev ? 'That cable changes nothing.' : undefined };
            }
            const order = applyPutAfter(refs, req.from, req.to) as unknown as El[];
            return { ok: order !== prev, order, reason: order === prev ? 'That shot is already right there.' : undefined };
        }
        case 'takeOff': {
            if (!has(req.shot)) {
                return { ok: false, order: prev, reason: 'That shot is not on the timeline.' };
            }
            return { ok: true, order: applyTakeOff(refs, req.shot) as unknown as El[] };
        }
        case 'move': {
            const { fromIndex, toIndex } = req;
            if (fromIndex < 0 || fromIndex >= prev.length || fromIndex === toIndex) {
                return { ok: false, order: prev, reason: 'That move changes nothing.' };
            }
            const order = applyTimelineMove(refs, fromIndex, toIndex) as unknown as El[];
            return { ok: order !== prev, order, reason: order === prev ? 'That move changes nothing.' : undefined };
        }
        default: {
            // Exhaustive: an unknown mode is a programming error, never a silent no-op.
            const never: never = req;
            return { ok: false, order: prev, reason: `Unknown timeline change: ${JSON.stringify(never)}` };
        }
    }
}

/* ── #67v2 migration payload — localStorage-era wiring rewritten as v2
 * (identity-keyed) store wiring. The caller decides WHETHER to migrate
 * (needsMigration && savedPositions) and does the store write; this builds
 * the payload. ── */
export function buildMigrationWiring(
    savedPositions: Record<string, { x: number; y: number }>,
    savedExtras: SavedExtra[] | null,
    savedEdges: SavedEdgeRecord[] | null,
    idxToRow: Map<string, string>,
): CanvasWiring {
    const cleanExtras = (savedExtras || [])
        .filter(extra => extra.type !== 'sceneAudioNode')
        .map(extra => {
            const cleanData: Record<string, unknown> = {};
            for (const [k, v] of Object.entries(extra.data || {})) {
                if (typeof v !== 'function' && k !== 'croppedDataUrl') cleanData[k] = v;
            }
            return { id: extra.id, type: extra.type, position: extra.position, data: cleanData };
        });
    const cleanEdges = (savedEdges || [])
        .filter(e => !e.id.startsWith('edge-seq-'))
        .map(e => ({
            id: e.id,
            // #51b: persist by permanent identity
            source: toPersistedId(e.source, idxToRow),
            target: toPersistedId(e.target, idxToRow),
            sourceHandle: e.sourceHandle || undefined,
            targetHandle: e.targetHandle || undefined,
            type: e.type,
            // t_b84138da: keep the picture wire's role (`data.frame`) across the migration —
            // it is what draws the 1st/last/extra label once every wire lives on `pictures`.
            ...(e.data ? { data: e.data } : {}),
        }));
    const identityPositions: Record<string, { x: number; y: number }> = {};
    for (const [k, v] of Object.entries(savedPositions)) {
        identityPositions[toPersistedId(k, idxToRow)] = v;
    }
    return {
        version: 2,
        positions: identityPositions,
        extras: cleanExtras,
        edges: cleanEdges,
    };
}

/* ── #67v2 / #51b: Debounced-autosave payload builder. ──
 * Builds the minimal persisted schema from live canvas state, keyed by
 * PERMANENT identity (shotrow-{id}), functions stripped. The autosave
 * effect in MuybridgeNodeGraph keeps the debounce, the restore-done gate,
 * and the NO-CLOBBER rule — this only builds what would be written. */
export function buildAutosaveWiring(
    nodes: Node[],
    edges: Edge[],
    orderedShots: Array<{ shotIndex: number; shotRowId?: string }>,
): { positions: Record<string, { x: number; y: number }>; extras: SavedExtra[]; edges: SavedEdgeRecord[] } {
    // #51b: persist by PERMANENT identity (shotrow-{id}), not position
    const idxToRow = new Map<string, string>();
    for (const s of orderedShots) {
        if (s.shotRowId) idxToRow.set(`shot-${s.shotIndex}`, `${SHOTROW_ID_PREFIX}${s.shotRowId}`);
    }

    const positions: Record<string, { x: number; y: number }> = {};
    const extras: Array<{ id: string; type: string; position: { x: number; y: number }; data: Record<string, unknown> }> = [];

    for (const node of nodes) {
        positions[toPersistedId(node.id, idxToRow)] = { ...node.position };
        // Save extra nodes (not shot cards — those are rebuilt from props)
        if (node.type && !node.id.startsWith('shot-') && node.type !== 'segmentNode') {
            const cleanData: Record<string, unknown> = {};
            for (const [k, v] of Object.entries(node.data as Record<string, unknown>)) {
                // Strip functions (rehydrated on load) and legacy croppedDataUrl
                // (giant base64 — replaced by croppedMediaKey + media-store blob)
                if (typeof v !== 'function' && k !== 'croppedDataUrl') cleanData[k] = v;
            }
            extras.push({
                id: node.id,
                type: node.type,
                position: { ...node.position },
                data: cleanData,
            });
        }
    }

    // Strip sequence edges (auto-rebuilt)
    const persistEdges = edges
        .filter(e => !e.id.startsWith('edge-seq-'))
        .map(e => ({
            id: e.id,
            // #51b: endpoints by permanent identity
            source: toPersistedId(e.source, idxToRow),
            target: toPersistedId(e.target, idxToRow),
            sourceHandle: e.sourceHandle || undefined,
            targetHandle: e.targetHandle || undefined,
            type: e.type,
            // t_b84138da: a picture wire's role (`data.frame`) must survive the save, or the
            // 1st/last/extra label is lost on the next load. Only the small `frame` field —
            // never pathOptions/markerEnd (rebuilt by dressEdge, not wiring state).
            ...(e.data && typeof (e.data as Record<string, unknown>).frame === 'string'
                ? { data: { frame: (e.data as Record<string, unknown>).frame } }
                : {}),
        }));

    return { positions, extras, edges: persistEdges };
}

/* ══════════════════════════════════════════════════════════════════════════
 * t_fe4e1d17 / t_47f7310f — THE STORYBOARD STOPS AT THE STORYBOARD.
 *
 * Owner: "that sequence needs to stop at the story board and not carry into
 * the muybridge — that way the muybridge is free to rearrange the cards."
 *
 * The Muybridge's order is the GOLD CABLE (clips on a timeline), and it is
 * the Muybridge's own: saved in the project, restored on load. The Storyboard
 * may only ADD a new shot (appended at the END, off the timeline — no gold
 * until a clip lands) or REMOVE a deleted one. It may NEVER reorder.
 * ══════════════════════════════════════════════════════════════════════════ */

/** A storyboard/muybridge shot entry as the order helpers see it. `shotIndex`
 *  is only ever a LEGACY identity for an entry with no `shotRowId` (sequence
 *  sub-shots key `shotIndex * 100 + si` and carry no row id). */
export interface OrderShot {
    shotIndex: number;
    shotRowId?: string;
    approvedImageUrl?: string;
    shotLabel?: string;
    cdnUrl?: string;
    versionLetter?: string;
}

/**
 * The identity of one order entry: the canonical ShotRow id when the shot has
 * one, else a `legacy:{shotIndex}` tag. NEVER the array position.
 */
export function shotIdentity(shot: OrderShot): string {
    return shot.shotRowId ? `${SHOTROW_ID_PREFIX}${shot.shotRowId}` : `legacy:${shot.shotIndex}`;
}

/**
 * STORYBOARD → MUYBRIDGE, the ONE sync rule (t_fe4e1d17).
 *
 * Only two things may happen here:
 *   · a shot REMOVED from the storyboard disappears from the Muybridge;
 *   · a NEW shot is APPENDED AT THE END (off the timeline: a freshly added shot
 *     has no clip, so it draws no gold cable — same rule as t_40cabfd0).
 * The picture / label / CDN url of a surviving shot are patched BY IDENTITY
 * (`shotRowId`), never by array position — `approvedShots[i]` is a bug.
 *
 * A reorder in the storyboard is therefore a NO-OP on the Muybridge order.
 * Pure: returns `prev` itself (same reference) when nothing changed, so an
 * effect that compares references never churns.
 */
export function mergeStoryboardShots<T extends OrderShot>(
    prev: ReadonlyArray<T>,
    approved: ReadonlyArray<OrderShot>,
): T[] {
    const byId = new Map<string, OrderShot>();
    for (const a of approved) byId.set(shotIdentity(a), a);

    let changed = false;
    const next: T[] = [];

    // 1) Keep every entry still in the storyboard, patching its picture data by id.
    const seen = new Set<string>();
    for (const p of prev) {
        const id = shotIdentity(p);
        const fresh = byId.get(id);
        if (!fresh) { changed = true; continue; }   // deleted in the storyboard → gone here
        seen.add(id);
        if (
            p.approvedImageUrl !== fresh.approvedImageUrl ||
            p.shotLabel !== fresh.shotLabel ||
            p.cdnUrl !== fresh.cdnUrl ||
            p.versionLetter !== fresh.versionLetter
        ) {
            changed = true;
            next.push({
                ...p,
                approvedImageUrl: fresh.approvedImageUrl ?? p.approvedImageUrl,
                shotLabel: fresh.shotLabel ?? p.shotLabel,
                cdnUrl: fresh.cdnUrl,
                versionLetter: fresh.versionLetter ?? p.versionLetter,
            });
        } else {
            next.push(p);
        }
    }

    // 2) APPEND the new storyboard shots at the END, in storyboard order.
    for (const a of approved) {
        const id = shotIdentity(a);
        if (seen.has(id)) continue;
        next.push({ ...(a as T) });
        changed = true;
    }

    return changed ? next : (prev as unknown as T[]);
}

/**
 * The Muybridge's OWN order, as the ids the project persists: `shotrow-{id}`
 * for a shot with a ShotRow, `shot-{idx}` for a legacy shot (and sequence
 * sub-shots). This is what lands in `CanvasWiring.shotOrder`.
 */
export function persistShotOrder(orderedShots: ReadonlyArray<OrderShot>): string[] {
    return orderedShots.map(s => (s.shotRowId ? `${SHOTROW_ID_PREFIX}${s.shotRowId}` : `shot-${s.shotIndex}`));
}

/**
 * RESTORE the Muybridge's own order. Given the saved id list, the live shots
 * and the translation map (`shotrow-{id}` → runtime `shot-…`), return the live
 * shot ids in the SAVED order:
 *   · an id whose shot no longer exists is dropped;
 *   · a live shot the save never named (added since) is APPENDED at the end,
 *     in its current relative order — never inserted mid-timeline.
 * Returns null when there is nothing to restore (no saved order) — the caller
 * then seeds ONCE from the storyboard.
 */
export function readSavedShotOrder(
    saved: ReadonlyArray<string> | null | undefined,
    liveRuntimeIds: ReadonlyArray<string>,
): string[] | null {
    if (!saved || saved.length === 0) return null;
    const live = new Set(liveRuntimeIds);
    const out: string[] = [];
    const taken = new Set<string>();
    for (const id of saved) {
        // A saved id may be an identity id (`shotrow-…`) while the live list is
        // already runtime — the caller may pass either; accept both shapes.
        if (!live.has(id)) continue;
        if (taken.has(id)) continue;
        taken.add(id);
        out.push(id);
    }
    for (const id of liveRuntimeIds) if (!taken.has(id)) out.push(id);
    return out;
}

/**
 * ONE-TIME MIGRATION of an old positional save (`shot-{index}`) onto today's
 * identity ids. `idxToRow` maps runtime `shot-{idx}` → `shotrow-{rowId}` (the
 * same map the persistence boundary already builds). Applied to a saved
 * position record, a saved edge, or a saved order list. Ids with no mapping
 * pass through untouched — a legacy shot keeps its `shot-{idx}` id.
 */
export function migrateLegacyShotIds(
    ids: ReadonlyArray<string>,
    idxToRow: ReadonlyMap<string, string>,
): string[] {
    return ids.map(id => toPersistedId(id, idxToRow));
}

/* ── GROUPS REMEMBER CARDS BY ID (house law: identity by id, never array position) ──
 * A picture card's runtime id is `shot-{index}` (a list position); a group SAVES each member by
 * its lasting id (`shotrow-{rowId}`; segment/other card ids are already lasting) and turns it back
 * into today's card on load. Proof: `src/__tests__/muybridge-group-ids.test.ts`. */

/** Save: every member by its lasting id. */
export function persistGroupMembers(ids: ReadonlyArray<string>, idxToRow: ReadonlyMap<string, string>): string[] {
    return ids.map(id => toPersistedId(id, idxToRow));
}

/**
 * Load: saved members → today's card ids. `dropped` = members that can't be matched for sure
 * (the caller says so in a toast — never a wrong card silently attached).
 *  - `shotrow-…` → today's card for that picture; gone → dropped.
 *  - an OLD positional `shot-N` (saved before groups kept ids): kept when it's unambiguous —
 *    today's shot-N has no lasting id (shot-N IS its id), or today's shot-N card's saved spot
 *    lies inside the group's frame — else dropped (the pictures may have been reordered since).
 *  - any other id (segment-…, tool cards) passes through.
 */
export function restoreGroupMembers(
    ids: ReadonlyArray<string>,
    maps: {
        rowToIdx: ReadonlyMap<string, string>;
        idxToRow: ReadonlyMap<string, string>;
        liveShotIds: ReadonlySet<string>;
        positions: Readonly<Record<string, { x: number; y: number }>> | null;
        frame: { x: number; y: number; w: number; h: number };
    },
): { ids: string[]; dropped: number } {
    const out: string[] = [];
    let dropped = 0;
    const inFrame = (p?: { x: number; y: number }) => !!p
        && p.x >= maps.frame.x && p.x <= maps.frame.x + maps.frame.w
        && p.y >= maps.frame.y && p.y <= maps.frame.y + maps.frame.h;
    for (const id of ids) {
        let rt: string | null = id;
        if (id.startsWith(SHOTROW_ID_PREFIX)) rt = maps.rowToIdx.get(id) ?? null;
        else if (/^shot-\d+$/.test(id)) {
            if (!maps.liveShotIds.has(id)) rt = null;
            else if (maps.idxToRow.has(id) && !inFrame(maps.positions?.[id])) rt = null;
        }
        if (rt && !out.includes(rt)) out.push(rt);
        else if (!rt) dropped++;
    }
    return { ids: out, dropped };
}

/**
 * A group saved COLLAPSED comes back collapsed: its cards hidden and its outside cables on the
 * chip (the same reroute the collapse toggle does — original ends kept in `__grpReroute`).
 */
export function collapseGroupsOnLoad<N extends { id: string; type?: string; hidden?: boolean; data: Record<string, unknown> }, E extends { source: string; target: string; sourceHandle?: string | null; targetHandle?: string | null; data?: Record<string, unknown> }>(
    nodes: N[], edges: E[],
): { nodes: N[]; edges: E[] } {
    const owner = new Map<string, string>();
    for (const g of nodes) {
        if (g.type !== 'groupNode' || !g.data.collapsed) continue;
        for (const c of (g.data.childNodeIds as string[] | undefined) ?? []) owner.set(c, g.id);
    }
    if (!owner.size) return { nodes, edges };
    // ponytail: same reroute as buildOnToggleCollapse (MuybridgeNodeGraph.tsx) — kept separate, the toggle isn't refactored without the owner's OK.
    return {
        nodes: nodes.map(n => owner.has(n.id) ? { ...n, hidden: true } : n),
        edges: edges.map(e => {
            const gs = owner.get(e.source), gt = owner.get(e.target);
            if (gs && gs !== gt) return { ...e, source: gs, sourceHandle: 'group-source', data: { ...(e.data ?? {}), __grpReroute: { source: e.source, sourceHandle: e.sourceHandle } } };
            if (gt && gt !== gs) return { ...e, target: gt, targetHandle: 'group-target', data: { ...(e.data ?? {}), __grpReroute: { target: e.target, targetHandle: e.targetHandle } } };
            return e;
        }),
    };
}

/** Save: a cable rerouted onto a collapsed group's chip is saved by its REAL ends (the chip is
 *  rebuilt on load by `collapseGroupsOnLoad`) — or a reload would leave it stuck on the chip. */
export function unrerouteForSave<E extends { source: string; target: string; sourceHandle?: string | null; targetHandle?: string | null; data?: unknown }>(e: E): E {
    const rr = (e.data as { __grpReroute?: { source?: string; sourceHandle?: string | null; target?: string; targetHandle?: string | null } } | undefined)?.__grpReroute;
    if (!rr) return e;
    return {
        ...e,
        ...(rr.source !== undefined ? { source: rr.source, sourceHandle: rr.sourceHandle ?? undefined } : {}),
        ...(rr.target !== undefined ? { target: rr.target, targetHandle: rr.targetHandle ?? undefined } : {}),
    };
}

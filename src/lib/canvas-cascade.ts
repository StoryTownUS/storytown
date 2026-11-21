/* ═══════════════════════════════════════════════════════════════
   Canvas "Arrange" — CASCADE by the wires (2026-10-18).
   Alejandro: "if something feeds something it should have a cascade effect, not stacking them … organizing what
   is connected in a manner that it feels coherent."

   Each shot is a BLOCK. The cards that feed it (picture → first, picture → last, Prompt, Emotion, FX…) sit in a
   column to its LEFT; whatever feeds THOSE sits one column further left, and so on — so every wire runs left → right.
   Inside a column the cards keep the order of the inputs they plug into (first, last, direction, emotion, fx),
   so wires don't cross. Blocks are laid out in timeline order as ONE Row (t_b894cf47 —
   Grid and Storyboard were removed; they made a mess of the canvas).
   Pure — no React — so it is tested on its own (src/__tests__/canvas-cascade.test.ts).
   ═══════════════════════════════════════════════════════════════ */

export interface CNode { id: string; type?: string; w: number; h: number }
export interface CEdge { source: string; target: string; targetHandle?: string | null }
/** Arrange has TWO layouts (t_efbbfdf1): `'row'` (timeline order, the default) and `'column'`
 *  (the same blocks stacked top→bottom instead of left→right). The canvas gets its card
 *  placement from planRowLayout() in muybridge-row-layout.ts; this `mode` exists so saved
 *  callers and the orientation plumbing agree on one vocabulary. */
export interface CascadeOpts { mode: 'row' | 'column'; minShotW: number; minShotH: number; colGap: number; rowGap: number; blockGapX: number; blockGapY: number }
export interface CascadeResult { pos: Map<string, { x: number; y: number }>; claimed: Set<string>; maxX: number; maxY: number }

const PORT_RANK: Array<[string, number]> = [
    ['first', 0], ['start', 0], ['image', 0], ['last', 1], ['end', 1], ['prompt', 2], ['direction', 2],
    ['emotion', 3], ['fx', 4],
];
const rankOf = (h?: string | null) => {
    const k = (h ?? '').toLowerCase();
    for (const [p, r] of PORT_RANK) if (k.includes(p)) return r;
    return 9;
};

export function cascadeLayout(shots: CNode[], nodes: CNode[], edges: CEdge[], o: CascadeOpts): CascadeResult {
    const shotIds = new Set(shots.map(n => n.id));
    const byId = new Map(nodes.map(n => [n.id, n]));
    const claimed = new Set<string>();
    const feedable = (n?: CNode) => !!n && n.type !== 'stickyNote' && n.type !== 'groupNode';

    type Block = { shot: CNode; cols: CNode[][]; w: number; h: number; shotW: number; shotH: number };
    const blocks: Block[] = shots.map(shot => {
        const cols: CNode[][] = [];
        let frontier = [shot.id];
        for (let depth = 0; depth < 6 && frontier.length; depth++) {
            const ins = edges
                .filter(e => frontier.includes(e.target) && !shotIds.has(e.source) && !claimed.has(e.source))
                .sort((x, y) => frontier.indexOf(x.target) - frontier.indexOf(y.target) || rankOf(x.targetHandle) - rankOf(y.targetHandle));
            const col: CNode[] = [];
            for (const e of ins) {
                const n = byId.get(e.source);
                if (!feedable(n) || claimed.has(e.source)) continue;
                claimed.add(e.source);
                col.push(n!);
            }
            if (!col.length) break;
            cols.push(col);
            frontier = col.map(n => n.id);
        }
        const shotW = Math.max(shot.w, o.minShotW), shotH = Math.max(shot.h, o.minShotH);
        const colH = cols.map(c => c.reduce((t, n) => t + n.h, 0) + o.rowGap * Math.max(0, c.length - 1));
        const feedW = cols.reduce((t, c) => t + Math.max(...c.map(n => n.w)) + o.colGap, 0);
        return { shot, cols, w: feedW + shotW, h: Math.max(shotH, ...colH), shotW, shotH };
    });

    const pos = new Map<string, { x: number; y: number }>();
    const place = (bl: Block, bx: number, by: number) => {
        const feedW = bl.w - bl.shotW;
        pos.set(bl.shot.id, { x: bx + feedW, y: by + (bl.h - bl.shotH) / 2 });
        let colRight = bx + feedW - o.colGap;   // column 0 sits right next to the shot; deeper feeders step left
        for (const col of bl.cols) {
            const cw = Math.max(...col.map(n => n.w));
            const total = col.reduce((t, n) => t + n.h, 0) + o.rowGap * (col.length - 1);
            let y = by + (bl.h - total) / 2;
            for (const n of col) {
                pos.set(n.id, { x: colRight - n.w, y });   // right-aligned: every wire leaves from the same edge
                y += n.h + o.rowGap;
            }
            colRight -= cw + o.colGap;
        }
    };

    // TWO layouts only (t_efbbfdf1) — no Grid, no Storyboard, ever.
    //   'row'    → blocks left→right in timeline order (t_b894cf47; the default).
    //   'column' → the same blocks stacked top→bottom in timeline order (transpose).
    // Block contents (picture + its feeders) never change, so a block never overlaps another.
    let maxX = 0, maxY = 0;
    if (o.mode === 'column') {
        let y0 = 0;
        for (const bl of blocks) {
            place(bl, 0, y0);
            maxX = Math.max(maxX, bl.w);
            y0 += bl.h + o.blockGapY;
        }
        maxY = y0;
    } else {
        let x0 = 0;
        for (const bl of blocks) {
            place(bl, x0, 0);   // one row: blocks step right, never overlap
            x0 += bl.w + o.blockGapX;
            maxX = x0;
            maxY = Math.max(maxY, bl.h);
        }
    }
    return { pos, claimed, maxX, maxY };
}

/* ── Picture→segment grouping for Arrange (2026-10-20) ──
   Segments WITH a wired source picture stack under that source card;
   segments WITHOUT a picture keep the film row. Pure — no React. */
export interface SegGroup {
    /** segment node id → source shot node id */
    wired: Map<string, string>;
    /** segment node ids with no picture */
    unwiredIds: Set<string>;
}

export function groupSegmentsByPicture(
    segmentNodes: ReadonlyArray<{ id: string; type: string }>,
    picEdges: ReadonlyArray<{ source: string; target: string }>,
    shotNodeIds: Set<string>,
): SegGroup {
    const wired = new Map<string, string>();
    const unwiredIds = new Set<string>();

    // Only consider auto-picture edges (image-out → first) that point to a shot card
    const segToSource = new Map<string, string>();
    for (const e of picEdges) {
        if (shotNodeIds.has(e.source)) {
            segToSource.set(e.target, e.source);
        }
    }

    for (const n of segmentNodes) {
        if (n.type !== 'segmentNode') continue;
        const source = segToSource.get(n.id);
        if (source) {
            wired.set(n.id, source);
        } else {
            unwiredIds.add(n.id);
        }
    }

    return { wired, unwiredIds };
}

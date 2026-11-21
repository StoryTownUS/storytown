// t_36753f91 — the MIXED-CANVAS acceptance test for Arrange → Fan. Axon's live check on
// /muybridge (Margaux, Sequence tab, 27 nodes) failed three ways; this file is the oracle.
//
// The real canvas is NOT "a shot and its feeders". It is:
//   • a STORYBOARD ROW of shot-N cards (shot-3 … shot-17) that feed nothing yet;
//   • the Muybridge segment cards, each with its own column of picture feeders wired in
//     (`image-out → pictures|first|last|more` — the `picwire-*` edges);
//   • a loose picture that feeds nothing at all.
//
// The three live failures:
//   1. The feeders were dropped INTO the storyboard shot row — same y as shot-N, interleaved,
//      partly covering them. Feeders must sit in their OWN band ABOVE their OWN segment,
//      CLEAR of the storyboard row's y band.
//   2. It was still a FLAT row. Fan must be a soft ARC: the MIDDLE feeder highest (closest to
//      its shot), neighbours swinging out AND DOWN symmetrically.
//   3. Two overlaps (segment × import-pic). ZERO allowed, counting the storyboard shot-N cards.
//   4. A picture that feeds nothing must NOT be moved into a segment block's band.
//
// The plan stacks the canvas in TWO BANDS: the STORYBOARD band (every picture that feeds
// nothing — the shot-N row AND the loose picture) at the top, and the ARRANGED band (each
// segment + its feeders) BELOW it. A feeder can therefore never share the storyboard row's y.
import { describe, it, expect } from 'vitest';
import { planRowLayout, type RowCard } from '@/components/vpb/muybridge-row-layout';

const o = { cardW: 480, cardH: 380, gapX: 120, gapY: 140 };
const fan = { ...o, orientation: 'fan' as const };

/** Where the storyboard row already sits on the live canvas (Arrange leaves it there). */
const STORYBOARD_Y = 120;
const opts = { ...fan, storyboardY: STORYBOARD_Y };

const FEEDERS_A = ['shot-a1', 'shot-a2', 'shot-a3'];
const FEEDERS_B = ['shot-b1', 'shot-b2'];
const STORYBOARD = Array.from({ length: 15 }, (_, i) => `shot-${i + 3}`);
const LOOSE = 'shot-loose';

type Placed = { id: string; x: number; y: number; w: number; h: number };

function rects(cards: RowCard[], pos: Map<string, { x: number; y: number }>): Placed[] {
    return cards.filter(c => pos.has(c.id)).map(c => ({
        id: c.id, x: pos.get(c.id)!.x, y: pos.get(c.id)!.y,
        w: c.w && c.w > 0 ? c.w : o.cardW,
        h: c.h && c.h > 0 ? c.h : o.cardH,
    }));
}

const overlaps = (rs: Placed[]): string[] => {
    const hits: string[] = [];
    for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
        const A = rs[i], B = rs[j];
        if (A.x < B.x + B.w && B.x < A.x + A.w && A.y < B.y + B.h && B.y < A.y + A.h)
            hits.push(`${A.id}×${B.id}`);
    }
    return hits;
};

/** The live canvas: the storyboard row + a loose picture (both feed nothing), and two segment
 *  blocks with their feeders (head `feedsFromPicture` + the rest in `stills`). */
function mixedCanvas(): RowCard[] {
    const cards: RowCard[] = [];
    STORYBOARD.forEach((id, i) => cards.push({ id, kind: 'picture', start: Infinity, order: i }));
    cards.push({ id: LOOSE, kind: 'picture', start: Infinity, order: STORYBOARD.length });
    cards.push({ id: 'segment-a', kind: 'segment', start: 10, feedsFromPicture: 'shot-a1', stills: ['shot-a2', 'shot-a3'] });
    for (const i of [1, 2, 3]) cards.push({ id: `shot-a${i}`, kind: 'picture', start: Infinity, order: 100 + i });
    cards.push({ id: 'segment-b', kind: 'segment', start: 20, feedsFromPicture: 'shot-b1', stills: ['shot-b2'] });
    for (const i of [1, 2]) cards.push({ id: `shot-b${i}`, kind: 'picture', start: Infinity, order: 200 + i });
    return cards;
}

describe('Arrange → Fan on a REAL mixed canvas (t_36753f91)', () => {
    const cards = mixedCanvas();
    const { pos } = planRowLayout(cards, opts);

    it('places every card (nothing dropped)', () => {
        for (const c of cards) expect(pos.has(c.id)).toBe(true);
    });

    it('1. every feeder sits ABOVE its own segment (y < the segment’s y)', () => {
        const segA = pos.get('segment-a')!, segB = pos.get('segment-b')!;
        for (const id of FEEDERS_A) expect(pos.get(id)!.y).toBeLessThan(segA.y);
        for (const id of FEEDERS_B) expect(pos.get(id)!.y).toBeLessThan(segB.y);
    });

    it('1b. NO feeder is in the storyboard shot row’s y band', () => {
        const bandTop = STORYBOARD_Y;
        const bandBottom = Math.max(...STORYBOARD.map(id => pos.get(id)!.y + o.cardH));
        const trespassers = [...FEEDERS_A, ...FEEDERS_B].filter(id => {
            const p = pos.get(id)!;
            return p.y < bandBottom && bandTop < p.y + o.cardH;   // y bands intersect
        });
        expect(trespassers).toEqual([]);
    });

    it('1c. the feeders sit BELOW the whole storyboard band', () => {
        const bandBottom = Math.max(...STORYBOARD.map(id => pos.get(id)!.y + o.cardH));
        for (const id of [...FEEDERS_A, ...FEEDERS_B])
            expect(pos.get(id)!.y).toBeGreaterThanOrEqual(bandBottom);
    });

    it('1d. the storyboard row keeps its own band (y = the live position, one flat row)', () => {
        for (const id of STORYBOARD) expect(pos.get(id)!.y).toBe(STORYBOARD_Y);
        // one flat row, left → right, in storyboard order
        const xs = STORYBOARD.map(id => pos.get(id)!.x);
        expect(xs).toEqual([...xs].sort((a, b) => a - b));
    });

    it('2. the feeders ride a soft ARC: the MIDDLE is highest, neighbours out and down', () => {
        const ys = FEEDERS_A.map(id => pos.get(id)!.y);
        const [left, mid, right] = ys;
        expect(mid).toBeLessThan(left);        // middle rises ABOVE the left neighbour
        expect(mid).toBeLessThan(right);       // …and above the right one
        expect(left).toBeCloseTo(right, 6);    // the outer pair is symmetric
    });

    it('2b. the arc is SYMMETRIC about the segment’s centre line', () => {
        const segA = pos.get('segment-a')!;
        const centre = segA.x + o.cardW / 2;
        const centres = FEEDERS_A.map(id => pos.get(id)!.x + o.cardW / 2).sort((a, b) => a - b);
        expect(centres[1]).toBeCloseTo(centre, 6);                       // middle centred
        expect(centre - centres[0]).toBeCloseTo(centres[2] - centre, 6); // outer pair mirrors
    });

    it('3. ZERO overlaps across the WHOLE canvas (the storyboard row included)', () => {
        expect(overlaps(rects(cards, pos))).toEqual([]);
    });

    it('4. the loose picture sits in the storyboard band, NOT in a segment block’s band', () => {
        const loose = pos.get(LOOSE)!;
        // it shares the storyboard row's y (the band of pictures that feed nothing)…
        expect(loose.y).toBe(STORYBOARD_Y);
        // …and it is clear of every arranged card's y band
        for (const id of [...FEEDERS_A, ...FEEDERS_B, 'segment-a', 'segment-b']) {
            const p = pos.get(id)!;
            expect(loose.y < p.y + o.cardH && p.y < loose.y + o.cardH).toBe(false);
        }
    });
});

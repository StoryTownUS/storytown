// 2026-10-25 — Arrange has FOUR layouts (owner t_77f9784f): Timeline (default), Grid, Stack, Fan.
//              Timeline was called 'row' once ('row' still reads back as 'timeline'); Column was
//              retired and Stack replaced it; Grid and Storyboard were retired once and Grid is
//              LIVE again as its own preset.
// Every orientation builds the SAME blocks (which cards belong to which picture, and the
// block order on the timeline); ONLY the positions INSIDE a block differ.
// ROW:   a row of columns in timeline order; a picture sits directly ABOVE the video(s) it
//        feeds; two videos for one picture sit side by side (never a third row).
// STACK: the same blocks, but a picture's videos are piled like solitaire — each card DOWN
//        by STACK_STEP (≈ its title strip), the last one fully visible at the bottom, and
//        later cards get a higher zIndex so their strips show. `z` carries that draw order.
// FAN:   the same blocks, but a picture's videos spread SIDE BY SIDE under the picture in one
//        uniform step sized by the WIDEST neighbouring pair + FAN_MIN_GAP (≥40px), each drawn
//        at its OWN measured centre so a 3:4 still and a 16:9 video never overlap; the arc's
//        gentle tilt rides FAN_STEP_DEG per LEVEL (level-only lift, ownH caps it). No rotation
//        — a rotated node would drag its cables.
// In all three: nothing overlaps, and identity is node id, never array position.
// Pictures with NOTHING on the timeline keep the STORYBOARD order they were made in
// (`RowCard.order`) — never the text order of their ids.
import { describe, it, expect } from 'vitest';
import {
    planRowLayout, pictureForSegment, STACK_STEP, FAN_STEP_DEG, FAN_MIN_GAP, FAN_LEVEL_RISE,
    type RowCard,
} from '@/components/vpb/muybridge-row-layout';

const o = { cardW: 480, cardH: 380, gapX: 120, gapY: 140 };
const stack = { ...o, orientation: 'stack' as const };
const fan = { ...o, orientation: 'fan' as const };
const seg = (id: string, start: number, feedsFromPicture?: string): RowCard =>
    ({ id, kind: 'segment', start, feedsFromPicture });
const pic = (id: string, start = Infinity, order?: number): RowCard =>
    ({ id, kind: 'picture', start, order });

/** Do any two placed cards overlap? */
function anyOverlap(pos: Map<string, { x: number; y: number }>, ids: string[]): boolean {
    const r = ids.filter(id => pos.has(id)).map(id => ({ ...pos.get(id)!, id }));
    for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
        const A = r[i], B = r[j];
        if (A.x < B.x + o.cardW && B.x < A.x + o.cardW && A.y < B.y + o.cardH && B.y < A.y + o.cardH) return true;
    }
    return false;
}

/** The 12-picture case from the owner: shot-0 … shot-11, nothing on the timeline. */
const storyboard12: RowCard[] = Array.from({ length: 12 }, (_, i) => pic(`shot-${i}`, Infinity, i));

describe('planRowLayout — ROW (the default)', () => {
    it('places video cards left → right in timeline order (sorted by canvas x === sorted by start)', () => {
        // deliberately given out of order, so the function — not the array — decides
        const cards = [seg('s3', 30), seg('s1', 10), seg('s2', 20)];
        const { pos } = planRowLayout(cards, o);
        const byX = [...cards].sort((a, b) => pos.get(a.id)!.x - pos.get(b.id)!.x).map(c => c.id);
        const byStart = [...cards].sort((a, b) => a.start - b.start).map(c => c.id);
        expect(byX).toEqual(byStart);
        expect(byX).toEqual(['s1', 's2', 's3']);
    });

    it('one picture → two videos: the picture is ABOVE, and its videos sit side by side in one row', () => {
        const cards = [pic('p1'), seg('v1', 10, 'p1'), seg('v2', 20, 'p1')];
        const { pos } = planRowLayout(cards, o);
        const P = pos.get('p1')!, V1 = pos.get('v1')!, V2 = pos.get('v2')!;
        expect(P.y).toBeLessThan(V1.y);              // above
        expect(P.y).toBeLessThan(V2.y);
        expect(V1.y).toBe(V2.y);                     // same row — no third-row stacking
        expect(V1.x).not.toBe(V2.x);
        // t_b84138da: the block is centred on its own footprint, so the picture (the only
        // feeder here) sits over the MIDDLE of its two videos, not over the left one.
        const midX = (Math.min(V1.x, V2.x) + Math.max(V1.x, V2.x) + o.cardW) / 2;
        expect(P.x + o.cardW / 2).toBeCloseTo(midX, 6);
        // timeline order left → right
        expect(V1.x).toBeLessThan(V2.x);
        expect(anyOverlap(pos, ['p1', 'v1', 'v2'])).toBe(false);
    });

    it('drafts / outtakes (nothing on the timeline) trail at the right end, in a row', () => {
        const cards = [seg('v1', 10), { id: 'd1', kind: 'other' as const, start: Infinity },
            { id: 'd2', kind: 'other' as const, start: Infinity }];
        const { pos } = planRowLayout(cards, o);
        expect(pos.get('v1')!.x).toBeLessThan(pos.get('d1')!.x);
        expect(pos.get('d1')!.x).toBeLessThan(pos.get('d2')!.x);
        expect(pos.get('d1')!.y).toBe(pos.get('d2')!.y);   // in a row
    });

    it('two pictures, each feeding a video: pictures sorted by their video’s start order', () => {
        const cards = [pic('pB'), pic('pA'), seg('vA', 10, 'pA'), seg('vB', 20, 'pB')];
        const { pos } = planRowLayout(cards, o);
        expect(pos.get('pA')!.x).toBeLessThan(pos.get('pB')!.x);
        expect(pos.get('vA')!.x).toBeLessThan(pos.get('vB')!.x);
        expect(anyOverlap(pos, ['pA', 'pB', 'vA', 'vB'])).toBe(false);
    });

    it('a picture with no video trails instead of being dropped', () => {
        const cards = [seg('v1', 10), pic('lonely')];
        const { pos } = planRowLayout(cards, o);
        expect(pos.has('lonely')).toBe(true);
        expect(pos.get('lonely')!.x).toBeGreaterThan(pos.get('v1')!.x);
    });

    it('never overlaps: unwired videos + a picture column + trailers', () => {
        const cards = [seg('v1', 10, 'p1'), seg('v2', 20, 'p1'), seg('v3', 30),
            pic('p1'), pic('p2'), { id: 'n1', kind: 'other' as const, start: Infinity }];
        const { pos } = planRowLayout(cards, o);
        expect(anyOverlap(pos, cards.map(c => c.id))).toBe(false);
    });

    it('is the default: no orientation === orientation: "timeline"', () => {
        const cards = [pic('p1'), seg('v1', 10, 'p1'), seg('v2', 20, 'p1')];
        const a = planRowLayout(cards, o).pos;
        const b = planRowLayout(cards, { ...o, orientation: 'timeline' }).pos;
        expect([...a.entries()].sort()).toEqual([...b.entries()].sort());
        // and the retired label 'row' maps to the SAME layout (never a separate one)
        const c = planRowLayout(cards, { ...o, orientation: 'row' }).pos;
        expect([...a.entries()].sort()).toEqual([...c.entries()].sort());
    });

    it('returns an EMPTY z map (Timeline never re-orders the draw stack)', () => {
        const cards = [pic('p1'), seg('v1', 10, 'p1'), seg('v2', 20, 'p1')];
        expect(planRowLayout(cards, o).z.size).toBe(0);
    });

    // Owner 2026-10-21: "Once I arrange in a Row the pictures are mixed. Nothing is on the
    // timeline, so they must be in the order the storyboard made them." On screen this read
    // shot-0, shot-10, shot-11 … shot-18, shot-2, shot-3 — the text order of the ids.
    it('pictures off the timeline keep STORYBOARD order left → right, never text order of ids', () => {
        // Hand them over in the id-text order that used to leak through, so only `order`
        // can produce the storyboard sequence.
        const shuffled = [...storyboard12].sort((a, b) => a.id.localeCompare(b.id));
        expect(shuffled.map(c => c.id).slice(0, 4)).toEqual(['shot-0', 'shot-1', 'shot-10', 'shot-11']);
        const { pos } = planRowLayout(shuffled, o);
        const byX = [...shuffled].sort((a, b) => pos.get(a.id)!.x - pos.get(b.id)!.x).map(c => c.id);
        expect(byX).toEqual(storyboard12.map(c => c.id));          // 0 → 11, storyboard order
        for (let i = 0; i < 11; i++) {                             // x strictly increases 0..11
            expect(pos.get(`shot-${i}`)!.x).toBeLessThan(pos.get(`shot-${i + 1}`)!.x);
        }
        expect(anyOverlap(pos, storyboard12.map(c => c.id))).toBe(false);
    });

    it('without a storyboard order the old behaviour stands (start, then id)', () => {
        const cards = [pic('shot-10'), pic('shot-2')];   // no `order` given
        const { pos } = planRowLayout(cards, o);
        expect(pos.get('shot-10')!.x).toBeLessThan(pos.get('shot-2')!.x);
    });
});

describe('planRowLayout — STACK (solitaire pile)', () => {
    it('piles a picture’s videos DOWN the same x, each one step lower in timeline order', () => {
        // given out of order, so the timeline (not the array) decides the pile
        const cards = [pic('p1'), seg('v3', 30, 'p1'), seg('v1', 10, 'p1'), seg('v2', 20, 'p1')];
        const { pos } = planRowLayout(cards, stack);
        const y1 = pos.get('v1')!.y, y2 = pos.get('v2')!.y, y3 = pos.get('v3')!.y;
        expect(y2 - y1).toBe(STACK_STEP);            // one title strip each
        expect(y3 - y2).toBe(STACK_STEP);
        expect(pos.get('v1')!.x).toBe(pos.get('v2')!.x);   // a pile, not a row
        expect(pos.get('v2')!.x).toBe(pos.get('v3')!.x);
    });

    it('honours an explicit stackStep without touching the module constant', () => {
        const cards = [pic('p1'), seg('v1', 10, 'p1'), seg('v2', 20, 'p1')];
        const opt = { ...stack, stackStep: 12 };
        const { pos } = planRowLayout(cards, opt);
        expect(pos.get('v2')!.y - pos.get('v1')!.y).toBe(12);
    });

    it('the FIRST card starts below the picture — the picture is never buried', () => {
        const cards = [pic('p1'), seg('v1', 10, 'p1')];
        const { pos } = planRowLayout(cards, stack);
        const P = pos.get('p1')!, V = pos.get('v1')!;
        expect(P.y).toBeLessThan(V.y);
        expect(V.y).toBeGreaterThanOrEqual(o.cardH + o.gapY);   // clears the picture's full height
    });

    it('gives later cards a HIGHER zIndex, in timeline order, so their strips show', () => {
        const cards = [pic('p1'), seg('v3', 30, 'p1'), seg('v1', 10, 'p1'), seg('v2', 20, 'p1')];
        const { z } = planRowLayout(cards, stack);
        expect(z.get('v2')!).toBeGreaterThan(z.get('v1')!);
        expect(z.get('v3')!).toBeGreaterThan(z.get('v2')!);
        expect(z.has('p1')).toBe(false);             // the picture is not part of the pile
    });

    it('the last video adds exactly STACK_STEP of height beyond a full card', () => {
        const cards = [pic('p1'), seg('v1', 10, 'p1'), seg('v2', 20, 'p1'), seg('v3', 30, 'p1')];
        const { pos, maxY } = planRowLayout(cards, stack);
        const bottom = Math.max(...['v1', 'v2', 'v3'].map(id => pos.get(id)!.y + o.cardH));
        expect(maxY).toBe(bottom);
        // only the top strips of the earlier cards are covered — the last one shows in full
        const top = pos.get('v1')!.y;
        expect(bottom - top).toBe(2 * STACK_STEP + o.cardH);
    });

    it('keeps one pile per picture: the two piles sit in separate columns of canvas', () => {
        const cards = [pic('p1'), pic('p2'),
            seg('v1', 10, 'p1'), seg('v2', 20, 'p1'), seg('v3', 30, 'p2'), seg('v4', 40, 'p2')];
        const { pos } = planRowLayout(cards, stack);
        expect(pos.get('v1')!.x).toBe(pos.get('v2')!.x);
        expect(pos.get('v3')!.x).toBe(pos.get('v4')!.x);
        expect(pos.get('v2')!.x).toBeLessThan(pos.get('v3')!.x);   // pile 1 entirely left of pile 2
        // the two pictures never sit on one another either
        expect(anyOverlap(pos, ['p1', 'p2'])).toBe(false);
        expect(pos.get('p1')!.x).toBeLessThan(pos.get('p2')!.x);
    });

    // The pile is SUPPOSED to overlap — that is what makes it a pile. The rule is that only
    // the title strip of each covered card shows, and the LAST card is fully visible.
    it('overlaps within a pile by design, but only by one title strip at a time', () => {
        const cards = [pic('p1'), seg('v1', 10, 'p1'), seg('v2', 20, 'p1'), seg('v3', 30, 'p1')];
        const { pos } = planRowLayout(cards, stack);
        const v1 = pos.get('v1')!, v2 = pos.get('v2')!, v3 = pos.get('v3')!;
        expect(v1.x).toBe(v2.x);                       // same column — a pile, so they do overlap
        expect(v2.y - v1.y).toBe(STACK_STEP);          // exposed strip is exactly STACK_STEP tall
        expect(v3.y - v2.y).toBe(STACK_STEP);
        expect(v3.y + o.cardH).toBeGreaterThan(v1.y + o.cardH);   // the last card is lowest
        expect(v1.y + STACK_STEP).toBeLessThan(v1.y + o.cardH);   // and the strip is a true strip
    });

    it('never drops a card: lone pictures, unwired videos and drafts all get a place', () => {
        const cards = [seg('v1', 10, 'p1'), seg('v2', 20, 'p1'), pic('p1'), pic('lonely'),
            seg('vUnwired', 30), { id: 'd1', kind: 'other' as const, start: Infinity }];
        const { pos } = planRowLayout(cards, stack);
        for (const c of cards) expect(pos.has(c.id)).toBe(true);
        // double-placement is the real hazard: no id may land in two piles
        expect(new Set(cards.map(c => `${pos.get(c.id)!.x},${pos.get(c.id)!.y}`)).size)
            .toBe(cards.length);
        // the unwired video and the draft both sit clear of the p1 pile
        expect(pos.get('vUnwired')!.x).toBeGreaterThan(pos.get('v2')!.x);
        expect(pos.get('d1')!.x).toBeGreaterThan(pos.get('vUnwired')!.x);
    });

    it('pictures off the timeline keep STORYBOARD order, left → right, same as Row', () => {
        const shuffled = [...storyboard12].sort((a, b) => a.id.localeCompare(b.id));
        const { pos } = planRowLayout(shuffled, stack);
        const byX = [...shuffled].sort((a, b) => pos.get(a.id)!.x - pos.get(b.id)!.x).map(c => c.id);
        expect(byX).toEqual(storyboard12.map(c => c.id));
    });
});

describe('planRowLayout — FAN (arc under the picture)', () => {
    it('spreads a picture’s videos in an arc: sides lower, middle higher (no rotation)', () => {
        const cards = [pic('p1'), seg('v1', 10, 'p1'), seg('v2', 20, 'p1'),
            seg('v3', 30, 'p1'), seg('v4', 40, 'p1')];
        const { pos } = planRowLayout(cards, fan);
        const y1 = pos.get('v1')!.y, y2 = pos.get('v2')!.y, y3 = pos.get('v3')!.y, y4 = pos.get('v4')!.y;
        expect(y2).toBeLessThan(y1);                 // 2nd/3rd are the high point of the arc
        expect(y3).toBeLessThan(y4);
        expect(y1).toBeCloseTo(y4, 6);               // symmetric about the picture's centre
        expect(y2).toBeCloseTo(y3, 6);
        expect(pos.get('v1')!.x).toBeLessThan(pos.get('v2')!.x);   // still timeline order left → right
        expect(pos.get('v2')!.x).toBeLessThan(pos.get('v3')!.x);
        expect(pos.get('v3')!.x).toBeLessThan(pos.get('v4')!.x);
    });

    it('is symmetric about the picture: paired cards are equidistant from its centre', () => {
        const cards = [pic('p1'), seg('v1', 10, 'p1'), seg('v2', 20, 'p1'),
            seg('v3', 30, 'p1'), seg('v4', 40, 'p1')];
        const { pos } = planRowLayout(cards, fan);
        const P = pos.get('p1')!;
        const centre = P.x + o.cardW / 2;
        const d1 = centre - (pos.get('v1')!.x + o.cardW / 2);
        const d4 = (pos.get('v4')!.x + o.cardW / 2) - centre;
        expect(d1).toBeCloseTo(d4, 6);
        const d2 = centre - (pos.get('v2')!.x + o.cardW / 2);
        const d3 = (pos.get('v3')!.x + o.cardW / 2) - centre;
        expect(d2).toBeCloseTo(d3, 6);
    });

    it('spreads side by side: one uniform step, grown until neighbours clear each other', () => {
        // t_870cf5ae — the owner's Fan is CARDS SIDE BY SIDE, not cards swung off a circle. The
        // horizontal step is one width the whole block agrees on, big enough that two same-size
        // neighbours keep at least FAN_MIN_GAP of clear space between their measured boxes.
        const cards = [pic('p1'), seg('v1', 10, 'p1'), seg('v2', 20, 'p1'), seg('v3', 30, 'p1')];
        const { pos } = planRowLayout(cards, fan);
        const centre = pos.get('p1')!.x + o.cardW / 2;
        const mid = pos.get('v2')!;
        expect(mid.x + o.cardW / 2).toBeCloseTo(centre, 6);      // the middle card hangs straight down
        // Every neighbour is the SAME distance from the one beside it (one uniform step).
        const step = pos.get('v3')!.x - pos.get('v2')!.x;
        expect(pos.get('v2')!.x - pos.get('v1')!.x).toBeCloseTo(step, 6);
        // …and that step leaves exactly the owner's minimum gap between two equal cards,
        // because two 480-wide boxes need 480 + 40 of centre-to-centre distance.
        expect(step).toBeCloseTo(o.cardW + FAN_MIN_GAP, 6);
        const clearance = pos.get('v3')!.x - (pos.get('v2')!.x + o.cardW);
        expect(clearance).toBeGreaterThanOrEqual(FAN_MIN_GAP - 1e-6);
    });

    it('rides a gentle arc: the middle card is the HIGHEST, mirrored pairs share a height', () => {
        // t_36753f91: each LEVEL drops the feeder by FAN_LEVEL_RISE px (capped at half a gapY),
        // so the arc is VISIBLE — the old `(1−cos step)` fell ~1.5px and read as a flat row.
        // The drop is a function of the LEVEL alone, never the card's own size.
        const cards = [pic('p1'), seg('v1', 10, 'p1'), seg('v2', 20, 'p1'), seg('v3', 30, 'p1')];
        const { pos } = planRowLayout(cards, fan);
        const mid = pos.get('v2')!;
        expect(mid.y).toBeLessThan(pos.get('v1')!.y);            // the middle card is the highest
        expect(mid.y).toBeLessThan(pos.get('v3')!.y);
        // A one-level neighbour hangs FAN_LEVEL_RISE lower — gentle, and it can never exceed half
        // a gapY (the cap that keeps the arc out of the row above).
        const dy1 = pos.get('v1')!.y - mid.y;
        expect(dy1).toBeCloseTo(Math.min(FAN_LEVEL_RISE, o.gapY / 2), 6);
        expect(dy1).toBeGreaterThan(0);
        expect(dy1).toBeLessThanOrEqual(o.gapY / 2 + 1e-9);      // never climbs into the row above
        expect(pos.get('v1')!.y).toBeCloseTo(pos.get('v3')!.y, 6); // mirrored cards share a height
    });

    it('honours an explicit fanStepDeg: a steeper tilt drops the outer levels further down', () => {
        // The arc LIFTS the outer cards DOWN the canvas (larger y) so they fan away from the
        // picture instead of piling under it — a "gentle arc", not a rise. Each level walks
        // further along the SAME cosine, so widening fanStepDeg only moves the level deeper
        // into the tilt: on screen further DOWN, always bounded by half a gapY.
        //
        // Every video is the SAME size on purpose: the lift is a function of the LEVEL alone,
        // so with identical cards only the tilt can move y (the horizontal step is set by the
        // measured boxes — see the last block of this test).
        const cards = [pic('p1'), ...[10, 20, 30, 40, 50].map((n, i) => seg(`v${i + 1}`, n, 'p1'))];
        const yOf = (id: string, fanStepDeg: number) =>
            planRowLayout(cards, { ...fan, fanStepDeg }).pos.get(id)!.y;

        const rise = (k: number, deg: number) => {
            const a = Math.min(Math.abs(k) * deg * (Math.PI / 180), Math.PI / 2);
            return Math.min((a / (FAN_STEP_DEG * (Math.PI / 180))) * FAN_LEVEL_RISE, o.cardH, o.gapY / 2);
        };

        // Level 1: the default tilt has NOT saturated, so doubling it walks the level further
        // along the cosine → strictly lower on screen (larger y) than the default.
        const a1 = yOf('v2', FAN_STEP_DEG);
        const b1 = yOf('v2', 2 * FAN_STEP_DEG);
        expect(b1).toBeGreaterThan(a1 + 1e-6);
        expect(b1 - a1).toBeCloseTo(rise(1, 2 * FAN_STEP_DEG) - rise(1, FAN_STEP_DEG), 6);

        // Level 2: a wider tilt drops the outer column further still, but the whole lift is
        // capped at half a gapY — a steeper arc never reaches for the row above.
        const a2 = yOf('v1', FAN_STEP_DEG);
        const b2 = yOf('v1', 2 * FAN_STEP_DEG);
        expect(b2).toBeGreaterThan(a2 + 1e-6);
        expect(b2 - o.cardH - o.gapY).toBeCloseTo(rise(2, 2 * FAN_STEP_DEG), 6);
        expect(rise(2, 2 * FAN_STEP_DEG)).toBeLessThanOrEqual(o.gapY / 2 + 1e-9);

        // The flat middle card is the HIGHEST point of the fan; every other level hangs at or
        // below it, and mirrored pairs (v1/v5, v2/v4) share a height exactly.
        const y0 = yOf('v3', FAN_STEP_DEG);
        for (const id of ['v1', 'v2', 'v4', 'v5'])
            expect(yOf(id, FAN_STEP_DEG)).toBeGreaterThan(y0 - 1e-9);
        expect(yOf('v1', FAN_STEP_DEG)).toBeCloseTo(yOf('v5', FAN_STEP_DEG), 6);
        expect(yOf('v2', FAN_STEP_DEG)).toBeCloseTo(yOf('v4', FAN_STEP_DEG), 6);

        // …and the tilt NEVER moves a card sideways — the horizontal pace is the measured boxes.
        const pa = planRowLayout(cards, { ...fan, fanStepDeg: FAN_STEP_DEG }).pos;
        const pb = planRowLayout(cards, { ...fan, fanStepDeg: 2 * FAN_STEP_DEG }).pos;
        for (const id of ['v1', 'v2', 'v3', 'v4', 'v5'])
            expect(pb.get(id)!.x).toBeCloseTo(pa.get(id)!.x, 6);
    });

    it('lifts by LEVEL, not by the card\'s own size: the outer short card still rides the same arc', () => {
        // The regression this guards: levelLift used to be scaled by the card's own height, so a
        // short 16:9 video on an OUTER level rose LESS than a tall 3:4 still one level nearer the
        // middle and the "gentle arc" wobbled. The lift must be monotone in the LEVEL alone
        // (ownH only CAPS it), so the outer short card must ride HIGHER than the level-1 tall one.
        //
        // Level order for three videos centred under the picture: the FIRST is the outer left
        // (k=-1), the SECOND is the flat middle (k=0, lift 0), the THIRD the outer right (k=+1).
        const short: RowCard = { ...seg('v1', 10, 'p1'), w: 480, h: 200 }; // outer LEFT, short
        const tall: RowCard = { ...seg('v2', 20, 'p1'), w: 480, h: 900 };  // level 1, tall
        const tall2: RowCard = { ...seg('v3', 30, 'p1'), w: 480, h: 900 }; // outer right, tall
        const { pos } = planRowLayout([pic('p1'), short, tall, tall2], fan);
        // The middle card (k = 0) is the HIGHEST point; every outer level hangs at or below it,
        // and the outer levels sit at exactly the same height as each other whatever they measure.
        const mid = pos.get('v2')!.y;
        expect(pos.get('v1')!.y).toBeGreaterThan(mid + 1e-6);
        expect(pos.get('v3')!.y).toBeGreaterThan(mid + 1e-6);
        // …and the outer SHORT card is NOT held back by its own height: it rides the same arc.
        expect(pos.get('v1')!.y).toBeCloseTo(pos.get('v3')!.y, 6);
    });

    it('two neighbours of DIFFERENT measured sizes still keep FAN_MIN_GAP apart (no overlap)', () => {
        // The owner's bug: a tall 3:4 still and a wide 16:9 video were both placed as `cardW`-wide
        // boxes, so one drew over the other. With the REAL sizes declared the step grows to suit.
        const tall = pic('p1');
        const narrow: RowCard = { ...seg('v1', 10, 'p1'), w: 260, h: 700 };   // a tall 3:4-ish still
        const wide: RowCard = { ...seg('v2', 20, 'p1'), w: 900, h: 300 };     // a wide 16:9 video
        const { pos } = planRowLayout([tall, narrow, wide], fan);
        const gap = pos.get('v2')!.x - (pos.get('v1')!.x + narrow.w!);
        expect(gap).toBeGreaterThanOrEqual(FAN_MIN_GAP - 1e-6);
        // centred boxes of different widths: the wide one is not shifted by half its extra width
        const centre = pos.get('p1')!.x + o.cardW / 2;
        expect(pos.get('v2')!.x + wide.w! / 2).toBeGreaterThan(centre);   // right of the anchor
        expect(pos.get('v1')!.x + narrow.w! / 2).toBeLessThan(centre);    // left of the anchor
    });

    it('returns an EMPTY z map (Fan has no pile to re-order)', () => {
        const cards = [pic('p1'), seg('v1', 10, 'p1'), seg('v2', 20, 'p1')];
        expect(planRowLayout(cards, fan).z.size).toBe(0);
    });

    it('never drops a card, and two fans never share a spot', () => {
        const cards = [pic('p1'), pic('p2'),
            seg('v1', 10, 'p1'), seg('v2', 20, 'p1'), seg('v3', 30, 'p1'),
            pic('lonely'), seg('vUnwired', 40), { id: 'd1', kind: 'other' as const, start: Infinity }];
        const { pos } = planRowLayout(cards, fan);
        for (const c of cards) expect(pos.has(c.id)).toBe(true);
        // no id lands on another id's spot, and each fan keeps to its own column of canvas
        expect(new Set(cards.map(c => `${pos.get(c.id)!.x},${pos.get(c.id)!.y}`)).size)
            .toBe(cards.length);
        // The next picture sits a full block pitch (2·cardW + gapX) to the right, and this fan is
        // centred on its own picture, so it can only reach half that — it never lands on p2's input.
        const pitch = 2 * o.cardW + o.gapX;                     // block pitch, from the ROW layout
        const centre = pos.get('p1')!.x + o.cardW / 2;
        const p1Reach = Math.max(...['v1', 'v2', 'v3'].map(id =>
            Math.abs(pos.get(id)!.x + o.cardW / 2 - centre)));
        expect(p1Reach).toBeLessThan(pitch / 2);
        expect(pos.get('p1')!.x).toBeLessThan(pos.get('p2')!.x);        // blocks stay in id order
        expect(pos.get('vUnwired')!.x).toBeGreaterThan(pos.get('v3')!.x);
        expect(pos.get('d1')!.x).toBeGreaterThan(pos.get('vUnwired')!.x);
    });

    it('ZERO overlapping rects across a whole board of MIXED measured sizes (owner’s 3rd screenshot)', () => {
        // The owner's bug: "Fan overlaps cards of different sizes into a mess (tall 3:4 + wide
        // cards piled in)." This is the whole-board guarantee — EVERY placed card, in a board with
        // a real spread of shapes (tall 3:4 stills, wide 16:9 videos, square, a small thumb, and a
        // card hanging its own stills), must occupy its OWN rectangle. No two rectangles may
        // intersect at ANY size. Measured from each card's real w/h, never a shared box.
        const cards: RowCard[] = [
            // Block 1 — a tall 3:4 picture feeding a wide 16:9 video AND a square one AND a tall one.
            pic('p1'),
            { ...seg('v1', 10, 'p1'), w: 900, h: 300 },   // wide 16:9
            { ...seg('v2', 20, 'p1'), w: 480, h: 480 },   // square
            { ...seg('v3', 30, 'p1'), w: 420, h: 760 },   // tall 3:4-ish, with its own stills
            // Block 2 — a small thumb picture feeding one wide video.
            pic('p2', 40, 1),
            { ...seg('v4', 40, 'p2'), w: 640, h: 360 },
            // Block 3 — a lone picture (nothing wires it) and an orphan 'other' card.
            pic('p3', Infinity, 2),
            { id: 'd1', kind: 'other' as const, start: Infinity },
        ];
        // v3 carries its own column of stills (the real project's picture pile) — mix their sizes too.
        const v3 = cards.find(c => c.id === 'v3')!;
        v3.stills = ['i1', 'i2'];
        cards.push(
            { id: 'i1', kind: 'picture', start: Infinity, w: 380, h: 640 },
            { id: 'i2', kind: 'picture', start: Infinity, w: 700, h: 394 },
        );

        const { pos } = planRowLayout(cards, fan);
        // Each card's REAL box: its declared w/h, else the shared default (exactly what the engine uses).
        const rects = cards.map(c => ({
            id: c.id, ...pos.get(c.id)!,
            w: (c.w && c.w > 0 ? c.w : o.cardW),
            h: (c.h && c.h > 0 ? c.h : o.cardH),
        }));

        const hits: string[] = [];
        for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
            const A = rects[i], B = rects[j];
            const overlapX = A.x < B.x + B.w && B.x < A.x + A.w;
            const overlapY = A.y < B.y + B.h && B.y < A.y + A.h;
            if (overlapX && overlapY) hits.push(`${A.id}×${B.id}`);
        }
        expect(hits).toEqual([]);
    });

    it('all three orientations agree on the BLOCK grouping (same picture owns the same cards)', () => {
        // Deliverable 3: only positions inside a group change — the grouping is shared.
        const cards = [pic('p1'), pic('p2'), seg('v1', 10, 'p1'), seg('v2', 20, 'p2')];
        const row = planRowLayout(cards, o).pos;
        const st = planRowLayout(cards, stack).pos;
        const fn = planRowLayout(cards, fan).pos;
        for (const [a, b] of [['v1', 'v2'], ['p1', 'p2']] as const) {
            const side = (m: Map<string, { x: number; y: number }>) =>
                Math.sign(m.get(a)!.x - m.get(b)!.x);
            expect(side(row)).toBe(side(st));   // p1's cards stay on p1's side in every layout
            expect(side(row)).toBe(side(fn));
        }
    });
});

describe("the old engine reads the retired 'row' as 'timeline' (t_77f9784f)", () => {
    /* The Arrange presets (and their saved-name rule) are gone since 2026-11-13 — Arrange is ONE
       layout, `planWall`. The old `planRowLayout` engine is kept (owner's call) and still parses 'row'. */
    it("'row' lays out exactly as 'timeline'", () => {
        const cards = [pic('p1'), seg('v1', 10, 'p1'), seg('v2', 20, 'p1')];
        const a = planRowLayout(cards, { ...o, orientation: 'timeline' }).pos;
        const b = planRowLayout(cards, { ...o, orientation: 'row' as never }).pos;
        expect([...a.entries()].sort()).toEqual([...b.entries()].sort());
    });
});

// ── t_b84138da (owner 2026-10-24, supersedes t_8488631a's "imports below"): the picture
//    cards wired into a shot are its FEEDERS — they belong ABOVE it, in an arc that fans
//    the shot, never below and never a flat row.
//    (Was t_8488631a: the same cards used to sit in a straight column UNDER the shot.)
describe('planRowLayout — a shot’s FEEDER pictures sit ABOVE it (t_b84138da)', () => {
    // One picture + one video (segment) + 3 more pictures wired into that same video.
    const stillCards = (): RowCard[] => [
        pic('shot-t-4'),
        { id: 'segment', kind: 'segment', start: 10, feedsFromPicture: 'shot-t-4', stills: ['i1', 'i2', 'i3'] },
    ];

    it('ROW puts all four feeders in a FLAT row ABOVE the shot, which sits below them', () => {
        const { pos } = planRowLayout(stillCards(), o);
        const P = pos.get('shot-t-4')!, V = pos.get('segment')!;
        const i1 = pos.get('i1')!, i2 = pos.get('i2')!, i3 = pos.get('i3')!;
        // every feeder is ABOVE the shot
        for (const f of [P, i1, i2, i3]) expect(f.y).toBeLessThan(V.y);
        // the feeders share ONE flat row (no stacking)
        expect(P.y).toBe(i1.y);
        expect(i1.y).toBe(i2.y);
        expect(i3.y).toBe(i2.y);
        // …and they run left → right in one line
        const xs = [P.x, i1.x, i2.x, i3.x];
        expect(new Set(xs).size).toBe(4);
        expect(xs).toEqual([...xs].sort((a, b) => a - b));
    });

    it('STACK and FAN keep the feeders ABOVE the shot too, on the arc', () => {
        for (const ori of ['stack', 'fan'] as const) {
            const { pos } = planRowLayout(stillCards(), { ...o, orientation: ori });
            const V = pos.get('segment')!;
            for (const id of ['shot-t-4', 'i1', 'i2', 'i3'])
                expect(pos.get(id)!.y).toBeLessThan(V.y);
        }
    });

    it('FAN spreads the feeders on the arc: their x positions all differ', () => {
        const { pos } = planRowLayout(stillCards(), fan);
        const xs = ['shot-t-4', 'i1', 'i2', 'i3'].map(id => pos.get(id)!.x);
        expect(new Set(xs).size).toBe(xs.length);         // four distinct x — an arc, not a column
    });

    it('FAN: the feeders are symmetric about the shot’s centre', () => {
        const { pos } = planRowLayout(stillCards(), fan);
        const V = pos.get('segment')!;
        const shotCentre = V.x + o.cardW / 2;
        const centres = ['shot-t-4', 'i1', 'i2', 'i3'].map(id => pos.get(id)!.x + o.cardW / 2);
        // the outermost pair is equidistant from the shot's centre
        expect(centres[0] - shotCentre).toBeCloseTo(shotCentre - centres[3], 6);
        expect(centres[1] - shotCentre).toBeCloseTo(shotCentre - centres[2], 6);
    });

    it('all three orientations put the same cards on the canvas (grouping is shared)', () => {
        for (const ori of ['timeline', 'stack', 'fan'] as const) {
            const { pos } = planRowLayout(stillCards(), { ...o, orientation: ori });
            for (const id of ['shot-t-4', 'segment', 'i1', 'i2', 'i3']) expect(pos.has(id)).toBe(true);
        }
    });

    it('never double-places: every card id lands on its own spot', () => {
        for (const ori of ['timeline', 'stack', 'fan'] as const) {
            const cards = stillCards();
            const { pos } = planRowLayout(cards, { ...o, orientation: ori });
            const ids = ['shot-t-4', 'segment', 'i1', 'i2', 'i3'];
            expect(new Set(ids.map(id => `${pos.get(id)!.x},${pos.get(id)!.y}`)).size).toBe(ids.length);
        }
    });
});

describe('pictureForSegment', () => {
    it('maps a segment to the picture that feeds it, by id', () => {
        const segs = [{ id: 'segment-1' }, { id: 'segment-2' }];
        const edges = [{ source: 'shot-0', target: 'segment-1' }, { source: 'not-a-picture', target: 'segment-2' }];
        const m = pictureForSegment(segs, edges, new Set(['shot-0']));
        expect(m.get('segment-1')).toBe('shot-0');
        expect(m.has('segment-2')).toBe(false);   // source is not a picture card
    });
});

// ── t_77f9784f (owner 2026-10-25): the ▲/▼ DIRECTION. A shot's inputs sit ABOVE it (default,
//    flowing down into it) or BELOW it, in EVERY preset. Only positions move — never cables.
describe('planRowLayout — the ▲/▼ direction (t_77f9784f)', () => {
    const cards = (): RowCard[] => [
        pic('p1'), pic('p2'),
        seg('v1', 10, 'p1'),
        seg('v2', 20, 'p2'),
    ];

    it('default (inputsAbove omitted) = inputs ABOVE their shot', () => {
        for (const orientation of ['timeline', 'grid', 'stack', 'fan'] as const) {
            const { pos } = planRowLayout(cards(), { ...o, orientation });
            expect(pos.get('p1')!.y).toBeLessThan(pos.get('v1')!.y);
            expect(pos.get('p2')!.y).toBeLessThan(pos.get('v2')!.y);
        }
    });

    it('inputsAbove:false = inputs BELOW their shot, still clear of it', () => {
        for (const orientation of ['timeline', 'grid', 'stack', 'fan'] as const) {
            const { pos } = planRowLayout(cards(), { ...o, orientation, inputsAbove: false });
            expect(pos.get('p1')!.y).toBeGreaterThan(pos.get('v1')!.y);
            expect(pos.get('p2')!.y).toBeGreaterThan(pos.get('v2')!.y);
        }
    });

    it('never overlaps in either direction (nothing covers a card)', () => {
        const anyOverlap = (pos: Map<string, { x: number; y: number }>, ids: string[]) => {
            const r = ids.map(id => ({ id, ...pos.get(id)!, w: o.cardW, h: o.cardH }));
            for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
                const a = r[i], b = r[j];
                if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) return true;
            }
            return false;
        };
        const ids = ['p1', 'p2', 'v1', 'v2'];
        for (const orientation of ['timeline', 'grid', 'stack', 'fan'] as const) {
            for (const inputsAbove of [true, false]) {
                const { pos } = planRowLayout(cards(), { ...o, orientation, inputsAbove });
                expect(anyOverlap(pos, ids)).toBe(false);
            }
        }
    });
});

// ── t_77f9784f: GRID spreads media in rows+columns and WRAPS at gridWidth (the visible canvas).
//    A wide width keeps TIMELINE-like lines; a narrow one folds into extra lines, never a pile-up.
describe('planRowLayout — GRID wraps to gridWidth (t_77f9784f)', () => {
    // 8 picture+shot PAIRS (the real GRID case): each block is a feeder row above its shot row.
    const many = (): RowCard[] => Array.from({ length: 8 }, (_, i) => [pic(`p${i}`), seg(`v${i}`, i * 10, `p${i}`)]).flat();

    // The FEEDER row's y values are the block lines: one distinct feeder-y per line of blocks.
    const lineCount = (pos: Map<string, { x: number; y: number }>) =>
        new Set(Array.from({ length: 8 }, (_, i) => pos.get(`p${i}`)!.y)).size;

    it('a wide gridWidth keeps one line for 8 blocks; a narrow one wraps to more lines', () => {
        const wide = planRowLayout(many(), { ...o, orientation: 'grid', gridWidth: 8 * (o.cardW + o.gapX) }).pos;
        expect(lineCount(wide)).toBe(1);                     // all 8 blocks on ONE line

        const narrow = planRowLayout(many(), { ...o, orientation: 'grid', gridWidth: 3 * (o.cardW + o.gapX) }).pos;
        expect(lineCount(narrow)).toBeGreaterThan(1);        // it wrapped into lines
    });

    it('gridWidth:0 (unset) never leaves a card off the canvas', () => {
        const cards = many();
        const { pos } = planRowLayout(cards, { ...o, orientation: 'grid' });
        expect(pos.size).toBe(cards.length);   // all 16 cards placed
    });
});

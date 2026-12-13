/* ═══════════════════════════════════════════════════════════════
   TAKE SHAPE FIT lock (owner GO 2026-12-10, house rule "keep the source shape, real pixels").
   Live facts (Shot 1A source 1280×720): LTX-2.3 22B → 1280×736, Day to Night → 1152×704, Shot Edit → 1152×704,
   Seedance 2.5 480p → 854×480. A Change it take lands in the SOURCE's pixels (centre-crop, scale only the maker's
   rounding), a smaller same-shape answer is never stretched up, the maker's file stays in the Bin, a failed fit is loud,
   and the card / Go-ahead promise = the saved take. Mocked landings, no ffmpeg, no network.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { takeFit, takeFitWords } from '@/lib/shape-fit';
import { fitLandedTake, takeFitArgs } from '@/lib/take-fit';
import { changeSizeLabel } from '@/components/vpb/run-modifier';

const SRC = { w: 1280, h: 720 };
const read = (p: string) => readFileSync(path.resolve(__dirname, '..', p), 'utf8');

/** A landing with a fake fitter: the "fitted file" carries the planned pixels as its text. */
async function land(made: { w: number; h: number }, fail = false) {
    const bin: string[] = [];
    const r = await fitLandedTake({
        blob: new Blob(['maker']), made, src: SRC, label: 'Day to Night', tool: 'Day to Night',
        keepOriginal: async (_b, label) => { bin.push(label); return 'orig-key'; },
        fit: async (_b, m, s) => { if (fail) throw new Error('ffmpeg stopped (exit code 1)'); const f = takeFit(m, s)!; return { blob: new Blob([`${f.out.w}x${f.out.h}`]) }; },
    });
    return { ...r, text: await r.blob.text(), bin };
}

describe('the three live landings from a 1280×720 shot', () => {
    const CASES: Array<[{ w: number; h: number }, string, string]> = [
        [{ w: 1280, h: 736 }, '1280x720', '1280 × 720 (made at 1280 × 736, cropped to your shot)'],
        [{ w: 1152, h: 704 }, '1280x720', '1280 × 720 (made at 1152 × 704, cropped to your shot)'],
        [{ w: 854, h: 480 }, 'maker', '854 × 480 — comes back smaller than your shot\'s 1280 × 720 (never stretched up)'],
    ];
    for (const [made, take, promise] of CASES) {
        it(`${made.w}×${made.h} → take ${take === 'maker' ? `${made.w}×${made.h} (as made)` : take}; promise = the saved take`, async () => {
            const r = await land(made);
            expect(r.text).toBe(take);
            expect(r.failed).toBe(false);
            // the card's Size row + the Go-ahead (changeSizeLabel) say the SAME final pixels the take has
            expect(changeSizeLabel(made, SRC)).toBe(promise);
            expect(takeFitWords(made, SRC)).toBe(promise);
            const out = takeFit(made, SRC)?.out ?? made;
            expect(promise.startsWith(`${out.w} × ${out.h}`)).toBe(true);
            if (take === 'maker') expect(r.bin).toEqual([]); // nothing fitted → the maker's file IS the take
            else expect(r.bin).toEqual([`Day to Night · maker original ${made.w} × ${made.h}`]);
            if (r.note) expect(r.note).toContain(promise);
        });
    }
    it('crop first, then scale — never pad, never stretch the shape', () => {
        const f = takeFit({ w: 1152, h: 704 }, SRC)!;
        expect(f.crop).toEqual({ x: 0, y: 28, width: 1152, height: 648 });
        const vf = takeFitArgs(f, 'in.mp4', 'out.mp4')[3];
        expect(vf).toBe('crop=1152:648:0:28,scale=1280:720:flags=lanczos,setsar=1');
        expect(vf).not.toMatch(/pad=/);
        expect(takeFit({ w: 1280, h: 736 }, SRC)).toEqual({ out: SRC, crop: { x: 0, y: 8, width: 1280, height: 720 }, scaled: false });
    });
    it('shape AND smaller: cropped to the shape, keeps its own smaller size (even sides)', () => {
        expect(takeFit({ w: 854, h: 600 }, SRC)?.out).toEqual({ w: 854, h: 480 });
    });
});

describe('loud: a fit that fails keeps the maker\'s file as the take, with a visible line', () => {
    it('couldn\'t fit to 1280 × 720 — kept 1152 × 704', async () => {
        const r = await land({ w: 1152, h: 704 }, true);
        expect(r.text).toBe('maker');
        expect(r.failed).toBe(true);
        expect(r.note).toMatch(/couldn't fit to 1280 × 720 — kept 1152 × 704/);
    });
    it('an unreadable size is said, never a silent green', async () => {
        const r = await fitLandedTake({ blob: new Blob(['m']), made: { w: 1152, h: 704 }, src: null, label: 'X', tool: 'X', keepOriginal: async () => 'k' });
        expect(r.failed).toBe(true);
        expect(r.note).toMatch(/couldn't read your shot's size/);
    });
});

describe('wired: the landing, the AD report, the Go-ahead and the Grid', () => {
    it('the landing fits BEFORE the take is saved + made a take; the run returns the note', () => {
        // take-shape-fit-2: the landing moved to land-change-output (the one buildOnModifierRun + the AD call)
        const g = read('components/vpb/land-change-output.ts');
        const i = g.indexOf('landChangeTake({'), j = g.indexOf('await d.addSegmentVersion(');
        expect(i).toBeGreaterThan(0);
        expect(j).toBeGreaterThan(i);
        expect(read('components/vpb/MuybridgeNodeGraph.tsx')).toContain("note: fitNotes.join(' ')");
    });
    it('the AD says the fit line; the Go-ahead promises the final pixels', () => {
        expect(read('lib/assistant-director/ad-change-card.ts')).toMatch(/r\.note \? ` Size: \$\{r\.note\}/);
        expect(read('lib/assistant-director/ad-budget.ts')).toContain('rm.changeSizeLabel(');
    });
    it('the Grid flags every Change it engine as fitted, with the live sizes seen', async () => {
        const { GRID } = await import('@/lib/studio-bridge/grid');
        const cell = (id: string) => GRID.flatMap((r) => r.cells).find((c) => c.menuId === id);
        for (const id of ['fal-ltx|ltx-2-3-22b-v2v', 'fal-ltx|ltx-2-5-shot-edit', 'fal-ltx-quality-effects|ltx-2-3-quality-day-to-night']) {
            const c = cell(id);
            expect(c, id).toBeDefined();
            expect(c!.fitsToShot).toMatch(/^Fitted to your shot/);
        }
        expect(cell('fal-ltx|ltx-2-3-22b-v2v')!.fitsToShot).toContain('1280×736');
        expect(cell('fal-ltx|ltx-2-5-shot-edit')!.fitsToShot).toContain('1152×704');
    });
});

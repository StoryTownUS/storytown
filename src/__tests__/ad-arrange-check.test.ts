import { describe, it, expect, afterEach } from 'vitest';
import { registerCanvasArranger, registerCanvasPositionsReader } from '@/components/vpb/ltx/muybridge-handle';
import { confirmChange } from '@/lib/assistant-director/ad-change-check';
import { getADTool } from '@/lib/assistant-director/ad-tools';

// The AD's Arrange is checked by reading every card back off the canvas (by id).
let cards = [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 10, y: 0 }];
afterEach(() => { registerCanvasArranger(null); registerCanvasPositionsReader(null); });
const mount = (move: () => void) => {
    registerCanvasPositionsReader(() => cards);
    registerCanvasArranger((inputsAbove) => { move(); return { inputsAbove }; });
};
const run = async () => {
    const res = await getADTool('arrangeCanvas')!.run({});
    return confirmChange('arrangeCanvas', {}, res);
};

describe('arrangeCanvas change check', () => {
    it('passes and counts the cards that really moved', async () => {
        cards = [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 10, y: 0 }];
        mount(() => { cards = [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 0, y: 300 }]; });
        const r = await run();
        expect(r.ok).toBe(true);
        expect(r.message).toContain('Checked: 1 of 2 cards moved');
    });
    it('fails loudly when nothing moved', async () => {
        cards = [{ id: 'a', x: 0, y: 0 }];
        mount(() => {});
        const r = await run();
        expect(r.ok).toBe(false);
        expect(r.message).toContain('none of the 1 card moved');
    });
    it('fails when a card vanished (Arrange must only move cards)', async () => {
        cards = [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 10, y: 0 }];
        mount(() => { cards = [{ id: 'a', x: 50, y: 0 }]; });
        const r = await run();
        expect(r.ok).toBe(false);
        expect(r.message).toContain('1 card(s) missing');
    });
});

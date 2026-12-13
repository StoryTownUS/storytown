import { describe, it, expect } from 'vitest';
import { isToolCardDataWrite } from '@/components/vpb/tool-card-data-write';

describe('isToolCardDataWrite — tool cards must be able to save their own data on the canvas', () => {
    const data = { settings: { mode: 'over' } };
    const current = [
        { id: 'merge-1', type: 'mergeNode', data },
        { id: 'matte-1', type: 'matteNode', data: {} },
        { id: 'segment-a', type: 'segmentNode', data: {} },
    ];

    it('keeps a Merge card write whose data changed (settings / error / result)', () => {
        expect(isToolCardDataWrite({ id: 'merge-1', type: 'mergeNode', data: { ...data, error: 'needs a foreground clip' } }, current)).toBe(true);
    });
    it('keeps a Matte card write whose data changed', () => {
        expect(isToolCardDataWrite({ id: 'matte-1', type: 'matteNode', data: { strength: 0.5 } }, current)).toBe(true);
    });
    it('keeps a Change it card (fxNode) write — ⤢ Expand / the version pick (live bug 2026-12-09: Expand was dead)', () => {
        const fx = { id: 'chg-1', type: 'fxNode', data: { toolKey: 'restyle' } };
        expect(isToolCardDataWrite({ ...fx, data: { ...fx.data, expanded: true } }, [fx])).toBe(true);
        expect(isToolCardDataWrite(fx, [fx])).toBe(false);
    });
    it('drops an echo of our own write (same data object) — no loop', () => {
        expect(isToolCardDataWrite({ id: 'merge-1', type: 'mergeNode', data }, current)).toBe(false);
    });
    it('drops replaces for every other card type (shot cards keep the old rule)', () => {
        expect(isToolCardDataWrite({ id: 'segment-a', type: 'segmentNode', data: { x: 1 } }, current)).toBe(false);
    });
    it('never brings back a card that is no longer on the canvas', () => {
        expect(isToolCardDataWrite({ id: 'merge-gone', type: 'mergeNode', data: {} }, current)).toBe(false);
    });
});

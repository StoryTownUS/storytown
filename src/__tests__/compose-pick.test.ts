import { describe, expect, it } from 'vitest';
import { addLayer, createComposeDoc, setVisible } from '@/lib/compose-doc';
import { layerAtPoint, pointInQuad } from '@/lib/compose-pick';
import { BASE_LAYER_ID } from '@/lib/compose-add-layer';

// 200×100 picture; A = 50×50 in the middle, B = 20×20 also in the middle, on top.
const doc0 = () => {
    let d = createComposeDoc('shot-img:p:s:a', 200, 100, 'doc');
    d = addLayer(d, { id: 'A', mediaKey: 'shot-img:p:s:A' });
    d = addLayer(d, { id: 'B', mediaKey: 'shot-img:p:s:B' });
    return d;
};
const sizes: Record<string, { w: number; h: number }> = { A: { w: 50, h: 50 }, B: { w: 20, h: 20 } };
const sizeOf = (id: string) => sizes[id];

describe('compose-pick — Move: Auto-select layer', () => {
    it('point in a (rotated) quad', () => {
        const q = [{ x: 0, y: 5 }, { x: 5, y: 0 }, { x: 10, y: 5 }, { x: 5, y: 10 }];
        expect(pointInQuad({ x: 5, y: 5 }, q)).toBe(true);
        expect(pointInQuad({ x: 1, y: 1 }, q)).toBe(false);
    });
    it('picks the TOPMOST layer under the point, else the base', () => {
        const d = doc0();
        expect(layerAtPoint(d, { x: 100, y: 50 }, sizeOf)).toBe('B');
        expect(layerAtPoint(d, { x: 80, y: 50 }, sizeOf)).toBe('A');
        expect(layerAtPoint(d, { x: 5, y: 5 }, sizeOf)).toBe(BASE_LAYER_ID);
    });
    it('hidden layers and see-through pixels fall through', () => {
        expect(layerAtPoint(setVisible(doc0(), 'B', false), { x: 100, y: 50 }, sizeOf)).toBe('A');
        const opaque = (id: string, lp: { x: number; y: number }) => {
            expect(lp.x).toBeGreaterThanOrEqual(0); // the point arrives in the layer's own pixels
            return id !== 'B';
        };
        expect(layerAtPoint(doc0(), { x: 100, y: 50 }, sizeOf, opaque)).toBe('A');
    });
});

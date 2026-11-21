import { describe, it, expect } from 'vitest';
import { wiredInputSignature, type WireSigEdge } from '@/components/vpb/ltx/tool-card-clip-key';

describe('wiredInputSignature', () => {
    it('no edges → ""', () => {
        expect(wiredInputSignature([], 'card-1')).toBe('');
    });

    it('no edges INTO the card → ""', () => {
        const edges: WireSigEdge[] = [
            { id: 'e1', source: 'shot-1', target: 'card-2', targetHandle: 'clip-in' },
        ];
        expect(wiredInputSignature(edges, 'card-1')).toBe('');
    });

    it('an edge into the card → non-empty', () => {
        const edges: WireSigEdge[] = [
            { id: 'e1', source: 'shot-1', target: 'card-1', targetHandle: 'clip-in' },
        ];
        expect(wiredInputSignature(edges, 'card-1')).not.toBe('');
    });

    it('adding a second edge into the card changes the signature', () => {
        const one: WireSigEdge[] = [
            { id: 'e1', source: 'shot-1', target: 'card-1', targetHandle: 'fgIn' },
        ];
        const two: WireSigEdge[] = [
            ...one,
            { id: 'e2', source: 'shot-2', target: 'card-1', targetHandle: 'bgIn' },
        ];
        expect(wiredInputSignature(two, 'card-1')).not.toBe(wiredInputSignature(one, 'card-1'));
    });

    it('edges into OTHER cards never change this card\'s signature', () => {
        const base: WireSigEdge[] = [
            { id: 'e1', source: 'shot-1', target: 'card-1', targetHandle: 'clip-in' },
        ];
        const withExtra: WireSigEdge[] = [
            ...base,
            { id: 'e2', source: 'shot-9', target: 'card-9', targetHandle: 'clip-in' },
        ];
        expect(wiredInputSignature(withExtra, 'card-1')).toBe(wiredInputSignature(base, 'card-1'));
    });

    it('the same edges in a different array order → the same string', () => {
        const a: WireSigEdge[] = [
            { id: 'e1', source: 'shot-1', target: 'card-1', targetHandle: 'fgIn' },
            { id: 'e2', source: 'shot-2', target: 'card-1', targetHandle: 'bgIn' },
        ];
        const b: WireSigEdge[] = [a[1], a[0]];
        expect(wiredInputSignature(a, 'card-1')).toBe(wiredInputSignature(b, 'card-1'));
    });
});

/**
 * Muybridge end-to-end audit (t_3f16339b) — the row-5 gap, CLOSED by t_50fc8b6f.
 *
 * Finding (Row 5, sound): a green sound card on the canvas is node type 'soundNode'
 * (MuybridgeSoundNode, registered in MuybridgeNodeGraph nodeTypes). The ONE cable-meaning
 * rule (muybridge-connect.nodeKindFromType) had NO case for 'soundNode', so the card fell
 * to 'unknown' — and `resolveConnectionMeaning({ sourceKind: 'unknown', targetKind: 'shot' })`
 * REFUSED with "Those two cards can't be connected." The owner rule printed at the top of
 * muybridge-connect.ts says sound → shot = GREEN sound input.
 *
 * These two used to be `it.fails` (red ON PURPOSE, proving the gap). t_50fc8b6f closed it:
 * `nodeKindFromType` learned 'soundNode' → 'sound', and the shot card now mounts the green
 * `audio-in` target the rule writes to (see `muybridge-sound-cable.test.tsx` for the render
 * proof). The `fails` wrappers are GONE — these are now plain assertions that FAIL if the
 * gap ever comes back.
 */
import { describe, it, expect } from 'vitest';
import { nodeKindFromType, resolveConnectionMeaning } from '../components/vpb/muybridge-connect';

describe('audit: a green sound card is a SOUND card to the cable rule (t_50fc8b6f)', () => {
    it('nodeKindFromType knows the real canvas type "soundNode"', () => {
        expect(nodeKindFromType('soundNode')).toBe('sound');
    });

    it('a sound card dropped on a shot card resolves as the GREEN sound cable', () => {
        const r = resolveConnectionMeaning({ sourceKind: nodeKindFromType('soundNode'), targetKind: 'shot' });
        expect(r.ok).toBe(true);
        if (r.ok) {
            expect(r.meaning).toBe('sound');
            expect(r.sourceHandle).toBe('audio-out');
            expect(r.targetHandle).toBe('audio-in');
        }
    });
});

describe('audit (regression guard): the rule still holds when the kind is injected', () => {
    it('sound → shot is GREEN and lands on audio-out → audio-in', () => {
        const r = resolveConnectionMeaning({ sourceKind: 'sound', targetKind: 'shot' });
        expect(r.ok).toBe(true);
        if (r.ok) {
            expect(r.meaning).toBe('sound');
            expect(r.targetHandle).toBe('audio-in');
        }
    });

    it('a sound cable between two shots is GREEN too (music under a picture)', () => {
        const r = resolveConnectionMeaning({ sourceKind: 'sound', targetKind: 'sound' });
        expect(r.ok).toBe(true);
        if (r.ok) expect(r.meaning).toBe('sound');
    });
});

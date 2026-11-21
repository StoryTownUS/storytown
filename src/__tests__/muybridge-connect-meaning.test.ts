import { describe, it, expect } from 'vitest';
import {
    resolveConnectionMeaning,
    refusalMessage,
    meaningColor,
    nodeKindFromType,
    CONNECT_HANDLES,
} from '@/components/vpb/muybridge-connect';

/* ═══════════════════════════════════════════════════════════════
   t_f326192d — "cables connect to the WHOLE CARD; the meaning comes from
   WHAT is connected." These prove the ONE shared rule the canvas AND the
   1st AD both call.
   ═══════════════════════════════════════════════════════════════ */

describe('resolveConnectionMeaning — picture → shot', () => {
    it('is a BLUE picture cable onto the ONE pictures input', () => {
        const r = resolveConnectionMeaning({ sourceKind: 'picture', targetKind: 'shot' });
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.meaning).toBe('picture');
        expect(r.targetHandle).toBe(CONNECT_HANDLES.pictureIn);
        expect(r.sourceHandle).toBe(CONNECT_HANDLES.pictureOut);
    });

    it('reads blue', () => {
        expect(meaningColor('picture')).toBe('#4f8ef7');
    });
});

describe('resolveConnectionMeaning — sound → shot is GREEN', () => {
    it('lands on the sound input', () => {
        const r = resolveConnectionMeaning({ sourceKind: 'sound', targetKind: 'shot' });
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.meaning).toBe('sound');
        expect(r.targetHandle).toBe(CONNECT_HANDLES.audioIn);
        expect(meaningColor(r.meaning)).toBe('#64d082');
    });

    it('a sound clip also feeds the scene audio lane', () => {
        const r = resolveConnectionMeaning({ sourceKind: 'sound', targetKind: 'scene-audio' });
        expect(r.ok).toBe(true);
    });
});

describe('resolveConnectionMeaning — shot → shot is GOLD timeline order', () => {
    it('is the sequence cable (gold = the timeline)', () => {
        const r = resolveConnectionMeaning({ sourceKind: 'shot', targetKind: 'shot' });
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.meaning).toBe('timeline');
        expect(r.sourceHandle).toBe(CONNECT_HANDLES.sequenceOut);
        expect(r.targetHandle).toBe(CONNECT_HANDLES.sequenceIn);
        expect(meaningColor('timeline')).toBe('#d2a23c');
    });
});

describe('resolveConnectionMeaning — prompt → shot', () => {
    it('lands on the prompt input', () => {
        const r = resolveConnectionMeaning({ sourceKind: 'prompt', targetKind: 'shot' });
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.meaning).toBe('prompt');
        expect(r.targetHandle).toBe(CONNECT_HANDLES.promptIn);
    });
});

describe('resolveConnectionMeaning — refusals are LOUD and plain', () => {
    it('refuses sound → picture with a plain sentence', () => {
        const r = resolveConnectionMeaning({ sourceKind: 'sound', targetKind: 'picture' });
        expect(r.ok).toBe(false);
        if (r.ok) return;
        expect(r.message).toBe('A picture takes no cables — pictures only feed shots.');
    });

    it('refuses anything → picture', () => {
        for (const sourceKind of ['picture', 'shot', 'prompt', 'output', 'scene-audio'] as const) {
            const r = resolveConnectionMeaning({ sourceKind, targetKind: 'picture' });
            expect(r.ok).toBe(false);
        }
    });

    it('every refusal carries a NON-EMPTY plain sentence (never a silent drop)', () => {
        const kinds = ['picture', 'shot', 'sound', 'prompt', 'output', 'scene-audio', 'unknown'] as const;
        for (const s of kinds) {
            for (const t of kinds) {
                const r = resolveConnectionMeaning({ sourceKind: s, targetKind: t });
                if (!r.ok) {
                    expect(r.message.length).toBeGreaterThan(0);
                    expect(r.message).not.toMatch(/undefined|null/);
                }
            }
        }
    });

    it('a refusal is never the empty string', () => {
        expect(refusalMessage('unknown', 'unknown').length).toBeGreaterThan(0);
    });
});

describe('nodeKindFromType — the canvas vocabulary maps to a KIND', () => {
    it('a segmentNode is a SHOT unless it is a sound clip', () => {
        expect(nodeKindFromType('segmentNode')).toBe('shot');
        expect(nodeKindFromType('segmentNode', true)).toBe('sound');
    });
    it('picture-ish node types are pictures', () => {
        expect(nodeKindFromType('importNode')).toBe('picture');
        expect(nodeKindFromType('cardNode')).toBe('picture');
    });
    it('an unknown node type is unknown (refused, never guessed)', () => {
        expect(nodeKindFromType('stickyNote')).toBe('unknown');
    });
});

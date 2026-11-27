/* ═══════════════════════════════════════════════════════════════
   AI Chat — Lab Action Canary Tests (Phase C-2)
   
   8 tests covering:
   - Lab confirmation policy (3)
   - Lab extraction schema committable (2)
   - Lab extraBody closure-guard pattern (2)
   - Lab prompt stub contract (1)
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { getLabConfirmationPolicy } from '@/lib/ai-chat/actions/lab-actions';
import { labExtractionSchema, buildLabAgentPrompt } from '@/lib/ai-chat/prompts/lab-agent';
import type { LabExtraction } from '@/lib/ai-chat/prompts/lab-agent';

/* ─── Lab Confirmation Policy ─── */

describe('getLabConfirmationPolicy', () => {
    it('auto-executes constructive build actions', () => {
        const autoActions = ['addModel', 'addInput', 'addOutput', 'connect', 'setParam'];
        for (const action of autoActions) {
            expect(getLabConfirmationPolicy(action)).toBe('auto-execute');
        }
    });

    it('ask-first for destructive or costly actions', () => {
        expect(getLabConfirmationPolicy('replaceNode')).toBe('ask-first');
        expect(getLabConfirmationPolicy('clear')).toBe('ask-first');
        expect(getLabConfirmationPolicy('run')).toBe('ask-first');
    });

    it('ask-first for unknown actions (safety default)', () => {
        expect(getLabConfirmationPolicy('deleteEverything')).toBe('ask-first');
        expect(getLabConfirmationPolicy('')).toBe('ask-first');
    });
});

/* ─── Lab Extraction Schema ─── */

describe('labExtractionSchema.isCommittable', () => {
    it('requires non-empty commands array to be committable', () => {
        expect(labExtractionSchema.isCommittable({} as LabExtraction)).toBe(false);
        expect(labExtractionSchema.isCommittable({ commands: [] } as LabExtraction)).toBe(false);
        expect(labExtractionSchema.isCommittable({
            commands: [{ action: 'addModel', modelId: 'test/model' }],
        } as unknown as LabExtraction)).toBe(true);
    });

    it('intent alone is not committable (commands drive execution)', () => {
        expect(labExtractionSchema.isCommittable({
            intent: { goal: 'Build pipeline', strategy: 'Add model first', reasoning: 'Needed' },
            commands: [],
        } as LabExtraction)).toBe(false);
    });
});

/* ─── Lab ExtraBody Closure-Guard Pattern ─── */

describe('lab extraBody closure-guard', () => {
    it('reads from ref at call time, not closure capture time', () => {
        // Simulates the pattern used in LabChat.tsx:
        // A ref object is stable; only .current changes.
        const canvasRef: { current: { nodes: Array<{ id: string }>, edges: unknown[] } } = { current: { nodes: [], edges: [] } };

        const extraBody = () => ({
            canvasSnapshot: canvasRef.current,
        });

        // First call: empty canvas
        const body1 = extraBody();
        expect(body1.canvasSnapshot.nodes).toHaveLength(0);

        // Mutate the ref (simulates React re-render updating the ref)
        canvasRef.current = { nodes: [{ id: 'n1' }], edges: [] } as any;

        // Second call: same function, different result
        const body2 = extraBody();
        expect(body2.canvasSnapshot.nodes).toHaveLength(1);
        expect(body2.canvasSnapshot.nodes[0].id).toBe('n1');
    });

    it('reads from store at call time via getState()', () => {
        // Simulates reading from Zustand store via getState()
        // (the pattern LabChat uses for error-log-store)
        let storeState = { entries: [] as any[] };
        const getState = () => storeState;

        const extraBody = () => ({
            errorEntries: getState().entries.slice(0, 10),
        });

        // First call: no errors
        expect(extraBody().errorEntries).toHaveLength(0);

        // Store updates (simulates new error logged)
        storeState = { entries: [{ message: 'GPU OOM', detail: 'node-3' }] };

        // Second call: picks up the new error
        expect(extraBody().errorEntries).toHaveLength(1);
        expect(extraBody().errorEntries[0].message).toBe('GPU OOM');
    });
});

/* ─── Lab Prompt Stub Contract ─── */

describe('buildLabAgentPrompt', () => {
    it('returns a non-empty string (client-side stub, real prompt is server-side)', () => {
        const prompt = buildLabAgentPrompt();
        expect(typeof prompt).toBe('string');
        expect(prompt.length).toBeGreaterThan(0);
        // Should NOT contain full system instructions (those are server-side)
        expect(prompt.length).toBeLessThan(200);
    });
});

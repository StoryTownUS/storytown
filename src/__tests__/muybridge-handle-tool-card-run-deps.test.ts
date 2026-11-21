/**
 * TOOLS-D2b — the canvas hands the AD its tool-card Make-it deps.
 * registerToolCardRunDeps / getToolCardRunDeps share the handle's global slot with
 * registerToolCardAdder/getToolCardAdder (TOOLS-D1): register → get returns the SAME object,
 * unmount (register null) → get returns null (the AD must say so loudly, never a stale deps).
 */
import { describe, it, expect } from 'vitest';
import { registerToolCardRunDeps, getToolCardRunDeps, type ToolCardRunDeps } from '@/components/vpb/ltx/muybridge-handle';

describe('registerToolCardRunDeps / getToolCardRunDeps', () => {
    it('returns null before anything registers', () => {
        registerToolCardRunDeps(null);
        expect(getToolCardRunDeps()).toBeNull();
    });

    it('register -> get returns the SAME deps object (identity, not a copy)', () => {
        const deps: ToolCardRunDeps = {
            getNodes: () => [{ id: 'matte-1', type: 'matteNode', data: {} }],
            getEdges: () => [],
            updateCardData: () => {},
            clipKeyOfNode: () => undefined,
        };
        registerToolCardRunDeps(deps);
        expect(getToolCardRunDeps()).toBe(deps);
        registerToolCardRunDeps(null);
    });

    it('unmount (register null) clears it back to null', () => {
        const deps: ToolCardRunDeps = {
            getNodes: () => [],
            getEdges: () => [],
            updateCardData: () => {},
            clipKeyOfNode: () => undefined,
        };
        registerToolCardRunDeps(deps);
        expect(getToolCardRunDeps()).toBe(deps);
        registerToolCardRunDeps(null);
        expect(getToolCardRunDeps()).toBeNull();
    });
});

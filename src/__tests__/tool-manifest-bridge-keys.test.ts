/* ═══════════════════════════════════════════════════════════════
   BRIDGE-S5b: tool-manifest.ts key-gating now runs through the Studio
   Bridge (key-access.ts) instead of a hand requiredKeys list. These
   tests pin that behavior so it can't silently regress back to a
   hand-kept key list.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect } from 'vitest';
import {
    TOOL_BY_KEY,
    getToolAvailability,
    isToolKeyAvailable,
    needsKeyHint,
} from '@/components/vpb/tool-manifest';
import type { UserProviderConfig } from '@/lib/providerStore';

const emptyKeys = {} as UserProviderConfig;

describe('tool-manifest key-gating via the Studio Bridge', () => {
    it('a client/shaper tool needs no key regardless of capability', () => {
        const crop = TOOL_BY_KEY['crop'];
        expect(crop.runState).toBe('client');
        expect(getToolAvailability(crop, emptyKeys)).toBe('available');
    });

    it('a soon tool is always "soon", even with every key present', () => {
        const removeBg = TOOL_BY_KEY['remove-bg'];
        const allKeys = { falKey: 'fal_test_key' } as UserProviderConfig;
        expect(getToolAvailability(removeBg, allKeys)).toBe('soon');
    });

    it('skin (capability: image-edit) is locked with no keys', () => {
        const skin = TOOL_BY_KEY['skin'];
        expect(skin.capability).toBe('image-edit');
        expect(isToolKeyAvailable(skin, emptyKeys)).toBe(false);
        expect(getToolAvailability(skin, emptyKeys)).toBe('needs-key');
    });

    it('skin unlocks with a fal key — fal-skin.ts is a wireVerified "image-edit" manifest', () => {
        const skin = TOOL_BY_KEY['skin'];
        const keys = { falKey: 'fal_test_key' } as UserProviderConfig;
        expect(isToolKeyAvailable(skin, keys)).toBe(true);
        expect(getToolAvailability(skin, keys)).toBe('available');
    });

    it('needsKeyHint names a real provider from the Bridge, not a generic string', () => {
        const skin = TOOL_BY_KEY['skin'];
        const hint = needsKeyHint(skin, emptyKeys);
        expect(hint.toLowerCase()).toContain('fal');
        expect(hint).toContain('click to open Settings');
    });

    it('comfy-local tools (replace-char) are NOT opened by a typed address alone (GPU-APP-FIXES: only a GPU that answered)', () => {
        const replaceChar = TOOL_BY_KEY['replace-char'];
        const keys = { comfyUrl: 'http://localhost:8188' } as UserProviderConfig;
        expect(isToolKeyAvailable(replaceChar, keys)).toBe(false); // the answering case: gpu-app-fixes.test.ts
    });

    it('replace-char stays locked with no comfyUrl and no video key', () => {
        const replaceChar = TOOL_BY_KEY['replace-char'];
        expect(isToolKeyAvailable(replaceChar, emptyKeys)).toBe(false);
    });

    it('no tool carries the deleted requiredKeys field', () => {
        for (const tool of Object.values(TOOL_BY_KEY)) {
            expect((tool as unknown as { requiredKeys?: unknown }).requiredKeys).toBeUndefined();
        }
    });
});

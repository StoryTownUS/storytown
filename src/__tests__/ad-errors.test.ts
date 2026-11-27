import { describe, it, expect } from 'vitest';
import { classifyFailure, NEXT_MOVE } from '@/lib/assistant-director/ad-errors';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { studioNote } from '@/lib/assistant-director/ad-loop';

describe('ERROR TYPES (honesty list #12)', () => {
    it('types failures by their words, and leaves the unknown as tool-failed', () => {
        expect(classifyFailure('Failed to fetch')).toBe('network');
        expect(classifyFailure('fal answered 429: rate limit')).toBe('network');
        expect(classifyFailure('No fal API key — add it in Settings')).toBe('permission-denied');
        expect(classifyFailure("There is no scene 2 in the Writer's Room screenplay")).toBe('wrong-target');
        expect(classifyFailure('Muybridge isn\'t open')).toBe('tool-unavailable');
        expect(classifyFailure('The moon was in the wrong phase')).toBe('tool-failed');
    });
    it('every type has a next move', () => {
        for (const k of Object.keys(NEXT_MOVE)) expect(NEXT_MOVE[k as keyof typeof NEXT_MOVE].length).toBeGreaterThan(20);
    });
    it('the executor stamps the type where it KNOWS it', async () => {
        const unknown = await executeADTool({ tool: 'flyToTheMoon', args: {} });
        expect(unknown.status).toBe('error');
        if (unknown.status === 'error') expect(unknown.result.errorKind).toBe('unsupported');
    });
    it('the model sees the type and the next move with every failure', () => {
        const n = studioNote('readScene', { ok: false, message: 'There is no scene 9', errorKind: 'wrong-target' });
        expect(n).toMatch(/Failure type: wrong-target\. Next move: .*Re-read/);
        expect(studioNote('readScene', { ok: true, message: 'Read' })).not.toMatch(/Failure type/);
    });
});

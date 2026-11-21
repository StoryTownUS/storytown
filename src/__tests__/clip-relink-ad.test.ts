/**
 * clip-relink: the AD's relinkShotClip calls the SAME relinkShotClip the empty shot card's right-click calls
 * (one action, two doors), and it is listed for the Muybridge page.
 */
import { describe, it, expect, vi } from 'vitest';

const relinkSpy = vi.fn((shotId: string, clipId: string) => ({ ok: true as const, shotId, clipId, droppedId: 'seg-orphan-1' }));
vi.mock('@/components/vpb/ltx/muybridge-handle', async (orig) => ({
    ...(await orig<typeof import('@/components/vpb/ltx/muybridge-handle')>()),
    relinkShotClip: (shotId: string, clipId: string) => relinkSpy(shotId, clipId),
}));

import { getADTool, toolsFor } from '@/lib/assistant-director/ad-tools';
import { CONFIRMS } from '@/lib/assistant-director/ad-change-check';

describe('AD relinkShotClip', () => {
    it('calls the same relinkShotClip with the ids it was given', async () => {
        const tool = getADTool('relinkShotClip')!;
        const r = await tool.run({ shotId: 'seg-shot3-1', clipId: 'clip-77' }, {} as never);
        expect(relinkSpy).toHaveBeenCalledWith('seg-shot3-1', 'clip-77');
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/empty duplicate card was removed; the clip stayed/);
    });
    it('passes a refusal through, word for word', async () => {
        relinkSpy.mockReturnValueOnce({ ok: false, error: 'Shot 5 has its own prompt — move or delete it first (it holds that clip now).' } as never);
        const r = await getADTool('relinkShotClip')!.run({ shotId: 'a1', clipId: 'b2' }, {} as never);
        expect(r).toMatchObject({ ok: false, message: 'Shot 5 has its own prompt — move or delete it first (it holds that clip now).' });
    });
    it('needs both ids', async () => {
        const r = await getADTool('relinkShotClip')!.run({ shotId: 'a1' }, {} as never);
        expect(r.ok).toBe(false);
    });
    it('is a reversible Muybridge tool, listed on the timeline page, self-checked', () => {
        const tool = getADTool('relinkShotClip')!;
        expect(tool.area).toBe('muybridge');
        expect(tool.classification).toBe('reversible');
        expect(toolsFor('timeline').some((t) => t.key === 'relinkShotClip')).toBe(true);
        expect(CONFIRMS.relinkShotClip).toBeTruthy();
    });
});

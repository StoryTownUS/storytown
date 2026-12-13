// M-4K (2026-11-08) — "Make it 4K" through the AD's makeIt4k tool.
//
// Owner: "Make it 4K is basically upscale and we have upscale tools" — on a shot made with LTX on
// the director's GPU it re-renders a NEW take in place (unchanged). On ANY other engine it instead
// adds an Upscale card wired to the shot's clip (via the SAME `getUpscaleMaker()` door the UI button
// and right-click row call — `use-segment-runner.ts`'s `upscale4k`), pre-set to 3840 × 2160 with the
// best proven engine on the keys. Nothing runs/bills until the director presses the card's own
// Make it; the AD must only call makeToolCard on that cardId AFTER the director's OK.
import { describe, it, expect, beforeEach } from 'vitest';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { registerUpscaleMaker, getUpscaleMaker } from '@/components/vpb/ltx/muybridge-handle';
import { useSegments } from '@/stores/segment-store';
import type { Segment } from '@/lib/segments';

const seg = (patch: Partial<Segment> = {}): Segment => ({
    id: 'seg-1', job: 'text-to-video', trackId: 't', start: 0, end: 5, status: 'done',
    prompt: '', engine: null, clipId: 'clip-1', ...patch,
} as Segment);

describe('makeIt4k — the SAME upscale door the button/row use, every finished shot', () => {
    beforeEach(() => {
        registerUpscaleMaker(null);
        useSegments.setState({ segments: [] });
    });

    it('registered with a costly classification (the LTX path spends GPU minutes)', () => {
        const tool = getADTool('makeIt4k');
        expect(tool).toBeTruthy();
        expect(tool?.classification).toBe('costly');
    });

    it('no such shot → refused before Muybridge is even asked', async () => {
        const res = await getADTool('makeIt4k')!.run({ segmentId: 'nope' });
        expect(res.ok).toBe(false);
        expect(res.message).toMatch(/no shot "nope"/i);
    });

    it('shot not finished yet → refused loudly, never an ask card', async () => {
        useSegments.setState({ segments: [seg({ status: 'generating' })] });
        const res = await getADTool('makeIt4k')!.run({ segmentId: 'seg-1' });
        expect(res.ok).toBe(false);
        expect(res.message).toMatch(/isn't made yet/);
    });

    it('Muybridge closed → a loud "open it first", never silent', async () => {
        useSegments.setState({ segments: [seg()] });
        const res = await getADTool('makeIt4k')!.run({ segmentId: 'seg-1' });
        expect(res.ok).toBe(false);
        expect(res.message).toMatch(/not open/i);
        expect(getUpscaleMaker()).toBeNull();
    });

    it('LTX (local GPU) shot → unchanged: a new take, through the SAME door', async () => {
        useSegments.setState({ segments: [seg({ modelPick: 'comfyui|ltx-2.5-i2v' })] });
        registerUpscaleMaker(async (segmentId) => {
            expect(segmentId).toBe('seg-1');
            return { ok: true, segmentId, clipId: 'clip-2', take: 3 };
        });
        const res = await getADTool('makeIt4k')!.run({ segmentId: 'seg-1' });
        expect(res.ok).toBe(true);
        expect(res.message).toMatch(/new take 3/);
        expect(res.data).toMatchObject({ clipId: 'clip-2', take: 3 });
    });

    // FINISH vs UPSCALE (owner GO 2026-12-08): a take whose model has no finish has NO Finish — the AD says so and
    // offers Upscale (addToolCard kind 'upscale' + engine + size); the door is never called.
    it('a model with no finish → refused in plain words, pointing at Upscale; the door is never called', async () => {
        useSegments.setState({ segments: [seg({ modelPick: 'fal-minimax-h3|minimax-h3' })] });
        let called = false;
        registerUpscaleMaker(async (segmentId) => { called = true; return { ok: false, segmentId, error: 'no' }; });
        const res = await getADTool('makeIt4k')!.run({ segmentId: 'seg-1' });
        expect(res.ok).toBe(false);
        expect(res.message).toMatch(/has no Finish/);
        expect(res.message).toMatch(/addToolCard kind 'upscale'/);
        expect(called).toBe(false);
    });

    it('the door failing (no engine door / card could not be added) is surfaced loudly', async () => {
        useSegments.setState({ segments: [seg({ modelPick: 'comfyui|ltx-2.5-i2v' })] });
        registerUpscaleMaker(async (segmentId) => ({ ok: false, segmentId, error: 'Could not add an Upscale card.' }));
        const res = await getADTool('makeIt4k')!.run({ segmentId: 'seg-1' });
        expect(res.ok).toBe(false);
        expect(res.message).toMatch(/Could not add an Upscale card\./);
    });
});

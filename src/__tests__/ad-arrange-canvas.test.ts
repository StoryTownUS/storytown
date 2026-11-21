// t_77f9784f (owner 2026-10-25) — Alejandro's #1 rule: the AD must do EVERYTHING this job adds,
// through the SAME function the Arrange button calls. ONE ACTION, TWO DOORS. This test pins
// that the AD's `arrangeCanvas` tool reaches the canvas's registered arranger (never an AD-only
// copy), honours ▲/▼ direction, and refuses LOUDLY when Muybridge is shut.
// Owner 2026-11-13: ONE layout (the storyboard wall) — no preset param; an old preset call still
// works and says so plainly.
import { describe, it, expect, afterEach } from 'vitest';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { registerCanvasArranger, arrangeCanvasNow, getCanvasArranger } from '@/components/vpb/ltx/muybridge-handle';

// The canvas's own door — stand in for a mounted Muybridge, recording what the ONE function got.
let calls: boolean[] = [];
function mountFakeCanvas() {
    calls = [];
    registerCanvasArranger((inputsAbove) => { calls.push(inputsAbove); return { inputsAbove }; });
}
afterEach(() => registerCanvasArranger(null));

describe('AD arrangeCanvas — the SAME door as the Arrange button (t_77f9784f)', () => {
    it('is registered in the AD tool list, with NO preset parameter (one layout)', () => {
        const t = getADTool('arrangeCanvas');
        expect(t).toBeTruthy();
        expect(t!.params?.find(p => p.id === 'preset')).toBeUndefined();
        expect(t!.description).not.toMatch(/\b(grid|stack|fan)\b/i);
    });

    it('runs the canvas arranger — the SAME function the button calls, not a copy', async () => {
        mountFakeCanvas();
        const res = await getADTool('arrangeCanvas')!.run({ inputsAbove: true });
        expect(res.ok).toBe(true);
        expect(calls).toEqual([true]);
        expect(String(res.message)).toMatch(/storyboard wall/);
        expect(String(res.message)).not.toMatch(/one layout now/);
    });

    it('understand plain direction words: "up"/"above" → inputs above, "down"/"below" → below', async () => {
        mountFakeCanvas();
        await getADTool('arrangeCanvas')!.run({ direction: 'up' });
        await getADTool('arrangeCanvas')!.run({ direction: 'below' });
        expect(calls).toEqual([true, false]);
    });

    it.each(['timeline', 'grid', 'stack', 'fan', 'row'])("an old call with preset '%s' still does the wall and says so plainly", async (preset) => {
        mountFakeCanvas();
        const res = await getADTool('arrangeCanvas')!.run({ preset, inputsAbove: false });
        expect(res.ok).toBe(true);
        expect(calls).toEqual([false]);
        expect(String(res.message)).toContain('Arrange has one layout now — the storyboard wall.');
    });

    it('refuses LOUDLY when Muybridge is closed (no registered arranger)', async () => {
        registerCanvasArranger(null);
        const res = await getADTool('arrangeCanvas')!.run({});
        expect(res.ok).toBe(false);
        expect(String(res.message)).toMatch(/Muybridge/i);
    });

    it('the door itself throws (not a silent no-op) when Muybridge is closed', () => {
        registerCanvasArranger(null);
        expect(getCanvasArranger()).toBeNull();
        expect(() => arrangeCanvasNow(true)).toThrow(/Muybridge/i);
    });
});

/* AD-F19 · small leftovers from the F14–F18 live check (2026-11-07, "AD Test F18").
   1. A check line said "Checked: shot uwniw1 is on the timeline." — a code tail. Now "Shot N".
   3. The engine list said "sizes exact size shown after the first take". Now "exact size shown after the first take" alone.
   (2, the "not made yet" repeat, is pinned in ad-say-it-once.test.ts.) */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { confirmChange } from '@/lib/assistant-director/ad-change-check';
import { useSegments } from '@/stores/segment-store';
import { engineRows, sizePhrase } from '@/lib/assistant-director/ad-muybridge-tools';

const seg = (id: string, start: number) => ({ id, start, timelineId: 'tl-1' }) as unknown as import('@/stores/segment-store').Segment;

describe('AD-F19 · 1 — check lines name a shot by its place, never an id tail', () => {
    beforeEach(() => {
        useSegments.setState({ segments: [seg('seg-aaaaaa-first1', 0), seg('seg-mw5sered-uwniw1', 5)] } as never);
    });
    it('addShot: "Shot B is on the timeline" (the card name, H-RUN-42), no id tail', async () => {
        const out = await confirmChange('addShot', {}, { ok: true, message: 'Added.', data: { segmentId: 'seg-mw5sered-uwniw1' } });
        expect(out.ok).toBe(true);
        expect(out.message).toContain('Checked: Shot B is on the timeline');
        expect(out.message).not.toMatch(/uwniw1/);
    });
    it('updateShotAction on a missing storyboard shot: no id tail', async () => {
        const out = await confirmChange('updateShotAction', { shotId: 'row-abcdef123456', action: 'x' }, { ok: true, message: 'Updated.' });
        expect(out.ok).toBe(false);
        expect(out.message).not.toMatch(/123456/);
    });
    it('updateShotAction: the director reads no id tail; the model keeps the full id', async () => {
        const { AD_TOOLS } = await import('@/lib/assistant-director/ad-tools');
        const { useProjectStore } = await import('@/stores/project-store');
        useProjectStore.getState().newProject('F19');
        const p = useProjectStore.getState().project!;
        useProjectStore.setState({ project: { ...p, shotRows: [{ id: 'row-abcdef123456', sceneId: 's1', action: 'old' } as never] } });
        const r = await AD_TOOLS.find((t) => t.key === 'updateShotAction')!.run({ shotId: 'row-abcdef123456', action: 'new' });
        expect(r.ok).toBe(true);
        expect(r.say).toBe('Updated the storyboard shot description.');
        expect(r.message).toContain('row-abcdef123456');
    });
    it('no visible line in the check files builds text from an id slice', () => {
        for (const f of ['ad-change-check.ts', 'ad-landing-check.ts']) {
            const src = readFileSync(`src/lib/assistant-director/${f}`, 'utf8');
            expect(src, f).not.toMatch(/\bid\.slice\(/);
        }
    });
});

describe('AD-F19 · 3 — engine sizes in words', () => {
    it('measured → "sizes 1280×720 (16:9)"; unknown → "exact size shown after the first take" with no "sizes" in front', () => {
        expect(sizePhrase('1280×720 (16:9)')).toBe('sizes 1280×720 (16:9)');
        expect(sizePhrase('exact size shown after the first take')).toBe('exact size shown after the first take');
        expect(sizePhrase(undefined)).toBe('exact size shown after the first take');
        expect(sizePhrase('exact size shown after the first take (16:9)')).toBe('exact size shown after the first take');
    });
    it('a model whose every setting is unmeasured says "exact size shown after the first take", not repeated per setting', () => {
        const rows = engineRows([{ model: { manifestId: 'm', modelId: 'x', name: 'X', keyNeeded: 'fal' }, spec: {}, unlocked: true, fit: null }],
            { machine: 'GPU', reachable: null },
            () => [{ setting: '720p', text: 'exact size shown after the first take', area: -1 }, { setting: '1080p', text: 'exact size shown after the first take', area: -1 }]);
        expect(rows[0].sizeText).toBe('exact size shown after the first take');
        expect(sizePhrase(rows[0].sizeText)).toBe('exact size shown after the first take');
    });
    it('the engine list builds its size words through sizePhrase (never a bare "sizes ${…}")', () => {
        const src = readFileSync('src/lib/assistant-director/ad-muybridge-tools.ts', 'utf8');
        expect(src).not.toMatch(/sizes \$\{r\.sizeText/);
    });
});

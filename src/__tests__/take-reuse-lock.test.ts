// @vitest-environment jsdom
/** LOCK — TAKE RECIPE FOLLOW-UPS (owner GO 2026-12-11).
 *  1. The LTX editor's own Regenerate never records an invented maker ("LTX Desktop"): its backend answers no model, so the
 *     take says what was sent + "model not reported by the editor".
 *  2. "↺ Reuse this recipe" for a VIDEO take = THE take-reuse `reuseTake` (take row, Bin item, AD reuseTakeRecipe — one
 *     action, three doors), the picture editor's button words copied verbatim. On a Change it take it puts the card back
 *     with the same engine / prompt / settings / source take — ZERO network calls; on a shot take, the shot's request. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { ltxEditorMaker, LTX_EDITOR_UNREPORTED } from '@/lib/image-recipe';
import { REUSE_LABEL, REUSE_HINT, reusePlanOf, applyReusePlan, shotTakeRecipe, reuseTake } from '@/components/vpb/ltx/take-reuse';
import { registerModifierCardForClip, registerClipKeyReader, registerMuybridgeReader } from '@/components/vpb/ltx/muybridge-handle';
import { useProjectStore } from '@/stores/project-store';
import { useSegments } from '@/stores/segment-store';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import type { Segment } from '@/lib/segments';

const ROOT = path.resolve(__dirname, '../..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const CHANGE_RECIPE = {
    tool: 'relight', engine: 'fal-ai', sourceLabel: 'Shot 1A', timestamp: 1,
    params: { prompt: 'make it night', preferredProvider: 'ltx-2-3-quality|day-to-night', settings: { strength: 0.7 }, mask: '[mask]' },
    sourceTake: { segmentId: 'seg-1', key: 'edit-take-video:p:t1' },
};

afterEach(() => { registerModifierCardForClip(null); registerClipKeyReader(null); registerMuybridgeReader(null); vi.restoreAllMocks(); });

describe('take-reuse-lock 1: the LTX editor Regenerate records what it sent, never an invented name', () => {
    it('no "LTX Desktop" maker; the take says the model was not reported', () => {
        const src = read('src/vendor/ltx-editor/frontend/views/editor/useRegeneration.ts');
        expect(src).not.toMatch(/modelName: 'LTX Desktop'/);
        expect(src).toMatch(/modelName: ltxEditorMaker\(/);
        expect(ltxEditorMaker('fast')).toBe(`${LTX_EDITOR_UNREPORTED} (sent "fast")`);
        expect(ltxEditorMaker(undefined)).toBe('LTX — model not reported by the editor');
    });
});

describe('take-reuse-lock 2: Reuse this recipe', () => {
    it('the words are the picture editor\'s own, verbatim', () => {
        const lightbox = read('src/components/ImageEditLightbox.tsx');
        expect(lightbox).toContain(REUSE_LABEL);
        expect(lightbox).toContain(REUSE_HINT);
    });

    it('a Change it take: the card comes back with the same engine / prompt / settings / source take — zero network calls', () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch');
        const plan = reusePlanOf(undefined, CHANGE_RECIPE)!;
        const addCard = vi.fn(() => ({ ok: true as const, cardId: 'reframe-1', reused: false }));
        const show = vi.fn(), updateShot = vi.fn();
        const r = applyReusePlan(plan, 'clip-1', { addCard, segments: () => [], updateShot, show });
        expect(r.ok).toBe(true);
        expect(addCard).toHaveBeenCalledWith('relight', 'clip-1', {
            prompt: 'make it night', preferredProvider: 'ltx-2-3-quality|day-to-night',
            data: { toolParams: { prompt: 'make it night', preferredProvider: 'ltx-2-3-quality|day-to-night', settings: { strength: 0.7 } }, sourceTake: CHANGE_RECIPE.sourceTake },
        });
        expect(show).toHaveBeenCalledWith('reframe-1');
        expect(updateShot).not.toHaveBeenCalled();
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('a shot take: the shot gets its request + the model that ran back; never its id / place / run state', () => {
        const seg = { id: 'seg-9', timelineId: 't', trackId: 'v1', start: 3, duration: 5, job: 'image-to-video', source: {}, prompt: 'a long walk', status: 'done',
            clipId: 'c9', createdAt: 0, updatedAt: 0, aspect: '2.39:1', resolution: '1080p', firstKey: 'shot-img:a' } as unknown as Segment;
        const rec = shotTakeRecipe(seg, 'kling-4|kling-4-pro');
        const plan = reusePlanOf(rec, undefined)!;
        expect(plan).toEqual({ kind: 'shot', segmentId: 'seg-9', patch: { modelPick: 'kling-4|kling-4-pro', job: 'image-to-video', prompt: 'a long walk', aspect: '2.39:1', resolution: '1080p', firstKey: 'shot-img:a' } });
        const updateShot = vi.fn();
        const r = applyReusePlan(plan, 'c9', { addCard: null, segments: () => [seg], updateShot, show: () => {} });
        expect(r.ok).toBe(true);
        expect(updateShot).toHaveBeenCalledWith('seg-9', plan.kind === 'shot' ? plan.patch : null);
    });

    it('a take with no recipe is refused loudly — nothing is guessed', () => {
        expect(reusePlanOf(undefined, undefined)).toBeNull();
        expect(reusePlanOf(undefined, { tool: 'crop', params: {}, engine: 'x', timestamp: 0 })).toBeNull();
    });

    it('THE action, through the live doors: a Bin item of a Change it take → the canvas adder, no fetch; the AD tool is the same', async () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch');
        const calls: unknown[][] = [];
        registerModifierCardForClip(((...a: unknown[]) => { calls.push(a); return { ok: true, cardId: 'reframe-7', reused: true }; }) as never);
        registerClipKeyReader(((id: string) => (id === 'clip-1' ? { kind: 'video', mediaKey: 'k-now', takes: [{ take: 1, key: 'edit-take-video:p:t1', active: false }, { take: 2, key: 'mod-relight:out', active: true }] } : null)) as never);
        useProjectStore.setState({ project: { id: 'p', binAssets: [{ id: 'b1', mediaKey: 'mod-relight:out', type: 'reframe', createdAt: 0, lineage: { recipe: CHANGE_RECIPE } }] } as never });
        useSegments.setState({ segments: [{ id: 'seg-1', clipId: 'clip-1' }] as never });
        const r = await reuseTake({ clipId: 'clip-1', take: 2 });
        expect(r.ok).toBe(true);
        expect(calls[0].slice(0, 2)).toEqual(['relight', 'clip-1']);
        // the Bin door: by the file's key (no clip given) → the recipe's own source take finds the clip
        const r2 = await reuseTake({ key: 'mod-relight:out' });
        expect(r2.ok, JSON.stringify(r2)).toBe(true);
        expect(calls[1].slice(0, 2)).toEqual(['relight', 'clip-1']);
        const ad = await getADTool('reuseTakeRecipe')!.run({ binAssetId: 'b1' });
        expect(ad.ok, ad.message).toBe(true);
        expect(calls[2].slice(0, 2)).toEqual(['relight', 'clip-1']);
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('every door calls THE action; the runner + the Change it landing keep the recipe', () => {
        expect(read('src/components/vpb/ltx/StoryTownMenuItems.tsx')).toMatch(/reuseTakeClicked\(\{ clipId: contextClip\.id, take: i \+ 1 \}\)/);
        expect(read('src/components/vpb/ltx/StoryTownMenuItems.tsx')).toMatch(/const r = await reuseTake\(which\)/);
        expect(read('src/components/vpb/BinContextMenu.tsx')).toMatch(/reuseTakeClicked\(\{ key: asset\.mediaKey \}\)/);
        expect(read('src/lib/assistant-director/ad-muybridge-tools.ts')).toMatch(/const r = await reuseTake\(/);
        expect(read('src/components/vpb/ltx/use-segment-runner.ts').match(/recipe: shotTakeRecipe\(seg, cell\.pick\)/g)?.length).toBe(2);
        expect(read('src/components/vpb/MuybridgeNodeGraph.tsx')).toMatch(/\.\.\.\(sentTake \? \{ sourceTake: sentTake \} : \{\}\)/);
    });
});

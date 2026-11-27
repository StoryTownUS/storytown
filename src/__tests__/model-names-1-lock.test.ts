// @vitest-environment jsdom
/* model-names-1 LOCK (owner OK 2026-11-26). No paid calls anywhere in this file.
   A — picture model names are TRUE: a door (manifest) that serves several models is never named for one of them
       ('Nano Banana (fal)', 'Nano Banana (Google)'); every model-facing word reads the models[] entry; ONE default model
       (studio-bridge/default-picture-model) = what each Nano Banana door sends with no pick = the Storyboard menu's pick.
   B — ONE pick: the AD names X → the pay card, the Generate window and the run all carry X (same cell, shape, quality);
       a model / W×H beside the card that the card doesn't say is held back; a director change in the window is said
       on the receipt.
   C — "put 1A on the timeline" with 1A already there → a successful no-op step ("already on the timeline — nothing
       added"), never a "didn't work" step line. */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ googleKey: 'g-key', falKey: 'f-key' }), getUserApiKey: () => undefined }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/assistant-director/ad-media', async (orig) => ({
    ...(await orig<object>()),
    adGenerateImage: vi.fn(async () => ({ providerLabel: 'Nano Banana 2 · via fal.ai', displayUrl: '', mediaKey: '', prompt: 'x', binAssetId: '', binLabel: '' })),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { PROVIDERS, getProviderById } from '@/lib/studio-bridge/registry';
import { DEFAULT_PICTURE_MODEL, defaultModelOn } from '@/lib/studio-bridge/default-picture-model';
import { falModelFor, falNanoBananaManifest } from '@/lib/studio-bridge/manifests/fal-nano-banana';
import { nanoBananaManifest } from '@/lib/studio-bridge/manifests/nano-banana';
import { getEditorProviderOptions, resolveEnginePick } from '@/components/image-editor-providers';
import { GenerateSheet } from '@/components/assistant-director/GenerateSheet';
import { makeImageCell, pictureModelNames } from '@/lib/image-tools/picture-cell';
import { estimateADJobAsync } from '@/lib/assistant-director/ad-budget';
import { askLeadIn } from '@/lib/assistant-director/ad-honesty';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { confirmChange } from '@/lib/assistant-director/ad-change-check';
import { stepLine } from '@/lib/assistant-director/ad-loop';
import { useProjectStore } from '@/stores/project-store';
import { useSegments } from '@/stores/segment-store';
import { createProject, createScene, createShotRow } from '@/lib/schema';
import type { Segment } from '@/lib/segments';
import type { GenerationRequest } from '@/lib/studio-bridge/types';
import { registerMuybridgeReader, registerSegmentAdder, registerShotTimelineSender, registerStoryboardPictures, type TimelineSnapshot } from '@/components/vpb/ltx/muybridge-handle';
import { readFileSync } from 'node:fs';

const req = (providerOptions?: Record<string, unknown>) => ({ type: 'image', capability: 'text-to-image', prompt: 'x', aspectRatio: '16:9', resolution: '2K', ...(providerOptions ? { providerOptions } : {}) }) as unknown as GenerationRequest;

describe('A — door names are never one model\'s name; one default everywhere', () => {
    it('the two Nano Banana doors are named for the door', () => {
        expect(getProviderById('fal-nano-banana')?.name).toBe('Nano Banana (fal)');
        expect(getProviderById('nano-banana')?.name).toBe('Nano Banana (Google)');
    });
    it('no picture door serving two or more models carries one of their names', () => {
        for (const m of PROVIDERS) {
            const names = new Set(m.models.filter((x) => x.unit === 'per-image').map((x) => x.name));
            if (names.size < 2) continue;
            expect(names.has(m.name), `${m.id} is named "${m.name}" — one of its models`).toBe(false);
        }
    });
    it('every door sends THE one default with no pick (Nano Banana Pro)', () => {
        expect(DEFAULT_PICTURE_MODEL.name).toBe('Nano Banana Pro');
        expect(falModelFor(req())).toBe(DEFAULT_PICTURE_MODEL.byDoor['fal-nano-banana']);
        expect((falNanoBananaManifest.requestTransformer(req()) as { url: string }).url).toBe('https://fal.run/fal-ai/nano-banana-pro');
        expect((nanoBananaManifest.requestTransformer(req()) as { url: string }).url).toContain(`/models/${DEFAULT_PICTURE_MODEL.byDoor['nano-banana']}:`);
        // and each door's default entry IS the model named Nano Banana Pro (the maker's name, never a guess)
        expect(defaultModelOn('nano-banana', nanoBananaManifest.models)?.name).toBe(DEFAULT_PICTURE_MODEL.name);
        expect(defaultModelOn('fal-nano-banana', falNanoBananaManifest.models)?.name).toBe(DEFAULT_PICTURE_MODEL.name);
    });
    it('the Storyboard picture-model menu, with nothing picked, shows that same default', () => {
        const pick = resolveEnginePick(getEditorProviderOptions('text-to-image'), undefined);
        expect(pick?.modelName).toBe(DEFAULT_PICTURE_MODEL.name);
        expect(DEFAULT_PICTURE_MODEL.byDoor[pick!.providerId as keyof typeof DEFAULT_PICTURE_MODEL.byDoor]).toBe(pick!.modelId);
    });
    it('Bible auto-roll with no model picked reads the one default (not models[0])', () => {
        expect(readFileSync('src/app/api/bible-auto-roll/route.ts', 'utf8')).toMatch(/: defaultModelOn\(provider\.id, provider\.models\)/);
    });
    it('a fal error names the model that ran, never Pro for a Nano Banana 2 run', () => {
        expect(() => falNanoBananaManifest.requestTransformer(req({ model: 'nano-banana-2', seed: 'abc' }))).toThrow(/^Nano Banana 2's Seed/);
    });
});

describe('B — one pick: the AD names X, the window shows X, the run sends X', () => {
    let el: HTMLDivElement; let root: Root;
    beforeEach(() => {
        globalThis.fetch = vi.fn(async () => new Response('{}', { status: 404 })) as unknown as typeof fetch;
        document.body.innerHTML = '';
        el = document.createElement('div'); document.body.appendChild(el);
        root = createRoot(el);
    });
    const X = 'fal-nano-banana|nano-banana-pro';
    const args = { prompt: 'Leo\'s bedroom at night, moonlight on the rocket pyjamas.', providerId: X, aspectRatio: '2.39:1' };

    it('card, window and run carry the SAME cell + size; a change in the window is said on the receipt', async () => {
        const card = await estimateADJobAsync(getADTool('generateImage')!, args);
        expect(card.cellId).toBe(X);
        const made = makeImageCell(X, '2.39:1', 'hd');
        expect(card.engine).toBe(!('error' in made.cell) ? made.cell.words : 'x');
        const onGenerate = vi.fn();
        await act(async () => { root.render(React.createElement(GenerateSheet, { initialPrompt: args.prompt, want: card.cellId, aspectRatio: '2.39:1', quality: 'hd', onGenerate, onClose: () => {} })); });
        expect((document.querySelector('.ad-gen-sheet [aria-pressed="true"]') as HTMLElement).dataset.cell).toBe(X);
        expect(document.querySelector('[data-testid="ad-gen-pixels"]')?.textContent).toBe(made.text);
        const generate = () => [...document.querySelectorAll('.ad-gen-sheet button')].find((b) => b.textContent?.trim() === 'Generate') as HTMLElement;
        await act(async () => { generate().click(); });
        expect(onGenerate).toHaveBeenLastCalledWith(expect.objectContaining({ providerId: X, aspectRatio: '2.39:1', quality: 'hd' }));
        expect(onGenerate.mock.lastCall?.[0].changedFrom).toBeUndefined();
        // the director picks Nano Banana 2 → the run is the window's, and it carries what the window opened on
        await act(async () => { (document.querySelector('.ad-gen-sheet [data-cell="fal-nano-banana|nano-banana-2"]') as HTMLElement).click(); });
        await act(async () => { generate().click(); });
        const last = onGenerate.mock.lastCall?.[0];
        expect(last.providerId).toBe('fal-nano-banana|nano-banana-2');
        expect(last.changedFrom).toMatch(/^Nano Banana Pro · via fal\.ai, 2\.39:1, HD$/);
        const r = await getADTool('generateImage')!.run({ prompt: args.prompt, providerId: last.providerId, aspectRatio: '2.39:1', quality: 'hd', windowChangedFrom: last.changedFrom });
        expect(r.message).toContain('The director changed the Generate window (it opened on Nano Banana Pro · via fal.ai, 2.39:1, HD) — this ran the window\'s pick: Nano Banana 2 · via fal.ai, 2.39:1, HD.');
    });

    it('the live sentence: a model + W×H beside the card that the card does not say is held back', () => {
        const cardText = 'Make an image? Nano Banana 2 · via fal.ai · 3168×1326. Go ahead?';
        const lead = askLeadIn('Here is the plan. I\'ll make it with Nano Banana Pro, 2560×1072.', cardText, pictureModelNames());
        expect(lead.heldBack).toEqual(['I\'ll make it with Nano Banana Pro, 2560×1072.']);
        expect(lead.kept).toBe('Here is the plan.');
        expect(lead.kind).toBe('price-not-card');
        // the card's own words are true → kept; "Nano Banana 2.1" is its own model, not "Nano Banana 2"
        expect(askLeadIn('It will be Nano Banana 2 at 3168×1326.', cardText, pictureModelNames()).heldBack).toEqual([]);
        expect(askLeadIn('Or try Nano Banana 2.1 later.', cardText, pictureModelNames()).heldBack).toHaveLength(1);
    });
});

describe('C — a shot already on the timeline is a successful no-op step', () => {
    beforeEach(() => {
        const p = createProject('Leo');
        const sc = createScene('INT. LEO\'S BEDROOM - NIGHT', 0); sc.id = 'sc1';
        p.scenes = [sc];
        p.shotRows = [createShotRow('sc1', 0, 'Leo in bed.', { id: 'sr-a', durationSeconds: 5 })];
        useProjectStore.setState({ project: p } as never);
        useSegments.getState().setAll([{ id: 'seg-a', timelineId: 'tl1', trackId: 'V1', start: 0, duration: 5, job: 'text-to-video', source: 'blank', prompt: '', status: 'idle', createdAt: 0, shotRowId: 'sr-a' } as unknown as Segment]);
        const snap = { shots: [], timeline: { id: 'tl1', name: 'Film' }, otherTimelines: [], tracks: [{ id: 'V1', name: 'V1', kind: 'video', muted: false, locked: false }],
            clips: [], segments: [], pictures: [], drafts: 0, playhead: 0, inPoint: null, outPoint: null, selectedClipIds: [], length: 0 } as unknown as TimelineSnapshot;
        registerMuybridgeReader(() => ({ ...snap, segments: useSegments.getState().segments.map((x) => ({ id: x.id, start: x.start, end: x.start + x.duration })) }) as never);
        registerSegmentAdder(() => { throw new Error('nothing may be added'); });
        registerStoryboardPictures(() => ({ pictures: [], skipped: [] }) as never);
        registerShotTimelineSender(async () => ({ ok: false, reason: 'not used' }));
    });
    it('"put 1A on the timeline" (already there) → ok after the read-back, step line says so, no "didn\'t work"', async () => {
        const args = { shotIds: '1A' };
        const r = await getADTool('sendShotsToTimeline')!.run(args);
        expect(r.ok, r.message).toBe(true);
        const checked = await confirmChange('sendShotsToTimeline', args, r);
        expect(checked.ok, checked.message).toBe(true);
        expect(checked.message).toContain('Checked: already on the timeline — nothing added.');
        const line = stepLine('sendShotsToTimeline', checked);
        expect(line).not.toMatch(/didn.t work/);
        expect(line).toMatch(/already on the timeline/);
        expect(useSegments.getState().segments).toHaveLength(1);
    });
    it('the no-op is read back: a shot that is gone from the board fails loudly', async () => {
        const r = { ok: true, message: 'Shot 1A is already on the timeline — nothing added.', data: { placedShots: [], alreadyThere: 1, alreadyRows: ['sr-a'] } };
        useSegments.getState().setAll([]);
        const checked = await confirmChange('sendShotsToTimeline', { shotIds: '1A' }, r);
        expect(checked.ok).toBe(false);
    });
});

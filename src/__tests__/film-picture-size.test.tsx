// @vitest-environment jsdom
/* LOCK (owner laws "exact size must reach the model" + "show real pixels, never tier words", Step 4c 2026-11-16).
   Live (QTD Test 4, fal Nano Banana 2, film 2.39:1): the top bar + shot card said "short side 1080 px · 2.39:1", the AD's
   confirm said 2752×1536, and the picture came back 2752×1536 (16:9) — fal's wire quietly swapped the shape.
   Now ONE answer (filmPictureSize): the shot card, the Film menu, the AD confirm and the request carry the same W×H. */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';

vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ falKey: 'f-key', openrouterKey: 'o-key' }), getUserApiKey: () => undefined }));
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({ saveProject: async () => {}, loadProject: async () => null, deleteProject: async () => {}, listProjectIds: async () => [], listProjects: async () => [] }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/storyboard', useSearchParams: () => new URLSearchParams() }));

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A real DOM render (server rendering reads the stores' INITIAL state, not the film's). */
async function textOf(node: React.ReactNode): Promise<string> {
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(node); });
    const t = el.innerHTML;
    await act(async () => { root.unmount(); });
    return t.replace(/&#x27;|&#39;/g, "'");
}
import VpbShotCard from '@/components/vpb/VpbShotCard';
import FilmTopMenu from '@/components/vpb/FilmTopMenu';
import { filmPictureSize, filmPixels, engineShape, sendPixels } from '@/lib/image-tools/picture-cell';
import { estimateADJobAsync } from '@/lib/assistant-director/ad-budget';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { useOutputAspect } from '@/stores/output-aspect-store';
import { useImageEngine } from '@/stores/image-engine-store';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { pixelSize } from '@/lib/studio-bridge/pixel-sizes';
import { makeImageCell } from '@/lib/image-tools/picture-cell';
import { NB2_SHAPES } from '@/lib/studio-bridge/manifests/fal-nano-banana';

const NB2 = { providerId: 'fal-nano-banana', modelId: 'nano-banana-2', modelName: 'Nano Banana 2' };
const COMFY = { providerId: 'comfyui', modelId: 'civic-standard-v1', modelName: 'Civic Standard' };
const TIER = /\b(720p|1080p|2K|4K)\b/i;
const noop = () => {};
// Step 4d: fal's own schema has 21:9 for Nano Banana 2 → the closest shape to 2.39:1; shape-not-resolution: at its TOP size (4K 21:9).
// shapes-menu (owner GO 2026-11-25): made at 21:9 then trimmed to EXACTLY 2.39:1 — the pixels said are the trimmed ones.
const SAID = "6336×2651 — Nano Banana 2 can't make 2.39:1; made at 21:9 (6336×2688), trimmed to 2.39:1";

beforeEach(() => {
    useOutputAspect.getState().setAspect('2.39:1');
    useImageEngine.getState().setEngine('text-to-image', 'fal-nano-banana|nano-banana-2');
});

describe('Step 4c/4d — one size answer for Nano Banana 2 + 2.39:1', () => {
    it('the answer: the closest shape fal NB2 makes (21:9), its table pixels, said plainly; no tier word', () => {
        const f = filmPictureSize(NB2, '2.39:1');
        expect(f.send).toEqual({ aspectRatio: '21:9', resolution: '4K' });   // the model's top size (its own 1K/2K/4K list)
        expect(sendPixels(NB2, f.send)).toBe('6336×2688');
        expect(sendPixels(NB2, f.send)).toBe(`${pixelSize('fal-nano-banana', 'nano-banana-2', '4K', '21:9')!.w}×${pixelSize('fal-nano-banana', 'nano-banana-2', '4K', '21:9')!.h}`);
        expect(f.text).toBe(SAID);
        expect(f.text).not.toMatch(TIER);
        expect(f.text).not.toMatch(/short side/);
    });

    it('the request: the storyboard sends filmPictureSize(...).send, and fal\'s wire keeps that exact shape', async () => {
        const src = readFileSync('src/hooks/use-vpb-generation.ts', 'utf8');
        expect(src).toMatch(/const fitSize = filmPictureSize\(chosenEngine, shotAspectRatio, shotRow \? shotPictureSizePin\(shotRow\.id\) : undefined\);/);
        expect(src).toMatch(/\.\.\.fitSize\.send,/);
        const send = filmPictureSize(NB2, '2.39:1').send;
        const m = getProviderById('fal-nano-banana')!;
        const wire = JSON.stringify(await m.requestTransformer({ type: 'image', capability: 'text-to-image', prompt: 'x', ...send, providerOptions: { model: 'nano-banana-2' } } as never, {} as never));
        expect(wire).toContain('"aspect_ratio":"21:9"');
        expect(wire).toContain('"4K"');
    });

    it('the shot card and the Film menu show the same words', async () => {
        expect(filmPixels('2.39:1')).toBe(SAID);
        const card = await textOf(
            <VpbShotCard shot={{ shotId: 's1', shotNumber: 1, shotType: 'WS', cameraMovement: 'Static', subjectDescription: 'Amanda wakes', action: 'Amanda wakes', duration: 3, imagePrompt: '', videoPrompt: '', audioDescription: '' } as never}
                index={0} state={{ status: 'idle' } as never} shotLabel="1A" cssAspect="2.39/1" generatingAll={false} hasActiveProvider
                regenFeedback="" showRegenInput={false} conceptTitle="QTD Test 4"
                onGenerateImage={noop} onUpdateStatus={noop} onUpdateFraming={noop} onUpdateAngle={noop} onToggleRegenInput={noop}
                onRegenFeedbackChange={noop} onOpenLightbox={noop} onUpdateShotStates={noop} onDownloadImage={noop} />,
        );
        expect(card).toContain(SAID.split(' — ')[0]); // storyboard-doors-3: the card says the pixels only (madeSizeLabel), no engine note
        expect(card).not.toMatch(/short side|will make/);
        expect(await textOf(<FilmTopMenu />)).toContain(SAID);
    });

    it('the AD confirm for makeShotPicture carries the same size, priced on the same send', async () => {
        const est = await estimateADJobAsync(getADTool('makeShotPicture')!, {});
        expect(est.engine).toMatch(/Nano Banana 2/);
        expect(est.quote?.sizeText).toBe(SAID);
    });
});

describe('Step 4c — an engine that has the film shape is exact', () => {
    it('your GPU (civic-standard-v1) makes 2.39:1 → 1536×640, no "can\'t make"', () => {
        expect(engineShape(COMFY, '2.39:1')).toBe('2.39:1');
        expect(filmPictureSize(COMFY, '2.39:1').text).toBe('1536×640');
    });
    it('OpenRouter NB2 has 21:9 → its closest shape, with its real pixels', () => {
        const f = filmPictureSize({ providerId: 'openrouter-image', modelId: 'google/gemini-3.1-flash-image', modelName: 'Nano Banana 2 (via OpenRouter)' }, '2.39:1');
        expect(f.send.aspectRatio).toBe('21:9');
        expect(f.text).not.toMatch(TIER);
    });
    it('an exact shape is sent as itself; no engine → the shape at the engine\'s top size (no film floor)', () => {
        expect(filmPictureSize(NB2, '16:9').text).toBe('5504×3072');
        expect(filmPictureSize(undefined, '2.39:1').text).toBe("2.39:1 at the engine's top size");
    });
});

describe('Step 4d — every shape fal Nano Banana 2 makes is ON; never a quiet 16:9', () => {
    it("fal's schema list (text-to-image + edit): all 14 shapes on the model, each with a table size at 1K/2K/4K", () => {
        expect([...NB2_SHAPES].sort()).toEqual(['21:9', '16:9', '3:2', '4:3', '5:4', '1:1', '4:5', '3:4', '2:3', '9:16', '4:1', '1:4', '8:1', '1:8'].sort());
        const m = getProviderById('fal-nano-banana')!;
        expect(m.models.find((x) => x.id === 'nano-banana-2')!.supportedAspectRatios).toEqual(NB2_SHAPES);
        for (const a of NB2_SHAPES) for (const r of ['1K', '2K', '4K']) expect(pixelSize('fal-nano-banana', 'nano-banana-2', r, a), `${a} ${r}`).not.toBeNull();
    });
    it('the wire sends every NB2 shape as itself (text-to-image and /edit), and refuses a shape it lacks loudly', async () => {
        const m = getProviderById('fal-nano-banana')!;
        const wire = async (aspectRatio: string, model: string, refs = false) => JSON.stringify(await m.requestTransformer({ type: 'image', capability: 'text-to-image', prompt: 'x', aspectRatio, resolution: '1K', providerOptions: { model },
            ...(refs ? { allReferenceImages: [{ dataUrl: 'https://x/a.png' }] } : {}) } as never, {} as never));
        for (const a of NB2_SHAPES) {
            expect(await wire(a, 'nano-banana-2')).toContain(`"aspect_ratio":"${a}"`);
            expect(await wire(a, 'nano-banana-2', true)).toContain(`"aspect_ratio":"${a}"`);
        }
        await expect(wire('2.39:1', 'nano-banana-2')).rejects.toThrow(/can't make 2\.39:1.*Nothing was sent/);
        await expect(wire('21:9', 'nano-banana-pro')).rejects.toThrow(/Nano Banana Pro on fal can't make 21:9/);
    });
    it('Make an image: a shape the engine lacks → the notice (closest shape + real size) before spending, and the request carries that shape', () => {
        useImageEngine.getState().setEngine('text-to-image', 'fal-nano-banana|nano-banana-pro');
        const m = makeImageCell('fal-nano-banana|nano-banana-pro', '21:9', 'hd');
        expect('error' in m.cell).toBe(false);
        expect(m.send.aspectRatio).toBe('16:9'); // Pro's closest to 21:9 is 16:9 — and it is SAID:
        expect(m.text).toBe("2752×1179 — Nano Banana Pro can't make 21:9; made at 16:9 (2752×1536), trimmed to 21:9");
        expect(m.send.trimTo).toBe('21:9');
        // NB2 makes 21:9 itself — no notice, never a quiet 16:9.
        const nb2 = makeImageCell('fal-nano-banana|nano-banana-2', '21:9', 'hd');
        expect(nb2.send).toEqual({ aspectRatio: '21:9', resolution: '2K' });
        expect(nb2.text).toBe('3168×1344');
    });
    it('every Make-an-image door reads makeImageCell (the AD run, its pay card, the Generate sheet, the Make box)', () => {
        for (const f of ['src/lib/assistant-director/ad-media.ts', 'src/lib/assistant-director/ad-budget.ts', 'src/components/assistant-director/GenerateSheet.tsx', 'src/lib/make-box/make-fill.ts'])
            expect(readFileSync(f, 'utf8'), f).toMatch(/makeImageCell\(/);
    });
});

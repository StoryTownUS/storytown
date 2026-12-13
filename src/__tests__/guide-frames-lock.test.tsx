// @vitest-environment jsdom
/* GUIDE FRAMES lock (owner GO 2026-12-09). LOCKS.md row "Guide Frames follow the model".
   1. the strip kind per model == its declared ModelSpec.guideFrames (the table below), and the card draws exactly that kind;
   2. pinned (Ray3.2 fal + Luma direct) sends keyframes + keyframe_indexes, index = round(time × the source's real fps),
      in time order — checked down to the request fal / Luma would receive (mock fetch, no paid call);
   3. start-end (LTX-2 19B + Distilled) sends image_url / end_image_url;
   4. a pin with no new look blocks Make it (card + run say the same reason);
   5. start_image_url / start_frame is never sent together with keyframes (card greys it, run refuses);
   6. Ray3.2 (fal) Size row == fal's schema enum (540p / 720p / 1080p, default 540p — no pixel size published), Wan 2.2
      Animate (fal) offers 580p. */
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import { TOOLS, TOOL_BY_KEY } from '@/components/vpb/tool-manifest';
import { changeEngineRows, engineSettings } from '@/components/vpb/change-card-facts';
import { guideFramesOf } from '@/lib/studio-bridge/grid';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { guideBlock, frameIndexOf, pinnedWire, type GuidePin } from '@/lib/studio-bridge/guide-frames';
import type { GenerationRequest } from '@/lib/studio-bridge/types';
import type { TruthContext } from '@/lib/studio-bridge/cell-truth';

const ALL: TruthContext = { keyBag: new Set(['falKey', 'runwayKey', 'lumaKey', 'klingAccessKey', 'klingSecretKey', 'akoolKey', 'higgsfieldKey', 'openrouterKey', 'replicateKey', 'googleKey']), gpuReachable: true, today: '2026-12-09' };
vi.mock('@/lib/studio-bridge/browser-truth', async (orig) => ({ ...(await orig<typeof import('@/lib/studio-bridge/browser-truth')>()), browserTruthContext: () => ALL }));
vi.mock('@/components/vpb/run-modifier', async (orig) => ({ ...(await orig<typeof import('@/components/vpb/run-modifier')>()),
    changeCardSizes: async () => ({ rows: [{ setting: '', label: '1472 × 624' }], shown: '' }) }));
// a Bin key → a hosted URL (the run's own reader; no Bin in this test)
vi.mock('@/lib/performance-actions', async (orig) => ({ ...(await orig<typeof import('@/lib/performance-actions')>()),
    toReadableMedia: async (k: string) => `https://host.test/${encodeURIComponent(k)}` }));
vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('no network in this test'); }));

const RAY_FAL = 'fal-luma-modify|ray-3.2-video-to-video';
const RAY_LUMA = 'luma-ray|ray-3.2';
const LTX = 'fal-ltx|ltx-2-19b';
const LTX_D = 'fal-ltx|ltx-2-19b-distilled';
const SHOT_EDIT = 'fal-ltx|ltx-2-5-shot-edit'; // LTX-LATEST 2026-12-10: keyframes (image_url + time), up to 10
/** THE table (owner GO 2026-12-09) — what each model's maker doc says about guide frames. */
const KIND: Record<string, 'pinned' | 'start-end'> = { [RAY_FAL]: 'pinned', [RAY_LUMA]: 'pinned', [LTX]: 'start-end', [LTX_D]: 'start-end', [SHOT_EDIT]: 'pinned' };
const CHANGE = TOOLS.filter(t => t.inputMedia === 'video' && t.gridJob === 'video-to-video' && t.runState === 'byok');
const ENGINES = [...new Set(CHANGE.flatMap(t => changeEngineRows(TOOL_BY_KEY[t.key]!, ALL, '').map(r => r.id)))].filter(id => !id.startsWith('comfyui|'));
const pin = (id: string, at: number, look = true, slot?: 'start' | 'end'): GuidePin => ({ id, at, frameKey: `new-pic:p:${id}-frame`, ...(look ? { lookKey: `new-pic:p:${id}-look` } : {}), ...(slot ? { slot } : {}) });
const manifest = (pick: string) => getProviderById(pick.split('|')[0])!;
const cardReq = (pick: string, cardSettings: Record<string, unknown>, extra: Partial<GenerationRequest> = {}) => ({
    type: 'video', capability: 'video-to-video', prompt: 'moonlit courtyard', sourceVideo: 'https://host.test/clip.mp4', duration: 5,
    providerOptions: { model: pick.split('|')[1], cardSettings }, ...extra,
}) as unknown as GenerationRequest;

let Node: React.ComponentType<Record<string, unknown>>;
let root: Root; let host: HTMLDivElement;
beforeAll(async () => { Node = (await import('@/components/vpb/MuybridgeModifierNode')).default as never; }, 60_000);
afterEach(() => { act(() => root?.unmount()); host?.remove(); document.body.innerHTML = ''; });
async function render(toolKey: string, data: Record<string, unknown>) {
    host = document.createElement('div'); document.body.appendChild(host);
    root = createRoot(host);
    act(() => root.render(<ReactFlowProvider><Node id={`card-${toolKey}`} data={{ toolKey, ...data }} type="reframeNode" selected={false} dragging={false} zIndex={0} isConnectable positionAbsoluteX={0} positionAbsoluteY={0} /></ReactFlowProvider>));
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    return host;
}

describe('1 · the strip follows the model', () => {
    it('every Change card engine: guideFrames == the table (Ray3.2 pinned ≤64, LTX-2 19B Start + End, the rest none)', () => {
        for (const id of ENGINES) expect(guideFramesOf(id)?.kind, id).toBe(KIND[id]);
        expect(guideFramesOf(RAY_FAL)).toEqual({ kind: 'pinned', max: 64, excludes: 'start_image_url' });
        expect(guideFramesOf(RAY_LUMA)).toEqual({ kind: 'pinned', max: 64, excludes: 'start_frame' });
        expect(guideFramesOf(SHOT_EDIT)).toEqual({ kind: 'pinned', min: 1, max: 10 }) // LTX-FIX: fal requires keyframes;
        for (const id of [LTX, LTX_D]) expect(guideFramesOf(id)).toEqual({ kind: 'start-end', start: 'image_url', end: 'end_image_url', startStrength: 'image_strength', endStrength: 'end_image_strength' });
    });
    it('a start-end model\'s keys are its own card settings (the maker\'s fields)', () => {
        for (const id of [LTX, LTX_D]) {
            const g = guideFramesOf(id)!;
            if (g.kind !== 'start-end') throw new Error('kind');
            for (const k of [g.start, g.end, g.startStrength!, g.endStrength!]) expect(engineSettings(id).map(f => f.key), `${id} ${k}`).toContain(k);
        }
    });
    for (const [tool, pick, kind] of [['restyle', RAY_FAL, 'pinned'], ['restyle', LTX, 'start-end'], ['performance-reimagine', RAY_LUMA, 'pinned'], ['restyle', 'runway|aleph2', undefined], ['edit-video', SHOT_EDIT, 'pinned']] as const) {
        it(`${tool} on ${pick}: Expand draws ${kind ?? 'no'} strip, the small card says it`, async () => {
            const el = await render(tool, { toolParams: { preferredProvider: pick, prompt: 'night' }, expanded: true, sourceVideoUrl: 'blob:x', clipDuration: 5 });
            const strip = document.body.querySelector('[data-testid="guide-frames"]') as HTMLElement | null;
            expect(strip?.dataset.kind).toBe(kind);
            expect(!!el.querySelector('[data-testid="guide-frames-mini"]')).toBe(!!kind);
            if (kind === 'start-end') {
                expect(strip!.querySelector('[data-testid="guide-spot-start"]')).not.toBeNull();
                expect(strip!.querySelector('[data-testid="guide-spot-end"]')).not.toBeNull();
                expect(strip!.querySelector('[data-testid="guide-add"]')).toBeNull(); // two fixed spots, no "+ Add"
                // the strengths sit with their spots, never as a second row; the pictures are never a settings row
                expect(strip!.querySelector('[data-setting="image_strength"]')).not.toBeNull();
                expect(document.body.querySelectorAll('[data-setting="image_url"]').length).toBe(0);
            }
            if (kind === 'pinned') expect(strip!.textContent).toMatch(pick === SHOT_EDIT ? /0\/10/ : /0\/64/);
        });
    }
});

describe('2 · pinned sends keyframes + keyframe_indexes at the real fps', () => {
    it('frame index = round(time × fps), sorted, unique, inside the clip — loud otherwise', () => {
        expect(frameIndexOf(1.5, 24)).toBe(36);
        expect(frameIndexOf(1, 29.97)).toBe(30);
        expect(pinnedWire([pin('b', 2), pin('a', 0.5)], 24, 120, 64)).toEqual({ looks: ['new-pic:p:a-look', 'new-pic:p:b-look'], indexes: [12, 48] });
        expect(() => pinnedWire([pin('a', 1), pin('b', 1.01)], 24, 120, 64)).toThrow(/same frame/);
        expect(() => pinnedWire([pin('a', 6)], 24, 120, 64)).toThrow(/past the end/);
        expect(() => pinnedWire([pin('a', 1)], 0, 120, 64)).toThrow(/frame rate/);
        expect(() => pinnedWire(Array.from({ length: 65 }, (_, i) => pin(`p${i}`, i / 10)), 24, 2000, 64)).toThrow(/At most 64/);
    });
    it('Ray3.2 on fal: the request fal receives carries the hosted looks + their source-frame indexes', async () => {
        const { changeCardSettings } = await import('@/components/vpb/run-modifier');
        const card = await changeCardSettings(RAY_FAL, {}, { pins: [pin('b', 2.5), pin('a', 0.5)], clip: 'blob:x', frames: { fps: 30, frames: 150 } });
        expect(card).toMatchObject({ keyframes: ['https://host.test/new-pic%3Ap%3Aa-look', 'https://host.test/new-pic%3Ap%3Ab-look'], keyframe_indexes: [15, 75] });
        const m = manifest(RAY_FAL);
        const t = m.requestTransformer!(cardReq(RAY_FAL, card!)) as { body: Record<string, unknown> };
        let sent: Record<string, unknown> | null = null;
        const f = vi.fn(async (_u: string, init: RequestInit) => { sent = JSON.parse(String(init.body)); return new Response(JSON.stringify({ request_id: 'r1' }), { status: 200 }); });
        vi.stubGlobal('fetch', f);
        await m.asyncLifecycle!.submit({ ...t.body }, 'fal-test-key');
        vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('no network in this test'); }));
        expect(String(f.mock.calls[0][0])).toContain('luma/agent/ray/v3.2/video-to-video');
        expect(sent).toMatchObject({ keyframes: card!.keyframes, keyframe_indexes: [15, 75] });
        expect(sent).not.toHaveProperty('start_image_url');
    });
    it('Ray3.2 direct (Luma): video.edit.keyframes [{url}] + keyframe_indexes, on agents.lumalabs.ai/v1', async () => {
        const { changeCardSettings } = await import('@/components/vpb/run-modifier');
        const card = await changeCardSettings(RAY_LUMA, {}, { pins: [pin('a', 1)], clip: 'blob:x', frames: { fps: 24, frames: 120 } });
        const t = manifest(RAY_LUMA).requestTransformer!(cardReq(RAY_LUMA, card!, { capability: 'performance-transfer' as never })) as { url: string; body: { video: { edit: Record<string, unknown> } } };
        expect(t.url).toBe('https://agents.lumalabs.ai/v1/generations');
        expect(t.body.video.edit).toMatchObject({ keyframes: [{ url: 'https://host.test/new-pic%3Ap%3Aa-look' }], keyframe_indexes: [24] });
    });
});

describe('3 · start-end sends image_url / end_image_url', () => {
    for (const pick of [LTX, LTX_D]) it(`${pick}: the Start / End looks land in fal's image_url / end_image_url`, async () => {
        const { changeCardSettings } = await import('@/components/vpb/run-modifier');
        const card = await changeCardSettings(pick, { image_strength: 0.5 }, { pins: [pin('s', 0, true, 'start'), pin('e', 5, true, 'end')], clip: 'blob:x' });
        const t = manifest(pick).requestTransformer!(cardReq(pick, card!)) as { body: Record<string, unknown> };
        expect(t.body).toMatchObject({ image_url: 'https://host.test/new-pic%3Ap%3As-look', end_image_url: 'https://host.test/new-pic%3Ap%3Ae-look', image_strength: 0.5 });
        expect(t.body).not.toHaveProperty('keyframes');
    });
});

describe('4 · a pin with no new look blocks Make it', () => {
    it('the reason, the run refusal and the disabled button say the same', async () => {
        const g = guideFramesOf(RAY_FAL);
        const bare = [pin('a', 1.2, false)];
        expect(guideBlock(g, bare)).toMatch(/original frame — give it a look/);
        const { changeCardSettings } = await import('@/components/vpb/run-modifier');
        await expect(changeCardSettings(RAY_FAL, {}, { pins: bare, clip: 'blob:x', frames: { fps: 24, frames: 120 } })).rejects.toThrow(/original frame — give it a look.*Nothing was sent or spent/);
        const el = await render('restyle', { toolParams: { preferredProvider: RAY_FAL, prompt: 'night', guidePins: bare }, sourceVideoUrl: 'blob:x', clipDuration: 5 });
        expect(el.querySelector('[data-testid="change-missing"]')?.textContent).toMatch(/original frame — give it a look/);
        const go = [...el.querySelectorAll('button')].find(b => b.textContent === 'Make it') as HTMLButtonElement;
        expect(go.disabled).toBe(true);
        expect(el.querySelector('[data-testid="guide-frames-mini"]')?.textContent).toMatch(/1 pinned.*original frame/);
    });
});

describe('5 · start_image_url never rides with keyframes', () => {
    it('card: First frame look greyed "Guide frames are in use" while pins exist; run + wire refuse both', async () => {
        const el = await render('restyle', { toolParams: { preferredProvider: RAY_FAL, prompt: 'night', guidePins: [pin('a', 1)] }, sourceVideoUrl: 'blob:x', clipDuration: 5 });
        const row = el.querySelector('[data-setting="start_image_url"]') as HTMLElement;
        expect(row.dataset.off).toBe('guide-frames');
        expect(row.textContent).toMatch(/Guide frames are in use/);
        expect(guideBlock(guideFramesOf(RAY_FAL), [pin('a', 1)], { start_image_url: ['new-pic:p:x'] })).toMatch(/can't take a First frame look/);
        const both = { start_image_url: ['https://host.test/first.png'], keyframes: ['https://host.test/k.png'], keyframe_indexes: [3] };
        expect(() => manifest(RAY_FAL).requestTransformer!(cardReq(RAY_FAL, both))).toThrow(/can't go together/);
        expect(() => manifest(RAY_FAL).requestTransformer!(cardReq(RAY_FAL, { keyframes: ['https://host.test/k.png'], keyframe_indexes: [3] }, { firstFrame: 'https://host.test/f.png' } as never))).toThrow(/can't go together/);
        expect(() => manifest(RAY_LUMA).requestTransformer!(cardReq(RAY_LUMA, { start_frame: ['https://host.test/f.png'], keyframes: ['https://host.test/k.png'], keyframe_indexes: [3] }))).toThrow(/exclusive/);
    });
});

describe('6 · the maker\'s own size words', () => {
    // fal schema luma/agent/ray/v3.2/video-to-video `resolution` enum (read 2026-12-09); no pixel size is published.
    it('Ray3.2 (fal) Size row == 540p / 720p / 1080p, default 540p; sent + priced as picked', () => {
        const row = engineSettings(RAY_FAL).find(f => f.kind === 'choice' && f.size);
        expect(row).toMatchObject({ key: 'resolution', sendAs: 'resolution', def: '540p' });
        expect(row!.kind === 'choice' && row!.choices.map(c => c.value)).toEqual(['540p', '720p', '1080p']);
        const m = manifest(RAY_FAL);
        const t = m.requestTransformer!(cardReq(RAY_FAL, { resolution: '1080p' })) as { body: Record<string, unknown> };
        expect(t.body.resolution).toBe('1080p');
        expect(m.costEstimator!(cardReq(RAY_FAL, { resolution: '1080p' })).min).toBe(2.16); // fal: 5 s 1080p $2.16
    });
    it('Wan 2.2 Animate (fal) offers 480p / 580p / 720p (fal\'s enum, default 480p), 580p priced at fal\'s $0.06', () => {
        const id = 'fal-wan-animate-replace|fal-ai/wan/v2.2-14b/animate/replace';
        const row = engineSettings(id).find(f => f.kind === 'choice' && f.size);
        expect(row!.kind === 'choice' && row!.choices.map(c => c.value)).toEqual(['480p', '580p', '720p']);
        const m = manifest(id);
        const req = cardReq(id, { resolution: '580p' }, { firstFrame: 'https://host.test/c.png', capability: 'performance-transfer' as never } as never);
        expect((m.requestTransformer!(req) as { body: Record<string, unknown> }).body.resolution).toBe('580p');
        expect(m.costEstimator!(req).min).toBeCloseTo(5 * 24 / 16 * 0.06, 4);
    });
    it('the card draws the maker\'s words in the Size slot (never "size follows the engine")', async () => {
        const el = await render('restyle', { toolParams: { preferredProvider: RAY_FAL, prompt: 'night' }, sourceVideoUrl: 'blob:x', clipDuration: 5 });
        const size = el.querySelector('[data-testid="change-size-maker"]') as HTMLElement;
        expect(size).not.toBeNull();
        expect(size.textContent).toMatch(/540p/);
        expect(el.textContent).not.toMatch(/size follows the engine/);
        expect(el.querySelectorAll('[data-setting="resolution"]').length).toBe(1); // once, in the Size slot
    });
});

describe('7 · a picture card wires into a Change it card\'s picture slot (the per-port tool-input rule)', () => {
    it('picture → slot connects; a clip / sound is refused with a plain sentence', async () => {
        const { resolveToolInputConnection, isToolInputHandle, CHANGE_HANDLES } = await import('@/components/vpb/muybridge-connect');
        expect(isToolInputHandle(CHANGE_HANDLES.pictureIn)).toBe(true);
        expect(resolveToolInputConnection({ sourceNodeId: 'pic', targetNodeId: 'card', sourceKind: 'picture', targetHandle: CHANGE_HANDLES.pictureIn })).toMatchObject({ ok: true, targetHandle: CHANGE_HANDLES.pictureIn });
        for (const k of ['shot', 'sound'] as const) {
            const r = resolveToolInputConnection({ sourceNodeId: 'x', targetNodeId: 'card', sourceKind: k, targetHandle: CHANGE_HANDLES.pictureIn });
            expect(r.ok, k).toBe(false);
        }
    });
    it('a wired picture card fills the slot with its Bin picture (the same field the picker writes)', async () => {
        const onToolParamsChange = vi.fn();
        host = document.createElement('div'); document.body.appendChild(host);
        root = createRoot(host);
        const nodes = [{ id: 'leo', type: 'importNode', position: { x: 0, y: 0 }, data: { mediaKey: 'new-pic:p:leo', mediaType: 'image', label: 'Leo — space-suit look' } }];
        const edges = [{ id: 'e1', source: 'leo', target: 'card-replace-char', sourceHandle: 'out', targetHandle: 'change-picture-in' }];
        act(() => root.render(<ReactFlowProvider initialNodes={nodes} initialEdges={edges}><Node id="card-replace-char" data={{ toolKey: 'replace-char', toolParams: { preferredProvider: 'runway|act-two', prompt: 'space suit' }, sourceVideoUrl: 'blob:x', onToolParamsChange }} type="reframeNode" selected={false} dragging={false} zIndex={0} isConnectable positionAbsoluteX={0} positionAbsoluteY={0} /></ReactFlowProvider>));
        await act(async () => { await new Promise(r => setTimeout(r, 0)); });
        expect(onToolParamsChange).toHaveBeenCalledWith('card-replace-char', expect.objectContaining({ characterImageKey: 'new-pic:p:leo' }));
    });
    it('the card shows the port on its picture slot', async () => {
        const el = await render('replace-char', { toolParams: { preferredProvider: 'runway|act-two', prompt: 'space suit' }, sourceVideoUrl: 'blob:x' });
        expect(el.querySelector('[data-testid="change-picture-in"]')).not.toBeNull();
    });
});

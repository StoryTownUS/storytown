/* LOCK · Marey Realism V1.5 (owner GO 2026-11-29, Job B). Moonvalley's licensed-footage video model on fal, every door:
   text-to-video, image-to-video, Motion Transfer, Pose Transfer. Checks, with NO paid call:
     - the body each door sends, built from a shot, uses only fal's own field names/enums (copied below from
       https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=moonvalley/marey/<endpoint>, read 2026-11-29);
     - the exact size string reaches the wire (shape → 1920x1080 …), real pixels in the table;
     - a shape Marey doesn't make is refused in plain words (nothing sent);
     - the price = the fal page ($1.50 / 5 s, $3.00 / 10 s, $2.00 per transfer);
     - menus: the shot grid carries words + first frame, Recast carries both transfers; unproven until a real run;
     - Avoid / Seed / Prompt strength rows are on for Marey (panel and AD read the same answer). */
import { describe, it, expect, vi } from 'vitest';
// OFF 2026-11-29 (owner): fal sunsets Marey Nov 30, 2026 and it already answers 422; Moonvalley's API is a waitlist.
// The manifests stay on file but are NOT registered; the menu/route checks are skipped until it is switched back on.

const sent = vi.hoisted(() => ({ list: [] as Array<{ req: unknown; provider?: string }> }));
vi.mock('@/lib/studio-bridge/routing', async (orig) => ({
    ...(await orig<typeof import('@/lib/studio-bridge/routing')>()),
    route: vi.fn(async (req: unknown, _bag: unknown, opts?: { preferredProvider?: string }) => {
        sent.list.push({ req, provider: opts?.preferredProvider });
        return { provider: opts?.preferredProvider, capability: 'performance-transfer', outputUrl: 'data:video/mp4;base64,AAAA', cost: 2 };
    }),
}));

import {
    FAL_MAREY_MANIFEST, FAL_MAREY_TRANSFER_MANIFEST, MAREY_DEFAULT_NEGATIVE, MAREY_MOTION, MAREY_POSE, MAREY_T2V, MAREY_I2V,
} from '@/lib/studio-bridge/off-models/fal-marey';
import { shotProviderOptions } from '@/lib/ai/video-provider-options';
import { estimateCost } from '@/lib/studio-bridge/cost';
import { GRID } from '@/lib/studio-bridge/grid';
import { toolEngines } from '@/lib/studio-bridge/tool-engines';
import { cellBaseFacts } from '@/lib/studio-bridge/cell-facts';
import { sizeText } from '@/lib/studio-bridge/pixel-table';
import { promptStrengthFor, takesNegativeAndSeed } from '@/lib/capability-map';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { runPerfTransferCell } from '@/lib/ai/perf-transfer-router';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

// fal's input properties + enums, copied from the four openapi schemas (2026-11-29).
const SCHEMA: Record<string, string[]> = {
    [MAREY_T2V]: ['prompt', 'duration', 'dimensions', 'guidance_scale', 'seed', 'negative_prompt'],
    [MAREY_I2V]: ['prompt', 'duration', 'image_url', 'dimensions', 'guidance_scale', 'seed', 'negative_prompt'],
    [MAREY_MOTION]: ['prompt', 'video_url', 'seed', 'reference_image_url', 'negative_prompt', 'first_frame_image_url'],
    [MAREY_POSE]: ['prompt', 'video_url', 'seed', 'reference_image_url', 'negative_prompt', 'first_frame_image_url'],
};
const T2V_DIMS = ['1920x1080', '1152x1152', '1536x1152', '1152x1536'];
const I2V_DIMS = ['1920x1080', '1080x1920', '1152x1152', '1536x1152', '1152x1536'];

/** A shot's request as the shot runner sends it (shotSettings → shotProviderOptions). */
const shotReq = (o: { capability: 'text-to-video' | 'image-to-video'; aspect: string; seconds: number; resolution?: string; seed?: number; negativePrompt?: string; promptStrength?: number }) => ({
    type: 'video', capability: o.capability, prompt: 'A paper boat drifts on a rainy street',
    duration: o.seconds, aspectRatio: o.aspect, resolution: o.resolution ?? '1080p',
    ...(o.capability === 'image-to-video' ? { firstFrame: 'https://cdn.example.com/first.png' } : {}),
    providerOptions: shotProviderOptions({ modelId: 'marey-realism-v1.5', seed: o.seed, negativePrompt: o.negativePrompt, promptStrength: o.promptStrength } as never),
}) as unknown as GenerationRequest;

const bodyOf = (m: typeof FAL_MAREY_MANIFEST, req: GenerationRequest) => {
    const b = { ...(m.requestTransformer(req).body as Record<string, unknown>) };
    const endpoint = b._endpoint as string;
    delete b._endpoint;
    return { endpoint, b };
};

describe('Marey text / image to video — the wire', () => {
    it('words → t2v: the exact size, length, seed, negative prompt and guidance reach fal, in fal\'s field names', () => {
        const { endpoint, b } = bodyOf(FAL_MAREY_MANIFEST, shotReq({ capability: 'text-to-video', aspect: '4:3', seconds: 10, seed: 42, negativePrompt: 'no rain', promptStrength: 12 }));
        expect(endpoint).toBe(MAREY_T2V);
        expect(b).toEqual({ prompt: 'A paper boat drifts on a rainy street', duration: '10s', dimensions: '1536x1152', seed: 42, negative_prompt: 'no rain', guidance_scale: 12 });
        expect(Object.keys(b).every((k) => SCHEMA[MAREY_T2V].includes(k))).toBe(true);
        expect(T2V_DIMS).toContain(b.dimensions);
    });
    it('first frame → i2v: image_url = the first frame; 9:16 = 1080x1920; nothing set = fal\'s default negative, no seed', () => {
        const { endpoint, b } = bodyOf(FAL_MAREY_MANIFEST, shotReq({ capability: 'image-to-video', aspect: '9:16', seconds: 5 }));
        expect(endpoint).toBe(MAREY_I2V);
        expect(b).toEqual({ prompt: 'A paper boat drifts on a rainy street', duration: '5s', dimensions: '1080x1920', image_url: 'https://cdn.example.com/first.png', negative_prompt: MAREY_DEFAULT_NEGATIVE });
        expect(Object.keys(b).every((k) => SCHEMA[MAREY_I2V].includes(k))).toBe(true);
        expect(I2V_DIMS).toContain(b.dimensions);
    });
    it('every shape maps to its own size string', () => {
        for (const [aspect, dims] of [['16:9', '1920x1080'], ['1:1', '1152x1152'], ['4:3', '1536x1152'], ['3:4', '1152x1536']]) {
            expect(bodyOf(FAL_MAREY_MANIFEST, shotReq({ capability: 'text-to-video', aspect, seconds: 5 })).b.dimensions).toBe(dims);
        }
    });
    it('a shape / size / length Marey does not make is refused in plain words — nothing sent', () => {
        expect(() => FAL_MAREY_MANIFEST.requestTransformer(shotReq({ capability: 'text-to-video', aspect: '9:16', seconds: 5 })))
            .toThrow(/Marey Realism V1\.5 makes 1920×1080 \(16:9\), 1152×1152 \(1:1\), 1536×1152 \(4:3\), 1152×1536 \(3:4\) from words — not a 9:16 shot \(1080×1920 only from a first frame\)\. Nothing was sent\./);
        expect(() => FAL_MAREY_MANIFEST.requestTransformer(shotReq({ capability: 'image-to-video', aspect: '21:9', seconds: 5 }))).toThrow(/not a 21:9 shot\. Nothing was sent/);
        expect(() => FAL_MAREY_MANIFEST.requestTransformer(shotReq({ capability: 'text-to-video', aspect: '16:9', seconds: 5, resolution: '720p' }))).toThrow(/one size per shape/);
        expect(() => FAL_MAREY_MANIFEST.requestTransformer(shotReq({ capability: 'text-to-video', aspect: '16:9', seconds: 8 }))).toThrow(/5 s or 10 s clips only — 8 s/);
    });
    it.skip('real pixels in the size table (never "1080p")', () => {
        expect(sizeText('fal-marey', 'marey-realism-v1.5', '1080p', '16:9')).toBe('1920×1080');
        expect(sizeText('fal-marey', 'marey-realism-v1.5', '1080p', '3:4')).toBe('1152×1536');
        expect(sizeText('fal-marey', 'marey-realism-v1.5', '1080p', '9:16')).toBe('1080×1920');
    });
});

describe('Marey Motion / Pose Transfer — the wire', () => {
    const tReq = (model: string, picture?: string) => ({
        type: 'video', capability: 'performance-transfer', prompt: 'A knight in armour', sourceVideo: 'https://cdn.example.com/actor.mp4',
        ...(picture ? { firstFrame: picture } : {}), duration: 6, providerOptions: { model, seed: 7 },
    }) as unknown as GenerationRequest;
    for (const ep of [MAREY_MOTION, MAREY_POSE]) {
        it(`${ep}: clip = video_url, picture = reference_image_url, fal's example first frame never used`, () => {
            const { endpoint, b } = bodyOf(FAL_MAREY_TRANSFER_MANIFEST, tReq(ep, 'https://cdn.example.com/hero.png'));
            expect(endpoint).toBe(ep);
            expect(b).toEqual({ prompt: 'A knight in armour', video_url: 'https://cdn.example.com/actor.mp4', reference_image_url: 'https://cdn.example.com/hero.png',
                seed: 7, negative_prompt: MAREY_DEFAULT_NEGATIVE, first_frame_image_url: null });
            expect(Object.keys(b).every((k) => SCHEMA[ep].includes(k))).toBe(true);
            expect(bodyOf(FAL_MAREY_TRANSFER_MANIFEST, tReq(ep)).b.reference_image_url).toBeUndefined();
        });
    }
    it('no clip / no words → a plain refusal', () => {
        expect(() => FAL_MAREY_TRANSFER_MANIFEST.requestTransformer({ ...tReq(MAREY_POSE), sourceVideo: undefined } as never)).toThrow(/needs the clip/);
        expect(() => FAL_MAREY_TRANSFER_MANIFEST.requestTransformer({ ...tReq(MAREY_MOTION), prompt: '' } as never)).toThrow(/needs words/);
    });
    it.skip('Recast\'s one run (runPerfTransferCell) sends the picked Marey door + model through route()', async () => {
        sent.list = [];
        await runPerfTransferCell({ cell: `fal-marey-transfer|${MAREY_POSE}`, drivingVideoUrl: 'https://cdn.example.com/actor.mp4', characterImageUrl: 'https://cdn.example.com/hero.png', prompt: 'A knight', duration: 5 },
            { FAL_KEY: 'fal-fake-key-123456' } as never).catch((e) => { throw e; });
        expect(sent.list).toHaveLength(1);
        expect(sent.list[0].provider).toBe('fal-marey-transfer');
        const req = sent.list[0].req as GenerationRequest;
        expect((req as unknown as { providerOptions: { model: string } }).providerOptions.model).toBe(MAREY_POSE);
        expect((FAL_MAREY_TRANSFER_MANIFEST.requestTransformer(req).body as Record<string, unknown>).video_url).toBe('https://cdn.example.com/actor.mp4');
    });
});

describe('Marey — price = the fal page', () => {
    const price = (m: typeof FAL_MAREY_MANIFEST, req: GenerationRequest) => estimateCost(m, req);
    it('$1.50 for 5 s, $3.00 for 10 s (words or first frame); $2.00 per transfer at any length', () => {
        expect(price(FAL_MAREY_MANIFEST, shotReq({ capability: 'text-to-video', aspect: '16:9', seconds: 5 }))).toMatchObject({ min: 1.5, max: 1.5 });
        expect(price(FAL_MAREY_MANIFEST, shotReq({ capability: 'image-to-video', aspect: '16:9', seconds: 10 }))).toMatchObject({ min: 3, max: 3 });
        for (const model of [MAREY_MOTION, MAREY_POSE]) {
            expect(price(FAL_MAREY_TRANSFER_MANIFEST, { type: 'video', capability: 'performance-transfer', prompt: 'x', duration: 9, providerOptions: { model } } as never)).toMatchObject({ min: 2, max: 2 });
        }
    });
});

describe('Marey — menus, the AD and proof', () => {
    const cells = GRID.flatMap((r) => r.cells);
    it.skip('the shot grid has one Marey row with words + first frame; Recast lists Motion and Pose Transfer', () => {
        const shot = cells.find((c) => c.menuId === 'fal-marey|marey-realism-v1.5')!;
        expect(shot.jobs).toEqual(expect.arrayContaining(['text-to-video', 'image-to-video']));
        expect(GRID.find((r) => r.cells.includes(shot))!.name).toBe('Marey Realism V1.5');
        const all = new Set<string>(); for (const c of cells) { const f = cellBaseFacts(c).keyField; if (f) all.add(f); }
        const recast = toolEngines('video-to-video', { keyBag: all, gpuReachable: true, today: '2026-11-29' }, { ability: 'performance-transfer' }).map((e) => e.cell.menuId);
        expect(recast).toEqual(expect.arrayContaining([`fal-marey-transfer|${MAREY_MOTION}`, `fal-marey-transfer|${MAREY_POSE}`]));
    });
    it.skip('unproven until a real run (no fake proof)', () => {
        expect(getProviderById('fal-marey')?.wireVerified).toBe(false);
        expect(getProviderById('fal-marey-transfer')?.wireVerified).toBe(false);
        for (const c of cells.filter((x) => x.door.manifestId.startsWith('fal-marey'))) expect(c.proven).toBe(false);
    });
    it('Avoid, Seed and Prompt strength (0–20, centred on 10) are on for Marey', () => {
        expect(takesNegativeAndSeed('fal-marey')).toBe(true);
        expect(takesNegativeAndSeed('comfyui')).toBe(true);
        expect(takesNegativeAndSeed('fal-kling-v4')).toBe(false);
        expect(promptStrengthFor('fal-marey')).toEqual({ min: 0, max: 20, step: 0.5, def: 10 });
    });
});

describe('Marey is OFF (owner 2026-11-29: fal sunset Nov 30, 2026)', () => {
    it('neither Marey manifest is registered, so no menu, AD list or run can offer it', async () => {
        const { getProviderById } = await import('@/lib/studio-bridge/registry');
        expect(getProviderById('fal-marey')).toBeUndefined();
        expect(getProviderById('fal-marey-transfer')).toBeUndefined();
    });
});

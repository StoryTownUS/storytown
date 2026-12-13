/* GPT Image 2.6 on fal (owner 2026-12-11): the SAME rows as the OpenAI door gain a fal cell (no duplicate rows), the
   wire body copies fal's schema (sizes = the OpenAI door's real pixels, mask_url on a mask edit), and the AD's OpenAI
   image guide opens for the fal door too. No paid calls — only the request builder runs. */
import { describe, it, expect } from 'vitest';
import { GRID } from '@/lib/studio-bridge/grid';
import { falGptImageManifest as m } from '@/lib/studio-bridge/manifests/fal-gpt-image';
import { guidesFor } from '@/lib/assistant-director/ad-maker-guides';
import type { GenerationRequest } from '@/lib/studio-bridge/types';
import { FAL_GPT_TABLE, pixelSize } from '@/lib/studio-bridge/pixel-table';

const req = (r: Partial<GenerationRequest> & Record<string, unknown>) =>
    ({ type: 'image', capability: 'text-to-image', prompt: 'a lighthouse', ...r }) as GenerationRequest;
const wire = (r: Record<string, unknown>) => m.requestTransformer(req(r)) as { url: string; body: Record<string, unknown> };

describe('GPT Image 2.6 — fal door', () => {
    it.each(['GPT-Image-2.6 Sunburst', 'GPT-Image-2.6 Flare'])('%s is ONE grid row with an OpenAI cell and a fal cell (not proven)', (name) => {
        const rows = GRID.filter((r) => r.name === name);
        expect(rows).toHaveLength(1);
        const doors = rows[0].cells.map((c) => c.door.manifestId);
        expect(doors).toEqual(expect.arrayContaining(['openai', 'fal-gpt-image']));
        const fal = rows[0].cells.find((c) => c.door.manifestId === 'fal-gpt-image')!;
        expect(fal.proven).toBe(false);
        expect(fal.price).toBe(0.053);
        expect(fal.jobs).toEqual(expect.arrayContaining(['text-to-image', 'image-edit']));
    });

    it('make a picture → text-to-image endpoint, a real 16:9 size, every setting sent', () => {
        const w = wire({ aspectRatio: '16:9', resolution: '4K', providerOptions: { model: 'gpt-image-2.6-flare' } });
        expect(w.url).toBe('https://fal.run/openai/gpt-image-2.6/flare/text-to-image');
        expect(w.body).toMatchObject({ image_size: { width: 3840, height: 2160 }, quality: 'high', reasoning_effort: 'high', background: 'auto', output_format: 'png', enable_safety_checker: true, num_images: 1 });
        expect(w.body).not.toHaveProperty('output_compression');
    });

    // LOCK (Axon review 2026-12-11): 16:9 went out as 1536×1024 (3:2, copied from the OpenAI door).
    it.each(['1K', '2K', '4K', undefined])('16:9 at %s → a 16:9 size reaches the body, never 1536×1024', (resolution) => {
        for (const capability of ['text-to-image', 'instruct-edit']) {
            const { width, height } = wire({ capability, aspectRatio: '16:9', resolution, image: capability === 'instruct-edit' ? 'https://x/a.png' : undefined }).body.image_size as { width: number; height: number };
            expect(`${width}x${height}`).not.toBe('1536x1024');
            expect(Math.abs(width / height - 16 / 9)).toBeLessThan(0.02);
        }
    });

    it('every size the door offers is legal for fal (×16, edge ≤3840, ratio ≤3:1, 655,360–8,294,400 px), true to its shape, and what the menus show', () => {
        for (const [setting, row] of Object.entries(FAL_GPT_TABLE)) for (const [shape, sz] of Object.entries(row)) {
            const [w, h] = sz.split('x').map(Number);
            const where = `${setting} ${shape} ${sz}`;
            expect(w % 16 === 0 && h % 16 === 0, where).toBe(true);
            expect(Math.max(w, h), where).toBeLessThanOrEqual(3840);
            expect(Math.max(w, h) / Math.min(w, h), where).toBeLessThanOrEqual(3);
            expect(w * h, where).toBeGreaterThanOrEqual(655_360);
            expect(w * h, where).toBeLessThanOrEqual(8_294_400);
            const [a, b] = shape.split(':').map(Number);
            expect(Math.abs(w / h - a / b) / (a / b), where).toBeLessThan(0.02);
            expect(wire({ aspectRatio: shape, resolution: setting }).body.image_size, where).toEqual({ width: w, height: h });
            for (const x of m.models) expect(pixelSize('fal-gpt-image', x.id, setting, shape), where).toMatchObject({ w, h });
        }
        expect(FAL_GPT_TABLE['4K']['16:9']).toBe('3840x2160');
        expect(() => wire({ aspectRatio: '21:9' })).toThrow(/Nothing was sent/);
    });

    it('the price says what it is quoted at (fal\'s one 1024×1024 example)', () => {
        for (const x of m.models) expect(x.priceAt).toMatch(/^1024×1024/);
        expect(m.costEstimator(req({})).unit).toMatch(/1024×1024/);
    });

    it('mask edit → /edit with image_urls + mask_url, size follows the source; no mask = loud', () => {
        const w = wire({ capability: 'inpaint', image: 'https://x/src.png', mask: 'https://x/mask.png' });
        expect(w.url).toBe('https://fal.run/openai/gpt-image-2.6/sunburst/edit');
        expect(w.body).toMatchObject({ image_urls: ['https://x/src.png'], mask_url: 'https://x/mask.png', image_size: 'auto' });
        expect(() => wire({ capability: 'inpaint', image: 'https://x/src.png' })).toThrow(/mask/);
    });

    it('a model the door does not sell is a loud stop, never a swap', () => {
        expect(() => wire({ providerOptions: { model: 'gpt-image-2.5-flare' } })).toThrow(/Nothing was sent/);
    });

    it('the AD opens OpenAI\'s image guide for the fal door', () => {
        for (const x of m.models) expect(guidesFor(x.name).map((g) => g.name)).toContain('maker-openai-image');
    });
});

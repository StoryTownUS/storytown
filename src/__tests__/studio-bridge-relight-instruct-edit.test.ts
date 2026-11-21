/* ═══════════════════════════════════════════════════════════════
   t_93381fba — relight + instruct-edit capabilities (per tested model),
   Google never offered for remove-bg/upscale, clean display names.

   Live test ground truth (Axon 2026-10-12, Google key, nano-banana):
     - relight (warm sunset, "make it sunny")  → GOOD
     - remove-background                        → FAKE (grey checkerboard baked into JPEG)
     - upscale                                   → NOT an upscale (same pixels, repainted)
   So nano-banana gets 'relight' + 'instruct-edit' but NEVER
   'remove-background' or 'upscale'.

   t_fae58bc1 (2026-10-12, Axon live test): fal-iclight relocates/repaints the
   WHOLE background instead of just relighting — DEREGISTERED (capabilities: []).
   nano-banana is now the ONLY verified 'relight' provider.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { getProvidersForCapability, getVerifiedProvidersForCapability } from '@/lib/studio-bridge/registry';
import { executeManifest } from '@/lib/studio-bridge/routing';
import { falIclightManifest } from '@/lib/studio-bridge/manifests/fal-iclight';
import { falFluxKontextManifest } from '@/lib/studio-bridge/manifests/fal-flux-kontext';
import { falSeedreamEditManifest } from '@/lib/studio-bridge/manifests/fal-seedream-edit';
import { falFaceEnhanceManifest } from '@/lib/studio-bridge/manifests/fal-skin';
import { falNanoBananaManifest } from '@/lib/studio-bridge/manifests/fal-nano-banana';
import { nanoBananaManifest } from '@/lib/studio-bridge/manifests/nano-banana';

const GOOGLE_ONLY = { GOOGLE_AI_API_KEY: 'g-test' };
const FAL_ONLY = { FAL_KEY: 'fal-test' };
const BOTH = { GOOGLE_AI_API_KEY: 'g-test', FAL_KEY: 'fal-test' };

describe('relight — nano-banana only (fal-iclight deregistered, t_fae58bc1)', () => {
    it('google only → [nano-banana]', () => {
        const providers = getVerifiedProvidersForCapability('relight', GOOGLE_ONLY);
        expect(providers.map(p => p.id)).toEqual(['nano-banana', 'google-nano-banana-21']);
    });

    it('both keys → nano-banana only (fal-iclight no longer declares relight)', () => {
        const providers = getVerifiedProvidersForCapability('relight', BOTH);
        expect(providers.map(p => p.id)).toEqual(['nano-banana', 'google-nano-banana-21']);
    });

    it('fal-iclight declares no capabilities (deregistered — not image-edit, not relight)', () => {
        expect(falIclightManifest.capabilities).toEqual([]);
    });
});

describe('instruct-edit — nano-banana (1), fal-nano-banana & fal-flux-kontext (2), fal-seedream-edit (3)', () => {
    it('google + fal → nano-banana, fal-nano-banana, kontext, seedream in that order', () => {
        const providers = getVerifiedProvidersForCapability('instruct-edit', BOTH);
        expect(providers.map(p => p.id)).toEqual(['nano-banana', 'google-nano-banana-21', 'fal-nano-banana', 'fal-flux-kontext', 'fal-seedream-edit']) // NB 2.1 proven 2026-11-06;
    });

    it('fal-nano-banana declares instruct-edit so a location wall uses the same model as its main picture', () => {
        // t_b0b9246e (owner-approved 2026-10-30): a location's four walls are EDITS of its
        // main picture; both must come from Nano Banana Pro Edit so the room matches.
        expect(falNanoBananaManifest.capabilities).toContain('instruct-edit');
    });

    it('fal-flux-kontext and fal-seedream-edit declare instruct-edit, not image-edit', () => {
        expect(falFluxKontextManifest.capabilities).toContain('instruct-edit');
        expect(falFluxKontextManifest.capabilities).not.toContain('image-edit');
        expect(falSeedreamEditManifest.capabilities).toContain('instruct-edit');
        expect(falSeedreamEditManifest.capabilities).not.toContain('image-edit');
        // Seedream keeps character-composite
        expect(falSeedreamEditManifest.capabilities).toContain('character-composite');
    });
});

describe("'image-edit' is now the Face tool ONLY (Face Enhancement, then CodeFormer)", () => {
    // CodeFormer joined the Face tool when it passed its live test (2026-11-06, wireVerified true);
    // Face Enhancement stays first (priority 1 = the default when nothing is picked).
    it('google + fal → [fal-face-enhance, fal-codeformer] only', () => {
        const providers = getVerifiedProvidersForCapability('image-edit', BOTH);
        expect(providers.map(p => p.id)).toEqual(['fal-face-enhance', 'fal-codeformer']);
    });

    it('fal-face-enhance still declares image-edit', () => {
        expect(falFaceEnhanceManifest.capabilities).toEqual(['image-edit']);
    });
});

describe("Google (nano-banana) is never offered for remove-background or upscale (live test: both FAKE)", () => {
    it("remove-background — google only → [] (no verified google provider)", () => {
        const providers = getVerifiedProvidersForCapability('remove-background', GOOGLE_ONLY);
        expect(providers).toEqual([]);
    });

    it('remove-background — fal only → [fal-birefnet, fal-bria-rmbg]', () => {
        const providers = getVerifiedProvidersForCapability('remove-background', FAL_ONLY);
        expect(providers.map(p => p.id)).toEqual(['fal-birefnet', 'fal-bria-rmbg']);
    });

    it('nano-banana never declares remove-background or upscale', () => {
        expect(nanoBananaManifest.capabilities).not.toContain('remove-background');
        expect(nanoBananaManifest.capabilities).not.toContain('upscale');
    });

    it("upscale — google only → [] (no google upscale provider exists)", () => {
        const providers = getProvidersForCapability('upscale', GOOGLE_ONLY);
        expect(providers).toEqual([]);
    });
});

describe('nano-banana requestTransformer — relight/instruct-edit send the source image + prompt, keep aspect', () => {
    it('relight: sends inline image data + prompt text part, no forced default aspect', () => {
        const wire = nanoBananaManifest.requestTransformer({
            type: 'image',
            capability: 'relight',
            prompt: 'warm sunset light from the left',
            image: 'data:image/png;base64,AAAA',
            aspectRatio: '16:9',
        });
        const body = wire.body as { contents: Array<{ parts: Array<Record<string, unknown>> }> };
        const parts = body.contents[0].parts;
        expect(parts.some(p => 'inline_data' in p)).toBe(true);
        expect(parts.some(p => p.text === 'warm sunset light from the left')).toBe(true);
        const cfg = (body.generationConfig as { imageConfig?: { aspectRatio?: string } }).imageConfig;
        expect(cfg?.aspectRatio).toBe('16:9'); // keeps the source's own ratio, not a forced default
    });

    it('instruct-edit: sends inline image data + prompt text part', () => {
        const wire = nanoBananaManifest.requestTransformer({
            type: 'image',
            capability: 'instruct-edit',
            prompt: 'make the coat blue',
            image: 'data:image/png;base64,AAAA',
        });
        const body = wire.body as { contents: Array<{ parts: Array<Record<string, unknown>> }> };
        const parts = body.contents[0].parts;
        expect(parts.some(p => 'inline_data' in p)).toBe(true);
        expect(parts.some(p => p.text === 'make the coat blue')).toBe(true);
    });
});

describe('fal-nano-banana instruct-edit dispatches to /edit (t_b0b9246e, mocked fetch)', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('sends prompt + image to fal-ai/nano-banana-pro/edit, image in image_urls, key from the key bag', async () => {
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ images: [{ url: 'https://v3b.fal.media/files/nbp-edit.png' }] }),
        });
        vi.stubGlobal('fetch', fetchMock);

        // The key comes ONLY from the bag — never process.env. Arm a decoy env var
        // so a process.env fallback would be caught rather than silently pass.
        process.env.FAL_KEY = 'LEAKED_FROM_PROCESS_ENV';
        const keyBag = { FAL_KEY: 'fal-bag-key' };

        const result = await executeManifest(
            falNanoBananaManifest,
            {
                type: 'image',
                capability: 'instruct-edit',
                prompt: 'repaint the diner wall a warm cream so it matches the room',
                image: 'data:image/png;base64,AAAA',
                aspectRatio: '16:9',
            } as never,
            keyBag,
        );

        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
        expect(url).toBe('https://fal.run/fal-ai/nano-banana-pro/edit');
        // Auth injected from the key bag, NOT from process.env.
        expect((init.headers as Record<string, string>).Authorization).toBe('Key fal-bag-key');
        expect((init.headers as Record<string, string>).Authorization).not.toContain('LEAKED_FROM_PROCESS_ENV');

        const body = JSON.parse(init.body as string) as {
            prompt: string; image_urls: string[]; aspect_ratio: string;
        };
        expect(body.prompt).toContain('repaint the diner wall a warm cream');
        expect(body.image_urls).toContain('data:image/png;base64,AAAA');
        expect(body.aspect_ratio).toBe('16:9');

        // The maker's official name for the edit model, on the manifest's model list.
        expect(falNanoBananaManifest.models.map(m => m.name)).toContain('Nano Banana Pro Edit');
        expect(result.outputUrl).toBe('https://v3b.fal.media/files/nbp-edit.png');

        delete process.env.FAL_KEY;
    });
});

describe('clean display names — no "fal.ai ·" / "Google AI ·" prefix baked into manifest.name', () => {
    const imageManifests = [
        falIclightManifest, falFluxKontextManifest, falSeedreamEditManifest,
        falFaceEnhanceManifest, nanoBananaManifest,
    ];
    it.each(imageManifests.map(m => [m.id, m] as const))('%s: name carries no org prefix; organization is set', (_id, m) => {
        expect(m.name).toBeTruthy();
        expect(m.name).not.toMatch(/^fal\.ai\s*·/);
        expect(m.name).not.toMatch(/^Google AI\s*·/);
        expect(m.organization).toBeTruthy();
    });
});

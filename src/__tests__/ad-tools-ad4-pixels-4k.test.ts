/* ═══════════════════════════════════════════════════════════════
   TOOLS-AD4 · The AD says REAL pixel sizes; "Make it 4K" on every finished shot.

   Owner law (handoffs/muybridge-tools-proof-plan-2026-11-08.md): a clip's size is the measured /
   maker-published pixels (1920×1080), never a "480p" / "720p" / "2K" / "4K" label; unknown =
   "exact size shown after the first take". The size SETTING ('720p', '4k') is only the engine's input word — it may
   ride in `data` for the model to pass back, never in the words the director reads.

   M-4K (2026-11-08, supersedes the original AD4 LTX-only rule): "Make it 4K is basically upscale
   and we have upscale tools" — the AD's makeIt4k now works on EVERY finished shot, through the
   SAME getUpscaleMaker() door the Properties button and right-click row call. An LTX (your GPU)
   shot re-renders a new take in place (unchanged). Any other shot instead gets the door's
   `cardAdded` result — an Upscale card wired to the clip, never a refusal.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const H = vi.hoisted(() => ({
    segments: [] as Array<Record<string, unknown>>,
}));
vi.mock('@/stores/segment-store', () => ({
    useSegments: {
        getState: () => ({
            segments: H.segments,
            update: (id: string, patch: Record<string, unknown>) => {
                const s = H.segments.find((x) => x.id === id);
                if (s) Object.assign(s, patch);
            },
        }),
    },
    // LENGTH LOCK (2026-11-13): the store's rule hook + its notice (no engine change in these tests).
    setShotLengthRule: () => {}, takeLengthNotice: () => '',
}));

import { setShotFormat, setShotSettings, makeIt4k } from '@/lib/assistant-director/ad-muybridge-tools';
import { shotSizeWords } from '@/lib/assistant-director/ad-tool-engines';
import { cantClaimOf } from '@/lib/assistant-director/ad-honesty';
import { registerUpscaleMaker } from '@/components/vpb/ltx/muybridge-handle';

/** A bare size LABEL for a clip — what the director must never read. */
const LABEL = /\b(?:360|480|720|768|1080|1440|2160)p\b|\b[124](?:\.5)?k\b|\b2k\+/i;
const expectNoLabel = (text: string | undefined) => { if (text) expect(text, text).not.toMatch(LABEL); };

const shot = (id: string, start: number, over: Record<string, unknown>) => ({
    id, timelineId: 'tl1', trackId: 'V1', start, duration: 5, job: 'text-to-video',
    source: { kind: 'words' }, prompt: '', status: 'done', createdAt: 1, updatedAt: 1, aspect: '16:9', ...over,
});

beforeEach(() => {
    H.segments = [
        shot('seg-ltx', 0, { modelPick: 'ltx-direct|ltx-2-5-pro' }),
        shot('seg-mm', 5, { modelPick: 'fal-minimax-h3-max|minimax-h3-max', clipId: 'clip-mm' }),
        shot('seg-gpu', 10, { modelPick: 'comfyui|ltx-2.5-text-image-to-video-v2', clipId: 'clip-gpu' }),
        shot('seg-gpu-machine', 15, { modelPick: 'gpu:local|comfyui|ltx-2.5-text-image-to-video-v2', clipId: 'clip-gpu2' }),
    ];
});
afterEach(() => registerUpscaleMaker(null));

describe('1 · the AD says real pixels, never a size label', () => {
    it('setShotFormat: the reply names the pixels this engine makes (LTX 1080p setting → 1920×1080)', async () => {
        const r = await setShotFormat.run({ segmentId: 'seg-ltx', resolution: '1080p' });
        expect(r.ok).toBe(true);
        expect(r.message).toContain('1920×1080');
        expect(r.say).toContain('1920×1080');
        expectNoLabel(r.message);
        expectNoLabel(r.say);
        // The stored setting is still the engine's input word (the shot store is unchanged in kind).
        expect(H.segments[0].resolution).toBe('1080p');
    });

    it('setShotFormat: the director may ASK in labels ("4K") — the reply still says the pixels (3840×2160)', async () => {
        const r = await setShotFormat.run({ segmentId: 'seg-ltx', resolution: '4K' });
        expect(r.ok).toBe(true);
        expect(r.say).toContain('3840×2160');
        expectNoLabel(r.say);
        expectNoLabel(r.message);
    });

    it('setShotFormat refusal lists the sizes as pixels; the settings ride in data for the model', async () => {
        const r = await setShotFormat.run({ segmentId: 'seg-ltx', resolution: '480p' });
        expect(r.ok).toBe(false);
        expect(r.message).toContain('LTX 2.5 Pro');
        expect(r.message).toContain('1280×720');
        expect(r.message).toContain('3840×2160');
        expectNoLabel(r.message);
        const sizes = (r.data as { sizes: Array<{ setting: string; size: string }> }).sizes;
        expect(sizes).toContainEqual({ setting: '720p', size: '1280×720' });
        expect(sizes).toContainEqual({ setting: '4K', size: '3840×2160' });
    });

    it('an engine whose sizes are not measured says "exact size shown after the first take", never the label', async () => {
        const r = await setShotFormat.run({ segmentId: 'seg-mm', resolution: '720p' });
        expect(r.ok).toBe(true);
        expect(r.say).toContain('exact size shown after the first take');
        expectNoLabel(r.say);
        expectNoLabel(r.message);
    });

    it('setShotSettings: the shot\'s size and its allowed sizes are pixels (no label anywhere in its answer)', async () => {
        H.segments[0].resolution = '720p';
        const r = await setShotSettings.run({ segmentId: 'seg-ltx' });
        expect(r.ok).toBe(true);
        const d = r.data as { size: string; sizesAllowed: Array<{ setting: string; size: string }> };
        expect(d.size).toBe('1280×720');
        expect(d.sizesAllowed.map((s) => s.size)).toEqual(['1280×720', '1920×1080', '2560×1440', '3840×2160']);
        expectNoLabel(r.message);
        expectNoLabel(JSON.stringify({ ...d, sizesAllowed: d.sizesAllowed.map((s) => s.size) }));
    });

    it('readToolEngines\' shot header: unknown pixels = "exact size shown after the first take", never "480p, …"', () => {
        expect(shotSizeWords({ name: 'Shot 1', resolution: '480p' })).toBe('exact size shown after the first take');
        expect(shotSizeWords({ name: 'Shot 1', resolution: '720p', width: 1280, height: 704 })).toBe('1280×704');
        expect(shotSizeWords({ name: 'Shot 1' })).toBeUndefined();
    });
});

describe('2 · "Make it 4K" on every finished shot — LTX re-renders, anything else adds a card', () => {
    it('a MiniMax shot passes the precheck — only an unfinished/unknown shot is refused', async () => {
        expect(await makeIt4k.precheck!({ segmentId: 'seg-mm' })).toBeNull();
    });

    it('run on a MiniMax shot calls the SAME door and passes through its cardAdded result, never a run', async () => {
        const upscaler = vi.fn(async (id: string) => ({
            ok: true as const, segmentId: id, cardAdded: true as const, cardId: 'card-mm', engine: 'fal (best proven)',
            message: 'Added an Upscale card wired to this shot — fal (best proven), 3840 × 2160. Nothing runs until Make it is pressed on the card.',
        }));
        registerUpscaleMaker(upscaler as never);
        const r = await makeIt4k.run({ segmentId: 'seg-mm' });
        expect(upscaler).toHaveBeenCalledWith('seg-mm');
        expect(r.ok).toBe(true);
        expect(r.data).toMatchObject({ segmentId: 'seg-mm', cardId: 'card-mm', engine: 'fal (best proven)' });
        expect(r.message).toMatch(/3840 × 2160/);
        expect(r.message).toMatch(/makeToolCard \(kind 'upscale', cardId card-mm\)/);
    });

    it('an LTX (your GPU) shot passes the check and runs the SAME function the button calls', async () => {
        expect(await makeIt4k.precheck!({ segmentId: 'seg-gpu' })).toBeNull();
        expect(await makeIt4k.precheck!({ segmentId: 'seg-gpu-machine' })).toBeNull();
        const upscaler = vi.fn(async (id: string) => ({ ok: true as const, segmentId: id, clipId: 'clip-new', take: 2, engine: 'LTX', seconds: 5, newTake: true }));
        registerUpscaleMaker(upscaler as never);
        const r = await makeIt4k.run({ segmentId: 'seg-gpu' });
        expect(r.ok).toBe(true);
        expect(upscaler).toHaveBeenCalledWith('seg-gpu');
    });

    it('an unknown shot id is refused plainly, before any door runs', async () => {
        const why = await makeIt4k.precheck!({ segmentId: 'seg-nope' });
        expect(why).toMatch(/no shot "seg-nope"/);
    });

    it('honesty: "can\'t upscale this clip" names the Upscale card', () => {
        expect(cantClaimOf("I can't make this clip 4K from here.")?.key).toBe('makeToolCard');
        expect(cantClaimOf("I can't upscale this clip.")?.key).toBe('makeToolCard');
    });
});

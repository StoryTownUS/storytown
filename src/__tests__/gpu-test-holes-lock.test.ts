/* GPU TEST HOLES (owner GPU test 2026-11-14, job gpu-test-holes 2026-11-15). Each block copies the real path.
   H2 — a GPU engine's own entry (listVideoEngines) gave no shortest / longest length and no sizes (the AD read a price
        card to find 1 s, results row 5): each line says its lengths from the LENGTH chip's own list (shotLengths) and its
        real W×H from gpuVideoPixels (the card's size rows + the run).
   H1 — "lowest size, shortest length" on a GPU shot came out 2592×1088, 6 s (results row 0): a NEW shot was placed on
        the engine copied from the last shot (fal LTX 2.5 Fast, 6 s minimum), the length lock snapped 1 → 6 s, THEN the
        GPU engine was picked (1–10 s, so 6 s stayed) and 6 s ran. The asked length must be re-applied on the engine that
        runs, and the landing read-back must say when the file is not the length / size asked. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Segment } from '@/lib/segments';

vi.mock('@/lib/studio-bridge/browser-truth', () => {
    const ctx = () => ({ keyBag: new Set(['falKey', 'comfyui']), gpuReachable: true, today: '2026-11-15' });
    return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});

vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ falKey: 'f-key', comfyUrl: 'https://pod.example', comfyActive: 'cloud' }) }));

import { registerMuybridgeReader, registerSegmentAdder, registerSegmentMaker, registerTrackAdder, type TimelineSnapshot } from '@/components/vpb/ltx/muybridge-handle';
import { videoCell, type VideoCell } from '@/components/vpb/ltx/video-cell';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { checkLanding, claimsIn } from '@/lib/assistant-director/ad-landing-check';
import { useSegments } from '@/stores/segment-store';
import { useOutputTarget } from '@/stores/output-target-store';

const LTX_FAST = 'fal-ltx|ltx-2-5-fast';
const GPU_T2V = 'comfyui|ltx-2.5-two-stage-hires-v1';

let SENT: VideoCell | null = null;
function wireDoors() {
    const snap: TimelineSnapshot = {
        shots: [], timeline: { id: 'tl1', name: 'Film' }, otherTimelines: [], tracks: [], clips: [], segments: [], pictures: [],
        drafts: 0, playhead: 0, inPoint: null, outPoint: null, selectedClipIds: [], length: 0,
    };
    registerMuybridgeReader(() => snap);
    registerTrackAdder((kind) => ({ ok: true, trackId: 'track-v-1', trackName: 'V1', kind }));
    // addSegmentAt's own rule: no pick asked → the last same-job shot's pick (here fal LTX Fast, 6 s minimum).
    registerSegmentAdder((a) => {
        const prev = useSegments.getState().segments.find((s) => s.job === (a.job ?? 'text-to-video'));
        const seg = { id: 'seg-new', trackId: a.trackId ?? '', start: a.start, duration: a.duration ?? 5, job: a.job ?? 'text-to-video',
            prompt: a.prompt ?? '', modelPick: a.modelPick || prev?.modelPick, source: {}, status: 'idle' } as unknown as Segment;
        useSegments.getState().add(seg);
        return { ok: true, segment: seg };
    });
    // use-segment-runner: videoCell with the SHOT's own fields.
    registerSegmentMaker(async (id: string) => {
        const seg = useSegments.getState().segments.find((s) => s.id === id)!;
        const c = await videoCell({ job: seg.job, want: seg.modelPick, seconds: seg.duration, resolution: seg.size ?? seg.resolution, aspect: seg.aspect || '16:9' });
        if ('error' in c) throw new Error(c.error);
        SENT = c;
        return { ok: false, error: 'stopped by the test after the send was decided' };
    });
}

beforeEach(() => {
    SENT = null;
    useSegments.setState({ segments: [] });
    useOutputTarget.setState({ target: '1080p' });
    wireDoors();
    useSegments.getState().add({ id: 'seg-old', trackId: 'V1', start: 20, duration: 6, job: 'text-to-video', prompt: 'old',
        modelPick: LTX_FAST, source: {}, status: 'idle' } as unknown as Segment);
});

describe('H1 — the asked length + size reach the GPU run', () => {
    it('makeSegment on the GPU cell, 1 s at 480p: the shot is 1 s and the send is 1 s at 480 tall', async () => {
        await getADTool('makeSegment')!.run({ job: 'text-to-video', prompt: 'a dog flying over the sea at sunset', start: 0, duration: 1,
            resolution: '480p', aspect: '16:9', cell: GPU_T2V });
        const seg = useSegments.getState().segments.find((s) => s.id === 'seg-new')!;
        expect(seg.modelPick).toBe(GPU_T2V);
        expect(seg.duration).toBe(1);
        expect(SENT!.pick).toBe(GPU_T2V);
        expect(SENT!.send.seconds).toBe(1);
        expect(SENT!.send.height).toBeLessThanOrEqual(512);
    });

    it('generateVideo on the GPU engine, 1 s: same', async () => {
        await getADTool('generateVideo')!.run({ prompt: 'a dog flying over the sea at sunset', engine: GPU_T2V, durationSeconds: 1,
            resolution: '480p', aspectRatio: '16:9', cell: GPU_T2V });
        expect(SENT!.send.seconds).toBe(1);
    });

    it('the landed read-back says when the file is not the length / size asked', async () => {
        const claims = claimsIn('makeSegment', { clipId: 'c1', segmentId: 'seg-new', take: 1 }, { seconds: 1, size: '480p' });
        const v = await checkLanding(claims, {
            readFile: async () => ({ size: 5000, type: 'video/mp4' }), binItem: () => null, shotPicture: () => null,
            timelineClip: () => ({ kind: 'video', mediaKey: 'k1' }),
            probe: async () => ({ opens: true, width: 2592, height: 1088, durationS: 6.04 }),
        });
        expect(v.warnings.join(' ')).toMatch(/6\.0 s long — 1 s was asked/);
        expect(v.warnings.join(' ')).toMatch(/2592×1088 — 480p was asked/);
    });
});

describe('H2 — a GPU engine line says its real lengths and sizes', () => {
    it('listVideoEngines text-to-video: Two-Stage says "lengths 1 to 10 s" and real pixels from 480p up', async () => {
        const r = await getADTool('listVideoEngines')!.run({ job: 'text-to-video', seconds: 1 });
        const line = r.message.split('\n').find((l) => l.includes(GPU_T2V))!;
        expect(line).toMatch(/lengths 1 to 10 s/);
        expect(line).toMatch(/sizes [^;)]*832×448/);           // 480p at 16:9 on the two-stage /64 grid (smallest named)
        expect(line).toMatch(/or any W×H between/);
        expect(line).not.toMatch(/exact size shown after the first take/);
        const { shotLengths } = await import('@/components/vpb/ltx/video-cell');
        const { rankModels } = await import('@/lib/capability-map');
        const { CAPABILITY_MAP } = await import('@/lib/menu-models');
        const row = rankModels(CAPABILITY_MAP, 'text-to-video', { keyBag: new Set(['comfyui']), gpuReachable: true, today: '2026-11-15' } as never, 1)
            .find((x) => `${x.model.manifestId}|${x.model.modelId}` === GPU_T2V)!;
        expect(shotLengths(row, 'text-to-video')).toEqual(Array.from({ length: 10 }, (_, i) => i + 1)); // the chip's own list
    });
});

/* H5 — the app's list said Two-Stage Hi-Res is text-only (results row 4) but its recipe takes an optional first frame
   (workflows/video-two-stage-hires: source_image + use_image; comfyui.ts sets use_image when a first frame is sent).
   Every GPU text-to-video recipe with a source_image input must be listed for image-to-video too — the engine list
   (listVideoEngines) reads the same CAPABILITY_MAP live, so a saved note can't stand in for it. */
describe('H5 — a GPU engine\'s capability line matches its recipe', () => {
    it('every t2v recipe with a source_image input is an image-to-video engine in the app\'s list', async () => {
        const { readdirSync, readFileSync, existsSync } = await import('node:fs');
        const { CAPABILITY_MAP } = await import('@/lib/menu-models');
        const takesPicture = readdirSync('workflows').filter((d) => existsSync(`workflows/${d}/manifest.json`))
            .map((d) => JSON.parse(readFileSync(`workflows/${d}/manifest.json`, 'utf8')) as { id: string; capability: string; inputs?: { role?: string }[] })
            .filter((m) => m.capability === 'text-to-video' && m.inputs?.some((i) => i.role === 'source_image'));
        expect(takesPicture.map((m) => m.id)).toContain('ltx-2.5-two-stage-hires-v1');
        for (const m of takesPicture) {
            const row = CAPABILITY_MAP.find((x) => x.manifestId === 'comfyui' && x.modelId === m.id);
            if (!row) continue; // a draft recipe with no engine row of its own
            expect(row.jobs.map((j) => j.job), m.id).toContain('image-to-video');
        }
    });

    it('listVideoEngines for image-to-video lists Two-Stage with i2v', async () => {
        const r = await getADTool('listVideoEngines')!.run({ job: 'image-to-video', seconds: 1 });
        const line = r.message.split('\n').find((l) => l.includes(GPU_T2V));
        expect(line).toMatch(/t2v, i2v|i2v, t2v/);
    });
});

describe('H5 — a saved production-book note never outranks a live read', () => {
    it('the notebook block tells the AD a live tool read wins over a saved note about the app', async () => {
        const { notebookBlock } = await import('@/lib/assistant-director/ad-notebooks');
        const block = notebookBlock([{ id: 'n1', notebook: 'production', text: 'Two-Stage Hi-Res is text-to-video only' } as never], 'AD');
        expect(block).toMatch(/what a tool reads NOW wins/);
        expect(block).toMatch(/trust the tool, say so, and fix the note/);
    });
});

/* H6 — owner report #7: after a local take Shot B's engine line read MiniMax H3 Max (paid) — the next retake would
   have been charged. Two real paths: (a) a PINNED GPU pick that has no mode for the shot's job was silently swapped
   for the best available by chosenModel (card, AD, length lock); (b) a shot on Best available made on the GPU fell
   back to a paid engine the moment the busy GPU didn't answer. #5: asked a size, the AD talked money → a house rule. */
describe('H6 — a local take never flips a shot to a paid cloud engine', () => {
    const ctx = (gpu: boolean) => ({ keyBag: new Set(['falKey', 'comfyui']), gpuReachable: gpu, today: '2026-11-15' }) as never;
    it('a pinned GPU pick is never swapped for another engine (GPU answering or not)', async () => {
        const { rankModels, chosenModel } = await import('@/lib/capability-map');
        const { CAPABILITY_MAP } = await import('@/lib/menu-models');
        const pick = 'comfyui|ltx-2.5-i2v-single-stage-distilled';
        for (const gpu of [true, false]) {
            expect(chosenModel(rankModels(CAPABILITY_MAP, 'image-to-video', ctx(gpu), 1), pick)?.model.modelId).toBe('ltx-2.5-i2v-single-stage-distilled');
            const t2v = chosenModel(rankModels(CAPABILITY_MAP, 'text-to-video', ctx(gpu), 1), pick);
            expect(t2v, 'an i2v-only pick on a text-to-video shot: no row, never MiniMax').toBeUndefined();
        }
        const { shotModelName } = await import('@/components/vpb/ltx/muybridge-handle');
        expect(shotModelName({ job: 'text-to-video', duration: 1, modelPick: pick })).toMatch(/picked — it has no Text to Video mode/);
    });

    it('a GPU take on a Best-available shot pins that GPU engine at landing (both landing writes)', async () => {
        const { gpuPickAfterTake } = await import('@/components/vpb/ltx/video-cell');
        expect(gpuPickAfterTake({}, GPU_T2V)).toEqual({ modelPick: GPU_T2V });
        expect(gpuPickAfterTake({ modelPick: LTX_FAST }, GPU_T2V)).toEqual({}); // a pick the director made stays
        expect(gpuPickAfterTake({}, LTX_FAST)).toEqual({});                    // a cloud take: Best available stays
        const { readFileSync } = await import('node:fs');
        const runner = readFileSync('src/components/vpb/ltx/use-segment-runner.ts', 'utf8');
        expect(runner.match(/status: 'done', pendingJob: undefined, running: undefined, \.\.\.gpuPickAfterTake\(seg, cell\.pick\) \}/g)).toHaveLength(2);
    });

    it('#5: the house rules say answer the question asked (a size → W×H), money only when asked', async () => {
        const { AD_OPERATIONS } = await import('@/lib/assistant-director/ad-persona-operations');
        const line = AD_OPERATIONS.split('\n').find((l) => l.includes('Answer the question asked'))!;
        expect(line).toMatch(/asked a size → the W×H/);
        expect(line).toMatch(/Money only when they ask about money/);
    });
});

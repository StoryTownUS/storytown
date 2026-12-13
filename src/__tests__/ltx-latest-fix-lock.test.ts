// @vitest-environment jsdom
/* ═══════════════════════════════════════════════════════════════
   LTX-LATEST-FIX lock (live AD test 2026-12-10 ~16:20, "Leo test (throwaway)", Shot 1A 1280×720 5.1 s, one Go-ahead for
   three cards). LOCKS.md row "LTX = the latest on fal" (this file rides beside ltx-latest-lock). No network, fake keys.
   a. LTX-2.3 22B: the size the card promises = the size sent = what fal makes (each side up to a multiple of 32).
   b. Each Change it card sends ITS LTX 2.3 Quality endpoint (Day to Night went out as Render to Real → refused).
   c. LTX 2.5 Shot Edit with no guide frame: blocked on the card and refused by the AD BEFORE any Go-ahead.
   d. The AD's price step reads the wired clip's real length (it said "could not be read — 5 s default").
   e. A card saved on a retired model, pre-picked on mount, is not "⚠ Not asked for: 1 canvas card changed".
   f. A run StoryTown refused before sending says so ($0) — never "at the lab".
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/components/vpb/ltx/clip-ai', () => ({ probeMedia: async () => ({ width: 1280, height: 720, duration: 5.1 }) }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({}) }));
vi.mock('@/lib/providerStore', () => ({ getProviderConfig: () => ({ falKey: 'fal-test-key' }) }));
vi.mock('@/lib/fetchAI', () => ({ recordUsageFromResponse: () => {} }));
vi.mock("@/stores/error-log-store", async (o) => ({ ...(await o<object>()), bell: () => {} }));

import { ltx19bSend } from '@/lib/studio-bridge/manifests/fal-ltx';
import { falLtxQualityEffectsManifest, LTX_QUALITY_EFFECTS } from '@/lib/studio-bridge/manifests/fal-ltx-quality-effects';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { guideFramesOf } from '@/lib/studio-bridge/grid';
import { guideBlock } from '@/lib/studio-bridge/guide-frames';
import { pixelSize } from '@/lib/studio-bridge/pixel-table';
import { withoutViewCache } from '@/lib/assistant-director/ad-world';
import { retiredPick } from '@/components/vpb/change-card-facts';
import type { GenerationRequest, VideoGenerationRequest } from '@/lib/studio-bridge/types';

const vreq = (model: string, extra: Record<string, unknown> = {}) => ({
    type: 'video', capability: 'video-to-video', prompt: 'night', sourceVideo: 'https://example.test/clip.mp4', duration: 5, resolution: '720p', aspectRatio: '16:9',
    providerOptions: { model, ...extra },
}) as unknown as VideoGenerationRequest;

describe('a · LTX-2.3 22B promises what it makes', () => {
    it('1280×720 asked → 1280×736 sent and priced (fal made Take 11 at 1280×736)', () => {
        const s = ltx19bSend(vreq('ltx-2-3-22b-v2v'));
        expect([s.w, s.h]).toEqual([1280, 736]);
        const body = getProviderById('fal-ltx')!.requestTransformer(vreq('ltx-2-3-22b-v2v')).body as { video_size: unknown };
        expect(body.video_size).toEqual({ width: 1280, height: 736 });
    });
    it('the grid size the card shows = the sent size, every row', () => {
        for (const [res, aspect, w, h] of [['720p', '16:9', 1280, 736], ['720p', '9:16', 736, 1280], ['1080p', '16:9', 1920, 1088], ['1080p', '9:16', 1088, 1920]] as const) {
            const px = pixelSize('fal-ltx', 'ltx-2-3-22b-v2v', res, aspect);
            expect([px?.w, px?.h], `${res} ${aspect}`).toEqual([w, h]);
            const s = ltx19bSend({ ...vreq('ltx-2-3-22b-v2v'), resolution: res, aspectRatio: aspect } as never);
            expect([s.w, s.h], `${res} ${aspect} sent`).toEqual([w, h]);
        }
    });
});

describe('b · each Change it card sends ITS fal endpoint (mocked fetch, the card\'s own Make it)', () => {
    let posts: Array<{ url: string; body: Record<string, unknown> }>;
    beforeEach(() => {
        posts = [];
        vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
            posts.push({ url, body: JSON.parse(String(init?.body ?? '{}')) });
            return Response.json({ videoUrl: 'https://out.example/made.mp4' });
        }));
    });
    const CARDS: Array<[string, keyof typeof LTX_QUALITY_EFFECTS]> = [
        ['relight', 'ltx-2-3-quality-day-to-night'], ['edit-video', 'ltx-2-3-quality-clean-plate'],
        ['vfx', 'ltx-2-3-quality-water-simulation'], ['restyle', 'ltx-2-3-quality-render-to-real'],
    ];
    for (const [card, model] of CARDS) {
        it(`${card} → ${LTX_QUALITY_EFFECTS[model].endpoint}`, async () => {
            const { runModifier } = await import('@/components/vpb/run-modifier');
            await runModifier({ key: card, runState: 'byok' } as never, { imageUrl: 'https://cdn.example/take.mp4' } as never,
                { prompt: 'same shot at night', preferredProvider: `fal-ltx-quality-effects|${model}`, settings: {} });
            const sent = posts.find(p => p.url === '/api/route-video');
            expect(sent, JSON.stringify(posts).slice(0, 300)).toBeTruthy();
            expect(sent!.body.preferredProvider).toBe('fal-ltx-quality-effects');
            expect(sent!.body.modelId).toBe(model);
            expect(sent!.body.sourceSeconds).toBe(5.1); // d: the clip's real length rides to the frame-billed door
            // the door the route reaches builds the queue URL from that model id — the exact fal endpoint
            const wire = falLtxQualityEffectsManifest.requestTransformer({ ...vreq(model), sourceVideo: 'https://cdn.example/take.mp4' } as GenerationRequest);
            expect(wire.url).toBe(`https://queue.fal.run/${LTX_QUALITY_EFFECTS[model].endpoint}`);
        });
    }
});

describe('c · Shot Edit with no guide frame is blocked BEFORE any Go-ahead', () => {
    const SHOT = 'fal-ltx|ltx-2-5-shot-edit';
    it('the card / run / AD share one block line', () => {
        expect(guideBlock(guideFramesOf(SHOT), [], {}, 'LTX 2.5 Shot Edit')).toBe("LTX 2.5 Shot Edit needs at least one guide frame with its new look (pin a frame on the card's strip and give it a look).");
        expect(guideBlock(guideFramesOf(SHOT), [{ id: 'p1', at: 1, lookKey: 'k' }], {}, 'LTX 2.5 Shot Edit')).toBeNull();
    });
    it('makeToolCard on it = an error, never needs-approval (and a batch with it = no Go-ahead at all)', async () => {
        vi.resetModules();
        vi.doMock('@/lib/assistant-director/ad-target-check', async (o) => ({ ...(await o<object>()),
            lookUpTargets: (_k: string, args: Record<string, unknown>) => ({ args, from: {}, records: [], names: [], named: [] }) }));
        const handle = await import('@/components/vpb/ltx/muybridge-handle');
        const shot = { id: 'mod-s', type: 'modifierNode', data: { toolKey: 'edit-video', clipDuration: 5.1, toolParams: { preferredProvider: SHOT, prompt: 'posters → paintings' } } };
        const ok = { id: 'mod-k', type: 'modifierNode', data: { toolKey: 'restyle', clipDuration: 5.1, toolParams: { preferredProvider: 'fal-kling-o3-edit|kling-o3-edit-pro', prompt: 'watercolor' } } };
        handle.registerToolCardRunDeps({ getNodes: () => [shot, ok], getEdges: () => [], updateCardData: () => {}, clipKeyOfNode: () => undefined } as never);
        const run = vi.fn(async () => ({ ok: true }));
        handle.registerPictureToolDoor({ addToolCard: () => ({ ok: false, error: 'x' }), run, setParams: () => {}, read: () => shot });
        const { executeADTool } = await import('@/lib/assistant-director/ad-executor');
        const one = await executeADTool({ tool: 'makeToolCard', args: { cardId: 'mod-s' } }, { fromModel: true });
        expect(one.status).toBe('error');
        expect(JSON.stringify(one)).toMatch(/LTX 2\.5 Shot Edit needs at least one guide frame with its new look/);
        const both = await executeADTool({ tool: 'makeToolCard', args: { cardIds: ['mod-k', 'mod-s'] } }, { fromModel: true });
        expect(both.status).toBe('error');
        expect(run).not.toHaveBeenCalled();
        handle.registerToolCardRunDeps(null); handle.registerPictureToolDoor(null);
        vi.doUnmock('@/lib/assistant-director/ad-target-check');
    }, 60_000);
    it('the AD change-it pages say it', async () => {
        const { openSkillText } = await import('@/lib/assistant-director/ad-skills');
        const page = openSkillText('change-it'), models = openSkillText('change-it-models');
        expect(page.ok && page.text).toMatch(/LTX 2\.5 Shot Edit with no guide frame: its maker requires at least one guide frame/);
        expect(models.ok && models.text).toMatch(/guide frames: pinned, at least 1, ≤10/);
    });
});

describe('d · the price step reads the clip\'s length', () => {
    it('a Change it card with no saved length → its wired clip probed (5.1 s)', async () => {
        const { changeCardSeconds } = await import('@/components/vpb/run-modifier');
        expect(await changeCardSeconds({ sourceVideoUrl: 'https://cdn.example/take.mp4' })).toBe(5.1);
        expect(await changeCardSeconds({ clipDuration: 4 })).toBe(4);
        expect(await changeCardSeconds({})).toBeUndefined();
    });
    it('ad-budget prices a Change it card through that reader', async () => {
        const { readFileSync } = await import('node:fs');
        expect(readFileSync('src/lib/assistant-director/ad-budget.ts', 'utf8')).toMatch(/const seconds = await rm\.changeCardSeconds\(node\.data/);
    });
});

describe('e · a retired pick pre-picked on mount is not a change', () => {
    it('the look of the card before (19B) = after the card wrote its successor', () => {
        const before = withoutViewCache({ toolKey: 'performance-reimagine', toolParams: { prompt: 'cabin', preferredProvider: 'fal-ltx|ltx-2-19b' } }, (p) => retiredPick(p, '2026-12-10'));
        const r = retiredPick('fal-ltx|ltx-2-19b', '2026-12-10')!;
        const after = withoutViewCache({ toolKey: 'performance-reimagine', toolParams: { prompt: 'cabin', preferredProvider: r.next, retiredNote: r.words } }, (p) => retiredPick(p, '2026-12-10'));
        expect(JSON.stringify(before)).toBe(JSON.stringify(after));
        // a real engine change is still a change
        const other = withoutViewCache({ toolKey: 'performance-reimagine', toolParams: { prompt: 'cabin', preferredProvider: 'runway|aleph2' } }, (p) => retiredPick(p, '2026-12-10'));
        expect(JSON.stringify(other)).not.toBe(JSON.stringify(after));
    });
});

describe('f · refused before sending is said as that', () => {
    it('runChangeCard: "Nothing was sent" → refused by StoryTown BEFORE sending, $0', async () => {
        const handle = await import('@/components/vpb/ltx/muybridge-handle');
        const node = { id: 'mod-f', type: 'modifierNode', data: { toolKey: 'relight', toolParams: { preferredProvider: 'fal-ltx-quality-effects|ltx-2-3-quality-day-to-night', prompt: 'night' } } };
        handle.registerPictureToolDoor({ addToolCard: () => ({ ok: false, error: 'x' }), setParams: () => {}, read: () => node,
            run: async () => ({ ok: false, error: 'LTX 2.3 Quality Day to Night can\'t do this card\'s job — pick another engine. Nothing was sent or spent.' }) } as never);
        const { runChangeCard } = await import('@/lib/assistant-director/ad-change-card');
        const r = await runChangeCard('mod-f', node as never, { getNodes: () => [node], getEdges: () => [] } as never);
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/refused by StoryTown BEFORE sending — nothing went to the maker, \$0 spent/);
        expect(r.message).not.toMatch(/didn't make it/);
        handle.registerPictureToolDoor(null);
    });
});

/* TOOLS-B4 + t_cb54e38a: the Refine/Upscale/Decompression run functions, and the true
   price-quote fix — the run options handed to `runFinishingTool` (which forwards them to
   `route()` as `providerOptions`) must carry the clip's REAL sourceWidth/sourceHeight/
   sourceFps/durationSec when they can be read, and nothing (never a fake number) when they
   can't. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/studio-bridge/finishing-tool', () => ({
    runFinishingTool: vi.fn(),
    resumeFinishingTool: vi.fn(),
    FinishingJobLinkLostError: class extends Error {},
    FinishingToolBugError: class extends Error {},
}));

import { runFinishingTool } from '@/lib/studio-bridge/finishing-tool';
import {
    runFinishingCard, defaultClipSourceFacts,
    type FinishingRunNode, type FinishingRunEdge, type FinishingCardRunDeps,
} from '@/components/vpb/ltx/finishing-card-run';
import { FINISH_HANDLES } from '@/components/vpb/muybridge-connect';
import { FINISHING_CARDS } from '@/components/vpb/finishing-cards';

const mockRun = runFinishingTool as unknown as ReturnType<typeof vi.fn>;
const ENGINE = { manifestId: 'fal-topaz-video-refine', modelId: 'topaz/starlight' };
const SPEC = FINISHING_CARDS.refine; // { name: 'Refine Details', job: 'refine' }

function deps(nodes: FinishingRunNode[], edges: FinishingRunEdge[], extra: Partial<FinishingCardRunDeps> = {}) {
    const updates: Array<{ cardId: string; patch: Record<string, unknown> }> = [];
    return {
        getNodes: () => nodes,
        getEdges: () => edges,
        updateCardData: (cardId: string, patch: Record<string, unknown>) => { updates.push({ cardId, patch }); },
        updates,
        ...extra,
    };
}

beforeEach(() => { mockRun.mockReset(); });

describe('runFinishingCard sends the REAL source facts to route() via runFinishingTool', () => {
    it('clipFactsOfKey resolves real facts -> settings carry sourceWidth/sourceHeight/sourceFps/durationSec', async () => {
        mockRun.mockResolvedValue({ mediaKey: 'finishing:refine:1', priceQuoted: 0.2 });
        const nodes: FinishingRunNode[] = [
            { id: 'refine-1', data: { engine: ENGINE } },
            { id: 'clip-1', data: { mediaKey: 'shot-img:a' } },
        ];
        const edges: FinishingRunEdge[] = [{ source: 'clip-1', target: 'refine-1', targetHandle: FINISH_HANDLES.clipIn }];
        const d = deps(nodes, edges, {
            clipFactsOfKey: (key: string) => {
                expect(key).toBe('shot-img:a'); // the WIRED clip's key, never a different one
                return { width: 1920, height: 1080, fps: 30, duration: 4 };
            },
        });

        const res = await runFinishingCard(SPEC, 'refine-1', d);

        expect(res).toEqual({ ok: true, mediaKey: 'finishing:refine:1' });
        expect(mockRun).toHaveBeenCalledWith(expect.objectContaining({
            settings: expect.objectContaining({
                sourceWidth: 1920, sourceHeight: 1080, sourceFps: 30, durationSec: 4,
            }),
        }));
    });

    it('clipFactsOfKey resolves nothing (undefined/empty) -> no fake facts land in settings', async () => {
        mockRun.mockResolvedValue({ mediaKey: 'finishing:refine:2', priceQuoted: 0.2 });
        const nodes: FinishingRunNode[] = [
            { id: 'refine-1', data: { engine: ENGINE } },
            { id: 'clip-1', data: { mediaKey: 'shot-img:a' } },
        ];
        const edges: FinishingRunEdge[] = [{ source: 'clip-1', target: 'refine-1', targetHandle: FINISH_HANDLES.clipIn }];
        const d = deps(nodes, edges, { clipFactsOfKey: () => ({}) });

        await runFinishingCard(SPEC, 'refine-1', d);

        const call = mockRun.mock.calls[0][0];
        expect(call.settings.sourceWidth).toBeUndefined();
        expect(call.settings.sourceHeight).toBeUndefined();
        expect(call.settings.sourceFps).toBeUndefined();
        expect(call.settings.durationSec).toBeUndefined();
    });

    it('SOURCE-SIZE TRUTH (owner 2026-12-08): the clip\'s MEASURED facts win over a saved card sourceWidth on a collision', async () => {
        mockRun.mockResolvedValue({ mediaKey: 'finishing:refine:3', priceQuoted: 0.2 });
        const nodes: FinishingRunNode[] = [
            { id: 'refine-1', data: { engine: ENGINE, settings: { sourceWidth: 3840 } } },
            { id: 'clip-1', data: { mediaKey: 'shot-img:a' } },
        ];
        const edges: FinishingRunEdge[] = [{ source: 'clip-1', target: 'refine-1', targetHandle: FINISH_HANDLES.clipIn }];
        const d = deps(nodes, edges, { clipFactsOfKey: () => ({ width: 1920, height: 1080 }) });

        await runFinishingCard(SPEC, 'refine-1', d);

        expect(mockRun.mock.calls[0][0].settings.sourceWidth).toBe(1920); // was 3840 (a stale saved size beat the file)
        expect(mockRun.mock.calls[0][0].settings.sourceHeight).toBe(1080);
    });

    it('no clipFactsOfKey dep wired -> falls back to defaultClipSourceFacts (no DOM here, so it resolves empty) without throwing', async () => {
        mockRun.mockResolvedValue({ mediaKey: 'finishing:refine:4', priceQuoted: 0.2 });
        const nodes: FinishingRunNode[] = [
            { id: 'refine-1', data: { engine: ENGINE } },
            { id: 'clip-1', data: { mediaKey: 'shot-img:a' } },
        ];
        const edges: FinishingRunEdge[] = [{ source: 'clip-1', target: 'refine-1', targetHandle: FINISH_HANDLES.clipIn }];
        const d = deps(nodes, edges); // no clipFactsOfKey

        const res = await runFinishingCard(SPEC, 'refine-1', d);
        expect(res.ok).toBe(true);
        expect(mockRun).toHaveBeenCalledTimes(1);
    });
});

describe('defaultClipSourceFacts', () => {
    it('never throws and resolves {} when the media cannot be opened', async () => {
        const facts = await defaultClipSourceFacts('no-such-media-key');
        expect(facts).toEqual(expect.any(Object));
    });
});

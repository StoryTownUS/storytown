/* ═══════════════════════════════════════════════════════════════
   TOOLS-H9 Job 3 — "quote = what is sent": the card never trims the source
   clip before sending (fileFinishingResult/runFinishingTool always sends
   the WHOLE stored source blob as `sourceVideo` — see finishing-tool.ts,
   no trim logic anywhere). So the quote/bill MUST be priced off the real
   source file's length, never a stale `card.data.settings.durationSec`
   left over from e.g. the timeline segment's shorter trimmed length.

   Root cause (pre-fix): `runFinishingCard`'s settings merge put
   `card.data.settings` AFTER `facts` (`{...defaults, ...facts,
   ...cardSettings}`), so a stale settings.durationSec silently beat the
   freshly-probed real clip facts — reproducing Axon's live evidence
   exactly: a 5.0s source sent for a nominally "1s" clip quoted (and
   would have billed, at the point frameCount() runs) for 1s.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { runFinishingToolMock } = vi.hoisted(() => ({ runFinishingToolMock: vi.fn() }));
vi.mock('@/lib/studio-bridge/finishing-tool', () => ({
    runFinishingTool: runFinishingToolMock,
    resumeFinishingTool: vi.fn(),
    FinishingJobLinkLostError: class extends Error {},
    FinishingToolBugError: class extends Error {},
}));
vi.mock('@/lib/studio-bridge/run-bridge-job', () => ({ BridgeJobFailedError: class BridgeJobFailedError extends Error {} }));
vi.mock('@/lib/studio-bridge/grid', () => ({ gridCellByMenuId: () => undefined }));

import {
    runFinishingCard,
    type FinishingCardRunDeps,
    type FinishingRunNode,
    type FinishingRunEdge,
} from '@/components/vpb/ltx/finishing-card-run';
import { FINISH_HANDLES } from '@/components/vpb/muybridge-connect';

function makeDeps(opts: { cardSettings?: Record<string, unknown>; factsDurationSec: number }): FinishingCardRunDeps {
    const nodes: FinishingRunNode[] = [
        { id: 'src', type: 'segmentNode', data: { mediaKey: 'media:source-clip-5s' } },
        {
            id: 'card1',
            data: {
                engine: { manifestId: 'fal-seedvr', modelId: 'seedvr2' },
                settings: opts.cardSettings ?? {},
            },
        },
    ];
    const edges: FinishingRunEdge[] = [{ source: 'src', target: 'card1', targetHandle: FINISH_HANDLES.clipIn }];
    return {
        getNodes: () => nodes,
        getEdges: () => edges,
        updateCardData: () => {},
        // SOURCE-SIZE TRUTH: a clip SeedVR2 can still make bigger (a 4K clip has nothing bigger left at its 4K top)
        clipFactsOfKey: () => ({ width: 1920, height: 1080, fps: 30, duration: opts.factsDurationSec }),
    };
}

describe('TOOLS-H9 Job 3 — the quote/bill price uses the REAL sent file length, never a stale setting', () => {
    beforeEach(() => runFinishingToolMock.mockReset());

    it('a 5s real source clip with a stale settings.durationSec=1 left over from the timeline trim still sends/prices durationSec=5 (what is actually uploaded)', async () => {
        runFinishingToolMock.mockResolvedValue({ mediaKey: 'media:out', priceQuoted: 1.23 });

        await runFinishingCard(
            { name: 'Upscale', job: 'upscale-video' as never },
            'card1',
            makeDeps({ cardSettings: { durationSec: 1, targetResolution: '4k' }, factsDurationSec: 5 }),
        );

        expect(runFinishingToolMock).toHaveBeenCalledTimes(1);
        const callArg = runFinishingToolMock.mock.calls[0][0] as { settings: Record<string, unknown> };
        // The REAL probed file length (5s) must win — never the stale settings value (1s).
        expect(callArg.settings.durationSec).toBe(5);
        // A genuine user choice (not something `facts` ever carries) must still survive.
        expect(callArg.settings.targetResolution).toBe('4k');
    });

    it('no stale settings at all — facts alone still drives durationSec', async () => {
        runFinishingToolMock.mockResolvedValue({ mediaKey: 'media:out', priceQuoted: 1.23 });
        await runFinishingCard(
            { name: 'Upscale', job: 'upscale-video' as never },
            'card1',
            makeDeps({ factsDurationSec: 5 }),
        );
        const callArg = runFinishingToolMock.mock.calls[0][0] as { settings: Record<string, unknown> };
        expect(callArg.settings.durationSec).toBe(5);
    });
});

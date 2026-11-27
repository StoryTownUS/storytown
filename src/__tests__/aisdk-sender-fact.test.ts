/* AISDK-2 (owner 2026-11-08) — "make sure the grid, Studio Bridge, cards and the Vercel AI SDK
   are properly connected". Two things proved here:
   1. Every grid cell carries a `sender` fact ('aisdk' | 'native'), and it is never anything
      else — the owner must always be able to SEE what goes through the AI SDK.
   2. The fal finishing door's AISDK_FINISHING_ENABLED flag is a real loud guard, not a no-op:
      flipping it true throws immediately (today: @ai-sdk/fal's video model has no
      video-to-video input, so there is no sender for it to use), never a silent native
      fallback and never a silent attempt at an unsupported call. */
import { describe, it, expect, afterEach } from 'vitest';
import { MENU_MODELS } from '@/lib/menu-models';
import { PROVIDERS } from '@/lib/studio-bridge/registry';
import { buildGrid } from '@/lib/studio-bridge/grid';
import {
    AISDK_T2V_ENABLED,
    __setAisdkT2vEnabledForTest,
    aisdkSenderModelIds,
} from '@/lib/studio-bridge/manifests/fal-minimax-h3-max';
import {
    runFinishingTool,
    AISDK_FINISHING_ENABLED,
    __setAisdkFinishingEnabledForTest,
} from '@/lib/studio-bridge/finishing-tool';

describe('AISDK-2: sender fact on every grid cell', () => {
    const grid = buildGrid(MENU_MODELS, PROVIDERS);
    const allCells = grid.flatMap((row) => row.cells);

    it('every cell has a sender fact of exactly "aisdk" or "native"', () => {
        expect(allCells.length).toBeGreaterThan(0);
        for (const cell of allCells) {
            expect(['aisdk', 'native']).toContain(cell.sender);
        }
    });

    it('today only fal-minimax-h3-max can ever be "aisdk" (AISDK_T2V_ENABLED is the only live lane)', () => {
        const aisdkCells = allCells.filter((c) => c.sender === 'aisdk');
        for (const cell of aisdkCells) expect(cell.door.manifestId).toBe('fal-minimax-h3-max');
    });

    it('fal-minimax-h3-max reports "aisdk" iff AISDK_T2V_ENABLED is true right now', () => {
        const cell = allCells.find((c) => c.door.manifestId === 'fal-minimax-h3-max');
        expect(cell).toBeTruthy();
        expect(cell!.sender).toBe(AISDK_T2V_ENABLED ? 'aisdk' : 'native');
        expect(aisdkSenderModelIds().includes(cell!.doorModelId)).toBe(AISDK_T2V_ENABLED);
    });

    it('the sender fact flips live with the flag — never a frozen snapshot', () => {
        const before = AISDK_T2V_ENABLED;
        try {
            __setAisdkT2vEnabledForTest(true);
            expect(buildGrid(MENU_MODELS, PROVIDERS).flatMap((r) => r.cells)
                .find((c) => c.door.manifestId === 'fal-minimax-h3-max')!.sender).toBe('aisdk');
            __setAisdkT2vEnabledForTest(false);
            expect(buildGrid(MENU_MODELS, PROVIDERS).flatMap((r) => r.cells)
                .find((c) => c.door.manifestId === 'fal-minimax-h3-max')!.sender).toBe('native');
        } finally {
            __setAisdkT2vEnabledForTest(before);
        }
    });
});

describe('AISDK-2: fal finishing door stays native — AISDK_FINISHING_ENABLED is a loud guard, never a silent fallback', () => {
    afterEach(() => __setAisdkFinishingEnabledForTest(false));

    it('defaults to OFF', () => {
        expect(AISDK_FINISHING_ENABLED).toBe(false);
    });

    it('flipping it true throws loudly on the next runFinishingTool call instead of silently staying native or silently trying an unsupported call', async () => {
        __setAisdkFinishingEnabledForTest(true);
        await expect(runFinishingTool({
            job: 'video-matte',
            modelId: 'bria-video-matte',
            door: 'fal-bria-video-matte',
            inputMediaKey: 'does-not-matter-guard-fires-first',
        })).rejects.toThrow(/AISDK_FINISHING_ENABLED is on but no AI SDK finishing sender exists/);
    });
});

/**
 * TOOLS-H7 — the AD's Output pick accepts the words the card shows ("ProRes 4444"), not only the
 * maker's wire word ("PRORES4444 (.mov)"). Live bug: makeToolCard refused "ProRes 4444" on FlashVSR
 * with an error that listed "ProRes 4444" as offered. Uses the REAL FlashVSR output options (no
 * output-options mock), so this test follows whatever the grid documents for FlashVSR.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
    deps: null as null | Record<string, unknown>,
    runFinishingCard: vi.fn(),
    resumeFinishingCard: vi.fn(),
}));

vi.mock('@/components/vpb/ltx/muybridge-handle', async (orig) => ({
    ...(await orig<Record<string, unknown>>()),
    get getToolCardRunDeps() { return () => h.deps; },
}));
vi.mock('@/components/vpb/ltx/finishing-card-run', () => ({
    runFinishingCard: h.runFinishingCard,
    resumeFinishingCard: h.resumeFinishingCard,
}));
vi.mock('@/lib/studio-bridge/browser-truth', async () => {
    const { keyFieldSet } = await import('@/lib/studio-bridge/cell-truth');
    return { browserTruthContext: () => ({ keyBag: keyFieldSet(['fal']), gpuReachable: false, today: '2026-11-08' }) };
});

import { makeToolCard, resolveOutputPickId } from '@/lib/assistant-director/ad-muybridge-tools';
import { outputPlan } from '@/components/vpb/tool-output';

const FLASHVSR = { manifestId: 'fal-flashvsr-plus', modelId: 'flashvsr-plus' };
const plan = outputPlan({ ...FLASHVSR, name: 'FlashVSR+' });
const prores = plan.formats.find((p) => p.short === 'ProRes 4444' && p.offered)!;

type N = { id: string; type?: string; data?: Record<string, unknown> };
function canvas(nodes: N[]) {
    const update = vi.fn((id: string, patch: Record<string, unknown>) => {
        const n = nodes.find((x) => x.id === id);
        if (n) n.data = { ...(n.data ?? {}), ...patch };
    });
    h.deps = { getNodes: () => nodes, getEdges: () => [], updateCardData: update, clipKeyOfNode: () => undefined };
    return { update, nodes };
}

beforeEach(() => {
    h.deps = null;
    h.runFinishingCard.mockReset(); h.resumeFinishingCard.mockReset();
    h.runFinishingCard.mockResolvedValue({ ok: true, mediaKey: 'vault:up' });
});

describe('TOOLS-H7 — Output pick by the card\'s words or the wire word', () => {
    it('FlashVSR documents ProRes 4444 with a wire id that is NOT the card words', () => {
        expect(prores, 'FlashVSR offers ProRes 4444').toBeTruthy();
        expect(prores.id).not.toBe('ProRes 4444');
    });

    it.each(['ProRes 4444', 'prores 4444', '  PRORES 4444 ', 'ProRes 4444 .mov', '__WIRE__'])(
        'outputFormat %j stores the wire id', async (word) => {
            const raw = word === '__WIRE__' ? prores.id : word;
            const { nodes } = canvas([{ id: 'up-1', type: 'upscaleNode', data: { engine: FLASHVSR } }]);
            const r = await makeToolCard.run({ cardId: 'up-1', outputFormat: raw });
            expect(r.ok, r.message).toBe(true);
            expect((nodes[0].data!.settings as Record<string, unknown>).outputFormat).toBe(prores.id);
            expect(h.runFinishingCard).toHaveBeenCalledTimes(1);
        });

    it('an unknown word refuses loudly, listing each offered option as "short (id)", never runs', async () => {
        canvas([{ id: 'up-1', type: 'upscaleNode', data: { engine: FLASHVSR } }]);
        const r = await makeToolCard.run({ cardId: 'up-1', outputFormat: 'ProRes 9999' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/doesn't offer format "ProRes 9999"/);
        expect(r.message).toContain('ProRes 4444 (');
        expect(r.message).toContain(`ProRes 4444 (${prores.id})`);
        expect(h.runFinishingCard).not.toHaveBeenCalled();
    });

    it('resolveOutputPickId: never a "nearest" pick, never a greyed (not offered) pick', () => {
        expect(resolveOutputPickId(plan, 'format', 'ProRes')).toBeUndefined();
        expect(resolveOutputPickId(plan, 'format', 'prores 4444')).toBe(prores.id);
        const greyed = plan.formats.find((p) => !p.offered);
        if (greyed) expect(resolveOutputPickId(plan, 'format', greyed.short)).toBeUndefined();
    });

    it('the ask question names the card words for a pick given by card words', () => {
        canvas([{ id: 'up-1', type: 'upscaleNode', data: { engine: FLASHVSR } }]);
        const q = makeToolCard.ask!({ cardId: 'up-1', outputFormat: 'prores 4444' });
        expect(String(q)).toContain('ProRes 4444');
    });
});

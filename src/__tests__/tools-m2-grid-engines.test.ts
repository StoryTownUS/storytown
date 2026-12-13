/* TOOLS-M2 lock (owner, 2026-11-08): "Recast, Extend, Restyle and picture Upscale read
 * their engines from the grid — same as Refine/Decompression/Upscale video/Matte/Grade."
 * These older cards used to hand-type their engine strings (tool-manifest.ts `engine`
 * field). This proves each of the 4 cards' `ToolDef.gridJob` resolves the SAME cells
 * `toolEngines(job, ctx)` itself returns (loop, never a hand list), that a saved project's
 * engine id with no matching cell renders as "not available any more — pick another"
 * rather than being silently swapped, and that Recast (already grid-driven since TOOLS-G2b)
 * stays that way. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { GRID, type GridJob } from '@/lib/studio-bridge/grid';
import { toolEngines } from '@/lib/studio-bridge/tool-engines';
import type { TruthContext } from '@/lib/studio-bridge/cell-truth';
import { cellBaseFacts } from '@/lib/studio-bridge/cell-facts';
import { toolEnginePicks, canonicalEngineId, splitEnginePick } from '@/components/vpb/tool-engine-picks';
import { TOOL_BY_KEY } from '@/components/vpb/tool-manifest';

const TODAY = new Date().toISOString().slice(0, 10);
const ALL_FIELDS = new Set<string>();
for (const r of GRID) for (const c of r.cells) { const f = cellBaseFacts(c).keyField; if (f) ALL_FIELDS.add(f); }

const CTX_ALL_KEYS: TruthContext = { keyBag: ALL_FIELDS, gpuReachable: true, today: TODAY };
const CTX_NO_KEYS: TruthContext = { keyBag: new Set(), gpuReachable: false, today: TODAY };

// The 4 tool cards TOOLS-M2 covers, and the GRID job each one's Engine row reads.
const CARDS: Array<{ key: string; job: GridJob; ability?: string }> = [
    { key: 'restyle', job: 'video-to-video' },
    { key: 'upscale', job: 'upscale-image' },
    { key: 'extend-video', job: 'extend' },
    { key: 'performance-reimagine', job: 'video-to-video', ability: 'performance-transfer' },
];

describe('TOOLS-M2 — every one of the 4 cards declares the right gridJob on its manifest row', () => {
    for (const { key, job } of CARDS) {
        it(`TOOL_BY_KEY['${key}'].gridJob === '${job}'`, () => {
            const tool = TOOL_BY_KEY[key];
            expect(tool, `tool-manifest.ts has no entry for '${key}'`).toBeDefined();
            expect(tool!.gridJob).toBe(job);
        });
    }

    // CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): "each card lists ONLY engines whose maker docs say they do that job" —
    // Restyle is no longer the WHOLE video-to-video list (was TOOLS-M2), it reads its own ability.
    it("Restyle reads its own ability (restyle-video) — no longer the WHOLE video-to-video list", () => {
        expect(TOOL_BY_KEY['restyle']!.gridAbility).toBe('restyle-video');
    });
});

describe("TOOLS-M2 — each card's Engine row == toolEngines(job, ctx) for its job (loop, never a hand list)", () => {
    for (const ctx of [CTX_ALL_KEYS, CTX_NO_KEYS]) {
        for (const { key, job, ability } of CARDS) {
            it(`'${key}': picks for every toolEngines('${job}', ctx${ability ? `, {ability:'${ability}'}` : ''}) cell, under ${ctx === CTX_ALL_KEYS ? 'all keys' : 'no keys'}`, () => {
                const opts = ability ? { ability: ability as import('@/lib/studio-bridge/types').Capability } : undefined;
                const engines = toolEngines(job, ctx, opts);
                const picks = toolEnginePicks(job, ctx, 'auto', opts);

                // Auto pick always leads.
                expect(picks[0]).toMatchObject({ id: 'auto', selected: true });

                // Every GRID cell toolEngines resolves shows up as its own pick, same price,
                // same usability — straight off the cell, never re-typed.
                // CHANGE-CARDS-HONEST: the same endpoint wired twice (same name, same door, same maker words) is ONE pick,
                // the other cell folded into its `alsoIds` — every cell still reachable, none listed twice.
                const pickIds = new Set(picks.map((p) => p.id));
                const folded = picks.flatMap((p) => p.alsoIds ?? []);
                expect(picks.length + folded.length).toBe(engines.length + 1); // +1 for Auto, no extra/missing pills
                for (const engine of engines) {
                    const id = canonicalEngineId(engine);
                    if (folded.includes(id)) continue;
                    expect(pickIds.has(id), `${key}: ${id} (${engine.name}) missing from picks`).toBe(true);
                    const pick = picks.find((p) => p.id === id)!;
                    expect(pick.usable).toBe(engine.truth.usable);
                    expect(pick.price).toBe(engine.cell.price);
                }
            });
        }
    }
});

describe('TOOLS-M2 — a saved engine no longer in the grid is shown plainly, never silently swapped', () => {
    for (const { key, job, ability } of CARDS) {
        it(`'${key}': an unknown saved id stays selected as its own "not available any more" pick`, () => {
            const opts = ability ? { ability: ability as import('@/lib/studio-bridge/types').Capability } : undefined;
            const staleId = 'definitely-not-a-real-door|definitely-not-a-real-model';
            const picks = toolEnginePicks(job, CTX_ALL_KEYS, staleId, opts);

            // The stale pick is its OWN pill — never resolved to Auto, never swapped to a
            // different (real) engine — and it alone is selected.
            const selected = picks.filter((p) => p.selected);
            expect(selected.length).toBe(1);
            expect(selected[0].id).toBe(staleId);
            expect(selected[0].usable).toBe(false);
            expect(selected[0].reason).toBe('not available any more — pick another');
            expect(selected[0].label).toBe('not available any more — pick another');

            // Auto is present but NOT selected — the stale pick was never silently rerouted to it.
            const auto = picks.find((p) => p.id === 'auto')!;
            expect(auto.selected).toBe(false);
        });
    }

    it('a saved id that DOES match a current cell selects that cell, not the fallback pill', () => {
        const engines = toolEngines('upscale-image', CTX_ALL_KEYS);
        expect(engines.length).toBeGreaterThan(0);
        const realId = canonicalEngineId(engines[0]);
        const picks = toolEnginePicks('upscale-image', CTX_ALL_KEYS, realId);
        const selected = picks.filter((p) => p.selected);
        expect(selected.length).toBe(1);
        expect(selected[0].id).toBe(realId);
        expect(selected[0].reason).not.toBe('not available any more — pick another');
    });

    it('"auto" (or unset) never produces a fallback pill — Auto itself is always usable', () => {
        for (const savedId of ['auto', '', undefined]) {
            const picks = toolEnginePicks('upscale-image', CTX_ALL_KEYS, savedId as string | undefined);
            expect(picks.some((p) => p.reason === 'not available any more — pick another')).toBe(false);
            expect(picks.find((p) => p.id === 'auto')!.selected).toBe(true);
        }
    });
});

/* ═══════════════════════════════════════════════════════════════
   TOOLS-M2 review fix 1 (Axon): Restyle / picture Upscale must send the EXACT model
   picked, not just its door. `engine.split('|')[0]` used to throw the modelId half
   away — a door carrying several models then ran its OWN default model instead of
   the one the user picked. `splitEnginePick` is the one place that splits the
   canonical id; these tests pin the pure helper AND the real fetch bodies both
   handlers send through it. ═══════════════════════════════════════════════════════ */
describe('splitEnginePick — the ONE place an Engine pick is split', () => {
    it('splits a canonical "manifestId|modelId" id into both halves', () => {
        expect(splitEnginePick('fal-x|model-b')).toEqual({ manifestId: 'fal-x', modelId: 'model-b' });
    });

    it('"" / "auto" / undefined → {} (let the router/bridge choose)', () => {
        expect(splitEnginePick('')).toEqual({});
        expect(splitEnginePick('auto')).toEqual({});
        expect(splitEnginePick(undefined)).toEqual({});
    });

    it('a bare door id with no "|modelId" half leaves modelId undefined', () => {
        expect(splitEnginePick('fal-x')).toEqual({ manifestId: 'fal-x' });
    });
});

describe('TOOLS-M2 fix 1 — Restyle and picture Upscale send BOTH halves of the Engine pick', () => {
    let cfg: Record<string, unknown> = {};

    beforeEach(() => {
        cfg = { falKey: 'fal-key-123' };
        vi.resetModules();
        vi.doMock('@/lib/providerStore', () => ({ getProviderConfig: () => cfg }));
        vi.doMock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }) }));
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.doUnmock('@/lib/providerStore');
        vi.doUnmock('@/lib/getAuthHeaders');
        vi.resetModules();
    });

    it('Restyle: /api/route-video body carries BOTH preferredProvider (door) AND modelId', async () => {
        // the decider reads THIS browser's keys (browserTruthContextNow) — a fal key here
        vi.doMock('@/lib/studio-bridge/browser-truth', async (orig) => ({ ...(await orig<object>()),
            browserTruthContextNow: async () => ({ keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-12-08' }) }));
        let sentBody: Record<string, unknown> | null = null;
        vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
            if (url === '/api/route-video') {
                sentBody = JSON.parse(init!.body as string);
                return { ok: true, json: async () => ({ videoUrl: 'data:video/mp4;base64,AAAA' }) };
            }
            return { ok: true, json: async () => ({}) };
        }));

        const { runModifier } = await import('@/components/vpb/run-modifier');
        const tool = TOOL_BY_KEY['restyle']!;
        await runModifier(
            tool,
            { imageUrl: 'https://cdn.example/clip.mp4' },
            { prompt: 'moody neon noir', preferredProvider: 'fal-kling-o3-edit|kling-o3-edit-pro', duration: 5 },
        );

        expect(sentBody).not.toBeNull();
        expect(sentBody!.preferredProvider).toBe('fal-kling-o3-edit');
        expect(sentBody!.modelId).toBe('kling-o3-edit-pro');
        vi.doUnmock('@/lib/studio-bridge/browser-truth');
    });

    // CHANGE-CARDS-HONEST: the run asks THE video decider like the card — an engine it doesn't know is refused, nothing sent.
    it('Restyle: an engine the decider does not know is refused before anything is sent', async () => {
        const sent = vi.fn(async () => ({ ok: true, json: async () => ({}) }));
        vi.stubGlobal('fetch', sent);
        const { runModifier } = await import('@/components/vpb/run-modifier');
        await expect(runModifier(TOOL_BY_KEY['restyle']!, { imageUrl: 'https://cdn.example/clip.mp4' },
            { prompt: 'moody neon noir', preferredProvider: 'fal-x|model-b', duration: 5 })).rejects.toThrow(/Nothing was spent/);
        expect(sent.mock.calls.filter((c) => String((c as unknown[])[0]).startsWith('/api/route-video'))).toEqual([]);
    });

    it('picture Upscale: /api/studio-bridge body carries preferredProvider (door) AND providerOptions.model', async () => {
        let sentBody: Record<string, unknown> | null = null;
        vi.doMock('@/lib/image-utils', () => ({
            imageUrlToDataUrlForApi: async () => 'data:image/png;base64,AAAA',
            ensureDataUrl: (u: string) => u,
        }));
        vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
            if (url === '/api/studio-bridge') {
                sentBody = JSON.parse(init!.body as string);
                return { ok: true, json: async () => ({ outputUrl: 'data:image/png;base64,BBBB' }) };
            }
            return { ok: true, json: async () => ({}) };
        }));

        const { runModifier } = await import('@/components/vpb/run-modifier');
        const tool = TOOL_BY_KEY['upscale']!;
        await runModifier(
            tool,
            { imageUrl: 'https://cdn.example/still.png' },
            { scale: '4×', face: false, preferredProvider: 'fal-y|model-c' },
        );

        expect(sentBody).not.toBeNull();
        expect(sentBody!.preferredProvider).toBe('fal-y');
        const request = sentBody!.request as Record<string, unknown>;
        const providerOptions = request.providerOptions as Record<string, unknown>;
        expect(providerOptions.model).toBe('model-c');

        vi.doUnmock('@/lib/image-utils');
    });
});

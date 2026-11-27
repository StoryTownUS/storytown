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

    it("Restyle carries NO ability filter — it wants the WHOLE video-to-video list, unlike Recast", () => {
        expect(TOOL_BY_KEY['restyle']!.gridAbility).toBeUndefined();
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
                const pickIds = new Set(picks.map((p) => p.id));
                expect(picks.length).toBe(engines.length + 1); // +1 for Auto, no extra/missing pills
                for (const engine of engines) {
                    const id = canonicalEngineId(engine);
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
            { prompt: 'moody neon noir', preferredProvider: 'fal-x|model-b' },
        );

        expect(sentBody).not.toBeNull();
        expect(sentBody!.preferredProvider).toBe('fal-x');
        expect(sentBody!.modelId).toBe('model-b');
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

/* BRIDGE-S10 · 10a — the Models tab's data: the proof log, the grid builder, and the owner-only route. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const owner = vi.hoisted(() => ({ id: null as string | null }));
vi.mock('@/lib/observability/owner', async () => {
    const real = await vi.importActual<typeof import('@/lib/observability/owner')>('@/lib/observability/owner');
    return {
        ...real,
        isOwnerRequest: vi.fn(async () => owner.id !== null),
        ownerRequestUserId: vi.fn(async () => owner.id),
        ownerServiceClient: vi.fn(() => ({ error: 'no service key in tests' })),
    };
});

import { MODEL_PROOFS, proofsFor } from '@/lib/studio-bridge/proofs';
import { getProviderById, PROVIDERS } from '@/lib/studio-bridge/registry';
import { VIDEO_SAME_MODEL_DOORS } from '@/lib/ai/video-router';
import { buildModelGrid, priceText, modelIdentity, MODEL_TOOLS } from '@/lib/observability/model-grid';
import { GET, POST } from '@/app/api/observability/models/route';
import { NextRequest } from 'next/server';

const grid = buildModelGrid();
const tool = (t: string) => grid.find((x) => x.tool === t)!;
const names = (t: string) => tool(t).models.map((m) => m.name);

describe('proofs.ts — the ONE proof log', () => {
    it('every proof names a real registry manifest and one of its models (or a same-model door row)', () => {
        for (const p of MODEL_PROOFS) {
            const m = getProviderById(p.manifestId);
            expect(m, p.manifestId).toBeDefined();
            expect(m!.id).toBe(p.manifestId); // never an alias
            if (p.outsideBridge) continue;
            const inManifest = m!.models.some((x) => x.id === p.modelId);
            const inDoorTable = Object.values(VIDEO_SAME_MODEL_DOORS).flat().some((d) => d.provider === p.manifestId && d.model === p.modelId);
            expect(inManifest || inDoorTable, `${p.manifestId}:${p.modelId}`).toBe(true);
            expect(m!.wireVerified, `${p.manifestId} is proven but not wireVerified`).toBe(true);
        }
    });
    it('stores file names only and real dates', () => {
        for (const p of MODEL_PROOFS) {
            expect(p.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
            if (p.mediaFile) expect(p.mediaFile).not.toMatch(/[/\\]/);
        }
    });
    it('proofsFor finds a run', () => {
        expect(proofsFor('fal-veo31', 'veo-3.1')[0]?.door).toBe('fal');
        expect(proofsFor('fal-veo31', 'nope')).toEqual([]);
    });
});

describe('model-grid.ts — tools → models → doors', () => {
    it('lists every tool, in order', () => {
        expect(grid.map((t) => t.tool)).toEqual(MODEL_TOOLS.map((t) => t.tool));
    });
    it("'Several keyframes' lists only Flux 3 and FLUX 3 Max", () => {
        expect(names('keyframed-multi').map((n) => n.toLowerCase()).sort()).toEqual(['flux 3 max', 'flux 3 video']);
    });
    it('Kling 4 Flash is NOT under First + last frame (start frame only), but Kling 4.0 is', () => {
        expect(names('keyframed-start-end')).not.toContain('Kling 4.0 Flash');
        expect(names('keyframed-start-end')).toContain('Kling 4.0');
        expect(names('text-to-video')).toContain('Kling 4.0 Flash');
    });
    it('Gemini Omni shows only 1.2', () => {
        const omni = grid.flatMap((t) => t.models).filter((m) => /gemini omni/i.test(m.name));
        expect(omni.length).toBeGreaterThan(0);
        for (const m of omni) expect(m.name).toBe('Gemini Omni Flash');
        const cell = tool('text-to-video').models.find((m) => m.name === 'Gemini Omni Flash')!;
        expect(cell.doors.map((d) => d.label)).toEqual(['Google', 'OpenRouter']);
        expect(cell.doors[0].provenOn).toBe('2026-11-06');
        expect(cell.doors[1].provenOn).toBeNull();
    });
    it('Veo 3.1 is ONE cell with its fal + OpenRouter doors; proven on fal only', () => {
        const veo = tool('text-to-video').models.filter((m) => m.name === 'Veo 3.1'); // maker's official name (door table)
        expect(veo).toHaveLength(1);
        expect(veo[0].doors.map((d) => `${d.label}:${d.modelId}`)).toEqual(['fal:veo-3.1', 'OpenRouter:google/veo-3.1']);
        expect(veo[0].doors.map((d) => !!d.provenOn)).toEqual([true, false]);
        expect(veo[0].provenOn).toBe('2026-11-06');
        expect(veo[0].price).toBe('$0.40/s');
    });
    it('Veo 3.1 Lite (OpenRouter only) shows, proven on OpenRouter', () => {
        const lite = tool('text-to-video').models.find((m) => m.name === 'Veo 3.1 Lite')!;
        expect(lite.doors.map((d) => d.label)).toEqual(['OpenRouter']);
        expect(lite.provenOn).toBe('2026-11-06');
    });
    it('a model on several doors is one cell (Claude Opus 5.5 under Writing: Anthropic + fal)', () => {
        const opus = tool('llm-chat').models.filter((m) => m.name === 'Claude Opus 5.5');
        expect(opus).toHaveLength(1);
        expect(opus[0].doors.map((d) => d.label).sort()).toEqual(['Anthropic', 'fal']);
    });
    it("a model's own capability list wins in a several-model manifest (Aleph 2.0 is edit-only)", () => {
        expect(names('video-to-video').some((n) => /aleph/i.test(n))).toBe(true);
        expect(names('text-to-video').some((n) => /aleph/i.test(n))).toBe(false);
    });
    it('an extra feature never narrows a model (Nano Banana 2: Google + fal + OpenRouter under Picture from text)', () => {
        const nb2 = tool('text-to-image').models.find((m) => m.name === 'Nano Banana 2')!;
        expect(nb2.doors.map((d) => d.label).sort()).toEqual(['Google', 'OpenRouter', 'fal']);
        expect(nb2.doors.find((d) => d.label === 'OpenRouter')!.provenOn).toBe('2026-11-06');
        expect(names('text-to-image')).toContain('GPT-Image-2.6 Sunburst');
    });
    it('coming-soon stubs never show', () => {
        const stubs = new Set(PROVIDERS.filter((m) => m.comingSoon).map((m) => m.id));
        for (const t of grid) for (const m of t.models) for (const d of m.doors) expect(stubs.has(d.manifestId)).toBe(false);
    });
    it('model keys are unique per tool', () => {
        for (const t of grid) expect(new Set(t.models.map((m) => m.modelKey)).size).toBe(t.models.length);
    });
    it('price is plain text', () => {
        expect(priceText({ costPerUnit: 0.16, unit: 'per-second' })).toBe('$0.16/s');
        expect(priceText({ costPerUnit: 0.05, unit: 'per-image' })).toBe('$0.05/picture');
        expect(priceText({ costPerUnit: 0, unit: 'free' })).toBe('Free');
        expect(priceText({ costPerUnit: 0, unit: 'per-generation' })).toBe('No price yet');
    });
});

describe('/api/observability/models — owner only', () => {
    const req = (init?: RequestInit) => new NextRequest('http://x/api/observability/models', init as never);
    beforeEach(() => { owner.id = null; });

    it('GET and POST give anyone else a plain 404 (never 401)', async () => {
        const g = await GET(req());
        expect(g.status).toBe(404);
        expect(await g.text()).toBe('Not Found');
        const p = await POST(req({ method: 'POST', body: JSON.stringify({ tool: 'text-to-video', modelKey: 'x', score: 3 }) }));
        expect(p.status).toBe(404);
    });
    it('the owner gets the grid even before migration 023 (gradesReady false)', async () => {
        owner.id = '11111111-1111-4111-8111-111111111111';
        const g = await GET(req());
        expect(g.status).toBe(200);
        const body = await g.json();
        expect(body.ok).toBe(true);
        expect(body.gradesReady).toBe(false);
        expect(body.grades).toEqual([]);
        expect(body.grid.length).toBe(MODEL_TOOLS.length);
    });
    it('POST refuses a score outside 1–5 and an unknown model', async () => {
        owner.id = '11111111-1111-4111-8111-111111111111';
        const key = tool('text-to-video').models[0].modelKey;
        const bad = await POST(req({ method: 'POST', body: JSON.stringify({ tool: 'text-to-video', modelKey: key, score: 9 }) }));
        expect(bad.status).toBe(400);
        const unknown = await POST(req({ method: 'POST', body: JSON.stringify({ tool: 'text-to-video', modelKey: 'no-such-model', score: 3 }) }));
        expect(unknown.status).toBe(400);
    });
});

describe('one model = one line (owner check 2026-11-06: Hailuo 3 / Grok showed twice)', () => {
    const tv = buildModelGrid().find((t) => t.tool === 'text-to-video')!.models;
    it('MiniMax H3 and Grok Imagine Video 1.5 each appear once, with fal + OpenRouter doors', () => {
        for (const n of ['MiniMax H3', 'MiniMax H3 Max', 'Grok Imagine Video 1.5']) {
            const rows = tv.filter((m) => m.name === n);
            expect(rows, n).toHaveLength(1);
            expect(rows[0].doors.map((d) => d.label), n).toEqual(['fal', 'OpenRouter']);
        }
        expect(tv.some((m) => ['MiniMax Hailuo 3', 'MiniMax Hailuo 3 Max', 'Grok Imagine 1.5'].includes(m.name))).toBe(false); // old names gone
    });
    it('several keyframes: Flux 3 has only its fal door (OpenRouter does not sell that)', () => {
        const kf = buildModelGrid().find((t) => t.tool === 'keyframed-multi')!.models.find((m) => m.name === 'FLUX 3 Video')!;
        expect(kf.doors.map((d) => d.label)).toEqual(['fal']);
    });
});

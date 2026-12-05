/* LOCK leftovers-bridge (owner 2026-11-26, autopilot step 7 part B): Extract characters and the paid Write calls go
   THROUGH the Studio Bridge route() (one door, the request's key bag, a Settings → Usage row) — never a direct
   maker fetch, never generateText (the executor without route()). Recreate sends the shape + the engine's top size
   (the same size answer the other picture actions use). No network, no real keys. Pattern: bridge-cleanup-1-lock. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

type Req = { capability?: string; model?: string; messages?: Array<{ content: unknown }>; aspectRatio?: string; resolution?: string; allReferenceImages?: unknown[]; prompt?: string };
const h = vi.hoisted(() => ({
    calls: [] as Array<{ req: Req; prefer?: string }>,
    text: [] as Record<string, unknown>[],
    image: [] as Record<string, unknown>[],
    answer: '' as string,
}));

vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after: (fn: () => unknown) => { void fn(); } }));
vi.mock('@/lib/rate-limit', () => ({ rateLimit: async () => ({ limited: false }) }));
vi.mock('@/lib/usage-recorder', () => ({
    recordTextUsage: (_r: unknown, u: Record<string, unknown>) => { h.text.push(u); return Promise.resolve(); },
    recordUsageToSupabase: (_r: unknown, u: Record<string, unknown>) => { h.image.push(u); return Promise.resolve(); },
    waitingUsageCountFor: () => 0,
}));
vi.mock('@/lib/studio-bridge', async (orig) => {
    const actual = await orig<typeof import('@/lib/studio-bridge')>();
    return {
        ...actual,
        route: async (req: Req, _bag: unknown, opts?: { preferredProvider?: string }) => {
            h.calls.push({ req, prefer: opts?.preferredProvider });
            if (req.capability === 'llm-chat' || req.capability === 'llm-vision') {
                return { provider: opts?.preferredProvider ?? 'openai-llm', cost: 0.001, metadata: { text: h.answer, finishReason: 'stop', inputTokens: 100, outputTokens: 50 } };
            }
            return { provider: opts?.preferredProvider ?? 'nano-banana', cost: 0.04, outputUrl: 'data:image/png;base64,UE9SVA==' };
        },
    };
});

// @ts-expect-error — plain .mjs script, no types
import { scanText } from '../../scripts/check-bridge-door.mjs';
import { NextRequest } from 'next/server';
import { topPictureTier } from '@/lib/resolution-floor';

const ROOT = process.cwd();
const ROUTES = {
    extract: 'src/app/api/bible/extract-individuals/route.ts',
    identity: 'src/app/api/generate-identity/route.ts',
    condense: 'src/app/api/condense-screenplay/route.ts',
    vision: 'src/app/api/check-vision/route.ts',
    enrich: 'src/app/api/enrich-story/route.ts',
};
const AGENTS = ['src/lib/agents/story-vision-agent.ts', 'src/lib/agents/enrich-story.ts'];
const src = (f: string) => readFileSync(path.join(ROOT, f), 'utf8');
const code = (f: string) => src(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const post = (url: string, body: Record<string, unknown>) => new NextRequest(`http://localhost${url}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});
const KEYS = { llmKeys: { googleKey: 'g-test-not-real' } };

beforeEach(() => { h.calls = []; h.text = []; h.image = []; h.answer = ''; });

describe('no door of their own', () => {
    it('the five routes + the two agents: no direct fetch, no generateText / executeManifest, no hand keys', () => {
        for (const f of [...Object.values(ROUTES), ...AGENTS]) {
            expect(code(f), f).not.toMatch(/\b(generateText|executeManifest)\s*\(|generativelanguage/);
            // check-vision / enrich-story call their agent; the agent makes the route() call.
            if (f !== ROUTES.vision && f !== ROUTES.enrich) expect(code(f), f).toMatch(/\b(route|bridgeText)\s*\(/);
            expect(scanText(src(f)).counts, f).toEqual({});
        }
    });

    it('the Write routes are ROUTE_ONLY doors in check:bridge; the baseline only went down (274 before)', () => {
        const checker = src('scripts/check-bridge-door.mjs');
        // Extract characters stays off ROUTE_ONLY: it still downloads an http(s) picture with fetch (not a maker call).
        for (const f of [ROUTES.identity, ROUTES.condense, ...AGENTS]) expect(checker, f).toContain(`'${f}'`);
        const base = JSON.parse(src('scripts/bridge-door-baseline.json')) as Record<string, Record<string, number>>;
        expect(base[ROUTES.extract]).toBeUndefined();
        expect(base[ROUTES.condense]).toBeUndefined();
        const total = Object.values(base).reduce((s, r) => s + Object.values(r).reduce((a, b) => a + b, 0), 0);
        expect(total).toBeLessThan(274);
        expect(() => execFileSync('node', ['scripts/check-bridge-door.mjs'], { cwd: ROOT, stdio: 'pipe' })).not.toThrow();
    });

    it('Extract characters left the usage-ledger guard\'s "not recorded" list', () => {
        expect(src('src/__tests__/usage-ledger-guard.test.ts')).not.toContain("'bible/extract-individuals/route.ts'");
    });
});

describe('Extract characters through route() — a Usage row for the look AND the portraits', () => {
    it('the look = a writing call with the picture as a part; each portrait = text-to-image, the group photo as reference, 1:1 at the top size', async () => {
        const { POST } = await import('@/app/api/bible/extract-individuals/route');
        h.answer = '[{"index":1,"description":"Teen boy, gray hoodie"},{"index":2,"description":"Woman, red coat"}]';
        const res = await POST(post('/api/bible/extract-individuals', { imageUrl: 'data:image/png;base64,R1JPVVA=', groupName: 'Band', ...KEYS }));
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.individuals.map((p: { name: string }) => p.name)).toEqual(['Band 1', 'Band 2']);
        const look = h.calls.find((c) => c.req.capability === 'llm-chat')!;
        expect(JSON.stringify(look.req.messages)).toContain('data:image/png;base64,R1JPVVA=');
        const pics = h.calls.filter((c) => c.req.capability === 'text-to-image');
        expect(pics).toHaveLength(2);
        for (const p of pics) {
            expect(p.prefer).toBe('nano-banana');
            expect(p.req.aspectRatio).toBe('1:1');
            expect(p.req.resolution).toBe(topPictureTier('nano-banana', undefined));
            expect(JSON.stringify(p.req.allReferenceImages)).toContain('R1JPVVA=');
        }
        expect(h.text).toEqual([expect.objectContaining({ task: 'vision-analyzer', success: true })]);
        expect(h.image).toEqual([expect.objectContaining({ channel: 'image', task: 'extract-characters', estimatedCost: 0.08, success: true })]);
    });

    it('no picture key → 400 with the plain reason, nothing spent', async () => {
        const { POST } = await import('@/app/api/bible/extract-individuals/route');
        const res = await POST(post('/api/bible/extract-individuals', { imageUrl: 'data:image/png;base64,R1JPVVA=', groupName: 'Band', llmKeys: { openaiKey: 'sk-test-not-real' } }));
        expect(res.status).toBe(400);
        expect((await res.json()).error).toMatch(/Nano Banana/);
        expect(h.calls).toEqual([]);
    });
});

describe('the paid Write calls through route(), one Usage row each', () => {
    it('generate-identity (task import-summary)', async () => {
        const { POST } = await import('@/app/api/generate-identity/route');
        h.answer = '{"logline":"A boy runs.","narrative":"He runs far."}';
        const res = await POST(post('/api/generate-identity', { screenplay: 'INT. ROOM - DAY', ...KEYS }));
        expect(await res.json()).toEqual({ logline: 'A boy runs.', narrative: 'He runs far.' });
        expect(h.calls).toHaveLength(1);
        expect(h.text).toEqual([expect.objectContaining({ task: 'import-summary', success: true })]);
    });

    it('condense-screenplay (task condense-screenplay)', async () => {
        const { POST } = await import('@/app/api/condense-screenplay/route');
        h.answer = 'INT. ROOM - DAY\nShorter.';
        const res = await POST(post('/api/condense-screenplay', { screenplay: 'INT. ROOM - DAY\nLong.', targetDurationSeconds: 60, pacing: 'fast', title: 'T', ...KEYS }));
        expect((await res.json()).screenplay).toBe('INT. ROOM - DAY\nShorter.');
        expect(h.text).toEqual([expect.objectContaining({ task: 'condense-screenplay', success: true })]);
    });

    it('check-vision (task vision-analyzer)', async () => {
        const { POST } = await import('@/app/api/check-vision/route');
        h.answer = '{"issues":[],"summary":"ok"}';
        const res = await POST(post('/api/check-vision', { concept: { title: 'T', script: 'A story.' }, shots: [], ...KEYS }));
        expect(res.status).toBe(200);
        expect(h.text).toEqual([expect.objectContaining({ task: 'vision-analyzer', success: true })]);
    });

    it('enrich-story (task enricher)', async () => {
        const { POST } = await import('@/app/api/enrich-story/route');
        h.answer = '{"logline":"L","scenes":[]}';
        const res = await POST(post('/api/enrich-story', { concept: { title: 'T', script: 'A story.' }, ...KEYS }));
        expect(res.status).toBe(200);
        expect(h.text).toEqual([expect.objectContaining({ task: 'enricher', success: true })]);
    });
});

describe('Recreate sends the shape + the engine\'s top size', () => {
    const bodies: Array<Record<string, any>> = [];
    beforeEach(() => {
        bodies.length = 0;
        vi.stubGlobal('Image', class { naturalWidth = 1280; naturalHeight = 720; onload?: () => void; set src(_v: string) { queueMicrotask(() => this.onload?.()); } });
        vi.stubGlobal('fetch', vi.fn(async (_u: string, init: RequestInit) => {
            bodies.push(JSON.parse(String(init.body)));
            return { ok: true, status: 200, json: async () => ({ outputBase64: 'QUJD' }) } as Response;
        }));
    });
    afterEach(() => { vi.unstubAllGlobals(); });

    it('no shape asked → the source\'s own shape; size = defaultPictureResolution(engine) (the size the other actions send)', async () => {
        vi.doMock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({}) }));
        const { recreatePicture } = await import('@/lib/image-tools/picture-actions');
        const { defaultPictureResolution } = await import('@/lib/image-tools/picture-cell');
        const engine = { providerId: 'nano-banana', modelId: 'gemini-3.1-flash-image', name: 'Nano Banana 2' } as never;
        await recreatePicture({ source: 'data:image/png;base64,iVBORw0KGgo=', instruction: 'make it night', engine });
        expect(bodies[0].request.aspectRatio).toBe('16:9');
        expect(bodies[0].request.resolution).toBe(defaultPictureResolution(engine));
        expect(bodies[0].request.resolution).toBeTruthy();
    });
});

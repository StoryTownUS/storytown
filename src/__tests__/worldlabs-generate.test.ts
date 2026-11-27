/* ═══════════════════════════════════════════════════════════════
   t_90080b0e — World Labs Marble call through the Studio Bridge manifest.
   Covers the route's wire shape (mocked fetch, NO real network):
     - single image → world_prompt.type 'image'
     - 2+ images   → world_prompt.type 'multi-image' with azimuths
     - blob: URLs rejected loudly
     - world_id parsed (NOT id); /world/<id> page URL
     - full ready payload (spzUrls/collider/pano/scale/credits)
     - resume paths do NOT POST /worlds:generate again (no re-bill)
     - World Labs errors reach the caller as errors (never a green success)
   Also covers the manifest's pure helpers + checkWorldLabsKey.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import {
    buildWorldLabsPrompt,
    parseWorldLabsWorld,
    pickWorldLabsSpzUrl,
    worldLabsPageUrl,
    checkWorldLabsKey,
    worldLabsManifest,
    WORLDLABS_BASE,
} from '@/lib/studio-bridge';
import { POST } from '@/app/api/worldlabs-generate/route';

// ── A tiny fetch router keyed by URL+method so every case is deterministic ──
interface Call { url: string; method: string; body?: unknown; headers: Record<string, string>; }

function installFetch(handler: (call: Call) => { status?: number; json?: unknown; text?: string }) {
    const calls: Call[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = (init?.method || 'GET').toUpperCase();
        let body: unknown;
        if (typeof init?.body === 'string') {
            try { body = JSON.parse(init.body); } catch { body = init.body; }
        }
        const headers = (init?.headers as Record<string, string>) || {};
        const call: Call = { url, method, body, headers };
        calls.push(call);
        const out = handler(call);
        const status = out.status ?? 200;
        return {
            ok: status >= 200 && status < 300,
            status,
            json: async () => out.json ?? {},
            text: async () => out.text ?? JSON.stringify(out.json ?? {}),
        } as unknown as Response;
    }));
    return calls;
}

function mkReq(body: unknown): NextRequest {
    return new NextRequest('http://localhost/api/worldlabs-generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
}

const READY_WORLD = {
    world_id: 'f4956053-277f-4fac-82bb-7ca7328ab71f',
    world_marble_url: 'https://marble.worldlabs.ai/world/f4956053-277f-4fac-82bb-7ca7328ab71f',
    assets: {
        caption: 'A 1950s diner interior',
        thumbnail_url: 'https://cdn.example.com/thumb.jpg',
        splats: {
            spz_urls: {
                '500k': 'https://cdn.example.com/world-500k.spz',
                '100k': 'https://cdn.example.com/world-100k.spz',
                full_res: 'https://cdn.example.com/world-full.spz',
            },
            semantics_metadata: { metric_scale_factor: 1.6333, ground_plane_offset: 1.3871 },
        },
        mesh: { collider_mesh_url: 'https://cdn.example.com/collider.glb' },
        imagery: { pano_url: 'https://cdn.example.com/pano.png' },
    },
};

const DATA_A = 'data:image/jpeg;base64,AAAA';
const DATA_B = 'data:image/jpeg;base64,BBBB';

afterEach(() => vi.unstubAllGlobals());
beforeEach(() => vi.clearAllMocks());

// ─── Pure helpers ───

describe('world-labs manifest — pure wire helpers', () => {
    it('builds a single-image prompt (type "image")', () => {
        const wp = buildWorldLabsPrompt([{ azimuth: 0, dataUrl: DATA_A }], 'a diner') as Record<string, unknown>;
        expect(wp.type).toBe('image');
        expect(wp.image_prompt).toEqual({ source: 'data_base64', data_base64: 'AAAA', extension: 'jpg' });
        expect(wp.text_prompt).toBe('a diner');
    });

    it('builds a multi-image prompt (type "multi-image") with azimuths', () => {
        const wp = buildWorldLabsPrompt(
            [{ azimuth: 0, dataUrl: DATA_A }, { azimuth: 180, dataUrl: DATA_B }],
            'a diner',
        ) as Record<string, unknown>;
        expect(wp.type).toBe('multi-image');
        const arr = wp.multi_image_prompt as Array<{ azimuth: number; content: Record<string, unknown> }>;
        expect(arr).toHaveLength(2);
        expect(arr[0].azimuth).toBe(0);
        expect(arr[1].azimuth).toBe(180);
        expect(arr[0].content).toEqual({ source: 'data_base64', data_base64: 'AAAA', extension: 'jpg' });
    });

    it('rejects a blob: URL loudly', () => {
        expect(() => buildWorldLabsPrompt([{ azimuth: 0, dataUrl: 'blob:http://x/y' }])).toThrow(/blob:/);
    });

    it('rejects more than 4 photos loudly', () => {
        const five = Array.from({ length: 5 }, (_, i) => ({ azimuth: i, dataUrl: DATA_A }));
        expect(() => buildWorldLabsPrompt(five)).toThrow(/at most 4/);
    });

    it('parses world_id (NOT id) and every asset field', () => {
        const w = parseWorldLabsWorld(READY_WORLD);
        expect(w.world_id).toBe(READY_WORLD.world_id);
        expect(w.spz_urls?.['500k']).toBe('https://cdn.example.com/world-500k.spz');
        expect(w.collider_mesh_url).toBe('https://cdn.example.com/collider.glb');
        expect(w.pano_url).toBe('https://cdn.example.com/pano.png');
        expect(w.metric_scale_factor).toBeCloseTo(1.6333);
        expect(w.ground_plane_offset).toBeCloseTo(1.3871);
        expect(w.caption).toBe('A 1950s diner interior');
    });

    it('throws loudly when the world response has no world_id', () => {
        expect(() => parseWorldLabsWorld({ world_marble_url: 'x' })).toThrow(/world_id/);
    });

    it('prefers the 500k splat for the viewer', () => {
        expect(pickWorldLabsSpzUrl(READY_WORLD.assets.splats.spz_urls)).toBe('https://cdn.example.com/world-500k.spz');
    });

    it('builds the singular /world/<id> page URL', () => {
        expect(worldLabsPageUrl('abc')).toBe('https://marble.worldlabs.ai/world/abc');
    });

    it('exposes a registered, wire-verified 3d-world manifest', () => {
        expect(worldLabsManifest.id).toBe('world-labs');
        expect(worldLabsManifest.capabilities).toContain('3d-world');
        expect(worldLabsManifest.wireVerified).toBe(true);
        expect(worldLabsManifest.auth.clientField).toBe('worldlabsKey');
        expect(worldLabsManifest.auth.envVar).toBe('WORLDLABS_API_KEY');
    });
});

// ─── checkWorldLabsKey ───

describe('checkWorldLabsKey', () => {
    it('returns ok + remainingCredits on a good key', async () => {
        installFetch(call => {
            expect(call.url).toBe(`${WORLDLABS_BASE}/credits`);
            return { json: { remaining_credits: 13160 } };
        });
        const res = await checkWorldLabsKey('a-real-key-123');
        expect(res).toEqual({ ok: true, remainingCredits: 13160 });
    });

    it('returns a loud failure on 401 — never a silent ok', async () => {
        installFetch(() => ({ status: 401, text: 'unauthorized' }));
        const res = await checkWorldLabsKey('bad-key-00000');
        expect(res.ok).toBe(false);
        expect(res.reason).toMatch(/rejected this key/i);
    });

    it('reports a too-short key without any network call', async () => {
        const calls = installFetch(() => ({ json: {} }));
        const res = await checkWorldLabsKey('abc');
        expect(res.ok).toBe(false);
        expect(calls).toHaveLength(0);
    });
});

// ─── Route: fresh single-image generation ───

describe('POST /api/worldlabs-generate — single image', () => {
    it('sends type "image" and returns the FULL ready payload', async () => {
        const calls = installFetch(call => {
            if (call.url.endsWith('/credits')) return { json: { remaining_credits: 14760 } };
            if (call.url.endsWith('/worlds:generate')) return { json: { operation_id: 'op-1', done: false } };
            if (call.url.includes('/operations/op-1')) return { json: { operation_id: 'op-1', done: true, response: { world_id: READY_WORLD.world_id } } };
            if (call.url.includes(`/worlds/${READY_WORLD.world_id}`)) return { json: READY_WORLD };
            throw new Error(`unexpected ${call.url}`);
        });

        const res = await POST(mkReq({ locationId: 'loc-1', prompt: 'a diner', imageUrl: DATA_A, worldlabsKey: 'k-12345678' }));
        const json = await res.json();

        expect(res.status).toBe(200);
        expect(json.worldStatus).toBe('ready');
        expect(json.worldId).toBe(READY_WORLD.world_id);
        expect(json.worldUrl).toBe(READY_WORLD.world_marble_url);
        // Full result set
        expect(json.spzUrls).toEqual(READY_WORLD.assets.splats.spz_urls);
        expect(json.colliderUrl).toBe('https://cdn.example.com/collider.glb');
        expect(json.panoUrl).toBe('https://cdn.example.com/pano.png');
        expect(json.metricScaleFactor).toBeCloseTo(1.6333);
        expect(json.groundPlaneOffset).toBeCloseTo(1.3871);
        expect(json.caption).toBe('A 1950s diner interior');
        expect(json.model).toBe('marble-1.1');
        // Credits: before read first, after read on completion
        expect(json.creditsBefore).toBe(14760);
        expect(json.creditsAfter).toBe(14760);

        // Wire shape: single image → type 'image'
        const gen = calls.find(c => c.url.endsWith('/worlds:generate'));
        expect(gen).toBeDefined();
        const wp = (gen!.body as { world_prompt: Record<string, unknown> }).world_prompt;
        expect(wp.type).toBe('image');
        expect(gen!.headers['WLT-Api-Key']).toBe('k-12345678');
    });
});

// ─── Route: multi-image generation ───

describe('POST /api/worldlabs-generate — multi image with directions', () => {
    it('sends type "multi-image" with one entry per photo+azimuth', async () => {
        const calls = installFetch(call => {
            if (call.url.endsWith('/credits')) return { json: { remaining_credits: 13160 } };
            if (call.url.endsWith('/worlds:generate')) return { json: { operation_id: 'op-2', done: false } };
            if (call.url.includes('/operations/op-2')) return { json: { operation_id: 'op-2', done: true, response: { world_id: READY_WORLD.world_id } } };
            if (call.url.includes(`/worlds/${READY_WORLD.world_id}`)) return { json: READY_WORLD };
            throw new Error(`unexpected ${call.url}`);
        });

        const res = await POST(mkReq({
            locationId: 'loc-2',
            prompt: 'Rosie\u2019s Diner',
            images: [
                { azimuth: 0, dataUrl: DATA_A },
                { azimuth: 180, dataUrl: DATA_B },
            ],
            worldlabsKey: 'k-12345678',
        }));
        expect(res.status).toBe(200);

        const gen = calls.find(c => c.url.endsWith('/worlds:generate'))!;
        const wp = (gen.body as { world_prompt: Record<string, unknown> }).world_prompt;
        expect(wp.type).toBe('multi-image');
        const arr = wp.multi_image_prompt as Array<{ azimuth: number }>;
        expect(arr.map(e => e.azimuth)).toEqual([0, 180]);
    });

    it('rejects a blob: URL loudly (400), never a green success', async () => {
        installFetch(() => ({ json: {} }));
        const res = await POST(mkReq({
            locationId: 'loc-3',
            images: [{ azimuth: 0, dataUrl: 'blob:http://localhost/deadbeef' }],
            worldlabsKey: 'k-12345678',
        }));
        expect(res.status).toBe(400);
        const json = await res.json();
        expect(json.error).toMatch(/blob:/);
    });
});

// ─── Route: resume paths never re-bill ───

describe('POST /api/worldlabs-generate — resume paths (no re-bill)', () => {
    it('worldId resume fetches the world and NEVER POSTs /worlds:generate', async () => {
        const calls = installFetch(call => {
            if (call.url.includes(`/worlds/${READY_WORLD.world_id}`)) return { json: READY_WORLD };
            throw new Error(`unexpected ${call.url}`);
        });

        const res = await POST(mkReq({ locationId: 'loc-1', worldId: READY_WORLD.world_id, worldlabsKey: 'k-12345678' }));
        const json = await res.json();

        expect(res.status).toBe(200);
        expect(json.worldStatus).toBe('ready');
        expect(calls.some(c => c.url.endsWith('/worlds:generate'))).toBe(false);
        expect(calls.some(c => c.url.endsWith('/credits'))).toBe(false); // resume doesn't spend
    });

    it('operationId resume polls the SAME operation and NEVER POSTs /worlds:generate', async () => {
        const calls = installFetch(call => {
            if (call.url.includes('/operations/op-9')) return { json: { operation_id: 'op-9', done: true, response: { world_id: READY_WORLD.world_id } } };
            if (call.url.includes(`/worlds/${READY_WORLD.world_id}`)) return { json: READY_WORLD };
            if (call.url.endsWith('/credits')) return { json: { remaining_credits: 13000 } };
            throw new Error(`unexpected ${call.url}`);
        });

        const res = await POST(mkReq({ locationId: 'loc-1', operationId: 'op-9', worldlabsKey: 'k-12345678' }));
        expect(res.status).toBe(200);
        expect(calls.some(c => c.url.endsWith('/worlds:generate'))).toBe(false);
    });

    it('submitOnly (t_b58d8805) returns the operationId at once (202 pending) and never polls', async () => {
        const calls = installFetch(call => {
            if (call.url.endsWith('/credits')) return { json: { remaining_credits: 14760 } };
            if (call.url.endsWith('/worlds:generate')) return { json: { operation_id: 'op-7', done: false } };
            throw new Error(`unexpected ${call.url}`);
        });
        const res = await POST(mkReq({ locationId: 'loc-1', images: [{ azimuth: 0, dataUrl: DATA_A }], worldlabsKey: 'k-12345678', submitOnly: true }));
        const json = await res.json();
        expect(res.status).toBe(202);
        expect(json).toMatchObject({ operationId: 'op-7', worldStatus: 'pending', creditsBefore: 14760 });
        expect(calls.some(c => c.url.includes('/operations/'))).toBe(false);
    });
});

// ─── Route: errors stay errors ───

describe('POST /api/worldlabs-generate — loud errors', () => {
    it('a World Labs generate failure is NOT reported as success', async () => {
        installFetch(call => {
            if (call.url.endsWith('/credits')) return { json: { remaining_credits: 14760 } };
            if (call.url.endsWith('/worlds:generate')) return { status: 402, text: 'insufficient credits' };
            throw new Error(`unexpected ${call.url}`);
        });
        const res = await POST(mkReq({ locationId: 'loc-1', imageUrl: DATA_A, worldlabsKey: 'k-12345678' }));
        expect(res.status).toBe(402);
        const json = await res.json();
        expect(json.error).toMatch(/rejected request/i);
        expect(json.worldStatus).toBeUndefined();
    });

    it('a failed operation surfaces worldStatus "failed" with the provider message', async () => {
        installFetch(call => {
            if (call.url.endsWith('/credits')) return { json: { remaining_credits: 14760 } };
            if (call.url.endsWith('/worlds:generate')) return { json: { operation_id: 'op-f', done: false } };
            if (call.url.includes('/operations/op-f')) return { json: { operation_id: 'op-f', done: true, error: { message: 'room too large' } } };
            throw new Error(`unexpected ${call.url}`);
        });
        const res = await POST(mkReq({ locationId: 'loc-1', imageUrl: DATA_A, worldlabsKey: 'k-12345678' }));
        expect(res.status).toBe(500);
        const json = await res.json();
        expect(json.worldStatus).toBe('failed');
        expect(json.error).toBe('room too large');
    });

    it('missing key is a loud 401', async () => {
        installFetch(() => ({ json: {} }));
        const res = await POST(mkReq({ locationId: 'loc-1', imageUrl: DATA_A }));
        expect(res.status).toBe(401);
    });
});

// ─── Route: optional room description (t_0bab6b4b) ───

describe('POST /api/worldlabs-generate — optional room description', () => {
    it('sends textPrompt as world_prompt.text_prompt next to the image prompt', async () => {
        const calls = installFetch(call => {
            if (call.url.endsWith('/credits')) return { json: { remaining_credits: 14760 } };
            if (call.url.endsWith('/worlds:generate')) return { json: { operation_id: 'op-t', done: false } };
            if (call.url.includes('/operations/op-t')) return { json: { operation_id: 'op-t', done: true, response: { world_id: READY_WORLD.world_id } } };
            if (call.url.includes(`/worlds/${READY_WORLD.world_id}`)) return { json: READY_WORLD };
            throw new Error(`unexpected ${call.url}`);
        });

        const res = await POST(mkReq({
            locationId: 'loc-t', textPrompt: '  a warm 1950s diner, checkerboard floor  ',
            imageUrl: DATA_A, worldlabsKey: 'k-12345678',
        }));
        expect(res.status).toBe(200);

        const gen = calls.find(c => c.url.endsWith('/worlds:generate'))!;
        const wp = (gen.body as { world_prompt: Record<string, unknown> }).world_prompt;
        expect(wp.type).toBe('image');
        expect(wp.text_prompt).toBe('a warm 1950s diner, checkerboard floor'); // trimmed
    });

    it('omits text_prompt when no description is given', async () => {
        const calls = installFetch(call => {
            if (call.url.endsWith('/credits')) return { json: { remaining_credits: 14760 } };
            if (call.url.endsWith('/worlds:generate')) return { json: { operation_id: 'op-n', done: false } };
            if (call.url.includes('/operations/op-n')) return { json: { operation_id: 'op-n', done: true, response: { world_id: READY_WORLD.world_id } } };
            if (call.url.includes(`/worlds/${READY_WORLD.world_id}`)) return { json: READY_WORLD };
            throw new Error(`unexpected ${call.url}`);
        });

        const res = await POST(mkReq({ locationId: 'loc-n', imageUrl: DATA_A, worldlabsKey: 'k-12345678' }));
        expect(res.status).toBe(200);

        const gen = calls.find(c => c.url.endsWith('/worlds:generate'))!;
        const wp = (gen.body as { world_prompt: Record<string, unknown> }).world_prompt;
        expect(wp.type).toBe('image');
        expect('text_prompt' in wp).toBe(false);
    });

    it('a description over 2,000 chars is a loud 400 (never billed)', async () => {
        const calls = installFetch(() => ({ json: {} }));
        const res = await POST(mkReq({
            locationId: 'loc-t', textPrompt: 'x'.repeat(2001), imageUrl: DATA_A, worldlabsKey: 'k-12345678',
        }));
        expect(res.status).toBe(400);
        const json = await res.json();
        expect(json.error).toMatch(/too long/i);
        expect(calls.some(c => c.url.endsWith('/worlds:generate'))).toBe(false);
    });

    it('a resume-finish reports credits from the operation cost.total_credits', async () => {
        installFetch(call => {
            if (call.url.includes('/operations/op-r')) {
                return { json: { operation_id: 'op-r', done: true, cost: { total_credits: 1580 }, response: { world_id: READY_WORLD.world_id } } };
            }
            if (call.url.includes(`/worlds/${READY_WORLD.world_id}`)) return { json: READY_WORLD };
            if (call.url.endsWith('/credits')) return { json: { remaining_credits: 13000 } };
            throw new Error(`unexpected ${call.url}`);
        });

        const res = await POST(mkReq({ locationId: 'loc-r', operationId: 'op-r', worldlabsKey: 'k-12345678' }));
        expect(res.status).toBe(200);
        const json = await res.json();
        expect(json.worldStatus).toBe('ready');
        // creditsBefore is unknown on a resume call → use the operation's own spend.
        expect(json.creditsBefore).toBeUndefined();
        expect(json.creditsUsed).toBe(1580);
    });
});

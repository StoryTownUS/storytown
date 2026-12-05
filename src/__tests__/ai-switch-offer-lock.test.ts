/* ai-switch-offer (owner GO 2026-11-29): every AI task offers "switch to another AI" when its AI runs out of credit,
   the way the AD does — through the ONE switch (studio-bridge/credit-switch.ts routeWithCreditSwitch), never a twin.
   Pins, on the REAL routes (only the wire calls mocked: the Bridge's executeManifest + route()):
   1. A NAMED brain out of credits → 402 + the plain line + offers (= the brains the keys reach); no switch, one call.
   2. Brain: Auto out of credits → the next brain the keys reach answers; it was asked second (the switch line is said).
   3. Grep lock: every LLM route in docs/ai/credit-switch-doors.md answers with the switch's words; no route has its
      own out-of-credits loop; generateText itself goes through routeWithCreditSwitch.
   4. BYOK: /api/providers + /api/capabilities "available" = the user's key bag, never process.env.
   No network, no real keys. */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const h = vi.hoisted(() => ({ calls: [] as string[], dead: new Set<string>(), firstDies: false }));

vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after: () => undefined }));
vi.mock('@/lib/usage-recorder', () => ({ recordTextUsage: () => undefined, recordUsageToSupabase: async () => undefined }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ 'content-type': 'application/json' }) }));
vi.mock('@/lib/studio-bridge/routing', async (orig) => {
    const actual = await orig<typeof import('@/lib/studio-bridge/routing')>();
    const fake = (door: string, req: { model?: string }) => {
        h.calls.push(door);
        if (h.dead.has(door) || (h.firstDies && h.calls.length === 1)) throw new actual.AllProvidersFailedError('llm-chat', [`${door}: OpenAI error (429): You have no credits remaining`], { category: 'insufficient_credits', retryable: false });
        return { provider: door, cost: 0.001, metadata: { text: '{"ok":true}', model: req.model, finishReason: 'stop' } };
    };
    return {
        ...actual,
        executeManifest: async (m: { id: string }, req: { model?: string }) => fake(m.id, req),
        route: async (req: { model?: string }, _bag: unknown, opts?: { preferredProvider?: string }) => fake(opts?.preferredProvider ?? '?', req),
    };
});
vi.mock('@/lib/studio-bridge', async (orig) => {
    const actual = await orig<typeof import('@/lib/studio-bridge')>();
    const routing = await import('@/lib/studio-bridge/routing');
    return { ...actual, route: routing.route };
});

import { NextRequest } from 'next/server';
import { _forgetDeadDoorsForTests } from '@/lib/studio-bridge/credit-switch';
import { buildGenerationPayload } from '@/lib/build-generation-payload';

const both = { openaiKey: 'sk-test-not-real', anthropicKey: 'sk-ant-test-not-real' };
const PIC = 'data:image/jpeg;base64,/9j/AAAA';
const concept = { id: 1, title: 'T', logline: 'L', script: 'S', shots: [] };

/** Each door: its route module + the smallest body that passes its own checks. */
const DOORS: Array<{ name: string; load: () => Promise<{ POST: (r: NextRequest) => Promise<Response> }>; body: Record<string, unknown> }> = [
    { name: 'analyze-location-image', load: () => import('@/app/api/analyze-location-image/route'), body: { imageBase64: PIC, locationName: 'Café' } },
    { name: 'analyze-photos', load: () => import('@/app/api/analyze-photos/route'), body: { photos: [{ id: 'p1', base64: PIC, mimeType: 'image/jpeg' }] } },
    { name: 'analyze-vision', load: () => import('@/app/api/analyze-vision/route'), body: { vision: 'a quiet town' } },
    { name: 'classify-content', load: () => import('@/app/api/classify-content/route'), body: { content: 'a scene idea' } },
    { name: 'extract-bibles', load: () => import('@/app/api/extract-bibles/route'), body: { concept } },
    { name: 'extract-entities-v2', load: () => import('@/app/api/extract-entities-v2/route'), body: { entityName: 'Leo', entityKind: 'character', entityBeats: ['Leo runs.'], register: 'faithful', storyContext: { logline: 'L' } } },
    { name: 'generate-logline', load: () => import('@/app/api/generate-logline/route'), body: { screenplay: 'INT. CAFE - DAY\n\nLeo waits for a call that never comes, then walks out into the rain.' } },
    { name: 'generate-screenplay', load: () => import('@/app/api/generate-screenplay/route'), body: { concept, config: { durationSeconds: 60 } } },
    { name: 'generate-vo', load: () => import('@/app/api/generate-vo/route'), body: { concept, contentType: 'documentary', language: 'en' } },
    { name: 'generate', load: () => import('@/app/api/generate/route'), body: { ...buildGenerationPayload({ id: 'p', name: 'T', storyVision: 'a town fair' } as never) } },
    { name: 'redigest-scenes', load: () => import('@/app/api/redigest-scenes/route'), body: { screenplayText: 'INT. CAFE - DAY\n\nLeo waits.', title: 'T' } },
    { name: 'montage-breakdown', load: () => import('@/app/api/montage-breakdown/route'), body: { title: 'T', paragraph: 'Leo runs. Leo falls.' } },
    { name: 'condense-screenplay', load: () => import('@/app/api/condense-screenplay/route'), body: { screenplay: 'INT. CAFE - DAY\n\nLeo waits.', targetDurationSeconds: 30, pacing: 'moderate', title: 'T' } },
    { name: 'extract-individuals', load: () => import('@/app/api/bible/extract-individuals/route'), body: { imageUrl: PIC, groupName: 'Band', falKey: 'fal-test-not-real' } },
];

const post = (name: string, body: Record<string, unknown>) => new NextRequest(`http://localhost/api/${name}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});

beforeEach(() => { h.calls = []; h.dead = new Set(['openai-llm']); h.firstDies = false; _forgetDeadDoorsForTests(); });

describe('1. a NAMED brain out of credits → the plain line + [Use X] offers, no switch', () => {
    for (const d of DOORS) {
        it(d.name, async () => {
            const { POST } = await d.load();
            const res = await POST(post(d.name, { ...d.body, llmKeys: { ...both, ...(d.body.falKey ? { falKey: d.body.falKey } : {}) }, brain: 'openai:gpt-5.5' }));
            const j = await res.json();
            expect(res.status, JSON.stringify(j)).toBe(402);
            expect(j.error).toMatch(/OpenAI says your credits ran out\. Use .+ \(Anthropic\) instead\?/);
            expect(j.offers.map((o: { maker: string }) => o.maker)).toContain('Anthropic');
            expect(j.fix?.reason).toBe('credits');
            expect(h.calls).toEqual(['openai-llm']);
        });
    }
});

describe('2. Brain: Auto out of credits → the next brain the keys reach answers (no 402)', () => {
    for (const d of DOORS) {
        it(d.name, async () => {
            const { POST } = await d.load();
            h.dead = new Set(); h.firstDies = true; // whichever brain Auto asks first is the empty one
            const res = await POST(post(d.name, { ...d.body, llmKeys: both }));
            expect(res.status, JSON.stringify(await res.clone().json())).not.toBe(402);
            expect(h.calls.length).toBeGreaterThanOrEqual(2);
            expect(h.calls[1]).not.toBe(h.calls[0]);
        });
    }
    it('the answer names the AI that ran (generate-logline + generateText itself)', async () => {
        const { generateText } = await import('@/lib/llm/llmClient');
        const r = await generateText({ prompt: 'x', task: 'logline', llmKeys: both });
        expect(r.switched).toMatch(/^OpenAI is out of credits — using .+ via Anthropic now$/);
        expect(r._usage?.provider).toBe('anthropic');
    });
    it('no other key → the plain line says what to do, no offer', async () => {
        const { POST } = await import('@/app/api/generate-logline/route');
        const res = await POST(post('generate-logline', { ...DOORS[6].body, llmKeys: { openaiKey: both.openaiKey }, brain: 'openai:gpt-5.5' }));
        const j = await res.json();
        expect(res.status).toBe(402);
        expect(j.offers).toEqual([]);
        expect(j.error).toMatch(/none of your other keys can do this\. Add a key in Settings → AI keys\./);
    });
});

describe('the picture doors that pick their own seer (continuity-check, read-set-room)', () => {
    const pics = [{ label: 'a', dataUrl: PIC }, { label: 'b', dataUrl: PIC }];
    it('continuity: the picked brain never switches (402 + offers); Auto moves on and says which', async () => {
        const { POST } = await import('@/app/api/continuity-check/route');
        const named = await POST(post('continuity-check', { mode: 'bible', pictures: pics, llmKeys: both, pickedProvider: 'openai' }));
        expect(named.status).toBe(402);
        expect((await named.json()).offers.map((o: { maker: string }) => o.maker)).toEqual(['Anthropic']);
        expect(h.calls).toEqual(['openai-llm']);
        h.calls = []; _forgetDeadDoorsForTests();
        const auto = await POST(post('continuity-check', { mode: 'bible', pictures: pics, llmKeys: { ...both, googleKey: undefined } }));
        const j = await auto.json();
        expect(h.calls).toContain('anthropic-llm');
        expect(j.switched).toMatch(/OpenAI is out of credits — using .+ via Anthropic now/);
    });
    it('read-set-room (always Auto) moves on to the next key that can see pictures', async () => {
        const { POST } = await import('@/app/api/read-set-room/route');
        await POST(post('read-set-room', { panorama: PIC, heightMap: PIC, room: { w: 5, d: 5, camX: 1, camY: 1 }, llmKeys: both }));
        expect(h.calls.slice(0, 2)).toEqual(['openai-llm', 'anthropic-llm']);
    });
});

/* ── 3. Grep lock ── */
const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : f === 'route.ts' ? [p] : [];
});
const INVENTORY = readFileSync('docs/ai/credit-switch-doors.md', 'utf8');

describe('3. every LLM route goes through the ONE switch', () => {
    const routes = walk('src/app/api').filter((p) => /\b(generateText|bridgeText|routeWithCreditSwitch)\s*\(/.test(readFileSync(p, 'utf8')));
    it('finds the LLM routes', () => { expect(routes.length).toBeGreaterThan(15); });
    for (const p of routes) {
        const rel = p.replace(/^src\/app\/api\//, '/api/').replace(/\/route\.ts$/, '');
        it(`${rel} is in the inventory and answers with the switch's words`, () => {
            expect(INVENTORY, `add ${rel} to docs/ai/credit-switch-doors.md`).toContain(`\`${rel}\``);
            const src = readFileSync(p, 'utf8');
            expect(src, `${rel}: its catch must ask aiSwitchFailure / bridgeTextFailure (or stream the switch's own line)`).toMatch(/aiSwitchFailure|bridgeTextFailure|err\.said|said:|OutOfCreditsError/);
        });
    }
    it('no route keeps its own out-of-credits loop (isOutOfCredits lives in the switch)', () => {
        const own = walk('src/app/api').filter((p) => /isOutOfCredits\s*\(/.test(readFileSync(p, 'utf8')));
        expect(own).toEqual([]);
    });
    it('generateText itself goes through routeWithCreditSwitch', () => {
        expect(readFileSync('src/lib/llm/llmClient.ts', 'utf8')).toMatch(/routeWithCreditSwitch\(\{/);
    });
});

/* ── 4. BYOK availability ── */
describe('4. "available" = the user\'s key bag, never the server\'s env', () => {
    it('getAvailableProviders / getCapabilityStatus ignore process.env', async () => {
        process.env.FAL_KEY = 'server-key';
        process.env.OPENAI_API_KEY = 'server-key';
        try {
            const { getAvailableProviders, getCapabilityStatus } = await import('@/lib/providers');
            expect(getAvailableProviders().filter((p) => p.available)).toEqual([]);
            expect(getAvailableProviders({ FAL_KEY: 'mine' }).filter((p) => p.available).map((p) => p.envKey)).toEqual(['FAL_KEY']);
            expect(Object.values(getCapabilityStatus()).some((s) => s.available)).toBe(false);
            expect(getCapabilityStatus({ OPENAI_API_KEY: 'mine' }).voice.providers).toEqual(['OPENAI_API_KEY']);
        } finally {
            delete process.env.FAL_KEY;
            delete process.env.OPENAI_API_KEY;
        }
    });
    it('no process.env read in the availability helpers', () => {
        const src = readFileSync('src/lib/providers/index.ts', 'utf8');
        for (const fn of ['getAvailableProviders', 'getCapabilityStatus']) {
            const body = src.slice(src.indexOf(`export function ${fn}`)).split(/\n}\n/)[0];
            expect(body, fn).not.toMatch(/process\.env/);
        }
    });
});

/* ═══════════════════════════════════════════════════════════════
   AD price tool — lookUpPrice (t_7c835022, 2026-10-23)

   A plain LOOKUP, not RAG: the AD never memorises prices, it ASKS the
   app through the SAME sources the app uses.

     - pre-run estimate → the ONE audio/video price tables + the audio
       router's OWN selection (`bestAudioProviderFor`).
     - real history     → the ONE usage ledger (`@/hooks/usage-events`),
       the SAME data Settings → Usage shows.

   Case law proved here:
     - a KNOWN model prices from its table (ElevenLabs Music → $0.60/min-up).
     - "best available" + a job prices the engine the keys WOULD pick.
     - an UNKNOWN model answers "unknown" honestly — never an invented number.
     - the history summary reads the last real costs for the model.
     - it is REVERSIBLE (read-only, no ask-first) and registered.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi, beforeEach } from 'vitest';

/** The ledger the tool reads — a stand-in for the user's Usage history. */
const ledger = vi.hoisted(() => ({ events: [] as unknown[], broken: false }));

vi.mock('@/hooks/usage-events', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/hooks/usage-events')>();
    return {
        ...actual,
        loadUsageEvents: async () => {
            if (ledger.broken) throw new Error('ledger down');
            return ledger.events as Awaited<ReturnType<typeof actual.loadUsageEvents>>;
        },
    };
});

/** The user's key bag is read from the provider config (BYOK). */
let mockKeys: Record<string, string> = {};
// The browser asks /api/audio-provider-pick; in tests, answer with the router's OWN pick
// (the same function that route calls), so the priority + key-bag rule is still exercised.
vi.mock('@/lib/ai/audio-provider-pick-client', async () => {
    const { bestAudioProviderFor } = await import('@/lib/ai/audio-router');
    return {
        fetchBestAudioProvider: async (job: string) => {
            const { getProviderConfig } = await import('@/lib/providerStore');
            const { buildKeyBag } = await import('@/lib/ai/key-bag');
            return bestAudioProviderFor(job as never, buildKeyBag(getProviderConfig() as never));
        },
    };
});
vi.mock('@/lib/providerStore', () => ({
    getProviderConfig: () => ({ ...mockKeys }),
}));
// SOUND-GRID: the sound decider reads THIS browser's key fields (browser-truth); the node env has no window.
vi.mock('@/lib/studio-bridge/browser-truth', async (orig) => {
    const real = await orig<typeof import('@/lib/studio-bridge/browser-truth')>();
    const ctx = () => ({ keyBag: real.heldKeyFields(mockKeys), gpuReachable: false, today: '2026-11-11' });
    return { ...real, browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});

import { lookUpPrice } from '@/lib/assistant-director/ad-price-tool';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { getADTool, AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { internalTools } from '@/lib/assistant-director/ad-outside';

/** A real usage event, as the ledger stores it (the model name the run logged). */
const evt = (model: string, cost: number, provider = '') =>
    ({ model, provider, task: 'general', timestamp: Date.now(), estimatedCost: cost, projectId: 'p1' }) as never;

beforeEach(() => {
    ledger.events = [];
    ledger.broken = false;
    mockKeys = {};
});

describe('lookUpPrice — a named engine is priced by its pay card (H-RUN-88: one price path)', () => {
    it('ElevenLabs Music via fal + 10 s → the per-minute-up rule ($0.60, not $0), the card\'s line', async () => {
        mockKeys = { falKey: 'test-fal' };
        const res = await lookUpPrice.run({ model: 'ElevenLabs Music via fal', job: 'text-to-music', quantity: 10 });
        expect(res.ok).toBe(true);
        expect(String(res.message)).toMatch(/^ElevenLabs Music · fal · 10 s · \$0\.60/);
        expect(res.data).toMatchObject({ costUsd: 0.6, cellId: 'fal-elevenlabs-music|fal-ai/elevenlabs/music' });
    });

    it('a name that is two engines → the decider asks which (never a guess)', async () => {
        const res = await lookUpPrice.run({ model: 'ElevenLabs Music', job: 'text-to-music', quantity: 10 });
        expect(String(res.message)).toMatch(/is 2 engines: .*Say which one/);
        expect((res.data as { costUsd?: number }).costUsd).toBeUndefined();
    });

    it('OpenAI voice (model-names-docs): TTS-1 is deprecated → GPT-4o mini TTS, token-billed → no $ guessed, said why', async () => {
        mockKeys = { openaiKey: 'k-key' };
        const res = await lookUpPrice.run({ model: 'TTS-1 · OpenAI', job: 'text-to-speech', quantity: 1000 });
        expect((res.data as { costUsd?: number | null }).costUsd ?? null).toBeNull();
        expect(String(res.message)).toMatch(/GPT-4o mini TTS/);
        expect(String(res.message)).not.toMatch(/\$0\.015/);
    });

    it('a GPU engine the computer can\'t reach → the decider\'s refusal, no number', async () => {
        const res = await lookUpPrice.run({ model: 'ComfyUI', quantity: 10 });
        expect(res.ok).toBe(true);
        expect(res.data).toMatchObject({ unknown: true });
        expect(String(res.message)).not.toMatch(/\$\d/);
    });

    it('without a quantity it prices an example length and says so (no false $0)', async () => {
        mockKeys = { falKey: 'test-fal' };
        const res = await lookUpPrice.run({ model: 'SFX v3 via fal', job: 'text-to-sfx' }) // RETIRED-MODELS-SWAP: v2 → SFX v3;
        expect(res.ok).toBe(true);
        expect(String(res.message)).toMatch(/an example 5 s/);
    });
});

describe('lookUpPrice — "best available" prices the engine the KEYS would pick', () => {
    it('music with a FAL key → ElevenLabs Music priced for the quantity', async () => {
        mockKeys = { falKey: 'test-fal' };
        const res = await lookUpPrice.run({ model: 'best available', job: 'text-to-music', quantity: 10 });
        expect(res.ok).toBe(true);
        expect(res.data).toMatchObject({ model: 'best available', costUsd: 0.6 });
        expect(String(res.message)).toContain('ElevenLabs Music');
    });

    it('GRID-GAPS: music with ONLY a STABILITY key → Stable Audio 2.5 on Stability, $0.08 — named', async () => {
        mockKeys = { stabilityKey: 'test-stability' };
        const res = await lookUpPrice.run({ model: 'best available', job: 'text-to-music', quantity: 10 });
        expect(String(res.message)).toMatch(/^Stable Audio 2\.5 · Stability AI · 10 s · \$0\.08/);
        expect(res.data).toMatchObject({ cellId: 'stability-audio|stable-audio-2.5' });
    });

    it('SOUND-GRID: the quote names engine · provider · length · price and the cell (the pay card\'s)', async () => {
        mockKeys = { falKey: 'test-fal' };
        const res = await lookUpPrice.run({ model: 'best available', job: 'text-to-music', quantity: 10 });
        expect(String(res.message)).toMatch(/^ElevenLabs Music · fal · 10 s · \$0\.60/);
        expect(res.data).toMatchObject({ cellId: 'fal-elevenlabs-music|fal-ai/elevenlabs/music' });
    });

    it('a friendly job word ("music") still resolves to the audio job', async () => {
        mockKeys = { falKey: 'test-fal' };
        const res = await lookUpPrice.run({ model: 'best available', job: 'music', quantity: 10 });
        expect(res.data).toMatchObject({ costUsd: 0.6 });
    });

    it('no key for any engine → says so plainly (nothing would run), never a guess', async () => {
        mockKeys = {};
        const res = await lookUpPrice.run({ model: 'best available', job: 'text-to-music', quantity: 10 });
        expect(res.ok).toBe(true);
        expect(res.data).toMatchObject({ unknown: true });
        expect(String(res.message).toLowerCase()).toContain('nothing would run');
    });

    it('"best available" with no job refuses, naming what it needs', async () => {
        const res = await lookUpPrice.run({ model: 'best available' });
        expect(res.ok).toBe(false);
        expect(String(res.message)).toMatch(/kind of job/i);
    });
});

describe('lookUpPrice — an UNKNOWN model answers "unknown", never an invented number', () => {
    it('an unheard-of model → unknown, no costUsd', async () => {
        const res = await lookUpPrice.run({ model: 'Totally Made Up Model 9000', quantity: 10 });
        expect(res.ok).toBe(true);
        expect(res.data).toMatchObject({ unknown: true });
        expect((res.data as { costUsd?: number }).costUsd).toBeUndefined();
        expect(String(res.message).toLowerCase()).toContain('unknown');
    });

    it('a real engine no key reaches never fabricates a number', async () => {
        const res = await lookUpPrice.run({ model: 'ElevenLabs Sound Effects v2 via fal', job: 'text-to-sfx', quantity: 5 });
        expect(res.ok).toBe(true);
        expect(res.data).toMatchObject({ unknown: true });
        expect(String(res.message)).not.toMatch(/\$\d/);
    });
});

describe('lookUpPrice — the history summary reads the ONE usage ledger', () => {
    it('summarises the last real costs for that model', async () => {
        mockKeys = { falKey: 'test-fal' };
        ledger.events = [
            evt('fal-ai/elevenlabs/music', 0.6),
            evt('fal-ai/elevenlabs/music', 0.6),
            evt('fal-ai/elevenlabs/music', 0.6),
        ];
        const res = await lookUpPrice.run({ model: 'ElevenLabs Music via fal', quantity: 10 });
        expect(String(res.message)).toMatch(/last 3: \$0\.60, \$0\.60, \$0\.60/);
        expect(res.data).toMatchObject({ history: [0.6, 0.6, 0.6] });
    });

    it('no spend recorded yet → says so honestly (not "$0.00")', async () => {
        mockKeys = { falKey: 'test-fal' };
        ledger.events = [];
        const res = await lookUpPrice.run({ model: 'ElevenLabs Music via fal', quantity: 10 });
        expect(String(res.message)).toMatch(/no spend recorded/i);
    });

    it('an unreadable ledger is said loudly, never a silent "never spent"', async () => {
        mockKeys = { falKey: 'test-fal' };
        ledger.broken = true;
        const res = await lookUpPrice.run({ model: 'ElevenLabs Music via fal', quantity: 10 });
        expect(res.ok).toBe(true);
        expect(String(res.message).toLowerCase()).toContain('could not be read');
    });
});

describe('lookUpPrice — classification + registration', () => {
    it('is REVERSIBLE: the executor runs it WITHOUT ask-first approval', async () => {
        const out = await executeADTool({ tool: 'lookUpPrice', args: { model: 'ElevenLabs Music', quantity: 10 } });
        expect(out.status).toBe('done');
    });

    it('is a row in AD_TOOLS, reachable by id, and in the internal MCP listing (ungated)', () => {
        expect(getADTool('lookUpPrice')).toBe(lookUpPrice);
        expect(AD_TOOLS).toContain(lookUpPrice);
        const row = internalTools().find((t) => t.name === 'lookUpPrice');
        expect(row).toBeTruthy();
        expect(row!.asksFirst).toBe(false);
    });

    it('requires a model (refuses plainly when nothing is named)', async () => {
        const res = await lookUpPrice.run({});
        expect(res.ok).toBe(false);
    });
});

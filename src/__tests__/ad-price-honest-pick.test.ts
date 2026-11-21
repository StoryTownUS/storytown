/* AD price check — honest pick + honest names (live 2026-11-09, head dev).
   1. "best available" + text-to-image / text-to-video was refused ("tell me the kind of job") though the job was given.
   2. "Nano Banana Pro" priced Nano Banana 2.1 ($0.03) — findRoute matched a SHORTER name; real spend was $0.13.
   3. A list price 2x+ off the real spend must be said, never hidden.
   4. The AD ended its turn after failed steps with "correcting it… now" — no picture, no error (silent stall). */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const ledger = vi.hoisted(() => ({ events: [] as unknown[] }));
// MONEY-GRID: no keys in this test env — the grid gate itself is pinned in money-grid-guards.test.ts.
vi.mock('@/lib/studio-bridge/key-access', async (orig) => ({ ...(await orig<object>()), runGate: () => ({ allowed: true, truth: null, reason: '' }) }));
vi.mock('@/hooks/usage-events', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/hooks/usage-events')>();
    return { ...actual, loadUsageEvents: async () => ledger.events as never };
});

type Opt = { providerId: string; modelId: string; modelName: string; route: string; local: boolean; supportsMask: boolean };
const pick = vi.hoisted(() => ({ image: undefined as Opt | undefined, video: [] as unknown[] }));
vi.mock('@/components/image-editor-providers', () => ({ getEditorProviderOptions: () => (pick.image ? [pick.image] : []), resolveEnginePick: () => pick.image, missingKeyLine: () => 'needs a key' }));
vi.mock('@/lib/image-make', () => ({
    pickedImageEngine: () => pick.image,
    makePicture: async () => ({}),
    MakePictureError: class extends Error {},
}));
// VIDEO-GRID: the video decider reads the grid's truth for this browser — keys held = `truth.keys`.
const truth = vi.hoisted(() => ({ keys: [] as string[] }));
vi.mock('@/lib/studio-bridge/browser-truth', () => {
    const ctx = () => ({ keyBag: new Set(truth.keys), gpuReachable: false, today: '2026-11-11' });
    return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});
vi.mock('@/components/vpb/ltx/clip-ai', () => ({
    getClipToolAvailability: async () => ({ videoProviders: pick.video, video: new Set(), videoUpscale: false, lipsync: new Set() }),
    captureFrame: async () => null, animate: async () => ({}), probeMedia: async () => ({}), sliceAudioToWav: async () => null,
    keepResult: async () => ({}), loadTakeAsDataUri: async () => null, pickVideoProvider: () => null,
    pickReimagineProvider: () => ({ provider: null }), fitDuration: (_p: unknown, w: number) => w,
    readBilledCost: () => null, readBilledLatency: () => null, changeVideo: async () => ({}),
}));

import { lookUpPrice, findRoute, spendMismatch } from '@/lib/assistant-director/ad-price-tool';
import { estimateADJobAsync } from '@/lib/assistant-director/ad-budget';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { stallLine, maxStepsMessage, MAX_STEPS } from '@/lib/assistant-director/ad-loop';

const NB_PRO: Opt = { providerId: 'nano-banana', modelId: 'gemini-3-pro-image', modelName: 'Nano Banana Pro', route: 'Direct · Google', local: false, supportsMask: false };
const FLUX3MAX = {
    id: 'fal-flux-3-max', name: 'FLUX 3 Max', desc: '', available: true,
    capabilities: ['text-to-video', 'image-to-video'], resolutions: ['720p', '1080p'], durations: [5, 8, 10],
};
const evt = (model: string, cost: number, provider = '') => ({ model, provider, task: 'text-to-image', timestamp: Date.now(), estimatedCost: cost, projectId: 'p1' });
const msg = (r: { message?: string }) => String(r.message);

beforeEach(() => { ledger.events = []; pick.image = undefined; pick.video = []; truth.keys = []; });

describe('"best available" prices what the app would REALLY run', () => {
    it('text-to-image → the Image tool\'s own pick (pickedImageEngine), priced as that exact model', async () => {
        pick.image = NB_PRO;
        const r = await lookUpPrice.run({ model: 'best available', job: 'text-to-image', quantity: 1 });
        expect(r.ok).toBe(true);
        expect(msg(r)).toContain('Nano Banana Pro');
        expect((r.data as { costUsd: number }).costUsd).toBeCloseTo(0.134, 3); // gemini-3-pro-image, not NB2's default
    });

    it('text-to-video → the engine a new shot would pick (THE video decider, videoCell), with the length', async () => {
        pick.video = [FLUX3MAX];
        truth.keys = ['falKey'];
        const { videoCell } = await import('@/components/vpb/ltx/video-cell');
        const cell = await videoCell({ job: 'text-to-video', seconds: 5 });
        if ('error' in cell) throw new Error(cell.error);
        const r = await lookUpPrice.run({ model: 'best available', job: 'text-to-video', quantity: 5 });
        expect(r.ok).toBe(true);
        expect(msg(r)).toContain(cell.words);
        expect((r.data as { costUsd: number }).costUsd).toBeGreaterThan(0);
    });

    it('no key → says nothing would run (no number)', async () => {
        for (const job of ['text-to-image', 'text-to-video']) {
            const r = await lookUpPrice.run({ model: 'best available', job, quantity: 1 });
            expect(r.ok).toBe(true);
            expect(r.data).toMatchObject({ unknown: true });
            expect(msg(r)).toMatch(/none of your keys|needs a key|nothing would run/i);
            expect(msg(r)).not.toMatch(/\$\d/);
        }
    });

    it('every job the param offers is handled (none refused as "tell me the kind of job")', async () => {
        for (const job of ['text-to-image', 'text-to-video', 'text-to-music', 'text-to-speech', 'text-to-sfx']) {
            const r = await lookUpPrice.run({ model: 'best available', job, quantity: 1 });
            expect(msg(r)).not.toMatch(/tell me the kind of job/i);
        }
    });

    it('the ask card prices a picked Pro as Pro (same door)', async () => {
        pick.image = NB_PRO;
        const est = await estimateADJobAsync(getADTool('generateImage')!, {});
        expect(est.usd).toBeCloseTo(0.134, 3);
        expect(est.engine).toContain('Nano Banana Pro');
    });
});

describe('findRoute: exact name first, a longer name never falls back to a shorter one', () => {
    const display = (n: string) => {
        const r = findRoute(n);
        return r && !('ambiguous' in r) ? r.display : r;
    };
    it.each([
        ['Nano Banana Pro', 'Nano Banana Pro'],
        ['Nano Banana Pro Edit', 'Nano Banana Pro Edit (via fal)'],
        ['Nano Banana Pro on fal', 'Nano Banana Pro (via fal)'],
        ['Nano Banana 2', 'Nano Banana 2'],
        ['Nano Banana 2.1', 'Nano Banana 2.1'],
        ['MiniMax H3 Max', 'MiniMax H3 Max'],
        ['MiniMax H3 Max Turbo', 'MiniMax H3 Max Turbo'],
        ['FLUX 3', 'FLUX 3'],
        ['FLUX 3 Max', 'FLUX 3 Max'],
        ['Seedance 2.5', 'Seedance 2.5'],
        ['Kling', 'Kling 3.0 Pro'], // a shorter name that fits ONE model only
    ])('%s → %s', (name, want) => expect(display(name)).toBe(want));

    it.each(['MiniMax H3 Max Fast', 'Kling O3 4K', 'Nano Banana Pro Max', 'FLUX 3 Max Fast', 'Bria Expand'])(
        '%s (a variant not in the list) → unknown, never a shorter row', (name) => expect(findRoute(name)).toBeUndefined());

    it('a name that fits several models → the list, and the tool asks', async () => {
        expect(findRoute('Nano Banana')).toMatchObject({ ambiguous: expect.arrayContaining(['Nano Banana Pro', 'Nano Banana 2', 'Nano Banana 2.1']) });
        expect(findRoute('MiniMax H3')).toMatchObject({ ambiguous: ['MiniMax H3 Max', 'MiniMax H3 Max Turbo'] });
        const r = await lookUpPrice.run({ model: 'Nano Banana', job: 'text-to-image' });
        expect(r.data).toMatchObject({ unknown: true });
        expect((r.data as { costUsd?: number }).costUsd).toBeUndefined();
        expect(msg(r)).toMatch(/which one/i);
    });

    it('the live case: Nano Banana Pro is priced as Pro ($0.134), its spend read from ITS model only', async () => {
        pick.image = NB_PRO;
        ledger.events = [evt('gemini-3-pro-image', 0.134, 'nano-banana'), evt('gemini-3.1-flash-image', 0.101, 'nano-banana')];
        const r = await lookUpPrice.run({ model: 'Nano Banana Pro', job: 'text-to-image', quantity: 1 });
        expect(msg(r)).toMatch(/^Nano Banana Pro · Direct · Google · .* · \$0\.13/);
        expect(r.data).toMatchObject({ history: [0.134] });
        expect(msg(r)).not.toMatch(/⚠️/);
    });
});

describe('list price vs real spend more than 2x apart → said plainly', () => {
    it('the warning names both and says trust the higher', () => {
        expect(spendMismatch(0.03, [0.13, 0.13, 0.13])!.line).toBe(
            '⚠️ Your last runs cost up to $0.13 each — the price list says $0.03; trust the higher until checked.');
        expect(spendMismatch(0.5, [0.1])!.line).toMatch(/trust the higher \(\$0\.50\)/);
        expect(spendMismatch(0.134, [0.134, 0.2])).toBeNull();
        expect(spendMismatch(0.134, [])).toBeNull();
    });

    it('rides on the lookup answer', async () => {
        pick.image = { ...NB_PRO, modelId: 'gemini-3.1-flash-image', modelName: 'Nano Banana 2' };
        ledger.events = [evt('gemini-3.1-flash-image', 0.4, 'nano-banana')];
        const r = await lookUpPrice.run({ model: 'Nano Banana 2', quantity: 1 });
        expect(msg(r)).toMatch(/Your last runs cost up to \$0\.40 each — the price list says \$0\.10; trust the higher/);
        expect(r.data).toMatchObject({ priceMismatch: { recentUsd: 0.4 } });
    });
});

describe('silent stall: a turn that ends with nothing done says so', () => {
    const failed = [
        { tool: 'lookUpPrice', ok: false, message: 'For "best available" tell me the kind of job' },
        { tool: 'lookUpPrice', ok: false, message: 'For "best available" tell me the kind of job' },
    ];
    it('the live case → names what didn\'t happen and the real failure', () => {
        const line = stallLine('Make a new picture: a quiet diner at night. Yes, go ahead and spend for it.', failed, 'Correcting it to text-to-image now.');
        expect(line).toMatch(/^I didn't do what you asked — nothing was made or changed\. Look up a price failed 2 times; the last answer was: For "best available"/);
    });
    it('no line when the reply asks, admits it, something was made, or nothing failed', () => {
        const go = 'make a picture, go ahead';
        expect(stallLine(go, failed, 'Which model do you want?')).toBeNull();
        expect(stallLine(go, failed, "I couldn't price it.")).toBeNull();
        expect(stallLine(go, [...failed, { tool: 'generateImage', ok: true, message: 'made' }], 'Done.')).toBeNull();
        expect(stallLine(go, [{ tool: 'lookUpPrice', ok: true, message: '$0.13' }], 'Here.')).toBeNull();
        expect(stallLine('what does a picture cost?', failed, 'Hmm.')).toBeNull();
    });
    it('the step cap is reported by number with the last failure', () => {
        expect(maxStepsMessage({ label: 'Look up a price', message: 'boom' })).toBe(
            `I stopped after ${MAX_STEPS} steps — that's the most I take for one message — so what you asked may not be finished. ` +
            'The last step that failed: Look up a price — boom. Tell me to carry on and I will pick up from here.');
    });
});

// @vitest-environment jsdom
/* ═══════════════════════════════════════════════════════════════
   LOCK (owner plan 2026-11-13, re-test step 2 — H-RT-10 / H-RT-11 / H-RT-13): every AD ask card names the
   engine · provider that WILL run (picked = run) and never a price, in EVERY variant (no cap, over the cap,
   "no clear price yet"); a text job never says picture words ("exact size …"); a free ask-first tool never says
   "your AI engine"; a video edit's card says the real W×H from the pixel table, looked up on the SOURCE's shape.
   Live misses: Film Check "GPT-5.6 Terra (Standard) · exact size shown after the first take" (no provider, picture
   words, and the plan named OpenAI while Google + OpenAI keys send the standard tier to Gemini); concepts / seat
   picture "no clear price yet … go ahead anyway?" with no engine; look book "This uses your AI engine"; Aleph restyle
   of a 1280×720 clip "exact size shown after the first take".
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const KEYS = { openaiKey: 'sk-o', googleKey: 'g-key', falKey: 'f-key', runwayKey: 'r-key' };
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ ...KEYS }), getUserApiKey: () => undefined }));
vi.mock('@/stores/ad-budget-store', async (orig) => ({ ...(await orig<object>()), currentProjectId: () => 'p1' }));
// changeClip: a 6.12 s clip whose file is 1280×720 (the live Shot C restyle).
vi.mock('@/components/vpb/ltx/muybridge-handle', async (orig) => ({
    ...(await orig<object>()),
    getMuybridgeReader: () => () => ({ clips: [{ id: 'clip-c', duration: 6.12 }] }),
    getClipKeyReader: () => () => ({ mediaKey: 'vault/clip-c' }),
}));
vi.mock('@/lib/assistant-director/ad-media', async (orig) => ({
    ...(await orig<object>()),
    probeVideoFacts: async () => ({ seconds: 6.12, w: 1280, h: 720 }),
}));

import { executeADTool, askFor, withEngine } from '@/lib/assistant-director/ad-executor';
import { estimateADJobAsync, budgetVerdict, shapeOf, type BudgetVerdict } from '@/lib/assistant-director/ad-budget';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { getModelPlan } from '@/lib/llm/model-tiers';
import { useADBudgetStore } from '@/stores/ad-budget-store';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import { useOutputAspect } from '@/stores/output-aspect-store';
import { useProjectStore } from '@/stores/project-store';

const PRICE = /\$\s?\d/;
const tool = (k: string) => getADTool(k)!;

beforeEach(() => {
    localStorage.clear();
    useProjectStore.getState().newProject('Card Test');
    useADSettingsStore.getState().setApprovalMode('p1', 'manual');
    useADBudgetStore.getState().setCap('p1', null);
});

describe('text jobs: engine · provider of the writer that will answer, no picture words', () => {
    it('the plan follows the live writer door: Google + OpenAI keys → the standard tier (Film Check) runs on Google', () => {
        const row = getModelPlan({ openaiKey: 'a', googleKey: 'b' }).find((r) => r.task === 'film-spell-check')!;
        expect(row.provider).toBe('google');
        // one key → that key's provider, unchanged
        expect(getModelPlan({ openaiKey: 'a' }).find((r) => r.task === 'film-spell-check')!.provider).toBe('openai');
    });

    // standard tier (Film Check) prefers Google with 2+ keys; flagship (concepts) keeps the priority order → OpenAI
    const WRITER = { runFilmCheck: / · Google$/, generateConcepts: / · OpenAI$/ } as const;
    for (const key of ['runFilmCheck', 'generateConcepts'] as const) {
        it(`${key}: the estimate names "model · provider"`, async () => {
            const est = await estimateADJobAsync(tool(key), {});
            expect(est.engine, key).toMatch(WRITER[key]);
        });
    }

    it('a text quote has no size words (noSize)', async () => {
        const est = await estimateADJobAsync(tool('runFilmCheck'), {});
        if (est.quote) expect(est.quote.noSize).toBe(true);
    });
});

describe('every card variant carries engine · provider and no price', () => {
    const variants = (engine: string): Array<[string, BudgetVerdict]> => {
        const entry = (cap: number | null) => ({ capUsd: cap, capSince: null });
        const t = tool('generateConcepts');
        return [
            ['no clear price yet', { ...budgetVerdict(t, {}, entry(5), null, 6.56), engine }],
            ['over the cap', { ...budgetVerdict(t, {}, entry(5), 0.2, 6.56), engine }],
            ['no cap', { ...budgetVerdict(t, {}, entry(null), 0.2, 0), engine }],
        ];
    };
    for (const [name, v] of variants('Gemini 3.5 Flash · Google')) {
        it(name, () => {
            const ask = withEngine(v.overPrompt || askFor(tool('generateConcepts'), {}), v);
            expect(ask).toContain('Gemini 3.5 Flash · Google');
            expect(ask).not.toMatch(PRICE);
            expect(ask).not.toMatch(/exact size/);
        });
    }
    it('an engine that could not be worked out is said, never left blank', () => {
        const v = budgetVerdict(tool('generateConcepts'), {}, { capUsd: 5, capSince: null }, null, 6.56);
        expect(withEngine(v.overPrompt, v)).toMatch(/Engine: not known before the run/);
    });

    for (const key of ['runFilmCheck', 'generateConcepts'] as const) {
        for (const cap of [null, 0.000001] as const) {
            it(`${key} — the executor's own card (${cap == null ? 'no cap' : 'over the cap'})`, async () => {
                useADBudgetStore.getState().setCap('p1', cap);
                const out = await executeADTool({ tool: key, args: {} });
                expect(out.status, JSON.stringify(out).slice(0, 300)).toBe('needs-approval');
                if (out.status !== 'needs-approval') return;
                expect(out.prompt).toMatch(key === 'runFilmCheck' ? / · Google/ : / · OpenAI/);
                expect(out.prompt).not.toMatch(PRICE);
                expect(out.prompt).not.toMatch(/exact size|your AI engine/);
            });
        }
    }

    it('a free look book never says "your AI engine" (it runs none)', async () => {
        const out = await executeADTool({ tool: 'ingestVisualBible', args: { text: 'MAYA: soaked hoodie, harsh neon. SAL: grey beard.' } });
        expect(out.status).toBe('needs-approval');
        if (out.status === 'needs-approval') {
            expect(out.prompt).not.toMatch(/your AI engine/);
            expect(out.prompt).toMatch(/No AI engine runs/);
        }
    });
});

describe('background seat picture: priced like a Bible picture, engine named', () => {
    it('the estimate has the picture engine AND a price (not "no clear price yet")', async () => {
        const est = await estimateADJobAsync(tool('makeBackgroundSeatPicture'), { groupId: 'g', seatId: 's' });
        expect(est.engine).toMatch(/ · /);
        expect(est.usd).toBeGreaterThan(0);
        expect(est.quote?.sizeText).toMatch(/^\d+×\d+$/);
    });
});

describe('Aleph restyle: the real W×H, looked up on the source\'s shape', () => {
    it('shapeOf: 1280×720 / 854×480 = 16:9; a shape it isn\'t is never snapped', () => {
        expect(shapeOf({ w: 1280, h: 720 })).toBe('16:9');
        expect(shapeOf({ w: 854, h: 480 })).toBe('16:9');
        expect(shapeOf({ w: 1440, h: 900 })).toBe('8:5');
    });
    it('a 2.39:1 film, a 1280×720 clip → Aleph 2.0 · Runway · 6.12 s · 1920×1080 (measured run)', async () => {
        useOutputAspect.setState({ aspect: '2.39:1' } as never);
        const est = await estimateADJobAsync(tool('changeClip'), { clipId: 'clip-c', instruction: 'charcoal', engine: 'runway|aleph2' });
        expect(est.refusal, est.refusal).toBeUndefined();
        expect(est.engine).toMatch(/Aleph 2\.0.* · Runway/);
        expect(est.quote?.sizeText).toBe('1280 × 720 → 1920×1080'); // SOURCE-SIZE TRUTH: the measured clip → what it makes
    });
});

describe('L-5 — readScriptAgain\'s card names the engine the read will run (one pick function)', () => {
    it('the card engine = techModelPick on the same keys + brain; no "not known", no price', async () => {
        const { techModelPick } = await import('@/lib/technical-script/server');
        const { getLLMKeyBag, getSelectedBrain } = await import('@/lib/llm/llm-keys-client');
        const { MODEL_LABELS } = await import('@/lib/llm/model-tiers');
        const pick = techModelPick(getLLMKeyBag(), getSelectedBrain() ?? undefined)!;
        const est = await estimateADJobAsync(tool('readScriptAgain'), {});
        expect(est.engine).toContain(MODEL_LABELS[pick.model] ?? pick.model);
        expect(est.engineModel).toBe(pick.model);
        const out = await executeADTool({ tool: 'readScriptAgain', args: {} });
        expect(out.status).toBe('needs-approval');
        if (out.status === 'needs-approval') {
            expect(out.prompt).not.toMatch(/not known before the run/);
            expect(out.prompt).toContain(MODEL_LABELS[pick.model] ?? pick.model);
            expect(out.prompt).not.toMatch(PRICE);
        }
    });
});

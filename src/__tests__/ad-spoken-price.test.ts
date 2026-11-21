// @vitest-environment jsdom
/* ═══════════════════════════════════════════════════════════════
   H-RUN-88 (live 2026-11-11): asked "LTX through fal at 720p, 5 s — show me engine, provider, size, length and price
   first and WAIT", the AD's CHAT said "LTX 2.5 Fast · fal.ai · 720p (returned pixel size not yet measured) · 5 seconds
   · estimated $0.65, exact charge unavailable" while the PAY CARD said "1280×720 · makes at least 6 s · about $0.54"
   (billed $0.54, 1280×720, 6.1 s). Guard: what the AD's price tool says == the card's line, from the same decider
   (pictureCell / videoCell / soundCell) — cell, pixels, seconds, price.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const KEYS = { googleKey: 'g-key', falKey: 'f-key', openrouterKey: 'o-key', higgsfieldKey: 'h-key', elevenlabsKey: 'e-key-0123456789' };
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ ...KEYS }), getUserApiKey: () => undefined }));
vi.mock('@/stores/ad-budget-store', async (orig) => ({ ...(await orig<object>()), currentProjectId: () => 'p1' }));
// The lip-sync card measures the voice's real length in the browser — here: an 8.4 s voice onto a portrait.
vi.mock('@/lib/assistant-director/ad-media', async (orig) => ({
    ...(await orig<object>()),
    lipsyncInputs: async () => ({ audioUrl: 'data:audio/mpeg;base64,AA', imageUrl: 'data:image/png;base64,AA', seconds: 8.4 }),
}));

import { lookUpPrice } from '@/lib/assistant-director/ad-price-tool';
import { estimateADJobAsync } from '@/lib/assistant-director/ad-budget';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { quoteLine, pricedQuoteLine } from '@/lib/assistant-director/ad-job-quote';
import { useOutputTarget } from '@/stores/output-target-store';
import { useADSettingsStore } from '@/stores/ad-settings-store';

type Data = { line: string; cellId: string; size: string | null; seconds: number | null; costUsd: number | null; call: { tool: string; args: Record<string, unknown> } };

/** The asks from the brief, each as the AD would ask lookUpPrice. */
const ASKS: Array<{ name: string; ask: Record<string, unknown> }> = [
    { name: 'LTX fal 720p 5 s', ask: { model: 'LTX 2.5 Fast via fal', job: 'text-to-video', quantity: 5, resolution: '720p' } },
    { name: 'Higgsfield Cinema Studio', ask: { model: 'Cinema Studio 4.0 via Higgsfield', job: 'text-to-video', quantity: 5 } },
    { name: 'Nano Banana 2 OpenRouter 16:9 HD', ask: { model: 'Nano Banana 2 through OpenRouter', job: 'text-to-image', resolution: '16:9 HD' } },
    { name: 'ElevenLabs voice 200 chars', ask: { model: 'best available', job: 'text-to-speech', quantity: 200 } },
    { name: 'lip-sync auto', ask: { tool: 'lipsync', args: { audioRef: 'ad/p1/voice', imageRef: 'ad/p1/face' } } },
];

beforeEach(() => {
    useOutputTarget.setState({ target: '720p' } as never);
    useADSettingsStore.getState().setApprovalMode('p1', 'manual');
});

describe('the AD price tool says the pay card\'s own line (one price path)', () => {
    for (const { name, ask } of ASKS) {
        it(name, async () => {
            const r = await lookUpPrice.run(ask);
            expect(r.ok, r.message).toBe(true);
            const d = r.data as Data;
            expect(d.line, r.message).toBeTruthy();
            // The card's own estimate for the SAME call (the gate's evaluateBudget reads exactly this).
            const est = await estimateADJobAsync(getADTool(d.call.tool)!, d.call.args);
            expect(est.cellId).toBe(d.cellId);
            expect(est.quote, 'the card has a quote').toBeTruthy();
            // NO-PRICES lock (2026-11-11): the AD's answer to "how much?" = the card's line + the decider's own number.
            expect(d.line).toBe(pricedQuoteLine(est.quote!));
            expect(d.size).toBe(est.quote!.sizeText);
            expect(d.seconds).toBe(est.quote!.seconds);
            expect(d.costUsd).toBe(est.quote!.usd);
            // The card the director sees carries the same line (the executor's own ask card).
            const out = await executeADTool({ tool: d.call.tool, args: { prompt: 'A woman walks at dusk.', text: 'Hello there.', ...d.call.args } });
            expect(out.status, JSON.stringify(out).slice(0, 300)).toBe('needs-approval');
            // The card carries the same line — without the price (NO-PRICES lock).
            if (out.status === 'needs-approval') { expect(out.prompt.toLowerCase()).toContain(quoteLine(est.quote!).toLowerCase()); expect(out.prompt).not.toMatch(/\$\d/); }
            // Never the vague words when the decider knows the answer.
            expect(r.message).not.toMatch(/estimated|exact charge|not (yet )?measured/i);
        });
    }

    it('LTX via fal, 5 s asked → 1280×720, 6 s, the reason, the card\'s price (the live case)', async () => {
        const r = await lookUpPrice.run(ASKS[0].ask);
        const d = r.data as Data;
        expect(d.cellId).toMatch(/^fal-ltx\|ltx-2-5-fast$/);
        expect(d.size).toBe('1280×720');
        expect(d.seconds).toBe(6);
        // LENGTH LOCK (2026-11-13): an ask the engine can't make is snapped and SAID (never "billed at" words).
        expect(d.line).toMatch(/Made at 6 s, not 5 s — the shortest LTX 2\.5 Fast/);
        expect(d.line).not.toMatch(/makes at least|billed/);
        expect(d.line).toContain(`$${d.costUsd!.toFixed(2)}`);
    });

    it('a named engine the keys can\'t run → the decider\'s refusal, never a list price', async () => {
        const r = await lookUpPrice.run({ model: 'Gen-4 Turbo via Runway', job: 'text-to-video', quantity: 5 }); // no Runway key
        expect(r.data).toMatchObject({ unknown: true });
        expect(r.message).not.toMatch(/\$\d/);
    });
});

describe('the honesty check holds the reply to the card\'s line', () => {
    const LIVE = 'LTX 2.5 Fast · fal.ai · 720p (returned pixel size not yet measured) · 5 seconds · estimated $0.65, exact charge unavailable.';

    it('a reply after lookUpPrice that says another price / "estimated" → held back, sent to rewrite', async () => {
        const { checkReply, sendBackNote } = await import('@/lib/assistant-director/ad-honesty');
        const r = await lookUpPrice.run(ASKS[0].ask);
        const receipts = [{ tool: 'lookUpPrice', ok: true, message: String(r.message) }];
        const v = checkReply(LIVE, receipts);
        expect(v.ok).toBe(false);
        if (!v.ok) {
            expect(v.kind).toBe('price-not-card');
            expect(sendBackNote(v)).toMatch(/card's line exactly/);
        }
        // Saying the card's line passes.
        const line = (r.data as Data).line;
        expect(checkReply(`${line}. Want me to make it?`, receipts).ok).toBe(true);
    });

    it('the lead-in beside a pay card: other price words are held back, the rest is kept', async () => {
        const { askLeadIn } = await import('@/lib/assistant-director/ad-honesty');
        const prompt = 'Make a video? LTX 2.5 Fast (fal.ai) · fal.ai: 1280×720, 6 s — about $0.54 (makes at least 6 s — it will be made (and billed) at 6 s, not 5 s).';
        const lead = askLeadIn(`Here is the plan. ${LIVE}`, prompt);
        expect(lead.kind).toBe('price-not-card');
        expect(lead.heldBack.join(' '), JSON.stringify(lead)).toMatch(/estimated \$0\.65/);
        expect(lead.kept).toBe('Here is the plan.');
        // NO-PRICES lock (2026-11-11): the AD does not volunteer a price beside the card — even the right one is held back.
        expect(askLeadIn('It will cost about $0.54 for 1280×720.', prompt).kind).toBe('price-not-card');
        expect(askLeadIn('LTX 2.5 Fast on fal, 1280×720.', prompt).kind).toBeNull();
    });
});

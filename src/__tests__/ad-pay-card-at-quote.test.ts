// @vitest-environment jsdom
/* ═══════════════════════════════════════════════════════════════
   H-RUN-91 (paid sound test 2026-11-11): "show me the card and WAIT for my go" → the AD quoted in chat, put NO pay card
   up, and the card appeared only after "go". It also said "39-character" while the card said 34, and a sub-cent price
   read "$0.00". Guard: a quote of a real paid call IS the card (up at once, waiting for the click, in every approval
   mode); the card names engine · provider · length · size · price with real sub-cent digits; a character count said
   off the card is held back.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const KEYS = { falKey: 'f-key', elevenlabsKey: 'e-key-0123456789' };
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ ...KEYS }), getUserApiKey: () => undefined }));
vi.mock('@/stores/ad-budget-store', async (orig) => ({ ...(await orig<object>()), currentProjectId: () => 'p1' }));
vi.mock('@/lib/assistant-director/ad-media', async (orig) => ({
    ...(await orig<object>()),
    lipsyncInputs: async () => ({ audioUrl: 'data:audio/mpeg;base64,AA', imageUrl: 'data:image/png;base64,AA', seconds: 5.8 }),
}));

import { lookUpPrice } from '@/lib/assistant-director/ad-price-tool';
import { executeADTool, costlyGate } from '@/lib/assistant-director/ad-executor';
import { quoteCardCall } from '@/lib/assistant-director/ad-loop';
import { priceNotCard, askLeadIn } from '@/lib/assistant-director/ad-honesty';
import { sayUsd, pricedQuoteLine } from '@/lib/assistant-director/ad-job-quote';
import { formatUsd } from '@/stores/ad-budget-store';
import { useADSettingsStore } from '@/stores/ad-settings-store';

const LINE = 'Hello there, this is Sal speaking.';
const NO_ZERO = /\$0\.00(?!\d)/;

beforeEach(() => useADSettingsStore.getState().setApprovalMode('p1', 'smart'));

describe('a quote of a real paid call puts its pay card up at once', () => {
    for (const mode of ['smart', 'off', 'manual'] as const) {
        it(`voice line, approval ${mode} → the card waits for the click`, async () => {
            useADSettingsStore.getState().setApprovalMode('p1', mode);
            const r = await lookUpPrice.run({ tool: 'generateVoice', args: { text: LINE } });
            expect(r.ok, r.message).toBe(true);
            const call = quoteCardCall('lookUpPrice', r);
            expect(call?.tool).toBe('generateVoice');
            const out = await executeADTool(call!, { quoteCard: true });
            expect(out.status, JSON.stringify(out).slice(0, 300)).toBe('needs-approval');
            if (out.status !== 'needs-approval') return;
            const d = r.data as { engine: string; line: string };
            expect(out.prompt).toContain(d.engine); // engine · provider
            expect(out.prompt).toContain(`${LINE.length} characters`); // the decider's send, not a guess
            expect(out.prompt).not.toMatch(/\$\d/); // NO-PRICES lock (owner 2026-11-11): the card carries no price
            expect(out.prompt).not.toMatch(NO_ZERO);
            expect(out.prompt.toLowerCase()).toContain(d.line.replace(/ · \$[\d.]+/, '').toLowerCase());
            expect(d.line).toMatch(/\$\d/); // the AD's answer to "how much?" keeps the decider's number
        });
    }

    it('lip-sync: the card names engine · provider · the voice\'s seconds · size · price', async () => {
        const r = await lookUpPrice.run({ tool: 'lipsync', args: { audioRef: 'clip-voice-1', imageRef: 'ad/p1/face', engine: 'MiniMax H3 Max Lip Sync', resolution: '720p' } });
        expect(r.ok, r.message).toBe(true);
        const out = await executeADTool(quoteCardCall('lookUpPrice', r)!, { quoteCard: true });
        expect(out.status).toBe('needs-approval');
        if (out.status === 'needs-approval') {
            expect(out.prompt).toMatch(/MiniMax H3 Max Lip Sync · fal/);
            expect(out.prompt).toMatch(/MiniMax H3 Max Lip Sync · fal · 5\.8 s · 768p/); // H-RUN-95: engine · provider · length · size
            expect(out.prompt).not.toMatch(/\$\d/); // NO-PRICES lock (owner 2026-11-11): the card carries no price
        }
    });

    it('a rate question (job + quantity, an example call) raises no card', async () => {
        const r = await lookUpPrice.run({ model: 'best available', job: 'text-to-speech', quantity: 200 });
        expect(r.ok).toBe(true);
        expect(quoteCardCall('lookUpPrice', r)).toBeNull();
        expect(r.message).toMatch(/call lookUpPrice again with tool/);
    });

    it('"wait for my go" holds with approval Off: the gate asks, never runs', () => {
        const verdict = { kind: 'none', estimateUsd: 0.4, capUsd: null, remainingUsd: null, spentUsd: 0, withinLine: '', overPrompt: '' } as never;
        expect('ask' in costlyGate(verdict, 'off', true, () => 'Make it?', true)).toBe(true);
        expect('run' in costlyGate(verdict, 'off', true, () => 'Make it?', false)).toBe(true);
    });
});

describe('money words', () => {
    it('a price under a cent shows its real digits, never $0.00', () => {
        expect(formatUsd(0.0034)).toBe('$0.0034');
        expect(sayUsd(0.0034)).toBe('$0.0034');
        expect(formatUsd(0.54)).toBe('$0.54');
        expect(pricedQuoteLine({ usd: 0.0034, sizeText: '34 characters', seconds: null, engine: 'Eleven v3 voice · fal' })).toBe('Eleven v3 voice · fal · 34 characters · $0.0034');
    });

    it('a character count said off the card is held back', () => {
        const card = 'Make it? Eleven v3 voice · fal: 34 characters — about $0.0034.';
        expect(priceNotCard('That is a 39-character line.', card)).toBe(true);
        expect(priceNotCard('That is 34 characters.', card)).toBe(false);
        const lead = askLeadIn('Here it is. It is a 39-character line.', card);
        expect(lead.kind).toBe('price-not-card');
        expect(lead.kept).toBe('Here it is.');
    });
});

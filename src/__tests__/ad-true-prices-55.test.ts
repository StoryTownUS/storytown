/**
 * True prices #55, AD side — the AD says the REAL pixel size + length + price, and asks before
 * any single job over $3. Prices come only from the Bridge price door (manifest costEstimator →
 * videoCostUsd); this test never hard-codes a rate, only the expected spoken words.
 */
import { describe, it, expect } from 'vitest';
import { quoteVideoJob, quoteLine, pricedQuoteLine, bigJobAsk, isBigJob, ASK_OVER_USD } from '@/lib/assistant-director/ad-job-quote';
import { costlyGate } from '@/lib/assistant-director/ad-executor';
import { budgetVerdict, type BudgetVerdict } from '@/lib/assistant-director/ad-budget';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { videoCostUsd } from '@/lib/studio-bridge/video-pricing';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const noCap = { capUsd: null } as never;
const tool = AD_TOOLS.find((t) => t.classification === 'costly')!;

function verdictFor(usd: number | null, quote: Awaited<ReturnType<typeof quoteVideoJob>> = null): BudgetVerdict {
    return budgetVerdict(tool, {}, noCap, usd, 0, quote);
}

describe('#55 — the AD names the real size, length and price', () => {
    it('4k Seedance 8 s: "3840×2160, 8 s — about $12.44", with the cheaper size', async () => {
        const q = await quoteVideoJob({ manifestId: 'fal-seedance', seconds: 8, resolution: '4k', capability: 'image-to-video' });
        expect(q).not.toBeNull();
        const line = pricedQuoteLine(q!); // the AD's answer to "how much?" (NO-PRICES lock (owner 2026-11-11))
        expect(line).toContain('3840×2160');
        expect(line).toContain('8 s');
        expect(line).toContain('$12.44');
        expect(quoteLine(q!)).not.toMatch(/\$\d/); // the card carries no price
        expect(line).not.toMatch(/\b4k\b/i);
        // the cheaper size is priced by the same door, and is a real size
        expect(q!.cheaper?.sizeText).toMatch(/^\d+×\d+$/);
        expect(q!.cheaper!.usd).toBeLessThan(q!.usd);
        const ask = bigJobAsk(q!);
        expect(ask).toContain('3840×2160');
        expect(ask).toContain(`${q!.cheaper!.sizeText} would cost less`); expect(ask).not.toMatch(/\$\d/);
    });

    it('the quote price IS the Bridge price (no second table)', async () => {
        const q = await quoteVideoJob({ manifestId: 'fal-seedance', seconds: 8, resolution: '1080p', capability: 'image-to-video' });
        expect(q).not.toBeNull();
        const bridge = videoCostUsd('seedance-2.0', 8, '1080p');
        expect(q!.usd).toBeCloseTo(bridge, 2);
        expect(q!.sizeText).toBe('1920×1080');
    });

    // The price tool's answer = the pay card's quoteLine (real size + length + price): ad-spoken-price.test.ts (H-RUN-88).

    it('no AD-side rate: ad-job-quote holds no price number', () => {
        const src = readFileSync(join(process.cwd(), 'src/lib/assistant-director/ad-job-quote.ts'), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
        // (0.01 is the "a sub-cent price is not hidden as $0.00" display rule, not a rate.)
        expect(src.replace(/\b0\.01\b/g, '')).not.toMatch(/\b0\.\d{2,}\b/);
    });
});

describe('#55 — ask before any single job over $3', () => {
    it('a $12 job asks — in Smart, Off, and even with the director\'s go word', async () => {
        const q = await quoteVideoJob({ manifestId: 'fal-seedance', seconds: 8, resolution: '4k', capability: 'image-to-video' });
        const v = verdictFor(12, q);
        expect(v.bigJob).toBe(true);
        for (const mode of ['smart', 'off', 'manual'] as const) {
            for (const said of [false, true]) {
                const g = costlyGate(v, mode, said, () => 'Make it? Go ahead?');
                expect('ask' in g).toBe(true);
                if ('ask' in g) {
                    expect(g.ask).toContain('3840×2160');
                    expect(g.ask).not.toMatch(/\$\d/); // NO-PRICES lock (owner 2026-11-11)
                    expect(g.ask).toContain('would cost less');
                }
            }
        }
    });

    it('a $12 job with an unknown size still asks (no amount on the card — NO-PRICES lock (owner 2026-11-11))', () => {
        const g = costlyGate(verdictFor(12), 'off', true, () => 'x');
        expect('ask' in g && g.ask).toContain('big job');
        expect('ask' in g && g.ask).not.toMatch(/\$\d/);
    });

    it('a $0.40 job ASKS in Smart with no cap (H-RUN-80: a paid run needs the card\'s click); Off runs it', () => {
        expect(isBigJob(0.4)).toBe(false);
        expect('ask' in costlyGate(verdictFor(0.4), 'smart', false, () => 'x')).toBe(true);
        expect('ask' in costlyGate(verdictFor(0.4), 'smart', true, () => 'x')).toBe(true); // a go word is not a click
        expect(costlyGate(verdictFor(0.4), 'off', false, () => 'x')).toEqual({ run: true });
    });

    it('exactly $3 is not over $3', () => {
        expect(isBigJob(ASK_OVER_USD)).toBe(false);
    });

    it('unknown price still asks (never auto-spend blind); Manual still asks', () => {
        expect('ask' in costlyGate(verdictFor(null), 'smart', false, () => 'x')).toBe(true);
        expect('ask' in costlyGate(verdictFor(0.4), 'manual', false, () => 'x')).toBe(true);
    });

    it('a cap that would be crossed asks with the money line first', () => {
        const v = budgetVerdict(tool, {}, { capUsd: 1, capSince: null } as never, 2, 0.5, null);
        const g = costlyGate(v, 'off', true, () => 'x');
        expect('ask' in g && 'budget' in g).toBe(true);
    });
});

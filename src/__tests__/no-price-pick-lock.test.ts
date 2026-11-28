/* no-price-pick lock (owner 2026-11-27): "We have three tiers ... the most expensive is only for creative writing.
   Make sure we're not just calling the most expensive just because." On Brain: Auto the TIER comes from TASK_TIERS and
   the MAKER from the app's one Auto order (PROVIDER_PRIORITY = the bridge manifests' priority) — never from price. */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { techModelPick } from '@/lib/technical-script/server';
import { PROVIDER_PRIORITY, TIER_MODELS } from '@/lib/llm/model-tiers';
import { getLLMPricing } from '@/lib/llm/llmPricing';
import { PROVIDERS } from '@/lib/studio-bridge/registry';

const all = { openaiKey: 'o', googleKey: 'g', anthropicKey: 'a' };

describe('Auto picks the maker by the order rule, never by price', () => {
    it('openai + google + anthropic, Auto: the script read = the first maker in PROVIDER_PRIORITY, flagship tier', () => {
        const first = PROVIDER_PRIORITY.find((p) => p in { openai: 1, google: 1, anthropic: 1 })!;
        expect(techModelPick(all, undefined)).toEqual({ providerId: `${first}-llm`, model: TIER_MODELS[first as 'openai'].flagship });
    });
    it('the order is the bridge manifests\' priority (what the AD walks on Auto)', () => {
        const byManifest = PROVIDERS.filter((m) => m.capabilities.includes('llm-chat') && !m.comingSoon && m.id !== 'ollama-llm')
            .sort((a, b) => a.priority - b.priority).map((m) => m.id.replace(/-llm$/, ''));
        expect(byManifest).toEqual(PROVIDER_PRIORITY.filter((p) => byManifest.includes(p)));
    });
    it('the pick does not follow price: dropping a maker moves to the NEXT in order, not the next priciest', () => {
        const order = PROVIDER_PRIORITY.filter((p) => p === 'openai' || p === 'google' || p === 'anthropic');
        for (let i = 0; i < order.length; i++) {
            const keys = Object.fromEntries(order.slice(i).map((p) => [`${p}Key`, 'k']));
            expect(techModelPick(keys, undefined)!.providerId).toBe(`${order[i]}-llm`);
        }
    });
    it('a named brain\'s maker still wins (its flagship when the brain is a lighter model)', () => {
        expect(techModelPick(all, `google:${TIER_MODELS.google.economy}`)).toEqual({ providerId: 'google-llm', model: TIER_MODELS.google.flagship });
        expect(techModelPick(all, `anthropic:${TIER_MODELS.anthropic.flagship}`)).toEqual({ providerId: 'anthropic-llm', model: TIER_MODELS.anthropic.flagship });
        expect(getLLMPricing(TIER_MODELS.google.flagship)).toBeTruthy(); // the table still exists — it is for showing cost, not choosing
    });
});

/** Files that may read model prices. Display / quotes / Usage only — plus the ONE cheapest-first economy chore pick. */
const PRICE_READERS = new Set([
    'src/lib/llm/llmPricing.ts',
    'src/lib/llm/model-tiers.ts', // getModelPlan: the cost column
    'src/lib/assistant-director/ad-budget.ts', // ask-card quote
    'src/lib/observability/ad-report.ts', // owner report
    'src/lib/assistant-director/ad-chat-summary-server.ts', // cheapestSummaryModel: economy chore, cheapest first
]);

function walk(dir: string, out: string[] = []): string[] {
    for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) { if (f !== '__tests__' && f !== 'node_modules') walk(p, out); }
        else if (/\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)) out.push(p);
    }
    return out;
}

describe('grep lock: no text-model chooser sorts by price', () => {
    const files = walk('src');
    it('getLLMPricing is read only by the pinned display/quote files (shrink-only)', () => {
        const readers = files.filter((f) => /\bgetLLMPricing\b/.test(readFileSync(f, 'utf8'))).sort();
        expect(readers.filter((f) => !PRICE_READERS.has(f))).toEqual([]);
    });
    it('no "priciest wins" / most-expensive-first ranking of models', () => {
        const bad = files.filter((f) => {
            const s = readFileSync(f, 'utf8');
            return /price\(b\.[a-z]+\)\s*-\s*price\(a\./.test(s) || /\.sort\([^)]*\)\s*=>\s*[^;]*\b(output|price)\b[^;]*b\.[^;]*-\s*a\./.test(s) && /getLLMPricing|TIER_MODELS|resolveTierModel/.test(s);
        });
        expect(bad).toEqual([]);
    });
});

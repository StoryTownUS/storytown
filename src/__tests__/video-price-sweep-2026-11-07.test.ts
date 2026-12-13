/* ═══════════════════════════════════════════════════════════════
   t_26c17bf1 — True prices #55: Seedance 4K quoted ~$2, billed $12.51.

   Root cause: video-pricing.ts's 'seedance-2.0' was a flat perSecond:0.25,
   and fal-seedance.ts called videoCostUsd('seedance-2.0', durationSec)
   WITHOUT the resolution. fal really bills per TOKEN (width*height*seconds*
   fps/1024), at a $/1k-token rate that differs by resolution tier — so a
   flat $/s rate structurally cannot represent it.

   This file pins:
     1. seedance-2.0's token-rule math exactly reproduces fal's published
        formula at 4k/1080p/720p for an 8s clip (4k matches the real $12.51
        bill, not the old $2 flat-rate quote).
     2. seedance-2.5's token-rule math (no 4k tier — deliberately absent).
     3. A STATIC LOCK: every manifest source file that calls videoCostUsd()
        for a model with MORE THAN ONE price tier (perSecond + any
        perSecondXXX field, or a tokenRule) must pass a resolution/tier as
        the 3rd argument — a 2-arg call for a multi-tier model is exactly
        the bug class that caused hole #55, and must not reappear silently.
     4. The AD price tool (ad-price-tool.ts's priceVideoRoute, exercised
        read-only via the registry's own costEstimator — ad-price-tool.ts
        itself is NOT modified) returns the 4K Seedance 2.0 price when asked
        for 4K, not the old flat 480p/no-resolution number.

   NO paid calls — pure math + static source scan.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { VIDEO_PRICING, videoCostUsd } from '@/lib/studio-bridge/video-pricing';
import { getProviderById } from '@/lib/studio-bridge/registry';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MANIFESTS_DIR = join(__dirname, '..', 'lib', 'studio-bridge', 'manifests');
const ROUTERS = [
    join(__dirname, '..', 'lib', 'ai', 'perf-transfer-router.ts'),
];

describe('hole #55: Seedance real token pricing (w*h*s*fps/1024)', () => {
    it('seedance-2.0 4K 8s = $12.44 (matches the real $12.51 fal bill, not the old $2 flat quote)', () => {
        expect(videoCostUsd('seedance-2.0', 8, '4k')).toBe(12.4416);
    });
    it('seedance-2.0 1080p 8s = $5.4432', () => {
        expect(videoCostUsd('seedance-2.0', 8, '1080p')).toBe(5.4432);
    });
    it('seedance-2.0 720p 8s = $2.4192', () => {
        expect(videoCostUsd('seedance-2.0', 8, '720p')).toBe(2.4192);
    });
    it('seedance-2.0 with no resolution defaults to 720p, not a flat $2 guess', () => {
        expect(videoCostUsd('seedance-2.0', 8)).toBe(videoCostUsd('seedance-2.0', 8, '720p'));
        expect(videoCostUsd('seedance-2.0', 8)).not.toBeCloseTo(2, 1);
    });

    it('seedance-2.5 720p/480p 8s = $0.0214/1k tokens', () => {
        // 720p pixels 1280x720: tokens = 1280*720*8*24/1024 = 172800; *0.0214/1000 = 3.69792
        expect(videoCostUsd('seedance-2.5', 8, '720p')).toBe(3.6979);
        // 480p pixels 854x480: tokens = 854*480*8*24/1024 = 76860; *0.0214/1000 = 1.644804
        expect(videoCostUsd('seedance-2.5', 8, '480p')).toBe(1.6448);
    });
    it('seedance-2.5 1080p 8s = $0.0234/1k tokens', () => {
        // 1920*1080*8*24/1024 = 388800; *0.0234/1000 = 9.10
        expect(videoCostUsd('seedance-2.5', 8, '1080p')).toBe(9.0979);
    });
    // UPRES LADDER 2026-12-08: Seedance 2.5 now sells 4k (maker page rate) — an unknown size still throws loudly.
    it('seedance-2.5 prices 4k from the maker rate; an unknown size is a loud error, never a guessed rate', () => {
        expect(videoCostUsd('seedance-2.5', 8, '4k')).toBeGreaterThan(videoCostUsd('seedance-2.5', 8, '1080p'));
        expect(() => videoCostUsd('seedance-2.5', 8, '8k')).toThrow(/no token rate for resolution '8k'/);
    });

    it('VIDEO_PRICING seedance entries use tokenRule, not a flat perSecond', () => {
        expect(VIDEO_PRICING['seedance-2.0'].tokenRule).toBeDefined();
        expect(VIDEO_PRICING['seedance-2.0'].perSecond).toBeUndefined();
        expect(VIDEO_PRICING['seedance-2.5'].tokenRule).toBeDefined();
    });
});

describe('AD price tool: read-only check that priceVideoRoute resolves 4K correctly', () => {
    it('fal-seedance manifest costEstimator (the function priceVideoRoute calls) prices 4K at the real token rate', () => {
        // This is EXACTLY the path ad-price-tool.ts's priceVideoRoute takes:
        // getProviderById(route.id) -> manifest.costEstimator(req). We call it
        // the same way here, read-only, without touching ad-price-tool.ts.
        const manifest = getProviderById('fal-seedance');
        expect(manifest).toBeDefined();
        const est = manifest!.costEstimator!({
            capability: 'image-to-video',
            prompt: '',
            duration: 8,
            resolution: '4k',
        } as never);
        expect(est.min).toBe(12.4416);
        expect(est.min).toBeGreaterThan(10); // NOT the old ~$2 flat-rate quote
    });
});

describe('LOCK: every manifest call to videoCostUsd() for a multi-tier model passes a resolution', () => {
    // A model has "more than one tier" if it has a tokenRule (always multi-tier
    // by definition) OR more than one of {perSecond, perSecond480p, perSecond720p,
    // perSecond1080p, perSecond1440p, perSecond4k} is set.
    function tierCount(id: string): number {
        const rate = VIDEO_PRICING[id];
        if (!rate) return 0;
        if (rate.tokenRule) return Object.keys(rate.tokenRule.ratePerKTokens).length;
        const fields: (keyof typeof rate)[] = [
            'perSecond', 'perSecond480p', 'perSecond720p', 'perSecond1080p', 'perSecond1440p', 'perSecond4k',
        ];
        return fields.filter((f) => rate[f] != null).length;
    }

    const multiTierIds = Object.keys(VIDEO_PRICING).filter((id) => tierCount(id) > 1);

    it('sanity: the pricing table actually has multi-tier models to lock against', () => {
        expect(multiTierIds.length).toBeGreaterThan(0);
    });

    // Match `videoCostUsd('some-id', <anything>)` with EXACTLY one comma (2 args) —
    // or with a variable holding the model id, too risky to statically resolve, so
    // we only lock the literal-string-id case, which is how every manifest in this
    // codebase currently calls it for a known multi-tier model.
    function findTwoArgCalls(src: string): { call: string; modelId: string | null }[] {
        const calls: { call: string; modelId: string | null }[] = [];
        const re = /videoCostUsd\(\s*(?:'([^']+)'|"([^"]+)")?\s*,\s*[^,()]+(?:\([^()]*\))?\s*\)/g;
        let m: RegExpExecArray | null;
        while ((m = re.exec(src))) {
            calls.push({ call: m[0], modelId: m[1] || m[2] || null });
        }
        return calls;
    }

    const files = readdirSync(MANIFESTS_DIR)
        .filter((f) => f.endsWith('.ts'))
        .map((f) => join(MANIFESTS_DIR, f))
        .concat(ROUTERS);

    for (const file of files) {
        it(`${file.split('/').slice(-1)[0]}: no 2-arg videoCostUsd() call for a multi-tier model id`, () => {
            const src = readFileSync(file, 'utf8');
            const twoArgCalls = findTwoArgCalls(src);
            const offenders = twoArgCalls.filter((c) => c.modelId && multiTierIds.includes(c.modelId));
            expect(offenders).toEqual([]);
        });
    }
});

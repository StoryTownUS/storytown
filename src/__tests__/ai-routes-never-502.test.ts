/* LOCK (owner GO 2026-11-23, ai-fallback-honest follow-up): an AI route never answers 502 — Cloudflare swaps a 502
   body for its own HTML page and the real reason is lost ("HTTP 502" ×3 on an empty OpenAI account). AI failures
   answer like bridgeTextFailure: plain words, the kind (`aiErrorKind`), status 500 (402 out of credits).
   Not AI (left alone on purpose): billing / Stripe, authorship, owner observability, ad-metrics (our DB), cloud GPU
   (RunPod), comfyui-readiness, proxy-media and look/references (plain fetches of the user's own GPU / pages). */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const NOT_AI = /^(billing|authorship|observability|ad-metrics|cloud-gpu|comfyui-readiness|proxy-media|look\/references)(\/|$)/;
function routes(dir: string, rel = ''): string[] {
    return readdirSync(dir).flatMap((n) => {
        const abs = join(dir, n), r = rel ? `${rel}/${n}` : n;
        return statSync(abs).isDirectory() ? routes(abs, r) : /\.ts$/.test(n) ? [r] : [];
    });
}

describe('AI routes never answer 502', () => {
    it('no `status: 502` / bare 502 status in an AI route', () => {
        const hits = routes(join(process.cwd(), 'src/app/api'))
            .filter((r) => !NOT_AI.test(r))
            .filter((r) => /status:\s*502\b|^\s*502,/m.test(readFileSync(join(process.cwd(), 'src/app/api', r), 'utf8')));
        expect(hits).toEqual([]);
    });
});

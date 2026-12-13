/**
 * ProviderJobFailedError — the ONE signal that the MAKER itself reported a job
 * as terminally failed (status==='FAILED'/'errored' etc from the provider's own
 * poll response). Thrown ONLY from inside a manifest's `asyncLifecycle.poll()`
 * at the exact point it reads the provider's own terminal-failure status.
 *
 * Distinct from the client-side `BridgeJobFailedError` (run-bridge-job.ts) —
 * this is the SERVER-side signal `pollAsyncJob()`/`route.ts` key on to decide
 * `{jobFailed:true}` (422) vs a plain 500 (keep polling).
 *
 * Review fix (t_2abe1613, 2026-11-07): before this type existed, route.ts's
 * poll-mode catch turned EVERY throw from pollAsyncJob() into jobFailed:true —
 * including a result-fetch blip on an already-COMPLETED (already-billed) job
 * (`fal-queue.ts`'s `result()` rethrowing a network/5xx hiccup) and our OWN bugs
 * (bad responseTransformer, unknown manifest id). Those are NOT the maker
 * failing the job — a paid job must never be thrown away for them. Only a
 * ProviderJobFailedError may become jobFailed.
 */
export class ProviderJobFailedError extends Error {
    /** The maker's own reported failure reason (verbatim where possible). */
    reason: string;

    constructor(reason: string) {
        super(reason);
        this.name = 'ProviderJobFailedError';
        this.reason = reason;
    }
}

/* ─── RETIRED BY THE MAKER (upscale-retired-honest, live 2026-12-08) ───
   fal answered a Video Upscaler result poll with HTTP 410 {"detail":"This endpoint is deprecated and no longer available."}.
   That is final: asking again can never bring the clip. fal-queue.ts turns a 410 (or a body saying so) on submit / status /
   result into a ProviderJobFailedError carrying these words, so the job ends FAILED — never "still being made" / "Check
   again". The tool card swaps in its engine's name (`saysRetiredByFal`). Client-safe (no imports). */
// LTX-LATEST (owner 2026-12-10, live: LTX-2 19B answered 410 and the AD said "fal unreachable"): a fal 410 / 404 is the
// MAKER retiring the model — said as that, never as a connection problem.
export const RETIRED_BY_FAL = 'was retired by its maker';
export function retiredByFalWords(engine: string): string {
    return `${engine} ${RETIRED_BY_FAL} (fal no longer serves it) — nothing more will come from this job. Pick another engine.`;
}
/** A fal answer that means the endpoint is gone for good: HTTP 410, a 404 on SUBMIT (no such endpoint — a 404 on a
 *  status / result poll is "no such request", not a retired model), or fal's own words for it. */
export function isFalRetiredAnswer(status: number | undefined, body: string, onSubmit = false): boolean {
    return status === 410 || (onSubmit && status === 404) || /endpoint is deprecated|no longer available/i.test(body);
}
export const saysRetiredByFal = (text: string): boolean => text.includes(RETIRED_BY_FAL);

/**
 * SHIP R-11 (owner rule 2026-11-13): the maker FINISHED and billed the job, but its answer can't be used
 * (our reader found no playable file in it). Re-checking can never fix that → terminal (a ProviderJobFailedError,
 * so polling stops), and it carries what was charged so the poll leg writes ONE Usage row for it. The words say
 * it was charged and why nothing landed; the amount itself lives only in Settings → Usage.
 */
export class PaidJobUnusableError extends ProviderJobFailedError {
    readonly charged: number;
    readonly provider: string;
    readonly model?: string;
    // No TS parameter properties here: the offline MCP server loads this file with Node's strip-only TypeScript.
    constructor(makerName: string, why: string, charged: number, provider: string, model?: string) {
        super(`${makerName} finished the job and it was charged, but the app could not use what came back (${why}). Nothing landed — the charge is written in Settings → Usage.`);
        this.name = 'PaidJobUnusableError';
        this.charged = charged;
        this.provider = provider;
        this.model = model;
    }
}

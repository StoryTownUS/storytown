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

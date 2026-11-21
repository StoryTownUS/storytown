/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Client Job Runner (t_93381fba JOB 3)

   One function feature code calls instead of hand-rolling submit+poll:
     const result = await runBridgeJob({ request, providerKeys, preferredProvider });

   For a manifest WITHOUT asyncLifecycle (the common case — fal.run sync
   providers, Gemini generateContent, etc.) this is a single POST, identical
   to the old plain callStudioBridge() pattern.

   For a manifest WITH asyncLifecycle (e.g. fal-iclight, whose real wall-clock
   measured ~157s — past the server's single-request 110s budget) this does
   submit → poll → poll … on the CLIENT's own schedule, so no single HTTP
   request has to stay open long enough to be killed by a server time budget.

   CLIENT-SAFE: no Node-only imports (no sharp/fs/child_process/process.env) —
   this file is imported by browser bundles (run-modifier.ts and friends).
   BYOK: providerKeys are the user's own keys, read from providerStore by the
   caller and passed straight through — never cached or substituted here.
   ═══════════════════════════════════════════════════════════════ */

import type { GenerationRequest } from './types';
import { buildKeyBag } from '@/lib/ai/key-bag';
import { getProvidersForCapability, getVerifiedProvidersForCapability } from './registry';

export interface RunBridgeJobOptions {
    /** Called once right after a job is submitted, and again before each poll — UI progress hook. */
    onProgress?: (state: 'submitted' | 'polling') => void;
    /** Wall-clock ceiling for the whole submit+poll loop (ms). Default 10 minutes. */
    timeoutMs?: number;
    /** TOOLS-H12b: called ONCE, right after submit returns a pollToken — BEFORE the first poll.
     *  This is the save-the-job-the-moment-it's-sent hook: a caller wires this to persist
     *  {jobId, pollToken, manifestId, modelId, message} onto durable card/card-data state
     *  immediately, so a page change/reload mid-poll (the next 10 minutes of this same call)
     *  never loses the job — the SAME shape `runFinishingTool`'s eventual `{pending}` return
     *  carries, built through the one `pendingInfo` helper below so the two can't drift. */
    onSubmitted?: (p: Omit<RunBridgeJobPending, 'pending'>) => void;
}

/** Lost-clip fix (#49/#53): what runBridgeJob() returns when OUR client-side poll
 *  loop gives up before the job is done. NOT an error — the server-side job (and
 *  the fal/provider job behind it) is still running and already billed. Carries the
 *  pollToken so a caller can resume with another runBridgeJob-style poll later
 *  (reload, retry, background sweep) instead of losing the paid clip. */
export interface RunBridgeJobPending {
    pending: true;
    jobId: string;
    pollToken: string;
    manifestId: string;
    modelId?: string;
    message: string;
}

interface RunBridgeJobBody {
    request: GenerationRequest;
    providerKeys: Record<string, string | undefined>;
    preferredProvider?: string;
}

/** BRIDGE: resume door tells "the maker failed the job" apart from "couldn't check now"
 *  (t_98e415b6, 2026-11-07). Thrown ONLY when the Studio Bridge route's `mode:'poll'` leg
 *  reports `{ jobFailed: true, error }` — i.e. the PROVIDER's own async job terminally
 *  failed (status==='FAILED', or a result fetch that never recovered after retries), never
 *  a network blip / 5xx / auth problem on OUR side of checking. `reason` is the maker's own
 *  text, verbatim, never rewritten. A tool card catching this must STOP retrying (the pending
 *  job is dead) instead of keeping it "still being made" forever — any other thrown error
 *  (including a plain poll-side network/5xx failure) stays a plain `Error` so the card keeps
 *  the pending job and retries later, per the existing lost-clip contract (see MAP.md). */
export class BridgeJobFailedError extends Error {
    /** The maker's own failure text, verbatim — never rewritten/summarised. */
    public readonly reason: string;
    /** The maker's own job id, when the server could supply one (best-effort). */
    public readonly jobId?: string;

    constructor(reason: string, jobId?: string) {
        super(reason);
        this.name = 'BridgeJobFailedError';
        this.reason = reason;
        this.jobId = jobId;
    }
}

/** Surfaces a Studio Bridge error response as a loud, readable Error — never a silent swallow.
 *  Distinguishes a terminal maker failure (`{ jobFailed: true, error }`, HTTP 422 from the
 *  `mode:'poll'` leg — see app/api/studio-bridge/route.ts) from every other failure (network,
 *  5xx, auth, bad request), which stays a plain `Error` exactly as before. */
function bridgeErrorFrom(
    data: { error?: string; friendly?: string; jobFailed?: boolean; jobId?: string } | undefined,
    status: number,
): Error {
    if (data?.jobFailed) {
        return new BridgeJobFailedError(data.error || data.friendly || 'The job failed.', data.jobId);
    }
    return new Error(data?.friendly || data?.error || `Studio Bridge failed (HTTP ${status}).`);
}

async function postBridge(body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const { getAuthHeaders } = await import('@/lib/getAuthHeaders');
    const res = await fetch('/api/studio-bridge', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        // SHIP R-11: a finished-but-unusable paid job comes back as jobFailed WITH its `_usage` — the browser's
        // usage list (AD budget, Settings → Usage) gets that row too, never only the server ledger.
        if (data?._usage) (await import('@/lib/fetchAI')).recordUsageFromResponse(data);
        throw bridgeErrorFrom(data, res.status);
    }
    return data;
}

/**
 * Resume door (same ONE door `run()`'s own sweep/resume uses — see MAP.md "Resume door"):
 * one `mode:'poll'` POST against an already-submitted job's pollToken. Returns the SAME shape
 * a poll leg of `runBridgeJob` would — either a done `GenerationResult`-ish body, or another
 * `{pending:true, jobId, pollToken, manifestId, modelId?, message}` if the job is still running.
 * Exported so a caller holding ONLY a saved pollToken (no live request object — e.g.
 * `finishing-tool.ts`'s `resumeFinishingTool`) can resume without resubmitting the paid job.
 */
export async function pollBridgeJobOnce(
    pollToken: string,
    providerKeys: Record<string, string | undefined>,
): Promise<Record<string, unknown>> {
    return postBridge({ mode: 'poll', pollToken, providerKeys });
}


/**
 * Runs one Studio Bridge generation, transparently using submit+poll when the
 * provider that WOULD be chosen (by priority, or `preferredProvider`) declares
 * an asyncLifecycle, and the plain one-shot call otherwise. Feature code calls
 * this ONE function regardless of which path a provider needs.
 */
/** TOOLS-H12b: ONE helper building the `{jobId, pollToken, manifestId, modelId, message}` shape —
 *  the submit-time `onSubmitted` hook and every `{pending}` return below (deadline-exceeded,
 *  a thrown poll, a server-reported `pending`) all build through this, so the three/four spots
 *  can never drift on what a "job still cooking" handle looks like. */
function pendingInfo(
    jobId: string | undefined,
    pollToken: string,
    manifest: { id: string; name: string; models: { id: string }[] },
    request: GenerationRequest,
    message?: string,
): Omit<RunBridgeJobPending, 'pending'> {
    return {
        jobId: jobId ?? '',
        pollToken,
        manifestId: manifest.id,
        modelId: (request as { providerOptions?: { model?: string } }).providerOptions?.model || manifest.models[0]?.id,
        message: message || `${manifest.name} is still being made — StoryTown will bring it in when it lands.`,
    };
}

export async function runBridgeJob(
    body: RunBridgeJobBody,
    options: RunBridgeJobOptions = {},
): Promise<Record<string, unknown>> {
    const { onProgress, timeoutMs = 10 * 60 * 1000, onSubmitted } = options;

    // Determine (client-side, same priority logic the server uses) whether the
    // manifest that WILL be picked needs job mode — this is advisory only; the
    // server re-resolves the same way and is the source of truth for what
    // actually executes.
    const keyBag = buildKeyBag(body.providerKeys);
    const candidates = getVerifiedProvidersForCapability(body.request.capability, keyBag);
    let manifest = candidates[0];
    if (body.preferredProvider) {
        // Picked = runs (proven or not) — look among every keyed engine, as route() does.
        const match = getProvidersForCapability(body.request.capability, keyBag).find(m => m.id === body.preferredProvider);
        if (match) manifest = match;
    }

    if (!manifest?.asyncLifecycle) {
        // ── Plain path — identical to the original one-shot behaviour ──
        return postBridge({ request: body.request, providerKeys: body.providerKeys, preferredProvider: body.preferredProvider });
    }

    // ── Job-mode path — submit, then poll on our own schedule ──
    onProgress?.('submitted');
    const submitData = await postBridge({
        request: body.request,
        providerKeys: body.providerKeys,
        preferredProvider: body.preferredProvider,
        mode: 'submit',
    });
    const pollToken = submitData.pollToken as string | undefined;
    if (!pollToken) throw new Error('Studio Bridge submit returned no pollToken.');
    const jobId = submitData.jobId as string | undefined;

    // TOOLS-H12b: save the job THE MOMENT it is sent — before the first poll, before the next
    // 10 minutes of this same call can be interrupted by a page change/reload. Best-effort: a
    // throwing onSubmitted must never abort an already-submitted, already-billed job.
    if (onSubmitted) {
        try {
            onSubmitted(pendingInfo(jobId, pollToken, manifest, body.request));
        } catch (e) {
            // never let a caller's persistence hook blow up the submit it is trying to save —
            // but say so loudly (house law): the job is NOT saved on the card until this call returns.
            console.error('[runBridgeJob] onSubmitted failed — job not saved on the card yet:', e);
        }
    }

    const deadline = Date.now() + timeoutMs;
    const POLL_INTERVAL_MS = 3000;
    while (true) {
        if (Date.now() > deadline) {
            // Lost-clip fix (#49/#53): the provider job is already submitted and
            // already billable — WE giving up polling must never read as a failure
            // or stop the job existing. Hand back the pollToken so the caller can
            // resume (reload, retry, a background sweep) instead of losing it.
            return { pending: true, ...pendingInfo(jobId, pollToken, manifest, body.request) };
        }
        await new Promise(r => setTimeout(r, POLL_INTERVAL_MS));
        onProgress?.('polling');
        let pollData: Record<string, unknown>;
        try {
            pollData = await postBridge({
                mode: 'poll',
                pollToken,
                providerKeys: body.providerKeys,
            });
        } catch (e) {
            // TOOLS-H12 (lost-clip, 2026-11-08): the job is ALREADY submitted and billed — a
            // transient failure on OUR OWN poll request (aborted fetch on a page nav, laptop
            // sleep ECONNRESET, a 5xx wrapped as a plain Error) must never throw the job away.
            // Only a genuine `BridgeJobFailedError` (the MAKER itself reported the job dead —
            // thrown by `bridgeErrorFrom` only on `data.jobFailed`) is a reason to stop; every
            // other throw degrades to the SAME {pending} shape the deadline-exceeded branch
            // above returns, carrying the jobId/pollToken we already have so the caller can
            // persist and resume it — never resubmit, never lose it on the floor.
            if (e instanceof BridgeJobFailedError) throw e;
            return { pending: true, ...pendingInfo(jobId, pollToken, manifest, body.request) };
        }
        if (pollData.done) return pollData;
        // A server-side 'pending' (the server's OWN deadline inside route()'s default
        // path fired first — shouldn't normally happen on the job-mode poll leg, which
        // calls pollAsyncJob() directly and has no internal deadline, but handled
        // loudly-but-gracefully rather than looping forever on an unexpected shape).
        if (pollData.pending) {
            return {
                pending: true,
                ...pendingInfo(
                    (pollData.jobId as string | undefined) ?? jobId,
                    pollToken,
                    manifest,
                    body.request,
                    pollData.message as string | undefined,
                ),
            };
        }
    }
}

/* ─── Story Town — API Route: /api/studio-bridge ───
 *
 * Generic endpoint that wraps Studio Bridge's `route()` function.
 * Accepts any GenerationRequest (image/video/audio/LLM) and dispatches
 * to the best available provider based on the user's BYOK keys.
 *
 * Why this exists: Studio Bridge's `route()` is server-side only
 * (provider APIs CORS-fail from the browser, plus Node-only deps like `sharp`).
 * Client-side code (e.g. run-modifier.ts) POSTs here instead.
 *
 * BYOK invariant: provider keys come ONLY from the user via `providerKeys`.
 * No env fallback for provider keys. See DIRECTIVE_BYOK_INVARIANT.md.
 *
 * ── Async job mode (t_93381fba JOB 3) ──
 * The default (no `mode`) behaviour below is UNCHANGED: one request, route()
 * runs the whole generation under SERVER_TIMEOUT_MS, response comes back.
 * That works for every sync manifest, but an asyncLifecycle manifest whose
 * real wall-clock exceeds SERVER_TIMEOUT_MS (e.g. fal-iclight's live-measured
 * ~157s vs the 110s budget) gets killed mid-flight even though route()'s own
 * poll loop has a 10-minute ceiling — the HTTP request itself times out first.
 *
 * Fix: `mode: 'submit'` kicks the job off and returns FAST ({ jobId, pollToken }),
 * well under SERVER_TIMEOUT_MS. `mode: 'poll'` checks it once and returns either
 * `{ done: false }` or the final metered result — each poll is its own short
 * request, so no single HTTP call has to stay open for the whole generation.
 * pollToken carries everything poll needs EXCEPT the key (BYOK: providerKeys is
 * always sent fresh in the request body, submit and poll alike) and EXCEPT the
 * heavy image/mask payloads (stripped before encoding — poll only needs the
 * small fields a responseTransformer reads, e.g. capability/resolution/duration).
 */

import { NextRequest, NextResponse } from 'next/server';
import { rateLimit, requestUserKey } from '@/lib/rate-limit';
import '@/lib/studio-bridge/manifests/comfyui-server-wiring'; // side-effect: wires ComfyUI's fs-backed recipe loader (server-only route, safe to import)
import {
    route, MissingKeyError, AllProvidersFailedError, JobStillRunningError, toFriendlyError,
    submitAsyncJob, pollAsyncJob, ProviderJobFailedError, PaidJobUnusableError,
} from '@/lib/studio-bridge';
import { resolveKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import type { GenerationRequest, Capability } from '@/lib/studio-bridge';
import { keyBagFromRequest } from '@/lib/ai/key-bag';
import { respondWithUsage } from '@/lib/respondWithUsage';
import { trimReqForPollToken, encodePollToken, decodePollToken } from '@/lib/studio-bridge/poll-token';

/** Map a Studio Bridge capability to a usage-meter channel (image/video/audio/text). */
function capabilityToUsageChannel(cap: Capability): 'text' | 'image' | 'video' | 'audio' {
    if (cap === 'llm-chat' || cap === 'llm-vision') return 'text';
    if (cap === 'text-to-speech' || cap === 'voice-clone' || cap === 'sound-effects' || cap === 'music-generation') return 'audio';
    if (
        cap === 'text-to-video' || cap === 'image-to-video' || cap === 'video-to-video' ||
        cap === 'video-conditioning' || cap === 'extend-video' || cap === 'motion-control' ||
        cap === 'keyframed-start-end' || cap === 'keyframed-multi' ||
        cap === 'lipsync' || cap === 'performance-transfer'
    ) return 'video';
    return 'image';
}

// ── Next.js Route Segment Config ──
export const maxDuration = 120; // seconds — some providers are slow
export const dynamic = 'force-dynamic';

/** Shape of the POST body. */
interface StudioBridgeRequestBody {
    /** The generation request (image/video/audio/LLM). Required for the default call and 'submit'. */
    request?: GenerationRequest;
    /** All user-supplied API keys (from getProviderConfig()). */
    providerKeys?: Record<string, string | undefined>;
    /** Optional: force a specific provider (bypass priority sorting). */
    preferredProvider?: string;
    /** Async job mode. Omit for the original one-shot behaviour. */
    mode?: 'submit' | 'poll';
    /** 'poll' mode only — the token returned by a prior 'submit' call. */
    pollToken?: string;
}

// trimReqForPollToken/encodePollToken/decodePollToken now live in ./poll-token.ts —
// SHARED with app/api/generate-video/route.ts (t_2185e90a). Never redefine them here.

export async function POST(req: NextRequest) {
    // Per-user speed limit (security hardening 2026-11-27; generous — rate-limit.ts ROUTE_LIMITS)
    if ((await rateLimit(req, 'studio-bridge', requestUserKey(req))).limited) {
        return NextResponse.json({ error: 'Too many requests at once — wait a minute and try again.' }, { status: 429 });
    }
    let body: StudioBridgeRequestBody | undefined;
    try {
        body = (await req.json()) as StudioBridgeRequestBody;
        // A2 (KEY-G1c): poll mode checks an already-running, already-PAID-FOR job — a
        // guest who crossed budget or got turned off mid-flight must still get their
        // result (the provider was already paid); only the budget/active GATE is
        // skipped, the key bag + meter tag are still built normally.
        const keyBag = await resolveKeyBag(
            req,
            keyBagFromRequest(body as unknown as Record<string, unknown>),
            body.mode === 'poll' ? { inFlightJob: true } : undefined,
        ); // KEY-G1 guest pass

        // ── mode: 'poll' — check one in-flight async job, no `request` needed ──
        if (body.mode === 'poll') {
            if (!body.pollToken) {
                return NextResponse.json({ error: 'Missing pollToken for poll mode', code: 'BAD_REQUEST' }, { status: 400 });
            }
            const { manifestId, pollUrl, sent, req: savedReq, submittedAt, generationId } = decodePollToken(body.pollToken);
            const t0 = Date.now();

            // BRIDGE review fix (t_2abe1613): only a job the MAKER failed counts as failed.
            // `asyncLifecycle.poll()` throws `ProviderJobFailedError` ONLY at the exact point
            // it reads the provider's own terminal-failure status (status==='FAILED' etc —
            // every manifest's poll() now throws THIS class there, never a plain Error). Any
            // OTHER throw reaching here (a result-fetch blip on an already-COMPLETED/already-
            // BILLED job — fal-queue.ts's `result()` rethrowing a network/5xx hiccup after
            // status==='COMPLETED' — or our own bug: unknown manifest, bad responseTransformer)
            // is NOT the maker failing the job and must NOT drop a paid clip. So: a
            // ProviderJobFailedError becomes `{jobFailed:true}` (422, stop polling, the maker
            // said no); anything else rethrows to the generic handler below, which answers a
            // plain 500 and leaves the pending job to be retried on the next poll. Never fold
            // the two together again — that was exactly this card's bug.
            let outcome: Awaited<ReturnType<typeof pollAsyncJob>>;
            try {
                outcome = await pollAsyncJob(manifestId, pollUrl, keyBag, savedReq, sent as never, generationId);
            } catch (pollErr) {
                if (!(pollErr instanceof ProviderJobFailedError)) throw pollErr;
                const reason = pollErr.message;
                // SHIP R-11 (owner rule): the maker accepted AND finished a paid job we can't use → its Usage row is
                // still written (success:false = nothing landed), then the job stops being checked.
                if (pollErr instanceof PaidJobUnusableError) {
                    return respondWithUsage({ jobFailed: true, error: reason, jobId: generationId }, {
                        channel: capabilityToUsageChannel(savedReq.capability), task: savedReq.capability,
                        provider: pollErr.provider, model: pollErr.model,
                        latencyMs: typeof submittedAt === 'number' && submittedAt > 0 ? Date.now() - submittedAt : Date.now() - t0,
                        estimatedCost: pollErr.charged, success: false, generationId,
                    }, req, 422);
                }
                // GPU TEST H3: a GPU job that RAN and failed used GPU time — its Usage row (failed, its time; the money
                // stays on the rental's own row) by the SAME path as fal's R-11 row above.
                if (manifestId === 'comfyui') {
                    return respondWithUsage({ jobFailed: true, error: reason, jobId: generationId }, {
                        channel: capabilityToUsageChannel(savedReq.capability), task: savedReq.capability,
                        provider: 'comfyui', model: `your GPU time · ${pollUrl.split('|||')[2] || 'GPU recipe'}`,
                        latencyMs: typeof submittedAt === 'number' && submittedAt > 0 ? Date.now() - submittedAt : Date.now() - t0,
                        estimatedCost: 0, success: false, generationId,
                    }, req, 422);
                }
                return NextResponse.json({ jobFailed: true, error: reason, jobId: generationId }, { status: 422 });
            }

            if (!outcome.done) {
                // Honest job progress: the maker's own place in line / phase when it said (else just "not done").
                return NextResponse.json({ done: false, ...(outcome.state ? { state: outcome.state } : {}), ...(outcome.place ? { place: outcome.place } : {}) });
            }

            // ── Job finished on this poll — meter it exactly once, same as the sync path ──
            // Latency = the whole job (submit → done), which is what the user waited; the last
            // poll alone read ~0.3s for a 4½-minute IC-Light job (Axon live test 2026-10-13).
            const latencyMs = typeof submittedAt === 'number' && submittedAt > 0 ? Date.now() - submittedAt : Date.now() - t0;
            const cap = savedReq.capability;
            const model = (outcome.result.metadata?.model as string | undefined) || outcome.result.provider;
            return respondWithUsage(
                { done: true, ...outcome.result },
                {
                    channel: capabilityToUsageChannel(cap),
                    task: cap,
                    provider: outcome.result.provider,
                    model,
                    latencyMs,
                    estimatedCost: outcome.result.cost ?? 0,
                    success: true,
                    generationId: outcome.result.generationId,
                },
                req,
            );
        }

        // ── mode: 'submit' and the default (no mode) path both need `request` ──
        if (!body?.request?.capability) {
            return NextResponse.json(
                { error: 'Missing request.capability', code: 'BAD_REQUEST' },
                { status: 400 },
            );
        }

        // ── mode: 'submit' — kick off an async job fast, return a pollToken ──
        if (body.mode === 'submit') {
            const submission = await submitAsyncJob(body.request, keyBag, body.preferredProvider);
            const pollToken = encodePollToken({
                manifestId: submission.manifestId,
                pollUrl: submission.pollUrl,
                sent: submission.sent,
                req: trimReqForPollToken(body.request),
                submittedAt: Date.now(),
                generationId: submission.generationId,
            });
            return NextResponse.json({ jobId: submission.jobId, pollToken });
        }

        // ── Default (no mode) — unchanged original one-shot behaviour ──
        // Route through Studio Bridge — picks the best provider with an available key.
        // ── LOUD-ERRORS house law: bound the provider call with a server time budget ──
        // Without this, a stalled provider fetch (e.g. Gemini image-edit) pends FOREVER
        // on local Next dev (no Vercel maxDuration to enforce a 504). We abort just under
        // the 120s Vercel cap (route segment maxDuration above) so the client always gets
        // a specific error toast instead of a stuck 'Editing…'. The signal is threaded
        // route() → executeManifest() → fetch(signal), and route() converts the abort into
        // a loud "Provider <id> timed out after Ns" AllProvidersFailedError.
        const SERVER_TIMEOUT_MS = 110_000; // just under the 120s route maxDuration cap
        const t0 = Date.now();
        const result = await route(body.request, keyBag, {
            preferredProvider: body.preferredProvider,
            signal: AbortSignal.timeout(SERVER_TIMEOUT_MS),
            timeoutMs: SERVER_TIMEOUT_MS,
        });

        const latencyMs = Date.now() - t0;

        // ── Meter the call exactly like the legacy routes do ──
        // respondWithUsage is the sole Supabase usage writer; it attaches _usage to
        // the response and inserts the usage_events row. projectId is read from the
        // x-project-id header (already sent by getAuthHeaders on the client), so
        // bridge calls roll up under the active project, not "Unassigned".
        const cap = body.request.capability;
        const model = (result.metadata?.model as string | undefined) || result.provider;
        return respondWithUsage(
            result,                       // GenerationResult: { provider, capability, outputUrl, outputBase64?, cdnUrl?, cost, metadata? }
            {
                channel: capabilityToUsageChannel(cap),
                task: cap,                // e.g. 'inpaint', 'upscale', 'character-composite'
                provider: result.provider,
                model,
                latencyMs,
                estimatedCost: result.cost ?? 0,
                success: true,
                generationId: result.generationId,
            },
            req,
        );
    } catch (err) {
        // Lost-clip fix (#49/#53): route()'s poll loop gave up before the provider
        // finished — the job is still running and already billed. This is NOT an
        // error: hand back a pollToken (key-free, same shape 'submit' mode builds)
        // so the client — or a reload — can resume with mode:'poll' and still catch
        // the result when it lands, instead of the clip being silently lost. Must
        // come before guestErrorResponse/toFriendlyError below — neither knows this
        // class and would otherwise turn it into a generic error response.
        if (err instanceof JobStillRunningError) {
            const pending = err.toPendingJob();
            const pollToken = encodePollToken({
                manifestId: pending.manifestId,
                pollUrl: pending.pollUrl,
                sent: pending.sent,
                req: trimReqForPollToken(body?.request as GenerationRequest),
                submittedAt: Date.now(),
                generationId: pending.generationId,
            });
            return NextResponse.json({ pending: true, jobId: pending.jobId, pollToken, message: pending.message });
        }

        // ── Guest pass: a 402 (budget/off/not-set-up) must reach the browser verbatim,
        // BEFORE the friendly-error mapper or MissingKeyError/AllProvidersFailedError
        // handling below gets a chance to turn it into a generic message. ──
        const g = guestErrorResponse(err);
        if (g) return g;

        // ── Plain-English mapper — additive, never replaces the raw detail below.
        // Wrapped defensively: a bug in the mapper must never swallow the real error.
        let friendlyInfo: ReturnType<typeof toFriendlyError> | null = null;
        try {
            friendlyInfo = toFriendlyError(err, (err as { capability?: Capability })?.capability);
        } catch (mapErr) {
            console.error('[studio-bridge] toFriendlyError failed:', mapErr);
        }

        // ── MissingKeyError: no provider has a key for this capability ──
        if (err instanceof MissingKeyError) {
            return NextResponse.json(
                {
                    error: err.message,
                    requiredEnvVars: err.requiredEnvVars,
                    code: 'MISSING_KEY',
                    friendly: friendlyInfo?.friendly,
                    provider: friendlyInfo?.provider,
                },
                { status: 400 },
            );
        }

        // ── AllProvidersFailedError: every provider tried and failed ──
        if (err instanceof AllProvidersFailedError) {
            return NextResponse.json(
                {
                    error: err.message,
                    errors: err.errors,
                    code: friendlyInfo?.code ?? 'ALL_FAILED',
                    friendly: friendlyInfo?.friendly,
                    provider: friendlyInfo?.provider,
                    // Machine-readable sub-kind (e.g. 'content-blocked') so the AD
                    // can tell a maker content refusal from a broken key/engine.
                    // `detail` is the verbatim upstream body — the Bell's DETAIL
                    // line, never the headline (house law: loud, but plain).
                    ...(err.kind ? { kind: err.kind } : {}),
                    ...(err.detail ? { detail: err.detail } : {}),
                },
                { status: 500 },
            );
        }

        // ── Unknown error ──
        console.error('[studio-bridge] Unexpected error:', err);
        return NextResponse.json(
            {
                error: err instanceof Error ? err.message : 'Studio bridge failed',
                code: friendlyInfo?.code ?? 'INTERNAL',
                friendly: friendlyInfo?.friendly,
                provider: friendlyInfo?.provider,
            },
            { status: 500 },
        );
    }
}

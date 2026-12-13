/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Generic Routing Layer
   
   Unified dispatcher that replaces the duplicated routing logic
   in routeImage() and routeVideo(). Uses ProviderManifest's
   request/response transformers to dispatch to any provider.
   
   MGP FINISH: route() does NOT write to Supabase — that's handled
   by respondWithUsage (image/video/audio) and generateText() (LLM).
   This avoids double-counting since image-router/video-router choose
   bridge-vs-legacy at runtime, and the handler always calls
   respondWithUsage regardless. route() becomes the sole writer at
   Step 5 after legacy bypasses are deleted.
   ═══════════════════════════════════════════════════════════════ */

import type {
    ProviderManifest,
    Capability,
    GenerationRequest,
    GenerationResult,
    SentPayloadInfo,
    MappedError,
    PendingJob,
} from './types';
import { CAPABILITY_CATEGORY } from './types';
import type { KeyBag } from '@/lib/ai/key-bag';
import { resolveKey } from '@/lib/ai/key-bag';
import { after } from 'next/server';
import { meterGuestCost, meterGuestCostLater } from './guest-pass';
import { getProviderById, getProvidersForCapability, getVerifiedProvidersForCapability, PROVIDER_ALIASES, retiredPickMessage } from './registry';
import { recordAICall } from '@/lib/llm/llmLogger';
import { syncComfyUICapabilities } from './manifests/comfyui';
import type { AIChannel } from '@/lib/llm/llmTypes';
import { isPcmWav } from './audio-transcode';
import { parseFalContentBlock, contentBlockMessage, extractHttpFromMessage } from './fal-content-block';
import { ProviderJobFailedError, PaidJobUnusableError } from './provider-job-failed';
import { takeFalQueueState } from './fal-queue';
import { assertFetchableUrl, BlockedUrlError, guardedFetch } from '@/lib/net-guard';
import { installServerUrlFetch } from '@/lib/ai/provider-utils';
import { noteBridgeCall } from '@/lib/app-events/bridge-hook'; // app-events: ONE row per bridge call (ok or error)
import { xrayStep, xrayDone } from '@/lib/xray/track'; // X-Ray markers (dev-only, xray/reports/job5-tracker-spots.md)

// provider-utils urlToBase64 is client-bundled; give it the server's SSRF-guarded fetch (security hardening 2026-11-27).
installServerUrlFetch(url => guardedFetch(url));

// ─── Capability → AIChannel mapping (in-memory ring buffer) ───

function capabilityToChannel(cap: Capability): AIChannel {
    if (cap.startsWith('text-to-image') || cap === 'image-edit' || cap === 'character-composite' || cap === 'character-angle' || cap === 'inpaint' || cap === 'upscale' || cap === 'remove-background' || cap === 'outpaint' || cap === 'relight' || cap === 'instruct-edit') return 'image';
    if (cap.startsWith('text-to-video') || cap === 'image-to-video' || cap === 'video-to-video' || cap === 'extend-video' || cap === 'motion-control' || cap === 'keyframed-start-end' || cap === 'keyframed-multi') return 'video';
    if (cap === 'text-to-speech' || cap === 'voice-clone') return 'voice';
    if (cap === 'sound-effects') return 'sfx';
    if (cap === 'music-generation') return 'music';
    if (cap === 'lipsync') return 'lipsync';
    if (cap === 'performance-transfer') return 'perf-transfer';
    if (cap === 'llm-chat' || cap === 'llm-vision') return 'text';
    return 'image'; // fallback
}



// ─── Error Types ───

/**
 * Turns a manifest's `MappedError` into the loud Error that travels up through
 * route() → the API route → the Bell.
 *
 * The MESSAGE is always the plain `userMessage` (house law: the headline is
 * for humans). But a manifest can also attach machine-readable facts —
 * `kind` ('content-blocked', card AD-13) and the verbatim upstream `detail` —
 * and those MUST survive the collapse to a `string`-only Error, or callers
 * (the AD) cannot tell a maker content refusal apart from a broken key.
 * We carry them as non-enumerable-ish own props on the Error so both the
 * API route (`.kind`/`.detail`) and toFriendlyError() (message text) can read
 * them without changing the thrown type.
 */
export function mappedErrorToError(mapped: MappedError): Error {
    const err = new Error(mapped.userMessage);
    const bag = err as unknown as Record<string, unknown>;
    if (mapped.kind) bag.kind = mapped.kind;
    if (mapped.detail) bag.detail = mapped.detail;
    bag.category = mapped.category;
    // AD-R1: `retryable` used to be dropped here — a manifest's errorMapper set it on
    // MappedError but nothing carried it past this collapse to a plain Error, so no
    // caller could ever read it back. Carry it the same way as `category`.
    bag.retryable = mapped.retryable;
    if (mapped.retryAfterMs != null) bag.retryAfterMs = mapped.retryAfterMs;
    return err;
}

/** AD-R1: reads `Retry-After` off a raw provider HTTP response (seconds or an
 *  HTTP-date), in ms — undefined when the header is absent or unparsable. Never
 *  guessed/defaulted; manifests don't see headers, so this must run where the
 *  real `Response` is still in scope (executeManifest), not in errorMapper. */
function retryAfterMsFromResponse(response: Response): number | undefined {
    const header = response.headers?.get?.('retry-after');
    if (!header) return undefined;
    const seconds = Number(header);
    if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
    const asDate = Date.parse(header);
    if (!Number.isNaN(asDate)) return Math.max(0, asDate - Date.now());
    return undefined;
}

export class StudioBridgeError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'StudioBridgeError';
    }
}

/**
 * Lost-clip fix (#49/#53, t_3f253758): thrown when OUR poll loop/deadline gives up
 * before the provider is done — NEVER cancel the job in this case (it already bills).
 * This is NOT a generation failure: route()'s catch rethrows it unwrapped (skips
 * AllProvidersFailedError wrapping, skips metering, skips the ring-buffer failure
 * record) and the one caller that builds the HTTP response (app/api/studio-bridge/
 * route.ts) turns it into a 200 {pending:true, jobId, pollToken, message} instead of
 * an error. Carries everything jobStatus()/pollAsyncJob() needs to resume.
 */
export class JobStillRunningError extends StudioBridgeError {
    public readonly jobId: string;
    public readonly manifestId: string;
    public readonly pollUrl: string;
    public readonly sent: SentPayloadInfo | null;
    public readonly generationId?: string;
    /** t_2185e90a: the GenerationRequest actually dispatched (set by a caller, e.g.
     *  video-router.ts's Studio Bridge intercept, which transforms the top-level API
     *  body into a different shape before calling route()). A direct /api/studio-bridge
     *  caller never needs this — it already has `body.request` to trim. A caller that
     *  routes THROUGH a translation layer (routeVideo()) must attach the translated
     *  request here before rethrowing, or the resume pollToken would lack the fields
     *  a responseTransformer reads back (aspect/resolution/duration/fps/camera etc). */
    public requestForResume?: GenerationRequest;

    constructor(info: Omit<PendingJob, 'pending'>) {
        super(info.message);
        this.name = 'JobStillRunningError';
        this.jobId = info.jobId;
        this.manifestId = info.manifestId;
        this.pollUrl = info.pollUrl;
        this.sent = info.sent;
        this.generationId = info.generationId;
    }

    /** Builds the PendingJob payload shape for a caller that wants the plain object. */
    toPendingJob(): PendingJob {
        return {
            pending: true,
            jobId: this.jobId,
            manifestId: this.manifestId,
            pollUrl: this.pollUrl,
            sent: this.sent,
            generationId: this.generationId,
            message: this.message,
        };
    }
}

export class MissingKeyError extends StudioBridgeError {
    public readonly requiredEnvVars: string[];
    /** Capability this error was thrown for — read by toFriendlyError(). */
    public readonly capability: Capability;

    /**
     * unverifiedBlocked: providers that DO have a usable key in the caller's
     * keyBag for this capability, but were filtered out by
     * getVerifiedProvidersForCapability() because wireVerified is false.
     * When this is non-empty, a key IS present — the real problem is "not
     * switched on yet", not "add a key" — so the message says that plainly
     * instead of telling the user to set a key they already set (t_4d00c360).
     */
    constructor(
        capability: Capability,
        requiredEnvVars: string[],
        unverifiedBlocked: { name: string; organization: string }[] = [],
    ) {
        let message: string;
        if (unverifiedBlocked.length > 0) {
            const names = unverifiedBlocked.map(p => `${p.organization} ${p.name}`).join(', ');
            message =
                `No verified provider available for "${capability}" yet. ` +
                `${names} ${unverifiedBlocked.length === 1 ? 'has' : 'have'} a key but ${unverifiedBlocked.length === 1 ? 'is' : 'are'} not switched on ` +
                `(not yet live-tested) — use a different provider for now, or ask the owner to verify and flip it on.`;
        } else {
            const envList = requiredEnvVars.join(', ');
            message =
                `No provider available for "${capability}". ` +
                `Set one of these API keys: ${envList}. ` +
                `Add one in Settings — BYOK, no server fallback.`;
        }
        super(message);
        this.name = 'MissingKeyError';
        this.requiredEnvVars = requiredEnvVars;
        this.capability = capability;
    }
}

export class AllProvidersFailedError extends StudioBridgeError {
    public readonly errors: string[];

    /**
     * Machine-readable sub-kind, when the failure is a known class. Set to
     * 'content-blocked' (card AD-13) when the maker's content check — not a
     * broken key/engine — refused the job, so callers (the AD, the API route
     * `code`) can react differently. Undefined for every other failure.
     */
    public readonly kind?: string;

    /** Verbatim upstream detail backing `kind` (Bell detail line — never the headline). */
    public readonly detail?: string;

    /**
     * AD-R1: the failure's `ErrorCategory` (rate_limited/network/timeout/
     * model_unavailable/content_filtered/…), carried over from whichever
     * manifest.errorMapper (or route()'s own abort/network detection) classified
     * it — so a caller (the AD's chat route) can tell WHAT KIND of failure this
     * was without re-parsing message text. Undefined only when nothing could
     * classify it (never guessed).
     */
    public readonly category?: string;

    /** Whether the AD/caller may safely retry this exact failure. Undefined
     *  when category is also undefined (nothing classified it). */
    public readonly retryable?: boolean;

    /** How long to wait before retrying, in ms — set ONLY when the provider's
     *  own `Retry-After` header carried a value (never guessed/defaulted). */
    public readonly retryAfterMs?: number;

    constructor(
        capability: Capability,
        errors: string[],
        extra?: { kind?: string; detail?: string; category?: string; retryable?: boolean; retryAfterMs?: number },
    ) {
        super(
            `All providers failed for "${capability}":\n${errors.join('\n')}`
        );
        this.name = 'AllProvidersFailedError';
        this.errors = errors;
        this.kind = extra?.kind;
        this.detail = extra?.detail;
        this.category = extra?.category;
        this.retryable = extra?.retryable;
        this.retryAfterMs = extra?.retryAfterMs;
    }
}

// ─── Route Options ───

export interface RouteOptions {
    /** Force a specific provider (bypass priority sorting) */
    preferredProvider?: string;

    /** Signal for cancellation / server time-budget abort */
    signal?: AbortSignal;

    /**
     * Server time-budget in ms (informational). Used ONLY to phrase the loud
     * timeout error ("timed out after Ns"); the actual abort is driven by `signal`
     * (typically AbortSignal.timeout(timeoutMs) created by the caller).
     */
    timeoutMs?: number;

}

// ─── The Router ───

/**
 * Generic routing function. Dispatches a GenerationRequest through
 * the manifest registry to the best available provider.
 *
 * NOTE: route() does NOT write to Supabase. Supabase recording is
 * handled by the caller (respondWithUsage for media, generateText
 * for LLM). This avoids double-counting during the migration period
 * where image-router/video-router choose bridge-vs-legacy at runtime.
 *
 * Flow:
 * 1. Find providers for the capability (filtered by available keys)
 * 2. Apply preferred-provider override if specified
 * 3. For each provider (priority order):
 *    a. Resolve the API key
 *    b. Transform request via manifest.requestTransformer
 *    c. If manifest.asyncLifecycle → submit/poll, else direct fetch
 *    d. Transform response via manifest.responseTransformer
 *    e. On success → return. On failure → try next provider.
 * 4. If all fail → throw AllProvidersFailedError
 */
export async function route(
    req: GenerationRequest,
    keyBag: KeyBag,
    options?: RouteOptions,
): Promise<GenerationResult> {
    // M3.3: Only wire-verified manifests execute through the generic executor.
    // Unverified manifests (wireVerified: false) stay on legacy execute() until live-tested.
    await gpuRecipesRead(options?.preferredProvider);
    const manifest = resolveManifestForCapability(req.capability, keyBag, options?.preferredProvider);
    refuseRetiredModel(manifest, req);
    xrayStep('ai-hub', 'Provider chosen', { capability: req.capability, provider: manifest.id });

    // ── Execute the chosen provider (NO silent cross-provider fallback) ──
    // Owner rule: work as designed or error. We pick the best/forced provider and run
    // it. If it fails, we surface THAT error — we do NOT quietly switch to a different
    // provider (which would bill a provider the user never chose, and hide the real
    // failure). To restore multi-provider resilience, wrap this in a loop over
    // getVerifiedProvidersForCapability() and `continue` on failure instead of `throw`.
    const errors: string[] = [];
    const t0 = Date.now();
    try {
        const result = await executeManifest(manifest, req, keyBag, options?.signal);
        const latencyMs = Date.now() - t0;
        xrayDone('ai-hub', 'Model replied', { provider: manifest.id, ms: latencyMs });
        // Cost comes from the execution result — the manifest's responseTransformer
        // computes it after execution with real model, real units. costEstimator
        // is pre-flight UI only. Never fall back to models[0].costPerUnit — it's
        // a flat per-unit price that ignores which model was dispatched and how
        // many units were consumed (tokens, seconds, images).
        const cost = result.cost ?? 0;

        // ── In-memory ring buffer (dev debugger) ──
        recordAICall({
            channel: capabilityToChannel(req.capability),
            task: 'general',
            source: 'studio-bridge',
            provider: manifest.id,
            model: manifest.models[0]?.id,
            latencyMs,
            estimatedCost: cost,
            success: true,
        });

        // KEY-G1b: meter guest spend here — ONE of the 4 places app-wide that does this.
        // after() only works inside a real request scope (API route handler); outside one
        // (direct executeManifest() callers like bridge-test, or tests) it throws
        // SYNCHRONOUSLY — fall back to firing meterGuestCost immediately in that case.
        try {
            after(() => meterGuestCost(keyBag, cost));
        } catch {
            void meterGuestCost(keyBag, cost);
        }

        return result;
    } catch (err) {
        const latencyMs = Date.now() - t0;

        // Lost-clip fix (#49/#53): our poll loop gave up before the provider finished —
        // this is NOT a failure (the job is still running, already paid for). Rethrow
        // AS-IS, unwrapped, with no metering (nothing to meter yet — pollAsyncJob meters
        // exactly once when the job actually completes) and no ring-buffer failure
        // record. The one caller that cares (the studio-bridge API route) catches this
        // specific class and turns it into a 200 {pending:true, jobId, pollToken}
        // response instead of an error.
        if (err instanceof JobStillRunningError) {
            throw err;
        }

        // ── LOUD timeout: translate a vague AbortError into a specific message ──
        // When the caller passes options.signal = AbortSignal.timeout(ms), a stalled
        // provider fetch rejects with a DOMException ('TimeoutError'/'AbortError') whose
        // message is generic ("The operation was aborted"). Surface a specific, loud
        // error naming the provider and budget instead of a silent/opaque failure.
        // This is the core of the bug fix: no infinite pend, no vague catch.
        const isAbort =
            (err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError')) ||
            (err instanceof Error && err.name === 'AbortError') ||
            options?.signal?.aborted === true;
        let msg: string;
        let contentBlocked: { userMessage: string; detail: string } | null = null;

        // ── AD-R1: structured fields a manifest's errorMapper already attached ──
        // (via mappedErrorToError) survive on the plain Error as own props. Pull them
        // BEFORE we collapse everything to a message string below, so the caller (the
        // AD's chat route) can tell WHAT KIND of failure this was instead of re-parsing
        // text. Abort/timeout is classified fresh (it never reached errorMapper).
        const errBag = err instanceof Error ? (err as unknown as Record<string, unknown>) : undefined;
        let category = errBag?.category as string | undefined;
        let retryable = errBag?.retryable as boolean | undefined;
        const retryAfterMs = errBag?.retryAfterMs as number | undefined;

        if (isAbort) {
            const secs = options?.timeoutMs ? Math.round(options.timeoutMs / 1000) : undefined;
            msg = secs !== undefined
                ? `Provider ${manifest.id} timed out after ${secs}s (server budget). The request was aborted before the provider responded.`
                : `Provider ${manifest.id} timed out (request aborted before the provider responded).`;
            category = 'timeout';
            retryable = true;
        } else {
            msg = err instanceof Error ? err.message : String(err);
        }

        // ── Connection-level failure (DNS/TCP reset/fetch rejected) ──
        // This NEVER reaches a manifest's errorMapper — the fetch() call itself threw
        // before any HTTP response existed, so `category` is still unset at this point.
        // Classify from the message text (same house pattern as friendly-error.ts's
        // classifyMessage) rather than leaving it to fall through as a plain 'unknown'.
        if (!isAbort && category === undefined) {
            if (/\b(fetch failed|failed to fetch|network ?error|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|socket hang up|getaddrinfo)\b/i.test(msg)) {
                category = 'network';
                retryable = true;
            }
        }

        // ── Content-check refusal that arrived through the ASYNC path ──
        // Async fal manifests (submit → poll → result) throw their OWN Errors,
        // whose message carries the verbatim `HTTP 422: {"detail":[…"type":
        // "content_policy_violation"…]}`. They never reach errorMapper, so the
        // plain wording has to happen HERE — otherwise the user sees raw JSON
        // (card AD-13). A sync manifest that already mapped it sets `.kind` on
        // the thrown Error (mappedErrorToError) and is left as-is.
        const alreadyMapped = (err as { kind?: string } | null)?.kind === 'content-blocked';
        if (!isAbort && !alreadyMapped) {
            const http = extractHttpFromMessage(msg);
            if (http) {
                const block = parseFalContentBlock(http.status, http.body);
                if (block.blocked) {
                    contentBlocked = {
                        userMessage: contentBlockMessage(manifest.models[0]?.name || manifest.name),
                        detail: block.detail,
                    };
                    msg = contentBlocked.userMessage;
                }
            }
        }
        errors.push(`${manifest.id}: ${msg}`);
        // ▼ FULL STACK TRACE — the repeating frames name the recursing function
        console.error(`[studio-bridge] ${manifest.id} FULL STACK:\n`, err instanceof Error ? err.stack : err);

        // ── In-memory ring buffer (dev debugger) ──
        recordAICall({
            channel: capabilityToChannel(req.capability),
            task: 'general',
            source: 'studio-bridge',
            provider: manifest.id,
            model: manifest.models[0]?.id,
            latencyMs,
            estimatedCost: 0,
            success: false,
            error: msg,
        });

        // No fallback: fail on the chosen provider rather than silently trying another.
        // A content-check refusal carries kind:'content-blocked' + the verbatim
        // detail, so the AD/API can tell it apart from a broken key or engine.
        throw new AllProvidersFailedError(
            req.capability,
            errors,
            {
                kind: contentBlocked ? 'content-blocked' : undefined,
                detail: contentBlocked?.detail,
                // AD-R1: a freshly-detected async content-block (contentBlocked) always
                // overrides to content_filtered/not-retryable; otherwise carry whatever
                // this catch classified above (manifest errorMapper, abort→timeout, or
                // the connection-level network regex).
                category: contentBlocked ? 'content_filtered' : category,
                retryable: contentBlocked ? false : retryable,
                retryAfterMs,
            },
        );
    }
}

// ─── Manifest Resolution (shared by route() and the async job-mode endpoint) ───

/**
 * Picks the manifest that WOULD run for a capability — same priority-ordering +
 * preferredProvider override logic as route(), but returns the manifest itself
 * rather than executing it. Used by /api/studio-bridge's job-mode (submit) so the
 * endpoint can decide submit-vs-sync without duplicating the picking logic.
 * Throws MissingKeyError when no verified provider has a usable key (identical to
 * route()'s own guard).
 */
/** LTX-2 (live 2026-11-12: "The picked engine (comfyui) can't do image to video" for the text-and-image LTX recipe):
 *  your GPU's capabilities are its /workflows recipes, read ASYNC (the manifest starts as text-to-image only and the
 *  module-load read runs before the server hooks exist). A picked GPU reads them BEFORE the capability check. */
async function gpuRecipesRead(preferredProvider?: string): Promise<void> {
    if (preferredProvider && (PROVIDER_ALIASES[preferredProvider] ?? preferredProvider) === 'comfyui') await syncComfyUICapabilities();
}

/** LTX-LATEST (owner 2026-12-10): ONE retired model of a live door (ModelSpec.retiringAt passed — fal's LTX-2 19B) is
 *  refused BEFORE anything is sent, in the maker-retired words — never submitted into a dead endpoint. */
export function refuseRetiredModel(manifest: ProviderManifest, req: GenerationRequest): void {
    const spec = manifest.models.find(m => m.id === req.providerOptions?.model);
    if (spec?.retiringAt && spec.retiringAt.slice(0, 10) <= new Date().toISOString().slice(0, 10)) {
        throw new Error(`${spec.name} was retired by its maker on ${spec.retiringAt.slice(0, 10)}${spec.retiringNote ? ` — ${spec.retiringNote}` : ''}. Nothing was sent. Pick another engine.`);
    }
}

export function resolveManifestForCapability(
    capability: Capability,
    keyBag: KeyBag,
    preferredProvider?: string,
): ProviderManifest {
    // Owner rule (2026-11-09): PICKED = runs; AUTO = proven first. A named engine runs with just a key
    // (its proof run is how it gets proven, never what unlocks it). "Best available" stays on proven engines.
    const pickedId = preferredProvider ? (PROVIDER_ALIASES[preferredProvider] ?? preferredProvider) : undefined;
    const available = pickedId
        ? getProvidersForCapability(capability, keyBag).filter(m => m.wireVerified || m.id === pickedId)
        : getVerifiedProvidersForCapability(capability, keyBag);
    // VIDEO-GRID (2026-11-11): a PICKED door whose own MODEL states the ability (e.g. Runway Act-Two,
    // 'performance-transfer') runs it, though the door-wide list doesn't carry it (that list feeds the menus —
    // widening it would add the job to every sibling model). Never for "best available".
    if (pickedId && !available.some(m => m.id === pickedId)) {
        const door = getProviderById(pickedId);
        const key = door ? resolveKey(keyBag, door.auth.envVar) : '';
        if (door && !door.comingSoon && key && door.models.some(x => x.capabilities?.includes(capability))) available.push(door);
    }

    if (preferredProvider) {
        const retired = retiredPickMessage(preferredProvider);
        if (retired) throw new Error(retired);
        // A maker-closed door (retiringAt passed — fal's Video Upscaler answered 410 on 2026-12-08) is refused BEFORE
        // anything is sent or billed; a saved pick says so instead of submitting into a dead endpoint.
        const door = pickedId ? getProviderById(pickedId) : undefined;
        if (door?.retiringAt && door.retiringAt.slice(0, 10) <= new Date().toISOString().slice(0, 10)) {
            throw new Error(`${door.name} was retired by its maker on ${door.retiringAt.slice(0, 10)}${door.retiringNote ? ` — ${door.retiringNote}` : ''}. Nothing was sent. Pick another engine.`);
        }
    }

    if (available.length === 0) {
        // Compute which keys WOULD enable this capability (unfiltered — for the error message)
        const allForCap = getProvidersForCapability(capability);
        const needed = allForCap.map(m => m.auth.envVar);

        // ── t_4d00c360: distinguish "no key" from "key present, provider not verified" ──
        // getProvidersForCapability(capability, keyBag) filters to providers the
        // caller HAS a usable key for; getVerifiedProvidersForCapability() additionally
        // requires wireVerified. If that keyed set is non-empty but `available` (the
        // verified subset) is empty, the user DOES have a key — every provider it
        // matches is simply unverified — so say that plainly instead of telling them
        // to "set" a key they already set.
        const keyedForCap = getProvidersForCapability(capability, keyBag);
        const unverifiedBlocked = keyedForCap
            .filter(m => !m.wireVerified)
            .map(m => ({ name: m.name, organization: m.organization }));
        throw new MissingKeyError(capability, needed, unverifiedBlocked);
    }

    const ordered = [...available];
    if (preferredProvider) {
        // Retired ids (google-veo / -fast / -lite → google-omni) come from old
        // saved projects. Resolve the alias BEFORE matching so those projects
        // keep working instead of stopping loudly on a name that no longer exists.
        const preferredId = PROVIDER_ALIASES[preferredProvider] ?? preferredProvider;
        const idx = ordered.findIndex(m => m.id === preferredId);
        if (idx > 0) {
            const [preferred] = ordered.splice(idx, 1);
            ordered.unshift(preferred);
        }
        // 2026-10-18 (house law: honesty — "the exact model that ran"): when the user PICKED an engine that
        // can't do this job (or has no key / isn't verified), say so loudly. Before, this silently ran the
        // bridge's first choice instead (a Seedance 4K request quietly became a Veo 4K clip).
        if (idx < 0) {
            const picked = getProvidersForCapability(capability).find(m => m.id === preferredId);
            // (A picked engine with a key is always in `available`, so a found `picked` = no key.)
            throw new Error(picked
                ? `${picked.models[0]?.name ?? picked.name} needs a ${picked.organization} key. Add one in Settings → Keys. StoryTown won't swap in a different model.`
                : `The picked engine (${preferredProvider}) can't do ${capability.replace(/-/g, ' ')}. Pick another model.`);
        }
    }
    return ordered[0];
}

/** The model a request names must be ON this door (wireOwner models are sent elsewhere). Called by every
 *  sender here (executeManifest + submitAsyncJob) so no paid send skips it. */
export function refuseModelNotOnDoor(manifest: ProviderManifest, req: GenerationRequest): void {
    const requestedModelId = req.providerOptions?.model as string | undefined;
    if (requestedModelId) {
        const requestedModel = manifest.models.find(m => m.id === requestedModelId);
        if (requestedModel?.wireOwner) {
            throw new Error(`${requestedModel.name} runs only from the Recast tool, not through this door.`);
        }
        // MONEY-GRID (2026-11-11): a picture model this door doesn't list would be silently swapped by the
        // manifest's own default (nano-banana turned an unknown id into Nano Banana 2; bible-auto-roll sent
        // fal's old 'fal-ai/nano-banana-pro' id for a Nano Banana 2 pick). Refuse before any money moves.
        // ponytail: pictures only — video/sound doors take wire aliases in providerOptions.model; extend per door.
        if (!requestedModel && !manifest.local && manifest.models.length > 0
            && CAPABILITY_CATEGORY[req.capability] === 'image') {
            throw new Error(`${manifest.name} has no model "${requestedModelId}" (it has: ${manifest.models.map(m => m.id).join(', ')}). StoryTown won't swap in a different model — nothing was made.`);
        }
    }
}

// ─── Single Manifest Execution ───
// Exported for bridge-test endpoint — direct per-manifest execution
// bypassing wireVerified filter and fallback chain.

// ─── Honest "Also sent" extraction ───
// Extracts EXACTLY what left the server, from the ALREADY-TRANSFORMED request
// (manifest.requestTransformer output), never from manifest constants or guesses.
// House laws: no keys/auth/URL-with-key, no image bytes — counts + field names only.
// Loud-but-safe: any throw here is caught by the caller, which sets sent = null
// and console.warns — extraction failure must never break generation.

/**
 * Finds the first string prompt field across the common provider shapes.
 * Checks object body shapes (prompt / text / instruction) and the Gemini
 * `contents[].parts[].text` nested shape. Returns null — never a guess —
 * when nothing recognizable is found.
 */
function extractSentPrompt(body: unknown): string | null {
    if (!body || typeof body !== 'object') return null;
    const b = body as Record<string, unknown>;

    // Common flat shapes: { prompt }, { text }, { instruction }
    if (typeof b.prompt === 'string') return b.prompt;
    if (typeof b.text === 'string') return b.text;
    if (typeof b.instruction === 'string') return b.instruction;

    // Gemini shape: { contents: [ { parts: [ { text }, ... ] } ] } — the prompt is
    // the LAST text part (nano-banana.ts pushes inline_data parts first, text last).
    if (Array.isArray(b.contents)) {
        for (const entry of b.contents as unknown[]) {
            const e = entry as { parts?: unknown[] } | undefined;
            if (!e || !Array.isArray(e.parts)) continue;
            const textParts = (e.parts as Array<{ text?: unknown }>)
                .filter(p => typeof p?.text === 'string')
                .map(p => p.text as string);
            if (textParts.length > 0) return textParts[textParts.length - 1];
        }
    }

    return null;
}

/** Negative prompt (negative_prompt / negativePrompt), or null if absent. */
function extractSentNegative(body: unknown): string | null {
    if (!body || typeof body !== 'object') return null;
    const b = body as Record<string, unknown>;
    if (typeof b.negative_prompt === 'string') return b.negative_prompt;
    if (typeof b.negativePrompt === 'string') return b.negativePrompt;
    return null;
}

/**
 * Counts attached images (never their bytes) across common shapes:
 * image_url / imageUrl (single), image_urls[] / imageUrls[] (array),
 * reference arrays, and Gemini's inline_data parts in contents[].parts[].
 * mask_url / maskUrl is reported separately via extractSentMask — not counted here.
 */
function extractSentImageCount(body: unknown): number {
    if (!body || typeof body !== 'object') return 0;
    const b = body as Record<string, unknown>;
    let count = 0;

    if (typeof b.image_url === 'string' && b.image_url) count += 1;
    if (typeof b.imageUrl === 'string' && b.imageUrl) count += 1;
    if (typeof b.image === 'string' && b.image) count += 1;
    if (typeof b.locationImage === 'string' && b.locationImage) count += 1;
    if (typeof b.start_image_url === 'string' && b.start_image_url) count += 1;
    if (typeof b.end_image_url === 'string' && b.end_image_url) count += 1;
    if (typeof b.firstFrame === 'string' && b.firstFrame) count += 1;
    if (typeof b.lastFrame === 'string' && b.lastFrame) count += 1;

    if (Array.isArray(b.image_urls)) count += (b.image_urls as unknown[]).filter(v => typeof v === 'string' && v).length;
    if (Array.isArray(b.imageUrls)) count += (b.imageUrls as unknown[]).filter(v => typeof v === 'string' && v).length;
    if (Array.isArray(b.reference_images)) count += (b.reference_images as unknown[]).length;

    // Gemini: inline_data parts inside contents[].parts[] are attached images.
    if (Array.isArray(b.contents)) {
        for (const entry of b.contents as unknown[]) {
            const e = entry as { parts?: unknown[] } | undefined;
            if (!e || !Array.isArray(e.parts)) continue;
            count += (e.parts as Array<{ inline_data?: unknown; inlineData?: unknown }>)
                .filter(p => p?.inline_data || p?.inlineData).length;
        }
    }

    return count;
}

/** Whether a mask was attached (mask_url / maskUrl / mask present) — boolean only. */
function extractSentMask(body: unknown): boolean {
    if (!body || typeof body !== 'object') return false;
    const b = body as Record<string, unknown>;
    return Boolean(
        (typeof b.mask_url === 'string' && b.mask_url) ||
        (typeof b.maskUrl === 'string' && b.maskUrl) ||
        (typeof b.mask === 'string' && b.mask),
    );
}

/**
 * The model id actually in the body or URL — fallback models matter, so callers
 * pass the model override (e.g. the tier-fallback winner) when they know it;
 * otherwise this falls back to reading the body's own model-ish field, or the
 * URL path for providers that encode the model there (Gemini `models/<id>:...`).
 */
function extractSentModel(body: unknown, url: string, overrideModel?: string): string | null {
    if (overrideModel) return overrideModel;
    if (body && typeof body === 'object') {
        const b = body as Record<string, unknown>;
        if (typeof b.model === 'string') return b.model;
        if (typeof b._endpoint === 'string') return b._endpoint;
    }
    // Gemini-style URL: .../models/<model-id>:generateContent
    const geminiMatch = url.match(/\/models\/([^:/?]+)/);
    if (geminiMatch) return geminiMatch[1];
    return null;
}

/**
 * Builds the honest `sent` record for a single executed request.
 * NEVER pass `url` with auth already injected (query-param keys like Google's
 * `?key=...`) — call this BEFORE `manifest.auth.injectAuth`, using the
 * requestTransformer's raw `transformed.url`/`transformed.body`.
 * Any internal failure is swallowed here (loud warn, null result) so a bug in
 * this disclosure path can never break real generation.
 */
export function buildSentInfo(
    manifest: ProviderManifest,
    url: string,
    body: unknown,
    overrideModel?: string,
): SentPayloadInfo | null {
    try {
        return {
            prompt: extractSentPrompt(body),
            negative: extractSentNegative(body),
            imageCount: extractSentImageCount(body),
            mask: extractSentMask(body),
            model: extractSentModel(body, url, overrideModel),
            provider: manifest.id,
        };
    } catch (err) {
        console.warn(`[studio-bridge] ${manifest.id}: failed to extract "sent" payload info`, err);
        return null;
    }
}

/** Merges `sent` into a GenerationResult's metadata without overwriting other keys.
 *  `generationId`, when given, is stamped onto the result's top-level field
 *  (authorship-ledger-v1 §3) — never overwritten if the result already carries one. */
/** THE cost of a finished take (2026-11-09, honest pricing): the maker's own reported cost when it sends one,
 *  else the door's costEstimator on the request AS SENT (the billed length + size — e.g. Higgsfield's 4 s, not
 *  the 1 s the shot keeps). Every result (sync, in-process async, job-mode poll) passes through here, so the
 *  Usage row and the AD's "made" line never say $0.00 for a paid take. A range or a throw keeps the maker's
 *  value (unknown stays unknown — never invented). */
export function withBilledCost(manifest: ProviderManifest, req: GenerationRequest, result: GenerationResult): GenerationResult {
    if (manifest.local || typeof manifest.costEstimator !== 'function' || (typeof result.cost === 'number' && result.cost > 0)) return result;
    try {
        const est = manifest.costEstimator(req);
        if (est && est.min === est.max && Number.isFinite(est.min) && est.min > 0) return { ...result, cost: est.min };
    } catch (err) {
        console.warn(`[studio-bridge] ${manifest.id}: no price for this finished take (${err instanceof Error ? err.message : String(err)}) — cost left as the maker reported it`);
    }
    return result;
}

export function withSentMetadata(result: GenerationResult, sent: SentPayloadInfo | null, generationId?: string): GenerationResult {
    return {
        ...result,
        ...(result.generationId === undefined && generationId !== undefined ? { generationId } : {}),
        metadata: { ...(result.metadata ?? {}), sent },
    };
}

/** fal's jobId/pollUrl are `${requestId}|${endpoint}` / `${requestId}|||${endpoint}`
 *  (fal-queue.ts's documented job-id contract — requestId always comes first).
 *  Non-fal async providers (Replicate, Runway, ...) hand back their own task id
 *  as `jobId` directly, with no `|` in it, so splitting is a no-op there and the
 *  real id passes through unchanged. Never invents an id — jobId is always what
 *  the manifest's own submit() returned. */
function requestIdFromJobId(jobId: string): string | undefined {
    const id = jobId.split('|')[0];
    return id || undefined;
}

/** Sync providers: pull the response body's own `id` field when it has one.
 *  Returns undefined for binary/auto responses or bodies with no `id` — never a guess. */
function extractResponseId(raw: unknown): string | undefined {
    if (raw && typeof raw === 'object' && 'id' in (raw as Record<string, unknown>)) {
        const id = (raw as Record<string, unknown>).id;
        if (typeof id === 'string' && id) return id;
        if (typeof id === 'number' && Number.isFinite(id)) return String(id);
    }
    return undefined;
}

/** `bodyEncoding: 'multipart'` → one form field per body key (strings / numbers / booleans as text; undefined skipped). */
function multipartOf(body: Record<string, unknown>): FormData {
    const form = new FormData();
    for (const [k, v] of Object.entries(body)) if (v !== undefined && v !== null) form.append(k, v instanceof Blob ? v : String(v));
    return form;
}

/**
 * H-RUN-104 (live 2026-11-11: the AD's changeClip on "MiniMax H3 Max 3D to Video" sent the source clip INLINE as a
 * data: URI; fal needs a web link). Every fal door (auth FAL_KEY) gets its source clip hosted on fal's CDN with the
 * user's OWN fal key — the same upload lip-sync uses (`uploadToFalCdn` → fal's client upload, multipart when big) —
 * before ANY fal manifest builds its body. One spot: every fal video-to-video send runs through executeManifest /
 * submitAsyncJob. A `blob:` link is page-local and can never be read here → loud, nothing sent.
 */
export async function hostClipOnFal(
    manifest: Pick<ProviderManifest, 'id' | 'auth'>,
    req: GenerationRequest,
    apiKey: string,
    upload?: (dataUri: string, key: string, name: string) => Promise<string>,
): Promise<GenerationRequest> {
    const src = (req as import('./types').VideoGenerationRequest).sourceVideo;
    if (manifest.auth.envVar !== 'FAL_KEY' || typeof src !== 'string') return req;
    if (src.startsWith('blob:')) throw new Error(`${manifest.id}: the source clip is only in your browser (a blob: link) and never reached the server — nothing was sent or spent.`);
    if (!src.startsWith('data:')) return req;
    const up = upload ?? (await import('@/lib/ai/provider-utils')).uploadToFalCdn;
    const ext = (/^data:video\/([a-z0-9.+-]+)/i.exec(src)?.[1] ?? 'mp4').replace('quicktime', 'mov');
    return { ...req, sourceVideo: await up(src, apiKey, `source-clip.${ext}`) } as GenerationRequest;
}

export async function executeManifest(
    manifest: ProviderManifest,
    req: GenerationRequest,
    keyBag: KeyBag,
    signal?: AbortSignal,
): Promise<GenerationResult> {
    return noteBridgeCall(manifest, req, () => runManifest(manifest, req, keyBag, signal), (r) => r);
}

async function runManifest(
    manifest: ProviderManifest,
    req: GenerationRequest,
    keyBag: KeyBag,
    signal?: AbortSignal,
): Promise<GenerationResult> {
    const apiKey = resolveKey(keyBag, manifest.auth.envVar) || '';

    // ── TOOLS-G2a review fix (t_fc8b10e3, 2026-11-07): a model carrying `ModelSpec.wireOwner` is
    // sent by ANOTHER module (e.g. perf-transfer-router), never this manifest's own
    // requestTransformer/asyncLifecycle. Sending it here would build the WRONG wire body (e.g.
    // Runway Act-Two's driving_video/character_image sent through Aleph 2.0's video_to_video
    // shape) — refuse loudly before any fetch, never silently guess a body. The model id rides
    // the same `providerOptions.model` field every manifest's own transformer reads.
    refuseModelNotOnDoor(manifest, req);

    // ═════════════════════════════════════════════════════════
    //  Part A — PCM WAV → Provider-Accepted Format
    //
    //  Runner slices audio as 16-bit PCM WAV (sliceAudioToWav in
    //  clip-ai.ts produces 'audio/wav' with pcm_s16le — the one-
    //  format-in contract we never change). Providers that reject
    //  PCM (e.g. ltx-direct only accepts aac/mp3/opus/flac)
    //  declare acceptedAudioMimes on their manifest. For those,
    //  the bridge calls FFmpeg server-side to transcode the WAV
    //  before requestTransformer ever sees it.
    //
    //  Loud errors only — never a silent fallback to another engine.
    // ═════════════════════════════════════════════════════════
    if (req.capability === 'audio-to-video' && manifest.acceptedAudioMimes) {
        const vidReq = req as import('./types').VideoGenerationRequest;
        if (vidReq.audio && isPcmWav(vidReq.audioMimeType)) {
            const { transcodeWavToAccepted } = await import('./audio-transcode');
            const transcoded = await transcodeWavToAccepted(
                vidReq.audio,
                manifest.acceptedAudioMimes,
                manifest.id,
            );
            if (!transcoded) {
                throw new Error(
                    `${manifest.id}: audio-to-video needs audio as ` +
                    `${manifest.acceptedAudioMimes.join('/')} — runner ` +
                    `sent PCM WAV but FFmpeg could not transcode to any ` +
                    `accepted format. Supported: aac, mp3, opus, flac.`
                );
            }
            // Patch the request so requestTransformer sees the right format
            vidReq.audio = transcoded.dataUri;
            vidReq.audioMimeType = transcoded.mimeType;
            // Also rebuild audioBase64 for manifests that read raw base64
            const commaIdx = transcoded.dataUri.indexOf(',');
            if (commaIdx !== -1) {
                vidReq.audioBase64 = transcoded.dataUri.slice(commaIdx + 1);
            }
            // audioUrl stays untouched — fetch-by-URL providers keep the
            // original public URL (no server-side transcode needed)
        }
    }

    // ── Async media pre-step (upload before submit) ──
    // Providers whose inputs must be reachable public URLs (e.g. Higgsfield)
    // declare prepareRequest; it runs ONCE here, before requestTransformer, so
    // every request shape (async and sync) sees hosted media. It is idempotent
    // for already-public URLs and loud on failure.
    req = await hostClipOnFal(manifest, req, apiKey);
    if (manifest.prepareRequest) {
        req = await manifest.prepareRequest(req, { apiKey, keyBag });
    }

    // ── Async path (submit → poll) ──
    if (manifest.asyncLifecycle) {
        const transformed = manifest.requestTransformer(req);
        const sent = buildSentInfo(manifest, transformed.url, transformed.body);
        const { jobId, pollUrl } = await manifest.asyncLifecycle.submit(transformed.body, apiKey);

        // Handle cancellation
        if (signal?.aborted) {
            const note = await cancelNote(manifest, jobId, apiKey);
            throw new Error('Generation cancelled' + note);
        }

        // Poll until done — with a wall-clock ceiling to prevent infinite loops.
        // This catches ALL stall scenarios (unknown statuses, broken providers,
        // network hangs) for every manifest. 10 min is generous for video gen.
        // Manifests may override (asyncLifecycle.pollTimeoutMs) — local ComfyUI
        // uses 15 min because one GPU queues jobs serially and waiting is free.
        const POLL_TIMEOUT_MS = manifest.asyncLifecycle.pollTimeoutMs ?? 10 * 60 * 1000;
        const deadline = Date.now() + POLL_TIMEOUT_MS;
        let result: { done: boolean; result?: unknown } = { done: false };
        while (!result.done) {
            if (signal?.aborted) {
                const note = await cancelNote(manifest, jobId, apiKey);
                throw new Error('Generation cancelled' + note);
            }
            if (Date.now() > deadline) {
                // Lost-clip fix (#49/#53): a provider job that's already been submitted
                // is already billable — cancelling it here would not stop the charge,
                // it would only make US lose track of the asset once it lands (the fal
                // Seedance 2.5 bug: $3.76 charged, finished later, nothing landed because
                // this used to throw and cancel). Never call cancelNote() on a plain
                // deadline — only on a REAL cancel (signal.aborted, handled above) or a
                // genuine terminal failure from poll() itself. Throw a typed error
                // carrying everything needed to resume (jobStatus()/pollAsyncJob(), or a
                // saved jobId after reload) instead of a plain Error that discards it.
                throw new JobStillRunningError({
                    jobId,
                    manifestId: manifest.id,
                    pollUrl,
                    sent,
                    generationId: requestIdFromJobId(jobId),
                    message: `${manifest.name} is still being made — StoryTown will bring it in when it lands.`,
                });
            }
            await new Promise(r => setTimeout(r, 3000)); // 3s poll interval
            result = await manifest.asyncLifecycle.poll(pollUrl, apiKey);
        }

        return withSentMetadata(withBilledCost(manifest, req, manifest.responseTransformer(result.result, req)), sent, requestIdFromJobId(jobId));
    }

    // ── Sync path (single fetch) ──
    const transformed = manifest.requestTransformer(req);
    const sentSync = buildSentInfo(manifest, transformed.url, transformed.body);

    // Inject auth via the manifest's provider-specific auth injector
    const authed = manifest.auth.injectAuth(
        transformed.url,
        transformed.headers,
        apiKey,
    );
    // SSRF guard (security hardening 2026-11-27): a local manifest's address is the USER's (Ollama URL) — on
    // Vercel the server must not call a private network. Off Vercel (personal/local) it is allowed (net-guard.ts).
    if (manifest.local) {
        try { await assertFetchableUrl(authed.url); } catch (e) {
            if (e instanceof BlockedUrlError) throw new Error(`The live site's servers can't reach ${manifest.name} on a private network. Use a cloud AI key, or run Story Town on your own computer.`);
            throw e;
        }
    }

    // ── Tier-aware fallback (shared helper) ──
    // When the manifest declares a freeTierFallback, route through the
    // shared withTierFallback helper so image and chat share one policy.
    if (manifest.freeTierFallback !== undefined) {
        const { withTierFallback, BillingRequiredError } = await import('@/lib/tier-fallback');

        // ── Which model did the caller actually pick? (house law: the model named is the model that runs) ──
        // Google's Nano Banana 2 and Pro share ONE provider id ('nano-banana'); the ONLY thing that
        // distinguishes them is `providerOptions.model` (set by the picker via pickedModelOptions).
        // The tier-fallback branch used to hardcode `preferredModel: manifest.models[0].id` — the
        // manifest DEFAULT (Nano Banana 2) — so a caller who picked Pro was run AND billed as NB2
        // (Maya #42). A model the caller picked is an EXPLICIT choice: it is never swapped for the
        // freeTierFallback. The preferred model is the requested one; a fallback only ever swaps a
        // DEFAULT (unpicked) model down the tier ladder, and even then never a pinned pick.
        //
        // We read the request we already transformed on the wire — its model field / URL segment is
        // ground truth for what the requestTransformer chose (never re-derive from raw providerOptions,
        // so every provider keeps working, not just Google).
        const requestedModel = extractSentModel(transformed.body, transformed.url) || (manifest.models[0]?.id || '');
        const callerPickedModel = Boolean(req.providerOptions?.model);

        // Track the request actually sent to the wire for whichever model wins —
        // callWithModel re-transforms per model, so the "sent" snapshot must be
        // captured from the SAME transformed body that gets fetched, not the
        // original preferred-model transform computed above.
        let sentForWinner: SentPayloadInfo | null = sentSync;

        // Build a callFn that re-transforms the request for a given model
        const callWithModel = async (model: string): Promise<Response> => {
            // If this is the preferred model, use the already-built request
            if (model === requestedModel) {
                sentForWinner = buildSentInfo(manifest, transformed.url, transformed.body, model);
                return fetch(authed.url, {
                    method: transformed.method,
                    headers: authed.headers,
                    body: JSON.stringify(transformed.body),
                    signal,
                });
            }
            // Fallback model — re-transform the request with model override
            const fallbackReq = manifest.requestTransformer({
                ...req,
                providerOptions: { ...req.providerOptions, model },
            });
            // Replace model in URL (Gemini URLs contain the model name)
            const fallbackUrl = fallbackReq.url.replace(
                /models\/[^:/?#]+/,
                `models/${model}`,
            );
            sentForWinner = buildSentInfo(manifest, fallbackUrl, fallbackReq.body, model);
            const fallbackAuthed = manifest.auth.injectAuth(
                fallbackUrl,
                fallbackReq.headers,
                apiKey,
            );
            return fetch(fallbackAuthed.url, {
                method: fallbackReq.method,
                headers: fallbackAuthed.headers,
                body: JSON.stringify(fallbackReq.body),
                signal,
            });
        };

        try {
            const result = await withTierFallback(callWithModel, {
                provider: manifest.organization.toLowerCase(),
                preferredModel: requestedModel,
                // A model the caller PICKED is never downgraded to the free-tier fallback — it runs,
                // or it fails loudly. The tier ladder only applies to an unpicked (default) model.
                fallbackModel: callerPickedModel ? null : manifest.freeTierFallback,
            });

            if (!result.response.ok) {
                const errorBody = await result.response.text();
                const mapped = manifest.errorMapper(result.response.status, errorBody);
                const retryAfterMs = retryAfterMsFromResponse(result.response);
                throw mappedErrorToError(retryAfterMs != null ? { ...mapped, retryAfterMs } : mapped);
            }

            // Decode and return
            let raw: unknown;
            switch (manifest.responseType) {
                case 'binary':
                    raw = await result.response.arrayBuffer();
                    break;
                case 'auto':
                    raw = result.response;
                    break;
                default:
                    raw = await result.response.json();
            }
            // withTierFallback's `result.model` is the model that actually ran —
            // the ground truth, since the loser (preferred model) may have been
            // billing-gated and never produced the output. Re-stamp sentForWinner's
            // model field with it in case callWithModel's own extraction missed it.
            const finalSent = sentForWinner
                ? { ...sentForWinner, model: result.model || sentForWinner.model }
                : null;
            return withSentMetadata(withBilledCost(manifest, req, manifest.responseTransformer(raw, req)), finalSent, extractResponseId(raw));
        } catch (err) {
            if (err instanceof BillingRequiredError) {
                throw new Error(err.message);
            }
            throw err;
        }
    }

    // ── Standard path (no tier fallback) ──
    const response = await fetch(authed.url, {
        method: transformed.method,
        headers: authed.headers,
        body: manifest.bodyEncoding === 'multipart' ? multipartOf(transformed.body) : JSON.stringify(transformed.body),
        signal,
    });

    if (!response.ok) {
        const errorBody = await response.text();
        const mapped = manifest.errorMapper(response.status, errorBody);
        const retryAfterMs = retryAfterMsFromResponse(response);
        throw mappedErrorToError(retryAfterMs != null ? { ...mapped, retryAfterMs } : mapped);
    }

    // Decode response based on manifest.responseType
    let raw: unknown;
    switch (manifest.responseType) {
        case 'binary':
            raw = await response.arrayBuffer();
            break;
        case 'auto':
            // Pass the raw Response — the manifest handles its own decoding
            raw = response;
            break;
        default: // 'json' or undefined
            raw = await response.json();
    }
    return withSentMetadata(withBilledCost(manifest, req, manifest.responseTransformer(raw, req)), sentSync, extractResponseId(raw));
}

// ─── Async Job Mode (submit → poll) — used by /api/studio-bridge's job-mode ───
// Fixes IC-Light (and any future asyncLifecycle manifest with a wall-clock > the
// server's single-request time budget) timing out IN THE APP: the endpoint calls
// submitAsyncJob() to kick off the job fast, returns a jobId/pollToken to the
// client, and the client polls pollAsyncJob() on its own schedule — no single HTTP
// request has to stay open for the whole generation.

/** What submitAsyncJob() hands back to the API route to build a pollToken from. */
export interface AsyncJobSubmission {
    manifestId: string;
    jobId: string;
    pollUrl: string;
    sent: SentPayloadInfo | null;
    /** The maker's own id for this job, derived from jobId (authorship-ledger-v1 §3). */
    generationId?: string;
}

/**
 * Submits a job for a capability's chosen asyncLifecycle manifest and returns
 * fast (no polling here). Throws MissingKeyError (no usable provider) the same
 * way route() does, and throws loudly if the resolved manifest has no
 * asyncLifecycle at all (job-mode is only for providers that declare one —
 * callers should check `manifest.asyncLifecycle` before choosing this path).
 */
export async function submitAsyncJob(
    req: GenerationRequest,
    keyBag: KeyBag,
    preferredProvider?: string,
): Promise<AsyncJobSubmission> {
    await gpuRecipesRead(preferredProvider);
    const manifest = resolveManifestForCapability(req.capability, keyBag, preferredProvider);
    refuseRetiredModel(manifest, req);
    if (!manifest.asyncLifecycle) {
        throw new Error(
            `Provider ${manifest.id} has no async job lifecycle — job mode only applies to providers that declare asyncLifecycle (e.g. fal-iclight).`,
        );
    }
    refuseModelNotOnDoor(manifest, req); // same door check as executeManifest — a job-mode send never skips it
    const apiKey = resolveKey(keyBag, manifest.auth.envVar) || '';
    const transformed = manifest.requestTransformer(await hostClipOnFal(manifest, req, apiKey));
    const sent = buildSentInfo(manifest, transformed.url, transformed.body);
    const life = manifest.asyncLifecycle;
    const { jobId, pollUrl } = await noteBridgeCall(manifest, req, () => life.submit(transformed.body, apiKey), () => null);
    return { manifestId: manifest.id, jobId, pollUrl, sent, generationId: requestIdFromJobId(jobId) };
}

/**
 * Result of one pollAsyncJob() call. `done:false` means poll again later;
 * `done:true` carries the final, fully-metered GenerationResult (the caller
 * must still meter/record usage exactly once — pollAsyncJob does not write
 * usage itself, same division of labor as executeManifest/route()).
 */
export type AsyncJobPollResult =
    /** `state`/`place`: what the maker said about the job this poll (fal: IN_QUEUE + queue_position → queued, place 1 = next). */
    | { done: false; state?: 'queued' | 'making'; place?: number }
    | { done: true; result: GenerationResult };

/**
 * Polls one in-flight async job. `req` is the ORIGINAL GenerationRequest (the
 * API route's pollToken carries it) — responseTransformer needs it for fields
 * like duration/resolution that factor into cost. `sent` is the honest "Also
 * sent" record captured at submit time (never recomputed from a poll body).
 * Throws MissingKeyError-style errors are NOT expected here (the key either
 * resolves or the manifest's own poll() surfaces a loud auth error) — any
 * thrown error here should propagate as a loud failure to the caller, exactly
 * like a failed sync fetch would.
 */
export async function pollAsyncJob(
    manifestId: string,
    pollUrl: string,
    keyBag: KeyBag,
    req: GenerationRequest,
    sent: SentPayloadInfo | null,
    generationId?: string,
): Promise<AsyncJobPollResult> {
    const manifest = getProviderById(manifestId);
    if (!manifest) {
        throw new Error(`Unknown provider "${manifestId}" in poll token — the manifest may have been removed.`);
    }
    if (!manifest.asyncLifecycle) {
        throw new Error(`Provider ${manifest.id} has no async job lifecycle — cannot poll.`);
    }
    return noteBridgeCall(manifest, req, () => finishPoll(manifest, pollUrl, keyBag, req, sent, generationId),
        (o) => (o.done ? o.result : null), 'poll');
}

async function finishPoll(
    manifest: ProviderManifest,
    pollUrl: string,
    keyBag: KeyBag,
    req: GenerationRequest,
    sent: SentPayloadInfo | null,
    generationId?: string,
): Promise<AsyncJobPollResult> {
    if (!manifest.asyncLifecycle) throw new Error(`Provider ${manifest.id} has no async job lifecycle — cannot poll.`);
    const apiKey = resolveKey(keyBag, manifest.auth.envVar) || '';
    const pollResult = await manifest.asyncLifecycle.poll(pollUrl, apiKey);
    if (!pollResult.done) {
        // fal's queue state from the SAME status call the manifest just made (fal-queue.ts) — never a second call.
        const seen = takeFalQueueState(pollUrl.split('|')[0]);
        if (seen?.status === 'IN_QUEUE') return { done: false, state: 'queued', ...(seen.queuePosition != null ? { place: seen.queuePosition + 1 } : {}) };
        if (seen?.status === 'IN_PROGRESS') return { done: false, state: 'making' };
        return { done: false };
    }
    let made: GenerationResult;
    try {
        made = manifest.responseTransformer(pollResult.result, req);
    } catch (e) {
        // SHIP R-11: the maker said DONE (it billed) but its answer can't be read — terminal, never re-checked,
        // and it still gets its Usage row (route.ts writes it from `charged`).
        const charged = withBilledCost(manifest, req, { provider: manifest.id, capability: req.capability, outputUrl: '', cost: 0 }).cost ?? 0;
        meterGuestCostLater(keyBag, charged);
        throw new PaidJobUnusableError(manifest.name, e instanceof Error ? e.message : String(e), charged, manifest.id, (req.providerOptions as { model?: string } | undefined)?.model || manifest.models[0]?.id);
    }
    const result = withSentMetadata(withBilledCost(manifest, req, made), sent, generationId);
    // KEY-G1b/G1c: meter guest spend ONCE, exactly when the job completes — never on
    // an in-progress poll (submitAsyncJob charges nothing either). meterGuestCostLater
    // (A3) wraps this in after() so the spend write survives Vercel cutting the function
    // off right after the response is sent.
    meterGuestCostLater(keyBag, result.cost ?? 0);
    return { done: true, result };
}


/**
 * Ask the provider to cancel a job. Never silent (house law: loud errors): if the
 * provider does not confirm, return a note that the caller appends to the error the
 * user sees (toast + Bell) — the job may still run and bill on their key.
 */
async function cancelNote(
    manifest: { name: string; asyncLifecycle?: { cancel?: (jobId: string, key: string) => Promise<unknown> } },
    jobId: string,
    apiKey: string,
): Promise<string> {
    const cancel = manifest.asyncLifecycle?.cancel;
    if (!cancel) return ` — ${manifest.name} has no cancel, so the job may still run and bill on your key.`;
    try {
        await cancel(jobId, apiKey);
        return '';
    } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        return ` — but ${manifest.name} did not confirm the cancel, so the job may still run and bill on your key (${why.slice(0, 200)}).`;
    }
}

// ─── START/STATUS doors (#49/#53 lost-clip fix) ───
// Vercel AI SDK-shaped surface (experimental_startVideo / experimental_getVideoStatus
// pattern) so a door can later switch to the SDK without a caller-side rewrite.
// startJob() = submitAsyncJob() + the dispatched modelId. jobStatus() wraps
// pollAsyncJob() so FAILED is a returned value, never an uncaught throw — only a
// genuinely unexpected bug (unknown manifestId, a poll() that itself throws outside
// the manifest's own status vocabulary) still throws loudly past this.

/** What startJob() hands back — everything a caller needs to check status later,
 *  survive a reload, or build a pollToken, without re-deriving any of it. */
export interface StartJobResult {
    jobId: string;
    manifestId: string;
    /** The model actually dispatched (providerOptions.model when the caller picked
     *  one, else the manifest's default) — never guessed, read the same way route()'s
     *  tier-fallback branch does. */
    modelId: string;
    pollUrl: string;
    sent: SentPayloadInfo | null;
    generationId?: string;
}

/** Submits an async job and returns fast. Throws MissingKeyError / the loud
 *  "no asyncLifecycle" error exactly like submitAsyncJob() (this is a thin
 *  SDK-shaped wrapper over it, not a second implementation). */
export async function startJob(
    req: GenerationRequest,
    keyBag: KeyBag,
    preferredProvider?: string,
): Promise<StartJobResult> {
    const submission = await submitAsyncJob(req, keyBag, preferredProvider);
    const manifest = getProviderById(submission.manifestId);
    const pickedModel = (req as { providerOptions?: { model?: string } }).providerOptions?.model;
    const modelId = pickedModel || manifest?.models[0]?.id || submission.manifestId;
    return {
        jobId: submission.jobId,
        manifestId: submission.manifestId,
        modelId,
        pollUrl: submission.pollUrl,
        sent: submission.sent,
        generationId: submission.generationId,
    };
}

/** jobStatus()'s three outcomes — 'failed' carries the MAKER's own reason
 *  (manifest.errorMapper / the manifest's own thrown message), never a generic
 *  "something went wrong". Never "check your dashboard". */
export type JobStatusResult =
    | { status: 'pending'; jobId: string }
    | { status: 'done'; jobId: string; result: GenerationResult }
    | { status: 'failed'; jobId: string; error: string; category?: string };

/**
 * Checks one in-flight job. Wraps pollAsyncJob() so a maker-side failure (the
 * provider itself reports the job failed — e.g. a fal `errored` status, or
 * poll() throwing because the manifest's own error mapping surfaced one) comes
 * back as `{status:'failed', error}` instead of an uncaught exception reaching
 * the caller mid-UI-flow. A genuinely unexpected bug (unknown manifestId, no
 * asyncLifecycle) still throws — those are StudioBridge programming errors, not
 * job outcomes.
 */
export async function jobStatus(
    jobId: string,
    manifestId: string,
    pollUrl: string,
    keyBag: KeyBag,
    req: GenerationRequest,
    sent: SentPayloadInfo | null,
    generationId?: string,
): Promise<JobStatusResult> {
    const manifest = getProviderById(manifestId);
    if (!manifest) {
        throw new Error(`Unknown provider "${manifestId}" — the manifest may have been removed.`);
    }
    if (!manifest.asyncLifecycle) {
        throw new Error(`Provider ${manifest.id} has no async job lifecycle — cannot check status.`);
    }
    try {
        const outcome = await pollAsyncJob(manifestId, pollUrl, keyBag, req, sent, generationId);
        if (!outcome.done) return { status: 'pending', jobId };
        return { status: 'done', jobId, result: outcome.result };
    } catch (err) {
        // Review fix (t_2abe1613): only a MAKER-reported terminal failure becomes
        // {status:'failed'} — a result-fetch blip on an already-COMPLETED/billed job,
        // or our own bug, must stay a thrown error (caller keeps the job pending),
        // never silently reported as "the maker failed it".
        if (!(err instanceof ProviderJobFailedError)) throw err;
        const errBag = err as unknown as Record<string, unknown>;
        return {
            status: 'failed',
            jobId,
            error: err.message,
            category: errBag?.category as string | undefined,
        };
    }
}


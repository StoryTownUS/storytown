/* ═══════════════════════════════════════════════════════════════
   fal-queue.ts — the ONE fal queue door for the Studio Bridge.

   WHY (owner): fal publishes an official client + docs; the bridge
   should stop hand-writing `fetch('https://queue.fal.run/…')`
   submit/poll/cancel 39 times. Only the part that TALKS to fal
   changes — the Bridge stays the only door (it still decides the
   provider, checks the user's keys, records cost).

   BYOK HOUSE LAW: the key arrives as an argument (from the user's key
   bag, injected by routing). We build a NEW client per call via
   `createFalClient({ credentials: key })` — NEVER the module-global
   `fal.config()`, NEVER `process.env.FAL_KEY`. `@fal-ai/client` reads
   `FAL_KEY` from the environment for its *default* singleton; this
   module never touches that singleton, so no env key can leak in.

   Job-id contract (UNCHANGED — `routing.ts`'s poller and the API
   route's opaque pollToken depend on it):
     jobId   = `${requestId}|${endpoint}`   ← requestId first
     pollUrl = `${requestId}|||${endpoint}` ← requestId, then endpoint
   A plain `.split('|')[0]` therefore still yields the requestId, and
   the submit endpoint is carried into `cancel()` so cancel always hits
   the endpoint the job was submitted to (the old wrong-cancel bug:
   every cancel hardcoded `…/text-to-video/…`).

   Errors: the raw `@fal-ai/client` error is rethrown as a loud Error
   carrying `status` + the verbatim upstream body, so the manifest's
   `errorMapper(status, body)` classifies it exactly as before.
   Nothing is swallowed.
   ═══════════════════════════════════════════════════════════════ */

import { ProviderJobFailedError, isFalRetiredAnswer, retiredByFalWords } from './provider-job-failed';
import { createFalClient } from '@fal-ai/client';

/** One fal queue job handle, derived from the client's submit response. */
export interface FalSubmitHandle {
    /** Unique fal request id for this job. */
    requestId: string;
    /** The endpoint id the job was submitted to (cancel needs it). */
    endpoint: string;
    /** Fully-qualified status URL (from fal, or derived). */
    statusUrl: string;
    /** Fully-qualified response (result) URL (from fal, or derived). */
    responseUrl: string;
    /** Endpoint id fal scoped the request to — may differ from `endpoint`'s
     *  3-5 segment form (fal normalises `fal-ai/kling-video/v3/pro` → `fal-ai/kling-video`). */
    registeredEndpoint: string;
}

/** Normalised fal queue status. */
export interface FalJobStatus {
    status: string;
    /** Set when status === 'FAILED' — the verbatim upstream error/detail. */
    errorDetail?: string;
    /** Result URL fal reported for this request. */
    responseUrl: string;
    /** fal's own place in line while IN_QUEUE (0 = next). */
    queuePosition?: number;
}

/** Honest job progress (2026-11-13): the last queue state fal reported per request id, read by routing.ts
 *  pollAsyncJob so the bridge's `mode:'poll'` answer can say "In line · 3rd" without a second fal call and
 *  without touching every manifest's poll(). ponytail: a module map, entries removed on read; bounded below. */
const lastSeen = new Map<string, { status: string; queuePosition?: number }>();
export function takeFalQueueState(requestId: string): { status: string; queuePosition?: number } | undefined {
    const v = lastSeen.get(requestId);
    lastSeen.delete(requestId);
    return v;
}

export interface FalQueue {
    /** Submit one job to `endpoint` with `input`; resolves to a job handle. */
    submit(input: Record<string, unknown>): Promise<FalSubmitHandle>;
    /** Read the queue status for a submitted job. */
    status(requestId: string): Promise<FalJobStatus>;
    /** Fetch the completed job's result payload. */
    result(requestId: string): Promise<unknown>;
    /** Cancel an in-flight job ON ITS OWN endpoint (fixes the wrong-cancel bug). */
    cancel(requestId: string): Promise<void>;
}

/** Minimal structural view of the pieces of `@fal-ai/client` we use. */
interface FalClientLike {
    queue: {
        submit(
            endpoint: string,
            options: { input?: unknown; method?: string },
        ): Promise<{
            request_id: string;
            status_url?: string;
            response_url?: string;
        }>;
        status(
            endpoint: string,
            options: { requestId: string; logs?: boolean },
        ): Promise<{
            status: string;
            error?: unknown;
            detail?: unknown;
            response_url?: string;
            queue_position?: number;
        }>;
        result(
            endpoint: string,
            options: { requestId: string },
        ): Promise<unknown>;
        cancel(endpoint: string, options: { requestId: string }): Promise<void>;
    };
}

const QUEUE_HOST = 'https://queue.fal.run';

/** Strip leading slashes so `${QUEUE_HOST}/${path}` never doubles up. */
function trimLeadingSlash(p: string): string {
    return p.replace(/^\/+/, '');
}

/** fal's default error stringification — never swallowed, always loud. */
function describeUpstreamError(e: unknown): string {
    if (e == null) return 'unknown error';
    if (typeof e === 'string') return e;
    if (e instanceof Error) return e.message;
    try {
        return JSON.stringify(e);
    } catch {
        return String(e);
    }
}

/** fal's validation body (`{detail:[{loc,msg}]}` or `{detail:"…"}`) → the maker's own words, plain. */
function falReason(body?: string): string {
    if (!body) return '';
    try {
        const d = (JSON.parse(body) as { detail?: unknown }).detail;
        if (typeof d === 'string') return d;
        if (Array.isArray(d)) return d.map((x: { loc?: unknown[]; msg?: string }) => `${(x.loc ?? []).filter((l) => l !== 'body').join('.')}${x.loc?.length ? ': ' : ''}${x.msg ?? ''}`).join('; ');
    } catch { /* not JSON — the raw text below */ }
    return body.slice(0, 300);
}

/** Build a loud Error carrying `status` + the verbatim upstream body. */
function falQueueError(what: string, e: unknown, endpoint?: string): Error {
    const rec = (e ?? {}) as Record<string, unknown>;
    const status = typeof rec.status === 'number' ? rec.status : undefined;
    const body = rec.body !== undefined ? describeUpstreamError(rec.body) : '';
    const msg = describeUpstreamError(e);
    const parts = [`fal queue ${what} failed`];
    if (status !== undefined) parts.push(`(HTTP ${status})`);
    else parts.push('(no HTTP status)');
    if (body) parts.push(`: ${body.slice(0, 300)}`);
    else if (msg && msg !== body) parts.push(`: ${msg.slice(0, 300)}`);
    // RETIRED (live 2026-12-08, fal-ai/video-upscaler result poll → 410): final, never "check again".
    const err = isFalRetiredAnswer(status, body || msg, what.startsWith('submit'))
        ? new ProviderJobFailedError(`${retiredByFalWords(`This fal model (${endpoint ?? what})`)} fal: ${falReason(body) || msg.slice(0, 300)} (HTTP ${status ?? 'no status'})`)
        : new Error(parts.join(' '));
    if (status !== undefined) (err as unknown as Record<string, unknown>).status = status;
    if (body) (err as unknown as Record<string, unknown>).body = body;
    (err as unknown as Record<string, unknown>).cause = e;
    return err;
}

/**
 * The ONE fal door: a fresh fal client per call, bound to the user's key.
 * `endpoint` is a fal endpoint id, e.g. `blackforestlabs/flux-3-max/text-to-video`.
 */
export function falQueue(key: string, endpoint: string): FalQueue {
    if (!key) throw new Error('fal queue: missing API key (BYOK — passes the user key bag value).');
    if (!endpoint) throw new Error('fal queue: missing endpoint id.');

    // NEW client per call — never the module-global fal.config() singleton.
    const client = createFalClient({ credentials: key }) as unknown as FalClientLike;

    return {
        async submit(input: Record<string, unknown>): Promise<FalSubmitHandle> {
            let res: Awaited<ReturnType<FalClientLike['queue']['submit']>>;
            try {
                res = await client.queue.submit(endpoint, { input, method: 'post' });
            } catch (e) {
                throw falQueueError(`submit (${endpoint})`, e, endpoint);
            }
            const requestId = res?.request_id;
            if (!requestId) {
                throw new Error(`fal queue submit (${endpoint}) returned no request_id: ${describeUpstreamError(res)}`);
            }
            // Prefer fal's own scoped endpoint from the returned URLs; its
            // 3-segment form is valid for status/result queries.
            const registeredEndpoint = resolveEndpointFromUrls(endpoint, res.status_url, res.response_url);
            const statusUrl = res.status_url
                || `${QUEUE_HOST}/${trimLeadingSlash(endpoint)}/requests/${requestId}/status`;
            const responseUrl = res.response_url
                || `${QUEUE_HOST}/${trimLeadingSlash(endpoint)}/requests/${requestId}/response`;
            return { requestId, endpoint, statusUrl, responseUrl, registeredEndpoint };
        },

        async status(requestId: string): Promise<FalJobStatus> {
            let data: Awaited<ReturnType<FalClientLike['queue']['status']>>;
            try {
                data = await client.queue.status(endpoint, { requestId, logs: false });
            } catch (e) {
                const err = falQueueError(`status (${endpoint})`, e, endpoint);
                // Every manifest's poll treats a thrown status error as "ask again" — a retired endpoint answers FAILED
                // instead, so each poll's own `status === 'FAILED'` line ends the job (one place, every fal card).
                if (err instanceof ProviderJobFailedError) return { status: 'FAILED', errorDetail: err.message, responseUrl: '' };
                throw err;
            }
            if (lastSeen.size > 200) lastSeen.clear();
            lastSeen.set(requestId, { status: data?.status ?? 'UNKNOWN', ...(typeof data?.queue_position === 'number' ? { queuePosition: data.queue_position } : {}) });
            const parts: string[] = [];
            if (data?.error != null) parts.push(describeUpstreamError(data.error));
            if (data?.detail != null) parts.push(describeUpstreamError(data.detail));
            return {
                status: data?.status ?? 'UNKNOWN',
                ...(typeof data?.queue_position === 'number' ? { queuePosition: data.queue_position } : {}),
                errorDetail: parts.length > 0 ? parts.join(' | ') : undefined,
                responseUrl: data?.response_url
                    || `${QUEUE_HOST}/${trimLeadingSlash(endpoint)}/requests/${requestId}/response`,
            };
        },

        async result(requestId: string): Promise<unknown> {
            try {
                // @fal-ai/client returns Result<T> = { data, requestId } — unwrap to the model's payload
                // ({ video: { url } } etc.). Returning the wrapper made every manifest on this door report
                // "returned no video URL" on a clip fal had actually made (found live 2026-10-22).
                const res = await client.queue.result(endpoint, { requestId }) as { data?: unknown } | undefined;
                if (!res || res.data === undefined) {
                    throw new Error('fal returned an empty result (no data)');
                }
                return res.data;
            } catch (e) {
                const err = falQueueError(`result (${endpoint})`, e, endpoint);
                // SHIP R-8 (2026-11-13): a 400/422 on the RESULT of a finished job = fal refused the job's input for
                // good (e.g. "resolution: Input should be a valid dictionary"). Asking again gives the same answer
                // forever — so it is the maker's terminal failure (stop checking, red, the maker's own reason).
                // A 5xx / network blip / 401 / 429 stays a plain Error (the paid job is kept and checked again).
                const status = (err as unknown as { status?: number }).status;
                if (status === 400 || status === 422) throw new ProviderJobFailedError(`fal refused the job: ${falReason((err as unknown as { body?: string }).body) || err.message}`);
                throw err;
            }
        },

        async cancel(requestId: string): Promise<void> {
            // Loud: a failed cancel throws. The caller (routing.ts cancelNote) folds it
            // into the error the user sees, so it lands in the Bell — the job may still bill.
            try {
                await client.queue.cancel(endpoint, { requestId });
            } catch (e) {
                throw falQueueError(`cancel (${endpoint})`, e, endpoint);
            }
        },
    };
}

/**
 * Derive the endpoint fal registered the request against, from the URLs it
 * returned (`https://queue.fal.run/<registered>/requests/<id>/…`). Falls back
 * to the passed endpoint when fal returned no URLs (e.g. it only echoed ids).
 */
export function resolveEndpointFromUrls(
    fallback: string,
    ...urls: (string | undefined)[]
): string {
    for (const url of urls) {
        if (!url) continue;
        const m = /queue\.fal\.run\/(.+?)\/requests\/[^/]+/.exec(url);
        if (m?.[1]) return m[1];
    }
    return fallback;
}

/** Strip the internal `_endpoint` marker the requestTransformer sets on the body. */
export function takeEndpointMarker(body: Record<string, unknown>): string | null {
    const endpoint = typeof body._endpoint === 'string' ? body._endpoint : null;
    delete body._endpoint;
    return endpoint;
}

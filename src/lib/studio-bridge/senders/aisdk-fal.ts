/* ═══════════════════════════════════════════════════════════════
   aisdk-fal.ts — fal video sender via the Vercel AI SDK's OFFICIAL
   `fetch` override point (ai7 + @ai-sdk/fal), for 3rd-party-org fal
   queue endpoints the package can't address by modelId alone.

   WHY (spike t_8495f5bc → t_12dcc91b): `@ai-sdk/fal@3.0.77`'s
   `FalVideoModel.submitToQueue()` hardcodes
     `https://queue.fal.run/fal-ai/${this.normalizedModelId}`
   `normalizedModelId` only strips a LEADING `fal-ai/`/`fal/` from the
   modelId we pass — it never removes the `fal-ai/` the line re-adds.
   So any endpoint registered under another org on fal's queue (e.g.
   `minimax/h3-max/text-to-video`) gets routed to the WRONG app
   (`fal-ai/minimax` ≠ `minimax/h3-max`). Axon read the package source:
   every fal request — submit AND status/result — goes through
   `this.config.fetch`, which `createFal({ apiKey, fetch })` sets. That
   is the package's own supported extension point, not a hack.

   Why ONLY the submit URL needs rewriting: `fetchStatus()` does NOT
   reconstruct its URL from modelId — it fetches whatever `response_url`
   fal's OWN submit response returned (`fal-video-model.ts` passes
   `path: responseUrl` straight through `config.url`, a no-op for the
   video model). Once the submit request lands on the real endpoint,
   fal's response_url already points at the right place, so every
   later status/result fetch needs no rewriting at all.

   BYOK (house law): `@ai-sdk/fal`'s own `loadFalApiKey()` treats any
   `apiKey` of `typeof === 'string'` — INCLUDING `''` — as a final
   value; it only falls back to `process.env.FAL_API_KEY`/`FAL_KEY`
   when `apiKey` is `null`/`undefined`. So passing through an empty
   string would NOT trigger the package's own env fallback — it would
   silently send `Authorization: Key ` (blank) to fal. We refuse before
   ever constructing the client, loudly, so a missing key is never a
   silent env read and never a silent bad-auth request.
   ═══════════════════════════════════════════════════════════════ */

import { createFal } from '@ai-sdk/fal';
import { experimental_startVideo, experimental_getVideoStatus } from 'ai7';

const QUEUE_HOST = 'https://queue.fal.run';

/** Strip a leading `fal-ai/` or `fal/` — mirrors `@ai-sdk/fal`'s own `normalizedModelId`. */
function normalizeModelId(endpoint: string): string {
    return endpoint.replace(/^fal-ai\//, '').replace(/^fal\//, '');
}

/**
 * Build the custom `fetch` ai7's `createFal({ fetch })` will call for
 * every fal request. Rewrites ONLY the exact wrong submit URL
 * `@ai-sdk/fal` always builds for `endpoint` (`${QUEUE_HOST}/fal-ai/<normalized>`,
 * optionally with `?fal_webhook=...`) to the real queue URL
 * `${QUEUE_HOST}/<endpoint>`. Every other URL (status/result, driven by
 * fal's own `response_url`) passes through completely untouched.
 */
export function buildFalFetch(endpoint: string, realFetch: typeof fetch = fetch): typeof fetch {
    const wrongUrl = `${QUEUE_HOST}/fal-ai/${normalizeModelId(endpoint)}`;
    const rightUrl = `${QUEUE_HOST}/${endpoint}`;

    return ((input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string'
            ? input
            : input instanceof URL
                ? input.toString()
                : input.url;

        if (url === wrongUrl) {
            return realFetch(rightUrl, init);
        }
        if (url.startsWith(`${wrongUrl}?`)) {
            return realFetch(rightUrl + url.slice(wrongUrl.length), init);
        }
        return realFetch(input as Parameters<typeof fetch>[0], init);
    }) as typeof fetch;
}

/**
 * Build an ai7 fal video model bound to `endpoint`, sent through the
 * official `createFal({ apiKey, fetch })` override point.
 *
 * Throws loudly if `apiKey` is empty/missing — BYOK house law. Never
 * reads `process.env` (the package would, for a `null`/`undefined`
 * key — we never pass one through to it).
 */
export function falVideoSender(endpoint: string, apiKey: string): ReturnType<ReturnType<typeof createFal>['video']> {
    if (!endpoint) {
        throw new Error('aisdk-fal: missing fal endpoint id.');
    }
    if (!apiKey) {
        throw new Error(
            'aisdk-fal: missing fal API key (BYOK — must come from the user key bag, never process.env).',
        );
    }
    const fal = createFal({ apiKey, fetch: buildFalFetch(endpoint) });
    return fal.video(endpoint);
}

/** Bridge asyncLifecycle.submit-shaped result: `{ jobId, pollUrl }`. */
export interface AisdkFalSubmitResult {
    jobId: string;
    pollUrl: string;
}

/** Bridge asyncLifecycle.poll-shaped result: `{ done, result? }`. */
export interface AisdkFalPollResult {
    done: boolean;
    result?: unknown;
}

type StartVideoOptions = Omit<Parameters<typeof experimental_startVideo>[0], 'model'>;

/**
 * Parse fal's REAL queue request id out of the `responseUrl` ai7's
 * `experimental_startVideo` hands back inside its opaque `operation`
 * (`@ai-sdk/fal`'s `doStart()` sets `operation: { responseUrl, submitUrl }`
 * — see `node_modules/@ai-sdk/fal/dist/index.js`). `responseUrl` is always
 * `https://queue.fal.run/<app>/requests/<request_id>` (optionally with a
 * trailing `/response` fal sometimes appends) — IDENTITY BY ID (house law):
 * every t2v job must get its OWN id, never the shared endpoint string, or
 * the lost-clip resume (`shouldLandResume`) can't tell an old pending job
 * from a re-Make on the same shot. Throws loudly on an unparseable
 * `responseUrl` — never falls back to the endpoint.
 */
export function parseFalRequestId(responseUrl: unknown): string {
    if (typeof responseUrl !== 'string' || !responseUrl) {
        throw new Error(
            `aisdk-fal: fal returned no responseUrl to parse a request id from (got: ${JSON.stringify(responseUrl)}).`,
        );
    }
    const m = /\/requests\/([^/?#]+)/.exec(responseUrl);
    if (!m?.[1]) {
        throw new Error(`aisdk-fal: could not parse fal's request id out of responseUrl: ${responseUrl}`);
    }
    return m[1];
}

/**
 * Bridge-shaped submit: starts the job via ai7's `experimental_startVideo`
 * and returns `{ jobId, pollUrl }` like `fal-queue.ts`'s asyncLifecycle.
 * `jobId` is fal's REAL request id (parsed from the `operation.responseUrl`
 * fal's own submit response set) — never the shared endpoint string
 * (IDENTITY BY ID). `pollUrl` round-trips ai7's opaque `operation`
 * reference — the Bridge's pollUrl contract is already an opaque string,
 * so this is a legal value.
 */
export async function startJob(
    endpoint: string,
    apiKey: string,
    options: StartVideoOptions,
): Promise<AisdkFalSubmitResult> {
    const model = falVideoSender(endpoint, apiKey);
    const started = await experimental_startVideo({ ...options, model });
    const operation = started.operation as { responseUrl?: unknown } | null | undefined;
    const jobId = parseFalRequestId(operation?.responseUrl);
    return {
        jobId,
        pollUrl: JSON.stringify({ endpoint, operation: started.operation as unknown }),
    };
}

/**
 * Bridge-shaped poll: checks the job via ai7's `experimental_getVideoStatus`
 * and returns `{ done, result? }` like `fal-queue.ts`'s asyncLifecycle.
 * Throws loudly on `status: 'error'` — never swallowed.
 */
export async function jobStatus(pollUrl: string, apiKey: string): Promise<AisdkFalPollResult> {
    const parsed = JSON.parse(pollUrl) as { endpoint: string; operation: unknown };
    const model = falVideoSender(parsed.endpoint, apiKey);
    const status = await experimental_getVideoStatus(model, {
        operation: parsed.operation as Parameters<typeof experimental_getVideoStatus>[1]['operation'],
    });

    if (status.status === 'error') {
        throw new Error(`aisdk-fal video job failed: ${status.error}`);
    }
    if (status.status === 'completed') {
        const first = status.videos[0];
        const url = first && 'url' in first ? (first as { url: string }).url : undefined;
        if (!url) {
            throw new Error('aisdk-fal video job completed with no video URL.');
        }
        // Reshape to the Bridge's existing fal-result convention
        // (`{ video: { url } }`) so responseTransformer needs no
        // aisdk-specific branch — byte-identical consumer contract.
        return { done: true, result: { video: { url } } };
    }
    return { done: false };
}

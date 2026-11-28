/* ═══════════════════════════════════════════════════════════════
   Assistant Director — busy-AI retry (AD-S1 part A)
   ───────────────────────────────────────────────────────────────
   The AD's route (/api/chat/open-thought, AD-R1) answers a failed model call with
   { error, category, retryable, retryAfterMs? }. When the AI was only BUSY (rate
   limit, time-out, network, model briefly down) and the route says it is safe,
   the loop waits and asks again — at most RETRY_MAX more times, with a visible
   step line. ONLY the model call retries (asking is replay-safe); a TOOL is never
   retried here — tools change the project. React-free, no keys, no provider names.
   ═══════════════════════════════════════════════════════════════ */

import { offersOf, fixOf, type AiFix, type BrainOffer } from '@/lib/llm/brain-offer';

/** How many EXTRA asks after the first one failed busy. */
export const RETRY_MAX = 2;
/** Default waits when the route gives no retryAfterMs: 3 s, then 8 s. */
export const RETRY_DEFAULT_MS: readonly number[] = [3_000, 8_000];
/** Never wait longer than this for one retry, whatever the provider asked. */
export const RETRY_CAP_MS = 20_000;

/** The kind of failure in plain words (what the director reads). Real reason appended after. */
const CATEGORY_PLAIN: Record<string, string> = {
    rate_limited: 'The AI service is busy right now (too many requests)',
    timeout: 'The AI service took too long to answer',
    network: "The AI service couldn't be reached (connection problem)",
    model_unavailable: 'The AI model is not available right now',
    auth_failed: 'The AI key was refused or is missing (check Settings)',
    billing_required: 'The AI account needs billing set up',
    insufficient_credits: 'The AI account is out of credits',
    content_filtered: "The AI service refused this request (its content filter)",
    invalid_request: 'The AI service rejected the request as invalid',
    payload_too_large: 'The request was too big for the AI service',
};

/** A failed model call, carrying the route's own classification. */
export class ADModelError extends Error {
    readonly category: string;
    readonly retryable: boolean;
    readonly retryAfterMs?: number;
    readonly status?: number;
    /** The route's raw reason (the provider's real words). */
    readonly reason: string;
    /** H-RUN-100: the route's own plain sentence for the director ("OpenAI says your credits ran out — …"), shown as-is. */
    readonly said?: string;
    /** ai-out-of-credits: the named brain can't answer — the other brains the keys reach (lib/llm/brain-offer). */
    readonly offers: BrainOffer[];
    /** useful-error-popups: WHY + the maker's billing page (the pop-up's fix buttons). */
    readonly fix?: AiFix;
    constructor(o: { reason: string; category?: string; retryable?: boolean; retryAfterMs?: number; status?: number; said?: string; offers?: BrainOffer[]; fix?: AiFix }) {
        const plain = o.category ? CATEGORY_PLAIN[o.category] : undefined;
        super(o.said ?? (plain ? `${plain}: ${o.reason}` : o.reason));
        if (o.said) this.said = o.said;
        this.offers = o.offers ?? [];
        if (o.fix) this.fix = o.fix;
        this.name = 'ADModelError';
        this.reason = o.reason;
        this.category = o.category ?? 'unknown';
        this.retryable = o.retryable === true;
        if (typeof o.retryAfterMs === 'number' && Number.isFinite(o.retryAfterMs) && o.retryAfterMs >= 0) this.retryAfterMs = o.retryAfterMs;
        if (o.status != null) this.status = o.status;
    }
}

/**
 * ai-fallback-honest (live v2.15.1): "API 502: <!DOCTYPE html>… ie6 oldie" = Cloudflare's own page — the connection
 * between it and our server dropped (our function had finished). Named in plain words, never the HTML.
 * Returns undefined for anything else (our own JSON answers keep their words).
 */
export function connectionDroppedLine(status: number, bodyText: string): string | undefined {
    if (status !== 502 && status !== 503 && status !== 504) return undefined;
    const t = bodyText.trim();
    if (t && !/^<|<html|<!doctype/i.test(t.slice(0, 200))) return undefined;
    return `the connection to Story Town dropped (${status})`;
}

/** The browser never got an answer at all (fetch's TypeError "Failed to fetch" / "Load failed" / "NetworkError…"). */
export function droppedConnectionError(err: unknown): ADModelError | undefined {
    if (!(err instanceof TypeError)) return undefined;
    return new ADModelError({ reason: `the connection to Story Town dropped (${err.message})`, category: 'connection', retryable: true });
}

/** Build the error from a failed route response (status + body text). Never a generic message. */
export function modelErrorFromResponse(status: number, bodyText: string): ADModelError {
    const dropped = connectionDroppedLine(status, bodyText);
    if (dropped) return new ADModelError({ reason: dropped, category: 'connection', retryable: true, status });
    let body: { error?: unknown; category?: unknown; retryable?: unknown; retryAfterMs?: unknown; said?: unknown } | null = null;
    try { body = JSON.parse(bodyText); } catch { body = null; }
    const reason = body && typeof body.error === 'string' && body.error.trim()
        ? body.error.trim()
        : `API ${status}: ${bodyText.slice(0, 120)}`;
    return new ADModelError({
        reason,
        status,
        category: body && typeof body.category === 'string' ? body.category : undefined,
        retryable: body?.retryable === true,
        retryAfterMs: body && typeof body.retryAfterMs === 'number' ? body.retryAfterMs : undefined,
        said: body && typeof body.said === 'string' && body.said.trim() ? body.said.trim() : undefined,
        offers: offersOf(body),
        fix: fixOf(body),
    });
}

/** How long to wait before retry number `attempt` (0-based): the route's ask, else 3 s then 8 s; capped at 20 s. */
export function retryDelayMs(attempt: number, retryAfterMs?: number): number {
    const want = typeof retryAfterMs === 'number' && retryAfterMs >= 0
        ? retryAfterMs
        : RETRY_DEFAULT_MS[Math.min(attempt, RETRY_DEFAULT_MS.length - 1)];
    return Math.min(want, RETRY_CAP_MS);
}

/** The step line the director sees while the AD waits. */
export function busyRetryLine(n: number): string {
    return `The AI was busy, trying again (${n} of ${RETRY_MAX})`;
}

/** A dropped connection to Story Town is retried ONCE, after this short wait. */
export const CONNECTION_RETRY_MS = 2_000;

/** The step line for retry `n` of this error (a dropped connection says so; a busy AI says busy). */
export function retryLine(n: number, err: ADModelError): string {
    if (err.category === 'empty_answer') return 'The AI sent back an empty answer — asking once more';
    return err.category === 'connection' ? 'Connection dropped — trying again' : busyRetryLine(n);
}

/** A wait that ends early the moment Stop is pressed (checked every 100 ms). */
export function stoppableWait(ms: number, shouldStop?: () => boolean): Promise<void> {
    return new Promise((resolve) => {
        if (ms <= 0 || shouldStop?.()) { resolve(); return; }
        const end = Date.now() + ms;
        const tick = () => {
            if (shouldStop?.() || Date.now() >= end) { resolve(); return; }
            setTimeout(tick, Math.min(100, Math.max(0, end - Date.now())));
        };
        setTimeout(tick, Math.min(100, ms));
    });
}

export function isRetryableModelError(err: unknown): err is ADModelError {
    return err instanceof ADModelError && err.retryable;
}

/**
 * Ask the model; on a busy (retryable) failure wait and ask again, up to RETRY_MAX more times.
 * Returns 'stopped' when Stop was pressed during a wait (no further ask). After the last try the
 * error is re-thrown with its real words + how many tries were made.
 */
export async function askWithBusyRetry(
    ask: () => Promise<string>,
    o: {
        shouldStop?: () => boolean;
        wait?: (ms: number) => Promise<void>;
        onRetry: (n: number, err: ADModelError, waitMs: number) => void;
    },
): Promise<string | { stopped: true }> {
    for (let attempt = 0; ; attempt++) {
        try {
            return await ask();
        } catch (err) {
            if (o.shouldStop?.()) throw err; // the caller turns an aborted ask into Stop
            if (!isRetryableModelError(err)) throw err;
            // A dropped connection: once only (safe — the route only answers words; every tool runs here in the
            // browser, so a lost reply ran nothing. The second ask is one more paid model call, said in the step line).
            // G-32 (Inkling 2 Small: "The AI sent back an empty answer"): an empty answer is asked again once too.
            const once = err.category === 'connection' || err.category === 'empty_answer';
            const max = once ? 1 : RETRY_MAX;
            if (attempt >= max) {
                throw new ADModelError({
                    reason: `${err.reason} (tried ${attempt + 1} times)`,
                    category: err.category, retryable: false, status: err.status, said: err.said,
                });
            }
            const ms = once ? CONNECTION_RETRY_MS : retryDelayMs(attempt, err.retryAfterMs);
            o.onRetry(attempt + 1, err, ms);
            await (o.wait ?? ((t: number) => stoppableWait(t, o.shouldStop)))(ms);
            if (o.shouldStop?.()) return { stopped: true };
        }
    }
}

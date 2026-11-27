/* ═══════════════════════════════════════════════════════════════
   OpenRouter OAuth PKCE — "Connect OpenRouter" one-click flow (KEY-OR1)

   React-free (the headless AD MCP graph can reach src/lib — see settings MAP.md).
   The whole exchange runs in the BROWSER, straight to openrouter.ai: the key
   NEVER touches our server and is never logged (BYOK law).

   Docs: https://openrouter.ai/docs/guides/overview/auth/oauth

   Flow:
     1. startConnect(origin) — makes a verifier + state, stashes them in
        sessionStorage, returns the openrouter.ai auth URL to send the user to.
     2. The user authorizes on openrouter.ai and is sent back to
        /connect/openrouter?code=...&state=...
     3. The callback page calls finishConnect(code, state) — checks state,
        reads the stashed verifier, exchanges the code for a real key, then
        clears the stash. Never a silent catch: every failure returns a loud
        { ok:false, reason }.
   ═══════════════════════════════════════════════════════════════ */

export const OR_VERIFIER_STORAGE_KEY = 'storytown_openrouter_pkce_verifier';
export const OR_STATE_STORAGE_KEY = 'storytown_openrouter_pkce_state';

const AUTH_URL = 'https://openrouter.ai/auth';
const EXCHANGE_URL = 'https://openrouter.ai/api/v1/auth/keys';
const CALLBACK_PATH = '/connect/openrouter';

/** base64url, no padding (RFC 7636 §A). */
function base64url(bytes: Uint8Array): string {
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** A fresh PKCE code_verifier: 43-128 url-safe chars (we use 64 random bytes → 86 chars). */
export function generateCodeVerifier(): string {
    const bytes = new Uint8Array(64);
    globalThis.crypto.getRandomValues(bytes);
    return base64url(bytes);
}

/** A fresh, unguessable state token tying the callback to THIS browser tab's request. */
export function generateState(): string {
    const bytes = new Uint8Array(32);
    globalThis.crypto.getRandomValues(bytes);
    return base64url(bytes);
}

/** S256 code_challenge = base64url(sha256(verifier)) — no padding. */
export async function computeCodeChallenge(verifier: string, subtle: SubtleCrypto = globalThis.crypto.subtle): Promise<string> {
    const data = new TextEncoder().encode(verifier);
    const digest = await subtle.digest('SHA-256', data);
    return base64url(new Uint8Array(digest));
}

/** The URL to send the user to on openrouter.ai. Pure — pass in the already-computed challenge. */
export function buildAuthUrl(origin: string, codeChallenge: string, state: string): string {
    const params = new URLSearchParams({
        callback_url: `${origin}${CALLBACK_PATH}`,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
        key_label: 'StoryTown',
        state,
    });
    return `${AUTH_URL}?${params.toString()}`;
}

export interface ConnectStart { authUrl: string; state: string }

/**
 * Begin the connect flow: makes a verifier + state, stashes BOTH in sessionStorage
 * (survives the round trip to openrouter.ai, cleared on finish), and returns the
 * URL to navigate to. Call this right before `window.location.href = authUrl`.
 */
export async function startConnect(origin: string): Promise<ConnectStart> {
    const verifier = generateCodeVerifier();
    const state = generateState();
    const challenge = await computeCodeChallenge(verifier);
    sessionStorage.setItem(OR_VERIFIER_STORAGE_KEY, verifier);
    sessionStorage.setItem(OR_STATE_STORAGE_KEY, state);
    return { authUrl: buildAuthUrl(origin, challenge, state), state };
}

/** Clear the stashed verifier/state — call once the flow is done, success or failure. */
export function clearConnectStash(): void {
    sessionStorage.removeItem(OR_VERIFIER_STORAGE_KEY);
    sessionStorage.removeItem(OR_STATE_STORAGE_KEY);
}

export type ExchangeResult = { ok: true; key: string } | { ok: false; reason: string };

/**
 * Exchange the authorization code for a real API key. Straight to openrouter.ai
 * from the browser — the key never touches our server. Loud on every failure;
 * never throws.
 */
export async function exchangeCode(code: string, codeVerifier: string): Promise<ExchangeResult> {
    try {
        const res = await fetch(EXCHANGE_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code, code_verifier: codeVerifier, code_challenge_method: 'S256' }),
        });
        if (!res.ok) {
            let reason = `OpenRouter exchange failed (${res.status})`;
            try {
                const body = await res.json();
                const msg = body?.error?.message || body?.message;
                if (msg) reason = `OpenRouter says: ${msg}`;
            } catch { /* non-JSON error body — keep the status-based reason */ }
            return { ok: false, reason };
        }
        const data = await res.json();
        const key = data?.key;
        if (!key || typeof key !== 'string') {
            return { ok: false, reason: 'OpenRouter did not return a key' };
        }
        return { ok: true, key };
    } catch (err) {
        return { ok: false, reason: err instanceof Error ? err.message : String(err) };
    }
}

export type FinishConnectResult =
    | { ok: true; key: string }
    | { ok: false; reason: string };

/**
 * Validate the callback's state against the stashed one, pull the stashed verifier,
 * and exchange the code. Does NOT clear the stash or save the key — the caller
 * (the connect page) owns side effects (save, check, clear) so this stays testable
 * as pure request-shaping + one fetch.
 */
// ─── Return trip (mirrors src/lib/billing/stripe-map.ts's ?billing= pattern) ───
// After the connect page finishes, it sends the user back to wherever they started
// (src/lib/return-to.ts) with ?orConnect=ok or ?orConnect=err&reason=... so the
// pipeline layout can open Settings → Access and show the ONE plain result line.

export const OR_RETURN_PARAM = 'orConnect';
export const OR_RETURN_REASON_PARAM = 'orReason';

export type OrConnectReturn = { ok: true } | { ok: false; reason: string };

/** path (+query) + the orConnect params appended. */
export function appendOrConnectReturn(pathWithQuery: string, result: OrConnectReturn): string {
    const [path, query = ''] = pathWithQuery.split('?');
    const q = new URLSearchParams(query);
    q.set(OR_RETURN_PARAM, result.ok ? 'ok' : 'err');
    if (!result.ok) q.set(OR_RETURN_REASON_PARAM, result.reason);
    else q.delete(OR_RETURN_REASON_PARAM);
    return `${path}?${q.toString()}`;
}

/** Read ?orConnect= from a search string. null = this page load isn't an OpenRouter connect return. */
export function readOrConnectReturn(search: string | null | undefined): OrConnectReturn | null {
    const q = new URLSearchParams(search ?? '');
    const v = q.get(OR_RETURN_PARAM);
    if (v === 'ok') return { ok: true };
    if (v === 'err') return { ok: false, reason: q.get(OR_RETURN_REASON_PARAM) || 'OpenRouter connect failed' };
    return null;
}

/** The search string with ?orConnect= (and ?orReason=) removed — so the URL doesn't replay the result on refresh. */
export function withoutOrConnectReturn(search: string): string {
    const q = new URLSearchParams(search);
    q.delete(OR_RETURN_PARAM);
    q.delete(OR_RETURN_REASON_PARAM);
    const s = q.toString();
    return s ? `?${s}` : '';
}

export async function finishConnect(code: string | null, state: string | null): Promise<FinishConnectResult> {
    if (!code) {
        return { ok: false, reason: 'OpenRouter did not return a code (the connection was cancelled or denied).' };
    }
    const savedState = sessionStorage.getItem(OR_STATE_STORAGE_KEY);
    const savedVerifier = sessionStorage.getItem(OR_VERIFIER_STORAGE_KEY);
    if (!savedVerifier || !savedState) {
        return { ok: false, reason: 'Nothing to finish — this tab never started a connection (opened in another tab?).' };
    }
    if (!state || state !== savedState) {
        return { ok: false, reason: 'State mismatch — this callback does not match the connection this tab started.' };
    }
    return exchangeCode(code, savedVerifier);
}

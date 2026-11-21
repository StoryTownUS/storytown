/* Return-to (Job 55 return bug). When the pipeline auth guard has to send someone to "/" (no session),
 * it remembers WHERE they were (path + query, e.g. "/storyboard?billing=done") so that after sign-in
 * "/" sends them back THERE — not to the Writer's Room, and not via a stale studio-return key (which is
 * how a Stripe return ended on /bible). Same-site paths only. Pure helpers + a sessionStorage slot
 * (survives the Google OAuth round trip in the same tab even if the provider drops our query). */

export const RETURN_TO_PARAM = 'next';
export const RETURN_TO_KEY = 'storytown-return-to';

/** Only a same-site path with optional query ("/bible?billing=done"). Anything else → null. */
export function safeReturnTo(p: unknown): string | null {
    if (typeof p !== 'string' || !p.startsWith('/') || p.startsWith('//') || p.includes('\\') || /[\r\n]/.test(p)) return null;
    const noHash = p.split('#')[0];
    return noHash === '/' || noHash.startsWith('/?') ? null : noHash;
}

/** "/" + ?next=<where they were> — the guard's bounce target. */
export function bounceUrl(pathWithQuery: string): string {
    const back = safeReturnTo(pathWithQuery);
    return back ? `/?${RETURN_TO_PARAM}=${encodeURIComponent(back)}` : '/';
}

/** Where "/" should send a signed-in user back to, from its own search string (or null). */
export function readReturnTo(search: string | null | undefined): string | null {
    return safeReturnTo(new URLSearchParams(search ?? '').get(RETURN_TO_PARAM));
}

export function rememberReturnTo(pathWithQuery: string): void {
    const back = safeReturnTo(pathWithQuery);
    try { if (back) sessionStorage.setItem(RETURN_TO_KEY, back); } catch { /* storage off → the ?next= param still carries it */ }
}

/** The remembered spot, without clearing it. */
export function peekReturnTo(): string | null {
    try { return safeReturnTo(sessionStorage.getItem(RETURN_TO_KEY)); } catch { return null; }
}

/** Read AND clear the remembered spot (one use). */
export function takeReturnTo(search: string | null | undefined): string | null {
    let stored: string | null = null;
    try { stored = sessionStorage.getItem(RETURN_TO_KEY); sessionStorage.removeItem(RETURN_TO_KEY); } catch { /* ignore */ }
    return readReturnTo(search) ?? safeReturnTo(stored);
}

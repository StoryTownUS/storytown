/* ═══════════════════════════════════════════════════════════════
   http-fail-words — a failed server answer in plain words (owner 2026-12-09, live: "Restyle failed" /
   "Replace Character failed" with no reason). The server's OWN error words win (`friendly` / `error` / `message`);
   a page that isn't JSON (a host's timeout or size-limit page) is said by what its status means + the page's own
   text, never a bare "failed (504)". Pure — the Change it cards' doors (run-modifier routePost, performance-actions
   post) read every failed answer through this.
   ═══════════════════════════════════════════════════════════════ */

const STATUS_WORDS: Record<number, string> = {
    400: 'the server refused the request',
    401: 'you are not signed in (or the sign-in ran out)',
    403: 'this account is not allowed to do that',
    404: 'the server has no such door',
    408: 'the request took too long to arrive',
    410: 'this model was retired by its maker (it no longer runs) — pick another engine',
    413: 'the clip was too big to send to the server',
    429: 'too many requests at once — wait a moment',
    500: 'the server hit an error and gave no reason',
    502: 'the server could not reach the engine',
    503: 'the server is not available right now',
    504: 'the server stopped waiting for the engine (it took longer than the time limit) — the engine may still finish and charge; check Settings → Usage',
};

/** The words for a failed answer: the server's own error, else what the status means + the page's own text. */
export function httpFailWords(what: string, status: number, body: string): string {
    let data: unknown = null;
    try { data = JSON.parse(body); } catch { /* not JSON — a host's own page */ }
    if (data && typeof data === 'object') {
        const d = data as Record<string, unknown>;
        for (const k of ['friendly', 'error', 'message'] as const) {
            const v = d[k];
            if (typeof v === 'string' && v.trim()) return v.trim();
            if (v && typeof v === 'object' && typeof (v as { message?: unknown }).message === 'string' && (v as { message: string }).message.trim()) {
                return (v as { message: string }).message.trim();
            }
        }
    }
    const text = body.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
    const meaning = STATUS_WORDS[status] ?? `the server answered ${status}`;
    return `${what} failed: ${meaning}${text ? ` (the server said: "${text}")` : ''}.`;
}

/** Read a Response: its JSON (or {}) + the plain failure words when it is not ok. */
export async function readAnswer(res: Response, what: string): Promise<{ data: Record<string, unknown>; fail?: string }> {
    // a stand-in answer with only json() (tests, old fetch shims) is read the same way
    const body = typeof res.text === 'function' ? await res.text().catch(() => '')
        : JSON.stringify(await (res as { json?: () => Promise<unknown> }).json?.().catch(() => ({})) ?? {});
    let data: Record<string, unknown> = {};
    try { const j = JSON.parse(body); if (j && typeof j === 'object') data = j as Record<string, unknown>; } catch { /* not JSON */ }
    return res.ok ? { data } : { data, fail: httpFailWords(what, res.status, body) };
}

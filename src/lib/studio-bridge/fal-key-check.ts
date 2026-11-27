// ─── fal.ai key check — ONE shared, free, honest function (card: fal.ai key check) ───
//
// Owner bug (2026-11-03): the old per-manifest checks each sent a REAL image job
// (POST queue.fal.run/fal-ai/flux/schnell) just to test a key. That both costs money
// and — for a funded account whose key is real but merely non-admin — came back as a
// generic "Didn't work / Invalid API key", which was simply false.
//
// This checks a FREE, side-effect-free endpoint instead: GET /v1/models/usage.
// Measured 2026-11-03 from the browser:
//   real key  → 403 {"error":{"type":"authorization_error","message":"This API key is
//               not permitted to perform…"}}   (the key IS valid — just not an admin key)
//   fake key  → 401 {"error":{"type":"authorization_error","message":"Invalid API key"}}
//
// Every manifest whose auth.envVar is 'FAL_KEY' imports THIS — never re-implement.
import type { ValidationResult } from './types';

const FAL_USAGE_URL = 'https://api.fal.ai/v1/models/usage?limit=1';

function extractMessage(body: string): string | undefined {
    try {
        const parsed = JSON.parse(body) as { error?: { message?: string } };
        return parsed?.error?.message;
    } catch {
        return undefined;
    }
}

export async function validateFalKey(key: string): Promise<ValidationResult> {
    const trimmed = (key || '').trim();
    if (!trimmed || trimmed.length < 8) {
        return { ok: false, reason: 'Key too short' };
    }

    let res: Response;
    let body: string;
    try {
        res = await fetch(FAL_USAGE_URL, {
            method: 'GET',
            headers: { Authorization: `Key ${trimmed}` },
        });
        body = await res.text();
    } catch {
        // Network/CORS failure — same rule as today: don't tell the user "Didn't work"
        // for something that's our own reachability problem, not their key.
        return { ok: true, reason: "couldn't check from here" };
    }

    const message = extractMessage(body);

    if (res.status === 200) {
        return { ok: true };
    }

    if (res.status === 403 && (message || '').toLowerCase().includes('not permitted')) {
        // The key is real; it just isn't an admin key for this endpoint.
        return { ok: true };
    }

    if (res.status === 401) {
        return { ok: false, reason: 'fal.ai says: ' + (message || 'Invalid API key') };
    }

    return {
        ok: false,
        reason: 'fal.ai says (' + res.status + '): ' + (message || body.slice(0, 160)),
    };
}

/* ─── Story Town — Provider Utilities ─── */

// Diagnostic log file — readable even when we don't control the dev server terminal.
// fs/path are loaded lazily at runtime (server only) to avoid breaking client bundles.
// TODO: Remove after Phase 5 timeout adjustment is complete.

function diagLog(line: string) {
    if (typeof window !== 'undefined') return; // no-op on client
    try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const fs = require('fs') as typeof import('fs');
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const path = require('path') as typeof import('path');
        const logPath = path.join(process.cwd(), '.next', 'poll-diagnostics.log');
        const ts = new Date().toISOString();
        fs.appendFileSync(logPath, `[${ts}] ${line}\n`);
    } catch { /* non-critical */ }
}

/**
 * Poll a URL until a condition is met or timeout.
 * Most AI providers follow: POST to start → GET to poll → result when done.
 */
export async function pollUntilDone<T>(
    pollUrl: string,
    headers: Record<string, string>,
    isDone: (data: T) => boolean,
    _extractResult: (data: T) => unknown,
    opts?: { intervalMs?: number; maxAttempts?: number; label?: string },
): Promise<T> {
    const interval = opts?.intervalMs ?? 3000;
    const maxAttempts = opts?.maxAttempts ?? 120; // 6 min default
    const label = opts?.label ?? 'unknown';
    const t0 = Date.now();
    diagLog(`[poll:${label}] START — url=${pollUrl.slice(0, 120)} interval=${interval}ms maxAttempts=${maxAttempts}`);

    let consecutive4xx = 0;

    for (let i = 0; i < maxAttempts; i++) {
        await sleep(interval);
        const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
        const res = await fetch(pollUrl, { headers });
        if (!res.ok) {
            const msg = `[poll:${label}] attempt=${i + 1}/${maxAttempts} | elapsed=${elapsed}s | HTTP ${res.status} (non-ok)`;
            console.warn(msg);
            diagLog(msg);
            // Fail LOUD and IMMEDIATELY on unambiguous non-retryable client errors —
            // these never resolve by retrying, so spinning until the poll timeout
            // would hide a real failure (key revoked, job id unknown/expired) behind
            // a misleading multi-minute "timeout" error (house law: loud errors).
            //   401/403 — key revoked/expired mid-poll
            //   404     — job id unknown, or expired after provider's retention window
            if (res.status === 401 || res.status === 403 || res.status === 404) {
                const errBody = await res.text().catch(() => '');
                const failMsg = `[poll:${label}] FAIL-FAST: HTTP ${res.status} is non-retryable — ${errBody.slice(0, 200)}`;
                console.error(failMsg);
                diagLog(failMsg);
                throw new Error(`${label} polling failed: HTTP ${res.status}. ${errBody.slice(0, 200) || 'Not retryable.'}`);
            }
            // Fail-fast on persistent 4xx (except 429 rate-limit) after 3 consecutive
            // occurrences — covers 400/422 (bad request params) that could in theory
            // be a one-off flicker, but should not be retried indefinitely either.
            // Prevents URL/method bugs from producing misleading 8-minute "timeouts".
            if (res.status >= 400 && res.status < 500 && res.status !== 429) {
                consecutive4xx++;
                if (consecutive4xx >= 3) {
                    const failMsg = `[poll:${label}] FAIL-FAST: ${consecutive4xx} consecutive HTTP ${res.status} responses — polling URL or method is wrong, not a transient error`;
                    console.error(failMsg);
                    diagLog(failMsg);
                    throw new Error(`${label} polling failed: HTTP ${res.status} (${consecutive4xx} consecutive). Check the polling URL and method.`);
                }
            } else {
                consecutive4xx = 0; // Reset on non-4xx errors (5xx, network, etc.)
            }
            continue;
        }
        consecutive4xx = 0; // Reset on success
        const data = (await res.json()) as T;
        // Extract observable fields for logging (status, queue_position, etc.)
        const statusField = (data as Record<string, unknown>)?.status ?? (data as Record<string, unknown>)?.task_status ?? '?';
        const queuePos = (data as Record<string, unknown>)?.queue_position;
        const msg = `[poll:${label}] attempt=${i + 1}/${maxAttempts} | elapsed=${elapsed}s | status=${statusField}${queuePos != null ? ` | queuePos=${queuePos}` : ''}`;
        console.log(msg);
        diagLog(msg);
        if (isDone(data)) {
            const doneMsg = `[poll:${label}] DONE after ${elapsed}s (attempt ${i + 1})`;
            console.log(doneMsg);
            diagLog(doneMsg);
            return data;
        }
    }
    const totalSec = (maxAttempts * interval) / 1000;
    const timeoutMsg = `[poll:${label}] TIMEOUT after ${totalSec}s (${maxAttempts} attempts)`;
    console.error(timeoutMsg);
    diagLog(timeoutMsg);
    throw new Error(`${label} Polling timed out after ${totalSec}s`);
}

/**
 * Download a URL to a base64 data URI.
 */
/* SSRF guard (security hardening 2026-11-27). This file is bundled for the browser too (manifests → registry),
 * so it can't import net-guard.ts (node:dns). The server-only routing.ts installs guardedFetch here at load —
 * same pattern as comfyui.ts installComfyUIServerHooks. On Vercel with no guard installed → refuse (fail closed). */
let serverUrlFetch: ((url: string) => Promise<Response>) | null = null;
export function installServerUrlFetch(fn: (url: string) => Promise<Response>): void { serverUrlFetch = fn; }
function fetchUrlFromServer(url: string): Promise<Response> {
    if (typeof window !== 'undefined' || !process.env.VERCEL) return (serverUrlFetch ?? fetch)(url);
    if (!serverUrlFetch) throw new Error('The picture address check is not wired on this server (routing.ts) — refusing to fetch it.');
    return serverUrlFetch(url);
}

export async function urlToBase64(url: string, mimeType = 'image/png'): Promise<string> {
    // Node.js fetch requires absolute URLs — relative paths like /api/... fail on the server.
    // Prepend localhost origin when given a relative URL.
    let absoluteUrl = url;
    if (url.startsWith('/')) {
        const origin = process.env.NEXTAUTH_URL || process.env.NEXT_PUBLIC_APP_URL || `http://localhost:${process.env.PORT || 3000}`;
        absoluteUrl = `${origin.replace(/\/$/, '')}${url}`;
    }
    const res = await fetchUrlFromServer(absoluteUrl);
    const buf = await res.arrayBuffer();
    const b64 = Buffer.from(buf).toString('base64');
    const detectedMime = res.headers.get('content-type')?.split(';')[0] || mimeType;
    return `data:${detectedMime};base64,${b64}`;
}

export function sleep(ms: number): Promise<void> {
    return new Promise(r => setTimeout(r, ms));
}

/**
 * Upload a base64 data URI to fal.ai's CDN storage.
 * Returns a publicly accessible HTTPS URL (e.g. https://v3.fal.media/files/...).
 *
 * Used by providers that require a public URL (e.g. LTX-direct's `image_uri`)
 * when the source image was generated by a provider that only returns base64
 * (e.g. Gemini direct).
 *
 * @param dataUri  base64 data URI (data:image/png;base64,...)
 * @param falKey   fal.ai API key
 * @param fileName optional multipart filename — a human-meaningful name the
 *                 model can refer to (e.g. "sal.jpg"). Sanitised to [a-z0-9.-]
 *                 and used AS GIVEN (its own extension is kept: the name is
 *                 what the model sees, so it must match the file the user
 *                 named). Omit for the legacy generated
 *                 `storyboard-frame-<ts>.<ext>`.
 * @returns        public CDN URL
 */
export async function uploadToFalCdn(dataUri: string, falKey: string, fileName?: string): Promise<string> {
    // Extract raw bytes from data URI
    const commaIdx = dataUri.indexOf(',');
    if (commaIdx < 0) throw new Error('uploadToFalCdn: invalid data URI (no comma)');
    const mimeMatch = dataUri.slice(0, commaIdx).match(/data:([^;]+)/);
    const mimeType = mimeMatch?.[1] || 'image/png';
    const b64 = dataUri.slice(commaIdx + 1);
    const buffer = Buffer.from(b64, 'base64');

    // Build multipart form data manually (Node.js — no browser FormData needed)
    const boundary = `----FalUpload${Date.now()}`;
    const ext = mimeType.includes('jpeg') || mimeType.includes('jpg') ? 'jpg' : 'png';
    // A caller-supplied name reaches the model as-is (sanitised to a safe
    // filename), keeping its OWN extension — the name is what the model refers
    // to, so `sal.jpg` must arrive as `sal.jpg`, not be silently re-labelled by
    // the data URI's mime. With no name, generate the legacy `storyboard-frame-<ts>`.
    const sanitized = fileName
        ? fileName.trim().toLowerCase().replace(/[^a-z0-9.-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '')
        : '';
    const filename = sanitized
        ? (/\.[a-z0-9]+$/.test(sanitized) ? sanitized : `${sanitized}.${ext}`)
        : `storyboard-frame-${Date.now()}.${ext}`;

    const bodyParts = [
        `--${boundary}\r\n`,
        `Content-Disposition: form-data; name="file"; filename="${filename}"\r\n`,
        `Content-Type: ${mimeType}\r\n`,
        `\r\n`,
    ];
    const header = Buffer.from(bodyParts.join(''));
    const footer = Buffer.from(`\r\n--${boundary}--\r\n`);
    const body = Buffer.concat([header, buffer, footer]);

    console.log(`[fal-cdn-upload] Uploading ${Math.round(buffer.length / 1024)}KB ${mimeType} to fal CDN...`);

    // H-RUN-96 (live 2026-11-11: a 1280×720 5 s clip → "too large" on the simple upload): a clip / sound goes up the
    // way fal's OWN client sends files (initiate → PUT, multipart above 90 MB) — no size limit there.
    if (!mimeType.startsWith('image/')) {
        const { falClientUpload } = await import('@/lib/studio-bridge/manifests/fal-storage-upload');
        return await falClientUpload(buffer, mimeType, filename, falKey);
    }

    // fal.ai REST API upload endpoint (NOT the old fal.ai/api/storage/upload)
    // Docs: https://fal.ai/docs/documentation/model-apis/fal-cdn
    const res = await fetch('https://api.fal.ai/v1/serverless/files/upload', {
        method: 'POST',
        headers: {
            'Authorization': `Key ${falKey}`,
            'Content-Type': `multipart/form-data; boundary=${boundary}`,
        },
        body,
    });

    if (res.status === 401 || res.status === 403 || res.status === 413) {
        // Real run 2026-11-06 (Axon): a normal fal API key gets 403 "not permitted" here (this
        // endpoint wants an admin-scope key). fal's own client upload accepts ordinary keys.
        const { falClientUpload } = await import('@/lib/studio-bridge/manifests/fal-storage-upload');
        return await falClientUpload(buffer, mimeType, filename, falKey);
    }
    if (!res.ok) {
        const errText = await res.text();
        console.error(`[fal-cdn-upload] FAILED: HTTP ${res.status} — ${errText.slice(0, 200)}`);
        throw new Error(`fal CDN upload failed (${res.status}): ${errText.slice(0, 200)}`);
    }

    const result = await res.json() as { url?: string; file_url?: string };
    const cdnUrl = result.url || result.file_url;
    if (!cdnUrl) {
        throw new Error(`fal CDN upload returned no URL. Response: ${JSON.stringify(result).slice(0, 200)}`);
    }

    console.log(`[fal-cdn-upload] Success: ${cdnUrl.slice(0, 80)}`);
    return cdnUrl;
}

/**
 * Generate a JWT token for Kling API auth.
 * Kling uses accessKey:secretKey format with HMAC-SHA256 signing.
 */
export async function generateKlingJwt(accessKey: string, secretKey: string): Promise<string> {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const payload = Buffer.from(
        JSON.stringify({ iss: accessKey, exp: now + 1800, nbf: now - 5 }),
    ).toString('base64url');

    const { createHmac } = await import('crypto');
    const signature = createHmac('sha256', secretKey)
        .update(`${header}.${payload}`)
        .digest('base64url');
    return `${header}.${payload}.${signature}`;
}

/**
 * Parse Kling accessKey:secretKey from a combined key string.
 */
export function parseKlingKey(apiKey: string): { accessKey: string; secretKey: string } {
    if (!apiKey.includes(':')) {
        throw new Error('Kling API key must be in "accessKey:secretKey" format');
    }
    const [accessKey, secretKey] = apiKey.split(':', 2);
    return { accessKey, secretKey };
}

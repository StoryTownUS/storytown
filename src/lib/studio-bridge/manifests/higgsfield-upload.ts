/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Higgsfield media hosting (upload-before-submit)

   t_6b699641. Higgsfield's Genjutsu / Cinema Studio / Soul 2 all take
   *public HTTPS URLs* for their inputs (video_url, image_urls,
   image_url). A Bin clip or reference image arrives as a data: URI
   (base64), a browser blob: URL, or a bare MediaKey — none of which
   Higgsfield can read. This ONE helper turns any of those into a
   reachable public URL, for ALL Higgsfield models ("One copy").

   Order of preference (see brief point 1):
     a) Higgsfield's OWN upload (docs.higgsfield.ai/docs/concepts/file-uploads):
          POST https://api.higgsfield.ai/files/generate-upload-url  {content_type}
            → { public_url, upload_url, upload_headers }
          PUT <upload_url> with upload_headers + raw bytes
        The final `public_url` is what the model parameter receives.
        Uses ONLY the user's Higgsfield key (BYOK).
     b) If Higgsfield's upload is unavailable (no key / endpoint error),
        fall back to hosting with NO extra provider key: the app's
        Supabase media host (hostFrame/hostMedia). This always works
        when the app's Supabase env is configured.
     c) If a fal key is present, uploadToFalCdn is also available as a
        fallback host (fal CDN). Used before Supabase only when the
        caller explicitly prefers it.

   Loudly: a clip/images size over `HIGGSFIELD_INPUT_MAX_BYTES` throws a
   plain sentence (never a silent drop). If NO host works, the thrown
   error NAMES the helper that failed so the operator knows what to fix.

   BYOK: keys come from the caller's key bag only. Never process.env,
   never logged, never echoed into message text.
   ═══════════════════════════════════════════════════════════════ */

import { uploadToFalCdn } from '@/lib/ai/provider-utils';
import { hostFrame, hostMedia } from '@/lib/ai/host-frame';

const HF_BASE_URL = 'https://api.higgsfield.ai';
const HF_UPLOAD_URL_ENDPOINT = `${HF_BASE_URL}/files/generate-upload-url`;

/**
 * The hard ceiling for a single Higgsfield model INPUT (video or image).
 * Higgsfield's file-upload docs publish the accepted content types but no
 * byte cap; 50 MB is the app's own inline-clip ceiling (run-modifier.ts) and
 * a safe ceiling for a presigned model input. Over this → a LOUD, plain
 * error before any network call (brief point 2).
 */
export const HIGGSFIELD_INPUT_MAX_BYTES = 50 * 1024 * 1024;

export type HiggsfieldInputKind = 'video' | 'image';

/** Raw bytes + mime, handed in by the caller when the source is not a data: URI. */
export interface MediaBytes {
    bytes: Uint8Array;
    mime: string;
}

export interface HostForHiggsfieldOptions {
    /** Higgsfield API key (from the user's key bag). Enables Higgsfield's own upload. */
    higgsfieldKey?: string;
    /** fal.ai key (from the user's key bag). Enables the fal CDN fallback. */
    falKey?: string;
    /**
     * Resolver for sources the SERVER cannot read itself (`blob:` URLs and bare
     * MediaKeys live in the browser). When present it is called to get the real
     * bytes. A `blob:`/MediaKey source with NO resolver throws loudly.
     */
    readBytes?: () => Promise<MediaBytes>;
}

/** Content type used both for Higgsfield's presigned URL and for the Supabase/fal host. */
function normalizeContentType(raw: string | undefined, kind: HiggsfieldInputKind): string {
    const ct = (raw || '').split(';')[0].trim().toLowerCase();
    if (!ct) return kind === 'video' ? 'video/mp4' : 'image/png';
    // Higgsfield accepts image/jpeg, image/jpg, image/png, image/webp, image/gif,
    // audio/wav, audio/x-wav, video/mp4. Map common browser variants onto them.
    if (ct === 'video/quicktime') return 'video/mp4';
    if (ct === 'image/jpg') return 'image/jpeg';
    return ct;
}

/** Split a `data:<mime>;base64,<payload>` URI into bytes + mime. Throws loudly on a malformed URI. */
function decodeDataUri(src: string): MediaBytes {
    const commaIdx = src.indexOf(',');
    if (commaIdx < 0) throw new Error('Higgsfield upload: malformed data: URI (no comma).');
    const header = src.slice(0, commaIdx);
    if (!/;base64/i.test(header)) {
        throw new Error('Higgsfield upload: only base64 data: URIs are supported (got a non-base64 data URI).');
    }
    const mime = (header.match(/data:([^;]+)/)?.[1] || 'application/octet-stream').trim();
    const bytes = new Uint8Array(Buffer.from(src.slice(commaIdx + 1), 'base64'));
    return { bytes, mime };
}

/**
 * Higgsfield's own upload: presign → PUT the bytes → return `public_url`.
 * Throws loudly on any non-OK step so the caller can fall back.
 */
async function uploadToHiggsfield(bytes: Uint8Array, mime: string, key: string): Promise<string> {
    const presignRes = await fetch(HF_UPLOAD_URL_ENDPOINT, {
        method: 'POST',
        headers: {
            Authorization: `Key ${key}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ content_type: mime }),
    });
    if (!presignRes.ok) {
        const detail = await presignRes.text().catch(() => '');
        throw new Error(`Higgsfield generate-upload-url failed (${presignRes.status})${detail ? `: ${detail.slice(0, 200)}` : ''}`);
    }

    const presigned = await presignRes.json() as {
        public_url?: string;
        upload_url?: string;
        content_type?: string;
        upload_headers?: Record<string, string>;
    };
    if (!presigned.upload_url || !presigned.public_url) {
        throw new Error('Higgsfield generate-upload-url returned no upload_url/public_url.');
    }

    // Send the file to the presigned storage URL with EXACTLY the headers it returned.
    // NEVER send Higgsfield API credentials to the storage URL (docs are explicit).
    const putRes = await fetch(presigned.upload_url, {
        method: 'PUT',
        headers: { ...(presigned.upload_headers || {}) },
        // Buffer copy keeps the body a plain ArrayBuffer view across fetch implementations.
        body: Buffer.from(bytes),
    });
    if (!putRes.ok) {
        const detail = await putRes.text().catch(() => '');
        throw new Error(`Higgsfield file PUT failed (${putRes.status})${detail ? `: ${detail.slice(0, 200)}` : ''}`);
    }

    return presigned.public_url;
}

/** Data URI wrapper for the Supabase / fal fallbacks (they take a data: URI in). */
function toDataUri(bytes: Uint8Array, mime: string): string {
    return `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
}

/**
 * Turn any Higgsfield input source into a public HTTPS URL Higgsfield can fetch.
 *
 * @param src  The input as it arrived: an http(s) URL, a `data:` URI, a `blob:`
 *             URL, or a bare MediaKey string. `''`/undefined is returned as `''`.
 * @param kind 'video' | 'image' — drives the default content type + error wording.
 * @param opts Keys (BYOK) + an optional browser-side byte resolver.
 */
export async function hostForHiggsfield(
    src: string,
    kind: HiggsfieldInputKind,
    opts: HostForHiggsfieldOptions = {},
): Promise<string> {
    const label = kind === 'video' ? 'clip' : 'reference image';
    const raw = (src || '').trim();
    if (!raw) return '';

    // Already public → nothing to do.
    if (/^https?:\/\//i.test(raw)) return raw;

    // Resolve the BYTES: from a data: URI directly, or from the caller's resolver
    // for browser-local sources (blob: / MediaKey) the server cannot read.
    let media: MediaBytes;
    if (raw.startsWith('data:')) {
        media = decodeDataUri(raw);
    } else if (raw.startsWith('blob:') || !/^[a-z]+:/i.test(raw)) {
        if (!opts.readBytes) {
            throw new Error(
                `Higgsfield cannot read this ${label} — it is not a public HTTPS URL ` +
                `(${raw.startsWith('blob:') ? 'the clip is a browser blob:' : 'a local Bin key'}) and no ` +
                `byte reader was provided. Send it as a hosted clip so Higgsfield can fetch it.`,
            );
        }
        media = await opts.readBytes();
    } else {
        // Some other scheme we do not understand (e.g. file:) — loud, not silent.
        throw new Error(`Higgsfield cannot read this ${label}: unsupported source scheme "${raw.slice(0, 24)}".`);
    }

    const mime = normalizeContentType(media.mime, kind);

    // ── Size guard (brief point 2): loud plain error, before any upload call ──
    if (media.bytes.byteLength > HIGGSFIELD_INPUT_MAX_BYTES) {
        const mb = (media.bytes.byteLength / 1024 / 1024).toFixed(1);
        throw new Error(
            `This ${label} is ${mb}MB — Higgsfield's input limit is ` +
            `${HIGGSFIELD_INPUT_MAX_BYTES / 1024 / 1024}MB. Trim or compress it, then try again.`,
        );
    }

    // ── a) Preferred: Higgsfield's own upload (BYOK key) ──
    const hfKey = (opts.higgsfieldKey || '').trim();
    if (hfKey) {
        try {
            return await uploadToHiggsfield(media.bytes, mime, hfKey);
        } catch (err) {
            const why = err instanceof Error ? err.message : String(err);
            console.warn(`[higgsfield-upload] own upload failed, trying fallback host — ${why}`);
            // fall through to the no-provider-key hosters below
        }
    }

    // ── b) Fallback: host with NO extra provider key (Supabase media bucket) ──
    // hostMedia handles any base64 data: URI (video or image); it returns a
    // short-lived signed URL Higgsfield can fetch immediately. hostFrame is the
    // image-specific path and is tried first for images.
    try {
        const dataUri = toDataUri(media.bytes, mime);
        return kind === 'video' ? await hostMedia(dataUri) : await hostFrame(dataUri);
    } catch (supabaseErr) {
        const supaWhy = supabaseErr instanceof Error ? supabaseErr.message : String(supabaseErr);
        // ── c) Last resort: fal CDN, only when a fal key is present ──
        const falKey = (opts.falKey || '').trim();
        if (falKey) {
            try {
                return await uploadToFalCdn(toDataUri(media.bytes, mime), falKey);
            } catch (falErr) {
                const falWhy = falErr instanceof Error ? falErr.message : String(falErr);
                throw new Error(
                    `Could not host this ${label} for Higgsfield. ` +
                    `Higgsfield upload ${hfKey ? 'failed' : 'skipped (no key)'}, ` +
                    `Supabase hostFrame/hostMedia failed (${supaWhy.slice(0, 120)}), ` +
                    `and fal CDN upload failed (${falWhy.slice(0, 120)}).`,
                );
            }
        }
        throw new Error(
            `Could not host this ${label} for Higgsfield. ` +
            `Higgsfield upload ${hfKey ? 'failed' : 'skipped (no key)'} and ` +
            `Supabase hostFrame/hostMedia failed (${supaWhy.slice(0, 160)}). ` +
            `Add a Higgsfield key, or fix the app's Supabase media config.`,
        );
    }
}

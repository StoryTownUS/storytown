/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Google Interactions API shared helpers

   The ONE place the Google Gemini **Interactions API** wire shape lives.
   Both Google dispatchers import from here so there is a single source
   of truth for the base URL, the version header, the content-part
   builder, the error mapper, and the step-content extractor:

     - `google-omni.ts`        — video (`gemini-omni-1.1-flash`)
     - `google-nano-banana-21.ts` — image (`gemini-nano-banana-2.1`)

   Docs (retrieved 2026-10-22):
     https://ai.google.dev/api/interactions-api
     https://ai.google.dev/gemini-api/docs/interactions-overview
     https://ai.google.dev/gemini-api/docs/image-generation
     https://ai.google.dev/gemini-api/docs/omni

   WIRE SHAPE (this is NOT the legacy generateContent surface):
     create:  POST https://generativelanguage.googleapis.com/v1beta/interactions
              headers: x-goog-api-key, Api-Revision: 2026-05-20
              body: { model, input, response_format: {...}, [background: true] }
     poll:    GET  https://generativelanguage.googleapis.com/v1beta/interactions/{id}
              (only for background jobs — video; pictures are synchronous)
     result:  interaction.steps[].content[] holds the generated media as
              INLINE BASE64 parts:
                { type: 'video', mime_type: 'video/mp4', data: '<b64>' }
                { type: 'image', mime_type: 'image/png', data: '<b64>' }
              (the convenience `output_image` / `output_video` fields are
               SDK-only; REST always exposes `steps`).

   BYOK: key from the user's key bag only (auth.envVar GOOGLE_AI_API_KEY),
   never process.env, never logged.
   ═══════════════════════════════════════════════════════════════ */

import type { MappedError, ValidationResult } from '../types';

/** Base URL for every Gemini Interactions call. */
export const INTERACTIONS_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
export const INTERACTIONS_URL = `${INTERACTIONS_BASE_URL}/interactions`;

/**
 * The Interactions API is versioned by header. Docs (background-execution,
 * retrieved 2026-10-22) pass `Api-Revision: 2026-05-20` on create, poll and cancel.
 */
export const INTERACTIONS_API_REVISION = '2026-05-20';

/** The one-model-agnostic auth headers for an Interactions call (key NEVER logged). */
export function interactionsHeaders(key: string, json = true): Record<string, string> {
    const headers: Record<string, string> = {
        'x-goog-api-key': key,
        'Api-Revision': INTERACTIONS_API_REVISION,
    };
    if (json) headers['Content-Type'] = 'application/json';
    return headers;
}

// ─── Content parts ───

/** An image/video part the Interactions API accepts inline (base64) or by URI. */
export interface InteractionsContentPart {
    type: 'text' | 'image' | 'video';
    text?: string;
    data?: string;
    uri?: string;
    mime_type?: string;
}

/**
 * Decode a frame (data: URI or public URL) into an inline Interactions content part.
 * LOUD on failure: a frame the user attached must never be silently dropped
 * (that would render a different asset than asked for).
 */
export async function frameToContentPart(
    frame: string,
    fallbackMime: string,
    what: string,
): Promise<InteractionsContentPart> {
    if (frame.startsWith('data:')) {
        const mimeType = frame.split(';')[0].split(':')[1] || fallbackMime;
        const b64 = frame.split(',')[1];
        return { type: 'image', data: b64, mime_type: mimeType };
    }
    // Public URL — download and inline as base64 (the Interactions API accepts
    // either {type:'image', uri} or inline data; we inline so no provider key
    // is ever needed to fetch a frame).
    let res: Response;
    try {
        res = await fetch(frame);
    } catch (err) {
        throw new Error(
            `Could not load ${what}: ${(err as Error)?.message || 'network error'}`,
        );
    }
    if (!res.ok) {
        throw new Error(`Could not load ${what}: ${res.status} ${res.statusText}`);
    }
    const buf = await res.arrayBuffer();
    const b64 = Buffer.from(buf).toString('base64');
    const mimeType = res.headers.get('content-type')?.split(';')[0] || fallbackMime;
    return { type: 'image', data: b64, mime_type: mimeType };
}

/** The Interactions `input` field: a bare string when it's text-only, else a
 *  content-part array in order [media…, text]. */
export function buildInteractionsInput(
    prompt: string,
    parts: InteractionsContentPart[],
): string | InteractionsContentPart[] {
    if (parts.length === 0) return prompt;
    const content: InteractionsContentPart[] = [...parts];
    if (prompt) content.push({ type: 'text', text: prompt });
    return content;
}

// ─── Response step extraction ───

interface InteractionStep {
    type?: string;
    content?: Array<{ type?: string; mime_type?: string; data?: string; text?: string }>;
}

/** Pull the first content part of `wantedType` (e.g. 'image' | 'video') out of an
 *  interaction's steps[].content[]. Returns null when absent (caller decides if that
 *  is fatal — it always is for a generation that was supposed to produce media). */
export function extractStepMedia(
    interaction: unknown,
    wantedType: 'image' | 'video',
): { b64: string; mime: string } | null {
    const steps = (interaction as { steps?: InteractionStep[] })?.steps;
    if (!Array.isArray(steps)) return null;
    for (const step of steps) {
        if (!Array.isArray(step.content)) continue;
        for (const part of step.content) {
            if (part?.type === wantedType && typeof part.data === 'string' && part.data.length > 0) {
                return {
                    b64: part.data,
                    mime: part.mime_type || (wantedType === 'video' ? 'video/mp4' : 'image/png'),
                };
            }
        }
    }
    return null;
}

/** Best-effort human-readable error/refusal text carried by an interaction response. */
export function interactionErrorMessage(interaction: unknown): string | undefined {
    const stepText = (() => {
        const steps = (interaction as { steps?: InteractionStep[] })?.steps;
        if (!Array.isArray(steps)) return undefined;
        for (const step of steps) {
            if (!Array.isArray(step.content)) continue;
            for (const part of step.content) {
                if (part?.type === 'text' && typeof part.text === 'string' && part.text.trim()) {
                    return part.text;
                }
            }
        }
        return undefined;
    })();
    const direct = (interaction as { error?: { message?: string } })?.error?.message;
    return direct || stepText;
}

// ─── Key validation ───
/** Lightweight Google AI key probe (list models). Shared by the Interactions manifests. */
export async function validateGoogleAiKey(key: string): Promise<ValidationResult> {
    if (!key || key.length < 10) {
        return { ok: false, reason: 'Key too short' };
    }
    try {
        const res = await fetch(`${INTERACTIONS_BASE_URL}/models?pageSize=1`, {
            headers: { 'x-goog-api-key': key },
        });
        if (res.status === 400 || res.status === 401 || res.status === 403) {
            return { ok: false, reason: 'Invalid or expired Google AI API key' };
        }
        return { ok: true };
    } catch {
        // Network error — accept if format looks reasonable
        if (key.startsWith('AIza') && key.length > 30) {
            return { ok: true, reason: 'Network error during validation, accepted by format' };
        }
        return { ok: false, reason: 'Network error during validation' };
    }
}

// ─── Error mapping ───
/**
 * Map a Google Interactions HTTP error to a consistent category.
 * `what` names the model for user-facing copy (e.g. 'Gemini Omni Flash',
 * 'Nano Banana 2.1').
 */
export function mapInteractionsError(status: number, what: string, body?: string): MappedError {
    const bodyLower = (body || '').toLowerCase();

    if (status === 400 && bodyLower.includes('api key')) {
        return {
            category: 'auth_failed',
            userMessage: `Google AI API key is invalid. Check Settings.`,
            retryable: false,
        };
    }
    if (status === 401 || status === 403 || status === 402) {
        const isBillingGate = bodyLower.includes('billing account') || bodyLower.includes('enable billing')
            || bodyLower.includes('requires a billing') || bodyLower.includes('without a billing')
            || bodyLower.includes('project has been denied') || bodyLower.includes('paid tier');
        if (isBillingGate) {
            return {
                category: 'billing_required',
                userMessage: `Google ${what} requires a billing-enabled Google account on the paid tier — there is no free version. Enable billing at console.cloud.google.com/billing, or use a free provider.`,
                retryable: false,
            };
        }
        return {
            category: 'auth_failed',
            userMessage: `Google AI API key unauthorized for ${what}. Ensure your project has access to the Interactions API.`,
            retryable: false,
        };
    }
    if (status === 429) {
        return {
            category: 'rate_limited',
            userMessage: `Google AI rate limit reached. Wait a moment and try again.`,
            retryable: true,
        };
    }
    if (bodyLower.includes('safety') || bodyLower.includes('blocked') || bodyLower.includes('prohibited')
        || bodyLower.includes('content policy') || bodyLower.includes('rai')) {
        return {
            category: 'content_filtered',
            userMessage: `${what} safety filter triggered. Revise the prompt.`,
            retryable: false,
        };
    }
    if (status === 404 && bodyLower.includes('model')) {
        return {
            category: 'model_unavailable',
            userMessage: `${what} model not found. Check that your API key has access to it.`,
            retryable: false,
        };
    }
    return {
        category: 'unknown',
        userMessage: `${what} error (${status}): ${(body || 'Unknown error').slice(0, 200)}`,
        retryable: status >= 500,
    };
}

/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Friendly Error Mapper

   Turns a raw Studio Bridge failure (MissingKeyError / AllProvidersFailedError /
   generic Error) into ONE short, UI-displayable sentence plus a stable `code`
   the UI can act on (e.g. open Settings, show a "re-enter key" CTA).

   House laws: LOUD ERRORS — this NEVER replaces the raw `error` field, it is
   additive. Callers (e.g. /api/studio-bridge) must keep returning the raw
   `error`/`errors` fields alongside `{ friendly, code, provider }` so nothing
   is lost; the friendly text is only what the UI shows by default.

   Why text-pattern matching (not just MappedError.category): by the time an
   error reaches route()'s catch block, manifest.errorMapper has already
   collapsed it to a plain Error(mapped.userMessage) string (see routing.ts
   "throw new Error(mapped.userMessage)"), and AllProvidersFailedError further
   wraps it as "<providerId>: <message>". The ErrorCategory is NOT preserved
   on the thrown error, so we classify from message text instead. This also
   means we correctly catch messages that a manifest's own errorMapper
   mis-categorized (e.g. nano-banana's mapGeminiError does not special-case
   HTTP 400 "API key not valid" responses — they fall through to its generic
   `unknown` branch and the raw Google JSON ends up in the message text; our
   regexes below still catch "api key not valid" / "invalid_argument" in that
   raw text and correctly classify it as KEY_INVALID).
   ═══════════════════════════════════════════════════════════════ */

import { getProviderById, getProvidersForCapability } from './registry';
import { MissingKeyError, AllProvidersFailedError } from './routing';
import type { Capability } from './types';

export type FriendlyErrorCode =
    | 'KEY_INVALID'
    | 'KEY_MISSING'
    | 'QUOTA'
    | 'BLOCKED'
    | 'TIMEOUT'
    | 'PROVIDER_ERROR';

export interface FriendlyError {
    /** One short sentence, safe to render as-is in the UI's error alarm. */
    friendly: string;
    /** Stable code the UI can switch on (e.g. open Settings → API keys). */
    code: FriendlyErrorCode;
    /** Provider id the error came from, when known (e.g. 'nano-banana'). */
    provider?: string;
}

/** Splits "nano-banana: Google AI error (400): {...}" → { provider, message }. */
function splitProviderMessage(entry: string): { provider?: string; message: string } {
    const idx = entry.indexOf(': ');
    if (idx <= 0) return { message: entry };
    // Provider ids are short kebab-case tokens (e.g. 'nano-banana', 'fal-flux-fill').
    // Only treat the prefix as a provider id if it looks like one — avoids
    // mis-splitting a message that happens to contain ": " early.
    const maybeId = entry.slice(0, idx);
    if (/^[a-z0-9][a-z0-9-]*$/.test(maybeId) && getProviderById(maybeId)) {
        return { provider: maybeId, message: entry.slice(idx + 2) };
    }
    return { message: entry };
}

/** Classifies a (lowercased) provider error message into a FriendlyErrorCode. */
function classifyMessage(messageLower: string): FriendlyErrorCode {
    // Order matters — check the more specific categories before the generic ones.
    if (/timed out|timeout|aborted before the provider responded/.test(messageLower)) {
        return 'TIMEOUT';
    }
    if (/safety|content filter|blocked|harm category|refused:/.test(messageLower)) {
        return 'BLOCKED';
    }
    if (/resource_exhausted|quota|rate limit|429|billing|payment required|insufficient credit|insufficient_quota/.test(messageLower)) {
        return 'QUOTA';
    }
    // NOTE: Google returns INVALID_ARGUMENT for MANY non-key problems (bad aspect ratio, image too
    // large…), so it only counts as a key error together with an explicit key phrase. Bare status
    // numbers are matched as "(401)"/"(403)"/"http 401" forms, not any digits in the text.
    if (/api key not valid|api_key_invalid|invalid or expired|invalid api key|invalid key|incorrect api key|unauthori[sz]ed|forbidden|\(40[13]\)|http 40[13]|status:? 40[13]/.test(messageLower)) {
        return 'KEY_INVALID';
    }
    return 'PROVIDER_ERROR';
}

/** Provider display name ("Google", "OpenAI", "fal.ai") for a given provider id, or a fallback. */
function orgFor(providerId: string | undefined, fallback = 'The provider'): string {
    if (!providerId) return fallback;
    return getProviderById(providerId)?.organization || fallback;
}

/** Display model name for a given provider id, or a generic fallback. */
function modelFor(providerId: string | undefined, fallback = 'This model'): string {
    if (!providerId) return fallback;
    const m = getProviderById(providerId);
    return m?.models?.[0]?.name || m?.name || fallback;
}

function buildFriendlyText(code: FriendlyErrorCode, org: string, model: string, reason = ''): string {
    switch (code) {
        case 'KEY_INVALID':
            return org === 'The provider'
                ? 'Your API key was rejected. Re-enter it in Settings → API keys.'
                : `Your ${org} key was rejected. Re-enter it in Settings → API keys.`;
        case 'KEY_MISSING':
            return `Add a ${org} key in Settings to use ${model}.`;
        case 'QUOTA':
            return `${org} says you're out of quota or need billing enabled.`;
        case 'BLOCKED':
            return `${org} blocked this request (safety filter). Try rewording.`;
        case 'TIMEOUT':
            return `${model} took too long to respond. Try again.`;
        case 'PROVIDER_ERROR':
        default: {
            // S3-14 (owner ship bar 2026-11-13): the maker's REAL reason is the headline ("needs a prompt",
            // "minimum height is 720"), never a bare "This model failed" — the raw body stays in the log.
            const why = reason.trim().replace(/\s+/g, ' ').slice(0, 300);
            if (!why) return `${model} failed. Details are in the error log.`;
            return model === 'This model' ? why : `${model} failed: ${why}`;
        }
    }
}

/**
 * Maps any Studio Bridge routing error (or a plain Error/unknown) to a
 * FriendlyError. Never throws — an unrecognized shape falls back to a
 * generic PROVIDER_ERROR rather than breaking the error response.
 */
export function toFriendlyError(err: unknown, capability?: Capability): FriendlyError {
    // ── MissingKeyError: no provider has a key for this capability at all ──
    if (err instanceof MissingKeyError) {
        // Pick the first (highest-priority) provider that WOULD serve this
        // capability, purely to name an org/model in the sentence.
        const candidates = capability ? getProvidersForCapability(capability) : [];
        const providerId = candidates[0]?.id;
        return {
            code: 'KEY_MISSING',
            friendly: buildFriendlyText('KEY_MISSING', orgFor(providerId, 'a provider'), modelFor(providerId, 'this feature')),
            provider: providerId,
        };
    }

    // ── AllProvidersFailedError: the chosen/only provider ran and failed ──
    if (err instanceof AllProvidersFailedError) {
        const first = err.errors[0] || err.message;
        const { provider, message } = splitProviderMessage(first);
        // A maker content-check refusal is already phrased plainly by routing.ts
        // (kind:'content-blocked', card AD-13). Keep that exact sentence as the
        // headline and just classify it BLOCKED — never re-derive from text.
        if (err.kind === 'content-blocked') {
            return {
                code: 'BLOCKED',
                friendly: message,
                provider,
            };
        }
        const code = classifyMessage(message.toLowerCase());
        return {
            code,
            friendly: buildFriendlyText(code, orgFor(provider), modelFor(provider), message),
            provider,
        };
    }

    // ── Generic Error / unknown shape ──
    const rawMessage = err instanceof Error ? err.message : String(err);
    const { provider: plainProvider, message } = splitProviderMessage(rawMessage);
    const code = classifyMessage(message.toLowerCase());
    return {
        code,
        friendly: buildFriendlyText(code, orgFor(plainProvider), modelFor(plainProvider), message),
        ...(plainProvider ? { provider: plainProvider } : {}),
    };
}

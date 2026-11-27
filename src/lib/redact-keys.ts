/* ─── Story Town — Key Scrubber ─── */
/* Redacts API keys from objects/strings before logging.
 *
 * BYOK INVARIANT: user keys transit the server in request bodies
 * but must NEVER appear in logs, error responses, or analytics.
 * This helper ensures a stray console.log or error.message can't
 * leak a key to Vercel Logs / PostHog / Sentry.
 */

/** Patterns that match known API key formats across all supported providers. */
const KEY_PATTERNS: RegExp[] = [
    // OpenAI: sk-proj-..., sk-...
    /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}/g,
    // Anthropic: sk-ant-...
    /\bsk-ant-[A-Za-z0-9_-]{20,}/g,
    // fal.ai: uuid:hex
    /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9a-f]{20,}/g,
    // Google AI: AIza...
    /\bAIza[A-Za-z0-9_-]{30,}/g,
    // Replicate: r8_...
    /\br8_[A-Za-z0-9]{20,}/g,
    // BFL: bfl_...
    /\bbfl_[A-Za-z0-9_-]{20,}/g,
    // Generic "Key <value>" in Authorization headers
    /\bKey [A-Za-z0-9_:.-]{20,}/g,
    // Generic "Bearer <value>" in Authorization headers
    /\bBearer [A-Za-z0-9_.-]{20,}/g,
    // Catch long hex/base64 strings that look like secrets (40+ chars)
    // Deliberately narrow: only fires on field values, not prose.
];

const REDACTED = '[REDACTED]';

/** Known field names that carry API keys. Case-insensitive match. */
const KEY_FIELDS = new Set([
    'openaikey', 'falkey', 'googlekey', 'anthropickey', 'klingkey',
    'replicatekey', 'bflkey', 'runwaykey', 'elevenlabskey', 'minimaxkey',
    'stabilitykey', 'hedrakey', 'synclabskey', 'akoolkey', 'sunokey',
    'worldlabskey', 'ltxdirectkey', 'openrouterkey', 'lumakey',
    'userapikey', 'ltxapikey', 'authorization',
    // providerKeys sub-fields use the same names
]);

/**
 * Redact API keys from a string.
 * Safe to call on log messages, error messages, JSON stringified payloads.
 */
export function redactString(input: string): string {
    let result = input;
    for (const pattern of KEY_PATTERNS) {
        // Reset lastIndex for global regexes
        pattern.lastIndex = 0;
        result = result.replace(pattern, REDACTED);
    }
    return result;
}

/**
 * Deep-redact an object: replaces values of key-like fields with [REDACTED].
 * Returns a NEW object (never mutates the input).
 * Safe for logging request bodies, error objects, etc.
 */
export function redactKeys<T>(obj: T): T {
    if (obj === null || obj === undefined) return obj;
    if (typeof obj === 'string') return redactString(obj) as unknown as T;
    if (Array.isArray(obj)) return obj.map(redactKeys) as unknown as T;
    if (typeof obj !== 'object') return obj;

    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
        if (KEY_FIELDS.has(key.toLowerCase())) {
            out[key] = typeof value === 'string' && value.length > 0 ? REDACTED : value;
        } else if (key.toLowerCase() === 'providerkeys' && typeof value === 'object' && value !== null) {
            // Redact the entire providerKeys object — every value is a key
            const redactedBag: Record<string, unknown> = {};
            for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
                redactedBag[k] = typeof v === 'string' && v.length > 0 ? REDACTED : v;
            }
            out[key] = redactedBag;
        } else if (typeof value === 'string') {
            out[key] = redactString(value);
        } else if (typeof value === 'object') {
            out[key] = redactKeys(value);
        } else {
            out[key] = value;
        }
    }
    return out as T;
}

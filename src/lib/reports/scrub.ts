/* ═══════════════════════════════════════════════════════════════
   reports/scrub — PURE text scrubbing shared by the browser (capture.ts,
   auto-errors.ts) and the server (discord-server.ts / route.ts).

   NO server imports here (no 'server-only', no env reads, no fetch) — the
   browser imports this file directly to pre-scrub before it ever leaves
   the tab. The server ALWAYS scrubs again (never trusts the browser).

   scrubText(s, maxChars) — replaces key-shaped strings, data: URLs,
     e-mails and long quoted runs with '[removed]' / '"[text removed]"',
     then cuts to maxChars.
   stackTop(stack, lines) — first N stack lines, each scrubbed.
   errorFingerprint(message, stackTop, screen) — a stable, sha-free string
     key for Discord error de-dupe (message+stack+screen normalised).
   ═══════════════════════════════════════════════════════════════ */

/** Key-shaped patterns, most specific first. Each whole match → '[removed]'. */
const KEY_PATTERNS: RegExp[] = [
    // Anthropic (sk-ant-...) before the generic OpenAI-style sk- prefix.
    /sk-ant-[A-Za-z0-9_-]{16,}/g,
    // OpenAI / generic sk-...
    /sk-[A-Za-z0-9_-]{16,}/g,
    // Google (AIza...)
    /AIza[A-Za-z0-9_-]{30,}/g,
    // fal.ai: <uuid>:<32 hex>
    /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}:[0-9a-fA-F]{32}/g,
    // Replicate
    /r8_[A-Za-z0-9]{16,}/g,
    // xAI
    /xai-[A-Za-z0-9]{16,}/g,
    // HuggingFace
    /hf_[A-Za-z0-9]{16,}/g,
    // Bearer <token>
    /Bearer\s+[A-Za-z0-9._-]{8,}/gi,
    // JWT: eyJ….eyJ….sig
    /eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,
];

/** key=/token=/api_key=/apikey=/secret= inside a URL/query string — keep the name, drop the value. */
const URL_PARAM_PATTERN = /\b(key|token|api_key|apikey|secret)=([^&\s"'<>]{1,})/gi;

/** data: URLs (base64 images/blobs pasted into error text). */
const DATA_URL_PATTERN = /data:[a-zA-Z0-9/+.-]+;base64,[A-Za-z0-9+/=]+/g;

/** E-mail addresses. */
const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/** Any long hex or base64-ish run (≥32 chars) not already caught above — catch-all for unknown key shapes. */
const HEX_RUN_PATTERN = /\b[A-Fa-f0-9]{32,}\b/g;
// Axon review: no '/' and must hold a digit — otherwise every file path in a stack top
// (src/components/vpb/ltx/MuybridgeNodeGraph…) was being wiped out.
const BASE64_RUN_PATTERN = /\b(?=[A-Za-z+]*[0-9])[A-Za-z0-9+]{32,}={0,2}(?![A-Za-z0-9+/])/g;

/** Long quoted runs (>40 chars) — error messages sometimes quote a whole script line or prompt. */
const QUOTE_PATTERNS: RegExp[] = [
    /'([^'\n]{41,})'/g,
    /"([^"\n]{41,})"/g,
    /[\u201C]([^\u201D\n]{41,})[\u201D]/g,
];

/** Replace every key-shaped / secret-shaped string in `s` with `[removed]`, cut to `maxChars`. */
/** keysOnly = the user's OWN words in a bug report: keys/secrets still go, but quotes and e-mails stay
 *  (they may quote their own dialogue or leave an address to reply to). */
export function scrubText(s: string, maxChars: number, opts: { keysOnly?: boolean } = {}): string {
    if (!s) return s;
    let out = s;

    for (const re of KEY_PATTERNS) out = out.replace(re, '[removed]');
    out = out.replace(URL_PARAM_PATTERN, (_m, name: string) => `${name}=[removed]`);
    out = out.replace(DATA_URL_PATTERN, '[removed]');
    if (!opts.keysOnly) out = out.replace(EMAIL_PATTERN, '[removed]');
    out = out.replace(HEX_RUN_PATTERN, '[removed]');
    out = out.replace(BASE64_RUN_PATTERN, '[removed]');

    if (!opts.keysOnly) for (const re of QUOTE_PATTERNS) out = out.replace(re, '"[text removed]"');

    return out.length > maxChars ? out.slice(0, maxChars) : out;
}

/** First `lines` lines of a stack trace, each scrubbed. */
export function stackTop(stack: string | undefined, lines: number): string {
    if (!stack) return '';
    return stack
        .split('\n')
        .slice(0, Math.max(0, lines))
        .map((l) => scrubText(l, 2000))
        .join('\n');
}

/** Normalise digits/uuids/hex/quoted-text out of a message so similar errors fingerprint the same. */
function normalizeForFingerprint(s: string): string {
    return scrubText(s, 100_000)
        .replace(/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/g, '<uuid>')
        .replace(/[A-Fa-f0-9]{8,}/g, '<hex>')
        .replace(/"\[text removed\]"/g, '<text>')
        .replace(/\d+/g, '<n>')
        .trim();
}

/** First stack frame as `file:function` (no line/col) — or just the file if no function name is present. */
function firstStackFrame(stackTopStr: string): string {
    const firstLine = (stackTopStr || '').split('\n')[0] || '';
    // "    at functionName (file:line:col)"  or  "at file:line:col"
    const m = firstLine.match(/at\s+(?:([^\s(]+)\s*\()?([^()\s]+):\d+:\d+\)?/);
    if (m) {
        const fn = m[1];
        const file = m[2];
        return fn ? `${file}:${fn}` : file;
    }
    return firstLine.replace(/:\d+:\d+/g, '').trim();
}

/** Stable, sha-free de-dupe key: normalised message + first stack frame + screen. */
export function errorFingerprint(message: string, stackTopStr: string | undefined, screen: string): string {
    const normMsg = normalizeForFingerprint(message || '');
    const frame = firstStackFrame(stackTopStr || '');
    return `${normMsg}|${frame}|${screen}`;
}

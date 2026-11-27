/* ═══════════════════════════════════════════════════════════════
   ad-secret-scrub.ts — the AD's secret scrubber (PURE: no node:, no stores)
   ───────────────────────────────────────────────────────────────
   Written for the full record (AD-O1c; ad-full-record.ts re-exports it
   unchanged) and moved here as-is in AD-M2a so the BROWSER can use the
   same scrubber: the notebooks (ad-notebooks.ts) refuse any text it
   would change ("That looks like a key or password; I don't keep those.").
   ad-full-record.ts imports node:crypto, so the browser can't import it.
   ═══════════════════════════════════════════════════════════════ */

import { redactString } from '@/lib/redact-keys';

/* ─── The scrubber ─── */

export const SCRUBBED = '[REDACTED]';

/** Secrets the app-wide key scrubber (redact-keys.ts) does not know: sign-in tokens, payment/code-host keys. */
const EXTRA_SECRET_PATTERNS: RegExp[] = [
    // JSON Web Tokens (Supabase sign-in tokens, service keys): three base64url pieces, the first "eyJ".
    /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
    // Stripe-style live/test keys
    /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{10,}/g,
    // GitHub tokens
    /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g,
    /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
    // Hugging Face, xAI
    /\bhf_[A-Za-z0-9]{20,}/g,
    /\bxai-[A-Za-z0-9]{20,}/g,
];

/** "password = hunter22", "api_key: abc…", "secret=…": keep the label, drop the value. */
const LABELLED_SECRET = /\b(api[_-]?key|apikey|secret(?:[_-]?key)?|client[_-]?secret|password|passwd|access[_-]?token|refresh[_-]?token|auth[_-]?token|private[_-]?key)(\s*["']?\s*[:=]\s*["']?)([^\s"',;]{6,})/gi;

/** Card-like numbers: 13–19 digits (spaces/dashes allowed), a card's first digit (2–6), and a valid Luhn sum. */
const CARD_LIKE = /\b[2-6](?:[ -]?\d){12,18}\b/g;

function luhnOk(digits: string): boolean {
    let sum = 0;
    let double = false;
    for (let i = digits.length - 1; i >= 0; i--) {
        let d = digits.charCodeAt(i) - 48;
        if (double) { d *= 2; if (d > 9) d -= 9; }
        sum += d;
        double = !double;
    }
    return sum % 10 === 0;
}

/** Scrub one text before it is stored: provider keys, sign-in tokens, labelled secrets, card-like numbers. */
export function scrubForRecord(text: string): string {
    let out = redactString(text);
    for (const re of EXTRA_SECRET_PATTERNS) { re.lastIndex = 0; out = out.replace(re, SCRUBBED); }
    LABELLED_SECRET.lastIndex = 0;
    out = out.replace(LABELLED_SECRET, (_m, label: string, sep: string) => `${label}${sep}${SCRUBBED}`);
    CARD_LIKE.lastIndex = 0;
    out = out.replace(CARD_LIKE, (m) => {
        const digits = m.replace(/[ -]/g, '');
        return digits.length >= 13 && digits.length <= 19 && luhnOk(digits) ? '[REDACTED CARD]' : m;
    });
    return out;
}

/** "my password is hunter22", "the PIN code: 4417", "contraseña es …", "mot de passe : …" (said in words, no "=" sign).
 *  Not a bare "pin" / "clave" ("the pin is on the map", "la clave es el silencio" = the key is silence). */
const PASSWORD_SAID = /(?<![\p{L}])(?:password|passwd|passcode|pin code|pin number|contraseña|mot de passe)(?![\p{L}])\s*(?:is|was|=|:|es|est|era)\s*[“"']?\S{3,}/iu;

/** True when this text holds something that looks like a key, password or card: the scrubber would change it, or a password is said in words. */
export function looksLikeSecret(text: string): boolean {
    return scrubForRecord(text) !== text || PASSWORD_SAID.test(text);
}

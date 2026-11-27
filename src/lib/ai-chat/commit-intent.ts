/* ═══════════════════════════════════════════════════════════════
   AI Chat — Commit-Intent Detection
   
   Rule-based phrase detection with Levenshtein-1 typo tolerance.
   Pure function — returns boolean, does NOT fire the commit.
   The hook decides what to do with the result.
   ═══════════════════════════════════════════════════════════════ */

/** Default phrases that signal the user wants to commit/build/go */
export const DEFAULT_COMMIT_PHRASES = [
    'build it',
    'ship it',
    "let's go",
    "let's do it",
    'do it',
    'yes',
    'accept',
    'commit',
    'go ahead',
    'lock it in',
    'build',
    'go',
];

/**
 * Compute Levenshtein distance between two strings.
 * Used for typo tolerance (e.g. "bult it" → "build it").
 */
function levenshteinDistance(a: string, b: string): number {
    const m = a.length;
    const n = b.length;

    // Quick exits
    if (m === 0) return n;
    if (n === 0) return m;
    if (Math.abs(m - n) > 1) return Math.abs(m - n); // Can't be ≤1 if length diff > 1

    // Single-row DP (space-efficient)
    let prev = Array.from({ length: n + 1 }, (_, i) => i);
    let curr = new Array(n + 1);

    for (let i = 1; i <= m; i++) {
        curr[0] = i;
        for (let j = 1; j <= n; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            curr[j] = Math.min(
                prev[j] + 1,       // deletion
                curr[j - 1] + 1,   // insertion
                prev[j - 1] + cost // substitution
            );
        }
        [prev, curr] = [curr, prev];
    }

    return prev[n];
}

/**
 * Detect whether a user message contains commit intent.
 *
 * @param message — the user's raw message text
 * @param phrases — optional custom phrase list (defaults to DEFAULT_COMMIT_PHRASES)
 * @returns true if the message matches a commit phrase (exact or Levenshtein ≤ 1)
 */
export function detectCommitIntent(
    message: string,
    phrases: string[] = DEFAULT_COMMIT_PHRASES,
): boolean {
    if (!message || typeof message !== 'string') return false;

    const normalized = message.toLowerCase().trim();
    if (!normalized) return false;

    for (const phrase of phrases) {
        const normalizedPhrase = phrase.toLowerCase().trim();

        // Exact match (entire message IS the phrase)
        if (normalized === normalizedPhrase) return true;

        // Exact match with trailing punctuation (e.g. "build it!" or "yes.")
        const stripped = normalized.replace(/[.!?,;:]+$/, '').trim();
        if (stripped === normalizedPhrase) return true;

        // Levenshtein ≤ 1 typo tolerance on the stripped message
        if (stripped.length > 0 && levenshteinDistance(stripped, normalizedPhrase) <= 1) {
            return true;
        }
    }

    return false;
}

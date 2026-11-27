/* ═══════════════════════════════════════════════════════════════
   reports/contract — the ONE wire shape between the browser and
   POST /api/report (in-app bug reports + automatic error reports → Discord).
   Written by Axon first so the server card and the client card build
   against the same shape in parallel. Types + limits only; no logic.

   House rules for everything in src/lib/reports/:
   - The Discord webhook URLs (DISCORD_BUG_WEBHOOK_URL, DISCORD_ERROR_WEBHOOK_URL)
     are SERVER secrets: read only inside the route / *-server.ts, never sent to the
     browser, never logged (not even in an error message).
   - Error reports never carry script text, pictures, prompts or keys.
   - Loud errors: a failed send is shown to the user, never a fake "Thanks".
   ═══════════════════════════════════════════════════════════════ */

/** Where the user was. Derived from the pathname; anything else = 'other'. */
export type ReportScreen = 'write' | 'visualize' | 'muybridge' | 'other';

/** Facts the browser adds to every report (never user content). */
export interface ReportContext {
    /** APP_VERSION from src/lib/version.ts, e.g. "v2.10". */
    version: string;
    screen: ReportScreen;
    /** navigator.userAgent, cut to REPORT_LIMITS.userAgentChars. */
    browser: string;
    /** When it happened, ISO UTC ("2026-11-08T16:40:00.000Z"). */
    timeUtc: string;
    /** The same moment in the user's own clock + zone, e.g. "Nov 8, 2026, 11:40 AM EST". */
    timeLocal: string;
}

/** "Report a bug" — the user's own words (+ optional screenshot). */
export interface BugReportBody {
    kind: 'bug';
    /** What happened, in the user's words. 1..REPORT_LIMITS.bugTextChars chars. */
    text: string;
    /** Optional JPEG/PNG as a data: URL; decoded size ≤ REPORT_LIMITS.screenshotBytes. */
    screenshot?: string;
    /** 'ad' when the AD sent it for the user (same route, same post). */
    via: 'menu' | 'ad';
    context: ReportContext;
}

/** Automatic error report — message + top of the stack ONLY. */
export interface ErrorReportBody {
    kind: 'error';
    /** Error message, already scrubbed in the browser (the server scrubs AGAIN). */
    message: string;
    /** First REPORT_LIMITS.stackLines lines of the stack, scrubbed. */
    stackTop?: string;
    /** 'Uncaught' | 'Unhandled promise' | the error-log source (e.g. 'VPB'). */
    source?: string;
    context: ReportContext;
}

export type ReportBody = BugReportBody | ErrorReportBody;

export type ReportResponse =
    /** posted = a new Discord message; counted = an existing message's ×count was raised (error de-dupe). */
    /** messageId = the Discord message id (harmless; lets Axon's proof read the post back through the webhook). */
    | { ok: true; result: 'posted' | 'counted'; count?: number; messageId?: string }
    /** error = plain words safe to show the user (never a URL, never a secret). */
    | { ok: false; error: string };

export const REPORT_LIMITS = {
    bugTextChars: 4000,
    /** Under Vercel's 4.5 MB function body cap, with room for the base64 overhead. */
    screenshotBytes: 2_500_000,
    errorMessageChars: 500,
    stackLines: 6,
    userAgentChars: 300,
    /** Same error fingerprint inside this window = one post, ×count edited in place. */
    dedupeWindowMs: 24 * 60 * 60 * 1000,
} as const;

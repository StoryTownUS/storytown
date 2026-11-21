/* ═══════════════════════════════════════════════════════════════
   AD-CRASH-1 #5 · Code crashes → plain words + one bug report.
   ───────────────────────────────────────────────────────────────
   Live ("Where the AD struggles"): raw JavaScript error text reached the director —
   "j.replace is not a function", "getProvider is not a function". Those are bugs in OUR
   code, never the director's request. The executor (`executeADTool`, the AD's ONE door)
   runs every failed result through `crashOutcome` here, so:
     - the director reads ONE plain line (the tool's label + "hit a bug in StoryTown");
     - the bug goes to the team through the app's OWN bug-report sender
       (`sendBugReport` in lib/reports/client — the menu's Report a bug; no new channel),
       once per tab per (tool + error), only when Settings → "Send error reports" is on;
     - the line says the truth about the report (sent / already sent / switched off /
       couldn't send + why) — never "reported" before the server said ok.
   The report carries the tool key, its label, the scrubbed error words and the NAMES of
   the arguments — never their values (they can hold script text or a pasted key), never a
   key-shaped string (`scrubText` + `scrubForRecord`). Nothing here is console-logged.
   ═══════════════════════════════════════════════════════════════ */

import { scrubText } from '@/lib/reports/scrub';
import { scrubForRecord } from './ad-secret-scrub';

/** The words JavaScript engines use when OUR code breaks (Chrome, Firefox, Safari). */
const CRASH_PATTERNS: readonly RegExp[] = [
    /\bis not a function\b/i,
    /\bis not a constructor\b/i,
    /\bis not iterable\b/i,
    /\bCannot (?:read|set) propert(?:y|ies) of\b/i,
    /\bcan't access property\b/i,
    /\bundefined is not an? \w+/i,
    /\bnull is not an? \w+/i,
    // A ReferenceError is the WHOLE message ("foo is not defined"), never mid-sentence — an English
    // line like "The function of this shot is not defined in the script yet." is not a crash.
    /(?:^|: )[A-Za-z_$][\w$]* is not defined\s*$/,
    /\bMaximum call stack size exceeded\b/i,
    /\b(?:TypeError|ReferenceError|SyntaxError|RangeError)\b/,
];

/** PURE. True when a failure message is a code crash (not a refusal, a missing key, a provider no…). */
export function isCodeCrash(message: string | null | undefined): boolean {
    const m = String(message ?? '');
    return !!m && CRASH_PATTERNS.some((re) => re.test(m));
}

/** What happened to the bug report — the line says exactly this, nothing more. */
export type CrashReportState = 'sent' | 'already-sent' | 'reports-off' | 'no-browser' | { failed: string };

/** PURE. The ONE plain line the director reads for a code crash. */
export function crashLine(label: string, report: CrashReportState): string {
    const what = `${label.trim() || 'That step'} hit a bug in StoryTown — nothing you asked for was wrong. It may have stopped partway, so read the project before trying again.`;
    const rep = report === 'sent' ? 'I sent a bug report to the StoryTown team.'
        : report === 'already-sent' ? 'The StoryTown team already has a bug report for this one.'
        : report === 'reports-off' ? 'Automatic error reports are switched off in Settings, so no report went out — say "report a bug" if you want to send one.'
        : report === 'no-browser' ? 'No bug report went out from here (this run has no app window).'
        : `I couldn't send the bug report: ${report.failed}`;
    return `${what} ${rep}`;
}

/** PURE. The bug report text: tool key + label + scrubbed error + argument NAMES only. */
export function crashReportText(toolKey: string, label: string, raw: string, argNames: readonly string[]): string {
    const err = scrubForRecord(scrubText(raw, 800));
    const names = argNames.filter((n) => /^[A-Za-z_$][\w$]{0,40}$/.test(n)).slice(0, 20);
    return [
        'Automatic report from the Assistant Director: a tool crashed (code error).',
        `Tool: ${toolKey}${label ? ` (${label})` : ''}`,
        `Error: ${err}`,
        `Arguments given (names only): ${names.length ? names.join(', ') : 'none'}`,
    ].join('\n');
}

/** Per-tab memory: one report per (tool + error words). */
const reported = new Set<string>();

/** Tests only. */
export function __resetCrashReportsForTests(): void { reported.clear(); }

const REPORT_WAIT_MS = 10_000;

/** Send (at most once per tab) through the app's own bug-report sender. Never throws. */
export async function reportCrash(toolKey: string, label: string, raw: string, argNames: readonly string[]): Promise<CrashReportState> {
    if (typeof window === 'undefined') return 'no-browser';
    const text = crashReportText(toolKey, label, raw, argNames);
    const key = `${toolKey}|${scrubText(raw, 300)}`;
    if (reported.has(key)) return 'already-sent';
    try {
        const { useEditorPrefsStore } = await import('@/stores/editor-prefs-store');
        if (!useEditorPrefsStore.getState().sendErrorReports) return 'reports-off';
        const { sendBugReport } = await import('@/lib/reports/client');
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error(`no answer in ${REPORT_WAIT_MS / 1000} seconds.`)), REPORT_WAIT_MS); });
        try {
            await Promise.race([sendBugReport({ text, via: 'ad' }), timeout]);
        } finally { if (timer) clearTimeout(timer); }
        reported.add(key);
        return 'sent';
    } catch (e) {
        const why = (e instanceof Error ? e.message : String(e)).trim() || 'no reason given.';
        return { failed: /[.!?]$/.test(why) ? why : `${why}.` };
    }
}

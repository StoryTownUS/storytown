/* ═══════════════════════════════════════════════════════════════
   reports/client — the browser side of POST /api/report.
   ONE ACTION, TWO DOORS: the "Report a bug" menu dialog AND the AD both call
   sendBugReport(). The automatic error reporter (auto-errors.ts) calls postReport().
   The wire shape lives in contract.ts — imported, never redefined here.
   No secrets here: the Discord webhooks are read only on the server.
   ═══════════════════════════════════════════════════════════════ */

import { APP_VERSION } from '@/lib/version';
import {
    REPORT_LIMITS,
    type BugReportBody,
    type ReportBody,
    type ReportContext,
    type ReportResponse,
    type ReportScreen,
} from './contract';

/** Pathname → the screen the user was on. Real routes (src/app/(pipeline)): Write = /develop
 *  (Writer's Room); Visualize = /bible, /coverage, /storyboard; Muybridge = /muybridge.
 *  /write and /visualize are accepted too in case those paths ever exist. */
export function screenOf(pathname: string): ReportScreen {
    const p = (pathname || '').toLowerCase();
    const under = (root: string) => p === root || p.startsWith(root + '/');
    if (under('/muybridge')) return 'muybridge';
    if (under('/write') || under('/develop')) return 'write';
    if (under('/visualize') || under('/bible') || under('/coverage') || under('/storyboard')) return 'visualize';
    return 'other';
}

/** Facts added to every report — never user content. */
export function reportContext(now: Date = new Date()): ReportContext {
    const hasWindow = typeof window !== 'undefined';
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    let timeLocal: string;
    try {
        timeLocal = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZoneName: 'short' } as Intl.DateTimeFormatOptions).format(now);
    } catch {
        // Some old engines refuse dateStyle together with timeZoneName — fall back to the plain local string.
        timeLocal = now.toString();
    }
    return {
        version: APP_VERSION,
        screen: screenOf(hasWindow ? window.location.pathname : ''),
        browser: ua.slice(0, REPORT_LIMITS.userAgentChars),
        timeUtc: now.toISOString(),
        timeLocal,
    };
}

export type ReportOk = Extract<ReportResponse, { ok: true }>;

/** POST one report. Resolves only on ok:true; every failure throws an Error whose message is plain
 *  words safe to show the user (the server's own `error` words when it sent them). */
export async function postReport(body: ReportBody): Promise<ReportOk> {
    let res: Response;
    try {
        // Plain fetch: installApiAuthFetch (Providers.tsx) already adds the login token to /api/*.
        res = await fetch('/api/report', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
    } catch (e) {
        const why = e instanceof Error && e.message ? ` (${e.message})` : '';
        throw new Error(`Couldn't send the report — no connection to StoryTown${why}. Check your internet and try again.`);
    }
    let data: Partial<ReportResponse> | null = null;
    try {
        data = (await res.json()) as Partial<ReportResponse>;
    } catch {
        data = null;
    }
    if (res.ok && data && data.ok === true) return data as ReportOk;
    const serverWords = data && data.ok === false && typeof data.error === 'string' && data.error.trim() ? data.error.trim() : '';
    throw new Error(serverWords || `Couldn't send the report (the server answered ${res.status}${res.statusText ? ` ${res.statusText}` : ''}).`);
}

export interface SendBugReportInput {
    /** What happened, in the user's words. */
    text: string;
    /** Optional JPEG/PNG data: URL (captureScreen() / fileToScreenshot()). */
    screenshot?: string;
    via: BugReportBody['via'];
}

/** THE one function the menu dialog AND the AD call. Throws plain words on any failure. */
export async function sendBugReport({ text, screenshot, via }: SendBugReportInput): Promise<ReportOk> {
    const words = (text ?? '').trim();
    if (!words) throw new Error('Please write what happened before sending.');
    if (words.length > REPORT_LIMITS.bugTextChars) {
        throw new Error(`That's too long to send — please keep it under ${REPORT_LIMITS.bugTextChars} characters (it's ${words.length}).`);
    }
    const body: BugReportBody = { kind: 'bug', text: words, via, context: reportContext() };
    if (screenshot) body.screenshot = screenshot;
    return postReport(body);
}

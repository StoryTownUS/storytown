/* ═══════════════════════════════════════════════════════════════
   POST /api/report — in-app bug reports + automatic error reports → Discord.
   ONE ACTION, TWO DOORS: the menu dialog and the AD both POST here with the
   same ReportBody (contract.ts) — no per-caller branching logic lives here
   beyond what the contract already encodes (BugReportBody.via).

   Order: content-length cap → JSON parse → shape validation → screenshot
   validation → server-side re-scrub (error reports) → rate limit → send to
   Discord. Missing webhook env and a Discord send failure both answer with
   plain words, never the webhook URL.
   ═══════════════════════════════════════════════════════════════ */

import { NextRequest, NextResponse } from 'next/server';
import {
    REPORT_LIMITS,
    type ReportBody,
    type ReportContext,
    type ReportResponse,
    type ReportScreen,
} from '@/lib/reports/contract';
import { scrubText, stackTop } from '@/lib/reports/scrub';
import { sendBugReport, sendErrorReport } from '@/lib/reports/discord-server';
import { rateLimit, getClientIp } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

/** Hard cap on the raw request body — comfortably under Vercel's 4.5 MB function body limit
 *  with room for base64/JSON overhead on top of REPORT_LIMITS.screenshotBytes. */
const MAX_BODY_BYTES = 3_500_000;

const SCREENS: ReportScreen[] = ['write', 'visualize', 'muybridge', 'other'];

function jsonError(error: string, status: number): NextResponse<ReportResponse> {
    return NextResponse.json({ ok: false, error }, { status });
}

function isValidContext(c: unknown): c is ReportContext {
    if (!c || typeof c !== 'object') return false;
    const ctx = c as Record<string, unknown>;
    return (
        typeof ctx.version === 'string'
        && typeof ctx.screen === 'string' && SCREENS.includes(ctx.screen as ReportScreen)
        && typeof ctx.browser === 'string'
        && typeof ctx.timeUtc === 'string'
        && typeof ctx.timeLocal === 'string'
    );
}

type ParsedOk = { ok: true; body: ReportBody };
type ParsedErr = { ok: false; error: string };

function parseReportBody(json: unknown): ParsedOk | ParsedErr {
    if (!json || typeof json !== 'object') return { ok: false, error: 'Report body must be an object.' };
    const b = json as Record<string, unknown>;

    if (!isValidContext(b.context)) return { ok: false, error: 'Missing or invalid report context.' };

    if (b.kind === 'bug') {
        if (typeof b.text !== 'string' || b.text.length < 1 || b.text.length > REPORT_LIMITS.bugTextChars) {
            return { ok: false, error: `Bug text must be 1..${REPORT_LIMITS.bugTextChars} characters.` };
        }
        if (b.via !== 'menu' && b.via !== 'ad') return { ok: false, error: 'Invalid "via" field.' };
        if (b.screenshot !== undefined && typeof b.screenshot !== 'string') {
            return { ok: false, error: 'Screenshot must be a data: URL string.' };
        }
        return {
            ok: true,
            body: {
                kind: 'bug',
                text: b.text,
                screenshot: b.screenshot as string | undefined,
                via: b.via,
                context: b.context as ReportContext,
            },
        };
    }

    if (b.kind === 'error') {
        if (typeof b.message !== 'string' || b.message.length < 1 || b.message.length > REPORT_LIMITS.errorMessageChars) {
            return { ok: false, error: `Error message must be 1..${REPORT_LIMITS.errorMessageChars} characters.` };
        }
        if (b.stackTop !== undefined && typeof b.stackTop !== 'string') {
            return { ok: false, error: 'stackTop must be a string.' };
        }
        if (b.source !== undefined && typeof b.source !== 'string') {
            return { ok: false, error: 'source must be a string.' };
        }
        return {
            ok: true,
            body: {
                kind: 'error',
                message: b.message,
                stackTop: b.stackTop as string | undefined,
                source: b.source as string | undefined,
                context: b.context as ReportContext,
            },
        };
    }

    return { ok: false, error: 'kind must be "bug" or "error".' };
}

/** data:image/(jpeg|png);base64,... → decoded buffer, size-checked and magic-byte verified. */
function validateScreenshot(dataUrl: string): { ok: true; buf: Buffer } | { ok: false; error: string } {
    const m = dataUrl.match(/^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/);
    if (!m) return { ok: false, error: 'Screenshot must be a JPEG or PNG data: URL.' };

    let buf: Buffer;
    try {
        buf = Buffer.from(m[2], 'base64');
    } catch {
        return { ok: false, error: 'Screenshot is not valid base64.' };
    }
    if (buf.length > REPORT_LIMITS.screenshotBytes) {
        return { ok: false, error: 'Screenshot is too large.' };
    }

    const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
        && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a;
    const expected = m[1] === 'jpeg' ? isJpeg : isPng;
    if (!expected) return { ok: false, error: 'Screenshot data does not match a real JPEG/PNG file.' };

    return { ok: true, buf };
}

/* ── In-memory rate-limit floor ──────────────────────────────────────────
 * rateLimit() fails OPEN when Redis is not configured (true for local dev).
 * Reports are the one abuse surface where that's not acceptable (a dialog
 * is one click away from a Discord-flooding loop), so this route ALSO
 * enforces the same caps in-memory, regardless of Redis. One server
 * instance only — matches the error-dedupe Map fallback's trap in MAP.md.
 */
const FLOOR_LIMITS: Record<'report-bug' | 'report-error', { max: number; windowMs: number }> = {
    'report-bug': { max: 5, windowMs: 10 * 60 * 1000 },
    'report-error': { max: 30, windowMs: 60 * 1000 },
};
const floorHits = new Map<string, number[]>();

function floorLimited(route: 'report-bug' | 'report-error', id: string): boolean {
    const key = `${route}:${id}`;
    const cfg = FLOOR_LIMITS[route];
    const now = Date.now();
    const recent = (floorHits.get(key) ?? []).filter((t) => now - t < cfg.windowMs);
    recent.push(now);
    floorHits.set(key, recent);
    return recent.length > cfg.max;
}

async function resolveUserId(request: NextRequest): Promise<string | null> {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) return null;
    try {
        const { verifyJWT } = await import('@/lib/jwt-verify');
        const result = await verifyJWT(authHeader.slice(7));
        return result.valid ? result.sub : null;
    } catch {
        return null;
    }
}

export async function POST(request: NextRequest): Promise<NextResponse<ReportResponse>> {
    // ── size cap ──
    const contentLength = Number(request.headers.get('content-length') || 0);
    if (contentLength > MAX_BODY_BYTES) {
        return jsonError('Report is too large.', 413);
    }

    // ── JSON parse ──
    let raw: unknown;
    try {
        raw = await request.json();
    } catch {
        return jsonError('Report body is not valid JSON.', 400);
    }

    // ── shape validation ──
    const parsed = parseReportBody(raw);
    if (!parsed.ok) return jsonError(parsed.error, 400);
    const body = parsed.body;

    // ── screenshot validation (bug reports only) ──
    let screenshot: string | undefined;
    if (body.kind === 'bug' && body.screenshot) {
        const result = validateScreenshot(body.screenshot);
        if (!result.ok) return jsonError(result.error, result.error.includes('too large') ? 413 : 400);
        screenshot = body.screenshot;
    }

    // ── rate limit: per signed-in user, else IP ──
    const route = body.kind === 'bug' ? 'report-bug' : 'report-error';
    const userId = await resolveUserId(request);
    const identifier = userId || getClientIp(request);

    if (floorLimited(route, identifier)) {
        return jsonError('Too many reports just now — try again in a few minutes.', 429);
    }
    const rl = await rateLimit(request, route, userId);
    if (rl.limited) {
        return jsonError('Too many reports just now — try again in a few minutes.', 429);
    }

    const host = request.headers.get('host') || '(unknown)';

    try {
        if (body.kind === 'bug') {
            // Bug text is the user's own words — NOT quote-scrubbed, but key-shaped
            // strings are (users paste keys into bug reports by accident).
            const text = scrubText(body.text, REPORT_LIMITS.bugTextChars, { keysOnly: true });
            const result = await sendBugReport({ text, screenshot, via: body.via, context: body.context, host });
            return NextResponse.json({ ok: true, result: 'posted', messageId: result.messageId });
        }

        // Error reports: the browser already scrubbed, but the server NEVER trusts that.
        const message = scrubText(body.message, REPORT_LIMITS.errorMessageChars);
        const stackTopScrubbed = stackTop(body.stackTop, REPORT_LIMITS.stackLines);
        const result = await sendErrorReport({
            message,
            stackTop: stackTopScrubbed || undefined,
            source: body.source,
            context: body.context,
            host,
        });
        return NextResponse.json({ ok: true, result: result.result, count: result.count, messageId: result.messageId });
    } catch (error) {
        const message = error instanceof Error ? error.message : 'Discord did not take the report.';
        const status = message === 'Bug reports are not set up on this server yet.' ? 503 : 502;
        return jsonError(message, status);
    }
}

/* ═══════════════════════════════════════════════════════════════
   CSP Violation Report Collector

   Receives Content-Security-Policy violation reports from browsers
   and logs them to Vercel Runtime Logs. This is the observe step
   before flipping CSP from report-only to enforcing.

   Auth-exempt (violations are reported by the browser, not the user).
   Rate-limited to prevent abuse as a log-flooding vector.
   ═══════════════════════════════════════════════════════════════ */

import { NextRequest, NextResponse } from 'next/server';

// Simple in-memory rate limit: max 100 reports per minute
let _reportCount = 0;
let _windowStart = Date.now();
const MAX_REPORTS_PER_MIN = 100;

function isRateLimited(): boolean {
    const now = Date.now();
    if (now - _windowStart > 60_000) {
        _reportCount = 0;
        _windowStart = now;
    }
    _reportCount++;
    return _reportCount > MAX_REPORTS_PER_MIN;
}

export async function POST(req: NextRequest) {
    if (isRateLimited()) {
        return NextResponse.json({ ok: true }, { status: 429 });
    }

    try {
        const body = await req.json();

        // CSP reports come in two formats:
        // 1. Legacy: { "csp-report": { ... } }
        // 2. Reporting API v1: { "type": "csp-violation", "body": { ... } }
        const report = body['csp-report'] || body.body || body;

        // Extract the key fields
        const violation = {
            blocked: report['blocked-uri'] || report.blockedURL || '(unknown)',
            directive: report['violated-directive'] || report.effectiveDirective || '(unknown)',
            source: report['source-file'] || report.sourceFile || '(unknown)',
            line: report['line-number'] || report.lineNumber || 0,
            document: report['document-uri'] || report.documentURL || '(unknown)',
        };

        console.warn(
            `[csp-report] directive=${violation.directive} blocked=${violation.blocked} ` +
            `source=${violation.source}:${violation.line} page=${violation.document}`,
        );

        return NextResponse.json({ ok: true });
    } catch {
        return NextResponse.json({ ok: true }, { status: 400 });
    }
}

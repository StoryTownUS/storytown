import { describe, it, expect, vi, afterEach } from 'vitest';

// No Next request scope in tests: skip the post-flush Supabase usage write.
vi.mock('next/server', async (importOriginal) => {
    const actual = await importOriginal<typeof import('next/server')>();
    return { ...actual, after: (_fn: () => void) => {} };
});

import { NextRequest } from 'next/server';
import { POST } from '@/app/api/generate-logline/route';
import { CUT_OFF_MESSAGE } from '@/lib/llm/llmNormalize';

/* ═══════════════════════════════════════════════════════════════
   Logline "Generate" bug (2026-10-18, 96-scene test script).
   Live, Gemini 3.5 Flash spent its whole 120-token budget thinking and
   sent back "Determined to" / "Determ" with finishReason=MAX_TOKENS,
   and the route put that half-sentence in the LOGLINE bar as if it were
   a good result. These tests replay those replies against the REAL route.
   ═══════════════════════════════════════════════════════════════ */

function geminiReply(text: string, finishReason: string) {
    return {
        ok: true,
        status: 200,
        json: async () => ({
            candidates: [{ content: { parts: [{ text }] }, finishReason }],
            usageMetadata: { promptTokenCount: 2617, candidatesTokenCount: 5, totalTokenCount: 2733, thoughtsTokenCount: 111 },
        }),
    };
}

function call(screenplay: string) {
    return POST(new NextRequest('http://localhost/api/generate-logline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ screenplay, googleKey: 'g-test' }),
    }));
}

const SCRIPT = 'INT. LIGHTHOUSE - NIGHT\n\nMARGIT (40s) climbs the stairs.\n';

describe('/api/generate-logline — never a half-sentence', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('a cut-off reply (finishReason=MAX_TOKENS) is a plain error, not a logline', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => geminiReply('Determined to', 'MAX_TOKENS')));
        const res = await call(SCRIPT);
        const body = await res.json();
        expect(res.ok).toBe(false);
        expect(body.logline).toBeUndefined();
        expect(body.error).toBe(CUT_OFF_MESSAGE);
        // the technical reason travels with it, for the error alarm
        expect(body.detail).toMatch(/MAX_TOKENS/);
    });

    it('a script past the limit is a plain error, never silently cut', async () => {
        const fetchSpy = vi.fn(async () => geminiReply('unused', 'STOP'));
        vi.stubGlobal('fetch', fetchSpy);
        const res = await call(SCRIPT + 'x'.repeat(400_001));
        const body = await res.json();
        expect(res.status).toBe(413);
        expect(body.error).toMatch(/too long/);
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('a complete but fragmentary reply ("No preamble.") is an error, not a logline', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => geminiReply('No preamble.', 'STOP')));
        const res = await call(SCRIPT);
        const body = await res.json();
        expect(res.ok).toBe(false);
        expect(body.logline).toBeUndefined();
        expect(body.error).toMatch(/full logline/);
    });

    it('a full sentence comes back as the logline', async () => {
        const good = 'Adamant about staying in her coastal home, a lighthouse keeper\u2019s daughter hides her late father\u2019s brass key to defy the brother who wants to sell.';
        vi.stubGlobal('fetch', vi.fn(async () => geminiReply(good, 'STOP')));
        const res = await call(SCRIPT);
        const body = await res.json();
        expect(res.status).toBe(200);
        expect(body.logline).toBe(good);
    });

    it('asks for enough room for a thinking model and sends the whole script, not the first 12k chars', async () => {
        const fetchSpy = vi.fn(async (..._args: unknown[]) => geminiReply('A keeper\u2019s daughter fights to keep the lighthouse her father left her against everyone in town.', 'STOP'));
        vi.stubGlobal('fetch', fetchSpy);
        const long = SCRIPT + 'x'.repeat(60_000) + '\nTHE TWIST AT THE END\n';
        await call(long);
        const sent = JSON.parse(String((fetchSpy.mock.calls[0][1] as RequestInit).body));
        // measured worst case on the 58-page test script: 2,631 thinking tokens
        // L-1 (2026-11-23): on a Gemini 3 model the Google door leaves the cap off (= the model's own limit, 65,536)
        const cap = sent.generationConfig.maxOutputTokens;
        expect(cap === undefined || cap >= 8000, `maxOutputTokens ${cap}`).toBe(true);
        expect(JSON.stringify(sent.contents)).toContain('THE TWIST AT THE END');
    });
});

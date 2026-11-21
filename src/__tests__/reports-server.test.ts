/* REPORTS-A — POST /api/report → Discord (scrub, error de-dupe ×count, abuse limits).
   No network: fetch is mocked. No keys: Discord webhook URLs are fake per-test values. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { scrubText, stackTop, errorFingerprint } from '@/lib/reports/scrub';

const BUG_WEBHOOK = 'https://discord.com/api/webhooks/111111111111111111/super-secret-bug-token';
const ERROR_WEBHOOK = 'https://discord.com/api/webhooks/222222222222222222/super-secret-error-token';

function ctx(over: Record<string, unknown> = {}) {
    return {
        version: 'v2.10',
        screen: 'write',
        browser: 'Mozilla/5.0 Test',
        timeUtc: '2026-11-08T16:40:00.000Z',
        timeLocal: 'Nov 8, 2026, 11:40 AM EST',
        ...over,
    };
}

function req(body: unknown, headers: Record<string, string> = {}) {
    const json = JSON.stringify(body);
    return new NextRequest('http://localhost/api/report', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(json)), ...headers },
        body: json,
    });
}

const PNG_BUF = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const PNG_DATA_URL = `data:image/png;base64,${PNG_BUF.toString('base64')}`;

async function freshRoute() {
    vi.resetModules();
    return import('@/app/api/report/route');
}

let fetchMock: ReturnType<typeof vi.fn>;
let messageSeq = 0;

/** A fetch mock that answers Discord webhook POST/PATCH calls. */
function mockDiscordFetch(opts: { postStatus?: number; patchStatus?: number } = {}) {
    fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
        const method = init?.method || 'GET';
        if (method === 'POST') {
            const status = opts.postStatus ?? 200;
            if (status !== 200) return new Response('bad request', { status });
            messageSeq += 1;
            return new Response(JSON.stringify({ id: `msg-${messageSeq}` }), { status: 200 });
        }
        if (method === 'PATCH') {
            const status = opts.patchStatus ?? 200;
            return new Response(status === 200 ? JSON.stringify({ id: 'patched' }) : 'not found', { status });
        }
        return new Response('{}', { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
}

beforeEach(() => {
    messageSeq = 0;
    process.env.DISCORD_BUG_WEBHOOK_URL = BUG_WEBHOOK;
    process.env.DISCORD_ERROR_WEBHOOK_URL = ERROR_WEBHOOK;
    mockDiscordFetch();
});

describe('scrubText', () => {
    it('scrubs an OpenAI-style sk- key', () => {
        expect(scrubText('here is my key sk-abcdEFGH12345678abcdefgh', 1000)).toBe('here is my key [removed]');
    });
    it('scrubs an Anthropic sk-ant- key', () => {
        expect(scrubText('key: sk-ant-abcdEFGH12345678abcdefgh', 1000)).toBe('key: [removed]');
    });
    it('scrubs a Google AIza key', () => {
        const key = 'AIza' + 'x'.repeat(35);
        expect(scrubText(`google key ${key} end`, 1000)).toBe('google key [removed] end');
    });
    it('scrubs a fal.ai uuid:hex key', () => {
        const key = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee:0123456789abcdef0123456789abcdef';
        expect(scrubText(`fal=${key}`, 1000)).toBe('fal=[removed]');
    });
    it('scrubs a Replicate r8_ key', () => {
        expect(scrubText('r8_abcdEFGH12345678abcdefgh', 1000)).toBe('[removed]');
    });
    it('scrubs an xAI key', () => {
        expect(scrubText('xai-abcdEFGH12345678abcdefgh', 1000)).toBe('[removed]');
    });
    it('scrubs a HuggingFace key', () => {
        expect(scrubText('hf_abcdEFGH12345678abcdefgh', 1000)).toBe('[removed]');
    });
    it('scrubs a Bearer token', () => {
        expect(scrubText('Authorization: Bearer abcdefgh12345678', 1000)).toBe('Authorization: [removed]');
    });
    it('scrubs a JWT', () => {
        const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
        expect(scrubText(`token ${jwt}`, 1000)).toBe('token [removed]');
    });
    it('scrubs a key= value in a URL', () => {
        expect(scrubText('https://api.example.com/x?key=abcd1234secretvalue&other=1', 1000))
            .toBe('https://api.example.com/x?key=[removed]&other=1');
    });
    it('scrubs a data: URL', () => {
        expect(scrubText('see data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB here', 1000))
            .toBe('see [removed] here');
    });
    it('scrubs an e-mail address', () => {
        expect(scrubText('contact me at alice@example.com please', 1000)).toBe('contact me at [removed] please');
    });
    it('scrubs a long quoted run (>40 chars) but keeps short quotes', () => {
        const long = 'this is a long quoted script line of over forty characters';
        expect(scrubText(`it said '${long}' loudly`, 1000)).toBe('it said "[text removed]" loudly');
        expect(scrubText(`she said "hi" to me`, 1000)).toBe('she said "hi" to me');
    });
    it('cuts to maxChars', () => {
        expect(scrubText('abcdefghij', 5)).toBe('abcde');
    });
});

describe('errorFingerprint / stackTop', () => {
    it('normalises digits so similar errors fingerprint the same', () => {
        const a = errorFingerprint('Timeout after 3000ms', 'at run (file.js:10:5)', 'write');
        const b = errorFingerprint('Timeout after 9999ms', 'at run (file.js:99:1)', 'write');
        expect(a).toBe(b);
    });
    it('differs on a different message', () => {
        const a = errorFingerprint('Timeout', 'at run (file.js:10:5)', 'write');
        const b = errorFingerprint('Network error', 'at run (file.js:10:5)', 'write');
        expect(a).not.toBe(b);
    });
    it('stackTop keeps only N lines, each scrubbed', () => {
        const stack = ['at a (f.js:1:1)', 'sk-abcdEFGH12345678abcdefgh', 'at c (f.js:3:1)', 'at d (f.js:4:1)'].join('\n');
        const top = stackTop(stack, 2);
        expect(top.split('\n')).toHaveLength(2);
        expect(top).not.toContain('sk-abcdEFGH12345678abcdefgh');
    });
});

describe('POST /api/report — bug reports', () => {
    it('posts with allowed_mentions parse [] and no screenshot', async () => {
        const { POST } = await freshRoute();
        const res = await POST(req({ kind: 'bug', text: 'the button is broken', via: 'menu', context: ctx() }));
        expect(res.status).toBe(200);
        const json = await res.json();
        expect(json).toMatchObject({ ok: true, result: 'posted', messageId: 'msg-1' });

        const [, init] = fetchMock.mock.calls[0];
        expect(init.method).toBe('POST');
        const payload = JSON.parse(init.body as string);
        expect(payload.allowed_mentions).toEqual({ parse: [] });
        expect(payload.embeds[0].title).toBe('Bug report');
    });

    it('marks AD-sent bugs in the title and attaches the screenshot as multipart', async () => {
        const { POST } = await freshRoute();
        const res = await POST(req({ kind: 'bug', text: 'crashed', via: 'ad', screenshot: PNG_DATA_URL, context: ctx() }));
        expect(res.status).toBe(200);

        const [, init] = fetchMock.mock.calls[0];
        expect(init.body).toBeInstanceOf(FormData);
        const form = init.body as FormData;
        const payload = JSON.parse(form.get('payload_json') as string);
        expect(payload.allowed_mentions).toEqual({ parse: [] });
        expect(payload.embeds[0].title).toBe('Bug report · sent through the AD');
        expect(payload.embeds[0].image.url).toMatch(/^attachment:\/\//);
        expect(form.get('files[0]')).toBeTruthy();
    });

    it('rejects a screenshot with the wrong magic bytes', async () => {
        const { POST } = await freshRoute();
        const fakeUrl = `data:image/png;base64,${Buffer.from('not a real png').toString('base64')}`;
        const res = await POST(req({ kind: 'bug', text: 'x', via: 'menu', screenshot: fakeUrl, context: ctx() }));
        expect(res.status).toBe(400);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('rejects an oversized screenshot with 413', async () => {
        const { POST } = await freshRoute();
        const big = Buffer.alloc(2_600_000, 1).toString('base64');
        const res = await POST(req({ kind: 'bug', text: 'x', via: 'menu', screenshot: `data:image/png;base64,${big}`, context: ctx() }));
        expect(res.status).toBe(413);
    });

    it('413s a request over the body size cap', async () => {
        const { POST } = await freshRoute();
        const res = await POST(req({ kind: 'bug', text: 'x', via: 'menu', context: ctx() }, { 'content-length': '4000000' }));
        expect(res.status).toBe(413);
    });

    it('503s when the bug webhook env var is missing', async () => {
        delete process.env.DISCORD_BUG_WEBHOOK_URL;
        const { POST } = await freshRoute();
        const res = await POST(req({ kind: 'bug', text: 'x', via: 'menu', context: ctx() }));
        expect(res.status).toBe(503);
        const json = await res.json();
        expect(json).toMatchObject({ ok: false, error: 'Bug reports are not set up on this server yet.' });
    });

    it('429s after the in-memory rate-limit floor (5 per 10m)', async () => {
        const { POST } = await freshRoute();
        let last;
        for (let i = 0; i < 6; i++) {
            last = await POST(req({ kind: 'bug', text: `report ${i}`, via: 'menu', context: ctx() }));
        }
        expect(last!.status).toBe(429);
        const json = await last!.json();
        expect(json).toMatchObject({ ok: false, error: 'Too many reports just now — try again in a few minutes.' });
    });

    it('never leaks the webhook URL on a Discord failure', async () => {
        mockDiscordFetch({ postStatus: 400 });
        const { POST } = await freshRoute();
        const res = await POST(req({ kind: 'bug', text: 'x', via: 'menu', context: ctx() }));
        expect(res.status).toBe(502);
        const text = JSON.stringify(await res.json());
        expect(text).not.toContain(BUG_WEBHOOK);
        expect(text).not.toContain('super-secret-bug-token');
    });
});

describe('POST /api/report — error reports (de-dupe)', () => {
    it('posts once, then PATCHes ×2 for the same fingerprint', async () => {
        const { POST } = await freshRoute();
        const body = { kind: 'error', message: 'Timeout after 3000ms', stackTop: 'at run (app.js:10:5)', context: ctx() };

        const r1 = await POST(req(body));
        expect(r1.status).toBe(200);
        expect(await r1.json()).toMatchObject({ ok: true, result: 'posted', count: 1, messageId: 'msg-1' });

        const r2 = await POST(req(body));
        expect(r2.status).toBe(200);
        expect(await r2.json()).toMatchObject({ ok: true, result: 'counted', count: 2, messageId: 'msg-1' });

        const postCalls = fetchMock.mock.calls.filter(([, init]) => (init as RequestInit).method === 'POST');
        const patchCalls = fetchMock.mock.calls.filter(([, init]) => (init as RequestInit).method === 'PATCH');
        expect(postCalls).toHaveLength(1);
        expect(patchCalls).toHaveLength(1);
        const patchPayload = JSON.parse((patchCalls[0][1] as RequestInit).body as string);
        expect(patchPayload.embeds[0].title).toBe('App error ×2');
    });

    it('posts a new message for a different error message', async () => {
        const { POST } = await freshRoute();
        await POST(req({ kind: 'error', message: 'Timeout', stackTop: 'at run (app.js:10:5)', context: ctx() }));
        await POST(req({ kind: 'error', message: 'Network failure', stackTop: 'at run (app.js:10:5)', context: ctx() }));

        const postCalls = fetchMock.mock.calls.filter(([, init]) => (init as RequestInit).method === 'POST');
        expect(postCalls).toHaveLength(2);
    });

    it('re-posts when the earlier Discord message was deleted (PATCH 404)', async () => {
        const { POST } = await freshRoute();
        const body = { kind: 'error', message: 'Timeout', stackTop: 'at run (app.js:10:5)', context: ctx() };
        await POST(req(body));

        // mockDiscordFetch() installs a FRESH vi.fn(), so only calls made from here on are visible
        // on `fetchMock` — the first POST's calls already happened against the previous mock.
        mockDiscordFetch({ patchStatus: 404 });
        const res = await POST(req(body));
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ ok: true, result: 'posted', count: 1 });

        // This second round: one PATCH attempt (404 — message was deleted) + one fresh re-post.
        const postCalls = fetchMock.mock.calls.filter(([, init]) => (init as RequestInit).method === 'POST');
        const patchCalls = fetchMock.mock.calls.filter(([, init]) => (init as RequestInit).method === 'PATCH');
        expect(patchCalls).toHaveLength(1);
        expect(postCalls).toHaveLength(1); // re-post after the 404
    });

    it('server re-scrubs error messages (never trusts the browser)', async () => {
        const { POST } = await freshRoute();
        const res = await POST(req({ kind: 'error', message: 'failed with key sk-abcdEFGH12345678abcdefgh', context: ctx() }));
        expect(res.status).toBe(200);
        const [, init] = fetchMock.mock.calls[0];
        const payload = JSON.parse((init as RequestInit).body as string);
        expect(payload.embeds[0].description).not.toContain('sk-abcdEFGH12345678abcdefgh');
        expect(payload.embeds[0].description).toContain('[removed]');
    });

    it('503s when the error webhook env var is missing', async () => {
        delete process.env.DISCORD_ERROR_WEBHOOK_URL;
        const { POST } = await freshRoute();
        const res = await POST(req({ kind: 'error', message: 'x', context: ctx() }));
        expect(res.status).toBe(503);
    });

    it('429s after the in-memory rate-limit floor (30 per 1m)', async () => {
        const { POST } = await freshRoute();
        let last;
        for (let i = 0; i < 31; i++) {
            last = await POST(req({ kind: 'error', message: `err ${i}`, context: ctx() }));
        }
        expect(last!.status).toBe(429);
    });

    it('never leaks the webhook URL on a Discord failure', async () => {
        mockDiscordFetch({ postStatus: 500 });
        const { POST } = await freshRoute();
        const res = await POST(req({ kind: 'error', message: 'x', context: ctx() }));
        expect(res.status).toBe(502);
        const text = JSON.stringify(await res.json());
        expect(text).not.toContain(ERROR_WEBHOOK);
        expect(text).not.toContain('super-secret-error-token');
    });
});

describe('scrub — Axon review fixes', () => {
    it('keeps file paths in a stack top', () => {
        const top = 'at onDrop (src/components/vpb/ltx/MuybridgeNodeGraphCanvasHelpers.tsx:12:3)';
        expect(scrubText(top, 500)).toContain('MuybridgeNodeGraphCanvasHelpers');
    });
    it('still removes a long base64-ish key', () => {
        expect(scrubText('k=QWxhZGRpbjpvcGVuIHNlc2FtZQ9xYz12ZXJ5bG9uZw', 500)).not.toContain('QWxhZGRp');
    });
    it('bug text (keysOnly) keeps quotes and e-mails but drops keys', () => {
        const t = 'Line "I never wanted to leave this town, not like this, not ever" broke. me@x.com sk-ant-abcdefghijklmnopqrstuv';
        const out = scrubText(t, 2000, { keysOnly: true });
        expect(out).toContain('I never wanted');
        expect(out).toContain('me@x.com');
        expect(out).not.toContain('sk-ant-abc');
    });
});


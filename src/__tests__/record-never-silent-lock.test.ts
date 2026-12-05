// @vitest-environment jsdom
/* LOCK — the AD record never stops silently, and "could not check" is never answered as "no"
   (owner 2026-12-01, rec-never-silent: "we need a lock so the system never silently drops collecting the AD behaviour").
   (a) behaviour: a Supabase that can't be reached → status 503 / recording:null (never false); the record host holds
       steps locally, says it ONCE, and sends them when the status says yes again; owner pages say "can't reach
       sign-in" (503) ONLY to an owner's token claim, everyone else the plain 404.
   (b) static scan: every catch / .catch( / if (error) in the record files is loud, rethrows or carries the error back. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import { NextRequest } from 'next/server';
import type { ADRecordEvent } from '@/lib/assistant-director/ad-recorder';

const OWNER = 'owner@example.test';
process.env.NEXT_PUBLIC_ADMIN_EMAILS = OWNER;
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://x.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon';

/* ─── One fake Supabase, three moods ─── */
type Mood = 'throws' | 'returns-retryable' | 'refuses' | 'owner' | 'guest-no-consent';
let mood: Mood = 'owner';
const upsert = vi.fn(async () => ({ error: null }));
const rpc = vi.fn(async () => ({ data: true, error: null }));
const retryable = () => Object.assign(new Error('fetch failed'), { name: 'AuthRetryableFetchError', status: 0 });

vi.mock('@supabase/supabase-js', () => ({
    createClient: () => ({
        auth: {
            getUser: async () => {
                if (mood === 'throws') throw new TypeError('fetch failed');
                if (mood === 'returns-retryable') return { data: { user: null }, error: retryable() };
                if (mood === 'refuses') return { data: { user: null }, error: Object.assign(new Error('invalid JWT: token is expired'), { name: 'AuthApiError', status: 401 }) };
                return { data: { user: mood === 'owner' ? { id: 'u-owner', email: 'ale@thinkingmonkeys.us' } : { id: 'u-guest', email: 'guest@example.test' } }, error: null };
            },
        },
        from: (table: string) => (table === 'guest_passes' ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) } : table === 'user_tiers'
            ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { research_consent: false }, error: null }) }) }) }
            : { upsert }),
        rpc,
    }),
}));

const jwt = (email: string) => `x.${Buffer.from(JSON.stringify({ email })).toString('base64url')}.sig`;
let token = jwt('ale@thinkingmonkeys.us');
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ Authorization: `Bearer ${token}` }) }));

/** The browser's fetch goes straight into the REAL route handlers. */
function wireFetchToRoutes(): void {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
        const { GET, POST } = await import('@/app/api/ad-record/route');
        const req = new NextRequest(`http://localhost${url}`, { method: init?.method ?? 'GET', headers: init?.headers as HeadersInit, body: init?.body as BodyInit | undefined });
        return init?.method === 'POST' ? POST(req) : GET(req);
    }));
}
const status = async () => {
    const { GET } = await import('@/app/api/ad-record/route');
    return GET(new NextRequest('http://localhost/api/ad-record?status=1', { headers: { authorization: `Bearer ${token}` } }));
};
const queued = (): ADRecordEvent[] => JSON.parse(localStorage.getItem('storytown-ad-record-queue') ?? '[]') as ADRecordEvent[];

beforeEach(async () => {
    mood = 'owner';
    token = jwt('ale@thinkingmonkeys.us');
    localStorage.clear();
    upsert.mockClear();
    rpc.mockClear();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    (await import('@/lib/cloud-retry')).__resetCloudRecordHealth();
    (await import('@/stores/error-log-store')).useErrorLogStore.setState({ entries: [], unreadCount: 0 });
});
afterEach(async () => {
    (await import('@/lib/assistant-director/ad-record-host')).uninstallADRecordHost();
    (await import('@/lib/assistant-director/ad-recorder')).resetADRecorder();
    vi.restoreAllMocks();
});

describe('(a) "could not check" is never "no"', () => {
    it('Supabase throws fetch failed → GET status is 503 recording:null, never recording:false', async () => {
        mood = 'throws';
        const res = await status();
        expect(res.status).toBe(503);
        const body = await res.json();
        expect(body.recording).toBeNull();
        expect(body.error).toBe("StoryTown can't reach the cloud right now");
        expect(Array.isArray(body.health)).toBe(true);
    });

    it('trap 1: a RETURNED AuthRetryableFetchError is classified too (and tried once more)', async () => {
        mood = 'returns-retryable';
        const res = await status();
        expect(res.status).toBe(503);
        expect((await res.json()).recording).toBeNull();
    });

    it('trap 4: an expired token (Supabase answered no) is "not signed in", not a false alarm', async () => {
        mood = 'refuses';
        const res = await status();
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ recording: false });
    });

    it('POST while the cloud is unreachable → 503 offline (the browser keeps the batch), never "stored: 0"', async () => {
        mood = 'throws';
        const { POST } = await import('@/app/api/ad-record/route');
        const res = await POST(new NextRequest('http://localhost/api/ad-record', { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ events: [] }) }));
        expect(res.status).toBe(503);
        expect(await res.json()).toMatchObject({ ok: false, offline: true });
    });

    it('a brain call lost to the outage is noted in the health and said ONCE by the host', async () => {
        mood = 'throws';
        const { recordModelCallFull } = await import('@/lib/assistant-director/ad-full-record-server');
        expect((await recordModelCallFull(token, {} as never)).stored).toBe(false);
        const { cloudRecordHealth } = await import('@/lib/cloud-retry');
        expect(cloudRecordHealth().find((h) => h.kind === 'ad-model-calls')?.failing).toBe(1);

        mood = 'owner';
        wireFetchToRoutes();
        const toast = await import('@/hooks/use-app-toast');
        const err = vi.spyOn(toast.appToast, 'error');
        const host = await import('@/lib/assistant-director/ad-record-host');
        expect(await host.installADRecordHost()).toBe(true);
        await host.pollADRecordStatus(); // a later poll, same health → no second line
        await new Promise((r) => setTimeout(r, 30));
        expect(err).toHaveBeenCalledTimes(1);
        expect(String(err.mock.calls[0][0])).toMatch(/brain calls of the AD record/);
    });
});

describe('(a) the record host never gives up', () => {
    it('unreachable at install → holds steps locally, ONE loud line, flushes them when status says yes', async () => {
        mood = 'throws';
        wireFetchToRoutes();
        const toast = await import('@/hooks/use-app-toast');
        const err = vi.spyOn(toast.appToast, 'error');
        const host = await import('@/lib/assistant-director/ad-record-host');
        // trap 2: two callers at once (OpenThoughtProvider + research-consent) → one install
        const [a, b] = await Promise.all([host.installADRecordHost(), host.installADRecordHost()]);
        expect([a, b]).toEqual([true, true]);

        const { recordAD } = await import('@/lib/assistant-director/ad-recorder');
        recordAD('director-message', { text: 'Show me shot 1A in the room.' });
        await host.flushADRecord(); // holding: nothing is sent
        await host.pollADRecordStatus(); // still down: no second line
        await new Promise((r) => setTimeout(r, 30));
        expect(upsert).not.toHaveBeenCalled();
        expect(queued().map((e) => e.kind)).toEqual(['session-start', 'director-message']);
        expect(err).toHaveBeenCalledTimes(1);
        expect(String(err.mock.calls[0][0])).toMatch(/aren't being saved — StoryTown can't reach the cloud/);

        mood = 'owner';
        await host.pollADRecordStatus();
        expect(upsert).toHaveBeenCalledTimes(1);
        expect(queued()).toEqual([]);
        const { useErrorLogStore } = await import('@/stores/error-log-store');
        const green = useErrorLogStore.getState().entries.filter((e) => e.kind === 'success');
        expect(green.map((e) => e.message)).toEqual(['The AD record is saved again — 2 kept steps were sent.']);
        expect(err).toHaveBeenCalledTimes(1);
    });

    it('a non-owner held in the outage, then Supabase really says no → the held steps are dropped (never consented)', async () => {
        mood = 'throws';
        token = jwt('guest@example.test');
        wireFetchToRoutes();
        const host = await import('@/lib/assistant-director/ad-record-host');
        expect(await host.installADRecordHost()).toBe(true);
        (await import('@/lib/assistant-director/ad-recorder')).recordAD('director-message', { text: 'hi' });
        expect(queued().length).toBe(2);
        mood = 'guest-no-consent';
        await host.pollADRecordStatus();
        expect(queued()).toEqual([]);
        expect(upsert).not.toHaveBeenCalled();
    });

    it('the owner held in the outage, then signed out (Supabase says no) → the held steps are KEPT', async () => {
        mood = 'throws';
        wireFetchToRoutes();
        const host = await import('@/lib/assistant-director/ad-record-host');
        expect(await host.installADRecordHost()).toBe(true);
        (await import('@/lib/assistant-director/ad-recorder')).recordAD('director-message', { text: 'hi' });
        mood = 'refuses';
        await host.pollADRecordStatus();
        expect(queued().length).toBe(2);
    });
});

describe('(a) owner pages: "can\'t reach sign-in" only for an owner claim', () => {
    const get = async (email: string) => {
        const { GET } = await import('@/app/api/observability/run-map/route');
        return GET(new NextRequest('http://localhost/api/observability/run-map', { headers: { authorization: `Bearer ${jwt(email)}` } }));
    };
    it('cannot-check + owner claim → 503 plain words; non-owner claim → the plain 404', async () => {
        mood = 'throws';
        const own = await get(OWNER);
        expect(own.status).toBe(503);
        expect((await own.json()).error).toMatch(/can't reach sign-in right now — your data is safe/);
        expect((await get('someone@example.test')).status).toBe(404);
    });
    it('the claim never grants anything: owner claim + Supabase says no → the plain 404', async () => {
        mood = 'refuses';
        expect((await get(OWNER)).status).toBe(404);
    });
});

describe('(a) the other sign-in doors: "can\'t reach" reads as offline, never as a refusal', () => {
    it('directing-signals/query: cannot-check → 503 offline (not 401 Unauthorized); Supabase says no → 401', async () => {
        const { GET } = await import('@/app/api/directing-signals/query/route');
        const ask = () => GET(new NextRequest('http://localhost/api/directing-signals/query', { headers: { authorization: `Bearer ${token}` } }));
        mood = 'throws';
        const res = await ask();
        expect(res.status).toBe(503);
        expect(await res.json()).toMatchObject({ offline: true });
        mood = 'refuses';
        expect((await ask()).status).toBe(401);
    });
    it('the authorship sender reads that 503 as offline: outbox kept, no "not set up" line', async () => {
        const { sendOutbox, _resetSenderForTests } = await import('@/lib/authorship/app/sender');
        _resetSenderForTests();
        const sent = vi.fn();
        const bells: string[] = [];
        const r = await sendOutbox({
            keeper: { outbox: async () => [{ n: 1, projectId: 'p', chain: 'c', seq: 0, hash: 'h', at: 'x', entry: null as never }] as never, outboxSent: sent },
            token: async () => 'tok',
            fetch: (async () => new Response(JSON.stringify({ error: "StoryTown can't reach the cloud right now", offline: true }), { status: 503 })) as never,
            bell: (_k, m) => { bells.push(m); },
        });
        expect(r.result).toBe('offline');
        expect(sent).not.toHaveBeenCalled();
        expect(bells).toEqual([]);
    });
});

/* ─── (b) static scan ─── */

const FILES = [
    'src/lib/assistant-director/ad-record-host.ts',
    'src/lib/assistant-director/ad-recorder.ts',
    'src/lib/assistant-director/ad-full-record-server.ts',
    'src/app/api/ad-record/route.ts',
    'src/lib/usage-recorder.ts',
    'src/lib/app-events/host.ts',
    'src/lib/app-events/server.ts',
    'src/lib/app-events/bridge-hook.ts',
    'src/app/api/app-events/route.ts',
    'src/lib/authorship/app/sender.ts',
];

function close(src: string, i: number, open: string, end: string): number {
    let d = 0;
    for (let k = i; k < src.length; k++) { if (src[k] === open) d++; else if (src[k] === end && --d === 0) return k; }
    return src.length;
}
interface Handler { kind: 'catch' | '.catch' | 'if-error'; v: string | null; body: string }
function handlersOf(src: string): Handler[] {
    const out: Handler[] = [];
    for (const m of src.matchAll(/\bcatch\s*(\(\s*(\w+)[^)]*\))?\s*\{/g)) {
        const s = m.index! + m[0].length - 1;
        out.push({ kind: 'catch', v: m[2] ?? null, body: src.slice(s, close(src, s, '{', '}') + 1) });
    }
    for (const m of src.matchAll(/\.catch\(/g)) {
        const s = m.index! + m[0].length - 1;
        out.push({ kind: '.catch', v: null, body: src.slice(s, close(src, s, '(', ')') + 1) });
    }
    for (const m of src.matchAll(/\bif\s*\(\s*!?[\w.]*\berror\b\s*\)\s*/g)) {
        const s = m.index! + m[0].length;
        out.push({ kind: 'if-error', v: null, body: src[s] === '{' ? src.slice(s, close(src, s, '{', '}') + 1) : src.slice(s, src.indexOf(';', s) + 1) });
    }
    return out;
}
/** Loud (loud / bell / noteCloudRecordFailure / enterHolding — which always calls loud), a rethrow, or a return that
 *  carries the error (an if-error return; a catch return that uses the caught error). A console line alone FAILS. */
function isLoud(h: Handler): boolean {
    if (/\b(loud|bell|noteCloudRecordFailure|enterHolding)\(|\bthrow\b/.test(h.body)) return true;
    if (h.kind === 'if-error' && /\breturn\b/.test(h.body)) return true;
    return h.kind === 'catch' && !!h.v && new RegExp(`\\breturn\\b[^;]*\\b${h.v}\\b`).test(h.body);
}
const keyOf = (file: string, h: Handler) => `${file} ${h.kind} ${h.body.replace(/\s+/g, ' ').slice(0, 60)}`;

/** SHRINK-ONLY. Each row: an existing quiet handler + why it is not a lost record. The count is pinned below. */
const ALLOW: { key: string; why: string }[] = [
    { key: 'src/lib/assistant-director/ad-record-host.ts catch { return fallback; }', why: 'loadJSON: an unreadable local copy starts empty (JSON parse)' },
    { key: 'src/lib/assistant-director/ad-record-host.ts catch { /* toast module missing — the console line above is the fa', why: 'inside loud() itself: its console.error is the fallback' },
    { key: 'src/lib/assistant-director/ad-record-host.ts catch { return false; // no readable sign-in → not the owner (the ', why: 'token claim read (JSON parse): no claim = not the owner; the server still decides' },
    { key: 'src/lib/assistant-director/ad-record-host.ts .catch (() => ({}))', why: 'JSON parse of the send answer: the status code then says what happened' },
    { key: 'src/lib/assistant-director/ad-record-host.ts .catch (() => ({}))', why: 'JSON parse of the status answer: a non-200 is then "unknown" (holding, loud)' },
    { key: 'src/lib/assistant-director/ad-recorder.ts catch { facts = { factsError: String(e) }; }', why: 'the error is written INTO the recorded session-start event' },
    { key: 'src/lib/assistant-director/ad-recorder.ts catch { return null; }', why: 'item-id snapshot: no snapshot = no made-by link; the step itself is still recorded' },
    { key: 'src/lib/assistant-director/ad-recorder.ts catch { return { shots: [], bible: [] }; }', why: 'item-id diff: same as the snapshot; the step is still recorded' },
    { key: 'src/lib/assistant-director/ad-recorder.ts catch { console.error("[ad-recorder] saving the AD\'s last change f', why: 'an editor save hook, not a record write; the editor autosave saves it next' },
    { key: 'src/lib/usage-recorder.ts catch { /* not JSON — not a session cookie, look at the next one (', why: 'cookie parse (JSON): not the session cookie, the next one is read' },
    { key: 'src/lib/usage-recorder.ts catch { /* not a base64 JSON session — look at the next cookie (no', why: 'cookie parse (base64 JSON): same' },
    { key: 'src/lib/usage-recorder.ts catch { return null; // not a readable JWT → anonymous here (the c', why: 'token parse: no user id = anonymous, nothing to record' },
    { key: 'src/lib/usage-recorder.ts catch { return write(); // outside a request scope (tests / script', why: 'after() unavailable → the write runs NOW (nothing dropped)' },
    { key: 'src/lib/authorship/app/sender.ts catch { return { result: \'offline\', sent: 0, conflicts: 0 }; }', why: "browser offline → result 'offline' tells the caller; the outbox is kept" },
    { key: 'src/lib/authorship/app/sender.ts .catch (() => ({}))', why: 'JSON parse of the answer: the status code then says what happened' },
];

describe('(b) no quiet catch in the record files', () => {
    it('every catch / .catch( / if (error) is loud, rethrows or carries the error — or is on the shrink-only list', () => {
        const quiet = FILES.flatMap((f) => handlersOf(readFileSync(f, 'utf8')).filter((h) => !isLoud(h)).map((h) => keyOf(f, h)));
        const left = [...quiet];
        const stale: string[] = [];
        for (const a of ALLOW) {
            const i = left.indexOf(a.key);
            if (i >= 0) left.splice(i, 1); else stale.push(a.key);
        }
        expect(left, 'a quiet handler: make it loud (loud / bell / noteCloudRecordFailure), rethrow, or return the error').toEqual([]);
        expect(stale, 'an allow-list row no longer matches: delete it (the list only shrinks)').toEqual([]);
        expect(ALLOW.length).toBe(15); // pinned: may only go DOWN
    });

    it('the scanner bites: a bare console.error catch, a console-only .catch and a console-only if (error) all fail', () => {
        const src = `try { a(); } catch (e) { console.error(e); }\np.catch((e) => console.warn(e));\nif (error) { console.warn(error); }`;
        expect(handlersOf(src).map(isLoud)).toEqual([false, false, false]);
        const fixed = `try { a(); } catch (e) { loud(String(e)); }\np.catch((e) => { throw e; });\nif (error) return { error };`;
        expect(handlersOf(fixed).map(isLoud)).toEqual([true, true, true]);
    });
});

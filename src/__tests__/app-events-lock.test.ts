// @vitest-environment jsdom
/* LOCK — the app record (X-Ray step 2a, owner 2026-12-01): what the app does is recorded for the SAME people as the AD
   record, never with a key in it, never silently lost. Supabase is faked; the REAL route, server and host run. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { NextRequest } from 'next/server';

process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://x.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service';

type Mood = 'owner' | 'guest' | 'nobody' | 'down' | 'insert-refused' | 'signed-out';
let mood: Mood = 'owner';
/** The fake table: keyed by id like the real primary key. */
const table = new Map<string, Record<string, unknown>>();
let sends = 0;
const ID = { owner: 'u-owner', other: 'u-other' };

vi.mock('@supabase/supabase-js', () => ({
    createClient: () => ({
        auth: {
            getUser: async () => {
                if (mood === 'down') throw new TypeError('fetch failed');
                if (mood === 'signed-out') return { data: { user: null }, error: Object.assign(new Error('invalid JWT'), { name: 'AuthApiError', status: 401 }) };
                return { data: { user: mood === 'owner' || mood === 'insert-refused' ? { id: ID.owner, email: 'ale@thinkingmonkeys.us' } : { id: ID.other, email: 'x@example.test' } }, error: null };
            },
        },
        from: (t: string) => t === 'app_events' ? {
            upsert: async (rows: Record<string, unknown>[], o: { onConflict: string; ignoreDuplicates: boolean }) => {
                if (mood === 'insert-refused') return { error: { message: 'permission denied for table app_events' } };
                expect(o).toEqual({ onConflict: 'id', ignoreDuplicates: true });
                sends += 1;
                for (const r of rows) if (!table.has(String(r.id))) table.set(String(r.id), r);
                return { error: null };
            },
        } : { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: t === 'guest_passes' && mood === 'guest' ? { user_id: ID.other } : t === 'user_tiers' ? { research_consent: false } : null, error: null }) }) }) },
    }),
}));
vi.mock('@/lib/jwt-verify', () => ({ verifyJWT: async (t: string) => (t === 'forged' ? { valid: false, reason: 'bad signature' } : { valid: true, sub: ID.owner, payload: {} }) }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ Authorization: 'Bearer tok' }) }));
let reqHeaders: Headers | null = null;
vi.mock('next/server', async (orig) => ({ ...(await orig<object>()), after: (f: () => unknown) => { void f(); } }));
vi.mock('next/headers', () => ({ headers: async () => { if (!reqHeaders) throw new Error('outside a request scope'); return reqHeaders; } }));

const rows = () => [...table.values()];
const host = () => import('@/lib/app-events/host');
const store = async () => (await import('@/stores/error-log-store')).useErrorLogStore;
const calls: { method: string; body: string }[] = [];
const call = async (init: RequestInit = {}) => {
    const { GET, POST } = await import('@/app/api/app-events/route');
    const req = new NextRequest('http://localhost/api/app-events', { method: init.method ?? 'GET', headers: { authorization: 'Bearer tok', ...(init.headers as Record<string, string>) }, body: init.body as BodyInit | undefined });
    return init.method === 'POST' ? POST(req) : GET(req);
};
const event = (o: Record<string, unknown> = {}) => ({ id: crypto.randomUUID(), sessionId: crypto.randomUUID(), adSessionId: null, adTurn: null, projectId: 'p1', page: 'write', kind: 'page', name: 'Opened Write', part: 'writing', level: 'ok', detail: {}, at: new Date().toISOString(), ...o });
const post = (events: unknown[], user = ID.owner) => call({ method: 'POST', body: JSON.stringify({ user, events }) });
const keptKeys = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? '').filter((k) => k.startsWith('storytown-app-events:'));
const until = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 5)); };

let errorToast: ReturnType<typeof vi.spyOn>;
beforeEach(async () => {
    mood = 'owner'; table.clear(); sends = 0; calls.length = 0; reqHeaders = null;
    localStorage.clear(); sessionStorage.clear();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    (await import('@/lib/cloud-retry')).__resetCloudRecordHealth();
    (await import('@/lib/app-events/server')).__held.clear();
    (await store()).setState({ entries: [], unreadCount: 0 });
    errorToast = vi.spyOn((await import('@/hooks/use-app-toast')).appToast, 'error').mockImplementation(() => '' as never);
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init?: RequestInit) => { calls.push({ method: init?.method ?? 'GET', body: String(init?.body ?? '') }); return call(init); }));
});
afterEach(async () => {
    (await host()).uninstallAppEvents();
    const r = await import('@/lib/assistant-director/ad-recorder'); r.setADRecordSink(null); r.setADRecordContext(null); r.resetADRecorder();
    (await import('@/stores/ad-conversation-store')).useADConversationStore.setState({ busy: false });
    vi.restoreAllMocks(); // never unstubAllGlobals: the setup file's localStorage is a stub too
});
const SECTION = { page: 'visualize', name: 'Opened Visualize: Storyboard', part: 'storyboard' };

describe('who is recorded', () => {
    it.each([['owner', ID.owner], ['guest', ID.other]] as const)('%s → page + error rows are sent', async (m, uid) => {
        mood = m;
        const h = await host();
        await h.installAppEvents(uid);
        h.notePage(SECTION);
        (await store()).getState().log('The picture could not be made', 'out of credits', 'VPB', 'error');
        (await store()).getState().log('Saved', undefined, undefined, 'success');
        await h.flushAppEvents();
        expect(rows().map((r) => [r.kind, r.level, r.name, r.page, r.part, r.user_id])).toEqual([
            ['page', 'ok', SECTION.name, 'visualize', 'storyboard', uid],
            ['error', 'error', 'The picture could not be made', 'visualize', null, uid],
        ]);
        expect(rows()[1].detail).toEqual({ message: 'The picture could not be made', more: 'out of credits', shownBy: 'VPB' });
        expect(new Set(rows().map((r) => r.session_id)).size).toBe(1);
        expect(errorToast).not.toHaveBeenCalled();
    });

    it('not recorded → nothing sent, nothing kept, no error, no header', async () => {
        mood = 'nobody';
        const h = await host();
        const p = h.installAppEvents(ID.other);
        h.notePage(SECTION); // noted before the answer: held, then dropped
        await p;
        h.notePage(SECTION);
        expect(await h.flushAppEvents()).toBe(0);
        expect(calls.every((c) => c.method === 'GET')).toBe(true);
        expect(table.size).toBe(0);
        expect(keptKeys()).toEqual([]);
        expect((await import('@/lib/app-events/shape')).appEventHeader()).toBeNull();
        expect(errorToast).not.toHaveBeenCalled();
        // the server refuses on its own too
        expect(await (await post([event()], ID.other)).json()).toMatchObject({ ok: true, recording: false, stored: 0 });
        expect(table.size).toBe(0);
    });

    it('one rule: the server asks fullRecordFor, and no file here has its own list', () => {
        const dir = 'src/lib/app-events/';
        const all = [...readdirSync(dir).filter((f) => /\.tsx?$/.test(f)).map((f) => dir + f), 'src/app/api/app-events/route.ts'].map((f) => readFileSync(f, 'utf8')).join('\n');
        expect(all).toMatch(/fullRecordFor/);
        expect(all).not.toMatch(/guest_passes|research_consent|RECORDED_ACCOUNTS/);
    });
});

describe('never silent', () => {
    it('cloud down → kept + ONE loud line, sent when back + one green line', async () => {
        mood = 'down';
        const h = await host();
        await h.installAppEvents(ID.owner);
        h.notePage(SECTION);
        await h.flushAppEvents();
        await h.pollAppEventsStatus();
        await until(() => errorToast.mock.calls.length > 0);
        expect(errorToast).toHaveBeenCalledTimes(1);
        expect(String(errorToast.mock.calls[0][0])).toMatch(/isn't being saved — StoryTown can't reach the cloud/);
        expect(table.size).toBe(0);
        expect(JSON.parse(localStorage.getItem(keptKeys()[0])!)).toHaveLength(1);

        mood = 'owner';
        await h.pollAppEventsStatus();
        expect(table.size).toBe(1);
        expect(errorToast).toHaveBeenCalledTimes(1);
        expect((await store()).getState().entries.map((e) => e.message)).toEqual(['The app record is saved again — 1 kept event was sent.']);
    });

    it('an expired sign-in is not a "no": everything is kept', async () => {
        const h = await host();
        await h.installAppEvents(ID.owner);
        mood = 'signed-out';
        h.notePage(SECTION);
        await h.flushAppEvents();
        await h.pollAppEventsStatus();
        mood = 'owner';
        await h.flushAppEvents();
        expect(table.size).toBe(1);
    });

    it('a refused save is kept, retried, and said once after 3 tries', async () => {
        const h = await host();
        await h.installAppEvents(ID.owner);
        mood = 'insert-refused';
        h.notePage(SECTION);
        for (let i = 0; i < 5; i++) await h.flushAppEvents();
        await until(() => errorToast.mock.calls.length > 0);
        expect(errorToast).toHaveBeenCalledTimes(1);
        mood = 'owner';
        expect(await h.flushAppEvents()).toBe(1);
        expect(table.size).toBe(1);
    });

    it('a full queue is said once', async () => {
        mood = 'down';
        const h = await host();
        await h.installAppEvents(ID.owner);
        const { QUEUE_MAX } = await import('@/lib/app-events/shape');
        for (let i = 0; i < QUEUE_MAX + 5; i++) h.notePage(SECTION);
        await until(() => errorToast.mock.calls.length > 1);
        expect(errorToast.mock.calls.filter((c: unknown[]) => c[0] === 'The app record is full')).toHaveLength(1);
    });

    it('what waits belongs to one person: another sign-in never sends it, the server refuses a mismatch', async () => {
        mood = 'down';
        const h = await host();
        await h.installAppEvents(ID.owner);
        h.notePage(SECTION);
        h.uninstallAppEvents();
        mood = 'guest';
        await h.installAppEvents(ID.other);
        await h.flushAppEvents();
        expect(table.size).toBe(0);
        h.uninstallAppEvents();
        mood = 'owner';
        expect((await post([event()], ID.other)).status).toBe(409);
        await h.installAppEvents(ID.owner); // the first person is back: their row goes out
        await h.flushAppEvents();
        expect(rows().map((r) => r.user_id)).toEqual([ID.owner]);
    });
});

describe('shot warnings (owner 2026-12-03)', () => {
    it('one action row: plain name ≤ 200, the Storyboard part, only check / shot / words kept', async () => {
        const h = await host();
        await h.installAppEvents(ID.owner);
        h.noteShotAgreement({ projectId: 'p9', shotName: '1B', check: 'A1', words: 'The words name Witch, Leo; the camera sees Leo.', level: 'warning' });
        h.noteShotAgreement({ projectId: 'p9', shotName: '1B', check: 'A1', words: 'x'.repeat(3000), level: 'ok' });
        await h.flushAppEvents();
        expect(rows()[0]).toMatchObject({ kind: 'action', level: 'warning', name: 'Shot 1B: The words name Witch, Leo; the camera sees Leo.', part: 'storyboard', project_id: 'p9' });
        expect(rows()[0].detail).toEqual({ check: 'A1', shot: '1B', words: 'The words name Witch, Leo; the camera sees Leo.' });
        expect(String(rows()[1].name)).toHaveLength(200);
    });
    it('off = nothing; the server takes action and still refuses every kind a browser may not write', async () => {
        const h = await host();
        h.noteShotAgreement({ projectId: 'p', shotName: '1A', check: 'A2', words: 'w', level: 'ok' }); // not installed = off
        expect(await h.flushAppEvents()).toBe(0);
        expect(keptKeys()).toEqual([]);
        const { toRow } = await import('@/lib/app-events/server');
        expect(toRow(event({ kind: 'action', level: 'question' }))).toMatchObject({ kind: 'action', level: 'question' });
        for (const kind of ['server', 'ad-step', 'ai-call', 'anything', '']) expect(toRow(event({ kind })), kind).toEqual({ bad: 'kind' });
    });
});

describe('the server door', () => {
    it('the same id twice = one row, and no error', async () => {
        const e = event();
        expect((await post([e])).status).toBe(200);
        const again = await post([e]);
        expect(again.status).toBe(200);
        expect(await again.json()).toMatchObject({ ok: true });
        expect(sends).toBe(2);
        expect(table.size).toBe(1);
    });

    it('keys and secret-named fields never reach a row', async () => {
        const key = `sk-proj-${'a'.repeat(30)}`;
        const jwt = `eyJ${'a'.repeat(12)}.${'b'.repeat(12)}.${'c'.repeat(12)}`;
        await post([event({ kind: 'error', level: 'error', name: `OpenAI refused ${key}`, page: `p ${key}`.slice(0, 60), projectId: key,
            detail: { message: `bad ${jwt}`, falKey: 'plain', access_token: 'plain', nested: { password: 'plain', ok: key }, list: [{ cookie: 'plain', fine: 'kept' }], nul: 'a\u0000b\uD800' } })]);
        const said = JSON.stringify(rows());
        for (const bad of [key, jwt, 'plain', 'falKey', 'access_token', 'password', 'cookie', '\\u0000']) expect(said).not.toContain(bad);
        expect(said).toContain('kept');
        expect((rows()[0].detail as { nul: string }).nul).toBe('ab�');
    });

    it('a browser can not write an AI-call row, a price or a status; a bad event never blocks the good ones; a huge detail is cut', async () => {
        const good = event({ ms: 5, cost: 9, status: 200, detail: { big: 'x'.repeat(20_000) } });
        const res = await (await post([event({ kind: 'ai-call' }), event({ id: 'nope' }), good])).json();
        expect(res).toMatchObject({ ok: true, stored: 1 });
        expect(res.refused).toHaveLength(2);
        expect(rows()[0]).toMatchObject({ id: good.id, ms: null, cost: null, status: null });
        expect(JSON.stringify(rows()[0].detail).length).toBeLessThan(200);
    });

    it('no answer from the cloud = 503 recording:null, never false', async () => {
        mood = 'down';
        const res = await call();
        expect(res.status).toBe(503);
        expect((await res.json()).recording).toBeNull();
    });
});

describe('AD turn', () => {
    it('inside an AD turn the rows carry the session + turn the run map uses; outside they do not', async () => {
        const rec = await import('@/lib/assistant-director/ad-recorder');
        const { useADConversationStore } = await import('@/stores/ad-conversation-store');
        rec.setADRecordContext({ projectId: () => 'p1', itemIds: () => ({ shots: [], bible: [] }) });
        const seen: { kind: string; seq: number; sessionId: string }[] = [];
        rec.setADRecordSink((e) => seen.push(e));
        rec.recordAD('director-message', { text: 'make shot 1' });
        const msg = seen.find((e) => e.kind === 'director-message')!;
        const h = await host();
        await h.installAppEvents(ID.owner);
        useADConversationStore.setState({ busy: true });
        h.notePage(SECTION);
        const { appEventHeader, readAppEventHeader } = await import('@/lib/app-events/shape');
        expect(readAppEventHeader(appEventHeader())).toMatchObject({ adSessionId: msg.sessionId, adTurn: msg.seq });
        useADConversationStore.setState({ busy: false });
        h.notePage(SECTION);
        await h.flushAppEvents();
        expect(rows().map((r) => [r.ad_session_id, r.ad_turn])).toEqual([[msg.sessionId, msg.seq], [null, null]]);
    });
});

describe('AI calls', () => {
    const manifest = (over: Record<string, unknown> = {}) => ({
        id: 'fake-door', name: 'Fake', models: [{ id: 'm1', name: 'Model One' }], auth: { envVar: 'FAKE_KEY', injectAuth: (url: string, headers: Record<string, string>) => ({ url, headers }) },
        requestTransformer: () => ({ url: 'https://example.test/x', headers: {}, body: {} }), responseTransformer: () => ({ provider: 'fake-door', capability: 'text-to-image', outputUrl: 'u', cost: 0.04 }),
        errorMapper: (status: number, body: string) => ({ category: 'unknown', userMessage: `HTTP ${status}: ${body}`, retryable: false }), ...over,
    });
    const req = { type: 'image', capability: 'text-to-image', prompt: 'a cat' } as never;
    const inRequest = async (token = 'tok') => {
        reqHeaders = new Headers({ authorization: `Bearer ${token}`, 'x-project-id': 'p9', 'x-app-event': encodeURIComponent(JSON.stringify({ sessionId: crypto.randomUUID(), adSessionId: null, adTurn: null, projectId: null, page: 'muybridge' })) });
    };
    const bridge = () => import('@/lib/studio-bridge/routing');
    const maker = (res: () => Response) => vi.stubGlobal('fetch', vi.fn(async () => res()));

    it('one bridge call → one row: capability + engine, X-Ray part, time, price', async () => {
        await inRequest();
        maker(() => new Response('{}'));
        await (await bridge()).executeManifest(manifest() as never, req, { FAKE_KEY: 'k' } as never);
        await until(() => table.size > 0);
        await new Promise((r) => setTimeout(r, 20));
        expect(rows()).toHaveLength(1);
        expect(rows()[0]).toMatchObject({ kind: 'ai-call', name: 'text to image · Model One · Fake', part: 'ai-hub', page: 'muybridge', project_id: 'p9', level: 'ok', status: null, cost: 0.04, user_id: ID.owner, code_path: 'src/lib/studio-bridge/routing.ts' });
        expect(rows()[0].ms).toEqual(expect.any(Number));
        expect(JSON.stringify(rows())).not.toContain('a cat'); // never the prompt
    });

    it('a failed call → one error row with the answer code, and the same error still reaches the caller', async () => {
        await inRequest();
        maker(() => new Response('no money', { status: 402 }));
        await expect((await bridge()).executeManifest(manifest() as never, req, { FAKE_KEY: 'k' } as never)).rejects.toThrow('HTTP 402: no money');
        await until(() => table.size > 0);
        expect(rows()).toHaveLength(1);
        expect(rows()[0]).toMatchObject({ level: 'error', status: 402, cost: null });
    });

    it('no header / not a request / not recorded → no row', async () => {
        maker(() => new Response('{}'));
        const b = await bridge();
        await b.executeManifest(manifest() as never, req, {} as never);
        reqHeaders = new Headers({ authorization: 'Bearer tok' });
        await b.executeManifest(manifest() as never, req, {} as never);
        mood = 'nobody';
        await inRequest();
        await b.executeManifest(manifest() as never, req, {} as never);
        await new Promise((r) => setTimeout(r, 40));
        expect(table.size).toBe(0);
        expect((await import('@/lib/app-events/server')).__held.size).toBe(0);
    });

    it('a long job: still running = no row; finished = one row; only the maker saying "failed" is an error', async () => {
        await inRequest();
        const { noteBridgeCall } = await import('@/lib/app-events/bridge-hook');
        const { ProviderJobFailedError } = await import('@/lib/studio-bridge/provider-job-failed');
        const poll = (run: () => Promise<{ done: boolean }>) => noteBridgeCall(manifest() as never, req, run, (o) => (o.done ? { cost: 1 } : null), 'poll');
        await poll(async () => ({ done: false }));
        await expect(poll(async () => { throw new Error('blip'); })).rejects.toThrow('blip');
        await expect(noteBridgeCall(manifest() as never, req, async () => { throw Object.assign(new Error('still going'), { name: 'JobStillRunningError' }); }, () => null)).rejects.toThrow();
        await new Promise((r) => setTimeout(r, 30));
        expect(table.size).toBe(0);
        await poll(async () => ({ done: true }));
        await until(() => table.size === 1);
        await expect(poll(async () => { throw new ProviderJobFailedError('refused'); })).rejects.toThrow('refused');
        await until(() => table.size === 2);
        expect(rows().map((r) => [r.level, r.cost, r.ms])).toEqual([['ok', 1, null], ['error', null, null]]);
    });

    it('cloud down → held on the server, sent on that person\'s next visit; a forged token\'s row is never theirs', async () => {
        const { __held } = await import('@/lib/app-events/server');
        mood = 'down';
        maker(() => new Response('{}'));
        const b = await bridge();
        await inRequest('earlier-token');
        await b.executeManifest(manifest() as never, req, {} as never);
        await until(() => __held.size === 1);
        await inRequest('forged');
        await b.executeManifest(manifest() as never, req, {} as never);
        await until(() => __held.size === 2);
        mood = 'owner';
        expect([...__held.values()].map((h) => h.token)).toEqual(['earlier-token', 'forged']);
        expect((await call()).status).toBe(200);
        expect(rows().map((r) => r.user_id)).toEqual([ID.owner]);
        expect([...__held.values()].map((h) => h.token)).toEqual(['forged']);
    });

    it('a row the server could not save is said out loud once by the browser', async () => {
        const { noteCloudRecordFailure } = await import('@/lib/cloud-retry');
        noteCloudRecordFailure('app-events', 'permission denied');
        const h = await host();
        await h.installAppEvents(ID.owner);
        await h.pollAppEventsStatus();
        await until(() => errorToast.mock.calls.length > 0);
        expect(errorToast).toHaveBeenCalledTimes(1);
    });

    it('every bridge send passes the one hook', () => {
        const src = readFileSync('src/lib/studio-bridge/routing.ts', 'utf8');
        expect(src.match(/noteBridgeCall\(manifest/g)).toHaveLength(3); // call · job sent · job polled
        expect(src.match(/return runManifest|runManifest\(manifest/g)).toHaveLength(1); // only through the hook
    });
});

describe('wiring', () => {
    it('every section\'s X-Ray part exists, and the app\'s pages are named', async () => {
        const { SECTIONS, SETTINGS_SECTION, sectionOf } = await import('@/lib/app-events/shape');
        const ids = new Set((JSON.parse(readFileSync('xray/systems.json', 'utf8')).systems as { id: string }[]).map((s) => s.id));
        for (const s of [...SECTIONS, SETTINGS_SECTION, sectionOf('/'), sectionOf('/x'), { part: 'ai-hub' }]) expect(ids.has(s.part), s.part).toBe(true);
        for (const d of readdirSync('src/app/(pipeline)', { withFileTypes: true }).filter((x) => x.isDirectory())) expect(sectionOf(`/${d.name}`).page, d.name).not.toBe('other');
    });
    it('mounted once, and every own /api call of a recorded person carries the header', () => {
        expect(readFileSync('src/app/Providers.tsx', 'utf8').match(/<AppEventsHost \/>/g)).toHaveLength(1);
        expect(readFileSync('src/lib/api-auth-fetch.ts', 'utf8')).toMatch(/headers\.set\(APP_EVENT_HEADER, from\)/);
    });
});

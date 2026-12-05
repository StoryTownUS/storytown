// @vitest-environment node
/* COST RECORDS NEVER VANISH (owner GO 2026-12-01, LOCKS.md): every AI call the providers billed reaches Settings → Usage.
   A usage row the cloud can't take is retried on a fresh connection, said out loud (record health), kept (server
   outbox + browser outbox), re-sent when the cloud is back — and never billed twice (the row's own id). */
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

type Row = { id: string; user_id: string; task: string };
const h = vi.hoisted(() => ({
    db: new Map<string, unknown>(),
    mode: 'up' as 'up' | 'down' | 'rls',
    inserts: [] as { id: string; fresh: boolean; who: 'server' | 'browser' }[],
}));

function fakeInsert(who: 'server' | 'browser', fresh: boolean) {
    return async (row: Row) => {
        h.inserts.push({ id: row.id, fresh, who });
        if (h.mode === 'down') return { error: { message: 'TypeError: fetch failed', code: '', details: 'ERR_HTTP2_INVALID_SESSION' } };
        if (h.mode === 'rls') return { error: { message: 'new row violates row-level security policy for table "usage_events"', code: '42501', details: '' } };
        if (h.db.has(row.id)) return { error: { message: 'duplicate key value violates unique constraint "usage_events_pkey"', code: '23505', details: '' } };
        h.db.set(row.id, row);
        return { error: null };
    };
}

vi.mock('@supabase/supabase-js', () => ({
    createClient: (_u: string, _k: string, opts?: { global?: { fetch?: unknown } }) => ({
        from: () => ({ insert: fakeInsert('server', !!opts?.global?.fetch) }),
    }),
}));
vi.mock('@/lib/supabase', () => ({ supabase: { from: () => ({ insert: fakeInsert('browser', false) }) } }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ Authorization: 'Bearer t' }) }));
vi.mock('@/hooks/use-app-toast', () => ({ appToast: { error: vi.fn() } }));

import { recordUsageToSupabase, retryWaitingUsage, waitingUsageRows, waitingUsageCountFor, __resetUsageOutbox } from '@/lib/usage-recorder';
import { cloudRecordHealth, __resetCloudRecordHealth, __resetCloudConnectionState } from '@/lib/cloud-retry';
import { pullWaitingUsage, flushUsageOutbox, __resetUsageOutboxBrowser } from '@/lib/usage-outbox';

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = `${b64({ alg: 'none' })}.${b64({ sub: 'user-1' })}.sig`;
const req = () => new NextRequest('http://localhost/api/x', { headers: { authorization: `Bearer ${TOKEN}` } });
const usage = { channel: 'image' as const, task: 'storyboard-image', provider: 'fal', estimatedCost: 0.04, latencyMs: 900 };
const usageHealth = () => cloudRecordHealth().find((r) => r.kind === 'usage');

beforeAll(async () => { await fetch('data:,pool'); }); // Node's shared pool exists (as on any live server) → cloudFetch(1) is real
beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon');
    h.db.clear(); h.inserts.length = 0; h.mode = 'up';
    __resetUsageOutbox(); __resetCloudRecordHealth(); __resetCloudConnectionState(); __resetUsageOutboxBrowser();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('COST RECORDS NEVER VANISH', () => {
    it('cloud unreachable → retried once on a FRESH connection → health says failing → row kept → re-sent once back, one row', async () => {
        h.mode = 'down';
        await recordUsageToSupabase(req(), usage);
        expect(h.inserts.map((i) => i.fresh)).toEqual([false, true]); // the second try is on a new connection
        expect(usageHealth()).toEqual(expect.objectContaining({ failing: 1 }));
        expect(usageHealth()?.lastError).toContain("can't reach the cloud");
        expect(waitingUsageRows('user-1')).toHaveLength(1);
        expect(waitingUsageRows('someone-else')).toHaveLength(0);
        expect(waitingUsageCountFor(req())).toBe(1);
        expect(h.db.size).toBe(0);

        h.mode = 'up';
        await expect(retryWaitingUsage()).resolves.toEqual({ saved: 1, left: 0 });
        expect(h.db.size).toBe(1);
        expect(usageHealth()?.failing).toBe(0);
        await retryWaitingUsage();
        expect(h.db.size).toBe(1);
        const saved = [...h.db.values()][0] as Row & { created_at: string; est_cost: number };
        expect(saved).toEqual(expect.objectContaining({ user_id: 'user-1', task: 'storyboard-image', est_cost: 0.04 }));
        expect(saved.created_at).toBeTruthy(); // lands at the call's real time
    });

    it('server and browser both re-send the same row → still ONE row (the row id is the primary key)', async () => {
        h.mode = 'down';
        await recordUsageToSupabase(req(), usage);
        const store = new Map<string, string>();
        vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true, rows: waitingUsageRows('user-1') }), { status: 200 })));
        h.mode = 'up';
        await pullWaitingUsage();
        await expect(flushUsageOutbox()).resolves.toEqual({ sent: 1, left: 0 });
        await retryWaitingUsage(); // the server's copy: refused as already saved = done
        expect(h.db.size).toBe(1);
        expect(h.inserts.filter((i) => i.who === 'browser')).toHaveLength(1);
        expect(waitingUsageRows('user-1')).toHaveLength(0);
        await pullWaitingUsage();
        await flushUsageOutbox();
        expect(h.db.size).toBe(1);
    });

    it('the browser keeps its copy while ITS insert fails too, and says so once', async () => {
        h.mode = 'down';
        await recordUsageToSupabase(req(), usage);
        const store = new Map<string, string>();
        vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true, rows: waitingUsageRows('user-1') }), { status: 200 })));
        await pullWaitingUsage();
        for (let i = 0; i < 4; i++) await flushUsageOutbox();
        expect(JSON.parse(store.get('storytown-usage-outbox') ?? '[]')).toHaveLength(1);
        const { appToast } = await import('@/hooks/use-app-toast');
        expect(appToast.error).toHaveBeenCalledTimes(1);
        expect((appToast.error as ReturnType<typeof vi.fn>).mock.calls[0][0]).toBe("Some costs aren't reaching Settings → Usage");
    });

    it('a real "no" from the cloud (RLS) is NOT retried, and is still loud', async () => {
        h.mode = 'rls';
        await recordUsageToSupabase(req(), usage);
        expect(h.inserts).toHaveLength(1);
        expect(usageHealth()?.failing).toBe(1);
        expect(usageHealth()?.lastError).toContain('refused');
        expect(console.error).toHaveBeenCalled();
        await retryWaitingUsage();
        expect(h.inserts).toHaveLength(1); // the server never hammers a "no"; the browser (fresh sign-in) may try
        expect(waitingUsageRows('user-1')).toHaveLength(1);
    });

    it('a full server outbox keeps the newest and says out loud how many it dropped', async () => {
        h.mode = 'down';
        for (let i = 0; i < 501; i++) await recordUsageToSupabase(req(), { ...usage, task: `t${i}` });
        const rows = waitingUsageRows('user-1');
        expect(rows).toHaveLength(500);
        expect(rows[0].task).toBe('t1');
        expect(rows[499].task).toBe('t500');
        expect(usageHealth()?.lastError).toContain('dropped');
    });

    it('usage-recorder.ts has no bare console.warn on a failure (every failure is noted loud)', () => {
        const src = fs.readFileSync(path.join(process.cwd(), 'src/lib/usage-recorder.ts'), 'utf8');
        expect(src).not.toMatch(/console\.warn/);
        expect(src).toMatch(/noteCloudRecordFailure\('usage'/);
        expect(src).toMatch(/withCloudRetry\(/);
    });
});

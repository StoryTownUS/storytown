/* LOCK — the AD record keeps the owner AND every guest account, always (owner 2026-12-01: "not all accounts, but just
   guest accounts … and my account"). Normal accounts keep the research switch. A guest = any row in guest_passes, on
   or off. "Could not reach the cloud" for the guest check is unknown (503), never "no". The SQL (035) and the app use
   the same rule. Until 035 runs, a guest's refused write is loud (record health), never dropped. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NextRequest } from 'next/server';
import { RECORDED_ACCOUNTS, RECORDED_BECAUSE } from '@/lib/assistant-director/recorded-accounts';
import { buildADSystemPromptParts } from '@/lib/assistant-director/ad-persona';

process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://x.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon';

let user: { id: string; email: string } = { id: 'u1', email: 'someone@example.test' };
let guest: 'yes' | 'no' | 'unreachable' = 'no';
let consent = false;
const rpc = vi.fn();
const upsert = vi.fn();
const unreachable = () => Object.assign(new TypeError('fetch failed'), { message: 'TypeError: fetch failed' });

vi.mock('@supabase/supabase-js', () => ({
    createClient: () => ({
        auth: { getUser: async () => ({ data: { user }, error: null }) },
        from: (table: string) => (table === 'ad_session_events' ? { upsert } : {
            select: () => ({ eq: () => ({ maybeSingle: async () => {
                if (table === 'guest_passes') {
                    if (guest === 'unreachable') return { data: null, error: unreachable() };
                    return { data: guest === 'yes' ? { user_id: user.id } : null, error: null };
                }
                return { data: { research_consent: consent }, error: null };
            } }) }),
        }),
        rpc,
    }),
}));

const status = async () => {
    const { GET } = await import('@/app/api/ad-record/route');
    return GET(new NextRequest('http://localhost/api/ad-record?status=1', { headers: { authorization: 'Bearer t' } }));
};

beforeEach(async () => {
    user = { id: 'u1', email: 'someone@example.test' };
    guest = 'no';
    consent = false;
    rpc.mockReset();
    rpc.mockResolvedValue({ data: true, error: null });
    upsert.mockReset();
    upsert.mockResolvedValue({ error: null });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    (await import('@/lib/cloud-retry')).__resetCloudRecordHealth();
});

describe('who is recorded: owner OR guest OR research switch', () => {
    it('owner → recording', async () => {
        user = { id: 'u-owner', email: RECORDED_ACCOUNTS[0] };
        expect(await (await status()).json()).toMatchObject({ recording: true, reason: 'research account' });
    });
    it('guest (research off) → recording', async () => {
        guest = 'yes';
        const { fullRecordFor } = await import('@/lib/assistant-director/ad-full-record-server');
        expect(await fullRecordFor('t')).toMatchObject({ on: true, why: 'guest' });
        expect(await (await status()).json()).toMatchObject({ recording: true, reason: 'guest account' });
    });
    it('normal account, research off → not recording', async () => {
        expect(await (await status()).json()).toMatchObject({ recording: false, reason: 'research switch is off' });
    });
    it('normal account, research on → recording', async () => {
        consent = true;
        expect(await (await status()).json()).toMatchObject({ recording: true, reason: 'research switch is on' });
    });
    it('the guest check cannot reach the cloud → 503 unknown, never "no"', async () => {
        guest = 'unreachable';
        const res = await status();
        expect(res.status).toBe(503);
        expect((await res.json()).recording).toBeNull();
    });
});

describe('until migration 035 runs, a guest\'s refused write is loud', () => {
    it('the model-call RPC answering false for a guest → record health failure naming 035', async () => {
        guest = 'yes';
        rpc.mockResolvedValue({ data: false, error: null });
        const { recordModelCallFull } = await import('@/lib/assistant-director/ad-full-record-server');
        const r = await recordModelCallFull('t', { system: buildADSystemPromptParts({ page: 'write', adDirective: '' }).texts, memory: '', messages: [{ role: 'user', content: 'Hi' }], sentMessages: [{ role: 'user', content: 'Hi' }], reply: 'x', usage: { provider: 'anthropic', model: 'm', inputTokens: 1, outputTokens: 1, cost: 0, finish: 'stop' }, jobId: '33333333-3333-4333-8333-333333333333', stepIndex: 0 } as never);
        expect(r.stored).toBe(false);
        expect(r.why).toMatch(/035_ad_record_guests\.sql/);
        const { cloudRecordHealth } = await import('@/lib/cloud-retry');
        expect(cloudRecordHealth().find((h) => h.kind === 'ad-model-calls')?.failing).toBeGreaterThan(0);
    });
    it('the events insert refused by row-level security for a guest → 500 naming 035', async () => {
        guest = 'yes';
        upsert.mockResolvedValue({ error: { message: 'new row violates row-level security policy for table "ad_session_events"' } });
        const { POST } = await import('@/app/api/ad-record/route');
        const res = await POST(new NextRequest('http://localhost/api/ad-record', {
            method: 'POST', headers: { authorization: 'Bearer t' },
            body: JSON.stringify({ events: [{ id: '11111111-1111-4111-8111-111111111111', sessionId: '22222222-2222-4222-8222-222222222222', seq: 1, at: '2026-12-01T00:00:00Z', kind: 'director-message', source: 'director-chat', payload: {} }] }),
        }));
        expect(res.status).toBe(500);
        expect((await res.json()).error).toMatch(/035_ad_record_guests\.sql/);
    });
});

describe('the SQL and the app use the same rule', () => {
    const sql = readFileSync(join(process.cwd(), 'supabase/migrations/035_ad_record_guests.sql'), 'utf8');
    const fn = sql.slice(sql.indexOf('FUNCTION public.ad_full_record_on'), sql.indexOf('$$;'));
    const app = readFileSync(join(process.cwd(), 'src/lib/assistant-director/ad-full-record-server.ts'), 'utf8');
    const CLAUSE: Record<(typeof RECORDED_BECAUSE)[number], { sql: RegExp; app: RegExp }> = {
        owner: { sql: /public\.ad_record_owner\(p_uid\)/, app: /isRecordedAccount\(email\)\) return \{ on: true, userId, email, why: 'owner' \}/ },
        guest: { sql: /OR EXISTS \(SELECT 1 FROM public\.guest_passes g WHERE g\.user_id = p_uid\)/, app: /from\('guest_passes'\)\.select\('user_id'\)\.eq\('user_id', userId\)/ },
        research: { sql: /OR EXISTS \(SELECT 1 FROM public\.user_tiers t WHERE t\.id = p_uid AND t\.research_consent\)/, app: /research_consent\) return \{ on: true, userId, email, why: 'research' \}/ },
    };
    it('one clause each, in both places — and nothing else in the SQL rule', () => {
        for (const why of RECORDED_BECAUSE) {
            expect(fn).toMatch(CLAUSE[why].sql);
            expect(app).toMatch(CLAUSE[why].app);
        }
        expect(fn.match(/\bOR\b/g)?.length).toBe(RECORDED_BECAUSE.length - 1);
        // a guest is a guest switched on or off: neither side reads `active`
        expect(fn).not.toMatch(/active/);
        expect(app).not.toMatch(/select\('[^']*active/);
    });
    it('same signature as 018, safe to run twice, a guest\'s record is not deleted by the research switch', () => {
        expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.ad_full_record_on\(p_uid uuid\)\s+RETURNS boolean/);
        expect(sql).not.toMatch(/CREATE TABLE|DROP FUNCTION|ALTER TABLE/);
        const del = sql.slice(sql.indexOf('FUNCTION public.delete_ad_full_record'));
        expect(del).toMatch(/public\.ad_record_owner\(p_uid\)\s+OR EXISTS \(SELECT 1 FROM public\.guest_passes g WHERE g\.user_id = p_uid\) THEN\s+RETURN 0/);
    });
});

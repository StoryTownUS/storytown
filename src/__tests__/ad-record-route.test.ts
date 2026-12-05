/* /api/ad-record: only recorded accounts, user id from the verified token, loud on failure. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { RECORDED_ACCOUNTS } from '@/lib/assistant-director/ad-full-record';

const upsert = vi.fn();
let authUser: { id: string; email: string } | null = null;
/** user_tiers.research_consent for the signed-in user (AD-O1c: the research switch also records the AD). */
let consent: boolean | null = null;

vi.mock('@supabase/supabase-js', () => ({
    createClient: () => ({
        auth: { getUser: async () => (authUser ? { data: { user: authUser }, error: null } : { data: { user: null }, error: new Error('bad') }) },
        from: (table: string) => (table === 'guest_passes' ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) } : table === 'user_tiers'
            ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: consent === null ? null : { research_consent: consent }, error: null }) }) }) }
            : { upsert }),
    }),
}));

process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://x.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon';

const ev = (over: Record<string, unknown> = {}) => ({
    id: '11111111-1111-4111-8111-111111111111', sessionId: '22222222-2222-4222-8222-222222222222',
    projectId: 'p1', seq: 1, at: '2026-10-17T20:00:00Z', kind: 'director-message', source: 'director-chat',
    payload: { text: 'hi' }, userId: 'someone-else', ...over,
});
const post = (events: unknown[], token = 'tok') => new NextRequest('http://localhost/api/ad-record', {
    method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ events }),
});

beforeEach(() => { upsert.mockReset(); upsert.mockResolvedValue({ error: null }); authUser = null; consent = null; });

describe('/api/ad-record', () => {
    it('refuses without a sign-in', async () => {
        const { POST } = await import('@/app/api/ad-record/route');
        const res = await POST(post([ev()]));
        expect(res.status).toBe(401);
    });

    it('stores nothing for an account that is not recorded', async () => {
        authUser = { id: 'u2', email: 'someone@example.com' };
        const { POST, GET } = await import('@/app/api/ad-record/route');
        const res = await POST(post([ev()]));
        expect(await res.json()).toMatchObject({ ok: true, stored: 0, recording: false });
        expect(upsert).not.toHaveBeenCalled();
        const st = await GET(new NextRequest('http://localhost/api/ad-record?status=1', { headers: { authorization: 'Bearer t' } }));
        expect(await st.json()).toMatchObject({ recording: false });
    });

    it('stores the research account\'s events with the user id from the token, never the body', async () => {
        authUser = { id: 'u-ale', email: RECORDED_ACCOUNTS[0].toUpperCase() };
        const { POST } = await import('@/app/api/ad-record/route');
        const res = await POST(post([ev()]));
        expect(await res.json()).toMatchObject({ ok: true, stored: 1 });
        const rows = upsert.mock.calls[0][0];
        expect(rows[0]).toMatchObject({ user_id: 'u-ale', session_id: '22222222-2222-4222-8222-222222222222', kind: 'director-message' });
        expect(JSON.stringify(rows)).not.toContain('someone-else');
        expect(upsert.mock.calls[0][1]).toMatchObject({ onConflict: 'id', ignoreDuplicates: true });
    });

    it('rejects a malformed event loudly', async () => {
        authUser = { id: 'u-ale', email: RECORDED_ACCOUNTS[0] };
        const { POST } = await import('@/app/api/ad-record/route');
        const res = await POST(post([ev({ kind: 'made-up' })]));
        expect(res.status).toBe(400);
        expect((await res.json()).error).toMatch(/bad kind/);
    });

    it('says plainly when the table is not set up yet', async () => {
        authUser = { id: 'u-ale', email: RECORDED_ACCOUNTS[0] };
        upsert.mockResolvedValue({ error: { message: "Could not find the table 'public.ad_session_events' in the schema cache" } });
        const { POST } = await import('@/app/api/ad-record/route');
        const res = await POST(post([ev()]));
        expect(res.status).toBe(500);
        expect((await res.json()).error).toMatch(/not set up.*005_ad_session_events\.sql/);
    });

    // AD-O1c: the research switch on Settings → Plan also records the AD conversation. The SERVER reads it.
    it('research switch OFF → a user\'s chat is not stored (numbers only)', async () => {
        authUser = { id: 'u2', email: 'someone@example.com' };
        consent = false;
        const { POST, GET } = await import('@/app/api/ad-record/route');
        expect(await (await POST(post([ev()]))).json()).toMatchObject({ stored: 0, recording: false });
        expect(upsert).not.toHaveBeenCalled();
        const st = await (await GET(new NextRequest('http://localhost/api/ad-record?status=1', { headers: { authorization: 'Bearer t' } }))).json();
        expect(st).toMatchObject({ recording: false, reason: 'research switch is off' });
    });

    it('research switch ON → the user\'s chat is stored under their own id', async () => {
        authUser = { id: 'u2', email: 'someone@example.com' };
        consent = true;
        const { POST, GET } = await import('@/app/api/ad-record/route');
        expect(await (await POST(post([ev()]))).json()).toMatchObject({ ok: true, stored: 1 });
        expect(upsert.mock.calls[0][0][0]).toMatchObject({ user_id: 'u2' });
        const st = await (await GET(new NextRequest('http://localhost/api/ad-record?status=1', { headers: { authorization: 'Bearer t' } }))).json();
        expect(st).toMatchObject({ recording: true, reason: 'research switch is on' });
    });

    it('the browser cannot turn recording on: a body flag is ignored', async () => {
        authUser = { id: 'u2', email: 'someone@example.com' };
        consent = false;
        const { POST } = await import('@/app/api/ad-record/route');
        const req = new NextRequest('http://localhost/api/ad-record', {
            method: 'POST', headers: { authorization: 'Bearer tok' }, body: JSON.stringify({ events: [ev()], recording: true, researchConsent: true }),
        });
        expect(await (await POST(req)).json()).toMatchObject({ stored: 0, recording: false });
        expect(upsert).not.toHaveBeenCalled();
    });

    it('scrubs a key out of a chat event before saving it', async () => {
        authUser = { id: 'u-ale', email: RECORDED_ACCOUNTS[0] };
        const { POST } = await import('@/app/api/ad-record/route');
        const fake = 'sk-ant-api03-' + 'A'.repeat(40);
        await POST(post([ev({ payload: { text: `my key is ${fake} ok`, apiKey: 'whatever-value-123' } })]));
        const saved = JSON.stringify(upsert.mock.calls[0][0]);
        expect(saved).not.toContain(fake);
        expect(saved).not.toContain('whatever-value-123');
        expect(saved).toContain('my key is');
    });
});

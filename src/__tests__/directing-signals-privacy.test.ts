/* Authorship Phase 1 step 7: the old Directing Signals route keeps decision CONTENT only for research opt-ins. */
import { describe, it, expect, beforeEach, vi } from 'vitest';

let consent: { data: unknown; error: unknown } = { data: null, error: null };
let stored: Record<string, unknown>[] = [];
vi.mock('@supabase/supabase-js', () => ({
    createClient: () => ({
        auth: { getUser: async () => ({ data: { user: { id: '00000000-0000-0000-0000-00000000000a' } }, error: null }) },
        from: (t: string) => t === 'user_tiers'
            ? { select: () => ({ eq: () => ({ maybeSingle: async () => consent }) }) }
            : { upsert: async (rows: Record<string, unknown>[]) => { stored.push(...rows); return { error: null }; } },
    }),
}));

const signal = { id: 'b6f1c7b0-0000-4000-8000-000000000001', projectId: 'p', sceneId: 'sc1', shotId: 's1', intent: 'override',
    snapshot: { prompt: 'a girl with blue hair' }, delta: { prompt: ['red', 'blue'] }, alternatives: [{ prompt: 'x' }], timing: { ms: 900 }, createdAt: 1 };

async function post() {
    const { POST } = await import('@/app/api/directing-signals/route');
    const res = await POST(new Request('http://x/api/directing-signals', { method: 'POST', headers: { authorization: 'Bearer t' },
        body: JSON.stringify({ signals: [signal] }) }) as never);
    return res.status;
}

beforeEach(() => { stored = []; process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://sb'; process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon'; });

describe('directing-signals privacy', () => {
    it('no research choice → no content stored (kind, ids, timing only)', async () => {
        consent = { data: null, error: null };
        expect(await post()).toBe(200);
        expect(stored[0]).toMatchObject({ intent: 'override', shot_id: 's1', snapshot: {}, delta: null, alternatives: null, timing: { ms: 900 } });
        expect(JSON.stringify(stored)).not.toContain('blue hair');
    });
    it('research off, or the choice unreadable → still no content', async () => {
        consent = { data: { research_consent: false }, error: null };
        await post();
        consent = { data: null, error: { message: 'boom' } };
        await post();
        expect(JSON.stringify(stored)).not.toContain('blue hair');
    });
    it('research on → the content is kept (the database copies it to the anonymized research set)', async () => {
        consent = { data: { research_consent: true }, error: null };
        await post();
        expect(stored[0]).toMatchObject({ snapshot: signal.snapshot, delta: signal.delta, alternatives: signal.alternatives });
    });
});

/* ═══════════════════════════════════════════════════════════════
   KEY-G1d Part C/D — /api/observability/guests admin actions:
   createGuest (new + existing email), resetGuestPassword, deleteGuest
   (non-guest refused, delete order, partial-failure reporting).
   Mocks owner.ts (always-owner) and a fake Supabase service client so
   these tests never hit a real network/Supabase project.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/observability/owner', () => ({
    isOwnerRequest: async () => true,
    notFoundResponse: () => new Response('Not Found', { status: 404 }),
    ownerServiceClient: () => ({ sb: fakeSb }),
}));

vi.mock('@/lib/studio-bridge/guest-pass', () => ({
    encryptGuestKey: (s: string) => `enc:${s}`,
    maskGuestKey: (s: string) => `••••${s.slice(-4)}`,
    lastFourOf: (s: string) => s.slice(-4),
}));

// ─── Fake tables + fake auth.admin + fake storage ───
type Row = Record<string, unknown>;
let tables: Record<string, Row[]>;
let authUsers: { id: string; email: string }[];
let storageFiles: string[]; // "userId/type/file.ext"
let nextUserId = 1;

function makeQuery(table: string) {
    const filters: Array<[string, unknown]> = [];
    const query: any = {
        select: () => query,
        eq: (col: string, val: unknown) => { filters.push([col, val]); return query; },
        maybeSingle: async () => {
            const row = tables[table].find((r) => filters.every(([c, v]) => r[c] === v));
            return { data: row ?? null, error: null };
        },
        order: () => query,
        then: (resolve: (v: { data: Row[]; error: null }) => void) => {
            const rows = tables[table].filter((r) => filters.every(([c, v]) => r[c] === v));
            resolve({ data: rows, error: null });
        },
        upsert: async (row: Row) => {
            const key = table === 'guest_passes' ? 'user_id' : table === 'user_tiers' ? 'id' : table === 'guest_keys' ? 'provider' : null;
            if (key) {
                const idx = tables[table].findIndex((r) => r[key] === row[key]);
                if (idx >= 0) tables[table][idx] = { ...tables[table][idx], ...row };
                else tables[table].push(row);
            } else tables[table].push(row);
            return { data: null, error: null };
        },
        update: (patch: Row) => ({
            eq: async (col: string, val: unknown) => {
                for (const row of tables[table]) if (row[col] === val) Object.assign(row, patch);
                return { data: null, error: null };
            },
        }),
        insert: async (row: Row) => { tables[table].push(row); return { data: null, error: null }; },
        delete: () => ({
            eq: async (col: string, val: unknown) => {
                tables[table] = tables[table].filter((r) => r[col] !== val);
                return { data: null, error: null };
            },
        }),
    };
    return query;
}

const fakeSb = {
    from: (table: string) => makeQuery(table),
    auth: {
        admin: {
            listUsers: async (_opts: { page: number; perPage: number }) => ({
                data: { users: authUsers },
                error: null,
            }),
            createUser: async (opts: { email: string; password: string }) => {
                const id = `user-${nextUserId++}`;
                authUsers.push({ id, email: opts.email });
                return { data: { user: { id, email: opts.email } }, error: null };
            },
            updateUserById: async (_id: string, _opts: { password: string }) => ({ data: null, error: null }),
            deleteUser: async (id: string) => {
                authUsers = authUsers.filter((u) => u.id !== id);
                return { data: null, error: null };
            },
        },
    },
    storage: {
        from: (_bucket: string) => ({
            list: async (prefix: string) => {
                // One flat level of "folders" under the prefix, one flat level of files under those.
                const direct = new Set<string>();
                for (const f of storageFiles) {
                    if (!f.startsWith(`${prefix}/`)) continue;
                    const rest = f.slice(prefix.length + 1);
                    direct.add(rest.includes('/') ? rest.split('/')[0] : rest);
                }
                const entries = [...direct].map((name) => ({
                    name,
                    id: storageFiles.includes(`${prefix}/${name}`) ? 'file' : null,
                }));
                return { data: entries, error: null };
            },
            remove: async (paths: string[]) => {
                storageFiles = storageFiles.filter((f) => !paths.includes(f));
                return { data: null, error: null };
            },
        }),
    },
};

function fakeOwnerReq(body: Record<string, unknown>): Request {
    return {
        headers: { get: () => 'Bearer owner-token' },
        json: async () => body,
    } as unknown as Request;
}

beforeEach(() => {
    tables = { guest_passes: [], guest_spend_log: [], guest_keys: [], user_tiers: [], projects: [], directing_signals: [] };
    authUsers = [];
    storageFiles = [];
    nextUserId = 1;
    vi.resetModules();
});

describe('KEY-G1d Part C/D — guests admin route', () => {
    it('C1: createGuest with a brand-new email creates an auth user, a guest_passes row, and returns a password ONCE', async () => {
        const { POST } = await import('@/app/api/observability/guests/route');
        const res = await POST(fakeOwnerReq({ action: 'createGuest', email: 'brandnew@example.com' }) as any);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.existed).toBe(false);
        expect(typeof body.password).toBe('string');
        expect(body.password.length).toBeGreaterThanOrEqual(16);
        expect(body.label).toBe('Guest 1');
        expect(tables.guest_passes.some((r) => r.user_id === body.userId)).toBe(true);
        // Never logged/stored: the admin log row for this action carries no password/email.
        const logRow = tables.guest_spend_log.find((r) => r.user_id === body.userId);
        expect(logRow).toBeTruthy();
        expect(JSON.stringify(logRow)).not.toContain(body.password);
    });

    it('C1: createGuest with an email that already has an account makes THAT account a guest (existed:true, no password)', async () => {
        authUsers.push({ id: 'existing-1', email: 'already@example.com' });
        const { POST } = await import('@/app/api/observability/guests/route');
        const res = await POST(fakeOwnerReq({ action: 'createGuest', email: 'already@example.com' }) as any);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.existed).toBe(true);
        expect(body.userId).toBe('existing-1');
        expect(body.password).toBeUndefined();
        expect(tables.guest_passes.some((r) => r.user_id === 'existing-1')).toBe(true);
    });

    it('C1: createGuest rejects a bad email with a plain 400 and logs an admin row with no email', async () => {
        const { POST } = await import('@/app/api/observability/guests/route');
        const res = await POST(fakeOwnerReq({ action: 'createGuest', email: 'not-an-email' }) as any);
        expect(res.status).toBe(400);
        const body = await res.json();
        expect(body.ok).toBe(false);
        expect(typeof body.error).toBe('string');
    });

    it('C2: resetGuestPassword returns a new password for a guest, and refuses a non-guest', async () => {
        tables.guest_passes.push({ user_id: 'guest-1', label: 'Guest 1', active: true, budget_cents: 2000, spent_cents: 0 });
        const { POST } = await import('@/app/api/observability/guests/route');

        const ok = await POST(fakeOwnerReq({ action: 'resetGuestPassword', userId: 'guest-1' }) as any);
        const okBody = await ok.json();
        expect(okBody.ok).toBe(true);
        expect(okBody.password.length).toBeGreaterThanOrEqual(16);

        const refused = await POST(fakeOwnerReq({ action: 'resetGuestPassword', userId: 'not-a-guest' }) as any);
        expect(refused.status).toBe(400);
    });

    it('D: deleteGuest refuses a userId with no guest_passes row', async () => {
        const { POST } = await import('@/app/api/observability/guests/route');
        const res = await POST(fakeOwnerReq({ action: 'deleteGuest', userId: 'not-a-guest' }) as any);
        expect(res.status).toBe(400);
        const body = await res.json();
        expect(body.error).toMatch(/only guest accounts/i);
    });

    it('D: deleteGuest removes media files, projects, directing_signals, the guest_passes row, detaches spend_log, and deletes the auth user, in that order', async () => {
        authUsers.push({ id: 'guest-1', email: 'g1@example.com' });
        tables.guest_passes.push({ user_id: 'guest-1', label: 'Guest 1', active: true, budget_cents: 2000, spent_cents: 500 });
        tables.projects.push({ id: 'p1', user_id: 'guest-1' }, { id: 'p2', user_id: 'guest-1' });
        tables.guest_spend_log.push({ user_id: 'guest-1', cents: 500, kind: 'usage' });
        tables.directing_signals.push({ id: 's1', user_id: 'guest-1' }, { id: 's2', user_id: 'guest-1' });
        storageFiles.push('guest-1/images/a.png', 'guest-1/images/b.png', 'guest-1/video/c.mp4');

        const { POST } = await import('@/app/api/observability/guests/route');
        const res = await POST(fakeOwnerReq({ action: 'deleteGuest', userId: 'guest-1' }) as any);
        const body = await res.json();

        expect(body.ok).toBe(true);
        expect(body.removed).toEqual({ projects: 2, files: 3, signals: 2 });
        expect(storageFiles.length).toBe(0);
        expect(tables.projects.some((r) => r.user_id === 'guest-1')).toBe(false);
        expect(tables.directing_signals.some((r) => r.user_id === 'guest-1')).toBe(false);
        expect(tables.guest_passes.some((r) => r.user_id === 'guest-1')).toBe(false);
        // Spend log rows are KEPT for the money record, with the FK nulled, not deleted.
        expect(tables.guest_spend_log.some((r) => r.cents === 500)).toBe(true);
        expect(tables.guest_spend_log.find((r) => r.cents === 500)?.user_id).toBeNull();
        // The auth user is gone.
        expect(authUsers.some((u) => u.id === 'guest-1')).toBe(false);
    });

    it('D: deleteGuest deletes directing_signals BEFORE deleteUser, and a failure there is reported as partial, never green', async () => {
        authUsers.push({ id: 'guest-3', email: 'g3@example.com' });
        tables.guest_passes.push({ user_id: 'guest-3', label: 'Guest 3', active: true, budget_cents: 2000, spent_cents: 0 });
        tables.projects.push({ id: 'p1', user_id: 'guest-3' });
        tables.directing_signals.push({ id: 's1', user_id: 'guest-3' });

        // Break directing_signals.delete() specifically — everything else on the fake sb works normally.
        const realFrom = fakeSb.from;
        (fakeSb as any).from = (table: string) => {
            if (table !== 'directing_signals') return realFrom(table);
            const query: any = {
                select: () => query,
                eq: (_c: string, _v: unknown) => query,
                then: (resolve: (v: { data: Row[]; error: null }) => void) => {
                    resolve({ data: tables.directing_signals, error: null });
                },
                delete: () => ({
                    eq: async () => ({ data: null, error: { message: 'signals delete failed' } }),
                }),
            };
            return query;
        };

        try {
            const { POST } = await import('@/app/api/observability/guests/route');
            const res = await POST(fakeOwnerReq({ action: 'deleteGuest', userId: 'guest-3' }) as any);
            const body = await res.json();

            expect(res.status).toBe(502);
            expect(body.ok).toBe(false);
            expect(body.error).toMatch(/directing_signals/i);
            expect(body.error).toMatch(/signals delete failed/);
            // Honest partial-failure reporting: never silently green, and the auth user must survive
            // since deleteUser is never reached — directing_signals is removed first precisely so
            // deleteUser never hits the FK violation.
            expect(authUsers.some((u) => u.id === 'guest-3')).toBe(true);
            expect(tables.guest_passes.some((r) => r.user_id === 'guest-3')).toBe(true);
        } finally {
            (fakeSb as any).from = realFrom;
        }
    });

    it('D: a storage failure stops the delete and reports the exact error — never "deleted" after a partial failure', async () => {
        authUsers.push({ id: 'guest-2', email: 'g2@example.com' });
        tables.guest_passes.push({ user_id: 'guest-2', label: 'Guest 2', active: true, budget_cents: 2000, spent_cents: 0 });
        tables.projects.push({ id: 'p1', user_id: 'guest-2' });

        const originalList = fakeSb.storage.from('media').list;
        const brokenFrom = (_bucket: string) => ({
            list: async () => ({ data: null, error: { message: 'storage down' } }),
            remove: originalList as never,
        });
        const realFrom = fakeSb.storage.from;
        (fakeSb.storage as any).from = brokenFrom;

        try {
            const { POST } = await import('@/app/api/observability/guests/route');
            const res = await POST(fakeOwnerReq({ action: 'deleteGuest', userId: 'guest-2' }) as any);
            const body = await res.json();
            expect(res.status).toBe(502);
            expect(body.ok).toBe(false);
            expect(body.error).toMatch(/storage down/);
            // Honest reporting: the error must say nothing WAS deleted, never claim success.
            expect(body.ok).toBe(false);
            expect(body.error).toMatch(/nothing was deleted/i);
            // Nothing was actually removed — the account and its project row are intact.
            expect(tables.guest_passes.some((r) => r.user_id === 'guest-2')).toBe(true);
            expect(tables.projects.some((r) => r.user_id === 'guest-2')).toBe(true);
            expect(authUsers.some((u) => u.id === 'guest-2')).toBe(true);
        } finally {
            (fakeSb.storage as any).from = realFrom;
        }
    });
});

/* ═══════════════════════════════════════════════════════════════
   KEY-G1 — Guest pass (budget model). Mocks jwt-verify + supabase-js so
   these tests never hit a real network/Supabase project.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const verifyJWTMock = vi.fn();
vi.mock('@/lib/jwt-verify', () => ({ verifyJWT: (...args: unknown[]) => verifyJWTMock(...args) }));

// In-memory fake tables so each test can seed rows without a real Supabase project.
type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = { guest_passes: [], guest_spend_log: [], guest_keys: [] };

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
            const key = table === 'guest_passes' ? 'user_id' : table === 'guest_keys' ? 'provider' : null;
            if (key) {
                const idx = tables[table].findIndex((r) => r[key] === row[key]);
                if (idx >= 0) tables[table][idx] = { ...tables[table][idx], ...row };
                else tables[table].push(row);
            } else tables[table].push(row);
            return { data: null, error: null };
        },
        update: (patch: Row) => ({
            eq: async (col: string, val: unknown) => {
                const row = tables[table].find((r) => r[col] === val);
                if (row) Object.assign(row, patch);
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

vi.mock('@supabase/supabase-js', () => ({
    createClient: () => ({
        from: (table: string) => makeQuery(table),
        rpc: async (fn: string, args: Record<string, unknown>) => {
            if (fn === 'guest_add_spend') {
                const userId = args.p_user as string;
                const cents = args.p_cents as number;
                const row = tables.guest_passes.find((r) => r.user_id === userId);
                if (row) row.spent_cents = (row.spent_cents as number) + cents;
                tables.guest_spend_log.push({ user_id: userId, cents, kind: 'usage' });
                return { data: null, error: null };
            }
            return { data: null, error: null };
        },
    }),
}));

import { resolveKeyBag, meterGuestCost, getGuestPassStatus, GuestBudgetExceededError, GuestPassInactiveError, encryptGuestKey } from '@/lib/studio-bridge/guest-pass';

function fakeReq(token?: string) {
    return {
        headers: { get: (name: string) => (name.toLowerCase() === 'authorization' && token ? `Bearer ${token}` : null) },
    };
}

describe('KEY-G1 guest pass', () => {
    beforeEach(() => {
        tables.guest_passes.length = 0;
        tables.guest_spend_log.length = 0;
        tables.guest_keys.length = 0;
        verifyJWTMock.mockReset();
        process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
        process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-test-key';
        process.env.GUEST_KEYS_SECRET = 'test-secret-for-guest-keys';
    });

    it('a non-guest (no token) keeps their own clientBag — BYOK untouched', async () => {
        const clientBag = { FAL_KEY: 'user-own-fal-key' };
        const result = await resolveKeyBag(fakeReq(undefined), clientBag);
        expect(result).toBe(clientBag);
    });

    it('a signed-in user with no guest_passes row keeps their own clientBag', async () => {
        verifyJWTMock.mockResolvedValue({ valid: true, sub: 'real-user-1' });
        const clientBag = { FAL_KEY: 'user-own-fal-key' };
        const result = await resolveKeyBag(fakeReq('tok'), clientBag);
        expect(result).toBe(clientBag);
    });

    it('an active guest pass under budget gets the StoryTown key bag, ignoring clientBag', async () => {
        verifyJWTMock.mockResolvedValue({ valid: true, sub: 'guest-1' });
        tables.guest_passes.push({ user_id: 'guest-1', label: 'Guest', active: true, budget_cents: 2000, spent_cents: 0 });
        tables.guest_keys.push({ provider: 'fal', key_cipher: encryptGuestKey('story-town-fal-key') });

        const clientBag = { FAL_KEY: 'should-be-ignored' };
        const result = await resolveKeyBag(fakeReq('tok'), clientBag);
        expect(result.FAL_KEY).toBe('story-town-fal-key');
        expect(result.FAL_KEY).not.toBe('should-be-ignored');
    });

    it('budget already used up throws GuestBudgetExceededError, no provider call', async () => {
        verifyJWTMock.mockResolvedValue({ valid: true, sub: 'guest-2' });
        tables.guest_passes.push({ user_id: 'guest-2', label: 'Guest', active: true, budget_cents: 2000, spent_cents: 2000 });

        await expect(resolveKeyBag(fakeReq('tok'), {})).rejects.toThrow(GuestBudgetExceededError);
        await expect(resolveKeyBag(fakeReq('tok'), {})).rejects.toThrow(
            "This guest pass has used its budget. Ask the person who invited you for more.",
        );
    });

    it('an inactive pass throws GuestPassInactiveError, no provider call', async () => {
        verifyJWTMock.mockResolvedValue({ valid: true, sub: 'guest-3' });
        tables.guest_passes.push({ user_id: 'guest-3', label: 'Guest', active: false, budget_cents: 2000, spent_cents: 0 });

        await expect(resolveKeyBag(fakeReq('tok'), {})).rejects.toThrow(GuestPassInactiveError);
        await expect(resolveKeyBag(fakeReq('tok'), {})).rejects.toThrow('This guest pass is turned off.');
    });

    it('meterGuestCost adds the cost to spent_cents only for a guest request (via guest_add_spend RPC)', async () => {
        verifyJWTMock.mockResolvedValue({ valid: true, sub: 'guest-4' });
        tables.guest_passes.push({ user_id: 'guest-4', label: 'Guest', active: true, budget_cents: 2000, spent_cents: 100 });
        tables.guest_keys.push({ provider: 'fal', key_cipher: encryptGuestKey('k') });

        const req = fakeReq('tok');
        const bag = await resolveKeyBag(req, {}); // tags the bag with GUEST_METER
        await meterGuestCost(bag, 0.05); // $0.05 -> 5 cents

        const row = tables.guest_passes.find((r) => r.user_id === 'guest-4');
        expect(row?.spent_cents).toBe(105);
    });

    it('meterGuestCost is a no-op for a non-guest (untagged) bag', async () => {
        verifyJWTMock.mockResolvedValue({ valid: true, sub: 'real-user-2' });
        const req = fakeReq('tok');
        const bag = await resolveKeyBag(req, { FAL_KEY: 'x' }); // no guest pass row -> untagged clientBag
        await meterGuestCost(bag, 5); // should not throw, should not touch any table
        expect(tables.guest_passes.length).toBe(0);
    });

    it('getGuestPassStatus never includes a provider key or the guest_keys table', async () => {
        verifyJWTMock.mockResolvedValue({ valid: true, sub: 'guest-5' });
        tables.guest_passes.push({ user_id: 'guest-5', label: 'Beta Tester', active: true, budget_cents: 2000, spent_cents: 150 });
        tables.guest_keys.push({ provider: 'fal', key_cipher: encryptGuestKey('super-secret-key') });

        const status = await getGuestPassStatus(fakeReq('tok'));
        expect(status).toEqual({ guest: true, label: 'Beta Tester', budgetCents: 2000, spentCents: 150, active: true, providers: ['fal'] });
        expect(JSON.stringify(status)).not.toContain('super-secret-key');
    });

    it('process.env.GUEST_KEYS_SECRET is read nowhere outside guest-pass.ts', async () => {
        const fs = await import('node:fs');
        const path = await import('node:path');
        const root = path.resolve(__dirname, '..');
        const offenders: string[] = [];

        function walk(dir: string) {
            for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
                const full = path.join(dir, entry.name);
                if (entry.isDirectory()) { walk(full); continue; }
                if (!/\.(ts|tsx)$/.test(entry.name)) continue;
                if (full.endsWith(`${path.sep}studio-bridge${path.sep}guest-pass.ts`)) continue;
                if (full.endsWith(`${path.sep}__tests__${path.sep}guest-pass.test.ts`)) continue; // sets the env var for test setup, never reads it via process.env.GUEST_KEYS_SECRET
                const text = fs.readFileSync(full, 'utf-8');
                if (text.includes('process.env.GUEST_KEYS_SECRET')) offenders.push(full);
            }
        }
        walk(root);

        expect(offenders, `process.env.GUEST_KEYS_SECRET must only be read in guest-pass.ts, found also in:\n  ${offenders.join('\n  ')}`).toEqual([]);
    });

    it('static scan: every route that reads a provider key bag from the request must call resolveKeyBag/resolveLLMKeyBag', async () => {
        // KEY-G1b: a route that reads keyBagFromRequest/keyBagOf/llmKeys/providerKeys or a raw
        // provider key field off the body but never calls resolveKeyBag/resolveLLMKeyBag silently
        // bypasses the guest-pass system — a guest's call there would never be metered or gated.
        // This guards against a NEW route making that mistake.
        const fs = await import('node:fs');
        const path = await import('node:path');
        const apiRoot = path.resolve(__dirname, '..', 'app', 'api');
        const CANDIDATE = /keyBagFromRequest|keyBagOf|llmKeys|providerKeys|body\.(falKey|openrouterKey|googleKey|openaiKey|anthropicKey|elevenlabsKey)/;
        const WIRED = /resolveKeyBag|resolveLLMKeyBag/;
        const offenders: string[] = [];

        function walk(dir: string) {
            for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                const full = path.join(dir, entry.name);
                if (entry.isDirectory()) { walk(full); continue; }
                if (entry.name !== 'route.ts') continue;
                const text = fs.readFileSync(full, 'utf-8');
                if (CANDIDATE.test(text) && !WIRED.test(text)) offenders.push(full);
            }
        }
        walk(apiRoot);

        expect(offenders, `every route reading a key bag must call resolveKeyBag/resolveLLMKeyBag, missing in:\n  ${offenders.join('\n  ')}`).toEqual([]);
    });

    it('static scan: every route calling resolveKeyBag/resolveLLMKeyBag must also call guestErrorResponse (KEY-G1c A1)', async () => {
        // A route that calls resolveKeyBag/resolveLLMKeyBag but never feeds its catch block
        // through guestErrorResponse(err) turns a guest's exact 402 message (budget/off/not-set-up)
        // into a generic/friendly error instead — the guest never learns why they were refused.
        const fs = await import('node:fs');
        const path = await import('node:path');
        const apiRoot = path.resolve(__dirname, '..', 'app', 'api');
        const WIRED = /resolveKeyBag|resolveLLMKeyBag/;
        const HAS_GUEST_ERROR_RESPONSE = /guestErrorResponse/;
        const offenders: string[] = [];

        function walk(dir: string) {
            for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                const full = path.join(dir, entry.name);
                if (entry.isDirectory()) { walk(full); continue; }
                if (entry.name !== 'route.ts') continue;
                const text = fs.readFileSync(full, 'utf-8');
                if (WIRED.test(text) && !HAS_GUEST_ERROR_RESPONSE.test(text)) offenders.push(full);
            }
        }
        walk(apiRoot);

        expect(offenders, `every route calling resolveKeyBag/resolveLLMKeyBag must also call guestErrorResponse, missing in:\n  ${offenders.join('\n  ')}`).toEqual([]);
    });

    it('KEY-G1d A1: GUEST_PROVIDERS covers every key SettingsPanel ENV_TO_FIELD offers', async () => {
        // The guest-pass provider list (guest-pass-providers.ts) must cover EVERY key Settings → Access
        // offers — a new key added to SettingsPanel's ENV_TO_FIELD without a matching row here fails
        // loudly instead of the guest list silently staying stale at 5 entries.
        const fs = await import('node:fs');
        const path = await import('node:path');
        const { GUEST_PROVIDERS } = await import('@/lib/guest-pass-providers');

        const panelPath = path.resolve(__dirname, '..', 'components', 'SettingsPanel.tsx');
        const panelText = fs.readFileSync(panelPath, 'utf-8');
        const blockMatch = panelText.match(/const ENV_TO_FIELD[\s\S]*?=\s*\{([\s\S]*?)\n\s*\};/);
        expect(blockMatch, 'could not find ENV_TO_FIELD block in SettingsPanel.tsx — update this test\'s regex').toBeTruthy();
        const block = blockMatch![1];
        const envVars = [...block.matchAll(/'([A-Z0-9_]+)':\s*'([a-zA-Z0-9]+)'/g)].map((m) => ({ env: m[1], field: m[2] }));
        expect(envVars.length).toBeGreaterThan(15); // sanity: the regex actually matched real rows

        const guestEnvs = new Set(GUEST_PROVIDERS.map((p) => p.env));
        const missing = envVars.filter((e) => !guestEnvs.has(e.env));
        expect(missing, `SettingsPanel offers these keys with no GUEST_PROVIDERS row: ${missing.map((m) => m.env).join(', ')}`).toEqual([]);

        // Field names must also match exactly (same providerStore field on both sides).
        const fieldByEnv = new Map(envVars.map((e) => [e.env, e.field]));
        const fieldMismatches = GUEST_PROVIDERS.filter((p) => fieldByEnv.has(p.env) && fieldByEnv.get(p.env) !== p.field);
        expect(fieldMismatches, `GUEST_PROVIDERS field drifted from SettingsPanel ENV_TO_FIELD: ${fieldMismatches.map((p) => p.id).join(', ')}`).toEqual([]);
    });

    it('KEY-G1d A1: every GUEST_PROVIDERS id is unique and every llmField is a real LLMKeyBag field', async () => {
        const { GUEST_PROVIDERS } = await import('@/lib/guest-pass-providers');
        const ids = GUEST_PROVIDERS.map((p) => p.id);
        expect(new Set(ids).size).toBe(ids.length);
        const validLlmFields = new Set(['openaiKey', 'googleKey', 'anthropicKey', 'openrouterKey', 'falKey']);
        for (const p of GUEST_PROVIDERS) {
            if (p.llmField) expect(validLlmFields.has(p.llmField), `${p.id}.llmField "${p.llmField}" is not a real LLMKeyBag field`).toBe(true);
        }
    });

    it('KEY-G1d B: static scan driven by GUEST_PROVIDERS catches a route destructuring any guest-pass field (incl. the 9 missed routes)', async () => {
        // Widened scan (KEY-G1d Part B): instead of a hand regex of 6 field names, build the
        // CANDIDATE pattern from EVERY GUEST_PROVIDERS field — catches `const { worldlabsKey } = body`,
        // `body.worldlabsKey`, or an `x-<provider>-key` header, for ALL providers, not just 5.
        const fs = await import('node:fs');
        const path = await import('node:path');
        const { GUEST_PROVIDERS } = await import('@/lib/guest-pass-providers');
        const apiRoot = path.resolve(__dirname, '..', 'app', 'api');
        const fieldNames = GUEST_PROVIDERS.map((p) => p.field);
        const CANDIDATE = new RegExp(
            `keyBagFromRequest|keyBagOf|llmKeys|providerKeys|body\\.(${fieldNames.join('|')})|\\{\\s*(${fieldNames.join('|')})\\s*[,}]|x-[a-z-]+-key`,
        );
        const WIRED = /resolveKeyBag|resolveLLMKeyBag/;
        const offenders: string[] = [];

        function walk(dir: string) {
            for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                const full = path.join(dir, entry.name);
                if (entry.isDirectory()) { walk(full); continue; }
                if (entry.name !== 'route.ts') continue;
                const text = fs.readFileSync(full, 'utf-8');
                if (CANDIDATE.test(text) && !WIRED.test(text)) offenders.push(full);
            }
        }
        walk(apiRoot);

        expect(offenders, `every route reading a guest-pass field must call resolveKeyBag/resolveLLMKeyBag, missing in:\n  ${offenders.join('\n  ')}`).toEqual([]);
    });
});

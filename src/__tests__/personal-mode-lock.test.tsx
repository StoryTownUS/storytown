// @vitest-environment jsdom
/* LOCK — PERSONAL MODE (owner 2026-11-21): the public copy is a personal app on one computer.
 * No Supabase set (or NEXT_PUBLIC_STORYTOWN_MODE=personal) → no login, one local user 'personal', Pro unlocked,
 * nothing reaches our cloud (projects + media stay on this computer), service-only parts say so plainly.
 * Supabase set → the live SaaS, EXACTLY as before. Both modes are proven here. See LOCKS.md. */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NextRequest } from 'next/server';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The SaaS branch of AuthProvider talks to Supabase: a fake client that says "signed out" (no network).
const fakeAuth = vi.hoisted(() => ({ getSession: vi.fn(), onAuthStateChange: vi.fn() }));
vi.mock('@/lib/supabase', async (orig) => ({
    ...(await orig<object>()),
    supabase: { auth: fakeAuth },
}));

import { isPersonalMode, PERSONAL_USER_ID, PERSONAL_MODE_LINE, PERSONAL_GPU_LINE } from '@/lib/personal-mode';
import { requireUser } from '@/lib/auth-guard';
import { middleware } from '@/middleware';
import { AuthProvider, useAuth } from '@/lib/auth';
import { downloadFromCloud, deleteCloudProject, readMediaQuota } from '@/lib/media-cloud';
import { getRepository, resetRepository } from '@/lib/repository';
import { initUserScope } from '@/lib/user-storage';
import { rentPod, RentFail } from '@/lib/cloud-gpu/runpod';

const ROOT = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

const SAAS = () => {
    vi.stubEnv('NEXT_PUBLIC_STORYTOWN_MODE', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://abcdefghijklmnop.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-test-key');
};
const PERSONAL_NO_SUPABASE = () => {
    vi.stubEnv('NEXT_PUBLIC_STORYTOWN_MODE', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
};
afterEach(() => { vi.unstubAllEnvs(); resetRepository(); initUserScope(null); });

describe('LOCK: one switch — isPersonalMode()', () => {
    it('on when the mode says personal, or the Supabase URL / key is missing; off for the live SaaS', () => {
        SAAS();
        expect(isPersonalMode()).toBe(false);
        vi.stubEnv('NEXT_PUBLIC_STORYTOWN_MODE', 'personal');
        expect(isPersonalMode()).toBe(true);
        SAAS(); vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
        expect(isPersonalMode()).toBe(true);
        SAAS(); vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
        expect(isPersonalMode()).toBe(true);
    });
    it('FAIL CLOSED on the hosted site: on Vercel, missing Supabase settings do NOT open personal mode', () => {
        PERSONAL_NO_SUPABASE(); vi.stubEnv('VERCEL', '1');
        expect(isPersonalMode()).toBe(false);
        vi.stubEnv('VERCEL', ''); vi.stubEnv('NEXT_PUBLIC_VERCEL_ENV', 'production');
        expect(isPersonalMode()).toBe(false);
        vi.stubEnv('NEXT_PUBLIC_STORYTOWN_MODE', 'personal');
        expect(isPersonalMode()).toBe(true);
        vi.stubEnv('NEXT_PUBLIC_VERCEL_ENV', '');
    });

    it('Settings says the one plain line', () => {
        expect(PERSONAL_MODE_LINE).toBe('Personal mode — everything is saved on this computer.');
        expect(read('src/components/SettingsPanel.tsx')).toMatch(/personal && <span[^>]*data-testid="personal-mode-line">\{PERSONAL_MODE_LINE\}/);
    });
});

describe('LOCK: no login in personal mode; the SaaS login gate unchanged', () => {
    const req = (path: string, headers: Record<string, string> = {}) => new NextRequest(`http://localhost${path}`, { headers });

    it('server guard: personal → the one local user, no token needed', async () => {
        PERSONAL_NO_SUPABASE();
        expect(await requireUser(req('/api/x'))).toEqual({ userId: PERSONAL_USER_ID });
        expect(PERSONAL_USER_ID).toBe('personal');
    });
    it('server guard: SaaS → no token is still a 401', async () => {
        SAAS();
        const r = await requireUser(req('/api/x'));
        expect(r.error?.status).toBe(401);
    });
    it('middleware: personal lets /api through with no token even when armed; SaaS armed refuses', async () => {
        vi.stubEnv('AUTH_GUARD_ENFORCE', 'true');
        PERSONAL_NO_SUPABASE();
        // AUTH_ENFORCE is read at module load: load a fresh copy armed.
        vi.resetModules();
        const fresh = await import('@/middleware');
        expect((await fresh.middleware(req('/api/generate-image'))).status).not.toBe(401);
        SAAS();
        expect((await fresh.middleware(req('/api/generate-image'))).status).toBe(401);
        expect(typeof middleware).toBe('function');
    });
});

describe('LOCK: AuthProvider — personal = one local Pro user; SaaS = Supabase session as before', () => {
    function Probe() {
        const a = useAuth();
        return <i data-testid="probe">{a.loading ? 'loading' : `${a.user?.id ?? 'none'}|${a.tier}`}</i>;
    }
    async function mount(): Promise<string> {
        const el = document.createElement('div');
        document.body.appendChild(el);
        const root = createRoot(el);
        await act(async () => { root.render(<AuthProvider><Probe /></AuthProvider>); });
        await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
        const text = el.textContent ?? '';
        act(() => root.unmount());
        el.remove();
        return text;
    }

    it('personal: user = the signed-in account\'s scope (owner 2026-11-27; the first account here claims the old "personal" one), Pro, never asks Supabase', async () => {
        PERSONAL_NO_SUPABASE();
        fakeAuth.getSession.mockClear(); fakeAuth.onAuthStateChange.mockClear();
        const tok = (sub: string) => `x.${btoa(JSON.stringify({ sub })).replace(/=+$/, '')}.y`;
        localStorage.clear();
        localStorage.setItem('storytown-account', JSON.stringify({ access_token: tok('acct-1') }));
        expect(await mount()).toBe('personal|pro');
        localStorage.setItem('storytown-account', JSON.stringify({ access_token: tok('acct-2') }));
        expect(await mount()).toBe('personal-acct-2|pro');
        localStorage.clear();
        expect(fakeAuth.getSession).not.toHaveBeenCalled();
        expect(fakeAuth.onAuthStateChange).not.toHaveBeenCalled();
    });
    it('SaaS: reads the Supabase session (signed out here → no user, Free)', async () => {
        SAAS();
        fakeAuth.getSession.mockResolvedValue({ data: { session: null } });
        fakeAuth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: () => {} } } });
        expect(await mount()).toBe('none|free');
        expect(fakeAuth.getSession).toHaveBeenCalled();
        expect(fakeAuth.onAuthStateChange).toHaveBeenCalled();
    });
});

describe('LOCK: saving stays on this computer in personal mode', () => {
    it('projects: personal → the local repository even with a user id; SaaS signed in → the cloud repository', () => {
        // getRepository require()s the cloud repo; vitest can't require a .ts file, so we read WHICH one it reached for.
        const said = () => [...log.mock.calls, ...warn.mock.calls].flat().join(' ');
        const log = vi.spyOn(console, 'log').mockImplementation(() => {});
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        PERSONAL_NO_SUPABASE();
        initUserScope(PERSONAL_USER_ID); resetRepository();
        expect(getRepository().constructor.name).not.toBe('SupabaseRepository');
        expect(said()).not.toContain('SupabaseRepository');
        SAAS();
        initUserScope('00000000-0000-0000-0000-000000000001'); resetRepository();
        getRepository();
        expect(said()).toContain('SupabaseRepository');
        log.mockRestore(); warn.mockRestore();
    });
    it('media: every cloud door is a quiet no-op in personal mode (never reaches Supabase)', async () => {
        PERSONAL_NO_SUPABASE();
        expect(await downloadFromCloud(PERSONAL_USER_ID, 'shot-img:p:1')).toBeNull();
        expect(await deleteCloudProject(PERSONAL_USER_ID, 'p')).toBe(0);
        expect(await readMediaQuota()).toBeNull();
    });
    it('getSupabase() in personal mode refuses loudly with plain words (a door that forgot to check)', async () => {
        PERSONAL_NO_SUPABASE();
        const real = await vi.importActual<typeof import('@/lib/supabase')>('@/lib/supabase');
        expect(() => real.getSupabase()).toThrow(/Personal mode/);
    });
});

describe('LOCK: service-only parts degrade loudly and honestly', () => {
    it('rent-a-GPU: personal refuses BEFORE any RunPod call ($0), in plain words', async () => {
        PERSONAL_NO_SUPABASE();
        const f = vi.spyOn(globalThis, 'fetch');
        const err = await rentPod('rp_key', { gpu: 'x', maxPricePerHour: 1, maxHours: 1, profile: 'render', origins: ['http://localhost:3100'], hfSecretName: 'hf', diskGb: 100 } as never).catch((e) => e);
        expect(err).toBeInstanceOf(RentFail);
        expect(err.message).toBe(PERSONAL_GPU_LINE);
        expect(f).not.toHaveBeenCalled();
        f.mockRestore();
    });
    // Owner 2026-11-24: the server log + witness now come with the personal copy's Story Town account
    // (personal-account-lock.test.tsx). Without an account they are still skipped and the panel says why.
    it('authorship: personal WITHOUT an account skips the server log + witness (never a green state), the panel says so; local record + Bitcoin still run', () => {
        const cap = read('src/hooks/use-authorship-capture.ts');
        expect(cap).toMatch(/const serverReachable = \(\) => !isPersonalMode\(\) \|\| hasAccount\(\);/);
        expect(cap).toMatch(/!serverReachable\(\) \? null : await sendNow\(\)\.then\(\(\) => witnessSeals\(/);
        expect(cap).toMatch(/const res = await stampAndUpgrade\(keeper, projectId/); // Bitcoin stamp unconditional
        expect(read('src/components/settings/AuthorshipTab.tsx')).toMatch(/personal && !acct\?\.connected \? \(acct \? accountLine\(acct\)/);
    });
    it('hidden in personal mode: Plan tab, account name, Pro badge, Sign out, cloud meter', () => {
        const sp = read('src/components/SettingsPanel.tsx');
        expect(sp).toMatch(/const user = personal \? null : authUser;/);
        expect(sp).toMatch(/filter\(\(t\) => !\(personal && t\.id === 'plan'\)\)/);
        expect(read('src/components/settings/CloudStorageMeter.tsx')).toMatch(/return isPersonalMode\(\) \? null : <CloudMeter/);
    });
});

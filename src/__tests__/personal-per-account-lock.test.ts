// @vitest-environment jsdom
/* LOCK — PERSONAL COPY: ONE PERSON, ONE ACCOUNT (owner 2026-11-27). On a shared computer each Story Town account
 * sees ONLY its own projects: the storage scope (user-storage.ts) is the signed-in account's `sub`. Projects saved
 * under the old shared 'personal' scope are claimed ONCE by the first account that signs in (recorded, never
 * deleted); a second account never gets them. Sign out → another account → empty; back → the first one's again.
 * Each "reload" re-imports the modules, so the real module-load bootstrap runs. See LOCKS.md. */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const tok = (sub: string) => `x.${btoa(JSON.stringify({ sub })).replace(/=+$/, '')}.y`;
const signIn = (sub: string) => localStorage.setItem('storytown-account', JSON.stringify({ access_token: tok(sub), refresh_token: '', expires_at: 0, email: null, name: null }));

/** A page load: fresh modules (bootstrap runs), then the app's project list. */
async function reload() {
    vi.resetModules();
    const us = await import('@/lib/user-storage');
    const { getRepository } = await import('@/lib/repository');
    const names = async () => (await getRepository().listProjects()).map(p => p.name).sort();
    const save = (id: string, name: string) => getRepository().saveProject({ id, name, updatedAt: Date.now() } as never);
    return { us, names, save };
}

beforeEach(() => { vi.stubEnv('NEXT_PUBLIC_STORYTOWN_MODE', 'personal'); localStorage.clear(); vi.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('LOCK: personal copy — each account sees only its own projects', () => {
    it('old shared projects go to the FIRST account only; two accounts are separate; sign out → other → empty → back', async () => {
        // Before accounts: a project saved under the old shared scope.
        localStorage.setItem('storytown-account', 'null');
        let p = await reload();
        p.us.initUserScope('personal');
        await p.save('old-1', 'Old film');

        // First account signs in → claims it (recorded).
        signIn('alice'); p = await reload();
        expect(p.us.getUserId()).toBe('personal');
        expect(localStorage.getItem(p.us.PERSONAL_CLAIM_KEY)).toBe('alice');
        expect(await p.names()).toEqual(['Old film']);
        await p.save('a-1', 'Alice film');

        // Sign out → second account → empty, and NOT the old projects.
        (await import('@/lib/personal-account/account')).signOutAccount();
        p = await reload();
        expect(p.us.getUserId()).toBe('anon'); // no account = no app scope (the gate shows the welcome screen)
        signIn('bob'); p = await reload();
        expect(p.us.getUserId()).toBe('personal-bob');
        expect(await p.names()).toEqual([]);
        await p.save('b-1', 'Bob film');
        expect(await p.names()).toEqual(['Bob film']);
        expect(localStorage.getItem(p.us.PERSONAL_CLAIM_KEY)).toBe('alice'); // the claim never moves

        // Back to the first account → their projects again (nothing deleted).
        signIn('alice'); p = await reload();
        expect(await p.names()).toEqual(['Alice film', 'Old film']);
        // A third account: empty too.
        signIn('carol'); p = await reload();
        expect(await p.names()).toEqual([]);
    });

    it('a claim that cannot be recorded is LOUD and uses the account\'s own scope, never a shared one', async () => {
        signIn('dave');
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        const set = localStorage.setItem.bind(localStorage);
        vi.spyOn(localStorage, 'setItem').mockImplementation((k: string, v: string) => {
            if (k === 'storytown-personal-scope-owner') throw new Error('QuotaExceededError');
            return set(k, v);
        });
        const p = await reload();
        expect(p.us.getUserId()).toBe('personal-dave');
        expect(p.us.personalScopeProblem()).toMatch(/could not be given to your account.*QuotaExceededError/);
        expect(err).toHaveBeenCalled();
    });

    it('the BYOK key bag is per account too (same scoped storage)', async () => {
        signIn('erin'); let p = await reload();
        p.us.scopedSetItem('storytown-providers', '{"openaiKey":"sk-erin"}');
        signIn('frank'); p = await reload();
        expect(p.us.scopedGetItem('storytown-providers')).toBeNull();
    });

    it('scene library + local footage are per account; the claimer keeps the OLD unscoped databases', async () => {
        const scene = (id: string) => ({ id, showId: 'show', sceneId: id, fingerprint: id, beatType: '', dramaticPurpose: '', emotionalTone: '', embedding: [], confidence: 1, userVerified: false, projectName: 'p', createdAt: '' } as never);
        // Before accounts: data in the old unscoped databases (what the app wrote until now).
        localStorage.setItem('storytown-account', 'null');
        let p = await reload(); p.us.initUserScope('personal');
        await (await import('@/stores/scene-library')).saveScenesToLibrary([scene('old-scene')]);
        await putFootage('storytown-local-footage', 'old-clip');

        signIn('alice'); p = await reload(); // claimer
        const lib = async () => (await (await import('@/stores/scene-library')).getScenesForShow('show')).map(x => x.id).sort();
        const clip = async (id: string) => (await (await import('@/lib/local-footage')).getRecord(id))?.id ?? null;
        expect(await lib()).toEqual(['old-scene']);
        expect(await clip('old-clip')).toBe('old-clip');

        signIn('bob'); p = await reload();
        expect(await lib()).toEqual([]);
        expect(await clip('old-clip')).toBeNull();
        await (await import('@/stores/scene-library')).saveScenesToLibrary([scene('bob-scene')]);
        await putFootage('u:personal-bob:storytown-local-footage', 'bob-clip');
        expect(await lib()).toEqual(['bob-scene']);
        expect(await clip('bob-clip')).toBe('bob-clip');

        signIn('alice'); p = await reload();
        expect(await lib()).toEqual(['old-scene']); // nothing of Bob's, nothing lost
        expect(await clip('bob-clip')).toBeNull();
    });

    it('live site: the scene library keeps its unscoped name (existing users\' libraries are not hidden)', async () => {
        vi.stubEnv('NEXT_PUBLIC_STORYTOWN_MODE', '');
        vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://x.supabase.co');
        vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'k');
        const us = await import('@/lib/user-storage');
        us.initUserScope('some-user');
        expect(us.personalIdbName('storytown-scene-library')).toBe('storytown-scene-library');
    });
});

/* ─── The disk projects folder (~/StoryTown/projects): one subfolder per account ─── */
async function putFootage(db: string, id: string) {
    await new Promise<void>((res, rej) => {
        const r = indexedDB.open(db, 1);
        r.onupgradeneeded = () => r.result.createObjectStore('handles', { keyPath: 'id' });
        r.onsuccess = () => { const tx = r.result.transaction('handles', 'readwrite'); tx.objectStore('handles').put({ id, name: id }); tx.oncomplete = () => { r.result.close(); res(); }; tx.onerror = () => rej(tx.error); };
        r.onerror = () => rej(r.error);
    });
}

describe('LOCK: personal copy — the disk projects folder is per account', () => {
    let root: string;
    beforeEach(async () => {
        const fs = await import('fs'); const os = await import('os'); const path = await import('path');
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'st-projects-'));
        vi.stubEnv('STORYTOWN_PROJECTS_DIR', root);
        vi.stubEnv('VERCEL', '');
    });
    const H = (sub: string | null, old = false): Record<string, string> => ({ ...(sub ? { 'x-storytown-account': tok(sub) } : {}), ...(old ? { 'x-storytown-old-projects': '1' } : {}) });
    const listOf = async (h: Record<string, string>) => {
        const { GET } = await import('@/app/api/project/list/route');
        const res = await GET(new Request('http://localhost/api/project/list', { headers: h }));
        return { status: res.status, names: ((await res.json()).projects as Array<{ name: string }>).map(p => p.name).sort() };
    };
    const saveAs = async (h: Record<string, string>, name: string) => {
        const { POST } = await import('@/app/api/project/save/route');
        return POST(new Request('http://localhost/api/project/save', { method: 'POST', headers: { 'content-type': 'application/json', ...h },
            body: JSON.stringify({ name, currentStep: 0, selectedConceptId: null, storySection: '', form: {}, output: null, shotStates: [], videoStates: [] }) }));
    };

    it('two accounts → separate lists; the claimer also sees the old top-level folders; no account → refused', async () => {
        const fs = await import('fs'); const path = await import('path');
        // An old project from before accounts, at the top level.
        fs.mkdirSync(path.join(root, 'old-film'));
        fs.writeFileSync(path.join(root, 'old-film', 'project.storytown'), JSON.stringify({ name: 'Old film', savedAt: '2026-01-01', shotStates: [], videoStates: [] }));

        expect((await saveAs(H('alice', true), 'Alice film')).status).toBe(200);
        expect((await saveAs(H('bob'), 'Bob film')).status).toBe(200);
        expect(fs.existsSync(path.join(root, 'alice', 'alice-film', 'project.storytown'))).toBe(true);

        expect((await listOf(H('alice', true))).names).toEqual(['Alice film', 'Old film']);
        expect((await listOf(H('bob'))).names).toEqual(['Bob film']); // never the old folders, never Alice's

        // Bob can't load or delete Alice's / the old projects.
        const { GET: load } = await import('@/app/api/project/load/route');
        expect((await load(new Request('http://localhost/api/project/load?name=old-film', { headers: H('bob') }))).status).toBe(404);
        expect((await load(new Request('http://localhost/api/project/load?name=old-film', { headers: H('alice', true) }))).status).toBe(200);
        const { DELETE } = await import('@/app/api/project/list/route');
        expect((await DELETE(new Request('http://localhost/api/project/list?name=alice', { method: 'DELETE', headers: H('bob', true) }))).status).toBe(404);
        expect(fs.existsSync(path.join(root, 'alice'))).toBe(true); // another account's folder is never a "project"

        // No account → 401 with the plain line, never the shared folder.
        const none = await listOf(H(null));
        expect(none).toEqual({ status: 401, names: [] });
        expect((await saveAs(H(null), 'Nobody film')).status).toBe(401);
        expect(fs.existsSync(path.join(root, 'nobody-film'))).toBe(false);
    });

    it('the browser sends the account (and the old-scope claim) on /api/project/* only; a 401 goes on the Bell', async () => {
        signIn('alice'); await reload();
        const seen: Headers[] = [];
        vi.stubGlobal('fetch', vi.fn(async (_i: unknown, init?: RequestInit) => { seen.push(new Headers(init?.headers)); return new Response('{}', { status: seen.length === 2 ? 401 : 200 }); }));
        const { installApiAuthFetch, _resetApiAuthFetchForTests } = await import('@/lib/api-auth-fetch');
        _resetApiAuthFetchForTests(); installApiAuthFetch();
        await window.fetch('/api/project/list');
        expect(seen[0].get('x-storytown-account')).toBe(tok('alice'));
        expect(seen[0].get('x-storytown-old-projects')).toBe('1'); // alice claimed the old scope
        await window.fetch('/api/project/load?name=x');
        await vi.waitFor(async () => expect((await import('@/stores/error-log-store')).useErrorLogStore.getState().entries.some(e => /no account/.test(e.message))).toBe(true));
        await window.fetch('/api/other');
        expect(seen[2].get('x-storytown-account')).toBeNull();
        vi.unstubAllGlobals();
    });
});

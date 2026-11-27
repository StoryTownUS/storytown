/* LOCK (owner 2026-11-16, Step 4): "every Storyboard shot gets its FULL package from the technical script, or a loud
   stop. Never a picture from an old / empty prompt." a tester run 1: S18 (Generate sent the old prompt — no room, no
   moment, bios of people not in frame), S21 / S2 (Prompt Composer + Film Check off the Bridge → a fal-only guest key
   failed). No paid call anywhere: the Studio Bridge's route() is mocked; fetch is mocked to the REAL route handlers. */

import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';

vi.hoisted(() => {
    const mem = new Map<string, string>();
    (globalThis as any).localStorage = {
        getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
        setItem: (k: string, v: string) => { mem.set(k, String(v)); },
        removeItem: (k: string) => { mem.delete(k); },
        clear: () => mem.clear(),
        key: (i: number) => Array.from(mem.keys())[i] ?? null,
        get length() { return mem.size; },
    };
});
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => null, listProjectIds: async () => [], listProjects: async () => [],
        deleteProject: async () => {}, saveRestorePoint: async () => {}, listRestorePoints: async () => [],
        deleteRestorePoint: async () => {}, loadRestorePoint: async () => null,
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/storyboard' }));
// The Studio Bridge's route(): the script read gets the shelf's recorded answer; every other call is recorded here.
const bridge = vi.hoisted(() => ({ calls: [] as Array<{ req: any; keyBag: any; opts: any }>, answer: 'A medium shot of the kitchen.' as string | Error }));
vi.mock('@/lib/studio-bridge', async (orig) => ({
    ...(await orig<typeof import('@/lib/studio-bridge')>()),
    route: async (req: any, keyBag: any, opts: any) => {
        if (req.maxTokens === 32_000) { // the technical-script read (shelf)
            const { shelfRoute } = await import('./shelf');
            shelfRoute.calls++;
            if (shelfRoute.answer === null) throw new Error('no recorded answer for this script');
            return { provider: 'fal-llm', cost: 0, metadata: { text: shelfRoute.answer, model: 'recorded-fixture', inputTokens: 1, outputTokens: 1 } };
        }
        bridge.calls.push({ req, keyBag, opts });
        if (bridge.answer instanceof Error) throw bridge.answer;
        return { provider: opts?.preferredProvider ?? 'fal-llm', cost: 0, metadata: { text: bridge.answer, model: req.model, inputTokens: 1, outputTokens: 1 } };
    },
}));
vi.mock('@/lib/usage-recorder', async (orig) => ({ ...(await orig<typeof import('@/lib/usage-recorder')>()), recordTextUsage: () => Promise.resolve() }));

import { importOnShelf, fixture } from './shelf';
import { buildShotPackage, packageStop } from '@/lib/shot-package';
import { composeForPicture } from '@/lib/shot-description/write';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useErrorLogStore } from '@/stores/error-log-store';
import { linesOfShot } from '@/lib/technical-script/tech-lines';
import { shotCast, shotBibleContext, shotReferenceKeys, placeShots } from '@/lib/shot-bible-context';
import { NextRequest } from 'next/server';

/** fetch → the REAL route handlers (the client's /api/… calls), a count of every call. */
const fetches: string[] = [];
const ROUTES: Record<string, () => Promise<{ POST: (r: NextRequest) => Promise<Response> }>> = {
    '/api/enhance-shot-prompt': () => import('@/app/api/enhance-shot-prompt/route'),
    '/api/film-spell-check': () => import('@/app/api/film-spell-check/route'),
};
(globalThis as any).fetch = async (url: string, init?: RequestInit) => {
    fetches.push(String(url));
    const load = ROUTES[String(url)];
    if (!load) throw new Error(`unexpected fetch ${url}`);
    const { POST } = await load();
    const body = JSON.parse(String(init?.body ?? '{}'));
    // the user's key bag = a fal key ONLY (the guest / fal-only case that failed live)
    return POST(new NextRequest(`http://localhost${url}`, { method: 'POST', body: JSON.stringify({ ...body, llmKeys: { falKey: 'fal-only-stand-in' } }), headers: { 'content-type': 'application/json' } }));
};

const PHOTO_LINE = 'She pours a glass of red wine while looking at her graduation photo.';

beforeEach(() => { bridge.calls.length = 0; bridge.answer = 'A medium shot of the kitchen.'; fetches.length = 0; });

describe('Step 4 — the shot package (stand-in recorded read)', () => {
    it('the "photo" line: Maria present, Daniel NOT cast (the photo prop instead), the location card, insert kept', async () => {
        const r = await importOnShelf(fixture('standin-quarter.fountain'), 'standin-quarter.fountain');
        const scene = r.scenes.find((s) => s.techLines?.some((t) => t.text === PHOTO_LINE))!;
        const tl = scene.techLines!.find((t) => t.text === PHOTO_LINE)!;
        const row = r.shotRows.find((s) => linesOfShot(s).includes(tl.id))!;
        expect(row).toBeDefined();
        const pkg = buildShotPackage({ ...row, viewType: 'insert' }, useProjectStore.getState().project!, r.lines);
        const maria = r.bibleEntities.find((e) => e.type === 'character' && /maria/i.test(e.name))!;
        const daniel = r.bibleEntities.find((e) => e.type === 'character' && /daniel/i.test(e.name))!;
        expect(pkg.words).toMatchObject({ text: PHOTO_LINE, from: 'tech-lines' });
        expect(pkg.present.map((p) => p.id)).toEqual([maria.id]);
        expect(pkg.present[0]).toMatchObject({ hasCard: true, age: '40s', from: 'tech-lines' });
        expect(pkg.present.some((p) => p.id === daniel.id)).toBe(false);
        const photo = pkg.props.find((p) => /graduation photo/i.test(p.name))!;
        expect(photo.shows).toEqual([daniel.name]);
        expect(pkg.location).toMatchObject({ name: expect.stringMatching(/kitchen/i), set3d: false });
        expect(pkg.shot).toMatchObject({ viewType: 'insert', from: 'shot-card' });
        expect(packageStop(pkg)).toBeNull();
    });

    it('Step 4b (Josh live): a photo-only person is never in shotCast for ANY shot, and the faces sent = shotCast\'s people', async () => {
        const r = await importOnShelf(fixture('standin-quarter.fountain'), 'standin-quarter.fountain');
        const p0 = useProjectStore.getState().project!;
        const daniel = p0.bibleEntities.find((e) => e.type === 'character' && /daniel/i.test(e.name))!;
        // everyone has a face picture (Daniel too) → a cast slip would send his face
        const bible = p0.bibleEntities.map((e) => e.type === 'character' ? { ...e, castRef: { refs: [{ mediaKey: `face:${e.id}`, label: 'face' }] } as any } : e);
        const p = { ...p0, bibleEntities: bible };
        const place = placeShots(p.shotRows ?? [], r.lines, p.scenes);
        const lined = p.shotRows!.filter((row) => linesOfShot(row).length > 0);
        expect(lined.length).toBeGreaterThan(0);
        for (const row of lined) {
            const cast = shotCast(row, r.lines, bible, p);
            expect(cast.all).not.toContain(daniel.id);
            const sent = shotReferenceKeys(shotBibleContext(row, place.get(row.id) ?? {}, bible, cast.all, p.id)).map((k) => k.entityId);
            expect(new Set(sent)).toEqual(new Set(cast.inFrame));
            expect(buildShotPackage(row, p, r.lines).present.map((x) => x.id).sort()).toEqual([...cast.inFrame].sort());
        }
    });
});

describe('Step 4 — the picture gate (Generate + the AD call composeForPicture)', () => {
    it('a shot with no action words → ONE plain stop and NO model call', async () => {
        await importOnShelf(fixture('standin-quarter.fountain'), 'standin-quarter.fountain');
        const p = useProjectStore.getState().project!;
        const row = p.shotRows[0];
        useProjectStore.getState().updateShotRow(row.id, { action: '', techLineIds: [], techLineId: undefined, sourceLineIds: [], scriptSpans: [] });
        const gate = await composeForPicture(row.id);
        expect(gate.ok).toBe(false);
        expect(!gate.ok && gate.message).toMatch(/^This shot can't be made yet: no action words .*Nothing was sent\.$/);
        expect(fetches).toEqual([]);
        expect(bridge.calls).toEqual([]);
    });

    it('a present person with no Story Bible card → the stop names them, with a fix', async () => {
        const r = await importOnShelf(fixture('standin-quarter.fountain'), 'standin-quarter.fountain');
        const row = r.shotRows.find((s) => s.characterIds.length)!;
        const pkg = buildShotPackage(row, { ...useProjectStore.getState().project!, bibleEntities: r.bibleEntities.filter((e) => !row.characterIds.includes(e.id)) }, r.lines);
        expect(packageStop(pkg)).toMatchObject({ message: expect.stringMatching(/has no Story Bible card/), fix: { label: 'Open the Story Bible' } });
    });

    it('the Prompt Composer runs through route() on a fal-only key bag (no package stop, no blocking)', async () => {
        const r = await importOnShelf(fixture('standin-quarter.fountain'), 'standin-quarter.fountain');
        const tl = r.scenes.flatMap((s) => s.techLines ?? []).find((t) => t.text === PHOTO_LINE)!;
        const row = r.shotRows.find((s) => linesOfShot(s).includes(tl.id))!;
        bridge.answer = 'A medium shot in the kitchen at night: Maria pours a glass of red wine while looking at her graduation photo.';
        const gate = await composeForPicture(row.id);
        expect(gate).toMatchObject({ ok: true, wrote: true });
        expect(fetches).toEqual(['/api/enhance-shot-prompt']);
        expect(bridge.calls).toHaveLength(1);
        expect(bridge.calls[0].keyBag.FAL_KEY ?? bridge.calls[0].keyBag.falKey).toBe('fal-only-stand-in');
        expect(bridge.calls[0].opts.preferredProvider).toBe('fal-llm');
        expect(bridge.calls[0].req.prompt).toContain('Place (Story Bible)');
        // the second Generate reads the fresh paragraph — no second model call
        expect(await composeForPicture(row.id)).toMatchObject({ ok: true, wrote: false });
        expect(bridge.calls).toHaveLength(1);
    });

    it('Film Check runs through route() on a fal-only key bag', async () => {
        bridge.answer = '{"findings":[]}';
        const { runFilmCheck } = await import('@/lib/film-check-run');
        const out = await runFilmCheck('shelf-film-check', 'INT. KITCHEN - NIGHT\n\nShe realizes the truth.', { force: true });
        expect(out.findings).toEqual([]);
        expect(bridge.calls).toHaveLength(1);
        expect(bridge.calls[0].opts.preferredProvider).toBe('fal-llm');
    });

    it('a Bridge error → the plain reason (Composer: the gate message; Film Check: a red Bell line)', async () => {
        const r = await importOnShelf(fixture('standin-quarter.fountain'), 'standin-quarter.fountain');
        const tl = r.scenes.flatMap((s) => s.techLines ?? []).find((t) => t.text === PHOTO_LINE)!;
        const row = r.shotRows.find((s) => linesOfShot(s).includes(tl.id))!;
        bridge.answer = new Error('fal.ai says this key has no credit left');
        const gate = await composeForPicture(row.id);
        expect(!gate.ok && gate.message).toBe("The Prompt Composer didn't answer: fal.ai says this key has no credit left");
        useErrorLogStore.getState().clearAll();
        const { runFilmCheck } = await import('@/lib/film-check-run');
        await expect(runFilmCheck('shelf-film-check-2', 'INT. KITCHEN - NIGHT\n\nShe waits.', { force: true })).rejects.toThrow(/no credit left/);
        expect(useErrorLogStore.getState().entries.map((e) => e.message)).toContain('Film Check could not run: fal.ai says this key has no credit left.');
    });

    it('the Composer + Film Check doors never call a maker or generateText directly (route() only)', () => {
        for (const f of ['src/app/api/enhance-shot-prompt/route.ts', 'src/app/api/film-spell-check/route.ts', 'src/lib/llm/bridge-text.ts']) {
            const code = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
            expect(code, f).not.toMatch(/fal\.run|queue\.fal|\bfetch\s*\(|\bgenerateText\s*\(|\bexecuteManifest\s*\(/);
        }
        // ai-fallback-honest (2026-11-23): bridgeText goes through the ONE credit switch, which calls route().
        expect(readFileSync('src/lib/llm/bridge-text.ts', 'utf8')).toMatch(/await routeWithCreditSwitch\(/);
        expect(readFileSync('src/lib/studio-bridge/credit-switch.ts', 'utf8')).toMatch(/\broute\(r, job\.keyBag/);
        // both doors use the ONE gate; Generate never sends the card's name as the prompt
        expect(readFileSync('src/hooks/use-vpb-generation.ts', 'utf8')).toMatch(/await composeForPicture\(shotRow\.id\)/);
        expect(readFileSync('src/lib/assistant-director/ad-shot-picture.ts', 'utf8')).toMatch(/await composeForPicture\(id\)/);
        expect(readFileSync('src/components/vpb/VpbShotCard.tsx', 'utf8')).not.toMatch(/onGenerateImage\(i, /);
        void useScreenplayStore;
    });
});

describe('Step 4b — the AD acts on the shot the director named (live: asked 1A, the picture went to 1C)', () => {
    it('"1A" resolves to 1A\'s id by its current code; the confirm names it with its first words; a mismatch is a plain refusal', async () => {
        const { makeShotPicture, resolveShotArgs } = await import('@/lib/assistant-director/ad-shot-picture');
        const { storyboardShotName } = await import('@/lib/assistant-director/ad-plain-names');
        await importOnShelf(fixture('standin-quarter.fountain'), 'standin-quarter.fountain');
        const p = useProjectStore.getState().project!;
        const code = (id: string) => storyboardShotName(id, p)!.replace('Storyboard Shot ', '');
        const s1 = [...p.scenes].sort((a, b) => a.order - b.order)[0];
        const rows = p.shotRows.filter((r) => r.sceneId === s1.id).sort((a, b) => a.order - b.order);
        expect(rows.length).toBeGreaterThan(2);
        const [a, , c] = rows;
        expect(code(a.id)).toBe('1A');
        expect(resolveShotArgs({ shot: '1A' })).toEqual({ id: a.id });
        expect(resolveShotArgs({ shot: 'Shot 1a', shotId: a.id })).toEqual({ id: a.id });
        const ask = makeShotPicture.ask!({ shot: '1A' });
        expect(ask).toContain('shot 1A (“');
        expect(ask).toContain((a.action ?? '').trim().split(/\s+/)[0]);
        // the model passes 1C's id while the director said 1A → refused before the pay card, and in run()
        const refusal = await makeShotPicture.precheck!({ shot: '1A', shotId: c.id });
        expect(refusal).toMatch(/^You asked for shot 1A, but the shot id I was given is shot 1C \(“.*Nothing was made\./);
        const run = await makeShotPicture.run({ shot: '1A', shotId: c.id });
        expect(run).toMatchObject({ ok: false, message: refusal });
        expect(resolveShotArgs({ shot: '9Z' })).toEqual({ error: expect.stringMatching(/no shot 9Z/) });
        // readProject gives the AD the code with each id
        const { readProject } = await import('@/lib/assistant-director/ad-script-tools');
        const rp = await readProject.run({});
        const sc = (rp.data as any).project.scenes.find((s: any) => s.id === s1.id);
        expect(sc.shotRows[0]).toMatchObject({ id: a.id, label: '1A' });
    });

    it('the honesty check holds "Shot 1A\'s picture is made" when the tool\'s result says it made shot 1C', async () => {
        const { checkReply } = await import('@/lib/assistant-director/ad-honesty');
        const receipts = [{ tool: 'makeShotPicture', ok: true, message: 'Made the picture for shot 1C (“She pours a glass”) with its Bible pictures.' }];
        expect(checkReply("Shot 1A's picture is made.", receipts)).toMatchObject({ ok: false, kind: 'wrong-shot' });
        expect(checkReply("Shot 1C's picture is made.", receipts)).toMatchObject({ ok: true });
    });
});

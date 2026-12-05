// @vitest-environment jsdom
/* LOCK (owner 2026-11-30, script-read-locks — live Maya Test: the AD's makeShotPicture opened Storyboard, the
   automatic read said "changed" with nobody editing, re-read the WHOLE script and rebuilt the storyboard with no
   question: 10 shots added in front, 1A became 1J, the title-page line became shot 1A). "A spacebar hit is not a
   change … our systems can't override and reread the whole script and add new shots randomly … the important part is
   protecting the user's intention." Six locks, each tested here. No paid call: the transport is a fake. */

import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => null, listProjectIds: async () => [], listProjects: async () => [],
        deleteProject: async () => {}, saveRestorePoint: async () => {}, listRestorePoints: async () => [], deleteRestorePoint: async () => {}, loadRestorePoint: async () => null,
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/develop' }));

import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { parseScreenplayTextToLines, type ScreenplayLine } from '@/lib/screenplay-model';
import { readIfScriptChanged, readTechnicalScript, _setTechPostForTests, _setReadAskForTests, type TechPost } from '@/lib/technical-script/run';
import { useAutoScriptRead } from '@/hooks/use-auto-script-read';
import { changedTechLines, legacyWordsHash, readPlan, sceneHashes, scenesToRead, scriptWordsHash, sourceHash } from '@/lib/technical-script/tech-lines';
import { withoutTitlePage } from '@/lib/screenplay-import';
import { storyboardShotName } from '@/lib/assistant-director/ad-plain-names';
import type { TechEntity } from '@/lib/technical-script/tech-script';

const SRC = resolve(__dirname, '..');
const read = (p: string) => readFileSync(resolve(SRC, p), 'utf8');

/** Fake model: one technical line per action line; `entities` rides along. Records every call. */
const calls: Array<{ heading: string; texts: string[] }> = [];
let entities: TechEntity[] = [];
const fakePost: TechPost = async ({ lines }) => {
    const scenes: Array<{ sceneHeadingLineId: string; lines: Array<{ kind: 'action'; text: string; sourceLineIds: string[]; presence: Record<string, never> }> }> = [];
    for (const l of lines) {
        if (l.type === 'scene-heading') scenes.push({ sceneHeadingLineId: l.id, lines: [] });
        else if (l.type === 'action' && l.text.trim()) {
            if (!scenes.length) scenes.push({ sceneHeadingLineId: '', lines: [] }); // a line before any heading (the title page bug)
            scenes[scenes.length - 1].lines.push({ kind: 'action', text: l.text.trim(), sourceLineIds: [l.id], presence: {} });
        }
    }
    calls.push({ heading: lines.find((l) => l.type === 'scene-heading')?.text ?? '', texts: lines.map((l) => l.text) });
    return { answer: { entities, scenes }, model: 'fake', provider: 'fake' };
};
const asked: string[] = [];
let answer = true;

const SCRIPT = 'INT. KITCHEN - DAY\n\nMaya pours coffee.\n\nINT. HALL - DAY\n\nMaya walks out.\n\nINT. CAR - NIGHT\n\nMaya drives.\n';
const lines = () => useScreenplayStore.getState().document!.lines;
const setLines = (l: ScreenplayLine[]) => useScreenplayStore.getState().updateLines(l);
const edit = (find: string, to: string) => setLines(lines().map((l) => (l.text.trim() === find ? { ...l, text: to } : l)));
/** The screenplay with `l` right after "Maya pours coffee." (scene 1). */
const afterCoffee = (l: ScreenplayLine) => { const i = lines().findIndex((x) => x.text.trim() === 'Maya pours coffee.') + 1; return [...lines().slice(0, i), l, ...lines().slice(i)]; };
const project = () => useProjectStore.getState().project!;
const sceneNo = (n: number) => [...project().scenes].sort((a, b) => a.order - b.order)[n - 1];
const shotsOf = (sceneId: string) => project().shotRows.filter((r) => r.sceneId === sceneId).sort((a, b) => a.order - b.order);

/** A fresh project with SCRIPT read once (Go ahead). */
async function readOnce(text = SCRIPT) {
    useProjectStore.getState().newProject('Locks');
    useScreenplayStore.getState().reset?.();
    setLines(parseScreenplayTextToLines(text));
    answer = true;
    const r = await readIfScriptChanged();
    expect(r?.ok, r?.message).toBe(true);
    calls.length = 0;
    asked.length = 0;
}

beforeEach(() => {
    _setTechPostForTests(fakePost);
    _setReadAskForTests(async (_title, message) => { asked.push(message); return answer; });
    entities = [];
    calls.length = 0;
    asked.length = 0;
});
afterAll(() => { _setTechPostForTests(null); _setReadAskForTests(null); });

describe('lock 1 — only real words are a change', () => {
    it('a space / a trailing space / a blank line / re-numbered line ids → the same hash; one word → a new hash', () => {
        const base = parseScreenplayTextToLines(SCRIPT);
        const h = scriptWordsHash(base);
        expect(scriptWordsHash(base.map((l) => (l.text === 'Maya pours coffee.' ? { ...l, text: 'Maya  pours coffee.' } : l)))).toBe(h);
        expect(scriptWordsHash(base.map((l) => (l.text === 'Maya pours coffee.' ? { ...l, text: 'Maya pours coffee.   ' } : l)))).toBe(h);
        expect(scriptWordsHash([...base.slice(0, 2), { id: 'blank', type: 'action', text: '  ' }, ...base.slice(2)])).toBe(h);
        expect(scriptWordsHash(base.map((l, i) => ({ ...l, id: `renumbered-${i}` })))).toBe(h);
        expect(scriptWordsHash(base.map((l) => (l.text === 'Maya pours coffee.' ? { ...l, text: 'Maya pours tea.' } : l)))).not.toBe(h);
        // the type case kept: an action line turned into a scene heading IS a change
        expect(scriptWordsHash(base.map((l) => (l.text === 'Maya drives.' ? { ...l, type: 'scene-heading' as const } : l)))).not.toBe(h);
    });

    it('after a read: space / trailing space / blank line / re-numbered ids → no read; one word in scene 2 → only scene 2', async () => {
        await readOnce();
        edit('Maya pours coffee.', 'Maya  pours coffee.');
        expect(await readIfScriptChanged()).toBeNull();
        edit('Maya walks out.', 'Maya walks out.   ');
        expect(await readIfScriptChanged()).toBeNull();
        setLines([...lines().slice(0, 2), { id: 'blank-1', type: 'action', text: '' }, ...lines().slice(2)]);
        expect(await readIfScriptChanged()).toBeNull();
        setLines(lines().map((l, i) => ({ ...l, id: `new-id-${i}` })));
        expect(await readIfScriptChanged()).toBeNull();
        expect(calls).toHaveLength(0);

        edit('Maya walks out.', 'Maya runs out.');
        const r = await readIfScriptChanged();
        expect(r?.ok, r?.message).toBe(true);
        expect(calls.map((c) => c.heading)).toEqual(['INT. HALL - DAY']);
    });

    it('re-numbered ids: Coverage\'s per-line check does not say "changed" (it used to say "gone")', async () => {
        await readOnce();
        const tls = sceneNo(1).techLines!;
        const renumbered = lines().map((l, i) => ({ ...l, id: `n-${i}` }));
        expect(changedTechLines(tls, renumbered)).toEqual([]);
        expect(changedTechLines(tls, renumbered.map((l) => (l.text.trim() === 'Maya pours coffee.' ? { ...l, text: 'Maya pours tea.' } : l)))).toHaveLength(1);
    });

    it('old saved hashes (made the old way) still count as read, and are re-saved the new way (migrate)', async () => {
        await readOnce();
        const ls = lines();
        const old = sceneHashes(project().scenes, ls)!;
        useProjectStore.getState().restoreProjectFields({ scriptReadHash: legacyWordsHash(ls), scriptReadScenes: old.map((s) => ({ id: s.id, hash: s.legacy })) });
        expect(await readIfScriptChanged()).toBeNull();
        expect(calls).toHaveLength(0);
        expect(project().scriptReadHash).toBe(scriptWordsHash(ls));
        expect(project().scriptReadScenes!.map((s) => s.hash)).toEqual(old.map((s) => s.hash));
        // …and a spacebar hit after the migration is still not a change
        edit('Maya drives.', 'Maya  drives.');
        expect(await readIfScriptChanged()).toBeNull();
        expect(sourceHash(ls, [ls[2].id])).toBeTruthy();
    });
});

describe('lock 2 — per scene, never "all" by accident', () => {
    it('a project read before per-scene hashes were kept: editing scene 3 reads scene 3 only', async () => {
        await readOnce();
        useProjectStore.getState().restoreProjectFields({ scriptReadScenes: undefined, scriptReadHash: undefined });
        edit('Maya drives.', 'Maya drives fast.');
        expect(readPlan(project(), lines())).toEqual([sceneNo(3).id]);
        const r = await readIfScriptChanged();
        expect(r?.ok, r?.message).toBe(true);
        expect(calls.map((c) => c.heading)).toEqual(['INT. CAR - NIGHT']);
    });
    it('by scene id: a scene added → only it; a scene removed or moved → nothing to read; first read → all', () => {
        const read = [{ id: 'a', hash: '1' }, { id: 'b', hash: '2' }];
        expect(scenesToRead(read, [{ id: 'a', hash: '1' }, { id: 'b', hash: '2' }, { id: 'c', hash: '3' }])).toEqual(['c']);
        expect(scenesToRead(read, [{ id: 'b', hash: '2' }])).toEqual([]);
        expect(scenesToRead(read, [{ id: 'b', hash: '2' }, { id: 'a', hash: '1' }])).toEqual([]);
        expect(scenesToRead(undefined, [{ id: 'a', hash: '1' }])).toBe('all');
    });
});

describe('lock 3 — opening a page or making a picture never starts a read', () => {
    it('on Storyboard / Bible / Coverage (not Write): mounting and re-rendering the shell = no read, no POST', async () => {
        await readOnce();
        const root = createRoot(document.createElement('div'));
        function Shell({ write }: { write: boolean }) { useAutoScriptRead(write); return null; }
        await act(async () => { root.render(createElement(Shell, { write: false })); });
        await act(async () => { root.render(createElement(Shell, { write: false })); });
        // leaving Write with unchanged words = no read either
        await act(async () => { root.render(createElement(Shell, { write: true })); });
        await act(async () => { root.render(createElement(Shell, { write: false })); });
        await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
        expect(calls).toHaveLength(0);
        await act(async () => { root.unmount(); });
    });
    it('grep: no page-open trigger; the layout passes only "on Write"; the picture tool never reads', () => {
        expect(read('hooks/use-auto-script-read.ts')).not.toMatch(/open-result-page|onResultPage/);
        expect(read('app/(pipeline)/layout.tsx')).not.toMatch(/useAutoScriptRead\([^;]*\/storyboard/);
        expect(read('lib/assistant-director/ad-shot-picture.ts')).not.toMatch(/readIfScriptChanged|readTechnicalScript|readScriptNow/);
    });
});

describe('lock 4 — a read never changes the storyboard by itself', () => {
    it('automatic read with new shots: ONE question; "Not now" changes nothing (shots, lines, Bible, read hash)', async () => {
        await readOnce();
        const s1 = sceneNo(1);
        const before = { shots: JSON.stringify(shotsOf(s1.id)), tls: JSON.stringify(s1.techLines), hash: project().scriptReadHash, bible: project().bibleEntities.length };
        // shot-box-tie Part 1: only the changed line is read — a card comes only from words that line says
        setLines(afterCoffee({ id: 'x-1', type: 'action', text: 'Maya burns her hand.' }));
        entities = [{ kind: 'character', name: 'MAYA', description: { age: '34' } }];
        answer = false;
        const r = await readIfScriptChanged();
        expect(r?.ok).toBe(false);
        expect(asked).toHaveLength(1);
        expect(asked[0]).toBe('Scene 1 · new line “Maya burns her hand.” → new shot 1B, after 1A\nStory Bible · new card: MAYA');
        expect(JSON.stringify(shotsOf(s1.id))).toBe(before.shots);
        expect(JSON.stringify(sceneNo(1).techLines)).toBe(before.tls);
        expect(project().scriptReadHash).toBe(before.hash);
        expect(project().bibleEntities.length).toBe(before.bible);
        // the same words are not asked again
        expect(await readIfScriptChanged()).toBeNull();
        expect(asked).toHaveLength(1);
    });
    it('"Go ahead" lands it; the director\'s own read never asks', async () => {
        await readOnce();
        setLines(afterCoffee({ id: 'x-2', type: 'action', text: 'She burns her hand.' }));
        answer = true;
        const r = await readIfScriptChanged();
        expect(r?.ok, r?.message).toBe(true);
        expect(asked).toHaveLength(1);
        expect(shotsOf(sceneNo(1).id).map((s) => s.action)).toContain('She burns her hand.');
        asked.length = 0;
        await readTechnicalScript({ sceneId: sceneNo(1).id });
        await readTechnicalScript();
        expect(asked).toHaveLength(0);
    });
});

describe('lock 5 — shot names never move', () => {
    it('a read that adds a shot BEFORE 1A leaves 1A\'s id with the name 1A; the new shot gets the next free letter', async () => {
        await readOnce();
        const first = shotsOf(sceneNo(1).id)[0];
        expect(storyboardShotName(first.id, project())).toBe('Storyboard Shot 1A');
        const at = lines().findIndex((l) => l.text.trim() === 'Maya pours coffee.');
        setLines([...lines().slice(0, at), { id: 'x-3', type: 'action', text: 'The kettle screams.' }, ...lines().slice(at)]);
        const r = await readIfScriptChanged();
        expect(r?.ok, r?.message).toBe(true);
        expect(storyboardShotName(first.id, project())).toBe('Storyboard Shot 1A');
        const added = shotsOf(sceneNo(1).id).find((s) => s.action === 'The kettle screams.')!;
        expect(storyboardShotName(added.id, project())).toBe('Storyboard Shot 1B');
    });
});

describe('lock 6 — title-page lines are never shots', () => {
    const TITLED = `Title: Maya Test Author: StoryTown test\n\n${SCRIPT}`;
    it('the exact Maya Test line is cut before the read', () => {
        const ls = parseScreenplayTextToLines(TITLED);
        expect(ls.some((l) => l.text.trim() === 'Title: Maya Test Author: StoryTown test')).toBe(true);
        expect(withoutTitlePage(ls).some((l) => /Maya Test/.test(l.text))).toBe(false);
        // after the first scene heading a "Title:" line is the writer's (never cut)
        const late = parseScreenplayTextToLines(`${SCRIPT}\nTitle: a sign on the wall.\n`);
        expect(withoutTitlePage(late)).toHaveLength(late.length);
    });
    it('a whole read never sends it and never makes it a shot', async () => {
        await readOnce(TITLED);
        calls.length = 0;
        await readTechnicalScript();
        expect(calls).toHaveLength(1);
        expect(calls[0].texts.some((t) => /Maya Test/.test(t))).toBe(false);
        expect(project().shotRows.some((r) => /Maya Test|StoryTown test/.test(r.action))).toBe(false);
        expect(storyboardShotName(shotsOf(sceneNo(1).id)[0].id, project())).toBe('Storyboard Shot 1A');
        expect(shotsOf(sceneNo(1).id)[0].action).toBe('Maya pours coffee.');
    });
});

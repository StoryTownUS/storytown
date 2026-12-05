/* LOCK (owner 2026-11-23, leo-script-read): live "Leo a witch" — the screenplay was TYPED in the Writer's Room, never
   imported, so the AI script read never ran: Leo's card stayed EMPTY (no age) and the picture tool drew a grown man;
   "POOF" became a character. Now EVERY screenplay gets the ONE read (readIfScriptChanged: save / leaving Write / a result page / AD job end), only
   when its words changed; a sound word is never a card; an empty character card says so before its picture.
   `leo-witch.techscript.json` is a HAND-WRITTEN stand-in in the recorded-answer shape (the live by-eye read was not saved);
   it still goes through the REAL /api/technical-script route (its lock + label mapping). */

import 'fake-indexeddb/auto';
import { describe, it, expect, vi } from 'vitest';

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
        deleteProject: async () => {}, saveRestorePoint: async () => {}, listRestorePoints: async () => [], deleteRestorePoint: async () => {}, loadRestorePoint: async () => null,
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));
vi.mock('@/lib/studio-bridge', async (orig) => ({
    ...(await orig<typeof import('@/lib/studio-bridge')>()),
    route: async () => {
        const { shelfRoute } = await import('./shelf');
        shelfRoute.calls++;
        if (shelfRoute.answer === null) throw new Error('no recorded answer for this script');
        return { provider: 'fal-llm', cost: 0, metadata: { text: shelfRoute.answer, model: 'recorded-fixture', inputTokens: 1, outputTokens: 1 } };
    },
}));
vi.mock('@/lib/usage-recorder', async (orig) => ({ ...(await orig<typeof import('@/lib/usage-recorder')>()), recordTextUsage: () => Promise.resolve() }));

import { shelfRoute, fixture, techFixtureOf } from './shelf';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { parseScreenplayTextToLines } from '@/lib/screenplay-model';
import { mergeScriptIntoBible } from '@/hooks/use-entity-extraction';
import { readIfScriptChanged, readTechnicalScript, _setReadAskForTests } from '@/lib/technical-script/run';
import { applyTechScript } from '@/lib/technical-script/apply';
import { extractEntities } from '@/lib/entity-extractor';
import { noLookYet } from '@/lib/bible-actions';
import { makeBiblePicture } from '@/lib/assistant-director/ad-bible-tools';

const SCRIPT = 'leo-witch.fountain';
const card = (name: string) => useProjectStore.getState().project!.bibleEntities.find((e) => e.type === 'character' && e.name.toUpperCase() === name);

describe('leo-script-read — a TYPED screenplay gets the same script read', () => {
    it('typed Leo → rules cards empty (no POOF) → the read fills Leo age 10 + the Witch look; same words = no second read', async () => {
        _setReadAskForTests(async () => true); // script-read-locks lock 4: the director says Go ahead
        useProjectStore.getState().newProject('Leo a witch');
        useScreenplayStore.getState().reset?.();
        // the writer types (the editor's own store write) — no import door anywhere
        const lines = parseScreenplayTextToLines(fixture(SCRIPT));
        useScreenplayStore.getState().updateLines(lines);
        mergeScriptIntoBible(useScreenplayStore.getState().document!.lines); // the editor's rules name-finder (1 s later)
        expect(card('LEO')?.age ?? '').toBe('');
        expect(card('POOF')).toBeUndefined();
        expect(noLookYet(card('LEO')!)).toBe('Leo has no age or look yet — read the script, or write it on the card.');

        shelfRoute.answer = techFixtureOf(SCRIPT);
        shelfRoute.calls = 0;
        const out = await readIfScriptChanged(); // the writer saved
        expect(out?.ok, out?.message).toBe(true);
        expect(card('LEO')!.age).toBe('10');
        expect(card('WITCH')!.profile?.text ?? '').toMatch(/pointy hat/);
        expect(noLookYet(card('LEO')!)).toBeNull();
        expect(shelfRoute.calls).toBe(1);

        expect(await readIfScriptChanged()).toBeNull(); // the same words → no second (paid) read
        expect(shelfRoute.calls).toBe(1);
        const now = useScreenplayStore.getState().document!.lines;
        useScreenplayStore.getState().updateLines(now.map((l) => (l.text === 'Leo coughs and laughs.' ? { ...l, text: 'Leo coughs.' } : l)));
        shelfRoute.answer = null; // no key now → the loud failure, said once
        const failed = await readIfScriptChanged();
        expect(failed?.ok).toBe(false);
        expect(failed?.message).toMatch(/The script read failed/);
        expect(await readIfScriptChanged()).toBeNull(); // the same words failed once → not again every pause
        // a line's TYPE changing (action → scene heading) is a change the read must see (seen by eye: retyped headings)
        useScreenplayStore.getState().updateLines(useScreenplayStore.getState().document!.lines.map((l) => (l.text === 'Leo coughs.' ? { ...l, type: 'transition' as const } : l)));
        expect(await readIfScriptChanged()).not.toBeNull();
    });
});

describe('leo-script-read — seen by eye: typed with NO scene heading (every line Action)', () => {
    it('no automatic read (it can never land); the director\'s read fails loudly and changes NOTHING', async () => {
        useProjectStore.getState().newProject('No heading');
        useScreenplayStore.getState().reset?.();
        useScreenplayStore.getState().updateLines(parseScreenplayTextToLines(fixture(SCRIPT)).map((l) => ({ ...l, type: 'action' as const })));
        mergeScriptIntoBible(useScreenplayStore.getState().document!.lines);
        shelfRoute.answer = techFixtureOf(SCRIPT);
        shelfRoute.calls = 0;
        expect(await readIfScriptChanged()).toBeNull();
        expect(shelfRoute.calls).toBe(0);
        const bibleBefore = JSON.stringify(useProjectStore.getState().project!.bibleEntities);
        const r = await readTechnicalScript();
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/The script read failed/);
        expect(JSON.stringify(useProjectStore.getState().project!.bibleEntities)).toBe(bibleBefore); // a failed read writes nothing
    });
});

describe('L-2 — only a scene heading so far (the AD wrote the heading first)', () => {
    it('no automatic read, no red Bell; the director\'s read says why, with no paid call', async () => {
        useProjectStore.getState().newProject('Heading only');
        useScreenplayStore.getState().reset?.();
        useScreenplayStore.getState().updateLines(parseScreenplayTextToLines('INT. LEO\'S ROOM - NIGHT'));
        expect(useScreenplayStore.getState().document!.lines.some((l) => l.type === 'scene-heading')).toBe(true);
        shelfRoute.answer = techFixtureOf(SCRIPT);
        shelfRoute.calls = 0;
        expect(await readIfScriptChanged()).toBeNull();
        expect(shelfRoute.calls).toBe(0);
        const r = await readTechnicalScript();
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/only scene headings so far/);
        expect(shelfRoute.calls).toBe(0);
    });
});

describe('leo-script-read — applyTechScript: an answer whose scene matches nothing writes NOTHING', () => {
    it('throws before the Story Bible fill', () => {
        useProjectStore.getState().newProject('No scenes yet');
        const lines = parseScreenplayTextToLines(fixture(SCRIPT));
        useScreenplayStore.getState().updateLines(lines);
        useProjectStore.getState().addBibleEntity('character', 'Leo', '', { id: 'auto-leo', source: 'extracted' });
        const before = JSON.stringify(useProjectStore.getState().project!.bibleEntities);
        const answer = { entities: [{ kind: 'character' as const, name: 'LEO', description: { age: '10' } }],
            scenes: [{ sceneHeadingLineId: lines[0].id, lines: [{ kind: 'action' as const, text: lines[1].text, sourceLineIds: [lines[1].id], presence: { LEO: 'present' as const } }] }] };
        expect(() => applyTechScript(useProjectStore.getState().project!.id, answer, lines)).toThrow(/matches no scene/);
        expect(JSON.stringify(useProjectStore.getState().project!.bibleEntities)).toBe(before);
    });
});

describe('leo-script-read — sound words are never characters', () => {
    const L = (t: string) => parseScreenplayTextToLines(t);
    it('an exclaimed CAPS word that never speaks is a sound', () => {
        const names = extractEntities(L(fixture(SCRIPT))).characters.map((c) => c.name);
        expect(names).toEqual(expect.arrayContaining(['LEO', 'WITCH']));
        expect(names).not.toContain('POOF');
        expect(extractEntities(L('INT. ROOM - DAY\n\nBANG! The door flies open. BANG! Again.\n')).characters.map((c) => c.name)).not.toContain('BANG');
    });
    it('a real silent character still counts (an intro, or a calm normal-case use)', () => {
        expect(extractEntities(L('INT. ROOM - DAY\n\nHERMES runs in. HERMES! he shouts.\n\nHermes smiles.\n')).characters.map((c) => c.name)).toContain('HERMES');
    });
});

describe('leo-script-read — the picture of an empty character says so first (one sentence, every door)', () => {
    it("the AD's ask card says it", () => {
        useProjectStore.getState().newProject('Empty card');
        useProjectStore.getState().addBibleEntity('character', 'Leo', '', { id: 'auto-leo', source: 'extracted' });
        expect(makeBiblePicture.ask!({ card: 'Leo' }, {} as never)).toMatch(/Leo has no age or look yet — read the script, or write it on the card\./);
    });
});

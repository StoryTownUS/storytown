/* LOCK — One Story Bible (owner plan 2026-11-10, LOCKS.md row "One Story Bible").
   The Story Bible is the only Bible. The Writer's Room tab is "Characters & Places": the writer's view of the SAME
   entries. Every AD tool that reads/changes a character, place or prop goes through the Story Bible's own actions
   (bible-actions / bible-picture / background-actions). A look typed in Characters & Places is the entry's look and
   reaches the picture maker. The Story Bible page opens with no story concept. A featured extra gets a clean entry. */

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const mem = new Map<string, string>();
(globalThis as any).localStorage = {
    getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
    setItem: (k: string, v: string) => { mem.set(k, String(v)); },
    removeItem: (k: string) => { mem.delete(k); },
    clear: () => mem.clear(),
    key: (i: number) => Array.from(mem.keys())[i] ?? null,
    get length() { return mem.size; },
};

vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => null, listProjectIds: async () => [], deleteProject: async () => {},
        saveRestorePoint: async () => {}, listRestorePoints: async () => [], deleteRestorePoint: async () => {}, loadRestorePoint: async () => null,
    }),
}));
// The picture maker's engine pick + auth: fixed, so the test reads exactly what is sent.
vi.mock('@/lib/image-make', () => ({ pickedImageEngine: () => ({ providerId: 'fal', modelId: 'test-model' }) }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }) }));

import { useProjectStore } from '@/stores/project-store';
import * as bibleActions from '@/lib/bible-actions';
import { WRITE_NAVIGATOR_TABS, resolveWriteNavigatorTab } from '@/components/screenplay/NavigatorPanel';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { AD_SKILLS } from '@/lib/assistant-director/ad-skills';
import { storyBibleConcept } from '@/lib/ensure-story-concept';
import { promoteFromGroup } from '@/lib/background-cast';
import { migrateOneBible } from '@/lib/one-bible-migrate';
import type { BibleEntity, Project } from '@/lib/schema';

const read = (p: string) => fs.readFileSync(p, 'utf8');
const BARE_BIBLE = /(?<!Story )\bBible\b/; // "Bible" that is not "Story Bible"

beforeEach(() => { useProjectStore.getState().newProject('blank'); });

describe('1 · the Writer\'s Room tab is "Characters & Places", never "Bible"', () => {
    const src = read('src/components/screenplay/NavigatorPanel.tsx');
    it('tab id, label and tooltip', () => {
        expect(WRITE_NAVIGATOR_TABS).toContain('characters');
        expect(WRITE_NAVIGATOR_TABS as readonly string[]).not.toContain('bible');
        expect(resolveWriteNavigatorTab('bible')).toBe('characters'); // an old saved tab lands on the new one
        const labels = src.slice(src.indexOf('const labels'), src.indexOf('const disabled'));
        expect(labels).toContain("characters: 'Characters & Places'");
        expect(labels).not.toMatch(BARE_BIBLE);
        expect(read('src/components/ScreenplayEditor.tsx')).not.toMatch(/side panel \([^)]*\bBible\b/);
    });
    it('no AD tool, skill page or folder map calls a Writer\'s Room tab "Bible"', () => {
        const writersRoomBible = /(?<!Story )\bBible\b["']? tab|Writer'?s Room['’]?s? ["']?Bible\b|Characters & Locations from Story Bible/i;
        for (const t of AD_TOOLS) expect(`${t.key}: ${t.description}`).not.toMatch(writersRoomBible);
        for (const s of AD_SKILLS) expect(`${s.name}: ${s.body}`).not.toMatch(writersRoomBible);
        const maps: string[] = [];
        const walk = (d: string) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (f.name === 'MAP.md') maps.push(p); } };
        walk('src');
        for (const m of maps) expect(`${m}: ${read(m)}`).not.toMatch(/Tabs: Title · Story · Bible|(?<!Story )\bBible\b["']? tab \(Write/);
    });
});

describe('2 · every AD Bible tool calls a Story Bible action (no AD-only text path)', () => {
    it('no AD file writes a Bible entry straight into the store', () => {
        const dir = 'src/lib/assistant-director';
        for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.ts'))) {
            expect(`${f}: ${/\.(update|add|delete)BibleEntity\(/.test(read(path.join(dir, f)))}`).toBe(`${f}: false`);
        }
    });
    it('the look book (ingestVisualBible → commitVisualBible / look revision) lands through bible-actions', () => {
        const src = read('src/lib/ai-chat/handlers/develop-commit.ts');
        for (const fn of ['async function commitVisualBible', 'async function commitLookRevision']) {
            const body = src.slice(src.indexOf(fn), src.indexOf('\n}\n', src.indexOf(fn)));
            expect(body).not.toMatch(/\.(update|add)BibleEntity\(/);
            expect(body).toContain('bible-actions');
        }
    });
    it('the AD\'s addBibleCards puts a look + wardrobe where the picture maker reads them', async () => {
        const tool = AD_TOOLS.find((t) => t.key === 'addBibleCards')!;
        const r = await tool.run({ cards: { characters: [{ name: 'Sal', looks: 'grey beard, burn scar on his left hand', wardrobe: 'stained cook apron' }] } });
        expect(r.ok).toBe(true);
        const sal = useProjectStore.getState().project!.bibleEntities.find((e) => e.name === 'Sal')!;
        expect(sal.profile?.text).toContain('burn scar on his left hand');
        expect(sal.wardrobe).toBe('stained cook apron');
        expect(bibleActions.entryWords(sal).look).toContain('burn scar');
    });
    it('the Characters & Places boxes save only through writeEntry', () => {
        const src = read('src/components/screenplay/NavigatorPanel.tsx');
        const tab = src.slice(src.indexOf('function EntryBox'), src.indexOf('function ScriptFormatToggle'));
        expect(tab).toContain('bibleActions.writeEntry(');
        expect(tab).toContain('bibleActions.entryWords(');
        expect(tab).not.toMatch(/updateCharacter\(|updateBibleEntity\(|personality:/);
    });
});

describe('3 · a look typed in Characters & Places reaches the picture maker', () => {
    it('writeEntry(look) → the Story Bible paragraph → /api/bible-auto-roll body', async () => {
        const e = useProjectStore.getState().addBibleEntity('character', 'Maya', '');
        bibleActions.writeEntry(e.id, { look: 'soaked red hoodie, cropped black hair', wardrobe: 'red hoodie' });
        let body: any = null;
        const realFetch = globalThis.fetch;
        globalThis.fetch = (async (_url: string, init: { body: string }) => { body = JSON.parse(init.body); return { ok: false, status: 500, json: async () => ({ error: 'stop here' }) }; }) as never;
        try {
            const { makeBibleCardPicture } = await import('@/lib/bible-picture');
            await makeBibleCardPicture(e.id);
        } finally { globalThis.fetch = realFetch; }
        expect(body).not.toBeNull();
        expect(body.characters[0].profileText).toContain('soaked red hoodie, cropped black hair');
        expect(body.characters[0].appearance.clothing).toBe('red hoodie');
        expect(body.userNote).toContain('soaked red hoodie');
        // the server's portrait prompt sends that paragraph as the person's identity
        expect(read('src/app/api/bible-auto-roll/route.ts')).toMatch(/const lookParagraph = char\.profileText\?\.trim\(\);\s*if \(lookParagraph\) identity\.push\(lookParagraph\);/);
    });
    it('the Story Bible entry shows the same words (one read for both views)', () => {
        const e = useProjectStore.getState().addBibleEntity('character', 'Dot', '');
        bibleActions.writeEntry(e.id, { look: 'pink cat-eye glasses', innerLife: 'afraid of being left' });
        const back = useProjectStore.getState().project!.bibleEntities.find((x) => x.id === e.id)!;
        expect(back.profile?.text).toBe('pink cat-eye glasses'); // the CharacterProfileBlock paragraph
        expect(back.psychologicalProfile).toBe('afraid of being left'); // the entry's Inner life
        expect(read('src/components/bible/BibleStudio.tsx')).toContain('bibleActions.writeEntry(entityId, { innerLife: v })');
    });
    it('old projects: the Writer\'s Room "Physical" text joins the entry\'s look; nothing is lost', () => {
        const now = 1;
        const p = {
            id: 'p', name: 'Old', bibleEntities: [
                { id: 'a', type: 'character', name: 'Sal', description: 'big hands, grey beard', psychologicalProfile: 'hides his debts',
                    profile: { text: 'Male, 50s.', source: 'script', fromScript: 'Male, 50s.' }, shotIds: [], source: 'user', createdAt: 0, updatedAt: 0 },
                { id: 'b', type: 'character', name: 'Maya', description: 'soaked hoodie', shotIds: [], source: 'user', createdAt: 0, updatedAt: 0 },
            ],
        } as unknown as Project;
        const out = migrateOneBible(p, now);
        const sal = out.bibleEntities.find((e) => e.id === 'a')!;
        expect(sal.profile?.text).toBe('Male, 50s. big hands, grey beard');
        expect(sal.profile?.source).toBe('user'); // a script re-read asks, never drops it
        expect(sal.psychologicalProfile).toBe('hides his debts');
        expect(sal.description).toBe('big hands, grey beard'); // kept
        expect(bibleActions.entryWords(out.bibleEntities.find((e) => e.id === 'b')!).look).toMatch(/soaked hoodie/i);
        expect(out._oneBibleAt).toBe(now);
        expect(migrateOneBible(out, 2)).toBe(out); // once
    });
});

describe('4 · pictures are made only in the Story Bible', () => {
    it('Characters & Places shows a small picture and opens the entry in the Story Bible', () => {
        const src = read('src/components/screenplay/NavigatorPanel.tsx');
        const tab = src.slice(src.indexOf('export function CharactersPlacesTab'), src.indexOf('function ScriptFormatToggle'));
        expect(tab).toContain('useBibleViewStore.getState().openCard(id); onGoToStoryBible();');
        expect(tab).toMatch(/'Change picture' : 'Make picture'/);
        expect(tab).not.toMatch(/makeBibleCardPicture|bible-auto-roll|generateOneImage/);
    });
});

describe('5 · the Story Bible page opens with no story concept', () => {
    it('script-first project: a stand-in named after the project, never the "create your story first" lock', () => {
        expect(storyBibleConcept(null, 'AD Full Run').title).toBe('AD Full Run');
        const page = read('src/components/pipeline/ReviewPage.tsx');
        expect(page).not.toContain('Create your story first to build');
        expect(page).toContain('concept={storyBibleConcept(activeConcept, projectName)}');
    });
});

describe('6 · a featured extra gets its own clean entry (H-RUN-66)', () => {
    const group = (): BibleEntity[] => [{
        id: 'grp', type: 'character', name: 'Diner Regulars', description: '', shotIds: [], source: 'user', castKind: 'background-group',
        headcount: 4, look: 'Truckers and night-shift workers, flannel and caps',
        seats: [{ id: 'counter-r1-s3', label: 'Counter, row 1, seat 3' }], createdAt: 0, updatedAt: 0,
    } as unknown as BibleEntity];
    it('featuring Dot from Diner Regulars never copies the group\'s text', () => {
        const es = promoteFromGroup(group(), { groupId: 'grp', seatId: 'counter-r1-s3', name: 'Dot', characterId: 'dot', now: 1 });
        const dot = es.find((e) => e.id === 'dot')!;
        expect(dot.name).toBe('Dot');
        expect(dot.description).toBe('');
        expect(JSON.stringify(dot)).not.toMatch(/Truckers|Counter, row 1|Diner Regulars/);
        expect(dot.groupLink).toEqual({ groupId: 'grp', seatId: 'counter-r1-s3' });
    });
    it('an old Dot carrying the stand-in text is cleaned on load', () => {
        const old = [...group(), { id: 'dot', type: 'character', name: 'Dot', shotIds: [], source: 'user', groupLink: { groupId: 'grp', seatId: 'counter-r1-s3' },
            description: 'Counter, row 1, seat 3, Diner Regulars. Truckers and night-shift workers, flannel and caps', createdAt: 0, updatedAt: 0 } as unknown as BibleEntity];
        const out = migrateOneBible({ id: 'p', name: 'AD Full Run', bibleEntities: old } as unknown as Project, 1);
        const dot = out.bibleEntities.find((e) => e.id === 'dot')!;
        expect(dot.description).toBe('');
        expect(bibleActions.entryWords(dot).look).not.toMatch(/Truckers|Counter, row 1/);
        expect(out.bibleEntities.find((e) => e.id === 'grp')!.look).toContain('Truckers'); // the group keeps its own words
    });
});

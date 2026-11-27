/* ═══════════════════════════════════════════════════════════════
   The Screenplay Is One Thing — safety tests (v1.8)
   docs/design/screenplay-one-source.md

   The screenplay is ONE record (every line: id + type + text) saved in the
   project. Reloading — even on a fresh browser with no local scratch data —
   must give back exactly what the writer left. Nothing may reshape it, and
   anything that tries is stopped LOUDLY (bell).

   Run: npx vitest run src/__tests__/screenplay-one-source.test.ts
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import fs from 'fs';
import path from 'path';

// ── Node has no localStorage; give the stores a real in-memory one ──
const mem = new Map<string, string>();
(globalThis as any).localStorage = {
    getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
    setItem: (k: string, v: string) => { mem.set(k, String(v)); },
    removeItem: (k: string) => { mem.delete(k); },
    clear: () => mem.clear(),
    key: (i: number) => Array.from(mem.keys())[i] ?? null,
    get length() { return mem.size; },
};

// In-memory project save, so a real save failure would be the ONLY thing that rings the bell.
vi.mock('@/lib/repository', () => {
    const saved = new Map<string, string>();
    return {
        getRepository: () => ({
            saveProject: async (p: any) => { saved.set(p.id, JSON.stringify(p)); },
            loadProject: async (id: string) => (saved.has(id) ? JSON.parse(saved.get(id)!) : null),
            listProjectIds: async () => Array.from(saved.keys()),
            deleteProject: async (id: string) => { saved.delete(id); },
            // Restore points (added with t_07476b34) — in-memory, so they never ring the bell.
            saveRestorePoint: async () => {},
            listRestorePoints: async () => [],
            deleteRestorePoint: async () => {},
            loadRestorePoint: async () => null,
        }),
    };
});

import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useErrorLogStore, kindOf } from '@/stores/error-log-store';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { screenplayPrintout } from '@/lib/screenplay-record';
import { renameCharacterGlobal } from '@/lib/rename-character';

/** the owner's NOUS scene — the exact block the old guesser scrambled (2026-10-10). */
const NOUS_SCENE: ScreenplayLine[] = [
    { id: 'L1', type: 'scene-heading', text: 'INT. LIBRARY - DAY' },
    { id: 'L2', type: 'action', text: 'Nous stops. Her mouth struggles around the first sound.' },
    { id: 'L3', type: 'character', text: 'NOUS' },
    { id: 'L4', type: 'dialogue', text: 'G...' },
    { id: 'L5', type: 'action', text: 'Hermes keeps smiling.' },
    { id: 'L6', type: 'character', text: 'NOUS' },
    { id: 'L7', type: 'dialogue', text: 'GIVE IT!' },
    { id: 'L8', type: 'action', text: 'The entire library freezes. Nous freezes too. Hermes\u2019s smile widens.' },
    { id: 'L9', type: 'scene-heading', text: 'EXT. CITY STREETS - DAY' },
];

const CID = 4242;

function freshProjectWithConcept(
    extra: Record<string, unknown> = {},
    /** Runs before the story is opened — e.g. to place an old browser copy, as in real life. */
    before?: (projectId: string) => void,
): string {
    useProjectStore.getState().newProject('NOUS test');
    before?.(useProjectStore.getState().project!.id);
    useProjectStore.getState().addConcept({
        id: CID, title: 'NOUS', structureUsed: '', script: '', shots: [], captions: '', cta: '', disclaimer: '',
        ...extra,
    } as any);
    useProjectStore.getState().setSelectedConceptId(CID);
    return useProjectStore.getState().project!.id;
}

function concept() {
    return useProjectStore.getState().project!.concepts.find(c => c.id === CID)!;
}

/** Write NOUS through the editor path and flush. */
function writeNous() {
    useScreenplayStore.getState().loadForProject(useProjectStore.getState().project!.id);
    useScreenplayStore.getState().updateLines(NOUS_SCENE.map(l => ({ ...l })));
    useScreenplayStore.getState().save();
}

/** Simulate opening the project in a brand-new browser: the project is SAVED, dropped from
 *  memory, and LOADED BACK from storage; ALL browser scratch data (localStorage) is gone. */
async function reopenOnFreshBrowser() {
    const pid = useProjectStore.getState().project!.id;
    useProjectStore.getState().saveNow();
    await new Promise((r) => setTimeout(r, 0)); // let the async save land
    mem.clear();
    useScreenplayStore.getState().reset();
    useProjectStore.setState({ project: null, isHydrated: false } as any);
    expect(await useProjectStore.getState().loadProjectByIdAsync(pid)).toBe(true);
    useScreenplayStore.getState().loadForProject(pid);
}

const shape = (lines: ScreenplayLine[]) => lines.map(l => ({ id: l.id, type: l.type, text: l.text }));
const bell = () => useErrorLogStore.getState().entries;
// The Bell now holds every notice (saves, opens); this test is about alarms only.
const allBell = () => bell().filter(e => kindOf(e) === 'error' || kindOf(e) === 'warning').map(e => `${e.source}: ${e.message}`);

/** A pre-v1.8 browser copy, exactly as the old store wrote it. */
function putOldBrowserCopy(projectId: string, lines: ScreenplayLine[], scope = 'anon') {
    mem.set(`u:${scope}:screenplay:project-${projectId}`, JSON.stringify({
        version: 1, conceptId: 0, title: 'NOUS', lines, lastModifiedAt: Date.now(),
        hasUserEdits: true, source: 'manual',
    }));
}

beforeEach(() => {
    mem.clear();
    useErrorLogStore.getState().clearAll();
    useScreenplayStore.getState().reset();
});

describe('the screenplay is one thing', () => {
    it('round-trips exactly: save → reopen on a fresh browser → identical ids, types, words', async () => {
        freshProjectWithConcept();
        writeNous();
        await reopenOnFreshBrowser();
        expect(shape(useScreenplayStore.getState().document!.lines)).toEqual(shape(NOUS_SCENE));
        expect(allBell()).toEqual([]);
    });

    it('the project holds the record itself; the plain text is only a printout of it', () => {
        freshProjectWithConcept();
        writeNous();
        expect(shape(concept().screenplayDoc!.lines)).toEqual(shape(NOUS_SCENE));
        expect(concept().screenplay).toBe(screenplayPrintout(NOUS_SCENE));
    });

    it('the printout keeps screenplay spacing (dialogue under its speaker, blank line between blocks)', () => {
        expect(screenplayPrintout(NOUS_SCENE.slice(1, 5))).toBe(
            'Nous stops. Her mouth struggles around the first sound.\n\nNOUS\nG...\n\nHermes keeps smiling.',
        );
    });

    it('a tool writing raw text over the script is BLOCKED, loudly, and the script is unchanged', () => {
        freshProjectWithConcept();
        writeNous();
        useProjectStore.getState().updateConcept(CID, { screenplay: 'SOMETHING ELSE\nentirely' });
        expect(shape(concept().screenplayDoc!.lines)).toEqual(shape(NOUS_SCENE));
        expect(concept().screenplay).toBe(screenplayPrintout(NOUS_SCENE));
        expect(bell().length).toBeGreaterThan(0);
    });

    it('a whole-concept update carrying an OLD copy of the screenplay cannot roll it back', () => {
        freshProjectWithConcept();
        writeNous();
        const stale = { ...concept() };
        useScreenplayStore.getState().updateLines(NOUS_SCENE.map(l => l.id === 'L5' ? { ...l, text: 'Hermes grins.' } : { ...l }));
        useProjectStore.getState().updateConcept(CID, { ...stale, shots: [] }); // e.g. "reset shots" with a stale concept
        expect(concept().screenplayDoc!.lines.find(l => l.id === 'L5')!.text).toBe('Hermes grins.');
    });

    it('replacing the concept list (setConcepts) cannot drop the screenplay', () => {
        freshProjectWithConcept();
        writeNous();
        const withoutRecord = { ...concept(), screenplayDoc: undefined, screenplay: undefined };
        useProjectStore.getState().setConcepts([withoutRecord as any], []);
        expect(shape(concept().screenplayDoc!.lines)).toEqual(shape(NOUS_SCENE));
    });

    it('rename-character changes the WORDS only — every line keeps its id and type', () => {
        freshProjectWithConcept();
        writeNous();
        renameCharacterGlobal('Nous', 'Noa');
        const lines = useScreenplayStore.getState().document!.lines;
        expect(lines.map(l => [l.id, l.type])).toEqual(NOUS_SCENE.map(l => [l.id, l.type]));
        expect(lines.find(l => l.id === 'L3')!.text).toBe('NOA');
        expect(lines.find(l => l.id === 'L2')!.text.startsWith('Noa stops.')).toBe(true);
        expect(shape(concept().screenplayDoc!.lines)).toEqual(shape(lines));
    });

    it('an empty editor can never erase a written screenplay (loud)', () => {
        freshProjectWithConcept();
        writeNous();
        useScreenplayStore.getState().updateLines([{ id: 'X', type: 'action', text: '' }]);
        expect(shape(concept().screenplayDoc!.lines)).toEqual(shape(NOUS_SCENE));
        expect(bell().length).toBeGreaterThan(0);
    });

    it('a fresh AI draft fills an EMPTY story once (formatted into a record)', () => {
        freshProjectWithConcept();
        useProjectStore.getState().updateConcept(CID, { screenplay: 'INT. ROOM - DAY\n\nShe waits.' });
        expect(concept().screenplayDoc!.lines.map(l => l.type)).toEqual(['scene-heading', 'action']);
        expect(concept().screenplayDoc!.source).toBe('generated');
    });

    it('a cut chosen as the screenplay keeps the original as its own tab', () => {
        freshProjectWithConcept();
        writeNous();
        useScreenplayStore.getState().addTab('60s Cut', 'INT. LIBRARY - DAY\n\nNous runs.');
        expect(useScreenplayStore.getState().promoteActiveCut()).toBe(true);
        const rec = concept().screenplayDoc!;
        expect(rec.lines.map(l => l.text)).toEqual(['INT. LIBRARY - DAY', 'Nous runs.']);
        expect(shape(rec.cuts![0].lines)).toEqual(shape(NOUS_SCENE));
    });
});

describe('pre-v1.8 projects (migration — the writer decides, never the app)', () => {
    const OLD_TEXT = NOUS_SCENE.map(l => l.text).join('\n'); // how the old app saved the words

    it('browser copy matches the project words → adopted EXACTLY (formatting and ids kept)', () => {
        const pid = freshProjectWithConcept({ screenplay: OLD_TEXT }, (id) => putOldBrowserCopy(id, NOUS_SCENE));
        useScreenplayStore.getState().loadForProject(pid);
        expect(shape(useScreenplayStore.getState().document!.lines)).toEqual(shape(NOUS_SCENE));
        expect(concept().screenplayDoc!.source).toBe('migrated-browser');
        expect(useScreenplayStore.getState().needsReview).toBe(false);
    });

    it('finds the browser copy even when it was saved under the guest (anon) scope', () => {
        const pid = freshProjectWithConcept({ screenplay: OLD_TEXT }, (id) => {
            putOldBrowserCopy(id, NOUS_SCENE, 'anon');
            putOldBrowserCopy(id, [], 'some-user'); // empty copy elsewhere must not win
        });
        useScreenplayStore.getState().loadForProject(pid);
        expect(shape(concept().screenplayDoc!.lines)).toEqual(shape(NOUS_SCENE));
    });

    it('browser copy and project words DIFFER → nothing saved until the writer picks', () => {
        const pid = freshProjectWithConcept({ screenplay: 'INT. SOMEWHERE ELSE - NIGHT\nDifferent words.' },
            (id) => putOldBrowserCopy(id, NOUS_SCENE));
        useScreenplayStore.getState().loadForProject(pid);
        expect(useScreenplayStore.getState().migrationConflict).not.toBeNull();
        expect(concept().screenplayDoc).toBeUndefined();
        // typing is refused (loudly) while the choice is pending
        useScreenplayStore.getState().updateLines(NOUS_SCENE.map(l => ({ ...l, text: l.text + '!' })));
        expect(concept().screenplayDoc).toBeUndefined();
        // writer picks the browser version
        useScreenplayStore.getState().resolveMigration('browser');
        expect(shape(concept().screenplayDoc!.lines)).toEqual(shape(NOUS_SCENE));
        expect(useScreenplayStore.getState().migrationConflict).toBeNull();
    });

    it('no formatted copy anywhere → formatted ONCE, flagged "please check", and the writer is told', async () => {
        const pid = freshProjectWithConcept({ screenplay: OLD_TEXT });
        useScreenplayStore.getState().loadForProject(pid);
        expect(concept().screenplayDoc!.source).toBe('rebuilt-from-text');
        expect(useScreenplayStore.getState().needsReview).toBe(true);
        expect(bell().length).toBeGreaterThan(0);
        // and it is NOT re-guessed on the next load: the writer's fix sticks
        const fixed = useScreenplayStore.getState().document!.lines.map(l =>
            l.text === 'Hermes keeps smiling.' ? { ...l, type: 'action' as const } : l);
        useScreenplayStore.getState().updateLines(fixed);
        useScreenplayStore.getState().markReviewed();
        await reopenOnFreshBrowser();
        expect(shape(useScreenplayStore.getState().document!.lines)).toEqual(shape(fixed));
        expect(useScreenplayStore.getState().needsReview).toBe(false);
    });

    it('switching to a project with no localStorage screenplay seeds it from concept.screenplayDoc', async () => {
        // Create a project with a screenplayDoc but NO localStorage browser copy
        const pid = freshProjectWithConcept({
            screenplayDoc: {
                version: 1,
                lines: NOUS_SCENE.map(l => ({ ...l })),
                updatedAt: Date.now(),
                source: 'imported' as const,
            },
        });
        // Save the project to IndexedDB (mocked), but do NOT write to localStorage
        useProjectStore.getState().saveNow();
        await new Promise((r) => setTimeout(r, 0));
        
        // Clear memory to simulate a fresh load
        mem.clear();
        useScreenplayStore.getState().reset();
        useProjectStore.setState({ project: null, isHydrated: false } as any);
        
        // Load the project back — this should trigger the seed
        expect(await useProjectStore.getState().loadProjectByIdAsync(pid)).toBe(true);
        
        // Check that localStorage now has the screenplay key seeded
        const { scopedKey } = await import('@/lib/user-storage');
        const screenplayKey = scopedKey(`screenplay:project-${pid}`);
        const seeded = mem.get(screenplayKey);
        expect(seeded).toBeDefined();
        const doc = JSON.parse(seeded!);
        expect(doc.lines.length).toBe(NOUS_SCENE.length);
        expect(doc.lines[0].text).toBe(NOUS_SCENE[0].text);
    });

    it('does NOT overwrite an existing localStorage screenplay on project load', async () => {
        const pid = freshProjectWithConcept({
            screenplayDoc: {
                version: 1,
                lines: NOUS_SCENE.map(l => ({ ...l })),
                updatedAt: Date.now(),
                source: 'imported' as const,
            },
        }, (projectId) => {
            // Place an OLD browser copy with different content
            putOldBrowserCopy(projectId, [{ id: 'OLD1', type: 'action', text: 'OLD CONTENT' }]);
        });
        useProjectStore.getState().saveNow();
        await new Promise((r) => setTimeout(r, 0));
        
        // Save the old browser copy before clearing
        const { scopedKey } = await import('@/lib/user-storage');
        const screenplayKey = scopedKey(`screenplay:project-${pid}`);
        const oldCopy = mem.get(screenplayKey);
        
        // Clear everything EXCEPT the old browser copy to simulate a fresh browser
        // that still has the localStorage data (e.g. user worked on this project before)
        mem.clear();
        mem.set(screenplayKey, oldCopy!);
        
        useScreenplayStore.getState().reset();
        useProjectStore.setState({ project: null, isHydrated: false } as any);
        
        expect(await useProjectStore.getState().loadProjectByIdAsync(pid)).toBe(true);
        
        // The localStorage should still have the OLD content, not overwritten
        const existing = mem.get(screenplayKey);
        const doc = JSON.parse(existing!);
        expect(doc.lines[0].text).toBe('OLD CONTENT');
    });
});

describe('the guesser is quarantined', () => {
    it('parseScreenplayTextToLines is only called where outside text ENTERS the project', () => {
        // Every call site must be an import / outside-text entry point or a legacy (no-record)
        // fallback. Adding a new call elsewhere fails this test: route it through
        // screenplay-record (screenplayLinesOf for reading, formatOutsideText for import).
        const allowed = new Set([
            'src/lib/screenplay-model.ts',          // defines it
            'src/lib/screenplay-record.ts',         // formatOutsideText — the sanctioned door
            'src/app/api/import-screenplay/route.ts', // file import (server)
            'src/lib/screenplay-import.ts',         // file import (client)
            'src/hooks/use-fountain-io.ts',         // Fountain file import
            'src/components/ScreenplayEditor.tsx',  // file import in the Writer's Room
            'src/lib/beat-extractor.ts',            // legacy fallback when no typed lines are given
            'src/components/pipeline/ReviewPage.tsx', // legacy fallback (no record yet)
            'src/components/StoryDevelopment.tsx',  // legacy fallback (no record yet)
        ]);
        const root = path.resolve(__dirname, '..', '..');
        const offenders: string[] = [];
        const walk = (dir: string) => {
            for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
                const p = path.join(dir, e.name);
                if (e.isDirectory()) { if (e.name !== '__tests__' && e.name !== 'node_modules') walk(p); continue; }
                if (!/\.(ts|tsx)$/.test(e.name)) continue;
                const rel = path.relative(root, p).split(path.sep).join('/');
                if (/parseScreenplayTextToLines\s*\(/.test(fs.readFileSync(p, 'utf8')) && !allowed.has(rel)) offenders.push(rel);
            }
        };
        walk(path.join(root, 'src'));
        expect(offenders).toEqual([]);
    });
});

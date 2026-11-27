/* Free plan limits, step 1 (2026-10-15): the app must never save a blank "Untitled"
   project on its own — on the free plan (3 projects) it would use up a slot.
   A new project is kept in memory until it has something in it. */

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

// node has no localStorage — give the store a real one (the reload test needs it)
{
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)),
        removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null,
        get length() { return m.size; },
    });
}

const saved: string[] = [];
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async (p: { id: string }) => { saved.push(p.id); },
        loadProject: async () => null,
        deleteProject: async () => {},
        listProjectIds: async () => [],
        listProjects: async () => [],
    }),
}));

import { useProjectStore, isUnsavedBlankProject } from '@/stores/project-store';
import { isRealProject } from '@/lib/project-has-work';
import { createProject } from '@/lib/schema';

const flush = () => new Promise((r) => setTimeout(r, 1200)); // past the 1 s save debounce

describe('no empty projects', () => {
    beforeEach(() => { saved.length = 0; });

    it('a brand-new blank project is NOT saved', async () => {
        useProjectStore.getState().newProject('Untitled');
        useProjectStore.getState().saveNow();
        await flush();
        const id = useProjectStore.getState().project!.id;
        expect(saved).not.toContain(id);
        expect(isUnsavedBlankProject(useProjectStore.getState().project)).toBe(true);
    });

    it('a name alone is not work (opening a project from the menu makes a named blank first)', () => {
        expect(isRealProject({ ...createProject('Sunset Lemonade') })).toBe(false);
    });

    it('it saves as soon as there is something in it — a Bible card', async () => {
        useProjectStore.getState().newProject('Untitled');
        const id = useProjectStore.getState().project!.id;
        useProjectStore.getState().addBibleEntity('character', 'Agent Coo', 'a pigeon spy');
        useProjectStore.getState().saveNow();
        await flush();
        expect(saved).toContain(id);
        expect(isUnsavedBlankProject(useProjectStore.getState().project)).toBe(false);
    });

    it('the blank "Untitled Scene" placeholder is not work, a real scene is', () => {
        const p = createProject('Untitled');
        p.scenes = [{ id: 's1', heading: 'UNTITLED SCENE' } as never];
        expect(isRealProject(p)).toBe(false);
        p.scenes = [{ id: 's1', heading: 'INT. KITCHEN - DAY' } as never];
        expect(isRealProject(p)).toBe(true);
    });

    it('screenplay text, a logline or a shot each make it real', () => {
        const a = createProject('Untitled');
        a.concepts = [{ id: 1, title: 'x', screenplay: 'FADE IN:', shots: [] } as never];
        expect(isRealProject(a)).toBe(true);
        const b = createProject('Untitled'); b.storyVision = 'A dog steals toast.';
        expect(isRealProject(b)).toBe(true);
        const c = createProject('Untitled'); c.shotRows = [{ id: 'r1' } as never];
        expect(isRealProject(c)).toBe(true);
    });

    it('"New Project" survives the page reload: the same blank comes back, not an older project', async () => {
        useProjectStore.getState().newProject('Untitled');
        const id = useProjectStore.getState().project!.id;
        useProjectStore.setState({ project: null });                 // the reload
        useProjectStore.getState().newProject('Untitled');           // the Writer's Room page starts its own blank meanwhile
        expect(await useProjectStore.getState().loadProjectByIdAsync(id)).toBe(true);
        expect(useProjectStore.getState().project!.id).toBe(id);
        expect(isUnsavedBlankProject(useProjectStore.getState().project)).toBe(true);
        expect(saved).not.toContain(id);
    });

    it('a project that was real once keeps saving even if emptied by hand', async () => {
        useProjectStore.getState().newProject('Untitled');
        const id = useProjectStore.getState().project!.id;
        const e = useProjectStore.getState().addBibleEntity('character', 'Agent Coo', '');
        useProjectStore.getState().saveNow(); await flush();
        saved.length = 0;
        useProjectStore.getState().deleteBibleEntity(e.id);
        useProjectStore.getState().saveNow(); await flush();
        expect(saved).toContain(id);
    });
});

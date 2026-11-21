// @vitest-environment jsdom
/* MUYB-CLOUD step 1 — a project worked ONLY in Muybridge (never touched on "the other side")
   is a real cloud project. `markProjectHasWork(pid, clipCount)` (project-store.ts) is the ONE
   choke point `saveLtxProject` (ltx-persist.ts) and segment-store's `save` call into; it keeps
   `project.muybridge.clipCount` in step, which `isRealProject` (project-has-work.ts) now reads. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const repo = vi.hoisted(() => ({ saveProject: vi.fn(async () => {}) }));
vi.mock('@/lib/repository', async (orig) => ({ ...(await orig<object>()), getRepository: () => repo }));

import { isRealProject } from '@/lib/project-has-work';
import { useProjectStore, isUnsavedBlankProject, markProjectHasWork } from '@/stores/project-store';
import type { Project } from '@/lib/schema';

function baseProject(overrides: Partial<Project> = {}): Project {
    return {
        version: 1, id: 'p1', name: 'Untitled', storyVision: '', scenes: [], shotRows: [],
        bibleEntities: [], currentPhase: 'develop', sequenceMode: 'narrative',
        createdAt: Date.now(), updatedAt: Date.now(), ...overrides,
    } as Project;
}

describe('MUYB-CLOUD step 1 · isRealProject reads the Muybridge clip count', () => {
    it('no Muybridge work → still not real (unchanged behaviour)', () => {
        expect(isRealProject(baseProject())).toBe(false);
    });
    it('clipCount > 0 → real, even with nothing else in the project', () => {
        expect(isRealProject(baseProject({ muybridge: { clipCount: 1 } }))).toBe(true);
    });
    it('clipCount 0 (field present but empty) → not real', () => {
        expect(isRealProject(baseProject({ muybridge: { clipCount: 0 } }))).toBe(false);
    });
});

describe('MUYB-CLOUD step 1 · markProjectHasWork', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        repo.saveProject.mockClear();
        useProjectStore.getState().newProject('Muybridge Only');
    });

    it('a brand-new project worked ONLY in Muybridge leaves the unsaved-blank list and gets a cloud row', () => {
        const pid = useProjectStore.getState().project!.id;
        expect(isUnsavedBlankProject(useProjectStore.getState().project)).toBe(true);
        expect(repo.saveProject).not.toHaveBeenCalled(); // blank — persistProject no-op'd

        markProjectHasWork(pid, 1);

        expect(useProjectStore.getState().project?.muybridge?.clipCount).toBe(1);
        expect(isUnsavedBlankProject(useProjectStore.getState().project)).toBe(false);
        expect(isRealProject(useProjectStore.getState().project)).toBe(true);
        // scheduleSave is debounced — flush it the way the real pagehide/visibilitychange handler does.
        useProjectStore.getState().saveNow();
        expect(repo.saveProject).toHaveBeenCalled();
        const saved = repo.saveProject.mock.calls.at(-1)?.[0] as Project;
        expect(saved.muybridge?.clipCount).toBe(1);
    });

    it('ignores a project id that is not the one currently open (never cross-writes)', () => {
        const before = useProjectStore.getState().project;
        markProjectHasWork('some-other-project', 5);
        expect(useProjectStore.getState().project).toBe(before);
    });

    it('a no-op when the count did not change (never re-saves for nothing)', () => {
        const pid = useProjectStore.getState().project!.id;
        markProjectHasWork(pid, 1);
        const afterFirst = useProjectStore.getState().project;
        markProjectHasWork(pid, 1);
        expect(useProjectStore.getState().project).toBe(afterFirst); // same object: no second mutation
    });

    it('clipCount 0 is a no-op (an empty cut never counts as work)', () => {
        const pid = useProjectStore.getState().project!.id;
        markProjectHasWork(pid, 0);
        expect(useProjectStore.getState().project?.muybridge).toBeUndefined();
        expect(isUnsavedBlankProject(useProjectStore.getState().project)).toBe(true);
    });
});

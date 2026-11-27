// @vitest-environment jsdom
/* AD-T6 — lib/project-open: the Project menu's own functions (the header and the AD both call them).
   Open THROWS on failure and never leaves an empty project open in place of the director's; the list prefers
   the record with real content (never an empty 0-shot shell); New starts a fresh project with the given name. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const repo = vi.hoisted(() => ({ listProjects: vi.fn(), saveProject: vi.fn(async () => {}) }));
vi.mock('@/lib/repository', async (orig) => ({ ...(await orig<object>()), getRepository: () => repo }));

import { listProjectsForMenu, openProjectFromMenu, startNewProject } from '@/lib/project-open';
import { useProjectStore } from '@/stores/project-store';

beforeEach(() => {
    vi.restoreAllMocks();
    repo.listProjects.mockReset();
    globalThis.fetch = vi.fn(async () => ({ ok: false, json: async () => ({}) })) as unknown as typeof fetch;
    useProjectStore.getState().newProject('Current Film');
});

describe('openProjectFromMenu', () => {
    it('a failed load THROWS, never calls newProject for the failed one, and puts the open project back', async () => {
        const before = useProjectStore.getState().project!;
        const load = vi.spyOn(useProjectStore.getState(), 'loadProjectByIdAsync');
        load.mockImplementation(async (id: string) => {
            if (id === before.id) { useProjectStore.setState({ project: before }); return true; }
            return false;
        });
        const made = vi.spyOn(useProjectStore.getState(), 'newProject');
        await expect(openProjectFromMenu({ name: 'Lost Film', folderName: 'p-lost', modifiedAt: '', source: 'idb' }))
            .rejects.toThrow('Could not load "Lost Film" from local storage — "Current Film" is open again');
        // only the reset's own blank (unchanged lifecycle; a blank is never saved) — no fallback newProject after the failure
        expect(made.mock.calls.map((c) => c[0])).toEqual(['Lost Film']);
        expect(load.mock.calls.map((c) => c[0])).toEqual(['p-lost', before.id]);
        expect(useProjectStore.getState().project!.id).toBe(before.id);
        expect(repo.saveProject).not.toHaveBeenCalled();
    });

    it('a success opens it and names it', async () => {
        vi.spyOn(useProjectStore.getState(), 'loadProjectByIdAsync').mockImplementation(async () => {
            useProjectStore.getState().newProject('Lighthouse');
            return true;
        });
        await expect(openProjectFromMenu({ name: 'Lighthouse', folderName: 'p-light', modifiedAt: '', source: 'idb' })).resolves.toEqual({ name: 'Lighthouse' });
    });
});

describe('listProjectsForMenu', () => {
    it('one row per name; the record with shots wins over a newer empty shell; newest first; a dead source is named', async () => {
        repo.listProjects.mockResolvedValue([
            { id: 'p-real', name: 'Night Swim', updatedAt: Date.parse('2026-11-01T10:00:00Z'), shotCount: 12 },
            { id: 'p-shell', name: 'Night Swim', updatedAt: Date.parse('2026-11-05T10:00:00Z'), shotCount: 0 },
            { id: 'p-light', name: 'Lighthouse', updatedAt: Date.parse('2026-11-03T10:00:00Z'), shotCount: 4 },
        ]);
        globalThis.fetch = vi.fn(async () => { throw new Error('offline'); }) as unknown as typeof fetch;
        const { projects, problems } = await listProjectsForMenu();
        const rows = projects.filter((p) => p.source === 'idb');
        expect(rows.map((p) => [p.name, p.folderName])).toEqual([['Lighthouse', 'p-light'], ['Night Swim', 'p-real']]);
        expect(problems.join(' ')).toMatch(/disk list could not be read \(offline\)/);
    });
});

describe('startNewProject', () => {
    it('saves the open project, then opens a fresh one with the name', async () => {
        const save = vi.spyOn(useProjectStore.getState(), 'saveNow');
        const before = useProjectStore.getState().project!.id;
        const r = await startNewProject('Second Draft');
        expect(save).toHaveBeenCalledTimes(1);
        expect(r.name).toBe('Second Draft');
        expect(useProjectStore.getState().project!.id).toBe(r.id);
        expect(r.id).not.toBe(before);
    });
});

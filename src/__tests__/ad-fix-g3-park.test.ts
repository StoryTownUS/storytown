/* LOCK — AD-FIX G3 KR3-10 (Klotho rerun 3, 2026-11-17): opening a project parks a voice-only person's old floor-plan
   mark ONCE (one Bell line + Undo, owner rule: no old narrator mark feeds the pictures) — and after the director's Undo,
   reopening the project never parks that person again (the Undo is remembered per project + person). */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi } from 'vitest';

{
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)),
        removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null,
        get length() { return m.size; },
    });
}
const undos: Array<() => void> = [];
vi.mock('@/hooks/use-app-toast', () => ({
    toast: (_msg: string, o?: { action?: { onClick: () => void } }) => { if (o?.action) undos.push(o.action.onClick); },
    appToast: { error: () => {}, success: () => {}, info: () => {}, warning: () => {} },
}));
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => (globalThis as { __g3Load?: unknown }).__g3Load ?? null,
        deleteProject: async () => {}, listProjectIds: async () => [], listProjects: async () => [],
    }),
}));

import { useProjectStore } from '@/stores/project-store';
import { useErrorLogStore } from '@/stores/error-log-store';
import { createProject, createScene, type Project, type TechLine } from '@/lib/schema';

const PARKED = 'Voice Over was on the floor plan — a voice only, now off the plan.';
function fixture(): Project {
    const p = createProject('Klotho Fresh stand-in');
    p.id = 'kf-1';
    const s1 = createScene('INT. HALL - NIGHT', 0); s1.id = 'scene-1';
    s1.techLines = [{ id: 'tl-1', kind: 'dialogue', text: 'This is KLOTHO', sourceLineIds: ['d1'], presence: { narrator: 'voice' }, speaker: 'narrator' } as TechLine];
    p.scenes = [s1];
    p.bibleEntities = [{ id: 'narrator', name: 'Voice Over', type: 'character' } as never];
    p.coverage = { 'scene-1': { sceneId: 'scene-1', floorPlan: { id: 'fp', walls: [], actors: [] }, setups: [], lines: [],
        actorPositions: { narrator: { id: 'narrator', name: 'Voice Over', x: 1, y: 2, facingDeg: 90 } } } } as never;
    return p;
}
async function open(p: Project) {
    (globalThis as { __g3Load?: unknown }).__g3Load = p;
    useProjectStore.setState({ project: null });
    useErrorLogStore.getState().clearAll();
    expect(await useProjectStore.getState().loadProjectByIdAsync(p.id)).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    const c = useProjectStore.getState().project!.coverage!['scene-1'];
    return { onPlan: !!c.actorPositions.narrator, bell: useErrorLogStore.getState().entries.filter((e) => e.message.includes(PARKED)).length };
}

describe('KR3-10 — opening a project parks once; after Undo, a reopen never parks again', () => {
    it('open → parked once (one Bell line + Undo); Undo → reopen (old copy) → not parked, no Bell line', async () => {
        try {
            expect(await open(fixture())).toEqual({ onPlan: false, bell: 1 });
            expect(undos).toHaveLength(1);
            undos[0](); // the director's Undo
            expect(useProjectStore.getState().project!.coverage!['scene-1'].actorPositions.narrator).toMatchObject({ x: 1, y: 2 });
            // reopen the project as it was saved before (the person's switch back to "script decides") → stays on the plan
            expect(await open(fixture())).toEqual({ onPlan: true, bell: 0 });
            // another project is not affected by this project's Undo
            const other = fixture(); other.id = 'kf-2';
            expect(await open(other)).toEqual({ onPlan: false, bell: 1 });
        } finally { delete (globalThis as { __g3Load?: unknown }).__g3Load; }
    });
});

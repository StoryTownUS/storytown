// @vitest-environment jsdom
/* Lost Coverage & Blocking scene (2026-11-09, live: cards on sc-83c6568b-c07 after "Attach to scene").
   Root cause: project-store purgeOrphanScenes drops on LOAD every scene with 0 shots whose heading isn't INT./EXT. —
   a loose scene is named after its place ("The Bar"), and Attach moves every shot out of it.
   Proves: (1) attach → save → load keeps the loose scene now; (2) a project saved after the old purge gets it back
   (marker: the cameras' `loose:<id>` line), the card shows its cameras + out points, + Camera works; (3) nothing to find →
   plain words on the card, the cable rule and the AD tools — never "no camera yet". No paid calls. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() }));
vi.mock('@/hooks/use-app-toast', () => ({ appToast: toast }));
vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('no network in this test'); }));
const saved = new Map<string, string>();
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async (p: { id: string }) => { saved.set(p.id, JSON.stringify(p)); },
        loadProject: async (id: string) => (saved.has(id) ? JSON.parse(saved.get(id)!) : null),
        deleteProject: async () => {}, listProjectIds: async () => [], listProjects: async () => [],
    }),
}));

import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type BibleEntity, type Project } from '@/lib/schema';
import * as C from '@/components/coverage/coverage-actions';
import { planCable } from '@/components/vpb/canvas-cables';
import { addCoverageCamera, addCoveragePeople, attachCoverageToScene, coverageCardState, coverageSceneFor } from '@/components/vpb/coverage-card';
import { lostLooseMessage } from '@/lib/coverage/lost-loose';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { __resetCoverageUndo } from '@/lib/undo/coverage-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';

const ent = (id: string, type: BibleEntity['type'], name: string): BibleEntity =>
    ({ id, type, name, description: '', shotIds: [], source: 'user', createdAt: 0, updatedAt: 0 } as BibleEntity);
const LOC = 'loc-bar';
function seed(): Project {
    const p = createProject('Film');
    p.id = 'proj-lost';
    const kitchen = createScene('INT. KITCHEN - DAY', 0); kitchen.id = 'sc-kitchen';
    p.scenes = [kitchen];
    p.shotRows = [createShotRow('sc-kitchen', 0, 'Sal cooks', { id: 'sr-k1', sourceLineIds: ['a1'] })];
    p.bibleEntities = [ent(LOC, 'location', 'The Bar'), ent('ch-maya', 'character', 'Maya')];
    useProjectStore.setState({ project: p } as never);   // first: a project switch clears the screenplay
    useScreenplayStore.setState({ document: { lines: [
        { id: 'h1', type: 'scene-heading', text: 'INT. KITCHEN - DAY' },
        { id: 'a1', type: 'action', text: 'Sal cooks eggs.' },
    ] } } as never);
    return p;
}
const proj = () => useProjectStore.getState().project!;
/** Block the bar, one camera, attach to the kitchen — the live sequence. */
function blockAndAttach() {
    const { sceneId } = coverageSceneFor(LOC);
    C.pickRoom(sceneId, 'bar');
    addCoveragePeople(sceneId, ['ch-maya']);
    const cam = addCoverageCamera(sceneId);
    attachCoverageToScene(sceneId, 'sc-kitchen');
    return { sceneId, shotId: cam.shotId };
}
/** Save → load through the store's real load path (purgeOrphanScenes). `edit` changes the saved JSON first. */
async function reload(edit?: (p: Project) => void) {
    const p = JSON.parse(JSON.stringify(proj())) as Project;
    edit?.(p);
    saved.set(p.id, JSON.stringify(p));
    expect(await useProjectStore.getState().loadProjectByIdAsync(p.id)).toBe(true);
}
const coverCard = (sceneId: string) => ({ id: 'cov1', type: 'coverageNode', data: { sceneId, locationId: LOC } });
const tool = (k: string) => AD_TOOLS.find((t) => t.key === k)!;

beforeEach(() => { saved.clear(); seed(); __resetCoverageUndo(); __resetUndoOrder(); });

describe('1. root cause: an attached loose scene survives a reload', () => {
    it('attach → save → load keeps the loose scene; the card still shows its camera', async () => {
        const { sceneId, shotId } = blockAndAttach();
        expect(proj().shotRows.some((r) => r.sceneId === sceneId)).toBe(false);   // 0 shots — what the old purge dropped
        await reload();
        const s = proj().scenes.find((x) => x.id === sceneId)!;
        expect(s.loose).toBe(true);
        expect(s.attachedTo).toBe('sc-kitchen');
        const st = coverageCardState(proj(), { sceneId, locationId: LOC })!;
        expect(st.cameras.map((c) => c.shotId)).toContain(shotId);
    });
    it('a loose scene with people but no camera yet survives too', async () => {
        const { sceneId } = coverageSceneFor(LOC);
        C.pickRoom(sceneId, 'bar');
        addCoveragePeople(sceneId, ['ch-maya']);
        await reload();
        expect(proj().scenes.some((x) => x.id === sceneId)).toBe(true);
    });
});

describe('2. recovery: a project saved after the old purge', () => {
    it('the dropped scene comes back (same id, hidden, attachedTo the screenplay scene); cameras + out points + + Camera work', async () => {
        const { sceneId, shotId } = blockAndAttach();
        await reload((p) => { p.scenes = p.scenes.filter((s) => s.id !== sceneId); });   // what the old load did
        const s = proj().scenes.find((x) => x.id === sceneId)!;
        expect(s).toMatchObject({ loose: true, attachedTo: 'sc-kitchen', heading: 'The Bar' });
        const st = coverageCardState(proj(), { sceneId, locationId: LOC })!;
        expect(st.sceneId).toBe('sc-kitchen');
        expect(st.cameras.find((c) => c.shotId === shotId)?.lineId).toBeTruthy();
        const cams = st.cameras.filter((c) => c.lineId);
        expect(planCable({ source: coverCard(sceneId), targetId: 'segment-s1', sourceKind: 'coverage', targetKind: 'shot', edges: [], cameras: cams.filter((c) => c.shotId === shotId) }).ok).toBe(true);
        expect(addCoverageCamera(sceneId).sceneId).toBe('sc-kitchen');
        // a second load adds nothing more
        await reload();
        expect(proj().scenes.filter((x) => x.id === sceneId)).toHaveLength(1);
    });
    it('before the reload the AD is told where the blocking went', async () => {
        const { sceneId } = blockAndAttach();
        useProjectStore.setState({ project: { ...proj(), scenes: proj().scenes.filter((s) => s.id !== sceneId) } } as never);
        expect(() => addCoverageCamera(sceneId)).toThrow(/moved into the screenplay scene "INT\. KITCHEN - DAY"/);
        const r = await tool('addCoverageCamera').run({ scene: sceneId }, {} as never);
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/INT\. KITCHEN - DAY/);
        const rc = await tool('readCoverage').run({ scene: sceneId }, {} as never);
        expect(rc.message).toMatch(/moved into the screenplay scene "INT\. KITCHEN - DAY"/);
    });
});

describe('3. not recoverable: plain words, never "no camera yet"', () => {
    it('card, cable rule and AD tools say the blocking can\'t be found', async () => {
        const gone = 'sc-gone';
        expect(coverageCardState(proj(), { sceneId: gone, locationId: LOC })).toBeNull();
        const msg = lostLooseMessage(proj(), gone);
        expect(msg).toBe('This card\'s blocking can\'t be found — it may have moved to a script scene. Open the Coverage page, or pick a location to start again.');
        const plan = planCable({ source: coverCard(gone), targetId: 'segment-s1', sourceKind: 'coverage', targetKind: 'shot', edges: [], cameras: [], lost: msg });
        expect(plan).toEqual({ ok: false, message: msg });
        expect(() => addCoverageCamera(gone)).toThrow(msg);
        expect(() => attachCoverageToScene(gone, 'sc-kitchen')).toThrow(msg);
        const r = await tool('addCoverageCamera').run({ scene: gone }, {} as never);
        expect(r.message).toMatch(/can't be found/);
        expect(r.message).not.toMatch(/no camera yet/);
    });
});

// @vitest-environment jsdom
/* AD-T6 (2026-11-06) — make / open a project from the AD. ONE ACTION, TWO DOORS: the header's Project menu
   (AppHeader) and the AD tools call the SAME functions in lib/project-open. Both swap the open project, so both
   ask first. A name that fits two projects is never guessed. A failed open is loud and never leaves an empty
   project in place of the director's. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const door = vi.hoisted(() => ({
    list: [] as Array<{ name: string; folderName: string; modifiedAt: string; source?: 'disk' | 'idb'; shotCount?: number }>,
    problems: [] as string[],
    listProjectsForMenu: vi.fn(),
    openProjectFromMenu: vi.fn(),
    startNewProject: vi.fn(),
}));
vi.mock('@/lib/project-open', () => ({
    listProjectsForMenu: door.listProjectsForMenu,
    openProjectFromMenu: door.openProjectFromMenu,
    startNewProject: door.startNewProject,
    lastProjectMenuList: () => door.list,
}));

import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { getADTool, AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { pickProject } from '@/lib/assistant-director/ad-project-tools';
import { LOOK_ONLY_TOOLS, cantClaimOf } from '@/lib/assistant-director/ad-honesty';
import { useProjectStore } from '@/stores/project-store';

const ROWS = [
    { name: 'Night Swim', folderName: 'p-swim-2', modifiedAt: '2026-11-05T15:12:00.000Z', source: 'idb' as const, shotCount: 12 },
    { name: 'Night Swim', folderName: 'p-swim-1', modifiedAt: '2026-10-01T09:00:00.000Z', source: 'idb' as const, shotCount: 3 },
    { name: 'The Lighthouse', folderName: 'p-light', modifiedAt: '2026-11-04T10:00:00.000Z', source: 'idb' as const, shotCount: 30 },
];

beforeEach(() => {
    vi.clearAllMocks();
    door.list = ROWS.map((r) => ({ ...r }));
    door.problems = [];
    door.listProjectsForMenu.mockImplementation(async () => ({ projects: door.list, problems: door.problems }));
    useProjectStore.getState().newProject('Current Film');
    door.startNewProject.mockImplementation(async (name: string) => {
        useProjectStore.getState().newProject(name);
        const p = useProjectStore.getState().project!;
        return { id: p.id, name: p.name };
    });
    door.openProjectFromMenu.mockImplementation(async (e: { name: string; folderName: string }) => {
        useProjectStore.getState().newProject(e.name);
        useProjectStore.setState((s) => ({ project: s.project ? { ...s.project, id: e.folderName } : s.project }));
        return { name: e.name };
    });
});

describe('one action, two doors: the Project menu and the AD call the same functions', () => {
    it('AppHeader imports New / Load / the list from lib/project-open and calls them', () => {
        const src = readFileSync(join(__dirname, '..', 'components', 'AppHeader.tsx'), 'utf8');
        expect(src).toMatch(/import \{ listProjectsForMenu, openProjectFromMenu, startNewProject \} from '@\/lib\/project-open';/);
        expect(src).toMatch(/await startNewProject\('Untitled'\)/);
        expect(src).toMatch(/await listProjectsForMenu\(\)/);
        expect(src).toMatch(/await openProjectFromMenu\(p\)/);
        // the old in-component copies are gone (no second door)
        expect(src).not.toMatch(/loadProjectByIdAsync/);
        expect(src).not.toMatch(/idbProjects/);
    });

    it('createProject → startNewProject(name) once; "Made and opened <name>"', async () => {
        const o = await executeADTool({ tool: 'createProject', args: { name: 'Second Draft' } }, { approved: true });
        expect(o.status).toBe('done');
        expect(door.startNewProject).toHaveBeenCalledTimes(1);
        expect(door.startNewProject).toHaveBeenCalledWith('Second Draft');
        expect(o.status === 'done' && o.result.message).toMatch(/^Made and opened Second Draft\./);
        expect(useProjectStore.getState().project!.name).toBe('Second Draft');
    });

    it('openProject → openProjectFromMenu(the menu row) once; "Opened <name>"', async () => {
        const o = await executeADTool({ tool: 'openProject', args: { project: 'the lighthouse' } }, { approved: true });
        expect(o.status).toBe('done');
        expect(door.openProjectFromMenu).toHaveBeenCalledTimes(1);
        expect(door.openProjectFromMenu.mock.calls[0][0]).toEqual(ROWS[2]);
        expect(o.status === 'done' && o.result.message).toMatch(/^Opened The Lighthouse\./);
    });

    it('listProjects → listProjectsForMenu: name, id, last saved, shots; look-only and free', async () => {
        const o = await executeADTool({ tool: 'listProjects', args: {} });
        expect(o.status).toBe('done');
        expect(door.listProjectsForMenu).toHaveBeenCalledTimes(1);
        const data = (o.status === 'done' ? o.result.data : null) as { projects: Array<Record<string, unknown>> };
        expect(data.projects[2]).toMatchObject({ name: 'The Lighthouse', id: 'p-light', shots: 30 });
        expect(String(data.projects[2].lastSaved)).toMatch(/Nov 4/);
        expect(LOOK_ONLY_TOOLS.has('listProjects')).toBe(true);
        expect(getADTool('listProjects')?.classification).toBe('reversible');
        expect(getADTool('listProjects')?.destroys).toBeUndefined();
    });
});

describe('both ask first (they swap the open project)', () => {
    it('createProject without a yes → needs-approval, nothing made; the card names the new and the saved project', async () => {
        const o = await executeADTool({ tool: 'createProject', args: { name: 'Second Draft' } });
        expect(o.status).toBe('needs-approval');
        expect(door.startNewProject).not.toHaveBeenCalled();
        if (o.status !== 'needs-approval') return;
        expect(o.prompt).toContain('"Second Draft"');
        expect(o.prompt).toContain('"Current Film" is saved first');
    });

    it('openProject without a yes → needs-approval, nothing opened; the card names the project and its date', async () => {
        const o = await executeADTool({ tool: 'openProject', args: { project: 'p-light' } });
        expect(o.status).toBe('needs-approval');
        expect(door.openProjectFromMenu).not.toHaveBeenCalled();
        if (o.status !== 'needs-approval') return;
        expect(o.prompt).toMatch(/Open "The Lighthouse" \(last saved Nov 4/);
    });
    it('a stale list that does not know the project still asks (never opens unasked)', async () => {
        door.list = [];
        const o = await executeADTool({ tool: 'openProject', args: { project: 'p-light' } });
        expect(o.status).toBe('needs-approval');
        expect(door.openProjectFromMenu).not.toHaveBeenCalled();
    });
});

describe('never guess a project', () => {
    it('two projects with the same name → a loud "which one" with both dates and ids; nothing opens', async () => {
        const o = await executeADTool({ tool: 'openProject', args: { project: 'Night Swim' } }, { approved: true });
        expect(o.status).toBe('error');
        expect(door.openProjectFromMenu).not.toHaveBeenCalled();
        const msg = o.status === 'error' ? o.result.message : '';
        expect(msg).toMatch(/2 projects fit "Night Swim"/);
        expect(msg).toContain('id p-swim-2');
        expect(msg).toContain('id p-swim-1');
        expect(msg).toMatch(/last saved Nov 5/);
        expect(msg).toMatch(/last saved Oct 1/);
        expect(msg).toMatch(/Ask the director which one/);
    });

    it('the id picks exactly one of the two', async () => {
        const o = await executeADTool({ tool: 'openProject', args: { project: 'p-swim-1' } }, { approved: true });
        expect(o.status).toBe('done');
        expect(door.openProjectFromMenu.mock.calls[0][0].folderName).toBe('p-swim-1');
    });

    it('pickProject: unknown name → error; a part that fits one → that one; a part that fits two → choices', () => {
        expect('error' in pickProject(ROWS, 'Moonrise')).toBe(true);
        expect(pickProject(ROWS, 'lighthouse')).toEqual({ entry: ROWS[2] });
        const two = pickProject(ROWS, 'swim');
        expect('choices' in two && two.choices.map((c) => c.folderName)).toEqual(['p-swim-2', 'p-swim-1']);
    });
});

describe('loud errors', () => {
    it('a failed open says why and that no empty project took its place', async () => {
        door.openProjectFromMenu.mockRejectedValueOnce(new Error('Could not load "The Lighthouse" from local storage — "Current Film" is open again'));
        const o = await executeADTool({ tool: 'openProject', args: { project: 'p-light' } }, { approved: true });
        expect(o.status).toBe('error');
        const msg = o.status === 'error' ? o.result.message : '';
        expect(msg).toContain('Could not load "The Lighthouse" from local storage');
        expect(msg).toContain('"Current Film" is open again');
        expect(msg).toContain('No empty project was saved in its place');
    });

    it('an unknown project names the list tool; a missing name for a new project is refused', async () => {
        const o = await executeADTool({ tool: 'openProject', args: { project: 'Moonrise' } }, { approved: true });
        expect(o.status === 'error' ? o.result.message : '').toMatch(/no project called "Moonrise".*listProjects/);
        const n = await executeADTool({ tool: 'createProject', args: { name: '   ' } }, { approved: true });
        expect(n.status).toBe('error');
        expect(door.startNewProject).not.toHaveBeenCalled();
    });
});

describe('registry + honesty', () => {
    it('the three are in Project (every page), after every older tool', () => {
        const keys = AD_TOOLS.map((t) => t.key);
        expect(keys.slice(-151, -147)).toEqual(['listProjects', 'createProject', 'openProject', 'deleteScene']); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); rehearsal-5 +1 2026-11-28 (setClipOn); coat-versions +1 2026-11-26 (setBiblePictureVersion); leftovers-ad +1 2026-11-26 (keepShotTake); muybridge-playhead +1 2026-11-26 (setPlayhead); bible-page +4 2026-11-26 (renameBibleCard, setPersonOnScreen, setLocationDetails, setLookRows); coverage-page +4 2026-11-25 (askCinematographer, useCinematographerPicks, removeGroupArea, removeGroupWalk); storyboard-doors-3 +5 2026-11-25; F-9 +switchTimeline 2026-11-24; Finish the film +finishFilm 2026-11-23; AD-FIX F2 +2 (listLineReads, setApproval); S24 +5 voice / line-read tools; Step 3 +11 technical-script tools; Step 2 readScriptAgain +1; gpu-smoke-fixes-2 saveProjectToCloud +1; gpu-activity cancelGpuJob +1; gpu-test-holes lookAtPicture +1; ad-takes-drawer showTakesDrawer +1; AD-F9 appended showBinItem + renameBinItem; GRID 4e listModels; TOOLS-G3 readToolEngines + TOOLS-D2 +2; TOOLS-H4 +4; REPORTS-C +1; TOOLS-AD5 +1; TOOLS-AD6 +1 ; AD-DOOR-1 +9 canvas card tools ; AD-DOOR-2 +17 ; AD-DOOR-3 +10 ; Job 1 Bible-on-canvas +2 ; Job 2 pickLocationRoom +1 ; Job 3 Coverage & Blocking +2 ; clip-move moveClips +1 ; clip-relink relinkShotClip +1 // canvas doors appended readCanvas + cropOnCanvas + exportShotAudio (+3) ; muybridge-holes appended deleteBinItem +1 (openSettings removed by owner) ; LTX citizens +2 listGpuTools / checkClipTakes ; Training Studio +4 ; Training captionTrainingClips +1; Long trainings +continueTraining 2026-11-19; set-viewer +2 2026-11-29 (openLocationSet, takeSetPicture); previs-1 +1 2026-11-30 (setPersonAction)
        for (const k of ['listProjects', 'createProject', 'openProject']) expect(getADTool(k)?.area).toBe('project');
    });
    it('a false "I can\'t make / open a project" is caught', () => {
        expect(cantClaimOf("I can't create a new project from here.")?.key).toBe('createProject');
        expect(cantClaimOf("I'm unable to switch to another project.")?.key).toBe('createProject');
    });
});

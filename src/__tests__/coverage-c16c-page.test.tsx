// @vitest-environment jsdom
/* Coverage C16c — the owner's review, on the page and through both doors (button + AD).
   - item 1/2/7/8: no Align buttons · Blocking reads as a button · one small "Advanced" on/off · ONE "Film rules" tab
   - item 3: ONE shot list — margin-only lines sit once, in script order, between the right rows, with their words
   - item 4: the side shows only the setup tag; the pull-down shows the shot's exact size (one source)
   - item 9: who is in frame — "On:" on the row, bright on the diagram, in Model gets; the On picker = setSetupSubjects
   - item 10: crew move words — the movement word + a ghost END camera; ONE Ctrl+Z; Static removes it
   - item 12: link to next shot — saved (save → load), shown (bar + linked button), unlink, Ctrl+Z; the AD door */

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

{
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)),
        removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null,
        get length() { return m.size; },
    });
}
const saved = new Map<string, string>();
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async (p: { id: string }) => { saved.set(p.id, JSON.stringify(p)); },
        loadProject: async (id: string) => (saved.has(id) ? JSON.parse(saved.get(id)!) : null),
        deleteProject: async () => {}, listProjectIds: async () => [], listProjects: async () => [],
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { stShownIn, mountForMenus, stOptions } from './st-select-helpers';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { COVERAGE_PANEL_TABS, type SceneCoverage } from '@/lib/coverage';
import { HALL, SETUP_1A, SETUP_1B, SETUP_1C } from './coverage-fixture';
import { __resetCoverageUndo, undoCoverage } from '@/lib/undo/coverage-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { __resetADSteps } from '@/lib/undo/ad-step-undo';
import { openSceneCoverage, readSceneCoverage, setSetupSubjects } from '@/components/coverage/coverage-actions';
import { linesWithoutShot } from '@/lib/coverage';
import { setShotCamera } from '@/components/coverage/camera-actions';
import { setShotCameraMove, linkShotToNext, unlinkShotFromNext, linkedTakesOf, modelGetsOf } from '@/components/coverage/dance-actions';
import { linkShotToNextShot, setShotCamera as setShotCameraTool } from '@/lib/assistant-director/ad-coverage-tools';
import { CoverageWorkspace } from '@/components/coverage/CoveragePage';
import CameraCard from '@/components/coverage/CameraCard';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. KLOTHO HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The conductor raises the baton.' },
    { id: 'a2', type: 'action', text: 'The horns rise.' },
    { id: 'c1', type: 'character', text: 'CONDUCTOR' },
    { id: 'd1', type: 'dialogue', text: 'Again.' },
];
const at = (lineId: string) => ({ lineId, sentenceIndex: 0 });

function coverage(): SceneCoverage {
    return {
        sceneId: 'scene-1',
        floorPlan: { ...HALL, pieces: [{ id: 'piece-podium', name: 'podium', x: 20, y: 12 }] },
        setups: [SETUP_1A, SETUP_1B, SETUP_1C].map((s) => ({ ...s })),
        lines: [
            { id: 'l1', sceneId: 'scene-1', setupId: 's1a', size: 'WS', start: at('a1'), end: at('d1'), status: 'approved' },
            { id: 'l2', sceneId: 'scene-1', setupId: 's1b', size: 'MS', start: at('a1'), end: at('a1'), status: 'approved', shotId: 'shot-2' },
            { id: 'l3', sceneId: 'scene-1', setupId: 's1c', size: 'CU', start: at('a2'), end: at('a2'), status: 'proposed' },
        ],
        actorPositions: Object.fromEntries(HALL.actors.map((a) => [a.id, { ...a }])),
    };
}

function fixture(): Project {
    const p = createProject('Hall');
    const s1 = createScene('INT. KLOTHO HALL - NIGHT', 0); s1.id = 'scene-1';
    s1.characterIds = ['conductor'];
    p.scenes = [s1];
    p.shotRows = [
        createShotRow('scene-1', 0, 'The conductor', { id: 'shot-2', shotFraming: 'MS', shotComposition: 'single', movement: 'static', focalLength: '50mm' }),
        createShotRow('scene-1', 1, 'The final word', { id: 'shot-9', shotFraming: 'CU', sourceLineIds: ['d1'] }),
    ];
    p.bibleEntities = [
        { id: 'conductor', name: 'Conductor', type: 'character' } as never,
        { id: 'grp-front', name: 'Front row', type: 'character', isGroup: true } as never,
    ];
    p.coverage = { 'scene-1': coverage() };
    return p;
}

beforeEach(() => {
    saved.clear();
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Hall', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    // STEP 1: opening the scene gives the old margin-only lines (l1, l3) their shot rows — 1C and 1D, appended
    // after the shot list's 1A (shot-2) and 1B (shot-9). Nothing existing is renamed or moved.
    openSceneCoverage('scene-1');
    __resetCoverageUndo();
    __resetUndoOrder();
    __resetADSteps();
});

const cov = () => readSceneCoverage('scene-1')!;
const row = (id: string) => useProjectStore.getState().project!.shotRows.find((r) => r.id === id)!;
/** SSR reads a store's INITIAL state (zustand getServerSnapshot): seed it with the live project for the render. */
const page = (extra: Partial<React.ComponentProps<typeof CoverageWorkspace>> = {}) => {
    const init = useProjectStore.getInitialState();
    const was = init.project;
    Object.assign(init, { project: useProjectStore.getState().project });
    try {
        return renderToStaticMarkup(
            <CoverageWorkspace initialSceneId="scene-1" project={useProjectStore.getState().project}
                lines={LINES} isHydrated hoveredShotId={null} shotSpans={new Map()} {...extra} />,
        );
    } finally { Object.assign(init, { project: was }); }
};
const visible = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const push = () => setShotCameraMove('scene-1', 'l2', { start: { x: 20, y: 25, aim: { x: 20, y: 13.5 } }, end: { x: 20, y: 18, aim: { x: 20, y: 13.5 } }, path: 'straight' });

describe('items 1, 2, 7, 8: the panel', () => {
    it('no Align buttons (the count stays); Blocking is an accent button; no "Advanced" (t_0f8c7b74); one "Film rules" tab', () => {
        const h = page();
        expect(h).not.toContain('Align page left');
        expect(visible(h)).toMatch(/\d+ shots/);
        expect(h).toMatch(/data-coverage-blocking-switch="" aria-pressed="false"[^>]*#f08a3c/);
        expect(h).not.toContain('data-coverage-advanced-switch');
        expect(h).not.toContain('aria-label="Simple or Advanced"');
        expect(COVERAGE_PANEL_TABS.map((t) => t.label)).toEqual(['Shots', 'Floor plan', 'Film rules']);
        expect(h).not.toContain('data-coverage-tab="film-rules"');
    });
    it('the Film rules tab shows the scene\'s notes AND every rule once', () => {
        const h = page({ initialTab: 'rules' });
        expect(h).toContain('data-coverage-rules="notes"');
        expect(h).toContain('data-coverage-rules="rules"');
        expect(h.match(/data-film-rule="180-line"/g)?.length).toBe(1);
        expect(page({ initialTab: 'film-rules' })).toMatch(/data-coverage-tab="rules"[^>]*>|aria-selected="true"[^>]*data-coverage-tab="rules"/);
    });
    it('with Blocking on, the diagram header has Full screen and no "Advanced" (t_0f8c7b74)', () => {
        const h = page({ initialBlocking: true });
        const head = h.slice(h.indexOf('data-blocking-diagram'), h.indexOf('data-blocking-room-box'));
        expect(head).not.toContain('data-coverage-advanced-switch');
        expect(visible(head)).not.toContain('Advanced');
        expect(head).toContain('Full screen');
    });
});

describe('item 3 / STEP 1: ONE shot list — a margin line IS a shot', () => {
    it('STEP 1b: opening Coverage never makes a shot row — an old margin-only line stays without one until Write makes the shot', () => {
        const old = fixture();
        const p = useProjectStore.getState().project!;
        expect(p.shotRows.map((r) => r.id).sort()).toEqual(old.shotRows.map((r) => r.id).sort());
        expect(linesWithoutShot(p.coverage!['scene-1'], p.shotRows).map((l) => l.id)).toEqual(['l1', 'l3']);
        expect([row('shot-2').order, row('shot-9').order]).toEqual([0, 1]);
        const h = page();
        expect(h).toContain('data-shot-id="shot-2"');
    });
});

describe('item 4: the side tag only; one source for the size', () => {
    it('the row\'s side shows the setup tag + "suggested" only (no cut size words)', () => {
        const h = page();
        const r = h.slice(h.indexOf('data-shot-id="shot-2"'), h.indexOf('shot-tl-rail', h.indexOf('data-shot-id="shot-2"')));
        expect(r).toContain('>1A<');            // STEP 1: the shot list's name (shot-2 is first), not a setup label
        expect(r).not.toContain('class="shot-tl-type ');
        expect(visible(r)).not.toMatch(/MEDIUM|Medium/);
    });
    it('a Medium Close-Up reads Medium Close-Up on the card\'s Size line too', () => {
        setShotCamera('shot-2', { size: 'MCU' });
        const h = renderToStaticMarkup(<CameraCard shot={row('shot-2')} onClose={() => {}} />);
        expect(h).toContain('Size: Medium Close-Up');   // t_bf38c5aa: read-only, no Size menu
        expect(h).toContain('Reads as: <b>Medium Close-Up');
    });
});

describe('item 9: who is in frame', () => {
    it('the row says only its name (STEP 2 item 10: no "On: Conductor" side text); the diagram draws the conductor bright; the camera menu SAYS who it sees (no picker)', () => {
        const h = page({ initialBlocking: true, initialBlockingMenu: true });
        expect(visible(h)).not.toContain('On: Conductor');
        expect(h).toMatch(/data-blocking-actor="conductor" data-in-frame="true" opacity="1"/);
        expect(h).toMatch(/data-blocking-actor="horns" opacity="0.45"/);
        // t_4dcfdfab: no "Who's in it" picker in the camera — one read-only "Sees:" line (the dots in the cone)
        expect(h).not.toContain('data-camera-row="who"');
        expect(h).toMatch(/data-camera-sees="">Sees: Conductor</);
        // t_4dcfdfab: the person inside the active camera's cone wears a thin ring in that camera's colour
        expect(h.match(/data-in-cone="s1b"/g)?.length).toBe(1);
    });
    it('two subjects → both in Model gets; the picker and the AD set the SAME thing (one Ctrl+Z)', async () => {
        setSetupSubjects('scene-1', 's1b', ['conductor', 'grp-front']);
        expect(modelGetsOf('scene-1', 'l2')).toMatch(/conductor and the front row/i);
        // t_d80c22d5: In frame follows the count (a background group = Group), in the SAME Ctrl+Z step
        expect(row('shot-2').shotComposition).toBe('group');
        expect(undoCoverage().ok).toBe(true);
        expect(cov().setups.find((s) => s.id === 's1b')!.subjectIds).toEqual(['conductor']);
        expect(row('shot-2').shotComposition).not.toBe('group');
    });
});

describe('item 10: crew move words', () => {
    it('Dolly left: the shot saves "dolly", the diagram gets a ghost END camera; ONE Ctrl+Z undoes both', () => {
        setShotCamera('shot-2', { move: 'Dolly left' });
        expect(row('shot-2').movement).toBe('dolly');
        expect(cov().cameraMoves!.l2.term).toBe('dolly-left');
        const h = page({ initialBlocking: true });
        expect(h).toContain('data-ghost-camera="l2"');
        expect(undoCoverage().ok).toBe(true);
        expect(row('shot-2').movement).toBe('static');
        expect(cov().cameraMoves?.l2).toBeUndefined();
    });
    it('the pull-down shows the crew words and the saved term; Static removes the move', async () => {
        setShotCamera('shot-2', { move: 'push in' });
        const h = renderToStaticMarkup(<CameraCard shot={row('shot-2')} moveTerm={cov().cameraMoves!.l2.term} onClose={() => {}} />);
        expect(h).toContain('data-camera-row="move"');
        expect(stShownIn(h, 'push-in', 'Push in')).toBe(true);
        const m = await mountForMenus(<CameraCard shot={row('shot-2')} moveTerm={cov().cameraMoves!.l2.term} onClose={() => {}} />);
        const words = (await stOptions(m.host.querySelector('[data-camera-row="move"] button.st-select')!)).map(r => r.text);
        m.unmount();
        for (const w of ['Dolly left', 'Track (follow subject)', 'Arc (orbit)', 'Crane up']) expect(words).toContain(w);
        setShotCamera('shot-2', { move: 'static' });
        expect(cov().cameraMoves?.l2).toBeUndefined();
    });
    it('the AD door says the same words', async () => {
        const r = await setShotCameraTool.run({ shot: '1A', move: 'orbit' });
        expect(r.ok, r.message).toBe(true);
        expect(cov().cameraMoves!.l2.term).toBe('arc');
        expect(cov().cameraMoves!.l2.path).toBe('circle');
    });
    it('no click-the-floor aiming: the help says drag', () => {
        // t_acff128a: the hint lives in the "?" (its tooltip; the key sheet when open)
        expect(page({ initialBlocking: true })).toMatch(/data-blocking-keys=""[^>]*title="Drag anything to move it/);
        expect(visible(page({ initialBlocking: true }))).not.toContain('Shift+click');
    });
});

describe('item 12: link to next shot', () => {
    it('link → saved, shown (the row bar, the diagram button, one unbroken path), round-trips save → load', async () => {
        push();
        expect(linkShotToNext('scene-1', 'l2')).toBe('l1');
        expect(cov().cameraMoves!.l1.chainFrom).toBe('l2');
        expect(linkedTakesOf('scene-1')).toEqual([['l2', 'l1']]);
        const h = page({ initialBlocking: true });
        expect(h).toContain('data-shot-link="shot-2"');
        expect(h).toContain('data-blocking-link="linked"');
        // H-RT-6 (owner 2026-11-13): a link never makes a shot row — l1 had none, so it is still the shot-less "?"
        expect(visible(h)).toContain('Linked to ?');
        const p = useProjectStore.getState().project!;
        useProjectStore.getState().saveNow();
        await new Promise((r) => setTimeout(r, 0));
        useProjectStore.setState({ project: null });
        expect(await useProjectStore.getState().loadProjectByIdAsync(p.id)).toBe(true);
        useScreenplayStore.setState({
            document: { version: 1, conceptId: 0, title: 'Hall', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
            isHydrated: true,
        });
        expect(linkedTakesOf('scene-1')).toEqual([['l2', 'l1']]);
    });
    it('unlink and Ctrl+Z are one step each', () => {
        push();
        linkShotToNext('scene-1', 'l2');
        unlinkShotFromNext('scene-1', 'l2');
        expect(cov().cameraMoves?.l1).toBeUndefined(); // H-RT-24: l1 had no move before the link → none after
        expect(undoCoverage().ok).toBe(true);
        expect(cov().cameraMoves!.l1.chainFrom).toBe('l2');
        expect(undoCoverage().ok).toBe(true);
        expect(cov().cameraMoves?.l1).toBeUndefined();
    });
    it('a still camera offers the link but says why it can\'t (loud), through the AD too', async () => {
        expect(page({ initialBlocking: true })).toContain('data-blocking-link="off"');
        const r = await linkShotToNextShot.run({ scene: '1', shot: '1A' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/holds still/);
        push();
        const ok = await linkShotToNextShot.run({ scene: '1', shot: '1A' });
        expect(ok.ok, ok.message).toBe(true);
        expect(cov().cameraMoves!.l1.chainFrom).toBe('l2');
        const un = await linkShotToNextShot.run({ scene: '1', shot: '1A', unlink: true });
        expect(un.ok, un.message).toBe(true);
        expect(cov().cameraMoves?.l1).toBeUndefined(); // H-RT-24: back to its own (no) move
    });
});

describe('t_0f8c7b74: EVERY shot row can be hovered and picked (a shot with no line gets its camera)', () => {
    it('a shot row with no coverage line → pick → it has a setup + line (by shot id) and is the picked shot; ONE Ctrl+Z', async () => {
        const { giveShotACamera } = await import('@/components/coverage/coverage-actions');
        expect(cov().lines.some((l) => l.shotId === 'shot-9')).toBe(false);
        const setupsBefore = cov().setups.length;
        const line = giveShotACamera('scene-1', 'shot-9');
        expect(line.shotId).toBe('shot-9');
        expect(cov().setups.some((s) => s.id === line.setupId)).toBe(true);
        expect(cov().setups.length).toBe(setupsBefore + 1);
        // picking it again keeps the same camera (never a second one)
        expect(giveShotACamera('scene-1', 'shot-9').id).toBe(line.id);
        expect(cov().setups.length).toBe(setupsBefore + 1);
        // the page shows it as the picked shot once it has its line (selected = the line's shot)
        const h = page({ initialBlocking: true });
        expect(h).toMatch(/data-shot-row="shot-9"/);
        undoCoverage();
        expect(cov().lines.some((l) => l.shotId === 'shot-9')).toBe(false);
        expect(cov().setups.length).toBe(setupsBefore);
    });
    it('a shot that is not in the list fails loudly in plain words', async () => {
        const { giveShotACamera } = await import('@/components/coverage/coverage-actions');
        expect(() => giveShotACamera('scene-1', 'nope')).toThrow('That shot is not in the shot list any more.');
    });
    it('the page picks by data-shot-row (on EVERY row), not data-shot-id (only on rows with a line) — and gives a camera first', async () => {
        const { readFileSync } = await import('node:fs');
        const src = readFileSync('src/components/coverage/CoveragePage.tsx', 'utf8');
        expect(src).toContain("closest?.('[data-shot-row]')");
        expect(src).not.toContain("closest?.('[data-shot-id]')");
        expect(src).toMatch(/const made = lineIdForPick\(shotId\);/);
        const h = page();
        expect(h).toMatch(/data-shot-row="shot-9"/);            // the line-less row is a pickable row
    });
    it('hovering a line-less row lights it (same shared hover as rows with a line)', async () => {
        const { useShotLinkStore } = await import('@/stores/shot-link-store');
        // the server render reads the store's first state (same trick page() uses for the project)
        const init = useShotLinkStore.getInitialState();
        const was = init.hoveredShotId;
        init.hoveredShotId = 'shot-9';
        useShotLinkStore.getState().setHovered('shot-9');
        try {
            const h = page();
            expect(h).toMatch(/class="shot-timeline-item[^"]*is-hover-linked[^"]*"[^>]*data-shot-row="shot-9"/);
        } finally { init.hoveredShotId = was; useShotLinkStore.getState().setHovered(null); }
    });
    it('the AD door: giveShotACamera by shot name, same action', async () => {
        const { giveShotACamera } = await import('@/lib/assistant-director/ad-coverage-tools');
        const r = await giveShotACamera.run({ scene: '1', shot: '1B' });
        expect(r.ok, r.message).toBe(true);
        expect(cov().lines.some((l) => l.shotId === 'shot-9')).toBe(true);
    });
    it('no Advanced button anywhere; the camera card always shows Angle, Height and Aperture', () => {
        const h = page({ initialBlocking: true, initialBlockingMenu: true });
        expect(h).not.toMatch(/>\s*Advanced\s*</);
        const card = renderToStaticMarkup(<CameraCard shot={row('shot-2')} onClose={() => {}} />);
        for (const r of ['angle', 'aperture']) expect(card).toContain(`data-camera-row="${r}"`);
        expect(card).toMatch(/Height|eye level/i);
    });
});

describe('t_637dd033: picking a shot reuses its leftover empty camera', () => {
    const putSetup = (lineIds: string[], x = 0, y = 0) => {
        const p = useProjectStore.getState().project!;
        const c = p.coverage!['scene-1'];
        useProjectStore.setState({ project: { ...p, coverage: { ...p.coverage, 'scene-1': {
            ...c, setups: [...c.setups, { id: 'setup-shot-9', label: '', x, y, aim: { x: 0, y: -1 }, subjectIds: [], lineIds, order: 9 }],
        } } } });
    };
    it('an orphan setup (dead + duplicate script lines, no margin line) → pick → line made, setup reused, lineIds = [new]', async () => {
        const { giveShotACamera } = await import('@/components/coverage/coverage-actions');
        putSetup(['spl-dead', 'spl-dead'], 7, 5);
        const setupsBefore = cov().setups.length;
        const line = giveShotACamera('scene-1', 'shot-9');
        expect(line.shotId).toBe('shot-9');
        expect(line.setupId).toBe('setup-shot-9');
        expect(cov().setups.length).toBe(setupsBefore);
        const s = cov().setups.find((x) => x.id === 'setup-shot-9')!;
        expect(s.lineIds).toEqual(['d1']);
        expect([s.x, s.y]).toEqual([7, 5]);                      // a placed camera keeps its spot
        undoCoverage();                                          // ONE step
        expect(cov().lines.some((l) => l.shotId === 'shot-9')).toBe(false);
        expect(cov().setups.find((x) => x.id === 'setup-shot-9')!.lineIds).toEqual(['spl-dead', 'spl-dead']);
    });
    it('a setup that holds another shot\'s live line → the error names that shot', async () => {
        const { giveShotACamera } = await import('@/components/coverage/coverage-actions');
        putSetup(['a1']);
        const st = useProjectStore.getState();
        const shot2Line = cov().lines.find((l) => l.shotId === 'shot-2')!;
        st.updateCoverageLine('scene-1', shot2Line.id, { setupId: 'setup-shot-9' });
        expect(() => giveShotACamera('scene-1', 'shot-9')).toThrow(/Shot 1B's camera is used by 1A/);
    });
    it('removing a shot\'s line cleans its kept setup\'s dead and duplicate script lines', async () => {
        const { giveShotACamera, removeLine } = await import('@/components/coverage/coverage-actions');
        const line = giveShotACamera('scene-1', 'shot-9');
        const p = useProjectStore.getState().project!;
        useProjectStore.getState().updateCoverageSetup('scene-1', line.setupId, { lineIds: ['d1', 'spl-dead', 'd1'] });
        expect(p).toBeTruthy();
        removeLine('scene-1', line.id);
        expect(cov().setups.find((x) => x.id === line.setupId)!.lineIds).toEqual(['d1']);
    });
});

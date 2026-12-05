/* Job 14 (t_4ebb0498) — "Rebuild shot list": an old saved list still holds rows made before Film Rule −1
   (a row whose moment is only the scene heading). ONE action cleans those rows and fills the list back with the
   SAME cover-scene path. Two doors: the page button AND the AD tool call `rebuildShotList`. */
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
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => null, deleteProject: async () => {},
        listProjectIds: async () => [], listProjects: async () => [],
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));
// spy on the ONE function both doors call (the real code still runs)
vi.mock('@/components/coverage/coverage-actions', async (orig) => {
    const m = await orig<typeof import('@/components/coverage/coverage-actions')>();
    return { ...m, rebuildShotList: vi.fn(m.rebuildShotList) };
});

import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { unfilmableShots, unfilmableReason } from '@/lib/coverage';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { __resetCoverageUndo, undoCoverage } from '@/lib/undo/coverage-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { __resetADSteps } from '@/lib/undo/ad-step-undo';
import { openSceneCoverage, readSceneCoverage, rebuildShotList, RoomReplaceNeeded } from '@/components/coverage/coverage-actions';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: "INT. ROSIE'S DINER - DAY" },
    { id: 'a1', type: 'action', text: 'MAYA slides into the booth. SAL wipes the counter.' },
    { id: 'c1', type: 'character', text: 'SAL' },
    { id: 'd1', type: 'dialogue', text: 'You came back.' },
    { id: 'c2', type: 'character', text: 'MAYA' },
    { id: 'd2', type: 'dialogue', text: 'Not for you.' },
];

function maya(): Project {
    const p = createProject('Maya Test');
    p.id = 'proj-maya';
    const s = createScene("INT. ROSIE'S DINER - DAY", 0);
    s.id = 'scene-1';
    s.characterIds = ['ent-sal', 'ent-maya'];
    p.scenes = [s];
    p.bibleEntities = [
        { id: 'ent-sal', name: 'Sal', type: 'character' },
        { id: 'ent-maya', name: 'Maya', type: 'character' },
    ] as never;
    p.shotRows = [
        createShotRow('scene-1', 0, "Establish INT. ROSIE'S DINER - DAY", { id: 'shot-head', shotFraming: 'WS', sourceLineIds: ['h1'] }),
        createShotRow('scene-1', 1, 'Sal: You came back.', { id: 'shot-sal', shotFraming: 'MS', sourceLineIds: ['c1', 'd1'] }),
    ];
    return p;
}

const project = () => useProjectStore.getState().project!;
const snapshot = () => JSON.parse(JSON.stringify({ rows: project().shotRows, cov: project().coverage ?? null }));

function changes(fn: () => void): number {
    let n = 0;
    const off = useProjectStore.subscribe((s, p) => { if (s.project !== p.project) n++; });
    try { fn(); } finally { off(); }
    return n;
}

beforeEach(() => {
    vi.mocked(rebuildShotList).mockClear();
    useProjectStore.setState({ project: maya() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Maya', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    __resetCoverageUndo();
    __resetUndoOrder();
    __resetADSteps();
});

describe('unfilmableShots (pure, by id)', () => {
    it('returns only the heading row', () => {
        expect(unfilmableShots(maya().shotRows, LINES)).toEqual(['shot-head']);
    });

    it('the heading as the moment counts even when the row links a real line; cue-only and no-line rows count too', () => {
        const rows = [
            createShotRow('scene-1', 0, "Establish INT. ROSIE'S DINER - DAY", { id: 'x1', sourceLineIds: ['a1'] }),
            createShotRow('scene-1', 1, 'SAL', { id: 'x2', sourceLineIds: ['c1'] }),
            createShotRow('scene-1', 2, 'Something', { id: 'x3' }),
            createShotRow('scene-1', 3, 'Maya slides in', { id: 'x4', sourceLineIds: ['h1', 'a1'] }),
            createShotRow('scene-1', 4, 'EXT. STREET - NIGHT', { id: 'x5', sourceLineIds: ['a1'] }),
        ];
        expect(unfilmableShots(rows, LINES)).toEqual(['x1', 'x2', 'x3']);
        expect(unfilmableReason(rows[0], LINES)).toBe('only the scene heading');
        expect(unfilmableReason(rows[1], LINES)).toBe('only a character name');
        expect(unfilmableReason(rows[2], LINES)).toBe('no script lines');
        expect(unfilmableReason(rows[3], LINES)).toBeNull();
    });

    it('same input, same answer', () => {
        expect(unfilmableShots(maya().shotRows, LINES)).toEqual(unfilmableShots(maya().shotRows, LINES));
    });
});

describe('rebuildShotList: remove the unfilmable rows, fill from the script, ONE undo step', () => {
    const ask = (fn: () => void): unknown => { let err: unknown; try { fn(); } catch (e) { err = e; } return err; };

    it('any removal without replace → asks first, names the shot + reason, nothing changed', () => {
        openSceneCoverage('scene-1');
        const before = project();
        let err: unknown;
        expect(changes(() => { err = ask(() => rebuildShotList('scene-1')); })).toBe(0);
        expect(err).toBeInstanceOf(RoomReplaceNeeded);
        expect((err as RoomReplaceNeeded).question).toBe('Rebuilding the shot list removes 1A — only the scene heading. Remove it?');
        expect(project()).toBe(before);
    });

    it('a hand-made row (no script lines) is never removed silently; the question lists EVERY shot', () => {
        const p = maya();
        p.shotRows.push(createShotRow('scene-1', 2, 'Maya looks out the window', { id: 'shot-hand' }));
        p.shotRows[2].media = { imageRef: 'shot-image:shot-hand' };
        useProjectStore.setState({ project: p });
        const before = project();
        const err = ask(() => rebuildShotList('scene-1'));
        expect(err).toBeInstanceOf(RoomReplaceNeeded);
        expect((err as RoomReplaceNeeded).question).toBe(
            'Rebuilding the shot list removes 2 shots: 1A — only the scene heading; 1C — no script lines, has a picture. Remove them?');
        expect(project()).toBe(before);
        expect(project().shotRows.some((r) => r.id === 'shot-hand')).toBe(true);
    });

    it('nothing to remove → fills from the script without asking', () => {
        const p = maya();
        p.shotRows = p.shotRows.filter((r) => r.id !== 'shot-head');
        useProjectStore.setState({ project: p });
        let out!: ReturnType<typeof rebuildShotList>;
        expect(changes(() => { out = rebuildShotList('scene-1'); })).toBeGreaterThan(0);
        expect(out.removed).toEqual([]);
        expect(out.added).toBeGreaterThan(0);
        expect(out.message).toMatch(/^Every shot is a real moment\. Added \d+ shots? from the script\.$/);
        expect(project().shotRows.some((r) => r.id === 'shot-sal')).toBe(true);
    });

    it('with replace: removes the heading row, keeps the good row, adds the cover-scene shots; Ctrl+Z restores the exact before', () => {
        openSceneCoverage('scene-1');
        const before = snapshot();
        const good = project().shotRows.find((r) => r.id === 'shot-sal')!;
        let out!: ReturnType<typeof rebuildShotList>;
        expect(changes(() => { out = rebuildShotList('scene-1', { replace: true }); })).toBeGreaterThan(0);
        expect(out.removed).toEqual(['1A']);
        expect(out.added).toBeGreaterThan(0);
        expect(out.message).toMatch(/^Removed 1A \(only the scene heading\)\. Added \d+ shots? from the script\.$/);
        const rows = project().shotRows.filter((r) => r.sceneId === 'scene-1');
        expect(rows.some((r) => r.id === 'shot-head')).toBe(false);
        const keep = rows.find((r) => r.id === 'shot-sal')!;
        expect(keep.action).toBe(good.action);
        expect(rows.length).toBe(1 + out.added);
        expect(unfilmableShots(rows, LINES)).toEqual([]);
        const cov = readSceneCoverage('scene-1')!;
        expect(cov.lines.some((l) => l.shotId === 'shot-head')).toBe(false);
        expect(cov.lines.filter((l) => l.shotId !== 'shot-sal').length).toBeGreaterThanOrEqual(out.added); // owner 2026-12-04: new lines are plain (no 'proposed')

        expect(undoCoverage().ok).toBe(true);
        expect(snapshot()).toEqual(before);
        expect(undoCoverage().ok).toBe(false); // it was ONE step
    });

    it('works on a scene never opened (seeded inside the same step)', () => {
        const out = rebuildShotList('scene-1', { replace: true });
        expect(out.removed).toEqual(['1A']);
        expect(unfilmableShots(project().shotRows, LINES)).toEqual([]);
    });

    it('a heading row with a picture and no replace → asks first; nothing changed', () => {
        const p = maya();
        p.shotRows[0].media = { imageRef: 'shot-image:shot-head' };
        useProjectStore.setState({ project: p });
        const before = project();
        let err: unknown;
        expect(changes(() => { try { rebuildShotList('scene-1'); } catch (e) { err = e; } })).toBe(0);
        expect(err).toBeInstanceOf(RoomReplaceNeeded);
        expect((err as RoomReplaceNeeded).question).toBe('Rebuilding the shot list removes 1A — only the scene heading, has a picture. Remove it?');
        expect(project()).toBe(before);
        // yes → it goes
        const out = rebuildShotList('scene-1', { replace: true });
        expect(out.removed).toEqual(['1A']);
    });

    it('a second run says "Nothing to rebuild" and changes nothing', () => {
        rebuildShotList('scene-1', { replace: true });
        let out!: ReturnType<typeof rebuildShotList>;
        expect(changes(() => { out = rebuildShotList('scene-1'); })).toBe(0);
        expect(out.removed).toEqual([]);
        expect(out.added).toBe(0);
        expect(out.message).toBe('Nothing to rebuild — every shot is a real moment.');
    });

    it('loud on a bad scene id', () => {
        expect(() => rebuildShotList('nope')).toThrow(/not in this project/);
    });
});

describe('page button', () => {
    it('"Rebuild shot list" sits right after "Cover this scene", same plain text style', async () => {
        const React = await import('react');
        const { renderToStaticMarkup } = await import('react-dom/server');
        const { CoverageWorkspace } = await import('@/components/coverage/CoveragePage');
        openSceneCoverage('scene-1');
        const h = renderToStaticMarkup(React.createElement(CoverageWorkspace, {
            initialSceneId: 'scene-1', project: project(), lines: LINES, isHydrated: true, hoveredShotId: null, shotSpans: new Map(),
        }));
        const cover = h.indexOf('>Cover this scene</button>'), rebuild = h.indexOf('>Rebuild shot list</button>');
        expect(cover).toBeGreaterThan(0);
        expect(rebuild).toBeGreaterThan(cover);
        const tag = (i: number) => h.slice(h.lastIndexOf('<button', i), i);
        expect(tag(rebuild)).toContain('data-coverage-rebuild');
        const cls = (t: string) => /class="([^"]*)"/.exec(t)![1];
        expect(cls(tag(rebuild))).toBe(cls(tag(cover)));
    });
});

describe('two doors: the AD tool calls the SAME function', () => {
    it('rebuildShotList tool → a.rebuildShotList; a removal comes back as the question, nothing changed', async () => {
        const { executeADTool } = await import('@/lib/assistant-director/ad-executor');
        const r = await executeADTool({ tool: 'rebuildShotList', args: { scene: '1' } });
        expect(r.status).not.toBe('done');
        expect(rebuildShotList).toHaveBeenCalledWith('scene-1', { replace: false });
        expect(JSON.stringify(r)).toContain('Rebuilding the shot list removes 1A — only the scene heading. Remove it?');
        expect(project().shotRows.some((x) => x.id === 'shot-head')).toBe(true);
    });

    it('after the yes, replace=true removes it (same function)', async () => {
        const { AD_COVERAGE_TOOLS } = await import('@/lib/assistant-director/ad-coverage-tools');
        const t = AD_COVERAGE_TOOLS.find((x) => x.key === 'rebuildShotList')!;
        const r = await t.run({ scene: '1', replace: true });
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/^Removed 1A \(only the scene heading\)\./);
        expect(rebuildShotList).toHaveBeenCalledWith('scene-1', { replace: true });
        expect(project().shotRows.some((x) => x.id === 'shot-head')).toBe(false);
    });

    it('a picture on the row → the tool says what would go and changes nothing', async () => {
        const p = maya();
        p.shotRows[0].media = { imageRef: 'shot-image:shot-head' };
        useProjectStore.setState({ project: p });
        const { executeADTool } = await import('@/lib/assistant-director/ad-executor');
        const r = await executeADTool({ tool: 'rebuildShotList', args: { scene: '1' } });
        expect(r.status).not.toBe('done');
        expect(project().shotRows.some((x) => x.id === 'shot-head')).toBe(true);
    });

    it('destroys asks first only with replace', async () => {
        const { AD_COVERAGE_TOOLS } = await import('@/lib/assistant-director/ad-coverage-tools');
        const t = AD_COVERAGE_TOOLS.find((x) => x.key === 'rebuildShotList')!;
        expect(t.destroys!({ scene: '1' })).toBeNull();
        expect(t.destroys!({ scene: '1', replace: true })).toMatch(/^Rebuild the shot list of scene 1 and remove/);
    });
});

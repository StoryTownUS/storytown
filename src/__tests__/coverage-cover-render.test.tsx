/* Coverage C5 (t_067fe662): "Cover this scene" + "Approve all" — one function each, ONE store
   change each, read back; the page buttons and the AD tools (two doors) call the SAME function. */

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
// spy on the ONE function each door calls (the real code still runs)
vi.mock('@/components/coverage/coverage-actions', async (orig) => {
    const m = await orig<typeof import('@/components/coverage/coverage-actions')>();
    return { ...m, coverScene: vi.fn(m.coverScene), approveAllProposed: vi.fn(m.approveAllProposed) };
});

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { CoverageWorkspace } from '@/components/coverage/CoveragePage';
import {
    approveAllProposed, coverScene, openSceneCoverage, readSceneCoverage,
} from '@/components/coverage/coverage-actions';
import { check180Line, hasSpot, sceneFloorPlan, sizeLabel } from '@/lib/coverage';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. CONCERT HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'MAESTRO faces VIOLA across the stand.' },
    { id: 'c1', type: 'character', text: 'MAESTRO' },
    { id: 'd1', type: 'dialogue', text: 'From the top.' },
    { id: 'c2', type: 'character', text: 'VIOLA' },
    { id: 'd2', type: 'dialogue', text: 'Again?' },
];

function fixture(): Project {
    const p = createProject('Klotho');
    p.id = 'proj-klotho';
    const s1 = createScene('INT. CONCERT HALL - NIGHT', 0); s1.id = 'scene-1';
    s1.characterIds = ['ent-maestro', 'ent-viola'];
    p.scenes = [s1];
    p.bibleEntities = [
        { id: 'ent-maestro', name: 'Maestro', type: 'character' },
        { id: 'ent-viola', name: 'Viola', type: 'character' },
    ] as never;
    p.shotRows = [
        createShotRow('scene-1', 0, 'Wide of the hall', { id: 'shot-a', shotFraming: 'WS', sourceLineIds: ['h1', 'a1', 'c1', 'd1', 'c2', 'd2'] }),
        createShotRow('scene-1', 1, 'Close on Maestro', { id: 'shot-b', shotFraming: 'CU', sourceLineIds: ['c1', 'd1'] }),
        createShotRow('scene-1', 2, 'Close on Viola', { id: 'shot-c', shotFraming: 'CU', sourceLineIds: ['c2', 'd2'] }),
    ];
    return p;
}

const html = () => renderToStaticMarkup(
    <CoverageWorkspace
        initialSceneId="scene-1"
        project={useProjectStore.getState().project}
        lines={useScreenplayStore.getState().document?.lines ?? []}
        isHydrated={useScreenplayStore.getState().isHydrated}
        hoveredShotId={null}
        shotSpans={new Map()}
       
    />,
);

function changes(fn: () => void): number {
    let n = 0;
    const off = useProjectStore.subscribe((s, p) => { if (s.project !== p.project) n++; });
    try { fn(); } finally { off(); }
    return n;
}

beforeEach(() => {
    vi.mocked(coverScene).mockClear();
    vi.mocked(approveAllProposed).mockClear();
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Klotho', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
});

describe('coverScene: propose → ONE store change → read back', () => {
    it('adds only what the scene lacks (the old Wide + Closes stay), as dashed lines on placed cameras', () => {
        openSceneCoverage('scene-1');
        const before = readSceneCoverage('scene-1')!;
        let out!: ReturnType<typeof coverScene>;
        expect(changes(() => { out = coverScene('scene-1'); })).toBe(1);
        expect(out.added).toBe(2);
        expect(out.setups).toEqual(['1D', '1E']);
        expect(out.message).toBe('Added 2 dashed lines: 1D Medium, 1E Medium.');
        const cov = readSceneCoverage('scene-1')!;
        for (const l of before.lines) expect(cov.lines.find((x) => x.id === l.id)).toEqual(l);
        const added = cov.lines.filter((l) => !before.lines.some((b) => b.id === l.id));
        expect(added.map((l) => [l.status, sizeLabel(l.size), l.start.lineId, l.end.lineId])).toEqual([
            // Film Rule −1 (owner 2026-10-30): a line never starts on a character cue — c1/c2 snap to d1/d2
            ['proposed', 'Medium', 'd1', 'd1'],
            ['proposed', 'Medium', 'd2', 'd2'],
        ]);
        expect(cov.setups.find((s) => s.label === '1D')!.subjectIds).toEqual(['ent-maestro']);
        expect(cov.setups.find((s) => s.label === '1E')!.subjectIds).toEqual(['ent-viola']);
        expect(cov.setups.every(hasSpot)).toBe(true);
        expect(check180Line(sceneFloorPlan(cov), 'ent-maestro', 'ent-viola', cov.setups)).toEqual([]);
    });

    it('a second run adds nothing, changes nothing, and says so plainly', () => {
        coverScene('scene-1');
        const before = useProjectStore.getState().project;
        let out!: ReturnType<typeof coverScene>;
        expect(changes(() => { out = coverScene('scene-1'); })).toBe(0);
        expect(out.added).toBe(0);
        expect(out.setups).toEqual([]);
        expect(out.message).toMatch(/^Nothing to add/);
        expect(useProjectStore.getState().project).toBe(before);
    });

    it('a scene never opened is seeded and covered in the same ONE change', () => {
        expect(readSceneCoverage('scene-1')).toBeNull();
        let out!: ReturnType<typeof coverScene>;
        expect(changes(() => { out = coverScene('scene-1'); })).toBe(1);
        expect(readSceneCoverage('scene-1')!.lines).toHaveLength(5);
        expect(out.added).toBe(2);
    });

    it('never touches a decided (solid) line', () => {
        openSceneCoverage('scene-1');
        useProjectStore.getState().approveCoverageLine('scene-1', 'cline-shot-a');
        const wide = readSceneCoverage('scene-1')!.lines.find((l) => l.id === 'cline-shot-a')!;
        coverScene('scene-1');
        expect(readSceneCoverage('scene-1')!.lines.find((l) => l.id === 'cline-shot-a')).toEqual(wide);
    });

    it('loud on a bad scene id', () => {
        expect(() => coverScene('nope')).toThrow(/not in this project/);
    });
});

describe('approveAllProposed: every dashed line → solid, ONE change', () => {
    it('round-trips through the store; a second time approves 0', () => {
        coverScene('scene-1');
        let out!: ReturnType<typeof approveAllProposed>;
        expect(changes(() => { out = approveAllProposed('scene-1'); })).toBe(1);
        expect(out.approved).toBe(5);
        const cov = readSceneCoverage('scene-1')!;
        expect(cov.lines.every((l) => l.status === 'approved')).toBe(true);
        expect(changes(() => { out = approveAllProposed('scene-1'); })).toBe(0);
        expect(out.approved).toBe(0);
        expect(out.message).toMatch(/already decided/);
    });

    it('loud on a bad scene id', () => {
        expect(() => approveAllProposed('nope')).toThrow(/not in this project/);
    });
});

describe('two doors: the AD tools call the SAME functions', () => {
    it('coverScene + approveAllCoverageLines', async () => {
        const { executeADTool } = await import('@/lib/assistant-director/ad-executor');
        const cover = await executeADTool({ tool: 'coverScene', args: { scene: '1' } });
        expect(cover.status).toBe('done');
        expect(coverScene).toHaveBeenCalledWith('scene-1', { style: undefined }); // t_8ca711a6: no style = the shot list's
        expect(readSceneCoverage('scene-1')!.lines.filter((l) => l.status === 'proposed')).toHaveLength(5);

        const all = await executeADTool({ tool: 'approveAllCoverageLines', args: { scene: '1' } });
        expect(all.status).toBe('done');
        expect(approveAllProposed).toHaveBeenCalledWith('scene-1');
        expect(readSceneCoverage('scene-1')!.lines.every((l) => l.status === 'approved')).toBe(true);
    });

    it('fail loudly on a bad scene', async () => {
        const { executeADTool } = await import('@/lib/assistant-director/ad-executor');
        expect((await executeADTool({ tool: 'coverScene', args: { scene: '9' } })).status).not.toBe('done');
        expect((await executeADTool({ tool: 'approveAllCoverageLines', args: { scene: 'nope' } })).status).not.toBe('done');
    });
});

describe('page buttons', () => {
    it('"Cover this scene" at the top; "Approve all" only while a dashed line is left', () => {
        openSceneCoverage('scene-1');
        let h = html();
        expect(h).toContain('Cover this scene');
        expect(h).toContain('Approve all');
        approveAllProposed('scene-1');
        h = html();
        expect(h).toContain('Cover this scene');
        expect(h).not.toMatch(/>Approve all<\/button>/); // (the ↶ tooltip may still say "Undo: Approve all")
    });
});

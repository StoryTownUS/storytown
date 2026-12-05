/* Coverage C3 (t_95ce3065): the Coverage page renders the REAL scene script read-only with its
   lined margin. Fixture project: two shots → seed (every bar solid, owner 2026-12-04: no approve step); hand line; remove. */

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

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { CoverageWorkspace } from '@/components/coverage/CoveragePage';
import { openSceneCoverage, drawLine, removeLine, readSceneCoverage } from '@/components/coverage/coverage-actions';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. CONCERT HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The hall waits. MAESTRO raises the baton.' },
    { id: 'c1', type: 'character', text: 'MAESTRO' },
    { id: 'd1', type: 'dialogue', text: 'From the top.' },
    { id: 'a2', type: 'action', text: 'The horns lift.' },
    { id: 'h2', type: 'scene-heading', text: 'EXT. STREET - DAY' },
    { id: 'a3', type: 'action', text: 'Rain on the posters.' },
];

function fixture(): Project {
    const p = createProject('Klotho');
    const s1 = createScene('INT. CONCERT HALL - NIGHT', 0); s1.id = 'scene-1';
    const s2 = createScene('EXT. STREET - DAY', 1); s2.id = 'scene-2';
    p.scenes = [s1, s2];
    p.shotRows = [
        createShotRow('scene-1', 0, 'Wide of the hall', { id: 'shot-a', shotFraming: 'WS', sourceLineIds: ['h1', 'a1', 'c1', 'd1', 'a2'] }),
        createShotRow('scene-1', 1, 'Close on Maestro', { id: 'shot-b', shotFraming: 'CU', sourceLineIds: ['c1', 'd1'] }),
    ];
    return p;
}

// The page container reads the stores with hooks; renderToStaticMarkup would read zustand's
// server snapshot (the empty initial state), so render the workspace with the LIVE store values.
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
const count = (h: string, re: RegExp) => (h.match(re) ?? []).length;

beforeEach(() => {
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Klotho', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
});

describe('two doors: the AD tools call the same functions', () => {
    it('readCoverage changes nothing (and has no "decided" field); the old approveCoverageLine changes nothing; remove asks first', async () => {
        const { executeADTool } = await import('@/lib/assistant-director/ad-executor');
        const read = await executeADTool({ tool: 'readCoverage', args: { scene: '1' } });
        expect(read.status).toBe('done');
        expect(readSceneCoverage('scene-1')).toBeNull();          // a look never saves
        const lines = (read.result?.data as { lines: Record<string, unknown>[] }).lines;
        expect(lines.length).toBe(2);
        for (const l of lines) expect('decided' in l).toBe(false);   // owner 2026-12-04: no dashed/solid step
        expect(read.result?.message).not.toMatch(/decided/);
        const out = await executeADTool({ tool: 'approveCoverageLine', args: { scene: '1', line: '1B' } });
        expect(out.status).toBe('done');
        expect(readSceneCoverage('scene-1')).toBeNull();          // no keep step: nothing changed
        // the director opens the page first (the old test's approve did this). NOTE: addCoverageLine on a NEVER-opened
        // scene fails its own read-back (the first open's seeded lines count as "added") — a separate, older gap.
        openSceneCoverage('scene-1');
        const add = await executeADTool({ tool: 'addCoverageLine', args: { scene: '1', fromLineId: 'a1', toLineId: 'a2', size: 'Extreme Close' } });
        expect(add.status).toBe('done');
        expect(readSceneCoverage('scene-1')!.lines.filter((l) => l.size === 'ECU')).toHaveLength(1);
        const rm = await executeADTool({ tool: 'removeCoverageLine', args: { scene: '1', line: '1A' } });
        expect(rm.status).toBe('needs-approval');
        expect(readSceneCoverage('scene-1')!.lines.some((l) => l.id === 'cline-shot-a')).toBe(true);
    });
});

describe('Coverage page', () => {
    it('shows the scene\'s REAL script lines, read-only, in screenplay format — and nothing from other scenes', () => {
        openSceneCoverage('scene-1');
        const h = html();
        expect(h).toContain('The hall waits. MAESTRO raises the baton.');
        expect(h).toContain('spe-line spe-line--dialogue');
        expect(h).toContain('data-line-id="d1"');
        expect(h).not.toContain('Rain on the posters.');
        // read-only: no inputs, no editable text
        expect(h).not.toMatch(/<textarea|<input|contenteditable="true"/i);
        expect(h).not.toContain('Edit in Write'); // C14: people go to the Writer's Room tab
    });

    it('first open seeds lines from the old shots (1A Wide, 1B Close), every bar solid, no decided count', () => {
        openSceneCoverage('scene-1');
        const h = html();
        expect(count(h, /data-coverage-line="cline-shot-a"/g)).toBeGreaterThan(0);
        expect(h).toContain('1A');
        expect(h).toContain('1B');
        expect(h).not.toMatch(/decided|Approve|suggested|dashed/);
        // the close sits beside the wide (two margin columns)
        expect(h).toContain('data-column="1"');
    });

    it('an OLD save\'s \'proposed\' line loads unchanged and draws SOLID like any shot (no migration)', () => {
        openSceneCoverage('scene-1');
        useProjectStore.getState().updateCoverageLine('scene-1', 'cline-shot-b', { status: 'proposed' });
        expect(readSceneCoverage('scene-1')!.lines.find((l) => l.id === 'cline-shot-b')!.status).toBe('proposed');
        const h = html();
        expect(h).toMatch(/data-coverage-line="cline-shot-b"[\s\S]*?border-left:2px solid/);
        expect(h).not.toMatch(/dashed|decided|Approve|suggested/);
    });

    it('a hand-drawn line is solid with the next letter; removing it takes it off', () => {
        openSceneCoverage('scene-1');
        const { line, setupLabel } = drawLine({ sceneId: 'scene-1', fromLineId: 'a2', toLineId: 'a1', size: 'medium' });
        expect(setupLabel).toBe('1C');
        expect(line.status).toBe('approved');
        expect(line.size).toBe('MS');
        expect(line.start).toEqual({ lineId: 'a1', sentenceIndex: 0 });
        expect(html()).toContain('1C');
        removeLine('scene-1', line.id);
        expect(readSceneCoverage('scene-1')!.lines.map((l) => l.id).sort()).toEqual(['cline-shot-a', 'cline-shot-b']);
        expect(readSceneCoverage('scene-1')!.setups.some((s) => s.label === '1C')).toBe(false);
    });

    it('a line whose script line was deleted is shown with "script changed", never hidden', () => {
        openSceneCoverage('scene-1');
        useScreenplayStore.setState({
            document: { version: 1, conceptId: 0, title: 'K', lines: LINES.filter((l) => l.id !== 'd1'), lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        });
        // STEP 2 item 9: said inside its own row in the shot list (no list above the page) — the list reads the
        // project store's INITIAL state under renderToStaticMarkup, so lend it the live project.
        const init = useProjectStore.getInitialState();
        const was = init.project;
        Object.assign(init, { project: useProjectStore.getState().project });
        let h: string;
        try { h = html(); } finally { Object.assign(init, { project: was }); }
        expect(h).toMatch(/data-shot-row="shot-b"[\s\S]*?data-shot-note="">script changed</);
        expect(h).toContain('1B');
    });

    it('loud: a scene that is not in the screenplay says so; drawing on a foreign line throws', () => {
        openSceneCoverage('scene-1');
        expect(() => drawLine({ sceneId: 'scene-1', fromLineId: 'a1', toLineId: 'a3', size: 'wide' })).toThrow(/not in this scene/);
        useScreenplayStore.setState({
            document: { version: 1, conceptId: 0, title: 'K', lines: LINES.slice(5), lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        });
        expect(html()).toMatch(/not in the screenplay/);
    });
});

/* Coverage C6a (t_742d97f1): placement words — two doors (shot-list fold AND AD describeShotPlacement)
   call the SAME function; the fold renders the text read-only with a Copy button. */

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
import CoverageShotList from '@/components/coverage/CoverageShotList';
import { blockScene, describeShotPlacement, placementOfSetup, readSceneCoverage, openSceneCoverage, sceneCharacters } from '@/components/coverage/coverage-actions';
import { linesWithScriptState } from '@/lib/coverage';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. CONCERT HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'MAESTRO faces VIOLA across the stand.' },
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
    p.shotRows = [createShotRow('scene-1', 0, 'Wide of the hall', { id: 'shot-a', shotFraming: 'WS', sourceLineIds: ['h1', 'a1'] })];
    return p;
}

beforeEach(() => {
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Klotho', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
});

/** The plain room of a scene whose heading means no ready room (shot plan Step 5 lays the heading's room; these tests are not about it). */
const plainRoom = () => { openSceneCoverage('scene-1'); useProjectStore.getState().blockSceneCoverage('scene-1', sceneCharacters('scene-1')); };

describe('one function', () => {
    it('describeShotPlacement reads the saved plan, names from the Bible, by setup id', () => {
        const cov = blockScene('scene-1');
        const setup = cov.setups[0];
        const p = describeShotPlacement('scene-1', setup.id);
        expect(p.text).toMatch(/^Wide shot/);
        expect(p.text).toContain('Maestro');
        expect(p.parts.setupId).toBe(setup.id);
        expect(p).toEqual(placementOfSetup(useProjectStore.getState().project!, readSceneCoverage('scene-1')!, setup.id));
    });
    it('loud: scene with no coverage, unknown setup', () => {
        expect(() => describeShotPlacement('scene-1', 'x')).toThrow(/no coverage yet/);
        blockScene('scene-1');
        expect(() => describeShotPlacement('scene-1', 'nope')).toThrow(/camera setup/i);
        expect(() => describeShotPlacement('scene-9', 'nope')).toThrow(/scene/);
    });
});

describe('the AD door', () => {
    it('describeShotPlacement tool returns the same text (setup by label or id), look-only', async () => {
        const T = await import('@/lib/assistant-director/ad-coverage-tools');
        const { LOOK_ONLY_TOOLS } = await import('@/lib/assistant-director/ad-honesty');
        expect(T.AD_COVERAGE_TOOLS).toContain(T.describeShotPlacement);
        expect(LOOK_ONLY_TOOLS.has('describeShotPlacement')).toBe(true);
        const cov = blockScene('scene-1');
        const s = cov.setups[0];
        const want = describeShotPlacement('scene-1', s.id).text;
        const byLabel = await T.describeShotPlacement.run({ scene: '1', setup: s.label });
        expect(byLabel.ok).toBe(true);
        // t_7be5b70f: first line = the placement words; a second line says what the picture prompt gets
        expect(byLabel.message.split('\n')[0]).toBe(want);
        const byId = await T.describeShotPlacement.run({ scene: '1', setup: s.id });
        expect(byId.message).toBe(byLabel.message);
        expect((byId.data as { parts: { setupId: string } }).parts.setupId).toBe(s.id);
        const bad = await T.describeShotPlacement.run({ scene: '1', setup: '9Z' });
        expect(bad.ok).toBe(false);
    });

    it('t_7be5b70f: modelGets = the render\'s EXACT words (coverageForShot); described wall + no actors → wall words, never the missing words', async () => {
        const T = await import('@/lib/assistant-director/ad-coverage-tools');
        const { coverageForShot } = await import('@/lib/coverage/prompt-bridge');
        const { scriptLineIdsOfShot } = await import('@/components/coverage/coverage-actions');
        plainRoom();
        const cov = blockScene('scene-1');
        const s = cov.setups[0];
        const NEON = 'a red brick wall with a glowing red neon sign';
        // the live case: every wall described the same (whichever is in view), no actor spots
        useProjectStore.setState((st) => ({
            project: { ...st.project!, coverage: { ...st.project!.coverage, 'scene-1': {
                ...cov, actorPositions: {}, setups: cov.setups.map((x) => ({ ...x, subjectIds: [] })),
                floorPlan: { ...cov.floorPlan, walls: cov.floorPlan.walls.map((w) => ({ ...w, description: NEON })) },
            } } },
        }));
        const p = useProjectStore.getState().project!;
        const shotId = readSceneCoverage('scene-1')!.lines.find((l) => l.setupId === s.id)!.shotId!;
        const render = coverageForShot({ coverage: p.coverage, bibleEntities: p.bibleEntities, shotRows: p.shotRows }, shotId, scriptLineIdsOfShot(shotId))!;
        const r = await T.describeShotPlacement.run({ scene: '1', setup: s.id });
        const d = r.data as { modelGets: string; notSent: string };
        expect(d.modelGets).toBe(render.promptText);
        expect(d.modelGets).toContain(NEON);
        expect(d.modelGets).not.toContain('No actor spots');
        expect(d.notSent).toContain('No actor spots');
        expect(r.message).toContain(`the picture prompt gets: "${render.promptText}"`);
        // walls blank too → nothing reaches the picture, and the AD is told so
        useProjectStore.setState((st) => ({
            project: { ...st.project!, coverage: { ...st.project!.coverage, 'scene-1': {
                ...st.project!.coverage!['scene-1'], floorPlan: { ...cov.floorPlan, walls: cov.floorPlan.walls.map((w) => ({ ...w, description: '' })) },
            } } },
        }));
        const blank = await T.describeShotPlacement.run({ scene: '1', setup: s.id });
        expect((blank.data as { modelGets: string }).modelGets).toBe('');
        expect(blank.message).toContain('nothing from Coverage reaches the picture');
    });
});

describe('the shot-list fold', () => {
    it('each setup gets a Placement fold with the same text (read-only) and a Copy button', () => {
        const cov = blockScene('scene-1');
        const p = useProjectStore.getState().project!;
        const placements = Object.fromEntries(cov.setups.map((s) => [s.id, placementOfSetup(p, cov, s.id)]));
        const html = renderToStaticMarkup(
            <CoverageShotList lines={linesWithScriptState(cov, LINES.map((l) => l.id))} setups={cov.setups} shotRows={p.shotRows}
                hoverLineId={null} selectedLineId={null} onHover={() => {}} onSelect={() => {}}
                placements={placements} onCopyPlacement={() => {}} />,
        );
        for (const s of cov.setups) {
            expect(html).toContain(`data-placement-setup="${s.id}"`);
            expect(html).toContain(placements[s.id].text.replace(/'/g, '&#x27;'));
        }
        expect(html).toContain('Placement');
        expect(html).toContain('Copy');
        expect(html).not.toContain('<textarea');
        expect(html).not.toContain('<input');
    });
    it('a setup whose words failed shows the error, never a blank', () => {
        const cov = blockScene('scene-1');
        const s = cov.setups[0];
        const html = renderToStaticMarkup(
            <CoverageShotList lines={[]} setups={cov.setups} shotRows={[]} hoverLineId={null} selectedLineId={null}
                onHover={() => {}} onSelect={() => {}} placements={{ [s.id]: new Error('broken plan') }} onCopyPlacement={() => {}} />,
        );
        expect(html).toContain('broken plan');
    });
});

/* Coverage C7 (t_a8733e55): rule notes through the doors — store (ONE change each), coverage-actions
   (save + read back), the AD tools (spy: SAME functions), and the drawer / Film Rules cards (render). */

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
vi.mock('@/components/coverage/coverage-actions', async (orig) => {
    const m = await orig<typeof import('@/components/coverage/coverage-actions')>();
    return { ...m, checkCoverage: vi.fn(m.checkCoverage), markOnPurpose: vi.fn(m.markOnPurpose), clearOnPurpose: vi.fn(m.clearOnPurpose) };
});

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { CoverageWorkspace } from '@/components/coverage/CoveragePage';
import RuleNotesDrawer from '@/components/coverage/RuleNotesDrawer';
import { checkCoverage, clearOnPurpose, markOnPurpose, readSceneCoverage } from '@/components/coverage/coverage-actions';
import { FILM_RULES, type CameraSetup, type CoverageLine, type SceneCoverage } from '@/lib/coverage';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. CONCERT HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'MAESTRO faces VIOLA across the stand.' },
    { id: 'c1', type: 'character', text: 'MAESTRO' },
    { id: 'd1', type: 'dialogue', text: 'From the top.' },
    { id: 'c2', type: 'character', text: 'VIOLA' },
    { id: 'd2', type: 'dialogue', text: 'Again?' },
];

const setup = (id: string, label: string, framing: CameraSetup['framing'], x: number, y: number, aim: { x: number; y: number }, subjectIds: string[], order: number): CameraSetup =>
    ({ id, label, framing, lens: '50mm', x, y, aim, subjectIds, lineIds: [], order });
const line = (id: string, setupId: string, size: CoverageLine['size'], from: string, to: string): CoverageLine =>
    ({ id, sceneId: 'scene-1', setupId, size, start: { lineId: from, sentenceIndex: 0 }, end: { lineId: to, sentenceIndex: 0 }, status: 'approved',
        shotId: `shot-${id.slice(3)}` });

/** Old-shape coverage (no ruleBreaks field). 1C crossed the Maestro–Viola line. */
function crossedCoverage(): SceneCoverage {
    return {
        sceneId: 'scene-1',
        floorPlan: { id: 'plan-scene-1', walls: [], actors: [] },
        actorPositions: {
            'ent-maestro': { id: 'ent-maestro', name: 'Maestro', x: 2, y: 3, facingDeg: 0 },
            'ent-viola': { id: 'ent-viola', name: 'Viola', x: 6, y: 3, facingDeg: 180 },
        },
        setups: [
            setup('setup-w', '1A', 'WS', 4, 6, { x: 4, y: 3 }, ['ent-maestro', 'ent-viola'], 1),
            setup('setup-m1', '1B', 'MS', 2, 5, { x: 2, y: 3 }, ['ent-maestro'], 2),
            setup('setup-m2', '1C', 'MS', 6, 1, { x: 6, y: 3 }, ['ent-viola'], 3),
        ],
        lines: [line('cl-w', 'setup-w', 'WS', 'h1', 'd2'), line('cl-m1', 'setup-m1', 'MS', 'c1', 'd1'), line('cl-m2', 'setup-m2', 'MS', 'c2', 'd2')],
    };
}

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
    p.coverage = { 'scene-1': crossedCoverage() };
    // STEP 1: the shot list is the boss — names (1A/1B/1C), sizes and order come from these rows
    p.shotRows = [
        createShotRow('scene-1', 0, 'Wide', { id: 'shot-w', shotFraming: 'WS' }),
        createShotRow('scene-1', 1, 'Maestro', { id: 'shot-m1', shotFraming: 'MS' }),
        createShotRow('scene-1', 2, 'Viola', { id: 'shot-m2', shotFraming: 'MS' }),
    ];
    return p;
}

function changes(fn: () => void): number {
    let n = 0;
    const off = useProjectStore.subscribe((s, p) => { if (s.project !== p.project) n++; });
    try { fn(); } finally { off(); }
    return n;
}

const page = (initialDrawer?: React.ComponentProps<typeof CoverageWorkspace>['initialDrawer']) => renderToStaticMarkup(
    <CoverageWorkspace initialSceneId="scene-1" initialDrawer={initialDrawer}
        project={useProjectStore.getState().project} lines={LINES} isHydrated hoveredShotId={null}
        shotSpans={new Map()} />,
);

beforeEach(() => {
    vi.mocked(checkCoverage).mockClear();
    vi.mocked(markOnPurpose).mockClear();
    vi.mocked(clearOnPurpose).mockClear();
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Klotho', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
});

describe('old coverage (no ruleBreaks) loads and checks fine', () => {
    it('one 180° finding naming 1A + 1C (they share script lines), not on purpose', () => {
        expect(readSceneCoverage('scene-1')!.ruleBreaks).toBeUndefined();
        const out = checkCoverage('scene-1');
        expect(out.findings.map((f) => [f.ruleId, f.setupIds, f.onPurpose])).toEqual([['180-line', ['setup-w', 'setup-m2'], false]]);
        expect(out.labels).toEqual({ 'setup-w': '1A', 'setup-m2': '1C' });
        expect(out.notes).toBe('1 rule note');
    });
    it('loud on a bad scene id (never a fake "no problems")', () => {
        expect(() => checkCoverage('nope')).toThrow(/not in this project/);
    });
});

describe('store + actions: mark / clear on purpose — ONE change each, read back', () => {
    it('round-trips; ids matched as a set, not by order', () => {
        let brk!: ReturnType<typeof markOnPurpose>;
        expect(changes(() => { brk = markOnPurpose('scene-1', '180-line', ['setup-m2', 'setup-w'], ' cross for the fight ', 'director'); })).toBe(1);
        expect(brk.setupIds).toEqual(['setup-m2', 'setup-w']);
        expect(brk.reason).toBe('cross for the fight');
        const f = checkCoverage('scene-1').findings[0];
        expect([f.onPurpose, f.breakId, f.reason]).toEqual([true, brk.id, 'cross for the fight']);
        expect(checkCoverage('scene-1').notes).toBe('');
        expect(changes(() => clearOnPurpose('scene-1', brk.id))).toBe(1);
        expect(checkCoverage('scene-1').findings[0].onPurpose).toBe(false);
        expect(readSceneCoverage('scene-1')!.ruleBreaks).toEqual([]);
    });
    it('loud on a bad scene, an unknown rule, an unknown setup, an unknown mark', () => {
        expect(() => markOnPurpose('nope', '180-line', ['setup-m1', 'setup-m2'], undefined, 'director')).toThrow(/not in this project/);
        expect(() => markOnPurpose('scene-1', 'dutch-angle', ['setup-m1', 'setup-m2'], undefined, 'director')).toThrow(/not a rule Coverage checks/);
        expect(() => markOnPurpose('scene-1', '180-line', ['setup-m1', 'ghost'], undefined, 'director')).toThrow();
        expect(() => clearOnPurpose('scene-1', 'rulebreak-ghost')).toThrow(/not marked on purpose/);
    });
});

describe('two doors: the AD tools call the SAME functions', () => {
    it('checkCoverageRules → checkCoverage; mark → markOnPurpose(by AD); undo → clearOnPurpose', async () => {
        const { executeADTool } = await import('@/lib/assistant-director/ad-executor');
        const chk = await executeADTool({ tool: 'checkCoverageRules', args: { scene: '1' } });
        expect(chk.status).toBe('done');
        expect(checkCoverage).toHaveBeenCalledWith('scene-1');
        expect(JSON.stringify(chk)).toContain(FILM_RULES['180-line'].title);

        // owner 2026-12-04: only the director marks — the AD's call is a card; the director's press marks it
        const call = { tool: 'markCoverageRuleOnPurpose', args: { scene: '1', rule: '180', setups: '1C, 1A', reason: 'the turn' } };
        const card = await executeADTool(call);
        expect(card.status).toBe('needs-approval');
        expect(markOnPurpose).not.toHaveBeenCalled();
        const mark = await executeADTool(call, { approved: true, card: (card as { prompt: string }).prompt });
        expect(mark.status).toBe('done');
        expect(markOnPurpose).toHaveBeenCalledWith('scene-1', '180-line', ['setup-m2', 'setup-w'], 'the turn', 'director');
        expect(readSceneCoverage('scene-1')!.ruleBreaks![0].by).toBe('director');

        const undo = await executeADTool({ tool: 'undoCoverageRuleOnPurpose', args: { scene: '1', rule: '180-line', setups: '1A,1C' } });
        expect(undo.status).toBe('done');
        expect(clearOnPurpose).toHaveBeenCalledTimes(1);
        expect(readSceneCoverage('scene-1')!.ruleBreaks).toEqual([]);
    });
    it('the AD may not mark without a reason', async () => {
        const { executeADTool } = await import('@/lib/assistant-director/ad-executor');
        const r = await executeADTool({ tool: 'markCoverageRuleOnPurpose', args: { scene: '1', rule: '180', setups: '1A,1C', reason: ' ' } });
        expect(r.status).not.toBe('done');
        expect(markOnPurpose).not.toHaveBeenCalled();
    });
    it('explainFilmRule reads the SAME film-rules.ts text', async () => {
        const { executeADTool } = await import('@/lib/assistant-director/ad-executor');
        const { explainFilmRule } = await import('@/lib/assistant-director/ad-coverage-tools');
        const r = await explainFilmRule.run({ rule: '30-degree' });
        const d = r.data as { rule: string; why: string; breakIt: string };
        expect([d.rule, d.why, d.breakIt]).toEqual([FILM_RULES['30-degree'].rule, FILM_RULES['30-degree'].why, FILM_RULES['30-degree'].breakIt]);
        expect(r.message).toContain(FILM_RULES['30-degree'].why);
        expect((await executeADTool({ tool: 'explainFilmRule', args: { rule: 'dutch tilt' } })).status).not.toBe('done');
        expect((await executeADTool({ tool: 'checkCoverageRules', args: { scene: '9' } })).status).not.toBe('done');
    });
});

describe('page: header indicator, drawer, Film Rules cards', () => {
    it('quiet "1 rule note" in the header; nothing when the finding is on purpose', () => {
        expect(page()).toContain('1 rule note');
        expect(page()).toContain('Film rules');           // C16c: ONE "Film rules" tab
        markOnPurpose('scene-1', '180-line', ['setup-w', 'setup-m2'], undefined, 'director');
        expect(page()).not.toMatch(/\d+ rule note/);      // the header indicator is gone (the tab's own title still says "rule notes")
    });
    it('the drawer lists every finding with "Learn this rule" and "On purpose"', () => {
        const h = page({ kind: 'notes' });
        expect(h).toContain('Rule notes');
        expect((h.match(/data-rule-finding=/g) ?? []).length).toBe(1);
        expect((h.match(/Learn this rule/g) ?? []).length).toBe(1);
        expect(h).toContain('On purpose');
        expect(h).toContain(FILM_RULES['180-line'].warning!.replace(/'/g, '&#x27;').replace(/"/g, '&quot;'));
        expect(h).toContain('1A, 1C');
    });
    it('on purpose: greyed, says "on purpose", offers Undo', () => {
        markOnPurpose('scene-1', '180-line', ['setup-w', 'setup-m2'], 'the turn', 'director');
        const h = page({ kind: 'notes' });
        expect(h).toContain('data-on-purpose=""');
        expect(h).toContain('on purpose');
        expect(h).toContain('Undo');
        expect(h).not.toContain('>On purpose<');
    });
    it('a rule card shows sentence + why + how to break it, grouped', () => {
        const h = renderToStaticMarkup(<RuleNotesDrawer view={{ kind: 'rules', focus: '30-degree' }} check={null}
            onView={() => {}} onClose={() => {}} onMark={() => {}} onUndo={() => {}} />);
        const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/'/g, '&#x27;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        for (const r of Object.values(FILM_RULES)) {
            expect(h).toContain(`data-film-rule="${r.id}"`);
            expect(h).toContain(esc(r.rule));
            expect(h).toContain(esc(r.why));
            expect(h).toContain(esc(r.breakIt));
        }
        expect(h).toContain('Between shots');
        expect(h).toMatch(/data-film-rule="30-degree" data-focused=""/);
    });
    it('the drawer shows a loud error, never "no problems", when the check cannot run', () => {
        const h = renderToStaticMarkup(<RuleNotesDrawer view={{ kind: 'notes' }} check={null} checkError="the scene is gone"
            onView={() => {}} onClose={() => {}} onMark={() => {}} onUndo={() => {}} />);
        expect(h).toContain('could not be checked');
        expect(h).not.toContain('keeps the 180');
    });
});

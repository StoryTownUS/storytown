/* t_8ca711a6: "Cover this scene" directs in the chosen style, knows the scene's turn, and says WHY each shot is there.
   Owner: "Each AD directs the scene differently, very important." Same world, same math, different coverage.
   The Maya diner scene (the fixture of film-rule-minus-one.test.ts, copied so its tests do not run twice), turn = "Not anymore".
   Two doors: the page (coverScene / setSceneTurn / addToSceneCast) and the AD tools call the SAME functions. */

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
    return { ...m, coverScene: vi.fn(m.coverScene), setSceneTurn: vi.fn(m.setSceneTurn), addToSceneCast: vi.fn(m.addToSceneCast) };
});

import type { ScreenplayLine } from '@/lib/screenplay-model';
import { createProject, createScene, type Project } from '@/lib/schema';
import {
    emptySceneCoverage, proposeCoverage, simpleSizeOf, whyThisShot, checkTurnLine, NO_TURN_NOTE, NO_WIDE_NOTE, insertWordIn,
    type CoverageLine, type SceneCharacter, type SceneScript,
} from '@/lib/coverage';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import * as actions from '@/components/coverage/coverage-actions';
import { AD_COVERAGE_TOOLS } from '@/lib/assistant-director/ad-coverage-tools';

const L = (id: string, type: ScreenplayLine['type'], text: string): ScreenplayLine => ({ id, type, text });
const MAYA_SCENE: ScreenplayLine[] = [
    L('h1', 'scene-heading', 'INT. ROSIE\'S DINER - DAY'),
    L('a1', 'action', 'A 1950s diner. Red vinyl booths under big windows to the street. A long chrome counter with red-topped stools. Black-and-white checkered floor.'),
    L('a2', 'action', 'Behind the counter, SAL (50s), the cook, works the grill.'),
    L('a3', 'action', 'On a counter stool, DEKE (40s), a trucker, reads a newspaper.'),
    L('a4', 'action', 'In a red booth by the window, WALT (70s) and JUNE (70s) share a plate of pancakes.'),
    L('a5', 'action', 'MAYA (30s) stands in the middle of the diner, holding a cup of coffee. She watches the front door.'),
    L('a6', 'action', 'She lifts the cup and sips.'),
    L('c1', 'character', 'SAL'),
    L('d1', 'dialogue', 'You waiting on someone, hon?'),
    L('c2', 'character', 'MAYA'),
    L('d2', 'dialogue', 'Not anymore.'),
    L('a7', 'action', 'Maya walks from the middle of the diner to the empty booth by the window.'),
    L('a8', 'action', 'She sits and sets the cup on the table.'),
];
const TURN = 'd2'; // "Not anymore."
// Deke is a background extra (cast tier): only ever in a Wide
const CHARS: SceneCharacter[] = [
    { id: 'deke', name: 'Deke', extra: true }, { id: 'june', name: 'June' }, { id: 'maya', name: 'Maya' },
    { id: 'sal', name: 'Sal' }, { id: 'walt', name: 'Walt' },
];
const SCRIPT: SceneScript = { sceneId: 'sc1', number: 1, heading: MAYA_SCENE[0].text, lines: MAYA_SCENE };
const STYLES = ['classical', 'classical-comedy', 'soviet-montage', 'french-new-wave'] as const;

function described(p: { setups: { id: string; subjectIds: string[] }[]; lines: CoverageLine[] }) {
    return p.lines.map((l) => {
        const s = p.setups.find((x) => x.id === l.setupId)!;
        return { size: simpleSizeOf(l.size), who: [...s.subjectIds].sort(), from: l.start.lineId, to: l.end.lineId };
    });
}
const propose = (style: string, turnLineId: string | null = TURN) =>
    proposeCoverage(SCRIPT, emptySceneCoverage('sc1'), CHARS, { style, turnLineId });

describe('four directors, four coverages (pure)', () => {
    const sets = Object.fromEntries(STYLES.map((s) => [s, described(propose(s))]));

    it('the four styles give four DIFFERENT line sets', () => {
        const keys = STYLES.map((s) => JSON.stringify(sets[s].map((x) => `${x.size}|${x.who}|${x.from}|${x.to}`).sort()));
        expect(new Set(keys).size).toBe(4);
    });

    it('same input = same answer (deterministic)', () => {
        for (const s of STYLES) expect(described(propose(s))).toEqual(sets[s]);
    });

    it('classical (Walt): today\'s recipe + a Close on the turn\'s speaker from the turn to the end', () => {
        expect(sets.classical).toContainEqual({ size: 'close', who: ['maya'], from: 'd2', to: 'a8' });
        for (const s of STYLES) expect(sets[s].some((x) => x.size === 'wide'), s).toBe(false);   // decision 4: never by itself
        expect(sets.classical.filter((x) => x.size === 'medium').map((x) => x.who[0]).sort()).toEqual(['maya', 'sal']);
    });

    it('french-new-wave (Margaux): exactly ONE Medium, on Maya, from the first action line to the last; one Close on the turn', () => {
        const mediums = sets['french-new-wave'].filter((x) => x.size === 'medium');
        expect(mediums).toEqual([{ size: 'medium', who: ['maya'], from: 'a1', to: 'a8' }]);
        expect(sets['french-new-wave'].filter((x) => x.size === 'close')).toEqual([{ size: 'close', who: ['maya'], from: 'd2', to: 'd2' }]);
        expect(sets['french-new-wave'].filter((x) => x.size === 'wide')).toEqual([]);
    });

    it('classical-comedy (Dani): Mediums ping-pong + a Close on the LISTENER (Sal) on the line right after the turn', () => {
        const c = sets['classical-comedy'];
        expect(c).toContainEqual({ size: 'close', who: ['sal'], from: 'a7', to: 'a7' });
        expect(c.filter((x) => x.size === 'medium').map((x) => x.who[0])).toEqual(['sal', 'maya']);
    });

    it('soviet-montage (Pyotr): Close inserts on the action lines naming a prop or the door + a Close on Maya from the turn on', () => {
        const s = sets['soviet-montage'];
        const inserts = s.filter((x) => x.size === 'close' && x.who.length === 0).map((x) => x.from);
        expect(inserts).toEqual(MAYA_SCENE.filter((l) => l.type === 'action' && insertWordIn(l.text)).map((l) => l.id));
        expect(inserts).toContain('a5'); // the cup + the front door
        expect(s).toContainEqual({ size: 'close', who: ['maya'], from: 'd2', to: 'a8' });
    });

    it('extras never get a Medium or a Close, in any style (Deke is only in a Wide)', () => {
        for (const st of STYLES) {
            for (const x of sets[st]) if (x.who.includes('deke')) expect(x.size, `${st}: ${JSON.stringify(x)}`).toBe('wide');
        }
        // even when the extra has a line
        const talky = [...MAYA_SCENE, L('c9', 'character', 'DEKE'), L('d9', 'dialogue', 'Coffee here too.')];
        for (const st of STYLES) {
            const p = proposeCoverage({ ...SCRIPT, lines: talky }, emptySceneCoverage('sc1'), CHARS, { style: st, turnLineId: TURN });
            for (const x of described(p)) if (x.who.includes('deke')) expect(x.size).toBe('wide');
        }
    });

    it('an unknown style returns the loud note and covers like Classical', () => {
        const p = propose('wong-kar-wai');
        expect(p.notes).toContain('Wong Kar Wai has no coverage recipe yet; used Classical.');
        expect(described(p)).toEqual(sets.classical);
        expect(propose('classical').notes).toEqual([NO_WIDE_NOTE]);
    });

    it('no turn set: never silent — the result says "No turn set; tell me where the scene turns."', () => {
        for (const st of STYLES) expect(propose(st, null).notes).toEqual([NO_TURN_NOTE, NO_WIDE_NOTE]);
        expect(NO_TURN_NOTE).toBe('No turn set; tell me where the scene turns.');
    });

    it('Film Rule −1: the turn is only an action or dialogue line (the heading / a cue throw)', () => {
        expect(() => checkTurnLine(MAYA_SCENE, 'h1')).toThrow(/action or dialogue/);
        expect(() => checkTurnLine(MAYA_SCENE, 'c2')).toThrow(/character name/);
        expect(() => checkTurnLine(MAYA_SCENE, 'nope')).toThrow(/not in this scene/);
        expect(() => propose('classical', 'h1')).toThrow(/action or dialogue/);
        expect(checkTurnLine(MAYA_SCENE, 'a6').id).toBe('a6');
    });
});

describe('whyThisShot: the dim why line from the margin line', () => {
    const p = propose('classical');
    const cov = { ...emptySceneCoverage('sc1'), setups: p.setups, lines: p.lines, turnLineId: TURN };
    const names = new Map(CHARS.map((c) => [c.id, c.name]));
    const why = (l: CoverageLine) => whyThisShot(cov, l.id, MAYA_SCENE, (id) => names.get(id));
    const lineOf = (size: string, who: string, from?: string) => p.lines.find((l) => {
        const s = p.setups.find((x) => x.id === l.setupId)!;
        return simpleSizeOf(l.size) === size && s.subjectIds.join() === who && (!from || l.start.lineId === from);
    })!;

    it('Wide → "Wide: shows the room and everyone in it."', () => {
        expect(whyThisShot(cov, p.lines[0].id, MAYA_SCENE, (id) => names.get(id), 'WS')).toBe('Wide: shows the room and everyone in it.');
    });
    it('Close on the turn → "Close on the turn."', () => {
        expect(why(lineOf('close', 'maya', 'd2'))).toBe('Close-Up on the turn.');
    });
    it('Medium on a speaker → "Medium: <name> speaks."', () => {
        expect(why(lineOf('medium', 'sal'))).toBe('Medium: Sal speaks.');
    });
    it('the comedy reaction → "Close: Sal reacts to the turn."; a Soviet insert names its prop', () => {
        const c = propose('classical-comedy');
        const cc = { ...emptySceneCoverage('sc1'), setups: c.setups, lines: c.lines, turnLineId: TURN };
        const reaction = c.lines.find((l) => l.start.lineId === 'a7')!;
        expect(whyThisShot(cc, reaction.id, MAYA_SCENE, (id) => names.get(id))).toBe('Close-Up: Sal reacts to the turn.');
        const s = propose('soviet-montage');
        const sc = { ...emptySceneCoverage('sc1'), setups: s.setups, lines: s.lines, turnLineId: TURN };
        const insert = s.lines.find((l) => l.start.lineId === 'a6')!;
        expect(whyThisShot(sc, insert.id, MAYA_SCENE, (id) => names.get(id))).toBe('Close-Up: the cup.');
    });
});

/* ─── the store: the page door and the AD door call the SAME functions ─── */

function fixture(characterIds = ['deke', 'june', 'maya', 'sal', 'walt']): Project {
    const p = createProject('Maya');
    p.id = 'proj-maya';
    const s1 = createScene('INT. ROSIE\'S DINER - DAY', 0); s1.id = 'sc1';
    s1.characterIds = characterIds;
    p.scenes = [s1];
    p.bibleEntities = CHARS.map((c) => ({ id: c.id, name: c.name, type: 'character', ...(c.extra ? { castTier: 'background' } : {}) })) as never;
    p.shotRows = [];
    return p;
}
const tool = (key: string) => {
    const t = AD_COVERAGE_TOOLS.find((x) => x.key === key);
    if (!t) throw new Error(`no AD tool ${key}`);
    return t;
};

beforeEach(() => {
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Maya', lines: MAYA_SCENE, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    usePipelineUIStore.setState({ preferredDirectingStyle: 'classical' } as never);
    vi.mocked(actions.coverScene).mockClear();
    vi.mocked(actions.setSceneTurn).mockClear();
    vi.mocked(actions.addToSceneCast).mockClear();
});

describe('setSceneTurn (undoable; the menu\'s "This is the turn" and the AD)', () => {
    it('on the heading it throws; on "Not anymore" it saves and reads back; null clears', () => {
        expect(() => actions.setSceneTurn('sc1', 'h1')).toThrow(/action or dialogue/);
        expect(actions.readSceneCoverage('sc1')?.turnLineId).toBeUndefined();
        expect(actions.setSceneTurn('sc1', TURN)).toBe(TURN);
        expect(actions.readSceneCoverage('sc1')?.turnLineId).toBe(TURN);
        expect(actions.setSceneTurn('sc1', null)).toBeNull();
        expect(actions.readSceneCoverage('sc1')?.turnLineId).toBeUndefined();
    });
    it('the AD tool calls the SAME function; a heading is a loud failure', async () => {
        const r = await tool('setSceneTurn').run({ scene: '1', line: TURN });
        expect(r.ok).toBe(true);
        expect(r.message).toBe('The scene turns on "Not anymore.".');
        expect(actions.setSceneTurn).toHaveBeenCalledWith('sc1', TURN);
        const bad = await tool('setSceneTurn').run({ scene: '1', line: 'h1' });
        expect(bad.ok).toBe(false);
        expect(bad.message).toMatch(/action or dialogue/);
    });
});

describe('coverScene: style defaults to the shot list\'s directing style; the AD may name one', () => {
    it('no turn → the note rides along with the message (both doors)', async () => {
        const r = await tool('coverScene').run({ scene: '1' });
        expect(r.ok).toBe(true);
        expect(r.message).toContain(NO_TURN_NOTE);
        expect(actions.coverScene).toHaveBeenCalledWith('sc1', { style: undefined });
        expect((r.data as { style: string }).style).toBe('classical');
    });
    it('the shot list\'s style is the default; "What would Margaux do?" = style french-new-wave', async () => {
        actions.setSceneTurn('sc1', TURN);
        usePipelineUIStore.setState({ preferredDirectingStyle: 'french-new-wave' } as never);
        const out = actions.coverScene('sc1');
        expect(out.style).toBe('french-new-wave');
        expect(out.notes.slice(0, 1)).toEqual([NO_WIDE_NOTE]);
        const cov = actions.readSceneCoverage('sc1')!;
        const mediums = cov.lines.filter((l) => simpleSizeOf(l.size) === 'medium');
        expect(mediums.map((l) => [l.start.lineId, l.end.lineId])).toEqual([['a1', 'a8']]);
        // the AD door, another style, same function
        const r = await tool('coverScene').run({ scene: '1', style: 'classical-comedy' });
        expect(r.ok).toBe(true);
        expect(actions.coverScene).toHaveBeenLastCalledWith('sc1', { style: 'classical-comedy' });
    });
    it('readCoverage says the turn and each row\'s why line + In frame names', async () => {
        actions.setSceneTurn('sc1', TURN);
        actions.coverScene('sc1', { style: 'classical' });
        const r = await tool('readCoverage').run({ scene: '1' });
        expect(r.ok).toBe(true);
        expect(r.message).toContain('The scene turns on "Not anymore.".');
        const d = r.data as { turn: { lineId: string }; lines: { why: string | null; inFrame: string | null; covers: string[] }[] };
        expect(d.turn.lineId).toBe(TURN);
        const whys = d.lines.map((l) => l.why);
        expect(whys).not.toContain('Wide: shows the room and everyone in it.');
        expect(whys).toContain('Close-Up on the turn.');
        expect(whys).toContain('Medium: Sal speaks.');
        expect(d.lines.every((l) => typeof l.inFrame === 'string')).toBe(true);
    });
});

describe('addToSceneCast: the AD door of the rule drawer\'s "Add to the cast"', () => {
    it('by name → Bible id, the SAME function; read back; twice = no duplicate', async () => {
        useProjectStore.setState({ project: fixture(['sal', 'walt']) });
        expect(AD_COVERAGE_TOOLS.map((t) => t.key)).toContain('addToSceneCast');
        const r = await tool('addToSceneCast').run({ scene: '1', character: 'maya' });
        expect(r.ok).toBe(true);
        expect(r.message).toBe('Maya is in the cast of this scene.');
        expect(actions.addToSceneCast).toHaveBeenCalledWith('sc1', 'maya');
        await tool('addToSceneCast').run({ scene: '1', character: 'Maya' });
        expect(useProjectStore.getState().project!.scenes[0].characterIds).toEqual(['sal', 'walt', 'maya']);
    });
    it('a name not in the Story Bible is a loud failure', async () => {
        const r = await tool('addToSceneCast').run({ scene: '1', character: 'Nobody' });
        expect(r.ok).toBe(false);
        expect(r.message).toBe('"Nobody" is not a character in the Story Bible.');
        expect(actions.addToSceneCast).not.toHaveBeenCalled();
    });
});

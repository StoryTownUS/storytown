/* Coverage C5 (t_067fe662): "Cover this scene" — the rule-based proposal (pure, free, no AI).
   Triangle principle (§11b S14): a Wide master, a Medium per speaker, Close singles on the later
   half of each speaker's lines (C9: tighten as the scene builds). ADD, NEVER OVERRIDE. */

import { describe, it, expect } from 'vitest';
import {
    applyCoverageProposal, approveLine, check180Line, dialogueBlocks, emptySceneCoverage, hasSpot,
    proposeCoverage, sceneFloorPlan, simpleSizeOf, NO_TURN_NOTE, type SceneCoverage, type SceneScript, type CoverageLine,
} from '@/lib/coverage';
import type { ScreenplayLine } from '@/lib/screenplay-model';

const TWO: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. CONCERT HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'MAESTRO faces VIOLA across the stand.' },
    { id: 'c1', type: 'character', text: 'MAESTRO' },
    { id: 'd1', type: 'dialogue', text: 'From the top.' },
    { id: 'c2', type: 'character', text: 'VIOLA' },
    { id: 'd2', type: 'dialogue', text: 'Again?' },
    { id: 'a2', type: 'action', text: 'He taps the stand.' },
    { id: 'c3', type: 'character', text: 'MAESTRO' },
    { id: 'p3', type: 'parenthetical', text: '(quietly)' },
    { id: 'd3', type: 'dialogue', text: 'Again. Until it hurts.' },
    { id: 'c4', type: 'character', text: "VIOLA (CONT'D)" },
    { id: 'd4', type: 'dialogue', text: 'Then it hurts.' },
];
const CHARS = [{ id: 'ent-viola', name: 'Viola' }, { id: 'ent-maestro', name: 'Maestro' }];
const script = (lines: ScreenplayLine[]): SceneScript => ({ sceneId: 'scene-1', number: 1, heading: lines[0].text, lines });
const ids = (lines: ScreenplayLine[]) => lines.map((l) => l.id);

/** The lines of a proposal, with their setup's label / Simple size / subjects. */
function described(p: { setups: { id: string; label: string; subjectIds: string[] }[]; lines: CoverageLine[] }) {
    return p.lines.map((l) => {
        const s = p.setups.find((x) => x.id === l.setupId)!;
        return { label: s.label, size: simpleSizeOf(l.size), who: [...s.subjectIds].sort(), from: l.start.lineId, to: l.end.lineId };
    });
}

describe('dialogueBlocks', () => {
    it('one block per character cue, by Bible id, cue extensions stripped, parentheticals inside', () => {
        expect(dialogueBlocks(TWO, CHARS)).toEqual([
            { speakerId: 'ent-maestro', startLineId: 'c1', endLineId: 'd1' },
            { speakerId: 'ent-viola', startLineId: 'c2', endLineId: 'd2' },
            { speakerId: 'ent-maestro', startLineId: 'c3', endLineId: 'd3' },
            { speakerId: 'ent-viola', startLineId: 'c4', endLineId: 'd4' },
        ]);
    });
    it('a cue with no Bible character is not a speaker', () => {
        expect(dialogueBlocks(TWO, [{ id: 'ent-maestro', name: 'Maestro' }]).map((b) => b.speakerId)).toEqual(['ent-maestro', 'ent-maestro']);
    });
});

describe('proposeCoverage: two speakers (triangle)', () => {
    const p = proposeCoverage(script(TWO), emptySceneCoverage('scene-1'), CHARS);

    it('a Wide master, a Medium per speaker, a Close on the later half of each speaker', () => {
        expect(described(p)).toEqual([
            // Film Rule −1 (owner 2026-10-30): no line starts on the heading or a cue — the edges snap inward
            { label: '1A', size: 'wide', who: ['ent-maestro', 'ent-viola'], from: 'a1', to: 'd4' },
            { label: '1B', size: 'medium', who: ['ent-maestro'], from: 'd1', to: 'd3' },
            { label: '1C', size: 'medium', who: ['ent-viola'], from: 'd2', to: 'd4' },
            { label: '1D', size: 'close', who: ['ent-maestro'], from: 'd3', to: 'd3' },
            { label: '1E', size: 'close', who: ['ent-viola'], from: 'd4', to: 'd4' },
        ]);
    });

    it('every line is dashed, inside the scene, on its own new setup; end = last sentence', () => {
        const inScene = new Set(ids(TWO));
        for (const l of p.lines) {
            expect(l.status).toBe('proposed');
            expect(l.sceneId).toBe('scene-1');
            expect(inScene.has(l.start.lineId) && inScene.has(l.end.lineId)).toBe(true);
            expect(p.setups.some((s) => s.id === l.setupId)).toBe(true);
        }
        expect(p.lines.find((l) => l.end.lineId === 'd3')!.end.sentenceIndex).toBe(1); // "Again. Until it hurts."
        expect(new Set(p.setups.map((s) => s.id)).size).toBe(p.setups.length);
        for (const s of p.setups) expect(s.lineIds.every((id) => inScene.has(id))).toBe(true);
    });

    it('is deterministic (same input → same answer), whatever order the characters come in', () => {
        expect(proposeCoverage(script(TWO), emptySceneCoverage('scene-1'), [...CHARS].reverse())).toEqual(p);
    });

    it('new cameras are placed, all on one side of the actor line (180° check passes)', () => {
        const next = applyCoverageProposal(emptySceneCoverage('scene-1'), { id: 'scene-1' }, p, CHARS);
        expect(next.setups).toHaveLength(5);
        expect(next.setups.every(hasSpot)).toBe(true);
        expect(check180Line(sceneFloorPlan(next), 'ent-maestro', 'ent-viola', next.setups)).toEqual([]);
        expect(next.lines.map((l) => l.id).sort()).toEqual(p.lines.map((l) => l.id).sort());
    });
});

describe('proposeCoverage: one speaker, action only', () => {
    it('one speaker → Wide + Medium + Close on them', () => {
        const lines = TWO.slice(0, 4);
        const p = proposeCoverage(script(lines), emptySceneCoverage('scene-1'), CHARS);
        expect(described(p)).toEqual([
            { label: '1A', size: 'wide', who: ['ent-maestro', 'ent-viola'], from: 'a1', to: 'd1' },
            { label: '1B', size: 'medium', who: ['ent-maestro'], from: 'd1', to: 'd1' },
            { label: '1C', size: 'close', who: ['ent-maestro'], from: 'd1', to: 'd1' },
        ]);
    });

    it('no speakers → Wide over the scene + one Medium on the later half of the action', () => {
        const lines: ScreenplayLine[] = [
            { id: 'h1', type: 'scene-heading', text: 'EXT. ROOF - DAWN' },
            { id: 'a1', type: 'action', text: 'Wind.' },
            { id: 'a2', type: 'action', text: 'A door bangs.' },
            { id: 'a3', type: 'action', text: 'Nobody comes.' },
        ];
        const p = proposeCoverage(script(lines), emptySceneCoverage('scene-1'), []);
        expect(described(p)).toEqual([
            { label: '1A', size: 'wide', who: [], from: 'a1', to: 'a3' },
            { label: '1B', size: 'medium', who: [], from: 'a2', to: 'a3' },
        ]);
    });

    it('labels follow the given scene number and skip letters already taken', () => {
        const p3 = proposeCoverage(script(TWO.slice(0, 4)), emptySceneCoverage('scene-1'), CHARS, { sceneNumber: 3 });
        const base: SceneCoverage = applyCoverageProposal(emptySceneCoverage('scene-1'), { id: 'scene-1' }, p3, CHARS);
        expect(base.setups.map((s) => s.label).sort()).toEqual(['3A', '3B', '3C']);
        const more = proposeCoverage(script(TWO), base, CHARS, { sceneNumber: 3 });
        expect(more.setups.every((s) => !['3A', '3B', '3C'].includes(s.label))).toBe(true);
    });
});

describe('ADD, NEVER OVERRIDE', () => {
    const first = proposeCoverage(script(TWO), emptySceneCoverage('scene-1'), CHARS);
    const once = applyCoverageProposal(emptySceneCoverage('scene-1'), { id: 'scene-1' }, first, CHARS);

    it('running it twice adds nothing the second time (and the coverage is the same object)', () => {
        const again = proposeCoverage(script(TWO), once, CHARS);
        // t_8ca711a6: nothing added; the loud "no turn" note still rides along (never a silent run)
        expect(again).toEqual({ setups: [], lines: [], notes: [NO_TURN_NOTE] });
        expect(applyCoverageProposal(once, { id: 'scene-1' }, again, CHARS)).toBe(once);
    });

    it('approved lines and their setups are never changed or removed', () => {
        const wide = once.lines.find((l) => l.start.lineId === 'a1' && l.end.lineId === 'd4')!;   // the Wide (Rule −1: never on h1)
        const decided = approveLine(once, wide.id);
        const p = proposeCoverage(script(TWO), decided, CHARS);
        expect(p.lines).toEqual([]);
        const next = applyCoverageProposal(decided, { id: 'scene-1' }, p, CHARS);
        expect(next.lines.find((l) => l.id === wide.id)).toEqual({ ...wide, status: 'approved' });
        expect(next.setups.find((s) => s.id === wide.setupId)).toEqual(decided.setups.find((s) => s.id === wide.setupId));
    });

    it('a removed suggestion comes back as a new line on a new setup; existing ones stay untouched (no id clash)', () => {
        const close = once.lines.find((l) => l.start.lineId === 'd4')!;   // Viola's Close (Rule −1: off her cue c4)
        const without = { ...once, lines: once.lines.filter((l) => l.id !== close.id) };
        const p = proposeCoverage(script(TWO), without, CHARS);
        expect(p.lines).toHaveLength(1);
        expect(p.setups).toHaveLength(1);
        expect(p.lines[0].setupId).toBe(p.setups[0].id);
        expect(without.setups.some((s) => s.id === p.setups[0].id || s.label === p.setups[0].label)).toBe(false);
        expect(without.lines.some((l) => l.id === p.lines[0].id)).toBe(false);
        const next = applyCoverageProposal(without, { id: 'scene-1' }, p, CHARS);
        for (const l of without.lines) expect(next.lines.find((x) => x.id === l.id)).toEqual(l);
        for (const s of without.setups) expect(next.setups.find((x) => x.id === s.id)).toEqual(s);
    });

    it('a matching line already on the script (any status) is not proposed again', () => {
        const cov = emptySceneCoverage('scene-1');
        const hand: SceneCoverage = {
            ...cov,
            setups: [{ id: 'setup-hand', label: '1A', framing: 'WS', lens: 'none', x: 0, y: 0, aim: { x: 0, y: -1 }, subjectIds: [], lineIds: ids(TWO), order: 1 }],
            lines: [{ id: 'cline-hand', sceneId: 'scene-1', setupId: 'setup-hand', size: 'WS', start: { lineId: 'h1', sentenceIndex: 0 }, end: { lineId: 'd4', sentenceIndex: 0 }, status: 'approved' }],
        };
        const p = proposeCoverage(script(TWO), hand, CHARS);
        expect(described(p).map((d) => d.size)).toEqual(['medium', 'medium', 'close', 'close']);
        expect(p.setups.map((s) => s.label)).toEqual(['1B', '1C', '1D', '1E']);
    });

    it('a script that is not this scene is a loud error', () => {
        expect(() => proposeCoverage(script(TWO), emptySceneCoverage('scene-2'), CHARS)).toThrow(/another scene/);
    });
});

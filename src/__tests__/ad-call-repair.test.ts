/* ═══════════════════════════════════════════════════════════════
   AD-CALL-1 · tool calling: no "Unknown tool", closed departments open, did-you-mean, close-match picks.
   From the 30-day "Where the AD struggles" list (65 of 201 failures = the AD asked wrongly).
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
    closestTools, unknownToolMessage, closeChoice, bridgeCallOf, pickSceneNumber, NO_TOOL_NAME_MESSAGE, editDistance, nameWords,
} from '@/lib/assistant-director/ad-call-repair';
import { AD_TOOLS, getADTool, isToolShown, notShownMessage } from '@/lib/assistant-director/ad-tools';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { loadedAreasOf } from '@/lib/assistant-director/ad-job';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';
import { buildADDirective } from '@/lib/assistant-director/ad-protocol';
import { NEXT_MOVE } from '@/lib/assistant-director/ad-errors';
import { LOOK_ONLY_TOOLS } from '@/lib/assistant-director/ad-honesty';
import { buildStruggles } from '@/lib/observability/ad-struggles';
import { holdDroppedText, clearDroppedText } from '@/lib/assistant-director/ad-reading-tools';
import { pickProject } from '@/lib/assistant-director/ad-project-tools';

const keys = (name: string) => closestTools(name, AD_TOOLS).map((t) => t.key);

describe('pure helpers', () => {
    it('edit distance counts a swap of two neighbours as one', () => {
        expect(editDistance('readScene', 'readScene')).toBe(0);
        expect(editDistance('raedScene', 'readScene')).toBe(1);
        expect(editDistance('', 'abc')).toBe(3);
    });
    it('splits a tool key into its words', () => {
        expect(nameWords('writeSceneLines')).toEqual(['write', 'scene', 'line']);
        expect(nameWords('whoAmI')).toEqual(['who']);
    });
});

describe('1 · a call with no tool name', () => {
    it('is answered plainly, counted as garbled — never "Unknown tool undefined"', async () => {
        for (const call of [{ args: {} }, { tool: '', args: {} }, { tool: '   ', args: {} }, { tool: 7, args: {} }]) {
            const out = await executeADTool(call as never);
            expect(out.status).toBe('error');
            if (out.status !== 'error') continue;
            expect(out.result.message).toBe(NO_TOOL_NAME_MESSAGE);
            expect(out.result.message).not.toMatch(/undefined|Unknown tool/);
            expect(out.result.errorKind).toBe('garbled');
        }
        expect(NEXT_MOVE.garbled).toMatch(/exact key/);
    });
    it('the live bridge reads the MCP SDK shape { name, arguments } and a bare name (the cause of the ×12)', () => {
        expect(bridgeCallOf({ name: 'readProject', arguments: { a: 1 } })).toEqual({ tool: 'readProject', args: { a: 1 } });
        expect(bridgeCallOf({ tool: 'readScene', args: { scene: 1 } })).toEqual({ tool: 'readScene', args: { scene: 1 } });
        expect(bridgeCallOf('scriptMap', { from: 'project' })).toEqual({ tool: 'scriptMap', args: { from: 'project' } });
        expect(bridgeCallOf(undefined)).toEqual({ tool: '', args: {} });
        expect(bridgeCallOf({ tool: 'x', args: [1] })).toEqual({ tool: 'x', args: {} });
    });
    it('a struggle line for a nameless step is counted as garbled, not as a failed tool', () => {
        const ev = (seq: number, payload: Record<string, unknown>) => ({
            id: `e${seq}`, session_id: 's1', seq, kind: 'tool-step', client_at: `2026-11-08T10:00:0${seq}Z`, user_id: 'owner', project_id: null, payload,
        });
        const out = buildStruggles(
            [ev(1, { tool: '', status: 'error', ok: false, message: NO_TOOL_NAME_MESSAGE, errorKind: 'garbled' }),
                ev(2, { tool: 'readScene', status: 'error', ok: false, message: 'There is no scene 9', errorKind: 'wrong-target' })],
            [], [], { ownerId: 'owner', ownerName: null, projectNames: new Map(), research: new Map() });
        expect(out.totals.garbled).toBe(1);
        expect(out.totals['tool-failed']).toBe(1);
        expect(out.lines.find((l) => l.kind === 'garbled')!.text).toMatch(/no tool name/i);
    });
});

describe('2 · did you mean', () => {
    it('whoAmI → readProject first', () => {
        expect(keys('whoAmI')[0]).toBe('readProject');
    });
    it('a typo or a near name → the real key first', () => {
        expect(keys('writeSceneLine')[0]).toBe('writeSceneLines');
        expect(keys('redScene')[0]).toBe('readScene');
        expect(keys('getScene')[0]).toBe('readScene');
        expect(keys('scriptmap')[0]).toBe('scriptMap');
    });
    it('always 3, stable, real keys', () => {
        const a = keys('flyToTheMoon');
        expect(a).toHaveLength(3);
        expect(keys('flyToTheMoon')).toEqual(a);
        for (const k of a) expect(getADTool(k)).toBeDefined();
    });
    it('the executor replies with the 3 + their plain use, type unsupported, nothing ran', async () => {
        const out = await executeADTool({ tool: 'whoAmI', args: {} });
        expect(out.status).toBe('error');
        if (out.status !== 'error') return;
        expect(out.result.message).toBe(unknownToolMessage('whoAmI', AD_TOOLS));
        expect(out.result.message).toMatch(/^There is no tool called "whoAmI", so nothing ran\. Did you mean readProject \(look at the project\), /);
        expect(out.result.message).not.toMatch(/Unknown tool/);
        expect(out.result.errorKind).toBe('unsupported');
        expect(NEXT_MOVE.unsupported).toMatch(/Did you mean/);
    });
});

describe('3 · a closed department opens and runs in the same step', () => {
    beforeEach(() => { endADMove(); });
    afterEach(() => { vi.restoreAllMocks(); });
    it('writeSceneLines from Muybridge runs (no "call listMoreTools first")', async () => {
        const move = beginADMove();
        const tool = getADTool('writeSceneLines')!;
        expect(isToolShown(tool, 'muybridge')).toBe(false);
        const run = vi.spyOn(tool, 'run').mockResolvedValue({ ok: true, message: 'Wrote 2 lines.' });
        const out = await executeADTool({ tool: 'writeSceneLines', args: { scene: 'INT. HALL - NIGHT', lines: [{ type: 'action', text: 'Rain.' }] } }, { onPage: { page: 'muybridge' } });
        expect(run).toHaveBeenCalledTimes(1); // it RAN in this step — no listMoreTools turn first
        const said = out.status === 'needs-approval' ? out.prompt : out.result.message;
        expect(said).not.toMatch(/listMoreTools/);
        // (the mocked run wrote nothing, so the honesty layer's change check rightly says so — still the same step)
        expect(said).toMatch(/\(opened the Screenplay tools for this request\)$/);
        expect(loadedAreasOf(move)).toContain('write');
        expect(notShownMessage(tool)).not.toMatch(/listMoreTools|first/);
    });
    it('a tool that ran from a closed department reads as plain done + the opened line', async () => {
        beginADMove();
        const tool = getADTool('readScene')!;
        expect(isToolShown(tool, 'muybridge')).toBe(true); // reading is everywhere — pick a closed READ-only one
        const closed = AD_TOOLS.find((t) => !isToolShown(t, 'muybridge') && LOOK_ONLY_TOOLS.has(t.key) && t.params.every((p) => !p.required))!;
        expect(closed).toBeDefined();
        const run = vi.spyOn(closed, 'run').mockResolvedValue({ ok: true, message: 'Read it.' });
        const out = await executeADTool({ tool: closed.key, args: {} }, { onPage: { page: 'muybridge' } });
        expect(run).toHaveBeenCalledTimes(1);
        expect(out.status).toBe('done');
        if (out.status !== 'done') return;
        expect(out.result.ok).toBe(true);
        expect(out.result.errorKind).toBeUndefined();
        expect(out.result.message).toMatch(/^Read it\. \(opened the .+ tools for this request\)$/);
    });
    it('the rules text tells the AD to call it directly, not to open the department first', () => {
        const d = buildADDirective('muybridge');
        const rules = d.slice(0, d.indexOf('Available tools:'));
        expect(rules).toMatch(/call it directly by its exact key/);
        expect(rules).not.toMatch(/open its department with listMoreTools and use it/);
    });
});

describe('4 · a value outside a fixed list: the one clearly meant', () => {
    const SECTIONS = ['develop', 'bible', 'coverage', 'storyboard', 'muybridge'];
    it('case / spaces / punctuation → pick', () => {
        expect(closeChoice('Develop', SECTIONS)).toEqual({ pick: 'develop' });
        expect(closeChoice('Story board', SECTIONS)).toEqual({ pick: 'storyboard' });
        expect(closeChoice('Over-the-shoulder', ['Single', 'Two-shot', 'Over the shoulder', 'Group'])).toEqual({ pick: 'Over the shoulder' });
    });
    it('a unique start or a one-letter typo → pick', () => {
        expect(closeChoice('story', SECTIONS)).toEqual({ pick: 'storyboard' });
        expect(closeChoice('storyboards', SECTIONS)).toEqual({ pick: 'storyboard' });
        expect(closeChoice('muybrige', SECTIONS)).toEqual({ pick: 'muybridge' });
    });
    it('nothing close → none (the refusal lists the choices); several → several, never a guess', () => {
        expect(closeChoice('studio', SECTIONS)).toEqual({ none: true });
        expect(closeChoice('', SECTIONS)).toEqual({ none: true });
        expect(closeChoice('wide', ['Wide', 'Wide (2)', 'Close'])).toEqual({ pick: 'Wide' });
        expect(closeChoice('med', ['Medium', 'Medium close', 'Wide'])).toEqual({ several: ['Medium', 'Medium close'] });
    });
    it('the executor RUNS an enum call with the clearly meant choice and says which it used', async () => {
        const tool = getADTool('openSection')!;
        const run = vi.spyOn(tool, 'run').mockResolvedValue({ ok: true, message: 'Opened the storyboard.' });
        const out = await executeADTool({ tool: 'openSection', args: { section: 'Storyboard' } });
        expect(run).toHaveBeenCalledWith({ section: 'storyboard' }, expect.anything());
        expect(out.status).toBe('done');
        if (out.status === 'done') expect(out.result.message).toBe('Opened the storyboard. (section: used "storyboard" for "Storyboard")');
        run.mockRestore();
    });
    it('the executor still refuses a value with no close choice, listing the choices', async () => {
        const out = await executeADTool({ tool: 'openSection', args: { section: 'studio' } });
        expect(out.status).toBe('error');
        if (out.status === 'error') {
            expect(out.result.message).toMatch(/Parameter "section" must be one of: develop, bible, coverage, storyboard, muybridge/);
            expect(out.result.errorKind).toBe('bad-params');
        }
    });
});

describe('4b · scene heading → its number, project name by case/spaces', () => {
    const SCENES = [
        { n: 0, heading: '(before the first scene)' },
        { n: 1, heading: "INT. ROSIE'S DINER - DAY" },
        { n: 2, heading: 'EXT. PARKING LOT - NIGHT' },
        { n: 3, heading: "INT. ROSIE'S DINER - NIGHT" },
    ];
    it('the same heading (any case / punctuation) → its number', () => {
        expect(pickSceneNumber("INT. ROSIE'S DINER - DAY", SCENES)).toEqual({ value: 1, said: "scene 1 (INT. ROSIE'S DINER - DAY)" });
        expect(pickSceneNumber('int rosies diner day', SCENES)).toEqual({ value: 1, said: "scene 1 (INT. ROSIE'S DINER - DAY)" });
        expect(pickSceneNumber('Scene 2', SCENES)).toEqual({ value: 2, said: 'scene 2' });
        expect(pickSceneNumber('parking lot', SCENES)).toEqual({ value: 2, said: 'scene 2 (EXT. PARKING LOT - NIGHT)' });
    });
    it('two scenes fit → both listed; nothing fits → null', () => {
        expect(pickSceneNumber("Rosie's diner", SCENES)).toEqual({ choices: ["scene 1 (INT. ROSIE'S DINER - DAY)", "scene 3 (INT. ROSIE'S DINER - NIGHT)"] });
        expect(pickSceneNumber('the beach', SCENES)).toBeNull();
    });
    it('readScene through the executor: a heading runs as its number and says which', async () => {
        holdDroppedText('diner.txt', "INT. ROSIE'S DINER - DAY\n\nRosie wipes the counter.\n\nEXT. PARKING LOT - NIGHT\n\nRain.\n");
        const out = await executeADTool({ tool: 'readScene', args: { scene: "INT. ROSIE'S DINER - DAY", from: 'dropped', fileName: 'diner.txt' } });
        expect(out.status).toBe('done');
        if (out.status !== 'done') return;
        expect(out.result.ok).toBe(true);
        expect((out.result.data as { heading: string }).heading).toBe("INT. ROSIE'S DINER - DAY");
        expect(out.result.message).toMatch(/\(scene: used "scene 1 \(INT\. ROSIE'S DINER - DAY\)" for "INT\. ROSIE'S DINER - DAY"\)/);
        const two = await executeADTool({ tool: 'readScene', args: { scene: 'diner night parking', from: 'dropped', fileName: 'diner.txt' } });
        expect(two.status).toBe('error'); // fits no heading → the plain "must be a number" refusal
        if (two.status === 'error') expect(two.result.errorKind).toBe('bad-params');
        clearDroppedText();
    });
    it('pickProject: "ModelTests" / "model-tests" → "Model Tests"', () => {
        const ROWS = [{ name: 'Model Tests', folderName: 'p-1' }, { name: 'Moonrise', folderName: 'p-2' }] as never[];
        expect(pickProject(ROWS, 'ModelTests')).toEqual({ entry: ROWS[0] });
        expect(pickProject(ROWS, 'model-tests')).toEqual({ entry: ROWS[0] });
    });
});

/* AD-F10 (owner yes, 2026-11-06): after an APPROVED picture/video run lands (the ask card's yes, or the Generate
   sheet's click), the AD says ONE wrap-up in the active personality's full voice: what came back (name, tool, model,
   size), the landing check's result, and one suggestion. One model call, never a loop, nothing else runs; in the
   middle of a batch of several runs it stays quiet and speaks once at the end. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const executeADTool = vi.fn();
vi.mock('@/lib/assistant-director/ad-executor', () => ({ executeADTool: (...a: unknown[]) => executeADTool(...a) }));

import { runMediaWrapUp, wrapUpNote, WRAP_UP_MARK, isLandedMedia, mediaBatchStillGoing } from '@/lib/assistant-director/ad-media-wrapup';
import { planJobFor, tickJob, __resetADJobs } from '@/lib/assistant-director/ad-job';
import { studioNote, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { DIRECT_RUN_MARK } from '@/lib/assistant-director/ad-honesty';
import type { ADToolResult } from '@/lib/assistant-director/ad-types';

const MSG = "Made an image with FLUX 3 Pro. Saved to the Bin as 'FLUX 3 Pro · a red door' [Bin id b1]. " +
    'Checked: the picture is saved (1.2 MB); the picture opens (1440×800); it is in the Bin.';
const landed: ADToolResult = {
    ok: true, message: MSG,
    data: { image: { url: 'blob:x', mediaKey: 'ad/p/1', prompt: 'a red door', binAssetId: 'b1', label: 'FLUX 3 Pro · a red door' }, binAssetId: 'b1' },
};
const call = { tool: 'generateImage', args: { prompt: 'a red door' } };

function harness(reply: string, extra: Partial<{ stop: boolean }> = {}) {
    const turns: ADLoopTurn[] = [
        { role: 'user', content: 'make a picture of a red door' },
        { role: 'user', hidden: true, content: studioNote('generateImage', landed) + DIRECT_RUN_MARK },
    ];
    const seen: string[][] = [];
    const askModel = vi.fn(async () => { seen.push(turns.map((t) => t.content)); return reply; });
    const io = {
        askModel,
        addTurn: (t: ADLoopTurn) => { turns.push(t); },
        onApproval: vi.fn(),
        getTurns: () => turns,
        shouldStop: () => !!extra.stop,
        wait: async () => {},
    };
    return { io, turns, askModel, seen };
}

beforeEach(() => { __resetADJobs(); executeADTool.mockReset(); });

describe('AD-F10: one wrap-up after an approved picture/video run', () => {
    it('asks the model exactly ONCE, with the wrap-up note (full voice, facts, landing check, one suggestion)', async () => {
        const h = harness('The red door is in — FLUX 3 Pro, 1440×800, filed in the Bin and checked. Shall we try it at night?');
        const out = await runMediaWrapUp(h.io, call, landed, { move: null });
        expect(out).toBe('wrapped');
        expect(h.askModel).toHaveBeenCalledTimes(1);
        const note = h.seen[0][h.seen[0].length - 1];
        expect(note.startsWith(WRAP_UP_MARK)).toBe(true);
        expect(note).toMatch(/full voice/);
        expect(note).toMatch(/name/); expect(note).toMatch(/model/); expect(note).toMatch(/size/);
        expect(note).toMatch(/landing check/i);
        expect(note).toMatch(/ONE suggestion/);
        expect(note).toContain('the picture opens (1440×800)'); // the check's own words, unchanged
        expect(note).toMatch(/no ad-action block/);
        // the spoken wrap-up lands in the chat
        expect(h.turns.some((t) => t.role === 'assistant' && !t.hidden && t.content.startsWith('The red door is in'))).toBe(true);
        expect(executeADTool).not.toHaveBeenCalled();
    });

    it('never a loop: an action block in the wrap-up is NOT run, and no second ask', async () => {
        const h = harness('Lovely. Let me make a wider one.\n```ad-action\n{"tool":"generateImage","args":{"prompt":"wider"}}\n```');
        await runMediaWrapUp(h.io, call, landed, { move: null });
        expect(h.askModel).toHaveBeenCalledTimes(1);
        expect(executeADTool).not.toHaveBeenCalled();
        expect(h.turns.some((t) => t.step && /nothing ran/.test(t.step))).toBe(true);
    });

    it('a false claim in the wrap-up is held back by the honesty check, with no second ask', async () => {
        const h = harness('The door is in. I\u2019ve renamed the project to Red Door.');
        h.turns.push({ role: 'user', hidden: true, content: studioNote('renameProject', { ok: false, message: 'No project is open.' }) });
        await runMediaWrapUp(h.io, call, landed, { move: null });
        expect(h.askModel).toHaveBeenCalledTimes(1);
        expect(h.turns.some((t) => !t.hidden && !t.step && t.content.includes('renamed the project'))).toBe(false);
        expect(h.turns.some((t) => t.step && /Honesty check · held back the wrap-up/.test(t.step))).toBe(true);
    });

    it('mid-batch: no wrap-up while more planned runs are still to come; once at the end', async () => {
        planJobFor(7, [
            { tool: 'generateImage', what: 'door by day' },
            { tool: 'generateImage', what: 'door at night' },
        ]);
        tickJob(7, 'generateImage', 'done');
        const mid = harness('should not be asked');
        expect(mediaBatchStillGoing(7)).toBe(true);
        expect(await runMediaWrapUp(mid.io, call, landed, { move: 7 })).toBe('mid-batch');
        expect(mid.askModel).not.toHaveBeenCalled();

        tickJob(7, 'generateImage', 'done');
        expect(mediaBatchStillGoing(7)).toBe(false);
        const end = harness('Both doors are in.');
        end.turns.push({ role: 'user', hidden: true, content: studioNote('generateImage', landed) + DIRECT_RUN_MARK });
        expect(await runMediaWrapUp(end.io, call, landed, { move: 7 })).toBe('wrapped');
        expect(end.askModel).toHaveBeenCalledTimes(1);
        expect(end.seen[0][end.seen[0].length - 1]).toMatch(/2 runs/);
    });

    it('no wrap-up for a failed run, a non-picture result, or after Stop', async () => {
        const a = harness('x');
        expect(await runMediaWrapUp(a.io, call, { ok: false, message: 'No key.' }, { move: null })).toBe('skipped');
        const b = harness('x');
        expect(await runMediaWrapUp(b.io, { tool: 'renameProject', args: {} }, { ok: true, message: 'Renamed.' }, { move: null })).toBe('skipped');
        const c = harness('x', { stop: true });
        expect(await runMediaWrapUp(c.io, call, landed, { move: null })).toBe('stopped');
        for (const h of [a, b, c]) expect(h.askModel).not.toHaveBeenCalled();
        expect(isLandedMedia(landed)).toBe(true);
        expect(isLandedMedia({ ok: true, message: 'x', data: { video: { mediaKey: 'k' } } })).toBe(true);
        expect(isLandedMedia({ ok: true, message: 'x', data: { audio: { mediaKey: 'k' } } })).toBe(false);
    });

    it('the note carries the result facts verbatim', () => {
        expect(wrapUpNote('Generate an image', MSG, 1)).toContain(MSG);
    });

    it('the hook asks for the wrap-up after an approved card AND a Generate-sheet click, through the ONE persona fetch', () => {
        const hook = readFileSync(join(__dirname, '..', 'lib', 'assistant-director', 'use-assistant-director.ts'), 'utf8');
        const approve = hook.slice(hook.indexOf('const approvePending'), hook.indexOf('const rejectPending'));
        expect(approve).toMatch(/wrapUpMedia\(p\.call, outcome\.result\)/);
        const sheet = hook.slice(hook.indexOf('const runToolApproved'), hook.indexOf('const runCardAction'));
        expect(sheet).toMatch(/wrapUpMedia\(\{ tool, args \}, outcome\.result\)/);
        expect(hook).toMatch(/runMediaWrapUp\(\{\s*askModel,/);
        expect(hook.match(/fetch\('\/api\/chat\/open-thought'/g)).toHaveLength(1);
    });
});

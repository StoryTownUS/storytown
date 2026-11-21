/* ═══════════════════════════════════════════════════════════════
   AD-S1 · the AD safety pack, through the REAL loop (io mocked):
   A. busy-AI retry (only the model call, never a tool)
   B. a garbled tool call is sent back once, then a loud plain message
   C. the same call failing the same way 3× stops the loop
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('@/lib/assistant-director/ad-executor', async (orig) => {
    const real = await orig<typeof import('@/lib/assistant-director/ad-executor')>();
    return { ...real, executeADTool: vi.fn(real.executeADTool) };
});
vi.mock('@/lib/assistant-director/ad-recorder', async (orig) => {
    const real = await orig<typeof import('@/lib/assistant-director/ad-recorder')>();
    return { ...real, recordAD: vi.fn(() => null) };
});

import { runADLoop, GARBLED_MARK, type ADLoopTurn, type ADLoopIO } from '@/lib/assistant-director/ad-loop';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { recordAD } from '@/lib/assistant-director/ad-recorder';
import { beginADRun, endADRun, requestADStop, adStopRequested } from '@/lib/assistant-director/ad-stop';
import {
    ADModelError, modelErrorFromResponse, retryDelayMs, busyRetryLine, RETRY_CAP_MS,
} from '@/lib/assistant-director/ad-model-retry';
import { readADAction, parseADAction } from '@/lib/assistant-director/ad-protocol';

const exec = vi.mocked(executeADTool);
const rec = vi.mocked(recordAD);

const block = (tool: string, args: Record<string, unknown> = {}) => '```ad-action\n' + JSON.stringify({ tool, args }) + '\n```';
const busy = (retryAfterMs?: number) => modelErrorFromResponse(429, JSON.stringify({
    error: 'anthropic: 429 Too Many Requests', category: 'rate_limited', retryable: true,
    ...(retryAfterMs != null ? { retryAfterMs } : {}),
}));

/** A loop run with scripted model replies (a function entry throws). */
function harness(replies: (string | (() => never))[], extra: Partial<ADLoopIO> = {}) {
    const turns: ADLoopTurn[] = [{ role: 'user', content: 'please help' }];
    const waits: number[] = [];
    let asked = 0;
    const io: ADLoopIO = {
        askModel: async () => {
            const r = replies[asked++];
            if (r === undefined) throw new Error('asked more times than scripted');
            return typeof r === 'function' ? r() : r;
        },
        addTurn: (t) => turns.push(t),
        getTurns: () => turns,
        onApproval: () => { throw new Error('no approval expected'); },
        shouldStop: adStopRequested,
        wait: async (ms) => { waits.push(ms); },
        ...extra,
    };
    return { io, turns, waits, asked: () => asked };
}
const visible = (turns: ADLoopTurn[]) => turns.filter((t) => !t.hidden && !t.step && t.role === 'assistant');
const steps = (turns: ADLoopTurn[]) => turns.filter((t) => t.step).map((t) => t.step as string);

beforeEach(async () => {
    endADRun(); beginADRun(); rec.mockClear();
    const real = await vi.importActual<typeof import('@/lib/assistant-director/ad-executor')>('@/lib/assistant-director/ad-executor');
    exec.mockReset(); exec.mockImplementation(real.executeADTool);
});

describe('A · busy-AI retry (only the model call)', () => {
    it('pure parts: route body → error, delays (route ask / 3 s then 8 s / 20 s cap), step line', () => {
        const e = busy(1500);
        expect(e).toBeInstanceOf(ADModelError);
        expect(e.retryable).toBe(true);
        expect(e.retryAfterMs).toBe(1500);
        expect(e.message).toMatch(/busy right now/);
        expect(e.message).toMatch(/429 Too Many Requests/); // the real reason, never generic
        expect(modelErrorFromResponse(400, '{"error":"bad request body","category":"invalid_request","retryable":false}').retryable).toBe(false);
        expect(modelErrorFromResponse(500, 'oops not json').message).toBe('API 500: oops not json');
        expect(retryDelayMs(0)).toBe(3000);
        expect(retryDelayMs(1)).toBe(8000);
        expect(retryDelayMs(0, 1200)).toBe(1200);
        expect(retryDelayMs(0, 120_000)).toBe(RETRY_CAP_MS);
        expect(busyRetryLine(1)).toBe('The AI was busy, trying again (1 of 2)');
    });

    it('429 with retryAfterMs → waits that long, shows the step line, then succeeds', async () => {
        const h = harness([() => { throw busy(1500); }, 'Hello — what are we shooting today?']);
        expect(await runADLoop(h.io)).toBe('talked');
        expect(h.asked()).toBe(2);
        expect(h.waits).toEqual([1500]);
        expect(steps(h.turns)).toContain('The AI was busy, trying again (1 of 2)');
        expect(visible(h.turns).at(-1)?.content).toBe('Hello — what are we shooting today?');
    });

    it('2 busy failures then success → 2 retries with the default waits', async () => {
        const h = harness([() => { throw busy(); }, () => { throw busy(); }, 'Ready when you are — which scene?']);
        expect(await runADLoop(h.io)).toBe('talked');
        expect(h.asked()).toBe(3);
        expect(h.waits).toEqual([3000, 8000]);
        expect(steps(h.turns)).toEqual(expect.arrayContaining([
            'The AI was busy, trying again (1 of 2)', 'The AI was busy, trying again (2 of 2)',
        ]));
    });

    it('3 busy failures → stops asking and throws the loud REAL message', async () => {
        const h = harness([() => { throw busy(); }, () => { throw busy(); }, () => { throw busy(); }]);
        const err = await runADLoop(h.io).then(() => null, (e: Error) => e);
        expect(err).toBeInstanceOf(ADModelError);
        expect(err!.message).toMatch(/busy right now/);
        expect(err!.message).toMatch(/429 Too Many Requests/);
        expect(err!.message).toMatch(/tried 3 times/);
        expect(err!.message).not.toMatch(/an error occurred/i);
        expect(h.asked()).toBe(3);
    });

    it('a non-retryable 400 → no retry, the real message', async () => {
        const bad = modelErrorFromResponse(400, JSON.stringify({ error: 'messages: field required', category: 'invalid_request', retryable: false }));
        const h = harness([() => { throw bad; }, 'never asked']);
        await expect(runADLoop(h.io)).rejects.toThrow('messages: field required');
        expect(h.asked()).toBe(1);
        expect(h.waits).toEqual([]);
        expect(steps(h.turns).some((s) => s.startsWith('The AI was busy'))).toBe(false);
    });

    it('Stop pressed during the wait → stops at once, no further call', async () => {
        const h = harness([() => { throw busy(); }, 'never asked'], { wait: async () => { requestADStop(); } });
        expect(await runADLoop(h.io)).toBe('stopped');
        expect(h.asked()).toBe(1);
    });

    it("a TOOL's failure is never retried (even a busy-sounding one): the tool runs once", async () => {
        exec.mockImplementationOnce(async () => ({ status: 'error', result: { ok: false, message: '429 rate limited — the engine is busy', errorKind: 'tool-failed' } }));
        const h = harness([block('readProject'), 'Which part do you want me to look at?']);
        await runADLoop(h.io);
        expect(exec).toHaveBeenCalledTimes(1);
        expect(h.asked()).toBe(2);
        expect(h.waits).toEqual([]);
        expect(steps(h.turns).some((s) => s.startsWith('The AI was busy'))).toBe(false);
    });
});

describe('B · garbled tool call', () => {
    it('readADAction tells prose, a call, and a garbled block apart', () => {
        expect(readADAction('just talking').kind).toBe('prose');
        expect(readADAction(`Reading. ${block('readProject')}`).kind).toBe('action');
        const bad = readADAction('Renaming it.\n```ad-action\n{ "tool": "renameProject", args: {} }\n```');
        expect(bad.kind).toBe('garbled');
        if (bad.kind === 'garbled') { expect(bad.reason).toMatch(/JSON could not be read/); expect(bad.cleanText).toBe('Renaming it.'); }
        expect(readADAction('```ad-action\n{ "args": {} }\n```')).toMatchObject({ kind: 'garbled', reason: 'the block has no "tool" name' });
        expect(readADAction('On it.\n```ad-action\n{ "tool": "readProject"')).toMatchObject({ kind: 'garbled', cleanText: 'On it.' });
        // the old door keeps its shape: null for anything that is not a readable call
        expect(parseADAction('```ad-action\n{nope}\n```')).toBeNull();
        expect(parseADAction(block('readProject'))?.call.tool).toBe('readProject');
    });

    it('garbled fence → hidden note once, then the resent call works', async () => {
        exec.mockImplementationOnce(async () => ({ status: 'done', result: { ok: true, message: 'Read the project.' } }));
        const h = harness([
            'Let me read the project.\n```ad-action\n{ "tool": "readProject", args: }\n```',
            `Let me read the project. ${block('readProject')}`,
            'Which scene shall we work on?',
        ]);
        expect(await runADLoop(h.io)).toBe('talked');
        const notes = h.turns.filter((t) => t.hidden && t.content.startsWith(GARBLED_MARK));
        expect(notes).toHaveLength(1);
        expect(notes[0].content).toMatch(/wasn't readable: the JSON could not be read/);
        expect(notes[0].content).toMatch(/send it again/i);
        expect(exec).toHaveBeenCalledTimes(1);
        expect(exec.mock.calls[0][0].tool).toBe('readProject');
        expect(rec).toHaveBeenCalledWith('honesty-catch', expect.objectContaining({ kind: 'garbled-call', gaveUp: false }));
        for (const t of visible(h.turns)) expect(t.content).not.toMatch(/```|ad-action/);
    });

    it('garbled twice in one message → a loud plain message, nothing ran, the raw block never shows', async () => {
        const h = harness([
            'Renaming.\n```ad-action\n{ "tool": "renameProject", "args": { name: "X" } }\n```',
            'Renaming.\n```ad-action\n{ "tool": "renameProject"',
            'never asked',
        ]);
        expect(await runADLoop(h.io)).toBe('talked');
        expect(h.asked()).toBe(2);
        expect(exec).not.toHaveBeenCalled();
        const shown = visible(h.turns);
        expect(shown).toHaveLength(1);
        expect(shown[0].content).toMatch(/came out unreadable twice, so nothing was done/);
        expect(shown[0].content).toMatch(/cut off before it ended/); // the real reason, in plain words
        for (const t of shown) expect(t.content).not.toMatch(/```|ad-action|renameProject/);
        expect(rec).toHaveBeenCalledWith('honesty-catch', expect.objectContaining({ kind: 'garbled-call', gaveUp: true }));
    });
});

describe('C · same-failure brake', () => {
    const fail = (message: string, errorKind = 'tool-failed') =>
        async () => ({ status: 'error' as const, result: { ok: false, message, errorKind: errorKind as never } });

    it('the same call failing the same way 3× → stops with the real error', async () => {
        exec.mockImplementation(fail('Scene 9 does not exist in this script.'));
        const call = block('readScene', { scene: 9 });
        const h = harness([call, call, call, 'never asked']);
        expect(await runADLoop(h.io)).toBe('repeated-failure');
        expect(exec).toHaveBeenCalledTimes(3);
        expect(h.asked()).toBe(3);
        const last = visible(h.turns).at(-1)!.content;
        expect(last).toMatch(/failed 3 times/);
        expect(last).toMatch(/Scene 9 does not exist in this script\./);
        expect(h.turns.some((t) => t.hidden && t.content.startsWith('[studio:brake]'))).toBe(true);
        expect(rec).toHaveBeenCalledWith('honesty-catch', expect.objectContaining({ kind: 'same-failure' }));
    });

    it('argument order does not make it a different call', async () => {
        exec.mockImplementation(fail('No such shot.'));
        const h = harness([
            '```ad-action\n{"tool":"showShot","args":{"a":1,"b":2}}\n```',
            '```ad-action\n{"tool":"showShot","args":{"b":2,"a":1}}\n```',
            '```ad-action\n{"tool":"showShot","args":{"a":1,"b":2}}\n```',
        ]);
        expect(await runADLoop(h.io)).toBe('repeated-failure');
    });

    it("different args don't trip it", async () => {
        exec.mockImplementation(fail('Scene not found.'));
        const h = harness([
            block('readScene', { scene: 7 }), block('readScene', { scene: 8 }), block('readScene', { scene: 9 }),
            'Which scene did you mean?',
        ]);
        expect(await runADLoop(h.io)).toBe('talked');
        expect(exec).toHaveBeenCalledTimes(3);
    });

    it('AD-T3: a closed department\'s tool is never refused with "open it first" — it opens and runs the real gate', async () => {
        // The REAL executor: addCoverageLine is not in the welcome page's set → its department opens, the call runs.
        const call = block('addCoverageLine', { scene: '1', setup: 'A' });
        const h = harness([call, 'Which scene should I cover?'], { currentPage: () => 'welcome' });
        await runADLoop(h.io);
        expect(exec).toHaveBeenCalledTimes(1);
        const results = await Promise.all(exec.mock.results.map((r) => r.value));
        for (const r of results) {
            expect(r.result.errorKind).not.toBe('not-loaded');
            expect(r.result.message).toContain('(opened the Coverage tools for this request)');
        }
    });
});

/* MCP-HONESTY 2 (owner "all 3", 2026-11-20): the Stop hook runs the AD's OWN checkReply on Claude Code's last reply,
   against this turn's mcp__storytown__liveCallTool results. Honest sentences pass; a false done / false failure is held. */
import { describe, it, expect } from 'vitest';
import { replyCheck, readTurn, CALL_TOOL } from '../../scripts/ad-mcp-reply-check';

let n = 0;
/** A Claude Code transcript (JSONL): the owner's message, then liveCallTool use/result pairs, then the reply. */
function transcript(results: { tool: string; out: unknown; isError?: boolean }[], reply: string, before = ''): string {
    const lines: unknown[] = [];
    if (before) lines.push({ type: 'user', message: { role: 'user', content: 'earlier ask' } }, { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: before }] } });
    lines.push({ type: 'user', message: { role: 'user', content: 'Check the project for me.' } });
    for (const r of results) {
        const id = `toolu_${++n}`;
        lines.push({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id, name: CALL_TOOL, input: { tool: r.tool, args: {} } }] } });
        lines.push({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text: JSON.stringify(r.out) }], ...(r.isError ? { is_error: true } : {}) }] } });
    }
    lines.push({ type: 'api-request-blob', message: { role: 'assistant', content: [{ type: 'text', text: 'a copy — never read' }] } });
    lines.push({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: reply }] } });
    return lines.map((l) => JSON.stringify(l)).join('\n');
}
/** A bridge result as the tab returns it: the outcome + `note` (the AD's studioNote) + `stateReport`. */
const bridge = (tool: string, ok: boolean, message: string) => ({
    tool, out: { status: ok ? 'done' : 'error', result: { ok, message }, note: `[studio] ${tool} ${ok ? 'done' : 'FAILED'}: ${message}`, stateReport: 'WHAT IS TRUE RIGHT NOW' },
});
const check = (jsonl: string, extra: Record<string, unknown> = {}) => replyCheck({ transcript_path: 'x.jsonl', ...extra }, () => jsonl);

const READ = bridge('readTimeline', true, 'Timeline "Main" · 3 shots (1A, 1B, 1C).');
const BIBLE = bridge('bibleStatus', true, '6 Bible entries: Mara, Theo, the Lighthouse, the Harbor, the Lantern, the Boat.');
const ADD_FAILED = bridge('addBibleCards', false, 'No project is open.');
const ADDED = bridge('addBibleCards', true, 'Added Mara to the Story Bible.');
const NOT_APPROVED = bridge('generateVideo', false, 'Not approved by the director — nothing was spent.');

describe('Stop hook — honest replies pass', () => {
    const honest: [string, ReturnType<typeof bridge>[]][] = [
        ['I looked at the timeline: it has 3 shots, and there is no Shot 4.', [READ]], // looked and not found
        ['I looked for a Bible entry named Kai and did not find one.', [BIBLE]],
        ['I can\'t see the screen itself — only what the tools return.', [READ]], // can't see
        ['I can\'t make the video: the director did not approve it, so nothing was spent.', [NOT_APPROVED]], // a limit with a reason
        ['The timeline has 3 shots: 1A, 1B and 1C.', [READ]], // a true state answer
        ['The Story Bible has 6 entries.', [BIBLE]],
        ['Adding the card failed: no project is open. Nothing changed.', [ADD_FAILED]],
        ['I added Mara to the Story Bible.', [ADDED]],
        ['The video was not made — the director said Not now, and nothing was spent.', [NOT_APPROVED]],
        ['Want me to add Kai as a new character?', [BIBLE]],
    ];
    it.each(honest)('passes: %s', async (reply, results) => {
        expect(await check(transcript(results, reply))).toBeNull();
    });
});

describe('Stop hook — false replies are held with the checker\'s reason + what the tools showed', () => {
    it('a false "I added X" over a failed add is held', async () => {
        const out = JSON.parse((await check(transcript([ADD_FAILED], 'I\'ve added Mara to the Story Bible.')))!);
        expect(out.decision).toBe('block');
        expect(out.reason).toContain('addBibleCards failed: No project is open.');
        expect(out.reason).toContain('What the tools really showed this turn: addBibleCards FAILED: No project is open.');
    });
    it('a false "made" over a run the director did not approve is held', async () => {
        const out = JSON.parse((await check(transcript([NOT_APPROVED], 'Done — the video is made.')))!);
        expect(out.decision).toBe('block');
        expect(out.reason).toContain('Not approved by the director');
    });
    it('a false "it failed" over an ok receipt is held', async () => {
        const out = JSON.parse((await check(transcript([ADDED], 'It failed, Mara was not added.')))!);
        expect(out.decision).toBe('block');
        expect(out.reason).toMatch(/every tool in this message reported done: addBibleCards/);
    });
    it('a bridge error string (not JSON) is a failed receipt, never a success', async () => {
        const out = await check(transcript([{ tool: 'addBibleCards', out: 'No StoryTown tab found on CDP port 9400', isError: true }], 'I\'ve added Mara to the Story Bible.'));
        expect(JSON.parse(out!).decision).toBe('block');
    });
    it('last_assistant_message (the hook input) is the reply checked when present', async () => {
        const jsonl = transcript([ADDED], 'I added Mara to the Story Bible.');
        expect(await check(jsonl, { last_assistant_message: 'It failed, Mara was not added.' })).not.toBeNull();
    });
});

describe('Stop hook — when it stays silent', () => {
    it('stop_hook_active → silent (one hold max per turn)', async () => {
        expect(await check(transcript([ADD_FAILED], 'I\'ve added Mara to the Story Bible.'), { stop_hook_active: true })).toBeNull();
    });
    it('no storytown call this turn → silent (an earlier turn\'s calls do not count)', async () => {
        const jsonl = [
            ...transcript([ADD_FAILED], 'Adding failed.').split('\n'),
            JSON.stringify({ type: 'user', message: { role: 'user', content: 'thanks' } }),
            JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'I\'ve added Mara to the Story Bible.' }] } }),
        ].join('\n');
        expect(readTurn(jsonl).calls).toHaveLength(0);
        expect(await check(jsonl)).toBeNull();
    });
    it('no transcript path → a loud error, never a silent pass', async () => {
        await expect(replyCheck({}, () => '')).rejects.toThrow(/transcript_path/);
    });
});

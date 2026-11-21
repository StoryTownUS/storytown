/* Export of the AD record → training-ready sessions (research zone). Tests never mix with teaching. */
import { describe, it, expect } from 'vitest';
// @ts-expect-error — plain .mjs script, no types
import { buildExport } from '../../scripts/ad-record-export.mjs';

const ev = (sid: string, seq: number, kind: string, payload: Record<string, unknown>, source = 'director-chat') => ({
    id: `${sid}-${seq}`, session_id: sid, project_id: 'p1', seq, kind, source, payload, client_at: `2026-10-17T20:00:0${seq % 10}Z`,
});

describe('AD record export', () => {
    const events = [
        ev('A', 1, 'session-start', { persona: { name: 'Walt' }, appVersion: 'v1.22' }),
        ev('A', 2, 'director-message', { text: 'Make a 30-second piece about a pigeon.' }),
        ev('A', 3, 'ad-reply', { text: 'What does the pigeon want?', usage: { model: 'gpt-5.6-sol', inputTokens: 1200, outputTokens: 80, cost: 0.01, finish: 'stop' } }),
        ev('A', 4, 'tool-step', { tool: 'addBibleCards', args: { cards: {} }, status: 'done', ok: true, message: 'Made 2 cards.', made: { bible: ['b1'], shots: [] } }),
        ev('A', 5, 'verdict', { reply: 'A-3', value: 'wrong', why: 'Too many questions before showing me anything.' }),
        ev('A', 6, 'director-edit', { item: 'b1', change: 'edited', fields: { physicalDescription: { from: 'grey', to: 'scruffy' } } }),
        // Session B is Axon testing through MCP — must be left out by default.
        ev('B', 1, 'session-start', {}, 'axon-mcp-offline'),
        ev('B', 2, 'tool-step', { tool: 'scriptMap', status: 'done', ok: true }, 'axon-mcp-offline'),
        // Session C lost event 2 — must be reported.
        ev('C', 1, 'session-start', {}),
        ev('C', 3, 'director-message', { text: 'hello' }),
    ];

    it('builds chat-message sessions with tool calls, verdicts and edits linked by id', () => {
        const { sessions } = buildExport(events);
        const a = sessions.find((s: { meta: { session_id: string } }) => s.meta.session_id === 'A');
        expect(a.messages.map((m: { role: string }) => m.role)).toEqual(['user', 'assistant', 'assistant', 'tool']);
        expect(a.messages[2].tool_calls[0].function.name).toBe('addBibleCards');
        expect(a.messages[3].tool_call_id).toBe(a.messages[2].tool_calls[0].id);
        expect(a.meta).toMatchObject({
            persona: { name: 'Walt' }, models: ['gpt-5.6-sol'], tokens_in: 1200, tokens_out: 80, cut_off_replies: 0,
            verdicts: [{ reply: 'A-3', value: 'wrong', why: 'Too many questions before showing me anything.' }],
            edits: [{ item: 'b1', change: 'edited' }],
        });
    });

    it('leaves test sessions out by default, lists them, and can include them on request', () => {
        const { sessions, report } = buildExport(events);
        expect(sessions.map((s: { meta: { session_id: string } }) => s.meta.session_id).sort()).toEqual(['A', 'C']);
        expect(report.tests).toEqual([{ session: 'B', sources: ['axon-mcp-offline'], events: 2 }]);
        expect(buildExport(events, { includeTests: true }).sessions).toHaveLength(3);
    });

    it('reports a session with a missing event (never silent)', () => {
        const { report } = buildExport(events);
        expect(report.gaps).toEqual([{ session: 'C', missing: [2] }]);
    });
});

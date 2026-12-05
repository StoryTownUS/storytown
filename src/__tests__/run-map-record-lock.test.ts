/**
 * LOCK (owner 2026-11-25, run-map-1: "the 3 gaps very important") — the run map's record is COMPLETE, so every box is real:
 *  1. every brain call records its pages + job step (a failed one too) — use-assistant-director askModel;
 *  2. a tool step / honesty check names the brain call that asked for it (jobId + stepIndex), and every chat event of one
 *     director message carries its turnId — ad-recorder recordAD;
 *  3. the honesty check PASSING is an event, made from the same counts as the "passed" line — ad-honesty verdictStep;
 *  + getTurn reads one turn in order with the right levels; every AD tool has its code file + function (generated).
 * Regenerate the tool → code map: RUN_MAP_WRITE=1 npx vitest run src/__tests__/run-map-record-lock.test.ts
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const fake = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]> }));
vi.mock('@/lib/observability/owner', () => ({
    ownerServiceClient: () => ({
        sb: {
            from: (table: string) => {
                const q = {
                    select: () => q, eq: () => q, order: () => q,
                    range: async (from: number, to: number) => ({ data: (fake.tables[table] ?? []).slice(from, to + 1), error: null }),
                };
                return q;
            },
        },
    }),
}));

import { setADRecordSink, setADRecordContext, recordAD, resetADRecorder, noteADBrainCall, type ADRecordEvent } from '@/lib/assistant-director/ad-recorder';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { verdictStep } from '@/lib/assistant-director/ad-honesty';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { buildToolCodeMap, buildToolPartMap } from '@/lib/observability/run-map-code-gen';
import { getTurn, STEP_CODE, toolCode, type RunEventRow } from '@/lib/observability/run-map';

const ROOT = process.cwd();
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let events: ADRecordEvent[] = [];

beforeEach(() => {
    events = [];
    resetADRecorder();
    setADRecordContext({ projectId: () => 'p1', itemIds: () => ({ shots: [], bible: [] }) });
    setADRecordSink((e) => events.push(e));
});
afterEach(() => { setADRecordSink(null); setADRecordContext(null); resetADRecorder(); });

describe('gap 2 — a tool step names the brain call that asked for it; one turn = one turnId', () => {
    it('tool-step carries jobId + stepIndex + turnId', async () => {
        recordAD('director-message', { text: 'make shot 1' });
        noteADBrainCall('job-A', 3);
        await executeADTool({ tool: 'noSuchTool', args: {} });
        const msg = events.find((e) => e.kind === 'director-message')!;
        const step = events.find((e) => e.kind === 'tool-step')!;
        expect(step.payload).toMatchObject({ jobId: 'job-A', stepIndex: 3, turnId: msg.payload.turnId });
        expect(typeof msg.payload.turnId).toBe('string');
    });
    it('a new director message opens a new turn; the reply keeps its own jobId; Axon MCP calls are never stamped', async () => {
        recordAD('director-message', { text: 'one' });
        recordAD('director-message', { text: 'two' });
        noteADBrainCall('job-B', 0);
        recordAD('ad-reply', { text: 'ok', jobId: 'job-B', stepIndex: 0 });
        await executeADTool({ tool: 'noSuchTool', args: {} }, { source: 'axon-mcp-live' });
        const [m1, m2] = events.filter((e) => e.kind === 'director-message');
        expect(m1.payload.turnId).not.toBe(m2.payload.turnId);
        expect(events.find((e) => e.kind === 'ad-reply')!.payload).toMatchObject({ turnId: m2.payload.turnId, jobId: 'job-B', stepIndex: 0 });
        const mcp = events.find((e) => e.kind === 'tool-step')!;
        expect(mcp.payload).not.toHaveProperty('turnId');
        expect(mcp.payload).not.toHaveProperty('jobId');
    });
});

describe('gap 3 — the honesty check PASSING is recorded, same counts as the line', () => {
    it('verdictStep records honesty-pass with okSteps/steps from the line it returns', () => {
        recordAD('director-message', { text: 'do it' });
        noteADBrainCall('job-C', 1);
        const line = verdictStep({ ok: true, claims: [], receipts: [{ tool: 'a', ok: true, message: 'done' }, { tool: 'b', ok: false, message: 'no' }] });
        const pass = events.find((e) => e.kind === 'honesty-pass')!;
        expect(line).toContain('1 of 2 tool steps worked');
        expect(pass.payload).toMatchObject({ passed: true, okSteps: 1, steps: 2, line, jobId: 'job-C', stepIndex: 1 });
    });
    it('a caught verdict records no pass', () => {
        verdictStep({ ok: false, kind: 'empty-promise', sentence: 'x', reason: 'y', claims: [], receipts: [] } as never);
        expect(events.some((e) => e.kind === 'honesty-pass')).toBe(false);
    });
    it('the save route accepts it, and keeps it under an older kind until migration 031 runs', () => {
        const route = read('src/app/api/ad-record/route.ts');
        expect(route).toMatch(/'honesty-pass'\]\);/);
        expect(route).toMatch(/'honesty-pass': 'verdict'/);
        expect(read('supabase/migrations/031_ad_honesty_pass_kind.sql')).toContain("'honesty-pass'");
    });
});

describe('gap 1 — every brain call records its pages + job step (a failed call too)', () => {
    it('askModel records ad-reply with the same page fields on success AND failure', () => {
        const hook = read('src/lib/assistant-director/use-assistant-director.ts');
        expect(hook).toMatch(/noteADBrainCall\(step\.adJobId, step\.adStepIndex\)/);
        expect(hook).toMatch(/const pagesOf = \{[\s\S]*?skillsAttached: skills\.attached,[\s\S]*?skillsLeftOut: skills\.left,[\s\S]*?jobId: step\.adJobId,[\s\S]*?stepIndex: step\.adStepIndex,/);
        const replies = hook.match(/recordAD\('ad-reply', \{[\s\S]*?\}\);/g) ?? [];
        expect(replies).toHaveLength(2);
        for (const r of replies) expect(r).toMatch(/\.\.\.pagesOf/);
        expect(replies.some((r) => /failed:/.test(r))).toBe(true);
    });
});

describe('getTurn — one turn, in order, right levels', () => {
    const S = '11111111-1111-4111-8111-111111111111';
    const T = 'turn-1';
    let seq = 0;
    const ev = (kind: string, payload: Record<string, unknown>, at: string): RunEventRow =>
        ({ id: `e${++seq}`, session_id: S, seq, kind, payload, client_at: `2026-11-25T10:00:${at}.000Z` });
    it('brain → tool → caught → brain → tool → passed → reply', async () => {
        seq = 0;
        fake.tables.ad_session_events = [
            ev('director-message', { text: 'make shot 1 a close-up please', turnId: T }, '00'),
            ev('ad-reply', { text: 'on it', jobId: 'J', stepIndex: 0, ms: 4000, skillsAttached: ['Muybridge timeline'], skillsLeftOut: [], turnId: T }, '05'),
            ev('tool-step', { tool: 'readTimeline', label: 'Read the timeline', ok: true, status: 'done', ms: 200, jobId: 'J', stepIndex: 0, turnId: T,
                lookup: [{ param: 'shotId', status: 'one', target: 'Shot 1A' }] }, '06'),
            ev('honesty-catch', { kind: 'empty-promise', reason: 'promised work, no tool', gaveUp: false, jobId: 'J', stepIndex: 0, turnId: T }, '06'),
            ev('ad-reply', { text: 'done: Shot 1A is a close-up', jobId: 'J', stepIndex: 1, ms: 3000, turnId: T }, '10'),
            ev('tool-step', { tool: 'updateShotAction', ok: false, status: 'error', message: 'no such shot', ms: 100, jobId: 'J', stepIndex: 1, turnId: T }, '11'),
            ev('verdict', { recordKind: 'honesty-pass', passed: true, okSteps: 0, steps: 1, line: 'Honesty check · passed (0 of 1 tool step worked; the reply matches)', jobId: 'J', stepIndex: 1, turnId: T }, '11'),
            ev('director-message', { text: 'next', turnId: 'turn-2' }, '30'),
        ];
        fake.tables.ad_model_calls = [
            { id: 'c0', created_at: '2026-11-25T10:00:05Z', session_id: S, job_id: 'J', step_index: 0, cost: '0.002', usage: { provider: 'nope', model: 'm-1', inputTokens: 10, outputTokens: 5 } },
            { id: 'c1', created_at: '2026-11-25T10:00:10Z', session_id: S, job_id: 'J', step_index: 1, cost: null, usage: { provider: 'nope', model: 'm-1' } },
        ];
        const run = (await getTurn(S, 1))!;
        expect(run.turnId).toBe(T);
        expect(run.steps.map((s) => `${s.type}:${s.level}`)).toEqual([
            'you:ok', 'brain:ok', 'pages:ok', 'tool:ok', 'lookup:ok', 'check:warning', 'brain:ok', 'tool:error', 'check:ok', 'reply:ok',
        ]);
        const [you, brain0, pages, tool0, lookup, caught, brain1, tool1, passed, reply] = run.steps;
        expect(you.name).toBe('You: make shot 1 a close-up please');
        expect(brain0).toMatchObject({ parentId: you.id, start: '2026-11-25T10:00:01.000Z', end: '2026-11-25T10:00:05.000Z', code: STEP_CODE.brain });
        expect(brain0.name).toContain('$0.0020'); // cost from the row
        expect(brain1.name).not.toContain('$'); // no cost on the row → none shown (never estimated)
        expect(pages).toMatchObject({ parentId: brain0.id, name: 'Pages: Muybridge timeline' });
        expect(tool0).toMatchObject({ parentId: brain0.id, name: 'Read the timeline', code: toolCode('readTimeline') });
        expect(lookup).toMatchObject({ parentId: tool0.id, name: 'Lookup: Shot 1A ✓', code: STEP_CODE.lookup });
        expect(caught).toMatchObject({ parentId: brain0.id, code: STEP_CODE.check });
        expect(tool1).toMatchObject({ parentId: brain1.id, message: 'no such shot' });
        expect(passed).toMatchObject({ parentId: brain1.id, name: 'Honesty check · passed (0 of 1 tool step worked; the reply matches)' });
        expect(reply.message).toBe('done: Shot 1A is a close-up');
        expect(run.steps.some((s) => s.name.startsWith('You: next'))).toBe(false); // the next turn is not in this one
    });
    it('an unknown turn → null', async () => {
        expect(await getTurn(S, 999)).toBeNull();
    });
});

describe('code: every step links to the code it ran', () => {
    const wanted = new Set(AD_TOOLS.map((t) => t.key));
    const systems = JSON.parse(read('xray/systems.json')).systems;
    const fresh = buildToolPartMap(ROOT, buildToolCodeMap(ROOT, wanted), systems);
    const file = path.join(ROOT, 'src/lib/observability/run-map-tool-code.json');
    if (process.env.RUN_MAP_WRITE === '1') fs.writeFileSync(file, `${JSON.stringify(fresh, null, 2)}\n`);
    it('the committed tool → code map is fresh (regenerate: RUN_MAP_WRITE=1)', () => {
        expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual(fresh);
    });
    it('every AD tool has a code file that holds its function', () => {
        const missing = AD_TOOLS.filter((t) => !toolCode(t.key)).map((t) => t.key);
        expect(missing, 'AD tools with no code file in the run map').toEqual([]);
        for (const t of AD_TOOLS) {
            const c = toolCode(t.key)!;
            expect(read(c.file), `${t.key} → ${c.file}`).toMatch(new RegExp(`\\b${c.symbol}\\b`));
        }
    });
    it('every non-tool step points at a real function', () => {
        for (const [k, c] of Object.entries(STEP_CODE)) {
            expect(read(c.file), `${k} → ${c.file}`).toMatch(new RegExp(`(function|const) ${c.symbol}\\b`));
        }
    });
});

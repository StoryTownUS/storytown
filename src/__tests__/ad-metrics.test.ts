/* AD-O1a — the AD numbers (ad-metrics.ts): the allow-list refuses any text, the repeat
   rules (EN/ES) flag without keeping words, and the client job tracker batches one job. */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
    checkMetricPayload, checkMetricEvent, repeatRule, modelCallPayload, PROMPT_PARTS,
    metricsJobFor, metricsStep, endMetricsJob, noteADMetric, pendingADMetrics, resetADMetrics,
    outcomeOfLoopStop, metricsApprovalAsked, metricsApprovalDeclined, flushADMetrics,
} from '@/lib/assistant-director/ad-metrics';
import { recordAD } from '@/lib/assistant-director/ad-recorder';

const auth = vi.hoisted(() => ({ headers: { Authorization: 'Bearer t' } as Record<string, string> }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => auth.headers }));

const SENTENCE = 'Make the second shot a close-up of Ana holding the letter, please';

const parts = { voice: 1, character: 2, operations: 3, storyCraft: 4, language: 0, rulesAndTools: 5, memory: 0, history: 6, pageContext: 7, total: 28 };
const goodCall = { provider: 'anthropic-llm', model: 'claude-opus-5-5', brain: 'direct', inputTokens: 100, cachedInputTokens: 80, outputTokens: 20, cost: 0.01, finish: 'end_turn', stepIndex: 0, chars: parts };

describe('the payload allow-list (numbers, ids, fixed words only)', () => {
    it('takes a real model-call / job-end / honesty-catch / verdict / repeat payload', () => {
        expect(checkMetricPayload('model-call', goodCall)).toEqual({ ok: true });
        expect(checkMetricPayload('job-end', { steps: 3, durationMs: 4200, outcome: 'done', approvalsAsked: 1 })).toEqual({ ok: true });
        expect(checkMetricPayload('honesty-catch', { rule: 'false-success' })).toEqual({ ok: true });
        expect(checkMetricPayload('verdict', { good: false })).toEqual({ ok: true });
        expect(checkMetricPayload('repeat', { match: 'ya-te-dije' })).toEqual({ ok: true });
    });

    it('refuses an unknown key (a note, a message, a title) — whatever it holds', () => {
        for (const key of ['message', 'reply', 'note', 'args', 'title', 'why']) {
            const r = checkMetricPayload('job-end', { steps: 1, durationMs: 1, outcome: 'done', approvalsAsked: 0, [key]: 1 });
            expect(r.ok, key).toBe(false);
        }
    });

    it('refuses free text in every string slot', () => {
        expect(checkMetricPayload('model-call', { ...goodCall, model: SENTENCE }).ok).toBe(false);
        expect(checkMetricPayload('model-call', { ...goodCall, finish: 'the model stopped because' }).ok).toBe(false);
        expect(checkMetricPayload('model-call', { ...goodCall, provider: 'x'.repeat(81) }).ok).toBe(false);
        expect(checkMetricPayload('honesty-catch', { rule: SENTENCE }).ok).toBe(false);
        expect(checkMetricPayload('repeat', { match: 'I already told you twice' }).ok).toBe(false);
        expect(checkMetricPayload('job-end', { steps: 1, durationMs: 1, outcome: 'it went fine', approvalsAsked: 0 }).ok).toBe(false);
        expect(checkMetricPayload('verdict', { good: 'yes, lovely' }).ok).toBe(false);
        // a number slot never takes a string, the part block never takes text or extra parts
        expect(checkMetricPayload('job-end', { steps: '3 steps', durationMs: 1, outcome: 'done', approvalsAsked: 0 }).ok).toBe(false);
        expect(checkMetricPayload('model-call', { ...goodCall, chars: { ...parts, voice: SENTENCE } }).ok).toBe(false);
        expect(checkMetricPayload('model-call', { ...goodCall, chars: { ...parts, notes: 3 } }).ok).toBe(false);
    });

    it('refuses a missing required number, a negative number and an unknown kind', () => {
        expect(checkMetricPayload('job-end', { steps: 1 }).ok).toBe(false);
        expect(checkMetricPayload('job-end', { steps: -1, durationMs: 1, outcome: 'done', approvalsAsked: 0 }).ok).toBe(false);
        expect(checkMetricPayload('chat-log', {}).ok).toBe(false);
        const { chars: _c, ...noChars } = goodCall;
        expect(checkMetricPayload('model-call', noChars).ok).toBe(false);
        const { memory: _m, ...noMemory } = parts;
        expect(checkMetricPayload('model-call', { ...goodCall, chars: noMemory }).ok, 'the memory slot must exist').toBe(false);
    });

    it('an app event can never be a model-call (cost is written by the chat route only), and ids must be ids', () => {
        expect(checkMetricEvent({ kind: 'model-call', payload: goodCall }).ok).toBe(false);
        expect(checkMetricEvent({ kind: 'verdict', payload: { good: true }, page: SENTENCE }).ok).toBe(false);
        expect(checkMetricEvent({ kind: 'verdict', payload: { good: true }, jobId: 'job about Ana' }).ok).toBe(false);
        expect(checkMetricEvent({ kind: 'verdict', payload: { good: true }, text: 'hi' }).ok).toBe(false);
        expect(checkMetricEvent({ kind: 'verdict', payload: { good: true }, page: 'coverage', projectId: 'p_123' }).ok).toBe(true);
    });
});

describe('repeat rules (the flag only, never the words)', () => {
    it.each([
        ['I already told you, the close-up goes first', 'already-told-you'],
        ["I've already told you that", 'already-told-you'],
        ['No — I said wide shot', 'i-said'],
        ['Again, the light is from the left', 'again'],
        ['Ya te dije que es de noche', 'ya-te-dije'],
        ['ya te lo dije', 'ya-te-dije'],
        ['Como te dije, Ana entra primero', 'como-te-dije'],
        ['como te lo dije ayer', 'como-te-dije'],
    ])('%s → %s', (text, id) => {
        expect(repeatRule(text)).toBe(id);
    });
    it('ordinary messages are not repeats', () => {
        for (const t of ['Make shot 2 a close-up', 'Do it again', 'Hazlo de nuevo', 'I saw the cut', 'Te digo que sí']) {
            expect(repeatRule(t), t).toBeNull();
        }
    });
});

describe('modelCallPayload', () => {
    it('parts add up to the total exactly; page context = what the route added to the chat', () => {
        const p = modelCallPayload({
            provider: 'fal-llm', model: 'x', inputTokens: 1, cachedInputTokens: 0, outputTokens: 1, cost: null, finish: null, stepIndex: 2,
            system: { voice: 10, character: 5, operations: 20, storyCraft: 7, language: 0, rulesAndTools: 100 }, systemChars: 142,
            historyChars: 50, sentChars: 80,
        });
        const c = p.chars as Record<string, number>;
        expect(p.brain).toBe('fal');
        expect(c.memory).toBe(0);
        expect(c.pageContext).toBe(30);
        expect(PROMPT_PARTS.reduce((a: number, k: string) => a + c[k], 0)).toBe(c.total);
        expect(checkMetricPayload('model-call', p)).toEqual({ ok: true });
    });
});

describe('the client job tracker', () => {
    const fetchMock = vi.fn();
    beforeEach(() => {
        resetADMetrics();
        vi.stubGlobal('window', {});
        fetchMock.mockReset();
        fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ ok: true, written: 1 }) });
        vi.stubGlobal('fetch', fetchMock);
        auth.headers = { Authorization: 'Bearer t' };
    });
    afterEach(() => { vi.unstubAllGlobals(); resetADMetrics(); });

    it('one job per move: steps count up, an ask card keeps it open, the end sends one batch', async () => {
        metricsJobFor(7, { projectId: 'p1', page: 'coverage' });
        const a = metricsStep(7, { projectId: 'p1', page: 'coverage' });
        const b = metricsStep(7, { projectId: 'p1', page: 'coverage' });
        expect(a.adJobId).toBe(b.adJobId);
        expect([a.adStepIndex, b.adStepIndex]).toEqual([0, 1]);
        expect(outcomeOfLoopStop('needs-approval')).toBeNull();
        metricsApprovalAsked();
        metricsStep(7, { projectId: 'p1', page: 'coverage' }); // approved → same job
        metricsApprovalDeclined();
        noteADMetric('repeat', { match: 'i-said' });
        endMetricsJob('done');
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        const sent = JSON.parse(fetchMock.mock.calls[0][1].body).events;
        expect(sent.map((e: { kind: string }) => e.kind)).toEqual(['repeat', 'job-end']);
        const end = sent[1];
        expect(end).toMatchObject({ jobId: a.adJobId, projectId: 'p1', page: 'coverage' });
        expect(end.payload).toMatchObject({ steps: 3, outcome: 'done', approvalsAsked: 1, approvalsDeclined: 1 });
        expect(pendingADMetrics()).toHaveLength(0);
    });

    it('a new move while an ask card waits ends the old job as left waiting', async () => {
        const first = metricsStep(1, { projectId: null, page: 'welcome' }).adJobId;
        metricsApprovalAsked();
        const second = metricsStep(2, { projectId: null, page: 'welcome' }).adJobId;
        expect(second).not.toBe(first);
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        const ev = JSON.parse(fetchMock.mock.calls[0][1].body).events[0];
        expect(ev.jobId).toBe(first);
        expect(ev.payload).toMatchObject({ outcome: 'stopped', leftWaiting: true, approvalsAsked: 1 });
    });

    it('loop stops map to outcomes', () => {
        expect(outcomeOfLoopStop('talked')).toBe('done');
        expect(outcomeOfLoopStop('stopped')).toBe('stopped');
        expect(outcomeOfLoopStop('max-steps')).toBe('brake');
        expect(outcomeOfLoopStop('repeated-failure')).toBe('brake');
    });

    it('every honesty catch becomes a rule-id number — never the sentence or reply', () => {
        recordAD('honesty-catch', { kind: 'false-success', sentence: SENTENCE, reply: SENTENCE, receipts: [] });
        const q = pendingADMetrics();
        expect(q).toHaveLength(1);
        expect(q[0]).toMatchObject({ kind: 'honesty-catch', payload: { rule: 'false-success' } });
        expect(JSON.stringify(q)).not.toContain('Ana');
    });

    it('signed out → nothing is sent', async () => {
        auth.headers = {};
        noteADMetric('verdict', { good: true }, null);
        expect(await flushADMetrics()).toEqual({ sent: 0 });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('a refused send is loud (the real reason), never silent', async () => {
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        fetchMock.mockResolvedValue({ ok: false, status: 502, json: async () => ({ ok: false, error: 'The AD numbers table is not set up' }) });
        noteADMetric('verdict', { good: true }, null);
        const r = await flushADMetrics();
        expect(r.error).toContain('not set up');
        expect(err.mock.calls.some((c) => String(c[0]).includes('not set up'))).toBe(true);
        err.mockRestore();
    });

    it('a text payload is never queued (loud in the console instead)', () => {
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        expect(noteADMetric('repeat', { match: SENTENCE })).toBe(false);
        expect(pendingADMetrics()).toHaveLength(0);
        expect(err).toHaveBeenCalled();
        err.mockRestore();
    });
});

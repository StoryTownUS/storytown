// X-Ray job 4 check: 3 events emitted between start and stop → the trace file holds exactly those 3,
// in order, with no key/token/secret fields.   npx vitest run --config xray/vitest.config.mts
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipelineStart, pipelineDone, pipelineWire, emitPipelineEvent } from '@/lib/pipeline-bus';
import { abortTrace, isRecording, sanitize, SECRET_NAME, startTrace, stopTrace, TEXT_LIMIT } from './trace-recorder';

const FAKE_KEY = 'sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcd';
const LONG_PROMPT = 'A rain-soaked alley at night, neon reflections, the detective lights a match. '.repeat(10);

function allKeys(v: unknown, out: string[] = []): string[] {
    if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.push(k); allKeys(x, out); }
    return out;
}

afterEach(() => abortTrace());

describe('trace recorder', () => {
    it('keeps exactly the 3 events between start and stop, in order, without secrets', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'xray-trace-'));
        pipelineStart('before', 'Before start'); // must NOT be recorded
        startTrace('talk to AD');
        expect(isRecording()?.name).toBe('talk-to-AD');
        pipelineStart('assistant-director', 'AD entry', { message: LONG_PROMPT, apiKey: FAKE_KEY, providerKeys: { openai: FAKE_KEY } });
        pipelineWire('assistant-director', 'ai-hub', { task: 'ad-reply', authToken: 'abc', note: `uses ${FAKE_KEY}` }, LONG_PROMPT);
        pipelineDone('ai-hub', 'AI hub reply', { output: { tokens: 812, model: 'tier:flagship', clientSecret: 'shh' }, durationMs: 1200 });
        const { trace, file } = await stopTrace({ dir });
        pipelineStart('after', 'After stop'); // must NOT be recorded

        expect(readdirSync(dir)).toHaveLength(1);
        const saved = JSON.parse(readFileSync(file, 'utf8'));
        expect(saved).toEqual(JSON.parse(JSON.stringify(trace)));
        expect(saved.eventCount).toBe(3);
        expect(saved.events.map((e: { type: string; nodeId: string }) => `${e.type} ${e.nodeId}`)).toEqual([
            'node:start assistant-director',
            'wire:data assistant-director→ai-hub',
            'node:done ai-hub',
        ]);
        expect(saved.events.map((e: { seq: number }) => e.seq)).toEqual([1, 2, 3]);

        const text = readFileSync(file, 'utf8');
        expect(text).not.toContain(FAKE_KEY);
        expect(text).not.toContain('shh');
        for (const k of allKeys(saved.events)) expect(SECRET_NAME.test(k), `field "${k}" looks like a secret`).toBe(false);

        // long text is only a ≤120-char summary plus its length
        expect(saved.events[0].input.message).toEqual({ summary: LONG_PROMPT.slice(0, TEXT_LIMIT), length: LONG_PROMPT.length });
        expect(saved.events[1].prompt.summary.length).toBeLessThanOrEqual(TEXT_LIMIT);
        expect(saved.events[1].output.note).toContain('[REDACTED]');
        expect(saved.events[2].output.model).toBe('tier:flagship');
        expect(saved.events[2].durationMs).toBe(1200);
        expect(isRecording()).toBeNull();
    });

    it('refuses to start twice and to stop when idle (loud errors)', async () => {
        startTrace('one');
        expect(() => startTrace('two')).toThrow(/Already recording/);
        abortTrace();
        await expect(stopTrace({ dir: tmpdir() })).rejects.toThrow(/Not recording/);
        expect(() => startTrace('   ')).toThrow(/needs a name/);
    });

    it('sanitize caps depth and list sizes', () => {
        const deep = { a: { b: { c: { d: { e: 1 } } } }, list: Array.from({ length: 30 }, (_, i) => i) };
        const s = sanitize(deep) as { a: { b: { c: { d: unknown } } }; list: unknown[] };
        expect(s.a.b.c.d).toBe('[object]');
        expect(s.list).toHaveLength(21);
        emitPipelineEvent({ type: 'node:error', nodeId: 'x', nodeName: 'x', error: 'boom' }); // no recorder: no throw
    });
});

/* AD experience record (research zone): one door, source tags, ids made, loud gaps. */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
    setADRecordSink, setADRecordContext, recordAD, resetADRecorder, startADSession,
    boundForRecord, RECORD_STRING_MAX, isADWorking, type ADRecordEvent,
} from '@/lib/assistant-director/ad-recorder';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { useProjectStore } from '@/stores/project-store';

let events: ADRecordEvent[] = [];
let shots: string[] = [];
let bible: string[] = [];
let project = 'p1';

beforeEach(() => {
    events = [];
    shots = ['s1'];
    bible = [];
    project = 'p1';
    resetADRecorder();
    setADRecordContext({ projectId: () => project, itemIds: () => ({ shots: [...shots], bible: [...bible] }), sessionFacts: () => ({ persona: { name: 'Walt' } }) });
    setADRecordSink((e) => events.push(e));
});
afterEach(() => {
    setADRecordSink(null);
    setADRecordContext(null);
    resetADRecorder();
});

describe('recorder', () => {
    it('records nothing when no sink is set (default: off)', () => {
        setADRecordSink(null);
        expect(recordAD('director-message', { text: 'hi' })).toBeNull();
        expect(events).toHaveLength(0);
    });

    it('opens a session with its facts, numbers events 1..n, keeps the source', () => {
        recordAD('director-message', { text: 'hi' });
        recordAD('ad-reply', { text: 'hello' }, 'director-chat');
        expect(events.map((e) => e.kind)).toEqual(['session-start', 'director-message', 'ad-reply']);
        expect(events.map((e) => e.seq)).toEqual([1, 2, 3]);
        expect(new Set(events.map((e) => e.sessionId)).size).toBe(1);
        expect(events[0].payload.persona).toEqual({ name: 'Walt' });
        expect(events.every((e) => e.projectId === 'p1')).toBe(true);
    });

    it('a different project starts a new session (never one session across two projects)', () => {
        recordAD('director-message', { text: 'a' });
        project = 'p2';
        recordAD('director-message', { text: 'b' });
        const sessions = [...new Set(events.map((e) => e.sessionId))];
        expect(sessions).toHaveLength(2);
        expect(events.filter((e) => e.projectId === 'p2')[0].kind).toBe('session-start');
    });

    it('cuts huge strings WITH a marker and never stores a blob: url', () => {
        const out = boundForRecord({ text: 'z'.repeat(RECORD_STRING_MAX + 10), url: 'blob:http://x/1', key: 'cas:abc' }) as Record<string, string>;
        expect(out.text).toMatch(/\[…cut for the record: 10 more characters\]$/);
        expect(out.url).toBe('(display url, not stored)');
        expect(out.key).toBe('cas:abc');
    });

    it('explicit session start records the reason', () => {
        startADSession('cleared');
        expect(events[0]).toMatchObject({ kind: 'session-start', payload: { reason: 'cleared', persona: { name: 'Walt' } } });
    });
});

describe('the one door: executeADTool records every call, whoever calls it', () => {
    it('records a real tool step (addBibleCards) with what landed and the ids it made', async () => {
        useProjectStore.getState().newProject('Rec test');
        // Read the REAL store, like the app host does.
        setADRecordContext({
            projectId: () => useProjectStore.getState().project?.id ?? null,
            itemIds: () => ({
                shots: (useProjectStore.getState().project?.shotRows ?? []).map((r) => r.id),
                bible: (useProjectStore.getState().project?.bibleEntities ?? []).map((e) => e.id),
            }),
        });
        const out = await executeADTool(
            { tool: 'addBibleCards', args: { cards: { characters: [{ name: 'Coo', looks: 'a grey pigeon' }], locations: [{ name: 'Café', description: 'marble tables, morning' }] } } },
            { source: 'axon-mcp-offline' },
        );
        expect(out.status).toBe('done');
        expect(isADWorking()).toBe(false);
        const step = events.find((e) => e.kind === 'tool-step')!;
        expect(step.source).toBe('axon-mcp-offline');
        expect(step.payload).toMatchObject({ tool: 'addBibleCards', status: 'done', ok: true });
        const made = step.payload.made as { bible: string[]; shots: string[] };
        const names = useProjectStore.getState().project!.bibleEntities.filter((e) => made.bible.includes(e.id)).map((e) => e.name).sort();
        expect(names).toEqual(['Café', 'Coo']);
        expect(made.shots).toEqual([]);
    });

    it('records a costly call that stopped at the approval question (nothing ran)', async () => {
        const out = await executeADTool({ tool: 'generateImage', args: { prompt: 'a fox' } });
        const step = events.find((e) => e.kind === 'tool-step')!;
        // S3-25 (owner 2026-11-13): with no key the picture/sound decider refuses BEFORE any card (no Go ahead, nothing spent); with keys, the card asks.
        if (out.status === 'error') {
            expect(out.result.message).toMatch(/Nothing was spent|needs an? .*key/);
            expect(step.payload).toMatchObject({ tool: 'generateImage', approved: false });
        } else {
            expect(out.status).toBe('needs-approval');
            expect(step.payload).toMatchObject({ tool: 'generateImage', status: 'needs-approval', approved: false });
            expect(typeof step.payload.question).toBe('string');
        }
        expect(step.source).toBe('director-chat');
    });

    it('records a failure with the real reason (loud)', async () => {
        const out = await executeADTool({ tool: 'noSuchTool', args: {} });
        expect(out.status).toBe('error');
        expect(events.find((e) => e.kind === 'tool-step')!.payload).toMatchObject({ status: 'error', ok: false, errorKind: 'unsupported' });
        // AD-CALL-1: the real reason + the 3 closest real tools, never a bare "Unknown tool".
        expect(String(events.find((e) => e.kind === 'tool-step')!.payload.message)).toMatch(/^There is no tool called "noSuchTool", so nothing ran\. Did you mean /);
        // OBS-3: an unknown tool has no plain name to record.
        expect(events.find((e) => e.kind === 'tool-step')!.payload).not.toHaveProperty('label');
    });

    it('OBS-3: records the tool\'s plain name with the step (for "Where the AD struggles")', async () => {
        await executeADTool({ tool: 'generateImage', args: { prompt: 'a fox' } });
        const label = events.find((e) => e.kind === 'tool-step')!.payload.label;
        expect(typeof label).toBe('string');
        expect(label).not.toBe('generateImage');
    });
});

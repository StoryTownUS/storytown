/* OBS-3 — Observability → AD tab → "Where the AD struggles".
   The detectors on fixture records: tool failed, tool call garbled, said it can't, asked again,
   stopped / errored — each line carries the conversation + the exact turn to open; a clean job → no lines;
   research-off people show only the kind + tool + reason code, never their words. No network, no keys. */

import { describe, it, expect } from 'vitest';
import {
    askedAgain, buildStruggles, classifyToolFailure, saidItCant, similarity, toolWords, WORDS_HIDDEN,
    type JobEndRowIn, type StruggleCallIn, type StrugglesContext,
} from '@/lib/observability/ad-struggles';
import type { EventRowIn } from '@/lib/observability/conversations';
import { personLabel } from '@/lib/observability/conversations';

const OWNER = '11111111-2222-4333-8444-555555555555';
const OFF = '99999999-2222-4333-8444-555555555555';
const ON = '88888888-2222-4333-8444-555555555555';
const P1 = 'f1f1f1f1-2222-4333-8444-555555555555';
const S1 = 'a1a1a1a1-2222-4333-8444-555555555555';
const S2 = 'a2a2a2a2-2222-4333-8444-555555555555';
const S3 = 'a3a3a3a3-2222-4333-8444-555555555555';

const ctx: StrugglesContext = {
    ownerId: OWNER,
    ownerName: 'the owner',
    projectNames: new Map([[P1, 'The Long Night']]),
    research: new Map([[OWNER, false], [OFF, false], [ON, true]]),
    labelOf: (k) => ({ makeToolCard: 'Make a tool card', generateShotImage: 'Make the shot picture' } as Record<string, string>)[k] ?? k,
};

let n = 0;
const ev = (user: string, session: string, seq: number, kind: string, payload: Record<string, unknown>, at: string): EventRowIn => ({
    id: `e${++n}`, user_id: user, session_id: session, project_id: P1, seq, kind, payload, client_at: at,
});
const call = (user: string, session: string | null, job: string, step: number, toolCalls: StruggleCallIn['toolCalls'], at: string): StruggleCallIn => ({
    id: `c-${job}-${step}`, user_id: user, created_at: at, session_id: session, job_id: job, step_index: step, project_id: P1, toolCalls,
});
const end = (user: string, job: string | null, outcome: string, at: string): JobEndRowIn => ({ created_at: at, user_id: user, job_id: job, project_id: P1, payload: { outcome, steps: 2 } });

describe('saidItCant — the one phrase list', () => {
    it.each([
        'Sorry, I can’t upscale that clip here.',
        "I cannot reach the timeline from this page.",
        'There is no engine for 4K on this shot.',
        'I have no way to change the lens.',
        "I don't have a tool for that yet.",
        'I’m not able to open that file.',
        'That is not possible on this page.',
        'Lo siento, no puedo mover ese plano.',
        'No tengo forma de hacer eso.',
    ])('flags "%s"', (s) => {
        expect(saidItCant(s)).toBeTruthy();
    });
    it.each([
        'Done — the shot picture is in.',
        'I can make that 1920×1080 if you want.',
        'Here are three takes. Want me to keep going?',
    ])('does not flag "%s"', (s) => {
        expect(saidItCant(s)).toBeNull();
    });
    it('returns the sentence, not the tool block', () => {
        const r = saidItCant('Okay. I can’t find Shot 9 in this scene! Try Shot 8?\n```ad-action\n{"tool":"x","args":{"why":"I cannot"}}\n```');
        expect(r).toBe('I can’t find Shot 9 in this scene!');
        expect(saidItCant('All good.\n```ad-action\n{"tool":"x","args":{"note":"I cannot"}}\n```')).toBeNull();
    });
});

describe('askedAgain', () => {
    it('a rephrased request within 2 turns is flagged; a new one is not', () => {
        expect(similarity('make shot 3 wider', 'make shot 3 a wider shot')).toBeGreaterThan(0.5);
        expect(askedAgain('please make shot 3 wider', ['make shot 3 wider'])).toBe('make shot 3 wider');
        expect(askedAgain('now add rain to scene 2', ['make shot 3 wider'])).toBeNull();
    });
    it('short replies ("yes", "go on") never count on likeness; "I said" does', () => {
        expect(askedAgain('yes', ['yes'])).toBeNull();
        expect(askedAgain('ok go on', ['ok go on'])).toBeNull();
        expect(askedAgain('I said the close-up', ['make the close-up warmer'])).toBe('make the close-up warmer');
    });
    it('nothing before → never asked again', () => {
        expect(askedAgain('make shot 3 wider', [])).toBeNull();
    });
});

describe('buildStruggles', () => {
    it('a clean job → no lines, zero totals', () => {
        const events = [
            ev(OWNER, S1, 1, 'director-message', { text: 'make the shot picture for shot 1' }, '2026-11-08T10:00:00Z'),
            ev(OWNER, S1, 2, 'ad-reply', { text: 'On it.\n```ad-action\n{"tool":"generateShotImage","args":{}}\n```', jobId: 'J1', stepIndex: 0 }, '2026-11-08T10:00:05Z'),
            ev(OWNER, S1, 3, 'tool-step', { tool: 'generateShotImage', status: 'done', ok: true, message: 'Made it.' }, '2026-11-08T10:00:30Z'),
            ev(OWNER, S1, 4, 'ad-reply', { text: 'Done — shot 1 has its picture.', jobId: 'J1', stepIndex: 1 }, '2026-11-08T10:00:35Z'),
        ];
        const r = buildStruggles(events, [call(OWNER, S1, 'J1', 0, [{ tool: 'generateShotImage', args: {} }], '2026-11-08T10:00:04Z')], [end(OWNER, 'J1', 'done', '2026-11-08T10:00:36Z')], ctx);
        expect(r.lines).toEqual([]);
        expect(Object.values(r.totals).every((v) => v === 0)).toBe(true);
        expect(r.topTools).toEqual([]);
    });

    it('each kind on the owner’s record, newest first, with the exact turn to open', () => {
        const events = [
            ev(OWNER, S1, 1, 'director-message', { text: 'upscale shot 2 to 4K' }, '2026-11-08T10:00:00Z'),
            ev(OWNER, S1, 2, 'ad-reply', { text: 'Sorry, I can’t upscale that clip here.', jobId: 'J1', stepIndex: 0 }, '2026-11-08T10:00:05Z'),
            ev(OWNER, S1, 3, 'director-message', { text: 'please upscale shot 2 to 4K' }, '2026-11-08T10:01:00Z'),
            ev(OWNER, S1, 4, 'ad-reply', { text: 'Trying.', jobId: 'J2', stepIndex: 0 }, '2026-11-08T10:01:05Z'),
            ev(OWNER, S1, 5, 'tool-step', { tool: 'makeToolCard', status: 'done', ok: false, message: 'The Upscale card needs a clip on the timeline first.', errorKind: 'missing-input' }, '2026-11-08T10:01:10Z'),
            ev(OWNER, S1, 6, 'ad-reply', { text: 'Hmm.', jobId: 'J2', stepIndex: 1 }, '2026-11-08T10:01:20Z'),
        ];
        const calls = [call(OWNER, S1, 'J2', 1, [{ tool: null, args: null, garbled: '{"tool": makeToolCard' }], '2026-11-08T10:01:19Z')];
        const r = buildStruggles(events, calls, [end(OWNER, 'J2', 'stopped', '2026-11-08T10:02:00Z')], ctx);
        expect(r.lines.map((l) => l.kind)).toEqual(['stopped', 'garbled', 'tool-failed', 'asked-again', 'cant']);
        expect(r.totals).toEqual({ 'tool-failed': 1, garbled: 1, cant: 1, 'asked-again': 1, stopped: 1 });
        const by = Object.fromEntries(r.lines.map((l) => [l.kind, l]));
        for (const l of r.lines) {
            expect(l.person).toBe('the owner (you)');
            expect(l.project).toBe('The Long Night');
            expect(l.sessionId).toBe(S1);
        }
        expect(by.cant.anchor).toBe('turn-2');
        expect(by.cant.text).toContain('I can’t upscale that clip here.');
        expect(by['asked-again'].anchor).toBe('turn-3');
        expect(by['asked-again'].text).toContain('upscale shot 2 to 4K');
        expect(by['tool-failed'].anchor).toBe('turn-5');
        expect(by['tool-failed'].text).toBe('Make a tool card failed — The Upscale card needs a clip on the timeline first.');
        expect(by.garbled.anchor).toBe('turn-6'); // the reply that showed that step (job J2, step 1)
        expect(by.garbled.text).toContain('{"tool": makeToolCard');
        expect(by.stopped.anchor).toBe('turn-6'); // the job's last reply
        expect(by.stopped.text).toBe('Stopped by the director');
        expect(r.topTools).toEqual([{ tool: 'makeToolCard', label: 'Make a tool card', failures: 1, lastReason: 'The Upscale card needs a clip on the timeline first.', lastFull: 'The Upscale card needs a clip on the timeline first.', lastAt: '2026-11-08T10:01:10Z' }]);
    });

    it('research-off people: kind + tool + reason code only, never their words; research-on shows words', () => {
        const events = [
            ev(OFF, S2, 1, 'director-message', { text: 'make my secret heist film poster' }, '2026-11-08T09:00:00Z'),
            ev(OFF, S2, 2, 'ad-reply', { text: 'I cannot make the heist poster.', jobId: 'J3', stepIndex: 0 }, '2026-11-08T09:00:05Z'),
            ev(OFF, S2, 3, 'director-message', { text: 'please make my secret heist film poster' }, '2026-11-08T09:00:30Z'),
            ev(OFF, S2, 4, 'tool-step', { tool: 'generateShotImage', status: 'error', ok: false, message: 'Heist poster prompt refused', errorKind: 'refused' }, '2026-11-08T09:00:40Z'),
            ev(ON, S3, 1, 'ad-reply', { text: 'I have no way to change the lens.', jobId: 'J4', stepIndex: 0 }, '2026-11-08T08:00:00Z'),
        ];
        const calls = [call(OFF, S2, 'J3', 0, [{ tool: null, args: null, garbled: 'heist garbage' }], '2026-11-08T09:00:04Z')];
        const r = buildStruggles(events, calls, [], ctx);
        const off = r.lines.filter((l) => l.person === personLabel(OFF));
        expect(off.map((l) => l.kind).sort()).toEqual(['asked-again', 'cant', 'garbled', 'tool-failed']);
        for (const l of off) expect(l.text.toLowerCase()).not.toContain('heist');
        expect(off.find((l) => l.kind === 'tool-failed')!.text).toBe('Make the shot picture failed — reason: refused');
        expect(off.find((l) => l.kind === 'cant')!.text).toContain(WORDS_HIDDEN);
        expect(r.topTools[0].lastReason).toBe('reason: refused');
        const on = r.lines.find((l) => l.person === personLabel(ON))!;
        expect(on.kind).toBe('cant');
        expect(on.text).toContain('I have no way to change the lens.');
        expect(JSON.stringify(r)).not.toContain(OFF);
    });

    it('stopped / errored: no call recorded → the same person’s last turn; unrecorded people are left out', () => {
        const events = [ev(OWNER, S1, 7, 'director-message', { text: 'make a storyboard' }, '2026-11-08T11:00:00Z')];
        const stranger = '77777777-2222-4333-8444-555555555555';
        const r = buildStruggles(events, [], [
            end(OWNER, 'J9', 'error', '2026-11-08T11:00:03Z'),
            end(OWNER, 'J8', 'brake', '2026-11-08T07:00:00Z'),
            end(stranger, 'J7', 'stopped', '2026-11-08T11:00:00Z'),
            end(OWNER, 'J6', 'done', '2026-11-08T11:00:00Z'),
        ], ctx);
        expect(r.lines.map((l) => [l.kind, l.sessionId, l.anchor, l.text])).toEqual([
            ['stopped', S1, 'turn-7', 'Ended in an error'],
            ['stopped', null, null, 'The app’s brake stopped it (too many steps, or the same failure again) (no conversation recorded)'],
        ]);
    });

    it('the recorded label wins; older steps show the key in plain words; a Stop is not a tool failure', () => {
        const events = [
            ev(OWNER, S1, 1, 'tool-step', { tool: 'setShotTake', label: 'Pick the shot’s take', ok: false, message: 'No take 4.' }, '2026-11-08T10:00:00Z'),
            ev(OWNER, S1, 2, 'tool-step', { tool: 'readSceneLines', ok: false, message: 'No scene 9.' }, '2026-11-08T10:00:01Z'),
            ev(OWNER, S1, 3, 'tool-step', { tool: 'makeToolCard', status: 'error', ok: false, message: 'Stopped while waiting', errorKind: 'stopped' }, '2026-11-08T10:00:02Z'),
        ];
        const { labelOf: _drop, ...noLabels } = ctx;
        const r = buildStruggles(events, [], [], noLabels);
        expect(r.lines.map((l) => l.text)).toEqual(['Read scene lines failed — No scene 9.', 'Pick the shot’s take failed — No take 4.']);
        expect(toolWords('makeToolCard')).toBe('Make tool card');
        expect(toolWords('')).toBe('');
    });

    it('a garbled call with no reply turn opens at the call itself; top tools = most failures first, max 5', () => {
        const calls = [call(OWNER, S1, 'JX', 3, [{ tool: null, args: null, garbled: 'x' }], '2026-11-08T12:00:00Z')];
        const events: EventRowIn[] = [];
        for (let i = 0; i < 7; i++) {
            for (let k = 0; k <= i; k++) events.push(ev(OWNER, S1, 100 + i * 10 + k, 'tool-step', { tool: `tool${i}`, ok: false, message: `why ${i}.${k}` }, `2026-11-08T0${i}:0${k}:00Z`));
        }
        const r = buildStruggles(events, calls, [], ctx);
        expect(r.lines.find((l) => l.kind === 'garbled')!.anchor).toBe('call-c-JX-3');
        expect(r.topTools.map((t) => [t.tool, t.failures, t.lastReason])).toEqual([
            ['tool6', 7, 'why 6.6'], ['tool5', 6, 'why 5.5'], ['tool4', 5, 'why 4.4'], ['tool3', 4, 'why 3.3'], ['tool2', 3, 'why 2.2'],
        ]);
    });

    it('obs-buttons: every cut line carries its uncut words for "More" (tool reason, top-tools reason, garbled, can’t)', () => {
        const long = `The Upscale card needs ${'a clip on the timeline and a picked size, '.repeat(5)}first.`;
        const garbled = `{"tool":"makeToolCard","args":${'{"x":1},'.repeat(30)}`;
        const cant = `I can’t move the locked shot ${'because it is locked by the director, '.repeat(6)}sorry.`;
        const events: EventRowIn[] = [
            ev(OWNER, S1, 1, 'tool-step', { tool: 'makeToolCard', ok: false, message: long }, '2026-11-08T10:00:00Z'),
            ev(OWNER, S1, 2, 'ad-reply', { text: cant }, '2026-11-08T10:01:00Z'),
        ];
        const r = buildStruggles(events, [call(OWNER, S1, 'J9', 0, [{ tool: null, args: null, garbled }], '2026-11-08T10:02:00Z')], [], ctx);
        const tool = r.lines.find((l) => l.kind === 'tool-failed')!;
        expect(tool.text.endsWith('…')).toBe(true);
        expect(tool.full).toBe(`Make a tool card failed — ${long}`);
        expect(r.topTools[0].lastReason.endsWith('…')).toBe(true);
        expect(r.topTools[0].lastFull).toBe(long);
        const g = r.lines.find((l) => l.kind === 'garbled')!;
        expect(g.text.endsWith('…')).toBe(true);
        expect(g.full).toBe(`Sent a tool call that could not be read: ${garbled}`);
        const c = r.lines.find((l) => l.kind === 'cant')!;
        expect(c.text.length).toBeLessThan(c.full!.length);
        expect(c.full).toContain('sorry.');
    });
});

/* ─── OBS-4 — splitting "Tool failed" into real problems vs honest no's / quality catches / tests ─── */

describe('classifyToolFailure — typed errorKind wins, pattern list is the fallback only', () => {
    it.each([
        ['unsupported', 'No tool named "doThatThing".', 'asked-wrongly'],
        ['bad-params', 'The shot id is missing.', 'asked-wrongly'],
        ['wrong-target', 'Shot 99 does not exist in this project.', 'asked-wrongly'],
        ['not-loaded', 'Open the Edit department first.', 'asked-wrongly'],
        ['permission-denied', 'Your plan does not include 4K export.', 'honest-no'],
        ['tool-unavailable', 'No video engine is connected.', 'honest-no'],
        ['network', 'The maker did not answer.', 'provider-failed'],
        ['output-invalid', 'The picture it made back is broken.', 'quality-check'],
        ['verification-failed', 'The app shows the change did not happen.', 'quality-check'],
        ['test-switch', 'adfail: forced for the test.', 'test-on-purpose'],
    ] as const)('errorKind %s → %s', (kind, message, want) => {
        expect(classifyToolFailure(kind, message)).toBe(want);
    });

    // Real messages copied from the live page (card's own examples) — untyped / 'tool-failed' fallback.
    it.each([
        ['This model is not proven yet for that job.', 'honest-no'],
        ['The engine can’t do that job on this page.', 'honest-no'],
        ['That music clip is too short for a crossfade.', 'honest-no'],
        ['The image maker refused the prompt.', 'provider-failed'],
        ['The voice maker took too long and gave no output.', 'provider-failed'],
        ['The render timed out after 3 tries.', 'provider-failed'],
        ['Tool "makeToolCard" failed: Cannot read properties of undefined (reading \'id\').', 'app-crash'],
        ['Something broke in a way with no matching reason.', 'app-crash'],
    ])('message "%s" → %s', (message, want) => {
        expect(classifyToolFailure('tool-failed', message)).toBe(want);
        expect(classifyToolFailure(undefined, message)).toBe(want);
    });
});

describe('buildStruggles — OBS-4 buckets', () => {
    it('splits one tool-failed kind into 4 top-line buckets; non-tool-failed kinds are always real', () => {
        const events: EventRowIn[] = [
            ev(OWNER, S1, 1, 'tool-step', { tool: 'makeToolCard', ok: false, message: 'The shot id is missing.', errorKind: 'bad-params' }, '2026-11-08T10:00:00Z'),
            ev(OWNER, S1, 2, 'tool-step', { tool: 'generateShotImage', ok: false, message: 'Your plan does not include 4K export.', errorKind: 'permission-denied' }, '2026-11-08T10:00:01Z'),
            ev(OWNER, S1, 3, 'tool-step', { tool: 'generateShotImage', ok: false, message: 'The picture it made back is broken.', errorKind: 'output-invalid' }, '2026-11-08T10:00:02Z'),
            ev(OWNER, S1, 4, 'tool-step', { tool: 'generateShotImage', ok: false, message: 'adfail: forced for the test.', errorKind: 'test-switch' }, '2026-11-08T10:00:03Z'),
            ev(OWNER, S1, 5, 'ad-reply', { text: 'I cannot open that file.', jobId: 'J1', stepIndex: 0 }, '2026-11-08T10:00:04Z'),
        ];
        const r = buildStruggles(events, [], [], ctx);
        expect(r.buckets).toEqual({ real: 2, 'honest-no': 1, quality: 1, test: 1 });
        const byKind = Object.fromEntries(r.lines.map((l) => [`${l.kind}:${l.category ?? ''}`, l]));
        expect(byKind['tool-failed:asked-wrongly']).toBeTruthy();
        expect(byKind['tool-failed:honest-no']).toBeTruthy();
        expect(byKind['tool-failed:quality-check']).toBeTruthy();
        expect(byKind['tool-failed:test-on-purpose']).toBeTruthy();
        expect(byKind['cant:']).toBeTruthy(); // 'cant' always counts as real, never has a category
    });

    it('the tools-that-fail-most list counts REAL problems only — never honest no / quality / test', () => {
        const events: EventRowIn[] = [
            ev(OWNER, S1, 1, 'tool-step', { tool: 'makeToolCard', ok: false, message: 'Unknown tool.', errorKind: 'unsupported' }, '2026-11-08T10:00:00Z'),
            ev(OWNER, S1, 2, 'tool-step', { tool: 'makeToolCard', ok: false, message: 'Your plan does not include this.', errorKind: 'permission-denied' }, '2026-11-08T10:00:01Z'),
            ev(OWNER, S1, 3, 'tool-step', { tool: 'makeToolCard', ok: false, message: 'adfail: forced for the test.', errorKind: 'test-switch' }, '2026-11-08T10:00:02Z'),
        ];
        const r = buildStruggles(events, [], [], ctx);
        expect(r.topTools).toEqual([{ tool: 'makeToolCard', label: 'Make a tool card', failures: 1, lastReason: 'Unknown tool.', lastFull: 'Unknown tool.', lastAt: '2026-11-08T10:00:00Z' }]);
    });
});

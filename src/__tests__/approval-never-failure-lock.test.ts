/* LOCK (owner, 2026-12-01 — obs-honest-counts, fix 0 of the AD failure study): the app asking the director to
   approve (a pay card "… Go ahead?", a change question "Now: … New: …") is a QUESTION, never a failure or a warning
   on any /observability page. It is counted apart, as a neutral number ("Asked you to approve: N") — moved, not deleted.
   Signal: the recorded tool step's own `status: 'needs-approval'` (ad-executor, recorded since the recorder was born —
   no message-text guessing). Also: "Asked again" is not a scripted run over different shots (1A, 1B … 1X).
   Fixture shaped like the owner's 14 days (348 turns · 240 tool steps marked · 94 of them questions · 226 not-OK turns,
   61 with only a question). Pure functions only: no network, no real data. */

import { describe, it, expect } from 'vitest';
import { buildTurnSteps, listTurnLines, type RunEventRow, type RunTurnListRow } from '@/lib/observability/run-map';
import { isProblemLevel, LEVEL, LEVEL_WORDS } from '@/lib/observability/run-map-graph';
import { askedAgain, buildStruggles, differentTarget, type StrugglesContext } from '@/lib/observability/ad-struggles';
import { ASKED_LABEL, bucketOf } from '@/lib/observability/ad-struggles-shape';
import type { EventRowIn } from '@/lib/observability/conversations';

const OWNER = '11111111-2222-4333-8444-555555555555';
const ctx: StrugglesContext = { ownerId: OWNER, ownerName: null, projectNames: new Map(), research: new Map() };

/** The app's own question shapes seen in the owner's record (study 2, §0). */
const QUESTIONS: ReadonlyArray<[tool: string, question: string]> = [
    ['makeSegment', 'Make Shot 1C with Kling 4.0 Flash? About $0.42. Go ahead?'],
    ['generateShotImage', 'Make the picture for shot 1A, using its Bible pictures? Go ahead?'],
    ['makeBiblePicture', 'For wand (prop): Make the picture for wand? Every shot will copy it. Go ahead?'],
    ['openProject', 'Open "Klotho Rerun 5"? Klotho Rerun 4 is saved first and stays in Load project.'],
    ['setComposerParagraph', "Change shot 1A's Prompt Composer paragraph? Now: a wide shot. New: a close-up."],
    ['generateVoice', 'Speak / clone a voice? Go ahead? About $0.05.'],
];

let n = 0;
const at = (i: number) => new Date(Date.UTC(2026, 10, 20) + i * 60_000).toISOString();
const row = (session: string, seq: number, kind: string, payload: Record<string, unknown>): RunTurnListRow & EventRowIn =>
    ({ id: `e${++n}`, user_id: OWNER, session_id: session, project_id: null, seq, kind, payload, client_at: at(n) });
const question = (s: string, seq: number, turnId: string, i: number) => {
    const [tool, q] = QUESTIONS[i % QUESTIONS.length];
    return row(s, seq, 'tool-step', { turnId, tool, status: 'needs-approval', question: q, approved: false });
};
const failed = (s: string, seq: number, turnId: string) =>
    row(s, seq, 'tool-step', { turnId, tool: 'generateShotImage', status: 'error', ok: false, message: 'Tool "generateShotImage" failed: boom', errorKind: 'tool-failed' });

describe('LOCK · every question shape is a question, never a failure / warning', () => {
    it.each(QUESTIONS.map((q, i) => [q[1], i] as const))('run map: %s', (_q, i) => {
        const steps = buildTurnSteps([row('s', 1, 'director-message', { text: 'go' }), question('s', 2, 't', i)] as RunEventRow[], []);
        const tool = steps.find((s) => s.type === 'tool')!;
        expect(tool.level).toBe('question');
        expect(isProblemLevel(tool.level)).toBe(false);
        expect(LEVEL_WORDS[LEVEL[tool.level]]).toBe('Asked you');
        expect(tool.message).toBe(QUESTIONS[i][1]);
    });
    it.each(QUESTIONS.map((q, i) => [q[1], i] as const))('AD tab: %s', (_q, i) => {
        const r = buildStruggles([row('s', 1, 'director-message', { text: 'go' }), question('s', 2, 't', i)], [], [], ctx);
        expect(r.lines).toEqual([]);
        expect(r.totals['tool-failed']).toBe(0);
        expect(r.buckets.real).toBe(0);
        expect(r.topTools).toEqual([]);
        expect(r.asked).toBe(1);
    });
    it('the director answering no / dropping the card is not a warning either', () => {
        for (const decision of ['no', 'dropped']) {
            const steps = buildTurnSteps([row('s', 1, 'director-message', { text: 'go' }), row('s', 2, 'approval', { decision, question: QUESTIONS[0][1] })] as RunEventRow[], []);
            expect(steps.find((s) => s.type === 'wait')!.level).toBe('question');
        }
    });
    it('a REAL failure still counts (the lock moves questions, never hides failures)', () => {
        const evs = [row('s', 1, 'director-message', { text: 'go' }), question('s', 2, 't', 0), failed('s', 3, 't')];
        expect(listTurnLines(evs, { ownerId: OWNER, research: new Map() })[0]).toMatchObject({ level: 'error', asked: 1 });
        const r = buildStruggles(evs, [], [], ctx);
        expect(r.totals['tool-failed']).toBe(1);
        expect(r.lines.map(bucketOf)).toEqual(['real']);
        expect(r.asked).toBe(1);
    });
    it('the neutral number is in plain words', () => expect(ASKED_LABEL).toBe('Asked you to approve'));
});

describe('before → after on a fixture shaped like the owner’s 14 days', () => {
    // 348 turns: 61 only a question · 33 a question + a real failure · 113 a real failure · 19 an honesty catch · 122 clean.
    const evs: (RunTurnListRow & EventRowIn)[] = [];
    let q = 0;
    const turn = (k: number, parts: ('q' | 'f' | 'c')[]) => {
        const s = `sess-${k % 12}`;
        const t = `turn-${k}`;
        const base = k * 10;
        evs.push(row(s, base, 'director-message', { text: `Request number ${k}`, turnId: t }));
        parts.forEach((p, j) => evs.push(p === 'q' ? question(s, base + 1 + j, t, q++) : p === 'f' ? failed(s, base + 1 + j, t)
            : row(s, base + 1 + j, 'honesty-catch', { turnId: t, kind: 'false-success' })));
        evs.push(row(s, base + 8, 'ad-reply', { turnId: t, text: 'Done.' }));
    };
    let k = 0;
    for (let i = 0; i < 61; i++) turn(k++, ['q']);
    for (let i = 0; i < 33; i++) turn(k++, ['q', 'f']);
    for (let i = 0; i < 113; i++) turn(k++, ['f']);
    for (let i = 0; i < 19; i++) turn(k++, ['c']);
    for (let i = 0; i < 122; i++) turn(k++, []);

    it('run map: 240 marked tool steps → 146 real + 94 asked; 226 not-OK turns → 146 failed', () => {
        const lines = listTurnLines(evs, { ownerId: OWNER, research: new Map() });
        expect(lines).toHaveLength(348);
        expect(q).toBe(94);
        // before: a question was 'warning' → every turn with one was not OK.
        const before = lines.filter((l) => l.level !== 'ok').length;
        expect(before).toBe(226);
        expect(lines.filter((l) => isProblemLevel(l.level))).toHaveLength(146); // "Failed only": errors only (owner 2026-12-02); the 19 warning turns are out
        expect(lines.filter((l) => l.level === 'question')).toHaveLength(61);
        expect(lines.reduce((s, l) => s + (l.asked ?? 0), 0)).toBe(94);
    });
    it('AD tab: Tool failed = 146 real ones, Asked you to approve = 94', () => {
        const r = buildStruggles(evs, [], [], ctx);
        expect(r.totals['tool-failed']).toBe(146);
        expect(r.asked).toBe(94);
    });
});

describe('"Asked again" — a different target is a new request', () => {
    const SHOTS = 'ABCDEFGHIJKLMNOPQRSTUVWX'.split('');
    it('the scripted run 1A … 1X is 0 repeats (was 23)', () => {
        const evs = SHOTS.map((c, i) => row('run', i + 1, 'director-message', { text: `Make the storyboard picture for shot 1${c}.` }));
        const r = buildStruggles(evs, [], [], ctx);
        expect(r.totals['asked-again']).toBe(0);
    });
    it('the same shot twice IS asked again', () => {
        expect(askedAgain('Make the storyboard picture for shot 1A please.', ['Make the storyboard picture for shot 1A.'])).not.toBeNull();
        expect(askedAgain('I said make the picture for shot 1a', ['Make the picture for shot 1A'])).not.toBeNull();
    });
    it('card X → card Y, quoted names, and lower-case shot codes are new requests', () => {
        expect(differentTarget('Make the picture for wand', 'Make the picture for cellist')).toBe(true);
        expect(askedAgain('Make the picture for the cellist card now', ['Make the picture for the wand card now'])).toBeNull();
        expect(differentTarget('Open "Klotho Rerun 5" please', 'Open "Klotho Rerun 4" please')).toBe(true);
        expect(differentTarget('redo shot 1b', 'redo shot 1a')).toBe(true);
        expect(differentTarget('make it again', 'make shot 1A')).toBe(false); // no target named → likeness decides
    });
});

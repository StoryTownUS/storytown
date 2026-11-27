/* LOCK (owner 2026-11-16, Step 2b): the AI script read survives a REAL script. The live run (A QUARTER TO DEATH,
   12:36, Claude Haiku 4.5) failed 422 after the retry on three things the app can fix itself, in the writer's words:
   a PDF wrap inside a bracket, a wrong scene-heading id, a dropped photo sentence. `repairTechScript` fixes what is
   SAFE first (never a new word), then the lock (`checkTechScript`) runs; an answer that is not this script's stays
   refused. One test per repair kind + the three live failures as minimal scripts. Pure: no store, no network. */

import { describe, it, expect } from 'vitest';
import { checkTechScript, repairTechScript, readTechAnswer, toLineIds, type TechAnswer } from '@/lib/technical-script/tech-script';
import { cleanImportedLines, type ScreenplayLine } from '@/lib/screenplay-model';

type Row = [ScreenplayLine['type'], string];
const script = (rows: Row[]): ScreenplayLine[] => rows.map(([type, text], i) => ({ id: `ln-${i + 1}`, type, text }));
/** The model's JSON (L-labels) → a checked-shape answer with real ids. */
const answer = (lines: ScreenplayLine[], raw: unknown): TechAnswer => toLineIds(readTechAnswer(raw), lines);
const texts = (a: TechAnswer) => a.scenes.flatMap((s) => s.lines.map((l) => l.text));
const repairAndCheck = (lines: ScreenplayLine[], raw: unknown) => {
    const r = repairTechScript(answer(lines, raw), lines);
    return { ...r, check: checkTechScript(r.answer, lines) };
};

describe('LIVE 1 — a PDF wrap INSIDE a bracket ("…for Bill.(she notices" / "Amanda) Mandy, …")', () => {
    const rows: Row[] = [
        ['scene-heading', 'INT. AMANDA\'S KITCHEN - NIGHT'],
        ['character', 'LINDA'],
        ['dialogue', 'I have to get dinner ready for Bill.(she notices'],
        ['dialogue', 'Amanda) Mandy, are you OK?'],
    ];
    it('Step 1 rejoins it on import, whatever the case of the next line', () => {
        const out = cleanImportedLines(script(rows));
        expect(out.map((l) => l.text)).toEqual(['INT. AMANDA\'S KITCHEN - NIGHT', 'LINDA', 'I have to get dinner ready for Bill.(she notices Amanda) Mandy, are you OK?']);
        expect(out[2].id).toBe('ln-3');
    });
    it('never joins across a cue or a heading, even with an open bracket', () => {
        const out = cleanImportedLines(script([['action', 'She waits (still'], ['character', 'BILL'], ['dialogue', 'Hello.'], ['action', 'He turns (slowly'], ['scene-heading', 'INT. HALL - DAY']]));
        expect(out).toHaveLength(5);
    });
    it('repair: the bracket line that reads across the wrap gets the next line as a source too → the check passes', () => {
        const lines = script(rows); // the live shape (before Step 1 knew this wrap)
        const r = repairAndCheck(lines, { entities: [{ kind: 'character', name: 'LINDA' }, { kind: 'character', name: 'AMANDA' }], scenes: [{ sceneHeadingLineId: 'L1', lines: [
            { kind: 'dialogue', speaker: 'LINDA', text: 'I have to get dinner ready for Bill.', sourceLineIds: ['L3'], presence: { LINDA: 'present', AMANDA: 'present' } },
            { kind: 'action', text: '(she notices Amanda)', sourceLineIds: ['L3'], presence: { LINDA: 'present', AMANDA: 'present' } },
            { kind: 'dialogue', speaker: 'LINDA', text: 'Mandy, are you OK?', sourceLineIds: ['L4'], presence: { LINDA: 'present', AMANDA: 'present' } },
        ] }] });
        expect(r.check).toEqual({ ok: true, problems: [] });
        expect(r.answer.scenes[0].lines[1].sourceLineIds).toEqual(['ln-3', 'ln-4']);
        expect(r.repairs).toEqual([expect.stringMatching(/line wrap: sources L3 → L3, L4/)]);
    });
});

describe('LIVE 2 — sceneHeadingLineId that is no scene heading', () => {
    it('→ the heading that precedes the scene\'s first source line', () => {
        const lines = script([['scene-heading', 'INT. KITCHEN - NIGHT'], ['action', 'Rain hits the window.'], ['scene-heading', 'INT. HALL - DAY'], ['action', 'A door slams.']]);
        const r = repairAndCheck(lines, { entities: [], scenes: [
            { sceneHeadingLineId: 'L1', lines: [{ kind: 'action', text: 'Rain hits the window.', sourceLineIds: ['L2'] }] },
            { sceneHeadingLineId: 'L4', lines: [{ kind: 'action', text: 'A door slams.', sourceLineIds: ['L4'] }] },
        ] });
        expect(r.check.ok).toBe(true);
        expect(r.answer.scenes[1].sceneHeadingLineId).toBe('ln-3');
        expect(r.repairs).toEqual([expect.stringMatching(/scene heading L4 → L3/)]);
    });
});

describe('LIVE 3 — dropped words come back as the writer\'s whole sentences', () => {
    const lines = script([
        ['scene-heading', 'INT. AMANDA\'S LIVING ROOM - NIGHT'],
        ['action', 'AMANDA. 30s. Gorgeous. Mascara smeared beneath her eyes. She stares at a framed photo. She and her handsome husband JOSH, 40s, look like the perfect couple. She turns the photo over.'],
    ]);
    const raw = { entities: [
        { kind: 'character', name: 'AMANDA', description: { age: '30s', looks: 'Gorgeous. Mascara smeared beneath her eyes.' } },
        { kind: 'character', name: 'JOSH', description: { age: '40s', looks: 'handsome' } },
    ], scenes: [{ sceneHeadingLineId: 'L1', lines: [
        { kind: 'action', text: 'She stares at a framed photo.', sourceLineIds: ['L2'], presence: { AMANDA: 'present' } },
        { kind: 'action', text: 'She turns the photo over.', sourceLineIds: ['L2'], presence: { AMANDA: 'present', JOSH: 'photo' } },
    ] }] };
    it('the lock alone refuses it (words dropped)', () => {
        expect(checkTechScript(answer(lines, raw), lines).problems.join('\n')).toMatch(/"she and her husband look like the perfect couple.*nothing may be dropped/);
    });
    it('repair puts the photo sentence back in place, in the writer\'s words; JOSH keeps his "photo" state from the scene', () => {
        const r = repairAndCheck(lines, raw);
        expect(r.check).toEqual({ ok: true, problems: [] });
        expect(texts(r.answer)).toEqual(['She stares at a framed photo.', 'She and her handsome husband JOSH, 40s, look like the perfect couple.', 'She turns the photo over.']);
        const back = r.answer.scenes[0].lines[1];
        expect(back).toMatchObject({ kind: 'action', sourceLineIds: ['ln-2'], presence: { AMANDA: 'present', JOSH: 'photo' } });
        expect(r.repairs).toEqual([expect.stringMatching(/put back the writer's words from L2: "She and her handsome husband JOSH/)]);
    });
});

describe('repair kinds', () => {
    const lines = script([
        ['scene-heading', 'INT. KITCHEN - NIGHT'],
        ['action', 'MARIA. 40s. Elegant. Maria sets the old frame face down on the kitchen counter. It clicks.'],
        ['character', 'LUCIA (CONT\'D)'],
        ['dialogue', 'The bridge was closed. (Noticing the wine) Are you drinking alone?'],
    ]);
    const ents = [{ kind: 'character', name: 'MARIA', description: { age: '40s', looks: 'Elegant.' } }, { kind: 'character', name: 'LUCIA' }];
    const P = { MARIA: 'present', LUCIA: 'present' };
    const base = () => [
        { kind: 'action', text: 'Maria sets the old frame face down on the kitchen counter.', sourceLineIds: ['L2'], presence: P },
        { kind: 'action', text: 'It clicks.', sourceLineIds: ['L2'], presence: P },
        { kind: 'dialogue', speaker: 'LUCIA', text: 'The bridge was closed.', sourceLineIds: ['L4'], presence: P },
        { kind: 'action', text: '(Noticing the wine)', sourceLineIds: ['L4'], presence: P },
        { kind: 'dialogue', speaker: 'LUCIA', text: 'Are you drinking alone?', sourceLineIds: ['L4'], presence: P },
    ];
    const run = (edit: (ls: ReturnType<typeof base>) => unknown[]) => repairAndCheck(lines, { entities: ents, scenes: [{ sceneHeadingLineId: 'L1', lines: edit(base()) }] });

    it('a clean answer: nothing repaired', () => {
        expect(run((ls) => ls)).toMatchObject({ repairs: [], check: { ok: true } });
    });
    it('same words, other punctuation / spacing → the writer\'s exact sentence', () => {
        const r = run((ls) => { ls[0].text = 'Maria sets the old frame face-down on the kitchen counter'; return ls; });
        expect(r.check.ok).toBe(true);
        expect(texts(r.answer)[0]).toBe('Maria sets the old frame face down on the kitchen counter.');
    });
    it('≥ 90% of the words → the writer\'s exact sentence', () => {
        const r = run((ls) => { ls[0].text = 'Maria sets the old frame face down on the kitchen table.'; return ls; });
        expect(r.check.ok).toBe(true);
        expect(texts(r.answer)[0]).toBe('Maria sets the old frame face down on the kitchen counter.');
        expect(r.repairs).toEqual([expect.stringMatching(/the writer's exact words/)]);
    });
    it('a rephrased line is dropped and its sentence put back (never the model\'s words)', () => {
        const r = run((ls) => { ls[1].text = 'It clicks loudly.'; return ls; });
        expect(r.check.ok).toBe(true);
        expect(texts(r.answer)).toContain('It clicks.');
        expect(texts(r.answer).join(' ')).not.toMatch(/loudly/);
    });
    it('a line that is ONLY a description is removed (the words stay on the card)', () => {
        const r = run((ls) => [{ kind: 'action', text: 'Elegant.', sourceLineIds: ['L2'], presence: P }, ...ls]);
        expect(r.check.ok).toBe(true);
        expect(texts(r.answer)).not.toContain('Elegant.');
        expect(r.repairs).toEqual([expect.stringMatching(/only a description/)]);
    });
    it('the lock itself: ONLY a description is refused; an action sentence naming a person with an age is not', () => {
        const only = answer(lines, { entities: ents, scenes: [{ sceneHeadingLineId: 'L1', lines: [{ kind: 'action', text: 'Elegant.', sourceLineIds: ['L2'] }, ...base()] }] });
        expect(checkTechScript(only, lines).problems.join('\n')).toMatch(/is only a description/);
    });
    it('a dropped "(…)" inside dialogue comes back as an ACTION line between the two dialogue parts', () => {
        const r = run((ls) => ls.filter((l) => l.text !== '(Noticing the wine)'));
        expect(r.check.ok).toBe(true);
        expect(texts(r.answer).slice(2)).toEqual(['The bridge was closed.', '(Noticing the wine)', 'Are you drinking alone?']);
        expect(r.answer.scenes[0].lines[3]).toMatchObject({ kind: 'action', presence: P });
        expect(r.answer.scenes[0].lines[3].speaker).toBeUndefined();
    });
    it('a dropped dialogue sentence comes back as dialogue with the cue\'s speaker (no "(CONT\'D)")', () => {
        const r = run((ls) => ls.filter((l) => l.text !== 'Are you drinking alone?'));
        expect(r.check.ok).toBe(true);
        expect(r.answer.scenes[0].lines.at(-1)).toMatchObject({ kind: 'dialogue', speaker: 'LUCIA', text: 'Are you drinking alone?', sourceLineIds: ['ln-4'] });
    });
    it('a dropped first sentence goes to the start of its scene', () => {
        const r = run((ls) => ls.slice(1));
        expect(r.check.ok).toBe(true);
        expect(texts(r.answer)[0]).toBe('Maria sets the old frame face down on the kitchen counter.');
    });
    it('UNREPAIRABLE: lines from another script are not "repaired" into this one — the lock still refuses', () => {
        const other = [1, 2, 3, 4].map((n) => ({ kind: 'action', text: `The spaceship lands on moon number ${n}.`, sourceLineIds: ['L2'], presence: {} }));
        const r = repairAndCheck(lines, { entities: [], scenes: [{ sceneHeadingLineId: 'L1', lines: other }] });
        expect(r.repairs).toEqual([expect.stringMatching(/not repaired: .* the answer does not match this script/)]);
        expect(texts(r.answer)).toEqual(other.map((o) => o.text));
        expect(r.check.ok).toBe(false);
    });
});

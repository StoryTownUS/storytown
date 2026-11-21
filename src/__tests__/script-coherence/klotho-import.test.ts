/* LOCK (owner 2026-11-17, KLOTHO-B): the screenplay import — PDF page marks are never lines; ON SCREEN text is a TITLE,
   never a speaker or a person; narrator presence is not sticky. Live (Klotho Fresh): the PDF's page numbers, drawn
   twice ("2.2.", "3.3."), became narrator lines → shots → read aloud and billed; the end card "ON SCREEN:" / "KLOTHEA
   BIO" / "Klotho First" became a speaker + a Principal card + a person mark; "KLOTHO" (a word in the narration) became
   a card; the narrator was 'voice' on every action line after his first. Made-up stand-in lines only (never the
   owner's script). Pure: no store, no network, no paid call. Shelf: R14 / R15 / R16 (script-coherence.test.ts). */

import { describe, it, expect } from 'vitest';
import { checkTechScript, repairTechScript, readTechAnswer, toLineIds, type TechAnswer } from '@/lib/technical-script/tech-script';
import { cleanImportedLines, isPageMark, type ScreenplayLine } from '@/lib/screenplay-model';

type Row = [ScreenplayLine['type'], string];
const script = (rows: Row[]): ScreenplayLine[] => rows.map(([type, text], i) => ({ id: `ln-${i + 1}`, type, text }));
const answer = (lines: ScreenplayLine[], raw: unknown): TechAnswer => toLineIds(readTechAnswer(raw), lines);
const all = (a: TechAnswer) => a.scenes.flatMap((s) => s.lines);

describe('page marks', () => {
    it('isPageMark: a page number (also drawn twice), "Page 3", (CONTINUED), (MORE), a bare CONT\'D — never real words', () => {
        for (const t of ['2.', '2.2.', '3.3.', '14', '14A.', 'Page 3', 'PAGE 3 OF 9', '(CONTINUED)', 'CONTINUED:', '(MORE)', "(CONT'D)", 'CONT’D']) expect(isPageMark(t), t).toBe(true);
        for (const t of ['Jazz suite No. 2 begins.', '2 cups', 'The HORNS', 'VOICE OVER (CONT\'D)', '', 'BLACK']) expect(isPageMark(t), t).toBe(false);
    });

    it('the import cleaner drops them (the PDF route\'s shape: "2.2." typed as dialogue mid-scene)', () => {
        const out = cleanImportedLines(script([
            ['scene-heading', 'INT. SMALL CONCERT HALL - NIGHT'], ['action', 'FOCUS ON THE CONDUCTOR'], ['dialogue', '2.2.'],
            ['character', 'VOICE OVER'], ['dialogue', 'This is VESPERA'], ['dialogue', '3.3.'], ['action', 'BLACK'],
        ]));
        expect(out.map((l) => l.text)).toEqual(['INT. SMALL CONCERT HALL - NIGHT', 'FOCUS ON THE CONDUCTOR', 'VOICE OVER', 'This is VESPERA', 'BLACK']);
    });

    it('an old project still holding "2.2.": the repair strips a page-mark tech line, the lock never asks for it', () => {
        const lines = script([['scene-heading', 'INT. HALL - NIGHT'], ['action', 'The drums answer.'], ['dialogue', '2.2.']]);
        const raw = { entities: [], scenes: [{ sceneHeadingLineId: 'L1', lines: [
            { kind: 'action', text: 'The drums answer.', sourceLineIds: ['L2'] },
            { kind: 'dialogue', speaker: 'VOICE OVER', text: '2.2.', sourceLineIds: ['L3'], presence: { 'VOICE OVER': 'voice' } },
        ] }] };
        expect(checkTechScript(answer(lines, raw), lines).problems.join()).toMatch(/only a page number/);
        const r = repairTechScript(answer(lines, raw), lines);
        expect(all(r.answer).map((t) => t.text)).toEqual(['The drums answer.']);
        expect(r.repairs.join()).toMatch(/left out 1 page number line/);
        expect(checkTechScript(r.answer, lines)).toEqual({ ok: true, problems: [] });
        // the model leaving it out is fine too: a page mark is never "dropped words"
        const skipped = { ...raw, scenes: [{ ...raw.scenes[0], lines: [raw.scenes[0].lines[0]] }] };
        expect(checkTechScript(answer(lines, skipped), lines).ok).toBe(true);
    });
});

describe('ON SCREEN / SUPER / TITLE cues = a title line', () => {
    it('cleaner: "ON SCREEN:" + "and VOICE OVER." = ONE title; a bare cue + a fake cue + its "dialogue" = ONE title', () => {
        const out = cleanImportedLines(script([
            ['action', 'The music stops.'],
            ['action', 'ON SCREEN:'], ['action', 'and VOICE OVER.'],
            ['character', 'VOICE OVER'], ['dialogue', 'First VESPERA... then the rest.'],
            ['action', 'BLACK'],
            ['action', 'ON SCREEN:'], ['character', 'LUMEN LABS'], ['dialogue', 'Vespera First'],
        ]));
        expect(out.map((l) => `${l.type}: ${l.text}`)).toEqual([
            'action: The music stops.',
            'transition: ON SCREEN: First VESPERA... then the rest.', // F4 KR-17: shown AND spoken
            'character: VOICE OVER', 'dialogue: First VESPERA... then the rest.',
            'action: BLACK',
            'transition: ON SCREEN: LUMEN LABS Vespera First',
        ]);
    });

    it('SUPER: / TITLE CARD: / CHYRON: with words on the line stay one title; the next line is NOT taken', () => {
        const out = cleanImportedLines(script([['action', 'SUPER: Three years later'], ['action', 'She waits.'], ['character', 'TITLE CARD:'], ['action', 'THE END']]));
        expect(out.map((l) => `${l.type}: ${l.text}`)).toEqual(['transition: SUPER: Three years later', 'action: She waits.', 'transition: TITLE CARD: THE END']);
    });

    it('settle: a title the model made dialogue (a speaker "LUMEN LABS") is a divider — no speaker, nobody, no card; a skipped title comes back', () => {
        const lines = script([
            ['scene-heading', 'INT. SMALL CONCERT HALL - NIGHT'], ['action', 'The music stops.'],
            ['transition', 'ON SCREEN: and VOICE OVER.'], ['character', 'VOICE OVER'], ['dialogue', 'This is VESPERA.'],
            ['transition', 'ON SCREEN: LUMEN LABS Vespera First'],
        ]);
        const raw = { entities: [{ kind: 'character', name: 'VOICE OVER' }, { kind: 'character', name: 'LUMEN LABS' }, { kind: 'character', name: 'VESPERA' }], scenes: [{ sceneHeadingLineId: 'L1', lines: [
            { kind: 'action', text: 'The music stops.', sourceLineIds: ['L2'], presence: { 'VOICE OVER': 'voice' } },
            { kind: 'dialogue', speaker: 'VOICE OVER', text: 'This is VESPERA.', sourceLineIds: ['L5'], presence: { 'VOICE OVER': 'voice', VESPERA: 'mentioned' } },
            { kind: 'dialogue', speaker: 'LUMEN LABS', text: 'Vespera First', sourceLineIds: ['L6'], presence: { 'LUMEN LABS': 'voice', 'VOICE OVER': 'voice' } },
        ] }] };
        const r = repairTechScript(answer(lines, raw), lines);
        expect(all(r.answer).map((t) => `${t.kind}: ${t.text}${t.speaker ? ` (${t.speaker})` : ''} ${JSON.stringify(t.presence)}`)).toEqual([
            'action: The music stops. {}',
            'divider: ON SCREEN: This is VESPERA. {}', // F4 KR-17: an old import's paired title shows the voice's words
            'dialogue: This is VESPERA. (VOICE OVER) {"VOICE OVER":"voice"}',
            'divider: Vespera First {}',
        ]);
        expect(r.answer.entities.map((e) => e.name)).toEqual(['VOICE OVER']);
        expect(checkTechScript(r.answer, lines)).toEqual({ ok: true, problems: [] });
    });
});

describe('presence is per line; a name in narration is not a person', () => {
    const lines = script([
        ['scene-heading', 'INT. SMALL CONCERT HALL - NIGHT'],
        ['action', 'The conductor raises her baton.'],
        ['character', 'VOICE OVER'], ['dialogue', 'This is VESPERA.'],
        ['action', 'The horns rise.'], ['action', 'The drums answer.'],
        ['character', 'VOICE OVER'], ['dialogue', 'Your heart...'],
        ['action', 'The trumpets stop.'],
        ['character', 'MAYA'], ['dialogue', 'Did BILL call?'],
    ]);
    const raw = { entities: [{ kind: 'character', name: 'CONDUCTOR' }, { kind: 'character', name: 'VOICE OVER' }, { kind: 'character', name: 'VESPERA' }, { kind: 'character', name: 'MAYA' }, { kind: 'character', name: 'BILL' }], scenes: [{ sceneHeadingLineId: 'L1', lines: [
        { kind: 'action', text: 'The conductor raises her baton.', sourceLineIds: ['L2'], presence: { CONDUCTOR: 'present' } },
        { kind: 'dialogue', speaker: 'VOICE OVER', text: 'This is VESPERA.', sourceLineIds: ['L4'], presence: { CONDUCTOR: 'present', 'VOICE OVER': 'voice', VESPERA: 'mentioned' } },
        { kind: 'action', text: 'The horns rise.', sourceLineIds: ['L5'], presence: { CONDUCTOR: 'present', 'VOICE OVER': 'voice' } },
        { kind: 'action', text: 'The drums answer.', sourceLineIds: ['L6'], presence: { CONDUCTOR: 'present', 'VOICE OVER': 'voice' } },
        { kind: 'dialogue', speaker: 'VOICE OVER', text: 'Your heart...', sourceLineIds: ['L8'], presence: { CONDUCTOR: 'present', 'VOICE OVER': 'voice' } },
        { kind: 'action', text: 'The trumpets stop.', sourceLineIds: ['L9'], presence: { CONDUCTOR: 'present', 'VOICE OVER': 'voice' } },
        { kind: 'dialogue', speaker: 'MAYA', text: 'Did BILL call?', sourceLineIds: ['L11'], presence: { MAYA: 'present', BILL: 'mentioned', 'VOICE OVER': 'voice' } },
    ] }] };

    it('the narrator is "voice" ONLY on his own lines, whatever the model carried forward', () => {
        const r = repairTechScript(answer(lines, raw), lines);
        expect(all(r.answer).filter((t) => t.presence?.['VOICE OVER']).map((t) => t.text)).toEqual(['This is VESPERA.', 'Your heart...']);
        expect(all(r.answer).every((t) => t.presence?.CONDUCTOR === 'present' || t.speaker === 'MAYA')).toBe(true);
        expect(r.repairs.join('\n')).toMatch(/"VOICE OVER" is a voice only on the lines they speak: taken off 4 other lines/);
        expect(checkTechScript(r.answer, lines).ok).toBe(true);
    });

    it('a CAPS name said only in narration (VESPERA) is no card and in no presence; one mentioned in normal dialogue (BILL) stays', () => {
        const r = repairTechScript(answer(lines, raw), lines);
        expect(r.answer.entities.map((e) => e.name)).toEqual(['CONDUCTOR', 'VOICE OVER', 'MAYA', 'BILL']);
        expect(all(r.answer).some((t) => 'VESPERA' in (t.presence ?? {}))).toBe(false);
        expect(all(r.answer).find((t) => t.speaker === 'MAYA')!.presence).toEqual({ MAYA: 'present', BILL: 'mentioned' });
    });

    it('idempotent: settling a settled answer changes nothing', () => {
        const once = repairTechScript(answer(lines, raw), lines);
        const twice = repairTechScript(once.answer, lines);
        expect(twice.answer).toEqual(once.answer);
        expect(twice.repairs).toEqual([]);
    });
});

describe('AD-FIX F4 (KR-17): an on-screen cue paired with a voice — both survive', () => {
    it('cleaner: "ON SCREEN: and VOICE OVER." + the narrator\'s speech = a title with those words AND the voice line, nothing dropped', () => {
        const out = cleanImportedLines(script([
            ['action', 'The hall goes quiet.'],
            ['action', 'ON SCREEN:    and VOICE OVER.'],
            ['character', "VOICE OVER (CONT'D)"], ['dialogue', 'FIRST VESPERA... THEN'], ['dialogue', 'THE REST... GOOD NIGHT.'], ['dialogue', '3.'],
            ['action', 'BLACK'],
            ['action', 'SUPER: + V.O.'], ['character', 'NARRATOR'], ['parenthetical', '(softly)'], ['dialogue', 'Later.'],
            ['character', 'MAYA'], ['dialogue', 'Not mine.'],
        ]));
        expect(out.map((l) => `${l.type}: ${l.text}`)).toEqual([
            'action: The hall goes quiet.',
            'transition: ON SCREEN: FIRST VESPERA... THEN THE REST... GOOD NIGHT.',
            "character: VOICE OVER (CONT'D)", 'dialogue: FIRST VESPERA... THEN', 'dialogue: THE REST... GOOD NIGHT.',
            'action: BLACK',
            'transition: SUPER: Later.', 'character: NARRATOR', 'parenthetical: (softly)', 'dialogue: Later.',
            'character: MAYA', 'dialogue: Not mine.',
        ]);
        // a cue with no voice word stays as it was; a paired cue with no speech after it keeps its own words
        expect(cleanImportedLines(script([['action', 'ON SCREEN: and the end.'], ['character', 'VOICE OVER'], ['dialogue', 'Hi.']]))[0].text).toBe('ON SCREEN: and the end.');
        expect(cleanImportedLines(script([['action', 'ON SCREEN: and VOICE OVER.'], ['action', 'BLACK']]))[0].text).toBe('ON SCREEN: and VOICE OVER.');
    });

    it('read → settle: the title is a divider (never read, nobody on it) and the voice line stays the narrator\'s', () => {
        const lines = cleanImportedLines(script([
            ['scene-heading', 'INT. SMALL CONCERT HALL - NIGHT'], ['action', 'The hall goes quiet.'],
            ['action', 'ON SCREEN: and VOICE OVER.'], ['character', 'VOICE OVER'], ['dialogue', 'First VESPERA.'],
        ]));
        const raw = { entities: [{ kind: 'character', name: 'VOICE OVER' }], scenes: [{ sceneHeadingLineId: 'L1', lines: [
            { kind: 'action', text: 'The hall goes quiet.', sourceLineIds: ['L2'] },
            { kind: 'divider', text: 'ON SCREEN: First VESPERA.', sourceLineIds: ['L3'] },
            { kind: 'dialogue', speaker: 'VOICE OVER', text: 'First VESPERA.', sourceLineIds: ['L5'], presence: { 'VOICE OVER': 'voice' } },
        ] }] };
        const r = repairTechScript(answer(lines, raw), lines);
        expect(all(r.answer).map((t) => `${t.kind}: ${t.text}${t.speaker ? ` (${t.speaker})` : ''}`)).toEqual([
            'action: The hall goes quiet.', 'divider: ON SCREEN: First VESPERA.', 'dialogue: First VESPERA. (VOICE OVER)',
        ]);
        expect(checkTechScript(r.answer, lines)).toEqual({ ok: true, problems: [] });
    });
});

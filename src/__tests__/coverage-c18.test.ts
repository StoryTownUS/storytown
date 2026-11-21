/* Coverage C18 — the shot-size words proven by the size test (render-tests/size-proof, internal/model-dictionary.md).
   - pure: each of the 5 sizes fills its proven sentence (<place>, <name>, <object>, <detail>); Big CU = weak, not untested
   - Insert/Macro with no object → missingObject (Coverage shows "no subject yet" on the shot row), never a silent fallback
   - compiler: size words go FIRST; Macro drops the people and the room (scene text = the object only)
   - page: a lined Insert with no prop shows "no subject yet" on its row */

import { describe, it, expect } from 'vitest';
import { LINE_SIZES, promptSizeOf, fillSizeWords, sizeFillOf, sizeSubjectMissing, shotRowNote } from '@/lib/coverage/lining';
import { buildCompileContext, compilePrompt } from '@/engine/prompt-compiler';
import type { BibleEntity } from '@/lib/schema';

const fill = { place: 'diner', name: 'Maya', object: 'the cup of coffee in her hands' };

describe('C18: the proven sentences', () => {
    it('Master, Full, Big CU, Insert, Macro compile to the proven sentence with the blanks filled', () => {
        expect(fillSizeWords('MST', fill).words).toBe('master shot: wide establishing view of the whole diner from the far corner, every character visible full-length and small in the frame, lots of room around them');
        expect(fillSizeWords('FS', fill).words).toBe("full-length shot: Maya's entire body in frame from the top of the head to the shoes, feet on the floor visible, space above the head");
        expect(fillSizeWords('BCU', fill).words).toBe('big close-up: the face fills the whole frame, the frame edges crop the top of the head and the chin, only eyebrows, eyes, nose and mouth');
        expect(fillSizeWords('INS', fill).words).toBe('insert shot of the object only: the cup of coffee in her hands');
        expect(fillSizeWords('MAC', fill).words).toBe('macro shot of the cup of coffee in her hands: the cup of coffee in her hands fills the whole frame, razor-sharp detail, no person and no room visible, shallow depth of field');
        expect(fillSizeWords('MAC', { ...fill, detail: 'the coffee surface' }).words).toContain(': the coffee surface fills the whole frame');
    });
    it('no size is untested any more; Big CU is the one weak size (expect a re-roll)', () => {
        expect(LINE_SIZES.filter((s) => promptSizeOf(s.framing).untested)).toEqual([]);
        expect(LINE_SIZES.filter((s) => promptSizeOf(s.framing).weak).map((s) => s.framing)).toEqual(['BCU']);
        expect(promptSizeOf('BCU').weakNote).toBe('Big close-ups sometimes come out as plain close-ups; re-roll if so');
        expect(promptSizeOf('MCU')).toEqual({ size: 'medium-close', untested: false, weak: false, needsObject: false, objectOnly: false });
    });
    it('Insert and Macro need an object; Macro is the object only', () => {
        expect(LINE_SIZES.filter((s) => promptSizeOf(s.framing).needsObject).map((s) => s.framing)).toEqual(['INS', 'MAC']);
        expect(LINE_SIZES.filter((s) => promptSizeOf(s.framing).objectOnly).map((s) => s.framing)).toEqual(['MAC']);
    });
    it('missing object → flagged (no silent fallback); other sizes never flag', () => {
        const ins = fillSizeWords('INS', { place: 'diner' });
        expect(ins.missingObject).toBe(true);
        expect(ins.words).toBe('insert shot of the object only');
        expect(fillSizeWords('MAC', {}).missingObject).toBe(true);
        expect(fillSizeWords('MAC', {}).words).not.toContain('<');
        expect(fillSizeWords('MST', {}).missingObject).toBe(false);
        expect(fillSizeWords('MST', {}).words).toContain('the whole scene from the far corner');
        expect(fillSizeWords('FS', {}).words).toContain("the character's entire body");
        expect(fillSizeWords('MS', fill)).toEqual({ words: undefined, missingObject: false });
        expect(sizeSubjectMissing('INS', {})).toBe(true);
        expect(sizeSubjectMissing('INS', { object: 'the cup' })).toBe(false);
        expect(sizeSubjectMissing('CU', {})).toBe(false);
    });
    it('the blanks come from the shot: location, first character, first prop (by id)', () => {
        const e = (id: string, type: BibleEntity['type'], name: string) => ({ id, type, name, description: '', shotIds: [], source: 'user' }) as BibleEntity;
        const ents = [e('c1', 'character', 'MAYA'), e('l1', 'location', 'INT. DINER - NIGHT'), e('p1', 'object', 'Coffee Cup')];
        expect(sizeFillOf({ characterIds: ['c1'], locationId: 'l1', propIds: ['p1'] }, ents)).toEqual({ place: 'diner', name: 'Maya', object: 'the coffee cup' });
        expect(sizeFillOf({ characterIds: [], propIds: ['gone'] }, ents)).toEqual({});
        // a setup's "On:" pick that is an object also counts
        expect(sizeFillOf({ characterIds: [] }, ents, ['p1']).object).toBe('the coffee cup');
    });
});

describe('C18: the prompt compiler', () => {
    const base = { id: 'x', shotNumber: 1, action: 'Maya stands at the counter holding coffee', subjectDescription: 'Maya, a tired waitress', setting: 'a late-night diner' } as never;
    it('size words go FIRST, before the scene text, for every engine', () => {
        const words = fillSizeWords('FS', fill).words!;
        for (const p of ['openai', 'nano-banana', 'kling', 'comfyui']) {
            const out = compilePrompt(buildCompileContext(base, 0, p as never, { framingOverride: 'wide', framingWords: words }));
            expect(out.prompt.startsWith(words)).toBe(true);
            expect(out.prompt.split(words).length).toBe(2); // said once
            expect(out.prompt).toContain('Maya stands at the counter');
        }
    });
    it('Macro drops the people and the room: scene text = the object only', () => {
        const words = fillSizeWords('MAC', fill).words!;
        const out = compilePrompt(buildCompileContext(base, 0, 'nano-banana' as never, { framingOverride: 'extreme-close', framingWords: words, framingObjectOnly: true }));
        expect(out.prompt.startsWith(words)).toBe(true);
        expect(out.prompt).not.toContain('Maya');
        expect(out.prompt).not.toContain('diner');
        expect(out.prompt).not.toContain('counter');
    });
    it('no size words → the old prompt (engine order) is unchanged', () => {
        const out = compilePrompt(buildCompileContext(base, 0, 'nano-banana' as never, { framingOverride: 'medium' }));
        expect(out.prompt.startsWith('Maya')).toBe(true);
    });
});

describe('C18: Coverage shows "no subject yet" on an Insert/Macro row with no object', () => {
    it('row note words (the page passes these as the ShotListPanel row note)', () => {
        expect(shotRowNote({ unplaced: false, scriptChanged: false }, 'INS', {})).toBe('no subject yet');
        expect(shotRowNote({ unplaced: false, scriptChanged: false }, 'INS', { object: 'the cup' })).toBeUndefined();
        expect(shotRowNote({ unplaced: false, scriptChanged: false }, 'WS', {})).toBeUndefined();
        expect(shotRowNote({ unplaced: true, scriptChanged: false }, 'INS', {})).toBe('not on the script yet');
        expect(shotRowNote({ unplaced: false, scriptChanged: true }, 'MAC', {})).toBe('script changed');
    });
});

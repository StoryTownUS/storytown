/* v1.14 — the script fills the character card (one paragraph) and the desks (looks).
   Run: npx vitest run src/__tests__/script-to-card.test.ts */

import { describe, it, expect } from 'vitest';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import {
    profileParagraph, reconcileProfile, editProfile, acceptPending, keepMine, characterScriptSig,
} from '@/lib/character-profile';
import { emptyBoard, adoptScriptLooks, wearTimeline, wear, lookAt, removeLook } from '@/lib/department-board';
import { sceneFromHint } from '@/lib/bible-extraction-v2';

const SC = ['sc1', 'sc2', 'sc3', 'sc4', 'sc5', 'sc6'];

describe('one paragraph from the script', () => {
    it('joins the script facts into readable sentences, skipping empty / "Unspecified"', () => {
        expect(profileParagraph({
            gender: 'female', age: 'timeless', hair: 'blue', distinguishing: 'graphic, almost still image, wearing headphones',
            personality: 'curious, determined', psychologicalProfile: 'transcending digital to physical, exploring humanity',
        })).toBe('Female, timeless. Blue hair. Graphic, almost still image, wearing headphones. Curious, determined. Transcending digital to physical, exploring humanity.');
        expect(profileParagraph({ gender: 'Unspecified', hair: 'long dark curly hair' })).toBe('Long dark curly hair.');
        expect(profileParagraph(undefined)).toBe('');
    });
    it('the script fills it; once the user edits, a new read waits as "Script now says…"', () => {
        let p = reconcileProfile({}, 'Female, 30.')!;
        expect(p).toMatchObject({ text: 'Female, 30.', source: 'script' });
        p = reconcileProfile(p, 'Female, 31.')!;                       // script changed, user never edited → follows the script
        expect(p.text).toBe('Female, 31.');
        p = editProfile(p, 'Female, early 30s, tired eyes.');
        expect(reconcileProfile(p, 'Female, 31.')).toBeNull();         // same script text again → nothing to do
        const waiting = reconcileProfile(p, 'Female, 32, a scar.')!;
        expect(waiting.text).toBe('Female, early 30s, tired eyes.');   // the user's words stay
        expect(waiting.pending).toBe('Female, 32, a scar.');
        expect(keepMine(waiting).pending).toBeUndefined();
        expect(acceptPending(waiting)).toMatchObject({ text: 'Female, 32, a scar.', source: 'script' });
    });
    it('the "script changed" fingerprint moves only when THEIR scenes change', () => {
        const L = (id: string, type: ScreenplayLine['type'], text: string): ScreenplayLine => ({ id, type, text });
        const lines = [
            L('h1', 'scene-heading', 'INT. ROOM - DAY'), L('a1', 'action', 'Nous waits.'),
            L('h2', 'scene-heading', 'EXT. FIELD - DAY'), L('a2', 'action', 'Hermes runs.'),
        ];
        const before = characterScriptSig(lines, 'Nous');
        expect(characterScriptSig([...lines.slice(0, 3), L('a2', 'action', 'Hermes walks.')], 'Nous')).toBe(before);
        expect(characterScriptSig([lines[0], L('a1', 'action', 'Nous waits, soaked.'), ...lines.slice(2)], 'Nous')).not.toBe(before);
    });
});

describe('looks from the script land on the desks, worn from where they start', () => {
    const looks = [
        { id: 'x1', name: 'Clean', sceneId: 'sc1', wardrobe: 'white tee' },
        { id: 'x2', name: 'Mud', sceneId: 'sc4', wardrobe: 'torn tee, mud', makeup: 'dirt, scratches' },
    ];
    it('wardrobe: each look worn from its scene until the next change', () => {
        const b = adoptScriptLooks(emptyBoard(), 'wardrobe', looks, SC);
        const looksOnDesk = b.columns.filter((c) => c.kind === 'look');
        expect(looksOnDesk.map((c) => c.name)).toEqual(['Look 1', 'Clean', 'Mud']);
        const name = (id?: string) => looksOnDesk.find((c) => c.id === id)?.name;
        expect(wearTimeline(b, SC).map((c) => name(c.lookId))).toEqual(['Clean', 'Clean', 'Clean', 'Mud', 'Mud', 'Mud']);
        expect(looksOnDesk[2].items[0].text).toBe('From the script: torn tee, mud');
        expect(looksOnDesk[2].origin).toBe('script');
    });
    it('makeup only takes looks that say something about makeup / hair', () => {
        const b = adoptScriptLooks(emptyBoard(), 'makeup', looks, SC);
        expect(b.columns.filter((c) => c.kind === 'look').map((c) => c.name)).toEqual(['Look 1', 'Mud']);
        expect(lookAt(b, 'sc4')?.name).toBe('Mud');
        expect(lookAt(b, 'sc1')).toBeUndefined();
    });
    it('never takes a scene you already chose, and only the scenes the character is in', () => {
        let b = emptyBoard();
        b = wear(b, b.columns[0].id, ['sc5']);
        b = adoptScriptLooks(b, 'wardrobe', looks, SC, new Set(['sc1', 'sc2', 'sc4', 'sc5', 'sc6']));
        expect(lookAt(b, 'sc5')?.name).toBe('Look 1');   // yours stays
        expect(lookAt(b, 'sc3')).toBeUndefined();        // not in that scene
        expect(lookAt(b, 'sc6')?.name).toBe('Mud');
    });
    it('each script look comes in once: deleting it is respected on the next read', () => {
        let b = adoptScriptLooks(emptyBoard(), 'wardrobe', looks, SC);
        const mud = b.columns.find((c) => c.name === 'Mud')!;
        b = removeLook(b, mud.id);
        const again = adoptScriptLooks(b, 'wardrobe', looks, SC);
        expect(again).toBe(b);
        expect(again.columns.some((c) => c.name === 'Mud')).toBe(false);
    });
    it('AI-proposed looks (open beats) are marked as ideas, with the reason', () => {
        const b = adoptScriptLooks(emptyBoard(), 'wardrobe', [{ id: 'a1', name: 'Renaissance', sceneId: 'sc3', wardrobe: 'velvet doublet', source: 'ai-creative', rationale: 'echoes the centuries theme' }], SC);
        const col = b.columns.find((c) => c.name === 'Renaissance')!;
        expect(col.origin).toBe('ai-idea');
        expect(col.items.map((i) => i.text)).toContain('AI idea: echoes the centuries theme');
    });
    it('looks that all claim the same start scene (old reads) come in unworn — never guessed', () => {
        const b = adoptScriptLooks(emptyBoard(), 'wardrobe', [
            { id: 'o1', name: 'A', sceneId: 'sc1', wardrobe: 'a' }, { id: 'o2', name: 'B', sceneId: 'sc1', wardrobe: 'b' },
        ], SC);
        expect(b.columns.filter((c) => c.kind === 'look').map((c) => c.name)).toEqual(['Look 1', 'A', 'B']);
        expect(wearTimeline(b, SC).every((c) => !c.lookId)).toBe(true);
    });
    it('the AI says where a look starts as "Sc 4" — only scenes the character is in count', () => {
        expect(sceneFromHint('Sc 4', SC)).toBe('sc4');
        expect(sceneFromHint('scene 2', SC)).toBe('sc2');
        expect(sceneFromHint('Sc 9', SC)).toBeUndefined();
        expect(sceneFromHint('the montage', SC)).toBeUndefined();
    });
});

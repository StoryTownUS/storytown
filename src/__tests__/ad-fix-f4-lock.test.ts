/* LOCK — AD-FIX F4 (Klotho rerun 2, 2026-11-17): the small leftovers.
     KR-15 "Off frame: <a voice>" only on shots whose lines carry that voice (never before his first cue)
     KR-18 a file attached with no words: the AD says what it is and asks — never reads / summarises it unasked
   The rest of F4 is locked where it lives: H7 → ad-shot-picture-klotho.test.ts (h); KR-17 → script-coherence/
   klotho-import.test.ts + script-coherence.test.ts R15; KR-14 → script-coherence/technical-script.test.ts;
   KR-16 → script-import-one-door.test.ts. Made-up stand-in lines only. No paid calls. */
import { describe, it, expect } from 'vitest';
import { createProject, createScene, createShotRow, type TechLine } from '@/lib/schema';
import { shotCast, shotFrameNames } from '@/lib/shot-bible-context';
import { documentNote } from '@/lib/assistant-director/ad-loop';

describe('KR-15 — a voice is Off frame only where his lines are', () => {
    it('lines before his first cue: no "Off frame: Voice Over"; his own line: yes; an on-screen person stays Off frame everywhere', () => {
        const tl = (id: string, kind: TechLine['kind'], presence: TechLine['presence'], speaker?: string): TechLine =>
            ({ id, kind, text: id, sourceLineIds: [], presence, ...(speaker ? { speaker } : {}) });
        const p = createProject('stand-in');
        const s = createScene('INT. HALL - NIGHT', 0); s.id = 'sc';
        s.characterIds = ['cond', 'vo', 'maya'];
        s.techLines = [tl('t1', 'action', { cond: 'present' }), tl('t2', 'dialogue', { vo: 'voice' }, 'vo'), tl('t3', 'action', { cond: 'present' })];
        p.scenes = [s];
        p.shotRows = s.techLines.map((t, i) => createShotRow('sc', i, t.text, { id: `sh${i}`, techLineId: t.id, techLineIds: [t.id] }));
        p.bibleEntities = [
            { id: 'cond', name: 'CONDUCTOR', type: 'character' } as never,
            { id: 'vo', name: 'Voice Over', type: 'character' } as never,
            { id: 'maya', name: 'MAYA', type: 'character' } as never,
        ];
        // maya: on screen on her own line (t4) — a body, so she stays Off frame on the other shots (unchanged)
        p.scenes[0].techLines!.push(tl('t4', 'action', { maya: 'present' }));
        const off = (i: number) => shotFrameNames(shotCast(p.shotRows[i], [], p.bibleEntities, p), p.bibleEntities).offFrame ?? '';
        expect(off(0)).not.toMatch(/Voice Over/);
        expect(off(1)).toMatch(/Voice Over/);
        expect(off(2)).not.toMatch(/Voice Over/);
        expect(off(0)).toMatch(/MAYA/);
    });
});

describe('KR-18 — a file attached with no words', () => {
    it('the note: say what it is in one line + ONE question (bring it in / just read it); never summarise unasked', () => {
        const note = documentNote('Stand-in.pdf', 'INT. HALL - NIGHT\nThe drums answer.');
        expect(note).toMatch(/with NO words of their own: say only what the file is in ONE short line/);
        expect(note).toMatch(/bring it in, or just read it\?/);
        expect(note).toMatch(/Do NOT read it out, summarise it, review it, or list its scenes, characters or typos until they ask/);
        expect(note).not.toMatch(/Read it, then tell them in a few lines/);
        expect(note).toMatch(/Ask ONE question and don't import until they say yes/);
    });
});

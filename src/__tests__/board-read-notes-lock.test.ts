/* LOCK · AD READS SCENE NOTES (honesty, 2026-11-26). Live: the AD read the Storyboard (shots only), then told the director
   scene 1 had one text note and "no picture notes" — it had 3, one a picture. readStoryboard now lists every scene's
   header notes (numbered, header order, "(a picture is attached)") + colour tag, in the SAME words noteNamed uses. */
import { describe, it, expect } from 'vitest';
import { storyboardReadout, STORYBOARD_READ_MAX_SHOTS } from '@/lib/assistant-director/ad-storyboard-board';
import { noteNamed } from '@/lib/assistant-director/ad-storyboard-doors';
import { sceneNotesWords } from '@/lib/assistant-director/ad-plain-names';
import type { Project } from '@/lib/schema';

const NOTES = [
    { id: 'note-aaa', text: 'Moonlight only, no lamps' },
    { id: 'note-bbb', text: 'Autopilot check — keep the window cold' },
    { id: 'note-ccc', text: 'autopilot-drop-check', imageRef: 'scene-note:p1:sc1:note-ccc' },
];
const LINE1 = 'Scene 1 notes: 1. "Moonlight only, no lamps"; 2. "Autopilot check — keep the window cold"; 3. "autopilot-drop-check" (a picture is attached) · tagged Red';
function fixture(shots = 2): Project {
    return {
        id: 'p1', name: 'Fixture', bibleEntities: [],
        scenes: [{ id: 'sc1', order: 0, heading: 'INT. ROOM - NIGHT', color: '#ef4444', notes: NOTES }, { id: 'sc2', order: 1, heading: 'EXT. YARD - DAY' }],
        shotRows: [
            ...Array.from({ length: shots }, (_, i) => ({ id: `r${i}`, sceneId: 'sc1', order: i, action: 'a' })),
            { id: 'z', sceneId: 'sc2', order: 0, action: 'b' },
        ],
    } as unknown as Project;
}
const look = { aspect: null, model: 'x' };
const reads = () => ({
    full: storyboardReadout(fixture(), look),
    one: storyboardReadout(fixture(), look, '1'),
    summary: storyboardReadout(fixture(STORYBOARD_READ_MAX_SHOTS + 5), look),
});

describe('AD reads scene notes', () => {
    it('(a) full, one-scene and summarized reads list all 3 notes numbered, picture marked only on the picture note, + colour', () => {
        const r = reads();
        expect((r.summary.data as { summarized?: boolean }).summarized).toBe(true);
        for (const out of Object.values(r)) {
            expect(out.ok).toBe(true);
            expect(out.message.split('\n')).toContain(LINE1);
            expect(out.message.match(/\(a picture is attached\)/g)).toHaveLength(1);
            const sc1 = (out as { data: { scenes: { sceneNo: number; color: string | null; notes: unknown[] }[] } }).data.scenes.find((s) => s.sceneNo === 1)!;
            expect(sc1.color).toBe('#ef4444');
            expect(sc1.notes).toEqual([
                { n: 1, text: 'Moonlight only, no lamps', picture: false },
                { n: 2, text: 'Autopilot check — keep the window cold', picture: false },
                { n: 3, text: 'autopilot-drop-check', picture: true },
            ]);
        }
        expect(r.one.message).not.toMatch(/Scene 2 notes/);
    });
    it('(b) a scene with no notes says "notes: none" (full and summarized)', () => {
        const r = reads();
        expect(r.full.message.split('\n')).toContain('Scene 2 notes: none');
        expect(r.summary.message.split('\n')).toContain('Scene 2 notes: none');
    });
    it('(c) the words carry no note id, scene id or picture key', () => {
        for (const out of Object.values(reads())) expect(out.message).not.toMatch(/note-aaa|note-bbb|note-ccc|\bsc1\b|\bsc2\b|scene-note:/);
    });
    it('(d) noteNamed and the read use the SAME words (one function)', () => {
        const words = sceneNotesWords(NOTES);
        expect(LINE1).toContain(words);
        const miss = noteNamed(NOTES, '9');
        expect('error' in miss && miss.error).toContain(`(its notes: ${words})`);
        expect(sceneNotesWords([])).toBe('none');
    });
});

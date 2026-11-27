// AD-1 / Hole 3 (2026-10-23): the AD's readTimeline must list EVERY shot id — the shots come FIRST.
//
// The model only receives the timeline snapshot up to STUDIO_NOTE_MAX (6 000 chars, ad-loop.ts). A
// full timeline's clips alone eat that budget, and the shots used to be serialized LAST — so the ids
// the AD needs to target "shot 3" were cut off. The fix: buildTimelineSnapshot now carries a compact
// `shots` list, FIRST in the object (JSON.stringify keeps insertion order), and readTimeline also puts
// it in the (never-cut) message. Proof here: the ids survive even when the rest of the note is cut.
import { describe, it, expect, afterEach } from 'vitest';
import { buildTimelineSnapshot, shotLines, registerMuybridgeReader, type EditorStateLike } from '@/components/vpb/ltx/muybridge-handle';
import { readTimeline } from '@/lib/assistant-director/ad-muybridge-tools';
import { studioNote, STUDIO_NOTE_MAX } from '@/lib/assistant-director/ad-loop';
import type { Segment } from '@/lib/segments';

const state: EditorStateLike = {
    editorModel: {
        timelines: [{
            id: 'tl-1', name: 'Cut 1',
            tracks: [
                { id: 'v1', name: 'V1', kind: 'video', muted: false, locked: false },
                { id: 'a1', name: 'A1', kind: 'audio', muted: false, locked: false },
            ],
            // A LONG clip name so the clips JSON alone blows the 6 000-char note cap.
            clips: [
                { id: 'c-1', assetId: 'as1', type: 'video', trackIndex: 0, startTime: 0, duration: 6, trimStart: 0, trimEnd: 0,
                  importedName: 'x'.repeat(9000), asset: { prompt: 'Keeper on the pier' } },
            ],
        }],
    },
    session: { transport: { currentTime: 0, timelineInOutMap: {} } },
};

const seg = (p: Partial<Segment>): Segment => ({
    id: 's', timelineId: 'tl-1', trackId: 'v1', start: 10, duration: 5, job: 'text-to-video',
    source: {} as Segment['source'], prompt: 'Waves', status: 'empty', createdAt: 0, updatedAt: 0, ...p,
});

afterEach(() => registerMuybridgeReader(null));

describe('readTimeline lists every shot id FIRST (AD-1 / Hole 3)', () => {
    it('puts the shot list ahead of everything else in the snapshot (so the cap hits the clips)', () => {
        const s = buildTimelineSnapshot(state, [seg({ id: 'seg-a' })], { activeTimelineId: 'tl-1' });
        expect(Object.keys(s)[0]).toBe('shots');
    });

    it('one line per shot, numbered by START time: id, range, kind word, model, linked-to-music, made', () => {
        const lines = shotLines([
            // Deliberately out of order — the NUMBER follows the clock, not the array.
            seg({ id: 'seg-late', start: 20, duration: 4, job: 'text-to-music', status: 'done' }),
            seg({ id: 'seg-first', start: 0, duration: 5, job: 'audio-to-video', status: 'generating',
                  source: { kind: 'sound', clipId: 'c-a1' }, modelPick: 'fal-ltx-a2v|ltx-2-a2v' }),
            seg({ id: 'seg-mid', start: 10, duration: 5, job: 'keyframes', status: 'failed' }),
        ]);
        expect(lines).toHaveLength(3);
        expect(lines[0]).toMatch(/^Shot A · seg-first\s+0–5 s · Audio to Video · /);
        expect(lines[0]).toMatch(/linked to music: yes · making$/);
        expect(lines[1]).toMatch(/^Shot B · seg-mid\s+10–15 s · Keyframes to Video · /);   // the card-foot word
        expect(lines[1]).toMatch(/linked to music: no · failed$/);
        expect(lines[2]).toMatch(/^Shot SA · seg-late\s+20–24 s · Text to Music · /);
        expect(lines[2]).toMatch(/linked to music: no · made$/);
    });

    it('reads the shots list through the handle, and the ids are in the MESSAGE (never cut)', async () => {
        const segs = Array.from({ length: 12 }, (_, i) =>
            seg({ id: `seg-${i + 1}`, start: i * 6, duration: 5, status: 'done' }));
        registerMuybridgeReader(() => buildTimelineSnapshot(state, segs, { activeTimelineId: 'tl-1' }));
        const r = await readTimeline.run({});
        expect(r.ok).toBe(true);
        // Every id is present in the message, even the last one.
        for (const s of segs) expect(r.message).toContain(s.id);
        expect(r.message).toContain('Shots (by time):');
    });

    it('every id survives even when the studio note IS cut (the whole point of Hole 3)', async () => {
        const segs = Array.from({ length: 12 }, (_, i) => seg({ id: `seg-${i + 1}`, start: i * 6, duration: 5 }));
        registerMuybridgeReader(() => buildTimelineSnapshot(state, segs, { activeTimelineId: 'tl-1' }));
        const r = await readTimeline.run({});
        const note = studioNote('readTimeline', r);
        // The 9 000-char clip name makes the note longer than the cap — so it really is cut here.
        expect(note.length).toBeGreaterThan(STUDIO_NOTE_MAX);
        expect(note).toContain('(cut:');
        for (const s of segs) expect(note).toContain(s.id);
    });
});

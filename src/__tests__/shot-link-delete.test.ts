/* ═══════════════════════════════════════════════════════════════
   Linked delete like Premiere (t_67a9f769, 2026-10-21).

   The owner: "If it's linked and I delete, it deletes both. I can always undo. If they're
   unlinked, it only deletes what is selected. Like in Premiere."

   These are the PURE rules — no editor, no store, no DOM:
   • isSoundLinked  — a shot is paired with the sound piece it was made from
   • linkedShotsOf  — every shot still linked to a clip id, by id
   • unlinkShots    — Unlink keeps the source, breaks the delete pair
   • linkShotToSound— Link points a shot at a sound clip and re-pairs it
   • resolveShotDeletion — locked/generating are skipped and REPORTED (never silent)
   Plus the shotUndo bookkeeping the keyboard hook keeps (no editor undo for segments).
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect } from 'vitest';
import {
    isSoundLinked, linkedShotsOf, unlinkShots, linkShotToSound,
    resolveShotDeletion, type Segment,
} from '@/lib/segments';

const seg = (over: Partial<Segment> & { id: string }): Segment => ({
    timelineId: 'tl1', trackId: 'V1', start: 0, duration: 5,
    job: 'audio-to-video', source: { kind: 'sound', clipId: 'clip-a' },
    prompt: '', status: 'empty', createdAt: 1, updatedAt: 1,
    ...over,
} as Segment);

describe('isSoundLinked', () => {
    it('is true for a shot whose source is a sound clip', () => {
        expect(isSoundLinked(seg({ id: 's1' }))).toBe(true);
    });

    it('is false once the director un-linked it', () => {
        expect(isSoundLinked(seg({ id: 's1', soundUnlinked: true }))).toBe(false);
    });

    it('is false for a word/picture shot (no clip to follow)', () => {
        expect(isSoundLinked(seg({ id: 's1', source: { kind: 'words' } }))).toBe(false);
        expect(isSoundLinked(seg({ id: 's2', source: { kind: 'picture', assetId: 'p' } }))).toBe(false);
    });

    it('is false for a sound-kind source with no clipId', () => {
        expect(isSoundLinked(seg({ id: 's1', source: { kind: 'sound' } }))).toBe(false);
    });
});

describe('linkedShotsOf', () => {
    const segs: Segment[] = [
        seg({ id: 's1', source: { kind: 'sound', clipId: 'clip-a' } }),
        seg({ id: 's2', source: { kind: 'sound', clipId: 'clip-a' } }),
        seg({ id: 's3', source: { kind: 'sound', clipId: 'clip-b' } }),
        seg({ id: 's4', source: { kind: 'sound', clipId: 'clip-a' }, soundUnlinked: true }),
        seg({ id: 's5', source: { kind: 'words' } }),
    ];

    it('returns only the shots still linked to that clip, by id', () => {
        expect(linkedShotsOf('clip-a', segs).map((s) => s.id)).toEqual(['s1', 's2']);
        expect(linkedShotsOf('clip-b', segs).map((s) => s.id)).toEqual(['s3']);
    });

    it('never returns an un-linked shot', () => {
        expect(linkedShotsOf('clip-a', segs).some((s) => s.id === 's4')).toBe(false);
    });

    it('is empty for a clip nothing points at (and for an empty id)', () => {
        expect(linkedShotsOf('clip-zzz', segs)).toEqual([]);
        expect(linkedShotsOf('', segs)).toEqual([]);
    });
});

describe('unlinkShots / linkShotToSound', () => {
    it('Unlink breaks the pair but keeps the source memory', () => {
        const [out] = unlinkShots([seg({ id: 's1' })]);
        expect(out.soundUnlinked).toBe(true);
        expect(out.source.clipId).toBe('clip-a');   // the memory stays
        expect(isSoundLinked(out)).toBe(false);     // but Delete no longer follows it
    });

    it('Link points the shot at the clip and re-pairs it', () => {
        const shot = seg({ id: 's1', source: { kind: 'words' }, soundUnlinked: true });
        const out = linkShotToSound(shot, { clipId: 'clip-z', assetId: 'a-z', sourceIn: 2.5 });
        expect(out.source).toEqual({ kind: 'sound', clipId: 'clip-z', assetId: 'a-z', sourceIn: 2.5 });
        expect(out.soundUnlinked).toBe(false);
        expect(isSoundLinked(out)).toBe(true);
    });

    it('Link keeps everything else the director set (prompt, model, keys)', () => {
        const shot = seg({ id: 's1', prompt: 'a horse gallops', modelPick: 'fal|x', firstKey: 'k1' });
        const out = linkShotToSound(shot, { clipId: 'clip-z' });
        expect(out.prompt).toBe('a horse gallops');
        expect(out.modelPick).toBe('fal|x');
        expect(out.firstKey).toBe('k1');
    });
});

describe('resolveShotDeletion — locked and still-making are skipped and REPORTED', () => {
    const segs: Segment[] = [
        seg({ id: 's1', trackId: 'V1' }),
        seg({ id: 's2', trackId: 'V2' }),
        seg({ id: 's3', trackId: 'V1', status: 'generating' }),
    ];

    it('deletes the plain shots', () => {
        const r = resolveShotDeletion(segs, ['s1', 's2']);
        expect(r.toDelete).toEqual(['s1', 's2']);
        expect(r.locked).toEqual([]);
        expect(r.generating).toEqual([]);
    });

    it('skips a box on a locked track (and says so)', () => {
        const r = resolveShotDeletion(segs, ['s1', 's2'], { isTrackLocked: (t) => t === 'V2' });
        expect(r.toDelete).toEqual(['s1']);
        expect(r.locked).toEqual(['s2']);
    });

    it('skips a shot that is still making (and says so)', () => {
        const r = resolveShotDeletion(segs, ['s1', 's3']);
        expect(r.toDelete).toEqual(['s1']);
        expect(r.generating).toEqual(['s3']);
    });

    it('ignores an id that is already gone', () => {
        const r = resolveShotDeletion(segs, ['s1', 'nope']);
        expect(r.toDelete).toEqual(['s1']);
    });
});

/* ── The shotUndo bookkeeping (segments are OUTSIDE the editor's undo stack) ──────────────
   useEditorKeyboard keeps { depth, pushed, segs }[]: `pushed` = the editor pushed its own
   undo step for that delete; `depth` = the editor undoStack length AFTER the delete. On
   Ctrl+Z the top entry is only used when the editor stack still has exactly that depth
   (any other step since = the entry is stale and must not resurrect the shots). */
describe('shot undo entry validity', () => {
    const valid = (e: { depth: number; pushed: boolean }, stackLen: number) =>
        e.pushed ? stackLen === e.depth : true;

    it('a delete that pushed a step is used only while the stack matches', () => {
        expect(valid({ depth: 3, pushed: true }, 3)).toBe(true);
        expect(valid({ depth: 3, pushed: true }, 4)).toBe(false);   // another step since → stale
    });

    it('a delete that pushed nothing is always usable (nothing moved the stack)', () => {
        expect(valid({ depth: 3, pushed: false }, 3)).toBe(true);
        expect(valid({ depth: 3, pushed: false }, 7)).toBe(true);
    });
});

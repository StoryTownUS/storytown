/* ═══════════════════════════════════════════════════════════════
   Sound on the canvas — the PURE core (owner spec: sound-cards.md, 2026-10-25)

   The decisions BOTH doors must agree on: what a timeline clip becomes as a
   card (same media + in/out, no copy), which menu row is the DEFAULT ("Add on
   new track" — never auto-replace), and where a returning version lands
   (same start, its own length, a NEW track + a loud collision warning).
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import {
    timecode, soundCardFromClip, sourceLabel, soundMenuActions, defaultSoundAction, placeNewSound,
} from '@/lib/muybridge-sound';
import { buildSoundNode, buildSoundNodeFromClip } from '@/components/vpb/muybridge-sound-card';

describe('timecode', () => {
    it('reads seconds as m:ss', () => {
        expect(timecode(0)).toBe('0:00');
        expect(timecode(12)).toBe('0:12');
        expect(timecode(75)).toBe('1:15');
        expect(timecode(-4)).toBe('0:00');
    });
});

describe('soundCardFromClip — same media, same in/out, no copy', () => {
    it('points at the SAME media key and carries the clip’s exact window', () => {
        const card = soundCardFromClip(
            { id: 'clip-1', trackId: 'trk-a', startTime: 12, duration: 3, trimStart: 4 },
            { mediaKey: 'music:proj:m1', audioUrl: 'blob:session', label: 'Intro sting' },
        );
        expect(card.mediaKey).toBe('music:proj:m1');       // not copied
        expect(card.duration).toBe(3);
        expect(card.sourceIn).toBe(4);
        expect(card.sourceOut).toBe(7);                    // in + length × speed(1)
        expect(card.sourceClipId).toBe('clip-1');          // linked BY ID
        expect(card.sourceTrackId).toBe('trk-a');
        expect(card.sourceStart).toBe(12);
    });

    it('scales the source window by the clip speed', () => {
        const card = soundCardFromClip(
            { id: 'c', startTime: 0, duration: 2, trimStart: 1, speed: 2 },
            { mediaKey: 'k' },
        );
        expect(card.sourceOut).toBe(5);                    // 1 + 2×2
    });

    it('REFUSES a clip with no durable key (never a blob-only card)', () => {
        expect(() => soundCardFromClip({ id: 'c', startTime: 0, duration: 3 }, { mediaKey: 'blob:xyz' }))
            .toThrow(/durable/i);
        expect(() => soundCardFromClip({ id: 'c', startTime: 0, duration: 3 }, {}))
            .toThrow(/durable/i);
    });
});

describe('sourceLabel — "from timeline · 0:12" / "Add at 0:12"', () => {
    it('names the timeline spot while the source clip exists', () => {
        expect(sourceLabel({ sourceClipId: 'c1', sourceStart: 12 }, true)).toBe('from timeline · 0:12');
    });
    it('falls back to "Add at" once the source clip is gone', () => {
        expect(sourceLabel({ sourceClipId: 'c1', sourceStart: 12 }, false)).toBe('Add at 0:12');
    });
    it('says nothing for a card that never came off the timeline', () => {
        expect(sourceLabel({ sourceClipId: null, sourceStart: null }, true)).toBeNull();
    });
});

describe('soundMenuActions — DEFAULT is ALWAYS "Add on new track"; Replace is deliberate only', () => {
    it('a timeline-sourced card offers Add-on-new-track FIRST and Replace second', () => {
        const rows = soundMenuActions({ sourceClipId: 'c1' });
        expect(rows.map((r) => r.action)).toEqual(['add-new-track', 'replace']);
        expect(rows[0].isDefault).toBe(true);
        expect(rows[1].isDefault).toBe(false);
        expect(defaultSoundAction({ sourceClipId: 'c1' })).toBe('add-new-track');
    });
    it('a Bin/import/AD sound (no source clip) only offers "Add to the timeline"', () => {
        const rows = soundMenuActions({ sourceClipId: null });
        expect(rows).toHaveLength(1);
        expect(rows[0].action).toBe('add');
        expect(rows[0].isDefault).toBe(true);
    });
});

describe('placeNewSound — same start, own length, new track, loud on collision', () => {
    it('keeps the start + its own length when nothing is in the way', () => {
        const plan = placeNewSound({ start: 12, duration: 3, existing: [{ id: 'x', start: 20, end: 24 }] });
        expect(plan.start).toBe(12);
        expect(plan.end).toBe(15);
        expect(plan.warning).toBeNull();
        expect(plan.collidesWith).toEqual([]);
    });
    it('warns (by id) when the piece would run into a neighbour — never clips silently', () => {
        const plan = placeNewSound({ start: 12, duration: 5, existing: [{ id: 'neighbour', start: 14, end: 18 }] });
        expect(plan.collidesWith).toEqual(['neighbour']);
        expect(plan.warning).toMatch(/runs into/i);
        expect(plan.end).toBe(17);                          // own length kept regardless
    });
});

describe('buildSoundNode — the ONE door’s node shape (no React Flow import)', () => {
    it('builds a soundNode with a unique id and the payload carried through', () => {
        const node = buildSoundNode(
            { label: 'Sting', mediaKey: 'k1', duration: 3, sourceIn: 0, sourceOut: 3 },
            { x: 10, y: 20 },
            { now: 1000, rand: 'ab' },
        );
        expect(node.type).toBe('soundNode');
        expect(node.id).toBe('sound-1000-ab');
        expect(node.position).toEqual({ x: 10, y: 20 });
        expect(node.data.mediaKey).toBe('k1');
        expect(node.data.duration).toBe(3);
    });

    it('buildSoundNodeFromClip goes through soundCardFromClip (identity by clip id)', () => {
        const node = buildSoundNodeFromClip(
            { id: 'clip-9', trackId: 't', startTime: 30, duration: 4, trimStart: 2 },
            { mediaKey: 'music:proj:x', label: 'Score' },
            { x: 0, y: 0 },
        );
        expect(node.data.sourceClipId).toBe('clip-9');
        expect(node.data.sourceStart).toBe(30);
    });
});

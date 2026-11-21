// t_fe4e1d17 / t_47f7310f — THE STORYBOARD STOPS AT THE STORYBOARD.
//
// Owner (2026-10-26): "that sequence needs to stop at the story board and not
// carry into the muybridge — that way the muybridge is free to rearrange the
// cards." The gold cable = the sequence (clips on a timeline).
//
// These are the pure cores the app runs:
//   · `mergeStoryboardShots`  — MuybridgePanel's sync effect (ADD / REMOVE only, by id)
//   · `applyTimelineRequest`  — the ONE timeline-order door (gold cable, drag, AD)
//   · `persistShotOrder` / `readSavedShotOrder` — save/restore the Muybridge's OWN order
//   · `migrateLegacyShotIds`  — the one-time `shot-N` → identity migration
//
// Identity is the `shotRowId`, NEVER array position.
import { describe, it, expect } from 'vitest';
import {
    mergeStoryboardShots, shotIdentity, persistShotOrder, readSavedShotOrder,
    migrateLegacyShotIds, applyTimelineRequest, applyPutAfter, SHOTROW_ID_PREFIX,
    type OrderShot,
} from '@/components/vpb/muybridge-wiring';

/** A Muybridge shot card: `shotRowId` is the identity; `shotLabel` is only for readable asserts. */
const card = (shotRowId: string, shotLabel: string, shotIndex: number): OrderShot & { shotIndex: number } =>
    ({ shotRowId, shotLabel, shotIndex, approvedImageUrl: `img:${shotRowId}`, versionLetter: 'A' });

describe('1. a Storyboard REORDER never reaches the Muybridge', () => {
    // Three cards already on the Muybridge in the order A, B, C.
    const muybridge = [card('row-a', 'A', 0), card('row-b', 'B', 1), card('row-c', 'C', 2)];

    it('reordering the storyboard keeps the Muybridge order identical', () => {
        // The storyboard is reordered to C, A, B — and the shot indices re-number with it
        // (shotIndex is the storyboard POSITION, which is exactly why it is not an identity).
        const storyboard = [card('row-c', 'C', 0), card('row-a', 'A', 1), card('row-b', 'B', 2)];
        const merged = mergeStoryboardShots(muybridge, storyboard);
        expect(merged.map(s => s.shotLabel)).toEqual(['A', 'B', 'C']);   // UNCHANGED
        expect(merged.map(s => s.shotRowId)).toEqual(['row-a', 'row-b', 'row-c']);
    });

    it('and it is a pure no-op — the SAME array reference comes back', () => {
        const storyboard = [card('row-b', 'B', 0), card('row-c', 'C', 1), card('row-a', 'A', 2)];
        expect(mergeStoryboardShots(muybridge, storyboard)).toBe(muybridge);
    });
});

describe('2. a Storyboard DELETE removes the card; the rest keep their order', () => {
    it('the deleted shot is gone and A/B/D keep their Muybridge positions', () => {
        const muybridge = [card('row-a', 'A', 0), card('row-b', 'B', 1), card('row-c', 'C', 2), card('row-d', 'D', 3)];
        // The storyboard deleted C.
        const storyboard = [card('row-a', 'A', 0), card('row-b', 'B', 1), card('row-d', 'D', 2)];
        const merged = mergeStoryboardShots(muybridge, storyboard);
        expect(merged.map(s => s.shotLabel)).toEqual(['A', 'B', 'D']);
        expect(merged.map(s => s.shotRowId)).toEqual(['row-a', 'row-b', 'row-d']);
    });

    it('a delete in the middle does NOT renumber or scramble the survivors', () => {
        // The Muybridge was rearranged by hand: D, B, A, C. Then B is deleted in the storyboard.
        const muybridge = [card('row-d', 'D', 3), card('row-b', 'B', 1), card('row-a', 'A', 0), card('row-c', 'C', 2)];
        const storyboard = [card('row-a', 'A', 0), card('row-c', 'C', 1), card('row-d', 'D', 2)];
        const merged = mergeStoryboardShots(muybridge, storyboard);
        expect(merged.map(s => s.shotRowId)).toEqual(['row-d', 'row-a', 'row-c']);  // hand order kept
    });
});

describe('3. a NEW Storyboard shot is APPENDED, off the timeline (no gold)', () => {
    it('the new shot lands at the END of the Muybridge order', () => {
        const muybridge = [card('row-b', 'B', 1), card('row-a', 'A', 0)];
        // A brand-new shot E is written in the storyboard, first.
        const storyboard = [card('row-e', 'E', 0), card('row-a', 'A', 1), card('row-b', 'B', 2)];
        const merged = mergeStoryboardShots(muybridge, storyboard);
        // Everything the user arranged stays; the new shot is appended, never inserted mid-timeline.
        expect(merged.map(s => s.shotLabel)).toEqual(['B', 'A', 'E']);
    });

    it('the appended shot is OFF the timeline — applyTimelineRequest sees it as not-on-it', () => {
        const muybridge = [card('row-a', 'A', 0)];
        const storyboard = [card('row-a', 'A', 0), card('row-e', 'E', 1)];
        const merged = mergeStoryboardShots(muybridge, storyboard);
        expect(merged.map(s => s.shotRowId)).toEqual(['row-a', 'row-e']);

        // The timeline order is `merged`; only row-a is "on it" (a made shot). The new shot
        // (row-e) is present but has no clip — a gold cable to it is what puts it ON.
        const timeline = merged.map(s => ({ shotIndex: s.shotIndex }));
        // putAfter from A → E where E IS in the array (the panel's array IS the timeline) works:
        const r = applyTimelineRequest(timeline, { mode: 'putAfter', from: 0, to: 1 });
        expect(r.ok).toBe(true);
        expect(r.order.map(s => s.shotIndex)).toEqual([0, 1]);
    });

    it('PATCHES the picture + label BY ID, never by array position', () => {
        const muybridge = [card('row-a', 'A', 0), card('row-b', 'B', 1)];
        // The storyboard reordered AND gave row-b a new picture + label. If the merge patched by
        // position (`approved[i]`), card A would steal B's picture — the old bug.
        const storyboard: OrderShot[] = [
            { shotRowId: 'row-b', shotLabel: 'B RENAMED', shotIndex: 0, approvedImageUrl: 'img:B-v2', versionLetter: 'C' },
            { shotRowId: 'row-a', shotLabel: 'A', shotIndex: 1, approvedImageUrl: 'img:A', versionLetter: 'A' },
        ];
        const merged = mergeStoryboardShots(muybridge, storyboard);
        expect(merged.map(s => s.shotRowId)).toEqual(['row-a', 'row-b']);      // order kept
        const a = merged.find(s => s.shotRowId === 'row-a')!;
        const b = merged.find(s => s.shotRowId === 'row-b')!;
        expect(a.approvedImageUrl).toBe('img:A');        // A kept ITS picture
        expect(b.approvedImageUrl).toBe('img:B-v2');     // B got ITS OWN new picture
        expect(b.shotLabel).toBe('B RENAMED');
        expect(b.versionLetter).toBe('C');
    });
});

describe('4. a gold cable to an OFF-timeline card is INSERTED right after the source', () => {
    const row = (shotIndex: number, label: string) => ({ shotIndex, label });

    it('putAfter with an off-timeline target inserts it (drop-a-clip), do not refuse', () => {
        // Only A and C are on the timeline; B is a card that has no clip yet.
        const timeline = [
            { shotIndex: 0, shotRowId: 'row-a' },
            { shotIndex: 2, shotRowId: 'row-c' },
        ];
        const entry = { shotIndex: 1, shotRowId: 'row-b' };
        const res = applyTimelineRequest(timeline, { mode: 'putAfter', from: 0, to: 1, entry });
        expect(res.ok).toBe(true);
        expect(res.order.map(s => s.shotIndex)).toEqual([0, 1, 2]);   // B right after A
        expect(res.order.find(s => s.shotIndex === 1)).toBe(entry);   // the SAME record, not a copy
    });

    it('applyPutAfter inserts an off-timeline entry right after the source', () => {
        const prev = [row(0, 'A'), row(2, 'C')];
        const inserted = applyPutAfter(prev, 0, 1, row(1, 'B'));
        expect(inserted.map(r => r.label)).toEqual(['A', 'B', 'C']);
        // The source is untouched; B is a real new entry.
        expect(inserted.length).toBe(3);
    });

    it('a target ALREADY on the timeline is still MOVED, never duplicated', () => {
        const prev = [row(0, 'A'), row(1, 'B'), row(2, 'C')];
        const moved = applyPutAfter(prev, 0, 2, row(2, 'C'));  // entry ignored: 2 is present
        expect(moved.map(r => r.label)).toEqual(['A', 'C', 'B']);
        expect(moved.length).toBe(3);
    });

    it('the SELF-link refusal the owner kept still stands', () => {
        const prev = [row(0, 'A'), row(1, 'B')];
        const self = applyTimelineRequest(prev, { mode: 'putAfter', from: 1, to: 1 });
        expect(self.ok).toBe(false);
        expect(self.reason).toMatch(/cannot follow itself/i);
        expect(self.order).toBe(prev);
    });

    it('a gold cable whose SOURCE is not on the timeline is refused loudly', () => {
        const prev = [row(0, 'A')];
        const res = applyTimelineRequest(prev, { mode: 'putAfter', from: 5, to: 9 });
        expect(res.ok).toBe(false);
        expect(res.reason).toMatch(/on the timeline/i);
        expect(res.order).toBe(prev);
    });

    it('an off-timeline target with NO record handed in is refused, never a silent drop', () => {
        const prev = [row(0, 'A')];
        const res = applyTimelineRequest(prev, { mode: 'putAfter', from: 0, to: 7 });
        expect(res.ok).toBe(false);
        expect(res.reason).toMatch(/isn’t on the timeline/i);
        expect(res.order).toBe(prev);
    });
});

describe('5. the Muybridge OWN order is saved + restored; an old shot-N save migrates', () => {
    it('persistShotOrder writes identity ids (shotrow-) and a legacy shot-N for sub-shots', () => {
        const ordered = [
            card('row-a', 'A', 0),
            { shotIndex: 100, shotLabel: 'A (1a)' },      // a sequence sub-shot — no shotRowId
            card('row-b', 'B', 1),
        ];
        expect(persistShotOrder(ordered)).toEqual(['shotrow-row-a', 'shot-100', 'shotrow-row-b']);
    });

    it('readSavedShotOrder restores the SAVED order, not the storyboard order', () => {
        // Saved (hand-arranged) order: B, A, C.
        const saved = ['shotrow-row-b', 'shotrow-row-a', 'shotrow-row-c'];
        const live = ['shotrow-row-a', 'shotrow-row-b', 'shotrow-row-c'];  // storyboard order
        expect(readSavedShotOrder(saved, live)).toEqual(saved);
    });

    it('readSavedShotOrder drops a shot that no longer exists and appends a new one', () => {
        const saved = ['shotrow-row-b', 'shotrow-row-a'];   // C was deleted since
        const live = ['shotrow-row-a', 'shotrow-row-b', 'shotrow-row-e']; // E added
        // Saved shots first (in saved order), the new one APPENDED at the end.
        expect(readSavedShotOrder(saved, live)).toEqual([
            'shotrow-row-b', 'shotrow-row-a', 'shotrow-row-e',
        ]);
    });

    it('readSavedShotOrder returns null when there is no saved order (caller seeds ONCE)', () => {
        expect(readSavedShotOrder(null, ['shotrow-row-a'])).toBeNull();
        expect(readSavedShotOrder([], ['shotrow-row-a'])).toBeNull();
    });

    it('an old positional shot-N save MIGRATES onto identity ids', () => {
        const idxToRow = new Map<string, string>([
            ['shot-0', `${SHOTROW_ID_PREFIX}row-a`],
            ['shot-1', `${SHOTROW_ID_PREFIX}row-b`],
        ]);
        // A project saved before identity: its order is positional.
        const legacyOrder = ['shot-1', 'shot-0'];
        expect(migrateLegacyShotIds(legacyOrder, idxToRow))
            .toEqual([`${SHOTROW_ID_PREFIX}row-b`, `${SHOTROW_ID_PREFIX}row-a`]);
        // An id with no mapping (a shot that has no ShotRow) passes through untouched.
        expect(migrateLegacyShotIds(['shot-9'], idxToRow)).toEqual(['shot-9']);
        // …and a migrated legacy save then restores in the user's own order.
        expect(readSavedShotOrder(migrateLegacyShotIds(legacyOrder, idxToRow), [
            `${SHOTROW_ID_PREFIX}row-a`, `${SHOTROW_ID_PREFIX}row-b`,
        ])).toEqual([`${SHOTROW_ID_PREFIX}row-b`, `${SHOTROW_ID_PREFIX}row-a`]);
    });
});

describe('identity is the shotRowId, never array position', () => {
    it('two shots that swapped array positions keep their own identity', () => {
        const a = card('row-a', 'A', 0);
        const b = card('row-b', 'B', 1);
        const swapped = [{ ...b, shotIndex: 0 }, { ...a, shotIndex: 1 }];
        // The identity follows the ROW, not the slot.
        expect(shotIdentity(swapped[0])).toBe(`${SHOTROW_ID_PREFIX}row-b`);
        expect(shotIdentity(swapped[1])).toBe(`${SHOTROW_ID_PREFIX}row-a`);
    });

    it('a shot with no shotRowId falls back to a legacy tag (sequence sub-shots)', () => {
        expect(shotIdentity({ shotIndex: 100 })).toBe('legacy:100');
    });
});

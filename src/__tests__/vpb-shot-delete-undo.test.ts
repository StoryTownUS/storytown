/**
 * Shot delete by hand → one Ctrl+Z brings it back (owner rule 2026-10-26).
 * Uses the REAL project store: the shot's id, scene, place and media key must all come back,
 * and its pictures must NOT be thrown away while the step can still be undone.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

const deleteMedia = vi.fn();
vi.mock('@/lib/media-store', async (orig) => ({ ...(await orig<object>()), deleteMedia }));

import { useProjectStore } from '@/stores/project-store';
import { snapshotDeletedShot, restoreDeletedShot } from '@/hooks/vpb-shot-delete-door';
import type { ShotRow } from '@/lib/schema';
import type { ShotImageState } from '@/lib/imageTypes';

const row = (id: string, order: number, extra: Partial<ShotRow> = {}): ShotRow =>
    ({ id, sceneId: 'sc1', order, action: id, characterIds: ['c1'], ...extra }) as unknown as ShotRow;

const picture = (id: string): ShotImageState => ({
    shotRowId: id, shotIndex: 1, status: 'generated',
    image: { url: 'url-v2', provider: 'fal', model: 'm', prompt: 'p' },
    imageHistory: [
        { url: 'url-v1', provider: 'fal', model: 'm', prompt: 'p' },
        { url: 'url-v2', provider: 'fal', model: 'm', prompt: 'p' },
    ],
    activeVersion: 1,
} as unknown as ShotImageState);

const orderOf = () => useProjectStore.getState().project!.shotRows
    .filter((r) => r.sceneId === 'sc1').sort((a, b) => a.order - b.order).map((r) => `${r.id}@${r.order}`);

beforeEach(() => {
    deleteMedia.mockClear();
    useProjectStore.setState({
        project: {
            id: 'p1', name: 'Klotho', scenes: [{ id: 'sc1', order: 0 }], bibleEntities: [], continuityBreaks: [], screenplay: [],
            shotRows: [row('a', 0), row('b', 1, { media: { imageRef: 'media:b-pic' } as never }), row('c', 2)],
        },
    } as never);
});

describe('shot delete → Ctrl+Z', () => {
    it('hand delete keeps the picture file (keepMedia) so Ctrl+Z can bring it back', async () => {
        useProjectStore.getState().deleteShotRow('b', { keepMedia: true });
        await new Promise((r) => setTimeout(r, 0));
        expect(deleteMedia).not.toHaveBeenCalled();
        expect(orderOf()).toEqual(['a@0', 'c@1']);
    });

    it('puts the shot back BETWEEN its neighbours with the same id, scene, order and media key', () => {
        const store = useProjectStore.getState();
        const snap = snapshotDeletedShot(store.project!.shotRows.find((r) => r.id === 'b')!, picture('b'));
        store.deleteShotRow('b', { keepMedia: true });
        const queued = new Map<string, ShotImageState>();
        expect(restoreDeletedShot(snap, useProjectStore.getState(), (id, st) => queued.set(id, st))).toBe(true);
        expect(orderOf()).toEqual(['a@0', 'b@1', 'c@2']);
        const back = useProjectStore.getState().project!.shotRows.find((r) => r.id === 'b')!;
        expect(back.media?.imageRef).toBe('media:b-pic');
        // all picture versions are handed over for the screen to pick up, by id — not by position
        expect(queued.get('b')?.imageHistory).toHaveLength(2);
        expect(queued.get('b')?.activeVersion).toBe(1);
    });

    it('the snapshot is a deep copy: later edits to the live shot do not change what Ctrl+Z brings back', () => {
        const live = useProjectStore.getState().project!.shotRows.find((r) => r.id === 'b')!;
        const snap = snapshotDeletedShot(live, picture('b'));
        (live.characterIds as string[]).push('c2');
        expect(snap.shotRow.characterIds).toEqual(['c1']);
    });

    it('refuses (returns false, changes nothing) if a shot with that id is already there', () => {
        const store = useProjectStore.getState();
        const snap = snapshotDeletedShot(store.project!.shotRows.find((r) => r.id === 'b')!, null);
        const queue = vi.fn();
        expect(restoreDeletedShot(snap, store, queue)).toBe(false);
        expect(queue).not.toHaveBeenCalled();
        expect(orderOf()).toEqual(['a@0', 'b@1', 'c@2']);
    });
});

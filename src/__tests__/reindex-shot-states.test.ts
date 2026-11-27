/* Muybridge gets its pictures from useShotPictureStates (shotRows order), while the bridge's shot list is in
   scene/shot order. reindexShotStates re-points each picture at its shot BY ID, never by array position. */
import { describe, it, expect, vi } from 'vitest';
vi.mock('@/hooks/use-scene-sync', () => ({ useSceneSync: () => ({}) }));
vi.mock('@/hooks/use-shot-sync', () => ({ useShotSync: () => ({}) }));
vi.mock('@/hooks/use-approved-shots', () => ({ useApprovedShots: () => ({}) }));
import { reindexShotStates } from '@/hooks/use-project-bridge';
import type { ShotImageState } from '@/lib/imageTypes';
import type { Shot } from '@/lib/types';

const st = (shotRowId: string, shotIndex: number) => ({ shotRowId, shotIndex, status: 'generated' }) as unknown as ShotImageState;
const shot = (shotId: string) => ({ shotId }) as unknown as Shot;

describe('reindexShotStates', () => {
    it('points each state at its shot by id and lists them in shot order', () => {
        const out = reindexShotStates([st('b', 0), st('a', 1), st('c', 2)], [shot('a'), shot('b'), shot('c')]);
        expect(out.map((s) => [s.shotRowId, s.shotIndex])).toEqual([['a', 0], ['b', 1], ['c', 2]]);
    });
    it('returns the same array when nothing moves (no downstream re-render)', () => {
        const states = [st('a', 0), st('b', 1)];
        expect(reindexShotStates(states, [shot('a'), shot('b')])).toBe(states);
    });
    it('keeps states whose shot is unknown at their index', () => {
        const out = reindexShotStates([st('x', 3), st('a', 1)], [shot('a')]);
        expect(out.find((s) => s.shotRowId === 'x')?.shotIndex).toBe(3);
        expect(out.find((s) => s.shotRowId === 'a')?.shotIndex).toBe(0);
    });
});

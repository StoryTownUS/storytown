/**
 * LOCK (live 2026-11-30): clicking / right-clicking a person in the 3D room did nothing. Two causes, both locked here:
 *  1. three.js picks Lines within 1 m of the ray, so camera outlines / frame lines always came first → figureUnder skips
 *     lines and CameraHelpers, and a person under the pointer beats a camera.
 *  2. a posed / scaled SkinnedMesh misses the ray → each mannequin carries an invisible "pick" column.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { figureUnder } from '@/lib/set3d/blocking-figures';

const hit = (o: Record<string, unknown>) => ({ object: { userData: {}, type: 'Mesh', ...o }, distance: 1 }) as never;

describe('3D room picking', () => {
    it('skips lines and camera helpers, prefers a person over a camera', () => {
        const hits = [
            hit({ isLine: true, type: 'LineSegments', userData: { kind: 'camera', id: 'c1' } }),
            hit({ type: 'CameraHelper' }),
            hit({ userData: { kind: 'camera', id: 'c1' } }),
            hit({ userData: { kind: 'person', id: 'p1' } }),
        ];
        expect(figureUnder(hits)).toEqual({ kind: 'person', id: 'p1' });
    });
    it('a solid camera alone is still picked; lines alone pick nothing', () => {
        expect(figureUnder([hit({ userData: { kind: 'camera', id: 'c2' } })])).toEqual({ kind: 'camera', id: 'c2' });
        expect(figureUnder([hit({ isLine: true, userData: { kind: 'person', id: 'p1' } })])).toBeNull();
    });
    it('each mannequin has an invisible pick column that never draws', () => {
        const src = readFileSync('src/lib/set3d/blocking-figures.ts', 'utf8');
        expect(src).toMatch(/pick\.name = 'pick'/);
        expect(src).toMatch(/colorWrite: false, depthWrite: false/);
    });
});

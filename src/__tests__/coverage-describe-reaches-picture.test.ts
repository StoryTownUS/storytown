/* t_7be5b70f: side words reach the picture even when no actor is placed (live case: Klotho First, setup 1A,
   "Establish INT. LARGE GLORIOUS SYMPHONY HALL"). One missing part (actor spots) must not throw away the real
   parts (camera sentence + described wall). Missing-data words still never go to the model (FIX 2). */

import { describe, expect, it } from 'vitest';
import { coverageForShot } from '@/lib/coverage/prompt-bridge';
import type { SceneCoverage } from '@/lib/coverage/model';
import type { ShotRow } from '@/lib/schema';

const NEON = 'a red brick wall with a glowing red neon sign';

function liveCase(opts: { northWords?: string; actors?: boolean; aim?: { x: number; y: number }; at?: { x: number; y: number } } = {}) {
    const at = opts.at ?? { x: 6, y: 9 };
    const cov: SceneCoverage = {
        sceneId: 'sc-1',
        floorPlan: {
            id: 'plan-sc-1',
            northDeg: 0,
            walls: [
                { id: 'wall-1', name: 'wall 1', a: { x: 0, y: 0 }, b: { x: 12, y: 0 }, description: opts.northWords ?? '' },
                { id: 'wall-2', name: 'wall 2', a: { x: 12, y: 0 }, b: { x: 12, y: 12 }, description: '' },
                { id: 'wall-3', name: 'wall 3', a: { x: 12, y: 12 }, b: { x: 0, y: 12 }, description: '' },
                { id: 'wall-4', name: 'wall 4', a: { x: 0, y: 12 }, b: { x: 0, y: 0 }, description: '' },
            ],
            actors: [],
        },
        setups: [{ id: 'setup-1', label: '', x: at.x, y: at.y, aim: opts.aim ?? { x: at.x, y: at.y - 4 }, subjectIds: [], lineIds: [], order: 0 }],
        actorPositions: opts.actors ? { 'ent-maestro': { id: 'ent-maestro', name: 'Maestro', x: 6, y: 4, facing: Math.PI / 2 } as never } : {},
        lines: [{ id: 'line-1', sceneId: 'sc-1', setupId: 'setup-1', start: { lineId: 'h1', offset: 0 }, end: { lineId: 'h1', offset: 10 }, status: 'planned', shotId: 'shot-1' } as never],
    } as SceneCoverage;
    const shotRows = [{ id: 'shot-1', sceneId: 'sc-1', shotFraming: 'WS', focalLength: '50mm', setupId: 'setup-f4a54398' } as unknown as ShotRow];
    return { coverage: { 'sc-1': cov }, bibleEntities: [{ id: 'ent-maestro', name: 'Maestro', type: 'character' }] as never, shotRows };
}

describe('Describe words reach the picture (t_7be5b70f)', () => {
    it('live case: described wall, no actor spots → the wall words go to the model, the missing words do not', () => {
        const r = coverageForShot(liveCase({ northWords: NEON }), 'shot-1')!;
        expect(r.promptText).toContain(NEON);
        expect(r.promptText).toMatch(/^Staging: Wide shot, 50 mm\. /);
        expect(r.promptText).not.toContain('No actor spots');
        expect(r.promptText).not.toContain('place the characters');
        expect(r.missingText).toContain('No actor spots');
        expect(r.missing).toContain('actor spots');
    });

    it('walls blank + no actors → nothing goes to the model (as before)', () => {
        const r = coverageForShot(liveCase(), 'shot-1')!;
        expect(r.promptText).toBe('');
        expect(r.missingText).toContain('No actor spots');
    });

    it('a described wall NOT in view is not sent (only what the camera sees)', () => {
        // camera looks south: wall 3 behind the subject, the North wall is behind the camera
        const r = coverageForShot(liveCase({ northWords: NEON, aim: { x: 6, y: 11 }, at: { x: 6, y: 3 } }), 'shot-1')!;
        expect(r.promptText).toBe('');
    });

    it('all placed → exactly the old full staging (no change)', () => {
        const r = coverageForShot(liveCase({ northWords: NEON, actors: true }), 'shot-1')!;
        expect(r.missingText).toBe('');
        expect(r.promptText.startsWith('Staging: ')).toBe(true);
        expect(r.promptText).toContain(NEON);
    });

    it('the live aim (2 cm from the camera) still gives a direction: same words as a long aim the same way', () => {
        const at = { x: 5.978, y: 5.558 };
        const near = coverageForShot(liveCase({ northWords: NEON, at, aim: { x: 5.962, y: 5.542 } }), 'shot-1')!;
        const far = coverageForShot(liveCase({ northWords: NEON, at, aim: { x: at.x - 4, y: at.y - 4 } }), 'shot-1')!;
        expect(near.promptText).toBe(far.promptText);
    });

    it('same input → same answer', () => {
        expect(coverageForShot(liveCase({ northWords: NEON }), 'shot-1')).toEqual(coverageForShot(liveCase({ northWords: NEON }), 'shot-1'));
    });
});

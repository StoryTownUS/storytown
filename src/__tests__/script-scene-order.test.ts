/* t_4f2f05b1 — storyboard uses the shot list's scenes (script order, same numbers).
   Run: npx vitest run src/__tests__/script-scene-order.test.ts */

import { describe, it, expect } from 'vitest';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { Scene } from '@/lib/schema';
import { scriptSceneOrder } from '@/lib/script-scene-order';

const L = (id: string, type: ScreenplayLine['type'], text: string): ScreenplayLine => ({ id, type, text });

function makeScene(partial: Partial<Scene> & { id: string; heading: string }): Scene {
    return {
        id: partial.id,
        heading: partial.heading,
        location: partial.location ?? '',
        timeOfDay: partial.timeOfDay ?? '',
        characterIds: partial.characterIds ?? [],
        order: partial.order ?? 0,
        revision: partial.revision ?? 0,
        ...(partial.storyboardOnly ? { storyboardOnly: true } : {}),
    } as Scene;
}

describe('scriptSceneOrder', () => {
    it('keeps headings without INT./EXT. — a montage and a "WITHIN THE PORTAL" scene are real scenes', () => {
        const lines = [
            L('h1', 'scene-heading', 'INT. CRT IMAGE - DAY'), L('a1', 'action', 'x'),
            L('h2', 'scene-heading', 'WITHIN THE BILLBOARD PORTAL'), L('a2', 'action', 'y'),
            L('h3', 'scene-heading', 'MONTAGE - THE EARTH CHANGES HANDS'), L('a3', 'action', 'z'),
        ];
        const scenes = [
            makeScene({ id: 'm', heading: 'MONTAGE - THE EARTH CHANGES HANDS', order: 0 }),
            makeScene({ id: 'w', heading: 'WITHIN THE BILLBOARD PORTAL', order: 1 }),
            makeScene({ id: 'c', heading: 'INT. CRT IMAGE - DAY', order: 2 }),
        ];
        const r = scriptSceneOrder(scenes, lines);
        expect(r.ordered.map((o) => `${o.number}:${o.scene.id}`)).toEqual(['1:c', '2:w', '3:m']);
        expect(r.orphans).toEqual([]);
    });

    it('matches project scenes to script headings in script order, case-insensitively', () => {
        const lines = [
            L('h1', 'scene-heading', 'INT. ROOM - DAY'),
            L('a1', 'action', 'Nous waits.'),
            L('h2', 'scene-heading', 'EXT. FIELD - DAY'),
            L('a2', 'action', 'Hermes runs.'),
        ];
        // project order deliberately reversed + different case, to prove we go by SCRIPT order
        const scenes = [
            makeScene({ id: 'sc-field', heading: 'ext. field - day', order: 0 }),
            makeScene({ id: 'sc-room', heading: 'INT. Room - Day', order: 1 }),
        ];
        const { ordered, orphans } = scriptSceneOrder(scenes, lines);
        expect(ordered.map((o) => [o.scene.id, o.number])).toEqual([
            ['sc-room', 1],
            ['sc-field', 2],
        ]);
        expect(orphans).toEqual([]);
    });

    it('duplicate headings are matched in order, each to a distinct project scene', () => {
        const lines = [
            L('h1', 'scene-heading', 'INT. CRT IMAGE - DAY'),
            L('h2', 'scene-heading', 'INT. CRT IMAGE - DAY'),
        ];
        const scenes = [
            makeScene({ id: 'sc-a', heading: 'INT. CRT IMAGE - DAY', order: 0 }),
            makeScene({ id: 'sc-b', heading: 'INT. CRT IMAGE - DAY', order: 1 }),
        ];
        const { ordered, orphans } = scriptSceneOrder(scenes, lines);
        expect(ordered.map((o) => o.scene.id)).toEqual(['sc-a', 'sc-b']);
        expect(ordered.map((o) => o.number)).toEqual([1, 2]);
        expect(orphans).toEqual([]);
    });

    it('project scenes with no matching script heading come back as orphans, in project order', () => {
        const lines = [
            L('h1', 'scene-heading', 'INT. CRT IMAGE - DAY'),
        ];
        const scenes = [
            makeScene({ id: 'sc-leftover-1', heading: 'INT. CRT IMAGE - TIMELESS', order: 0 }),
            makeScene({ id: 'sc-real', heading: 'INT. CRT IMAGE - DAY', order: 1 }),
            makeScene({ id: 'sc-leftover-2', heading: 'EXT. OPEN SPACE - TIMELESS', order: 2 }),
        ];
        const { ordered, orphans } = scriptSceneOrder(scenes, lines);
        expect(ordered.map((o) => [o.scene.id, o.number])).toEqual([['sc-real', 1]]);
        expect(orphans.map((s) => s.id)).toEqual(['sc-leftover-1', 'sc-leftover-2']);
    });

    it('an empty script sends every project scene to orphans', () => {
        const scenes = [
            makeScene({ id: 'sc-1', heading: 'INT. ROOM - DAY', order: 0 }),
            makeScene({ id: 'sc-2', heading: 'EXT. FIELD - DAY', order: 1 }),
        ];
        const { ordered, orphans } = scriptSceneOrder(scenes, []);
        expect(ordered).toEqual([]);
        expect(orphans.map((s) => s.id)).toEqual(['sc-1', 'sc-2']);
    });
});

describe('storyboard-only scenes (AD quick piece, 2026-10-15)', () => {
    it('a storyboard-only scene is a real scene, never an orphan, even with no script', () => {
        const scenes = [
            makeScene({ id: 'sc-quick', heading: 'AGENT COO — PARIS CAFÉ', order: 0, storyboardOnly: true }),
            makeScene({ id: 'sc-old', heading: 'INT. ROOM - DAY', order: 1 }),
        ];
        const { ordered, orphans } = scriptSceneOrder(scenes, []);
        expect(ordered.map((o) => o.scene.id)).toEqual(['sc-quick']);
        expect(orphans.map((s) => s.id)).toEqual(['sc-old']);
    });
});

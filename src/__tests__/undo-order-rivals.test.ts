import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { ALL_UNDO_SYSTEMS, rivalsOf, markUndoable, mayUndo } from '@/lib/undo/undo-order';

/* Every Ctrl+Z door must treat ALL other systems as rivals — a door with a hand-written short list
   undoes on the same press as the newer system (two undos on one Ctrl+Z). */
describe('undo order — every door sees every rival', () => {
    it('rivalsOf = all the others', () => {
        expect(rivalsOf('canvas').sort()).toEqual(ALL_UNDO_SYSTEMS.filter((s) => s !== 'canvas').sort());
    });
    it('a newer storyboard step blocks the canvas and timeline doors', () => {
        markUndoable('canvas'); markUndoable('storyboard');
        expect(mayUndo('canvas', rivalsOf('canvas'))).toBe(false);
        expect(mayUndo('timeline', rivalsOf('timeline'))).toBe(false);
        expect(mayUndo('storyboard', rivalsOf('storyboard'))).toBe(true);
    });
    it('no door passes a hand-written rival list', () => {
        for (const f of ['src/components/vpb/MuybridgeNodeGraph.tsx', 'src/vendor/ltx-editor/frontend/views/editor/useEditorKeyboard.ts', 'src/lib/undo/ad-step-undo.ts']) {
            const src = readFileSync(f, 'utf8');
            expect(src, f).not.toMatch(/mayUndo\('\w+',\s*\[/);
            expect(src, f).not.toMatch(/newestAmong\(\[/);
        }
    });
});

/**
 * Owner law (2026-10-26): "Ctrl+Z always needs to work … in a Bible".
 * A Bible card deleted BY HAND comes back with ONE Ctrl+Z, at its old place, on the same
 * shots/scenes, without wiping edits made since. The AD's delete stays the AD's own step.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { useProjectStore } from '@/stores/project-store';
import * as bibleActions from '@/lib/bible-actions';
import { undoLastBibleDelete, hasBibleStep, handleBibleUndoKey, __resetBibleUndo } from '@/lib/undo/bible-undo';
import { beginADStep, endADStep, handleADUndoKey, __resetADSteps } from '@/lib/undo/ad-step-undo';
import { markUndoable, newestAmong, ALL_UNDO_SYSTEMS, __resetUndoOrder } from '@/lib/undo/undo-order';

const ps = () => useProjectStore.getState();
const key = () => ({ ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, key: 'z', target: null, preventDefault() {}, stopImmediatePropagation() {} }) as unknown as KeyboardEvent;

function seed() {
    ps().newProject('Bible undo');
    const sceneId = ps().addScene('INT. LIGHTHOUSE - NIGHT').id;
    const shot = ps().addShotRow(sceneId, 'Keeper climbs');
    ps().addBibleEntity('character', 'Keeper', '', { id: 'c-keeper' });
    ps().addBibleEntity('character', 'Girl', '', { id: 'c-girl' });
    ps().restoreProjectFields({
        shotRows: ps().project!.shotRows.map((r) => (r.id === shot.id ? { ...r, characterIds: ['c-keeper'] } : r)),
    } as never);
    return { sceneId, shotId: shot.id };
}

describe('Bible card deleted by hand → one Ctrl+Z brings it back', () => {
    beforeEach(() => { __resetBibleUndo(); __resetADSteps(); __resetUndoOrder(); });

    it('comes back at its old place, on the same shot', () => {
        const { shotId } = seed();
        const before = ps().project!.bibleEntities.map((e) => e.id);
        bibleActions.removeCharacter('c-keeper');
        expect(ps().project!.bibleEntities.some((e) => e.id === 'c-keeper')).toBe(false);
        expect(ps().project!.shotRows.find((r) => r.id === shotId)!.characterIds).not.toContain('c-keeper');
        expect(newestAmong(ALL_UNDO_SYSTEMS)).toBe('bible');
        const r = undoLastBibleDelete();
        expect(r).toEqual({ ok: true, message: 'Brought back the character card "Keeper".' });
        expect(ps().project!.bibleEntities.map((e) => e.id)).toEqual(before);
        expect(ps().project!.shotRows.find((r2) => r2.id === shotId)!.characterIds).toContain('c-keeper');
    });

    it('edits made after the delete are kept (targeted restore, not a rollback)', () => {
        const { shotId } = seed();
        bibleActions.removeCharacter('c-keeper');
        ps().updateBibleEntity('c-girl', { name: 'Girl (renamed later)' });
        undoLastBibleDelete();
        expect(ps().project!.bibleEntities.find((e) => e.id === 'c-girl')!.name).toBe('Girl (renamed later)');
        expect(ps().project!.shotRows.find((r) => r.id === shotId)!.characterIds).toContain('c-keeper');
    });

    it('Ctrl+Z goes to the Bible only when its delete is the newest step', () => {
        seed();
        bibleActions.removeCharacter('c-keeper');
        markUndoable('timeline'); // a newer timeline step
        expect(handleBibleUndoKey(key(), () => {})).toBe(false);
        __resetUndoOrder(); markUndoable('bible');
        expect(handleBibleUndoKey(key(), () => {})).toBe(true);
        expect(ps().project!.bibleEntities.some((e) => e.id === 'c-keeper')).toBe(true);
    });

    it('a delete inside an AD step is the AD\'s own undo — no second Bible step (one press, not two)', () => {
        seed();
        beginADStep('Delete Bible card');
        bibleActions.removeCharacter('c-keeper');
        endADStep();
        expect(hasBibleStep()).toBe(false);
        expect(newestAmong(ALL_UNDO_SYSTEMS)).toBe('ad');
        expect(handleBibleUndoKey(key(), () => {})).toBe(false);
        expect(handleADUndoKey(key(), () => {})).toBe(true);
        expect(ps().project!.bibleEntities.some((e) => e.id === 'c-keeper')).toBe(true);
    });

    it('the Write tab × asks with the red "Remove" box first', () => {
        const src = readFileSync('src/components/screenplay/NavigatorPanel.tsx', 'utf8');
        expect(src).toMatch(/askConfirm\(\{ message: `Remove \$\{nameOf\(e\.id\) \|\| 'this entry'\} from the Story Bible\? Ctrl\+Z brings it back\.`, okLabel: 'Remove', danger: true \}\)/);
        expect(src).not.toMatch(/const removeChar = bibleActions\.removeCharacter;/);
    });
});

describe('automatic tidy-up makes no Ctrl+Z step', () => {
    it('removeCharacter(id, {undoable:false}) records nothing (script re-read clean-up)', () => {
        __resetBibleUndo();
        useProjectStore.getState().newProject('tidy');
        useProjectStore.getState().addBibleEntity('character', 'Ghost', '', { id: 'c-ghost' });
        bibleActions.removeCharacter('c-ghost', { undoable: false });
        expect(useProjectStore.getState().project!.bibleEntities.some((e) => e.id === 'c-ghost')).toBe(false);
        expect(hasBibleStep()).toBe(false);
    });
});

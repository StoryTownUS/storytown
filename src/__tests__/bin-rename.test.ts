/**
 * Bin item Rename (t_421893dc, unblocks AD-F9 #41): ONE function `renameBinAsset(id, name)` —
 * by id, trimmed, loud on an empty name / unknown id, written via updateBinAsset, ONE Ctrl+Z
 * puts the old name back. The Bin's doors (context menu, double-click the name) call it too.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { useProjectStore } from '@/stores/project-store';
import { renameBinAsset } from '@/lib/bin-store';
import { undoLastBinRename, hasBinStep, handleBinUndoKey, __resetBinUndo } from '@/lib/undo/bin-undo';
import { beginADStep, endADStep, __resetADSteps } from '@/lib/undo/ad-step-undo';
import { newestAmong, ALL_UNDO_SYSTEMS, markUndoable, __resetUndoOrder } from '@/lib/undo/undo-order';
import type { BinAsset } from '@/lib/schema';

const ps = () => useProjectStore.getState();
const label = (id: string) => ps().project!.binAssets!.find((a) => a.id === id)!.label;
const key = () => ({ ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, key: 'z', target: null, preventDefault() {}, stopImmediatePropagation() {} }) as unknown as KeyboardEvent;

function seed() {
    ps().newProject('Bin rename');
    const mk = (id: string, l: string): BinAsset => ({ id, mediaKey: `gen:${id}`, type: 'gen', label: l, createdAt: Date.now() } as BinAsset);
    ps().addBinAsset(mk('ba-one', 'Old name'));
    ps().addBinAsset(mk('ba-two', 'Second'));
}

describe('renameBinAsset — one function, by id', () => {
    beforeEach(() => { __resetBinUndo(); __resetADSteps(); __resetUndoOrder(); seed(); });

    it('renames by id (trimmed) and one undo brings the old name back', () => {
        const r = renameBinAsset('ba-one', '  Hero wide  ');
        expect(r).toEqual({ id: 'ba-one', from: 'Old name', to: 'Hero wide', changed: true });
        expect(label('ba-one')).toBe('Hero wide');
        expect(label('ba-two')).toBe('Second');                 // identity by id: the other item is untouched
        expect(newestAmong(ALL_UNDO_SYSTEMS)).toBe('bin');
        const u = undoLastBinRename();
        expect(u.ok).toBe(true);
        expect(label('ba-one')).toBe('Old name');
        expect(hasBinStep()).toBe(false);
    });

    it('Ctrl+Z goes to the Bin when its rename is the newest step', () => {
        renameBinAsset('ba-one', 'Hero wide');
        const notes: string[] = [];
        expect(handleBinUndoKey(key(), (r) => notes.push(r.message))).toBe(true);
        expect(label('ba-one')).toBe('Old name');
        expect(notes[0]).toMatch(/back to "Old name"/);
    });

    it('Ctrl+Z is NOT taken when another system holds the newer step', () => {
        renameBinAsset('ba-one', 'Hero wide');
        markUndoable('canvas');
        expect(handleBinUndoKey(key(), () => {})).toBe(false);
        expect(label('ba-one')).toBe('Hero wide');
    });

    it('refuses an empty / blank name loudly and changes nothing', () => {
        expect(() => renameBinAsset('ba-one', '')).toThrow(/empty name/);
        expect(() => renameBinAsset('ba-one', '   ')).toThrow(/empty name/);
        expect(label('ba-one')).toBe('Old name');
        expect(hasBinStep()).toBe(false);
    });

    it('refuses an unknown id loudly', () => {
        expect(() => renameBinAsset('ba-nope', 'X')).toThrow(/no Bin item with id "ba-nope"/);
        expect(hasBinStep()).toBe(false);
    });

    it('the same name again writes nothing and records no undo step', () => {
        expect(renameBinAsset('ba-one', 'Old name').changed).toBe(false);
        expect(hasBinStep()).toBe(false);
    });

    it('undo refuses loudly when the item was renamed again since (never wipes a newer edit)', () => {
        renameBinAsset('ba-one', 'Hero wide');
        ps().updateBinAsset('ba-one', { label: 'Edited elsewhere' });
        const u = undoLastBinRename();
        expect(u.ok).toBe(false);
        expect(u.message).toMatch(/renamed again/);
        expect(label('ba-one')).toBe('Edited elsewhere');
    });

    it('undo says plainly when the item is gone', () => {
        renameBinAsset('ba-one', 'Hero wide');
        ps().removeBinAsset('ba-one');
        expect(undoLastBinRename()).toEqual({ ok: false, message: expect.stringMatching(/no longer in the Bin/) });
    });

    it('inside an AD step records NOTHING here (the AD move is the one Ctrl+Z)', () => {
        beginADStep('rename');
        renameBinAsset('ba-one', 'AD name');
        endADStep();
        expect(label('ba-one')).toBe('AD name');
        expect(hasBinStep()).toBe(false);
        expect(newestAmong(ALL_UNDO_SYSTEMS)).toBe('ad');
    });

    it('the Bin doors call the SAME function (no private rename copy in the UI)', () => {
        const dir = path.join(__dirname, '../components/vpb');
        const drawer = readFileSync(path.join(dir, 'BinDrawer.tsx'), 'utf8');
        expect(drawer).toMatch(/renameBinAsset\(asset\.id, name\)/);
        expect(drawer).toMatch(/onRename=\{startRename\}/);
        expect(drawer).not.toMatch(/updateBinAsset\([^)]*label/);
        const menu = readFileSync(path.join(dir, 'BinContextMenu.tsx'), 'utf8');
        expect(menu).toMatch(/Rename/);
    });
});

/**
 * 2026-11-10 (owner: "the crop should happen in the image tool") — Crop lives in the Image editor ONLY.
 *  1. Recook of a crop never builds a Crop card: the Bin opens the Image editor on Crop; the on-open sweep also takes
 *     `reframe-recook-*` cards and keeps their result picture as a normal picture card.
 *  2. The AD's addCanvasCard has no `reframe` kind; setCanvasCard won't write a tool card's crop box.
 *  3. Coverage's background "crop" says what it is (Make background view).
 *  4. An edit's result is named "Crop of <source>" / "Edit of <source>", on the card AND in the Bin.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sweepRetiredPictureTools, isRetiredPictureTool } from '@/components/vpb/retired-picture-tools';
import { editResultName, isCropRecipe } from '@/lib/bin-naming';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { registerCanvasCardDoors, type CanvasCardDoors } from '@/components/vpb/ltx/muybridge-handle';

const src = (...p: string[]) => readFileSync(join(__dirname, '..', ...p), 'utf8');
const at = { x: 10, y: 20 };

describe('the on-open sweep (retired-picture-tools)', () => {
    const pic = { id: 'import-1', type: 'importNode', position: at, data: { label: "Rosie's Diner — Take A", mediaKey: 'shot-img:1' } };
    it('takes a Recook-built card whatever its tool key, and keeps its result picture as a normal picture card', () => {
        const recook = { id: 'reframe-recook-123', type: 'reframeNode', position: at, data: { toolKey: 'edit', crop: {}, croppedMediaKey: 'reframe-crop:p:1' } };
        const { gone, keep } = sweepRetiredPictureTools([pic, recook], [{ source: 'import-1', target: 'reframe-recook-123', targetHandle: 'image-in' }]);
        expect(gone).toEqual(['reframe-recook-123']);
        expect(keep).toEqual([{ id: 'import-reframe-recook-123', type: 'importNode', position: at,
            data: { label: "Crop of Rosie's Diner — Take A", mediaKey: 'reframe-crop:p:1', imageUrl: null, mediaType: 'image' } }]);
    });
    it('never doubles a result that is already a card on the canvas; a card with no result adds nothing', () => {
        const crop = { id: 'reframe-9', type: 'reframeNode', position: at, data: { toolKey: 'crop', croppedMediaKey: 'shot-img:1' } };
        const bare = { id: 'reframe-recook-7', type: 'reframeNode', position: at, data: { toolKey: 'upscale' } };
        expect(sweepRetiredPictureTools([pic, crop, bare], [])).toEqual({ gone: ['reframe-9'], keep: [] }); // a Recooked Upscale card is a real tool card — it stays
    });
    it('leaves every live tool card alone (Edit, Upscale… share the reframe shell and carry crop data)', () => {
        expect(isRetiredPictureTool({ id: 'reframe-1', type: 'reframeNode', position: at, data: { toolKey: 'edit', crop: {} } })).toBe(false);
        expect(isRetiredPictureTool({ id: 'reframe-2', type: 'reframeNode', position: at, data: { toolKey: 'upscale', crop: {} } })).toBe(false);
        expect(isRetiredPictureTool({ id: 'reframe-recook-3', type: 'importNode', position: at, data: {} })).toBe(false);
        expect(isRetiredPictureTool({ id: 'reframe-4', type: 'reframeNode', position: at, data: { toolKey: 'variation' } })).toBe(true);
        expect(isRetiredPictureTool({ id: 'reframe-5', type: 'reframeNode', position: at, data: { crop: {} } })).toBe(true);
    });
    it('the canvas runs the sweep on open and adds the kept pictures', () => {
        const g = src('components', 'vpb', 'MuybridgeNodeGraph.tsx');
        const block = g.slice(g.indexOf('const pictureToolCleanupRan'), g.indexOf('GOLD = the timeline (Alejandro)'));
        expect(block).toContain('sweepRetiredPictureTools(nodesRef.current, edgesRef.current)');
        expect(block).toContain('...(keep as Node[])');
        expect(block).toContain('Removed ${gone.length} old Crop / Variation card');
    });
});

describe('Recook of a crop → the Image editor on Crop, no Crop card', () => {
    it('knows a crop recipe in every shape (old Crop card, cropOnCanvas, the editor)', () => {
        expect(isCropRecipe({ tool: 'crop', params: { aspectRatio: '16:9' } })).toBe(true);
        expect(isCropRecipe({ tool: 'edit', params: { mode: 'crop', imageUrl: 'x' } })).toBe(true);
        expect(isCropRecipe({ tool: 'edit', params: { app: 'storytown', tool: 'Crop', mode: 'crop', prompt: '' } })).toBe(true);
        expect(isCropRecipe({ tool: 'edit', params: { mode: 'describe' } })).toBe(false);
        expect(isCropRecipe(undefined)).toBe(false);
    });
    it('the Bin sends a crop recipe to the editor, opens the SOURCE picture on Crop, and lands the result as a card too', () => {
        const b = src('components', 'vpb', 'BinDrawer.tsx');
        expect(b).toContain('openInEditor: isImageRecipe(a.lineage.recipe.params) || isCropRecipe(a.lineage.recipe)');
        expect(b).toContain("setEditState({ asset: src, url, mode: 'crop', toCanvas: true })");
        expect(b).toMatch(/editState\.toCanvas[\s\S]{0,200}doors\.putBinAsset\(newId, \{ free: true \}\)/);
        expect(b).toContain("Can't recook this crop");                       // loud when the source is gone
    });
    it('the canvas Recook bridge never builds a reframe-recook Crop card', () => {
        const g = src('components', 'vpb', 'MuybridgeNodeGraph.tsx');
        const h = g.slice(g.indexOf("Listens for 'muybridge:recook'"), g.indexOf("window.addEventListener('muybridge:recook'"));
        expect(h).not.toContain('`reframe-recook-${');
        expect(h).toMatch(/isCropRecipe\([\s\S]{0,600}return;/);
        expect(h).toContain("freshCardId('reframe')");
    });
});

describe('the AD has no Crop / Reframe card door', () => {
    afterEach(() => registerCanvasCardDoors(null));
    it('addCanvasCard: no reframe kind; asking for one points to cropOnCanvas / cropPicture', async () => {
        const add = getADTool('addCanvasCard')!;
        expect((add.params.find((p) => p.id === 'kind') as { options: readonly string[] }).options).not.toContain('reframe');
        expect(add.params.find((p) => p.id === 'aspect')).toBeUndefined();
        for (const kind of ['reframe', 'crop']) {
            const r = await add.run({ kind });
            expect(r.ok).toBe(false);
            expect(r.message).toMatch(/cropOnCanvas[\s\S]*cropPicture/);
        }
    });
    it('setCanvasCard refuses a tool card (the reframe shell) instead of writing its crop box', async () => {
        const doors = { read: () => ({ id: 'reframe-1', type: 'reframeNode', data: { modifierKind: 'reframe', toolKey: 'edit' } }), set: () => ({ ok: true }) } as unknown as CanvasCardDoors;
        registerCanvasCardDoors(doors);
        const r = await getADTool('setCanvasCard')!.run({ cardId: 'reframe-1', text: 'x' });
        expect(r.ok).toBe(false);
        expect(r.message).toContain('setToolCard');
        expect(r.message).toContain('cropOnCanvas');
    });
});

describe('"Crop" says what it is', () => {
    it("Coverage's background button renders the 3D set — it is \"Make background view\", not a crop", () => {
        const s = src('components', 'coverage', 'BackgroundCropStrip.tsx');
        expect(s).toContain("'Make background view'");
        expect(s).not.toContain("'Crop background'");
    });
});

describe('an edit\'s result is named after its source', () => {
    it('"Crop of …" for a crop, "Edit of …" for anything else, never empty', () => {
        expect(editResultName("Rosie's Diner — Take A", { tool: 'Crop', mode: 'crop' })).toBe("Crop of Rosie's Diner — Take A");
        expect(editResultName('Sal.png', { mode: 'crop' })).toBe('Crop of Sal');
        expect(editResultName('Sal', { tool: 'Recreate', mode: 'recreate' })).toBe('Edit of Sal');
        expect(editResultName('  ', null)).toBe('Edit of picture');
    });
    it('the Edit card\'s result, a picture card\'s editor and the Bin\'s editor all use it (card AND Bin)', () => {
        const g = src('components', 'vpb', 'MuybridgeNodeGraph.tsx');
        const ready = g.slice(g.indexOf('Ready-result short-circuit'), g.indexOf('const result = await runMod.runModifier('));
        expect(ready).toContain('const label = editResultName(');
        expect(ready).not.toContain('binSlateName');
        expect(ready).toMatch(/putMediaToBin\(blob, \{\s*mediaKey,\s*type: 'reframe',\s*label,/);
        expect(ready).toContain('data: { label, imageUrl: readyObjUrl, mediaKey');
        expect(src('components', 'vpb', 'MuybridgeImportNode.tsx')).toContain('label: editResultName(label, meta?.recipe');
        expect(src('components', 'vpb', 'BinDrawer.tsx')).toContain('label: editResultName(src.label');
    });
});

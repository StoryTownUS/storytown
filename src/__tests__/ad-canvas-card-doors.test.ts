/**
 * AD-DOOR-1 — the canvas CARD doors. One action, two doors:
 *   • every tool goes through `getCanvasCardDoors()` (muybridge-handle.ts), which MuybridgeNodeGraph
 *     registers with its OWN handlers (handleAdd*, buildOn*Change, deleteNode, duplicateNode,
 *     handleGroupSelected, handleUngroup, placeBinAssetCard — pinned by the source check below);
 *   • no door (canvas closed) → a plain refusal, never a fake success;
 *   • values are checked against the REAL preset lists (modifier-presets.ts), and the door is never
 *     called with a value the card doesn't offer;
 *   • Delete asks first (destroys); setShotPrompt asks only when it would replace other words;
 *   • setShotSettings / setShotFormat refuse a greyed row with the panel's OWN words (greyedRowWhy).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AD_TOOLS, getADTool } from '@/lib/assistant-director/ad-tools';
import { AD_CANVAS_CARD_TOOLS } from '@/lib/assistant-director/ad-canvas-card-tools';
import { CONFIRMS, confirmChange } from '@/lib/assistant-director/ad-change-check';
import { registerCanvasCardDoors, registerCanvasConnector, type CanvasCardDoors } from '@/components/vpb/ltx/muybridge-handle';
import { EMOTIONS, FX_PRESETS, TRANSITION_PRESETS } from '@/components/vpb/modifier-presets';
import { checkCardValues, canvasCardKindOf } from '@/components/vpb/ltx/canvas-card-door';
import { greyedRowWhy, CAMERA_MOVES } from '@/lib/shot-choices';
import { useSegments } from '@/stores/segment-store';
import { useProjectStore } from '@/stores/project-store';
import type { Segment } from '@/lib/segments';

const KEYS = ['addCanvasCard', 'setCanvasCard', 'setShotPrompt', 'putOnCanvas', 'deleteCanvasCard',
    'duplicateCanvasCard', 'groupCanvasCards', 'ungroupCanvasCards', 'addStickyNote'];

/** A fake canvas: the door set, backed by a node list (what the real canvas's handlers would do). */
function fakeCanvas() {
    const nodes = new Map<string, { id: string; type?: string; data: Record<string, unknown> }>();
    let n = 0;
    const typeOf: Record<string, string> = { prompt: 'promptNode', sticky: 'stickyNote', emotion: 'emotionNode', fx: 'fxNode', transition: 'transitionNode', reframe: 'reframeNode', group: 'groupNode' };
    const doors: CanvasCardDoors = {
        add: vi.fn((kind, _at, write) => {
            const id = `${kind}-${++n}`;
            const { kind: _k, ...vals } = (write ?? {}) as Record<string, unknown>;
            nodes.set(id, { id, type: typeOf[kind], data: { modifierKind: kind, ...vals } });
            return { ok: true as const, cardId: id };
        }),
        set: vi.fn((cardId, write) => {
            const node = nodes.get(cardId);
            if (!node) return { ok: false as const, error: `There is no card ${cardId} on the canvas.` };
            const { kind: _k, ...vals } = write as Record<string, unknown>;
            Object.assign(node.data, vals);
            return { ok: true as const };
        }),
        remove: vi.fn((cardId) => { nodes.delete(cardId); return { ok: true as const }; }),
        duplicate: vi.fn((cardId) => {
            const src = nodes.get(cardId);
            if (!src) return { ok: false as const, error: `There is no card ${cardId} on the canvas.` };
            const id = `${cardId}-copy`;
            nodes.set(id, { ...src, id, data: { ...src.data } });
            return { ok: true as const, cardId: id };
        }),
        group: vi.fn((ids, label) => {
            const id = `group-${++n}`;
            nodes.set(id, { id, type: 'groupNode', data: { label: label ?? '', childNodeIds: ids } });
            return { ok: true as const, cardId: id };
        }),
        ungroup: vi.fn((id) => { nodes.delete(id); return { ok: true as const }; }),
        putBinAsset: vi.fn((assetId) => {
            const id = `import-${++n}`;
            nodes.set(id, { id, type: 'importNode', data: { label: `Bin ${assetId}` } });
            return { ok: true as const, cardId: id };
        }),
        read: (id) => nodes.get(id) ?? null,
    };
    return { doors, nodes };
}

const shot = (id: string, prompt: string): Segment => ({
    id, timelineId: 'tl-1', trackId: 'V1', start: 0, duration: 5, job: 'text-to-video',
    source: {}, prompt, modelPick: '', status: 'draft', createdAt: 0, updatedAt: 0,
} as Segment);

let canvas: ReturnType<typeof fakeCanvas>;
beforeEach(() => { canvas = fakeCanvas(); registerCanvasCardDoors(canvas.doors); });
afterEach(() => { registerCanvasCardDoors(null); registerCanvasConnector(null); });

describe('registry', () => {
    it('the nine tools sit just before the 17 timeline edit tools (AD-DOOR-2), in this order (cache order), area muybridge', () => {
        expect(AD_TOOLS.slice(-134, -125).map((t) => t.key)).toEqual(KEYS); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); coat-versions +1 2026-11-26 (setBiblePictureVersion); leftovers-ad +1 2026-11-26 (keepShotTake); muybridge-playhead +1 2026-11-26 (setPlayhead); bible-page +4 2026-11-26 (renameBibleCard, setPersonOnScreen, setLocationDetails, setLookRows); coverage-page +4 2026-11-25 (askCinematographer, useCinematographerPicks, removeGroupArea, removeGroupWalk); storyboard-doors-3 +5 2026-11-25; F-9 +switchTimeline 2026-11-24; Finish the film +finishFilm 2026-11-23; AD-FIX F2 +2 (listLineReads, setApproval); S24 +5 voice / line-read tools; Step 3 +11 technical-script tools; Step 2 readScriptAgain +1; gpu-smoke-fixes-2 saveProjectToCloud +1; gpu-activity cancelGpuJob +1; gpu-test-holes lookAtPicture +1; ad-takes-drawer showTakesDrawer +1; ; muybridge-holes deleteBinItem +1 (openSettings removed by owner); AD-DOOR-3 +10 ; Job 1 Bible-on-canvas +2 ; Job 2 pickLocationRoom +1 ; Job 3 Coverage & Blocking +2 ; Job 4 attachCoverageToScene +1 ; clip-move moveClips +1 ; clip-relink relinkShotClip +1 // canvas doors appended readCanvas + cropOnCanvas + exportShotAudio (+3) ; LTX citizens +2 listGpuTools / checkClipTakes ; Training Studio +4 ; Make box p2 +2 (fillMakeBox, readMakeBox) ; Training captionTrainingClips +1 ; Project LoRAs +3; Long trainings +continueTraining 2026-11-19; rehearsal-5 +1 2026-11-28 (setClipOn); set-viewer +2 2026-11-29 (openLocationSet, takeSetPicture); previs-1 +1 2026-11-30 (setPersonAction)
        expect(AD_CANVAS_CARD_TOOLS.map((t) => t.key)).toEqual(KEYS);
        for (const k of KEYS) {
            expect(AD_TOOLS.filter((t) => t.key === k)).toHaveLength(1);
            expect(getADTool(k)?.area).toBe('muybridge');
            expect(CONFIRMS[k], `${k} must be read back`).toBeTypeOf('function');
        }
    });
    it('enum lists are the REAL preset lists, never retyped', () => {
        const p = (key: string, id: string) => getADTool(key)!.params.find((x) => x.id === id) as { options?: readonly string[] };
        expect(p('addCanvasCard', 'emotion').options).toEqual(EMOTIONS.map((e) => e.id));
        expect(p('addCanvasCard', 'fx').options).toEqual(FX_PRESETS.map((e) => e.id));
        expect(p('setCanvasCard', 'transition').options).toEqual(TRANSITION_PRESETS.map((e) => e.id));
        expect(p('setCanvasCard', 'aspect')).toBeUndefined(); // 2026-11-10: no Crop / Reframe card door (crop = the Image editor)
        expect(p('setShotSettings', 'cameraMove').options).toEqual(CAMERA_MOVES.map(([v]) => v || 'none'));
    });
    it('Delete asks first; nothing else on the canvas asks', () => {
        canvas.doors.add('fx', {}, null);
        const ask = getADTool('deleteCanvasCard')!.destroys!({ cardId: 'fx-1' });
        expect(ask).toMatch(/^Delete the FX card/);
        expect(ask).toContain('Ctrl+Z');
        for (const k of ['addCanvasCard', 'setCanvasCard', 'putOnCanvas', 'duplicateCanvasCard', 'groupCanvasCards', 'ungroupCanvasCards', 'addStickyNote']) {
            expect(getADTool(k)!.destroys, k).toBeUndefined();
        }
    });
});

describe('canvas closed → a plain refusal, never a fake success', () => {
    it.each([
        ['addCanvasCard', { kind: 'prompt', text: 'rain' }],
        ['setCanvasCard', { cardId: 'prompt-1', text: 'rain' }],
        ['putOnCanvas', { binItemId: 'b1' }],
        ['deleteCanvasCard', { cardId: 'prompt-1' }],
        ['duplicateCanvasCard', { cardId: 'prompt-1' }],
        ['groupCanvasCards', { cardIds: 'a,b' }],
        ['ungroupCanvasCards', { groupId: 'group-1' }],
        ['addStickyNote', { text: 'note' }],
    ])('%s', async (key, args) => {
        registerCanvasCardDoors(null);
        const r = await getADTool(key)!.run(args);
        expect(r.ok).toBe(false);
        expect(r.message).toContain('canvas isn\'t open');
    });
});

describe('addCanvasCard — the Add Node menu, already set', () => {
    it('an emotion card goes through the door with the checked write, and reports what the card shows', async () => {
        const r = await getADTool('addCanvasCard')!.run({ kind: 'emotion', emotion: 'Grief', intensity: 'Intense' });
        expect(r.ok).toBe(true);
        expect(canvas.doors.add).toHaveBeenCalledWith('emotion', {}, { kind: 'emotion', emotionId: 'grief', intensity: 2 });
        expect(r.message).toContain('Grief, Intense');
        expect((r.data as { cardId: string }).cardId).toBe('emotion-1');
    });
    it('a value the card does not offer is refused naming the real list; the door is never called', async () => {
        const r = await getADTool('addCanvasCard')!.run({ kind: 'emotion', emotion: 'smug' });
        expect(r.ok).toBe(false);
        expect(r.message).toContain('Grief (grief)');
        expect(canvas.doors.add).not.toHaveBeenCalled();
    });
    it('a field for another card is refused, not ignored', async () => {
        const r = await getADTool('addCanvasCard')!.run({ kind: 'fx', seconds: 2 });
        expect(r.ok).toBe(false);
        expect(r.message).toContain('FX card has no seconds');
    });
    it('an FX knob outside its range is refused with the real range', () => {
        const preset = FX_PRESETS.find((p) => p.params.length)!;
        const knob = preset.params[0];
        const c = checkCardValues('fx', { fx: preset.id, fxParams: { [knob.key]: knob.max + 1 } });
        expect(c.ok).toBe(false);
        if (!c.ok) expect(c.error).toContain(`${knob.min} to ${knob.max}`);
    });
    it('a transition starts from its own length; seconds wins', () => {
        const t = TRANSITION_PRESETS[1];
        expect(checkCardValues('transition', { transition: t.id })).toEqual({ ok: true, write: { kind: 'transition', transitionId: t.id, duration: t.defaultDuration } });
        expect(checkCardValues('transition', { transition: t.id, seconds: 3 })).toMatchObject({ ok: true, write: { duration: 3 } });
    });
    it('toShot on a prompt card cables it through the canvas\'s own connector', async () => {
        const connect = vi.fn(() => ({ ok: true as const, message: 'ok' }));
        registerCanvasConnector(connect as never);
        const r = await getADTool('addCanvasCard')!.run({ kind: 'prompt', text: 'rain on glass', toShot: 's1' });
        expect(connect).toHaveBeenCalledWith('prompt-1', 'segment-s1');
        expect(r.message).toContain('Cabled into shot s1');
    });
    it('toShot on an FX card says plainly it is not cabled (never faked)', async () => {
        const connect = vi.fn();
        registerCanvasConnector(connect as never);
        const r = await getADTool('addCanvasCard')!.run({ kind: 'fx', fx: 'noir', toShot: 's1' });
        expect(r.ok).toBe(true);
        expect(connect).not.toHaveBeenCalled();
        expect(r.message).toContain('isn\'t cabled to shots');
    });
});

describe('setCanvasCard — the card\'s own pickers', () => {
    it('keeps the emotion when only the intensity changes (like the intensity buttons)', async () => {
        canvas.doors.add('emotion', {}, { kind: 'emotion', emotionId: 'awe', intensity: 1 });
        const r = await getADTool('setCanvasCard')!.run({ cardId: 'emotion-1', intensity: 0 });
        expect(r.ok).toBe(true);
        expect(canvas.doors.set).toHaveBeenCalledWith('emotion-1', { kind: 'emotion', emotionId: 'awe', intensity: 0 });
        expect(r.message).toContain('Awe');
    });
    it('a missing card or a non-card is refused plainly', async () => {
        expect((await getADTool('setCanvasCard')!.run({ cardId: 'nope', text: 'x' })).message).toContain('no card nope');
        canvas.nodes.set('segment-s1', { id: 'segment-s1', type: 'segmentNode', data: {} });
        expect((await getADTool('setCanvasCard')!.run({ cardId: 'segment-s1', text: 'x' })).message).toContain('isn\'t a direction card');
    });
    it('a card switched kind from its header is read by its modifierKind', () => {
        expect(canvasCardKindOf({ type: 'promptNode', data: { modifierKind: 'fx' } })).toBe('fx');
    });
});

describe('card basics', () => {
    it('delete / duplicate / group / ungroup / sticky / Bin go through their doors', async () => {
        canvas.doors.add('prompt', {}, { kind: 'prompt', text: 'a' });
        canvas.doors.add('prompt', {}, { kind: 'prompt', text: 'b' });
        const dup = await getADTool('duplicateCanvasCard')!.run({ cardId: 'prompt-1' });
        expect(dup.ok).toBe(true); expect((dup.data as { cardId: string }).cardId).toBe('prompt-1-copy');
        expect((await getADTool('groupCanvasCards')!.run({ cardIds: 'prompt-1' })).message).toContain('at least two');
        const grp = await getADTool('groupCanvasCards')!.run({ cardIds: 'prompt-1, prompt-2', name: 'Rain' });
        expect(canvas.doors.group).toHaveBeenCalledWith(['prompt-1', 'prompt-2'], 'Rain');
        expect(grp.message).toContain('Grouped 2 cards');
        const gid = (grp.data as { groupId: string }).groupId;
        expect((await getADTool('ungroupCanvasCards')!.run({ groupId: gid })).ok).toBe(true);
        expect(canvas.doors.ungroup).toHaveBeenCalledWith(gid);
        expect((await getADTool('deleteCanvasCard')!.run({ cardId: 'prompt-2' })).ok).toBe(true);
        expect(canvas.doors.remove).toHaveBeenCalledWith('prompt-2');
        const note = await getADTool('addStickyNote')!.run({ text: 'check the eyeline' });
        expect(canvas.doors.add).toHaveBeenLastCalledWith('sticky', {}, { kind: 'sticky', text: 'check the eyeline' });
        expect(note.message).toContain('check the eyeline');
        const bin = await getADTool('putOnCanvas')!.run({ binItemId: 'b7', nearCardId: 'prompt-1' });
        expect(canvas.doors.putBinAsset).toHaveBeenCalledWith('b7', { nearNodeId: 'prompt-1', free: true });   // Job 4: on screen, never on a card (visibleSpot)
        expect(bin.ok).toBe(true);
    });
    it('half a spot is refused', async () => {
        expect((await getADTool('addStickyNote')!.run({ text: 'x', x: 10 })).message).toContain('both x and y');
    });
});

describe('the honesty read-back (by id, from the canvas)', () => {
    it('a claimed card that is not on the canvas fails loudly', async () => {
        const out = await confirmChange('addCanvasCard', { kind: 'prompt' }, { ok: true, message: 'Added.', data: { cardId: 'ghost', write: null } });
        expect(out.ok).toBe(false);
    }, 5000);
    it('a card that is there passes; a deleted card still there fails', async () => {
        canvas.doors.add('prompt', {}, { kind: 'prompt', text: 'a' });
        expect((await confirmChange('addCanvasCard', {}, { ok: true, message: 'Added.', data: { cardId: 'prompt-1', write: { kind: 'prompt', text: 'a' } } })).ok).toBe(true);
        expect((await confirmChange('deleteCanvasCard', { cardId: 'prompt-1' }, { ok: true, message: 'Deleted.' })).ok).toBe(false);
    }, 5000);
});

describe('setShotPrompt — the shot card\'s words box (free, no run)', () => {
    beforeEach(() => { useSegments.setState({ segments: [shot('s1', 'a quiet street')] }); });
    it('set / add write the same field; asks only when it would replace other words', async () => {
        const t = getADTool('setShotPrompt')!;
        expect(t.destroys!({ segmentId: 's1', words: 'a loud street' })).toContain('a quiet street');
        expect(t.destroys!({ segmentId: 's1', words: 'more', mode: 'add' })).toBeNull();
        const r = await t.run({ segmentId: 's1', words: 'at night', mode: 'add' });
        expect(r.ok).toBe(true);
        expect(useSegments.getState().segments[0].prompt).toBe('a quiet street at night');
        expect((await confirmChange('setShotPrompt', {}, r)).ok).toBe(true);
        expect((await t.run({ segmentId: 'zz', words: 'x' })).message).toContain('no shot "zz"');
    });
});

describe('setShotSettings / setShotFormat — greyed rows refuse in the panel\'s own words', () => {
    beforeEach(() => {
        useProjectStore.setState({ project: { id: 'p1', name: 'Klotho', binAssets: [] } } as never);
        useSegments.setState({ segments: [shot('s1', 'x')] });
    });
    it('no model that takes a seed / camera move / references / frame rate → the panel\'s sentences', async () => {
        const why = greyedRowWhy('This shot\'s model');
        const run = (args: Record<string, unknown>) => getADTool('setShotSettings')!.run({ segmentId: 's1', ...args });
        expect((await run({ seed: '42' })).message).toBe(`${why.seed}. Nothing changed.`);
        expect((await run({ negativePrompt: 'blur' })).message).toBe(`${why.negativePrompt}. Nothing changed.`);
        expect((await run({ cameraMove: 'dolly_in' })).message).toBe(`${why.cameraMove}. Nothing changed.`);
        expect((await run({ referencePictures: 'b1' })).message).toBe(`${why.referencePictures}. Nothing changed.`);
        const fr = await getADTool('setShotFormat')!.run({ segmentId: 's1', frameRate: '24' });
        expect(fr.message).toBe(`${why.frameRate}. Nothing changed.`);
        expect(useSegments.getState().segments[0].seed).toBeUndefined();
    });
    it('enhancePrompt is a plain on/off the shot keeps', async () => {
        const r = await getADTool('setShotSettings')!.run({ segmentId: 's1', enhancePrompt: 'on' });
        expect(r.ok).toBe(true);
        expect(useSegments.getState().segments[0].enhancePrompt).toBe(true);
    });
});

describe('ONE action, two doors — the canvas registers its OWN handlers', () => {
    const src = readFileSync(join(__dirname, '..', 'components', 'vpb', 'MuybridgeNodeGraph.tsx'), 'utf8');
    const block = src.slice(src.indexOf('registerCanvasCardDoors({'), src.indexOf('return () => registerCanvasCardDoors(null)'));
    it.each([
        'handleAddPrompt(', 'handleAddSticky(', 'handleAddEmotion(', 'handleAddFx(', 'handleAddTransition(', 'handleAddReframe(', 'handleAddGroup(',
        'buildOnTextChange()', 'buildOnEmotionChange()', 'buildOnFxChange()', 'buildOnTransitionChange()', 'buildOnCropChange()', 'buildOnLabelChange()',
        'deleteNode(', 'duplicateNode(', 'handleGroupSelected(', 'handleUngroup(', 'placeBinAssetCard(',
    ])('%s', (call) => { expect(block).toContain(call); });
    it('the Bin drop and the Add Prompt menu item share the handlers (Prompt takes an undo snapshot now)', () => {
        expect(src).toMatch(/getData\('application\/x-bin-asset'\)[\s\S]{0,1500}placeBinAssetCard\(/);
        const prompt = src.slice(src.indexOf('const handleAddPrompt = useCallback'), src.indexOf('const handleAddPrompt = useCallback') + 400);
        expect(prompt).toContain('takeSnapshot()');
        expect(src).not.toContain('window.confirm(');
    });
});

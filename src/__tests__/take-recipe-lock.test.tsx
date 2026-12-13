// @vitest-environment jsdom
/** LOCK — TAKE RECIPE (owner 2026-12-11: "from now on we always need to know who made it and the size").
 *  1. ONE gate: vendor `applyGeneratedTake` REQUIRES a TakeRecipe (image-recipe — ImageRecipe's own field names) and
 *     stamps it onto the take (take-label `withTakeRecipe`): Model = who made it, Made with = the card, width × height =
 *     the MEASURED pixels; a size the probe couldn't read lands with a loud "couldn't read the size" note.
 *  2. Every add-a-take door passes it (static scan): every applyGeneratedTake call carries a recipe with `modelName`,
 *     every addSegmentVersion call carries `madeBy`.
 *  3. An OLD take with no size / maker: the take row asks the filler; the fill is saved on THAT take (by file path);
 *     its maker is recovered from the shot's version record / the Bin item's recipe, else "maker not recorded".
 *  4. Header + row never blank; no faint dot before the size. */
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';

vi.mock('@/components/ui/confirm-host', () => ({ askConfirm: async () => false }));
import { withTakeRecipe, takeSizeWords, takeHeaderName, recoverTakeMaker, MAKER_NOT_RECORDED } from '@/components/vpb/ltx/take-label';
import { NO_PIXELS, measuredSize } from '@/lib/image-recipe';
import { recordTakeByPath } from '@/components/vpb/ltx/clip-length-check';
import * as A from '@ltx-editor/views/editor/editor-actions';
import { DEFAULT_LAYOUT } from '@ltx-editor/views/editor/video-editor-utils';
import { createInitialEditorState, type EditorState } from '@ltx-editor/views/editor/editor-state';
import { StoryTownTakeRow } from '@/components/vpb/ltx/StoryTownMenuItems';
import { registerTakeRecipeFiller } from '@/components/vpb/ltx/muybridge-handle';

const ROOT = path.resolve(__dirname, '../..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');
function srcFiles(dir: string): string[] {
    return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
        const p = `${dir}/${e.name}`;
        if (e.isDirectory()) return e.name === '__tests__' || e.name === 'node_modules' ? [] : srcFiles(p);
        return /\.(ts|tsx)$/.test(e.name) && !/\.test\./.test(e.name) ? [p] : [];
    });
}
/** The text of every call `name(...)` in a file (balanced parens). */
function calls(src: string, name: string): string[] {
    const out: string[] = [];
    const re = new RegExp(`\\b${name}\\(`, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(src))) {
        if (/function\s+$/.test(src.slice(Math.max(0, m.index - 12), m.index))) continue; // the declaration
        let depth = 0, i = m.index + name.length;
        for (; i < src.length; i++) { if (src[i] === '(') depth++; else if (src[i] === ')' && --depth === 0) break; }
        out.push(src.slice(m.index, i + 1));
    }
    return out;
}

describe('take-recipe-lock: the ONE gate stamps who made it + the measured size', () => {
    it('withTakeRecipe writes Model, Made with and the measured pixels; a row the door wrote wins', () => {
        const t = withTakeRecipe({ settings: {} }, { modelName: 'LTX 2.3 Quality', tool: 'Day to Night', size: '1472×624' });
        expect(t).toMatchObject({ width: 1472, height: 624, settings: { Model: 'LTX 2.3 Quality', 'Made with': 'Day to Night' } });
        expect(withTakeRecipe({ settings: { Model: 'Kling O3 4K Edit' } }, { modelName: 'Finish', size: '3840×2160' }).settings!.Model).toBe('Kling O3 4K Edit');
        expect(measuredSize({ width: 832, height: 1248 })).toBe('832×1248');
        expect(measuredSize({})).toBeNull();
    });

    it('a size the probe could not read lands LOUD on the take — never a silent blank; a sound take has no note', () => {
        const t = withTakeRecipe({}, { modelName: 'Wan 2.6', size: null });
        expect(takeSizeWords(t)).toBe("couldn't read the size");
        expect(takeSizeWords(withTakeRecipe({}, { modelName: 'ElevenLabs', size: NO_PIXELS }))).toBe('size unknown');
    });

    it('the vendor reducer applyGeneratedTake lands the take WITH its recipe', () => {
        const clip = { id: 'c', assetId: 'a', trackIndex: 0, startTime: 0, duration: 5, type: 'video', trimStart: 0, trimEnd: 0, speed: 1 };
        let s = createInitialEditorState({ assets: [{ id: 'a', type: 'video', path: 'p1', prompt: '', resolution: '', createdAt: 0, width: 1472, height: 624 }],
            timelines: [{ id: 't', name: 'T', createdAt: 0, subtitles: [], tracks: [{ id: 'v1', name: 'V1', muted: false, locked: false, sourcePatched: true, kind: 'video' }], clips: [clip] }] } as unknown as EditorState['editorModel'], { ...DEFAULT_LAYOUT });
        s = A.applyGeneratedTake(s, 'a', { path: 'p2', createdAt: 1 }, { modelName: 'Kling 3.0 Omni Edit', tool: 'Restyle', size: '1920×816' }, 'c');
        const take = s.editorModel.assets[0].takes![1];
        expect(take).toMatchObject({ width: 1920, height: 816, settings: { Model: 'Kling 3.0 Omni Edit', 'Made with': 'Restyle' } });
    });
});

describe('take-recipe-lock: every add-a-take door passes the recipe (static scan)', () => {
    const files = srcFiles('src').map((p) => [p, read(p)] as const);
    it('every applyGeneratedTake call carries a recipe with modelName + size', () => {
        const found = files.flatMap(([p, s]) => calls(s, 'applyGeneratedTake').map((c) => [p, c] as const));
        expect(found.length).toBeGreaterThanOrEqual(10);
        for (const [p, c] of found) {
            expect(c, `${p}: ${c.slice(0, 120)}`).toMatch(/modelName:|\{ \.\.\.made, size:/);
            expect(c, `${p}: ${c.slice(0, 120)}`).toMatch(/size:/);
        }
        // use-clip-ai's addTake (`...made`) — every caller names the maker
        const adds = calls(read('src/components/vpb/ltx/use-clip-ai.ts'), 'addTake').filter((c) => !/^addTake\(clip: TimelineClip/.test(c));
        expect(adds.length).toBe(3);
        for (const c of adds) expect(c).toMatch(/modelName:/);
    });
    it('every addSegmentVersion call names who made it (madeBy)', () => {
        const found = files.flatMap(([p, s]) => calls(s, 'addSegmentVersion').filter((c) => /\{\s*mediaKey/.test(c) && !/segmentId: string/.test(c)).map((c) => [p, c] as const));
        expect(found.length).toBeGreaterThanOrEqual(4);
        for (const [p, c] of found) expect(c, p).toMatch(/madeBy:/);
    });
    it('the gate type REQUIRES the recipe (tsc catches a door that forgets it)', () => {
        expect(read('src/vendor/ltx-editor/frontend/views/editor/editor-actions.ts')).toMatch(/export function applyGeneratedTake\(state: EditorState, assetId: string, take: AssetTake, recipe: TakeRecipe, clipId\?: string\)/);
        expect(read('src/lib/image-recipe.ts')).toMatch(/export interface TakeRecipe \{[\s\S]*?modelName: string;[\s\S]*?size: string \| null;/);
        // Change it: the take's maker = the model's NAME (never a `manifest|model` id) + the card's shown name
        expect(read('src/components/vpb/MuybridgeNodeGraph.tsx')).toMatch(/engine: \(await import\('\.\/change-card-facts'\)\)\.engineWords\(/);
        expect(read('src/components/vpb/land-change-output.ts')).toMatch(/madeBy: a\.shot!\.engine, card: a\.tool\.label/);
    });
});

describe('take-recipe-lock: an OLD take gets its size measured + maker recovered, once, saved on it', () => {
    it('recordTakeByPath saves onto THAT take (by its file), the others untouched', () => {
        const asset = { id: 'a', takes: [{ path: 'p1', createdAt: 0 }, { path: 'p2', createdAt: 1 }] };
        const st = { editorModel: { assets: [asset], timelines: [{ clips: [{ id: 'c', asset }] }] } } as unknown as EditorState;
        const next = recordTakeByPath(st, 'a', 'p2', (t) => withTakeRecipe(t, { modelName: 'Kling 4.0', size: '1280×720' }));
        expect(next.editorModel.assets[0].takes![1]).toMatchObject({ width: 1280, height: 720, settings: { Model: 'Kling 4.0' } });
        expect(next.editorModel.assets[0].takes![0]).toEqual({ path: 'p1', createdAt: 0 });
        expect(next.editorModel.timelines[0].clips[0].asset!.takes![1].width).toBe(1280);
    });

    it('the maker comes from the shot version record (an old id said by name), else the Bin recipe, else "maker not recorded"', () => {
        const versions = [{ mediaKey: 'k-orig', madeBy: 'original', takeIndex: 0 }, { mediaKey: 'k1', madeBy: 'Seedance 2.5', takeIndex: 1 }];
        expect(recoverTakeMaker('k1', 1, ['k-orig', 'k1'], versions, [])?.model).toBe('Seedance 2.5');
        expect(recoverTakeMaker('k-orig', 0, ['k-orig', 'k1'], versions, [])).toBeUndefined();
        const bin = [{ id: 'b', mediaKey: 'k2', createdAt: 0, lineage: { recipe: { tool: 't', engine: 'x', timestamp: 0, params: { modelName: 'Luma Ray 2' } } } }];
        expect(recoverTakeMaker('k2', 2, ['k-orig', 'k1', 'k2'], [], bin as never)?.model).toBe('Luma Ray 2');
        expect(recoverTakeMaker('nope', 1, ['nope'], versions, bin as never)).toBeUndefined();
        expect(takeHeaderName(2, { settings: {} })).toBe(MAKER_NOT_RECORDED);
    });

    it('the clip menu take row asks the filler for a take missing size / maker — and shows no faint dot', () => {
        const filler = vi.fn(async () => {});
        registerTakeRecipeFiller(filler);
        const asset = { id: 'as1', type: 'video', prompt: 'p', path: '/x.mp4', takes: [{ path: 't1', width: 10, height: 10, settings: { Model: 'M', 'Maker found in': 'shot version record' } }, { path: 't2' }], activeTakeIndex: 1 };
        const el = document.createElement('div'); document.body.appendChild(el);
        const root = createRoot(el);
        act(() => { root.render(<StoryTownTakeRow contextClip={{ id: 'c1', takeIndex: 1 } as never} liveAsset={asset as never} handleClipTakeChange={() => {}} handleDeleteTake={() => {}} />); });
        expect(filler).toHaveBeenCalledWith('as1', 't2');
        expect(el.querySelector('[data-take-header]')!.textContent).toBe('Take · maker not recorded');
        expect(el.querySelector('[data-take-label] [aria-hidden]')).toBeNull();
        filler.mockClear();
        act(() => { root.render(<StoryTownTakeRow contextClip={{ id: 'c1', takeIndex: 0 } as never} liveAsset={asset as never} handleClipTakeChange={() => {}} handleDeleteTake={() => {}} />); });
        expect(filler).not.toHaveBeenCalled();
        act(() => root.unmount());
        registerTakeRecipeFiller(null);
    });
});

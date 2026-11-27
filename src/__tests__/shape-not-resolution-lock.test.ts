// @vitest-environment jsdom
/* LOCK — shape-not-resolution (owner GO 2026-11-25: "remove the whole film resolution … it's not real, it's a bad
   instruction baked into the whole project. What is important is the shape." + "show safety lines like we do on TV").
   Pins:
   1. no film resolution: the browser-wide output-target store is gone and nothing reads it (no 720p/1080p/4K menu);
   2. a picture call asks the picture model's TOP size from its own size list (Studio Bridge pixelOffers);
   3. a video run sends the shot's OWN size; unset → the engine's own default (first size its menu lists);
   4. the project shape is saved PER PROJECT (project.outputAspect), an older project takes the current value once;
   5. safe lines render only when the project's setting is on, and live on screen only (never in a saved picture). */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { existsSync, readFileSync, readdirSync, statSync } from 'fs';
import { join, relative } from 'path';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';

vi.mock('@/lib/studio-bridge/browser-truth', () => {
    const ctx = () => ({ keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-11-25' });
    return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});

import { pixelOffers } from '@/lib/studio-bridge/pixel-sizes';
import { topPictureTier, biblePictureSend } from '@/lib/resolution-floor';
import { defaultPictureResolution, filmPictureSize } from '@/lib/image-tools/picture-cell';
import { videoCell, makerDefaultSize, doorSizes } from '@/components/vpb/ltx/video-cell';
import { useProjectStore } from '@/stores/project-store';
import { useOutputAspect } from '@/stores/output-aspect-store';
import SafeLines, { safeLineBoxes, SAFE_ALSO_FOR } from '@/components/vpb/SafeLines';
import { SHOT_ASPECTS } from '@/lib/aspect-options';

const SRC = join(__dirname, '..');
const files = (d: string): string[] => readdirSync(d).flatMap((n) => {
    const p = join(d, n);
    if (statSync(p).isDirectory()) return n === '__tests__' || n === 'node_modules' ? [] : files(p);
    return /\.(ts|tsx)$/.test(n) ? [p] : [];
});
const read = (p: string) => readFileSync(join(SRC, p), 'utf8');
const NB2 = { providerId: 'fal-nano-banana', modelId: 'nano-banana-2', modelName: 'Nano Banana 2' };
const project = (id: string, extra: Record<string, unknown> = {}) => ({ id, name: id, scenes: [], shotRows: [], bibleEntities: [], ...extra }) as never;

describe('1 · no film resolution', () => {
    it('the output-target store is gone and nothing imports it or writes its key', () => {
        expect(existsSync(join(SRC, 'stores/output-target-store.ts'))).toBe(false);
        const hits = files(SRC).filter((f) => /output-target-store|useOutputTarget|localStorage\.setItem\(\s*['"]storytown-output-target/.test(readFileSync(f, 'utf8')));
        expect(hits.map((f) => relative(SRC, f))).toEqual([]);
    });
    it('the Film menus have no Resolution group and no 720P / 1080P / 4K labels', () => {
        for (const f of ['components/vpb/RenderSettings.tsx', 'components/vpb/FilmTopMenu.tsx']) {
            const s = read(f).split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
            expect(s, f).not.toMatch(/ResolutionSelect|setTarget|['"](720p|1080p|4k)['"]/);
            expect(s, f).not.toMatch(/>Resolution</);
        }
        expect(read('components/ImageEditLightbox.tsx')).not.toMatch(/aria-label="Output resolution"/);
    });
});

describe('2 · a picture call asks the model\'s TOP size (its own size list)', () => {
    it('every picture model with a size setting → its biggest listed tier; no setting → none invented', () => {
        for (const o of pixelOffers()) {
            const tiers = (['1K', '2K', '4K'] as const).filter((t) => o.settings.includes(t));
            if (!tiers.length) continue;
            expect(topPictureTier(o.manifestId, o.modelId), `${o.manifestId}|${o.modelId}`).toBe(tiers[tiers.length - 1]);
        }
        expect(topPictureTier('openai', 'gpt-image-2.6-sunburst')).toBeUndefined();
    });
    it('Storyboard / edits / Story Bible send that size', () => {
        expect(defaultPictureResolution(NB2)).toBe('4K');
        expect(filmPictureSize(NB2, '16:9').send).toEqual({ aspectRatio: '16:9', resolution: '4K' });
        expect(filmPictureSize(NB2, '16:9').text).toBe('5504×3072');
        expect(biblePictureSend('character', '4K')).toEqual({ aspectRatio: '3:4', resolution: '4K' });
        expect(read('app/api/bible-auto-roll/route.ts')).toMatch(/asked \?\? topPictureTier\(provider\.id, model\?\.id\)/);
        expect(read('lib/image-make.ts')).toMatch(/input\.resolution \?\? defaultPictureResolution\(engine\)/);
        expect(read('hooks/use-vpb-generation.ts')).toMatch(/= filmPictureSize\(chosenEngine, shotAspectRatio,/);
    });
});

describe('3 · a video run sends the shot\'s own size', () => {
    const LTX = 'fal-ltx|ltx-2-5-fast';
    it('asked 1080p → 1080p is sent; nothing asked → the engine\'s own first size (no film size)', async () => {
        const own = await videoCell({ job: 'text-to-video', want: LTX, seconds: 5, resolution: '1080p', aspect: '16:9' });
        if ('error' in own) throw new Error(own.error);
        expect(own.send.resolution).toBe('1080p');
        const unset = await videoCell({ job: 'text-to-video', want: LTX, seconds: 5, aspect: '16:9' });
        if ('error' in unset) throw new Error(unset.error);
        expect(makerDefaultSize('fal-ltx', 'ltx-2-5-fast')).toBe(doorSizes('fal-ltx', 'ltx-2-5-fast')[0]);
        expect(unset.send.resolution).toBe(makerDefaultSize('fal-ltx', 'ltx-2-5-fast'));
        expect(read('components/vpb/ltx/use-segment-runner.ts')).toMatch(/resolution: seg\.resolution \|\| makerDefaultSize\(/);
    });
});

describe('4 · the project shape is per project', () => {
    beforeEach(() => { useProjectStore.setState({ project: null } as never); });
    it('each project keeps its own shape; setAspect writes the open project', () => {
        useProjectStore.setState({ project: project('a', { outputAspect: '9:16' }) } as never);
        expect(useOutputAspect.getState().aspect).toBe('9:16');
        useOutputAspect.getState().setAspect('1:1');
        expect((useProjectStore.getState().project as unknown as { outputAspect: string }).outputAspect).toBe('1:1');
        useProjectStore.setState({ project: project('b', { outputAspect: '16:9' }) } as never);
        expect(useOutputAspect.getState().aspect).toBe('16:9');
        useProjectStore.setState({ project: project('a', { outputAspect: '1:1' }) } as never);
        expect(useOutputAspect.getState().aspect).toBe('1:1');
    });
    it('an older project (no shape yet) takes the current value once and keeps it', () => {
        useOutputAspect.setState({ aspect: '2.39:1' });
        useProjectStore.setState({ project: project('old') } as never);
        expect((useProjectStore.getState().project as unknown as { outputAspect: string }).outputAspect).toBe('2.39:1');
        expect(useOutputAspect.getState().aspect).toBe('2.39:1');
    });
});

describe('5 · safe lines: only when on, on screen only', () => {
    it('off (default) → nothing drawn; on → action 90 % + title 80 % + the ticked shapes', () => {
        (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
        const host = document.createElement('div');
        const root = createRoot(host);
        act(() => { useProjectStore.setState({ project: project('s') } as never); });
        act(() => { root.render(React.createElement(SafeLines, { aspect: '16/9' })); });
        expect(host.innerHTML).toBe('');
        act(() => { useProjectStore.setState({ project: project('s', { safeLines: { on: true, also: ['9:16'] } }) } as never); });
        const html = host.innerHTML;
        act(() => root.unmount());
        expect(html).toContain('data-safe-lines');
        expect(html).toContain('pointer-events: none');
        expect(html.match(/data-safe-box="/g)?.length).toBe(3);
        const boxes = safeLineBoxes('16:9', ['9:16']);
        expect(boxes.slice(0, 2).map((b) => [b.kind, b.width, b.height])).toEqual([['action', 90, 90], ['title', 80, 80]]);
        expect(boxes[2].height).toBe(100);
        expect(boxes[2].width).toBeCloseTo((9 / 16) / (16 / 9) * 100, 6);
        expect(safeLineBoxes('16:9', ['16:9']).length).toBe(2);   // the main shape is never an "also" frame
        expect([...SAFE_ALSO_FOR]).toEqual(SHOT_ASPECTS.map(a => a.v));   // shapes-menu 2026-11-25: the ONE shape list
    });
    it('the guides never reach a saved picture: no media/canvas code, mounted only on the two screens', () => {
        const s = read('components/vpb/SafeLines.tsx');
        expect(s).not.toMatch(/putMediaToBin|toDataURL|toBlob|getContext|canvas/i);
        const users = files(SRC).filter((f) => /from ['"](\.\/|@\/components\/vpb\/)SafeLines['"]/.test(readFileSync(f, 'utf8'))).map((f) => relative(SRC, f)).sort();
        expect(users).toEqual(['components/vpb/RenderSettings.tsx', 'components/vpb/VpbShotCard.tsx', 'vendor/ltx-editor/frontend/views/editor/ProgramMonitor.tsx']);
        expect(read('components/vpb/RenderSettings.tsx')).not.toMatch(/<SafeLines\b/);   // the menu only uses the shape list
    });
});

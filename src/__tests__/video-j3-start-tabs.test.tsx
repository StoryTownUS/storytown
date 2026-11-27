// @vitest-environment jsdom
/* LOCK — VIDEO-J3 (owner 2026-11-17): the Start from TABS. "the user needs to use one or the other so it needs to be a
   toggle or a selection like a secondary tab and only what's accessible for that tool is below — we should not have the
   same options for one or the other visible at all times." UI only — the J2/K2 sending rules are untouched.
   Renders the REAL SegmentSettings panel (jsdom, no paid call):
     1. unset → only the two tabs + ONE line; no Model menu; Make blocked
     2. First frame → the storyboard thumbnail; the Model list = only First frame engines (START_MODES); no references row
     3. Ingredients → the Bible thumbnails with names; the Model list = only Ingredients engines; no frames row
     4. a tab the engine lacks → "Pick a model for …", Make blocked, the engine unchanged in the store */
import 'fake-indexeddb/auto';
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/lib/studio-bridge/key-access', async (orig) => ({ ...(await orig<object>()), runGate: () => ({ allowed: true, truth: null, reason: '' }) }));
vi.mock('@/lib/capability-keys', async (orig) => ({ ...(await orig<object>()), userKeySet: () => new Set(['fal']) }));
vi.mock('@/lib/studio-bridge/browser-truth', () => {
    const ctx = () => ({ keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-11-17' });
    return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});

import { createProject, createScene, createShotRow, type BibleEntity, type TechLine } from '@/lib/schema';
import { MENU_MODELS } from '@/lib/menu-models';
import { plainModelName } from '@/lib/capability-map';
import { START_MODES } from '@/lib/studio-bridge/reference-images';
import { useSegments } from '@/stores/segment-store';
import { useProjectStore } from '@/stores/project-store';
import { saveProviderConfig } from '@/lib/providerStore';
import SegmentSettings from '@/components/vpb/SegmentSettings';
import type { Segment } from '@/lib/segments';
import { EditorStoreProvider, createEditorStore } from '@ltx-editor/views/editor/editor-store';
import { createInitialEditorState } from '@ltx-editor/views/editor/editor-state';
import { DEFAULT_LAYOUT } from '@ltx-editor/views/editor/video-editor-utils';
const editorStore = () => createEditorStore(createInitialEditorState({ assets: [], bins: {}, timelines: [], activeTimelineId: null } as never, { ...DEFAULT_LAYOUT }));

const ent = (id: string, name: string, type: BibleEntity['type'], pic: string) =>
    ({ id, type, name, description: '', shotIds: [], source: 'user', createdAt: 0, updatedAt: 0, media: { imageRef: pic } } as BibleEntity);

function project() {
    const p = createProject('Klotho');
    p.id = 'proj-j3';
    const sc = createScene('INT. CONCERT HALL - NIGHT', 0); sc.id = 'sc1';
    sc.techLines = [{ id: 'tl-1', kind: 'action', text: 'The CONDUCTOR raises the wand before the ORCHESTRA.', sourceLineIds: [], presence: { cond: 'present' } } as TechLine];
    p.scenes = [sc];
    p.bibleEntities = [ent('cond', 'CONDUCTOR', 'character', 'bible-img:cond'), ent('orch', 'ORCHESTRA', 'object', 'bible-img:orch'), ent('hall', 'Hall', 'location', 'bible-img:hall')];
    p.shotRows = [createShotRow('sc1', 0, 'x', { id: 'sr-1b', techLineIds: ['tl-1'], techLineId: 'tl-1', locationId: 'hall', media: { imageRef: 'shot-img:1b' } } as never)];
    return p;
}
const SEG = (over: Partial<Segment>): Segment => ({ id: 'seg-1b', timelineId: 'tl-1', trackId: 'V1', start: 0, duration: 5, job: 'image-to-video', source: { kind: 'words' },
    prompt: 'The conductor raises the wand.', shotRowId: 'sr-1b', firstKey: 'shot-img:1b', status: 'empty', createdAt: 0, updatedAt: 0, ...over } as Segment);

async function panel(over: Partial<Segment>) {
    useProjectStore.setState({ project: project() } as never);
    useSegments.setState({ projectId: 'proj-j3', segments: [SEG(over)] } as never);
    const host = document.createElement('div');
    document.body.appendChild(host);
    await act(async () => { createRoot(host).render(<EditorStoreProvider store={editorStore()}><SegmentSettings segmentId="seg-1b" /></EditorStoreProvider>); });
    return host;
}
const makeBtn = (c: HTMLElement) => c.querySelector('.seg-settings__foot .segment-card__btn--go') as HTMLButtonElement;
const tab = (c: HTMLElement, v: string) => c.querySelector(`.sf-tabs [data-v="${v}"]`) as HTMLButtonElement;
/** Opens the panel's Model menu and returns the engine names it lists. */
async function menuNames(c: HTMLElement): Promise<string[]> {
    await act(async () => { (c.querySelector('.seg-pick--model button') as HTMLButtonElement).click(); });
    return [...document.querySelectorAll('[role="listbox"] [role="option"]')].map((o) => (o.querySelector('.segment-card__model-name') ?? o).textContent ?? '');
}
const nameOf = (id: string) => plainModelName(MENU_MODELS.find((m) => `${m.manifestId}|${m.modelId}` === id)!);
const ENGINES = ['runway|gen4_turbo', 'higgsfield|higgsfield/cinema-studio/4.0', 'fal-kling-v4|kling-v4'];

beforeEach(() => {
    document.body.innerHTML = '';
    saveProviderConfig({ falKey: 'test-key' } as never);
});

describe('VIDEO-J3 lock — the Start from tabs', () => {
    it('1. unset: only the two tabs + one plain line; no Model menu, no settings; Make blocked', async () => {
        const c = await panel({ modelPick: 'fal-kling-v4|kling-v4' });
        expect([...c.querySelectorAll('.sf-tabs [role="tab"]')].map((b) => b.textContent)).toEqual(['First frame', 'Ingredients']);
        expect(c.querySelectorAll('.sf-tabs .is-on')).toHaveLength(0);
        expect(c.querySelector('[data-start-unpicked]')!.textContent).toBe('Pick First frame or Ingredients to make this shot');
        expect(c.querySelector('.seg-pick--model')).toBeNull();
        expect(c.querySelector('[data-plan-uses]')).toBeNull();
        expect([...c.querySelectorAll('.dv-row__k')].map((k) => k.textContent)).not.toContain('Duration');
        expect(c.querySelector('[data-shot-input]')).toBeNull();
        expect(makeBtn(c).disabled).toBe(true);
    });

    it('2. First frame: the storyboard thumbnail, a Model list of First frame engines only, no references / frames row', async () => {
        const c = await panel({ modelPick: 'fal-kling-v4|kling-v4', startFrom: 'first-frame' });
        expect(tab(c, 'first-frame').className).toBe('is-on');
        expect(c.querySelector('[data-start-pictures="first-frame"] [data-thumb-key="shot-img:1b"]')).not.toBeNull();
        expect(c.querySelector('[data-start-pictures="ingredients"]')).toBeNull();
        expect(c.querySelector('[data-shot-input="refs"]')).toBeNull();
        expect(c.querySelector('.dv-frames')).toBeNull();
        expect([...c.querySelectorAll('.dv-row__k')].map((k) => k.textContent)).toContain('Duration');
        const names = await menuNames(c);
        for (const id of ENGINES) expect(names.includes(nameOf(id)), id).toBe(!!START_MODES[id].firstFrame);
        expect(names).toContain(nameOf('runway|gen4_turbo'));
        expect(names).not.toContain(nameOf('higgsfield|higgsfield/cinema-studio/4.0'));
        expect(makeBtn(c).disabled).toBe(false);
    });

    it('3. Ingredients: the Bible thumbnails with names, a Model list of Ingredients engines only, no frames row', async () => {
        const c = await panel({ modelPick: 'fal-kling-v4|kling-v4', startFrom: 'ingredients' });
        expect(tab(c, 'ingredients').className).toBe('is-on');
        const pics = c.querySelector('[data-start-pictures="ingredients"]')!;
        expect([...pics.querySelectorAll('.sf-thumb__name')].map((n) => n.textContent).sort()).toEqual(['CONDUCTOR', 'Hall', 'ORCHESTRA']);
        expect(c.querySelector('[data-start-pictures="first-frame"]')).toBeNull();
        expect(c.querySelector('.dv-frames')).toBeNull();
        expect(c.querySelector('[data-shot-input]')).toBeNull();
        const names = await menuNames(c);
        for (const id of ENGINES) expect(names.includes(nameOf(id)), id).toBe(!!START_MODES[id].ingredients);
        expect(names).toContain(nameOf('higgsfield|higgsfield/cinema-studio/4.0'));
        expect(names).not.toContain(nameOf('runway|gen4_turbo'));
    });

    it('4. switching to a tab the engine lacks: "Pick a model for Ingredients", Make blocked, the engine unchanged', async () => {
        const c = await panel({ modelPick: 'runway|gen4_turbo', startFrom: 'first-frame' });
        expect(makeBtn(c).disabled).toBe(false);
        await act(async () => { tab(c, 'ingredients').click(); });
        const s = useSegments.getState().segments[0];
        expect(s.startFrom).toBe('ingredients');
        expect(s.modelPick).toBe('runway|gen4_turbo');
        expect(c.querySelector('[data-start-pick-model]')!.textContent).toBe('Pick a model for Ingredients');
        expect(c.querySelector('.seg-pick--model button')!.textContent).toMatch(/^Pick a model for Ingredients/);
        expect(c.querySelector('[data-plan-uses]')).toBeNull();
        expect(makeBtn(c).disabled).toBe(true);
        // back: the engine was never touched, so First frame is ready again
        await act(async () => { tab(c, 'first-frame').click(); });
        expect(useSegments.getState().segments[0].modelPick).toBe('runway|gen4_turbo');
        expect(makeBtn(c).disabled).toBe(false);
    });

    it('the tabs are real buttons with normal-size text, never greyed (the CSS + source shape)', () => {
        const css = readFileSync(join(__dirname, '../components/vpb/SegmentSettings.css'), 'utf8');
        expect(css).toMatch(/\.sf-tabs button \{[^}]*font-size: 13px/);
        const src = readFileSync(join(__dirname, '../components/vpb/ShotVideoPlanRows.tsx'), 'utf8');
        expect(src).not.toMatch(/sf-tabs[\s\S]{0,400}disabled=/);
    });
});

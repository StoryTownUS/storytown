// @vitest-environment jsdom
/* LOCK — VIDEO-J4 (owner 2026-11-18): the Start from tabs, polished (Klotho check 8, A5). UI only — the J2/K2 sending
   rules and the J3 tab logic are untouched. Renders the REAL SegmentSettings panel (jsdom, no paid call):
     1. the tabs are the first thing, above "This take" (a shot with a take)
     2. Bible thumbs = one even box, names in body text that wrap (no ellipsis), full-name tooltip; First frame = its W×H
     3. the Model list = the shared CardPicker menu, ~10 rows tall, kept above the panel's footer, name + tags lines
     4. "Can't make this shot" rows say their reason on line 2
     5. "This take" lists each reference picture once */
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
// A shot that has a take (the J4 bug: "This take" pushed the tabs halfway down). The record spells refs `<label> (picture)`.
const TAKE = { count: 1, active: 0, assetId: 'a1', labels: ['Take 1'], settings: { Model: 'Kling 4.0 Flash',
    'Reference pictures': "CONDUCTOR's picture (picture), ORCHESTRA's picture (picture), the place (Hall) (picture)" } };
vi.mock('@/components/vpb/ltx/use-shot-takes', async (orig) => ({ ...(await orig<object>()), useShotTakes: (id?: string) => (id ? TAKE : null) }));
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
    p.id = 'proj-j4';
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
    useSegments.setState({ projectId: 'proj-j4', segments: [SEG(over)] } as never);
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

const CSS = readFileSync(join(__dirname, '../components/vpb/SegmentSettings.css'), 'utf8');
const rule = (sel: string) => CSS.match(new RegExp(`${sel.replace(/[.]/g, '\\.')} \\{([^}]*)\\}`))?.[1] ?? '';
const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('VIDEO-J4 lock — the Start from tabs, polished (owner 2026-11-18)', () => {
    it('1. tabs first: on a shot WITH a take, the tabs + Model come before "This take"', async () => {
        const c = await panel({ modelPick: 'fal-kling-v4|kling-v4', startFrom: 'ingredients', clipId: 'clip-1', status: 'done' });
        const take = c.querySelector('[data-take-line]')!;
        expect(take).not.toBeNull();
        expect(before(c.querySelector('.sf-tabs')!, take)).toBe(true);
        expect(before(c.querySelector('.seg-pick--model')!, take)).toBe(true);
        expect(before(c.querySelector('[data-plan-uses]')!, take)).toBe(true);
    });

    it('1b. any other shot keeps "This take" at the top of the body', async () => {
        useProjectStore.setState({ project: project() } as never);
        const c = await panel({ modelPick: 'fal-kling-v4|kling-v4', clipId: 'clip-1', status: 'done', shotRowId: undefined, firstKey: 'k' });
        expect(c.querySelector('.sf-tabs')).toBeNull();
        expect(c.querySelector('.seg-settings__body')!.firstElementChild!.querySelector('[data-take-line]')).not.toBeNull();
    });

    it('2. Ingredients thumbs: one even box (one height class), names in body text, wrapping, no ellipsis; full name tooltip', async () => {
        const c = await panel({ modelPick: 'fal-kling-v4|kling-v4', startFrom: 'ingredients' });
        const thumbs = [...c.querySelectorAll('[data-start-pictures="ingredients"] .sf-thumb')];
        expect(thumbs).toHaveLength(3);
        for (const t of thumbs) {
            expect(t.className).toBe('sf-thumb');
            expect(t.querySelector('.sf-thumb__pic')).not.toBeNull();
            expect(t.getAttribute('title')).toBe(t.querySelector('.sf-thumb__name')!.textContent);
        }
        expect(rule('.seg-settings .sf-thumb__pic')).toMatch(/height: 56px/);
        expect(rule('.seg-settings .sf-thumb')).toMatch(/width: 96px/);
        const name = rule('.seg-settings .sf-thumb__name');
        expect(name).toMatch(/font-size: 12px/);
        expect(name).toMatch(/white-space: normal/);
        expect(name).not.toMatch(/ellipsis|nowrap|label-c/);
    });

    it('2b. First frame thumb: readable size + its real pixel size under it', async () => {
        const p = project();
        (p as { mediaShapes?: Record<string, [number, number]> }).mediaShapes = { 'shot-img:1b': [1584, 672] };
        useProjectStore.setState({ project: p } as never);
        useSegments.setState({ projectId: 'proj-j4', segments: [SEG({ modelPick: 'fal-kling-v4|kling-v4', startFrom: 'first-frame' })] } as never);
        const host = document.createElement('div');
        document.body.appendChild(host);
        await act(async () => { createRoot(host).render(<EditorStoreProvider store={editorStore()}><SegmentSettings segmentId="seg-1b" /></EditorStoreProvider>); });
        expect(host.querySelector('.sf-thumb--big [data-thumb-px]')!.textContent).toBe('1584×672');
        expect(rule('.seg-settings .sf-thumb--big')).toMatch(/max-width: 280px/);
    });

    it('3. the Model list = the shared CardPicker menu (st-ctx listbox), tall (~10 rows), > 4 rows rendered, kept above the footer', async () => {
        const c = await panel({ modelPick: 'fal-kling-v4|kling-v4', startFrom: 'first-frame' });
        await act(async () => { (c.querySelector('.seg-pick--model button') as HTMLButtonElement).click(); });
        const list = document.querySelector('[role="listbox"].st-ctx') as HTMLElement;
        expect(list).not.toBeNull();
        expect(list.querySelectorAll('[role="option"]').length).toBeGreaterThan(4);
        expect(parseFloat(list.style.maxHeight)).toBeGreaterThanOrEqual(400);
        const pk = readFileSync(join(__dirname, '../components/vpb/MuybridgePicker.tsx'), 'utf8');
        expect(pk).toMatch(/closest\('\.seg-settings'\)\?\.querySelector\('\.seg-settings__foot'\)/);
        // name on line 1, tags on line 2
        const row = list.querySelector('[role="option"]:not([disabled])')!;
        expect(row.querySelector('.segment-card__model-name')).not.toBeNull();
        expect(row.querySelector('[data-start-tags]')).not.toBeNull();
    });

    it("4. \"Can't make this shot\": each row says its reason on its second line", async () => {
        const c = await panel({ modelPick: 'fal-kling-v4|kling-v4', startFrom: 'first-frame' });
        await act(async () => { (c.querySelector('.seg-pick--model button') as HTMLButtonElement).click(); });
        const list = document.querySelector('[role="listbox"]')!;
        const kids = [...list.children];
        const at = kids.findIndex((k) => k.textContent === "Can't make this shot");
        expect(at).toBeGreaterThan(-1);
        const cant = kids.slice(at + 1).filter((k) => k.getAttribute('role') === 'option');
        expect(cant.length).toBeGreaterThan(0);
        for (const r of cant) {
            const why = r.querySelector('[data-row-why]');
            expect(why?.textContent?.length, r.textContent ?? '').toBeGreaterThan(2);
            expect(why!.textContent).toBe(r.getAttribute('title'));
            expect(r.className).toMatch(/segment-card__take-row--tagged/);
        }
    });

    it('5. "This take": each reference picture listed once, never "(picture)"', async () => {
        const c = await panel({ modelPick: 'fal-kling-v4|kling-v4', startFrom: 'ingredients', clipId: 'clip-1', status: 'done' });
        const rec = c.querySelector('[data-take-record]')!.textContent!;
        expect(rec).toContain("CONDUCTOR's picture, ORCHESTRA's picture, the place (Hall)");
        expect(rec).not.toContain('(picture)');
    });
});

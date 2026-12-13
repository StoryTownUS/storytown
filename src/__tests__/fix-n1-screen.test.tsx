// @vitest-environment jsdom
/* LOCK — FIX N1 screen (Klotho check 9, 2026-11-18). Renders the REAL SegmentSettings panel (jsdom, no paid call):
     1. KC9-4: "Can't make this shot" rows say the REAL reason for THIS shot (`shotEngineCantWhy`, lib/shot-engine-fit):
        a 21:9 shot on Gen-4 Turbo → its shapes; an Audio-to-Video engine with no line read → "needs a sound clip";
        never "needs a picture" when the shot HAS one. The reason line = the menu's readable text (12px, row colour).
     2. KC9-6: the Resolution box says the size word ("1080p"); the exact size is a line UNDER it; the ▾ always shows.
     3. "This take" labels are the panel's readable text (12px, --sp-tx), never 11px grey. */
import 'fake-indexeddb/auto';
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/lib/studio-bridge/key-access', async (orig) => ({ ...(await orig<object>()), runGate: () => ({ allowed: true, truth: null, reason: '' }) }));
vi.mock('@/lib/capability-keys', async (orig) => ({ ...(await orig<object>()), userKeySet: () => new Set(['fal']) }));
const TAKE = { count: 1, active: 0, assetId: 'a1', labels: ['Take 1 · size unknown · made by MiniMax H3'], settings: { Model: 'MiniMax H3', Prompt: 'The conductor raises the wand.' } };
vi.mock('@/components/vpb/ltx/use-shot-takes', async (orig) => ({ ...(await orig<object>()), useShotTakes: (id?: string) => (id ? TAKE : null) }));
vi.mock('@/lib/studio-bridge/browser-truth', () => {
    const ctx = () => ({ keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-11-18' });
    return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});

import { createProject, createScene, createShotRow, type BibleEntity, type TechLine } from '@/lib/schema';
import { MENU_MODELS } from '@/lib/menu-models';
import { plainModelName, type ModelCapability } from '@/lib/capability-map';
import { useSegments } from '@/stores/segment-store';
import { useProjectStore } from '@/stores/project-store';
import { saveProviderConfig } from '@/lib/providerStore';
import SegmentSettings, { resolutionBoxWords } from '@/components/vpb/SegmentSettings';
import { modelDoorAspects } from '@/components/vpb/ltx/video-cell';
import { shotEngineCantWhy, type ShotFitFacts } from '@/lib/shot-engine-fit';
import type { Segment } from '@/lib/segments';
import { EditorStoreProvider, createEditorStore } from '@ltx-editor/views/editor/editor-store';
import { createInitialEditorState } from '@ltx-editor/views/editor/editor-state';
import { DEFAULT_LAYOUT } from '@ltx-editor/views/editor/video-editor-utils';
const editorStore = () => createEditorStore(createInitialEditorState({ assets: [], bins: {}, timelines: [], activeTimelineId: null } as never, { ...DEFAULT_LAYOUT }));

const ent = (id: string, name: string, type: BibleEntity['type'], pic: string) =>
    ({ id, type, name, description: '', shotIds: [], source: 'user', createdAt: 0, updatedAt: 0, media: { imageRef: pic } } as BibleEntity);
function project() {
    const p = createProject('Klotho');
    p.id = 'proj-n1';
    const sc = createScene('INT. CONCERT HALL - NIGHT', 0); sc.id = 'sc1';
    sc.techLines = [{ id: 'tl-1', kind: 'action', text: 'The CONDUCTOR motions and the ORCHESTRA begins to play.', sourceLineIds: [], presence: { cond: 'present' } } as TechLine];
    p.scenes = [sc];
    p.bibleEntities = [ent('cond', 'CONDUCTOR', 'character', 'bible-img:cond'), ent('hall', 'Hall', 'location', 'bible-img:hall')];
    p.shotRows = [createShotRow('sc1', 0, 'x', { id: 'sr-1c', techLineIds: ['tl-1'], techLineId: 'tl-1', locationId: 'hall', media: { imageRef: 'shot-img:1c' } } as never)];
    return p;
}
// Shot 1C as Klotho check 9 found it: a Text to Video card, First frame picked, MiniMax H3, its storyboard picture, 21:9.
const SEG = (over: Partial<Segment> = {}): Segment => ({ id: 'seg-1c', timelineId: 'tl-1', trackId: 'V1', start: 0, duration: 5, job: 'text-to-video', source: { kind: 'words' },
    prompt: 'Teh conductor motions and the orchestra begins to play', shotRowId: 'sr-1c', firstKey: 'shot-img:1c', modelPick: 'fal-minimax-h3|minimax-h3',
    startFrom: 'first-frame', aspect: '21:9', status: 'empty', createdAt: 0, updatedAt: 0, ...over } as Segment);

async function panel(over: Partial<Segment> = {}) {
    useProjectStore.setState({ project: project() } as never);
    useSegments.setState({ projectId: 'proj-n1', segments: [SEG(over)] } as never);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => { root.render(<EditorStoreProvider store={editorStore()}><SegmentSettings segmentId="seg-1c" /></EditorStoreProvider>); });
    return host;
}
/** The "Can't make this shot" rows: engine name → its reason line. */
async function cantRows(c: HTMLElement): Promise<Map<string, string>> {
    await act(async () => { (c.querySelector('.seg-pick--model button') as HTMLButtonElement).click(); });
    const kids = [...document.querySelector('[role="listbox"]')!.children];
    const at = kids.findIndex((k) => k.textContent === "Can't make this shot");
    expect(at).toBeGreaterThan(-1);
    return new Map(kids.slice(at + 1).filter((k) => k.getAttribute('role') === 'option')
        .map((r) => [r.querySelector('.segment-card__model-name')!.textContent!, r.querySelector('[data-row-why]')!.textContent!]));
}
const model = (manifestId: string, modelId: string) => MENU_MODELS.find((m) => m.manifestId === manifestId && m.modelId === modelId) as ModelCapability;
const FACTS: ShotFitFacts = { tool: 'first-frame', hasPicture: true, hasSound: false, hasRefs: true, aspect: '21:9', seconds: 5, job: 'text-to-video', aspectsOf: modelDoorAspects };

const roots: Root[] = [];
// every root is unmounted inside the test env, so React never schedules work after jsdom is torn down
afterEach(async () => { await act(async () => { for (const r of roots.splice(0)) r.unmount(); }); });

beforeEach(() => {
    document.body.innerHTML = '';
    saveProviderConfig({ falKey: 'test-key' } as never);
});

const read = (p: string) => readFileSync(join(__dirname, p), 'utf8');
const ruleIn = (css: string, sel: string) => css.match(new RegExp(`${sel.replace(/[.[\]()'*]/g, '\\$&')} \\{([^}]*)\\}`))?.[1] ?? '';

describe('FIX N1 lock — the real can\'t-use reason (KC9-4)', () => {
    it('one function: Gen-4 Turbo on a 21:9 shot = its shapes; an A2V engine with no sound = "needs a sound clip"; no First frame mode said so', () => {
        expect(shotEngineCantWhy(model('runway', 'gen4_turbo'), FACTS)).toBe('makes 16:9 · 9:16 · 1:1 — this shot is 21:9');
        expect(shotEngineCantWhy(model('fal-ltx-a2v', 'ltx-2.3-quality-a2v'), FACTS)).toBe('needs a sound clip — this shot has no line read made yet');
        // Seedance A2V has no First frame tool at all
        expect(shotEngineCantWhy(model('fal-seedance-a2v', 'seedance-2.5-a2v'), FACTS)).toBe('no First frame mode');
        // the picture is only the reason when the shot really has none
        expect(shotEngineCantWhy(model('runway', 'gen4_turbo'), { ...FACTS, hasPicture: false })).toBe('needs a picture — this shot has none yet');
        // with sound, an A2V engine's reason is no longer sound
        expect(shotEngineCantWhy(model('fal-ltx-a2v', 'ltx-2.3-quality-a2v'), { ...FACTS, hasSound: true })).not.toMatch(/sound/);
    });

    it('the panel: shot 1C (has a picture, 21:9) — the rows say the real reason, never "needs a picture"', async () => {
        const rows = await cantRows(await panel());
        expect(rows.size).toBeGreaterThan(0);
        for (const [name, why] of rows) expect(why, name).not.toMatch(/^needs a picture/);
        expect(rows.get(plainModelName(model('runway', 'gen4_turbo')))).toBe('makes 16:9 · 9:16 · 1:1 — this shot is 21:9');
        expect(rows.get(plainModelName(model('fal-ltx-a2v', 'ltx-2.3-quality-a2v')))).toBe('needs a sound clip — this shot has no line read made yet');
    });

    it('the reason line is the menu\'s readable text (12px, the row colour) — in the ONE MENU LOOK block', () => {
        const css = read('../styles/st-design.css');
        const look = css.slice(css.indexOf('ONE MENU LOOK'));
        const r = ruleIn(look, ".st-ctx button[role='option']:disabled [data-row-why]");
        expect(r).toMatch(/font-size: 12px/);
        expect(r).toMatch(/color: var\(--st-menu-tx\) !important/);
        expect(read('../components/vpb/segment-card.css')).not.toMatch(/\.segment-card__model-why \{[^}]*rgba\(232,236,244,\.6\)/);
    });
});

describe('FIX N1 lock — the Resolution box (KC9-6)', () => {
    // Owner 2026-12-08 (FINISH vs UPSCALE words fix): the box says real pixels ("1280 × 720", never "720p") when known.
    it('resolutionBoxWords: real pixels in the box when known, the exact pixels as "… sent" under it; unmeasured = said so', () => {
        expect(resolutionBoxWords([{ value: '', label: '1584×672' }], '', '1080p', null)).toEqual({ box: '1584 × 672', under: '1584×672 sent' });
        expect(resolutionBoxWords([{ value: '', label: '1080p · exact size shown after the first take' }], '', '1080p', null))
            .toEqual({ box: '1080p', under: 'exact size shown after the first take' });
    });

    it('the panel: the box holds only the short word, the line under it the size, the ▾ outside the words', async () => {
        const c = await panel();
        const row = [...c.querySelectorAll('.dv-row')].find((r) => r.querySelector('.dv-row__k')?.textContent === 'Resolution')!;
        expect(row).toBeTruthy();
        const btn = row.querySelector('.segment-card__take-btn')!;
        const word = btn.querySelector('.segment-card__take-word')!.textContent!;
        expect(word.length).toBeLessThanOrEqual(8);
        expect(word).not.toMatch(/exact size/);
        expect(btn.lastElementChild!.textContent).toBe('▾');
        expect(row.querySelector('[data-res-px]')!.textContent).toMatch(/ sent$|^exact size shown after the first take$|^made at /); // FIX O1: a size the engine doesn't make says what it is made at
        const css = read('../components/vpb/SegmentSettings.css');
        expect(ruleIn(css, '.seg-settings .seg-pick .segment-card__take-word')).toMatch(/min-width: 0;.*text-overflow: ellipsis/);
        expect(ruleIn(css, '.seg-settings .seg-pick .segment-card__take-btn span[aria-hidden]')).toMatch(/flex: none/);
        expect(ruleIn(css, '.seg-settings .seg-res-px')).toMatch(/flex-basis: 100%/);
    });
});

describe('FIX N1 lock — "This take" labels are readable', () => {
    it('the labels render in the panel and wear the panel\'s 12px body text, not 11px grey', async () => {
        const c = await panel({ clipId: 'clip-1', status: 'done' });
        expect(c.querySelector('.seg-settings .take-words__k')).not.toBeNull();
        const css = read('../components/vpb/SegmentSettings.css');
        expect(ruleIn(css, '.seg-settings .take-words')).toMatch(/font-size: 12px; color: var\(--sp-tx\)/);
        expect(ruleIn(css, '.seg-settings .take-words__k')).toMatch(/color: var\(--sp-tx\)/);
    });
});

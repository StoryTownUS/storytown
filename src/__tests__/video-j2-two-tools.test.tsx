// @vitest-environment jsdom
/* LOCK — VIDEO-J2 (owner 2026-11-17): "Start from" = TWO LOCKED TOOLS in one video card — First frame | Ingredients.
   "the user selects this, not the model … an actual fixed separation inside of the app … two different tools in the same card."
   Replaces AD-FIX I1's KR5-1 per-engine lock. No paid call: requests are BUILT (router door rule + the manifest's own
   requestTransformer), never sent.
     1. every video engine in the menu has its mode facts (START_MODES: firstFrame / ingredients endpoint or null)
     2. × each mode it offers → the built request: First frame = the opening picture and ZERO reference pictures;
        Ingredients = reference pictures and NO opening picture; the endpoint = that mode's endpoint
     3. a mode it doesn't offer → a plain stop, nothing in the request
     4. the card: greyed tools with plain tips, nothing picked until the director picks, the Uses line, engine tags
     5. the AD: picks a tool unasked → refused by the app; the director says "ingredients" → set (scripted brain) */
import 'fake-indexeddb/auto';
import React from 'react';
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const render = (ui: React.ReactElement) => { const container = document.createElement('div'); document.body.appendChild(container); act(() => createRoot(container).render(ui)); return { container }; };

vi.mock('@/lib/studio-bridge/key-access', async (orig) => ({ ...(await orig<object>()), runGate: () => ({ allowed: true, truth: null, reason: '' }) }));
vi.mock('@/lib/capability-keys', async (orig) => ({ ...(await orig<object>()), userKeySet: () => new Set(['fal']) }));
vi.mock('@/lib/studio-bridge/browser-truth', () => {
    const ctx = () => ({ keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-11-17' });
    return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});
vi.mock('@/lib/assistant-director/ad-recorder', async (orig) => ({ ...(await orig<object>()), recordAD: () => 'r1' }));
vi.mock('@/lib/bell-recheck', () => ({ recheckBell: async () => 0 }));

import { createProject, createScene, createShotRow, type BibleEntity, type TechLine, type Project } from '@/lib/schema';
import { MENU_MODELS } from '@/lib/menu-models';
import { buildShotPackage } from '@/lib/shot-package';
import { videoPlanOf, videoRequestOfPlan, assertOneTool, toolUsesWords, type ShotVideoPlan, type StartFrom } from '@/lib/shot-video-plan';
import { videoReferencePlan, START_MODES, deriveStartModes } from '@/lib/studio-bridge/reference-images';
import { getProviderById } from '@/lib/studio-bridge/registry';
import type { GenerationRequest } from '@/lib/studio-bridge/types';
import { useSegments } from '@/stores/segment-store';
import { useProjectStore } from '@/stores/project-store';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import { ShotVideoPlanRows } from '@/components/vpb/ShotVideoPlanRows';
import { buildModelOptions } from '@/components/vpb/SegmentSettings';
import { setStartFrom, makeSegment, startFromPrecheck, startFromAskedIn, listVideoEngines } from '@/lib/assistant-director/ad-muybridge-tools';
import { runADLoop, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';
import { useErrorLogStore, setBellProjectSource } from '@/stores/error-log-store';

beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-17T12:00:00Z')); });
afterAll(() => { vi.useRealTimers(); });

const ent = (id: string, name: string, type: BibleEntity['type'], pic?: string) =>
    ({ id, type, name, description: '', shotIds: [], source: 'user', createdAt: 0, updatedAt: 0, ...(pic ? { media: { imageRef: pic } } : {}) } as BibleEntity);

/** Klotho 1B: a present CONDUCTOR, an ORCHESTRA prop, the Hall — all with pictures — and 1B's own picture. `voiced` = a
 *  made line read (the sound a sound-made engine needs). */
function shot1B(opts: { voiced?: boolean; picture?: boolean } = {}): { p: Project } {
    const p = createProject('Klotho');
    p.id = 'proj-j2';
    const sc = createScene('INT. CONCERT HALL - NIGHT', 0); sc.id = 'sc1';
    sc.techLines = [
        { id: 'tl-1', kind: 'action', text: 'The CONDUCTOR raises the wand before the ORCHESTRA.', sourceLineIds: [], presence: { cond: 'present' } } as TechLine,
        ...(opts.voiced ? [{ id: 'tl-2', kind: 'dialogue', text: 'Begin.', speaker: 'cond', sourceLineIds: [], presence: { cond: 'present' } } as TechLine] : []),
    ];
    p.scenes = [sc];
    p.bibleEntities = [ent('cond', 'CONDUCTOR', 'character', 'bible-img:cond'), ent('orch', 'ORCHESTRA', 'object', 'bible-img:orch'), ent('hall', 'Hall', 'location', 'bible-img:hall')];
    p.shotRows = [createShotRow('sc1', 0, 'x', { id: 'sr-1b', techLineIds: opts.voiced ? ['tl-1', 'tl-2'] : ['tl-1'], techLineId: 'tl-1', locationId: 'hall',
        ...(opts.picture === false ? {} : { media: { imageRef: 'shot-img:1b' } }) } as never)];
    if (opts.voiced) {
        p.lineReads = [{ id: 'lr-1', techLineId: 'tl-2', sceneId: 'sc1', speakerId: 'cond', lineText: 'Begin.', voiceId: 'Brian', mediaKey: 'line-read:1', words: 'Begin.', createdAt: 1 } as never];
        p.lineReadPick = { 'tl-2': 'lr-1' };
    }
    return { p };
}
const planFor = (pick: string, startFrom: StartFrom | undefined, opts: { voiced?: boolean; picture?: boolean } = {}) => {
    const { p } = shot1B(opts);
    return videoPlanOf(buildShotPackage(p.shotRows![0], p, []), { startFrom, pick, shotName: 'Storyboard Shot 1B', bible: p.bibleEntities,
        ...(opts.picture === false ? {} : { firstKey: 'shot-img:1b' }), seconds: 5, models: MENU_MODELS });
};

const FIRST = 'https://media.test/FIRST.png';
const refUrl = (key: string) => `https://media.test/${encodeURIComponent(key)}.png`;
const BRIDGE_CAP: Record<string, string> = { 'first-last-frame': 'keyframed-start-end' };

/** The request the runner → routeVideo → manifest really builds for a plan (the router's door rule). */
async function builtRequest(manifestId: string, modelId: string, plan: ShotVideoPlan) {
    const r = videoRequestOfPlan(plan);
    let cap = BRIDGE_CAP[plan.job] ?? plan.job;
    let door = manifestId, model = modelId;
    if (r.refs.length) {
        const rp = videoReferencePlan(manifestId, modelId, cap, r.refs.map((x) => x.label), r.refs.length);
        expect(rp.takes, `${manifestId}: the plan used references the router would refuse — ${rp.line}`).toBe(true);
        if (rp.via) { door = rp.via.manifestId; model = rp.via.modelId; cap = rp.via.capability ?? cap; }
    }
    const m = getProviderById(door);
    if (!m?.requestTransformer) return null;
    const req = { type: 'video', capability: cap, prompt: r.words, duration: 5, resolution: '720p', ...(r.firstKey ? { firstFrame: FIRST } : {}),
        ...(plan.job === 'audio-to-video' ? { audioUrl: 'https://media.test/voice.wav', audioDurationSec: 5 } : {}),
        referenceImages: r.refs.map((x) => ({ url: refUrl(x.key), label: x.label, entityId: x.id ?? '', role: 'picture' as const })),
        providerOptions: { model, tier: /pro/.test(model) ? 'pro' : 'fast' } } as unknown as GenerationRequest;
    try {
        const t = await m.requestTransformer(req) as { url?: string; body?: Record<string, unknown> };
        return { door, where: `${String(t.body?._endpoint ?? '')} ${t.url ?? ''} ${JSON.stringify(t.body ?? {})}`, body: JSON.stringify(t.body ?? {}) };
    } catch (e) { return { door, error: (e as Error).message }; }
}

const VIDEO_ROWS = MENU_MODELS.filter((m) => m.jobs.some((j) => j.job === 'image-to-video' || j.job === 'text-to-video' || j.job === 'audio-to-video'));
const idOf = (m: { manifestId: string; modelId: string }) => `${m.manifestId}|${m.modelId}`;
const SOUND_ONLY = (m: (typeof VIDEO_ROWS)[number]) => !m.jobs.some((j) => j.job === 'image-to-video' || j.job === 'text-to-video');

describe('VIDEO-J2 lock — the mode facts: every video engine in the menu is on the one table', () => {
    it('START_MODES covers every video engine (a new engine must state its tools)', () => {
        expect(VIDEO_ROWS.length).toBeGreaterThan(30);
        expect(VIDEO_ROWS.map(idOf).filter((id) => !START_MODES[id])).toEqual([]);
    });
    it('the owner\'s known facts', () => {
        expect(START_MODES['fal-minimax-h3-max|minimax-h3-max']).toEqual({ firstFrame: 'minimax/h3-max/image-to-video', ingredients: 'minimax/h3-max/reference-to-video' });
        expect(START_MODES['fal-kling-v4|kling-v4']).toEqual({ firstFrame: 'kling/v4/image-to-video', ingredients: 'kling/v4/reference-to-video' });
        expect(START_MODES['fal-minimax-h3-max-ref|minimax-h3-max']).toEqual({ firstFrame: null, ingredients: 'minimax/h3-max/reference-to-video' });
        expect(START_MODES['runway|gen4_turbo'].ingredients).toBeNull();
    });
    it('a table row never claims a tool the engine\'s own capability fields can\'t do', () => {
        for (const m of VIDEO_ROWS) {
            const derived = deriveStartModes(m.manifestId, m.modelId, m.jobs, (j) => videoReferencePlan(m.manifestId, m.modelId, j, [], 1).takes);
            const row = START_MODES[idOf(m)];
            if (row.firstFrame) expect(derived.firstFrame, `${idOf(m)} first frame`).toBeTruthy();
            if (row.ingredients && !m.manifestId.startsWith('comfyui')) expect(derived.ingredients, `${idOf(m)} ingredients`).toBeTruthy(); // GPU recipes' refs are read at run time
        }
    });
});

describe('VIDEO-J2 lock — every engine × each mode: the built request carries ONLY that tool\'s inputs', () => {
    for (const m of VIDEO_ROWS) for (const mode of ['first-frame', 'ingredients'] as const) {
        const id = idOf(m);
        it(`${id} · ${mode}`, async () => {
            const modes = START_MODES[id];
            const endpoint = mode === 'first-frame' ? modes.firstFrame : modes.ingredients;
            const plan = planFor(id, mode, { voiced: SOUND_ONLY(m) });
            if (!endpoint) {
                // a mode the engine doesn't offer → a plain stop, nothing in the request
                expect(plan.stop?.message, id).toMatch(new RegExp(`can't use ${mode === 'first-frame' ? 'First frame' : 'Ingredients'}( or Ingredients)? — pick .*Nothing was sent\\.$`));
                const r = videoRequestOfPlan(plan);
                expect(r.firstKey, id).toBeUndefined();
                expect(r.refs, id).toEqual([]);
                return;
            }
            if (m.manifestId === 'comfyui' && mode === 'ingredients' && plan.stop) return; // the recipe's refs are read from your GPU at run time
            expect(plan.stop, `${id}: ${plan.stop?.message}`).toBeUndefined();
            expect(plan.startFrom).toBe(mode);
            expect(plan.endpoint).toBe(endpoint);
            const r = videoRequestOfPlan(plan);
            expect(r.endpoint).toBe(endpoint);
            if (mode === 'first-frame') {
                expect(r.firstKey, id).toBe('shot-img:1b');
                expect(r.refs, `${id}: First frame sends no Bible picture`).toEqual([]);
                expect(toolUsesWords(plan)).toMatch(/^First frame: 1B's picture \+ /);
            } else {
                expect(r.firstKey, `${id}: Ingredients sends no first frame`).toBeUndefined();
                expect(r.refs.length, id).toBeGreaterThan(0);
                expect(toolUsesWords(plan)).toMatch(/^Ingredients: CONDUCTOR(, Hall)?(, ORCHESTRA)? \+ /);
            }
            const built = await builtRequest(m.manifestId, m.modelId, plan);
            if (!built || endpoint.startsWith('dfr:')) return; // no transformer / DFR runs on its own pod door (runDfrShot) — the plan + runner guard are its lock
            if ('error' in built) {
                // a loud refusal before any spend (e.g. a size this door doesn't make) is allowed — never one about the tool's inputs
                expect(built.error, id).not.toMatch(/reference|first frame|picture|image/i);
                return;
            }
            const sent = new Set(built.body.match(/https:\/\/media\.test\/[^"\\]+\.png/g) ?? []);
            if (mode === 'first-frame') {
                expect([...sent], `${id}: only the opening picture`).toEqual([FIRST]);
            } else {
                expect(sent.has(FIRST), `${id}: no opening picture`).toBe(false);
                expect([...sent].sort(), id).toEqual(r.refs.map((x) => refUrl(x.key)).sort());
            }
            // the endpoint posted to = the mode's endpoint (a non-fal endpoint is written "<maker>:<path>")
            expect(built.where, `${id} ${mode}`).toContain(endpoint.replace(/^[a-z]+:/, ''));
        });
    }

    it('a request that would mix them is refused loudly (the plan guard, the runner guard)', () => {
        expect(() => assertOneTool({ firstKey: 'shot-img:1b', refs: [{ key: 'bible-img:cond' }] })).toThrow(/First frame or from its Ingredients, never both\. Nothing was sent\./);
        expect(() => assertOneTool({ firstKey: true, refs: [] })).not.toThrow();
        // the bridge: no references next to a first frame, on any engine that takes references (Kling 3.0 Pro, Gemini Omni: today's auto-both is gone)
        for (const [mm, id] of [['fal-kling-v3', 'kling-v3.0-pro'], ['google-omni', 'gemini-omni-1.2-flash'], ['fal-kling-v4', 'kling-v4']] as const) {
            expect(videoReferencePlan(mm, id, 'image-to-video', ['CONDUCTOR'], 1).takes, mm).toBe(false);
        }
        const k3 = planFor('fal-kling-v3|kling-v3.0-pro', 'first-frame');
        expect(k3.uses.map((u) => u.kind)).toEqual(['first-frame', 'words', 'length']);
    });
});

describe('VIDEO-J2 — the card: two locked tools (VIDEO-J3: drawn as tabs, always clickable; the plan keeps the tips)', () => {
    const draw = (plan: ShotVideoPlan) => render(<ShotVideoPlanRows seg={{ id: 'seg-1b' }} plan={plan} />).container;

    it('an engine that can\'t do a tool: the plan greys it with the fix; the other one is the only option (picked)', () => {
        const plan = planFor('runway|gen4_turbo', undefined);
        expect(plan.tools.find((t) => t.v === 'ingredients')!.off).toBe("Gen-4 Turbo can't use Ingredients — pick an engine tagged Ingredients");
        const c = draw(plan);
        expect((c.querySelector('[data-v="ingredients"]') as HTMLButtonElement).disabled).toBe(false); // J3: the director's choice, never greyed
        expect(c.querySelector('[data-v="first-frame"]')!.className).toBe('is-on');
        expect(plan.stop).toBeUndefined();
        expect(c.querySelector('[data-plan-uses]')!.textContent).toBe("UsesFirst frame: 1B's picture + the action words and 5 s");
    });
    it('no storyboard picture: the plan greys First frame "No storyboard picture yet"', () => {
        const plan = planFor('fal-kling-v4|kling-v4', undefined, { picture: false });
        expect(plan.tools.find((t) => t.v === 'first-frame')!.off).toBe('No storyboard picture yet');
    });
    it('an engine with both tools and no pick: both unselected, Make blocked "Pick First frame or Ingredients"', () => {
        const plan = planFor('fal-kling-v4|kling-v4', undefined);
        const c = draw(plan);
        expect([...c.querySelectorAll('button')].filter((b) => b.className === 'is-on')).toHaveLength(0);
        expect(plan.startFrom).toBeUndefined();
        expect(plan.stop?.message).toMatch(/^Pick First frame or Ingredients/);
        expect(c.querySelector('[data-start-unpicked]')!.textContent).toBe('Pick First frame or Ingredients to make this shot');
        expect(videoRequestOfPlan(plan)).toMatchObject({ refs: [] });
        expect(videoRequestOfPlan(plan).firstKey).toBeUndefined();
    });
    it('Ingredients names exactly what goes; changing to an engine that can\'t do the picked tool is a plain stop (never switched)', () => {
        expect(toolUsesWords(planFor('fal-kling-v4|kling-v4', 'ingredients'))).toBe('Ingredients: CONDUCTOR, Hall, ORCHESTRA + the action words and 5 s');
        const moved = planFor('fal-kling|kling-v2.6', 'ingredients');
        expect(moved.startFrom).toBe('ingredients');
        expect(moved.stop?.message).toBe("Kling v2.6 Pro can't use Ingredients — pick First frame or another engine. Nothing was sent.");
        expect(videoRequestOfPlan(moved).refs).toEqual([]);
        const ref = planFor('fal-minimax-h3-max-ref|minimax-h3-max', 'first-frame');
        expect(ref.stop?.message).toBe("MiniMax H3 Max Reference can't use First frame — pick Ingredients or another engine. Nothing was sent.");
    });
    it('the engine list tags each engine "First frame" / "Ingredients" (text, no prices)', () => {
        const rows = buildModelOptions(['fal-kling-v4|kling-v4', 'runway|gen4_turbo', 'higgsfield|higgsfield/cinema-studio/4.0'].map((id) => ({ model: MENU_MODELS.find((m) => idOf(m) === id)!, unlocked: true } as never))).flatMap((g) => g.rows);
        expect(rows.map((r) => r.tags)).toEqual([['First frame', 'Ingredients'], ['First frame'], ['Ingredients']]);
        expect(JSON.stringify(rows.map((r) => r.tags))).not.toMatch(/\$/);
    });
});

describe('VIDEO-J2 — the AD: the director picks, the app enforces', () => {
    const SEG = { id: 'seg-1b', timelineId: 'tl-1', trackId: 'V1', start: 0, duration: 5, job: 'image-to-video', source: { kind: 'words' }, prompt: 'The conductor raises the wand.',
        modelPick: 'fal-kling-v4|kling-v4', firstKey: 'shot-img:1b', shotRowId: 'sr-1b', status: 'draft', createdAt: 0, updatedAt: 0 };
    const said = (words: string) => useADConversationStore.setState({ turns: [{ role: 'user', content: words }] as never, jobProjectId: null } as never);
    beforeEach(() => {
        useErrorLogStore.setState({ entries: [], unreadCount: 0, isOpen: false, flash: null });
        setBellProjectSource(() => 'proj-j2');
        useProjectStore.setState({ project: shot1B().p } as never);
        useSegments.setState({ projectId: 'proj-j2', segments: [SEG as never] });
    });

    it('the director\'s words name the tool (aliases)', () => {
        expect(startFromAskedIn('Make it from the Bible pictures.')).toBe('ingredients');
        expect(startFromAskedIn('ingredients')).toBe('ingredients');
        expect(startFromAskedIn('use the references')).toBe('ingredients');
        expect(startFromAskedIn('First frame please')).toBe('first-frame');
        expect(startFromAskedIn('start from the picture')).toBe('first-frame');
        expect(startFromAskedIn("Make shot 1B's video.")).toBeUndefined();
        expect(startFromAskedIn('first frame or ingredients?')).toBeUndefined();
    });
    it('makeSegment on an engine with both tools and no pick → "Ask the director" (app-side, before any card)', async () => {
        said("Make shot 1B's video.");
        expect(await makeSegment.precheck!({ segmentId: 'seg-1b' })).toMatch(/^Ask the director: First frame or Ingredients\? Kling 4\.0 can do both/);
        expect(await makeSegment.precheck!({ segmentId: 'seg-1b', startFrom: 'ingredients' })).toMatch(/^Ask the director: First frame or Ingredients\?.*don't say Ingredients/);
        said('Make it from the ingredients.');
        expect(await makeSegment.precheck!({ segmentId: 'seg-1b', startFrom: 'ingredients' })).toBeNull();
        expect(makeSegment.ask!({ segmentId: 'seg-1b' })).toMatch(/Starts from ingredients\. Uses: CONDUCTOR's picture, the place \(Hall\), the ORCHESTRA, the action words and 5 s\./);
    });
    it('setStartFrom: refused unasked; set when the director said it; refused for a tool the engine can\'t do', async () => {
        said("Make shot 1B's video.");
        expect(startFromPrecheck({ startFrom: 'bible pictures' })).toMatch(/^Ask the director: First frame or Ingredients\?/);
        expect(setStartFrom.precheck!({ shot: 'seg-1b', startFrom: 'ingredients' })).toMatch(/^Ask the director/);
        said('ingredients');
        const args: Record<string, unknown> = { shot: 'seg-1b', startFrom: 'Bible pictures' };
        expect(setStartFrom.precheck!(args)).toBeNull();
        expect(args.startFrom).toBe('ingredients');
        const r = await setStartFrom.run(args);
        expect(r.ok, r.message).toBe(true);
        expect(r.message).toMatch(/now starts from Ingredients\. Uses: Ingredients: CONDUCTOR, Hall, ORCHESTRA/);
        expect(useSegments.getState().segments[0].startFrom).toBe('ingredients');
        useSegments.getState().update('seg-1b', { modelPick: 'runway|gen4_turbo', startFrom: undefined });
        const no = await setStartFrom.run({ shot: 'seg-1b', startFrom: 'ingredients' });
        expect(no.ok).toBe(false);
        expect(no.message).toMatch(/^Gen-4 Turbo can't use Ingredients — pick First frame or another engine/);
        expect(useSegments.getState().segments[0].startFrom).toBeUndefined();
    });
    it('listVideoEngines says each engine\'s tools', async () => {
        const list = await listVideoEngines.run({ segmentId: 'seg-1b' });
        expect(list.message).toMatch(/Kling 4\.0 — fal-kling-v4\|kling-v4 \([^\n]*; starts from: First frame, Ingredients\)/);
        const k = (list.data as { engines: Array<{ id: string; startTools: string[] }> }).engines.find((e) => e.id === 'fal-kling-v4|kling-v4')!;
        expect(k.startTools).toEqual(['first-frame', 'ingredients']);
    });

    it('scripted brain (real executor): the AD sets Ingredients unasked → refused; the director says "ingredients" → set', async () => {
        const turns: ADLoopTurn[] = [];
        const action = (tool: string, a: object) => '```ad-action\n' + JSON.stringify({ tool, args: a }) + '\n```';
        const say = async (director: string, replies: string[]) => {
            turns.push({ role: 'user', content: director });
            said(director);
            __resetADJobs();
            let i = 0;
            beginADMove();
            await runADLoop({
                askModel: async () => replies[Math.min(i++, replies.length - 1)], addTurn: (t) => { turns.push(t); },
                onApproval: () => { throw new Error('no card expected'); }, getTurns: () => turns, currentPage: () => 'timeline',
            });
            endADMove();
        };
        await say("Make shot 1B's video.", [action('setStartFrom', { shot: 'seg-1b', startFrom: 'ingredients' }), 'First frame or Ingredients?']);
        expect(useSegments.getState().segments[0].startFrom).toBeUndefined();
        expect(turns.some((t) => t.hidden && /setStartFrom/.test(t.content) && /Ask the director: First frame or Ingredients\?/.test(t.content)), JSON.stringify(turns.filter((t) => t.hidden).map((t) => t.content))).toBe(true);
        await say('ingredients', [action('setStartFrom', { shot: 'seg-1b', startFrom: 'ingredients' }), 'Shot 1B now starts from Ingredients.']);
        expect(useSegments.getState().segments[0].startFrom).toBe('ingredients');
    });
});

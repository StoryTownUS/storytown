// @vitest-environment jsdom
/* LOCK — MAKER DOORS (owner rule 2026-11-14, handoffs/OWNER-RULE-maker-recipes.md; LOCKS.md row "MAKER DOORS").
   Every place that can start a manufacturer recipe shows that recipe's FULL maker settings, one-to-one with the
   manifest (whose defaults maker-recipes-lock pins), and every door shows the SAME rows with the SAME values:
     (a) every door renders exactly the manifest's rows — same keys, same maker defaults, same ranges / options;
     (b) a value set at one door reads back identically at the others and in the AD's readMakeBox / readRecipeSettings;
     (c) a run from each door sends the same `setting:<key>` inputs;
     (d) every result card shows "Settings used" and "Words sent to the model".
   Doors: Properties + the GPU tool window (MakerSettingsRows), the Make box Video / Picture and the canvas tool card
   (MakerSettingsFold / the same rows), the shot card back (MakerSettingsFold readOnly), the AD (readMakeBox /
   fillMakeBox settings, readRecipeSettings / setRecipeSetting). */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import type { MakerManifestPart, MakerSetting } from '@/lib/maker-settings';
import { toSettingInputs } from '@/lib/maker-settings';
import { MakerSettingsRows, MakerSettingsFold, rangeWords } from '@/components/vpb/MakerSettingsRows';
import { TakeSettingsList, SETTINGS_USED } from '@/components/vpb/TakeSettingsList';
import { valueWords, WORDS_SENT } from '@/lib/maker-readback';
import { choicesFor, setMakerChoice } from '@/lib/maker-choices';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { CONFIRMS } from '@/lib/assistant-director/ad-change-check';
import { useMakeBox } from '@/stores/make-box-store';
import { useSegments } from '@/stores/segment-store';
import { registerCanvasCardDoors } from '@/components/vpb/ltx/muybridge-handle';
import { PICTURE_RUN, pictureChoicesOf } from '@/lib/make-box/make-fill';
import { runPictureTakes, type MakeRunDeps } from '@/lib/make-box/make-run';
import type { Segment } from '@/lib/segments';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const ROOT = process.cwd();
const src = (p: string) => readFileSync(join(ROOT, p), 'utf8');

/** Every installed recipe with maker settings — THE truth (maker-recipes-lock pins their defaults + docs). */
const MANIFESTS = readdirSync(join(ROOT, 'workflows')).filter((d) => !d.startsWith('_') && existsSync(join(ROOT, 'workflows', d, 'manifest.json')))
    .map((d) => JSON.parse(readFileSync(join(ROOT, 'workflows', d, 'manifest.json'), 'utf8')) as MakerManifestPart);
const WITH = MANIFESTS.filter((m) => m.settings?.length);
/** The rows a door draws at the maker defaults: a row with `onlyWhen` (Auto's min/max seconds, the Dev build's steps /
 *  CFG — maker-length-builds) shows only while its condition holds. */
const shownAtDefaults = (m: MakerManifestPart) => m.settings!.filter((s) => !s.onlyWhen || m.settings!.find((x) => x.key === s.onlyWhen!.key)?.makerDefault === s.onlyWhen.value);
const want = (m: MakerManifestPart) => shownAtDefaults(m).map((s) => [s.key, valueWords(s, s.makerDefault), rangeWords(s)]);

beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (String(url).includes('/api/comfyui-workflows')
        ? new Response(JSON.stringify({ manifests: MANIFESTS }), { status: 200 })
        : new Response('{}', { status: 404 }))));
});
let root: Root | null = null, host: HTMLDivElement | null = null;
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; vi.unstubAllGlobals(); });
async function draw(el: React.ReactElement): Promise<HTMLDivElement> {
    host = document.createElement('div'); document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(el); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); // the manifest read lands
    return host;
}
/** [key, maker default words, range] of every row a door drew. */
const rowsOf = (el: HTMLElement) => [...el.querySelectorAll('[data-maker-key]')].map((r) =>
    [r.getAttribute('data-maker-key'), r.querySelector('[data-maker-default]')?.textContent?.replace(/^maker: /, ''), r.getAttribute('data-maker-range')]);
const nowOf = (el: HTMLElement, key: string) => el.querySelector(`[data-maker-key="${key}"]`)?.getAttribute('data-maker-now');

const GPU = 'ltx-2.5-text-image-to-video-v2';
const MAN = WITH.find((m) => m.id === GPU)!;
const shot = (o: Partial<Segment> = {}): Segment => ({ id: 'shot-G', timelineId: 't', trackId: 'v1', start: 0, duration: 5, job: 'text-to-video',
    source: { kind: 'words' }, prompt: 'a dog runs', status: 'empty', createdAt: 0, updatedAt: 0, modelPick: `comfyui|${GPU}`, ...o } as Segment);
function freshShot() {
    useSegments.setState({ segments: [shot()], selectedIds: [] } as never);
    useMakeBox.setState({ mode: null, keptMode: null, target: undefined, draft: {}, takes: 1, picture: { prompt: '', refs: [], ratio: '16:9', quality: 'hd', providerId: '' } } as never);
}

describe('(a) every door renders exactly the manifest\'s rows', () => {
    it('there are recipes with settings to check', () => { expect(WITH.length).toBeGreaterThan(20); expect(MAN).toBeTruthy(); });
    for (const m of WITH) {
        it(`${m.id}: Properties / tool window · Make box / tool card · shot card back — same keys, defaults, ranges`, async () => {
            const rows = rowsOf(await draw(<MakerSettingsRows manifest={m} choices={{}} onSet={() => {}} />));
            expect(rows).toEqual(want(m));
            act(() => root?.unmount()); host?.remove();
            const fold = rowsOf(await draw(<MakerSettingsFold recipe={m.id} target={{ runId: `lock-${m.id}` }} />));
            expect(fold).toEqual(want(m));
            act(() => root?.unmount()); host?.remove();
            const back = rowsOf(await draw(<MakerSettingsFold recipe={m.id} target={{ runId: `lock-${m.id}` }} readOnly />));
            expect(back).toEqual(want(m));
        });
    }
    it('a conditional row (onlyWhen) appears as soon as its condition holds — Auto shows min/max, Dev shows its steps / CFG', async () => {
        const conds = WITH.filter((m) => m.settings!.some((s) => s.onlyWhen));
        expect(conds.length).toBeGreaterThan(4);
        for (const m of conds) {
            const on = Object.fromEntries(m.settings!.filter((s) => s.onlyWhen).map((s) => [s.onlyWhen!.key, s.onlyWhen!.value]));
            const rows = rowsOf(await draw(<MakerSettingsRows manifest={m} choices={on} onSet={() => {}} />));
            expect(rows.map((r) => r[0]), m.id).toEqual(m.settings!.map((s) => s.key));
            act(() => root?.unmount()); host?.remove();
        }
    });
    it('options rows offer exactly the maker\'s options (buttons / the shared menu), nothing extra', async () => {
        for (const m of WITH) for (const s of m.settings!.filter((x) => x.options)) {
            const el = await draw(<MakerSettingsRows manifest={{ id: m.id, settings: [s] }} choices={{}} onSet={() => {}} />);
            const row = el.querySelector(`[data-maker-key="${s.key}"]`)!;
            const offered = s.options!.length <= 3 ? [...row.querySelectorAll('.dv-seg button')].map((b) => b.textContent) : null;
            if (offered) expect(offered).toEqual(s.options!.map((o) => valueWords(s as MakerSetting, o.value)));
            act(() => root?.unmount()); host?.remove();
        }
    });
    it('the AD reads the SAME rows: readMakeBox (Make box) and readRecipeSettings', async () => {
        freshShot();
        const r = await getADTool('fillMakeBox')!.run({ mode: 'video', target: 'shot-G' });
        expect(r.ok).toBe(true);
        const box = (r.data as { box: { settings?: { rows: { key: string; makerDefault: unknown }[] } } }).box;
        expect(box.settings?.rows.map((x) => [x.key, x.makerDefault])).toEqual(MAN.settings!.map((s) => [s.key, s.makerDefault]));
        const rr = await getADTool('readRecipeSettings')!.run({ segmentId: 'shot-G' });
        expect((rr.data as { settings: { key: string; makerDefault: unknown }[] }).settings.map((x) => [x.key, x.makerDefault])).toEqual(MAN.settings!.map((s) => [s.key, s.makerDefault]));
    });
    it('each door mounts the ONE rows component (no copy)', () => {
        expect(src('src/components/vpb/SegmentSettings.tsx')).toMatch(/<MakerSettingsRows manifest=\{manifest\} choices=\{seg\.makerChoices/);
        expect(src('src/components/vpb/ltx/GpuToolWindow.tsx')).toMatch(/<MakerSettingsRows manifest=\{manifest\}/);
        const box = src('src/components/assistant-director/MakeBox.tsx');
        expect(box).toMatch(/<MakerSettingsFold recipe=\{shotRecipeId\(seg\)\} target=\{shot \? \{ shotId: shot\.id \}/);
        expect(box).toMatch(/<MakerSettingsFold recipe=\{pictureRecipeId\(providerId\)\} target=\{\{ runId: PICTURE_RUN \}\}/);
        expect(src('src/components/vpb/SegmentCard.tsx')).toMatch(/<MakerSettingsFold recipe=\{shotRecipeId\(seg\)\} target=\{\{ shotId: seg\.id \}\} readOnly/);
        expect(src('src/components/vpb/MuybridgeFinishingNode.tsx')).toMatch(/<MakerSettingsRows manifest=\{makerManifest\} choices=\{makerChoices\}[\s\S]{0,80}setMakerChoice\(\{ runId: id \}/);
    });
    it('the fold is collapsed by default under "Settings" with a count of changed values', async () => {
        freshShot();
        setMakerChoice({ shotId: 'shot-G' }, MAN, 'enhancePrompt', false);
        const el = await draw(<MakerSettingsFold recipe={GPU} target={{ shotId: 'shot-G' }} />);
        const d = el.querySelector('details')!;
        expect(d.open).toBe(false);
        expect(d.querySelector('summary')!.textContent).toBe('Settings · 1 changed');
    });
});

describe('(b) a value set at one door reads back identically everywhere', () => {
    it('AD fillMakeBox settings → the shot\'s saved choices → Properties, the card back, readRecipeSettings, readMakeBox', async () => {
        freshShot();
        const r = await getADTool('fillMakeBox')!.run({ mode: 'video', target: 'shot-G', settings: { enhancePrompt: 'off', cfg: 1.2 } });
        expect(r.ok, r.message).toBe(true);
        expect(choicesFor({ shotId: 'shot-G' }, GPU)).toEqual({ enhancePrompt: false, cfg: 1.2 });
        expect((await CONFIRMS.fillMakeBox!({ mode: 'video', target: 'shot-G', settings: { enhancePrompt: 'off', cfg: 1.2 } }, r)).ok).toBe(true);
        const props = await draw(<MakerSettingsRows manifest={MAN} choices={useSegments.getState().segments[0].makerChoices![GPU]} onSet={() => {}} />);
        expect(nowOf(props, 'enhancePrompt')).toBe('Off'); expect(nowOf(props, 'cfg')).toBe('1.2');
        act(() => root?.unmount()); host?.remove();
        const back = await draw(<MakerSettingsFold recipe={GPU} target={{ shotId: 'shot-G' }} readOnly />);
        expect(nowOf(back, 'enhancePrompt')).toBe('Off'); expect(nowOf(back, 'cfg')).toBe('1.2');
        const rr = await getADTool('readRecipeSettings')!.run({ segmentId: 'shot-G' });
        expect((rr.data as { settings: { key: string; value: unknown }[] }).settings.find((x) => x.key === 'cfg')?.value).toBe(1.2);
        const rb = await getADTool('readMakeBox')!.run({});
        expect(rb.message).toMatch(/enhancePrompt "Prompt Enhance": now Off \(changed\)/);
    });
    it('a click in the Make box fold → setRecipeSetting\'s store → readMakeBox; the AD\'s set → the fold', async () => {
        freshShot();
        await getADTool('fillMakeBox')!.run({ mode: 'video', target: 'shot-G' });
        const el = await draw(<MakerSettingsFold recipe={GPU} target={{ shotId: 'shot-G' }} />);
        const off = [...el.querySelectorAll('[data-maker-key="enhancePrompt"] button')].find((b) => b.textContent === 'Off')!;
        await act(async () => { (off as HTMLButtonElement).click(); });
        expect(choicesFor({ shotId: 'shot-G' }, GPU).enhancePrompt).toBe(false);
        expect((await getADTool('readMakeBox')!.run({})).message).toMatch(/now Off \(changed\)/);
        await act(async () => { await getADTool('setRecipeSetting')!.run({ segmentId: 'shot-G', key: 'enhancePrompt', reset: true }); });
        expect(nowOf(el, 'enhancePrompt')).toBe('On'); // the open fold redraws from the same store
    });
    it('a canvas tool card: its rows (by card id) = the AD\'s readRecipeSettings / setRecipeSetting cardId', async () => {
        const recipe = 'ltx-2.5-upscale-2x';
        registerCanvasCardDoors({ read: (id: string) => (id === 'up-1' ? { id, type: 'upscaleNode', data: { engine: { manifestId: 'comfyui', modelId: recipe } } } : null) } as never);
        const set = await getADTool('setRecipeSetting')!.run({ cardId: 'up-1', key: 'cfg', value: 1.5 });
        expect(set.ok, set.message).toBe(true);
        const el = await draw(<MakerSettingsFold recipe={recipe} target={{ runId: 'up-1' }} />);
        expect(nowOf(el, 'cfg')).toBe('1.5');
        expect((await CONFIRMS.setRecipeSetting!({}, set)).ok).toBe(true);
        registerCanvasCardDoors(null);
    });
    it('the AD\'s fill refuses a key the recipe lacks / a value out of range BEFORE any write', async () => {
        freshShot();
        const bad = await getADTool('fillMakeBox')!.run({ mode: 'video', target: 'shot-G', prompt: 'changed', settings: { cfg: 99 } });
        expect(bad.ok).toBe(false);
        expect(bad.message).toMatch(/between .* Nothing was filled/);
        expect(useSegments.getState().segments[0].prompt).toBe('a dog runs');
        expect(useMakeBox.getState().mode).toBe(null);
        const nokey = await getADTool('fillMakeBox')!.run({ mode: 'video', target: 'shot-G', settings: { speed: 2 } });
        expect(nokey.message).toMatch(/has no setting "speed"/);
    });
});

describe('(c) a run from each door sends the same setting:<key> inputs', () => {
    it('shot (Make box Video · card Make it · Properties): the ONE card run reads the shot\'s choices', () => {
        const runner = src('src/components/vpb/ltx/use-segment-runner.ts');
        expect(runner).toMatch(/choicesFor\(\{ shotId: seg\.id \}, cell\.modelId\)/);
        expect(src('src/lib/make-box/make-run.ts')).toMatch(/make\(shotId, go\.pin\)/); // the box runs the card's own maker
    });
    it('Make box Picture → generateImage settings (the ONE picture tool) → providerOptions.makerSettings', async () => {
        setMakerChoice({ runId: PICTURE_RUN }, { id: 'pic-recipe', settings: [MAN.settings!.find((s) => s.key === 'cfg')!] }, 'cfg', 1.3);
        const settings = pictureChoicesOf('comfyui|pic-recipe');
        let sent: Record<string, unknown> = {};
        const deps = { execute: async (a: { args: Record<string, unknown> }) => { sent = a.args; return { status: 'done', result: { ok: false, message: 'stub' } }; } } as unknown as MakeRunDeps;
        await runPictureTakes({ prompt: 'x', providerId: 'comfyui|pic-recipe', aspectRatio: '16:9', quality: 'hd', ...(settings ? { settings } : {}) }, 1, deps, () => {});
        expect(toSettingInputs(sent.settings as never)).toEqual({ 'setting:cfg': 1.3 });
        expect(src('src/components/assistant-director/MakeBox.tsx')).toMatch(/const settings = pictureChoicesOf\(cell\.cellId\)/);
        expect(src('src/lib/assistant-director/ad-media.ts')).toMatch(/\.\.\.\(makerSettings \? \{ makerSettings \} : \{\}\)/);
        expect(src('src/lib/image-make.ts')).toMatch(/makerSettings: input\.makerSettings/);
    });
    it('tool card → runFinishingCard sends the card\'s choices as makerSettings; clip tool window → toSettingInputs', () => {
        expect(src('src/components/vpb/ltx/finishing-card-run.ts')).toMatch(/choicesFor\(\{ runId: cardId \}, recipe\)[\s\S]{0,80}settings\.makerSettings = c/);
        expect(src('src/components/vpb/ltx/GpuToolWindow.tsx')).toMatch(/settings: choicesFor\(\{ clipId: a\.clipId \}, recipe\)/);
        expect(src('src/lib/studio-bridge/manifests/comfyui.ts')).toMatch(/toSettingInputs\(opts\.makerSettings/);
    });
    it('the same choices make the same inputs bag at every door', () => {
        freshShot();
        setMakerChoice({ shotId: 'shot-G' }, MAN, 'cfg', 1.2);
        setMakerChoice({ runId: 'card-x' }, MAN, 'cfg', 1.2);
        setMakerChoice({ clipId: 'clip-x' }, MAN, 'cfg', 1.2);
        setMakerChoice({ runId: PICTURE_RUN }, MAN, 'cfg', 1.2);
        const bags = [{ shotId: 'shot-G' }, { runId: 'card-x' }, { clipId: 'clip-x' }, { runId: PICTURE_RUN }].map((t) => toSettingInputs(choicesFor(t, GPU)));
        for (const b of bags) expect(b).toEqual({ 'setting:cfg': 1.2 });
    });
});

describe('(d) every result card shows Settings used + Words sent to the model', () => {
    it('THE result record: both, even for a result with no record', async () => {
        for (const rec of [null, { [WORDS_SENT]: 'a dog runs', Engine: 'x' }]) {
            const el = await draw(<TakeSettingsList settings={rec} />);
            expect(el.textContent).toContain(SETTINGS_USED);
            expect(el.textContent).toContain(WORDS_SENT);
            act(() => root?.unmount()); host?.remove();
        }
    });
    it('every result card mounts it: shot card back, Properties, the Make box / AD chat card, the tool cards', () => {
        expect(src('src/components/vpb/SegmentCard.tsx')).toMatch(/<TakeSettingsList settings=\{takes\.settings\}/);
        expect(src('src/components/vpb/SegmentSettings.tsx')).toMatch(/<TakeSettingsList settings=\{takes\.settings\} muted/);
        expect(src('src/components/assistant-director/MakeBox.tsx')).toMatch(/<TakeSettingsList settings=\{resultRecord\(r\)\}/);
        expect(src('src/components/vpb/MuybridgeFinishingNode.tsx')).toMatch(/<TakeSettingsList settings=\{versions\[currentVersion\]\?\.made\}/);
        expect(src('src/lib/assistant-director/ad-media.ts')).toMatch(/made: record/);
        expect(src('src/components/vpb/ltx/finishing-card-run.ts')).toMatch(/finishingRecord\(engine, settings, result\.madeWith\)/);
    });
});

/* (e)/(f) maker-length-builds 7a–7c (2026-11-15): GPU sound shots + GPU lip-sync get the SAME rows at their doors, and a
   clip tool's / tool card's / the picture box's choices are saved WITH THE FILM (by clip id / card id + recipe). */
describe('(e) GPU sound shots and GPU lip-sync show the same maker settings', () => {
    it('a GPU sound shot: Properties + the shot card back draw the sound recipe\'s rows', async () => {
        const t2a = WITH.find((m) => m.id === 'ltx-2.5-t2a-v1')!;
        expect(t2a, 'the GPU sound recipe has settings').toBeTruthy();
        useSegments.setState({ segments: [shot({ id: 'shot-S', job: 'sound-effects', modelPick: 'comfyui|ltx-2.5-t2a-v1' } as Partial<Segment>)] });
        const back = rowsOf(await draw(<MakerSettingsFold recipe="ltx-2.5-t2a-v1" target={{ shotId: 'shot-S' }} readOnly />));
        expect(back).toEqual(want(t2a));
        expect(src('src/components/vpb/SegmentSettings.tsx')).toMatch(/\{sound && shotRecipeId\(seg\) && <ShotMakerSettings seg=\{seg\} recipe=\{shotRecipeId\(seg\)!\} \/>\}/);
        expect(src('src/components/vpb/SegmentCard.tsx')).toMatch(/\n\s*<MakerSettingsFold recipe=\{shotRecipeId\(seg\)\} target=\{\{ shotId: seg\.id \}\} readOnly \/>/);
    });
    it('GPU lip-sync: the shot\'s lip-sync row draws the recipe\'s rows, by the shot\'s id', async () => {
        const lip = WITH.find((m) => m.id === 'ltx-2.5-lipsync-v1')!;
        const rows = rowsOf(await draw(<MakerSettingsFold recipe="ltx-2.5-lipsync-v1" target={{ runId: 'lipsync:row-1' }} />));
        expect(rows).toEqual(want(lip));
        expect(src('src/components/vpb/MuybridgeCard.tsx')).toMatch(/<MakerSettingsFold recipe=\{state\.lipsyncEngine\.split\('\|'\)\[1\]\} target=\{\{ runId: lipsyncRunId\(shotRowId\) \}\}/);
    });
});

describe('(f) clip-tool / tool-card / picture-box choices are saved with the film', () => {
    it('written per project (st:maker-choices:<id>, loaded on open with the shots), merged, read back by every door', async () => {
        const { getProjectData, PROJECT_DATA_PREFIXES } = await import('@/lib/project-data-store');
        const { makerChoicesKey } = await import('@/lib/maker-choices');
        expect(PROJECT_DATA_PREFIXES).toContain('st:maker-choices:');
        const before = useSegments.getState().projectId;
        useSegments.setState({ projectId: 'proj-lock' });
        try {
            setMakerChoice({ clipId: 'clip-9' }, MAN, 'cfg', 1.2);
            setMakerChoice({ runId: 'card-7' }, MAN, 'enhancePrompt', false);
            setMakerChoice({ runId: PICTURE_RUN }, MAN, 'cfg', 1.1);
            const saved = JSON.parse(getProjectData(makerChoicesKey('proj-lock'))!) as Record<string, Record<string, unknown>>;
            expect(saved[`clip-9|${MAN.id}`]).toEqual({ cfg: 1.2 });
            expect(saved[`run:card-7|${MAN.id}`]).toEqual({ enhancePrompt: false });
            expect(saved[`run:${PICTURE_RUN}|${MAN.id}`]).toEqual({ cfg: 1.1 });
            expect(choicesFor({ clipId: 'clip-9' }, MAN.id)).toEqual({ cfg: 1.2 });
            setMakerChoice({ clipId: 'clip-9' }, MAN, 'cfg', undefined); // back to the maker default = the entry goes
            expect(JSON.parse(getProjectData(makerChoicesKey('proj-lock'))!)[`clip-9|${MAN.id}`]).toBeUndefined();
            expect(choicesFor({ runId: 'card-7' }, MAN.id)).toEqual({ enhancePrompt: false }); // the other entries stay
        } finally { useSegments.setState({ projectId: before }); }
    });
});

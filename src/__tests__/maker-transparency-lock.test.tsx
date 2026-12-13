// @vitest-environment jsdom
/* LOCK — MAKER TRANSPARENCY (owner rule 2026-11-14, handoffs/OWNER-RULE-maker-recipes.md: "the tools need to be
   transparent to the user; this is the most important part. Defaults = how the manufacturer says."). LOCKS.md row.
     A. Every manifest `settings` row renders a control with its maker default + a reset (fixture manifests AND every
        installed recipe that has settings) — built from the rows, never per recipe.
     B. The choice reaches the inputs bag as `setting:<key>` (shot: Studio Bridge comfyui; tool: runGpuTool).
     C. The take shows the effective words read from the GPU's history; a recipe with no effective-prompt node SAYS so
        (never the typed words as if they ran).
     D. The app's OWN rewrite (Enhance prompt, beat line, @names) is shown on the take, never silent.
     E. Lip-sync on your GPU sends driving_audio / source_image / duration (8n+1 frames, never shorter than the voice).
     F. Text-to-audio on your GPU sends prompt + duration, always. */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import type { MakerManifestPart } from '@/lib/maker-settings';
import { MakerSettingsRows } from '@/components/vpb/MakerSettingsRows';
import { TakeWords } from '@/components/vpb/TakeSettingsList';
import { madeWithFromHistory, madeWithRows, appWordsOf, NOT_REPORTED, WORDS_SENT, WORDS_TYPED, APP_REWRITE, checkChoices } from '@/lib/maker-readback';
import { lipsyncRecipeInputs } from '@/lib/ai/lipsync-router';
import { voiceRecipeInputs, sfxRecipeInputs } from '@/lib/ai/audio-router';
import { shotProviderOptions } from '@/lib/ai/video-provider-options';
import { comfyUIManifest } from '@/lib/studio-bridge/manifests/comfyui';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const ROOT = process.cwd();

const FIXTURE: MakerManifestPart = {
    id: 'fixture', effectivePromptNode: '5544', enhancerSystemPrompt: 'ltx2-t2v',
    settings: [
        { key: 'modelBuild', label: 'Model build', makerDefault: 'bf16', doc: 'd', options: [
            { value: 'bf16', label: 'BF16', writes: [{ nodeId: '4', fieldName: 'unet_name', value: 'a-bf16' }] },
            { value: 'int8', label: 'INT8', writes: [{ nodeId: '4', fieldName: 'unet_name', value: 'a-int8' }] }] },
        { key: 'enhancePrompt', label: 'Prompt Enhance', makerDefault: true, doc: 'd', targets: [{ nodeId: '1', fieldName: 'switch' }] },
        { key: 'cfg', label: 'CFG', makerDefault: 1, min: 1, max: 1.5, step: 0.05, doc: 'd', targets: [{ nodeId: '2', fieldName: 'cfg' }] },
        { key: 'controlType', label: 'Control', makerDefault: 'depth', doc: 'd', options: [
            { value: 'depth', label: 'Depth' }, { value: 'canny', label: 'Edges' }, { value: 'pose', label: 'Pose' }, { value: 'x', label: 'Other' }], targets: [{ nodeId: '3', fieldName: 'mode' }] },
        { key: 'triggerPhrase', label: 'Trigger phrase', makerDefault: 'COLORIZE', doc: 'd', targets: [{ nodeId: '5', fieldName: 'text' }] },
    ],
};

let root: Root | null = null, host: HTMLDivElement | null = null;
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; });
function draw(el: React.ReactElement): HTMLDivElement {
    host = document.createElement('div'); document.body.appendChild(host);
    root = createRoot(host);
    act(() => root!.render(el));
    return host;
}

/** Every installed recipe manifest that has maker settings (the other job is filling them; 0 is fine today). */
function installedWithSettings(): MakerManifestPart[] {
    const dir = join(ROOT, 'workflows');
    return readdirSync(dir).filter((d) => !d.startsWith('_') && existsSync(join(dir, d, 'manifest.json')))
        .map((d) => JSON.parse(readFileSync(join(dir, d, 'manifest.json'), 'utf8')) as MakerManifestPart)
        .filter((m) => m.settings?.length);
}

describe('A. every maker setting renders a control with its maker default + reset', () => {
    for (const m of [FIXTURE, ...installedWithSettings()]) {
        it(`${m.id}: ${m.settings!.length} rows, each with a control, "maker: …" and ↺`, () => {
            const onSet = vi.fn();
            const el = draw(<MakerSettingsRows manifest={m} choices={{}} onSet={onSet} />);
            const rows = [...el.querySelectorAll('[data-maker-key]')];
            // rows with `onlyWhen` show only while their condition holds (maker-length-builds); with it on, every row.
            const shown = m.settings!.filter((s) => !s.onlyWhen || m.settings!.find((x) => x.key === s.onlyWhen!.key)?.makerDefault === s.onlyWhen.value);
            expect(rows.map((r) => r.getAttribute('data-maker-key'))).toEqual(shown.map((s) => s.key));
            for (const r of rows) {
                expect(r.querySelector('[data-maker-default]')?.textContent).toMatch(/^maker: ./);
                const reset = r.querySelector('button[data-maker-reset]') as HTMLButtonElement | null;
                expect(reset && !reset.hidden && reset.style.display !== 'none').toBe(true);
                expect(r.querySelector('button:not([data-maker-reset]), input, select')).toBeTruthy();
            }
        });
    }
    it('a changed value is marked and ↺ sends it back to the maker default; the model build says the owner words', () => {
        const onSet = vi.fn();
        const el = draw(<MakerSettingsRows manifest={FIXTURE} choices={{ cfg: 1.3, modelBuild: 'int8' }} onSet={onSet} />);
        const cfg = el.querySelector('[data-maker-key="cfg"]')!;
        expect(cfg.className).toMatch(/is-changed/);
        act(() => (cfg.querySelector('[data-maker-reset]') as HTMLButtonElement).click());
        expect(onSet).toHaveBeenCalledWith('cfg', undefined);
        const build = el.querySelector('[data-maker-key="modelBuild"]')!;
        expect(build.textContent).toContain('Full quality (BF16)');
        expect(build.textContent).toContain('Low memory (INT8)');
        // the CFG slider is centred on the maker default (1 → 0.5..1.5) and never offers more than the maker's max
        const range = cfg.querySelector('input[type=range]') as HTMLInputElement;
        expect((Number(range.min) + Number(range.max)) / 2).toBeCloseTo(1);
    });
    it('a refused choice is loud', () => {
        expect(() => checkChoices(FIXTURE, { cfg: 3 })).toThrow(/between 1 and 1.5/);
        expect(() => checkChoices(FIXTURE, { speed: 1 } as never)).toThrow(/has no setting "speed"/);
    });
});

describe('B. the choice reaches the inputs bag as setting:<key>', () => {
    it('shot → providerOptions.makerSettings → the comfyui recipe inputs', () => {
        const o = shotProviderOptions({ capability: 'text-to-video', prompt: 'x', makerSettings: { cfg: 1.2, enhancePrompt: false } } as never);
        expect(o?.makerSettings).toEqual({ cfg: 1.2, enhancePrompt: false });
        const wire = comfyUIManifest.requestTransformer!({ type: 'video', capability: 'text-to-video', prompt: 'x', providerOptions: o } as never) as { body: { __comfyInputs: Record<string, unknown> } };
        expect(wire.body.__comfyInputs['setting:cfg']).toBe(1.2);
        expect(wire.body.__comfyInputs['setting:enhancePrompt']).toBe(false);
    });
    it('GPU clip tool → runGpuTool sends the clip choices with toSettingInputs; the runner reads the history back', () => {
        const src = readFileSync(join(ROOT, 'src/components/vpb/ltx/use-segment-runner.ts'), 'utf8');
        expect(src).toMatch(/\.\.\.inputs, \.\.\.toSettingInputs\(choices\)/);
        expect(src).toMatch(/runWorkflowRead\(spec\.recipe/);
        expect(src).toMatch(/makerSettings \? \{ makerSettings \}/);
    });
});

const HISTORY = {
    prompt: [1, 'p', { '1': { inputs: { switch: true } }, '2': { inputs: { cfg: 1.25 } }, '3': { inputs: { mode: 'depth' } }, '4': { inputs: { unet_name: 'a-int8' } }, '5': { inputs: { text: 'COLORIZE' } } }],
    outputs: { '5544': { text: ['A golden retriever bounds through tall grass at dusk, warm rim light.'] } },
};

describe('C. the take shows the effective words from the GPU history', () => {
    it('words + settings are read from what RAN (history), the typed words beside them', () => {
        const m = madeWithFromHistory(FIXTURE, HISTORY);
        expect(m.effectivePrompt).toMatch(/^A golden retriever/);
        expect(m.settings.find((s) => s.key === 'cfg')).toMatchObject({ value: 1.25, changed: true });
        expect(m.settings.find((s) => s.key === 'modelBuild')).toMatchObject({ value: 'int8', words: 'Low memory (INT8)', changed: true });
        const rows = madeWithRows(m, { typed: 'a dog in grass', sent: 'a dog in grass', rewrites: [] });
        expect(rows[WORDS_SENT]).toMatch(/^A golden retriever/);
        expect(rows[WORDS_TYPED]).toBe('a dog in grass');
        const el = draw(<TakeWords settings={rows} />);
        expect(el.querySelector('[data-words-sent]')?.textContent).toMatch(/^A golden retriever/);
        expect(el.querySelector('[data-words-typed]')?.textContent).toBe('a dog in grass');
        expect(el.querySelector('[data-enhancer-told] pre')?.textContent).toMatch(/Creative Assistant/);
    });
    it('no effective-prompt node → "doesn\'t report its final words", never the typed words as sent', () => {
        const m = madeWithFromHistory({ id: 'n', settings: [] }, HISTORY);
        const rows = madeWithRows(m, { typed: 'a dog in grass', sent: 'a dog in grass', rewrites: [] });
        expect(rows[WORDS_SENT]).toBe(NOT_REPORTED);
        const el = draw(<TakeWords settings={rows} />);
        expect(el.querySelector('[data-words-sent]')?.textContent).toBe(NOT_REPORTED);
        expect(el.querySelector('[data-words-typed]')?.textContent).toBe('a dog in grass');
    });
});

describe('D. the app\'s own rewrite is shown, never silent', () => {
    it('Enhance prompt + the beat line are named on the take', () => {
        const w = appWordsOf({ prompt: 'a dog', enhancePrompt: true }, 'a dog', 'A dog bounds…\nThe music drives the motion…');
        expect(w.rewrites.join(' ')).toMatch(/Enhance prompt/);
        expect(w.rewrites.join(' ')).toMatch(/Beat sync/);
        const rows = madeWithRows(undefined, w);
        expect(rows[APP_REWRITE]).toMatch(/Enhance prompt/);
        expect(rows[WORDS_SENT]).toBe('A dog bounds…\nThe music drives the motion…');
        const el = draw(<TakeWords settings={rows} />);
        expect(el.querySelector('[data-app-rewrite]')?.textContent).toMatch(/Enhance prompt/);
    });
    it('the shot runner records the app words on every take it lands', () => {
        const src = readFileSync(join(ROOT, 'src/components/vpb/ltx/use-segment-runner.ts'), 'utf8');
        expect(src.match(/madeWithRows\(r\.madeWith, words\)/g)?.length).toBe(2);
        expect(src).toMatch(/const words = appWordsOf\(seg, prompt, syncedPrompt\)/);
    });
});

describe('E. lip-sync on your GPU', () => {
    it('sends driving_audio / source_image / duration covering the voice in 8n+1 frames', () => {
        const i = lipsyncRecipeInputs({ audioUrl: 'a.wav', imageUrl: 'face.png', duration: 7.3 });
        expect(Object.keys(i).sort()).toEqual(['driving_audio', 'duration', 'source_image']);
        const frames = Number(i.duration) * 24;
        expect(Math.abs(frames - Math.round(frames))).toBeLessThan(1e-6);
        expect(Math.round(frames) % 8).toBe(1);
        expect(Number(i.duration)).toBeGreaterThanOrEqual(7.3);
        expect(() => lipsyncRecipeInputs({ audioUrl: 'a.wav', videoUrl: 'v.mp4', duration: 3 })).toThrow(/animates a picture/);
    });
    it('the recipe really has those roles; audio-to-lipsync reaches it', async () => {
        const m = JSON.parse(readFileSync(join(ROOT, 'workflows/video-lipsync-ltx25/manifest.json'), 'utf8')) as { capability: string; inputs: { role?: string }[] };
        for (const r of ['driving_audio', 'source_image', 'duration']) expect(m.inputs.some((x) => x.role === r)).toBe(true);
        const { findWorkflowsForCapability } = await import('@/lib/ai/comfyui-loader');
        expect((await findWorkflowsForCapability('audio-to-lipsync')).map((x) => x.capability)).toContain(m.capability);
    });
});

describe('F. text-to-audio on your GPU', () => {
    it('voice + sfx send prompt + duration, always', () => {
        expect(voiceRecipeInputs({ text: 'the tide is coming in' })).toEqual({ prompt: 'the tide is coming in', duration: 2 });
        expect(voiceRecipeInputs({ text: 'hi', durationSec: 4 })).toEqual({ prompt: 'hi', duration: 4 });
        expect(sfxRecipeInputs({ prompt: 'rain' })).toEqual({ prompt: 'rain', duration: 5 });
    });
    it('the T2A recipe takes prompt + duration; speech reaches a recipe', async () => {
        const m = JSON.parse(readFileSync(join(ROOT, 'workflows/video-audio-t2a/manifest.json'), 'utf8')) as { inputs: { role?: string }[] };
        for (const r of ['prompt', 'duration']) expect(m.inputs.some((x) => x.role === r)).toBe(true);
        const { findWorkflowsForCapability } = await import('@/lib/ai/comfyui-loader');
        expect((await findWorkflowsForCapability('text-to-speech')).length).toBeGreaterThan(0);
        expect((await findWorkflowsForCapability('text-to-sfx')).length).toBeGreaterThan(0);
    });
});

/* G (maker-length-builds 7a/7c, 2026-11-15): GPU sound + lip-sync run on the SERVER (createComfyUIExecute): the cell's own
   recipe runs with the user's `setting:` choices, and what really ran is read back from that run's /history. */
describe('G. GPU sound / lip-sync on the server: choices in, read-back out (resumed runs included)', () => {
    const src = (p: string) => readFileSync(join(ROOT, p), 'utf8');
    it('createComfyUIExecute runs the named recipe with the choices and returns madeWith read from /history', async () => {
        const { encodeComfyKey } = await import('@/lib/studio-bridge/comfy-auth');
        const { createComfyUIExecute } = await import('@/lib/ai/comfyui-loader');
        let sent: Record<string, { inputs: Record<string, unknown> }> | undefined;
        vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
            const url = String(input);
            const j = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
            if (url.endsWith('/queue')) return j({ queue_running: [], queue_pending: [] });
            if (url.endsWith('/prompt')) { sent = JSON.parse(String(init?.body)).prompt; return j({ prompt_id: 'p1' }); }
            if (url.includes('/history/p1')) return j({ p1: { status: { completed: true }, prompt: [0, 'p1', sent],
                outputs: { 9012: { audio: [{ filename: 'a.flac', type: 'output' }] }, 13: { text: ['heavy rain on a tin roof, close'] } } } });
            return j({});
        }));
        try {
            const run = createComfyUIExecute<{ prompt: string; recipeId: string; makerSettings: Record<string, number> }, { audioUrl: string }>(
                'text-to-sfx', (r) => ({ prompt: r.prompt, duration: 5 }), (url) => ({ audioUrl: url }));
            const out = await run({ prompt: 'rain', recipeId: 'ltx-2.5-t2a-v1', makerSettings: { cfg: 1.25 } }, encodeComfyKey('https://pod.example.com', 'tok'));
            expect(sent?.['5567'].inputs.cfg, 'the choice ran').toBe(1.25);
            expect(out.madeWith?.recipe).toBe('ltx-2.5-t2a-v1');
            expect(out.madeWith?.settings.find((s) => s.key === 'cfg')).toMatchObject({ value: 1.25, changed: true });
            expect(madeWithRows(out.madeWith, { typed: 'rain', sent: 'rain', rewrites: [] })[WORDS_SENT]).toBe('heavy rain on a tin roof, close');
        } finally { vi.unstubAllGlobals(); }
    });
    it('the routes carry the choices (plain values only) and the routers carry the read-back back', () => {
        for (const r of ['route-sfx', 'route-voice', 'route-music', 'route-lipsync']) {
            expect(src(`src/app/api/${r}/route.ts`), r).toMatch(/makerSettings: makerChoicesOf\(body\.makerSettings\)/);
        }
        expect(src('src/lib/ai/audio-router.ts')).toMatch(/recipeId: cell\.cellId\.split\('\|'\)\[1\], makerSettings: input\.makerSettings/);
        expect(src('src/lib/ai/lipsync-router.ts')).toMatch(/return done\(out\.videoUrl, out\.madeWith\)/);
        // the client: the shot's choices go with a GPU sound run and its take records what ran
        const runner = src('src/components/vpb/ltx/use-segment-runner.ts');
        expect(runner).toMatch(/choicesFor\(\{ shotId: seg\.id \}, soundRecipe\)/);
        expect(runner).toMatch(/\.\.\.soundSettings\(seg, data\.provider \?\? 'sound', len\), \.\.\.madeWithRows\(data\.madeWith, soundWords\)/);
        // lip-sync: the door's choices (by the shot's id) go with the run; the words that ran are shown on the card
        expect(src('src/lib/performance-actions.ts')).toMatch(/choicesFor\(\{ runId: o\.choicesRunId \}, recipe\)/);
        expect(src('src/components/vpb/MuybridgeCard.tsx')).toMatch(/<TakeWords settings=\{state\.talkingHeadWords\} \/>/);
    });
    it('still running → resumed later: the poll result keeps the read-back and the landed take records it', async () => {
        const { parsePollResult } = await import('@/components/vpb/ltx/use-segment-runner');
        const mw = { recipe: 'r', settings: [], reportsWords: true, effectivePrompt: 'w' };
        expect(parsePollResult(true, 200, { done: true, outputUrl: 'u', metadata: { madeWith: mw } })).toEqual({ kind: 'done', url: 'u', madeWith: mw });
        expect(src('src/components/vpb/ltx/use-segment-runner.ts')).toMatch(/await landSavedTake\(segmentId, sn, url, engine, outcome\.madeWith[,)]/);
    });
});

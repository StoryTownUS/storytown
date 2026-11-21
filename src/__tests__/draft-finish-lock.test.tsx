// @vitest-environment jsdom
/* LOCK — DRAFT, THEN FINISH IN HIGH QUALITY (owner GO 2026-11-15, job draft-finish; LOCKS.md row "DRAFT, THEN FINISH").
   LTX's own two-pass method (docs.ltx.io usage-guides/two-stage-generation), nothing invented:
     (a) every LTX take is labelled "Draft" / "Final" + its real pixels FROM the take's record — the recipe that ran
         (read back from the GPU, `Recipe`) + the probed file size — never a guess (no record = no label);
     (b) the ONE button exists only on a Draft LTX take, and says the size it reaches ("→ 1920×1088");
     (c) it runs the chosen stage-2 recipe (ltx-2.5-upscale-2x = latent x2 upscaler + 3 refine steps, distilled, CFG 1)
         on THAT take by id, with the draft's words + seed;
     (d) the result is a NEW take of the same clip, the draft kept;
     (e) no GPU → a plain refusal, never a paid route;
     (f) the AD's door is the same runner, and its take read-back says the draft line;
     (g) maker-official-match is still green for that recipe. */
import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { takeGrade, finishButton, finishCarry, finishRefusal, finishSize, draftLine, FINISH_RECIPE, FINISH_TOOL, DRAFT_RECIPES } from '@/lib/draft-finish';
import { LTX_GPU_TOOLS, gpuToolInputs } from '@/lib/ltx-gpu-tools';
import { CLIP_TOOLS } from '@/lib/clip-tools';
import { madeWithRows, RECIPE_RAN } from '@/lib/maker-readback';
import { DraftFinishLine, finishThisTake } from '@/components/vpb/DraftFinish';
import { TakeSettingsList } from '@/components/vpb/TakeSettingsList';
import { GPU_TOOL_WINDOW_EVENT } from '@/components/vpb/ltx/GpuToolWindow';
import { registerClipKeyReader, registerGpuToolRunner } from '@/components/vpb/ltx/muybridge-handle';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { MAKER_OFFICIAL_MAP } from '@/lib/maker-official-map';

const read = (p: string) => readFileSync(p, 'utf8');
const DRAFT: Record<string, string> = {
    Model: 'LTX-2.5 Draft · your GPU', Resolution: '960×544', Length: '5.0 s', 'Frame rate': '24 fps', Seed: '1234',
    [RECIPE_RAN]: 'ltx-2.5-text-image-to-video-v2-draft', 'Words sent to the model': 'A red fox runs through tall wet grass at dawn…',
    'Words you typed': 'a fox runs', 'Length made': 'Set 5 s · actual: 5.04 s (121 frames)',
};
const FINAL = { ...DRAFT, Resolution: '1920×1088', [RECIPE_RAN]: FINISH_RECIPE };
const TWO_STAGE = { ...DRAFT, Resolution: '1920×1088', [RECIPE_RAN]: 'ltx-2.5-two-stage-hires-v1' };

let root: Root | null = null, host: HTMLDivElement | null = null;
const draw = (el: React.ReactElement) => { host = document.createElement('div'); document.body.appendChild(host); act(() => { root = createRoot(host!); root.render(el); }); return host; };
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; registerClipKeyReader(null); registerGpuToolRunner(null); delete process.env.NEXT_PUBLIC_COMFYUI_URL; });
/** The tool table row, made ready for the length of `fn` (it stays grayed in the app until its smoke passes). */
async function whileReady<T>(fn: () => Promise<T> | T): Promise<T> {
    const t = LTX_GPU_TOOLS[FINISH_TOOL]!; const was = t.ready;
    t.ready = true;
    try { return await fn(); } finally { t.ready = was; }
}

describe('(a) the label comes from the take\'s recipe + its real pixels', () => {
    it('Draft / Final with W×H and length; no recipe or no real size = no label', () => {
        expect(takeGrade(DRAFT)?.label).toBe('Draft · 960×544 · 5.0 s');
        expect(takeGrade(FINAL)?.label).toBe('Final · 1920×1088 · 5.0 s');
        expect(takeGrade(TWO_STAGE)?.grade).toBe('Final');
        expect(takeGrade({ ...DRAFT, [RECIPE_RAN]: 'ltx-2.5-i2v-single-stage-distilled-draft' })?.grade).toBe('Draft');
        expect(takeGrade({ ...DRAFT, [RECIPE_RAN]: '' }), 'no recorded recipe').toBeNull();
        expect(takeGrade({ ...DRAFT, Resolution: '720p (asked)' }), 'a size that was only asked, never read').toBeNull();
        expect(takeGrade({ ...DRAFT, [RECIPE_RAN]: 'ltx-relight' }), 'a clip tool is neither').toBeNull();
        expect([...DRAFT_RECIPES].sort()).toEqual(['ltx-2.5-i2v-single-stage-distilled-draft', 'ltx-2.5-text-image-to-video-v2-draft']);
    });
    it('the recipe row is written from the GPU\'s own read-back, and never drawn as a code name', () => {
        const rows = madeWithRows({ recipe: 'ltx-2.5-text-image-to-video-v2-draft', settings: [], reportsWords: true, effectivePrompt: 'x' }, { typed: 'x', sent: 'x', rewrites: [] });
        expect(rows[RECIPE_RAN]).toBe('ltx-2.5-text-image-to-video-v2-draft');
        const el = draw(<TakeSettingsList settings={DRAFT} />);
        expect(el.textContent).not.toContain('ltx-2.5-text-image-to-video-v2-draft');
    });
});

describe('(b) the ONE button: only on a Draft LTX take, says where it goes', () => {
    it('Draft → the label + one button "Finish in high quality → 1920×1088"; Final / unknown → no button', async () => {
        process.env.NEXT_PUBLIC_COMFYUI_URL = 'http://gpu.test:8188';
        await whileReady(() => {
            const el = draw(<DraftFinishLine clipId="c1" take={1} settings={DRAFT} />);
            expect(el.querySelector('[data-take-grade]')?.textContent).toContain('Draft · 960×544 · 5.0 s');
            const btns = el.querySelectorAll('button');
            expect(btns.length).toBe(1);
            expect(btns[0].textContent).toBe('Finish in high quality → 1920×1088');
            expect((btns[0] as HTMLButtonElement).disabled).toBe(false);
        });
        act(() => root?.unmount()); host?.remove();
        const fin = draw(<DraftFinishLine clipId="c1" take={2} settings={FINAL} />);
        expect(fin.textContent).toBe('Final · 1920×1088 · 5.0 s');
        expect(fin.querySelector('button')).toBeNull();
        expect(finishButton(takeGrade(TWO_STAGE), { hasGpu: true }).show).toBe(false);
        expect(finishButton(null, { hasGpu: true }).show).toBe(false);
        expect(finishSize({ width: 960, height: 544 })).toEqual({ width: 1920, height: 1088 });
    });
    it('the drawn surfaces: shot card back, Properties "This take", the Make box result card (chat + AD drawer)', () => {
        for (const f of ['src/components/vpb/SegmentCard.tsx', 'src/components/vpb/SegmentSettings.tsx', 'src/components/assistant-director/MakeBox.tsx']) {
            expect(read(f), f).toMatch(/<DraftFinishLine clipId=\{[^}]+\} take=\{[^}]+\} settings=\{[^}]+\} \/>/);
        }
        expect(read('src/components/assistant-director/ADTakesDrawer.tsx'), 'the drawer shows the SAME MakeResultCard').toMatch(/<MakeResultCard r=\{r\} inDrawer \/>/);
    });
});

describe('(c) it runs LTX\'s stage 2 on THAT take, with the draft\'s words + seed', () => {
    it('the chosen recipe = the latent x2 upscale + refine of LTX\'s two-stage file, distilled, CFG 1', () => {
        const t = LTX_GPU_TOOLS[FINISH_TOOL]!;
        expect(t.recipe).toBe(FINISH_RECIPE);
        expect(t.size).toBe('x2');
        const man = JSON.parse(read('workflows/ltx-upscale-2x/manifest.json'));
        expect(man.id).toBe(FINISH_RECIPE);
        expect(man.source.file).toBe('vendor/ltx-official/2.5/LTX-2.5_T2V_I2V_Two_Stage_Distilled.json');
        const g = JSON.parse(read('workflows/ltx-upscale-2x/workflow.json')) as Record<string, { class_type: string; inputs: Record<string, unknown> }>;
        const nodes = Object.values(g);
        expect(nodes.some((n) => n.class_type === 'LTXVLatentUpsampler')).toBe(true);
        expect(nodes.some((n) => n.inputs.model_name === 'ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors')).toBe(true);
        expect(nodes.filter((n) => typeof n.inputs.unet_name === 'string').every((n) => /distilled/.test(String(n.inputs.unet_name)))).toBe(true);
        expect(nodes.filter((n) => n.class_type === 'CFGGuider').every((n) => n.inputs.cfg === 1)).toBe(true);
        expect(man.settings.find((s: { key: string }) => s.key === 'cfg').makerDefault).toBe(1);
    });
    it('the draft\'s words + seed reach the recipe\'s roles', () => {
        const c = finishCarry(DRAFT);
        expect(c).toEqual({ words: 'a fox runs', seed: 1234, fps: 24 });
        const i = gpuToolInputs(LTX_GPU_TOOLS[FINISH_TOOL]!, { width: 960, height: 544 }, { words: c.words, seed: c.seed });
        expect(i.motion_prompt).toBe('a fox runs');
        expect(i.seed).toBe(1234);
        const roles = JSON.parse(read('workflows/ltx-upscale-2x/manifest.json')).inputs.map((x: { role: string }) => x.role);
        expect(roles).toEqual(expect.arrayContaining(['source_video', 'motion_prompt', 'seed', 'fps']));
    });
    it('the button opens the maker-settings window for THAT take by its id, and Run carries the id to the runner', async () => {
        registerClipKeyReader(((id: string) => (id === 'c1' ? { kind: 'video', mediaKey: 'k2', takes: [
            { take: 1, key: 'vault-draft-1', active: true, settings: DRAFT }, { take: 2, key: 'vault-2', active: false, settings: FINAL }] } : null)) as never);
        const asked = new Promise<{ toolId: string; clipId: string; takeId?: string; makes?: string }>((res) =>
            window.addEventListener(GPU_TOOL_WINDOW_EVENT, (e) => res((e as CustomEvent).detail), { once: true }));
        finishThisTake('c1', 1, DRAFT);
        const a = await asked;
        expect(a).toMatchObject({ toolId: FINISH_TOOL, clipId: 'c1', takeId: 'vault-draft-1' });
        expect(a.makes).toContain('→ 1920×1088');
        const win = read('src/components/vpb/ltx/GpuToolWindow.tsx');
        expect(win, 'the window shows MakerSettingsRows (LTX defaults)').toMatch(/<MakerSettingsRows manifest=\{manifest\}/);
        expect(win, 'Run sends the whole ask (takeId included)').toMatch(/detail: \{ \.\.\.a, words, settings:/);
        const runner = read('src/components/vpb/ltx/use-segment-runner.ts');
        expect(runner, 'the window event reaches runGpuTool with the take id').toMatch(/\.\.\.\(d\.takeId \? \{ takeId: d\.takeId \} : \{\}\)/);
        expect(runner, 'runGpuTool refuses a non-draft and carries the draft\'s words + seed').toMatch(/if \(spec\.fromDraft\) \{[\s\S]{0,400}finishRefusal\(takeGrade\(draft\)[\s\S]{0,200}carry = finishCarry\(draft\)/);
        expect(runner).toMatch(/opts\.words \?\? carry\?\.words/);
        expect(runner).toMatch(/seed: carry\?\.seed/);
    });
});

describe('(d) the result is a NEW take of the same clip; the draft is kept', () => {
    it('runGpuTool lands every video tool result with applyGeneratedTake on the clip\'s own asset (adds a take, never replaces)', () => {
        const runner = read('src/components/vpb/ltx/use-segment-runner.ts');
        const body = runner.slice(runner.indexOf('const runGpuTool = useCallback'), runner.indexOf('registerGpuToolRunner((toolId'));
        expect(body).toMatch(/pinAssetPath\(asset\.id, asset\.path\);\s*actions\.applyGeneratedTake\(asset\.id, \{ path: url,[\s\S]{0,200}\}, clip\.id\)/);
        expect(body).not.toMatch(/removeTake|deleteTake|replaceTake/);
        const reducer = read('src/vendor/ltx-editor/frontend/views/editor/editor-actions.ts');
        expect(reducer).toMatch(/applyGeneratedTake/);
    });
});

describe('(e) no GPU → plain refusal, never a paid route', () => {
    it('the button says "Needs your cloud GPU"; the run refuses before anything is sent', () => {
        const el = draw(<DraftFinishLine clipId="c1" take={1} settings={DRAFT} />);
        const b = el.querySelector('button') as HTMLButtonElement;
        expect(b.textContent).toBe('Needs your cloud GPU');
        expect(b.disabled).toBe(true);
        expect(finishRefusal(takeGrade(DRAFT), { hasGpu: false })).toBe('Finish in high quality needs your cloud GPU — rent one in Settings → Run Locally. It never runs on a paid engine.');
        expect(finishRefusal(takeGrade(FINAL), { hasGpu: true })).toMatch(/only on a Draft take — this one is already Final/);
        expect(CLIP_TOOLS.find((t) => t.id === FINISH_TOOL)?.runs).toBe('cloud-gpu');
        const runner = read('src/components/vpb/ltx/use-segment-runner.ts');
        const body = runner.slice(runner.indexOf('const runGpuTool = useCallback'), runner.indexOf('registerGpuToolRunner((toolId'));
        expect(body, 'GPU tools run on ComfyUI only').toMatch(/runWorkflowRead\(spec\.recipe/);
        expect(body).not.toMatch(/route\(|\/api\/generate-video|animate\(/);
    });
    it('the AD gets the same refusal before the ask card', async () => {
        registerClipKeyReader(((id: string) => (id === 'c1' ? { kind: 'video', mediaKey: 'k1', takes: [{ take: 1, key: 'vault-draft-1', active: true, settings: DRAFT }] } : null)) as never);
        const pre = await getADTool('runGpuTool')!.precheck!({ tool: FINISH_TOOL, clipId: 'c1', take: 1 });
        expect(pre).toBe(finishRefusal(takeGrade(DRAFT), { hasGpu: false }));
    });
});

describe('(f) the AD: same door, and its read-back says the draft line', () => {
    it('runGpuTool tool=finish-hq calls THE runner (runGpuTool) with the take id', async () => {
        process.env.NEXT_PUBLIC_COMFYUI_URL = 'http://gpu.test:8188';
        registerClipKeyReader(((id: string) => (id === 'c1' ? { kind: 'video', mediaKey: 'k1', width: 960, height: 544, seconds: 5, takes: [{ take: 1, key: 'vault-draft-1', active: true, settings: DRAFT }] } : null)) as never);
        const calls: unknown[][] = [];
        registerGpuToolRunner((async (...a: unknown[]) => { calls.push(a); return { ok: true, clipId: 'c1', take: 2, engine: 'LTX Finish in high quality (your GPU)', recipe: FINISH_RECIPE,
            width: 1920, height: 1088, fileSeconds: 5.04, makes: { width: 1920, height: 1088, exact: false, seconds: 5.04 }, seed: 1234, readBack: 'size', sourceTake: 1, sourceKey: 'vault-draft-1', sourceTakeId: 'vault-draft-1' }; }) as never);
        await whileReady(async () => {
            const tool = getADTool('runGpuTool')!;
            const args: Record<string, unknown> = { tool: FINISH_TOOL, clipId: 'c1', take: 1 };
            expect(await tool.precheck!(args)).toBeNull();
            expect(args.takeId).toBe('vault-draft-1');
            const r = await tool.run(args);
            expect(r.ok).toBe(true);
            expect(calls[0][0]).toBe(FINISH_TOOL);
            expect(calls[0][1]).toBe('c1');
            expect(calls[0][2]).toMatchObject({ takeId: 'vault-draft-1' });
        });
        const mb = read('src/components/vpb/ltx/muybridge-handle.ts');
        expect(read('src/components/vpb/ltx/use-segment-runner.ts')).toMatch(/registerGpuToolRunner\(\(toolId, clipId, opts\) => runGpuTool\(toolId, clipId, opts\)\)/);
        expect(mb).toMatch(/export function getGpuToolRunner/);
    });
    it('readTakeWords + checkClipTakes say "Draft · W×H" and the finish offer; ad-skills never auto-finishes', async () => {
        expect(draftLine(takeGrade(DRAFT))).toBe('This is a draft (960×544). When you like it, I can finish it in high quality (→ 1920×1088).');
        expect(draftLine(takeGrade(FINAL))).toBe('');
        registerClipKeyReader(((id: string) => (id === 'c1' ? { kind: 'video', mediaKey: 'k1', takes: [{ take: 1, key: 'vault-draft-1', active: true, settings: DRAFT }] } : null)) as never);
        const r = await getADTool('readTakeWords')!.run({ clipId: 'c1' });
        expect(r.message).toContain('Take 1 of clip c1 — Draft · 960×544 · 5.0 s:');
        expect(r.message).toContain('This is a draft (960×544). When you like it, I can finish it in high quality (→ 1920×1088).');
        expect(read('src/lib/assistant-director/ad-muybridge-tools.ts')).toMatch(/grade\?\.grade === 'Draft' \? ` \$\{draftLine\(grade\)\}` : ''/);
        const skills = read('src/lib/assistant-director/ad-skills.ts');
        expect(skills).toMatch(/suggest finish-hq \("Finish in high quality"\) ONLY after the\s+director says they like that draft — never auto-finish/);
    });
});

describe('(g) maker-official-match is still green for the finish recipe', () => {
    it('ltx-upscale-2x matches LTX\'s two-stage file value by value', () => {
        const p = MAKER_OFFICIAL_MAP.find((x) => x.recipe === 'ltx-upscale-2x')!;
        expect(p.official).toBe('2.5/LTX-2.5_T2V_I2V_Two_Stage_Distilled.json');
        // the same check() maker-official-match runs (run as its script: it reads its own file path, not under jsdom)
        const out = execFileSync('node', ['--import', './scripts/alias-loader.mjs', 'scripts/ltx-recipes/official-compare.ts', 'ltx-upscale-2x'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
        expect(out).toContain('######## ltx-upscale-2x  vs  2.5/LTX-2.5_T2V_I2V_Two_Stage_Distilled.json   (0)');
        expect(out).toContain('0 unlisted differences');
    });
});

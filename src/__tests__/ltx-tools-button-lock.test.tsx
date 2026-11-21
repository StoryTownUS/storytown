// @vitest-environment jsdom
/* LOCK — "LTX tools ▾" NEXT-STEP BUTTON (owner GO 2026-11-15, item 18; LOCKS.md row "LTX TOOLS ▾").
   (a) the three doors (Make box result card, AD drawer card, Muybridge shot card back) render the SAME LtxToolsButton;
   (b) a row runs THE runner: openGpuToolWindow → 'storytown:gpu-tool' → use-segment-runner runGpuTool (= the AD's);
   (c) order: Finish in high quality (Draft only) · 4K · HDR · Extend · Long shot, then the other ready GPU tools in
       the clip menu's order; each row's size = gpuToolMakes (the runner's own function), unknown = nothing;
   (d) no GPU → "Needs your cloud GPU", no menu; (e) no price / $ anywhere. */
import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { ltxNextSteps, NEXT_STEPS } from '@/lib/ltx-next-steps';
import { LTX_GPU_TOOLS, gpuToolMakes, gpuMakesText } from '@/lib/ltx-gpu-tools';
import { CLIP_TOOLS } from '@/lib/clip-tools';
import { RECIPE_RAN } from '@/lib/maker-readback';
import { LtxToolsButton, ltxToolRows, runNextStep, NO_GPU_LINE } from '@/components/vpb/ltx/LtxToolsButton';
import { GPU_TOOL_WINDOW_EVENT } from '@/components/vpb/ltx/GpuToolWindow';
import { registerClipKeyReader, registerGpuToolRunner } from '@/components/vpb/ltx/muybridge-handle';

const read = (p: string) => readFileSync(p, 'utf8');
const DRAFT: Record<string, string> = { Resolution: '960×544', Length: '5.0 s', 'Frame rate': '24 fps', [RECIPE_RAN]: 'ltx-2.5-text-image-to-video-v2-draft' };
const FINAL = { ...DRAFT, Resolution: '1920×1088', [RECIPE_RAN]: 'ltx-2.5-upscale-2x' };

let root: Root | null = null, host: HTMLDivElement | null = null;
const draw = (el: React.ReactElement) => { host = document.createElement('div'); document.body.appendChild(host); act(() => { root = createRoot(host!); root.render(el); }); return host; };
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; registerClipKeyReader(null); registerGpuToolRunner(null); delete process.env.NEXT_PUBLIC_COMFYUI_URL; });

describe('(a) one component, three doors', () => {
    it('Make box result card, AD drawer card, Muybridge shot card back', () => {
        expect(read('src/components/assistant-director/MakeBox.tsx')).toMatch(/<LtxToolsButton clipId=\{r\.clipId\} take=\{[^}]+\} settings=\{resultRecord\(r\)\} \/>/);
        expect(read('src/components/assistant-director/ADTakesDrawer.tsx'), 'drawer: the SAME MakeResultCard + the asset card').toMatch(/<LtxToolsButton clipId=\{at\?\.seg\.clipId\} take=\{at\?\.take\} \/>/);
        expect(read('src/components/vpb/SegmentCard.tsx')).toMatch(/<LtxToolsButton clipId=\{seg\.clipId\} take=\{takes\.active \+ 1\} settings=\{takes\.settings\} \/>/);
    });
    it('the shared menu + our Button (ONE MENU LOOK), no hand-rolled menu', () => {
        const src = read('src/components/vpb/ltx/LtxToolsButton.tsx');
        expect(src).toMatch(/from '@\/components\/ui\/dropdown-menu'/);
        expect(src).toMatch(/from '@\/components\/ui\/button'/);
        expect(src).not.toMatch(/<select|st-menu/);
    });
});

describe('(b) a row runs THE runner (runGpuTool), on THAT take by id', () => {
    it('row → the GPU tool window for this take → runGpuTool', async () => {
        const asked = new Promise<{ toolId: string; clipId: string; takeId?: string; makes?: string }>((res) =>
            window.addEventListener(GPU_TOOL_WINDOW_EVENT, (e) => res((e as CustomEvent).detail), { once: true }));
        const row = ltxNextSteps({ settings: DRAFT }).find((r) => r.toolId === 'extend')!;
        runNextStep(row, 'c1', 'vault-1', 1);
        const a = await asked;
        expect(a).toMatchObject({ toolId: 'extend', clipId: 'c1', takeId: 'vault-1' });
        expect(a.makes).toContain(row.result!);
        expect(read('src/components/vpb/ltx/LtxToolsButton.tsx')).toMatch(/openGpuToolWindow\(\{ toolId: row\.toolId, clipId, takeId/);
        const runner = read('src/components/vpb/ltx/use-segment-runner.ts');
        expect(runner, 'the window event reaches runGpuTool with the take id').toMatch(/void runGpuTool\(d\.toolId, d\.clipId, \{[^\n]*\.\.\.\(d\.takeId \? \{ takeId: d\.takeId \} : \{\}\)/);
        expect(runner, 'the AD\'s runGpuTool is that same function').toMatch(/registerGpuToolRunner\(\(toolId, clipId, opts\) => runGpuTool\(toolId, clipId, opts\)\)/);
    });
    it('a take it can\'t run on says why on every row', () => {
        expect(ltxToolRows(undefined, 1, DRAFT).rows.every((r) => r.disabled && /put it in the timeline first/.test(r.reason!))).toBe(true);
        expect(ltxToolRows('c1', 1, DRAFT).rows.every((r) => r.disabled && /Open Muybridge/.test(r.reason!))).toBe(true);
        registerGpuToolRunner((async () => ({ ok: true })) as never);
        registerClipKeyReader(((id: string) => (id === 'c1' ? { kind: 'video', mediaKey: 'k', takes: [{ take: 1, key: 'vault-1', active: true, settings: DRAFT }] } : null)) as never);
        const ok = ltxToolRows('c1', 1, undefined);
        expect(ok.takeId).toBe('vault-1');
        expect(ok.rows.find((r) => r.toolId === 'tiled-4k')?.disabled).toBe(false);
        expect(ok.rows[0].toolId, 'the take record is read from the clip when the door passes none').toBe('finish-hq');
        expect(ltxToolRows('c1', 2, DRAFT).rows.every((r) => r.disabled && /no vault key/.test(r.reason!))).toBe(true);
    });
});

describe('(c) the order and the sizes', () => {
    it('Finish (Draft only) · 4K · HDR · Extend · Long shot, then the other ready GPU tools in clip-menu order', () => {
        const rows = ltxNextSteps({ settings: DRAFT });
        expect(NEXT_STEPS).toEqual(['finish-hq', 'tiled-4k', 'hdr', 'extend', 'long-shot']);
        expect(rows.slice(0, 5).map((r) => r.toolId)).toEqual([...NEXT_STEPS]);
        expect(rows.slice(0, 5).every((r) => r.next)).toBe(true);
        const rest = CLIP_TOOLS.map((c) => c.id).filter((id) => LTX_GPU_TOOLS[id]?.ready && !NEXT_STEPS.includes(id));
        expect(rows.slice(5).map((r) => r.toolId)).toEqual(rest);
        expect(rest).toEqual(expect.arrayContaining(['restore', 'colorize', 'relight', 'day-to-night', 'foley']));
        expect(rows.slice(5).every((r) => !r.next)).toBe(true);
        expect(ltxNextSteps({ settings: FINAL }).map((r) => r.toolId), 'no finish on a Final take').not.toContain('finish-hq');
        expect(rows.find((r) => r.toolId === 'tiled-4k')?.label).toBe('4K / 8K');
    });
    it('each size = the runner\'s gpuToolMakes from the take\'s probed size; unknown size = no result', () => {
        const rows = ltxNextSteps({ settings: DRAFT });
        const clip = { width: 960, height: 544, seconds: 5, frames: 120 };
        const dn = rows.find((r) => r.toolId === 'day-to-night')!;
        expect([dn.disabled, dn.result], 'a run the runner would refuse (97-frame card limit) is grayed with its reason').toEqual([true, undefined]);
        expect(dn.reason).toMatch(/at most 97 frames/);
        for (const r of rows.filter((x) => !x.disabled)) expect(r.result, r.toolId).toBe(gpuMakesText(gpuToolMakes(LTX_GPU_TOOLS[r.toolId]!, clip)).replace(/^makes /, '→ '));
        expect(rows.find((r) => r.toolId === 'finish-hq')?.result).toBe('→ ≈1920×1088 · 5.0 s');
        expect(rows.find((r) => r.toolId === 'extend')?.result).toMatch(/· \d+\.\d s$/);
        expect(ltxNextSteps({ settings: null }).every((r) => r.result === undefined)).toBe(true);
        expect(ltxNextSteps({ width: 1920, height: 1080, seconds: 2 }).find((r) => r.toolId === 'tiled-4k')?.result).toBe('→ 3840×2160 · 2.0 s');
    });
});

describe('(d) GPU on / off', () => {
    it('no GPU → one plain line, no button', () => {
        const el = draw(<LtxToolsButton clipId="c1" take={1} settings={DRAFT} />);
        expect(el.textContent).toBe(NO_GPU_LINE);
        expect(NO_GPU_LINE).toBe('Needs your cloud GPU');
        expect(el.querySelector('button')).toBeNull();
    });
    it('GPU on (the SAME check as the Finish button: useHasGpu) → the one button', () => {
        process.env.NEXT_PUBLIC_COMFYUI_URL = 'http://gpu.test:8188';
        const el = draw(<LtxToolsButton clipId="c1" take={1} settings={DRAFT} />);
        expect(el.querySelectorAll('button').length).toBe(1);
        expect(el.querySelector('button')?.textContent).toBe('LTX tools ▾');
        expect(read('src/components/vpb/ltx/LtxToolsButton.tsx')).toMatch(/const hasGpu = useHasGpu\(\);/);
    });
});

describe('(e) never a price', () => {
    it('no $ / price / cost in the rows or the files', () => {
        const words = ltxNextSteps({ settings: DRAFT }).map((r) => `${r.label} ${r.result ?? ''} ${r.reason ?? ''}`).join(' ');
        expect(words).not.toMatch(/\$|price|cost|usd/i);
        for (const f of ['src/components/vpb/ltx/LtxToolsButton.tsx', 'src/lib/ltx-next-steps.ts']) {
            expect(read(f), f).not.toMatch(/\$\s?\d|price|cost|usd|payCardLine|videoCellLine/i);
        }
    });
});

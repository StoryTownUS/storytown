/* FINISH vs UPSCALE lock (owner GO 2026-12-08 after live mockups — LOCKS.md row).
   - The clip menus' "Finishing tools" group = Finish…, Upscale…, Refine Details, SDR to HDR, Reframe, Matte, Merge, Grade.
   - ONE row per job: in every group no two menu rows share a job (same name once "(your GPU)" / "…" is dropped, or the
     same card), and no "(your GPU)" row in Finishing tools — a GPU recipe there is an ENGINE (`engineOf`), its old id
     still runs (clipToolEngine → that tool + a real GRID engine).
   - Finish… is model-specific (finishMenu): Seedance/FLUX drafts, LTX on your GPU, Kling O3 4K; any other model → null.
   - Upscale… lists exactly toolEngines('upscale-video') — never a hand list — and its sizes stop at each engine's max. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLIP_TOOLS, CLIP_MENU_TOOLS, CLIP_TOOL_GROUPS, clipToolEngine } from '@/lib/clip-tools';
import { finishMenu, upscaleMenu, takeTag, FINISH_NOTE, UPSCALE_NOTE } from '@/components/vpb/ltx/finish-choices';
import { toolEngines } from '@/lib/studio-bridge/tool-engines';
import { gridCellByMenuId } from '@/lib/studio-bridge/grid';
import { makerDraftRows } from '@/lib/maker-draft';
import type { TruthContext } from '@/lib/studio-bridge/cell-truth';

const ctx: TruthContext = { keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-12-08' } as TruthContext;
const plain = (n: string) => n.replace(/\s*\(your GPU\)\s*$/i, '').replace(/…$/, '').trim().toLowerCase();
/** SHRINK-ONLY: duplicates found in the other groups on 2026-12-08 — LISTED for the owner, not changed (task: "check the
 *  other groups … and LIST them"). A new duplicate fails; fixing one means deleting it here. */
const KNOWN_DUPLICATES: Partial<Record<string, string[]>> = {}; // 'Change it' Reimagine (your GPU) became an engine of the Restyle card (2026-12-08)
const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('Finishing tools — one row per job', () => {
    it('the group is the 8 rows, in the owner\'s order (Finish… and Upscale… first)', () => {
        expect(CLIP_TOOL_GROUPS).toContain('Finishing tools');
        expect(CLIP_TOOL_GROUPS).not.toContain('Finish' as never);
        expect(CLIP_MENU_TOOLS.filter(t => t.group === 'Finishing tools').map(t => t.name))
            .toEqual(['Finish…', 'Upscale…', 'Refine Details', 'SDR to HDR', 'Reframe', 'Matte', 'Merge', 'Grade']);
    });

    it('no two menu rows in a group share a job; no "(your GPU)" row in Finishing tools', () => {
        for (const g of CLIP_TOOL_GROUPS) {
            const rows = CLIP_MENU_TOOLS.filter(t => t.group === g);
            const names = rows.map(t => plain(t.name));
            expect(names.filter((n, i) => names.indexOf(n) !== i), g).toEqual(KNOWN_DUPLICATES[g] ?? []);
            const cards = rows.flatMap(t => (t.card ? [t.card] : []));
            expect(cards.filter((c, i) => cards.indexOf(c) !== i), g).toEqual([]);
        }
        expect(CLIP_MENU_TOOLS.filter(t => t.group === 'Finishing tools' && /\(your GPU\)/i.test(t.name)).map(t => t.id)).toEqual([]);
    });

    it('every old GPU row id still runs as an engine of a tool, and that engine is a real GRID cell', () => {
        // CHANGE-IT CARDS (2026-12-08): the Change it "(your GPU)" rows are engines of a Canvas modifier card (`modifier`) —
        // locked in change-it-cards-lock.test.ts (most of those recipes are not GRID cells yet: listed there).
        const engines = CLIP_TOOLS.filter(t => t.engineOf && !t.modifier);
        expect(engines.map(t => t.id).sort()).toEqual(['alpha-gen', 'finish-hq', 'gpu-refine', 'gpu-upscale-x2', 'gpu-upscale-x4', 'tiled-4k']);
        for (const t of engines) {
            const e = clipToolEngine(t.id);
            expect(e?.tool, t.id).toBe(t.engineOf);
            expect(gridCellByMenuId(e!.engine), `${t.id} → ${e!.engine}`).toBeTruthy();
        }
        expect(clipToolEngine('upscale')).toBeNull();
    });

    it('every menu (clip right-click, shot card, Properties) lists CLIP_MENU_TOOLS and the shared Finish… / Upscale… rows', () => {
        for (const f of ['src/components/vpb/ltx/StoryTownMenuItems.tsx', 'src/components/vpb/GraphContextMenu.tsx', 'src/components/vpb/SegmentSettings.tsx']) {
            const s = src(f);
            expect(s, f).toMatch(/CLIP_MENU_TOOLS\.filter/);
            expect(s, f).toMatch(/<FinishRows /);
            expect(s, f).toMatch(/<UpscaleRows /);
            expect(s, f).toMatch(/finishMenu\(/);
        }
    });
});

describe('Finish… is model-specific', () => {
    const now = Date.parse('2026-12-08T00:00:00Z');

    it('Seedance draft: header, plain line, sizes + mov, the draft line', () => {
        const rows = makerDraftRows({ keeps: 'draft_id', value: 'd1' }, 'fal-seedance-2.5|seedance-2.5', now);
        const m = finishMenu({ pick: 'fal-seedance-2.5|seedance-2.5', takeSettings: rows, aspect: '16:9', now })!;
        expect(m.header).toBe('Finish with Seedance 2.5');
        expect(m.note).toBe(FINISH_NOTE);
        expect(m.rows.find(r => r.label === '3840 × 2160 · mov')?.side).toBe('for editing');
        expect(m.foot).toBe('Draft made today · 14 days left to finish');
    });

    it('Kling: Edit keeps the shot / Reference follows it in 4K (its shape kept, no fixed 3840 × 2160); 3–15 s and a long side of 720–3840 px, else refused in plain words', () => {
        const ok = finishMenu({ pick: 'fal-kling-v3|kling-v3.0-pro', aspect: '16:9', clip: { w: 1920, h: 1080, seconds: 5 } })!;
        expect(ok.header).toBe('Finish with Kling O3 4K');
        expect(ok.rows.map(r => [r.label, r.side, r.target?.kling])).toEqual([
            ['4K · Edit', 'keeps the shot', 'edit'], ['4K · Reference', 'follows the shot', 'reference']]);
        expect(ok.note).toMatch(/from 1920 × 1080/); // the MEASURED clip size, said
        // SOURCE-SIZE TRUTH: an unmeasured clip is refused in plain words, never guessed
        expect(finishMenu({ pick: 'fal-kling-v3|kling-v3.0-pro', aspect: '16:9', clip: { seconds: 5 } })!.rows[0].off).toBe("I can't read this clip's size — open it once in the viewer");
        expect(ok.rows.every(r => !r.off)).toBe(true);
        expect(ok.foot).toBe('Clip must be 3–15 s, its long side 720–3840 px.');
        // the maker's "720-3840px" is the LONG side (live 2026-12-08: 1472 × 624 went through)
        expect(finishMenu({ pick: 'fal-kling-v3|kling-v3.0-pro', aspect: '16:9', clip: { w: 960, h: 540, seconds: 5 } })!.rows[0].off).toBeUndefined();
        const small = finishMenu({ pick: 'fal-kling-v3|kling-v3.0-pro', aspect: '16:9', clip: { w: 640, h: 360, seconds: 5 } })!;
        expect(small.rows[0].off).toBe('Kling needs the long side between 720 and 3840 px — this one is 640 px.');
        const long = finishMenu({ pick: 'fal-kling-v3|kling-v3.0-pro', aspect: '16:9', clip: { w: 1920, h: 1080, seconds: 20 } })!;
        expect(long.rows[0].off).toMatch(/3–15 s/);
    });

    it('LTX on your GPU: 2× second pass + Tiled Fusion 4K / 8K at its own size rule for the measured clip (also behind a GPU machine prefix)', () => {
        const m = finishMenu({ pick: 'gpu:local|comfyui|ltx-2.5-text-image-to-video-v2', aspect: '16:9', clip: { w: 960, h: 544 } })!;
        expect(m.rows.map(r => r.label)).toEqual(['1920 × 1088', '3840 × 2176', '7680 × 4352']); // tiledOutputSize: long side 3840 / 7680
        expect(m.rows.slice(1).map(r => r.target?.gpu)).toEqual([{ tool: 'tiled-4k', outputSize: '4K' }, { tool: 'tiled-4k', outputSize: '8K' }]);
    });

    it('any other model has no Finish… at all', () => {
        expect(finishMenu({ pick: 'fal-minimax-h3|minimax-h3', aspect: '16:9' })).toBeNull();
        expect(finishMenu({ pick: 'fal-seedance-2.5|seedance-2.5', takeSettings: { Resolution: '1920×1080' }, aspect: '16:9' })).toBeNull();
    });

    it('the take tag: DRAFT · W × H · N days to finish; Finished W × H', () => {
        const rows = { ...makerDraftRows({ keeps: 'draft_id', value: 'd1' }, 'fal-seedance-2.5|seedance-2.5', now), Resolution: '854×480', Model: 'Seedance 2.5' };
        expect(takeTag(rows, now + 2 * 86400e3)).toEqual({ kind: 'draft', text: 'DRAFT · 854 × 480 · 12 days to finish' });
        expect(takeTag({ Resolution: '3840×2160', Model: 'Seedance 2.5', 'Finished from': 'take 1 (Seedance 2.5 draft)' })).toEqual({ kind: 'finished', text: 'Finished 3840 × 2160' });
        expect(takeTag({ Resolution: '1280×720', Model: 'Kling' })).toBeNull();
    });
});

describe('Upscale… — the director picks the engine', () => {
    it('lists exactly the GRID\'s upscale-video engines (toolEngines), fal first and your GPU last', () => {
        const groups = upscaleMenu({ aspect: '16:9', clip: { w: 1280, h: 720, seconds: 5 }, ctx });
        const ids = groups.flatMap(g => g.engines.map(e => e.id)).sort();
        expect(ids).toEqual(toolEngines('upscale-video', ctx).map(e => `${e.manifestId}|${e.modelId}`).sort());
        expect(groups[groups.length - 1].title).toBe('Your GPU');
        expect(UPSCALE_NOTE).toBe('Another model makes this clip bigger. Works on any clip.');
        for (const e of groups.flatMap(g => g.engines)) {
            if (!e.off) expect(e.top).toMatch(/^\d+ × \d+$/);
            for (const z of e.sizes) expect(Math.min(z.w, z.h)).toBeGreaterThan(720); // only sizes bigger than the clip
        }
        const gpu = groups.find(g => g.title === 'Your GPU')!.engines;
        expect(gpu.every(e => !!e.off)).toBe(true); // no GPU here → its usual not-connected words
    });

    it('the Upscale… list shows NO prices (owner rule: cost only in Settings → Usage)', () => {
        const fal = upscaleMenu({ aspect: '16:9', clip: { w: 1280, h: 720, seconds: 5 }, ctx }).flatMap(g => g.engines).filter(e => !e.off);
        expect(fal.length).toBeGreaterThan(3);
        expect(JSON.stringify(fal)).not.toMatch(/\$\d/);
    });
});

/* CHANGE-CARDS-HONEST lock (owner 2026-12-08, live read on shot 1A Take 1 = 1472 × 624, 5.0 s): the Canvas "Change it"
   cards showed "Kling 3.0 Omni Edit (fal.ai)" three times, "Resolution 720p", a 1280×720 footer for a 1472 × 624 clip,
   a "Reference image URL" text box and "▶ Run".
   Locks: no two engine rows on any Change it card share words; the Size row is real pixels from the ONE video decider
   (the same ask Make it sends) with a shape change said against the clip's measured size, never a 720p word; the
   Character is a Bin picture (MediaKey), never a typed URL; the button says "Make it"; the Performance Reimagination
   card's run is never silent. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TOOL_BY_KEY } from '@/components/vpb/tool-manifest';
import { toolEnginePicks } from '@/components/vpb/tool-engine-picks';
import { cardGpuEngines, type ChangeCardKey } from '@/lib/clip-tools';
import { changeCardSizes, changeCardAsk, changeSizeLabel } from '@/components/vpb/run-modifier';
import { videoCell } from '@/components/vpb/ltx/video-cell';
import type { TruthContext } from '@/lib/studio-bridge/cell-truth';

const CHANGE_CARDS = ['restyle', 'edit-video', 'replace-bg-video', 'relight', 'vfx', 'replace-char'] as const;
const SRC = { w: 1472, h: 624 };
const ALL: TruthContext = { keyBag: new Set(['falKey', 'runwayKey', 'lumaKey', 'klingAccessKey', 'klingSecretKey', 'akoolKey', 'higgsfieldKey', 'openrouterKey', 'replicateKey', 'googleKey']), gpuReachable: true, today: '2026-12-08' };
const FAL: TruthContext = { keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-12-08' };
const src = (f: string) => readFileSync(join(process.cwd(), f), 'utf8');

/** The Engine row exactly as GridEngineRow builds it: the GRID picks + the card's your-GPU recipes not already listed. */
function engineRows(key: (typeof CHANGE_CARDS)[number], ctx: TruthContext) {
    const tool = TOOL_BY_KEY[key]!;
    const grid = toolEnginePicks(tool.gridJob!, ctx, 'auto', tool.gridAbility ? { ability: tool.gridAbility } : undefined);
    const gpu = cardGpuEngines(key as ChangeCardKey).filter(g => !grid.some(p => p.id === g.engine)).map(g => ({ id: g.engine, label: g.name }));
    return [...grid, ...gpu];
}

describe('1. one row per engine — no two rows on any Change it card share words', () => {
    for (const key of CHANGE_CARDS) for (const [name, ctx] of [['all keys', ALL], ['fal only', FAL]] as const) {
        it(`${key} (${name})`, () => {
            const labels = engineRows(key, ctx).map(r => r.label);
            expect(labels.filter((l, i) => labels.indexOf(l) !== i)).toEqual([]);
        });
    }
    it('Kling 3.0 Omni Edit: Standard / Pro / 4K are three endpoints, each in the maker\'s own words; MiniMax H3 Max Recast once', () => {
        const labels = engineRows('restyle', FAL).map(r => r.label);
        for (const t of ['Standard', 'Pro', '4K']) expect(labels).toContain(`Kling 3.0 Omni Edit (${t})`);
        // CHANGE-CARDS-SETTINGS (2026-12-09): Recast is a performance engine — on Replace Character, once.
        const perf = engineRows('replace-char', FAL).map(r => r.label);
        expect(perf.filter(l => l.startsWith('MiniMax H3 Max Recast'))).toHaveLength(1);
    });
    it('a saved pick of the folded duplicate still selects its one row', () => {
        const picks = toolEnginePicks('video-to-video', FAL, 'perf-transfer-router:minimax-h3-max-recast|minimax/h3-max/recast');
        const sel = picks.filter(p => p.selected);
        expect(sel).toHaveLength(1);
        expect(sel[0].label.startsWith('MiniMax H3 Max Recast')).toBe(true);
    });
});

describe('2/3. Size = real pixels the picked engine makes from THIS clip (the decider, same ask as Make it)', () => {
    const decide = (a: Parameters<typeof videoCell>[0]) => videoCell(a, { ctx: ALL });
    it('the shape change is said against the measured clip, never a 720p word', () => {
        // TAKE SHAPE FIT (owner GO 2026-12-10): the take is cropped back to the clip's shape — the FINAL pixels are promised.
        expect(changeSizeLabel({ w: 1280, h: 720 }, SRC)).toBe('1472 × 624 (made at 1280 × 720, cropped to your shot)');
        expect(changeSizeLabel({ w: 1472, h: 624 }, SRC)).toBe('1472 × 624');
        expect(changeSizeLabel(null, SRC)).not.toMatch(/\b\d{3,4}p\b|\b4k\b/i);
    });
    it('Replace Character on LTX-2 19B: made 1280 × 720, promised cropped back to 1472 × 624 (row + line)', async () => {
        const r = await changeCardSizes('replace-char', { preferredProvider: 'fal-ltx|ltx-2-19b' }, 5, SRC, decide);
        expect(r.error).toBeUndefined();
        expect(r.rows.map(x => x.label)).toContain('1472 × 624 (made at 1280 × 720, cropped to your shot)');
        expect(r.line).toMatch(/· 1472 × 624 \(made at 1280 × 720, cropped to your shot\)$/);
    });
    for (const key of CHANGE_CARDS) {
        it(`${key}: every engine's rows are pixels, never "720p", and never two alike`, async () => {
            const tool = TOOL_BY_KEY[key]!;
            for (const p of toolEnginePicks(tool.gridJob!, ALL, 'auto', tool.gridAbility ? { ability: tool.gridAbility } : undefined).slice(0, 8)) {
                const r = await changeCardSizes(key, { preferredProvider: p.id }, 5, SRC, decide);
                const labels = r.rows.map(x => x.label);
                expect(labels.filter((l, i) => labels.indexOf(l) !== i), p.id).toEqual([]);
                for (const l of labels) expect(l, `${p.id}: ${l}`).not.toMatch(/\b\d{3,4}p\b|\b4k\b/i);
            }
        });
    }
    it('a picked engine the decider would swap for another (Act-Two on Restyle → Aleph) is refused, never shown as Aleph\'s sizes', async () => {
        const r = await changeCardSizes('restyle', { preferredProvider: 'runway|act-two' }, 5, SRC, decide);
        expect(r.rows).toEqual([]);
        expect(r.error).toMatch(/Act-Two can't do this card's job .*Nothing was sent or spent/);
    });
    it('the line says the size the card\'s way — never "720p at 16:9"', async () => {
        // a 720-tall clip: Kling O3 Edit refuses a 624-tall one before the card (kling-o3-edit-floor-lock)
        const r = await changeCardSizes('restyle', { preferredProvider: 'fal-kling-o3-edit|kling-o3-edit-pro' }, 5, { w: 1280, h: 720 }, decide);
        expect(r.line).toBeDefined();
        expect(r.line).not.toMatch(/\b\d{3,4}p\b/);
    });
    it('engine changes → the list changes (LTX-2 19B vs Kling 3.0 Omni Edit)', async () => {
        const a = await changeCardSizes('restyle', { preferredProvider: 'fal-ltx|ltx-2-19b-distilled' }, 5, SRC, decide);
        const b = await changeCardSizes('restyle', { preferredProvider: 'fal-kling-o3-edit|kling-o3-edit-pro' }, 5, SRC, decide);
        expect(a.rows.map(r => r.label)).not.toEqual(b.rows.map(r => r.label));
    });
    it('the card and Make it ask the SAME thing (changeCardAsk is the one ask; the run handlers read it)', () => {
        expect(changeCardAsk('replace-char', { preferredProvider: 'x|y', resolution: '1080p' }, 4.2)).toEqual({ job: 'video-to-video', ability: 'performance-transfer', gpuEngines: [], want: 'x|y', seconds: 4.2, resolution: '1080p' });
        // CHANGE-CARDS-SETTINGS: Restyle asks its own ability; its your-GPU engines ride beside it
        expect(changeCardAsk('restyle', { preferredProvider: 'auto' }, undefined)).toMatchObject({ job: 'video-to-video', ability: 'restyle-video', seconds: 5 });
        expect(changeCardAsk('restyle', {}, undefined).gpuEngines).toContain('comfyui|ltx-union-control-v2');
        const run = src('src/components/vpb/run-modifier.ts');
        expect(run).toMatch(/await changeCardCell\(String\(params.__toolKey \?\? 'restyle'\), params/);
        expect(run).toMatch(/await changeCardCell\('replace-char', params/);
        expect(src('src/components/vpb/MuybridgeModifierNode.tsx')).toMatch(/measuredSourceSize\(/); // the measured clip, source-size truth
    });
    it('no Change it card has a 720p/1080p size list or a typed URL', () => {
        for (const key of CHANGE_CARDS) for (const p of TOOL_BY_KEY[key]!.params ?? []) {
            expect(p.options?.some(o => /\d{3,4}p/.test(o)) ?? false, `${key}.${p.id}`).toBe(false);
            expect(p.label, `${key}.${p.id}`).not.toMatch(/url/i);
        }
    });
});

describe('4. Character = a Bin picture (MediaKey), never a typed URL', () => {
    it('Replace Character has a picture slot stored as characterImageKey; the run reads the key', () => {
        const p = TOOL_BY_KEY['replace-char']!.params!.find(x => x.id === 'characterImageKey');
        expect(p?.type).toBe('picture');
        const node = src('src/components/vpb/MuybridgeModifierNode.tsx');
        expect(node).toMatch(/role = 'image'/); // the slot's default role (CHANGE-CARDS-SETTINGS: clips / sounds use the same slot)
        expect(node).toMatch(/requestBinPick\(\{ role \}\)/);
        expect(node).toMatch(/application\/x-bin-asset/);
        expect(src('src/components/vpb/run-modifier.ts')).toMatch(/params\.characterImageKey/);
    });
});

describe('5/6. "Make it" everywhere; Performance Reimagination never silent', () => {
    it('the Change it cards say Make it, not ▶ Run', () => {
        const node = src('src/components/vpb/MuybridgeModifierNode.tsx');
        expect(node).not.toMatch(/'▶ Run'/);
        expect(node).toMatch(/: 'Make it'\}/);
    });
    it('the Performance Reimagination card is a Change it card now (one face, ⤢ Expand) and a failed / unwired run is loud', () => {
        // CHANGE-CARDS-ONE-FACE (owner GO 2026-12-09): the "Open tool" chip was replaced by the one card face + Expand.
        const node = src('src/components/vpb/MuybridgeModifierNode.tsx');
        const body = node.slice(node.indexOf('function ChangeCardBody'), node.indexOf('function useResolvedKey'));
        expect(body).toMatch(/appToast\.error\(failLine\(tool\.label, m\)/);
        expect(body).toMatch(/if \(!onModifierRun\) \{ fail\(/);
        expect(body).toMatch(/else fail\(/);
    });
});

/* LTX'S OWN SIZE FIRST lock (GPU smoke 2026-11-15, item 20: the Make box made 2560×1088 from the project's 2.39:1 shape).
   On an LTX recipe on your GPU the size list's FIRST row (the unset one) is LTX's own size, read from the vendored
   official file the recipe pairs with; the film's size at the project shape is the next row, "fit to project 2.39:1";
   the run (videoCell) sends LTX's own size when the shot has no size of its own, and says so when the shape differs. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { LTX_RECIPE_SIZE } from '@/lib/ltx-gpu-tools';
import { MAKER_OFFICIAL_MAP } from '@/lib/maker-official-map';
import { resolutionChoices, sizeAtShape } from '@/components/vpb/SegmentSettings';
import { videoCell } from '@/components/vpb/ltx/video-cell';
import { readOfficial } from '../../scripts/ltx-recipes/official-compare';

const FOLDER: Record<string, string> = {
    'ltx-2.5-two-stage-hires-v1': 'video-two-stage-hires', 'ltx-2.5-text-image-to-video-v2': 'text-image-to-video',
    'ltx-2.5-i2v-single-stage-distilled': 'image-to-video', 'ltx-2.5-text-image-to-video-v2-draft': 'text-image-to-video-draft',
    'ltx-2.5-i2v-single-stage-distilled-draft': 'image-to-video-draft',
};
const lit = (v: unknown) => (v as { lit: number }).lit;

/** The FINAL W×H LTX's file makes: EmptyLTXVLatentVideo floors to /32; a two-stage file doubles it (latent x2). */
function officialSize(recipe: string): { width: number; height: number } {
    const pair = MAKER_OFFICIAL_MAP.find((p) => p.recipe === FOLDER[recipe])!;
    const two = JSON.parse(readFileSync(`workflows/${FOLDER[recipe]}/workflow.json`, 'utf8')) as Record<string, { class_type: string }>;
    const k = Object.values(two).some((n) => n.class_type === 'LTXVLatentUpsampler') ? 2 : 1;
    const fl = (n: number) => Math.floor(n / 32) * 32;
    if (pair.official.startsWith('comfy-templates/')) {
        // the templates: Width / Height primitives, stage 1 = a/2 (ComfyMathExpression), then x2
        const raw = JSON.parse(readFileSync(`vendor/ltx-official/${pair.official}`, 'utf8'));
        const inner = raw.definitions.subgraphs.flatMap((s: { nodes: { title?: string; widgets_values?: unknown[] }[] }) => s.nodes);
        const w = Number(inner.find((n: { title?: string }) => n.title === 'Width').widgets_values[0]);
        const h = Number(inner.find((n: { title?: string }) => n.title === 'Height').widgets_values[0]);
        return { width: fl(w / 2) * 2, height: fl(h / 2) * 2 };
    }
    const lat = readOfficial(pair.official).get('5514:3059')!;
    expect(lat.cls).toBe('EmptyLTXVLatentVideo');
    return { width: fl(lit(lat.inputs.width)) * k, height: fl(lit(lat.inputs.height)) * k };
}

describe("LTX's own size first on your GPU", () => {
    for (const [recipe, size] of Object.entries(LTX_RECIPE_SIZE)) {
        it(`${recipe}: ${size.width}×${size.height} = what LTX's official file makes`, () => {
            expect(size).toEqual(officialSize(recipe));
        });
    }
    it('two-stage at a 2.39:1 project: first row LTX 1920×1088 (unset), then "fit to project 2.39:1" 2560×1088', () => {
        const rows = resolutionChoices(null, 'comfyui', '1080p', true, 'ltx-2.5-two-stage-hires-v1', '2.39:1');
        expect(rows[0]).toEqual({ value: '', label: "1920×1088 · LTX's own size" });
        expect(rows[1]).toEqual({ value: '2560×1088', label: '2560×1088 · fit to project 2.39:1' });
        expect(sizeAtShape(rows, '', '1080p')).toBe('');            // a new shot shows LTX's size
        expect(sizeAtShape(rows, '1080p', '1080p')).toBe('2560×1088'); // a stored tier stays the film's size (what the run makes)
    });
    it('a 16:9 project: no twin row when the film size IS LTX\'s size', () => {
        const rows = resolutionChoices(null, 'comfyui', '1080p', true, 'ltx-2.5-two-stage-hires-v1', '16:9');
        expect(rows.filter((r) => r.label.startsWith('1920×1088'))).toHaveLength(1);
    });
    it('the run sends LTX\'s size when the shot has none, the project size when picked', async () => {
        const ctx = { keyBag: new Set<string>(['comfyui']), gpuReachable: true, today: '2026-11-15' } as never;
        const want = 'comfyui|ltx-2.5-two-stage-hires-v1';
        const own = await videoCell({ job: 'text-to-video', want, seconds: 5, aspect: '2.39:1' }, { ctx, filmResolution: '1080p' });
        if ('error' in own) throw new Error(own.error);
        expect([own.send.width, own.send.height, own.sizeText]).toEqual([1920, 1088, '1920×1088']);
        expect(own.notes.join(' ')).toContain('fit to project 2.39:1');
        const fit = await videoCell({ job: 'text-to-video', want, seconds: 5, resolution: '2560×1088', aspect: '2.39:1' }, { ctx, filmResolution: '1080p' });
        if ('error' in fit) throw new Error(fit.error);
        expect([fit.send.width, fit.send.height]).toEqual([2560, 1088]);
    });
});

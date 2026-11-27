/* ═══════════════════════════════════════════════════════════════
   t_e6f186ca — an OPTIONAL image the caller didn't send must never reach the graph.
   Before: LoadImage 2004 kept the file the graph was saved with (ComfyUI's stock
   example.png, a cartoon girl) and it became frame 0 of every IC-LoRA / union /
   reimagine clip. Now the manifest's omitWhenMissing cuts the image branch out and
   rewires around it. Runs against the REAL shipped recipes in /workflows.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { WorkflowManifest } from '@/lib/ai/comfyui-loader';
import { applyOmitWhenMissing } from '@/lib/ai/comfyui-run';

const ROOT = join(__dirname, '..', '..', 'workflows');

function recipeDirs(): string[] {
    const dirs: string[] = [];
    for (const base of ['', '_archive_ltx23']) {
        const abs = join(ROOT, base);
        for (const d of readdirSync(abs, { withFileTypes: true })) {
            if (!d.isDirectory() || d.name.startsWith('_')) continue;
            const rel = join(base, d.name);
            if (existsSync(join(ROOT, rel, 'manifest.json')) && existsSync(join(ROOT, rel, 'workflow.json'))) dirs.push(rel);
        }
    }
    return dirs;
}

function load(rel: string) {
    const manifest = JSON.parse(readFileSync(join(ROOT, rel, 'manifest.json'), 'utf8')) as WorkflowManifest;
    const workflow = JSON.parse(readFileSync(join(ROOT, rel, 'workflow.json'), 'utf8')) as Record<string, any>;
    return { manifest, workflow };
}

function danglingLinks(workflow: Record<string, any>): string[] {
    const bad: string[] = [];
    for (const [id, node] of Object.entries(workflow)) {
        if (!node || typeof node !== 'object' || !node.inputs) continue;
        for (const [f, v] of Object.entries(node.inputs as Record<string, unknown>)) {
            if (Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' && !workflow[v[0]]) bad.push(`${id}.${f} -> ${v[0]}`);
        }
    }
    return bad;
}

const MUST_HAVE_OMIT = [
    'video-union-control', 'video-reimagine-combined', 'text-image-to-video', 'video-two-stage-hires',
    '_archive_ltx23/video-union-control', '_archive_ltx23/video-reimagine-combined', '_archive_ltx23/video-two-stage-hires',
];

describe('optional image omitted → image branch removed (real recipes)', () => {
    it.each(MUST_HAVE_OMIT)('%s: no LoadImage, no dangling link, latent rewired', (rel) => {
        const { manifest, workflow } = load(rel);
        const removed = applyOmitWhenMissing(manifest, workflow, { prompt: 'a man walks' });
        expect(removed).toContain('2004');
        expect(workflow['2004']).toBeUndefined();
        expect(danglingLinks(workflow)).toEqual([]);
        expect(Object.values(workflow).some((n: any) => n?.class_type === 'LoadImage')).toBe(false);
    });

    it('union-control: the sampler latent now comes straight from the empty latent (= bypass)', () => {
        const { manifest, workflow } = load('video-union-control');
        const consumers = Object.entries(workflow).filter(([, n]: [string, any]) =>
            JSON.stringify(n?.inputs ?? {}).includes('["3159",0]'));
        expect(consumers.length).toBeGreaterThan(0);
        applyOmitWhenMissing(manifest, workflow, {});
        for (const [id] of consumers) {
            expect(JSON.stringify(workflow[id].inputs)).toContain('["3059",0]');
        }
    });

    it('text-image-to-video: use-image toggle forced false even if the caller said true', () => {
        const { manifest, workflow } = load('text-image-to-video');
        workflow['5014:5506'].inputs.value = true;
        applyOmitWhenMissing(manifest, workflow, { source_image: '' });
        expect(workflow['5014:5506'].inputs.value).toBe(false);
    });

    it('image SENT → graph untouched', () => {
        const { manifest, workflow } = load('video-reimagine-combined');
        const before = JSON.stringify(workflow);
        expect(applyOmitWhenMissing(manifest, workflow, { reference_image: 'data:image/png;base64,AAAA' })).toEqual([]);
        expect(JSON.stringify(workflow)).toBe(before);
    });

    it('a bad omitWhenMissing (link left to a removed node) throws loudly', () => {
        const manifest = {
            id: 'bad', inputs: [{ nodeId: '1', fieldName: 'image', type: 'image', description: '', required: false,
                omitWhenMissing: { remove: ['1'] } }],
        } as unknown as WorkflowManifest;
        const wf = { '1': { class_type: 'LoadImage', inputs: { image: 'x.png' } }, '2': { class_type: 'X', inputs: { image: ['1', 0] } } };
        expect(() => applyOmitWhenMissing(manifest, wf, {})).toThrow(/still links to removed node 1/);
    });
});

describe('no recipe ships a stock/default image file in a loader', () => {
    it.each(recipeDirs())('%s', (rel) => {
        const raw = readFileSync(join(ROOT, rel, 'workflow.json'), 'utf8');
        expect(raw).not.toContain('"example.png"');
        const { manifest, workflow } = load(rel);
        for (const [id, n] of Object.entries(workflow) as [string, any][]) {
            if (!['LoadImage', 'LoadVideo', 'LoadImageMask'].includes(n?.class_type)) continue;
            const def = manifest.inputs.find((i) => i.nodeId === id);
            expect(def, `${rel}: loader ${id} (${n.class_type}) is not filled by the app`).toBeDefined();
            if (def && !def.required) {
                expect(def.omitWhenMissing, `${rel}: optional loader ${id} needs omitWhenMissing`).toBeDefined();
            }
        }
    });
});

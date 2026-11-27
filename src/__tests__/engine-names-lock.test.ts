// @vitest-environment jsdom
/* ENGINE NAMES LOCK (owner GO 2026-11-14, after the live A100 test) — docs/ad/engine-names.md.
   Live: makeShot refused 3× (the AD sent an id the list never showed; the refusal was ~40 engines in one block), the AD
   asked for "single-stage" and got another GPU row (two rows had ONE name), and a rented GPU lost the default to a
   paid cloud engine. Locked here:
     1. ROUND TRIP — every id / gpu:<machine>|id / alias / name / display name listVideoEngines hands the AD is accepted
        back by the AD door (engineRowFor) AND the pay-card / run door (matchVideoRows), to the SAME row;
     2. one name per GPU video engine (no two rows share a name);
     3. GPU DEFAULT — the director's GPU up → a video shot's best available is a GPU row ($0 per clip), never paid cloud;
     4. a refusal lists ≤ 8 candidates, one per line "name — id", + "N more (listVideoEngines)";
     5. old saved ids and old names still open on the same engine;
     6. the resolver never gates on proven / wireVerified ("supported = ON"). */
import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/capability-keys', () => ({ userKeySet: () => new Set(['fal']) }));
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ falKey: 'f-key', comfyUrl: 'https://pod.example', comfyActive: 'cloud' }) }));
vi.mock('@/lib/studio-bridge/browser-truth', async (orig) => ({ ...(await orig<object>()), browserTruthContextNow: async () => ({ gpuReachable: true }) }));
import { readFileSync } from 'node:fs';
import { rankModels, truthContextOf, chosenModel, findPickModel, plainModelName, isGpuModel, type Job } from '@/lib/capability-map';
import { CAPABILITY_MAP } from '@/lib/menu-models';
import { engineRows, engineRowFor, engineDisplayName } from '@/lib/assistant-director/ad-muybridge-tools';
import { matchVideoRows, videoCell } from '@/components/vpb/ltx/video-cell';
import { bestRow } from '@/components/vpb/ltx/segment-provider-pick';
import { closestEngines, OLD_ENGINE_NAMES } from '@/lib/engine-names';

const ctxOf = (gpu: boolean) => ({ ...truthContextOf(new Set(['fal', 'comfyui']) as never), gpuReachable: gpu });
const JOBS: Job[] = ['text-to-video', 'image-to-video', 'video-to-video', 'audio-to-video', 'first-last-frame'];
const T2V = 'comfyui|ltx-2.5-text-image-to-video-v2';
const I2V1 = 'comfyui|ltx-2.5-i2v-single-stage-distilled';

describe('1. round trip: what listVideoEngines hands the AD is accepted back, to the same row', () => {
    for (const job of JOBS) {
        it(job, () => {
            const ranked = rankModels(CAPABILITY_MAP, job, ctxOf(true));
            const rows = engineRows(ranked, { machine: 'Cloud GPU', reachable: true });
            for (const r of rows) {
                const said = [r.id, ...(r.aliases ?? []), ...(isGpuModel(r.view!) ? [`gpu:cloud|${r.id}`, `gpu:local|${r.id}`] : [])];
                // A name / display name another row shares is refused by design ("say which one (by id)") — the id on
                // its "name — id" line is then the round trip (two Recast rows on fal.ai have the same name and door).
                const shown = engineDisplayName(rows, r);
                if (rows.filter((x) => engineDisplayName(rows, x) === shown).length === 1) said.push(shown);
                if (rows.filter((x) => x.name === r.name).length === 1) said.push(r.name);
                for (const w of said) {
                    const ad = engineRowFor(rows, w, true);
                    expect('row' in ad && ad.row?.id, `${job}: AD door "${w}"`).toBe(r.id);
                    const pay = matchVideoRows(ranked, w);
                    expect(pay.map((x) => `${x.model.manifestId}|${x.model.modelId}`), `${job}: pay-card door "${w}"`).toEqual([r.id]);
                }
            }
        });
    }
});

describe('1b. the real listVideoEngines text: every "- name — id" line comes back to that row', () => {
    for (const job of ['text-to-video', 'video-to-video'] as const) {
        it(job, async () => {
            const { getADTool } = await import('@/lib/assistant-director/ad-tools');
            const r = await getADTool('listVideoEngines')!.run({ job, seconds: 5 });
            expect(r.ok, r.message).toBe(true);
            const rows = (r.data as { engines: Parameters<typeof engineRowFor>[0] }).engines;
            const lines = r.message.split('\n').filter((l) => /^- .+ — \S+\|\S+ \(/.test(l));
            expect(lines.length).toBeGreaterThan(0);
            for (const l of lines) {
                const [, name, id] = l.match(/^- (.+?) — (\S+\|\S+) \(/)!;
                const byId = engineRowFor(rows, id, true);
                expect('row' in byId && byId.row?.id, l).toBe(id);
                if (rows.filter((x) => engineDisplayName(rows, x) === name).length === 1) {
                    const byName = engineRowFor(rows, name, true);
                    expect('row' in byName && byName.row?.id, l).toBe(id);
                }
            }
            // …and every READY id the list gives is one the pay card / run (videoCell) takes — never refused after the pick.
            if (job === 'text-to-video') {
                const ready = r.message.split('On your GPU, not ready')[0].split('\n').filter((l) => /^- .+ — \S+\|\S+ \(/.test(l));
                for (const l of ready) {
                    const id = l.match(/ — (\S+\|\S+) \(/)![1];
                    const cell = await videoCell({ job, want: id, seconds: 5 }, { ctx: { ...truthContextOf(new Set(['fal']) as never), gpuReachable: true } as never });
                    expect('error' in cell ? cell.error : '', l).toBe('');
                }
            }
            if (job === 'video-to-video') expect(r.message).toMatch(/IC-LoRA Union Control · your GPU — comfyui\|ltx-union-control-v2 \(v2v; your GPU[^\n]*runGpuTool union-control/);
            if (job === 'text-to-video') expect(r.message).toMatch(/Also on your GPU, for other jobs[^\n]*Union Control[^\n]*v2v/);
        });
    }
});

describe('2. one name per GPU video engine', () => {
    it('no two GPU video rows share a card name', () => {
        const gpu = CAPABILITY_MAP.filter((m) => isGpuModel(m) && m.jobs.some((j) => /video/.test(j.output)));
        const names = gpu.map(plainModelName);
        expect(new Set(names).size, names.join(' | ')).toBe(names.length);
        for (const n of names) expect(n).toMatch(/ · your GPU$/);
    });
    it('the two template rows are told apart — and named for what they run (GPU smoke 2026-11-15 T1: two-stage, not single)', () => {
        const name = (id: string) => plainModelName(CAPABILITY_MAP.find((m) => `${m.manifestId}|${m.modelId}` === id)!);
        expect(name(T2V)).toBe('LTX-2.5 22B Distilled · Two-Stage Template · your GPU');
        expect(name(I2V1)).toBe('LTX-2.5 22B Distilled · Two-Stage Template · picture only · your GPU');
    });
});

describe('3. GPU default while the GPU is up', () => {
    for (const job of ['text-to-video', 'image-to-video'] as Job[]) {
        it(`${job}: best available is a GPU row (not Fidelity), never paid cloud; GPU down → a cloud row`, () => {
            const up = bestRow(rankModels(CAPABILITY_MAP, job, ctxOf(true), 5));
            expect(up && isGpuModel(up.model), up?.model.name).toBe(true);
            expect(up?.model.modelId).not.toBe('ltx-2.5-dfr');
            const auto = chosenModel(rankModels(CAPABILITY_MAP, job, ctxOf(true), 5), undefined);
            expect(auto && isGpuModel(auto.model)).toBe(true);
            const down = bestRow(rankModels(CAPABILITY_MAP, job, ctxOf(false), 5));
            expect(down && isGpuModel(down.model)).toBe(false);
        });
    }
});

describe('4. a refusal is compact', () => {
    it('the live wrong id → ≤ 8 lines "name — id" + "N more", closest (GPU LTX) first', async () => {
        const c = await videoCell({ job: 'text-to-video', want: 'comfyui|ltx-2.5-t2v-single-stage-distilled', seconds: 5 }, { ctx: ctxOf(true) as never });
        expect('error' in c).toBe(true);
        const err = 'error' in c ? c.error : '';
        const lines = err.split('\n').filter((l) => l.startsWith('- '));
        expect(lines.length).toBeGreaterThan(0);
        expect(lines.length).toBeLessThanOrEqual(8);
        for (const l of lines) expect(l).toMatch(/^- .+ — [^ ]+\|[^ ]+$/);
        expect(lines[0]).toContain('your GPU');
        expect(err).toMatch(/\d+ more \(listVideoEngines\)/);
    });
    it('closestEngines caps at 8 and counts the rest', () => {
        const rows = Array.from({ length: 40 }, (_, i) => ({ manifestId: 'fal-x', modelId: `m${i}`, name: `Engine ${i}`, door: 'fal.ai' }));
        const out = closestEngines(rows, 'engine 3', (r) => r);
        expect(out.split('\n').filter((l) => l.startsWith('- '))).toHaveLength(8);
        expect(out).toContain('32 more (listVideoEngines)');
    });
});

describe('5. old saved ids and old names still open on the same engine', () => {
    const ranked = rankModels(CAPABILITY_MAP, 'text-to-video', ctxOf(true));
    const idOf = (r?: { model: { manifestId: string; modelId: string } }) => (r ? `${r.model.manifestId}|${r.model.modelId}` : undefined);
    it('saved picks (with or without the gpu: prefix) — the Model menu / card / run', () => {
        expect(idOf(chosenModel(ranked, T2V))).toBe(T2V);
        expect(idOf(chosenModel(ranked, `gpu:cloud|${T2V}`))).toBe(T2V);
        expect(findPickModel(CAPABILITY_MAP, `gpu:local|${I2V1}`)?.modelId).toBe('ltx-2.5-i2v-single-stage-distilled');
    });
    it('old names (research names, the shared pre-2026-11-14 card name) resolve to one row', () => {
        for (const w of ['LTX-2.5 local t2v/i2v', 'LTX-2.5 local t2v/i2v · your GPU', 'LTX-2.5 22B Distilled · your GPU', 'LTX-2.5 22B Distilled', ...OLD_ENGINE_NAMES[T2V]]) {
            expect(matchVideoRows(ranked, w).map(idOf), w).toEqual([T2V]);
        }
        const i2v = rankModels(CAPABILITY_MAP, 'image-to-video', ctxOf(true));
        expect(matchVideoRows(i2v, 'LTX-2.5 local i2v (single stage)').map(idOf)).toEqual([I2V1]);
        expect(matchVideoRows(i2v, 'LTX-2.5 22B Distilled · your GPU').map(idOf)).toEqual([T2V]);
    });
});

describe('6. supported = ON', () => {
    it('the resolver never reads proven / wireVerified', () => {
        expect(readFileSync('src/lib/engine-names.ts', 'utf8')).not.toMatch(/\.proven|wireVerified/);
    });
});

/* One menu list — D (a new shot inherits the last same-job shot's model) and E (the AD's engine
   list: Kling 4.0 Flash on a fal key, real pixel sizes, official-name pick, exact model never nearest).
   Pure tests: inheritedModelPick / inheritablePick / engineRows / engineRowFor. */
import { describe, it, expect } from 'vitest';
import { MENU_MODELS } from '@/lib/menu-models';
import { rankModels, type Job, type KeyName, type ModelCapability } from '@/lib/capability-map';
import { inheritedModelPick, type Segment } from '@/lib/segments';
import { pixelOffers, pixelSize, SIZE_NOT_MEASURED } from '@/lib/studio-bridge/pixel-sizes';
import { engineRows, engineRowFor, type EngineRow, type EngineSizes } from '@/lib/assistant-director/ad-muybridge-tools';

const idOf = (m: ModelCapability) => `${m.manifestId}|${m.modelId}`;
const hasJob = (m: ModelCapability, j: Job) => m.jobs.some((s) => s.job === j);
const T2V: Job = 'text-to-video';
const I2V: Job = 'image-to-video';

const provenT2v = MENU_MODELS.filter((m) => hasJob(m, T2V) && m.keyNeeded === 'fal' && m.proven !== false && m.wired !== false);
const unprovenT2v = MENU_MODELS.find((m) => hasJob(m, T2V) && m.proven === false && m.wired !== false);
const notWired = MENU_MODELS.find((m) => m.wired === false);

type S = Pick<Segment, 'timelineId' | 'job' | 'modelPick' | 'createdAt'>;
const seg = (job: Job, modelPick: string | undefined, createdAt: number, timelineId = 'tl-1'): S => ({ timelineId, job, modelPick, createdAt });

describe('D — a new shot with no model inherits the last same-job shot\'s pick (owner hole #51)', () => {
    it('fixtures exist: two proven fal t2v rows, an unproven t2v row, a not-wired row', () => {
        expect(provenT2v.length).toBeGreaterThanOrEqual(2);
        expect(unprovenT2v, 'an unproven t2v row').toBeTruthy();
        expect(notWired, 'a not-wired row').toBeTruthy();
    });

    it('inherits the MOST RECENT same-job pick on the same timeline', () => {
        const [a, b] = provenT2v.map(idOf);
        const segs = [seg(T2V, a, 1), seg(T2V, b, 3), seg(I2V, a, 5), seg(T2V, a, 2, 'tl-other')];
        expect(inheritedModelPick(segs, 'tl-1', T2V, () => true)).toBe(b);
    });

    it('a different job is NOT inherited; another timeline is NOT inherited; no prior shot → none', () => {
        const [a] = provenT2v.map(idOf);
        expect(inheritedModelPick([seg(T2V, a, 1)], 'tl-1', I2V, () => true)).toBeUndefined();
        expect(inheritedModelPick([seg(T2V, a, 1, 'tl-other')], 'tl-1', T2V, () => true)).toBeUndefined();
        expect(inheritedModelPick([], 'tl-1', T2V, () => true)).toBeUndefined();
    });

    it('a pick that can\'t make the job, or that usable() refuses, falls to the ranked default (undefined)', () => {
        const [a] = provenT2v.map(idOf);
        expect(inheritedModelPick([seg(T2V, a, 1)], 'tl-1', T2V, () => false)).toBeUndefined();
        const notT2v = MENU_MODELS.find((m) => !hasJob(m, T2V) && m.jobs.some((j) => j.job === 'upscale-image'));
        if (notT2v) expect(inheritedModelPick([seg(T2V, idOf(notT2v), 1)], 'tl-1', T2V, () => true)).toBeUndefined();
    });

    it('inheritablePick: proven + wired + key reached → yes; unproven or not-wired or no key → no', async () => {
        const { inheritablePick } = await import('@/components/vpb/ltx/muybridge-handle');
        const fal = new Set<string>(['fal']);
        expect(inheritablePick(idOf(provenT2v[0]), fal)).toBe(true);
        expect(inheritablePick(idOf(provenT2v[0]), new Set<string>())).toBe(false);
        expect(inheritablePick(idOf(unprovenT2v!), new Set([unprovenT2v!.keyNeeded]))).toBe(false);
        expect(inheritablePick(idOf(notWired!), new Set([notWired!.keyNeeded]))).toBe(false);
        expect(inheritablePick('nope|nothing', fal)).toBe(false);
    });

    it('end to end (pure): unproven / not-wired last picks are NOT inherited; a proven one is', async () => {
        const { inheritablePick } = await import('@/components/vpb/ltx/muybridge-handle');
        const keys = new Set<string>(['fal', unprovenT2v!.keyNeeded, notWired!.keyNeeded]);
        const usable = (p: string) => inheritablePick(p, keys);
        const good = idOf(provenT2v[0]);
        expect(inheritedModelPick([seg(T2V, good, 1)], 'tl-1', T2V, usable)).toBe(good);
        expect(inheritedModelPick([seg(T2V, good, 1), seg(T2V, idOf(unprovenT2v!), 2)], 'tl-1', T2V, usable)).toBeUndefined();
        const nwJob = notWired!.jobs[0].job;
        expect(inheritedModelPick([seg(nwJob, idOf(notWired!), 1)], 'tl-1', nwJob, usable)).toBeUndefined();
    });

    it('addSegmentAt: an explicit model wins over the inherited one (code path)', async () => {
        // addSegmentAt reads `a.modelPick || inheritedModelPick(...)` — lock the order in the source.
        const src = (await import('node:fs')).readFileSync('src/components/vpb/ltx/muybridge-handle.ts', 'utf8');
        expect(src).toMatch(/const modelPick = a\.modelPick \|\| inheritedModelPick\(st\.segments, a\.timelineId, r\.segment\.job/);
    });
});

/* The SAME sizesOf as engineContext (ad-muybridge-tools) — real pixels from pixel-sizes. */
const sizesFor = (aspect: string): EngineSizes => {
    const offers = pixelOffers();
    return (manifestId, modelId) => {
        const o = offers.find((x) => x.manifestId === manifestId && x.modelId === modelId);
        return (o?.settings ?? []).map((setting) => {
            const p = pixelSize(manifestId, modelId, setting, aspect);
            return { setting, text: p ? `${p.w}×${p.h}` : SIZE_NOT_MEASURED, area: p ? p.w * p.h : -1 };
        });
    };
};
const falRows = (job: Job) => engineRows(rankModels(MENU_MODELS, job, new Set<KeyName>(['fal']), 5), { machine: 'GPU', reachable: null }, sizesFor('16:9'), '16:9');
const LABEL = /\b(480p|720p|1080p|1440p|2K|4K)\b/;

describe('E — the AD engine list', () => {
    it('(a) on a fal-only key set, text-to-video AND image-to-video list Kling 4.0 Flash as ready', () => {
        for (const job of [T2V, I2V]) {
            const flash = falRows(job).find((r) => r.name === 'Kling 4.0 Flash');
            expect(flash, `${job} has Kling 4.0 Flash`).toBeTruthy();
            expect(flash!.ready, job).toBe(true);
        }
    });

    it('(b) sizeText is real pixels, never a 720p/4K label; an unknown model says "exact size shown after the first take"', () => {
        const rows = falRows(T2V);
        for (const r of rows) {
            expect(r.sizeText, r.id).toBeTruthy();
            expect(r.sizeText!, r.id).not.toMatch(LABEL);
        }
        expect(rows.find((r) => r.name === 'Kling 4.0 Flash')!.sizeText).toMatch(/\d+×\d+/);
        const unknown = engineRows([{ model: { manifestId: 'nobody', modelId: 'x', name: 'Nobody X', keyNeeded: 'fal' }, spec: {}, unlocked: true, fit: null }],
            { machine: 'GPU', reachable: null }, sizesFor('16:9'));
        expect(unknown[0].sizeText).toBe('exact size shown after the first take');
    });

    it('(c) engineRowFor accepts the maker\'s official name, case-insensitive', () => {
        const rows = falRows(T2V);
        const flash = rows.find((r) => r.name === 'Kling 4.0 Flash')!;
        const got = engineRowFor(rows, '  kLiNg 4.0 fLaSh ', true);
        expect('row' in got && got.row?.id).toBe(flash.id);
    });

    it('(d) two rows with the same name → refused, listing both ids', () => {
        const base: EngineRow = { id: 'fal-x|m1', name: 'Same Model', how: 'your key', ready: true, makesThisLength: true, pricePerSec: 0.1 };
        const rows: EngineRow[] = [base, { ...base, id: 'openrouter-video|m1' }];
        const got = engineRowFor(rows, 'same model', true);
        expect('refused' in got).toBe(true);
        if ('refused' in got) { expect(got.refused).toContain('fal-x|m1'); expect(got.refused).toContain('openrouter-video|m1'); }
        // the id still picks one exactly
        const byId = engineRowFor(rows, 'openrouter-video|m1', true);
        expect('row' in byId && byId.row?.id).toBe('openrouter-video|m1');
    });

    it('(e) a near name is NOT matched for picture/video — exact model, never nearest', () => {
        const all = falRows(T2V);
        const onlyFlash = all.filter((r) => r.name !== 'Kling 4.0');
        const onlyFull = all.filter((r) => r.name !== 'Kling 4.0 Flash');
        expect(onlyFlash.some((r) => r.name === 'Kling 4.0 Flash')).toBe(true);
        expect(onlyFull.some((r) => r.name === 'Kling 4.0')).toBe(true);
        const a = engineRowFor(onlyFlash, 'Kling 4.0', true);
        expect('row' in a && a.row).toBeUndefined();
        const b = engineRowFor(onlyFull, 'Kling 4.0 Flash', true);
        expect('row' in b && b.row).toBeUndefined();
        // and with both present each name gets its own row
        const c = engineRowFor(all, 'Kling 4.0', true);
        expect('row' in c && c.row?.name).toBe('Kling 4.0');
    });

    it('sound shots keep AD-F11: "Eleven v4" → the Eleven v4 row the director can RUN, not the key-less exact name', () => {
        const rows: EngineRow[] = [
            { id: 'elevenlabs|eleven_v4', name: 'Eleven v4', how: 'needs a key', ready: false, makesThisLength: true, pricePerSec: null },
            { id: 'fal-elevenlabs|eleven-v4', name: 'Eleven v4 voice (fal)', how: 'your key', ready: true, makesThisLength: true, pricePerSec: 0.01 },
        ];
        const got = engineRowFor(rows, 'Eleven v4', false);
        expect('row' in got && got.row?.id).toBe('fal-elevenlabs|eleven-v4');
        const exact = engineRowFor(rows, 'Eleven v4', true); // picture/video: exact name only
        expect('row' in exact && exact.row?.id).toBe('elevenlabs|eleven_v4');
    });
});

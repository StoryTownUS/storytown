import { describe, it, expect } from 'vitest';
import { rankModels, modelsForJob, type Job, type KeyName, type RankedModel, type ModelOptionGroup } from '@/lib/capability-map';
import { CAPABILITY_MAP } from '@/lib/capability-map.data';
import { buildModelOptions, buildModelOptionsWithGpu, modelWhy, modelPickValue, plainModelName } from '../components/vpb/SegmentSettings';

/* ─── Card KF-2: the model menu on the shot card face ───────────────────────────────────
   the owner: the foot of the card reads "Audio to Video · LTX 2.5 Fast" — "you should be able to
   click on it, a menu, just like the take menu… and select the available models."

   ONE LIST, TWO DOORS: the card face and the Properties panel draw the same rows from the same
   builder, so they can never disagree. The card passes no GPU machines (it has no room to ask
   which one, and the pick keeps whatever Settings already chose); the panel folds its GPU
   machines in. Everything else — the rows, their order, their labels, their reasons — is identical.

   This test pins that down against the REAL capability map, for the two jobs the owner named:
   text-to-video (T2V) and audio-to-video (A2V, what "Audio to Video · LTX 2.5 Fast" is). */

/** Every key in the map — "I hold them all", the richest list the menu can show. */
const ALL_KEYS = new Set(CAPABILITY_MAP.flatMap(m => [m.keyNeeded]).filter(Boolean)) as Set<KeyName>;
/** No keys at all — every row is listed but greyed, with the key it needs. */
const NO_KEYS = new Set<KeyName>();

/** The GPU manifests are the ONE thing the card menu can't show — it holds no live machine state.
 *  (The panel folds them in via buildModelOptionsWithGpu; the card calls buildModelOptions.) */
const isGpuManifest = (manifestId: string) => manifestId === 'comfyui';

const rowsOf = (groups: ModelOptionGroup[]) => groups.flatMap(g => g.rows);
const valuesOf = (groups: ModelOptionGroup[]) => rowsOf(groups).map(r => r.value);

const shot = (job: Job, keys: Set<KeyName>, seconds?: number): RankedModel[] =>
    rankModels(CAPABILITY_MAP, job, keys, seconds);

describe('card model menu: the builder behind both doors', () => {
    it('is the ONLY builder — the panel door is the card door plus the GPU machines', () => {
        for (const job of ['text-to-video', 'audio-to-video'] as Job[]) {
            const ranked = shot(job, ALL_KEYS, 5);
            const card = buildModelOptions(ranked);
            const panel = buildModelOptionsWithGpu(ranked, []);   // no machine configured
            // Same list, same order, same labels, same reasons — one function, two doors.
            expect(panel).toEqual(card);
        }
    });

    it('lists every model the job offers that is not a GPU run, and hides none behind a missing key', () => {
        const ranked = shot('text-to-video', ALL_KEYS, 5);
        const values = valuesOf(buildModelOptions(ranked));
        expect(values.length).toBeGreaterThan(0);
        // One row per (manifest, model) the map declares for this job — identity by pick key.
        // The card menu has no GPU door (no live machine state), so the GPU manifests are the one
        // deliberate omission: every non-GPU row the map declares must be here.
        const expected = modelsForJob(CAPABILITY_MAP, 'text-to-video')
            .filter(x => !isGpuManifest(x.model.manifestId))
            .map(x => modelPickValue(x.model.manifestId, x.model.modelId));
        expect(new Set(values)).toEqual(new Set(expected));
        expect(new Set(values).size).toBe(values.length);      // never a duplicate row
    });

    it('a model the user has no key for is still listed, greyed, with the key it needs', () => {
        const withAll = rowsOf(buildModelOptions(shot('text-to-video', ALL_KEYS, 5)));
        const withNone = rowsOf(buildModelOptions(shot('text-to-video', NO_KEYS, 5)));
        expect(withAll.every(r => !r.off)).toBe(true);
        // Nothing disappeared when the keys went away … and every row got a reason to show.
        expect(withNone.map(r => r.value).sort()).toEqual(withAll.map(r => r.value).sort());
        expect(withNone.every(r => r.off && r.why.length > 0)).toBe(true);
    });

    it('a resold row says so; a GPU row never reaches the card menu', () => {
        const groups = buildModelOptions(shot('text-to-video', ALL_KEYS, 5));
        const titles = groups.map(g => g.title);
        expect(titles).toContain('Same models through another service');
        // The card's list carries no GPU machine group: it holds no live machine state.
        expect(titles.some(t => /comfy|gpu|machine/i.test(t))).toBe(false);
    });

    it('T2V and A2V are two different lists (the shot decides, not the card)', () => {
        const t2v = valuesOf(buildModelOptions(shot('text-to-video', ALL_KEYS, 5)));
        const a2v = valuesOf(buildModelOptions(shot('audio-to-video', ALL_KEYS, 5)));
        expect(t2v.length).toBeGreaterThan(0);
        expect(a2v.length).toBeGreaterThan(0);
        expect(a2v).not.toEqual(t2v);
    });

    it('the pick key is the panel\'s field value — picking on the card writes what the panel writes', () => {
        const ranked = shot('audio-to-video', ALL_KEYS, 5);
        for (const r of ranked) {
            const noMachine = modelPickValue(r.model.manifestId, r.model.modelId);
            const onMachine = modelPickValue(r.model.manifestId, r.model.modelId, 'local-1');
            const row = rowsOf(buildModelOptions([r]))[0];
            if (row) expect(row.value).toBe(noMachine);          // the card writes this exact string
            expect(onMachine).not.toBe(noMachine);               // …and the panel's GPU pick differs by machine
        }
    });

    it('a disabled row carries the same sentence the panel shows for it (modelWhy)', () => {
        const ranked = shot('text-to-video', NO_KEYS, 5);
        for (const group of buildModelOptions(ranked)) {
            for (const row of group.rows) {
                expect(row.off).toBe(true);                       // no keys → every row is greyed
                expect(row.why).toBeTruthy();
            }
        }
        // Same function the panel draws its <option title> from — the sentences can't drift.
        // (The row for that model; the GPU manifests never reach the card menu, so skip them.)
        const nonGpu = ranked.find(r => !isGpuManifest(r.model.manifestId))!;
        const one = buildModelOptions([nonGpu])[0].rows[0];
        expect(one.why).toBe(modelWhy(nonGpu));
        // A row that is fine to use needs no reason (no tooltip noise in the menu). A 'rounds' fit
        // still reports its length, so "no reason" means: '' exactly when modelWhy says ''.
        const ok = buildModelOptions(shot('text-to-video', ALL_KEYS, 5));
        const okRanked = shot('text-to-video', ALL_KEYS, 5);
        const byValue = new Map(okRanked.map(r => [modelPickValue(r.model.manifestId, r.model.modelId), r]));
        for (const g of ok) for (const row of g.rows) {
            expect(row.why).toBe(modelWhy(byValue.get(row.value)!));
        }
    });

    it('labels match plainModelName — the card face and the panel name a model the same way', () => {
        const ranked = shot('audio-to-video', ALL_KEYS, 5);
        for (const group of buildModelOptions(ranked)) {
            for (const row of group.rows) expect(row.label).toBeTruthy();
        }
        for (const r of ranked) {
            const row = rowsOf(buildModelOptions([r]))[0];
            if (row) expect(row.label).toBe(plainModelName(r.model));
        }
    });

    it('the list is stable: same shot, same keys → the same list (no position-dependent order)', () => {
        const a = buildModelOptions(shot('text-to-video', ALL_KEYS, 5));
        const b = buildModelOptions(shot('text-to-video', ALL_KEYS, 5));
        expect(a).toEqual(b);
    });
});

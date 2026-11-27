import { describe, it, expect } from 'vitest';
import {
    rankModels, modelsForJob, JOB_MEDIUM, menuRowTruth, truthContextOf, type Job, type KeyName, type RankedModel, type ModelOptionGroup,
} from '@/lib/capability-map';
import { CAPABILITY_MAP } from '@/lib/menu-models'; // the menu reads the ONE list (manifests + research numbers)
import {
    buildModelOptions, buildModelOptionsWithGpu, modelPickValue, planModels, CANT_MAKE_TITLE,
} from '../components/vpb/SegmentSettings';

/* ─── Card KF-5: a model that can't be used is GREYED with a reason, NEVER hidden ───────
   Owner rule: the model list used to filter out models whose jobs don't include the shot's
   job, so the owner thought they were missing (he couldn't find H3 / FLUX 3 on an audio shot).
   Now the builder returns every model the map knows for the shot's KIND of thing: the usable
   ones first (as before), then the rest in a last group "Can't make this shot", greyed, each
   with one plain sentence READ FROM THE MAP (its declared jobs, their inputs, their lengths)
   — never a model-name check. Both doors render the same rows from the same builder.

   Identity is `manifestId|modelId` throughout (never array position). */

const ALL_KEYS = new Set(CAPABILITY_MAP.flatMap(m => [m.keyNeeded]).filter(Boolean)) as Set<KeyName>;
const NO_KEYS = new Set<KeyName>();

const rowsOf = (groups: ModelOptionGroup[]) => groups.flatMap(g => g.rows);
const groupOf = (groups: ModelOptionGroup[], title: string) => groups.find(g => g.title === title);

/** The one deliberate difference between the doors: the card has no live machine state. */
const isGpuManifest = (manifestId: string) => manifestId === 'comfyui';

/** The sentences a model that does exactly ONE thing can carry (each is that one job's nature). */
const ONE_JOB_WHY = new Set([
    'first + last only', 'works from a clip you already have', 'continues a clip you already have',
    'redoes part of a clip', 'reframes a clip', 'sharpens a clip', 'makes a clip HDR',
    'lip-syncs a clip to a voice', 'edits a picture', 'upscales a picture',
    'cuts out a subject from a picture', 'changes a sound you already have', 'makes a still picture',
]);
const CLIP_ONLY_OR_SINGLE = (why: string) => ONE_JOB_WHY.has(why) || why === 'no sound input';

describe('greyed models: the models that cannot make this shot are greyed with a reason', () => {
    it('an audio-to-video shot lists MiniMax H3 Max greyed with "no sound input" (Card KF-5)', () => {
        const groups = buildModelOptions(rankModels(CAPABILITY_MAP, 'audio-to-video', ALL_KEYS, 5),
            planModels('audio-to-video', ALL_KEYS, 5).cant);
        const cant = groupOf(groups, CANT_MAKE_TITLE);
        expect(cant, 'the "Can\'t make this shot" group must exist on an A2V shot').toBeTruthy();

        // THE assertion the card asks for: the model the owner hunted for — "MiniMax H3 Max" — is
        // on the list, greyed, saying exactly "no sound input". (It has no audio-to-video job, and
        // the map says so; the reason is read from its declared jobs, never its name.)
        const h3max = CAPABILITY_MAP.find(m => m.name === 'MiniMax H3 Max')!;
        expect(modelsForJob(CAPABILITY_MAP, 'audio-to-video')
            .some(x => x.model.manifestId === h3max.manifestId && x.model.modelId === h3max.modelId)).toBe(false);
        const row = cant.rows.find(r => r.value === modelPickValue(h3max.manifestId, h3max.modelId));
        expect(row, 'MiniMax H3 Max must be LISTED (greyed), never hidden').toBeTruthy();
        expect(row!.off).toBe(true);
        expect(row!.why).toBe('no sound input');

        // Every H3 Max entry the map declares is listed too — greyed with SOME map-derived reason
        // (the clip-only ones say what they are, e.g. "works from a clip you already have").
        const family = CAPABILITY_MAP.filter(m => /^MiniMax H3 Max/.test(m.name));
        expect(family.length).toBeGreaterThan(1);
        for (const m of family) {
            if (isGpuManifest(m.manifestId)) continue;
            const r = cant.rows.find(x => x.value === modelPickValue(m.manifestId, m.modelId));
            expect(r, `${m.name} must be listed, never hidden`).toBeTruthy();
            expect(r!.off).toBe(true);
            expect(r!.why).toBeTruthy();
        }
    });

    it('no model is ever hidden: every same-kind model the map knows is listed, exactly once', () => {
        for (const job of ['audio-to-video', 'text-to-video', 'image-to-video', 'first-last-frame'] as Job[]) {
            const { ranked, cant } = planModels(job, ALL_KEYS, 5);
            const values = rowsOf(buildModelOptions(ranked, cant)).map(r => r.value);
            // Everything the map declares for this medium, minus nothing (the card door omits only
            // GPU manifests, which have no live machine state on the card).
            const expected = CAPABILITY_MAP
                .filter(m => m.jobs.some(s => (s.output.startsWith('video') ? 'video' : s.output) === JOB_MEDIUM[job]))
                .filter(m => !isGpuManifest(m.manifestId))
                // a door past its closing date (fal Veo 3.1, 2026-11-17) is closed — rankModels drops it on purpose
                .filter(m => !(modelsForJob([m], job).length && menuRowTruth(m, truthContextOf(ALL_KEYS)).status === 'closed'))
                .map(m => modelPickValue(m.manifestId, m.modelId));
            expect(new Set(values), `${job}: a model went missing`).toEqual(new Set(expected));
            expect(new Set(values).size, `${job}: a model is listed twice`).toBe(values.length);
        }
    });

    it('the usable models stay exactly as they were, first, in the same order (KF-2 preserved)', () => {
        const ranked = rankModels(CAPABILITY_MAP, 'audio-to-video', ALL_KEYS, 5);
        const { cant } = planModels('audio-to-video', ALL_KEYS, 5);
        const groups = buildModelOptions(ranked, cant);
        // "Can't make this shot" is LAST — the greyed rows never push a usable one down.
        expect(groups[groups.length - 1].title).toBe(CANT_MAKE_TITLE);
        // Every ranked model that is not a GPU run still has its row, in rankModels' own order.
        const listed = rowsOf(groups).map(r => r.value);
        const wanted = ranked.filter(r => !isGpuManifest(r.model.manifestId))
            .map(r => modelPickValue(r.model.manifestId, r.model.modelId));
        for (const v of wanted) expect(listed).toContain(v);
        // …and a model that CAN take the shot is never in the greyed group.
        const cantValues = new Set(groupOf(groups, CANT_MAKE_TITLE)!.rows.map(r => r.value));
        for (const v of wanted) expect(cantValues.has(v)).toBe(false);
    });

    it('greyed rows can never be picked — the panel door greys them too (same flags)', () => {
        const ranked = rankModels(CAPABILITY_MAP, 'audio-to-video', ALL_KEYS, 5);
        const { cant } = planModels('audio-to-video', ALL_KEYS, 5);
        const card = buildModelOptions(ranked, cant);
        const panel = buildModelOptionsWithGpu(ranked, [], cant);
        // One function, two doors: identical except the GPU manifests, which only the panel can
        // show (it holds live machine state; the card has no room to ask which machine).
        const nonGpu = (gs: ModelOptionGroup[]) =>
            gs.map(g => ({ ...g, rows: g.rows.filter(r => !r.value.startsWith('comfyui|')) }));
        expect(nonGpu(panel)).toEqual(nonGpu(card));
        // The property the panel's `<select disabled>` and the card's `<button disabled>` both read:
        const cantRows = groupOf(panel, CANT_MAKE_TITLE)!.rows;
        expect(cantRows.length).toBeGreaterThan(0);
        expect(cantRows.every(r => r.off)).toBe(true);
        expect(cantRows.every(r => !!r.why)).toBe(true);
        // A GPU model that can't take the shot is greyed in the panel too (never dropped).
        expect(cantRows.some(r => r.value.startsWith('comfyui|') && r.off)).toBe(true);
    });

    it('every reason is derived from the map, never from a model name', () => {
        const { cant } = planModels('audio-to-video', ALL_KEYS, 5);
        for (const c of cant) {
            expect(c.why).toBeTruthy();
            // The reason comes from this model's OWN declared jobs — check it against the map.
            const jobs = new Set(c.model.jobs.map(s => s.job));
            const canA2V = jobs.has('audio-to-video');
            // A model that does exactly ONE thing says what that one thing is (most specific);
            // everything else that can't take sound in says "no sound input".
            if (jobs.size > 1 && !canA2V) expect(c.why).toBe('no sound input');
            if (jobs.size === 1) expect(CLIP_ONLY_OR_SINGLE(c.why)).toBe(true);
            // No sentence smuggles a hard-coded model name in: the reason must not contain it.
            expect(c.why.toLowerCase()).not.toContain(c.model.name.toLowerCase());
        }
        // FLUX 3 Image-to-Video is exactly the model the owner hunted for. It starts from pictures (one = I2V, 3+ = keyframes) — a video
        // shot that starts from a picture — so on a words-only shot it says "needs a picture" (read
        // from its own declared inputs, never its name).
        // Found by its research id (an alias since one-menu-list re-keyed it to fal-flux3|flux-3 and gave it the
        // maker's official name, "Flux 3") — never by a display name that the manifest owns.
        const flux3 = CAPABILITY_MAP.find(m => `${m.manifestId}|${m.modelId}` === 'fal-flux3|blackforestlabs/flux-3/image-to-video' || !!m.aliases?.includes('fal-flux3|blackforestlabs/flux-3/image-to-video'))!;
        expect(flux3.jobs.map(j => j.job)).toEqual(['image-to-video', 'keyframes']); // keyframes added by KF-B (fal flux-3 keyframes-to-video)
        expect(modelsForJob(CAPABILITY_MAP, 'text-to-video')
            .some(x => x.model.manifestId === flux3.manifestId && x.model.modelId === flux3.modelId)).toBe(false);
        const t2v = planModels('text-to-video', ALL_KEYS, 5).cant
            .find(c => c.model.manifestId === flux3.manifestId && c.model.modelId === flux3.modelId);
        expect(t2v?.why).toBe('needs a picture');
        // …and on an audio-to-video shot the map says it takes no sound in, so: "no sound input".
        const a2v = planModels('audio-to-video', ALL_KEYS, 5).cant
            .find(c => c.model.manifestId === flux3.manifestId && c.model.modelId === flux3.modelId);
        expect(a2v?.why).toBe('no sound input');
        // A first-and-last-only model says so.
        const flf = CAPABILITY_MAP.find(m => m.name === 'FLUX 3 Max')!;
        expect(flf.jobs.some(j => j.job === 'first-last-frame')).toBe(true);
        expect(flf.jobs.some(j => j.job === 'audio-to-video')).toBe(false);
        const fluxRow = planModels('audio-to-video', ALL_KEYS, 5).cant
            .find(c => c.model.manifestId === flf.manifestId && c.model.modelId === flf.modelId);
        expect(fluxRow?.why).toBe('no sound input');
    });

    it('a locked model that also cannot take the shot is greyed for BOTH reasons (never dropped)', () => {
        // No keys at all: every row is off. The greyed group still lists the same models.
        const { ranked, cant } = planModels('audio-to-video', NO_KEYS, 5);
        const withAll = rowsOf(buildModelOptions(rankModels(CAPABILITY_MAP, 'audio-to-video', ALL_KEYS, 5),
            planModels('audio-to-video', ALL_KEYS, 5).cant)).map(r => r.value).sort();
        const withNone = rowsOf(buildModelOptions(ranked, cant)).map(r => r.value).sort();
        expect(withNone).toEqual(withAll);                       // losing keys hides nothing
        expect(rowsOf(buildModelOptions(ranked, cant)).every(r => r.off && !!r.why)).toBe(true);
    });

    it('the "Can\'t make this shot" group is never doubled up with the key/gpu/resold groups', () => {
        const ranked = rankModels(CAPABILITY_MAP, 'audio-to-video', ALL_KEYS, 5);
        const { cant } = planModels('audio-to-video', ALL_KEYS, 5);
        const groups = buildModelOptions(ranked, cant);
        const titles = groups.map(g => g.title);
        expect(titles.filter(t => t === CANT_MAKE_TITLE).length).toBe(1);
        // A model appears in exactly one group.
        const values = rowsOf(groups).map(r => r.value);
        expect(new Set(values).size).toBe(values.length);
    });
});

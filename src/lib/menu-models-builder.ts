/* ═══════════════════════════════════════════════════════════════
   The MENU_MODELS *builder* (split out in BRIDGE GRID 4b, t_a7ab5c16, 2026-11-07) — the manifest
   + research merge logic that used to live in menu-models.ts. Moved here so grid.ts can import
   `buildMenuModels` WITHOUT a circular import back through menu-models.ts (which now imports
   `GRID` from grid.ts to build MENU_MODELS). menu-models.ts re-exports everything below for
   existing callers — import path `@/lib/menu-models` is unchanged for them.

   House rule (unchanged from menu-models.ts): the Studio Bridge manifests (registry PROVIDERS)
   are THE list of models. The research map (capability-map.data.ts, generated from
   ~/StoryTown/research) only supplies per-job NUMBERS (lengths, sizes, prices, extras) for
   models the manifests carry:
     • research entries whose manifest + model are live keep their numbers (re-keyed to the
       manifest's own model id when the research spelled it differently);
     • every live manifest model with a video / picture job and NO research entry gets an entry
       derived from the manifest itself (capabilities, videoControls, model cost), marked
       `source: 'manifest'` + a notStated line — nothing pretends to be researched;
     • a research entry whose manifest is LIVE but whose model the manifest doesn't carry (yet)
       is KEPT as `wired: false`, `proven: false` + NOT_WIRED_NOTE — never dropped, never a default;
     • DROPPED only: entries whose manifest is gone / coming-soon, and live manifests that
       advertise NO video/picture capability (IC-Light `capabilities: []`).
   ═══════════════════════════════════════════════════════════════ */
import type { Job, JobSpec, KeyName, ModelCapability } from './capability-map';
import { JOB_MEDIUM } from './capability-map';
import type { Capability, ModelSpec, ProviderManifest } from './studio-bridge/types';
import { CAPABILITY_CATEGORY } from './studio-bridge/types';
import { MODEL_PROOFS } from './studio-bridge/proofs';
import { getProviderById } from './studio-bridge/registry';

/** Bridge capability → the menu's Job. Explicit; `null` = no shot job for it. Locked by
 *  src/__tests__/one-menu-list.test.ts (every Capability must be listed). */
export const CAPABILITY_TO_JOB: Record<Capability, Job | null> = {
    'text-to-video': 'text-to-video',
    'image-to-video': 'image-to-video',
    'keyframed-start-end': 'first-last-frame',
    'keyframed-multi': 'keyframes',
    'audio-to-video': 'audio-to-video',
    'video-to-video': 'video-to-video',
    'video-conditioning': 'video-to-video',
    'performance-transfer': 'video-to-video',
    'extend-video': 'extend',
    'lipsync': 'lipsync',
    'text-to-image': 'text-to-image',
    'image-edit': 'image-edit',
    'instruct-edit': 'image-edit',
    'character-composite': 'image-edit',
    'character-angle': 'image-edit',
    'inpaint': 'image-edit',
    'outpaint': 'image-edit',
    'relight': 'image-edit',
    'upscale': 'upscale-image',
    'upscale-video': 'upscale-video',
    'remove-background': 'remove-background',
    'video-matte': 'video-matte',
    'refine': 'refine',
    'decompress': 'decompress',
    'clean-plate': 'clean-plate',
    'hdr-look': 'grade',
    'color-grade': 'grade',
    'color-correction': 'grade',
    'colorize': 'colorize',
    'finish-draft': 'finish-draft',
    // CHANGE-CARDS-SETTINGS: Change it card ability tags — the model's job stays video-to-video.
    'restyle-video': 'video-to-video',
    'relight-video': 'video-to-video',
    'background-video': 'video-to-video',
    'region-edit-video': 'video-to-video',
    'vfx-video': 'video-to-video',
    'reimagine-performance': 'video-to-video',
    'text-to-speech': 'text-to-speech',
    'sound-effects': 'text-to-sfx',
    'music-generation': 'text-to-music',
    'voice-clone': null,
    'motion-control': null,
    'prompt-rewrite': null,
    '3d-world': null,
    'llm-chat': null,
    'llm-vision': null,
    'reference-search': null,
};

/** Manifest auth.clientField → the menu's key name: the field minus its `Key` suffix, lower-cased
 *  (`ltxDirect` → ltx, `comfyUrl` → comfyui). Only a NAME is read — never a key value. */
const KEY_NAMES: readonly KeyName[] = ['fal', 'google', 'ltx', 'runway', 'kling', 'luma', 'openrouter', 'replicate',
    'elevenlabs', 'openai', 'comfyui', 'hedra', 'synclabs', 'higgsfield', 'bfl', 'stability', 'minimax', 'suno', 'akool'];
const KEY_ALIAS: Record<string, KeyName> = { ltxdirect: 'ltx', comfyurl: 'comfyui' };
export function keyNameForField(clientField: string): KeyName | undefined {
    const base = clientField.replace(/Key$/, '').toLowerCase();
    return KEY_ALIAS[base] ?? (KEY_NAMES as readonly string[]).find(k => k === base) as KeyName | undefined;
}

/** Video or picture job (the scope of the one-list rule). */
export const isPictureOrVideoJob = (j: Job): boolean => JOB_MEDIUM[j] === 'video' || JOB_MEDIUM[j] === 'image';

const JOB_INPUTS: Partial<Record<Job, string[]>> = {
    'text-to-video': ['text'], 'image-to-video': ['image', 'text?'], 'first-last-frame': ['image', 'image', 'text?'],
    'keyframes': ['image', 'image', 'image?', 'text?'], 'audio-to-video': ['audio', 'image?', 'text?'],
    'video-to-video': ['video', 'text?'], 'extend': ['video', 'text?'], 'lipsync': ['video|image', 'audio'],
    'text-to-image': ['text'], 'image-edit': ['image', 'text?'], 'upscale-image': ['image'], 'remove-background': ['image'],
    'video-matte': ['video'],
    'upscale-video': ['video'],
    'refine': ['video'], 'decompress': ['video'], 'clean-plate': ['video'],
};

/** Jobs a manifest advertises (video / picture only), in a stable order. */
function manifestJobs(p: ProviderManifest): Job[] {
    const out: Job[] = [];
    for (const c of p.capabilities) {
        const j = CAPABILITY_TO_JOB[c];
        if (j && isPictureOrVideoJob(j) && !out.includes(j)) out.push(j);
    }
    return out;
}

/** Jobs a manifest advertises for ONE medium, read off the CAPABILITY's own category —
 *  not JOB_MEDIUM[job] — because a mixed-media job (e.g. 'grade': fal Color Correction is
 *  pictures-only, LTX-2.3 HDR / Runway Aleph / Luma Modify / Kling Edit are video-only, same
 *  Job) has no single medium of its own. Per-capability category is the source of truth; see
 *  CAPABILITY_CATEGORY (studio-bridge/types.ts) and the TOOLS-C3 comment there. */
function manifestJobsForMedium(p: ProviderManifest, medium: 'image' | 'video'): Job[] {
    const out: Job[] = [];
    for (const c of p.capabilities) {
        const j = CAPABILITY_TO_JOB[c];
        if (j && isPictureOrVideoJob(j) && CAPABILITY_CATEGORY[c] === medium && !out.includes(j)) out.push(j);
    }
    return out;
}

/** A model's own jobs: the manifest's, narrowed by the cost unit when it speaks for one medium
 *  (a per-image model on a mixed manifest is a picture model, a per-second one a video model). */
function modelJobs(p: ProviderManifest, m: ModelSpec): Job[] {
    // The model's OWN abilities (maker docs) win over the door's list when the manifest states them.
    if (m.capabilities?.length) {
        const own: Job[] = [];
        for (const c of m.capabilities) { const j = CAPABILITY_TO_JOB[c]; if (j && isPictureOrVideoJob(j) && !own.includes(j)) own.push(j); }
        return own;
    }
    const jobs = manifestJobs(p);
    const medium = m.unit === 'per-image' ? 'image' : m.unit === 'per-second' ? 'video' : null;
    if (!medium) {
        // No cost-unit medium signal (e.g. 'per-generation', Replicate/Higgsfield pay-per-use
        // models) — derive the model's OWN jobs from its `supportedFeatures` (real capability
        // strings per the maker's docs) instead of inheriting every job the manifest's OTHER
        // models carry. Owner bug (GRID check, 2026-11-07): Wan 2.1 (video-only) sat on the
        // SAME `wan-replicate` manifest as a text-to-image model, so with no medium to narrow
        // by it fell through to `manifestJobs(p)` — the manifest's FULL capability list,
        // including 'text-to-image' — and showed under Pictures at a borrowed sibling price.
        const own: Job[] = [];
        for (const f of m.supportedFeatures ?? []) {
            const j = CAPABILITY_TO_JOB[f as Capability];
            // Intersect with the manifest's OWN unnarrowed job list: supportedFeatures only
            // ever NARROWS what the manifest already claims, it never adds a job the manifest
            // itself doesn't support — otherwise a deliberately-retired manifest (capabilities
            // emptied to [], e.g. fal-iclight) would resurrect itself via a model's leftover
            // UI-control supportedFeatures list.
            if (j && isPictureOrVideoJob(j) && jobs.includes(j) && !own.includes(j)) own.push(j);
        }
        return own.length ? own : jobs;
    }
    const narrowed = manifestJobsForMedium(p, medium);
    if (narrowed.length) return narrowed;
    if (jobs.length === 0) return jobs; // manifest claims NOTHING (e.g. deliberately retired,
    // capabilities: [] — fal-iclight) — never invent a job out of thin air for an empty list.
    // The manifest's capability list maps ONLY to the OTHER medium's Job (e.g. 'relight' /
    // 'character-angle' both map to the image Job 'image-edit' in CAPABILITY_TO_JOB — they are
    // normally picture edits), but THIS model's own unit says the real output is `medium` —
    // never silently keep the wrong-medium job. Owner bug (GRID check, 2026-11-07): MiniMax H3
    // Max Camera / Relight are per-second VIDEO models wired through 'character-angle' /
    // 'relight', so they fell back to the unnarrowed (image) job list and showed under
    // Pictures at a bogus "$0.40/picture" (duration × per-second rate mis-read as a flat
    // per-image price). Fall back to the generic job for THIS medium instead.
    const fallbackJob: Job | null = medium === 'video' ? 'video-to-video' : medium === 'image' ? 'image-edit' : null;
    return fallbackJob ? [fallbackJob] : jobs;
}

/** models-page-fixes (owner GO 2026-12-11: Wan2.1 + Wan 2.2 Animate Replace sat in the picture editor's Generate list):
 *  does this model MAKE PICTURES? Read off `modelJobs` (the same per-model job list every menu uses) — false only when
 *  every job it has is a video / sound job. No job at all (a manifest that names none) is not judged here. */
export function makesPictures(p: ProviderManifest, m: ModelSpec): boolean {
    const jobs = modelJobs(p, m);
    return jobs.length === 0 || jobs.some(j => JOB_MEDIUM[j] === 'image');
}

const isLive = (p: ProviderManifest | undefined): p is ProviderManifest => !!p && !p.comingSoon;
const norm = (s: string) => s.toLowerCase().replace(/^fal-ai\//, '').replace(/[^a-z0-9]/g, '');
const normName = (s: string) => s.toLowerCase().replace(/\([^)]*\)/g, '').replace(/[^a-z0-9]/g, '');

/** The manifest model a research entry means — exact id, then the same id spelled as a fal
 *  endpoint path, then the same display name, then the manifest's only model. */
function matchModel(p: ProviderManifest, e: ModelCapability): ModelSpec | undefined {
    const ms = p.models;
    return ms.find(m => m.id === e.modelId)
        ?? ms.find(m => norm(m.id) === norm(e.modelId))
        ?? ms.find(m => normName(m.name) === normName(e.name))
        ?? (ms.length === 1 ? ms[0] : undefined);
}

function derivedSpec(p: ProviderManifest, m: ModelSpec, job: Job): JobSpec {
    const vc = p.videoControls;
    // TOOLS-C3: 'grade' spans both media (fal Color Correction = pictures, LTX HDR/Aleph/Modify/
    // Kling edit = video) — JOB_MEDIUM alone can't tell which for a mixed job, so prefer the
    // MODEL's own capability category (the capability that actually maps to this job) when present.
    const ownCat = m.capabilities?.length
        ? m.capabilities.filter(c => CAPABILITY_TO_JOB[c] === job).map(c => CAPABILITY_CATEGORY[c]).find(cat => cat === 'video' || cat === 'image')
        : undefined;
    const video = ownCat ? ownCat === 'video' : JOB_MEDIUM[job] === 'video';
    const secs = video && vc ? vc.durationsSec.filter((d): d is number => typeof d === 'number') : [];
    const perSec = m.unit === 'per-second';
    return {
        job,
        inputs: JOB_INPUTS[job] ?? [],
        output: video ? (vc && vc.audioMode !== 'none' ? 'video+audio' : 'video') : 'image',
        durationsSec: secs.length ? secs : null,
        minSec: secs.length ? Math.min(...secs) : null,
        maxSec: secs.length ? Math.max(...secs) : null,
        lengthFollowsInput: job === 'audio-to-video',
        resolutions: (video ? (vc?.resolutions ?? p.resolutions) : p.resolutions)?.length ? [...(video ? (vc?.resolutions ?? p.resolutions) : p.resolutions)] : null,
        fps: video && vc?.fps?.length ? [...vc.fps] : null,
        aspects: (video ? vc?.aspectRatios : undefined) ?? m.supportedAspectRatios ?? p.aspectRatios ?? null,
        extras: [],
        pricePerSec: perSec ? m.costPerUnit : null,
        priceNote: perSec || m.unit === 'free' ? null : `$${m.costPerUnit} ${m.unit.replace(/^per-/, 'per ')} (manifest)`,
        limitsNote: vc?.notes ?? null,
    };
}

/** The greyed-row reason (and notStated line) of a model the maker offers that StoryTown hasn't wired. */
export const NOT_WIRED_NOTE = 'offered by the maker, not wired in StoryTown yet';

export const MANIFEST_SOURCE_NOTE = 'not researched — derived from the Studio Bridge manifest (capabilities, videoControls, model cost)';

/** Has THIS model passed a real run? A manifest's `wireVerified` is per DOOR: Runway's was earned by
 *  Gen-4.5, which made Gen-4 Turbo look proven and become the text-to-video default (live AD check
 *  2026-11-07). Rule: a door whose runs are logged per model in proofs.ts (the Models grid's log) is
 *  judged per model; a door with no logged runs yet keeps its older door-wide proof. */
export type ProofCheck = (manifestId: string, modelId: string) => boolean;
export const loggedProof: ProofCheck = (manifestId, modelId) =>
    !MODEL_PROOFS.some(p => p.manifestId === manifestId && !ownWire(manifestId, p.modelId)) || MODEL_PROOFS.some(p => p.manifestId === manifestId && p.modelId === modelId);
/** proofs-change-it (2026-12-10): a proof of an `ownProofOnly` / `wireOwner` model is its OWN wire's — it never ends the
 *  door-wide proof of the door's other models (LTX-2.3 22B's run must not un-prove LTX-2.5 Fast / Pro). */
const ownWire = (manifestId: string, modelId: string) => {
    const m = getProviderById(manifestId)?.models?.find((x) => x.id === modelId);
    return !!(m?.ownProofOnly || m?.wireOwner);
};

/** TOOLS-G2a review fix (t_fc8b10e3, 2026-11-07): a model carrying `ModelSpec.wireOwner` is sent
 *  by another module, not this door's own requestTransformer — the door-wide `wireVerified`
 *  fallback `loggedProof` grants to every unproven model on a proven door (e.g. fal-ltx, earned by
 *  LTX-2.5) must NEVER reach it. Such a model is proven ONLY by an EXACT MODEL_PROOFS row for this
 *  exact manifestId+modelId — never the "no proofs logged for this door yet" fallback either. */
export const hasExactProof: ProofCheck = (manifestId, modelId) =>
    MODEL_PROOFS.some(p => p.manifestId === manifestId && p.modelId === modelId);

/** Build the ONE menu list from the manifests (+ research numbers). Pure — tests pass their own lists. */
export function buildMenuModels(research: readonly ModelCapability[], providers: readonly ProviderManifest[], hasProof: ProofCheck = loggedProof): ModelCapability[] {
    const byId = new Map(providers.map(p => [p.id, p] as const));
    const out: ModelCapability[] = [];
    const covered = new Set<string>(); // `${manifestId}|${modelId}|${job}` taken by research

    for (const e of research) {
        const videoPic = e.jobs.filter(j => isPictureOrVideoJob(j.job));
        const p = byId.get(e.manifestId);
        // H-RUN-93 (owner 2026-11-11): every lip-sync engine is a manifest now (manifests/lipsync.ts). A `lipsync-router:`
        // research row with NO manifest is the old router's dead wire — LivePortrait: it takes a driving VIDEO, never a
        // voice (its own research note), so it is not a lip-sync choice; it lives only as performance transfer
        // (fal-live-portrait). Dropped, never listed as lip-sync.
        if (!p && e.manifestId.startsWith('lipsync-router:')) continue;
        // Not a Bridge manifest model (GPU workflows, router doors) or audio-only: pass through.
        if (e.manifestId === 'comfyui' || (!p && e.manifestId.includes(':')) || !videoPic.length) {
            out.push(e);
            continue;
        }
        const audio = e.jobs.filter(j => !isPictureOrVideoJob(j.job));
        let target: ProviderManifest | undefined = isLive(p) ? p : undefined;
        let model = target ? matchModel(target, e) : undefined;
        if (!model) { // the research named the wrong manifest — find the exact model id elsewhere
            for (const q of providers) {
                if (!isLive(q)) continue;
                const hit = q.models.find(m => m.id === e.modelId);
                if (hit && keyNameForField(q.auth.clientField) === e.keyNeeded) { target = q; model = hit; break; }
            }
        }
        // The manifest is live and advertises video/picture jobs, but it doesn't carry this model
        // (and no other manifest does): the maker offers it, StoryTown hasn't wired it. KEPT, greyed
        // (`wired: false`) — never dropped, never folded into a wired model.
        if (!model && isLive(p) && manifestJobs(p).length) {
            for (const j of videoPic) covered.add(`${p.id}|${e.modelId}|${j.job}`);
            out.push({ ...e, jobs: [...videoPic, ...audio], source: 'research', proven: false, wired: false,
                notStated: [...(e.notStated ?? []), NOT_WIRED_NOTE] });
            continue;
        }
        // stale → dropped. A live manifest that advertises NO video/picture capability is retired
        // from the menus on purpose (IC-Light: `capabilities: []`) — dropped too.
        if (!target || !model || !manifestJobs(target).length) { if (audio.length) out.push({ ...e, jobs: audio }); continue; }
        // Research jobs are kept as researched (they cite the maker's docs, and several manifests
        // reuse a picture capability for a video endpoint — H3 Max Relight/Camera); the manifest
        // only decides WHICH models exist.
        // A model whose manifest states its OWN abilities (maker docs) never shows more than those.
        const own = model.capabilities?.length ? new Set(modelJobs(target, model)) : null;
        const jobs = videoPic.filter(j => !covered.has(`${target!.id}|${model!.id}|${j.job}`) && (!own || own.has(j.job)));
        if (!jobs.length) { if (audio.length) out.push({ ...e, jobs: audio }); continue; }
        for (const j of jobs) covered.add(`${target.id}|${model.id}|${j.job}`);
        const same = out.find(x => x.manifestId === target!.id && x.modelId === model!.id);
        if (same) { same.jobs = [...same.jobs, ...jobs, ...audio]; continue; } // two research rows, one model
        const oldId = `${e.manifestId}|${e.modelId}`, newId = `${target.id}|${model.id}`;
        // The maker's official name (the manifest's ModelSpec.name), never the research label.
        out.push({ ...e, manifestId: target.id, modelId: model.id, name: model.name, jobs: [...jobs, ...audio], source: 'research',
            proven: target.wireVerified === true && ((model.wireOwner || model.ownProofOnly) ? hasExactProof(target.id, model.id) : hasProof(target.id, model.id)),
            ...(oldId !== newId ? { aliases: [oldId] } : {}) });
    }

    for (const p of providers) {
        if (!isLive(p) || p.id === 'comfyui') continue;
        const key = keyNameForField(p.auth.clientField);
        if (!key) continue;
        for (const m of p.models) {
            const jobs = modelJobs(p, m).filter(j => !covered.has(`${p.id}|${m.id}|${j}`));
            if (!jobs.length) continue;
            const prior = out.find(x => x.manifestId === p.id && x.modelId === m.id);
            const specs = jobs.map(j => derivedSpec(p, m, j));
            if (prior) { prior.jobs = [...prior.jobs, ...specs]; prior.notStated = [...(prior.notStated ?? []), `${jobs.join(', ')}: ${MANIFEST_SOURCE_NOTE}`]; continue; }
            out.push({
                manifestId: p.id, provider: p.organization, modelId: m.id, name: m.name, keyNeeded: key,
                jobs: specs, sources: [`studio-bridge manifest: ${p.id}`], verified: '',
                notStated: [MANIFEST_SOURCE_NOTE], source: 'manifest',
                proven: p.wireVerified === true && ((m.wireOwner || m.ownProofOnly) ? hasExactProof(p.id, m.id) : hasProof(p.id, m.id)),
            });
        }
    }
    return out;
}

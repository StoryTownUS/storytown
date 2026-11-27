/* ═══════════════════════════════════════════════════════════════
   Segment → Studio Bridge provider resolution (2026-10-18).

   Pulled out of use-segment-runner.ts so it can be unit-tested without dragging
   in the LTX editor store (which needs a DOM). Pure logic only — no React, no
   editor state.

   The bug this fixes: a shot's explicit pick (e.g. "comfyui|ltx-2.5-two-stage-hires-v1",
   the LOCAL render box) never matched the Studio Bridge's own provider id for that
   same engine ("comfyui-ltx"), so "Make it" silently fell through the `?? first
   available` and rendered on a paid engine (Google Veo) instead — twice, on the
   user's own key, on Klotho run 1. An explicit pick must now be honored exactly or
   stop loudly; only "Best available" (no pick) may choose an engine on its own.
   ═══════════════════════════════════════════════════════════════ */
import { rankShotModels } from '@/lib/shot-video-plan';
import { CAPABILITY_MAP, findMenuModel, NOT_WIRED_NOTE } from '@/lib/menu-models'; // the ONE model list (manifests + research numbers)
import { userKeySet } from '@/lib/capability-keys';
import { runGate } from '@/lib/studio-bridge/key-access';
import type { TruthContext } from '@/lib/studio-bridge/cell-truth';
import type { Segment } from '@/lib/segments';
import type { ClipToolAvailability, VideoProviderInfo } from './clip-ai';
import { gridCellByMenuId } from '@/lib/studio-bridge/grid';
import { videoReferencePlan, type ReferencePlan } from '@/lib/studio-bridge/reference-images';

/** VIDEO REFS: will this shot's engine take the Story Bible pictures? The shot's pick → its GRID cell
 *  (door + model) → `videoReferencePlan` — the SAME answer routeVideo re-checks on the real door.
 *  Used by the card's box under the prompt (before spending) and by the runner. */
export function shotReferencePlan(seg: Pick<Segment, 'modelPick' | 'job' | 'duration'>, names: readonly string[], count = 0, pick = effectivePick(seg)): ReferencePlan {
    const bare = pick?.replace(/^gpu:[^|]*\|/, '');
    const cell = bare ? gridCellByMenuId(bare) : undefined;
    const [m, id] = bare ? bare.split('|') : [];
    return videoReferencePlan(cell?.door.manifestId ?? m, cell?.doorModelId ?? id, clipCapabilityForJob(seg.job), names, count);
}

/** A shot's JOB → the Studio Bridge CAPABILITY the send path resolves it under — ONE door.
 *
 *  This is the exact rule the runner has always used (`use-segment-runner`): a shot made
 *  from a picture pair is `keyframed` (the catalog prefix-matches keyframed-start-end AND
 *  keyframed-multi), a Keyframes shot (3+ pictures) is `keyframed-multi`, everything else
 *  speaks its own job name. It lives here, pure, so the AD's budget ESTIMATOR
 *  (ad-budget.resolveAndPriceVideo) resolves a shot's engine through the SAME capability
 *  as the run that spends the money — they can never drift (the live bug: the estimator
 *  had its own map that knew neither 'keyframes' nor the 'keyframed' spelling, so a
 *  Keyframes shot priced as "no clear price yet" while the run would have billed it). */
export function clipCapabilityForJob(job: string): string {
    return job === 'first-last-frame' ? 'keyframed' : job === 'keyframes' ? 'keyframed-multi' : job;
}

/** The resolved pick, before a provider is matched: the shot's own pick, else the SAME
 *  "best available" the Properties Model menu shows (cheapest unlocked engine that makes
 *  the length — rankModels). 2026-10-18: before, an unpicked shot fell through to the
 *  bridge's FIRST provider (Google Veo 3) while Properties said something cheaper. */
export function effectivePick(seg: Pick<Segment, 'modelPick' | 'job' | 'duration'> & Partial<Pick<Segment, 'startFrom' | 'lastKey' | 'refKeys' | 'inputVideoKey' | 'inputAudioKey'>>): string | undefined {
    if (seg.modelPick) return seg.modelPick;
    if (typeof window === 'undefined') return undefined;
    const top = bestRow(rankShotModels(CAPABILITY_MAP, seg, userKeySet(), seg.duration)); // FIX O1: the Start from's engines
    return top ? `${top.model.manifestId}|${top.model.modelId}` : undefined;
}

/** THE "best available" rule (VIDEO-GRID): the first ranked row this browser can run, wired. ONE rule for the
 *  Model menu (effectivePick) and the video decider (video-cell.ts), so the card names what the run uses. */
export function bestRow<R extends { unlocked: boolean; model: { wired?: boolean; modelId?: string } }>(ranked: readonly R[]): R | undefined {
    // DFR (Fidelity) is slow by design — only ever run when NAMED, never as "best available".
    return ranked.find(r => r.unlocked && r.model.wired !== false && r.model.modelId !== 'ltx-2.5-dfr');
}

/** A shot's pick carries the Properties picker's provider id, which isn't always the Studio
 *  Bridge's own provider id for the same engine (2026-10-18: "comfyui" pick vs. "comfyui-ltx"
 *  bridge id never matched, so an explicit LTX pick silently fell through to the first paid
 *  engine). Add aliases here as new mismatches turn up — never remove the loud-stop behavior. */
export const BRIDGE_PROVIDER_ALIASES: Record<string, string> = { comfyui: 'comfyui-ltx', 'fal-ltx': 'ltx-video', 'fal-seedance-a2v': 'fal-seedance-2.5' };

/** Where a shot's START PICTURE comes from — the election the runner makes before it runs.
 *  Pure so it can be unit-tested (the runner is a React hook that needs the editor store + DOM).
 *
 *   1. the picture wired into the card's "first" port (a Properties pick is already
 *      folded into wired.startFrame by the runner before this is called);
 *   2. else the shot's own source picture (seg.source.assetId).
 *   (There is NO chain any more — t_2f9dcdbe. A shot never starts on the previous shot's
 *    last frame; to build on a frame, EXPORT it as a picture card and wire that in.)
 *  No picture anywhere → null, which is legitimate for text-to-video AND for a shot made from
 *  a sound alone (fal's audio-to-video treats image_url as OPTIONAL). It is NOT legitimate for
 *  image-to-video / first-last-frame, which the runner guards separately with a loud stop.
 *
 *  2026-10-19 (this bug): the audio-to-video branch used to return before this election ran, so
 *  a shot made FOR a sound reached the endpoint with sound + prompt but NO storyboard picture.
 *  The a2v branch now runs this same election — hence one shared, tested function. */
export type FrameSource = 'wired-start' | 'source-asset' | null;

export function resolveFrameSource(wired: {
    startFrame?: string;
}, seg: { job: string; source: { assetId?: string; kind?: string } }): FrameSource {
    if (wired.startFrame) return 'wired-start';
    // SHIP R-6 (2026-11-13): a sound-sourced shot's assetId is the SOUND file — it is never a
    // start picture (captured as one it reached /api/generate-video as an "unsupported image").
    if (seg.source.assetId && seg.source.kind !== 'sound') return 'source-asset';
    return null;
}

/** Which Studio Bridge video provider a shot's "Make it" should use.
 *  - An EXPLICIT pick (seg.modelPick set) is honored exactly: mapped through the alias table,
 *    then matched by id + capability. Not found or not available → throws loudly. NEVER falls
 *    back to a different engine (that's how a local LTX pick turned into a paid Veo render).
 *  - "Best available" (no explicit pick) must follow the SAME "best available" the Properties
 *    Model menu shows (effectivePick, via rankModels) rather than just grabbing the bridge's
 *    first provider — otherwise an unpicked shot can render on Google Veo while Properties
 *    says something cheaper is the top choice. `preferredPick` defaults to effectivePick(seg)
 *    and exists as a param so tests can supply it without a DOM (effectivePick needs `window`). */
export function resolveVideoProvider(
    av: ClipToolAvailability,
    seg: Pick<Segment, 'modelPick' | 'job' | 'duration'>,
    cap: string,
    preferredPick: string | undefined = effectivePick(seg),
): VideoProviderInfo {
    const matchesCap = (p: VideoProviderInfo) => p.available && p.capabilities.some(c => c === cap || c.startsWith(cap));

    if (seg.modelPick) {
        // ONE pick lookup (exact id or old alias, `gpu:` prefix stripped) — never a nearest name.
        const entry = findMenuModel(seg.modelPick);
        // A model the maker offers that StoryTown has no wire for: its provider may well be
        // available (LTX 2.3 Pro on an LTX key), and that provider would run ITS OWN model —
        // a silent swap. Refuse, naming the exact model.
        if (entry?.wired === false) {
            throw new Error(`${entry.name} (${entry.manifestId}|${entry.modelId}) is ${NOT_WIRED_NOTE} \u2014 nothing was made. Pick another model.`);
        }
        const [pickProviderId] = seg.modelPick.replace(/^gpu:[^|]*\|/, '').split('|');
        const bridgeId = BRIDGE_PROVIDER_ALIASES[pickProviderId] ?? pickProviderId;
        const provider = av.videoProviders.find(p => p.id === bridgeId && matchesCap(p));
        if (provider) return provider;
        const label = entry?.name ?? av.videoProviders.find(p => p.id === bridgeId)?.name ?? pickProviderId ?? 'That engine';
        throw new Error(`${label} isn\u2019t available for ${cap} \u2014 nothing was made.`);
    }

    if (preferredPick) {
        const [preferredProviderId] = preferredPick.split('|');
        const bridgeId = BRIDGE_PROVIDER_ALIASES[preferredProviderId] ?? preferredProviderId;
        const preferred = av.videoProviders.find(p => p.id === bridgeId && matchesCap(p));
        if (preferred) return preferred;
        // VIDEO-GRID: the best available NAMED on the card can't run here → loud, never "the first provider that can".
        throw new Error(`${findMenuModel(preferredPick)?.name ?? preferredProviderId} isn’t available for ${cap} — nothing was made.`);
    }
    throw new Error(cap === 'audio-to-video'
        ? 'Making a shot from a sound needs a fal.ai or LTX key (Settings \u2192 Keys).'
        : 'None of your keys can make this kind of shot (Settings \u2192 Keys).');
}

/** GRID-HONEST run gate: may this shot's model run in this browser NOW? Asks key-access `runGate`
 *  (cellTruth over the pick's GRID cell — the same answer the Models page, the AD and the menu give).
 *  Returns '' when it may run, else the real reason (the runner stops loudly with it). No model the
 *  menu would offer → refuses: a run never falls through to a door the grid calls unusable. */
export function shotRunRefusal(pick: string | undefined, ctx: TruthContext): string {
    if (!pick) return 'No model you can use here can make this kind of shot — add a key in Settings \u2192 Keys, or connect your GPU.';
    const entry = findMenuModel(pick);
    const [m, id] = pick.replace(/^gpu:[^|]*\|/, '').split('|');
    const g = runGate(entry?.manifestId ?? m, entry?.modelId ?? id, ctx);
    return g.allowed ? '' : `${entry?.name ?? pick}: ${g.reason}`;
}

/* ─── THE SHOT'S MODE FOLLOWS WHAT YOU GIVE IT (owner GO 2026-11-14) ─────────────────────────────
   The ONE client write every input door makes (Properties slots, canvas wires + cables, the AD's doors): the
   shot's mode re-derives from `next`'s inputs (lib/shot-mode via `jobFromInputs`) ON THE MODEL THE CARD SHOWS —
   a shot on "Best available" is PINNED to that model when its mode changes, so the engine shown before the input
   is the engine after it (never a silent swap). An input door clears a picked mode (adding / removing re-derives).
   Returns the patch to write (the caller's own fields + job / jobPicked / modelPick / duration). */
export function modeFollowsInputs(
    seg: Segment, patch: Partial<Segment>,
    facts: import('@/lib/segments').InputFacts | undefined,
    lib: Pick<typeof import('@/lib/segments'), 'DERIVED_VIDEO_JOBS' | 'jobFromInputs' | 'inputFactsOf' | 'canonicalLength'>,
): Partial<Segment> {
    const next = { ...seg, ...patch };
    if (!lib.DERIVED_VIDEO_JOBS.has(seg.job)) return patch;
    const f = facts ?? lib.inputFactsOf(next);
    let shown = seg.modelPick;
    let job = lib.jobFromInputs(next, f);
    // Best available: the card shows a model — derive on THAT one (asked only when the mode would move: one rank).
    if (!shown && job !== seg.job) { shown = effectivePick(seg); job = lib.jobFromInputs({ ...next, modelPick: shown }, f); }
    const out: Partial<Segment> = { ...patch, job };
    if (seg.jobPicked) out.jobPicked = undefined;
    if (job !== seg.job && !seg.modelPick && shown) out.modelPick = shown;
    const dur = lib.canonicalLength(job, next.duration);
    if (dur !== next.duration) out.duration = dur;
    return out;
}

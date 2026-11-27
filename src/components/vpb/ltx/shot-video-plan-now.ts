/* S25 — the shot video plan from the live stores (lib/shot-video-plan is the pure rule).
   ONE reader for the three doors: the runner's gate (use-segment-runner), the Properties "Start from" + Uses/Skips
   (SegmentSettings) and the AD's makeSegment ask/result. Sync on purpose (the AD's ask is sync). */
import type { Segment } from '@/lib/segments';
import type { ShotRow } from '@/lib/schema';
import { useProjectStore } from '@/stores/project-store';
import { useSegmentWired } from '@/stores/segment-wired-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { MENU_MODELS } from '@/lib/menu-models';
import { storyboardShotName } from '@/lib/assistant-director/ad-plain-names';
import { shotSentRefs } from '@/lib/coverage/shot-references';
import { videoPlanForRow, resolvedStartFrom, videoRequestOfPlan, type ShotVideoPlan, type StartFrom } from '@/lib/shot-video-plan';
import { effectivePick } from './segment-provider-pick';
import type { VideoAsk } from './video-cell';
import { findPickModel } from '@/lib/capability-map';
import { startModesOf, START_MODES } from '@/lib/studio-bridge/reference-images';
import { canonicalLength } from '@/lib/segments';
import { getStoryboardPictures } from './muybridge-handle';

/** The storyboard picture cards (registered while Muybridge is open). ponytail: a handle that isn't there (closed, a
 *  test's stand-in handle) = none — the shot is then found by its picture key below, never guessed. */
function storyboardPictures() {
    try { return getStoryboardPictures()?.pictures ?? []; } catch { return []; }
}

type SegLike = Pick<Segment, 'pictureId' | 'firstKey' | 'madeFromKey' | 'shotRowId'>;

/** The Storyboard shot (row id) this Muybridge shot makes: its own link (`shotRowId`), its storyboard picture card (by id), else the row whose
 *  selected picture IS the shot's first picture. undefined = a plain Muybridge shot (no package). */
export function segmentShotRowId(seg: SegLike, rows: readonly ShotRow[], pictures = storyboardPictures()): string | undefined {
    if (seg.shotRowId && rows.some((r) => r.id === seg.shotRowId)) return seg.shotRowId;
    const byCard = seg.pictureId ? pictures.find((p) => p.id === seg.pictureId)?.rowId : undefined;
    if (byCard && rows.some((r) => r.id === byCard)) return byCard;
    const key = seg.firstKey ?? seg.madeFromKey;
    return key ? rows.find((r) => r.media?.imageRef === key)?.id : undefined;
}

/** The package flow runs this shot when it makes a Storyboard shot and the director gave it nothing by hand that the
 *  package would override (a linked music / sound, a source video, own refs, a last frame, keyframes) — ADD, NEVER
 *  OVERRIDE: those shots keep today's path. Sound / tool jobs never. */
export function packageFlowRow(seg: Segment, rows: readonly ShotRow[]): string | undefined {
    if (!['text-to-video', 'image-to-video', 'audio-to-video'].includes(seg.job)) return undefined;
    if ((seg.source?.kind === 'sound' && seg.source.clipId && !seg.soundUnlinked) || seg.inputAudioKey || seg.inputVideoKey
        || seg.refKeys?.length || seg.lastKey || (seg.keyframes?.length ?? 0) >= 3) return undefined;
    return segmentShotRowId(seg, rows);
}

/** VIDEO-J2 (owner 2026-11-17): the director picks the tool — no default is ever invented from the storyboard. The tool
 *  a shot runs = its stored pick, else its engine's ONLY tool (lib/shot-video-plan resolvedStartFrom), else none. */
export function shotStartFrom(seg: Pick<Segment, 'startFrom'>, pick: string | undefined): StartFrom | undefined {
    const m = findPickModel(MENU_MODELS, pick?.replace(/^gpu:[^|]*\|/, ''));
    return resolvedStartFrom(seg.startFrom, m ? startModesOf(m.manifestId, m.modelId, m.jobs) : { firstFrame: null, ingredients: null });
}

/** THE plan for a Storyboard shot + model + start (the task's signature). null = no such shot. */
export function videoPlanForShot(shotId: string, modelId: string | undefined, startFrom: StartFrom | undefined, opts: { prompt?: string; seconds?: number } = {}): ShotVideoPlan | null {
    const p = useProjectStore.getState().project;
    const row = p?.shotRows?.find((r) => r.id === shotId);
    if (!p || !row) return null;
    const lines = useScreenplayStore.getState().document?.lines ?? [];
    let setViewKey: string | undefined;
    try { setViewKey = shotSentRefs(shotId)?.refs.find((r) => r.kind === 'background')?.mediaKey; }
    catch (e) { console.warn('[shot video plan] the 3D set view could not be read — listed as skipped', e); }
    return videoPlanForRow(row, p, lines, {
        startFrom, pick: modelId, models: MENU_MODELS, shotName: storyboardShotName(row.id, { scenes: p.scenes, shotRows: p.shotRows ?? [] }) ?? 'This shot',
        seconds: opts.seconds ?? 5, ...(opts.prompt != null ? { prompt: opts.prompt } : {}), ...(setViewKey ? { setViewKey } : {}),
    });
}

/** The plan for a Muybridge shot on the model it runs (`pick`), or null when the package flow doesn't apply. */
export function segmentVideoPlan(seg: Segment, pick: string | undefined, prompt?: string): ShotVideoPlan | null {
    const rows = useProjectStore.getState().project?.shotRows ?? [];
    const rowId = packageFlowRow(seg, rows);
    if (!rowId) return null;
    const plan = videoPlanForShot(rowId, pick, seg.startFrom, { prompt: prompt ?? seg.prompt, seconds: canonicalLength(seg.job, seg.duration) });
    return plan && wordsOnly(seg, plan, pick) ? null : plan;
}

/** G-7 (live 2026-11-24: Shot 1C on Text to Video, asked for LTX 2.5 Fast from its words → "has no picture yet, so it
 *  can't start from its first frame"): the shot's OWN start mode rules. A Text to Video shot with no Start from of its
 *  own and no picture is never pushed onto its engine's only tool (First frame): when that engine makes text-to-video,
 *  the package flow steps aside (null) and the shot is made from its words — its own job, like an unlinked shot. */
function wordsOnly(seg: Segment, plan: ShotVideoPlan, pick: string | undefined): boolean {
    if (seg.startFrom || seg.job !== 'text-to-video' || plan.startFrom !== 'first-frame') return false;
    if (plan.uses.some((u) => u.kind === 'first-frame')) return false; // it has a picture: First frame is a real start
    return !!findPickModel(MENU_MODELS, pick?.replace(/^gpu:[^|]*\|/, ''))?.jobs.some((j) => j.job === 'text-to-video');
}

/** S25 size truth: the vault key of the picture this shot's run starts on — its own first frame, the wired picture,
 *  else (package flow, Start from First frame) its Storyboard shot's selected picture. */
export function shotStartKey(seg: Segment): string | undefined {
    const own = seg.firstKey || useSegmentWired.getState().byId[seg.id]?.wiredStart;
    if (own) return own;
    const rows = useProjectStore.getState().project?.shotRows ?? [];
    const rowId = packageFlowRow(seg, rows);
    const row = rowId ? rows.find((r) => r.id === rowId) : undefined;
    return row && shotStartFrom(seg, seg.modelPick) === 'first-frame' ? row.media?.imageRef ?? undefined : undefined;
}

/** S25 size truth: a picture's real W×H off the project's saved shapes (media-shape.ts), null = not on the record. */
export function startPictureSize(key: string | null | undefined): { w: number; h: number } | null {
    const p = key ? useProjectStore.getState().project?.mediaShapes?.[key] : undefined;
    return p ? { w: p[0], h: p[1] } : null;
}

/** AD-FIX K2 (MT-7): THE video-decider fields of a shot that makes a Storyboard shot, read from its PLAN (the runner's
 *  own pkgReq): the job, the first frame (or none), the Bible names, the tool. The pay card and the Make box price what
 *  the run sends — Ingredients never "follows the first frame". null = no plan / no tool / a stop (own ask stays). */
export function planVideoAsk(seg: Segment, pick: string | undefined = effectivePick(seg)): Pick<VideoAsk, 'job' | 'startPicture' | 'startPictureSize' | 'names' | 'startFrom'> | null {
    const plan = segmentVideoPlan(seg, pick);
    if (!plan || plan.stop || !plan.startFrom) return null;
    const req = videoRequestOfPlan(plan);
    return { job: req.job as VideoAsk['job'], startPicture: !!req.firstKey, startPictureSize: startPictureSize(req.firstKey), names: req.refs.map((r) => r.label), startFrom: plan.startFrom };
}

/** AD-FIX K2 (MT-8): the engine an endpoint belongs to, by the menu's name — an Ingredients endpoint with its own door
 *  ("minimax/h3-max/reference-to-video" → "MiniMax H3 Max Reference"), else the engine whose tool it is. '' = unknown. */
export function endpointEngineName(endpoint: string): string {
    if (!endpoint) return '';
    const ids = Object.entries(START_MODES).filter(([, m]) => m.ingredients === endpoint || m.firstFrame === endpoint);
    const own = ids.find(([, m]) => !m.firstFrame || !m.ingredients) ?? ids[0];
    const m = own ? MENU_MODELS.find((x) => `${x.manifestId}|${x.modelId}` === own[0]) : undefined;
    return m?.name ?? '';
}

/* Make box — the box's WRITE doors and its STATE, outside React (owner 2026-11-13, phase 2: "the AD fills a Make card,
   never presses Generate"). ONE action, three doors: the director's hand in MakeBox.tsx and the AD's fillMakeBox call
   the SAME functions below, which write the SAME places (the shot's own data / the canvas's own wire doors / the box
   store). `readMakeBox` = what the box shows, in plain fields; fillMakeBox's reply is built from it AFTER the writes.
   Nothing here runs a take: Generate stays the director's click (make-run.ts). No prices (NO-PRICES lock). */
import { useMakeBox, type PictureFields } from '@/stores/make-box-store';
import { useSegments, takeLengthNotice } from '@/stores/segment-store';
import { useSegmentWired } from '@/stores/segment-wired-store';
import { useProjectStore } from '@/stores/project-store';
import { useOutputAspect } from '@/stores/output-aspect-store';
import type { MakeModeId } from './make-modes';
import { TAKE_COUNTS } from './make-modes';
import { followSelection, targetRefusal, NEW_CARD, type MakeTarget } from './make-target';
import { videoEngineRows, pictureEngineRows, bareCell, type EngineRow } from './make-engines';
import { makeNewCard, takeResult, type MakeRunDeps } from './make-run';
import type { SegmentRunResult } from '@/components/vpb/ltx/use-segment-runner';
import { canonicalLength, isSoundJob, type Segment } from '@/lib/segments';
import { lockedLength, type VideoAsk } from '@/components/vpb/ltx/video-cell';
import { shotPlanNow } from '@/components/vpb/SegmentSettings';
import { mentionsIn, referencePictureOf, refsWithoutPictureLine } from '@/lib/bible-mentions';
import type { BibleEntity } from '@/lib/schema';
import { segmentWithCables } from '@/components/vpb/canvas-cables';
import { shotStartKey, startPictureSize, planVideoAsk } from '@/components/vpb/ltx/shot-video-plan-now';
import { putBibleEntryOnCanvas } from '@/components/vpb/bible-canvas';
import { getSegmentMaker, getSegmentAdder, getMuybridgeReader, getClipKeyReader, setShotPicture, getCanvasConnector, getCanvasDisconnector } from '@/components/vpb/ltx/muybridge-handle';
import { pictureCell, makeImageSend, makeImageCell, engineWords } from '@/lib/image-tools/picture-cell';
import { NB2_SHAPES } from '@/lib/studio-bridge/manifests/fal-nano-banana';
import { pictureEngine } from '@/lib/image-tools/picture-actions';
import { engineMenu } from '@/lib/studio-bridge/tool-engines';
import { browserTruthContext } from '@/lib/studio-bridge/browser-truth';
import { resolveMediaUrl } from '@/lib/media-url-cache';
import { binAssetKind } from '@/lib/bin-store';
import { shotRecipeId, pictureRecipeId, recipeManifest, choicesFor, setMakerChoice, settingRowsFor, settingRowLine, type ChoiceTarget } from '@/lib/maker-choices';
import { resolveMakerValue, type MakerChoices, type MakerSettingKey, type MakerValue } from '@/lib/maker-settings';
import type { WorkflowManifest } from '@/lib/ai/comfyui-loader';

// Step 4d: every shape the widest picture engine makes (fal Nano Banana 2's schema); an engine without one says its closest.
export const PICTURE_RATIOS: readonly string[] = NB2_SHAPES;
export const UNMEASURED = 'exact size shown after the first take';
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/* ─── The live doors (every one an existing app function) ─── */
/** S3-2: the AD's take shows in the chat as the Make box's result card (Keep · Retake · Remove from timeline), the SAME
 *  store + component. `prevKey` = what the shot's clip showed before (absent = a first take). */
export async function showTakeInChat(r: Extract<SegmentRunResult, { clipId: string }>, pin: string | undefined, prevKey: string | undefined): Promise<void> {
    useMakeBox.getState().addResult(await takeResult(r, pin ?? '', liveMakeDeps(), prevKey));
}

export function liveMakeDeps(): MakeRunDeps {
    return {
        maker: getSegmentMaker,
        adder: () => {
            const add = getSegmentAdder();
            return add ? (a) => add(a) : null;
        },
        timelineEnd: () => { try { return getMuybridgeReader()?.().length ?? 0; } catch { return 0; } },
        segments: () => useSegments.getState().segments,
        update: (id, patch) => useSegments.getState().update(id, patch as Partial<Segment>),
        clipKey: (clipId) => getClipKeyReader()?.(clipId)?.mediaKey ?? null,
        probe: async (key, kind) => (await import('@/lib/assistant-director/ad-media-probe')).probeMediaKey(key, kind),
        hasSound: async (key) => {
            const url = await resolveMediaUrl(key);
            if (!url) return null;
            return (await import('@/components/vpb/ltx/use-segment-runner')).fileHasSound(url);
        },
        execute: async (call, opts) => (await import('@/lib/assistant-director/ad-executor')).executeADTool(call, opts),
    };
}

/* ─── What the video box is on ─── */
/** The draft a "new card" carries until it exists (only the fields the box sets). */
const DRAFT_BASE: Segment = {
    id: 'make-box-draft', timelineId: '', trackId: '', start: 0, duration: 5, job: 'text-to-video', source: { kind: 'words' },
    prompt: '', status: 'empty', createdAt: 0, updatedAt: 0,
};
/** A new card's draft as the box shows it — held to its engine's lengths too (LENGTH LOCK, the shot store's own rule). */
export function draftSeg(draft: Partial<Segment>): Segment {
    const d = { ...DRAFT_BASE, ...draft };
    const lk = lockedLength(d);
    return lk ? { ...d, duration: lk.seconds } : d;
}

/** The timeline clips selected right now (Muybridge's own reader; [] when it is closed). */
export function selectedClipsNow(): string[] {
    try { return getMuybridgeReader()?.().selectedClipIds ?? []; } catch { return []; }
}

/** The video box's target + the shot (or draft) it shows. `picked` undefined = follow the selection. */
export function videoTargetOf(picked: MakeTarget | undefined, segments: readonly Segment[], selectedIds: readonly string[], clipSel: readonly string[], draft: Partial<Segment>) {
    const target: MakeTarget = picked !== undefined ? picked : followSelection(selectedIds, clipSel, segments);
    const shot = target && target !== NEW_CARD ? segments.find((s) => s.id === target) : undefined;
    const seg = target === NEW_CARD ? draftSeg(draft) : shot;
    return { target, shot, seg };
}

/** "Shot C" — the shot's card name (the canvas's own label). */
export const shotName = (id: string) => { const l = useSegmentWired.getState().byId[id]?.label; return l ? `Shot ${l}` : 'the shot (no name yet)'; };

/** The Story Bible names a run will read from the shot's words (the box's videoCell ask). */
export function mentionNames(seg: Segment, isNew: boolean, entities: readonly BibleEntity[]): string[] {
    const run = isNew ? seg : segmentWithCables(seg).seg;
    return run.prompt.includes('@') ? mentionsIn(run.prompt, run.mentions, entities).found.map((f) => f.entity.name) : [];
}

/** The box's videoCell ask — the card's own decider, fed the shot as it stands. */
/** SHIP R-2: will this shot's run carry a start picture (Properties picture, a wired picture, its own picture source)?
 *  The same sources the runner's resolveFrameSource reads. Shared by the box, the Retake ask and the AD's pay card. */
export function shotHasStartPicture(seg: Pick<Segment, 'id' | 'firstKey' | 'source'>): boolean {
    return !!(seg.firstKey || useSegmentWired.getState().byId[seg.id]?.wiredStart || (seg.source?.assetId && seg.source.kind !== 'sound'));
}

/** FIX P1 (KC11-3): the record of the take the shot shows now (its `Model` / `Resolution` lines), read live from the
 *  timeline — undefined when Muybridge is closed or the shot has no take. Feeds `takeMadeSize` on the pay card. */
export function shownTakeRecord(seg: Pick<Segment, 'clipId'>): Record<string, string> | undefined {
    if (!seg.clipId) return undefined;
    return getClipKeyReader()?.(seg.clipId)?.takes?.find((t) => t.active)?.settings;
}
/** GUARD Q2 (KC12-2, Klotho check 12: the Ingredients card said "exact size shown after the first take" though the
 *  engine had made this shot before): EVERY take record of the shot, the shown one first — `takeMadeSize` reads the
 *  first one the card's engine made. undefined = Muybridge closed / no takes. */
export function shotTakeRecords(seg: Pick<Segment, 'clipId'>): Record<string, string>[] | undefined {
    if (!seg.clipId) return undefined;
    const takes = getClipKeyReader()?.(seg.clipId)?.takes ?? [];
    const out = [...takes.filter((t) => t.active), ...takes.filter((t) => !t.active)].flatMap((t) => (t.settings ? [t.settings] : []));
    return out.length ? out : undefined;
}

export function videoAskOf(seg: Segment, names: string[], projectAspect: string | null | undefined): VideoAsk {
    const fromPlan = planVideoAsk(seg); // AD-FIX K2 (MT-7): a Storyboard shot = its plan's send (the runner's own)
    const take = shotTakeRecords(seg); // GUARD Q2 (KC12-2): every take — the one this engine made says the size
    return { ...(take ? { take } : {}), startPicture: shotHasStartPicture(seg), startPictureSize: startPictureSize(shotStartKey(seg)), job: seg.job, ...(fromPlan ?? {}), want: seg.modelPick, seconds: canonicalLength(seg.job, seg.duration), resolution: seg.size ?? seg.resolution, ...(seg.makerDraft ? { draft: true } : {}),
        aspect: seg.aspect || projectAspect || '16:9', fps: seg.fps, names: fromPlan?.names ?? names, ...(seg.dfrSpatial ? { spatial: seg.dfrSpatial } : {}), shotId: seg.id };
}

/** The Generate line: "Engine · W×H (or exact size shown after the first take) · 6 s · 24 fps". No price. */
export function videoSendLine(c: { words: string; sizeText?: string | null; send: { seconds: number; fps?: number } }): string {
    return [c.words, c.sizeText ?? UNMEASURED, `${c.send.seconds} s`, c.send.fps ? `${c.send.fps} fps` : null].filter(Boolean).join(' · ');
}

/* ─── The write doors (the box's hand and the AD call these) ─── */
type Line = { ok: true } | { ok: false; line: string; warn?: boolean };

/** A video setting: on a shot = the shot's own store write (the card's write); on "a new card" = the box's draft. */
export function writeVideo(target: MakeTarget, patch: Partial<Segment>): void {
    if (target && target !== NEW_CARD) useSegments.getState().update(target, patch);
    else if (target === NEW_CARD) useMakeBox.getState().patchDraft(patch);
}

/** A slot on a "new card" needs the card: make it (free — nothing is generated), then follow it. `pin` = the engine the
 *  box SHOWS, written on the new card (never "inherit the last shot's pick"). */
export function ensureShot(target: MakeTarget, pin?: string): { ok: true; id: string } | { ok: false; error: string } {
    if (target && target !== NEW_CARD) return useSegments.getState().segments.some((s) => s.id === target) ? { ok: true, id: target } : { ok: false, error: targetRefusal(target, useSegments.getState().segments, 'video')! };
    if (target !== NEW_CARD) return { ok: false, error: 'Pick what this video is for: a shot, or "a new card".' };
    const draft = useMakeBox.getState().draft;
    const made = makeNewCard(liveMakeDeps(), { ...draft, duration: draftSeg(draft).duration, ...(draft.modelPick || !pin ? {} : { modelPick: pin }) });
    if (!made.ok) return made;
    useMakeBox.getState().clearDraft();
    useMakeBox.getState().setTarget(made.id);
    return { ok: true, id: made.id };
}

/** First / last frame = the canvas's own picture wire (setShotPicture), never a bare field. */
export function putFrame(shotId: string, slot: 'first' | 'last', key: string): Line {
    try {
        const r = setShotPicture(shotId, slot, key);
        if (!r) return { ok: false, line: 'That picture did not stick on the shot — try again, or wire it on the canvas.' };
        if (r.refused) return { ok: false, warn: true, line: r.refused === 'dup' ? 'The shot already has that picture.' : r.refused === 'no-port' ? 'This shot is linked to sound: it only takes a first picture.' : r.refused === 'full' ? 'That shot already holds the most pictures it can.' : 'The canvas did not keep that cable — nothing changed.' };
        return { ok: true };
    } catch (e) { return { ok: false, line: errText(e) }; }
}

/** The plain "no picture yet" line for a Story Bible entry, or null when it can be a reference picture. */
export function noPictureLine(entityId: string): string | null {
    const e = (useProjectStore.getState().project?.bibleEntities ?? []).find((x) => x.id === entityId);
    const pic = e ? referencePictureOf(e) : null;
    return pic && 'none' in pic ? pic.none : null;
}

/** A Story Bible reference on a shot = its Bible card on the canvas + the cable into the shot (the canvas's own doors).
 *  A no-picture entry is NEVER put in (REFERENCE PICTURES lock). */
export function addRef(shotId: string, entityId: string): Line {
    const none = noPictureLine(entityId);
    if (none) return { ok: false, warn: true, line: none };
    const card = putBibleEntryOnCanvas(entityId);
    const connect = getCanvasConnector();
    if (!card.ok || !connect) return { ok: false, line: card.ok ? 'Muybridge is not open — nothing was wired.' : card.error };
    const r = connect(card.cardId, `segment-${shotId}`);
    return r.ok ? { ok: true } : { ok: false, warn: true, line: r.message };
}

export async function removeRef(shotId: string, entityId: string): Promise<Line> {
    const card = putBibleEntryOnCanvas(entityId);
    const cut = getCanvasDisconnector();
    if (!card.ok || !cut) return { ok: false, line: card.ok ? 'Muybridge is not open — nothing was cut.' : card.error };
    const r = await cut(card.cardId, `segment-${shotId}`);
    return r.ok ? { ok: true } : { ok: false, warn: true, line: r.message };
}

/** A picture reference: the box's own slot list (a no-picture entry is never put in). */
export function addPictureRef(entityId: string): Line {
    const none = noPictureLine(entityId);
    if (none) return { ok: false, warn: true, line: none };
    const refs = useMakeBox.getState().picture.refs;
    if (!refs.includes(entityId)) useMakeBox.getState().patchPicture({ refs: [...refs, entityId] });
    return { ok: true };
}

/* ─── Picture engines (the Generate sheet's rule) ─── */
export function pictureRowsNow(): { rows: EngineRow[]; defaultId: string } {
    const runnable = pictureEngine('text-to-image').options.map((o) => ({ id: `${o.providerId}|${o.modelId}`, label: engineWords(o) }));
    const c = pictureCell('text-to-image', undefined, makeImageSend('16:9', 'hd'), 'Make an image');
    return { rows: pictureEngineRows(runnable, engineMenu('text-to-image', browserTruthContext())), defaultId: 'error' in c ? '' : c.cellId };
}
export function pictureCellOf(p: PictureFields, defaultId: string) {
    // Step 4d: a shape the engine can't make → its closest shape is sent and the notice is in the size words.
    const { cell, text } = makeImageCell((p.providerId || defaultId) || undefined, p.ratio, p.quality);
    return { cell, pixels: text };
}

/* ═══ readMakeBox — the box's state in plain fields ═══ */
export interface MakeBoxRead {
    open: boolean;
    mode: MakeModeId | null;
    /** The shot id, 'new' (a new card), or null (nothing picked). Picture = always a new picture card. */
    targetId: string | null;
    targetName: string;
    following?: boolean;
    refs: { id: string; name: string; picture: boolean }[];
    firstFrame?: string;
    lastFrame?: string;
    prompt: string;
    engine?: { id: string; label: string };
    /** "1280×720" or "exact size shown after the first take" (picture: + the ratio). */
    size?: string;
    ratio?: string;
    quality?: string;
    lengthS?: number;
    fps?: number;
    takes: number;
    /** What holds Generate right now (a no-picture reference, no target, no words, the engine's refusal). */
    hold: string[];
    /** MAKER SETTINGS (owner rule 2026-11-14): the shown engine is a recipe on your GPU with settings — the SAME rows
     *  (settingRowsFor) Properties, the GPU tool window and readRecipeSettings show, read from the SAME saved choices. */
    settings?: BoxSettings;
    /** The recipe's settings could not be read (said, never hidden). */
    settingsError?: string;
}
export interface BoxSettings {
    recipe: string;
    rows: { key: MakerSettingKey; label: string; value: MakerValue; words: string; makerDefault: MakerValue; makerWords: string; changed: boolean }[];
    /** One line per setting (settingRowLine — the readRecipeSettings line). */
    lines: string[];
}

/* ═══ MAKER SETTINGS in the box — ONE write (setMakerChoice), the SAME saved choices as every other door ═══ */
/** The Make box's picture choices (no shot: one run door, by this id). */
export const PICTURE_RUN = 'make-box:picture';
/** The recipe the box would run + where its choices live. Video: the shot (null = a new card, made on the first write). */
export function boxRecipe(mode: MakeModeId, v: { seg?: Segment | null; shotId?: string; providerId?: string }): { recipe: string | null; target: ChoiceTarget | null } {
    if (mode === 'picture') return { recipe: pictureRecipeId(v.providerId), target: { runId: PICTURE_RUN } };
    return { recipe: v.seg ? shotRecipeId(v.seg) : null, target: v.shotId ? { shotId: v.shotId } : null };
}
async function boxSettings(recipe: string | null, target: ChoiceTarget | null): Promise<{ settings?: BoxSettings; settingsError?: string }> {
    if (!recipe) return {};
    try {
        const m = await recipeManifest(recipe);
        if (!m.settings?.length) return {};
        const rows = settingRowsFor(m, target ? choicesFor(target, recipe) : {});
        return { settings: { recipe, lines: rows.map(settingRowLine),
            rows: rows.map((r) => ({ key: r.setting.key, label: r.setting.label, value: r.value, words: r.words, makerDefault: r.setting.makerDefault, makerWords: r.makerWords, changed: r.changed })) } };
    } catch (e) { return { settingsError: `The maker settings of ${recipe} could not be read: ${errText(e)}` }; }
}
type SettingsAsk = { manifest: WorkflowManifest; set: Array<[MakerSettingKey, MakerValue | undefined]> } | null;
/** The AD's `settings` checked BEFORE any write: every key on the recipe, every value in the maker's range / choices
 *  ("maker" = back to the maker's default). Words → values through parseSettingValue (the setRecipeSetting rule). */
export async function checkBoxSettings(recipe: string | null, raw: Record<string, unknown> | undefined, engineName: string): Promise<{ ok: true; ask: SettingsAsk } | { ok: false; error: string; kind: FillKind }> {
    if (!raw || !Object.keys(raw).length) return { ok: true, ask: null };
    if (!recipe) return { ok: false, kind: 'bad-params', error: `${engineName} does not run on your GPU, so it has no maker settings — leave settings out. Nothing was filled.` };
    let manifest: WorkflowManifest;
    try { manifest = await recipeManifest(recipe); } catch (e) { return { ok: false, kind: 'tool-unavailable', error: `${errText(e)} Nothing was filled.` }; }
    const { parseSettingValue } = await import('@/lib/assistant-director/ad-maker-tools');
    const set: Array<[MakerSettingKey, MakerValue | undefined]> = [];
    for (const [k, v] of Object.entries(raw)) {
        const st = manifest.settings?.find((x) => x.key === k);
        if (!st) return { ok: false, kind: 'bad-params', error: `Recipe ${recipe} has no setting "${k}" (it has: ${(manifest.settings ?? []).map((x) => x.key).join(', ') || 'none'}). Nothing was filled.` };
        if (v == null || norm(String(v)) === 'maker') { set.push([st.key, undefined]); continue; }
        try { set.push([st.key, resolveMakerValue(st, parseSettingValue(st, v))]); }
        catch (e) { return { ok: false, kind: 'bad-params', error: `${errText(e)} Nothing was filled.` }; }
    }
    return { ok: true, ask: { manifest, set } };
}
function applyBoxSettings(ask: SettingsAsk, target: ChoiceTarget, failed: string[]): string[] {
    const said: string[] = [];
    for (const [k, v] of ask?.set ?? []) {
        try { const r = setMakerChoice(target, ask!.manifest, k, v); said.push(`${ask!.manifest.settings!.find((x) => x.key === k)!.label} ${r.words}`); }
        catch (e) { failed.push(`setting ${k}: ${errText(e)}`); }
    }
    return said;
}
/** The Make box's picture choices for the recipe the picture engine runs (sent with generateImage `settings`). */
export function pictureChoicesOf(providerId: string | undefined): MakerChoices | undefined {
    const recipe = pictureRecipeId(providerId);
    const c = recipe ? choicesFor({ runId: PICTURE_RUN }, recipe) : {};
    return Object.keys(c).length ? c : undefined;
}

const entitiesNow = () => useProjectStore.getState().project?.bibleEntities ?? [];
const refRow = (id: string, entities: readonly BibleEntity[]) => { const e = entities.find((x) => x.id === id); return { id, name: e?.name ?? 'removed from the Story Bible', picture: !!e && !('none' in referencePictureOf(e)) }; };

export async function readMakeBox(): Promise<MakeBoxRead> {
    const box = useMakeBox.getState();
    const entities = entitiesNow();
    // H-RT-21 (2026-11-13): "back to chat" KEEPS the box (H-RT-15) — a closed box is read from what it keeps
    // (`keptMode`), never called "empty" while reopening it brings the fill back.
    const mode = box.mode ?? box.keptMode;
    const base = { open: !!box.mode, mode, takes: box.takes, hold: [] as string[] };
    if (!mode) return { ...base, targetId: null, targetName: 'nothing (the AD box is in Chat)', refs: [], prompt: '' };
    if (mode === 'picture') {
        const { rows, defaultId } = pictureRowsNow();
        const { cell, pixels } = pictureCellOf(box.picture, defaultId);
        const id = 'error' in cell ? box.picture.providerId : cell.cellId;
        const row = rows.find((r) => r.id === id);
        const hold = [refsWithoutPictureLine(box.picture.refs, entities), 'error' in cell ? cell.error : null,
            box.picture.prompt.trim().length < 3 ? 'No words yet — the prompt needs at least 3 letters.' : null].filter((x): x is string => !!x);
        return { ...base, targetId: NEW_CARD, targetName: 'a new picture card (Bin + canvas)', refs: box.picture.refs.map((r) => refRow(r, entities)),
            prompt: box.picture.prompt, ...(id ? { engine: { id, label: row?.label ?? ('error' in cell ? id : cell.words) } } : {}),
            ...(pixels ? { size: pixels } : {}), ratio: box.picture.ratio, quality: box.picture.quality === '4k' ? '4K' : 'HD', hold,
            ...(await boxSettings(pictureRecipeId(id), { runId: PICTURE_RUN })) };
    }
    const segs = useSegments.getState();
    const { target, shot, seg } = videoTargetOf(box.target, segs.segments, segs.selectedIds, selectedClipsNow(), box.draft);
    const wired = shot ? useSegmentWired.getState().byId[shot.id] ?? {} : {};
    const refIds = (wired.cables ?? []).filter((c): c is { kind: 'bible'; entityId: string } => c.kind === 'bible').map((c) => c.entityId);
    const refusal = targetRefusal(target, segs.segments, 'video') ?? (seg && isSoundJob(seg.job) ? 'That shot makes sound, not video — pick a video shot or "a new card".' : null);
    const hold = [refusal, refsWithoutPictureLine(refIds, entities), seg && !refusal && !seg.prompt.trim() ? 'No words yet — the prompt is empty.' : null].filter((x): x is string => !!x);
    const out: MakeBoxRead = { ...base, targetId: target, following: box.target === undefined,
        targetName: target === NEW_CARD ? 'a new card' : shot ? shotName(shot.id) : target ? 'a shot that is gone' : 'nothing selected — pick a shot',
        refs: refIds.map((r) => refRow(r, entities)), prompt: seg?.prompt ?? '', hold,
        ...(wired.wiredStart ? { firstFrame: wired.wiredStart } : {}), ...(wired.wiredEnd ? { lastFrame: wired.wiredEnd } : {}) };
    if (!seg || refusal) return out;
    const plan = shotPlanNow(seg);
    const chosenId = plan.chosen ? `${plan.chosen.model.manifestId}|${plan.chosen.model.modelId}` : bareCell(seg.modelPick);
    const row = videoEngineRows(plan.ranked).find((r) => r.id === chosenId);
    if (chosenId) out.engine = { id: chosenId, label: row?.label ?? chosenId };
    if (seg.aspect) out.ratio = seg.aspect;
    out.lengthS = plan.lengthMade;
    Object.assign(out, await boxSettings(shotRecipeId(seg), shot ? { shotId: shot.id } : null));
    // The size + length the box's Generate line says — the card's own decider (videoCell), never a guess.
    try {
        const { videoCell } = await import('@/components/vpb/ltx/video-cell');
        const c = await videoCell(videoAskOf(seg, mentionNames(seg, target === NEW_CARD, entities), useOutputAspect.getState().aspect));
        if ('error' in c) hold.push(c.error);
        else { out.size = c.sizeText ?? UNMEASURED; out.lengthS = c.send.seconds; if (c.send.fps) out.fps = c.send.fps; }
    } catch (e) { hold.push(`Couldn't check the engine: ${errText(e)}`); }
    return out;
}

/** The box state as plain lines for the AD (ids where the AD needs them, no prices). */
export function makeBoxLines(r: MakeBoxRead): string {
    if (!r.open && !r.mode) return 'The Make box is closed — the AD box is in Chat, and it keeps nothing. (fillMakeBox opens it.)';
    const ref = r.refs.length ? r.refs.map((x) => `${x.name} [${x.id}]${x.picture ? '' : ' (no picture yet)'}`).join(', ') : 'none';
    return [
        r.open ? `Make box · ${r.mode === 'video' ? 'Video' : 'Picture'}`
            : `Make box · ${r.mode === 'video' ? 'Video' : 'Picture'} — closed (the director is in Chat), but it KEEPS everything below: reopening Make · ${r.mode === 'video' ? 'Video' : 'Picture'} brings it back as it is.`,
        `Making for: ${r.targetName}${r.targetId && r.targetId !== NEW_CARD ? ` [${r.targetId}]` : ''}${r.following ? ' (follows the selection)' : ''}`,
        `References: ${ref}`,
        r.mode === 'video' ? `First frame: ${r.firstFrame ?? 'none'} · Last frame: ${r.lastFrame ?? 'none'}` : null,
        `Prompt: ${r.prompt ? `"${r.prompt}"` : '(empty)'}`,
        r.engine ? `Engine: ${r.engine.label} [${r.engine.id}]` : 'Engine: none yet',
        [r.size ? `Size: ${r.size}` : null, r.ratio ? `Ratio: ${r.ratio}` : null, r.quality ? `Quality: ${r.quality}` : null,
            r.lengthS != null ? `Length: ${r.lengthS} s` : null, r.fps ? `${r.fps} fps` : null, `Takes: ${r.takes}`].filter(Boolean).join(' · '),
        r.settings ? `Settings (maker recipe ${r.settings.recipe}; ${r.settings.rows.filter((x) => x.changed).length} changed — the SAME rows as Properties → Maker settings; fillMakeBox settings:{key: value} sets them):\n${r.settings.lines.join('\n')}` : null,
        r.settingsError ?? null,
        r.hold.length ? `Held (Generate is off until fixed): ${r.hold.join(' | ')}` : 'Ready — the director presses Generate.',
    ].filter(Boolean).join('\n');
}

/* ═══ fillMakeBox — the AD fills the box (never Generate) ═══ */
export interface FillArgs {
    mode: MakeModeId; target?: string; refs?: string[]; firstFrame?: string; lastFrame?: string; prompt?: string;
    engine?: string; size?: string; ratio?: string; length?: number; takes?: number;
    /** Maker settings of the shown GPU recipe, by key (readMakeBox lists them): a value, its words, or "maker". */
    settings?: Record<string, unknown>;
}
export type FillKind = 'bad-params' | 'wrong-target' | 'permission-denied' | 'tool-unavailable' | 'tool-failed';
/** H-RT-14: what the target shot held BEFORE the fill (refs + frames), so the reply says exactly what THIS fill set. */
export interface FillBefore { refs: string[]; firstFrame?: string; lastFrame?: string }
export type FillOutcome = { ok: true; read: MakeBoxRead; said: string; notes: string[]; before?: FillBefore } | { ok: false; error: string; kind: FillKind; read?: MakeBoxRead };

/** The shot's wired refs + frames now (the same reader readMakeBox uses). */
export function shotHolds(shotId: string | undefined): FillBefore {
    const w = shotId ? useSegmentWired.getState().byId[shotId] ?? {} : {};
    return { refs: (w.cables ?? []).filter((c): c is { kind: 'bible'; entityId: string } => c.kind === 'bible').map((c) => c.entityId),
        ...(w.wiredStart ? { firstFrame: w.wiredStart } : {}), ...(w.wiredEnd ? { lastFrame: w.wiredEnd } : {}) };
}

/** H-RT-14 (owner 2026-11-13): fill ONLY the fields given. A ref / frame that is in the box now, was not asked and was not
 *  there before = an unasked change (said loudly, never "added on its own"). null = clean. */
export function unaskedInBox(read: Pick<MakeBoxRead, 'refs' | 'firstFrame' | 'lastFrame'>, before: FillBefore, asked: { refs?: string[]; firstFrame?: string; lastFrame?: string }): string | null {
    const ok = new Set([...before.refs, ...(asked.refs ?? [])]);
    const extra = read.refs.filter((r) => !ok.has(r.id)).map((r) => `reference ${r.name}`);
    if (read.firstFrame && read.firstFrame !== before.firstFrame && !asked.firstFrame) extra.push('a first frame');
    if (read.lastFrame && read.lastFrame !== before.lastFrame && !asked.lastFrame) extra.push('a last frame');
    if (!read.firstFrame && before.firstFrame) extra.push('the first frame was taken off');
    if (!read.lastFrame && before.lastFrame) extra.push('the last frame was taken off');
    return extra.length ? `not asked, but now on the shot: ${extra.join(', ')}` : null;
}

/** The reply's one line: exactly what this fill SET, and what was already on the shot (unchanged). */
function setLine(name: string, a: FillArgs, read: MakeBoxRead, before: FillBefore, entities: readonly BibleEntity[]): string {
    const nm = (id: string) => refRow(id, entities).name;
    const set = [a.prompt != null ? 'the words' : '', a.engine && read.engine ? `engine ${read.engine.label}` : '', a.size && read.size ? `size ${read.size}` : '',
        a.ratio ? `ratio ${a.ratio}` : '', a.length != null && read.lengthS != null ? `length ${read.lengthS} s` : '', a.takes != null ? `${read.takes} take(s)` : '',
        ...(a.refs ?? []).filter((id) => !before.refs.includes(id)).map((id) => `reference ${nm(id)}`),
        a.firstFrame ? 'the first frame' : '', a.lastFrame ? 'the last frame' : ''].filter(Boolean);
    const had = [...before.refs.map((id) => `reference ${nm(id)}`), before.firstFrame ? 'a first frame' : '', before.lastFrame ? 'a last frame' : ''].filter(Boolean);
    return `I filled the Make box for ${name} — set: ${set.join(', ') || 'nothing new (it already held that)'}` +
        `${had.length ? `; already on the shot before, not changed: ${had.join(', ')}` : ''}. Check it and press Generate.`;
}

const norm = (s: string) => s.trim().toLowerCase();
/** An engine row by id ("manifest|model", a GPU prefix ok) or by its exact words. */
function pickRow(rows: readonly EngineRow[], want: string): EngineRow | undefined {
    return rows.find((r) => r.id === want || r.id === bareCell(want)) ?? rows.find((r) => norm(r.label) === norm(want));
}
const engineRefusal = (rows: readonly EngineRow[], want: string): { error: string; kind: FillKind } | EngineRow => {
    const row = pickRow(rows, want);
    const ready = rows.filter((r) => !r.disabled).map((r) => `${r.label} [${r.id}]`).join(', ') || 'none — add a key in Settings → Keys';
    if (!row) return { error: `"${want}" is not an engine in the Make box's list. Engines you can use: ${ready}. Nothing was filled.`, kind: 'bad-params' };
    if (row.disabled) return { error: `${row.label} is grayed out — ${row.unlock ?? 'not available with your keys'}. Engines you can use: ${ready}. Nothing was filled.`, kind: 'permission-denied' };
    return row;
};
/** A Bin picture by Bin id or media key → its media key. */
function binPicture(v: string): string | null {
    const a = (useProjectStore.getState().project?.binAssets ?? []).find((x) => x.id === v || x.mediaKey === v);
    return a && binAssetKind(a) === 'still' ? a.mediaKey : null;
}
/** Wait for the canvas's wiring to land (setNodes lands on React's NEXT render) — ≤1 s, never a single look. */
async function settle(done: () => boolean): Promise<void> {
    for (let i = 0; i < 10 && !done(); i++) await new Promise((r) => setTimeout(r, 100));
}

/** One name → one id (owner fix 2026-11-13: the AD gave "Maya" / "Shot C" and was refused, then had to look ids up and
 *  fill twice). An exact id stays as it is; else an exact name, case-insensitive. Unknown or ambiguous → refused with the
 *  names it could mean (never a guess). Shared by fillMakeBox and its read-back, so both see the same ids. */
function oneId(want: string, items: readonly { id: string; names: string[] }[], what: string): { id: string } | { error: string } {
    if (items.some((x) => x.id === want)) return { id: want };
    const w = norm(want);
    const hits = items.filter((x) => x.names.some((n) => norm(n) === w));
    if (hits.length === 1) return { id: hits[0].id };
    const near = hits.length ? hits : items.filter((x) => x.names.some((n) => w && (norm(n).includes(w) || w.includes(norm(n)))));
    const could = (near.length ? near : items).slice(0, 12).map((x) => `${x.names[0]} [${x.id}]`).join(', ') || 'none yet';
    return { error: hits.length
        ? `"${want}" could be more than one ${what}: ${could} — give its id. Nothing was filled.`
        : `No ${what} is called "${want}". It could mean: ${could}. Nothing was filled.` };
}
export function resolveFillNames(a: FillArgs): { ok: true; args: FillArgs } | { ok: false; error: string } {
    const entities = entitiesNow().filter((e) => e.type !== 'lora').map((e) => ({ id: e.id, names: [e.name] })); // a project LoRA is not a reference
    const refs: string[] = [];
    for (const r of a.refs ?? []) { const x = oneId(r, entities, 'Story Bible entry'); if ('error' in x) return { ok: false, error: x.error }; refs.push(x.id); }
    let target = a.target;
    if (a.mode === 'video' && target && target !== NEW_CARD) {
        const labels = useSegmentWired.getState().byId;
        const shots = useSegments.getState().segments.map((s) => ({ id: s.id, names: labels[s.id]?.label ? [`Shot ${labels[s.id]!.label}`, String(labels[s.id]!.label)] : [] }));
        const x = oneId(target, shots, 'shot');
        if ('error' in x) return { ok: false, error: x.error.replace(/^No shot is called ("[^"]*")\./, (_m, q: string) => `${q} is no longer in the film (no shot has that id or name) — read the shots again (readTimeline).`) };
        target = x.id;
    }
    return { ok: true, args: { ...a, refs, target } };
}

export async function fillMakeBox(a0: FillArgs): Promise<FillOutcome> {
    const bad = (error: string, kind: FillKind = 'bad-params'): FillOutcome => ({ ok: false, error, kind });
    const named = resolveFillNames(a0);
    if (!named.ok) return bad(named.error, 'wrong-target');
    const a = named.args;
    if (a.mode !== 'video' && a.mode !== 'picture') return bad('mode must be "video" or "picture". Nothing was filled.');
    if (a.takes != null && !(TAKE_COUNTS as readonly number[]).includes(a.takes)) return bad(`Takes can be ${TAKE_COUNTS.join(', ')}. Nothing was filled.`);
    if (a.length != null && !(a.length > 0)) return bad('length is seconds, more than 0. Nothing was filled.');
    const entities = entitiesNow();
    const refs = [...new Set(a.refs ?? [])];
    // Every named thing is checked BY ID before anything shows (target check).
    for (const id of refs) {
        const e = entities.find((x) => x.id === id);
        if (!e) return bad(`No Story Bible entry has the id "${id}" — read the ids with bibleStatus. Nothing was filled.`, 'wrong-target');
        if (!['character', 'location', 'object'].includes(e.type)) return bad(`"${e.name}" isn't a character, place or prop — it can't be a reference picture. Nothing was filled.`);
        const none = noPictureLine(id);
        if (none) return bad(`${none} It was not put in the Make box. Nothing was filled.`);
    }

    if (a.mode === 'picture') {
        if (a.target && a.target !== NEW_CARD) return bad('A picture always makes a new picture card (Bin + canvas) — leave target out or say "new". Nothing was filled.');
        if (a.firstFrame || a.lastFrame || a.length != null) return bad('A picture has no first / last frame and no length — those are for mode "video". Nothing was filled.');
        const { rows } = pictureRowsNow();
        let providerId: string | undefined;
        if (a.engine) { const r = engineRefusal(rows, a.engine); if ('error' in r) return bad(r.error, r.kind); providerId = r.id; }
        const q = a.size ? norm(a.size) : undefined;
        if (q && q !== 'hd' && q !== '4k') return bad('A picture\'s size is "HD" or "4K" (the ratio sets its shape). Nothing was filled.');
        if (a.ratio && !(PICTURE_RATIOS as readonly string[]).includes(a.ratio)) return bad(`Picture ratios: ${PICTURE_RATIOS.join(', ')}. Nothing was filled.`);
        const pid = providerId ?? (useMakeBox.getState().picture.providerId || pictureRowsNow().defaultId);
        const sa = await checkBoxSettings(pictureRecipeId(pid), a.settings, rows.find((r) => r.id === pid)?.label ?? pid);
        if (!sa.ok) return bad(sa.error, sa.kind);
        // ── checked: now fill (the box's own store writes) ──
        const box = useMakeBox.getState();
        box.setMode('picture');
        box.patchPicture({ ...(a.prompt != null ? { prompt: a.prompt } : {}), ...(providerId ? { providerId } : {}), ...(q ? { quality: q as 'hd' | '4k' } : {}), ...(a.ratio ? { ratio: a.ratio } : {}) });
        for (const id of refs) addPictureRef(id);
        if (a.takes != null) box.setTakes(a.takes);
        const failed: string[] = [];
        const setSaid = applyBoxSettings(sa.ask, { runId: PICTURE_RUN }, failed);
        const read = await readMakeBox();
        if (failed.length) return { ok: false, kind: 'tool-failed', read, error: `The Make box is open, but not everything went in: ${failed.join(' | ')}` };
        return { ok: true, read, notes: setSaid.length ? [`Maker settings set: ${setSaid.join(', ')}.`] : [], said: 'I filled the Make box for a new picture — check it and press Generate.' };
    }

    // ── video ──
    if (!a.target) return bad('Say what this video is for: target = a shot id (readTimeline) or "new" for a new card. Nothing was filled.');
    const segments = useSegments.getState().segments;
    const target: MakeTarget = a.target === NEW_CARD ? NEW_CARD : a.target;
    const refused = targetRefusal(target, segments, 'video');
    if (refused) return bad(refused.replace('pick another shot', 'read the shots again (readTimeline) and pick one'), 'wrong-target');
    const shot = target !== NEW_CARD ? segments.find((s) => s.id === target)! : undefined;
    if (shot && isSoundJob(shot.job)) return bad(`${shotName(shot.id)} makes sound, not video — pick a video shot or "new". Nothing was filled.`, 'wrong-target');
    const frames: { slot: 'first' | 'last'; key: string }[] = [];
    for (const [slot, v] of [['first', a.firstFrame], ['last', a.lastFrame]] as const) {
        if (!v) continue;
        const key = binPicture(v);
        if (!key) return bad(`"${v}" is not a picture in the Bin — read the Bin ids with listBin. Nothing was filled.`, 'wrong-target');
        frames.push({ slot, key });
    }
    const box0 = useMakeBox.getState();
    const now = shot ?? draftSeg(box0.mode === 'video' && box0.target === NEW_CARD ? box0.draft : {});
    let engine: EngineRow | undefined;
    if (a.engine) { const r = engineRefusal(videoEngineRows(shotPlanNow(now).ranked), a.engine); if ('error' in r) return bad(r.error, r.kind); engine = r; }
    const patch: Partial<Segment> = { ...(a.prompt != null ? { prompt: a.prompt } : {}), ...(engine ? { modelPick: engine.id } : {}) };
    const plan = shotPlanNow({ ...now, ...patch });
    const notes: string[] = [];
    if (a.size) {
        const r = plan.resolutionRows.find((x) => String(x.value) === a.size || norm(x.label.split(' · ')[0]) === norm(a.size!) || norm(x.label) === norm(a.size!));
        if (!r) return bad(`"${a.size}" is not a size this engine makes. Sizes: ${plan.resolutionRows.filter((x) => !x.off).map((x) => x.label).join(', ') || 'none to pick (the engine sets it)'}. Nothing was filled.`);
        if (r.off) return bad(`${r.label} is grayed out — ${r.why ?? 'this engine does not make it'}. Nothing was filled.`, 'permission-denied');
        const v = String(r.value);
        const px = /^\d+×\d+$/.test(v);
        const { videoSizeSetting } = await import('@/components/vpb/ltx/video-cell');
        Object.assign(patch, { resolution: ((px ? videoSizeSetting(v) : v) || undefined) as Segment['resolution'], size: px ? v : undefined });
    }
    if (a.ratio) {
        const r = plan.shapeRows.find((x) => String(x.value) === a.ratio || norm(x.label) === norm(a.ratio!));
        if (!r || r.off) return bad(`${a.ratio} is not a ratio this engine makes. Ratios: ${plan.shapeRows.filter((x) => !x.off).map((x) => x.label).join(', ') || 'none to pick'}. Nothing was filled.`);
        patch.aspect = String(r.value) || undefined;
    }
    if (a.length != null) {
        // LENGTH LOCK: only a length the engine really makes — snapped to the nearest one and said ONCE.
        const lens = plan.durationRows.filter((r) => !r.off).map((r) => r.value);
        const snapped = lens.length ? lens.reduce((b, v) => (Math.abs(v - a.length!) < Math.abs(b - a.length!) ? v : b), lens[0]) : a.length;
        const chosenId = plan.chosen ? `${plan.chosen.model.manifestId}|${plan.chosen.model.modelId}` : '';
        const engineName = engine?.label ?? videoEngineRows(plan.ranked).find((r) => r.id === chosenId)?.label ?? 'this engine';
        if (Math.abs(snapped - a.length) >= 0.15) notes.push(`${a.length} s is not a length ${engineName} makes — the box is set to ${snapped} s.`);
        Object.assign(patch, { duration: canonicalLength(now.job, snapped), durationAuto: false });
    }

    const shownEngine = engine?.label ?? videoEngineRows(plan.ranked).find((r) => r.id === (plan.chosen ? `${plan.chosen.model.manifestId}|${plan.chosen.model.modelId}` : ''))?.label ?? 'this engine';
    const sa = await checkBoxSettings(shotRecipeId({ ...now, ...patch }), a.settings, shownEngine);
    if (!sa.ok) return bad(sa.error, sa.kind);

    // ── checked: now fill, through the box's own doors ──
    const before = shotHolds(shot?.id);
    const box = useMakeBox.getState();
    box.setMode('video');
    if (target === NEW_CARD && box.target !== NEW_CARD) box.clearDraft();
    box.setTarget(target);
    if (Object.keys(patch).length) writeVideo(target, patch);
    if (shot) { const w = takeLengthNotice(shot.id); if (w && !notes.length) notes.push(w); }
    if (a.takes != null) box.setTakes(a.takes);
    const failed: string[] = [];
    let shotId = shot?.id;
    if (frames.length || refs.length || sa.ask) {
        let pin = engine?.id ?? useMakeBox.getState().draft.modelPick;
        if (!shotId && !pin) {
            const { videoCell } = await import('@/components/vpb/ltx/video-cell');
            const d = draftSeg(useMakeBox.getState().draft);
            const c = await videoCell(videoAskOf(d, mentionNames(d, true, entities), useOutputAspect.getState().aspect));
            if (!('error' in c)) pin = c.pick;
        }
        const s = ensureShot(useMakeBox.getState().target ?? null, pin);
        if (!s.ok) failed.push(s.error);
        else {
            shotId = s.id;
            for (const f of frames) { const r = putFrame(s.id, f.slot, f.key); if (!r.ok) failed.push(`${f.slot} frame: ${r.line}`); }
            for (const id of refs) { const r = addRef(s.id, id); if (!r.ok) failed.push(`${refRow(id, entities).name}: ${r.line}`); }
            const setSaid = applyBoxSettings(sa.ask, { shotId: s.id }, failed);
            if (setSaid.length) notes.push(`Maker settings set: ${setSaid.join(', ')}.`);
            await settle(() => {
                const w = useSegmentWired.getState().byId[s.id] ?? {};
                const wiredRefs = new Set((w.cables ?? []).filter((c) => c.kind === 'bible').map((c) => (c as { entityId: string }).entityId));
                return refs.every((id) => wiredRefs.has(id)) && (!frames.some((f) => f.slot === 'first') || !!w.wiredStart) && (!frames.some((f) => f.slot === 'last') || !!w.wiredEnd);
            });
        }
    }
    const read = await readMakeBox();
    if (failed.length) return { ok: false, kind: /not open/i.test(failed.join(' ')) ? 'tool-unavailable' : 'tool-failed', read,
        error: `The Make box is open, but not everything went in: ${failed.join(' | ')}` };
    const name = shotId ? shotName(shotId) : 'a new card';
    const extra = unaskedInBox(read, before, { refs, firstFrame: a.firstFrame, lastFrame: a.lastFrame });
    if (extra) return { ok: false, kind: 'tool-failed', read, error: `The Make box for ${name} is filled, but ${extra}. Say so plainly; Ctrl+Z undoes this fill.` };
    return { ok: true, read, notes, before, said: setLine(name, a, read, before, entitiesNow()) };
}

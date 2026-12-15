'use client';
/* ═══════════════════════════════════════════════════════════════
   Story Town — what the clip menu's AI / file items DO (2026-10-16)

   Hooked into the editor store, so every result is just a new TAKE on the same
   asset (nothing overwritten — the old take stays one click away in the menu's
   Take ◀ ▶). Runs go through Studio Bridge with the user's own keys (clip-ai.ts).
   Errors are loud (toast with the reason), never a silent catch.
   ═══════════════════════════════════════════════════════════════ */
import { useCallback, useEffect, useRef, useState } from 'react';
import { takeLabel, MADE_WITH, withTakeRecipe, recoverTakeMaker, takeNeedsRecipe, takeMakerSuspect, MAKER_FOUND_IN, MAKER_NO_RECORD, SIZE_NOT_READ, type RecoveredMaker } from './take-label';
import { recordTakeByPath } from './clip-length-check';
import { readBinAssets } from '@/lib/bin-store';
import { useSegments } from '@/stores/segment-store';
import { measuredSize, isImageRecipe, NO_PIXELS, type TakeRecipe } from '@/lib/image-recipe';
import { registerClipChanger, registerTakeSwitcher, registerSegmentVersionApplier, registerSegmentVersionSwitcher, registerTakeRecipeFiller, type ClipChangeResult, madeSizeWords } from './muybridge-handle';
import { toast } from 'sonner';
import type { Asset, TimelineClip } from '@ltx-editor/types/project-model';
import { useEditorActions, useEditorGetState, useEditorStore, useEditorStoreSetStateWithoutHistory } from '@ltx-editor/views/editor/editor-store';
import { selectAssets, selectClips, selectTracks } from '@ltx-editor/views/editor/editor-selectors';
import { getClipToolAvailability, captureFrame, animate, changeVideo, keepResult, probeMedia, type ClipToolAvailability, type AnimateResult, type VideoProviderInfo } from './clip-ai';
import { videoCell, ranAnotherCell } from './video-cell';
import { pinAssetPath, rememberAssetLocal, rememberPathKey, rememberAssetMediaKey, liveMediaKeyFor, durableTakeKeys, drainRepairedTakes } from './ltx-persist';
import { takeNumberForId } from '@/lib/ltx-gpu-tools';
import { getMediaUrl } from '@/lib/media-store';
import { takeSettings } from './use-segment-runner';
import { localLinksSupported, pickLocalFiles, makeThumbnail, mediaSize, saveThumbnail } from '@/lib/local-footage';
import { useProjectStore } from '@/stores/project-store';
import { findTakeIndexForMediaKey } from '@/lib/segments';

export type ClipJob =
    | { kind: 'animate'; clipId: string; prompt: string; atSec: number }
    | { kind: 'newTake'; clipId: string; prompt: string }
    | { kind: 'restyle' | 'reimagine'; clipId: string; prompt: string };

export interface ClipAiApi {
    availability: ClipToolAvailability | null;
    refreshAvailability: () => void;
    busyClipId: string | null;
    /** open the prompt box for a job (UI decides the wording) */
    ask: (req: AskRequest) => void;
    pending: AskRequest | null;
    cancelAsk: () => void;
    run: (job: ClipJob) => Promise<void>;
    replaceFromDisk: (clipId: string) => Promise<void>;
    editPicture: (clipId: string, atSec?: number) => Promise<void>;
    editing: { clipId: string; src: string; label: string } | null;
    /** `recipe` = the picture editor's own ImageRecipe for the result (onResult meta) — who made the take. */
    finishEdit: (newUrl: string | null, recipe?: unknown) => Promise<void>;
    saveFrame: (clipId: string, atSec: number) => Promise<void>;
}
export interface AskRequest { kind: ClipJob['kind']; clipId: string; atSec: number; title: string; hint: string; defaultPrompt: string; providerName: string }

const live = (state: ReturnType<ReturnType<typeof useEditorGetState>>, clip: TimelineClip): Asset | undefined =>
    clip.assetId ? selectAssets(state).find(a => a.id === clip.assetId) : undefined;

/** The source on screen for this clip: its chosen take, else the asset. */
function clipSource(asset: Asset | undefined, clip: TimelineClip): string {
    if (!asset) return clip.asset?.path ?? '';
    if (asset.takes?.length && clip.takeIndex !== undefined) return asset.takes[Math.max(0, Math.min(clip.takeIndex, asset.takes.length - 1))].path;
    return asset.path;
}

export function useClipAi(): ClipAiApi {
    const actions = useEditorActions();
    const getState = useEditorGetState();
    const [availability, setAvailability] = useState<ClipToolAvailability | null>(null);
    const [busyClipId, setBusy] = useState<string | null>(null);
    const [pending, setPending] = useState<AskRequest | null>(null);
    const [editing, setEditing] = useState<ClipAiApi['editing']>(null);

    const refreshAvailability = useCallback(() => {
        getClipToolAvailability().then(setAvailability).catch(err => {
            toast.error(`Couldn't check which tools your keys unlock: ${err instanceof Error ? err.message : String(err)}`);
        });
    }, []);

    const findClip = useCallback((clipId: string) => {
        const state = getState();
        const clip = selectClips(state).find(c => c.id === clipId);
        return clip ? { state, clip, asset: live(state, clip) } : null;
    }, [getState]);

    /** Add a result as a new take on the clip's asset and show it on that clip.
     *  `settings` (Card R1) is the snapshot of what the engine was asked for — these jobs are engine-free,
     *  so the caller writes only what it truly sent. Omit it rather than invent rows. */
    const addTake = useCallback((clip: TimelineClip, asset: Asset, url: string, size: { width?: number; height?: number; duration?: number }, made: Omit<TakeRecipe, 'size'>, opts?: { becomes?: 'video' | 'image'; duration?: number; settings?: Record<string, string> }) => {
        pinAssetPath(asset.id, asset.path);
        // take-recipe: `size` = the probe of the SAVED file (every caller probes `url`), so the take says its real pixels.
        actions.applyGeneratedTake(asset.id, { path: url, width: size.width, height: size.height, ...(size.duration ? { duration: size.duration } : {}), createdAt: Date.now(), ...(opts?.settings ? { settings: opts.settings } : {}) }, { ...made, size: measuredSize(size) }, clip.id);
        if (!measuredSize(size)) toast.warning("The new take landed, but its size couldn't be read from the saved file — the take says so.");
        if (opts?.becomes && opts.becomes !== asset.type) {
            // a picture that now moves: the asset becomes a video asset (same id, takes kept)
            actions.updateAsset(asset.id, { type: opts.becomes, duration: opts.duration ?? asset.duration });
            actions.updateClip(clip.id, { type: opts.becomes });
        }
    }, [actions]);

    const ask = useCallback((req: AskRequest) => setPending(req), []);
    const cancelAsk = useCallback(() => setPending(null), []);

    /** Restyle / Reimagine (Video to Video). ONE function: the clip menu and the AD call it. A new take lands on the
     *  same clip; the result says what landed (or the real reason). */
    const changeClip = useCallback(async (job: { kind: 'restyle' | 'reimagine'; clipId: string; prompt: string; engine?: string; cell?: string; takeKey?: string }): Promise<ClipChangeResult> => {
        const found = findClip(job.clipId);
        if (!found?.asset) { const m = 'That clip is no longer on the timeline.'; toast.error(m); return { ok: false, error: m }; }
        const { asset } = found;
        let { clip } = found;
        // SOURCE-SIZE TRUTH (owner 2026-12-08): a take named BY ID is the source — a read-only view of the clip on that
        // take (clipSource reads it); the timeline's shown take is never switched to get it.
        if (job.takeKey) {
            const model = getState().editorModel;
            const n = model ? takeNumberForId(durableTakeKeys(model, clip.id), job.takeKey) : { error: 'the editor has no project open' };
            if (typeof n !== 'number') { const m = `That take: ${n.error}.`; toast.error(m); return { ok: false, error: m }; }
            clip = { ...clip, takeIndex: n - 1 };
        }
        if (asset.type !== 'video') { const m = 'Video to Video works on a video clip.'; toast.error(m); return { ok: false, error: m }; }
        // VIDEO-GRID: THE video decider — the named engine or the named best available, never a silent GPU/first-paid
        // fallback (live 2026-11-11: MiniMax H3 Max Camera asked → ComfyUI ran, nothing made). Same cell as the AD card.
        // H-RUN-105: the WHOLE source file is sent and an edit is as long as its source — price/card the file's real
        // length (probed; the asset's stored duration can be a nominal 5 s for a 6.1 s file), same as the AD card.
        const probed = await probeMedia(clipSource(asset, clip), 'video');
        const seconds = probed.duration ?? asset.duration ?? clip.duration;
        // A source-sized engine (LTX-2 19B restyle) prices and makes the clip at the file's own pixels — same as the AD card.
        const source = probed.width && probed.height ? { w: probed.width, h: probed.height } : undefined;
        const cell = await videoCell({ job: 'video-to-video', want: job.cell ?? job.engine, seconds, ...(source ? { source } : {}) });
        if ('error' in cell) { toast.error(cell.error); return { ok: false, error: cell.error }; }
        if (job.cell && job.cell !== cell.pick) { const m = `The card you approved showed ${job.cell}, but this would now run ${cell.words}. Nothing was spent — ask again.`; toast.error(m); return { ok: false, error: m }; }
        const v2v: VideoProviderInfo = { id: cell.bridgeId, name: cell.words, desc: '', capabilities: ['video-to-video'], available: true };
        setBusy(clip.id);
        actions.startClipRegeneration(asset.id, clip.id);
        const t = toast.loading(`${v2v.name} is ${job.kind === 'reimagine' ? 'reimagining' : 'restyling'} this clip…`);
        try {
            const src = clipSource(asset, clip);
            const sourceBlob = await fetch(src).then(r => { if (!r.ok) throw new Error(`Couldn't read this clip (HTTP ${r.status}).`); return r.blob(); });
            const result = await changeVideo({ source: sourceBlob, prompt: job.prompt, how: job.kind, seconds, provider: v2v, modelId: cell.modelId, resolution: cell.send.resolution, ...(source ? { sourceSize: source } : {}) });
            // take-shape-fit-2: THE landing every Change it door uses (lib/take-fit landChangeTake) — the take comes back in
            // the SENT take's pixels; fitted → the fitted file is saved to the Bin (MediaKey) and becomes the take, the maker's
            // untouched file is kept beside it; a fit that fails keeps the maker's file and says so (toast + the AD's words).
            const { landChangeTake } = await import('@/lib/take-fit');
            const { putMediaToBin } = await import('@/lib/bin-media');
            const key = `change-clip:${clip.id}:t${Date.now().toString(36)}`;
            const landed = await landChangeTake({
                blob: await fetch(result.url).then(r => { if (!r.ok) throw new Error(`Couldn't read the made clip (HTTP ${r.status}).`); return r.blob(); }),
                src: source ?? null, tool: v2v.name, label: `${job.kind === 'reimagine' ? 'Reimagine' : 'Restyle'} · ${v2v.name}`,
                keepOriginal: (b, label) => putMediaToBin(b, { mediaKey: `${key}:maker-original`, type: 'reframe', label }),
            });
            if (landed.note) { if (landed.failed) toast.warning(landed.note); else toast.info(landed.note); }
            let takeUrl = result.url;
            if (landed.originalKey) {
                await putMediaToBin(landed.blob, { mediaKey: key, type: 'reframe', label: `${job.kind === 'reimagine' ? 'Reimagine' : 'Restyle'} · ${v2v.name} · fitted to the shot` });
                const u = await getMediaUrl(key);
                if (!u) throw new Error('the fitted clip was saved to the Bin but could not be read back');
                rememberPathKey(u, key);
                takeUrl = u;
            }
            const size = await probeMedia(takeUrl, 'video');
            const swap = ranAnotherCell(cell, result.provider);
            if (swap) toast.error(swap);
            // the take is not born from a shot on the canvas, so record the few things this job really sent
            addTake(clip, asset, takeUrl, size, { modelName: v2v.name, tool: job.kind === 'reimagine' ? 'Reimagine' : 'Restyle' }, { settings: { ...takeSettings(undefined, v2v.name, size, { prompt: job.prompt, lengthSec: asset.duration ?? clip.duration }), [MADE_WITH]: job.kind === 'reimagine' ? 'Reimagine' : 'Restyle' } });
            const takes = (selectAssets(getState()).find(a => a.id === asset.id)?.takes?.length) ?? 1;
            const sized = { ...(size.width && size.height ? { made: { w: size.width, h: size.height } } : {}), ...(source ? { source } : {}) };
            toast.success(`New take made with ${v2v.name} — ${madeSizeWords(sized)}. The original is still there (Take ◀ ▶ in the clip menu).`, { id: t });
            return { ok: true, clipId: clip.id, take: takes, engine: swap ? result.provider : v2v.name, seconds: size.duration ?? result.duration, cell: cell.pick, ...sized, ...(landed.note ? { note: landed.note } : {}) };
        } catch (err) {
            actions.cancelClipRegeneration();
            const raw = err instanceof Error ? err.message : String(err);
            const m = raw.includes(cell.words) ? raw : `${cell.words} failed: ${raw}`; // loud, naming the cell — never another engine
            toast.error(m, { id: t });
            return { ok: false, error: m };
        } finally {
            setBusy(null);
        }
    }, [actions, addTake, availability, findClip, getState]);

    useEffect(() => {
        registerClipChanger(changeClip);
        return () => registerClipChanger(null);
    }, [changeClip]);

    useEffect(() => {
        registerTakeSwitcher((clipId, takeIndex) => {
            const found = findClip(clipId);
            if (!found) return { ok: false, error: `There is no clip "${clipId}" on the open timeline.` };
            const n = found.asset?.takes?.length ?? 0;
            if (n < 1) return { ok: false, error: 'This clip has only its first take — nothing to switch.' };
            if (!Number.isInteger(takeIndex) || takeIndex < 0 || takeIndex >= n) return { ok: false, error: `Take must be 1–${n}.` };
            actions.setClipTakeIndex(clipId, takeIndex);
            return { ok: true, take: takeIndex + 1, of: n, label: takeLabel(takeIndex + 1, found.asset?.takes?.[takeIndex]) };
        });
        return () => registerTakeSwitcher(null);
    }, [actions, findClip]);

    /* take-recipe (owner 2026-12-11): an OLD take with no size / no maker — measure its file + recover its maker ONCE and
       save both onto that take (by its file path, no undo step). A size that can't be read is saved as the take's loud
       note, so it is never probed again.
       take-maker-honest (owner 2026-12-11): the maker comes ONLY from a record of THAT take (recoverTakeMaker: its own
       media key + take slot; a key shared with another take = no record) and the take says which record (MAKER_FOUND_IN).
       A Model the first filler guessed (takeMakerSuspect) is dropped and re-checked by this rule. */
    const setNoHistory = useEditorStoreSetStateWithoutHistory();
    useEffect(() => {
        const fill = async (assetId: string, path: string) => {
            const asset = selectAssets(getState()).find(a => a.id === assetId);
            const ti = asset?.takes?.findIndex(x => x.path === path) ?? -1;
            const t = ti >= 0 ? asset!.takes![ti] : undefined;
            if (!asset || !t || !takeNeedsRecipe(t)) return;
            const s0 = t.settings ?? {};
            const needSize = asset.type !== 'audio' && !(t.width && t.height) && !s0[SIZE_NOT_READ];
            const needMaker = !s0[MAKER_FOUND_IN] && (!s0.Model?.trim() || takeMakerSuspect(t));
            if (!needSize && !needMaker) return;
            // A take with no file in this browser (its key didn't resolve on load) is said so — never probed as ''.
            const px = needSize && path ? await probeMedia(path, asset.type === 'image' ? 'image' : 'video').catch(() => ({})) : {};
            const pid = useProjectStore.getState().project?.id ?? '';
            const key = path ? liveMediaKeyFor(path, undefined, pid) : null;
            const keys = asset.takes!.map(x => (x.path ? liveMediaKeyFor(x.path, undefined, pid) : null));
            // the director's own imported / replaced file (its first take; prompt "Imported: <file>") = "Your footage" —
            // imported-clips-are-shots: an XML / FCPXML import's file too (vendor importParsedTimeline files it in the
            // "Imported" bin, its prompt = the bare file name)
            const fromXml = !!asset.binId && getState().editorModel.bins?.[asset.binId] === 'Imported';
            const own: RecoveredMaker | undefined = ti === 0 && (/^Imported: /.test(asset.prompt) || fromXml) ? { model: 'Your footage', from: 'your imported file' } : undefined;
            const found = needMaker ? recoverTakeMaker(key, ti, keys, useSegments.getState().segments.flatMap(s => s.versions ?? []), readBinAssets()) ?? own : undefined;
            setNoHistory(st => recordTakeByPath(st, assetId, path, take => {
                const { Model: _guess, ...rest } = take.settings ?? {};
                const base = needMaker && takeMakerSuspect(take) ? { ...take, settings: rest } : take;
                const out = withTakeRecipe(base, { modelName: found?.model ?? '', ...(found?.tool ? { tool: found.tool } : {}), size: needSize && path ? measuredSize(px) : NO_PIXELS });
                const got = needSize && path ? measuredSize(px) : null;
                return { ...out, settings: { ...out.settings,
                    ...(got && take.repairedFrom ? { Resolution: got } : {}), // take-file-repair: the record's size = the NEW file
                    ...(needSize && !path ? { [SIZE_NOT_READ]: 'file not in this browser' } : {}),
                    ...(needMaker ? { [MAKER_FOUND_IN]: found?.from ?? MAKER_NO_RECORD } : {}) } };
            }));
        };
        registerTakeRecipeFiller(fill);
        fillRef.current = fill;
        return () => { registerTakeRecipeFiller(null); fillRef.current = null; };
    }, [getState, setNoHistory]);
    /* take-file-repair: a take pointed back at its own file is measured again from the NEW file (+ the strict maker
       filler where its evidence named no maker). The cut loads AFTER this hook mounts, so the drain waits for the take
       (asset id + createdAt) to be in the editor — v1 drained once at mount, before the takes existed. */
    const fillRef = useRef<((assetId: string, path: string) => Promise<void>) | null>(null);
    const liveAssets = useEditorStore(selectAssets);
    useEffect(() => {
        const fill = fillRef.current;
        if (!fill) return;
        const takeOf = (r: { assetId: string; takeCreatedAt: number }) => liveAssets.find(a => a.id === r.assetId)?.takes?.find(x => x.createdAt === r.takeCreatedAt && x.path);
        for (const r of drainRepairedTakes(r => !!takeOf(r))) void fill(r.assetId, takeOf(r)!.path);
    }, [liveAssets]);

    /* ─── TOOLS-A (2026-11-07): segment versions ride the SAME take mechanism as the clip menu's
       Take ◀ ▶, so they persist for free through ltx-persist's existing per-take key map. ─── */
    useEffect(() => {
        registerSegmentVersionApplier(async (clipId, mediaKey, made, settings, opts) => {
            const found = findClip(clipId);
            if (!found?.asset) return { ok: false, error: `There is no clip "${clipId}" on the open timeline.` };
            const { clip, asset } = found;
            const url = await getMediaUrl(mediaKey);
            if (!url) return { ok: false, error: "That version's media isn't in this browser yet — reopen the project to fetch it, then try again." };
            if (opts?.ownAsset) {
                // Finish the film: a take on the SHARED asset would also change what the original cut shows (a new take
                // moves the asset's own path) — so the result becomes this clip's OWN new asset, like Replace… does
                // (replaceFromDisk above), keeping the clip's in/out and length. The old asset stays for the original.
                // The file's REAL size (a probe — never the old asset's size); a size that can't be read stays out.
                const size = asset.type === 'video' || asset.type === 'image' ? await probeMedia(url, asset.type) : {};
                const own: Asset = {
                    id: `asset-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`, type: asset.type, path: url,
                    prompt: asset.prompt, duration: size.duration ?? asset.duration, createdAt: Date.now(),
                    ...(size.width && size.height ? { width: size.width, height: size.height, resolution: `${size.width}x${size.height}` } : { resolution: 'finished' }),
                    ...(asset.colorLabel ? { colorLabel: asset.colorLabel } : {}),
                    // take-recipe: the take always carries who made it + its measured size (withTakeRecipe — the gate's stamp).
                    takes: [withTakeRecipe({ path: url, createdAt: Date.now(), ...(size.width && size.height ? { width: size.width, height: size.height } : {}), settings: settings ?? {} }, { ...made, size: asset.type === 'audio' ? NO_PIXELS : measuredSize(size) })], activeTakeIndex: 0,
                };
                rememberPathKey(url, mediaKey);
                rememberAssetMediaKey(own.id, mediaKey);
                actions.addAssetToEditor(own);
                actions.updateClip(clip.id, { assetId: own.id, asset: own, takeIndex: 0 });
                const now = findClip(clipId);
                if (now?.clip.assetId !== own.id) return { ok: false, error: 'The clip did not take the new media.' };
                if (asset.type !== 'audio' && !measuredSize(size)) toast.warning("The result landed, but its size couldn't be read from the saved file — the take says so.");
                return { ok: true, takeIndex: 0 };
            }
            // Pin BOTH the new take's own key (so the save path finds it by its URL) and whatever
            // the asset is showing right now (parity with `addTake` — never a guess at save time).
            rememberPathKey(url, mediaKey);
            pinAssetPath(asset.id, asset.path);
            // take-label: the take's REAL pixels (a probe), so the take list says its size; a size that can't be read stays out.
            const size = asset.type === 'video' || asset.type === 'image' ? await probeMedia(url, asset.type) : {};
            // take-no-switch: the take the clip shows NOW (clip.takeIndex, else the asset's active take; a take-less asset's
            // own file becomes take 1 = index 0) — vendor stepClipTake's own rule.
            const shownBefore = clip.takeIndex ?? asset.activeTakeIndex ?? 0;
            actions.applyGeneratedTake(asset.id, { path: url, createdAt: Date.now(), ...(size.width && size.height ? { width: size.width, height: size.height } : {}),
                ...(settings ? { settings } : {}), ...(opts?.alpha ? { hasAlpha: true } : {}) }, { ...made, size: asset.type === 'audio' ? NO_PIXELS : measuredSize(size) }, clip.id);
            if (asset.type !== 'audio' && !measuredSize(size)) toast.warning("The new take landed, but its size couldn't be read from the saved file — the take says so.");
            const n = selectAssets(getState()).find(a => a.id === asset.id)?.takes?.length ?? 0;
            if (n < 1) return { ok: false, error: "Could not add that version's media as a take." };
            // ponytail: the asset's own path still moves to the new take (vendor addAssetTake) — a clip that pins no
            // takeIndex elsewhere follows it; this clip + its linked sound are pinned back by setClipTakeIndex.
            if (opts?.keepShown) {
                actions.setClipTakeIndex(clip.id, shownBefore);
                const now = findClip(clipId)?.clip.takeIndex;
                if (now !== shownBefore) return { ok: false, error: `The new take was added, but the clip could not stay on Take ${shownBefore + 1}.` };
            }
            return { ok: true, takeIndex: n - 1 };
        });
        return () => registerSegmentVersionApplier(null);
    }, [actions, findClip, getState]);

    useEffect(() => {
        registerSegmentVersionSwitcher((clipId, mediaKey) => {
            const found = findClip(clipId);
            if (!found) return { ok: false, error: `There is no clip "${clipId}" on the open timeline.` };
            const { clip, asset } = found;
            const projectId = useProjectStore.getState().project?.id ?? '';
            // Identity is the MEDIA KEY, never a takes[] position (TOOLS-A review fix — deleting an
            // earlier take shifts every later index). The asset's own base path wins first ("the
            // Original" when it's really the base, not a guess by sentinel index); else search
            // takes[] for whichever one holds this key RIGHT NOW.
            const baseKey = liveMediaKeyFor(clip.asset?.path, clip.assetId ?? undefined, projectId, clip.id);
            if (baseKey && baseKey === mediaKey) { actions.setClipTakeIndex(clipId, undefined); return { ok: true }; }
            const takes = asset?.takes ?? [];
            const idx = findTakeIndexForMediaKey(takes, mediaKey, (path) => liveMediaKeyFor(path, undefined, projectId));
            if (idx === null) return { ok: false, error: "That version's media is no longer on this clip (its take may have been deleted)." };
            actions.setClipTakeIndex(clipId, idx);
            return { ok: true };
        });
        return () => registerSegmentVersionSwitcher(null);
    }, [actions, findClip]);

    const run = useCallback(async (job: ClipJob) => {
        setPending(null);
        const found = findClip(job.clipId);
        if (!found?.asset) { toast.error('That clip is no longer on the timeline.'); return; }
        const { clip, asset } = found;
        if (job.kind === 'restyle' || job.kind === 'reimagine') { await changeClip(job); return; }
        // Both jobs start from a frame (the picture, or the first frame of the shot) → image-to-video.
        // VIDEO-GRID: THE video decider (the named best available + its exact length) — never the Settings
        // provider or the first keyed one from the hand catalog.
        const cell = await videoCell({ job: 'image-to-video', seconds: clip.duration });
        if ('error' in cell) { toast.error(cell.error); return; }
        const provider: VideoProviderInfo = { id: cell.bridgeId, name: cell.words, desc: '', capabilities: ['image-to-video'], available: true, durations: [cell.send.seconds] };
        setBusy(clip.id);
        actions.startClipRegeneration(asset.id, clip.id);
        const t = toast.loading(`${provider.name} is making a new take…`);
        try {
            const src = clipSource(asset, clip);
            const atSec = job.kind === 'animate' ? job.atSec : 0;
            const frame = await captureFrame(src, atSec, asset.type === 'image' ? 'image' : 'video');
            const result = await animate({ frame, prompt: job.prompt, duration: cell.send.seconds, provider,
                shot: { modelId: cell.modelId, ...(cell.send.resolution ? { resolution: cell.send.resolution } : {}) } });
            if ('pending' in result && result.pending) {
                // Lost-clip fix (t_f88a92d1): this is the free clip-menu "New take" path (no
                // segment to persist resume state on) — tell the user plainly and stop; never
                // crash, never invent a take. The provider job is still running (already billed).
                actions.cancelClipRegeneration();
                toast(result.message, { id: t });
                return;
            }
            const r = result as AnimateResult;
            const size = await probeMedia(r.url, 'video');
            addTake(clip, asset, r.url, size, { modelName: provider.name }, { becomes: 'video', duration: size.duration ?? r.duration, settings: takeSettings(undefined, provider.name, size, { prompt: job.prompt, lengthSec: clip.duration }) });
            toast.success(`New take made with ${provider.name}. The old one is still there (Take ◀ ▶ in the clip menu).`, { id: t });
        } catch (err) {
            actions.cancelClipRegeneration();
            toast.error(err instanceof Error ? err.message : String(err), { id: t });
        } finally {
            setBusy(null);
        }
    }, [actions, addTake, findClip, changeClip]);

    const replaceFromDisk = useCallback(async (clipId: string) => {
        const found = findClip(clipId);
        if (!found?.asset) { toast.error('That clip is no longer on the timeline.'); return; }
        const { clip, asset } = found;
        if (!localLinksSupported()) { toast.error('Replacing from your computer needs Chrome, Edge or Chromium.'); return; }
        try {
            const picked = await pickLocalFiles();
            const first = picked[0];
            if (!first) return;
            const isVideo = first.file.type.startsWith('video/');
            const isImage = first.file.type.startsWith('image/');
            const isAudio = first.file.type.startsWith('audio/');
            const kind = asset.type;
            if ((kind === 'audio') !== isAudio || (!isVideo && !isImage && !isAudio)) {
                toast.error(kind === 'audio' ? 'Pick a sound file to replace a sound clip.' : 'Pick a video or a picture to replace this clip.');
                return;
            }
            const pid = useProjectStore.getState().project?.id ?? 'muybridge';
            const [size, thumb] = await Promise.all([mediaSize(first.file), isAudio ? Promise.resolve(null) : makeThumbnail(first.file)]);
            const thumbKey = await saveThumbnail(pid, first.id, thumb);
            // A replacement is a NEW asset on the same clip — the old asset stays in the project (undo brings it back).
            const newAsset: Asset = {
                id: `asset-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`,
                type: isVideo ? 'video' : isImage ? 'image' : 'audio',
                path: URL.createObjectURL(first.file),
                ...(thumb ? { smallThumbnailPath: URL.createObjectURL(thumb), bigThumbnailPath: URL.createObjectURL(thumb) } : {}),
                width: size.width, height: size.height,
                prompt: `Imported: ${first.file.name}`,
                resolution: size.width && size.height ? `${size.width}x${size.height}` : 'imported',
                duration: isImage ? clip.duration : (size.duration ?? clip.duration),
                createdAt: Date.now(),
            };
            // the clip keeps its length, but never runs past the end of the new file
            const newLen = isImage ? clip.duration : Math.min(clip.duration, size.duration ?? clip.duration);
            rememberAssetLocal(newAsset.id, first.id, thumbKey);
            actions.addAssetToEditor(newAsset);
            actions.updateClip(clip.id, {
                assetId: newAsset.id, asset: newAsset, type: newAsset.type, takeIndex: undefined, duration: newLen, speed: 1,
                trimStart: 0, trimEnd: isImage ? 0 : Math.max(0, (size.duration ?? newLen) - newLen),
            });
            toast.success(`Replaced with ${first.file.name} — linked from your computer, nothing uploaded.`);
        } catch (err) {
            toast.error(`Couldn't replace the clip: ${err instanceof Error ? err.message : String(err)}`);
        }
    }, [actions, findClip]);

    const editPicture = useCallback(async (clipId: string, atSec?: number) => {
        const found = findClip(clipId);
        if (!found?.asset) { toast.error('That clip is no longer on the timeline.'); return; }
        const { clip, asset } = found;
        try {
            const src = clipSource(asset, clip);
            let url = src;
            if (asset.type === 'video') {
                // a frame of the video, at full size, opened as a picture
                const frame = await captureFrame(src, atSec ?? 0, 'video');
                url = URL.createObjectURL(frame);
            }
            setEditing({ clipId, src: url, label: asset.prompt.replace(/^Imported: /, '') });
        } catch (err) {
            toast.error(`Couldn't open the picture editor: ${err instanceof Error ? err.message : String(err)}`);
        }
    }, [findClip]);

    /** The picture editor produced (or picked) an image: it becomes a new take on that clip.
     *  From a video frame, the clip becomes that still picture (a new asset, so the video stays intact). */
    const finishEdit = useCallback(async (newUrl: string | null, recipe?: unknown) => {
        const ed = editing;
        setEditing(null);
        if (!ed || !newUrl) return;
        const found = findClip(ed.clipId);
        if (!found?.asset) { toast.error('That clip is no longer on the timeline.'); return; }
        const { clip, asset } = found;
        try {
            const blob = await fetch(newUrl).then(r => r.blob());
            const kept = await keepResult(blob, 'image', `Edited picture — ${ed.label}`);
            const size = await probeMedia(kept, 'image');
            if (asset.type === 'image') {
                // your own edit, not a generation — no engine asked, so no settings rows to remember
                addTake(clip, asset, kept, size, { modelName: (isImageRecipe(recipe) && recipe.modelName?.trim()) || 'Your edit', ...(isImageRecipe(recipe) ? { tool: recipe.tool } : {}) });
                toast.success('Edited picture added as a new take. The original is one click back (Take ◀).');
            } else {
                const still: Asset = {
                    id: `asset-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`,
                    type: 'image', path: kept, smallThumbnailPath: kept, bigThumbnailPath: kept, width: size.width, height: size.height,
                    prompt: `Edited frame — ${ed.label}`, resolution: size.width && size.height ? `${size.width}x${size.height}` : 'edited',
                    duration: clip.duration, createdAt: Date.now(),
                };
                actions.addAssetToEditor(still);
                actions.updateClip(clip.id, { assetId: still.id, asset: still, type: 'image', takeIndex: undefined, trimStart: 0, trimEnd: 0 });
                toast.success('The clip is now your edited picture. Undo (Ctrl+Z) brings the video back.');
            }
        } catch (err) {
            toast.error(`Couldn't keep the edited picture: ${err instanceof Error ? err.message : String(err)}`);
        }
    }, [actions, addTake, editing, findClip]);

    /** Save the frame under the playhead as a picture clip on the track above (stays in Muybridge). */
    const saveFrame = useCallback(async (clipId: string, atSec: number) => {
        const found = findClip(clipId);
        if (!found?.asset) { toast.error('That clip is no longer on the timeline.'); return; }
        const { clip, asset } = found;
        try {
            const blob = await captureFrame(clipSource(asset, clip), atSec, asset.type === 'image' ? 'image' : 'video');
            const kept = await keepResult(blob, 'image', `Frame — ${asset.prompt.replace(/^Imported: /, '')}`);
            const size = await probeMedia(kept, 'image');
            const still: Asset = {
                id: `asset-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`,
                type: 'image', path: kept, smallThumbnailPath: kept, bigThumbnailPath: kept, width: size.width, height: size.height,
                prompt: `Frame at ${atSec.toFixed(2)}s — ${asset.prompt.replace(/^Imported: /, '')}`,
                resolution: size.width && size.height ? `${size.width}x${size.height}` : 'frame', duration: 5, createdAt: Date.now(),
            };
            actions.addAssetToEditor(still);
            // On the timeline, at the playhead, on a picture track that's free there (a new V track if none).
            const st = getState();
            const allTracks = selectTracks(st);
            const clips = selectClips(st);
            const free = (ti: number) => !clips.some(c => c.trackIndex === ti && atSec < c.startTime + c.duration && atSec + 5 > c.startTime);
            let target = allTracks.findIndex((t, i) => i !== clip.trackIndex && t.kind !== 'audio' && t.type !== 'subtitle' && !t.locked && free(i));
            if (target < 0) {
                actions.addTrack('video');
                target = selectTracks(getState()).length - 1;
            }
            actions.insertAssetsToTimeline({ assets: [still], trackIndex: target, startTime: atSec });
            toast.success(`Frame saved as a picture on ${allTracks[target]?.name ?? 'a new track'}, at the playhead.`);
        } catch (err) {
            toast.error(`Couldn't save the frame: ${err instanceof Error ? err.message : String(err)}`);
        }
    }, [actions, findClip, getState]);

    return { availability, refreshAvailability, busyClipId, ask, pending, cancelAsk, run, replaceFromDisk, editPicture, editing, finishEdit, saveFrame };
}

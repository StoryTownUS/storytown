'use client';
/* ═══════════════════════════════════════════════════════════════
   Segment runner (2026-10-16) — lives inside the editor (MuybridgeCanvasBridge),
   so it can turn a segment's result into a real clip on exactly its range.

   "Make it" (from SegmentCard) → runs the job through the Studio Bridge
   (/api/generate-video via clip-ai.animate; the user's own keys) → keeps the
   result in the media vault (never a blob: as a saved value) → inserts it on the
   segment's track at its start, trimmed to its length → links segment ↔ clip by id.
   A second "Make it" on a segment that already has its clip adds a NEW TAKE.

   Jobs not connected to the bridge yet stay disabled in the card (audio-to-video
   waits on bridgedev's audio-to-video capability).
   ═══════════════════════════════════════════════════════════════ */

import { useCallback, useEffect } from 'react';
import { useEditorActions, useEditorGetState, useEditorStoreSetStateWithoutHistory } from '@ltx-editor/views/editor/editor-store';
import { measuredSourceSize } from './source-size';
import { measuredSize, NO_PIXELS } from '@/lib/image-recipe';
import { shotTakeRecipe } from './take-reuse';
import { recordTakeSize } from './clip-length-check';
import { selectActiveTimeline, selectAssets, selectClips } from '@ltx-editor/views/editor/editor-selectors';
import { pathToFileUrl } from '@ltx-editor/lib/file-url';
import type { Asset } from '@ltx-editor/types/project-model';
import { registerSegmentMaker, getToolCardAdder, getToolCardRunDeps } from './muybridge-handle';
import { useSegments, lockShotLength } from '@/stores/segment-store';
import { shotName } from '@/lib/assistant-director/ad-plain-names';
import { videoMadeLine } from '@/lib/assistant-director/ad-background-job';
import { drawerRowName } from '@/lib/assistant-director/ad-chat-media';
import { useSegmentWired } from '@/stores/segment-wired-store';
import { isSoundJob, keyframesFromWires, keyframesToFrames, canonicalLength, shotClipOf, inputFactsOf, type Segment } from '@/lib/segments';
import { shotSendPlan, shotInputsOf, modeLimitProblems, type ShotSendPlan } from '@/lib/shot-mode';
import { findMenuModel } from '@/lib/menu-models';
import { resolveMediaUrl } from '@/lib/media-url-cache';
import { getMedia } from '@/lib/media-store';

/** owner GO 2026-11-14: the reference / video mode's own inputs, read from the vault by MediaKey (never a blob: URL saved). */
async function shotRefSend(send: ShotSendPlan): Promise<{ sourceVideo?: Blob; refImages?: string[]; shotMode?: 'video-to-video' }> {
    if (!send.shotMode) return {};
    const sourceVideo = send.video ? await getMedia(send.video) : null;
    if (send.video && !sourceVideo) throw new Error('The source video given to this shot is no longer in the media vault.');
    const refImages = await Promise.all(send.refs.map(async (k) => {
        const b = await getMedia(k);
        if (!b) throw new Error('A reference picture given to this shot is no longer in the media vault.');
        return await new Promise<string>((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => bad(r.error); r.readAsDataURL(b); });
    }));
    return { ...(sourceVideo ? { sourceVideo } : {}), ...(refImages.length ? { refImages } : {}), shotMode: send.shotMode };
}
import { useOutputAspect } from '@/stores/output-aspect-store';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import { getProviderConfig } from '@/lib/providerStore';
import { useToastStore } from '@/stores/toast-store';
import { useProjectStore } from '@/stores/project-store';
import { readyShotLora, shotLora, shotLoraWords } from '@/lib/project-lora';
import { mentionsIn, mentionWords, missingWarning, mentionReferenceImages } from '@/lib/bible-mentions';
import { segmentWithCables } from '../canvas-cables';
import { movementRide } from '../previs-card';
import { getClipToolAvailability, animate, probeMedia, captureFrame, sliceAudioToWav, keepResult, loadTakeAsDataUri, saveMakerResult, MadeNotSavedError, type AnimateResult } from './clip-ai';
import { pinAssetPath, rememberAssetThumbKey, liveMediaKeyFor, durableTakeKeys } from './ltx-persist';
import { makeThumbnail, saveThumbnail } from '@/lib/local-footage';
import { effectivePick, resolveFrameSource, clipCapabilityForJob, shotReferencePlan } from './segment-provider-pick';
import { videoCell, ranAnotherCell, gpuPickAfterTake, makerDefaultSize, type VideoCell } from './video-cell';
import { isDfrModel, runDfr, dfrResultProblems, DfrError } from '@/lib/dfr-engine';
import type { VideoProviderInfo } from './clip-ai';
import { voiceProviderFor } from './voice-pick';
import { runWorkflow, runWorkflowRead, fetchResult, ComfyUnreachableError, comfyUrl, comfyToken } from '@/lib/ai/comfyui-client';
import { madeWithRows, appWordsOf, withBeatLine, type AppWords, type MadeWith } from '@/lib/maker-readback';
import { makerDraftRows, makerDraftOf, draftExpiredWords, type MakerDraftFact } from '@/lib/maker-draft';
import { upscaleMaxShortEdgeOf, pxWords, videoLadder } from '@/lib/studio-bridge/upres-ladder';
import { gridCellByMenuId } from '@/lib/studio-bridge/grid';
import { KLING_FINISH_MANIFEST, KLING_FINISH_MODELS, klingFinishRefusal } from '@/lib/studio-bridge/manifests/fal-kling-o3-edit';
/** FINISH with Kling: the keep-it line after the take's own words (owner GO 2026-12-08, verbatim). */
export const KLING_KEEP_LINE = 'Keep this shot exactly the same, same framing, motion and performance; only add detail.';
import { estimateCost } from '@/lib/studio-bridge/cost';
import { runBridgeJob } from '@/lib/studio-bridge/run-bridge-job';
import { takeGrade, finishCarry, finishRefusal } from '@/lib/draft-finish';
import { choicesFor } from '@/lib/maker-choices';
import { toSettingInputs, type MakerChoices } from '@/lib/maker-settings';
import { MOTION_TRACK_RECIPE, gpuTool, gpuOutputFiles, takeNumberForId, gpuToolSized, gpuSourceTake, gpuToolInputs, gpuToolMakes, gpuMakesText, gpuReadBackProblems, freeSoundTrack, takeSeed, exrZipFacts, MASTER_KEY, MASTER_NAME, EXR_KEY, type GpuOutputSize, type GpuMakes, type GpuReadBack, type UnionControlType } from '@/lib/ltx-gpu-tools';
import { CLIP_TOOLS, type ClipToolId } from '@/lib/clip-tools';
import { registerUpscaleMaker, registerGpuToolRunner, getGpuToolRunner } from './muybridge-handle';
import { toolEngines } from '@/lib/studio-bridge/tool-engines';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { addUpscaleCard } from './finish-choices';
import { browserTruthContext } from '@/lib/studio-bridge/browser-truth';
import { FINISHING_CARDS } from '@/components/vpb/finishing-cards';
import { CAPABILITY_MAP } from '@/lib/menu-models'; // the ONE model list (manifests + research numbers)
import { extraSupportFor } from '@/lib/capability-map';
import { promptRewriteChoices, promptRewriteDefault } from '@/lib/shot-choices';
import { askConfirm } from '@/components/ui/confirm-host';
import { acceptPlan, videoRequestOfPlan, planLine, assertOneTool, type ShotVideoRequest } from '@/lib/shot-video-plan';
import { segmentVideoPlan, shotStartKey, startPictureSize, segmentShotRowId } from './shot-video-plan-now';
import { stampFinishedWait } from '@/lib/usageStore';
import { doorDurations } from '@/lib/studio-bridge/reference-images';
import { shotJobStart, shotJobReport, shotJobSaving, shotJobDone, shotJobFail, shotJobPending, shotJobPollTick, shotJobId, dfrPhase, sizeKey, settleShotJob, gpuToolJobStart, gpuToolJobSaving, gpuToolJobEnd, gpuId, gpuJobRun } from '@/lib/job-status/segment-jobs';

/** The shot's Properties as request settings. Missing format = the film's own (Format & Look). */
/** The engine a shot uses: its own pick, else the SAME "best available" the Properties Model menu shows
 *  (cheapest unlocked engine that makes the length — rankModels). 2026-10-18: before, an unpicked shot fell
 *  through to the bridge's FIRST provider (Google Veo 3) while Properties said something cheaper. */
/** Does this made video carry a sound track? (Decodes the file's audio; no sound → false.) */
export async function fileHasSound(url: string): Promise<boolean> {
    try {
        const buf = await (await fetch(url)).arrayBuffer();
        const ctx = new AudioContext();
        try { const a = await ctx.decodeAudioData(buf); return a.duration > 0.05; } finally { void ctx.close(); }
    } catch { return false; }
}

/** Should a linked sound clip be placed under this shot's video clip?
 *  THE RULE (owner, 2026-10-22): the timeline shows what is IN the file. The panel's
 *  Native-sound switch only steers the GENERATION request — some models (MiniMax H3 Max,
 *  FLUX 3 Max) return sound regardless, and that sound used to be dropped when the switch
 *  was Off. Looks at the file itself, never at `shot.generateAudio`. */
export function shouldPlaceSound(fileHasAudio: boolean): boolean {
    return fileHasAudio;
}

/** Parse the actual duration (seconds) from a WAV blob's header — no full decode.
 *  The slice is the shot's own length, but the last shot may clamp at the sound's
 *  end, so the real length can be shorter than what we asked for. */
export async function wavActualDuration(wav: Blob): Promise<number> {
    const buf = await wav.arrayBuffer();
    const dv = new DataView(buf);
    let pos = 12; // skip RIFF header
    while (pos + 8 <= dv.byteLength) {
        const id = String.fromCharCode(dv.getUint8(pos), dv.getUint8(pos+1), dv.getUint8(pos+2), dv.getUint8(pos+3));
        const sz = dv.getUint32(pos + 4, true);
        if (id === 'fmt ') {
            const rate = dv.getUint32(pos + 12, true);      // sample rate
            const ch = dv.getUint16(pos + 10, true);        // channels
            const bps = dv.getUint16(pos + 22, true);       // bits per sample
            pos += 8 + sz;
            while (pos + 8 <= dv.byteLength) {
                const cid = String.fromCharCode(dv.getUint8(pos), dv.getUint8(pos+1), dv.getUint8(pos+2), dv.getUint8(pos+3));
                const csz = dv.getUint32(pos + 4, true);
                if (cid === 'data') return csz / (ch * bps / 8) / rate;
                pos += 8 + csz;
            }
        }
        pos += 8 + sz;
    }
    return 0; // fallback: the slice is too short to parse — caller handles this
}

/** OR-8 (owner 2026-11-13): the engine's own spec says it makes sound (`native-audio`) and the shot's Synced sound is
 *  not Off → the file should carry sound; the AD's after-check flags "came back without sound" when it doesn't. */
export function expectsSound(seg: Pick<Segment, 'syncAudio'>, pick: string | undefined): boolean {
    const [manifestId, modelId] = (pick ?? '').split('|');
    return seg.syncAudio !== false
        && !!getProviderById(manifestId)?.models.find((m) => m.id === modelId)?.supportedFeatures?.includes('native-audio');
}

/** The Style LoRA the run sends: shotLora's answer, only when it rides. */
function loraSend(seg: Segment): { styleLora?: string; styleLoraStrength?: number } {
    const L = shotLora(seg, useProjectStore.getState().project, effectivePick(seg));
    return L?.sends ? { styleLora: L.file, styleLoraStrength: L.strength } : {};
}

export function shotSettings(seg: Segment) {
    const filmAspect = useOutputAspect.getState().aspect ?? '16:9';
    // Shape-not-resolution (owner 2026-11-25): the shot's own size, else the engine's own default — never a film size.
    const [pickManifest, pickModel] = (effectivePick(seg) ?? '').split('|');
    const seed = seg.seed?.trim() ? Number(seg.seed) : undefined;
    return {
        modelId: effectivePick(seg)?.split('|')[1] || undefined,
        aspect: seg.aspect || filmAspect,
        resolution: seg.resolution || makerDefaultSize(pickManifest, pickModel),
        bitrateMode: seg.bitrateMode || undefined,
        fps: seg.fps || undefined,
        cameraMotion: seg.cameraMotion || undefined,
        generateAudio: seg.syncAudio === false ? false : undefined,
        // Prompt rewrite (Off/On, Low/High) — only the models whose spec carries a
        // `prompt-rewrite:*` extra show the control (SegmentSettings), so send it only when set.
        promptRewrite: seg.promptRewrite,
        // Prompt strength (the model's own adherence number) — only the models whose spec has a
        // slider (SegmentSettings) ever set it; unset = the maker's default.
        promptStrength: seg.promptStrength,
        negativePrompt: seg.negativePrompt?.trim() || undefined,
        seed: Number.isFinite(seed) ? seed : undefined,
        // Style LoRA through the ONE resolver (lib/project-lora shotLora): a hand pick, else the project default; only
        // when it can ride (your GPU, a recipe with a LoRA slot, the file there — readyShotLora installs/stops first).
        ...loraSend(seg),
        // Motion Track (picture → video): the drawn paths; animate() places them on the first picture (motion-track-points).
        motionTrack: seg.motionTrack?.paths?.length && effectivePick(seg)?.split('|')[1] === MOTION_TRACK_RECIPE ? seg.motionTrack : undefined,
    };
}

/** The Prompt rewrite the request really carried, in the panel's words: the shot's pick, else the
 *  model's own default (FLUX 3 Max = Low — it has no true off; MiniMax/Wan = Off). Same list as the
 *  panel + AD (shot-choices.ts). Models with no rewrite at all → 'Not offered'. */
function rewriteLabel(seg: Segment, modelName: string): string {
    const model = CAPABILITY_MAP.find(m => m.name === modelName && m.jobs.some(j => j.job === seg.job));
    const kind = extraSupportFor(model?.jobs.find(j => j.job === seg.job)).promptRewrite;
    const choices = promptRewriteChoices(kind);
    if (!choices.length) return seg.promptRewrite ? seg.promptRewrite : 'Not offered';
    const v = seg.promptRewrite ?? promptRewriteDefault(kind);
    return choices.find(c => c.v === v)?.label ?? String(v);
}

/** What a take's `settings` record looks like — plain words, shown on the card back (Card R2). */
export type TakeSettings = Record<string, string>;

/** Make a take REMEMBER the settings it was made with (Card R1 — data only).
 *
 *  Built from what was ACTUALLY sent, not from the panel's current state: `shot` is the same
 *  `shotSettings(seg)` object that travelled in the request, so a take still reads correctly after
 *  the owner changes the panel, and the drawn take is described by what drew it. `result` supplies
 *  the REAL picture size when the engine reported one (falls back to the sent resolution).
 *  Plain words only — nothing here is machine-read; the labels ARE the storage format.
 *
 *  `seg` may be undefined for a take that was NOT generated from a canvas shot (the clip menu's
 *  Video to Video / New take): those jobs send no canvas settings at all, so `only` carries the
 *  handful of facts they really sent (prompt, length). No row is ever invented. */
/** The file's real pixel size, e.g. "1280×704" — null when the file didn't say. */
function trueSize(r?: { width?: number; height?: number }): string | null {
    return r?.width && r?.height ? `${r.width}×${r.height}` : null;
}

export function takeSettings(
    seg: Segment | undefined,
    modelName: string,
    result?: { width?: number; height?: number },
    only?: { prompt?: string; lengthSec?: number },
): TakeSettings {
    if (!seg) {
        const s: TakeSettings = { Model: modelName || 'Unknown engine' };
        const r0 = trueSize(result); if (r0) s.Resolution = r0;
        if (only?.lengthSec) s.Length = `${only.lengthSec.toFixed(1)} s`;
        const p = (only?.prompt ?? '').trim();
        if (p) s.Prompt = p.length > 120 ? `${p.slice(0, 119)}…` : p;
        return s;
    }
    const shot = shotSettings(seg);
    // The REAL size of the file (e.g. 1280×704), never a rounded label. Unknown size → what we asked for, said so.
    // leftovers-ad 14: no size asked AND no maker default (shape-not-resolution 2026-11-25 removed the film size) wrote
    // "undefined (asked)" on the take — say plainly that the engine picked its own size and reported none.
    const res = trueSize(result) ?? (shot.resolution ? `${shot.resolution === '4k' ? '4K' : shot.resolution} (asked)` : "the engine's own size (not reported)");
    const s: TakeSettings = {
        Model: modelName || 'Unknown engine',
        Resolution: res,
        Length: `${seg.duration.toFixed(1)} s`,
        'Prompt rewrite': rewriteLabel(seg, modelName),
        // Mirrors the request: the switch is only false when it is EXPLICITLY off (shotSettings).
        'Synced sound': shot.generateAudio === false ? 'Off' : 'On',
    };
    if (shot.fps) s['Frame rate'] = `${shot.fps} fps`;
    const lora = shotLoraWords(shotLora(seg, useProjectStore.getState().project, effectivePick(seg)));
    if (lora) s['Style LoRA'] = lora; // the job line says the LoRA by its Bible name — or that it was not used, and why
    // Prompt strength (Card Q): only when it was SENT (set on the shot); unset = the maker's default.
    if (typeof seg.promptStrength === 'number') s['Prompt strength'] = String(seg.promptStrength);
    const prompt = (seg.prompt ?? '').trim();
    if (prompt) s.Prompt = prompt.length > 120 ? `${prompt.slice(0, 119)}…` : prompt;
    return s;
}

/** LTX-14: the Story Bible pictures that really rode to the engine — on the result (the AD's read-back) and the take. */
const sentRefs = (r: readonly SentRef[] | undefined): SentRef[] => (r ?? []).map(({ entityId, label, role }) => ({ entityId, label, role }));
function withRefs(s: TakeSettings, r: readonly SentRef[] | undefined): TakeSettings {
    return r?.length ? { ...s, 'Reference pictures': r.map((x) => `${x.label} (${x.role})`).join(', ') } : s;
}

/** LTX-7: the seed a take was made with, recorded on the take (only when one was really sent). */
export function withSeed(s: TakeSettings, seed: number | undefined): TakeSettings {
    return typeof seed === 'number' ? { ...s, Seed: String(seed) } : s;
}

/** The SOUND counterpart of `takeSettings` — a sound take remembers the sound request that made it
 *  (Card R1). The file is an audio track, so the picture's settings (resolution, frame rate,
 *  synced sound) would be lies here; this records what `runSound` actually sent. Plain words. */
export function soundSettings(seg: Segment, modelName: string, seconds: number): TakeSettings {
    const job = seg.job === 'text-to-speech' ? 'Speech' : seg.job === 'text-to-music' ? 'Music' : 'Sound effect';
    const s: TakeSettings = {
        Model: modelName || 'Unknown engine',
        Kind: job,
        Length: `${(seconds || seg.duration).toFixed(1)} s`,
    };
    if (seg.job === 'text-to-speech') {
        if (seg.voiceId) s.Voice = seg.voiceId;
        if (seg.voiceQuality) s.Quality = seg.voiceQuality;
        if (seg.voiceSpeed != null) s.Speed = `${seg.voiceSpeed}x`;
    }
    const prompt = (seg.prompt ?? '').trim();
    if (prompt) s.Prompt = prompt.length > 120 ? `${prompt.slice(0, 119)}…` : prompt;
    return s;
}

/** Enhance: one cheap text call (the same /api/enhance-shot-prompt the storyboard uses) that turns short
 *  words into a fuller cinematic prompt. Loud on failure — never silently sends the un-enhanced words. */
async function enhanceWords(words: string): Promise<string> {
    // Bridge-decoupled: the shared key bag (includes falKey/ollamaBaseUrl) is the
    // ONE source the Studio Bridge reads from — never hand-roll a per-route key list
    // here, or a fal/local-only user silently loses this tool (owner rule, t_54e861a2).
    const { getLLMKeyBag, getSelectedBrain } = await import('@/lib/llm/llm-keys-client');
    const res = await fetch('/api/enhance-shot-prompt', {
        method: 'POST', headers: await getAuthHeaders(),
        body: JSON.stringify({ draft: words, llmKeys: getLLMKeyBag(), brain: getSelectedBrain() }), // H-RT-22
    });
    const data = await res.json().catch(() => ({}));
    const out = data.enhanced as string | undefined;
    if (!res.ok || !out?.trim()) throw new Error(`Enhance couldn't rewrite the words (${data.error ?? res.status}). Turn Enhance off or try again.`);
    return out.trim();
}

/** What is wired into a shot card on the canvas (resolved by MuybridgeNodeGraph). */
export interface SegmentWired {
    /** Picture wired into the "first" port. */
    startFrame?: string;
    /** Picture into the "last" port. */
    endFrame?: string;
    /** Words from Prompt / Emotion / FX cards wired in. */
    direction?: string[];
    /** KF-3: every picture wired into the shot, in wire order — 3+ makes it a Keyframes shot.
     *  Durable MediaKeys only (never a blob: URL). Placed in time by the segment's own `keyframes`. */
    pictureKeys?: string[];
}

/** A durable MediaKey → a data URI (the only shape /api/generate-video can fetch: a resolved
 *  `blob:` URL is not reachable from the server). Undefined = the picture could not be read. */
async function keyToDataUri(key: string): Promise<string | undefined> {
    const { resolveMediaUrl } = await import('@/lib/media-url-cache');
    const url = await resolveMediaUrl(key);
    if (!url) return undefined;
    const res = await fetch(url);
    if (!res.ok) return undefined;
    const blob = await res.blob();
    return await new Promise<string>((resolve) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => resolve(undefined as unknown as string);
        r.readAsDataURL(blob);
    });
}

/** The shot's own words as sent: its "@Name" mentions resolved through lib/bible-mentions (the ONE resolver —
 *  picks by id, the AD's bare "@Sal" by name). A name that resolves to nothing rings a loud warning, never a silent drop. */
export function segmentWords(seg: Pick<Segment, 'prompt' | 'mentions'>, withLook: boolean): string {
    const text = seg.prompt.trim();
    if (!text.includes('@')) return text;
    const entities = useProjectStore.getState().project?.bibleEntities ?? [];
    const { missing } = mentionsIn(text, seg.mentions, entities);
    for (const n of missing) useToastStore.getState().showToast(missingWarning(n), 'warning');
    return mentionWords(text, seg.mentions, entities, withLook);
}

/** What a run actually did — returned to whoever pressed Make it (the card, or the AD/MCP). Loud by contract. */
/** LTX GPU tool result — what the AD's landing check reads back (clipId + take + fileSeconds). */
export type GpuToolResult =
    | { ok: true; clipId: string; take: number; engine: string; recipe: string; width?: number; height?: number; fileSeconds?: number; master?: string;
        /** What it promised before the run (gpuToolMakes) — the AD's landing check compares the saved file to it. */
        makes: GpuMakes; seed: number; readBack: GpuReadBack; masterKey?: string;
        /** Foley: `clipId` is the SOUND clip that landed under `underClipId` (the video clip it was made from). */
        sound?: boolean; underClipId?: string;
        /** LTX-11: the take it ran ON (1-based) and that take's vault key — the bytes sent were read from it. */
        sourceTake: number; sourceKey: string | null; /** LTX-11 follow-up: the take ID it was asked to run on (by id). */ sourceTakeId?: string;
        /** The settings that ran + the words that reached the model, read from the GPU's record (maker-readback). */
        madeWith?: MadeWith }
    /** wrong-output = it ran and saved, but the saved file is not what was promised (size, length, alpha, sound…). */
    | { ok: false; clipId: string; kind: 'bad-input' | 'unavailable' | 'wrong-target' | 'network' | 'engine-refused' | 'wrong-output'; error: string };

export type SentRef = { entityId: string; label: string; role: 'picture' | 'wardrobe' };
/** UPRES LADDER: what the Finish row / the AD picked — a ladder size (its setting, e.g. '4k'), or real pixels; plus
 *  the maker's container where its finish door offers one (Seedance: mp4 | mov). Absent = up to 3840 × 2160. */
export interface FinishTarget { setting?: string; w?: number; h?: number; outputFormat?: 'mp4' | 'mov';
    /** FINISH vs UPSCALE (owner GO 2026-12-08): a Kling take re-made by Kling O3 4K (Edit keeps the shot, Reference follows it). */
    kling?: 'edit' | 'reference';
    /** An LTX take re-rendered by an LTX GPU recipe at a size (Tiled Fusion 4K / 8K) — the runGpuTool door. */
    gpu?: { tool: 'tiled-4k'; outputSize: '4K' | '8K' };
    /** Upscale…: the engine the director picked (`manifestId|modelId`) — an Upscale card with it + w × h, never a run. */
    upscale?: { engine: string };
    /** SOURCE-SIZE TRUTH: the take to finish / upscale, BY ID (its vault key, checkClipTakes) — the shot's shown take
     *  is never switched to get it (owner 2026-12-08). Absent = the take the shot shows. */
    takeKey?: string }

export type SegmentRunResult =
    | { ok: true; segmentId: string; clipId: string; take: number; engine: string; /** length ON THE TIMELINE */ seconds: number; /** the made file's own length */ fileSeconds?: number; newTake: boolean;
        /** NEVER SILENT: the typed words, the words the app sent and every app rewrite (appWordsOf). */
        words?: AppWords;
        /** S25: a Storyboard shot's package — what was used / skipped, in plain words (lib/shot-video-plan planLine). */
        planWords?: string;
        /** Your GPU: the settings that ran + the words that reached the model, from the GPU's record (maker-readback). */
        madeWith?: MadeWith;
        /** REAL billed USD for this take, off the response `_usage` (never an estimate). null/absent = the server did not report one. */
        costUsd?: number | null;
        /** Wall-clock the provider call took (ms), off `_usage`. null/absent when absent. */
        latencyMs?: number | null;
        /** VIDEO-GRID: the grid cell that ran ("manifest|model"), its quoted price and the exact send — the guard
         *  test and the AD's receipt compare these with the pay card. */
        cell?: string; quotedUsd?: number | null; sent?: { seconds: number; resolution?: string; aspect: string; fps?: number };
        /** LTX-14: the Story Bible pictures that REALLY rode to the engine (by entity id), in send order. */
        refs?: SentRef[];
        /** OR-8: the engine's spec says it makes sound and the shot's sound was not Off — the AD's after-check expects it. */
        expectSound?: boolean }
    /** Lost-clip fix (t_f88a92d1): the provider job is still running (already billed) — not a
     *  failure. The segment's `pendingJob` was persisted; resume lands the clip later. */
    | { ok: true; segmentId: string; pending: true; message: string }
    /** M-4K (2026-11-08): "Make it 4K" on a NON-LTX shot adds an Upscale card wired to the shot's
     *  clip, pre-set to 3840×2160 with the best proven engine the director's keys can run — it does
     *  NOT run or bill anything; the director presses the card's own Make it. */
    | { ok: true; segmentId: string; cardAdded: true; cardId: string; engine: string; message: string }
    | { ok: false; segmentId: string; error: string; /** typed when the engine knows the kind (DFR: bad-params / tool-unavailable …) */ errorKind?: DfrError['kind'] };

/** DFR (Fidelity) on your GPU — reached only through `run` (the card's Make it AND the AD's generateVideo).
 *  Start → poll every 15 s (phase on the card) → download through the gate → putMediaToBin + MediaKey (keepResult,
 *  never a blob/gate URL saved) → the SAVED file read back (W×H, frames, fps, sound — dfrResultProblems) → Usage
 *  "your GPU time" with the GPU's measured seconds. Refusals / failures throw a typed DfrError (loud, never green). */
async function runDfrShot(cell: VideoCell, prompt: string, frame: Blob | null, seed: number | undefined,
    onStatus: (line: string) => void, onPhase?: (phase: string) => void): Promise<AnimateResult> {
    const url = comfyUrl(), d = cell.send.dfr, width = cell.send.width, height = cell.send.height;
    if (!url) throw new DfrError('tool-unavailable', 'no Cloud GPU is connected (Settings → Cloud GPU) — nothing was started');
    if (!d || !width || !height) throw new DfrError('bad-params', 'the engine decider gave no Fidelity size/frames — nothing was started');
    const t0 = Date.now();
    const usage = (success: boolean, gpuSeconds?: number) => void import('@/lib/fetchAI').then((m) => m.recordUsageFromResponse({ _usage: {
        channel: 'video', task: 'gpu-dfr', provider: 'comfyui',
        model: `your GPU time · LTX 2.5 Fidelity (DFR)${gpuSeconds !== undefined ? ` · ${gpuSeconds} s measured on the GPU` : ''}`,
        estimatedCost: 0, latencyMs: Date.now() - t0, success } }, { size: sizeKey({ width, height, seconds: cell.send.seconds }) }));
    try {
        const out = await runDfr({ url, token: comfyToken(), picture: frame, onStatus, onPhase,
            body: { prompt, width, height, frames: d.frames, temporal: d.temporal, spatial: d.spatial, fps: 24, ...(seed !== undefined ? { seed } : {}) } });
        const saved = await keepResult(out.blob, 'video', `${cell.words} — ${prompt.slice(0, 40)}`);
        const key = liveMediaKeyFor(saved, undefined, '', undefined);
        const blob = key ? await (await import('@/lib/media-store')).getMedia(key) : null;
        const problems = dfrResultProblems(blob ? new Uint8Array(await blob.arrayBuffer()) : null, { width, height, frames: d.frames, temporal: d.temporal });
        if (problems.length) {
            throw new DfrError('output-invalid', `the GPU finished (job ${out.jobId}), but the saved file is wrong — ${problems.join('; ')}. It is in your media, not on the shot.`);
        }
        usage(true, out.elapsedS);
        return { url: saved, provider: 'comfyui', duration: cell.send.seconds, costUsd: 0, latencyMs: Date.now() - t0 };
    } catch (e) {
        usage(false);
        throw e;
    }
}

/** Lost-clip fix (t_f88a92d1) in-flight guard: one resume poll per segment at a time, across
 *  overlapping sweep ticks (mount sweep + the 15 s interval) — never a duplicate land/double-bill. */
const resumeInFlight = new Set<string>();

/** Pure (tested): what a `/api/studio-bridge` `mode:'poll'` response means for a resume.
 *  `ok`/`status` are the HTTP response; `data` is its parsed body (same shape `pollAsyncJob`
 *  returns — `outputUrl`/`outputBase64`/`cdnUrl`, or `{done:false}`, or a failure body with
 *  `friendly`/`error`). Never throws — a caller always gets one of the three outcomes. */
export type PollOutcome =
    | { kind: 'pending' }
    | { kind: 'failed'; message: string }
    | { kind: 'done'; url: string; madeWith?: MadeWith; makerDraft?: unknown };

export function parsePollResult(ok: boolean, status: number, data: Record<string, unknown> | null | undefined): PollOutcome {
    if (ok && data?.done === false) return { kind: 'pending' };
    if (!ok) {
        // route()'s own catch maps a real failure through toFriendlyError before responding —
        // that IS the maker's own reason here, loud, never "check your dashboard".
        return { kind: 'failed', message: String((data?.friendly as string) || (data?.error as string) || `HTTP ${status}`) };
    }
    const url = data?.outputBase64
        ? `data:video/mp4;base64,${data.outputBase64 as string}`
        : ((data?.cdnUrl as string) || (data?.outputUrl as string) || '');
    if (!url) return { kind: 'failed', message: 'The maker reported done but sent no video.' };
    // A resumed GPU take keeps its read-back (the Bridge poll read /history: metadata.madeWith) — never dropped.
    const madeWith = (data?.metadata as { madeWith?: MadeWith } | undefined)?.madeWith;
    // UPRES LADDER: a resumed maker draft keeps its finish fact too (draft_id / draft_cache) — never dropped.
    const makerDraft = (data?.metadata as { makerDraft?: unknown } | undefined)?.makerDraft;
    return { kind: 'done', url, ...(madeWith ? { madeWith } : {}), ...(makerDraft ? { makerDraft } : {}) };
}

/** Pure (tested): may a resume tick land its result onto this segment right now? False once
 *  another tick already landed/cleared this exact job (pendingJob gone or a DIFFERENT job started
 *  since) — the ONE guard that makes landing exactly-once safe against overlapping sweep ticks. */
export function shouldLandResume(seg: Segment | undefined, jobId: string): boolean {
    return !!(seg?.pendingJob && seg.pendingJob.jobId === jobId);
}

/** Pure (tested): the plain-words engine name a pending job's toasts/take-Settings should
 *  speak — NEVER a code id (manifestId). `engineName` (the maker's own name, `provider.name`)
 *  wins; an older saved job with no `engineName` falls back to `modelId`; a job with neither
 *  (shouldn't happen, but never crash) says 'The model'. */
export function pendingEngineName(pj: { engineName?: string; modelId?: string } | null | undefined): string {
    return pj?.engineName || pj?.modelId || 'The model';
}

/**
 * SOUND-GRID: the exact request a sound shot's Make it sends. THE one decider (studio-bridge/sound-cell.ts) picks the
 * cell from the shot's own pick (empty = best available) and the amount this run really sends — the SAME question the
 * AD's pay card asks (ad-sound-cell). The server re-decides and runs exactly `cellId`, or refuses loudly. Throws the
 * decider's refusal (nothing sent). Exported so the money guard checks the real send (money-grid-guards.test.ts).
 */
export async function soundShotRequest(seg: Pick<Segment, 'job' | 'modelPick' | 'duration' | 'voiceId' | 'voiceSpeed' | 'voiceStability'>, text: string, pin?: string) {
    const { soundCell, soundJobOf } = await import('@/lib/studio-bridge/sound-cell');
    const { browserTruthContextNow } = await import('@/lib/studio-bridge/browser-truth');
    const job = soundJobOf(seg.job);
    if (!job || job === 'lipsync' || job === 'speech-to-speech') throw new Error('That kind of sound shot is not connected yet.');
    // GRID-GAPS #5: `pin` = the cell the AD's pay card priced (the yes) — decided as that exact cell, never re-picked.
    const cell = soundCell(job, pin || seg.modelPick, job === 'voice' ? { characters: text.length } : { seconds: seg.duration }, await browserTruthContextNow());
    if ('error' in cell) throw new Error(cell.error);
    const route = job === 'voice' ? '/api/route-voice' : job === 'music' ? '/api/route-music' : '/api/route-sfx';
    const body = job === 'voice'
        ? { capability: 'text-to-speech', text, task: 'segment-voice', cellId: cell.cellId,
            // Properties → Voice (2026-10-18): the shot's voice settings. (The old OpenAI "quality" knob is not sent:
            // the cell IS the model — TTS-1 — and its price; sending tts-1-hd would run an unpriced model.)
            ...(seg.voiceId && { voiceId: seg.voiceId }), ...(seg.voiceSpeed != null && { speed: seg.voiceSpeed }),
            ...(seg.voiceStability != null && { stability: seg.voiceStability }) }
        : job === 'music'
            ? { capability: 'text-to-music', prompt: text, durationSec: cell.send.seconds, instrumental: true, task: 'segment-music', cellId: cell.cellId }
            : { capability: 'text-to-sfx', prompt: text, durationSec: cell.send.seconds, task: 'segment-sfx', cellId: cell.cellId };
    return { cell, route, body };
}

export function useSegmentRunner() {
    const actions = useEditorActions();
    const getState = useEditorGetState();
    const setNoHistory = useEditorStoreSetStateWithoutHistory(); // SOURCE-SIZE TRUTH: a take's measured pixels are a fact (no undo step)

    /* Voice / music / sound effect → a sound clip on the segment's audio track (the same Studio
       Bridge routes the rest of the app uses; the user's own keys). */
    /** S3-4: the clip a new take of this shot lands on (by clip id, else the clip it lost — never a second clip stacked
     *  on its spot). A re-found clip is written back as the shot's clipId. */
    const landingClip = (seg: Segment, tl: NonNullable<ReturnType<typeof selectActiveTimeline>>) => {
        const id = shotClipOf(seg, tl.clips, useSegments.getState().segments, tl.id);
        return id ? tl.clips.find(c => c.id === id) : undefined;
    };

    /** StoryTown 2026-10-22 (Card M): the NEW TAKE brings its own sound. The take's file is what the timeline shows. An
     *  already-linked sound clip FOLLOWS the picture (takeIndex moves to the new take, or it is muted when this take
     *  carries no sound — never deleted). No linked sound clip yet and the file HAS sound → lay one through the same ONE
     *  door the first take uses. Shared by run() and landSavedTake (S3-4: the resumed take skipped it). */
    const soundFollowsTake = async (clipId: string, assetId: string, url: string): Promise<void> => {
        const sound = shouldPlaceSound(await fileHasSound(url));
        const clipsNow = selectClips(getState()) || [];
        const clipNow = clipsNow.find(c => c.id === clipId);
        const linkedSoundClips = (clipNow?.linkedClipIds ?? [])
            .map(id => clipsNow.find(c => c.id === id))
            .filter((c): c is NonNullable<typeof c> => c?.type === 'audio');
        if (linkedSoundClips.length > 0) {
            const n = selectAssets(getState()).find(a => a.id === assetId)?.takes?.length;
            const takeIdx = n ? n - 1 : undefined;
            for (const snd of linkedSoundClips) {
                actions.updateClip(snd.id, { muted: sound ? false : true, ...(sound && takeIdx !== undefined ? { takeIndex: takeIdx } : {}) });
            }
        } else if (sound) {
            actions.addLinkedSoundClip(clipId);
        }
    };

    const runSound = useCallback(async (segmentId: string, wired: SegmentWired, pin?: string): Promise<SegmentRunResult> => {
        const segs = useSegments.getState();
        const seg = segs.segments.find(s => s.id === segmentId);
        if (!seg) return { ok: false, segmentId, error: 'That shot is gone.' };
        // "@Sal" → the Story Bible entry's current name (by id — lib/bible-mentions; spoken words get no look added)
        const text = [segmentWords(seg, false), ...(wired.direction ?? [])].filter(Boolean).join('. ');
        if (!text) { const m = seg.job === 'text-to-speech' ? 'Type the words to be spoken first.' : 'Describe the sound first.'; useToastStore.getState().showToast(m, 'warning'); return { ok: false, segmentId, error: m }; }
        segs.update(seg.id, { status: 'generating', error: undefined });
        shotJobStart(seg.id, { engine: 'the sound engine', kind: 'sound' });
        let soundSent = false;
        try {
            const { cell, route, body } = await soundShotRequest(seg, text, pin);
            shotJobReport(seg.id, { engine: cell.words });
            soundSent = true;
            const { assertRanSoundCell } = await import('@/lib/studio-bridge/sound-cell');
            // Maker settings on your GPU (owner rule 2026-11-14): the shot's choices for the cell's recipe go with the run.
            const soundRecipe = cell.send.local ? cell.cellId.split('|')[1] : null;
            const makerSettings = soundRecipe ? choicesFor({ shotId: seg.id }, soundRecipe) : undefined;
            const res = await fetch(route, { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ ...body, ...(makerSettings ? { makerSettings } : {}), providerKeys: getProviderConfig() }) });
            const data = await res.json().catch(() => ({})) as { audioUrl?: string; provider?: string; error?: string; cellId?: string; madeWith?: MadeWith };
            // The take's record: what REALLY ran on the GPU (settings + the words the encoder read), or the words sent.
            const soundWords: AppWords = { typed: text, sent: text, rewrites: [] };
            const soundRecord = (len: number) => ({ ...soundSettings(seg, data.provider ?? 'sound', len), ...madeWithRows(data.madeWith, soundWords) });
            try { (await import('@/lib/fetchAI')).recordUsageFromResponse(data); } catch { /* ledger is best-effort */ }
            if (!res.ok || !data.audioUrl) throw new Error(data.error || `${cell.words} sent no sound back.`);
            assertRanSoundCell(cell, data);
            shotJobSaving(seg.id);
            const raw = data.audioUrl;
            const fetchUrl = raw.startsWith('http') ? `/api/proxy-media?url=${encodeURIComponent(raw)}` : raw;
            const blob = await fetchResult(fetchUrl, raw).then(r => { if (!r.ok) throw new Error(`The sound was made but couldn’t be downloaded (HTTP ${r.status}).`); return r.blob(); });
            const url = await keepResult(blob, 'audio', `${data.provider ?? 'sound'} — ${text.slice(0, 40)}`);
            // MUYB-E4: measure the sound from the blob we already have, never a <video> probe — a
            // hidden/background tab never fires `loadedmetadata`, which left the shot stuck on
            // "generating" forever. `decodeAudioData` on the in-memory blob resolves immediately
            // regardless of tab visibility. Fall back to the (now time-boxed) `probeMedia`, then
            // the segment's own duration, so the shot NEVER stays stuck.
            let len = seg.duration;
            try {
                const ctx = new AudioContext();
                try {
                    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
                    len = buf.duration;
                } finally {
                    void ctx.close();
                }
            } catch {
                len = (await probeMedia(url, 'video')).duration ?? seg.duration;
            }

            const tl = selectActiveTimeline(getState());
            if (!tl || tl.id !== seg.timelineId) throw new Error('Open the timeline this segment belongs to, then try again.');
            const trackIndex = tl.tracks.findIndex(t => t.id === seg.trackId);
            if (trackIndex < 0) throw new Error('The sound track this segment was on is gone.');
            const existing = landingClip(seg, tl);
            if (existing?.assetId) {
                const asset = selectAssets(getState()).find(a => a.id === existing.assetId);
                if (asset) pinAssetPath(asset.id, asset.path);
                actions.applyGeneratedTake(existing.assetId, { path: url, duration: len, createdAt: Date.now(), settings: soundRecord(len) }, { modelName: data.provider ?? cell.words, size: NO_PIXELS }, existing.id);
                // Loud (H-RUN-110): the take must really be on the clip's asset — never "New take" over a dropped one.
                const landed = selectAssets(getState()).find(a => a.id === existing.assetId);
                if (landed?.path !== url) throw new Error('The new sound was made and saved, but it could not be put on its clip. Try again.');
                segs.update(seg.id, { clipId: existing.id, status: 'done' });
                shotJobDone(seg.id);
                useToastStore.getState().showToast(`New take of the sound (${data.provider ?? 'sound'}).`, 'success');
                const takes = landed.takes?.length ?? 1;
                return { ok: true, segmentId, clipId: existing.id, take: takes, engine: data.provider ?? 'sound', seconds: len, newTake: true, ...(data.madeWith ? { madeWith: data.madeWith } : {}) };
            }
            const asset: Asset = {
                id: `seg-asset-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                type: 'audio', path: url, prompt: text, resolution: '', duration: len, createdAt: Date.now(),
                takes: [{ path: url, duration: len, createdAt: Date.now(), settings: soundRecord(len) }], activeTakeIndex: 0,
            };
            // H-RUN-109: the asset joins the editor's assets (like a video take via insertGeneratedGapAsset) so the
            // saver stores its vault key and a later take lands on it — a clip-only copy was saved as its blob: URL.
            actions.addAssetToEditor(asset);
            actions.insertAssetsToTimeline({ assets: [asset], trackIndex, startTime: seg.start });
            const clip = selectActiveTimeline(getState())?.clips.find(c => c.assetId === asset.id);
            if (!clip) throw new Error('The sound was made but could not be placed on the timeline.');
            segs.update(seg.id, { clipId: clip.id, status: 'done', duration: clip.duration });
            shotJobDone(seg.id);
            useToastStore.getState().showToast(`Sound made with ${data.provider ?? 'your key'}.`, 'success');
            return { ok: true, segmentId, clipId: clip.id, take: 1, engine: data.provider ?? 'sound', seconds: clip.duration, newTake: false, ...(data.madeWith ? { madeWith: data.madeWith } : {}) };
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            useSegments.getState().update(seg.id, { status: 'failed', error: msg });
            shotJobFail(seg.id, msg, soundSent ? 'unknown' : 'no');
            useToastStore.getState().showToast(msg, 'error');
            return { ok: false, segmentId, error: msg };
        }
    }, [actions, getState]);

    const run = useCallback(async (segmentId: string, wired: SegmentWired = {}, pin?: string): Promise<SegmentRunResult> => {
        // LENGTH LOCK: a shot outside its engine's lengths is SET to the nearest one now, said out loud — the length
        // sent, billed and shown on the timeline are then the same number.
        lockShotLength(segmentId);
        const segs = useSegments.getState();
        const saved = segs.segments.find(s => s.id === segmentId);
        if (!saved) return { ok: false, segmentId, error: 'That shot is gone.' };
        // Job 4: Story Bible / camera cables into this card, read NOW (canvas-cables applyCables) — they become the SAME
        // words + @mention links the @ list makes, so the words, the reference pictures and the plan below read ONE list.
        // Only the run sees them; the shot's saved words are never changed.
        const withCables = segmentWithCables(saved);
        for (const w of withCables.warnings) useToastStore.getState().showToast(w, 'warning');
        let seg = withCables.seg;
        const showToast = useToastStore.getState().showToast;
        // every early stop is shown AND returned (the AD gets the same words the director sees)
        const stop = (m: string): SegmentRunResult => { showToast(m, 'warning'); return { ok: false, segmentId, error: m }; };
        const toast = showToast;
        // REFERENCE PICTURES (owner 2026-11-13): a wired Story Bible card with no picture is NEVER sent — refused here,
        // before any call (card, AD and Make box all run through this door).
        if (withCables.refused) return stop(withCables.refused);
        if (isSoundJob(seg.job)) return runSound(seg.id, wired, pin);
        // Lost-clip fix (t_f88a92d1): a take for this shot is already running (already billed)
        // and hasn't landed yet — ask before paying for a SECOND take on top of it.
        if (seg.pendingJob) {
            const ok = await askConfirm({
                message: `${seg.pendingJob.message} Make another paid take of this shot anyway?`,
                okLabel: 'Make it anyway',
            });
            if (!ok) return { ok: false, segmentId, error: 'Cancelled — a take for this shot is still being made.' };
        }
        // A paid take is waiting to be saved — ask before paying for another one.
        if (seg.unsavedTake) {
            const ok = await askConfirm({
                message: `${seg.unsavedTake.engineName} already made a take of this shot that isn\u2019t saved yet (use \u201cTry saving again\u201d \u2014 free). Make another paid take anyway?`,
                okLabel: 'Make it anyway',
            });
            if (!ok) return { ok: false, segmentId, error: 'Cancelled — a made take is waiting to be saved (Try saving again).' };
        }
        // S25 (owner option A): a shot that makes a Storyboard shot runs its PACKAGE (lib/shot-video-plan): the plan picks
        // the mode on the shot's model and what rides; anything SKIPPED is asked once (every approval mode) BEFORE any
        // send; a missing first frame is a plain stop. What is sent below is read ONLY from the plan's uses (pkgReq).
        const ownWords = [segmentWords(seg, true), ...(wired.direction ?? []).map(d => d.trim()).filter(Boolean)].filter(Boolean).join('. ');
        const planPick = effectivePick(seg);
        const plan = segmentVideoPlan(seg, planPick, ownWords);
        let pkgReq: ShotVideoRequest | undefined;
        if (plan) {
            const gate = await acceptPlan(plan, seg.packageAccepted, (message) => askConfirm({ message, okLabel: 'Make it anyway' }));
            if (!gate.ok) return stop(gate.error);
            if (gate.accepted) segs.update(seg.id, { packageAccepted: gate.accepted });
            pkgReq = videoRequestOfPlan(plan);
            // The run's own copy only (never written: the card keeps the director's job; the take records what ran). The
            // model is pinned to the one the plan was made for, so the cell can't be another engine for the new mode.
            seg = { ...seg, job: pkgReq.job, ...(planPick ? { modelPick: planPick } : {}) };
        }
        // Shot plan Step 9 (decision 3): the Storyboard shot's open warnings, then "Go ahead anyway" (the AD's approved card counts).
        const rowId = segmentShotRowId(seg, useProjectStore.getState().project?.shotRows ?? []);
        if (rowId) {
            const { goAheadAnyway } = await import('@/components/coverage/shot-findings-now');
            if (!(await goAheadAnyway([rowId], 'video'))) return stop('Not made: you chose not to go ahead with the open warnings. Nothing was sent.');
        }
        // KF-3: 3+ pictures on one shot is a Keyframes shot — its own job (FLUX 3 Max / FLUX 3).
        const isKeyframes = seg.job === 'keyframes';
        if (!isKeyframes && seg.job !== 'text-to-video' && seg.job !== 'image-to-video' && seg.job !== 'audio-to-video' && seg.job !== 'first-last-frame') {
            return stop(seg.job === 'video-to-video'
                ? 'A video-to-video shot is not made from the shot card yet — it is made from its source CLIP: right-click the clip → Union Control / Reimagine (your GPU) (the AD: runGpuTool union-control / gpu-reimagine on that clip). The result lands as a new take on that clip.'
                : 'That kind of shot is not connected yet.');
        }
        // KF-3b: the length we SEND is the job's own length rule, not whatever the box measures right
        // now. A keyframes shot is 5–20 s (fal validates its frame_index against the explicit
        // duration), and the keyframe times below are placed over this same number, so the shot is
        // rendered at the length its pictures were laid out for. `seg.duration` is written to match so
        // the card, the panel and the take all agree afterwards.
        const runSeconds = canonicalLength(seg.job, seg.duration);
        // A Keyframes shot is at least 3 pictures pinned to times. Prefer the director's own placing
        // (seg.keyframes); fall back to an even spread over whatever the canvas wired (KF-3).
        let keyframesPayload: { image_url: string; frame_index: number }[] | undefined;
        if (isKeyframes) {
            const wireKeys = (wired.pictureKeys ?? []).filter(Boolean);
            const placed = (seg.keyframes ?? []).length >= 3
                ? seg.keyframes!
                : keyframesFromWires(wireKeys, seg.keyframes, runSeconds);
            const frames = keyframesToFrames(placed, runSeconds);
            if (frames.length < 3) return stop('This shot needs at least three pictures (wire three in, or put them in Properties).');
            const resolved = await Promise.all(frames.map(async f => ({ key: f.key, frameIndex: f.frameIndex, uri: await keyToDataUri(f.key) })));
            const missing = resolved.filter(r => !r.uri);
            if (missing.length) return stop(`Could not read ${missing.length === 1 ? 'a picture' : `${missing.length} pictures`} wired into this shot. Wire ${missing.length === 1 ? 'it' : 'them'} again and try.`);
            keyframesPayload = resolved.map(r => ({ image_url: r.uri!, frame_index: r.frameIndex }));
        }
        // Direction wired in on the canvas (Prompt / Emotion / FX cards) joins the card's own words.
        // "@Sal" → Sal's current name + look + wardrobe (by id — lib/bible-mentions), ALWAYS in words. Where the
        // engine takes reference pictures (shotReferencePlan, below) Sal's picture + wardrobe picture ride too;
        // SegmentCard's box under the prompt says which, before Make it.
        const prompt = pkgReq ? pkgReq.words : ownWords;
        if (!prompt) return stop('Say what happens in this segment first.');
        // A picture set in Properties (Bin pick / drag) wins over a canvas wire (2026-10-18)
        if (seg.firstKey || seg.lastKey) {
            const { resolveMediaUrl } = await import('@/lib/media-url-cache');
            if (seg.firstKey) { const u = await resolveMediaUrl(seg.firstKey); if (u) wired = { ...wired, startFrame: u }; }
            if (seg.lastKey) { const u = await resolveMediaUrl(seg.lastKey); if (u) wired = { ...wired, endFrame: u }; }
        }
        // S25: the first frame is the plan's (the shot's selected picture) or none at all (Ingredients).
        if (pkgReq) {
            const u = pkgReq.firstKey ? await resolveMediaUrl(pkgReq.firstKey) : undefined;
            if (pkgReq.firstKey && !u) return stop("The shot's picture is no longer in the media vault — make or pick it again on the Storyboard. Nothing was sent.");
            wired = { ...wired, startFrame: u ?? undefined };
        }
        // VIDEO-J2: a package shot's first frame is the plan's to decide (Ingredients on a references-only door names its
        // no-frame mode image-to-video — MiniMax H3 Max Reference); only a hand-made shot needs a wired start here.
        if (!pkgReq && (seg.job === 'image-to-video' || seg.job === 'first-last-frame') && !wired.startFrame && !seg.source.assetId) {
            return stop('Wire a picture into this shot first (its start frame).');
        }
        if (seg.job === 'first-last-frame' && !wired.endFrame) return stop('Wire a second picture into this shot (its last frame).');


        // VIDEO REFS: the Story Bible pictures the words name — ONE function (mentionReferenceImages, the same
        // the picture tools use: picture first, then the wardrobe picture). Only read + sent when the engine
        // takes them; more than it holds → the first N go and the toast says so (never a silent drop).
        let referenceImages: Array<{ label: string; dataUrl: string; entityId: string; role: 'picture' | 'wardrobe' }> | undefined;
        // The pictures go through ANOTHER door of the same model (MiniMax H3 Max → Reference): the video decider
        // (videoCell → shotRunDoor) prices and sends THAT door, its lengths decide the length sent.
        const names = pkgReq ? pkgReq.refs.map(r => r.label) : seg.prompt.includes('@')
            ? mentionsIn(seg.prompt, seg.mentions, useProjectStore.getState().project?.bibleEntities ?? []).found.map(f => f.entity.name)
            : [];
        // VIDEO-GRID: THE video decider — the SAME cell + send the AD card and the shot card priced. A named engine
        // runs or stops loudly (never best available, never the hand catalog); `pin` = the cell the director's
        // card showed — a run that would now be another cell stops before anything is spent.
        const cell = await videoCell({ job: seg.job, want: seg.modelPick, seconds: runSeconds, resolution: seg.size ?? seg.resolution, ...(seg.makerDraft ? { draft: true } : {}),
            aspect: seg.aspect || useOutputAspect.getState().aspect || '16:9', fps: seg.fps, names, startPicture: pkgReq ? !!pkgReq.firstKey : resolveFrameSource(wired, seg) !== null,
            startPictureSize: startPictureSize(pkgReq ? pkgReq.firstKey : shotStartKey(seg)), ...(plan?.startFrom ? { startFrom: plan.startFrom } : {}), ...(seg.dfrSpatial ? { spatial: seg.dfrSpatial } : {}), shotId: seg.id });
        if ('error' in cell) return stop(cell.error);
        if (pin && pin !== cell.pick) return stop(`The card you approved showed ${pin}, but this shot would now run ${cell.words} (${cell.pick}). Nothing was spent — ask again for a fresh card.`);
        // owner GO 2026-11-14: the mode's REAL limits (maker's docs) are said before any spend — never a refused paid call.
        {
            const lim = modeLimitProblems(findMenuModel(cell.pick), seg.job, shotInputsOf(seg, inputFactsOf(seg, { wiredStart: wired.startFrame, wiredEnd: wired.endFrame })), shotSendPlan(seg).audio === 'linked' ? { audio: runSeconds } : {});
            if (lim.length) return stop(`${lim.join('. ')}. Nothing was spent.`);
        }
        if (pkgReq?.refs.length) {
            // S25: exactly the plan's reference pictures (already fitted to this engine's room by the plan).
            const { imageUrlToDataUrlForApi } = await import('@/lib/image-utils');
            const out: NonNullable<typeof referenceImages> = [];
            for (const r of pkgReq.refs) {
                const u = await resolveMediaUrl(r.key);
                if (!u) return stop(`${r.label[0].toUpperCase()}${r.label.slice(1)} is no longer in the media vault. Nothing was sent.`);
                out.push({ label: r.label, dataUrl: await imageUrlToDataUrlForApi(u, 1536), entityId: r.id ?? '', role: 'picture' });
            }
            referenceImages = out;
        } else if (names.length && !pkgReq) {
            if (shotReferencePlan(seg, names, 0, cell.pick).takes) {
                const m = await mentionReferenceImages(seg.prompt, seg.mentions);
                for (const w of m.warnings) showToast(w, 'warning');
                const plan = shotReferencePlan(seg, names, m.refs.length, cell.pick);
                if (m.refs.length > plan.max) showToast(plan.line, 'warning');
                const sent = m.refs.slice(0, plan.max);
                if (sent.length) referenceImages = sent.map(({ label, dataUrl, entityId, role }) => ({ label, dataUrl, entityId, role }));
            }
        }

        // Write the clamped length to the shot so the card, the panel and the take all agree.
        if (runSeconds !== seg.duration) segs.update(seg.id, { duration: runSeconds });
        const startedAt = Date.now();
        segs.update(seg.id, { status: 'generating', error: undefined, running: { engine: cell.words, startedAt } });
        shotJobStart(seg.id, { engine: cell.words, startedAt, estimate: isDfrModel(cell.modelId) ? { channel: 'video', task: 'gpu-dfr', size: sizeKey({ ...cell.send }) }
            : { channel: 'video', ...(cell.modelId ? { model: cell.modelId } : {}), size: sizeKey({ ...cell.send }) } });
        // R1d (GPU smoke: the AD said 1280×512, the file was 2560×1088): the Started line says what THIS send makes.
        const makesPx = cell.send.width && cell.send.height ? `${cell.send.width}×${cell.send.height}` : cell.sizeText;
        if (makesPx) shotJobReport(seg.id, { makes: `${makesPx} · ${cell.send.seconds.toFixed(1)} s` });
        // RUN-TIME MEMORY (item 16): this run's recipe + size → its usual time; its finish teaches the next one.
        if (cell.local && !isDfrModel(cell.modelId) && comfyUrl()) gpuJobRun(shotJobId(seg.id), { recipe: cell.modelId, width: cell.send.width, height: cell.send.height, seconds: cell.send.seconds });
        if (cell.local && !isDfrModel(cell.modelId) && comfyUrl()) void import('@/lib/job-status/comfy-watch').then((m) => m.watchComfyJob(shotJobId(seg.id), comfyUrl()!, comfyToken(), false));
        let sentToMaker = false;
        try {
            const cap = clipCapabilityForJob(seg.job);
            // The send is the decider's: its door, its exact seconds (durations = [the one length decided]).
            const provider: VideoProviderInfo = { id: cell.bridgeId, name: cell.words, desc: '', capabilities: [cap], available: true, durations: [cell.send.seconds] };

            const st0 = getState();
            // Source: the slice of sound under the segment, and/or the picture it starts from
            let audio: { blob: Blob; seconds: number } | null = null;
            let frame: Blob | null = null;
            const send: ShotSendPlan = pkgReq ? { audio: pkgReq.audioKey ?? null, video: null, refs: [] } : shotSendPlan(seg);
            if (send.audio && send.audio !== 'linked') {
                // A sound given in Properties / by the AD (a durable MediaKey) — the shot's own length of it.
                const url = await resolveMediaUrl(send.audio);
                if (!url) throw new Error('The sound given to this shot is no longer in the media vault.');
                const wav = await sliceAudioToWav(url, 0, runSeconds);
                audio = { blob: wav, seconds: await wavActualDuration(wav) };
            }
            if (send.audio === 'linked') {
                const srcClip = seg.source.clipId ? selectClips(st0).find(c => c.id === seg.source.clipId) : undefined;
                const srcAsset = srcClip?.assetId ? selectAssets(st0).find(a => a.id === srcClip.assetId) : undefined;
                const path = srcAsset ? (srcAsset.takes?.[srcAsset.activeTakeIndex ?? 0]?.path ?? srcAsset.path) : '';
                if (!path) throw new Error('The sound this segment was made from is no longer on the timeline.');
                // NO take length, NO extra footage (owner, v1.98): the slice IS the shot's own
                // length. Whatever length the user set is the length we ask the model for.
                const wav = await sliceAudioToWav(pathToFileUrl(path), seg.source.sourceIn ?? 0, runSeconds);
                // Decode the actual sliced length (the last shot may clamp at the sound's end)
                audio = { blob: wav, seconds: await wavActualDuration(wav) };
            }
            // A shot's START PICTURE — one election for every picture-carrying job, audio-to-video
            // included: a shot made FOR a sound still starts from the storyboard picture (fal's
            // audio-to-video takes image_url as its optional first frame). Before this the sound
            // branch skipped the picture entirely, so the endpoint got sound + words but not the
            // frame (2026-10-19). resolveFrameSource is shared + unit-tested.
            // The reference / video mode takes no first frame (it is shown unused) — never sent as one.
            const frameSource = seg.job === 'video-to-video' ? null : pkgReq ? (pkgReq.firstKey ? 'wired-start' as const : null) : resolveFrameSource(wired, seg);
            if (frameSource === 'wired-start') {
                frame = await captureFrame(wired.startFrame!, 0, 'image');
            } else if (frameSource === 'source-asset') {
                const pic = selectAssets(st0).find(a => a.id === seg.source.assetId);
                if (!pic) throw new Error('The picture this segment starts from is gone.');
                frame = await captureFrame(pathToFileUrl(pic.path), 0, 'image');
            }

            const endFrame = seg.job === 'first-last-frame' && wired.endFrame ? await captureFrame(wired.endFrame, 0, 'image') : null;
            // Every Properties setting travels with the shot (2026-10-18 — before this only words, pictures,
            // length and engine were sent). Unset format = the film's own (Format & Look in the header).
            // A project LoRA not on the GPU yet is installed first, or the run STOPS with the plain line (never silently without it).
            // The engine that really runs is the cell's (cell.local = your GPU), so the LoRA is resolved for THAT recipe.
            const lora = cell.local ? await readyShotLora(seg, `comfyui|${cell.modelId}`) : null;
            const shot = { ...shotSettings(seg), ...(cell.send.draft ? { makerDraft: true } : {}), styleLora: lora?.sends ? lora.file : undefined, styleLoraStrength: lora?.sends ? lora.strength : undefined, modelId: cell.modelId, resolution: cell.send.resolution, aspect: cell.send.aspect, fps: cell.send.fps,
                ...(cell.send.width && cell.send.height ? { width: cell.send.width, height: cell.send.height } : {}) };
            // LTX-7: a take on your GPU = a NEW random seed unless the shot pins one (the recipe's own seed repeated → identical takes).
            if (cell.local) shot.seed = takeSeed(shot.seed);
            const finalPrompt = seg.enhancePrompt ? await enhanceWords(prompt) : prompt;
            // Beat-sync: the beat-driven-motion line, ONLY on a shot linked to its music by id (withBeatLine, G2).
            const syncedPrompt = withBeatLine(seg, finalPrompt);
            // NEVER SILENT (owner 2026-11-14): every way the APP changed the words is named on the take + to the AD.
            const words = appWordsOf(seg, prompt, syncedPrompt);
            // Your GPU: the shot's maker-setting choices for the recipe it runs (maker-choices; absent = the maker's default).
            const makerSettings = cell.local ? choicesFor({ shotId: seg.id }, cell.modelId) : undefined;
            // DFR (Fidelity): the pod's own door, not a recipe — the SAME `run` for the card's Make it and the AD's generateVideo.
            // VIDEO-J2 (owner 2026-11-17): First frame and Ingredients are two tools — a send carrying both is refused loudly.
            assertOneTool({ firstKey: !!frame, refs: referenceImages });
            // previs-4-card: a Previs card cabled in = the shot's MOVEMENT. Lit (the model's manifest reads a movement video,
            // the length + shape fit — previs-card movementRow, the card's own line) → the PICKED take's file rides as the
            // shot's video (the reference door, as shotRefSend), the first / last frame + Bible pictures as its reference
            // pictures. Greyed → not sent, the cable kept (the card already shows why).
            // previs-5-true-price: the Movement is the CELL's (videoCell read it for this pick + shape and priced its send) —
            // the run rides exactly what the card / the AD pay card priced, never a second reading.
            const mv = cell.movement;
            if (mv?.gone) showToast(mv.gone, 'warning');
            const ride = mv?.row?.lit ? await movementRide(mv.row, { frame, endFrame, refs: referenceImages?.map(r => r.dataUrl) }, getMedia) : null;
            if (ride && mv?.row) showToast(`${mv.row.name} rides as the movement — ${mv.row.model} reads it; the frames and Bible pictures go as its reference pictures.`, 'info');
            // decision 5: one look at the picture before a PAID video that starts from it; its answer is shown first and never blocks
            if (rowId && frame && !cell.local && (!pkgReq || pkgReq.firstKey)) {
                const { lookBeforeVideo } = await import('@/lib/shot-picture-check');
                const look = await lookBeforeVideo(rowId);
                if (look) toast(look.message, look.kind);
            }
            sentToMaker = true;
            const result = isDfrModel(cell.modelId)
                ? await runDfrShot(cell, syncedPrompt, frame, shot.seed,
                    (line) => useSegments.getState().update(seg.id, { running: { engine: `${cell.words} · ${line}`, startedAt } }), (p) => dfrPhase(seg.id, p))
                : await animate({ frame: ride ? null : frame, endFrame: ride ? null : endFrame, prompt: syncedPrompt, duration: cell.send.seconds, provider, audio, onMade: () => shotJobSaving(seg.id),
                    aspectRatio: shot.aspect, shot, ...(keyframesPayload ? { keyframes: keyframesPayload } : {}),
                    ...(referenceImages && !ride ? { referenceImages } : {}),
                    ...(makerSettings ? { makerSettings } : {}),
                    ...(ride ?? await shotRefSend(send)) });
            // Lost-clip fix (t_f88a92d1): the job outlived our poll deadline but is already billed
            // and still running. Persist the resume info on the shot (never discard it, never
            // show an error — this is not a failure) and stop here; a resume sweep lands the clip.
            if ('pending' in result && result.pending) {
                segs.update(seg.id, {
                    status: 'generating',
                    error: undefined,
                    running: undefined,
                    pendingJob: {
                        jobId: result.jobId, pollToken: result.pollToken, manifestId: result.manifestId,
                        modelId: result.modelId, engineName: provider.name, message: result.message, isNewTake: !!(seg.clipId),
                        // FIX N1 (KC9-7): the MAKE's start (not the moment our poll loop gave up) — the wait the director
                        // really has, said on the card and stamped on the Usage row when the take is saved.
                        startedAt,
                    },
                });
                shotJobReport(seg.id, { note: 'still at the maker — StoryTown brings it in when it lands' });
                toast(result.message, 'info');
                return { ok: true, segmentId, pending: true, message: result.message };
            }
            const r = result as AnimateResult;
            const size = await probeMedia(r.url, 'video');
            // A different provider answered than the cell shown → loud, and the take says what really ran.
            const swap = ranAnotherCell(cell, r.provider);
            if (swap) toast(swap, 'error');
            const ranWords = swap ? `${r.provider} (not ${cell.words})` : cell.words;

            const st = getState();
            const tl = selectActiveTimeline(st);
            if (!tl || tl.id !== seg.timelineId) throw new Error('Open the timeline this segment belongs to, then try again.');
            const trackIndex = tl.tracks.findIndex(t => t.id === seg.trackId);
            if (trackIndex < 0) throw new Error('The track this segment was on is gone.');

            const existing = landingClip(seg, tl);
            if (existing && existing.assetId) {
                // Already has its clip → the new result is a new take of it (nothing overwritten).
                const asset = selectAssets(st).find(a => a.id === existing.assetId);
                if (!asset) throw new Error('The shot\u2019s media record is missing.');
                pinAssetPath(asset.id, asset.path);
                actions.applyGeneratedTake(asset.id, { path: r.url, width: size.width, height: size.height, duration: size.duration, createdAt: Date.now(), settings: { ...withRefs(withSeed(takeSettings(seg, ranWords, size), shot.seed), referenceImages), ...madeWithRows(r.madeWith, words), ...makerDraftRows((r as { makerDraft?: unknown }).makerDraft, cell.pick) }, recipe: shotTakeRecipe(seg, cell.pick) }, { modelName: ranWords, size: measuredSize(size) }, existing.id);
                await soundFollowsTake(existing.id, existing.assetId, r.url);
                segs.update(seg.id, { clipId: existing.id, status: 'done', pendingJob: undefined, running: undefined, ...gpuPickAfterTake(seg, cell.pick) });
                if (r.usageId) stampFinishedWait(r.usageId, startedAt); // FIX N1: start of the make → the take saved
                shotJobDone(seg.id);
                if (!swap) toast(videoMadeLine(shotName(seg.id, useSegments.getState().segments), ranWords), 'success');
                const takes = selectAssets(getState()).find(a => a.id === existing.assetId)?.takes?.length ?? 1;
                return { ok: true, segmentId, clipId: existing.id, take: takes, engine: ranWords, cell: cell.pick, quotedUsd: cell.usd, sent: cell.send, seconds: existing.duration, fileSeconds: size.duration ?? r.duration, newTake: true, costUsd: r.costUsd ?? null, latencyMs: r.latencyMs ?? null, refs: sentRefs(referenceImages), expectSound: expectsSound(seg, cell.pick), words, ...(r.madeWith ? { madeWith: r.madeWith } : {}), ...(plan ? { planWords: planLine(plan) } : {}) };
            }

            // Preview picture for the clip on the timeline: a frame of the result, kept in the vault.
            const assetId = `seg-asset-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
            let thumbUrl: string | undefined;
            try {
                const vid = await (await fetch(r.url)).blob();
                const thumb = await makeThumbnail(new File([vid], 'shot.mp4', { type: vid.type || 'video/mp4' }));
                const thumbKey = await saveThumbnail(useSegments.getState().projectId ?? 'none', assetId, thumb);
                if (thumb && thumbKey) { thumbUrl = URL.createObjectURL(thumb); rememberAssetThumbKey(assetId, thumbKey); }
            } catch (e) { console.warn('[segments] preview picture failed (the shot itself is fine):', e); }

            const asset: Asset = {
                id: assetId,
                ...(thumbUrl ? { smallThumbnailPath: thumbUrl, bigThumbnailPath: thumbUrl } : {}),
                type: 'video', path: r.url, prompt: seg.prompt, resolution: size.width && size.height ? `${size.width} × ${size.height}` : '',
                duration: size.duration ?? r.duration, width: size.width, height: size.height, createdAt: Date.now(),
                takes: [{ path: r.url, createdAt: Date.now(), width: size.width, height: size.height, duration: size.duration, settings: { ...withRefs(withSeed(takeSettings(seg, ranWords, size), shot.seed), referenceImages), ...madeWithRows(r.madeWith, words), ...makerDraftRows((r as { makerDraft?: unknown }).makerDraft, cell.pick) }, recipe: shotTakeRecipe(seg, cell.pick) }], activeTakeIndex: 0,
            };
            // Placed with the editor's own gap-fill insert: registers the media record (so the saver
            // stores the vault key, never the session URL) and puts the clip on exactly the segment's track + range.
            // 2026-10-18 (the owner): when the shot was made WITH sound, that sound appears on the timeline too — a
            // linked sound clip under it, on a sound track that is free there (never on top of his music).
            // 2026-10-22 (owner, Card F): the switch only steers the REQUEST — the timeline shows what is IN
            // the file. MiniMax H3 Max / FLUX 3 Max return sound even with the switch Off, and dropping it
            // made the timeline lie about the shot's own file.
            const withSound = shouldPlaceSound(await fileHasSound(r.url));
            actions.insertGeneratedGapAsset({
                gap: { trackIndex, startTime: seg.start, endTime: seg.start + runSeconds },
                asset,
                createAudio: withSound,
            });

            const after = selectActiveTimeline(getState());
            const clip = after?.clips.find(c => c.assetId === asset.id && c.type !== 'audio');
            if (!clip) throw new Error('The shot was made but could not be placed on the timeline.');
            segs.update(seg.id, { clipId: clip.id, status: 'done', pendingJob: undefined, running: undefined, ...gpuPickAfterTake(seg, cell.pick) });
            if (r.usageId) stampFinishedWait(r.usageId, startedAt); // FIX N1: start of the make → the take saved
            shotJobDone(seg.id);
            if (!swap) toast(videoMadeLine(shotName(seg.id, useSegments.getState().segments), ranWords), 'success');
            return { ok: true, segmentId, clipId: clip.id, take: 1, engine: ranWords, cell: cell.pick, quotedUsd: cell.usd, sent: cell.send, seconds: clip.duration, fileSeconds: size.duration ?? r.duration, newTake: false, costUsd: r.costUsd ?? null, latencyMs: r.latencyMs ?? null, refs: sentRefs(referenceImages), expectSound: expectsSound(seg, cell.pick), words, ...(r.madeWith ? { madeWith: r.madeWith } : {}), ...(plan ? { planWords: planLine(plan) } : {}) };
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            // Made + paid but not saved → keep the maker's result URL on the shot (Try saving again).
            const unsavedTake = e instanceof MadeNotSavedError
                ? { url: e.resultUrl, engineName: e.engineName, reason: msg, madeAt: Date.now() }
                : undefined;
            // Loud, naming the cell that failed — never another engine after it (VIDEO-GRID).
            const named = msg.includes(cell.words) ? msg : `${cell.words} failed: ${msg}`;
            useSegments.getState().update(seg.id, { status: 'failed', error: named, pendingJob: undefined, running: undefined, ...(unsavedTake ? { unsavedTake } : {}) });
            // Billed? your GPU = never; made but not saved = yes; refused before sending = no; else the ledger knows.
            shotJobFail(seg.id, named, cell.local ? 'no' : unsavedTake ? 'yes' : sentToMaker ? 'unknown' : 'no', cell.words);
            useToastStore.getState().showToast(named, 'error');
            return { ok: false, segmentId, error: named, ...(e instanceof DfrError ? { errorKind: e.kind } : {}) };
        }
    }, [actions, getState, runSound]);

    /* FINISH (owner GO 2026-12-08): the ONE paid finish run — a maker draft's finish door AND Kling O3 4K share it.
       Ask first (no price on the ask — NO-PRICES), save the job on the shot the moment it is sent (pendingJob → the
       resume sweep lands it), land the result as a NEW take (putMediaToBin via saveMakerResult), read its size back. */
    const runFinishJob = useCallback(async (a: { seg: Segment; clipId: string; asset: Asset; manifestId: string; modelId: string; engine: string;
        request: import('@/lib/studio-bridge/types').GenerationRequest; usd: number | null; ask: string; takeRows: Record<string, string>; fallbackSize: string }): Promise<SegmentRunResult> => {
        const { seg, clipId, asset, request, usd, takeRows } = a;
        const segmentId = seg.id;
        const { showToast } = useToastStore.getState();
        const fail = (error: string): SegmentRunResult => { showToast(error, 'error'); return { ok: false, segmentId, error }; };
        const fm = a.manifestId, fmodel = a.modelId, fSpec = { name: a.engine }, chosen = { text: a.fallbackSize };
        const seconds = (request as { duration?: number }).duration ?? seg.duration;
        const yes = await askConfirm({ message: a.ask, okLabel: 'Finish it' });
        if (!yes) return { ok: false, segmentId, error: 'Not finished — you said no. Nothing was spent.' };

        useSegments.getState().update(segmentId, { status: 'generating', error: undefined });
        shotJobStart(segmentId, { engine: fSpec.name, kind: 'upscale', phase: 'waiting' });
        // Our own poll owns this job while it runs — the resume sweep (which sees the pendingJob saved on submit) waits.
        resumeInFlight.add(segmentId);
        try {
            const out = await runBridgeJob({ request, providerKeys: getProviderConfig() as unknown as Record<string, string | undefined>, preferredProvider: fm }, {
                // Saved on the shot THE MOMENT it is sent — a reload never loses a paid finish (the resume sweep lands it).
                onSubmitted: (p) => useSegments.getState().update(segmentId, { pendingJob: { jobId: p.jobId, pollToken: p.pollToken, manifestId: p.manifestId, modelId: fmodel, engineName: fSpec.name, message: p.message, isNewTake: true, startedAt: Date.now(), takeRows } }),
            });
            if (out.pending === true) {
                const message = String(out.message || `${fSpec.name} is still finishing this take — StoryTown brings the new take in when it lands.`);
                shotJobReport(segmentId, { note: 'still at the maker — StoryTown brings it in when it lands' });
                return { ok: true, segmentId, pending: true, message };
            }
            try { (await import('@/lib/fetchAI')).recordUsageFromResponse(out); } catch { /* ledger is best-effort */ }
            const raw = (out.cdnUrl ?? out.outputUrl) as string | undefined;
            if (!raw) throw new Error(`${fSpec.name} reported done but sent no video.`);
            shotJobSaving(segmentId);
            const url = await saveMakerResult(raw, 'video', fSpec.name, `${fSpec.name} — ${(seg.prompt ?? '').slice(0, 40)}`);
            const size = await probeMedia(url, 'video');
            pinAssetPath(asset.id, asset.path);
            actions.applyGeneratedTake(asset.id, { path: url, width: size.width, height: size.height, duration: size.duration, createdAt: Date.now(), settings: { ...takeSettings(seg, fSpec.name, size), ...takeRows } }, { modelName: fSpec.name, size: measuredSize(size) }, clipId);
            useSegments.getState().update(segmentId, { status: 'done', pendingJob: undefined });
            shotJobDone(segmentId);
            showToast(`Finished with ${fSpec.name} — a new take on this shot (${size.width && size.height ? pxWords(size.width, size.height) : chosen.text}); the draft stays.`, 'success');
            return { ok: true, segmentId, clipId, take: (asset.takes?.length ?? 0) + 1, engine: fSpec.name, seconds, fileSeconds: size.duration, newTake: true, quotedUsd: usd };
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            useSegments.getState().update(segmentId, { status: 'done', pendingJob: undefined, error: msg });
            shotJobFail(segmentId, msg, 'unknown', fSpec.name);
            return fail(msg);
        } finally {
            resumeInFlight.delete(segmentId);
        }
    }, [actions]);

    /* UPRES LADDER — step 3 for a MAKER draft: the maker's own finish door re-renders THAT take bigger, as a NEW take.
       Price = the ONE Bridge price function (estimateCost on the finish manifest) for the exact size that will run,
       asked first; the job is saved on the shot the moment it is sent (pendingJob → the resume sweep lands it). */
    const finishMakerDraft = useCallback(async (seg: Segment, clipId: string, asset: Asset, draft: MakerDraftFact, target?: FinishTarget): Promise<SegmentRunResult> => {
        const segmentId = seg.id;
        const { showToast } = useToastStore.getState();
        const fail = (error: string): SegmentRunResult => { showToast(error, 'error'); return { ok: false, segmentId, error }; };
        const pick = draft.pick ?? effectivePick(seg) ?? '';
        const [dm, dmodel] = pick.split('|');
        const spec = getProviderById(dm)?.models.find(m => m.id === dmodel);
        if (!spec?.draft || !spec.finish) return fail(`This take is a draft of ${pick || 'an engine'}, but StoryTown has no finish door for that engine — Upscale it instead. Nothing was spent.`);
        const expired = draftExpiredWords(draft, spec.draft.validDays, spec.name);
        if (expired) return fail(expired);
        const [fm, fmodel] = spec.finish.door.split('|');
        const fManifest = getProviderById(fm);
        const fSpec = fManifest?.models.find(m => m.id === fmodel);
        if (!fManifest || !fSpec) return fail(`${spec.name}'s finish door (${spec.finish.door}) is not in StoryTown — nothing was sent.`);
        const sizes = videoLadder(dm, dmodel, seg.aspect || useOutputAspect.getState().aspect || '16:9').finish?.sizes ?? [];
        const asked = target?.setting ?? (target?.w && target?.h ? pxWords(target.w, target.h) : undefined);
        let chosen = target?.setting ? sizes.find(z => z.setting === target.setting)
            : target?.w && target?.h ? sizes.find(z => z.w === target.w && z.h === target.h) : undefined;
        if (asked && !chosen) return fail(`${fSpec.name} finishes at ${sizes.map(z => z.text).join(' or ')} only — not ${asked}. Pick one of those, or Upscale. Nothing was spent.`);
        // No size named (the AD's plain "finish it"): the biggest finish up to 3840 × 2160 — the old "Make it 4K" promise.
        chosen ??= [...sizes].reverse().find(z => (z.w && z.h ? Math.min(z.w, z.h) : 0) <= 2160) ?? sizes[sizes.length - 1];
        if (!chosen) return fail(`${fSpec.name} lists no finish size — nothing was sent.`);
        const takeIndex = asset.activeTakeIndex ?? 0;
        const seconds = asset.takes?.[takeIndex]?.duration ?? asset.duration ?? seg.duration;
        const request = {
            type: 'video', capability: 'video-to-video', prompt: seg.prompt ?? '', duration: seconds,
            providerOptions: {
                ...(draft.draftId ? { draftId: draft.draftId } : {}), ...(draft.draftCacheUrl ? { draftCacheUrl: draft.draftCacheUrl } : {}),
                ...(draft.deployment ? { deployment: draft.deployment } : {}), resolution: chosen.setting, durationSec: seconds,
                ...(draft.videoInputSeconds ? { draftVideoInputSeconds: draft.videoInputSeconds } : {}),
                ...(target?.outputFormat ? { outputFormat: target.outputFormat } : {}),
                ...(chosen.w && chosen.h ? { width: chosen.w, height: chosen.h } : {}),
            },
        } as unknown as import('@/lib/studio-bridge/types').GenerationRequest;
        // THE Bridge price function prices it (a size it can't price fails loudly here, before anything is sent);
        // the amount is NOT shown — owner NO-PRICES lock (Settings → Usage records it).
        let usd: number | null;   // goes back to the AD as quotedUsd (data, never on screen)
        try { const est = estimateCost(fManifest, request); usd = est.min === est.max ? est.min : null; } catch (e) { return fail(e instanceof Error ? e.message : String(e)); }
        return runFinishJob({ seg, clipId, asset, manifestId: fm, modelId: fmodel, engine: fSpec.name, request, usd, fallbackSize: chosen.text,
            ask: `Finish this draft with ${fSpec.name} at ${chosen.text}${target?.outputFormat ? ` (${target.outputFormat})` : ''} — a paid run on your fal key. It comes back as a new take; the draft stays.`,
            takeRows: { 'Finished from': `take ${takeIndex + 1} (${spec.name} draft)` } });
    }, [runFinishJob]);

    /* FINISH with Kling O3 4K (owner GO 2026-12-08): a take made by any Kling model, re-made at 3840 × 2160 by Kling O3 4K
       Edit (keeps the shot) or Reference (follows the shot) — the take's own words + the keep-it line. A clip outside 3–15 s or with its long side outside 720–3840 px
       is refused in plain words before anything is sent (klingFinishRefusal — the menu rows say the same). */
    const finishKling = useCallback(async (seg: Segment, clipId: string, asset: Asset, mode: 'edit' | 'reference'): Promise<SegmentRunResult> => {
        const segmentId = seg.id;
        const { showToast } = useToastStore.getState();
        const fail = (error: string): SegmentRunResult => { showToast(error, 'error'); return { ok: false, segmentId, error }; };
        const takeIndex = asset.activeTakeIndex ?? 0;
        const take = asset.takes?.[takeIndex];
        const seconds = take?.duration ?? asset.duration ?? seg.duration;
        // SOURCE-SIZE TRUTH: the take's MEASURED pixels (probed once and stored if missing) — never asset.width (the first
        // take) or the size the shot asked for. Unreadable = refused in plain words.
        const src = await measuredSourceSize(asset.takes?.length ? take : asset, () => probeMedia(take?.path ?? asset.path, 'video'),
            (s) => setNoHistory((st) => recordTakeSize(st, asset.id, asset.takes?.length ? takeIndex : -1, s)));
        if ('error' in src) return fail(`${src.error}. Nothing was sent.`);
        const refused = klingFinishRefusal({ seconds, width: src.w, height: src.h });
        if (refused) return fail(`${refused} Nothing was sent.`);
        const manifest = getProviderById(KLING_FINISH_MANIFEST);
        const modelId = KLING_FINISH_MODELS[mode];
        const spec = manifest?.models.find(m => m.id === modelId);
        if (!manifest || !spec) return fail(`Kling O3 4K ${mode === 'edit' ? 'Edit' : 'Reference'} is not in StoryTown — nothing was sent.`);
        const words = finishCarry(take?.settings as Record<string, string> | undefined).words || seg.prompt || '';
        const sourceVideo = await loadTakeAsDataUri({ videoUrl: take?.path ?? asset.path });
        if (!sourceVideo) return fail('Could not load this take to send it — play it once, then try again. Nothing was sent.');
        const request = {
            type: 'video', capability: 'video-to-video', duration: seconds, sourceVideo,
            prompt: `${words.trim()}${words.trim() ? ' ' : ''}${KLING_KEEP_LINE}`,
            providerOptions: { model: modelId, keepAudio: true, durationSec: seconds },
        } as unknown as import('@/lib/studio-bridge/types').GenerationRequest;
        let usd: number | null;
        try { const est = estimateCost(manifest, request); usd = est.min === est.max ? est.min : null; } catch (e) { return fail(e instanceof Error ? e.message : String(e)); }
        return runFinishJob({ seg, clipId, asset, manifestId: KLING_FINISH_MANIFEST, modelId, engine: spec.name, request, usd, fallbackSize: `4K from ${pxWords(src.w, src.h)}`,
            ask: `Finish this ${pxWords(src.w, src.h)} take with ${spec.name} in 4K, keeping its shape (the exact size shows on the new take) — ${mode === 'edit' ? 'it keeps the shot' : 'it follows the shot'}; Kling re-draws it, so small details can change. A paid run on your fal key; it comes back as a new take and this one stays.`,
            takeRows: { 'Finished from': `take ${takeIndex + 1} (Kling O3 4K ${mode === 'edit' ? 'Edit' : 'Reference'})` } });
    }, [runFinishJob, setNoHistory]);

    /* ─── "Finish" (UPRES LADDER, owner 2026-12-08: "draft to 8K"; was "Make it 4K", the owner 2026-10-18) ──────────
       THE one Finish of a take — ONE function for the clip row (stable tool id 'make-it-4k'), the Properties button and
       the AD's makeIt4k (registered below via registerUpscaleMaker). Its order is the ladder's (upres-ladder.ts):
         3. the take is a MAKER draft (lib/maker-draft) → the maker's own finish door (Seedance 2.5 draft/complete,
            FLUX 3 draft-enhance) re-renders THAT take at the picked size — paid, real price asked first.
            An expired draft is refused in plain words (never a silent upscale instead).
         3. an LTX take on your GPU → LTX's own 2× re-render (below, unchanged).
         4. anything else → an Upscale card wired to the clip at the picked real size (default 3840 × 2160, up to
            7680 × 4320 when an engine's manifest allows it) — nothing runs until its Make it.
       A finished / upscaled result is ALWAYS a NEW take on the same shot; the draft stays (TAKES RULE). */
    const upscale4k = useCallback(async (segmentId: string, target?: FinishTarget): Promise<SegmentRunResult> => {
        const { showToast } = useToastStore.getState();
        const seg = useSegments.getState().segments.find(s => s.id === segmentId);
        if (!seg) return { ok: false, segmentId, error: 'Shot not found.' };
        if (!seg.clipId || seg.status !== 'done') return { ok: false, segmentId, error: 'This shot has no finished take yet.' };

        const isLtx = effectivePick(seg)?.split('|')[0] === 'comfyui';

        // Step 3 — a maker draft: its own finish door, the SAME take re-rendered bigger.
        const tl0 = selectActiveTimeline(getState());
        const clip0 = tl0?.clips.find(c => c.id === seg.clipId);
        const found0 = clip0?.assetId ? selectAssets(getState()).find(a => a.id === clip0.assetId) : undefined;
        // SOURCE-SIZE TRUTH: a take named BY ID (the AD) is finished from THAT take — a read-only view with it as the
        // active take; the timeline's shown take is never switched.
        let asset0 = found0;
        if (target?.takeKey && found0) {
            const model = getState().editorModel;
            const n = model ? takeNumberForId(durableTakeKeys(model, seg.clipId), target.takeKey) : { error: 'the editor has no project open' };
            if (typeof n !== 'number') return { ok: false, segmentId, error: `That take: ${n.error}.` };
            asset0 = { ...found0, activeTakeIndex: n - 1 };
        }
        const shownTake = asset0?.takes?.[asset0.activeTakeIndex ?? 0];
        const draft = makerDraftOf(shownTake?.settings as Record<string, string> | undefined);
        // FINISH vs UPSCALE (owner GO 2026-12-08): an Upscale… engine pick skips the Finish steps (another model, a card).
        if (!target?.upscale) {
            if (target?.kling) return clip0 && asset0 ? finishKling(seg, clip0.id, asset0, target.kling) : { ok: false, segmentId, error: 'This shot has no finished take yet.' };
            if (target?.gpu) {
                const gpu = getGpuToolRunner();
                if (!gpu) return { ok: false, segmentId, error: 'Muybridge is not open — open it, then try again.' };
                const r = await gpu(target.gpu.tool, seg.clipId, { outputSize: target.gpu.outputSize });
                return r.ok ? { ok: true, segmentId, clipId: seg.clipId, take: r.take, engine: r.engine ?? target.gpu.tool, seconds: seg.duration, newTake: true }
                    : { ok: false, segmentId, error: r.error };
            }
            if (draft && clip0 && asset0) return finishMakerDraft(seg, clip0.id, asset0, draft, target);
        }

        // Owner, 2026-11-08 (M-4K): "Make it 4K is basically upscale and we have upscale tools" —
        // a non-LTX shot gets an Upscale card wired to its clip, at the picked real size (default 3840 × 2160) with the
        // best engine on the director's keys THAT REACHES that size (its manifest's max). Nothing runs/bills until he
        // presses the card's own Make it.
        if (!isLtx || target?.upscale) {
            // ONE door for the Upscale card (menus' Upscale…, this runner, the AD): finish-choices `addUpscaleCard`.
            // SOURCE-SIZE TRUTH: no size named = the engine's smallest real output from the clip's MEASURED pixels (never a
            // fixed 3840 × 2160 — a 1472 × 624 clip has no such shape).
            const r = addUpscaleCard(seg.clipId, { ...(target?.w && target.h ? { w: target.w, h: target.h } : {}), ...(target?.upscale ? { engine: target.upscale.engine } : {}), ...(target?.takeKey ? { takeKey: target.takeKey } : {}) });
            if (!r.ok) return { ok: false, segmentId, error: r.error };
            showToast(r.message, 'success');
            return { ok: true, segmentId, cardAdded: true, cardId: r.cardId, engine: r.engine, message: r.message };
        }

        const tl = selectActiveTimeline(getState());
        const clip = tl?.clips.find(c => c.id === seg.clipId);
        const asset = clip?.assetId ? selectAssets(getState()).find(a => a.id === clip.assetId) : undefined;
        if (!clip || !asset) return { ok: false, segmentId, error: 'This shot has no finished take yet.' };

        useSegments.getState().update(segmentId, { status: 'generating' });
        shotJobStart(segmentId, { engine: 'LTX Upscale 2x on your GPU', kind: 'upscale', phase: 'waiting' });
        gpuJobRun(shotJobId(segmentId), { recipe: 'ltx-2.5-upscale-2x' });
        try {
            const upscaleSrc = await loadTakeAsDataUri({ videoUrl: asset.path });
            if (!upscaleSrc) throw new Error('"Make it 4K": could not load this take — play it once, then try again.');
            const outs = await runWorkflow('ltx-2.5-upscale-2x', {
                source_video: upscaleSrc,
                motion_prompt: seg.prompt || '',
                negative_prompt: seg.negativePrompt?.trim() || 'static, motionless, distorted',
                fps: 24,
                seed: 42,
            }, { jobId: shotJobId(segmentId) });
            shotJobSaving(segmentId);
            const rawVideoUrl = outs[0]?.url;
            if (!rawVideoUrl) throw new Error('"Make it 4K": the box returned no video.');
            const res = await fetch(rawVideoUrl);
            if (!res.ok) throw new Error(`"Make it 4K": could not read the result (${res.status}).`);
            const blob = await res.blob();
            const url = await keepResult(blob, 'video', `${seg.id}-4k`);
            const size = await probeMedia(url, 'video');
            pinAssetPath(asset.id, asset.path);
            actions.applyGeneratedTake(asset.id, { path: url, width: size.width, height: size.height, duration: size.duration, createdAt: Date.now(), settings: takeSettings(seg, 'LTX Upscale 2x', size) }, { modelName: 'LTX Upscale 2x', tool: 'Make it 4K', size: measuredSize(size) }, clip.id);
            useSegments.getState().update(segmentId, { status: 'done' });
            shotJobDone(segmentId);
            showToast('Made it 4K — a new take on this shot.', 'success');
            return { ok: true, segmentId, clipId: clip.id, take: (asset.takes?.length ?? 0) + 1, engine: 'LTX Upscale 2x', seconds: clip.duration, fileSeconds: size.duration, newTake: true };
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            useSegments.getState().update(segmentId, { status: 'failed', error: msg });
            shotJobFail(segmentId, msg, 'no', 'LTX Upscale 2x on your GPU');
            showToast(msg, 'error');
            return { ok: false, segmentId, error: msg };
        }
    }, [actions, getState, finishMakerDraft, finishKling]);

    /* ─── LTX GPU tools (owner 2026-11-11) ────────────────────────────────────────────────
       Tiled Fusion 4K/8K, Alpha-Gen, Clean Plate, Day to Night… — Lightricks' official recipes on your GPU.
       ONE function for every clip menu (event 'storytown:gpu-tool') and the AD's runGpuTool (registered below).
       The made clip lands as a NEW take on the same clip (durable: putMediaToBin + MediaKey), read back by
       probe (real W×H + length). A professional master (ProRes 4444 + alpha) is kept in the vault too and named
       in the take's settings — the Premiere/DaVinci package carries it. Usage: $0 "your GPU time". */
    /** The clip's real frame count (mediabunny reads its packets). */
    const countVideoFrames = async (url: string): Promise<number> => {
        const { Input, BlobSource, ALL_FORMATS } = await import('mediabunny');
        const r = await fetch(url);
        if (!r.ok) throw new Error(`could not read this clip's frames (HTTP ${r.status})`);
        const input = new Input({ source: new BlobSource(await r.blob()), formats: ALL_FORMATS });
        try {
            const n = (await (await input.getPrimaryVideoTrack())?.computePacketStats())?.packetCount ?? 0;
            if (!n) throw new Error('could not count this clip\'s frames — play it once, then try again');
            return n;
        } finally { input.dispose?.(); }
    };
    /** frame_00000.exr … from the run's EXR folder on your GPU (the preview's /view address + token, through
     *  proxy-media) until the first miss, zipped STORE (EXR is already compressed). null = not one frame.
     *  ponytail: the whole sequence sits in memory (~1 MB/frame at 768×384, ~7 MB at 1080p); stream to disk if 4K lands. */
    const fetchExrZip = async (previewRaw: string, dir: string, max: number): Promise<Blob | null> => {
        const JSZip = (await import('jszip')).default;
        const zip = new JSZip();
        let n = 0;
        for (; n < max; n++) {
            const u = new URL(previewRaw);
            const file = `frame_${String(n).padStart(5, '0')}.exr`;
            u.searchParams.set('filename', file); u.searchParams.set('subfolder', dir); u.searchParams.set('type', 'output');
            const r = await fetchResult(`/api/proxy-media?url=${encodeURIComponent(u.toString())}`, u.toString());
            if (!r.ok) break; // the first miss = the end of the sequence (a short count fails the read-back loudly)
            zip.file(file, await r.blob());
        }
        return n ? new Blob([await zip.generateAsync({ type: 'arraybuffer' })], { type: 'application/zip' }) : null;
    };
    const blobToDataUri = (b: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
    const runGpuTool = useCallback(async (toolId: ClipToolId, clipId: string,
        opts: { words?: string; outputSize?: GpuOutputSize; take?: number; takeId?: string; settings?: MakerChoices; jobId?: string } = {}): Promise<GpuToolResult> => {
        const { showToast } = useToastStore.getState();
        const jobId = opts.jobId ?? gpuId(clipId); // R2d: one job PER RUN — a 2nd tool on this clip never drops the 1st
        const row = CLIP_TOOLS.find((t) => t.id === toolId)?.name ?? toolId;
        const name = gpuTool(toolId)?.at4k && opts.outputSize === '4K' ? `${row} · 4K` : row; // the size choice is said back
        const fail = (error: string, kind: Extract<GpuToolResult, { ok: false }>['kind']): GpuToolResult => {
            gpuToolJobEnd(jobId, error); // your GPU: nothing is ever billed
            showToast(error, 'error');
            return { ok: false, clipId, kind, error };
        };
        const base = gpuTool(toolId);
        if (!base) return fail(`${name} is not a GPU tool.`, 'bad-input');
        const spec = gpuToolSized(base, opts.outputSize); // SDR to HDR · 4K = its own recipe (at4k)
        if ('error' in spec) return fail(`${name}: ${spec.error}.`, 'bad-input');
        if (!spec.ready) return fail(`${name} isn't available yet: ${spec.reason ?? 'not tested on the GPU'}.`, 'unavailable');
        const tl = selectActiveTimeline(getState());
        const clip = tl?.clips.find((c) => c.id === clipId);
        const asset = clip?.assetId ? selectAssets(getState()).find((a) => a.id === clip.assetId) : undefined;
        if (!clip || !asset?.path || clip.type !== 'video') return fail(`${name}: no finished video clip ${clipId} on this timeline.`, 'wrong-target');
        // LTX-11: the take the director named (else the one this clip shows) — never asset.path (= the newest take).
        // By ID when given (resolved once from the director's number): its number NOW, so a deleted take never shifts it.
        let named = opts.take;
        if (opts.takeId) {
            const model = getState().editorModel;
            const n = model ? takeNumberForId(durableTakeKeys(model, clipId), opts.takeId) : { error: 'the editor has no project open' };
            if (typeof n !== 'number') return fail(`${name}: ${n.error}.`, 'wrong-target');
            named = n;
        }
        const from = gpuSourceTake(clip, asset, named, (p, hasTakes) => liveMediaKeyFor(p, hasTakes ? undefined : asset.id, '', undefined));
        if ('error' in from) return fail(`${name}: ${from.error}.`, 'wrong-target');
        // draft-finish: Finish in high quality runs ONLY on a Draft take, ONLY on your GPU, with that draft's words + seed.
        let carry: ReturnType<typeof finishCarry> | undefined;
        if (spec.fromDraft) {
            const draft = asset.takes?.[from.take - 1]?.settings as Record<string, string> | undefined;
            const no = finishRefusal(takeGrade(draft), { hasGpu: !!comfyUrl() });
            if (no) return fail(no, no.includes('cloud GPU') ? 'unavailable' : 'wrong-target');
            carry = finishCarry(draft);
        }
        const seg = useSegments.getState().segments.find((s) => s.clipId === clipId);
        if (spec.needsWords && !opts.words?.trim()) return fail(`${name} needs ${spec.needsWords} — type it, then run it again.`, 'bad-input');
        const engine = `LTX ${name} (your GPU)`;
        // Foley: a re-run is a new take on the sound it made before (same start, same engine); else a free sound track.
        const soundUnder = () => {
            const t = selectActiveTimeline(getState())!;
            const prev = t.clips.find((c) => c.type === 'audio' && Math.abs(c.startTime - clip.startTime) < 1e-3
                && selectAssets(getState()).find((a) => a.id === c.assetId)?.takes?.some((k) => k.settings?.Model === engine));
            return { prev, track: freeSoundTrack(t.tracks, t.clips, clip.startTime, clip.startTime + clip.duration) };
        };
        if (spec.output === 'sound' && !soundUnder().prev && soundUnder().track < 0)
            return fail(`${name}: every sound track has something under this clip — add a sound track, then run it again.`, 'bad-input');
        const t0 = Date.now();
        const usage = (success: boolean) => void import('@/lib/fetchAI').then((m) => m.recordUsageFromResponse({ _usage: {
            channel: 'video', task: `gpu-${toolId}`, provider: 'comfyui', model: `your GPU time · ${spec.recipe}`,
            estimatedCost: 0, latencyMs: Date.now() - t0, success } }));
        gpuToolJobStart(jobId, clip.id, name, seg?.id, toolId, spec.recipe);
        try {
            // The bytes sent are read from the source take's own vault key (local footage: its link).
            const srcUrl = from.key ? await (await import('@/lib/media-url-cache')).resolveMediaUrl(from.key) : from.path;
            if (!srcUrl) throw new Error(`${name}: take ${from.take}'s saved file could not be opened — nothing was sent.`);
            const src = await probeMedia(srcUrl, 'video');
            if (!src.width || !src.height) throw new Error(`${name}: could not read this clip's size — play it once, then try again.`);
            const data = spec.fromFirstFrame
                ? await blobToDataUri(await captureFrame(srcUrl, 0, 'video'))
                : await loadTakeAsDataUri({ videoUrl: srcUrl });
            if (!data) throw new Error(`${name}: could not load this clip — play it once, then try again.`);
            const toolTyped = opts.words ?? carry?.words ?? (spec.size === 'tiled' ? '' : seg?.prompt ?? '');
            // Maker settings: the window's / AD's choices for this clip + recipe (maker-choices), else the maker's default.
            const choices = opts.settings ?? choicesFor({ clipId: clip.id }, spec.recipe);
            // ONE size truth: a maker-setting choice (output size / control type) also drives what the app SAYS it makes.
            const outSize = (typeof choices.outputSize === 'string' ? choices.outputSize : opts.outputSize) as GpuOutputSize | undefined;
            const controlType = typeof choices.controlType === 'string' ? choices.controlType as UnionControlType : undefined;
            // SDR to HDR: one EXR folder per run (the node overwrites frame_00000… in a shared one); the clip's real
            // frame count (counted from its file) → the EXR frames it must make. Alpha Gen: its card's frame limit is
            // checked on the real count (gpuToolInputs refuses above it, nothing sent).
            const srcFrames = spec.master === 'exr-zip' || spec.extend || (spec.maxFrames && !spec.fps) ? await countVideoFrames(srcUrl) : undefined;
            const inputs = gpuToolInputs(spec, { width: src.width, height: src.height },
                { words: toolTyped, outputSize: outSize, seconds: src.duration, frames: srcFrames, seed: carry?.seed }); // tiled stage 1 = the CHANGE: empty keeps the shot
            if (carry?.fps) inputs.fps = carry.fps; // the draft's frame rate (ltx-upscale-2x `fps` role)
            if (spec.master === 'exr-zip') inputs.exr_dir = `storytown_hdr_exr/${clip.id.replace(/[^\w-]/g, '')}-${Date.now()}`;
            // LTX-4: say the real W×H it will make before it runs (Tiled Fusion: exact 3840×2160, never the 2176 canvas).
            const makes = gpuToolMakes(spec, { width: src.width, height: src.height, seconds: src.duration, frames: srcFrames }, { outputSize: outSize, controlType, choices });
            showToast(`${name}: running on your GPU from take ${from.take}… (${gpuMakesText(makes)})`, 'info');
            gpuJobRun(jobId, { recipe: spec.recipe, width: makes.width, height: makes.height, ...(makes.seconds ? { seconds: makes.seconds } : {}) }); // its usual, by the size it makes
            const source: Record<string, string> = { 'Source take': String(from.take), ...(from.key ? { 'Source key': from.key } : {}) };
            const typedWords = toolTyped.trim();
            const { outputs: outs, madeWith } = await runWorkflowRead(spec.recipe, { [spec.sourceRole ?? (spec.fromFirstFrame ? 'source_image' : 'source_video')]: data, ...inputs, ...toSettingInputs(choices) }, {
                jobId,
                // Reimagine's manifest: each guide's strength is ALSO written to its attention_strength.
                ...(spec.attention ? { transformWorkflow: (wf: Record<string, unknown>) => {
                    for (const [id, v] of Object.entries(spec.attention!)) { const n = (wf as Record<string, { inputs?: Record<string, unknown> }>)[id]; if (n?.inputs) n.inputs.attention_strength = v; }
                } } : {}),
            });
            gpuToolJobSaving(jobId);
            const sentWords = String(inputs.prompt ?? '').trim();
            const toolWords = madeWithRows(madeWith, { typed: typedWords, sent: sentWords,
                rewrites: sentWords !== typedWords ? [typedWords ? 'the tool’s own words added (e.g. its trigger phrase)' : 'the tool’s own words (nothing typed)'] : [] });
            // ad-drawer-4: the Bin label is a PLAIN name ("Shot E · New Lines · take 2"); the clip id stays in the asset's id fields.
            const binLabel = (kind: string, take?: number) => {
                const shot = seg ? shotName(seg.id, useSegments.getState().segments) : null;
                return drawerRowName({ label: name, kind, shot: shot === 'a shot' ? null : shot, take });
            };
            if (spec.output === 'sound') {
                const raw = outs.find((o) => o.type === 'audio')?.url;
                if (!raw) throw new Error(`${name}: the GPU finished but returned no sound.`);
                const url = await saveMakerResult(raw, 'audio', engine, binLabel('Sound'));
                const len = (await probeMedia(url, 'video')).duration;
                if (!len) throw new Error(`${name}: the sound was saved but its length can't be read — nothing was placed.`);
                // HONESTY step 3 (read-back kind 'sound'): the SAVED file really carries sound, of the promised length.
                const { getMedia } = await import('@/lib/media-store');
                const key = liveMediaKeyFor(url, undefined, '', undefined);
                const blob = key ? await getMedia(key) : null;
                const problems = gpuReadBackProblems(spec, makes, { seconds: len }, { preview: blob ? new Uint8Array(await blob.arrayBuffer()) : null });
                if (problems.length) { usage(false); return fail(`${name}: the GPU finished, but the saved sound is wrong — ${problems.join('; ')}. It was not placed.`, 'wrong-output'); }
                const settings: Record<string, string> = { ...withSeed({ Model: engine, Kind: 'Sound effect', Length: `${len.toFixed(1)} s`, Prompt: String(inputs.prompt ?? '').slice(0, 120), ...source }, Number(inputs.seed)), ...toolWords };
                const { prev, track } = soundUnder();
                let placedId: string, take = 1;
                if (prev?.assetId) {
                    actions.applyGeneratedTake(prev.assetId, { path: url, duration: len, createdAt: Date.now(), settings }, { modelName: engine, tool: name, size: NO_PIXELS }, prev.id);
                    const landed = selectAssets(getState()).find((a) => a.id === prev.assetId);
                    if (landed?.path !== url) throw new Error(`${name}: the sound was made and saved, but it could not be put on its clip.`);
                    placedId = prev.id; take = landed.takes?.length ?? 1;
                } else {
                    if (track < 0) throw new Error(`${name}: the sound was saved in your media, but a sound landed under this clip meanwhile — add a sound track and place it.`);
                    const a: Asset = { id: `seg-asset-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, type: 'audio', path: url,
                        prompt: settings.Prompt, resolution: '', duration: len, createdAt: Date.now(),
                        takes: [{ path: url, duration: len, createdAt: Date.now(), settings }], activeTakeIndex: 0 };
                    actions.addAssetToEditor(a); // H-RUN-109: in the editor's assets → the saver stores its vault key
                    actions.insertAssetsToTimeline({ assets: [a], trackIndex: track, startTime: clip.startTime });
                    const placed = selectActiveTimeline(getState())?.clips.find((c) => c.assetId === a.id);
                    if (!placed) throw new Error(`${name}: the sound was made but could not be placed under the clip.`);
                    placedId = placed.id;
                }
                usage(true);
                gpuToolJobEnd(jobId);
                showToast(`${name}: done — ${len.toFixed(1)} s of sound under this clip.`, 'success');
                return { ok: true, clipId: placedId, take, engine, recipe: spec.recipe, fileSeconds: len, sound: true, underClipId: clip.id,
                    makes, seed: Number(inputs.seed), readBack: spec.readBack, sourceTake: from.take, sourceKey: from.key, ...(opts.takeId ? { sourceTakeId: opts.takeId } : {}), madeWith };
            }
            // LTX-13: one rule picks the take + the master per kind (HDR = HLG mp4 take, EXR zip below, no .mov).
            const files = gpuOutputFiles(spec, outs, location.href);
            if ('error' in files) throw new Error(`${name}: ${files.error}.`);
            const previewRaw = files.preview, masterRaw = files.master;
            const url = await saveMakerResult(previewRaw, 'video', `${name} (your GPU)`, binLabel('Video', (asset?.takes?.length || 1) + 1));
            const size = await probeMedia(url, 'video');
            const { getMedia } = await import('@/lib/media-store');
            const savedMatte = async (u: string) => { const k = liveMediaKeyFor(u, undefined, '', undefined); return k ? (await import('@/lib/assistant-director/ad-media-probe')).probeMediaKey(k, 'video') : null; };
            const savedBytes = async (u: string) => { const k = liveMediaKeyFor(u, undefined, '', undefined); const b = k ? await getMedia(k) : null; return b ? new Uint8Array(await b.arrayBuffer()) : null; };
            const settings = { ...withSeed(takeSettings(seg, `LTX ${name} (your GPU)`, size), Number(inputs.seed)), ...source, ...toolWords };
            if (masterRaw) {
                const r = await fetchResult(`/api/proxy-media?url=${encodeURIComponent(masterRaw)}`, masterRaw);
                if (!r.ok) throw new Error(`${name}: the ProRes 4444 master did not download (HTTP ${r.status}).`);
                const mov = new Blob([await r.blob()], { type: 'video/quicktime' });
                if (mov.size < 1024) throw new Error(`${name}: the ProRes 4444 master is empty (${mov.size} bytes).`);
                const masterUrl = await keepResult(mov, 'video', `${name} master (ProRes 4444 + alpha)`);
                const key = liveMediaKeyFor(masterUrl, undefined, '', undefined);
                if (!key) throw new Error(`${name}: the ProRes 4444 master was not saved in the vault.`);
                settings[MASTER_KEY] = key;
                settings[MASTER_NAME] = `ProRes 4444 + alpha .mov (${(mov.size / 1e6).toFixed(1)} MB)`;
            }
            // SDR to HDR: the EXR frames are not in ComfyUI's history — fetched by name from this run's folder, zipped as
            // ONE take file (application/zip) in the vault; the HLG preview stays the take you see.
            let exr: Awaited<ReturnType<typeof exrZipFacts>> | null = null;
            if (spec.master === 'exr-zip') {
                const zip = await fetchExrZip(previewRaw, String(inputs.exr_dir), (makes.frames ?? 0) * 2 + 8);
                if (!zip) throw new Error(`${name}: the GPU finished but no EXR frame could be downloaded — nothing was saved.`);
                const zipUrl = await keepResult(zip, 'video', `${name} — 16-bit EXR frames (zip)`);
                const key = liveMediaKeyFor(zipUrl, undefined, '', undefined);
                if (!key) throw new Error(`${name}: the EXR frames were not saved in the vault.`);
                const saved = await getMedia(key);
                exr = saved ? await exrZipFacts(new Uint8Array(await saved.arrayBuffer())).catch(() => null) : null; // read back from the VAULT copy
                settings[EXR_KEY] = key;
                settings[MASTER_NAME] = `16-bit EXR frames, scene-linear ACEScg (${exr?.frames ?? 0} × ${exr?.width ?? '?'}×${exr?.height ?? '?'}, zip ${(zip.size / 1e6).toFixed(1)} MB)`;
            }
            // HONESTY step 3, per tool kind: read the SAVED file back (W×H, length, alpha plane / EXR / sound stream).
            // Not what was promised → a typed loud failure; the take is NOT put on the clip.
            const problems = gpuReadBackProblems(spec, makes, { width: size.width, height: size.height, seconds: size.duration }, {
                preview: spec.readBack === 'sound' ? await savedBytes(url) : null,
                master: settings[MASTER_KEY] ? await getMedia(settings[MASTER_KEY]).then(async (b) => b ? new Uint8Array(await b.arrayBuffer()) : null) : null,
                exr,
                // LTX-10: look at the SAVED matte (the take) — all clear / all solid = it found no one.
                ...(spec.readBack === 'alpha' ? { matte: await savedMatte(url) } : {}),
            });
            if (problems.length) { usage(false); return fail(`${name}: the GPU finished, but the saved result is wrong — ${problems.join('; ')}. It was not put on the clip.`, 'wrong-output'); }
            pinAssetPath(asset.id, asset.path);
            actions.applyGeneratedTake(asset.id, { path: url, width: size.width, height: size.height, duration: size.duration, createdAt: Date.now(), settings }, { modelName: engine, tool: name, size: measuredSize(size) }, clip.id);
            const landedTakes = selectAssets(getState()).find((a) => a.id === asset.id)?.takes?.length ?? 0;
            usage(true);
            gpuToolJobEnd(jobId);
            const wh = size.width && size.height ? `${size.width}×${size.height}` : 'size unread';
            showToast(`${name}: done — a new take on this clip (${wh}).`, 'success');
            return { ok: true, clipId: clip.id, take: landedTakes, engine, recipe: spec.recipe,
                width: size.width, height: size.height, fileSeconds: size.duration, master: settings[MASTER_NAME],
                makes, seed: Number(inputs.seed), readBack: spec.readBack, sourceTake: from.take, sourceKey: from.key, ...(opts.takeId ? { sourceTakeId: opts.takeId } : {}), ...(settings[MASTER_KEY] || settings[EXR_KEY] ? { masterKey: settings[MASTER_KEY] || settings[EXR_KEY] } : {}), madeWith };
        } catch (e) {
            usage(false);
            const msg = e instanceof Error ? e.message : String(e);
            return fail(msg, e instanceof ComfyUnreachableError ? 'network' : 'engine-refused');
        }
    }, [actions, getState]);

    useEffect(() => {
        registerGpuToolRunner((toolId, clipId, opts) => runGpuTool(toolId, clipId, opts));
        const onGpuTool = (e: Event) => {
            const d = (e as CustomEvent<{ toolId: ClipToolId; clipId: string; words?: string; outputSize?: GpuOutputSize; settings?: MakerChoices; takeId?: string }>).detail;
            void runGpuTool(d.toolId, d.clipId, { words: d.words, outputSize: d.outputSize, ...(d.settings ? { settings: d.settings } : {}), ...(d.takeId ? { takeId: d.takeId } : {}) });
        };
        window.addEventListener('storytown:gpu-tool', onGpuTool);
        return () => { registerGpuToolRunner(null); window.removeEventListener('storytown:gpu-tool', onGpuTool); };
    }, [runGpuTool]);

    // AD/MCP door (one action, two doors): the SAME function the take's "Make it 4K" calls.
    useEffect(() => {
        registerUpscaleMaker((id, target) => upscale4k(id, target));
        return () => registerUpscaleMaker(null);
    }, [upscale4k]);

    useEffect(() => {
        const onUpscale4k = (e: Event) => {
            const d = (e as CustomEvent<string | { id: string; target?: FinishTarget }>).detail;
            void (typeof d === 'string' ? upscale4k(d) : upscale4k(d.id, d.target));
        };
        window.addEventListener('storytown:upscale-segment-4k', onUpscale4k);
        return () => window.removeEventListener('storytown:upscale-segment-4k', onUpscale4k);
    }, [upscale4k]);

    // AD/MCP door (handoff step 3): the SAME run the card's Make it calls, with what's wired into the card.
    useEffect(() => {
        registerSegmentMaker((id, pin) => {
            const w = useSegmentWired.getState().byId[id] ?? {};
            return run(id, { startFrame: w.wiredStart, endFrame: w.wiredEnd, direction: w.wiredDirection }, pin);
        });
        return () => registerSegmentMaker(null);
    }, [run]);

    useEffect(() => {
        // detail: the segment id, or { id, wired } when the canvas resolved what is wired into the card
        const onMake = (e: Event) => {
            const d = (e as CustomEvent<string | { id: string; wired?: SegmentWired }>).detail;
            if (typeof d === 'string') void run(d); else void run(d.id, d.wired ?? {});
        };
        window.addEventListener('storytown:make-segment', onMake);
        // Shot card right-click → New Take: make the same shot again with what is wired into it
        // (every result is a take; the old one stays one click away).
        const onNewTake = (e: Event) => {
            const nodeId = (e as CustomEvent<{ nodeId?: string }>).detail?.nodeId ?? '';
            const id = nodeId.replace(/^segment-/, '');
            const w = useSegmentWired.getState().byId[id] ?? {};
            void run(id, { startFrame: w.wiredStart, endFrame: w.wiredEnd, direction: w.wiredDirection });
        };
        window.addEventListener('storytown:segment-new-take', onNewTake);
        return () => {
            window.removeEventListener('storytown:make-segment', onMake);
            window.removeEventListener('storytown:segment-new-take', onNewTake);
        };
    }, [run]);

    /* Land an already-SAVED take (durable url from keepResult) on its shot: a new take on the shot's
       clip, or its first clip. Shared by the resume sweep and "Try saving again". Clears pendingJob +
       unsavedTake in the same write that lands it (exactly once). */
    const landSavedTake = useCallback(async (segmentId: string, sn: Segment, url: string, engine: string, madeWith?: MadeWith, extraRows?: Record<string, string>): Promise<void> => {
        const size = await probeMedia(url, 'video');
        const st = getState();
        const tl = selectActiveTimeline(st);
        if (!tl || tl.id !== sn.timelineId) throw new Error('Open the timeline this shot belongs to, then try again.');

        const existing = landingClip(sn, tl);
        if (existing && existing.assetId) {
            const asset = selectAssets(st).find(a => a.id === existing.assetId);
            if (!asset) { useSegments.getState().update(segmentId, { status: 'failed', error: 'The shot\u2019s media record is missing.', pendingJob: undefined, unsavedTake: undefined }); return; }
            pinAssetPath(asset.id, asset.path);
            actions.applyGeneratedTake(asset.id, { path: url, width: size.width, height: size.height, duration: size.duration, createdAt: Date.now(), settings: { ...takeSettings(sn, engine, size), ...(madeWith ? madeWithRows(madeWith, { typed: sn.prompt ?? '', sent: sn.prompt ?? '', rewrites: [] }) : {}), ...extraRows } }, { modelName: engine, size: measuredSize(size) }, existing.id);
            await soundFollowsTake(existing.id, existing.assetId, url);
            useSegments.getState().update(segmentId, { clipId: existing.id, status: 'done', pendingJob: undefined, unsavedTake: undefined });
            useToastStore.getState().showToast(`A take landed — ${engine} finished making it.`, 'success');
            return;
        }

        const trackIndex = tl.tracks.findIndex(t => t.id === sn.trackId);
        if (trackIndex < 0) { useSegments.getState().update(segmentId, { status: 'failed', error: 'The track this shot was on is gone.', pendingJob: undefined, unsavedTake: undefined }); return; }
        const assetId = `seg-asset-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const asset: Asset = {
            id: assetId, type: 'video', path: url, prompt: sn.prompt, resolution: size.width && size.height ? `${size.width} × ${size.height}` : '',
            duration: size.duration ?? sn.duration, width: size.width, height: size.height, createdAt: Date.now(),
            takes: [{ path: url, createdAt: Date.now(), width: size.width, height: size.height, duration: size.duration, settings: { ...takeSettings(sn, engine, size), ...(madeWith ? madeWithRows(madeWith, { typed: sn.prompt ?? '', sent: sn.prompt ?? '', rewrites: [] }) : {}), ...extraRows } }], activeTakeIndex: 0,
        };
        actions.insertGeneratedGapAsset({ gap: { trackIndex, startTime: sn.start, endTime: sn.start + canonicalLength(sn.job, sn.duration) }, asset, createAudio: false });
        const after = selectActiveTimeline(getState());
        const clip = after?.clips.find(c => c.assetId === asset.id && c.type !== 'audio');
        if (!clip) { useSegments.getState().update(segmentId, { status: 'failed', error: 'The shot landed but could not be placed on the timeline.', pendingJob: undefined, unsavedTake: undefined }); return; }
        useSegments.getState().update(segmentId, { clipId: clip.id, status: 'done', pendingJob: undefined, unsavedTake: undefined });
        useToastStore.getState().showToast(`A take landed — ${engine} finished making it.`, 'success');
    }, [actions, getState]);

    /* ─── Lost-clip fix (t_f88a92d1): resume a pending take ─────────────────────────────────
       A shot whose job outlived our poll loop keeps `pendingJob` (already billed, still running
       — see segments.ts). Poll it via /api/studio-bridge mode:'poll' and land the clip through
       the SAME two paths `run()` uses (new take vs. first take), so it is kept durably
       (keepResult → putMediaToBin/MediaKey, never a blob-only URL) exactly once: `pendingJob` is
       cleared in the SAME store write that lands the result, so a concurrent/duplicate tick that
       re-reads the segment afterwards sees nothing pending and does nothing. Never calls animate()
       again — never a second paid job. */
    const resumePending = useCallback(async (segmentId: string): Promise<void> => {
        if (resumeInFlight.has(segmentId)) return;
        resumeInFlight.add(segmentId);
        try {
            const seg = useSegments.getState().segments.find(s => s.id === segmentId);
            const pj = seg?.pendingJob;
            if (!seg || !pj) return;
            shotJobPending(seg); // after a reload: back in the job list, real start time kept
            // Nothing costs anything until the project this shot belongs to is actually open —
            // check BEFORE the poll/download, not after (a closed project used to still poll +
            // download the clip every 15 s sweep, then bail at the very end).
            const tl0 = selectActiveTimeline(getState());
            if (!tl0 || tl0.id !== seg.timelineId) return; // not open right now — try again next sweep
            const res = await fetch('/api/studio-bridge', {
                method: 'POST', headers: await getAuthHeaders(),
                body: JSON.stringify({ mode: 'poll', pollToken: pj.pollToken, providerKeys: getProviderConfig() }),
            });
            const data = await res.json().catch(() => ({}));
            const outcome = parsePollResult(res.ok, res.status, data);
            if (outcome.kind === 'pending') { shotJobPollTick(segmentId, data); return; } // still running — place in line when the maker says

            // Re-read AFTER the poll (it can take a moment) — never land on a shot that moved on,
            // never double-land if another tick already resolved this exact job.
            const segNow = useSegments.getState().segments.find(s => s.id === segmentId);
            if (!shouldLandResume(segNow, pj.jobId)) return;

            if (outcome.kind === 'failed') {
                const engine = pendingEngineName(segNow!.pendingJob);
                useSegments.getState().update(segmentId, { status: 'failed', error: outcome.message, pendingJob: undefined });
                shotJobFail(segmentId, `${engine} couldn\u2019t finish this take: ${outcome.message}`, 'unknown', engine);
                useToastStore.getState().showToast(`${engine} couldn\u2019t finish this take: ${outcome.message}`, 'error');
                return;
            }
            // VIDEO-GRID ledger: a resumed long job is billed on THIS poll — write it to the browser's usage list once
            // (shouldLandResume above guarantees a single landing per job). It used to write nothing client-side.
            let usageId: string | undefined;
            try { usageId = (await import('@/lib/fetchAI')).recordUsageFromResponse(data); } catch { /* ledger is best-effort */ }
            const sn = segNow!; // shouldLandResume(segNow, ...) above guarantees seg + pendingJob are set
            const engine = pendingEngineName(sn.pendingJob);
            shotJobSaving(segmentId);
            let url: string;
            try {
                url = await saveMakerResult(outcome.url, 'video', engine, `${engine} — ${sn.prompt.slice(0, 40)}`);
            } catch (e) {
                // Made + paid, save failed → keep the result URL (Try saving again), stop polling. Loud.
                const msg = e instanceof Error ? e.message : String(e);
                const reason = e instanceof MadeNotSavedError ? msg : `${engine} made this take but StoryTown couldn\u2019t save it: ${msg}`;
                useSegments.getState().update(segmentId, { status: 'failed', error: reason, pendingJob: undefined, unsavedTake: { url: outcome.url, engineName: engine, reason, madeAt: Date.now() } });
                shotJobFail(segmentId, reason, 'yes', engine);
                useToastStore.getState().showToast(reason, 'error');
                return;
            }
            await landSavedTake(segmentId, sn, url, engine, outcome.madeWith, { ...makerDraftRows(outcome.makerDraft, effectivePick(sn)), ...(sn.pendingJob?.takeRows ?? {}) });
            // FIX N1 (KC9-7): the resumed take is saved — its wait = the make's start (pendingJob.startedAt) → now.
            if (usageId && sn.pendingJob?.startedAt) stampFinishedWait(usageId, sn.pendingJob.startedAt);
            settleShotJob(segmentId, engine);
        } catch (e) {
            console.warn(`[segments] resume poll error for ${segmentId} (will retry):`, e);
        } finally {
            resumeInFlight.delete(segmentId);
        }
    }, [landSavedTake]);

    // Resume on project load, and every ~15 s while any shot is pending; stops sweeping once none are.
    useEffect(() => {
        const sweep = () => {
            for (const s of useSegments.getState().segments) if (s.pendingJob) void resumePending(s.id);
        };
        sweep();
        const id = setInterval(sweep, 15000);
        return () => clearInterval(id);
    }, [resumePending]);

    /* "Try saving again": re-download the maker's kept result URL and land it — NEVER re-runs the
       maker (no second charge). Failure stays loud and keeps the URL for another try. */
    const retrySave = useCallback(async (segmentId: string): Promise<void> => {
        const seg = useSegments.getState().segments.find(s => s.id === segmentId);
        const u = seg?.unsavedTake;
        if (!seg || !u) { useToastStore.getState().showToast('This shot has no made-but-unsaved take.', 'warning'); return; }
        useSegments.getState().update(segmentId, { status: 'generating', error: undefined });
        shotJobStart(segmentId, { engine: u.engineName, phase: 'saving', note: 'downloading the made take again, saving it and reading it back' });
        try {
            const url = await saveMakerResult(u.url, 'video', u.engineName, `${u.engineName} — ${seg.prompt.slice(0, 40)}`);
            await landSavedTake(segmentId, seg, url, u.engineName);
            settleShotJob(segmentId, u.engineName);
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            useSegments.getState().update(segmentId, { status: 'failed', error: msg, unsavedTake: { ...u, reason: msg } });
            shotJobFail(segmentId, msg, 'yes', u.engineName);
            useToastStore.getState().showToast(msg, 'error');
        }
    }, [landSavedTake]);

    useEffect(() => {
        const onRetry = (e: Event) => { const id = (e as CustomEvent<string>).detail; if (id) void retrySave(id); };
        window.addEventListener('storytown:segment-retry-save', onRetry);
        return () => window.removeEventListener('storytown:segment-retry-save', onRetry);
    }, [retrySave]);
}

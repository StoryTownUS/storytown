/* ═══════════════════════════════════════════════════════════════
   Assistant Director — Muybridge (read door), handoff step 1, 2026-10-18
   ───────────────────────────────────────────────────────────────
   readTimeline: what is on the Muybridge timeline right now — tracks,
   clips, shots (segments), playhead, in/out, selection — by id.
   Reads the SAME editor state the screen shows, through the handle the
   editor registers while mounted (components/vpb/ltx/muybridge-handle).
   Muybridge closed → a loud "open it first", never an empty answer.
   ═══════════════════════════════════════════════════════════════ */

import { usualWords } from '@/lib/job-status/job-status';
import { madeWithLine } from '@/lib/maker-readback';
import { takeGrade, draftLine, finishRefusal } from '@/lib/draft-finish';
import { takeHowWords } from '@/components/vpb/ltx/take-label';
import type { ADTool, ADToolResult } from './ad-types';
import { untilJobAccepted, acceptedJob, startedResult, pastRunsWait } from './ad-background-job';
import { shotJobId, gpuId } from '@/lib/job-status/segment-jobs';
import { getMuybridgeReader, getImportOpener, setPendingImport, getSegmentAdder, getSegmentMaker, getUpscaleMaker, showShotOnCanvas, getClipChanger, getCreateShots, getTakeSwitcher, getTrackAdder, tracksHoldingClips, getTimelineOrderSetter, getPlayOrderReader, getCanvasConnector, getShotTimelineSender, getCanvasDisconnector, getToolCardAdder, getCardToolCardAdder, getCanvasCardDoors, soundClipOnOpenTimeline } from '@/components/vpb/ltx/muybridge-handle';
import * as muybridgeHandle from '@/components/vpb/ltx/muybridge-handle';
import { getGpuToolRunner, getClipKeyReader } from '@/components/vpb/ltx/muybridge-handle';
import { LTX_GPU_TOOLS, takeIdForNumber, gpuToolSized, gpuToolMakes, gpuMakesText, proresHasAlpha, exrZipFacts, MASTER_KEY, EXR_KEY, gpuVideoPixels, type GpuOutputSize } from '@/lib/ltx-gpu-tools';
import { lengthRangeWords, startModesOf } from '@/lib/studio-bridge/reference-images';
import { CAPABILITY_MAP as MENU_LIST } from '@/lib/menu-models'; // already loaded by muybridge-handle
import { gpuToolRows, gpuToolsLine, gpuToolNames } from '@/lib/clip-tools';
/** A GPU tool's plain name (its menu row, minus "(your GPU)") — what the director reads, never the id. */
const plainToolName = (id: string): string => (gpuToolRows().find((r) => r.id === id)?.name ?? id).replace(/\s*\(your GPU\)\s*$/i, '');
import type { ClipToolId } from '@/lib/clip-tools';
import { useProjectStore } from '@/stores/project-store'; import { acceptVideoWarn, noteVideoWarn, videoWarn, warnOnlyAsk } from './ad-pay-warnings';
import { toolEngines, type ToolEnginesOptions } from '@/lib/studio-bridge/tool-engines';
import { browserTruthContext } from '@/lib/studio-bridge/browser-truth';
import { doorTruth, doorPriceWords, hasNoCanvasCard, noCardYetWords, jobWords as catalogJobWords } from './ad-model-catalog';
import { FINISHING_CARDS, FINISHING_KINDS, finishingSpecForNodeType, type FinishingKind } from '@/components/vpb/finishing-cards';
import { GRADE_CARD, GRADE_EXACT_LABEL } from '@/components/vpb/grade-card';
import type { GridJob } from '@/lib/studio-bridge/grid';
import { isSoundJob, isSoundLinked, canvasFieldsFromWires } from '@/lib/segments';
import { JOB_LABEL, TOOL_NAME, plainModelName, isGpuModel, type Job, type KeyName } from '@/lib/capability-map';
import { startFromJob, START_FROM_JOB, shotEngines, shotJobLabel } from '@/lib/shot-video-plan';
import { resolveEngine, closestEngines, engineLabel, type EngineView } from '@/lib/engine-names';
import { VIDEO_PRICING } from '@/lib/studio-bridge/video-pricing';
import { gridCellByMenuId } from '@/lib/studio-bridge/grid';
import { binItemName, shotName, storyboardShotName, storyboardCodeOf } from './ad-plain-names';
import { useSegments as segmentsNow } from '@/stores/segment-store';
import { resolveTarget, severalQuestion } from './ad-lookup';
import { jobTurns } from '@/stores/ad-conversation-store';
import { RATES_NOT_PRICES, sayUsd, costAsked } from './ad-job-quote';
import { CAMERA_MOVES, shapeFromWord } from '@/lib/shot-choices';
import { setShotStyleLora, styleLoraEngineOk, STYLE_LORA_DEFAULT_STRENGTH } from '@/lib/style-lora';
import { BIBLE_LORA, loraAskFromWords, shotLora, shotLoraWords } from '@/lib/project-lora';
import { outputPlan, applyOutputPick, currentPick, MAKER_DEFAULT, type OutputPlan, type OutputField, type OutputPick } from '@/components/vpb/tool-output';
import {
    MERGE_MODES, MERGE_MODE_LABELS, DEFAULT_MERGE_SETTINGS, validateMergeSettings,
    type MergeMode, type MergeSettings,
} from '@/lib/compose-merge/merge-graph';
// TOOLS-AD5: the tool-card picks (engine lists, settings/Output checks, words, the ONE write) live in
// ad-tool-card-picks.ts — shared by makeToolCard and setToolCard. Re-exported names keep old imports working.
import {
    type ToolCardRunDeps, type ToolCardKind, TOOL_CARD_KINDS, toolCardKindOf, engineId, jobEngines, matteEngines, gradeEngines,
    engineList, findEngineRow, applyMergeSettingsPatch, mergeSettingsWords, engineInfoFor, describeRequestedPicks, pickedWords,
    writeToolCardPicks, toolCardShownWords, toolCardName, hasToolCardPicks, isExactGradeWord, isExactGradePicked, GRADE_EXACT_SETTING_KEYS,
} from './ad-tool-card-picks';
export { TOOL_CARD_KINDS, MERGE_SETTINGS_KEYS_FOR_TEST, resolveOutputPickId, type ToolCardRunDeps } from './ad-tool-card-picks';
/** AD-F15: "Shot N" for the director's line (the id stays in `message` / `data` for the model). */
async function liveShotName(segmentId: string): Promise<string> {
    const { useSegments } = await import('@/stores/segment-store');
    return shotName(segmentId, useSegments.getState().segments);
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const t = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
const r3 = (s: number) => Math.round(s * 1000) / 1000;

export const readTimeline: ADTool = {
    key: 'readTimeline',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'muybridge',
    label: 'Read the Muybridge timeline',
    description:
        "Read what is on the Muybridge timeline right now: the open timeline, its tracks (id, kind, name), every clip " +
        '(id, track, start/end seconds, name, source in/out, take), the shots/segments (id, job, range, status, prompt, ' +
        'engine — and, on a Keyframes to Video shot, `keyframes`: its pictures and their times in the shot, in time ' +
        'order, which is what to read for "what are shot N\'s keyframe times"), ' +
        'the playhead, in/out marks and the selected clips. The result OPENS with the shot list — one line per ' +
        'shot in time order: its number (say "shot 3"), its id (use THIS id, never the number, to target a shot), its ' +
        'start–end seconds, its kind, its model, whether it is still linked to its music, and whether it is made. ' +
        'Read-only and free. Muybridge must be open — if it ' +
        "isn't, this says so (offer openSection muybridge). Refer to clips and tracks by their id, never by position.",
    classification: 'reversible',
    params: [],
    run: () => {
        const read = getMuybridgeReader();
        if (!read) {
            return { ok: false, message: 'Muybridge is not open, so I can\'t see the timeline. Open Muybridge first (openSection muybridge), then ask again.' };
        }
        let snap;
        try { snap = read(); } catch (e) {
            return { ok: false, message: `Couldn't read the Muybridge timeline: ${e instanceof Error ? e.message : String(e)}` };
        }
        if (!snap.timeline) return { ok: true, message: 'Muybridge is open but has no timeline yet.', data: snap };
        const v = snap.tracks.filter((x) => x.kind === 'video').length;
        const a = snap.tracks.filter((x) => x.kind === 'audio').length;
        const made = snap.segments.filter((s) => s.status === 'done').length;
        const msg = `"${snap.timeline.name}": ${snap.clips.length} clip${snap.clips.length === 1 ? '' : 's'} on ${v} video + ${a} sound tracks, ` +
            `${t(snap.length)} long; ${snap.segments.length} shot${snap.segments.length === 1 ? '' : 's'} (${made} made)` +
            `${snap.drafts ? `, ${snap.drafts} draft${snap.drafts === 1 ? '' : 's'}` : ''}. Playhead ${t(snap.playhead)}` +
            `${snap.selectedClipIds.length ? `, ${snap.selectedClipIds.length} selected` : ''}.`;
        // AD-1 (Hole 3): the shot ids go in the MESSAGE too — the message is never cut by the note cap,
        // so the AD always has the real ids to target ("shot 3" → its id). The compact list itself is
        // built by the handle's own reader (shotLines), never here.
        const shots = snap.shots?.length ? `\nShots (by time):\n${snap.shots.join('\n')}` : '';
        // H-RT-7 (2026-11-13): EVERY clip goes in the message too (one compact line each) — in the data JSON the
        // studio-note cap cut an 18-clip timeline before A4/A7, so the AD could not find later clip ids.
        const clips = snap.clips.length ? `\nClips (by time — every clip, ${snap.clips.length}):\n${clipLines(snap.clips).join('\n')}` : '';
        return { ok: true, message: msg + shots + clips, data: snap };
    },
};

/** H-RT-7: one short line per clip — id, track, start–end and length, name, take — never cut. Pure (tested). */
export function clipLines(clips: readonly { id: string; trackName: string | null; trackId: string | null; start: number; end: number; duration: number; name: string; take?: number; muted?: boolean; on?: boolean }[]): string[] {
    return clips.map((c) => {
        const name = c.name.replace(/\s+/g, ' ');
        // rehearsal 5 G5: every clip says on / off (the clip menu's Enable / Disable — off plays and exports nothing).
        return `${c.id} · ${c.trackName ?? c.trackId ?? 'no track'} · ${c.start}–${c.end} s (${c.duration} s) · ${name.length > 60 ? `${name.slice(0, 60)}…` : name}` +
            `${c.take != null ? ` · take ${c.take}` : ''}${c.muted ? ' · muted' : ''}${c.on === false ? ' · OFF (turned off — plays nothing)' : c.on ? ' · on' : ''}`;
    });
}

/* ─── listBin (AD-7, 2026-10-23) — the AD's door onto the Bin's inventory ───
   ONE ACTION, TWO DOORS: this calls `listBinAssets` (`@/lib/bin-store`), the SAME
   listing the Bin panel's grid is built from — the panel reads `useBinAssets()`
   (→ the identical `project.binAssets` array), and both classify through the shared
   `binAssetKind`. Never an AD-only copy of the Bin's inventory, so the director and
   the Bin can never disagree about what is in it. Read-only, reversible and free:
   it answers "what stills are in my Bin?" so a picture can be named by its MediaKey. */

export const listBin: ADTool = {
    key: 'listBin',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'project',
    label: 'See what is in the Bin',
    description:
        "List the pictures, clips and sound in the Bin — one line per asset: its name, kind (still / video / audio), " +
        'its durable MediaKey (USE THIS to wire a picture or sound onto a shot, e.g. setSegmentPicture), and its size ' +
        '(and length for a clip or sound). This is the SAME inventory the Bin panel shows — read-only, reversible and ' +
        "free. Filter with kind ('still' | 'video' | 'audio') and/or bin (a Bin folder's id or label). Every row also " +
        'carries the asset id — refer to an asset by THAT id, never by its position in the list.',
    classification: 'reversible',
    params: [
        { id: 'kind', type: 'enum', options: ['still', 'video', 'audio'], description: 'Only assets of this kind (Stills / Videos / Audio).' },
        { id: 'bin', type: 'string', description: 'Only assets in this Bin folder (its id, or its label).' },
    ],
    run: async (args) => {
        const kind = args.kind === 'still' || args.kind === 'video' || args.kind === 'audio' ? args.kind : undefined;
        if (args.kind != null && !kind) {
            return { ok: false, message: `kind must be "still", "video" or "audio" — got "${String(args.kind)}".` };
        }
        const bin = typeof args.bin === 'string' && args.bin.trim() ? args.bin.trim() : undefined;
        const { listBinAssets } = await import('@/lib/bin-store');
        let rows;
        try {
            rows = await listBinAssets({ kind, bin });
        } catch (e) {
            // A bad folder name is a plain answer, not a crash.
            return { ok: false, message: e instanceof Error ? e.message : String(e) };
        }
        if (rows.length === 0) {
            const what = kind ? `${kind} assets` : 'assets';
            const where = bin ? ` in the "${bin}" folder` : '';
            // Say WHY it's empty — is the Bin genuinely empty, or did the filter miss?
            const { readBinAssets } = await import('@/lib/bin-store');
            const total = readBinAssets().length;
            if (total === 0) return { ok: true, message: 'The Bin is empty — there are no pictures, clips or sound in it yet.', data: { rows: [] } };
            return { ok: true, message: `No ${what}${where} in the Bin (it holds ${total} asset${total === 1 ? '' : 's'} in all).`, data: { rows: [] } };
        }
        // A still's picture size (AD-F13): bin-store read it once (saved size / recipe / decoded file, then saved on
        // the asset), so the Bin panel and this list agree. Unreadable → said plainly, never a blank.
        // AD-F15: every line names each item as its Bin card does (its label) — never the slate file name
        // ("StoryiSign-inArt_Layer1-emptydoorway_1n3tb"; it stays in data.rows[].name). The model's line keeps the
        // MediaKey + id it needs for its calls; the director's line (`say`) has neither.
        const { readBinAssets: readNow } = await import('@/lib/bin-store');
        const labelOf = new Map(readNow().map((a) => [a.id, a.label]));
        const locOf = new Map(readNow().map((a) => [a.id, a.entityId]));
        const nameOf = (id: string) => binItemName({ label: labelOf.get(id) });
        const lines = rows.map((r) => {
            // bin-3d-sets: ONE row per 3D set, the Bin card's own words ("Rosie's Diner — 3D set · 360 + walk-in · 21 MB").
            if (r.set3dLine) return { model: `${nameOf(r.id)} · ${r.set3dLine} — 3D set (open it with openLocationSet, location ${locOf.get(r.id) ?? 'unknown'}) [id ${r.id}]`, said: `${nameOf(r.id)} · ${r.set3dLine}` };
            const size = r.sizeBytes != null ? `${(r.sizeBytes / 1024 / 1024).toFixed(2)} MB` : 'size unknown';
            const dur = r.durationSec != null ? `, ${r.durationSec.toFixed(1)} s` : '';
            const px = r.kind !== 'still' ? ''
                : r.width && r.height ? `${r.width}x${r.height}, `
                : r.sizeBytes != null ? "picture size unknown (couldn't read the file), " : '';
            const bytes = r.kind === 'still' && r.sizeBytes == null ? "size unknown (couldn't read the file)" : size;
            return {
                model: `${nameOf(r.id)} — ${r.kind} — ${r.mediaKey} (${px}${bytes}${dur}) [id ${r.id}]`,
                said: `${nameOf(r.id)} — ${r.kind} (${px}${bytes}${dur})`,
            };
        });
        const head = `${rows.length} asset${rows.length === 1 ? '' : 's'} in the Bin${bin ? ` ("${bin}")` : ''}${kind ? ` — ${kind} only` : ''}:`;
        return {
            ok: true,
            message: `${head}\n${lines.map((l) => l.model).join('\n')}`,
            say: `${head}\n${lines.map((l) => l.said).join('\n')}`,
            data: { rows },
        };
    },
};

/* ─── importTimeline (step 2) ─── */

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

/** Pure: what a parsed timeline holds, in the director's words (tested). */
export function describeParsedTimeline(p: import('@/vendor/ltx-editor/frontend/lib/timeline-import').ParsedTimeline): string {
    const v = p.clips.filter((c) => c.trackType === 'video').length;
    const a = p.clips.length - v;
    const files = p.mediaRefs.length;
    return `"${p.name}": ${p.clips.length} clip${p.clips.length === 1 ? '' : 's'} (${v} picture, ${a} sound) on ` +
        `${p.videoTrackCount} video + ${p.audioTrackCount} sound tracks, ${mmss(p.duration)} long, ${Math.round(p.fps * 100) / 100} fps; ` +
        `${files} media file${files === 1 ? '' : 's'} to point at on your drive.`;
}

export const importTimeline: ADTool = {
    key: 'importTimeline',
    area: 'muybridge',
    label: 'Load a timeline into Muybridge',
    description:
        'Load an edit from Premiere / Resolve / Final Cut (FCP 7 XML or .fcpxml) into Muybridge. Opens the editor\'s OWN ' +
        'Import Timeline window (same as File → Import Timeline) with the file already read, so the director points at ' +
        'the media folder and clicks Import — nothing lands until they do. Ask "Load this into Muybridge?" first. ' +
        'Muybridge must be open (offer openSection muybridge). Pass the file text and name.',
    classification: 'reversible',
    params: [
        { id: 'xml', type: 'string', required: true, description: 'The full text of the .xml / .fcpxml file.' },
        { id: 'fileName', type: 'string', required: true, description: 'The file name, e.g. "cut.xml".' },
    ],
    run: async (args) => {
        const xml = String(args.xml ?? '');
        const fileName = String(args.fileName ?? 'timeline.xml');
        if (/\.aaf$/i.test(fileName)) {
            return { ok: false, message: 'AAF can\'t be read. Export the timeline as FCP 7 XML (Premiere: File → Export → Final Cut Pro XML; Resolve: File → Export Timeline → FCP 7 XML).' };
        }
        const { parseTimelineXml } = await import('@/vendor/ltx-editor/frontend/lib/timeline-import');
        let parsed;
        try { parsed = parseTimelineXml(xml, fileName); } catch (e) {
            return { ok: false, message: `Couldn't read "${fileName}" as a timeline: ${e instanceof Error ? e.message : String(e)}` };
        }
        if (!parsed || !parsed.clips.length) {
            return { ok: false, message: `"${fileName}" isn't a timeline I can read (no clips found). Export it as FCP 7 XML.` };
        }
        const open = getImportOpener();
        if (!open) {
            return { ok: false, message: `I read it — ${describeParsedTimeline(parsed)} But Muybridge is not open. Open Muybridge first (openSection muybridge), then drop the file again.` };
        }
        setPendingImport({ parsed, fileName });
        open();
        return {
            ok: true,
            message: `${describeParsedTimeline(parsed)} The Import Timeline window is open: click "Search Folder" to point at the media, then Import. Nothing is loaded until you click Import.`,
            data: { name: parsed.name, clips: parsed.clips.length, videoTracks: parsed.videoTrackCount, audioTracks: parsed.audioTrackCount,
                duration: Math.round(parsed.duration * 1000) / 1000, fps: Math.round(parsed.fps * 100) / 100, mediaToLink: parsed.mediaRefs.map((m) => m.name) },
        };
    },
};

/* ─── makeSegment (step 3) — the bottom bar's "new shot here" + the card's Make it, one function each ─── */

const MAKE_JOBS = ['text-to-video', 'image-to-video', 'first-last-frame', 'audio-to-video', 'text-to-speech', 'text-to-music', 'text-to-sfx'] as const;
/* LIST_JOBS: every job the capability map knows — for the READ-ONLY engine list only (it makes nothing).
   TRAP: the list once took MAKE_JOBS, so "is MiniMax H3 Max Lip Sync / Recast available?" checked the
   audio-to-video list and answered "not available" while the rows were live. Making stays on MAKE_JOBS. */
const LIST_JOBS = [...MAKE_JOBS, 'keyframes', 'video-to-video', 'extend', 'retake', 'reframe', 'upscale-video',
    'video-to-audio', 'lipsync', 'hdr', 'text-to-image', 'image-edit', 'upscale-image', 'remove-background',
    'audio-to-audio'] as const;

/* ─── ADD, NEVER OVERRIDE (owner directive, 2026-10-23) ───────────────────────────────
   THE RULE: what the AD MAKES for the director lands on a NEW track — a new sound track for
   music / voice / SFX, a new video track for a picture or a video. It NEVER lands on a track
   holding the director's own clips, and it never removes / moves / re-times an existing clip
   unless the director's request named that exact change.

   The live case this fixes: asked to cut to the director's temp-soundtrack.wav (not on the
   machine), the AD made its own score (good) but dropped it onto the track holding the
   director's music and cut 8 shots to fit (bad). Making the score was right; taking that
   track was not.

   ONE ACTION, TWO DOORS: the new track comes from `getTrackAdder()` — the editor's OWN
   add-track action, the same one the timeline's "+ V / + A" buttons call. This module never
   invents a track. */

/** The track kind a job's RESULT lives on: sound jobs (voice/music/SFX) on a sound track,
 *  everything else (pictures, video) on a video track. */
export function trackKindForJob(job: Job): 'video' | 'audio' {
    return isSoundJob(job) ? 'audio' : 'video';
}

/** A no-recutter refusal — the one thing the AD must NOT do: take the whole cut apart to fit
 *  its own material. The separate-timeline feature comes later; until then, say so plainly. */
export const AD_NO_RECUT =
    "I didn't change your cut. Doing that would mean re-cutting the whole timeline to fit what I made, and I never take your edit apart on my own — that's a separate timeline, which isn't built yet. " +
    'Your material is exactly as you left it. Tell me the specific change you want (which clip, what changes) and I will make just that.';

/** Put AD-made material on a brand-new track of `kind`, through the editor's own add-track door.
 *  `userTrackId` = a track the DIRECTOR named: honoured as-is (that is the director asking for that
 *  exact change) — but never one holding their clips, which refuses loudly instead. */
async function placeOnNewTrack(
    kind: 'video' | 'audio',
    userTrackId?: string,
): Promise<{ ok: true; trackId?: string; trackName?: string; madeTrack: boolean } | { ok: false; error: string }> {
    const read = getMuybridgeReader();
    if (userTrackId) {
        // The director named the track. If it holds their clips, that is the one thing we refuse:
        // re-cutting their cut. A track they added on purpose and left empty is fine.
        const snap = read?.();
        const tl = snap?.tracks ?? [];
        const clips = snap?.clips ?? [];
        const held = tracksHoldingClips(tl.map((t) => ({ id: t.id })), clips.map((c) => ({ trackIndex: tl.findIndex((t) => t.id === c.trackId) })));
        const named = tl.find((t) => t.id === userTrackId || t.name === userTrackId);
        if (named && held.has(named.id)) {
            return { ok: false, error: `"${named.name}" already holds your clips, and I won't put my own take onto your cut. I only add to a NEW track — tell me if you want this exact change and I'll make just that.` };
        }
        return { ok: true, trackId: userTrackId, madeTrack: false };
    }
    const add = getTrackAdder();
    if (!add) {
        return { ok: false, error: `${kind === 'audio' ? 'Sound' : 'Video'} is made on the Muybridge timeline, and Muybridge is not open. Open Muybridge (openSection muybridge) and ask again.` };
    }
    const r = add(kind);
    // A track that could NOT be added is the one case where "just make it fit" would mean taking the
    // director's cut apart — refuse it plainly (DO #5) instead of ever re-cutting the timeline.
    if (!r.ok) return { ok: false, error: `${r.error} ${AD_NO_RECUT}` };
    return { ok: true, trackId: r.trackId, trackName: r.trackName, madeTrack: true };
}


/** Wire a picture into a NEW shot's first frame through the canvas's own door (setShotPicture), then
 *  READ THE CANVAS BACK: success only when the blue cable is really there. The new shot's card mounts
 *  a moment after it is added, so wait for it (up to ~3 s) instead of guessing. */
async function wireFirstPicture(segmentId: string, key: string): Promise<{ ok: true } | { ok: false; message: string }> {
    const { setShotPicture, readCanvasShotPictures } = await import('@/components/vpb/ltx/muybridge-handle');
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    for (let i = 0; i < 30 && !readCanvasShotPictures(segmentId); i++) await sleep(100);
    if (!readCanvasShotPictures(segmentId)) return { ok: false, message: "The new shot's card never appeared on the canvas, so its picture couldn't be wired." };
    let res: ReturnType<typeof setShotPicture>;
    try { res = setShotPicture(segmentId, 'first', key); } catch (e) { return { ok: false, message: e instanceof Error ? e.message : String(e) }; }
    if (!res || res.refused) return { ok: false, message: `The canvas refused the picture wire (${res?.refused ?? 'shot gone'}).` };
    for (let i = 0; i < 20; i++) {
        if (readCanvasShotPictures(segmentId)?.first === key) return { ok: true };
        await sleep(100);
    }
    return { ok: false, message: "The picture wire didn't stick on the canvas." };
}

/** "New shot here" — ONE function for the AD's free addShot AND the first half of the costly makeSegment
 *  (same placement rule, same picture wiring, same getSegmentAdder the bottom bar calls). Places a shot;
 *  never renders. 2026-10-25: before this, the AD could only add a shot by also paying for a take. */
type PlacedOn = { trackName?: string; madeTrack: boolean; kind?: 'video' | 'audio' };
type PlacedShot = { ok: true; segmentId: string; firstKey?: string; placedOn: PlacedOn } | { ok: false; message: string };
async function placeNewShot(args: Record<string, unknown>, opts: { empty?: boolean } = {}): Promise<PlacedShot> {
    const add = getSegmentAdder();
    if (!add) return { ok: false, message: 'Muybridge is not open. Open Muybridge first (openSection muybridge), then ask again.' };
    let firstKey: string | undefined;
    const prompt = String(args.prompt ?? '').trim();
    // H-RUN-37: an EMPTY shot (addShot) needs no words — the bottom bar's "new shot here" has none either.
    if (!prompt && !opts.empty) return { ok: false, message: 'Say what happens in the shot (prompt).' };
    const start = Number(args.start);
    if (!Number.isFinite(start) || start < 0) return { ok: false, message: 'Give where the shot starts on the timeline, in seconds (start).' };
    const job = (MAKE_JOBS as readonly string[]).includes(String(args.job)) ? (args.job as typeof MAKE_JOBS[number]) : 'text-to-video';
    const kind = trackKindForJob(job);
    const duration = args.duration == null ? (job === 'audio-to-video' ? a2vShotSeconds(args) ?? undefined : undefined) : Number(args.duration);
    let placedOn: PlacedOn;
    let trackId: string | undefined;
    if (opts.empty && !args.track) {
        // H-RUN-37: an empty shot (nothing made, nothing of the director's covered) goes where the bottom bar's
        // "new shot here" puts it — the first EXISTING track of its kind that is free at that time (addSegmentAt's
        // own pick). Only when every one is busy there does it add a track, and the reply says so.
        // G-11: a place the lookup found ("end of V1") = THAT track (`trackAt`, set by ad-target-check, never by the AD).
        placedOn = { madeTrack: false, kind };
        if (typeof args.trackAt === 'string' && args.trackAt) trackId = args.trackAt;
    } else {
        // ADD, NEVER OVERRIDE (DO #2): a shot the AD makes on its own lands on a NEW track of the
        // right kind — never on one holding the director's clips. A `track` arg IS the director
        // naming the place; it is honoured unless that track holds their clips (then: refuse, DO #3).
        const place = await placeOnNewTrack(kind, args.track ? String(args.track) : undefined);
        if (!place.ok) return { ok: false, message: place.error };
        placedOn = { trackName: place.madeTrack ? place.trackName : undefined, madeTrack: place.madeTrack, kind };
        trackId = place.trackId;
    }
    // The shot's PICTURE (t_1e667329): resolve it BEFORE anything is created or spent — the same
    // resolver as setSegmentPicture (pictureKeyFromArgs), so pictureShotId → the storyboard shot's own
    // media.imageRef and pictureKey → itself. Unresolvable or not in the vault → LOUD error, nothing made.
    // S25: a storyboard shot id links the new shot to that Storyboard shot BY ID (its package); starting from its
    // Ingredients needs no picture, so an unpictured storyboard shot is linked, not refused.
    const rowId = typeof args.pictureShotId === 'string' && args.pictureShotId.trim() ? args.pictureShotId.trim() : '';
    const row = rowId ? useProjectStore.getState().project?.shotRows?.find((r) => r.id === rowId) : undefined;
    // VIDEO-J2: an unpictured storyboard row is linked (its Start from is the director's pick, never invented here).
    const ingredientsOnly = !!row && !row.media?.imageRef && !(typeof args.pictureKey === 'string' && args.pictureKey.trim());
    const wantsPicture = !ingredientsOnly && ((typeof args.pictureShotId === 'string' && args.pictureShotId.trim()) || (typeof args.pictureKey === 'string' && args.pictureKey.trim()));
    if (wantsPicture) {
        const key = await resolvePictureKey({ shotId: args.pictureShotId, mediaKey: args.pictureKey });
        if (!key.ok) return { ok: false, message: key.error };
        const { getMedia } = await import('@/lib/media-store');
        let blob: Blob | null;
        try { blob = await getMedia(key.key); } catch { blob = null; }
        if (!blob) {
            return { ok: false, message: `That picture ("${key.key}") isn't in the media vault, so I can't wire it (it may have been deleted).` };
        }
        firstKey = key.key;
    }
    // An audio-to-video shot is made FROM a sound clip: wire its source (clipId + assetId + sourceIn),
    // by explicit soundClipId or the sound clip auto-detected under the range. Missing sound → LOUD error.
    // The picture is NOT written onto the segment here: the canvas's wiring pass wipes any picture
    // without a blue cable (live bug 2026-10-25: "picture wired" reported, nothing saved). It is
    // wired below through setShotPicture — the SAME door as the Properties picture slot.
    const addAt = (onTrack: string | undefined) => add({ start, duration, trackId: onTrack,
        job, prompt: prompt || undefined, modelPick: args.model ? String(args.model) : undefined,
        soundClipId: typeof args.soundClipId === 'string' && args.soundClipId.trim() ? args.soundClipId.trim() : undefined });
    let r = addAt(trackId);
    // ponytail: matched on segmentFromRange's own "Every … track is busy there" words — the one no-free-track answer.
    if (!r.ok && opts.empty && !args.track && /^Every (video|sound) track is busy there/.test(r.error)) {
        const place = await placeOnNewTrack(kind);
        if (!place.ok) return { ok: false, message: `${r.error} ${place.error}` };
        placedOn = { trackName: place.trackName, madeTrack: true, kind };
        r = addAt(place.trackId);
    }
    if (!r.ok) return { ok: false, message: r.error };
    if (opts.empty && !placedOn.madeTrack && !placedOn.trackName) {
        const tracks = getMuybridgeReader()?.()?.tracks ?? [];
        placedOn.trackName = tracks.find((t) => t.id === r.segment.trackId)?.name;
    }
    const segmentId = r.segment.id;
    if (row) (await import('@/stores/segment-store')).useSegments.getState().update(segmentId, { shotRowId: row.id });
    if (firstKey) {
        const wired = await wireFirstPicture(segmentId, firstKey);
        if (!wired.ok) {
            // Never leave a half-made shot claiming a picture it doesn't have: take it back out, loudly.
            const { useSegments } = await import('@/stores/segment-store');
            useSegments.getState().remove(segmentId);
            return { ok: false, message: `${wired.message} So I took the new shot back out — nothing was added.` };
        }
    }
    if (typeof args.aspect === 'string' && args.aspect) {
        const { useSegments } = await import('@/stores/segment-store');
        useSegments.getState().update(segmentId, { aspect: args.aspect });
    }
    return { ok: true, segmentId, firstKey, placedOn };
}

/** G-6 (live 2026-11-24: the film's own 2.39:1 was refused by a fixed 7-shape enum): a NEW shot's frame shape in the
 *  SAME words the shot card's Format menu and setShotFormat take (`shapeFromWord`: "2.39:1", "vertical", "film").
 *  Normalises `args.aspect` ("" / "film" = the film's own → dropped); not a W:H → the plain refusal. No shape list of
 *  its own: the engine snap (video-cell `doorAspects`, F-11b) then says on the pay card what the engine really makes. */
export function shotShapeArg(args: Record<string, unknown>): string | null {
    if (args.aspect == null || args.aspect === '') { delete args.aspect; return null; }
    const want = shapeFromWord(String(args.aspect));
    if (!want) { delete args.aspect; return null; }
    if (!/^\d+(\.\d+)?:\d+(\.\d+)?$/.test(want)) return `"${args.aspect}" is not a frame shape — say it like 2.39:1, 16:9, 9:16 or 1:1. Nothing was made.`;
    args.aspect = want;
    return null;
}

/* LTX-15: the shot card's Style LoRA slot as AD params — written by setShotStyleLora (lib/style-lora), the SAME
   function the slot calls; only LTX on the director's GPU takes one, any other engine is refused in plain words. */
export const STYLE_LORA_PARAMS: ADTool['params'] = [
    { id: 'styleLora', type: 'string', description: 'Style LoRA (LTX on your GPU only): a project LoRA by its Story Bible NAME (e.g. "Orchestra"), or a LoRA file on the GPU ("storytown/sal-look.safetensors"; a file not on the GPU is refused with the ones it has). "none" = no LoRA on this shot (beats the project default); "default" = back to the project default. Any other engine refuses it.' },
    { id: 'styleLoraStrength', type: 'number', description: 'Style LoRA strength, 0 to 2 (Lightricks\' default 1.0).' },
];
async function applyStyleLoraArgs(segmentId: string, args: Record<string, unknown>, engineName?: string) {
    if (args.styleLora == null && args.styleLoraStrength == null) return null;
    let lora: string | null | undefined;
    if (args.styleLora != null) { // words first: a project LoRA by its Bible name (lib/project-lora loraAskFromWords)
        const a = loraAskFromWords(useProjectStore.getState().project, args.styleLora);
        if ('error' in a) return { ok: false as const, error: a.error };
        lora = a.lora;
    }
    const onGpu = lora && lora !== 'none' && !lora.startsWith(BIBLE_LORA) ? await (await import('@/lib/ai/comfyui-client')).listLoras() : undefined;
    return setShotStyleLora(segmentId, { lora, ...(args.styleLoraStrength != null ? { strength: Number(args.styleLoraStrength) } : {}) }, { onGpu, engineName });
}

export const makeSegment: ADTool = {
    key: 'makeSegment',
    area: 'muybridge',
    label: 'Make a shot on the Muybridge timeline',
    description:
        'Put a new shot (segment) on the Muybridge timeline and MAKE it — the same "new shot here" as the bottom bar ' +
        'and the same Make it as the shot card (same engine choice, same settings, the user\'s own keys). Costly: it ' +
        'spends money on their key, so it asks first. ADD, NEVER OVERRIDE: a shot you make on your own lands on a NEW ' +
        'track of the right kind (video for a picture/video, sound for voice/music/SFX) and never on a track holding ' +
        'the director\'s clips; their material is left exactly as it was. Pass `track` ONLY when the director named ' +
        'that exact track, and never one holding their clips. Or pass segmentId to make an EXISTING shot again (a new take — ' +
        'nothing is overwritten). The shot\'s PICTURE can ride along at creation (pictureShotId / pictureKey) — it is ' +
        'wired as the first frame BEFORE the make fires, so the very first take carries the look reference. ' +
        'Returns what landed: clip id, take, engine, seconds, and where the new track is — or the real error. Use readTimeline ' +
        'first for track ids and free time. "Make shot 1B\'s video" when 1B already has a take = a NEW take (segmentId) — ' +
        'takes go to Versions, nothing is replaced; never answer "already made". Muybridge opens itself if it is not open.',
    classification: 'costly',
    params: [
        { id: 'segmentId', type: 'string', description: 'Make this existing shot again (new take). If given, the others are ignored.' },
        { id: 'job', type: 'enum', options: MAKE_JOBS, description: 'Kind of shot (default text-to-video).' },
        { id: 'prompt', type: 'string', description: 'What happens in the shot (or the words to speak / the sound).' },
        { id: 'start', type: 'number', description: 'Where on the timeline, in seconds.' },
        { id: 'duration', type: 'number', description: 'Length in seconds (default 5).' },
        { id: 'track', type: 'string', description: 'Track id or name (e.g. "V1"). Default: the first free track of the right kind.' },
        { id: 'model', type: 'string', description: 'Optional engine pick "manifestId|modelId" (as the card\'s Model menu). Omit when the director named no engine (best available).' },
        { id: 'engine', type: 'string', description: 'The engine the director NAMED — an id from listVideoEngines ("manifestId|modelId") or its name with its door ("LTX-2.5 Fast · fal"). With segmentId (a new take) the shot\'s own engine switches to it BEFORE the pay card, so the card and the run are that engine. Omit when none was named.' },
        { id: 'sort', type: 'enum', options: ['cheapest', 'best'], description: 'KR5-4: the director asked for the cheapest / best engine and named none — the app picks the #1 of the SAME ranking listVideoEngines says (sort), switches the shot to it before the card, and the result names it. Never pass engine and sort together.' },
        { id: 'cell', type: 'string', description: 'Set by the app\'s pay card (the exact engine it priced). Never set it yourself.' },
        { id: 'aspect', type: 'string', description: 'Optional frame shape for this shot (Properties → Format), like the shot card\'s Format menu: the film\'s own (e.g. 2.39:1), 16:9, 9:16, 1:1, 4:3, 3:2, 2:3, 21:9 … Default: the film\'s own. The pay card says the shape the engine really makes.' },
        { id: 'resolution', type: 'string', description: 'The size the director asked for THIS shot (480p / 720p / 1080p / 1440p / 4K, or pixels like 1280×720) — written to the shot\'s own Format. Default: the shot\'s own, else the engine\'s own default size (there is no film resolution). The pay card says the real pixels.' },
        { id: 'soundClipId', type: 'string', description: 'For job audio-to-video: the sound clip to make this shot from (a clip id from readTimeline). Default: the sound clip under the range.' },
        { id: 'pictureShotId', type: 'string', description: "The shot's picture (a storyboard shot id from readProject) — it rides along with the sound as the look reference, wired as the first frame before the make fires. It also links the new shot to that storyboard shot's package (with startFrom 'ingredients' a storyboard shot with no picture yet is fine)." },
        { id: 'pictureKey', type: 'string', description: "The shot's picture as a durable media key directly (e.g. \"shot-img:…\"). Overrides pictureShotId." },
        { id: 'startFrom', type: 'enum', options: ['first-frame', 'ingredients'], description: "VIDEO-J2, for a shot that makes a Storyboard shot — TWO LOCKED TOOLS the DIRECTOR picks: 'first-frame' = ONLY the storyboard shot's picture opens the video; 'ingredients' = ONLY the Story Bible pictures (people present, place, props) as references, no first frame. Pass it ONLY when the director's own words name it (this turn, or as the answer to your question \"First frame or Ingredients?\") — NEVER pick it yourself: if their words don't say it, leave it out and ask \"First frame or Ingredients?\" in words. The app refuses a guess. Omit = the shot's own choice (Properties → Start from); with none, THE APP decides from what the shot HAS (start-from-rule, owner 2026-11-27): only a picture (storyboard-made or brought in) → First frame; only Story Bible pieces (people / place / props with pictures) → Ingredients; BOTH → refused with \"Ask the director: First frame or Ingredients?\" (the director picks); NEITHER → a plain stop offering to make its picture. After an automatic pick the result's first line says it (\"Shot 1J starts from its storyboard picture (First frame).\") — say that line." },
        ...STYLE_LORA_PARAMS,
    ],
    // S25: the ask card lists what the engine will use and skip (the SAME plan the run sends); '' = the plain ask.
    ask: (args) => {
        const id = typeof args.segmentId === 'string' ? args.segmentId.trim() : ''; const p = id ? planAsks.get(id) : undefined;
        if (!p) return warnOnlyAsk(args);
        const q = `Make ${p.name} with ${p.model}? ${p.words} Go ahead${videoWarn(args) ? ' anyway' : ''}?`;
        shownPlans.set(id, { q, sig: p.sig });
        return q;
    },
    // H-RUN-97 (live: "LTX 2.5 Fast · fal · 720p" on Shot 1, last take Higgsfield → the card was Higgsfield twice): a
    // named engine for a NEW TAKE switches the shot's own pick to the named cell BEFORE the pay card is priced.
    // KR3-8: the precheck writes NOTHING (a Not now leaves the shot's engine, frame and words as they were).
    precheck: async (args) => {
        const refused = shotShapeArg(args) ?? linkedShotTarget(args, { byPicture: true }) ?? newShotPrecheck(args) ?? startFromPrecheck(args) ?? (await startFromRule(args)) ?? startFromJobPrecheck(args) ?? newShotStartGate(args) ?? (await sortPrecheck(args)) ?? (await switchShotPickTo(args, { dryRun: true })) ?? (await planPrecheck(args));
        noteHeldMake(args, refused);
        return refused;
    },
    run: async (args, ctx) => {
        const made = await placeAndMake(args, undefined, ctx?.card);
        // start-from-rule: the app's automatic pick is said first, in one line
        const r = typeof args.startFromSaid === 'string' ? { ...made, message: `${args.startFromSaid} ${made.message}` } : made;
        // KR5-4: the engine the app's ranking picked is the one to name — the card's, never the shot's old one.
        return r.ok && typeof args.sortPicked === 'string' ? { ...r, message: `${r.message} (${args.sortPicked} is the ${args.sort} engine by the app's ranking — the same list as listVideoEngines; say that name.)` } : r;
    },
};

/* ═══ VIDEO-J2 (owner 2026-11-17): "the user selects this, not the model" ═══
   Start from = TWO LOCKED TOOLS (First frame | Ingredients). The AD may set or pass one ONLY when the director's own
   words name it — this turn, or their answer to the AD's question. App-side refusal, not AD manners. */
type StartTool = 'first-frame' | 'ingredients';
const START_LABEL: Record<StartTool, string> = { 'first-frame': 'First frame', ingredients: 'Ingredients' };

/** A startFrom value or alias → the tool ("first frame", "picture" → first-frame; "bible pictures", "references" →
 *  ingredients). undefined = not one of them. */
export function startFromOf(v: unknown): StartTool | undefined {
    const w = String(v ?? '').trim().toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ');
    if (/^(the )?(first frame|picture|storyboard picture|shot picture)$/.test(w)) return 'first-frame';
    if (/^(the )?(ingredients?|bible pictures?|story bible pictures?|references?|reference pictures?|refs)$/.test(w)) return 'ingredients';
    return undefined;
}

/** The tool the director's words name (both or neither → undefined). Pure (tested). */
export function startFromAskedIn(words: string): StartTool | undefined {
    const w = ` ${words.toLowerCase()} `;
    const ingRe = /\bingredients?\b|\b(story )?bible pictures?\b|\breference pictures?\b|\breferences\b|\brefs\b/g;
    const ing = ingRe.test(w);
    // AD-FIX K1 (J2 follow-up): a bare "picture" is no choice ("the picture looks great, make the video") — only these.
    const ff = /\bfirst[- ]frame\b|\bfrom (?:the|its|(?:shot )?\w+'s) (?:storyboard )?picture\b|\bstart(?:s|ing)? from (?:the|its|(?:shot )?\w+'s) (?:storyboard )?picture\b|\bstoryboard picture\b/.test(w.replace(ingRe, ' '));
    return ing === ff ? undefined : ing ? 'ingredients' : 'first-frame';
}

/** AD-FIX K2 (MT-3): the make the app held to ask "First frame or Ingredients?", by shot id — the director's answer
 *  (setStartFrom) is the go-ahead for THAT make, so its result tells the brain to put the card up now. */
const heldMakes = new Map<string, number>();
const HELD_MAKE_MS = 30 * 60_000;
export function noteHeldMake(args: Record<string, unknown>, refused: string | null): void {
    const id = typeof args.segmentId === 'string' ? args.segmentId.trim() : '';
    if (id && refused?.startsWith('Ask the director')) heldMakes.set(id, Date.now());
}
/** The brain-only line after setStartFrom when that shot's make was held for this answer ('' when none). Clears it. */
export function heldMakeHint(segmentId: string): string {
    const at = heldMakes.get(segmentId); heldMakes.delete(segmentId);
    return at && Date.now() - at < HELD_MAKE_MS
        ? " The director's make of this shot was held for this answer — their answer IS the go-ahead: call makeSegment for this shot now, with the same engine and length they asked (no startFrom needed, it is set); the app's card asks them. Don't ask \"Want me to make it?\" first."
        : '';
}

export const askDirectorStart = (engine?: string) =>
    `${ASK_START} ${engine ? `${engine} can do both` : 'This shot can start either way'} and the shot has no Start from yet — only the director picks it (First frame = only the storyboard picture opens the video; Ingredients = only the Story Bible pictures as references). Then pass their answer (setStartFrom, or makeSegment startFrom). Nothing was made or spent.`;

/** connector-director-cards (owner 2026-11-27): a call with no chat turn (the local Claude Code connector) can't pass
 *  the words check above, so the app asks the director on a choice card (ad-mcp-live-bridge-hook). Their click is set
 *  here ONLY by that hook, for the one re-run it answers, then cleared — never from a tool's args.
 *  ponytail: one global slot — a chat call racing the bridge's re-run would see it too; key it by shot if that bites. */
export const startPickedOnCard: { tool: StartTool | null } = { tool: null };
export const ASK_START = 'Ask the director: First frame or Ingredients?';
/** The choice card's words: "Shot 1J: start from First frame or Ingredients? …" (the shot named like everywhere else). */
export function startFromCardWords(args: Record<string, unknown>): string {
    const a: Record<string, unknown> = { ...args };
    if (!a.segmentId && typeof a.shot === 'string') a.segmentId = a.shot.trim();
    linkedShotTarget(a, { byPicture: false }); // "1J" / a Storyboard row → the Muybridge shot (a refusal only names it less)
    const segs = segmentsNow.getState().segments;
    const seg = typeof a.segmentId === 'string' ? segs.find((x) => x.id === a.segmentId) : undefined;
    const pic = typeof a.pictureShotId === 'string' ? a.pictureShotId.trim() : '';
    const who = seg ? shotName(seg.id, segs) : pic ? `Storyboard Shot ${storyboardCodeOf(pic, useProjectStore.getState().project)}` : 'This shot';
    return `${who}: start from First frame or Ingredients? First frame = only the storyboard picture opens the video; Ingredients = only the Story Bible pictures (people, place, props) as references. Nothing is made or spent until you pick.`;
}
export const START_CHOICES = (Object.keys(START_LABEL) as StartTool[]).map((v) => ({ label: START_LABEL[v], value: v }));

/** THE gate on a startFrom the AD passes: a bad value → refused; a tool the director's words don't name → "Ask the
 *  director". Normalises args.startFrom in place. `lastDirectorWords` = a test's stand-in for the last director turn. */
export function startFromPrecheck(args: Record<string, unknown>, lastDirectorWords?: string): string | null {
    if (typeof args.cell === 'string' && args.cell) return null; // the pay card's own run (checked before the card)
    if (args.startFrom == null || args.startFrom === '') return null;
    const asked = startFromOf(args.startFrom);
    if (!asked) return `startFrom must be "first-frame" or "ingredients" — got "${String(args.startFrom)}". Nothing was made or changed.`;
    // connector-director-cards: the director's click on the app's choice card counts as their words (that one call).
    const said = startPickedOnCard.tool ?? startFromAskedIn(lastDirectorWords ?? lastDirectorTurn());
    if (said !== asked) return `${askDirectorStart()} (The director's words don't say ${START_LABEL[asked]}${said ? ` — they said ${START_LABEL[said]}` : ''}.)`;
    args.startFrom = asked;
    return null;
}

/** FIX O1 (KC10-5: the AD sent job "text-to-video" for a First frame make): a video job passed for a shot with a Start
 *  from follows the TOOL, silently (never a text-only video for a First frame / Ingredients shot). An existing shot →
 *  the passed job is dropped (its Start from rules: `startFromJob`); a NEW shot linked to a Storyboard shot with a
 *  startFrom → the tool's job. Never refuses (null). */
export function startFromJobPrecheck(args: Record<string, unknown>): null {
    const asked = startFromOf(args.startFrom);
    const id = typeof args.segmentId === 'string' ? args.segmentId.trim() : '';
    if (id) {
        // FIX S1 (KC14-3): the job the app really uses (the Start from tool's) rides the step record as `jobUsed` — the
        // AD's own `job` is dropped, so the record must still say which job ran. Record-only: no tool reads it.
        const seg = segmentsNow.getState().segments.find((x) => x.id === id);
        const used = seg ? startFromJob({ ...seg, startFrom: asked ?? seg.startFrom }) : null;
        if (used && (args.job == null || args.job === 'text-to-video' || args.job === 'image-to-video')) { delete args.job; args.jobUsed = used.job; }
        return null;
    }
    if (args.job !== 'text-to-video' && args.job !== 'image-to-video') return null;
    if (asked && typeof args.pictureShotId === 'string' && args.pictureShotId.trim()) args.job = START_FROM_JOB[asked].job;
    return null;
}

/** A NEW shot linked to a Storyboard shot, no startFrom: refused with "Ask the director" unless its named engine has ONE
 *  tool (that one is the shot's). Sound-made shots (a2v / a sound clip) keep their own path. */
export function newShotStartGate(args: Record<string, unknown>): string | null {
    if (typeof args.segmentId === 'string' && args.segmentId.trim()) return null;
    if (typeof args.cell === 'string' && args.cell) return null;
    if (args.startFrom || args.job === 'audio-to-video' || args.soundClipId || (typeof args.pictureKey === 'string' && args.pictureKey.trim())) return null;
    const rowId = typeof args.pictureShotId === 'string' ? args.pictureShotId.trim() : '';
    if (!rowId || !useProjectStore.getState().project?.shotRows?.some((r) => r.id === rowId)) return null;
    const named = [args.engine, args.model].map((v) => (typeof v === 'string' ? v.trim() : '')).find(Boolean) ?? '';
    const map = MENU_LIST;
    const hits = named ? resolveEngine(map, named, (m) => ({ manifestId: m.manifestId, modelId: m.modelId, name: m.name, aliases: m.aliases, keyNeeded: m.keyNeeded, door: m.provider ?? '' })) : [];
    const m = hits.length === 1 ? hits[0] : undefined;
    const modes = m ? startModesOf(m.manifestId, m.modelId, m.jobs) : undefined;
    return modes && !!modes.firstFrame !== !!modes.ingredients ? null : askDirectorStart(named || (m ? plainModelName(m) : undefined));
}

/** start-from-rule (owner 2026-11-27): no startFrom passed and none on the shot → THE rule (shot-video-plan
 *  pickStartFrom) decides from what the shot HAS: picture only → First frame, Bible pieces only → Ingredients (both set
 *  in args.startFrom + the one line in args.startFromSaid — written to the shot only when the make runs), both → "Ask
 *  the director" (the connector's choice card), neither → a plain stop. The engine never changes the answer
 *  (planPrecheck says when it can't). A director-set Start from is kept. Writes nothing. */
export async function startFromRule(args: Record<string, unknown>): Promise<string | null> {
    if (args.startFrom || typeof window === 'undefined') return null;
    // rehearsal2 G1: the pay card's own run (cell set) still gets the one line — it was lost there ("Shot 1E starts from
    // its storyboard picture" missing). That run only FILLS the pick + line, never stops (the card already asked).
    const rerun = typeof args.cell === 'string' && !!args.cell;
    const [{ useSegments }, { segmentVideoPlan, videoPlanForShot }, { effectivePick }, rule] = await Promise.all([import('@/stores/segment-store'),
        import('@/components/vpb/ltx/shot-video-plan-now'), import('@/components/vpb/ltx/segment-provider-pick'), import('@/lib/shot-video-plan')]);
    const project = useProjectStore.getState().project;
    const id = typeof args.segmentId === 'string' ? args.segmentId.trim() : '';
    let plan: import('@/lib/shot-video-plan').ShotVideoPlan | null = null, stored: StartTool | undefined;
    if (id) {
        const seg = useSegments.getState().segments.find((x) => x.id === id);
        if (!seg) return null;
        stored = seg.startFrom;
        plan = segmentVideoPlan(seg, effectivePick(seg));
    } else {
        // a NEW shot linked to a Storyboard shot (sound-made shots and a passed picture key keep their own path)
        if (args.job === 'audio-to-video' || args.soundClipId || (typeof args.pictureKey === 'string' && args.pictureKey.trim())) return null;
        const row = typeof args.pictureShotId === 'string' && args.pictureShotId.trim() ? storyboardRowOf(args.pictureShotId.trim(), project) : null;
        plan = row ? videoPlanForShot(row.id, undefined, undefined) : null;
    }
    if (!plan?.has) return null;
    const r = rule.pickStartFrom(stored, plan.has);
    const shot = `Shot ${storyboardCodeOf(plan.shotId, project)}`;
    // (and only a tool this engine can do — the card priced that engine; a switch is never made here)
    if (rerun && (!('tool' in r) || r.by === 'director' || !plan.tools.find((t) => t.v === r.tool)?.endpoint)) return null;
    if ('none' in r) return rule.startFromNoneLine(shot);
    if ('ask' in r) return askDirectorStart(namedEngineArg(args) || (plan.tools.every((t) => t.endpoint) ? plan.modelName : '') || undefined);
    if (r.by === 'director') return null;
    args.startFrom = r.tool;
    args.startFromSaid = rule.startFromRuleLine(shot, r.tool, plan.has);
    return null;
}

/** start-from-rule: the app's pick can't run on this shot's engine → said plainly, with the engines that can (never a
 *  silent switch of tool or engine). */
async function startFromEngineOffer(segmentId: string, plan: import('@/lib/shot-video-plan').ShotVideoPlan, said: string): Promise<string> {
    const tool = plan.startFrom!;
    const t = (await toolRankings(segmentId, 'best', tool))?.rankings[0];
    const list = t?.ranked.length ? `Engines that can (ask the director which):\n${closestEngines(t.ranked, plan.modelName, rowView)}` : 'No ready engine can — add a key in Settings → Keys.';
    return `${said} ${plan.modelName || 'This engine'} can't use ${START_LABEL[tool]}. ${list}\nNothing was made or spent.`;
}

/** The engine a call names (engine, else model) — '' when none. */
const namedEngineArg = (args: Record<string, unknown>): string => [args.engine, args.model].map((v) => (typeof v === 'string' ? v.trim() : '')).find(Boolean) ?? '';

/** VIDEO-J2: one engine's tools as listVideoEngines says them ("First frame, Ingredients" / "neither"). */
function startToolsWords(id: string): { tools: StartTool[]; words: string } {
    const m = MENU_LIST.find((x) => `${x.manifestId}|${x.modelId}` === id.replace(/^gpu:[^|]*\|/, ''));
    const modes = m ? startModesOf(m.manifestId, m.modelId, m.jobs) : { firstFrame: null, ingredients: null };
    const tools = ([...(modes.firstFrame ? ['first-frame'] : []), ...(modes.ingredients ? ['ingredients'] : [])] as StartTool[]);
    return { tools, words: tools.length ? tools.map((t) => START_LABEL[t]).join(', ') : 'neither' };
}

export const setStartFrom: ADTool = {
    key: 'setStartFrom',
    area: 'muybridge',
    label: 'Choose how a shot starts (First frame or Ingredients)',
    description:
        "Set a Storyboard shot's Start from — the SAME two tools as its card's Start from row: 'first-frame' = ONLY the " +
        "storyboard picture opens the video (no Story Bible pictures); 'ingredients' = ONLY the Story Bible pictures (people " +
        'present, the place, props) as references, no first frame. ONLY after the director said which — this turn, or as ' +
        'the answer to your question "First frame or Ingredients?". NEVER call it to pick a tool yourself: if their words ' +
        'don\'t say First frame or Ingredients, don\'t call it — ask "First frame or Ingredients?" in words and wait. Refuses a tool the ' +
        "shot's engine can't do (listVideoEngines shows each engine's tools). Words only is not a Start from for a Storyboard " +
        "shot: asked to make one from its words, say Storyboard shots start from First frame or Ingredients, and offer a " +
        'Muybridge shot of its own (makeSegment, text to video) for words only. Nothing is made or spent.',
    classification: 'reversible',
    params: [
        { id: 'shot', type: 'string', required: true, description: 'The shot — its id (readTimeline) or its name on the board ("1B").' },
        { id: 'startFrom', type: 'string', required: true, description: '"first-frame" or "ingredients" (also "first frame", "picture", "bible pictures", "references") — the director\'s own pick.' },
    ],
    precheck: (args) => {
        if (!args.segmentId && typeof args.shot === 'string') args.segmentId = args.shot.trim();
        if (!startFromOf(args.startFrom)) return `startFrom must be "first-frame" or "ingredients" — got "${String(args.startFrom ?? '')}". Nothing was changed.`;
        return linkedShotTarget(args, { byPicture: false }) ?? startFromPrecheck(args);
    },
    run: async (args) => {
        const id = String(args.segmentId ?? args.shot ?? '').trim();
        const asked = startFromOf(args.startFrom);
        if (!asked) return { ok: false, message: `startFrom must be "first-frame" or "ingredients" — got "${String(args.startFrom ?? '')}". Nothing was changed.` };
        const [{ useSegments }, { segmentVideoPlan }, { effectivePick }, { toolUsesWords }] = await Promise.all([import('@/stores/segment-store'),
            import('@/components/vpb/ltx/shot-video-plan-now'), import('@/components/vpb/ltx/segment-provider-pick'), import('@/lib/shot-video-plan')]);
        const seg = useSegments.getState().segments.find((x) => x.id === id);
        if (!seg) return { ok: false, message: `There is no shot "${id}". Use readTimeline for the shot ids. Nothing was changed.` };
        const who = shotName(seg.id, useSegments.getState().segments);
        const plan = segmentVideoPlan({ ...seg, startFrom: asked }, effectivePick(seg));
        if (!plan) return { ok: false, message: `${who} doesn't make a Storyboard shot, so it has no Start from (it is made from what is wired into it). Nothing was changed.` };
        const tool = plan.tools.find((t) => t.v === asked)!;
        if (!tool.endpoint) {
            const other = plan.tools.find((t) => t.v !== asked)!;
            return { ok: false, message: `${plan.modelName || 'This engine'} can't use ${tool.label} — ${other.endpoint ? `pick ${other.label} or another engine` : 'pick another engine'} (listVideoEngines shows each engine's tools). Nothing was changed.` };
        }
        useSegments.getState().update(seg.id, { startFrom: asked });
        const back = useSegments.getState().segments.find((x) => x.id === seg.id);
        if (back?.startFrom !== asked) return { ok: false, message: `Tried to set ${who} to start from ${tool.label}, but the shot reads back ${back?.startFrom ? START_LABEL[back.startFrom] : 'no Start from'} — nothing reliable changed.` };
        const said = `${who} now starts from ${tool.label}. Uses: ${toolUsesWords(plan)}.${plan.stop ? ` Before it can be made: ${plan.stop.message}` : ''} Checked: the shot holds ${tool.label}. Nothing was made yet.`;
        const hint = plan.stop ? '' : heldMakeHint(seg.id);
        return { ok: true, message: said + hint, ...(hint ? { say: said } : {}), data: { segmentId: seg.id, startFrom: asked } };
    },
};

/** KR3-8 (Klotho 2026-11-17: "shot 1A's video" went to board Shot A, which makes 1B): an EXISTING-shot target named by a
 *  Storyboard shot — segmentId "1A" / a row id, or (byPicture) pictureShotId 1A next to a shot that makes ANOTHER
 *  Storyboard shot — becomes the Muybridge shot LINKED to that Storyboard shot (shotRowId). Rewrites `args.segmentId` in
 *  place (the precheck's args ARE the card's and the run's). A refusal when no shot is linked to it. Writes nothing else. */
export function linkedShotTarget(args: Record<string, unknown>, opts: { byPicture: boolean }): string | null {
    const raw = typeof args.segmentId === 'string' ? args.segmentId.trim() : '';
    if (!raw) return null;
    const segs = segmentsNow.getState().segments;
    const project = useProjectStore.getState().project;
    const seg = segs.find((x) => x.id === raw);
    const pic = typeof args.pictureShotId === 'string' ? args.pictureShotId.trim() : '';
    const want = seg ? (opts.byPicture && pic && seg.shotRowId ? storyboardRowOf(pic, project) : null) : storyboardRowOf(raw, project);
    if (!want || seg?.shotRowId === want.id) return null;
    const code = storyboardCodeOf(want.id, project);
    // ad-lookup-1 (owner 2026-11-25): THE lookup — two shots linked to one Storyboard shot = a question, never the first one.
    const found = resolveTarget('muybridge-shot', want.id, { project, segments: segs });
    if (found.status === 'none') {
        return `Storyboard Shot ${code} isn't on the Muybridge board yet${seg?.shotRowId ? ` (${shotName(seg.id, segs)} makes Storyboard Shot ${storyboardCodeOf(seg.shotRowId, project)}, not ${code})` : ''} — send it first (sendShotsToTimeline "${code}"), then ask again. Nothing was made or spent.`;
    }
    if (found.status === 'several') return severalQuestion(`Storyboard Shot ${code}`, found.choices);
    args.segmentId = found.target.id;
    return null;
}

/** S25 polish (live: Uses/Skips on the card, Go ahead, then the runner's skip-ask AGAIN): the plan each ask card
 *  SHOWED, by shot id — its words and the plan's signature (shot + model + start + uses + skips). */
const shownPlans = new Map<string, { q: string; sig: string }>();

/** The plan signature the director accepted by clicking Go ahead on `card` for this shot — undefined when no card was
 *  shown (approval Off, a cap) or the card was not this plan's. The runner's acceptPlan still compares it to the plan
 *  it is about to send: a plan that changed since the card is asked once more (never a silent drop). */
export function cardAcceptedPlan(segmentId: string, card: string | undefined): string | undefined {
    const s = shownPlans.get(segmentId);
    // FIX R1 (KC13-5): the card shows the plan's wait as its LAST line (ad-executor waitLast) — compared without it
    const bare = (x: string) => x.replace(/ ?Wait: (?:[^.]|\.(?=\d))*\.(?=\s|$)/, '').replace(/\s+/g, ' ').trim();
    return card && s && bare(card).includes(bare(s.q)) ? s.sig : undefined;
}

/** S25: the shot's package plan for the ask card, by shot id (filled by planPrecheck just before the card). */
const planAsks = new Map<string, { name: string; model: string; words: string; sig: string }>();

/** S25: an existing shot that makes a Storyboard shot → its plan on the engine that will run (the asked startFrom, else
 *  the shot's own). A stop (no picture for First frame) refuses before any card; else the Uses / Skips go on the card. */
export async function planPrecheck(args: Record<string, unknown>): Promise<string | null> {
    const segmentId = typeof args.segmentId === 'string' ? args.segmentId.trim() : '';
    if (!segmentId || typeof window === 'undefined') { await noteVideoWarn(args); return null; }
    const [{ useSegments }, { segmentVideoPlan, segmentShotRowId }, { effectivePick }, { planLine }] = await Promise.all([import('@/stores/segment-store'),
        import('@/components/vpb/ltx/shot-video-plan-now'), import('@/components/vpb/ltx/segment-provider-pick'), import('@/lib/shot-video-plan')]);
    const saved = useSegments.getState().segments.find((x) => x.id === segmentId);
    if (!saved) return null;
    const named = namedPicks.get(segmentId); namedPicks.delete(segmentId);
    const picked = named ? { ...saved, modelPick: named } : saved;
    const seg = args.startFrom === 'first-frame' || args.startFrom === 'ingredients' ? { ...picked, startFrom: args.startFrom as 'first-frame' | 'ingredients' } : picked;
    const plan = segmentVideoPlan(seg, effectivePick(seg)), warn = await noteVideoWarn(args, segmentShotRowId(seg, useProjectStore.getState().project?.shotRows ?? []) ?? '');
    if (!plan) { planAsks.delete(segmentId); return null; }
    // connector-director-cards: the ask names the engine the call PASSED (live: "MiniMax H3 Max" for a passed Turbo).
    if (!plan.startFrom && plan.tools.every((t) => t.endpoint)) return askDirectorStart(namedEngineArg(args) || plan.modelName);
    if (typeof args.startFromSaid === 'string' && !plan.tools.find((t) => t.v === plan.startFrom)?.endpoint) return startFromEngineOffer(segmentId, plan, args.startFromSaid);
    if (plan.stop) return plan.stop.message;
    // GUARD Q2 (KC12-3, Klotho check 12: the make card said no wait at all): the card's wait line = the engine list's
    // own words (`pastRunsWait` → job-status `waitRuns`, the ONE wait source) — never a price.
    const wait = await pastWaitFor(segmentId, effectivePick(seg));
    const waitLine = wait ? ` Wait: ${wait.replace(/^no past runs — /, '')}.` : '';
    planAsks.set(segmentId, { name: await liveShotName(segmentId), model: plan.modelName || 'its engine', words: planLine(plan, true) + warn + waitLine, sig: plan.signature });
    return null;
}

/** SHIP R-4 (2026-11-13): a NEW shot (no segmentId) is checked BEFORE any pay card — words, start, and for
 *  audio-to-video the sound it is made from (the same `soundClipFor` placeNewShot's add uses). A refusal here
 *  means no card, no Go ahead, no track added. Exported for the guard test. */
export function newShotPrecheck(args: Record<string, unknown>): string | null {
    if (typeof args.segmentId === 'string' && args.segmentId.trim()) return null;
    if (!String(args.prompt ?? '').trim()) return 'Say what happens in the shot (prompt). Nothing was spent.';
    const start = Number(args.start);
    if (args.start == null || !Number.isFinite(start) || start < 0) return 'Give where the shot starts on the timeline, in seconds (start). Nothing was spent.';
    if (args.job !== 'audio-to-video') return null;
    const soundId = typeof args.soundClipId === 'string' && args.soundClipId.trim() ? args.soundClipId.trim() : undefined;
    const found = soundClipOnOpenTimeline(start, args.duration == null ? 5 : Number(args.duration), soundId);
    if (!found) return 'Muybridge is not open. Open Muybridge first (openSection muybridge), then ask again.';
    return found.ok ? null : `${found.error} Nothing was spent.`;
}

/** SHIP R-14 (2026-11-13): how long a NEW audio-to-video shot is — the length asked, else the sound left under it from
 *  `start` (live: the card priced the 5.8 s voice, the shot was placed at 5 s, the run sliced 5 s). The pay card
 *  (ad-budget) and placeNewShot read this ONE answer; the run slices exactly the shot's length. null = no sound found. */
export function a2vShotSeconds(args: Record<string, unknown>): number | null {
    if (args.duration != null && Number(args.duration) > 0) return Number(args.duration);
    const start = Number(args.start) || 0;
    const soundId = typeof args.soundClipId === 'string' && args.soundClipId.trim() ? args.soundClipId.trim() : undefined;
    const found = soundClipOnOpenTimeline(start, 5, soundId);
    if (!found?.ok) return null;
    const left = found.clip.startTime + found.clip.duration - start;
    return left > 0.05 ? +left.toFixed(3) : null;
}

/** H-RUN-97: an existing shot + a named engine (`engine` / `model`) → the shot's Model pick becomes THAT grid cell
 *  (the same write as the shot card's Model menu), so the card the gate builds next and the run are that cell. An
 *  engine the decider refuses → the refusal (nothing switched, nothing spent). Exported for the guard test. */
export async function switchShotPickTo(args: Record<string, unknown>, opts: { dryRun?: boolean } = {}): Promise<string | null> {
    const segmentId = typeof args.segmentId === 'string' ? args.segmentId.trim() : '';
    const named = [args.engine, args.model].map((v) => (typeof v === 'string' ? v.trim() : '')).find(Boolean) ?? '';
    if (!segmentId || !named || (typeof args.cell === 'string' && args.cell)) return null;
    const { useSegments } = await import('@/stores/segment-store');
    const seg = useSegments.getState().segments.find((x) => x.id === segmentId);
    if (!seg) return null; // the target check / the tool says so
    const { soundJobOf } = await import('@/lib/studio-bridge/sound-cell');
    let pick: string;
    if (soundJobOf(seg.job)) {
        const [{ soundCell }, { browserTruthContextNow }] = await Promise.all([import('@/lib/studio-bridge/sound-cell'), import('@/lib/studio-bridge/browser-truth')]);
        const c = soundCell(soundJobOf(seg.job)!, named, soundJobOf(seg.job) === 'voice' ? { characters: Math.max(1, seg.prompt.length) } : { seconds: seg.duration }, await browserTruthContextNow());
        if ('error' in c) return c.error;
        pick = c.cellId;
    } else {
        const { videoCell } = await import('@/components/vpb/ltx/video-cell');
        const { canonicalLength } = await import('@/lib/segments');
        // FIX P1 (KC11-7): a shot with a Start from is checked against THE engines usable for it (the Model menu's list —
        // videoCell → shotEngines), never the card's kind; the tool asked this turn counts.
        const tool = startFromOf(args.startFrom) ?? seg.startFrom;
        const sj = startFromJob({ ...seg, startFrom: tool });
        // GUARD Q2: the shot's shape, else the FILM's (the panel's) — a 16:9 stand-in let off-shape engines through
        const film = (await import('@/stores/output-aspect-store')).useOutputAspect.getState().aspect;
        const c = await videoCell({ job: sj?.job ?? seg.job, want: named, seconds: canonicalLength(seg.job, seg.duration), resolution: typeof args.resolution === 'string' && args.resolution ? args.resolution : seg.size ?? seg.resolution, aspect: seg.aspect || film || '16:9', ...(sj && tool ? { startFrom: tool } : {}) });
        if ('error' in c) return c.error;
        pick = c.pick;
    }
    // KR3-8 (Klotho 2026-11-17: a Not now left the shot on Seedance): the ask only CHECKS (dryRun) — the card prices the
    // named engine from the args; the write happens in the run, after Go ahead.
    if (opts.dryRun) { namedPicks.set(segmentId, pick); return null; }
    if (seg.modelPick !== pick) useSegments.getState().update(segmentId, { modelPick: pick });
    return null;
}
/** KR3-8: the pick a named engine resolved to in the ask's dry run, by shot id — the card's plan reads it, nothing is written. */
const namedPicks = new Map<string, string>();

/** VIDEO-GRID item 7: while a shot is being made (5–15 min), the AD shows the SAME progress line as the shot card
 *  ("<engine> · 2m 05s · still making") in its working line; cleared when the run ends, however it ends. */
async function withProgress<T>(segmentId: string, run: Promise<T>): Promise<T> {
    // Best-effort: the line is a view of the run — a store that can't be written (no window, tests) never fails it.
    if (typeof window === 'undefined') return run;
    let say: (t: string) => void = () => {};
    let tick = () => {};
    try {
        const [{ useADConversationStore }, { useSegments }, { progressLine }, { useJobStatus, jobForTarget }, { jobLine }] = await Promise.all([
            import('@/stores/ad-conversation-store'), import('@/stores/segment-store'), import('@/components/vpb/ltx/video-cell'),
            import('@/stores/job-status-store'), import('@/lib/job-status/job-status'),
        ]);
        say = (t) => { try { useADConversationStore.getState().setStreaming(t); } catch (e) { console.warn('[AD progress] could not show the progress line', e); } };
        tick = () => {
            // Honest job progress: the job list's line (the SAME words as the card and the top bar) when the shot is listed.
            const j = jobForTarget(useJobStatus.getState().jobs, segmentId);
            if (j) { say(jobLine(j)); return; }
            const s = useSegments.getState().segments.find((x) => x.id === segmentId);
            const r = s?.running ?? (s?.pendingJob ? { engine: s.pendingJob.engineName ?? 'The engine', startedAt: s.pendingJob.startedAt } : undefined);
            if (r) say(progressLine(r.engine, r.startedAt));
        };
    } catch (e) {
        console.warn('[AD progress] no progress line for this run', e);
    }
    const timer = setInterval(tick, 1000);
    tick();
    try { return await run; } finally { clearInterval(timer); say(''); }
}

/** makeSegment's body. `beforeMake` (AD-F11) runs on a NEWLY placed shot before the card's Make it fires — e.g.
 *  `pickShotEngine`, so the very first take is made by the engine the director named. A refusal stops the make;
 *  the placed shot stays (said plainly), nothing is spent. */
/** AD-FIX K1 (KC6-2): Muybridge's doors are missing → open it with the SAME navigator + wait as the openSection door
 *  (ad-page-wait), then go on. null = open now; else the plain refusal (no navigator / it didn't open). */
/** leftovers-ad 1: `ready` = the doors THIS tool needs (sendShotsToTimeline: the send door or the shot adder). */
export async function openMuybridgeForRun(ready: () => boolean = () => !!(getSegmentMaker() && getSegmentAdder())): Promise<string | null> {
    if (ready()) return null;
    const { getADNavigator, openSectionAndWait, notOpenedLine } = await import('./ad-page-wait');
    const nav = getADNavigator();
    if (!nav) return 'Muybridge is not open. Open Muybridge first (openSection muybridge), then ask again. Nothing was made or spent.';
    const out = await openSectionAndWait('muybridge', nav);
    if (out.kind === 'failed') return `Muybridge didn't open: ${out.reason}. Nothing was made or spent.`;
    if (out.kind === 'timeout' || out.kind === 'stopped') return `${notOpenedLine('muybridge', nav)} Nothing was made or spent.`;
    return ready() ? null : 'Muybridge opened, but its timeline is not ready. Nothing was made or spent — ask again in a moment.';
}

async function placeAndMake(
    args: Record<string, unknown>,
    beforeMake?: (segmentId: string) => Promise<{ ok: boolean; message: string }>,
    card?: string,
): Promise<ADToolResult> {
        // AD-FIX K1 (KC6-2: a picture step moved the page to the Storyboard, then the approved video failed "Muybridge is
        // not open"): an approved make opens Muybridge itself (as F4 does for the Storyboard) and goes on.
        const opened = await openMuybridgeForRun();
        if (opened) return { ok: false, message: opened };
        const make = getSegmentMaker();
        const add = getSegmentAdder();
        if (!make || !add) return { ok: false, message: 'Muybridge is not open. Open Muybridge first (openSection muybridge), then ask again.' };
        let segmentId = typeof args.segmentId === 'string' && args.segmentId.trim() ? args.segmentId.trim() : '';
        // H-RUN-90: the size asked for THIS shot rides on the shot's own Format (the runner's videoCell reads it) — the
        // SAME words the pay card priced. Checked before anything is placed. There is no film resolution (2026-11-25).
        const askedSize = typeof args.resolution === 'string' && args.resolution.trim() ? args.resolution.trim() : '';
        const { videoSizeSetting } = await import('@/components/vpb/ltx/video-cell');
        const sizeSetting = askedSize ? videoSizeSetting(askedSize) : null;
        if (askedSize && !sizeSetting) return { ok: false, message: `"${askedSize}" is not a video size — say 480p, 720p, 1080p, 1440p, 4K or pixels like 1280×720. Nothing was made or spent.` };
        let created = false;
        let firstKey: string | undefined;
        /** Where the NEW shot landed, for the plain "I made this, it's here, yours is untouched" line (DO #4). */
        let placedOn: { trackName?: string; madeTrack: boolean; kind?: 'video' | 'audio' } = { madeTrack: false };
        if (!segmentId) {
            const placed = await placeNewShot(args);
            if (!placed.ok) return { ok: false, message: placed.message };
            segmentId = placed.segmentId;
            firstKey = placed.firstKey;
            placedOn = placed.placedOn;
            created = true;
        }
        // S3-20: the shape asked for a NEW shot (generateVideo's aspectRatio → `aspect`) rides on the shot itself — the
        // card priced it; the runner reads `seg.aspect` (it once fell back to the film's 2.39:1).
        if (created && typeof args.aspect === 'string' && args.aspect.trim()) (await import('@/stores/segment-store')).useSegments.getState().update(segmentId, { aspect: args.aspect.trim() });
        // S3-26/27: a NEW shot gets the engine the director named (or the card's priced cell) as its own pick — the
        // same videoCell answer the card priced — so the run is that cell, never the best available.
        // KR3-8: an EXISTING shot's engine switches here too — after Go ahead, never at the ask.
        if ([args.cell, args.engine, created ? undefined : args.model].some((v) => typeof v === 'string' && v.trim())) {
            const refused = await switchShotPickTo({ ...args, segmentId, engine: (typeof args.cell === 'string' && args.cell.trim()) || args.engine, cell: undefined });
            if (refused) return { ok: false, message: `${created ? `The shot was placed (shot ${segmentId}) but NOT made` : 'Not made'} — nothing was spent: ${refused}`, data: { segmentId } };
        }
        if (created && [args.cell, args.engine].some((v) => typeof v === 'string' && v.trim())) {
            // GPU TEST H1 (2026-11-14: asked 1 s, made 6 s): the shot was placed on the engine copied from the last shot and
            // the length lock snapped it to THAT engine's lengths; the asked length is re-applied on the engine that runs.
            const asked = Number(args.duration ?? args.durationSeconds);
            if (asked > 0) (await import('@/stores/segment-store')).useSegments.getState().update(segmentId, { duration: asked });
        }
        if (created && beforeMake) {
            const pre = await beforeMake(segmentId);
            if (!pre.ok) {
                return {
                    ok: false,
                    message: `The shot was placed${placedOn.trackName ? ` on ${placedOn.trackName}` : ''} (shot ${segmentId}) but NOT made — nothing was spent: ${pre.message} ` +
                        'The empty shot stays on the timeline: pick an engine that is ready (setVideoEngine) and make it (makeSegment with its segmentId), or remove it.',
                    data: { segmentId },
                };
            }
        }
        // S25: the start asked for this shot rides on the shot itself (the SAME field as Properties → Start from).
        if (args.startFrom === 'first-frame' || args.startFrom === 'ingredients') (await import('@/stores/segment-store')).useSegments.getState().update(segmentId, { startFrom: args.startFrom });
        // LTX-1: pixels asked ("1280×704") ride as the shot's exact `size` (your GPU makes them); a preset clears it.
        const askedPx = askedSize.replace(/\s+/g, '').replace(/[x*:]/i, '×');
        if (sizeSetting) (await import('@/stores/segment-store')).useSegments.getState().update(segmentId, { resolution: sizeSetting as NonNullable<import('@/lib/segments').Segment['resolution']>,
            size: /^\d+×\d+$/.test(askedPx) ? askedPx : undefined });
        // LTX-15: a Style LoRA asked rides through the card's own slot write, on the shot's engine — refused off LTX · your GPU.
        const lora = await applyStyleLoraArgs(segmentId, args);
        if (lora && !lora.ok) return { ok: false, message: `${created ? `The shot was placed (shot ${segmentId}) but NOT made — nothing was spent` : 'Not made — nothing was spent'}: ${lora.error}`, data: { segmentId } };
        // S25 polish: the approved card showed THIS shot's Uses / Skips → that Go ahead is the skip acceptance (asked once).
        const accepted = cardAcceptedPlan(segmentId, card);
        if (accepted) (await import('@/stores/segment-store')).useSegments.getState().update(segmentId, { packageAccepted: accepted });
        // S3-2: what the shot's clip shows BEFORE this take (by key) — the chat card's Remove puts THIS back.
        const clipBefore = (await import('@/stores/segment-store')).useSegments.getState().segments.find((s) => s.id === segmentId)?.clipId;
        const prevKey = clipBefore ? (await import('@/components/vpb/ltx/muybridge-handle')).getClipKeyReader()?.(clipBefore)?.mediaKey ?? undefined : undefined;
        // VIDEO-GRID: `cell` = the grid cell the director's pay card showed; the runner refuses to run another one.
        // A LONG JOB NEVER HOLDS THE AD CHAT (owner 2026-11-14): wait only until the maker ACCEPTED it (its row on the job
        // list = the clip shows "Making"), then return "Started —"; the take lands later through `finish` (ad-background-job).
        const since = Date.now(); await acceptVideoWarn(segmentId, card);
        const run = make(segmentId, typeof args.cell === 'string' && args.cell ? args.cell : undefined);
        const jobId = shotJobId(segmentId);
        const first = await withProgress(segmentId, untilJobAccepted(run, jobId, since));
        const finish = async (res: Awaited<typeof run>): Promise<ADToolResult> => {
        if (!res.ok) {
            // DFR: the engine's own failure type (bad-params / tool-unavailable / network …) reaches the chat as is.
            return { ok: false, message: `${created ? 'The shot was placed but not made' : 'Not made'}: ${res.error}`, data: { segmentId },
                ...('errorKind' in res && res.errorKind ? { errorKind: res.errorKind } : {}) };
        }
        // Lost-clip fix (t_f88a92d1): the provider job is still running (already billed) — not a
        // failure, and not a finished take either. Tell the director plainly; a resume sweep
        // lands the clip later, no second paid call needed.
        if ('pending' in res && res.pending) {
            return {
                ok: true,
                message: `${res.message} Nothing else to do — it'll land on the shot automatically when it's ready.`,
                data: { segmentId },
            };
        }
        const done = res as Extract<typeof res, { clipId: string }>;
        // S3-2 (owner 2026-11-13): the take shows in the chat as the Make box's result card (Keep · Retake · Remove from
        // timeline) — the same component + actions. A sound shot has no video card. Never fails the take (loud in the console).
        if (typeof window !== 'undefined') {
            try {
                const seg = (await import('@/stores/segment-store')).useSegments.getState().segments.find((s) => s.id === segmentId);
                const { isSoundJob } = await import('@/lib/segments');
                if (seg && !isSoundJob(seg.job)) await (await import('@/lib/make-box/make-fill')).showTakeInChat(done, done.cell, prevKey);
            } catch (e) { console.error('[AD makeSegment] the take landed, but its chat result card could not be shown', e); }
        }
        // AD-14: say the REAL money right after a take — the billed cost off the response `_usage` when the
        // provider reported one (never an estimate); when there is none, say so plainly instead of staying silent.
        // NO-PRICES lock (owner 2026-11-11) overrides AD-14: no price in the receipt — Usage records it; the AD
        // says it only when the director asks (lookUpPrice / Usage).
        const costLine = '';
        // FIX O1 (KC10-4): the REAL wait (make start → the take landed, the same span the Usage row is stamped with) —
        // never the runner's `latencyMs` (the server call alone).
        const tookLine = typeof done.latencyMs === 'number' ? ` in ${((Date.now() - since) / 1000).toFixed(1)} s` : ''; // timed runs only
        const secondsLine = '';
        // DO #4: the reply says plainly what was made, WHERE it went, and that the director's material
        // is untouched — the AD reads this text back, so the fact is legible to it, not just to the UI.
        const whereLine = created && placedOn.madeTrack
            ? ` It's on a NEW ${placedOn.kind === 'audio' ? 'sound' : 'video'} track${placedOn.trackName ? ` (${placedOn.trackName})` : ''} — your existing clips are untouched.`
            : '';
        const trimmed = done.fileSeconds && Math.abs(done.fileSeconds - done.seconds) > 0.2 ? ` (the model made ${done.fileSeconds.toFixed(1)} s; the rest is trimmed, not lost)` : '';
        let after = `${costLine}${secondsLine}${firstKey ? ', its picture wired as the first frame' : ''}.${whereLine}`;
        // LTX-14: the pictures that REALLY rode to the engine (the runner's own list), against the Bible cables wired in.
        {
          const [{ useSegmentWired }, { useProjectStore: ps }] = await Promise.all([import('@/stores/segment-wired-store'), import('@/stores/project-store')]);
          const wired = (useSegmentWired.getState().byId[segmentId]?.cables ?? []).flatMap((c) => (c.kind === 'bible' ? [c.entityId] : []));
          const line = sentRefsLine(done.engine, done.refs ?? [], wired, ps.getState().project?.bibleEntities ?? []);
          if (line) after = `${after} ${line}`;
        }
        // AD-F15: the director reads "Shot 2 — new take 2 …" with no clip code; the model keeps the clip id.
        const name = await liveShotName(segmentId);
        const locked = (await import('@/stores/segment-store')).takeLengthNotice(segmentId);
        if (locked) after = `${after} ${locked}`;
        // MAKER TRANSPARENCY: StoryTown's own rewrites + (your GPU) the settings that ran and the words that reached the model.
        {
          const w = done.words;
          if (w?.rewrites.length) after = `${after} StoryTown changed the words before sending (${w.rewrites.join(' + ')}).`;
          if (done.madeWith) after = `${after} ${madeWithLine(done.madeWith)}`;
        }
        // S25: a Storyboard shot's package — what really rode and what was skipped, in plain words (never ids).
        if (done.planWords) after = `${after} ${done.planWords}`;
        return {
            ok: true,
            message: `${done.newTake ? `New take ${done.take}` : 'Shot made'} with ${done.engine}${tookLine} — ${done.seconds.toFixed(1)} s on the timeline` +
                `${trimmed} (clip ${done.clipId})${after}`,
            say: cap(`${done.newTake ? `${name} — new take ${done.take}` : `${name} made`} with ${done.engine}${tookLine} — ${done.seconds.toFixed(1)} s on the timeline` +
                `${trimmed}${after}`),
            data: done,
        };
        };
        if (first.settled) return finish(first.value);
        const job = await acceptedJob(jobId, since);
        const clipS = (await import('@/stores/segment-store')).useSegments.getState().segments.find((x) => x.id === segmentId)?.duration;
        const pastWait = job?.estimateS ? undefined : await pastWaitFor(segmentId);
        return startedResult({ what: job?.what ?? await liveShotName(segmentId), engine: job?.engine ?? 'the engine', aboutS: job?.estimateS, ...(job?.usual !== undefined ? { usual: usualWords(job.usual) } : {}),
            waiting: job?.phase === 'waiting', jobId, data: { segmentId }, ...(job?.makes ? { makes: job.makes } : {}), ...(clipS ? { clipS } : {}), ...(pastWait ? { pastWait } : {}) }, run.then(finish));
}

/** FIX P1 (KC11-4: the make turn said "a few minutes", the engine list "about a minute"): the shot's engine's wait in
 *  the engine list's OWN words (`pastRunsWait` over the Usage log, the same ids listVideoEngines reads). undefined = the
 *  log can't be read (the started line then says waitWords' plain default). */
export async function pastWaitFor(segmentId: string, picked?: string): Promise<string | undefined> {
    try {
        const [{ getUsageEvents }, { effectivePick }, { findMenuModel }] = await Promise.all([import('@/lib/usageStore'),
            import('@/components/vpb/ltx/segment-provider-pick'), import('@/lib/menu-models')]);
        const seg = segmentsNow.getState().segments.find((x) => x.id === segmentId);
        const pick = picked ?? (seg ? effectivePick(seg) : undefined);
        if (!pick) return undefined;
        const m = findMenuModel(pick);
        const ids = [pick.slice(pick.indexOf('|') + 1), ...(m?.aliases ?? []).map((a) => a.slice(a.indexOf('|') + 1))];
        return pastRunsWait(getUsageEvents('video'), ids).words;
    } catch (e) {
        console.error('[AD] the started line could not read the Usage log for the wait', e);
        return undefined;
    }
}

/** LTX-14 (pure): what the receipt says about Story Bible pictures — the ones the runner REALLY sent, and any wired
 *  Bible card whose picture did not go (said, never silent). Nothing wired and nothing sent = no line. */
export function sentRefsLine(engine: string, sent: ReadonlyArray<{ entityId: string; label: string; role: string }>, wiredIds: readonly string[],
    entities: ReadonlyArray<{ id: string; name: string }>): string {
    const said = sent.map((r) => `${r.label} (${r.role})`);
    const sentIds = new Set(sent.map((r) => r.entityId));
    const left = [...new Set(wiredIds)].filter((id) => !sentIds.has(id)).map((id) => entities.find((e) => e.id === id)?.name ?? id);
    return (said.length ? `Pictures sent to ${engine}: ${said.join(', ')}.` : '') +
        (left.length ? `${said.length ? ' ' : ''}Wired but NOT sent as pictures: ${left.join(', ')} — ${engine} ${said.length ? 'holds no more' : 'takes no reference pictures'} (words only).` : '');
}

/* ─── addShot (2026-10-25) — the AD's door for "new shot here" WITHOUT rendering. Free: nothing is spent,
   nothing of the director's is touched (new shots land on a free/new track). TRAP (audit 2026-10-25): Ctrl+Z today removes
   the new TRACK but NOT the shot box (addSegmentAt never pushes a shot undo) — fix is undo stage 2. ─── */
export const addShot: ADTool = {
    key: 'addShot',
    area: 'muybridge',
    label: 'Add a shot (not made yet)',
    description:
        'Put a NEW shot on the Muybridge timeline WITHOUT making it — the same "new shot here" as the bottom bar. ' +
        'Free (no take is rendered, nothing is spent). Use this whenever the director wants a shot placed, wired, ordered ' +
        '(gold cable) or prepared; use makeSegment only when they want it MADE. No words needed (prompt is optional). ' +
        'It lands on an EXISTING track that is free at that time (never over the director\'s clips or shots); only when ' +
        'every track of its kind is busy there is a new track added — the reply says so. Same picture wiring as makeSegment ' +
        '(pictureShotId / pictureKey). Returns the new shot id (when the director asks for the id, give that id). Muybridge must be open. ' +
        'ONLY when the director asked for a new shot — never as a fallback when another tool failed (KR-10: an unasked empty "Shot A"); a Storyboard shot goes over with sendShotsToTimeline.',
    classification: 'reversible',
    params: [
        { id: 'job', type: 'enum', options: MAKE_JOBS, description: 'Kind of shot (default text-to-video; image-to-video when a picture is given).' },
        { id: 'prompt', type: 'string', description: 'Optional: what happens in the shot (an empty shot needs none).' },
        // G-11 (live: "add a shot at the end of V1" landed at 40–45 s, V1's last clip ends at 10 s): the place in WORDS goes
        // through THE lookup (ad-lookup track-position) — the AD never adds up the seconds itself.
        { id: 'at', type: 'string', description: 'The place in the director\'s words: "end of V1" (right after the last thing on V1, on V1) or "after Shot 1B" (right after it, on its track). Use this instead of start whenever the director names a place like that.' },
        { id: 'start', type: 'number', description: 'Where on the timeline, in seconds — only when the director said a time. Give this or at.' },
        { id: 'duration', type: 'number', description: 'Length in seconds (default 5).' },
        { id: 'track', type: 'string', description: 'Track id or name — ONLY when the director named it.' },
        { id: 'model', type: 'string', description: 'Optional engine pick "manifestId|modelId".' },
        { id: 'aspect', type: 'string', description: 'Optional frame shape, like the shot card\'s Format menu (the film\'s own e.g. 2.39:1, 16:9, 9:16, 1:1 …).' },
        { id: 'pictureShotId', type: 'string', description: 'A storyboard shot id whose picture becomes this shot\'s first frame.' },
        { id: 'pictureKey', type: 'string', description: 'A durable media key for the picture (overrides pictureShotId).' },
    ],
    run: async (args) => {
        const a = { ...args };
        const badShape = shotShapeArg(a); // G-6: the shot card's shape words, the film's own 2.39:1 included
        if (badShape) return { ok: false, message: badShape.replace('Nothing was made.', 'Nothing was added.') };
        if (!a.job && (a.pictureShotId || a.pictureKey)) a.job = 'image-to-video';
        const placed = await placeNewShot(a, { empty: true });
        if (!placed.ok) return { ok: false, message: placed.message };
        // Check, don't assume: the shot must really be in the store now.
        const { useSegments } = await import('@/stores/segment-store');
        const seg = useSegments.getState().segments.find((x) => x.id === placed.segmentId);
        if (!seg) return { ok: false, message: `The shot was reported added (${placed.segmentId}) but it is not on the timeline — nothing to show.` };
        const { readCanvasShotPictures } = await import('@/components/vpb/ltx/muybridge-handle');
        const pic = readCanvasShotPictures(seg.id)?.first;
        // The canvas re-derives the shot's kind from its wires a beat AFTER the wire lands — report the
        // SETTLED kind, never the stale one (live 2026-10-25: said "text-to-video", the saved shot was i2v).
        let job = seg.job;
        if (pic) {
            for (let i = 0; i < 20 && job === 'text-to-video'; i++) {
                await new Promise((r) => setTimeout(r, 100));
                job = useSegments.getState().segments.find((x) => x.id === seg.id)?.job ?? job;
            }
        }
        if (placed.firstKey && pic !== placed.firstKey) return { ok: false, message: `Shot ${seg.id} was added but its picture is NOT on it (checked the canvas).` };
        const where = placed.placedOn.madeTrack
            ? ` on a NEW ${placed.placedOn.kind === 'audio' ? 'sound' : 'video'} track${placed.placedOn.trackName ? ` (${placed.placedOn.trackName})` : ''} — every existing one was busy there`
            : placed.placedOn.trackName ? ` on ${placed.placedOn.trackName}` : '';
        const rest = ` at ${seg.start.toFixed(1)}–${(seg.start + seg.duration).toFixed(1)} s${where}${pic ? ', its picture wired as the first frame (checked on the canvas)' : ''}, kind: ${job}. Not made yet — nothing was spent.`;
        return {
            ok: true,
            message: `Added a new shot (${seg.id})${rest}`,
            say: `Added ${shotName(seg.id, useSegments.getState().segments)}${rest}`,
            data: { segmentId: seg.id },
        };
    },
};

/* ─── unlinkShot (AD-2 / Hole 1, 2026-10-23) — the AD's door for the card's Unlink ───
   ONE action, TWO DOORS: this calls the SAME exported function the menu calls — never an AD-only
   copy. what='music' → `unlinkShotFromSound` (StoryTownMenuItems → the Muybridge handle, which wraps
   the pure `unlinkShots` + `keepModelPick` recipe); what='picture' → the handle's
   `unlinkPictureOfShot`. Targeted by segment id, never position. Returns the shot's NEW type label. */
export const unlinkShot: ADTool = {
    key: 'unlinkShot',
    area: 'muybridge',
    label: 'Unlink a shot',
    description:
        'Detach what is DRIVING a shot — the SAME thing the shot box\'s right-click Unlink does (one action, ' +
        'two doors). what=\'music\': un-link the shot from the sound piece it was made from, so deleting the ' +
        'sound no longer takes the shot with it; the shot\'s kind is re-derived from what is still plugged in ' +
        '(e.g. audio-to-video → Keyframes / First & Last / Image to Video / Text to Video) and a model that ' +
        'can\'t make the new kind is dropped. what=\'picture\': un-link the shot\'s first-frame picture (it ' +
        'stays a card on the canvas, free to pair again); the shot, its card and its clip are untouched. ' +
        'Nothing is deleted and nothing is made. Pass the segmentId from readTimeline (never a shot number). ' +
        'Returns the shot\'s new type label.',
    classification: 'reversible',
    params: [
        { id: 'segmentId', type: 'string', required: true, description: 'The shot (segment) id from readTimeline.' },
        { id: 'what', type: 'enum', required: true, options: ['music', 'picture'], description: "What to un-link: 'music' (the sound piece driving the shot) or 'picture' (its first-frame picture)." },
    ],
    run: async (args) => {
        const segmentId = String(args.segmentId ?? '').trim();
        if (!segmentId) return { ok: false, message: 'Which shot? Give its id (readTimeline lists them).' };
        const what = args.what === 'picture' ? 'picture' : args.what === 'music' ? 'music' : '';
        if (!what) return { ok: false, message: "Say what to un-link: 'music' (the sound piece) or 'picture' (its first-frame picture)." };
        const { useSegments } = await import('@/stores/segment-store');
        const seg = useSegments.getState().segments.find((s) => s.id === segmentId);
        if (!seg) return { ok: false, message: `There is no shot "${segmentId}". Use readTimeline for the shot ids.` };

        if (what === 'picture') {
            // H-RUN-39 (live 2026-11-10): a picture plugged in by a CANVAS CABLE is not only the shot's stored first frame —
            // the app's own Unlink = cut the picture cable with the canvas's own cut door (the Shift/Alt-click path, one
            // Ctrl+Z) AND clear the stored slot (unlinkPictureOfShot). Both doors, nothing AD-only.
            // H-RT-20 (owner 2026-11-13): ORDER + KEEP. The slot used to be cleared FIRST: the canvas's wire pass wrote it
            // straight back from the still-plugged cable, then (cable gone, slot set) the auto-wire drew a NEW cable from a
            // new "Picture" card → "still linked" 3×, and the shot flipped to Text to Video, lost its engine and grew 55→57 s.
            // Now: cut → read THAT cable back by id from the live canvas → clear the slot → the shot's kind / engine /
            // length / place are put back if anything re-derived them. Only the cable leaves.
            const { unlinkPictureOfShot, readCanvasShotPictures, getCanvasDisconnector, getCanvasEdgeReader } = await import('@/components/vpb/ltx/muybridge-handle');
            const { DERIVED_VIDEO_JOBS } = await import('@/lib/segments');
            const { settle } = await import('./ad-read-back-kit');
            const keep = { job: seg.job, modelPick: seg.modelPick, duration: seg.duration, start: seg.start };
            const oldKey = seg.firstKey;
            const target = `segment-${segmentId}`;
            const wired = readCanvasShotPictures(segmentId);
            let cut = '';
            let edgeIds: string[] = [];
            if (wired?.firstNodeId) {
                const disconnect = getCanvasDisconnector();
                if (!disconnect) return { ok: false, message: 'Muybridge is not open, so I can’t cut the picture cable. Open Muybridge first (openSection muybridge), then ask again.' };
                const res = await disconnect(wired.firstNodeId, target);
                if (!res.ok) return { ok: false, message: `The picture cable into shot ${segmentId} is still there: ${res.message}` };
                cut = wired.firstNodeId;
                edgeIds = res.edgeIds ?? [];
            }
            const stored = unlinkPictureOfShot(segmentId);
            if (!stored && !cut) return { ok: false, message: `Shot ${segmentId} has no picture linked (none stored, no picture cable on the canvas), so there is nothing to un-link.` };
            const drift = (): string[] => {
                const now = useSegments.getState().segments.find((s) => s.id === segmentId);
                if (!now) return ['the shot itself'];
                return (Object.keys(keep) as Array<keyof typeof keep>).filter((k) => now[k] !== keep[k]);
            };
            const hasEdge = getCanvasEdgeReader();
            // The read-back (H-RT-8 + H-RT-20): THAT cable (by id) is gone from the canvas's LIVE edges, the shot no longer
            // shows the cut card as its first picture, its slot no longer holds the old picture — and nothing else moved.
            // React commits on its next render, so look up to ~1 s; any re-derived field is put back on the way.
            const settled = await settle(() => {
                if (drift().length) {
                    useSegments.getState().update(segmentId, { ...keep, ...(DERIVED_VIDEO_JOBS.has(keep.job) ? { jobPicked: true } : {}) });
                    return false;
                }
                if (cut && hasEdge && (edgeIds.some((id) => hasEdge(cut, target, id)) || hasEdge(cut, target))) return false;
                if (cut && readCanvasShotPictures(segmentId)?.firstNodeId === cut) return false;
                const nowKey = useSegments.getState().segments.find((s) => s.id === segmentId)?.firstKey;
                return !(oldKey && nowKey === oldKey);
            });
            if (!settled) {
                const moved = drift();
                return { ok: false, message: moved.length
                    ? `The picture cable into shot ${segmentId} was cut, but its ${moved.join(', ')} changed and would not go back after 1 s.`
                    : `The cut was sent, but shot ${segmentId} still shows the picture cable${cut ? ` from ${cut}` : ''} on the canvas after 1 s.`,
                data: { segmentId, ...(cut ? { cutFrom: cut } : {}) } };
            }
            const tail = `the picture stays on the canvas, free to pair again. The shot is still ${jobLabel(segmentId, useSegments.getState().segments)} — its engine and length are unchanged.`;
            return { ok: true, message: `Un-linked the first-frame picture from shot ${segmentId}${cut ? ` (cut the cable ${edgeIds.join(', ') || `from ${cut}`})` : ''} — ${tail}`,
                say: `Un-linked the first-frame picture from ${shotName(segmentId, useSegments.getState().segments)} — ${tail}`,
                data: { segmentId, ...(cut ? { cutFrom: cut, edgeIds } : {}) } };
        }

        const { unlinkShotFromSound } = await import('@/components/vpb/ltx/StoryTownMenuItems');
        const r = unlinkShotFromSound(segmentId);
        if (!r) return { ok: false, message: `Shot ${segmentId} is not linked to sound, so there is nothing to un-link.` };
        return { ok: true, message: `Un-linked shot ${segmentId} from its sound. It is now ${jobLabel(segmentId, useSegments.getState().segments)} — deleting the sound piece leaves it.`, data: { segmentId, job: r.job } };
    },
};

/* ─── relinkShotClip (clip-relink, 2026-11-10) — the AD's door for "Give this shot a clip…" ───
   ONE action, TWO doors: calls the SAME exported `relinkShotClip` the empty shot card's right-click
   menu calls (muybridge-handle) — never an AD-only copy. No clip is deleted, so no delete warning. */
export const relinkShotClipTool: ADTool = {
    key: 'relinkShotClip',
    area: 'muybridge',
    label: 'Give a shot its clip back',
    description:
        'Give a shot card that says "not made" its video clip back — the SAME as the empty shot card\'s right-click ' +
        '"Give this shot a clip…". Use it when a shot lost its clip and another (duplicate) card now holds it, e.g. ' +
        '"give Shot 3 back its clip and remove the duplicate card". The shot takes the clip (it becomes made, and ' +
        'follows the clip\'s time and track). If another card holds that clip it is removed ONLY when it is an empty ' +
        'duplicate (no prompt, no model pick, no versions) — the clip itself always stays on the timeline. A card ' +
        'with its own prompt or work is refused (move or delete it first). Only video clips. Pass the shot id ' +
        '(segmentId) and the clip id from readTimeline. One Ctrl+Z puts both cards back.',
    classification: 'reversible',
    params: [
        { id: 'shotId', type: 'string', required: true, description: 'The shot (segment) id from readTimeline — the card that says "not made".' },
        { id: 'clipId', type: 'string', required: true, description: 'The VIDEO clip id from readTimeline to give it.' },
    ],
    run: async (args) => {
        const shotId = String(args.shotId ?? '').trim();
        const clipId = String(args.clipId ?? '').trim();
        if (!shotId || !clipId) return { ok: false, message: 'Give both the shot id and the clip id (readTimeline lists them).' };
        const { relinkShotClip } = await import('@/components/vpb/ltx/muybridge-handle');
        const r = relinkShotClip(shotId, clipId);
        if (!r.ok) return { ok: false, message: r.error };
        const { useSegments } = await import('@/stores/segment-store');
        const segs = useSegments.getState().segments;
        return {
            ok: true,
            message: `${shotName(shotId, segs)} has its clip back${r.droppedId ? ' — the empty duplicate card was removed; the clip stayed on the timeline' : ''}. One Ctrl+Z undoes it.`,
            data: { shotId, clipId, droppedCardId: r.droppedId },
        };
    },
};

/** The card-foot word for a shot's kind (`TOOL_NAME ?? JOB_LABEL`) — the same word the shot card shows. */
function jobLabel(segmentId: string, segments: readonly import('@/lib/segments').Segment[]): string {
    const seg = segments.find((s) => s.id === segmentId);
    if (!seg) return 'unchanged';
    return shotJobLabel(seg); // FIX O1 / GUARD Q2: THE job word
}

/* ─── showShot (AD-3 / Hole 4, 2026-10-23) — the AD's door for "Show its card" ───
   ONE action, TWO DOORS: this calls the SAME exported `showShotOnCanvas(segmentId)` the shot box's
   right-click menu (TrackRulerMenu "Show its card"), the timeline double-click (SegmentLayer) and the
   editing panel call — never an AD-only copy. Reversible and free (it only moves the view and opens the
   segment). Targeted by segment id, never position. Returns the card's foot line (type · model) so the
   director hears WHAT was brought into view. The foot word is `shotFoot` — the SAME `TOOL_NAME ?? JOB_LABEL`
   + `shotModelName` pair the card face and the compact shot list use, so the two can never disagree. */
export const showShot: ADTool = {
    key: 'showShot',
    area: 'muybridge',
    label: 'Show a shot’s card',
    description:
        'Bring a shot’s card into view on the canvas — the SAME thing as the shot box’s right-click “Show its card” ' +
        '(and double-clicking the box on the timeline): it switches the centre view to Canvas and opens that shot’s ' +
        'Properties. Reversible and free (nothing is made, nothing is deleted) — use it to put a named card in front ' +
        'of the director. Pass the segmentId from readTimeline (never a shot number). Returns the card’s foot line ' +
        '(its kind · its model) so you can say what is on screen. Muybridge must be open.',
    classification: 'reversible',
    params: [
        { id: 'segmentId', type: 'string', required: true, description: 'The shot (segment) id from readTimeline.' },
    ],
    run: async (args) => {
        const segmentId = String(args.segmentId ?? '').trim();
        if (!segmentId) return { ok: false, message: 'Which shot? Give its id (readTimeline lists them).' };
        const { getMuybridgeReader } = await import('@/components/vpb/ltx/muybridge-handle');
        if (!getMuybridgeReader()) {
            return { ok: false, message: "Muybridge is not open, so I can't bring a card into view. Open Muybridge first (openSection muybridge), then ask again." };
        }
        const { useSegments } = await import('@/stores/segment-store');
        const seg = useSegments.getState().segments.find((s) => s.id === segmentId);
        if (!seg) return { ok: false, message: `There is no shot "${segmentId}". Use readTimeline for the shot ids.` };
        const { showShotOnCanvas, shotModelName } = await import('@/components/vpb/ltx/muybridge-handle');
        showShotOnCanvas(segmentId);   // the app's own door — the button/menu call this exact function
        const foot = shotFoot(seg, shotModelName(seg));
        return { ok: true, message: `Showing shot ${segmentId}’s card on the canvas — it is ${foot}.`, data: { segmentId, foot } };
    },
};

/* ─── arrangeCanvas (owner t_77f9784f, 2026-10-25) — tidy the canvas's cards ───
   ONE ACTION, TWO DOORS: this lands on the SAME function the Arrange button/menu calls
   (`arrangeCanvasNow` → the canvas's registered arranger), never an AD-only copy. It ONLY moves
   card positions — it never changes cables, the timeline or takes. The layout engine
   (`planWall`, the storyboard wall, 2026-11-13) is pure; the canvas turns its plan into node
   positions and zooms to fit. ONE layout, no presets (owner 2026-11-13); an old call that still
   names a preset ('timeline'|'grid'|'stack'|'fan'|'row') does the wall and the reply says so plainly.
   DIRECTION (`inputsAbove`, default true = ▲) puts a shot's inputs above it or below it (▼). Muybridge
   must be open. */
export const arrangeCanvasTool: ADTool = {
    key: 'arrangeCanvas',
    area: 'muybridge',
    label: 'Arrange the canvas',
    description:
        'Tidy the Muybridge canvas into a storyboard wall — the SAME thing as the Arrange button (the ⧉ corner control). ' +
        'Every card gets a place: the Story Bible cards in one row on top; then one column per shot (sound shots too) in ' +
        'the order of the cut — each column holds everything wired INTO that shot, then the shot, then the cards that ' +
        'finish its video (upscale, grade, refine…) one under another; a card wired into several shots goes with the ' +
        'first one; a shot\'s inputs and its finishing cards each sit at most 3 deep, then continue in the next ' +
        'column beside them; every card wired to no shot is parked in one block after the last column. Moves cards ONLY: ' +
        'never cables, the timeline or takes, so it is fully reversible. There is ONE layout — no styles to pick. ' +
        '`inputsAbove` sets the DIRECTION — true (the default ▲) puts a shot\'s inputs ABOVE it and its finishing cards ' +
        'below; false (▼) flips that. The canvas zooms to fit afterwards. ' +
        'Say "arrange the canvas, inputs below" → arrangeCanvas(inputsAbove:false). Because it only moves ' +
        'cards, it never deletes or re-renders anything. Muybridge must be open.',
    classification: 'reversible',
    menu: { group: 'Direct', label: 'Arrange the canvas', starter: 'Arrange the canvas', icon: 'layout', order: 20 },
    params: [
        { id: 'inputsAbove', type: 'boolean', required: false,
          description: 'true (default) = a shot’s inputs sit above it (▲); false = below it (▼).' },
        { id: 'direction', type: 'enum', options: ['up', 'down'], required: false,
          description: 'Plain-language direction: "up"/"above" = inputs above (▲), "down"/"below" = inputs below (▼). Use instead of inputsAbove when the user says above/below.' },
    ],
    run: async (args) => {
        // ONE layout (owner 2026-11-13). An old call that still names a preset is never refused —
        // it does the wall, and the reply says plainly that the preset is gone.
        const oldPreset = args.preset !== undefined && args.preset !== null && String(args.preset).trim() !== '';
        // DIRECTION: `inputsAbove` wins if the model passed it; else read the plain `direction`
        // word; else leave the remembered choice (the door defaults to it). 'above'/'up' → true.
        let inputsAbove: boolean | undefined;
        if (typeof args.inputsAbove === 'boolean') inputsAbove = args.inputsAbove;
        else if (typeof args.direction === 'string') {
            const d = args.direction.trim().toLowerCase();
            if (d === 'up' || d === 'above' || d === 'over') inputsAbove = true;
            else if (d === 'down' || d === 'below' || d === 'under') inputsAbove = false;
            else return { ok: false, message: 'Direction must be "up"/"above" or "down"/"below".' };
        }
        const { getCanvasArranger, arrangeCanvasNow } = await import('@/components/vpb/ltx/muybridge-handle');
        if (!getCanvasArranger()) {
            return { ok: false, message: "Muybridge is not open, so I can't arrange the canvas. Open Muybridge first (openSection muybridge), then ask again." };
        }
        // The remembered direction when the caller gives none — same default the button uses.
        const { readArrangeInputsAbove } = await import('@/components/vpb/ltx/muybridge-handle');
        const dir = inputsAbove ?? readArrangeInputsAbove();
        let applied: { inputsAbove: boolean };
        // Where every card sat BEFORE — the change check compares against it (by card id).
        const { readCanvasPositions } = await import('@/components/vpb/ltx/muybridge-handle');
        const before = readCanvasPositions();
        try {
            applied = arrangeCanvasNow(dir);
        } catch (e) {
            return { ok: false, message: `Couldn't arrange the canvas: ${e instanceof Error ? e.message : String(e)}` };
        }
        const where = applied.inputsAbove ? 'inputs above their shots (▲)' : 'inputs below their shots (▼)';
        return {
            ok: true,
            message: `${oldPreset ? 'Arrange has one layout now — the storyboard wall. ' : ''}Arranged the canvas as the storyboard wall — ${where}. Only card positions moved; cables, the timeline and takes are untouched.`,
            data: { ...applied, before },
        };
    },
};

/** The card's FOOT line text — kind word · model — the same pair the card face draws (AD-3).
 *  Kind = `TOOL_NAME ?? JOB_LABEL` (the exact word `shotLines` and `SegmentCard` use); the model is
 *  `shotModelName(seg)` from the handle — the SAME default-pick rule the card foot uses (`chosenModel`
 *  over `rankModels`, then `plainModelName`), so the AD can never name a different model than the card
 *  shows (AD-6: it used to say 'best available' while the card foot showed the real model). Pure — tested. */
function shotFoot(seg: { job: import('@/lib/capability-map').Job }, modelName: string): string {
    const kind = shotJobLabel(seg); // FIX O1 / GUARD Q2: THE job word
    return `${kind} · ${modelName}`;
}

/** SOURCE-SIZE TRUTH (owner 2026-12-08, "don't change the timeline"): the take a tool runs ON, BY ID — `takeId` (its vault
 *  key) or the director's "take 2" resolved ONCE to that id (same as runGpuTool). Never a switch of the shown take. */
function namedTakeKey(args: Record<string, unknown>, clipId: string): { key?: string } | { error: string } {
    if (typeof args.takeId === 'string' && args.takeId.trim()) return { key: args.takeId.trim() };
    const n = gpuTakeArg(args.take);
    if (args.take !== undefined && args.take !== null && args.take !== '' && !n) return { error: `"${String(args.take)}" is not a take number (1, 2, 3…).` };
    if (!n) return {};
    const takes = getClipKeyReader()?.(clipId)?.takes;
    if (!takes) return { error: 'Muybridge is not open (or there is no such clip), so I can\'t find that take. Open Muybridge first (openSection muybridge), then ask again.' };
    const r = takeIdForNumber(takes, n);
    return 'error' in r ? { error: r.error } : { key: r.id };
}
const TAKE_PARAMS = [
    { id: 'take', type: 'number' as const, description: 'The take to run ON, as the director named it (1 = first take; checkClipTakes lists them). Default: the take the clip shows. The shown take is NEVER switched — do not call setShotSettings take to pick it.' },
    { id: 'takeId', type: 'string' as const, description: 'Instead of take: that take\'s id (its saved key from checkClipTakes).' },
];

/* ─── makeIt4k (the owner 2026-10-18 FINAL; M-4K 2026-11-08) — the shot's own "Make it 4K" button,
   one function, every finished shot ───
   One action, two doors (the UI button + this tool call the SAME getUpscaleMaker() function).
   LTX (local GPU) takes re-render in place as a NEW take. Any other engine instead gets an Upscale
   tool card wired to the clip (same `newFinishingNode`/`addToolCard` path as the clip's own
   Tools → Upscale — never a copy), pre-set to 3840 × 2160 with the best PROVEN engine on the
   director's keys — nothing runs or bills yet. The AD must then run it with `makeToolCard`
   (kind 'upscale', the returned cardId) only AFTER the director's OK. This is NOT the generic
   image/video Upscale tool. */
async function fourKRefusal(segmentId: string): Promise<string | null> {
    const { useSegments } = await import('@/stores/segment-store');
    const segs = useSegments.getState().segments;
    const seg = segs.find((s) => s.id === segmentId);
    if (!seg) return `There is no shot "${segmentId}" on the timeline — readTimeline lists the shot ids.`;
    if (!seg.clipId || seg.status !== 'done') {
        return `"Make it 4K" needs a finished take — ${cap(shotName(segmentId, segs))} isn't made yet.`;
    }
    return null;
}

/** FINISH vs UPSCALE: the Finish… row the director's words name — from the SAME `finishMenu` the menus show.
 *  No finish for this take's model → plain words pointing at Upscale (never a silent upscale instead). */
async function finishRowFor(segmentId: string, args: Record<string, unknown>, takeKey?: string): Promise<{ target?: import('@/components/vpb/ltx/use-segment-runner').FinishTarget } | { error: string }> {
    const { useSegments } = await import('@/stores/segment-store');
    const { finishMenu, clipFactsOf } = await import('@/components/vpb/ltx/finish-choices');
    const { useOutputAspect } = await import('@/stores/output-aspect-store');
    const seg = useSegments.getState().segments.find((s) => s.id === segmentId);
    if (!seg?.clipId) return { error: 'This shot has no finished take yet.' };
    const rec = getClipKeyReader()?.(seg.clipId);
    const shown = takeKey ? rec?.takes?.find((t) => t.key === takeKey) : rec?.takes?.find((t) => t.active);
    if (takeKey && !shown) return { error: 'The take that was named is no longer on this clip (deleted?) — checkClipTakes lists its takes. Nothing was sent.' };
    const settings = shown?.settings;
    // SOURCE-SIZE TRUTH: that take's measured pixels (the clip reader's own width/height = the shown take).
    const facts = clipFactsOf(shown?.width || takeKey ? shown : rec, rec?.seconds ?? seg.duration);
    const menu = finishMenu({ pick: seg.modelPick, takeSettings: settings, aspect: seg.aspect || useOutputAspect.getState().aspect || '16:9', clip: facts });
    if (!menu) return { error: 'The model that made this take has no Finish (only Seedance 2.5 / FLUX 3 drafts, LTX on your GPU and Kling takes do). Offer Upscale instead: addToolCard kind \'upscale\' with an engine + size (readToolEngines tool \'upscale\').' };
    const m = typeof args.size === 'string' ? args.size.match(/(\d{3,5})\s*[x×*]\s*(\d{3,5})/i) : null;
    const size = m ? `${m[1]} × ${m[2]}` : null;
    const fmt = args.format === 'mov' ? 'mov' : null;
    const mode = args.mode === 'edit' ? 'Edit' : args.mode === 'reference' ? 'Reference' : null;
    const rows = menu.rows.filter((r) => (!size || r.label.startsWith(size)) && (fmt ? r.label.endsWith('· mov') : !r.label.endsWith('· mov')) && (!mode || r.label.endsWith(`· ${mode}`)));
    const list = menu.rows.map((r) => r.label).join(' / ');
    if (!rows.length) return { error: `${menu.header} offers: ${list} — not ${[size, fmt, mode].filter(Boolean).join(' ') || 'that'}. Pick one of those.` };
    if (!mode && rows.length > 1 && rows.every((r) => / · (Edit|Reference)$/.test(r.label))) return { error: `${menu.header}: ask the director — "edit" keeps the shot, "reference" follows it.` };
    const row = rows[0];
    if (row.off) return { error: row.off };
    return takeKey ? { target: { ...(row.target ?? {}), takeKey } } : { ...(row.target ? { target: row.target } : {}) };
}

export const makeIt4k: ADTool = {
    key: 'makeIt4k',
    area: 'muybridge',
    label: 'Finish',
    description:
        'FINISH a finished shot — the SAME model that made the take re-makes it bigger, as a NEW take (the draft stays). ' +
        'The SAME rows as the shot\'s "Finish…" (right-click → Finishing tools, Properties Tools tab): only a take whose ' +
        'model HAS a finish can be finished — a Seedance 2.5 / FLUX 3 maker draft (its maker\'s finish sizes; Seedance ' +
        'also "3840 × 2160" as mov; a draft past its 14 days is refused "Draft expired — make a new draft"), an LTX take ' +
        'on the director\'s GPU (2× second pass, or Tiled Fusion "3840 × 2160" / "7680 × 4320"), or any Kling take ' +
        '(Kling O3 4K at 3840 × 2160, mode "edit" keeps the shot / "reference" follows it; clip 3–15 s, ≥ 720 px). ' +
        'Paid finishes ask the director first. Any OTHER take has no Finish: say so and offer Upscale instead — ' +
        'addToolCard kind \'upscale\' with engine + size (another model makes the clip bigger; readToolEngines tool ' +
        '\'upscale\' lists the engines). `size` = real pixels from the Finish list (e.g. "3840 × 2160"); absent = the ' +
        'first size on the list. Use readTimeline first to get the segmentId.',
    classification: 'costly', // the LTX path uses the GPU for minutes; the card path bills on makeToolCard, not here
    params: [
        { id: 'segmentId', type: 'string', description: 'The shot (segment) id to finish.' },
        { id: 'size', type: 'string', description: 'Optional real pixels, e.g. "3840 × 2160" or "7680 × 4320". Absent = up to 3840 × 2160.' },
        { id: 'format', type: 'enum', options: ['mp4', 'mov'], description: 'Optional: a maker draft finish as .mov (Seedance 2.5 only).' },
        { id: 'mode', type: 'enum', options: ['edit', 'reference'], description: 'Kling takes only: "edit" keeps the shot, "reference" follows it (Kling O3 4K).' },
        ...TAKE_PARAMS,
    ],
    // A shot with no finished take is refused BEFORE the director is asked (never an ask card for a no).
    precheck: async (args) => {
        const segmentId = typeof args.segmentId === 'string' ? args.segmentId.trim() : '';
        return segmentId ? fourKRefusal(segmentId) : null;
    },
    run: async (args) => {
        const segmentId = typeof args.segmentId === 'string' ? args.segmentId.trim() : '';
        if (!segmentId) return { ok: false, message: 'Give the shot (segment) id to make 4K (use readTimeline first).' };
        const refused = await fourKRefusal(segmentId);
        if (refused) return { ok: false, message: refused, data: { segmentId } };
        const upscale = getUpscaleMaker();
        if (!upscale) return { ok: false, message: 'Muybridge is not open. Open Muybridge first (openSection muybridge), then ask again.' };
        // FINISH vs UPSCALE (owner GO 2026-12-08): the SAME rows the Finish… menu lists (finish-choices `finishMenu`).
        const { useSegments } = await import('@/stores/segment-store');
        const named = namedTakeKey(args, useSegments.getState().segments.find((s) => s.id === segmentId)?.clipId ?? '');
        if ('error' in named) return { ok: false, message: named.error, data: { segmentId } };
        const row = await finishRowFor(segmentId, args, named.key);
        if ('error' in row) return { ok: false, message: row.error, data: { segmentId } };
        const since = Date.now();
        const run = upscale(segmentId, row.target);
        const first = await untilJobAccepted(run, shotJobId(segmentId), since);
        const finish = (res: Awaited<typeof run>): ADToolResult => {
        if (!res.ok) return { ok: false, message: `Not finished: ${res.error}`, data: { segmentId } };
        if ('pending' in res && res.pending) return { ok: true, message: res.message, data: { segmentId } };
        if ('cardAdded' in res && res.cardAdded) {
            return {
                ok: true,
                message: `${res.message}${runItLine(res.cardId)}`,
                data: { segmentId, cardId: res.cardId, engine: res.engine },
            };
        }
        const done = res as Extract<typeof res, { clipId: string }>;
        return { ok: true, message: `Finished — new take ${done.take} on the timeline (clip ${done.clipId}); the draft stays.`, data: done };
        };
        if (first.settled) return finish(first.value);
        const job = await acceptedJob(shotJobId(segmentId), since);
        return startedResult({ what: `Finish of ${job?.what ?? await liveShotName(segmentId)}`, engine: job?.engine ?? 'your GPU', aboutS: job?.estimateS, ...(job?.usual !== undefined ? { usual: usualWords(job.usual) } : {}),
            waiting: job?.phase === 'waiting', jobId: shotJobId(segmentId), data: { segmentId } }, run.then(finish));
    },
};

/* ─── runGpuTool (owner 2026-11-11) — the LTX GPU tools in the clip menu ("your GPU"): Tiled Fusion 4K/8K,
   Alpha Matte, Clean Plate, Day to Night… The SAME runner the menu rows call (use-segment-runner runGpuTool via
   getGpuToolRunner). The runner reads the SAVED file back per tool kind (W×H, length, alpha / EXR / sound) and fails
   typed (wrong-output) on a mismatch; the landing check then reads the timeline's saved file against `makes`. */
const GPU_SIZES = ['FullHD', '4K', '8K'];
/** The take number the director named (1-based), or undefined. "4", 4, "take 4" all read 4. */
const gpuTakeArg = (v: unknown): number | undefined => { const n = Number(String(v ?? '').replace(/^\s*take\s*/i, '')); return Number.isInteger(n) && n >= 1 ? n : undefined; };
const gpuOutputSize = (v: unknown) => (GPU_SIZES.includes(String(v)) ? v as GpuOutputSize : undefined);
/** The clip's source size off the timeline (the same clip reader the landing check uses); null = not recorded. */
function clipSource(clipId: unknown): { width: number; height: number; seconds?: number } | null {
    const c = typeof clipId === 'string' ? getClipKeyReader()?.(clipId.trim()) : null;
    return c?.width && c.height ? { width: c.width, height: c.height, seconds: c.seconds } : null;
}

export const runGpuTool: ADTool = {
    key: 'runGpuTool',
    area: 'muybridge',
    label: 'Run a GPU tool on a clip',
    description:
        'Run one of the LTX tools on the director\'s own GPU on a finished timeline clip — the SAME rows as the clip\'s ' +
        'right-click menu. listGpuTools lists every one (ready, or not yet with its reason) and the size each makes from ' +
        'a clip; openSkill gpu-finishing / gpu-change / gpu-repair / gpu-motion / gpu-sound for what each does. ' +
        'A tool NOT available yet is refused with its reason — say that reason plainly. ' +
        'outputSize: tiled-4k FullHD | 4K | 8K (1920×1080 in → exactly 3840×2160 at 4K, 7680×4320 at 8K); hdr 4K = the 4K choice ' +
        '(16-bit EXR + HDR preview at 4K, exact W×H), leave it out = Normal (the clip\'s own size). ' +
        'dub-it ("New Lines"): words REQUIRED = the new line (or the full form "<who>, speaking in <language> saying: \"<line>\""). ' +
        'foley ("Sound Effects"): lands as a SOUND clip under the video clip (a re-run = a new take of that sound), up to ~7 s. ' +
        'words = a short description of the shot (optional unless said). A video tool\'s result is a NEW take on the same clip with a NEW ' +
        'random seed (nothing overwritten); runs minutes; your GPU time. The saved file is read back: if its size, ' +
        'length, alpha or sound is not what was promised, the run FAILS — say so, never "done". Use readTimeline first for the clipId. ' +
        'take = the take number the director NAMED ("take 4" → 4, the numbers checkClipTakes lists) — ALWAYS pass it when a take is named; ' +
        'without it the tool runs on the take the clip shows. The result says which take it ran on. ' +
        'Maker settings (Prompt Enhance, strengths, model build…): readRecipeSettings / setRecipeSetting with this clipId + tool BEFORE the run; ' +
        'the result says which settings ran and the exact words sent to the model (or that the recipe does not report them). ' +
        'tool = the id, or the director\'s plain name as said ("Instant Shave", "Sound effects", "Upscale 2x" — mapped to the id). ' +
        'Several tools asked = one runGpuTool call PER tool, one per step, each after the last one\'s result; each waits in line on its own. ' +
        'Say tool and engine names to the director, never these ids.',
    classification: 'costly', // minutes of the rented GPU — asks first
    params: [
        { id: 'tool', type: 'enum', options: Object.keys(LTX_GPU_TOOLS), required: true, description: 'The GPU tool id (listGpuTools).', optionNames: gpuToolNames },
        { id: 'clipId', type: 'string', required: true, description: 'The timeline clip id (readTimeline).' },
        { id: 'words', type: 'string', description: 'Optional short description of the shot / the change.' },
        { id: 'outputSize', type: 'enum', options: GPU_SIZES, description: 'tiled-4k: FullHD | 4K | 8K (default 4K). hdr: 4K = the 4K choice; leave out = Normal.' },
        { id: 'take', type: 'number', description: 'The take to run ON, as the director named it (1 = first take; checkClipTakes lists them). Default: the take the clip shows.' },
    ],
    // HONESTY: the ask card says the real W×H and length BEFORE the click (gpuToolMakes — the run's own numbers).
    ask: (args) => {
        const id = String(args.tool ?? '') as ClipToolId;
        const t0 = LTX_GPU_TOOLS[id];
        const sized = t0 ? gpuToolSized(t0, gpuOutputSize(args.outputSize)) : undefined;
        const t = sized && !('error' in sized) ? sized : undefined;
        const name = (gpuToolRows().find((r) => r.id === id)?.name ?? id) + (t0?.at4k && t === t0.at4k ? ' · 4K' : '');
        const src = clipSource(args.clipId);
        const makes = t && src ? gpuMakesText(gpuToolMakes(t, src, { outputSize: gpuOutputSize(args.outputSize) })) : 'its size is read from the clip when it runs';
        const on = gpuTakeArg(args.take) ? ` take ${gpuTakeArg(args.take)}` : ' (the take it shows)';
        return `Run ${name} on clip ${String(args.clipId ?? '')}${on}? It ${makes} — ${t?.output === 'sound' ? 'a sound clip under it' : 'a new take'}, on your GPU (minutes of GPU time).`;
    },
    precheck: async (args) => {
        const t0 = LTX_GPU_TOOLS[String(args.tool ?? '') as ClipToolId];
        if (!t0) return `There is no GPU tool "${String(args.tool ?? '')}". Tools: ${gpuToolRows().map((r) => plainToolName(r.id)).join(', ')}.`;
        const nm = plainToolName(String(args.tool));
        const t = gpuToolSized(t0, gpuOutputSize(args.outputSize));
        if ('error' in t) return `${nm}: ${t.error}.`;
        if (t.fromDraft) { // draft-finish: a Draft take only, your GPU only — the SAME refusal the button + the runner say
            const takes = getClipKeyReader()?.(String(args.clipId ?? '').trim())?.takes;
            const n0 = gpuTakeArg(args.take);
            const tk = n0 ? takes?.find((x) => x.take === n0) : takes?.find((x) => x.active);
            const no = finishRefusal(takeGrade(tk?.settings), { hasGpu: !!(await import('@/lib/ai/comfyui-client')).comfyUrl() });
            if (no) return no;
        }
        if (!t.ready) return `${nm}${t === t0.at4k ? ' at 4K' : ''} isn't available yet: ${t.reason}.`;
        if (t.needsWords && !(typeof args.words === 'string' && args.words.trim())) return `${nm} needs words: ${t.needsWords}.`;
        // LTX-11 follow-up: the director's "take 4" is resolved ONCE, here (before the ask card), to that take's ID
        // (its saved vault key). The yes runs on that id — a take deleted meanwhile never shifts the target.
        const n = gpuTakeArg(args.take);
        if (n && typeof args.takeId !== 'string') {
            const takes = getClipKeyReader()?.(String(args.clipId ?? '').trim())?.takes;
            if (!takes) return 'Muybridge is not open (or there is no such clip), so I can\'t find that take. Open Muybridge first (openSection muybridge), then ask again.';
            const r = takeIdForNumber(takes, n);
            if ('error' in r) return `${nm}: ${r.error}.`;
            args.takeId = r.id;
        }
        return null;
    },
    run: async (args) => {
        const tool = String(args.tool ?? '') as ClipToolId;
        const nm = plainToolName(tool); // GPU smoke 2026-11-15 (R2b): the director reads names, never the id
        const clipId = typeof args.clipId === 'string' ? args.clipId.trim() : '';
        if (!clipId) return { ok: false, message: 'Give the clip id (use readTimeline first).', errorKind: 'wrong-target' };
        const t0 = LTX_GPU_TOOLS[tool];
        if (!t0) return { ok: false, message: `There is no GPU tool "${tool}".`, errorKind: 'bad-params' };
        const t = gpuToolSized(t0, gpuOutputSize(args.outputSize));
        if ('error' in t) return { ok: false, message: `${nm}: ${t.error}.`, errorKind: 'bad-params' };
        if (!t.ready) return { ok: false, message: `${nm}${t === t0.at4k ? ' at 4K' : ''} isn't available yet: ${t.reason}.`, errorKind: 'unsupported' };
        const runner = getGpuToolRunner();
        if (!runner) return { ok: false, message: 'Muybridge is not open. Open Muybridge first (openSection muybridge), then ask again.' };
        const take = gpuTakeArg(args.take);
        if (args.take !== undefined && args.take !== null && args.take !== '' && !take) return { ok: false, message: `"${String(args.take)}" is not a take number (1, 2, 3…).`, errorKind: 'bad-params' };
        const takeId = typeof args.takeId === 'string' && args.takeId ? args.takeId : undefined;
        // A LONG JOB NEVER HOLDS THE AD CHAT: return "Started —" once the GPU job is on the job list; `finish` lands it later.
        const since = Date.now();
        const jobId = gpuId(clipId); // R2d: this run's OWN job id — never the clip's (a 2nd tool on it must not drop this one)
        const run = runner(tool, clipId, { words: typeof args.words === 'string' ? args.words : undefined, outputSize: gpuOutputSize(args.outputSize), ...(takeId ? { takeId } : { take }), jobId });
        const first = await untilJobAccepted(run, jobId, since);
        const finish = (res: Awaited<typeof run>): ADToolResult => {
        if (!res.ok) {
            const errorKind = ({ 'bad-input': 'bad-params', unavailable: 'unsupported', 'wrong-target': 'wrong-target', network: 'network', 'engine-refused': 'tool-failed', 'wrong-output': 'output-invalid' } as const)[res.kind];
            return { ok: false, message: `${nm} failed (${res.kind}): ${res.error}`, errorKind, data: { clipId, kind: res.kind } };
        }
        // LTX-11 read-back: it ran on the take that was named, by number — never "whatever is showing".
        if (takeId ? res.sourceTakeId !== takeId : take && res.sourceTake !== take) return { ok: false, message: `${nm} ran on take ${res.sourceTake}, not the take ${take} that was asked — treat it as failed.`, errorKind: 'wrong-target', data: res };
        const from = ` from take ${res.sourceTake}`;
        const ran = res.madeWith ? ` ${madeWithLine(res.madeWith)}` : ''; // maker transparency: settings that ran + final words
        if (res.sound) return { ok: true, data: res,
            message: `${nm} done${from} — ${res.fileSeconds?.toFixed(2)} s of sound (take ${res.take}; promised ${gpuMakesText(res.makes).replace('makes ', '')}; seed ${res.seed}) on sound clip ${res.clipId}, under clip ${res.underClipId}.${ran}` };
        const wh = res.width && res.height ? `${res.width}×${res.height}` : 'size unread';
        return {
            ok: true,
            message: `${nm} done${from} — new take ${res.take} on clip ${res.clipId} (${wh}${res.fileSeconds ? `, ${res.fileSeconds.toFixed(2)} s` : ''}; promised ${gpuMakesText(res.makes).replace('makes ', '')}; seed ${res.seed})${res.master ? `; professional file: ${res.master}` : ''}.${ran}`,
            data: res,
        };
        };
        if (first.settled) return finish(first.value);
        const job = await acceptedJob(jobId, since);
        return startedResult({ what: job?.what ?? `${nm} on clip ${clipId}`, engine: job?.engine ?? 'your GPU', aboutS: job?.estimateS, ...(job?.usual !== undefined ? { usual: usualWords(job.usual) } : {}),
            waiting: job?.phase === 'waiting', jobId, data: { clipId } }, run.then(finish));
    },
};

/* ─── listGpuTools (LTX-6) — the AD's "what can my GPU / this clip do": the ONE table, never a copy ─── */
export const listGpuTools: ADTool = {
    key: 'listGpuTools',
    area: 'muybridge',
    label: 'See the GPU clip tools',
    description:
        'List every LTX tool on the director\'s GPU (the clip menu\'s "your GPU" rows): ready ones by name, the rest marked ' +
        'NOT available with the real reason. Pass clipId to hear the exact W×H and length each makes from that clip ' +
        '(before anything runs). Run one with runGpuTool. Free, changes nothing.',
    classification: 'reversible',
    params: [
        { id: 'clipId', type: 'string', description: 'A timeline clip id (readTimeline): the size each tool makes from it.' },
        { id: 'outputSize', type: 'enum', options: GPU_SIZES, description: 'For the 4K / 8K row: FullHD | 4K | 8K (default 4K). SDR to HDR always lists Normal and 4K.' },
    ],
    run: (args) => {
        const src = args.clipId ? clipSource(args.clipId) : null;
        if (args.clipId && !getClipKeyReader()?.(String(args.clipId).trim())) {
            return { ok: false, message: `There is no clip "${String(args.clipId)}" on the open timeline (or Muybridge is closed). readTimeline lists the clip ids.`, errorKind: 'wrong-target' };
        }
        const rows = gpuToolRows(src ?? undefined, gpuOutputSize(args.outputSize));
        const lines = rows.map((r) => (r.ready ? `  ${r.id} — ${r.name}: ready${r.makes ? `, ${r.makes}` : ''}` : `  ${r.id} — ${r.name}: NOT available — ${r.reason}`)
            + (r.at4k ? (r.at4k.ready ? ` · 4K (outputSize=4K): ready${r.at4k.makes ? `, ${r.at4k.makes}` : ''}` : ` · 4K: NOT available — ${r.at4k.reason}`) : ''));
        const head = `${rows.filter((r) => r.ready).length} of ${rows.length} GPU clip tools are ready (runGpuTool; your GPU time; each makes a new take)` +
            (args.clipId ? (src ? ` — sizes for clip ${String(args.clipId)} (${src.width}×${src.height})` : ` — clip ${String(args.clipId)}'s size is not recorded yet, so each size is read when it runs`) : '') + ':';
        return { ok: true, message: `${head}\n${lines.join('\n')}`, data: { tools: rows } };
    },
};

/* ─── checkClipTakes (LTX-8) — after a reload: is each take REALLY saved and playable? Reads the saved file. ─── */
export const checkClipTakes: ADTool = {
    key: 'checkClipTakes',
    area: 'muybridge',
    label: 'Check a clip\'s saved takes',
    description:
        'Read every take of a timeline clip from the SAVED files (the vault, by MediaKey) — what a reload keeps: is each ' +
        'take there, does it open, its real W×H and length, its seed and engine, and (Alpha Matte) whether the ProRes ' +
        'master is saved with its alpha plane. Use it to answer "are my takes there / do they play" — never "for your eyes". Free.',
    classification: 'reversible',
    params: [{ id: 'clipId', type: 'string', required: true, description: 'The timeline clip id (readTimeline).' }],
    run: async (args) => {
        const clipId = String(args.clipId ?? '').trim();
        const reader = getClipKeyReader();
        if (!reader) return { ok: false, message: 'Muybridge is not open. Open Muybridge first (openSection muybridge), then ask again.' };
        const clip = clipId ? reader(clipId) : null;
        if (!clip) return { ok: false, message: `There is no clip "${clipId}" on the open timeline. readTimeline lists the clip ids.`, errorKind: 'wrong-target' };
        const takes = clip.takes ?? [];
        if (!takes.length) return { ok: true, message: `Clip ${clipId} has no extra takes — only its first file.`, data: { clipId, takes: [] } };
        const [{ getMedia }, { probeMediaKey }] = await Promise.all([import('@/lib/media-store'), import('./ad-media-probe')]);
        const lines: string[] = [];
        const out: Array<{ take: number; saved: boolean; opens: boolean | null; width?: number; height?: number; seconds?: number; seed?: string }> = [];
        for (const tk of takes) {
            const s = tk.settings ?? {};
            const grade = takeGrade(s); // draft-finish: "Draft · 960×544 · 5.0 s" from the take's recipe + real pixels
            const facts = [grade?.label, takeHowWords(s), s.Seed ? `seed ${s.Seed}` : ''].filter(Boolean).join(', '); // take-label: how it was made, the label's own words
            const blob = tk.key ? await getMedia(tk.key).catch(() => null) : null;
            if (!blob || blob.size < 64) {
                lines.push(`take ${tk.take}${tk.active ? ' (showing)' : ''}: NOT saved — ${tk.key ? 'no file under its key' : 'no vault key (a reload loses it)'}${facts ? ` [${facts}]` : ''}`);
                out.push({ take: tk.take, saved: false, opens: null });
                continue;
            }
            const p = await probeMediaKey(tk.key!, 'video').catch(() => null);
            const look = !p ? 'saved, not opened (timed out)' : !p.opens ? `saved but will NOT open${p.why ? ` (${p.why})` : ''}`
                : `saved, opens${p.width && p.height ? `, ${p.width}×${p.height}` : ''}${p.durationS ? `, ${p.durationS.toFixed(1)} s` : ''}`;
            let master = '';
            if (s[MASTER_KEY]) {
                const m = await getMedia(s[MASTER_KEY]).catch(() => null);
                master = !m ? '; its ProRes master is NOT saved' : proresHasAlpha(new Uint8Array(await m.arrayBuffer())) ? '; ProRes 4444 master saved, alpha plane present' : '; its ProRes master has NO alpha plane';
            }
            if (s[EXR_KEY]) { // SDR to HDR: open the saved EXR zip, read every frame's header
                const z = await getMedia(s[EXR_KEY]).catch(() => null);
                const f = z ? await exrZipFacts(new Uint8Array(await z.arrayBuffer())).catch(() => null) : null;
                master += !z ? '; its EXR frames are NOT saved' : !f || !f.frames ? '; its EXR zip holds no readable frame'
                    : `; EXR zip saved: ${f.frames} frames, ${f.half ? '16-bit half' : 'NOT all 16-bit half'}, ${f.width ?? '?'}×${f.height ?? '?'}${f.broken.length ? `, ${f.broken.length} broken` : ''}`;
            }
            lines.push(`take ${tk.take}${tk.active ? ' (showing)' : ''}: ${look} (${(blob.size / 1e6).toFixed(2)} MB)${master}${facts ? ` [${facts}]` : ''}${grade?.grade === 'Draft' ? ` ${draftLine(grade)}` : ''}`);
            out.push({ take: tk.take, saved: true, opens: p ? p.opens : null, width: p?.width, height: p?.height, seconds: p?.durationS, seed: s.Seed });
        }
        return { ok: true, message: `Clip ${clipId}: ${takes.length} take${takes.length === 1 ? '' : 's'}, read from the saved files:\n${lines.join('\n')}`, data: { clipId, takes: out } };
    },
};

/* ─── listVideoEngines / setVideoEngine (step 4) — the SAME list + choice as the shot's Model menu ─── */

export interface EngineRow {
    id: string;              // "manifestId|modelId" — what the Model menu stores (seg.modelPick)
    name: string;
    how: 'your key' | 'your GPU' | 'needs a key';
    ready: boolean;
    makesThisLength: boolean;
    pricePerSec: number | null;
    /** This exact model has a logged real run on StoryTown (menu-models `proven`). GPU rows count as
     *  proven here (their check is the machine being reachable). Say "not proven yet" when false. */
    proven: boolean;
    note?: string;
    /** The REAL frame sizes this engine makes for the shot's shape (pixel-sizes.ts — maker docs or a
     *  measured run), biggest first; `setting` is the value a shot's size is set to (internal word,
     *  never shown). Unknown = 'exact size shown after the first take' — never a guess, never a '720p'/'4K' label. */
    sizes?: Array<{ setting: string; text: string }>;
    /** The sizes as words: "1920×1080, 1280×720 (16:9)" or "exact size shown after the first take". */
    sizeText?: string;
    /** GPU TEST H2: THE lengths (s) this engine makes for this job — `shotLengths`, the card's LENGTH chip's own list. */
    lengths?: number[];
    /** The maker's other spellings of this row (old research ids) — a pick by one still finds it. */
    aliases?: string[];
    /** Which door this engine comes through — the grid cell's `door.doorName` (fal.ai, OpenRouter,
     *  the maker's own key…), or 'your GPU' for a comfyui row. Omitted when the grid has no cell for
     *  this id (never guessed) — see BRIDGE GRID 4d. */
    door?: string;
    /** The jobs this engine makes (t2v / i2v / v2v …) — the list says them so the AD never guesses (owner 2026-11-14). */
    jobs?: string[];
    /** Not ready → why (the grid's own reason: needs a key, GPU not answering, …). */
    why?: string;
    /** What THE resolver (engine-names.ts) reads — internal, never put in the AD's data. */
    view?: EngineView;
}

/** Short job words for an engine's line: "t2v, i2v, v2v". */
const JOB_SHORT: Record<string, string> = { 'text-to-video': 't2v', 'image-to-video': 'i2v', 'video-to-video': 'v2v', 'first-last-frame': 'first+last frame', 'audio-to-video': 'a2v', keyframes: 'keyframes', lipsync: 'lip-sync', 'reference-to-video': 'reference pictures' };
export const jobsShort = (jobs: readonly string[]) => [...new Set(jobs.map((j) => JOB_SHORT[j] ?? j))].join(', ');
/** An engine row as THE resolver sees it. */
const rowView = (r: EngineRow): EngineView => r.view ?? { manifestId: r.id.split('|')[0], modelId: r.id.slice(r.id.indexOf('|') + 1), name: r.name, aliases: r.aliases, door: r.door ?? '' };

/** The real sizes of one engine for a shape — injected so engineRows stays pure (tests pass their own). */
export type EngineSizes = (manifestId: string, modelId: string) => Array<{ setting: string; text: string; area: number }>;

/** Pure (tested): the ranked capability list → rows the AD can say out loud, GPU reachability folded in. */
export function engineRows(
    ranked: ReadonlyArray<{ model: { manifestId: string; modelId: string; name: string; keyNeeded: string; provider?: string; wired?: boolean; proven?: boolean; aliases?: string[]; jobs?: ReadonlyArray<{ job: string }> }; spec: { pricePerSec?: number | null }; unlocked: boolean; fit: { kind: string } | null; truth?: { usable: boolean; proven: boolean; reason?: string } }>,
    gpu: { machine: string; reachable: boolean | null },
    sizesOf?: EngineSizes,
    aspect = '16:9',
): EngineRow[] {
    return ranked.map((r) => {
        const isGpu = r.model.manifestId === 'comfyui' || r.model.keyNeeded === 'comfyui';
        const notWired = r.model.wired === false;
        // GRID-HONEST: a ranked row from rankModels carries cellTruth's answer — that IS "ready" (key in this
        // browser, GPU answering now, wired, not closed). Hand-made rows (unit tests) fold the same facts.
        const ready = r.truth ? r.truth.usable : r.unlocked && !notWired && (!isGpu || gpu.reachable === true);
        const sz = sizesOf ? [...sizesOf(r.model.manifestId, r.model.modelId)].sort((a, b) => b.area - a.area) : undefined;
        const measured = sz?.filter((x) => x.area > 0 && x.text !== SIZE_UNKNOWN);
        // AD-F19: nothing measured → just "exact size shown after the first take" (once, no shape tail), never one per setting.
        const sizeWords = sz ? (sz.length && measured!.length ? `${[...new Set(sz.map((x) => x.text))].join(', ')} (${aspect})` : SIZE_UNKNOWN) : undefined;
        const id = `${r.model.manifestId}|${r.model.modelId}`;
        const door = isGpu ? 'your GPU' : gridCellByMenuId(id)?.door.doorName;
        // ONE name per engine (owner 2026-11-14): the card's own name (plainModelName — "… · your GPU" on a GPU row),
        // never the research name the menu doesn't show. The research name stays accepted (engine-names.ts).
        const view: EngineView = { manifestId: r.model.manifestId, modelId: r.model.modelId, name: r.model.name, aliases: r.model.aliases, keyNeeded: r.model.keyNeeded, door: door ?? r.model.provider ?? '' };
        return {
            id,
            proven: r.truth ? r.truth.proven : r.model.proven !== false && r.model.wired !== false,
            name: plainModelName({ name: r.model.name, manifestId: r.model.manifestId, keyNeeded: r.model.keyNeeded as KeyName }),
            // A GPU row is 'your GPU' even when the machine is off — never 'needs a key' (the AD said a GPU engine needed a key).
            how: isGpu ? 'your GPU' : !r.unlocked ? 'needs a key' : 'your key',
            ready,
            makesThisLength: !r.fit || r.fit.kind === 'fits' || r.fit.kind === 'rounds',
            pricePerSec: isGpu ? null : r.spec.pricePerSec ?? null, // GPU time is not free: never $0 (GRID-HONEST)
            ...(notWired ? { note: NOT_WIRED } : isGpu && gpu.reachable !== true ? { note: `${gpu.machine} is ${gpu.reachable === false ? 'not reachable (off?)' : 'not checked'}` } : {}),
            ...(sz ? { sizes: sz.map(({ setting, text }) => ({ setting, text })), sizeText: sizeWords } : {}),
            ...(r.model.aliases?.length ? { aliases: [...r.model.aliases] } : {}),
            ...(door ? { door } : {}),
            ...(r.model.jobs ? { jobs: [...new Set(r.model.jobs.map((j) => j.job))] } : {}),
            ...(!ready && r.truth?.reason ? { why: r.truth.reason } : {}),
            view,
        };
    });
}
// Same words as menu-models' NOT_WIRED_NOTE / pixel-table's SIZE_NOT_MEASURED (locked by one-menu-list.test.ts);
// literal here so this module never statically pulls the registry in.
const NOT_WIRED = 'offered by the maker, not wired in StoryTown yet';
const SIZE_UNKNOWN = 'exact size shown after the first take';
/** The sizes a GPU video row names (smallest → 4K); it makes any W×H in between too (said on the line). */
const GPU_SIZE_WORDS = ['480p', '720p', '1080p', '1440p', '4k'];
/** GPU TEST H2 (pure): an engine line's lengths — "lengths 1 to 10 s" / "lengths 6, 8 or 10 s"; none stated → ''. */
export function lengthsPhrase(lengths: readonly number[] | undefined): string {
    return lengths?.length ? `lengths ${lengthRangeWords(lengths)}` : '';
}
/** H-RUN-104b: a video-to-video row changeClip (restyle / reimagine) can't run (e.g. a performance-transfer cell). */
export const RESTYLE_NO = 'NOT a restyle engine — changeClip (restyle / reimagine) refuses it';

/** How each GPU video-to-video row is really made (ltx-gpu-tools runners) — said on its listVideoEngines line. */
const GPU_V2V_HOW: Record<string, string> = {
    'comfyui|ltx-union-control-v2': 'made from a CLIP on your GPU: runGpuTool union-control (new take)',
    'comfyui|ltx-reimagine-combined-v2': 'made from a CLIP on your GPU: runGpuTool gpu-reimagine (new take)',
    'comfyui|ltx-motion-track-v2': 'follows a drawn motion path from a picture; no clip tool runs it yet (runGpuTool has union-control and gpu-reimagine)',
};

/** An engine row's sizes as words (AD-F19): measured → "sizes 1280×720 (16:9)"; none measured →
 *  "exact size shown after the first take" alone (live said "sizes exact size shown after the first take"). */
export function sizePhrase(sizeText: string | undefined): string {
    if (!sizeText || sizeText.startsWith(SIZE_UNKNOWN)) return SIZE_UNKNOWN;
    return `sizes ${sizeText}`;
}

const jobWords = (j: string) => { const w = j.replace(/-/g, ' '); return `${/^[aeiou]/.test(w) ? 'an' : 'a'} ${w}`; };
/** KR4-5: the footer when the list's prices ARE this job's (enginePrices) — never "rates" then. */
export const PRICES_ARE_THE_RUN = 'Each price is THIS job at the size and length it will really be sent — the same function Usage logs the run with. Say a price exactly as written, never multiply a rate yourself, never call it an estimate.';
/** FIX S1 (KC14-2): the footer when the director's message did not ask about cost — the list carries no price. */
export const NO_PRICES_UNASKED = 'No prices in this list: the director did not ask about cost. Say no price or rate (Settings → Usage shows what each run cost); if they ask "how much", read this list again.';
const money = (p: number | null) => (p == null ? 'price unknown' : p === 0 ? 'no per-clip cost' : `≈$${p.toFixed(2)}/s`);

/** Pure (tested): the words for one engine IN A LIST — "Seedance 2.0" when it is the only row by
 *  that name in `rows`, "Seedance 2.0 — via OpenRouter" when the SAME model appears on more than
 *  one door in this list (e.g. fal AND OpenRouter) — never puts the door into the name itself
 *  (owner rule: name stays the maker's official name). No door known on the row → name alone. */
export function engineDisplayName(rows: readonly EngineRow[], row: EngineRow): string {
    const sameName = rows.filter((r) => r.name === row.name);
    return sameName.length > 1 && row.door ? `${row.name} — via ${row.door}` : row.name;
}

async function engineContext(args: Record<string, unknown>) {
    const read = getMuybridgeReader();
    const snap = read ? read() : null;
    const segId = typeof args.segmentId === 'string' ? args.segmentId.trim() : '';
    const seg = segId && snap ? snap.segments.find((s) => s.id === segId) : undefined;
    const { useSegments } = await import('@/stores/segment-store');
    const full = segId ? useSegments.getState().segments.find((s) => s.id === segId) : undefined;
    // ||, not ??: when args.job is undefined the middle term is the boolean false, and `false ?? default`
    // returns false (?? only falls through on null/undefined) → jobWords(false) crashed live.
    // `asJob`: the list for the mode a NEW engine would put this shot in (pickShotEngine's inputs path) — wins over the shot's own job.
    const job = ((typeof args.asJob === 'string' && args.asJob) || full?.job || (typeof args.job === 'string' && args.job) || 'text-to-video') as import('@/lib/capability-map').Job;
    const seconds = full?.duration ?? (args.seconds != null ? Number(args.seconds) : undefined);
    const [{ rankModels, truthContextOf }, { CAPABILITY_MAP }, { userKeySet }, { getProviderConfig, COMFY_MACHINE_LABEL }, px] = await Promise.all([
        import('@/lib/capability-map'), import('@/lib/menu-models'), import('@/lib/capability-keys'), import('@/lib/providerStore'),
        import('@/lib/studio-bridge/pixel-sizes'),
    ]);
    // The shot's own shape (else the one asked for, else 16:9) — the real pixels for THAT shape.
    // GUARD Q2: no shape of its own → the FILM's (the panel's `seg.aspect || filmAspect`), never a made-up 16:9
    const film = (await import('@/stores/output-aspect-store')).useOutputAspect.getState().aspect;
    const aspect = (full?.aspect || (typeof args.aspect === 'string' && args.aspect) || film || '16:9') as string;
    const offers = px.pixelOffers();
    const sizesOf: EngineSizes = (manifestId, modelId) => {
        // GPU TEST H2: your GPU makes the asked W×H (snapped to its grid) — the SAME gpuVideoPixels the card's size
        // rows and the run (videoCell) use; the pixel table has no LTX rows ("exact size shown after the first take").
        if (manifestId === 'comfyui' && /video/.test(job)) return GPU_SIZE_WORDS.flatMap((setting) => {
            const p = gpuVideoPixels(setting, aspect, modelId);
            return p ? [{ setting, text: `${p.width}×${p.height}`, area: p.width * p.height }] : [];
        });
        const o = offers.find((x) => x.manifestId === manifestId && x.modelId === modelId);
        return (o?.settings ?? []).map((setting) => {
            const p = px.pixelSize(manifestId, modelId, setting, aspect);
            return { setting, text: p ? `${p.w}×${p.h}` : px.SIZE_NOT_MEASURED, area: p ? p.w * p.h : -1 };
        });
    };
    const cfg = getProviderConfig();
    const machine = COMFY_MACHINE_LABEL[(cfg.comfyActive ?? 'local') as keyof typeof COMFY_MACHINE_LABEL] ?? 'your GPU';
    // GRID-HONEST: the SAME truth context as the Model menu (truthContextOf(userKeySet()) — this browser's
    // keys) with a FRESH ComfyUI health-check answer; rankModels words every row with cellTruth.
    const { browserTruthContextNow } = await import('@/lib/studio-bridge/browser-truth');
    const ctx = { ...truthContextOf(userKeySet()), gpuReachable: cfg.comfyUrl ? (await browserTruthContextNow()).gpuReachable : false };
    const reachable: boolean | null = cfg.comfyUrl ? ctx.gpuReachable : null;
    // FIX P1 (KC11-7): a shot with a Start from lists THE engines usable for it (shotEngines — the Model menu's list),
    // each at its own mode for the tool; an asked job (`asJob`) lists that job's engines.
    const tool = full && !args.asJob && startFromJob(full) ? full.startFrom : undefined;
    // GUARD Q2 (KC12-1): at the shot's shape — an engine the panel says "Can't make this shot" (shape) is never listed
    const { shotShape } = await import('@/components/vpb/ltx/video-cell');
    const ranked = tool ? shotEngines(CAPABILITY_MAP, full!, ctx, seconds, shotShape({ aspect }, film)) : rankModels(CAPABILITY_MAP, job, ctx, seconds);
    let rows = engineRows(ranked, { machine, reachable }, sizesOf, aspect);
    // GPU TEST H2 (live: the AD read a price card to learn the 1 s minimum): each row says its lengths from the card's
    // LENGTH chip list (video-cell shotLengths = the length lock).
    if (!isSoundJob(job)) {
        const { shotLengths } = await import('@/components/vpb/ltx/video-cell');
        rows = rows.map((r, i) => { const l = shotLengths(ranked[i] as never, ranked[i].spec.job); return l.length ? { ...r, lengths: l } : r; });
    }
    // H-RUN-104b (live: "LTX-2 19B" offered for a restyle): the video-to-video list also feeds perfTransfer, so a
    // cell changeClip's videoCell would refuse stays listed but is marked NOT a restyle engine (offeredForRestyle).
    // ROUND TRIP (owner 2026-11-14): a row the pay card / run (videoCell) would refuse is never "ready" here — the SAME
    // door filter (S3-28 doorTakesJob: live, Seedance 2.0 listed ready for text-to-video, then refused after the pick).
    if (!isSoundJob(job) && job !== 'video-to-video') {
        const { doorTakesJob, doorWhy } = await import('@/components/vpb/ltx/video-cell');
        rows = rows.map((r, i) => (r.ready && !doorTakesJob(ranked[i] as never, ranked[i].spec.job) ? { ...r, ready: false, why: doorWhy(ranked[i].spec.job) } : r));
    }
    if (job === 'video-to-video') {
        const { offeredForRestyle } = await import('@/components/vpb/ltx/video-cell');
        rows = rows.map((r, i) => (offeredForRestyle(ranked[i]) || r.note === NOT_WIRED ? r : { ...r, note: RESTYLE_NO }));
        // Owner 2026-11-14 (live: the AD said the GPU had no video-to-video, called Reimagine "paid cloud"): a GPU
        // video-to-video row says HOW it is made — from a clip, by the GPU clip tool, at no per-clip charge.
        rows = rows.map((r) => (GPU_V2V_HOW[r.id] ? { ...r, note: GPU_V2V_HOW[r.id] } : r));
        // G9 (rehearsal 2: Kling O3 Edit listed ready + priced, then refused a 1536×672 clip): the shot's clip is measured and
        // an engine whose maker needs a bigger source is NOT ready for THIS clip — with the Upscale card offered first.
        const key = full?.clipId ? getClipKeyReader()?.(full.clipId)?.mediaKey : undefined;
        const f = key ? await (await import('./ad-media')).probeVideoFacts(key).catch(() => null) : null;
        if (f?.w && f.h) {
            const { sourceTooSmall } = await import('@/components/vpb/ltx/video-cell');
            const src = { w: f.w, h: f.h };
            rows = rows.map((r, i) => { const why = r.ready ? sourceTooSmall(ranked[i].model.manifestId, src) : null; return why ? { ...r, ready: false, why: `${why} — addToolCard kind "upscale" on this shot's clip, then pick it` } : r; });
        }
    }
    // SOUND-GRID: for a sound / lip-sync job, "ready" = the sound decider would RUN this cell for this job with these
    // keys (a wire for the job, the grid gate, a published price) — never "has a key" alone. The reason rides `note`.
    const { soundJobOf, soundOptions } = await import('@/lib/studio-bridge/sound-cell');
    const sj = soundJobOf(job);
    if (sj) {
        const opts = soundOptions(sj, { characters: 1000, seconds: seconds ?? 8 }, ctx);
        rows = rows.map((r) => {
            const o = opts.find((x) => x.cellId === r.id);
            return o?.ready ? { ...r, ready: true } : { ...r, ready: false, note: o?.reason ?? 'StoryTown has no connection to it for this job yet' };
        });
    }
    return { segId, seg, full, job, tool, seconds, rows, machine, reachable, hasGpu: !!cfg.comfyUrl, aspect, ctx };
}

/** KR4-5 (Klotho rerun 4: the list said MiniMax H3 Max Turbo $0.20, Usage logged $0.40 — 768p base vs the 1080p send):
 *  each ready cloud engine's price for THIS job = the pay card's decider (`videoCell`) at the send it will REALLY make
 *  (the shot's size / length / shape / start picture — the same `videoAskFor` the pay card reads — else the film's).
 *  `videoCell` prices through the manifest's own `videoCostUsd`, the SAME function its responseTransformer writes into
 *  Usage's estimatedCost. One price function: list = "how much?" = card = Usage. GPU rows: none (your GPU time). */
export async function enginePrices(c: { full?: { id: string }; job: string; seconds?: number; rows: readonly EngineRow[]; ctx: import('@/lib/studio-bridge/cell-truth').TruthContext }):
    Promise<Map<string, { usd: number | null; seconds: number; words: string }>> {
    const [{ videoAskFor }, { videoCell, cellSizeWords }] = await Promise.all([import('./ad-budget'), import('@/components/vpb/ltx/video-cell')]);
    const ask = await videoAskFor({ key: 'makeSegment' }, c.full ? { segmentId: c.full.id } : { job: c.job, ...(c.seconds ? { duration: c.seconds } : {}) });
    const out = new Map<string, { usd: number | null; seconds: number; words: string }>();
    if ('error' in ask) return out;
    await Promise.all(c.rows.filter((r) => r.ready && r.how !== 'your GPU').map(async (r) => {
        const cell = await videoCell({ ...ask, job: c.job, want: r.id }, { ctx: c.ctx }).catch(() => null);
        if (!cell || 'error' in cell) return;
        const at = `${cell.send.seconds} s at ${cellSizeWords(cell)}`;
        out.set(r.id, { usd: cell.usd, seconds: cell.send.seconds, words: cell.usd == null ? `no published price (${at})` : `${sayUsd(cell.usd)} for ${at}` });
    }));
    return out;
}

/** KR4-4: the app's own QUALITY order for video engines ("best"), by the maker's name — newest top tier first; a fast /
 *  cheap tier (Flash, Turbo, Fast, Lite) sits below every full tier. Not listed = after all of these, in the list's order.
 *  ponytail: a hand list — update it when a maker ships a new top tier (it is the app's judgment, not a maker fact).
 *  Names = the manifests' maker names (docs/model-names.md) — rename here when a model's name changes. */
export const VIDEO_QUALITY_RANK: readonly string[] = [
    'Kling 4.0', 'Veo 3.1', 'Seedance 2.5', 'Gen-4.5', 'Higgsfield Cinema Studio 4.0', 'MiniMax H3 Max',
    'FLUX 3 Max', 'Kling 3.0 Pro', 'LTX-2.5 Pro', 'Ray3.2', 'Seedance 2.0', 'Wan3.0',
    'Grok Imagine Video 1.5', 'HappyHorse 1.1', 'Kling 2.6 Pro', 'MiniMax H3',
    'FLUX 3 Video', 'Kling 2.6', 'Gemini Omni Flash', 'Kling 4.0 Flash', 'MiniMax H3 Max Turbo', 'Seedance 2.0 Fast',
    'LTX-2.5 Fast', 'Gen-4 Turbo', 'Wan2.1',
];
const rankKey = (n: string) => n.toLowerCase().replace(/\s*\((?:via )?[^)]*\)\s*$/, '').replace(/\s*·.*$/, '').trim();
/** Pure (tested): an engine's place in VIDEO_QUALITY_RANK (its name without "(via …)" / "· door"); unlisted = Infinity. */
export function qualityRankOf(name: string): number {
    const i = VIDEO_QUALITY_RANK.findIndex((n) => rankKey(n) === rankKey(name));
    return i < 0 ? Infinity : i;
}
/** Pure (tested): rows in the asked order. cheapest = ready rows by this job's real price (GPU rows — no per-clip charge,
 *  not free — after the priced ones, unpriced last); best = ready rows that make the length, by VIDEO_QUALITY_RANK. */
export function sortEngineRows(rows: readonly EngineRow[], sort: 'cheapest' | 'best', price: (r: EngineRow) => number | null | undefined): EngineRow[] {
    const key = (r: EngineRow) => {
        if (sort === 'best') return qualityRankOf(r.name);
        const p = price(r);
        return p != null ? p : r.how === 'your GPU' ? 1e9 : 2e9;
    };
    return rows.map((r, i) => ({ r, i, k: key(r) }))
        .filter(({ r }) => r.ready && (sort === 'cheapest' || r.makesThisLength))
        .sort((a, b) => a.k - b.k || a.i - b.i).map(({ r }) => r);
}

type PriceMap = Map<string, { usd: number | null; seconds: number; words: string }>;
/** AD-FIX K1 (KC6-1): one Start from tool's ranking — the engines with that tool, each priced at the job ITS plan sends
 *  for this shot; `out` = engines with the tool that can't make this shot (shape / size / a plan stop), with why. */
export interface ToolRanking { tool: StartTool; rows: EngineRow[]; ranked: EngineRow[]; prices: PriceMap; out: Array<{ name: string; why: string }> }

/** AD-FIX K1 (KC6-1: "cheapest" for 1C was ranked for text to video; the run was image to video and Gen-4 Turbo was left
 *  out). A shot that makes a Storyboard shot runs its Start from tool (VIDEO-J2): First frame → the engines with a First
 *  frame endpoint, Ingredients → those with an Ingredients endpoint. Each engine: THE plan (videoPlanForShot — the
 *  runner's own) says the job it sends; the pay card's decider (videoCell) prices it at the shot's real length / size /
 *  shape. The shot's tool (or `startFrom`) → one ranking; none picked → both. null = not a Storyboard-shot shot. */
export async function toolRankings(segmentId: string, sort: 'cheapest' | 'best', startFrom?: StartTool): Promise<{ rankings: ToolRanking[]; ctx: Awaited<ReturnType<typeof engineContext>> } | null> {
    const full = segmentsNow.getState().segments.find((x) => x.id === segmentId);
    if (!full) return null;
    const shotRows = useProjectStore.getState().project?.shotRows ?? [];
    const [{ packageFlowRow, videoPlanForShot, startPictureSize }, { videoAskFor }, { videoCell, cellSizeWords, videoSizeSetting }, { canonicalLength }] = await Promise.all([
        import('@/components/vpb/ltx/shot-video-plan-now'), import('./ad-budget'), import('@/components/vpb/ltx/video-cell'), import('@/lib/segments')]);
    const { videoRequestOfPlan } = await import('@/lib/shot-video-plan');
    const rowId = packageFlowRow(full, shotRows);
    if (!rowId) return null;
    const ask = await videoAskFor({ key: 'makeSegment' }, { segmentId });
    if ('error' in ask) return null;
    const ctxs = new Map<string, Awaited<ReturnType<typeof engineContext>>>();
    const ctxFor = async (job: string) => {
        if (!ctxs.has(job)) ctxs.set(job, await engineContext({ segmentId, asJob: job }));
        return ctxs.get(job)!;
    };
    const base = await ctxFor('image-to-video');
    const ids = [...new Set([...base.rows, ...(await ctxFor('text-to-video')).rows].map((r) => r.id))];
    const seconds = canonicalLength(full.job, full.duration);
    const wantSize = ask.resolution ? videoSizeSetting(ask.resolution) : null;
    const tools: StartTool[] = startFrom ?? full.startFrom ? [(startFrom ?? full.startFrom)!] : ['first-frame', 'ingredients'];
    const rankings: ToolRanking[] = [];
    for (const tool of tools) {
        const rows: EngineRow[] = [], out: ToolRanking['out'] = [], prices: PriceMap = new Map();
        for (const id of ids) {
            if (!startToolsWords(id).tools.includes(tool)) continue;
            const plan = videoPlanForShot(rowId, id, tool, { seconds });
            if (!plan) continue;
            const row = (await ctxFor(plan.job)).rows.find((r) => r.id === id);
            if (!row?.ready) continue; // not ready (a key, the GPU) — the full list says why
            const name = engineDisplayName((await ctxFor(plan.job)).rows, row);
            if (plan.stop) { out.push({ name, why: plan.stop.message.replace(/\s*Nothing was sent\.?$/, '') }); continue; }
            if (row.how !== 'your GPU') {
                // the runner's own send (use-segment-runner: videoRequestOfPlan → names / first frame → videoCell)
                const cell = await Promise.resolve().then(() => {
                    const req = videoRequestOfPlan(plan);
                    return videoCell({ ...ask, job: plan.job as never, want: id, names: req.refs.map((r) => r.label), startPicture: !!req.firstKey,
                        startPictureSize: startPictureSize(req.firstKey), startFrom: tool }, { ctx: base.ctx });
                }).catch((e: unknown) => ({ error: e instanceof Error ? e.message : String(e) }));
                if ('error' in cell) { out.push({ name, why: cell.error.split('\n')[0].replace(/\s*Nothing was spent\.?$/, '') }); continue; }
                // a door that snaps the shot's shape / its own size is another shot — left out, said why (never ranked)
                if (!('followsFrame' in cell.send) && cell.send.aspect !== (ask.aspect || '16:9')) { out.push({ name, why: `makes ${cell.send.aspect}, not this shot's ${ask.aspect || '16:9'}` }); continue; }
                if (wantSize && cell.send.resolution && cell.send.resolution !== wantSize) { out.push({ name, why: `doesn't make this shot's size (${ask.resolution})` }); continue; }
                const at = `${cell.send.seconds} s at ${cellSizeWords(cell)}`;
                prices.set(id, { usd: cell.usd, seconds: cell.send.seconds, words: cell.usd == null ? `no published price (${at})` : `${sayUsd(cell.usd)} for ${at}` });
            }
            rows.push(row);
        }
        rankings.push({ tool, rows, ranked: sortEngineRows(rows, sort, (r) => prices.get(r.id)?.usd), prices, out });
    }
    return { rankings, ctx: base };
}

/** AD-FIX K1 (KC6-1): the ranking block for one tool, as listVideoEngines and makeSegment say it. */
function toolRankingWords(t: ToolRanking, sort: 'cheapest' | 'best', who: string, showPrices = true): string {
    const head = `${sort === 'cheapest' ? 'CHEAPEST FIRST' : "BEST FIRST (the app's quality ranking)"} for ${who} — Start from ${START_LABEL[t.tool]} (${t.tool === 'first-frame' ? "the shot's storyboard picture opens the video" : 'the Story Bible pictures as references, no first frame'})`;
    const price = (r: EngineRow) => (r.how === 'your GPU' ? 'no per-clip charge — your GPU time' : t.prices.get(r.id)?.words ?? 'price unknown');
    return (t.ranked.length ? `${head} — the app's order; say the first as the ${sort}, with its name${showPrices ? ' and price' : ''} exactly as written, never re-sorted or from memory:\n${t.ranked.map((r, i) => `${i + 1}. ${engineDisplayName(t.rows, r)} — ${r.id}${showPrices ? ` — ${price(r)}` : ''}`).join('\n')}\n`
        : `${head}: no ready engine can make it${sort === 'best' ? ' in one go' : ''}.\n`)
        + (t.out.length ? `Left out for ${START_LABEL[t.tool]} (can't make this shot): ${t.out.map((o) => `${o.name} — ${o.why}`).join('; ')}.\n` : '');
}

/** THE ranked engine list (KR4-4 / AD-FIX I1 KR5-4): listVideoEngines' sort AND makeSegment's `sort` read this ONE
 *  function — the same rows, the same real prices, the same order. `args` = segmentId / job / seconds (mutated: a
 *  picture-started t2v shot is ranked as image-to-video, the job the run sends). */
export async function rankedEngines(args: Record<string, unknown>, sort: 'cheapest' | 'best' | undefined) {
    // AD-FIX K1 (KC6-1): a shot that makes a Storyboard shot is ranked by the job its Start from tool really sends.
    if (sort && !args.job && typeof args.segmentId === 'string') {
        const byTool = await toolRankings(args.segmentId, sort, startFromOf(args.startFrom));
        if (byTool) {
            const one = byTool.rankings.length === 1 ? byTool.rankings[0] : undefined;
            return { c: byTool.ctx, prices: one?.prices ?? new Map() as PriceMap, ranked: one?.ranked ?? [], byTool: byTool.rankings };
        }
    }
    // KR4-4: a shot that starts on a picture is made from it (the run sends image-to-video) — "best" / "cheapest" for
    // it are the engines that make it FROM that frame.
    if (sort && !args.job && typeof args.segmentId === 'string') {
        const saved = segmentsNow.getState().segments.find((x) => x.id === args.segmentId);
        const { shotHasStartPicture } = await import('@/lib/make-box/make-fill');
        if (saved && saved.job === 'text-to-video' && shotHasStartPicture(saved)) args.job = 'image-to-video';
    }
    // GPU TEST 2026-11-14: "list the video-to-video engines for Shot F" came back as Shot F's OWN (text) list, every
    // time — the AD looped. An asked job wins, so the AD can see the engines the shot could switch to.
    const c = await engineContext(typeof args.job === 'string' && args.job ? { ...args, asJob: args.job } : args);
    const prices = c.segId && !c.full || isSoundJob(c.job) ? new Map<string, { usd: number | null; seconds: number; words: string }>() : await enginePrices(c);
    const ranked = sort ? sortEngineRows(c.rows, sort, (r) => prices.get(r.id)?.usd) : [];
    return { c, prices, ranked, byTool: undefined as ToolRanking[] | undefined };
}

/** AD-FIX I1 (KR5-4): the director's own words asked for the cheapest / best engine ("on the cheapest engine"). */
export function sortAskedIn(words: string): 'cheapest' | 'best' | undefined {
    if (/\b(?:cheapest|least expensive|lowest[- ]priced?)\b/i.test(words)) return 'cheapest';
    if (/\bbest\s+(?:engine|model|video engine|quality)\b|\bon the best\b|\bwith the best\b/i.test(words)) return 'best';
    return undefined;
}

/** AD-FIX I1 (KR5-4: "make 1A on the cheapest engine" → the card said MiniMax H3 Max, the shot's old engine): makeSegment
 *  `sort` (or the director's words, when the AD named no engine) → the #1 of rankedEngines — the SAME list
 *  listVideoEngines says — becomes `args.engine` before the card; `args.sortPicked` = the name the result tells the AD
 *  to say. An engine the director named wins over a sort. Mutates args (the card's and the run's). */
export async function sortPrecheck(args: Record<string, unknown>, lastDirectorWords?: string): Promise<string | null> {
    if (typeof args.cell === 'string' && args.cell) return null; // the pay card's own run
    const named = [args.engine, args.model].some((v) => typeof v === 'string' && v.trim());
    if (args.sort != null && args.sort !== '' && args.sort !== 'cheapest' && args.sort !== 'best') return `sort must be "cheapest" or "best" — got "${String(args.sort)}". Nothing was made or spent.`;
    const sort = (args.sort === 'cheapest' || args.sort === 'best' ? args.sort : undefined) ?? (named ? undefined : sortAskedIn(lastDirectorWords ?? lastDirectorTurn()));
    if (!sort || named) return null;
    const ask: Record<string, unknown> = typeof args.segmentId === 'string' && args.segmentId.trim() ? { segmentId: args.segmentId.trim() }
        : { job: typeof args.job === 'string' && args.job ? args.job : args.pictureShotId || args.pictureKey ? 'image-to-video' : 'text-to-video', ...(args.duration != null ? { seconds: Number(args.duration) } : {}) }; // = ad-budget videoAskFor's job
    if (ask.segmentId && args.startFrom) ask.startFrom = args.startFrom; // the tool the director named this turn
    const { c, ranked, byTool } = await rankedEngines(ask, sort);
    if (c.segId && !c.full) return null; // the target check says so
    // AD-FIX K1 (KC6-1): no Start from yet and engines offer both → two rankings; only the director picks the tool.
    const filled = byTool?.filter((t) => t.ranked.length) ?? [];
    if (filled.length === 2) {
        const tops = filled.map((t) => `for ${START_LABEL[t.tool]} it is ${engineDisplayName(t.rows, t.ranked[0])}`).join(', ');
        return `${askDirectorStart()} (The ${sort} engine depends on it: ${tops} — listVideoEngines with sort shows both lists.)`;
    }
    const top = byTool ? filled[0]?.ranked[0] : ranked[0];
    if (!top) return `No ready engine can make ${c.full ? shotName(c.full.id, segmentsNow.getState().segments) : jobWords(c.job)}${sort === 'best' ? ' in one go' : ''} — add a key in Settings → Keys, or turn on the GPU. Nothing was made or spent.`;
    args.engine = top.id;
    args.sort = sort;
    args.sortPicked = engineDisplayName(byTool ? filled[0].rows : c.rows, top);
    return null;
}
const lastDirectorTurn = () => [...jobTurns()].reverse().find((t) => t.role === 'user' && !t.hidden && !t.step)?.content ?? '';

export const listVideoEngines: ADTool = {
    key: 'listVideoEngines',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'muybridge',
    label: 'See which engines can make a shot',
    description:
        'List the engines that can make a shot — the SAME list as the shot\'s Model menu in Properties: which run on the ' +
        "director's own keys, which on their GPU (Render box / Cloud GPU — and whether it is reachable right now), which " +
        'need a key, what THIS job costs on each ONLY when the director\'s message asks about cost (the price at the real size and ' +
        'length it will be sent — the same number Usage logs; otherwise the list has no prices — say none), and whether it makes the shot\'s length in one go. Pass segmentId (or forShot "1B") to ' +
        'see the list for that shot (and its current pick), or job + seconds. One engine per line, "name — id" + the Start from ' +
        'tools it has (First frame / Ingredients — the director picks one; setStartFrom) + its jobs (t2v / ' +
        'i2v / v2v) and where it runs — give that id (or that name) back to setVideoEngine / makeSegment as written. Free. ' +
        'When the director says "cheapest", "best", "fastest" or "which is cheaper", ALWAYS call this with sort (cheapest | ' +
        'best; fastest = cheapest Turbo/Flash/Fast tier, say so) and answer from its order — never from memory, never re-sorted. ' +
        'Recommend, then let them pick (setVideoEngine). ' +
        'Each line also says the engine\'s usual WAIT from the director\'s own past runs on it (every project) — "how long does X take?" = this, free; never guess a wait. ' +
        'For pictures, sound, upscale or lip-sync models, or any "which models does the app have" question, use listModels.',
    classification: 'reversible',
    params: [
        { id: 'segmentId', type: 'string', description: 'A shot id from readTimeline — the list for that shot and its current pick.' },
        { id: 'job', type: 'enum', options: LIST_JOBS, description: 'The kind of job (default: the shot\'s own mode, else text-to-video). With a shot: the engines that shot could SWITCH to for that job (e.g. video-to-video for Union Control / Motion Track / Reimagine) — picking one moves the shot to that mode. lipsync = Lip-sync (picture + voice); video-to-video = Recast / restyle a clip.' },
        { id: 'seconds', type: 'number', description: 'Without a shot: the length, to say which make it in one go.' },
        { id: 'sort', type: 'enum', options: ['cheapest', 'best'], description: 'KR4-4: the app ranks — cheapest = by THIS shot\'s real price (lowest first); best = the app\'s quality ranking, only engines that can make this shot (from its first frame when it has one). Use it for every "cheapest" / "best" question.' },
        { id: 'forShot', type: 'string', description: 'The shot by its name on the board ("1B") or id — same as segmentId.' },
    ],
    run: async (argsIn) => {
        const args: Record<string, unknown> = { ...argsIn };
        if (!args.segmentId && typeof args.forShot === 'string' && args.forShot.trim()) args.segmentId = args.forShot.trim();
        const linkStop = linkedShotTarget(args, { byPicture: false }); // "1B" / a Storyboard row → the shot linked to it
        if (linkStop) return { ok: false, message: linkStop };
        const sort = args.sort === 'cheapest' || args.sort === 'best' ? args.sort : undefined;
        if (args.sort != null && args.sort !== '' && !sort) return { ok: false, message: `sort must be "cheapest" or "best" — got "${String(args.sort)}". Nothing was changed.` };
        const { c, prices, ranked, byTool } = await rankedEngines(args, sort);
        if (c.segId && !c.full) return { ok: false, message: `There is no shot "${c.segId}". Use readTimeline for the shot ids.` };
        // FIX S1 (KC14-2, owner prices rule): prices ride the list ONLY when the director's message asks about cost (or
        // the cheapest); otherwise the brain never sees one, so it never says one unasked.
        const showPrices = sort === 'cheapest' || costAsked(lastDirectorTurn());
        const priceWords = (r: EngineRow) => r.how === 'your GPU' ? 'no per-clip charge — your GPU time' : prices.get(r.id)?.words ?? money(r.pricePerSec);
        const priced = (r: EngineRow) => (showPrices ? `, ${priceWords(r)}` : '');
        // FIX S1 (KC14-5): an engine that made a take of THIS shot says that take's real pixels — takeMadeSize, the
        // panel's and the pay card's own function ("1568×672"), never "exact size shown after the first take".
        const { takeMadeSize } = await import('@/components/vpb/ltx/video-cell');
        const takes = c.full ? (await import('@/lib/make-box/make-fill')).shotTakeRecords(c.full) : undefined;
        const madePx = (r: EngineRow) => (takes ? takeMadeSize(takes, r.name) : null);
        const sizeWords = (r: EngineRow) => { const px = madePx(r); return px ? `made at ${px} (this shot's take on it)` : sizePhrase(r.sizeText); };
        const ready = c.rows.filter((r) => r.ready);
        const notWiredRows = c.rows.filter((r) => r.note === NOT_WIRED);
        if (!c.rows.length) return { ok: false, message: `No engine can make ${jobWords(c.job)} shot.` };
        const gpuLine = !c.hasGpu ? 'No GPU machine is set up (Settings → Run Locally).'
            : `${c.machine}: ${c.reachable ? 'answering now — its engines cost your GPU time' : 'NOT reachable right now (off or not connected)'}. ${gpuToolsLine()}.`;
        const pick = c.full?.modelPick ? findEngineRowById(c.rows, c.full.modelPick) : undefined;
        const best = ready.find((r) => r.makesThisLength) ?? ready[0];
        // TRAP: name EVERY ready engine — a slice(0, 6) once hid the 7th (MiniMax H3 Max Recast) and the AD
        // claimed it "available" without seeing it. Never cap a list the AD answers yes/no from.
        // Owner 2026-11-14: one engine per line, "name — id" (the id is what makeShot / setVideoEngine take back),
        // its jobs, where it runs, and — for a GPU row that isn't ready — why.
        const shotJob = ['text-to-video', 'image-to-video', 'audio-to-video'].includes(c.job); // VIDEO-J2: Start from tools are a shot's
        // AD-FIX M1 (KC8-3): each engine's usual wait from ALL this user's past runs on it (the Usage log, every project) —
        // the SAME median the started line says (pastRunsWait). A ledger that can't be read says so, never a guess.
        let ledger: import('@/lib/job-status/job-status').LedgerRun[] | null = null;
        try { ledger = (await import('@/lib/usageStore')).getUsageEvents('video'); } catch (e) { console.error('[AD] listVideoEngines: the Usage log could not be read for the waits', e); }
        const modelIdOf = (id: string) => id.slice(id.indexOf('|') + 1);
        const waitOf = (r: EngineRow) => (ledger ? pastRunsWait(ledger, [modelIdOf(r.id), ...(r.aliases ?? []).map(modelIdOf)]).words : 'unknown — the Usage log could not be read');
        const line = (r: EngineRow) => `- ${engineDisplayName(c.rows, r)} — ${r.id} (${r.jobs?.length ? `${jobsShort(r.jobs)}; ` : ''}${r.how}${priced(r)}, ${r.proven ? 'proven' : 'not proven yet'}${r.makesThisLength ? '' : ', needs splitting'}; ${lengthsPhrase(r.lengths) ? `${lengthsPhrase(r.lengths)}; ` : ''}${sizeWords(r)}${r.how === 'your GPU' && r.sizeText && r.sizeText !== SIZE_UNKNOWN ? ' or any W×H between' : ''}${r.note && r.note !== NOT_WIRED ? `; ${r.note}` : ''}; wait: ${waitOf(r)}${shotJob ? `; starts from: ${startToolsWords(r.id).words}` : ''})`;
        const gpuOff = c.rows.filter((r) => !r.ready && r.how === 'your GPU' && r.note !== NOT_WIRED);
        const doorOff = c.rows.filter((r) => !r.ready && r.how === 'your key' && r.why);
        const keyless = c.rows.filter((r) => !r.ready && r.how === 'needs a key').length;
        const { CAPABILITY_MAP } = await import('@/lib/menu-models');
        const listed = new Set(c.rows.map((r) => r.id));
        const otherGpu = CAPABILITY_MAP.filter((m) => isGpuModel(m) && !listed.has(`${m.manifestId}|${m.modelId}`) && m.jobs.some((j) => /video/.test(j.output) && j.job !== 'upscale-video'));
        const who = c.full ? shotName(c.full.id, segmentsNow.getState().segments) : '';
        const rankedBlock = !sort ? '' : byTool ? (byTool.length === 2
            ? `${who} has no Start from yet and engines can start it either way — so there are TWO rankings below. Say both #1s, then ask the director: First frame or Ingredients? Never pick it yourself.\n` : '')
            + byTool.map((t) => toolRankingWords(t, sort, who || jobWords(c.job), showPrices)).join('')
            : ranked.length
            ? `${sort === 'cheapest' ? 'CHEAPEST FIRST' : 'BEST FIRST (the app\'s quality ranking)'} for ${who || jobWords(c.job)} — the app's order; say the first as the ${sort}, with its name${showPrices ? ' and price' : ''} exactly as written, never re-sorted or from memory:\n${ranked.map((r, i) => `${i + 1}. ${engineDisplayName(c.rows, r)} — ${r.id}${showPrices ? ` — ${priceWords(r)}` : ''}`).join('\n')}\n`
            : `No ready engine can make ${who || jobWords(c.job)}${sort === 'best' ? ' in one go' : ''} — add a key in Settings → Keys, or turn on the GPU.\n`;
        const msg = rankedBlock + `${ready.length} of ${c.rows.length} engines are ready for ${c.tool ? `a ${START_FROM_JOB[c.tool].label} shot (Start from ${START_LABEL[c.tool]})` : jobWords(c.job)}${c.seconds ? ` of ${c.seconds.toFixed(1)} s` : ''}. ${gpuLine}\n` +
            (ready.length ? `Ready (name — id; jobs; where${showPrices ? "; this job's price" : ''}):\n${ready.map(line).join('\n')}\n` : 'None is ready — add a key in Settings → Keys, or turn on the GPU.\n') +
            (gpuOff.length ? `On your GPU, not ready now:\n${gpuOff.map((r) => `- ${r.name} — ${r.id}: ${r.why ?? r.note ?? 'not available'}`).join('\n')}\n` : '') +
            (doorOff.length ? `On your keys, but not for this job:\n${doorOff.map((r) => `- ${engineDisplayName(c.rows, r)} — ${r.id}: ${r.why}`).join('\n')}\n` : '') +
            (keyless ? `${keyless} more need a key (Settings → Keys).\n` : '') +
            (notWiredRows.length ? `Offered by the maker, not wired in StoryTown yet (can't be picked): ${notWiredRows.map((r) => engineDisplayName(c.rows, r)).join(', ')}.\n` : '') +
            (otherGpu.length ? `Also on your GPU, for other jobs (pass job to list them): ${otherGpu.map((m) => `${plainModelName(m)} — ${m.manifestId}|${m.modelId} (${jobsShort(m.jobs.map((j) => j.job))})`).join('; ')}.\n` : '') +
            (c.full ? `This shot uses ${pick ? engineDisplayName(c.rows, pick) : best ? `the best available (${engineDisplayName(c.rows, best)})` : 'nothing yet'}.` : '') +
            ` ${!showPrices ? NO_PRICES_UNASKED : prices.size ? PRICES_ARE_THE_RUN : RATES_NOT_PRICES}`;
        const usdOf = (r: EngineRow) => (showPrices && prices.has(r.id) ? { usd: prices.get(r.id)!.usd } : {});
        return { ok: true, message: msg, data: { job: c.job, seconds: c.seconds ?? null, gpu: { machine: c.machine, reachable: c.reachable, configured: c.hasGpu }, current: c.full?.modelPick ?? null,
            // leftovers-ad 2 (live: "720p (exact size confirmed upon render)"): a size row with no real pixels never rides to the
            // AD with its internal setting word ("720p") — only measured W×H rows go; none = the house words in sizeText alone.
            engines: c.rows.map((row) => { const { view: _v, pricePerSec, sizes: allSizes, ...r } = row; const px = madePx(row); const sizes = allSizes?.filter((x) => x.text !== SIZE_UNKNOWN);
                return { ...r, ...(sizes?.length ? { sizes } : {}), ...(showPrices ? { pricePerSec } : {}), ...(px ? { sizeText: px } : {}), startTools: startToolsWords(r.id).tools, wait: waitOf(row), ...usdOf(row) }; }), ...(sort ? { sort, ranked: ranked.map((r) => ({ id: r.id, name: r.name, ...usdOf(r) })) } : {}),
            ...(byTool ? { byTool: byTool.map((t) => ({ startFrom: t.tool, ranked: t.ranked.map((r) => ({ id: r.id, name: r.name, ...(showPrices && t.prices.has(r.id) ? { usd: t.prices.get(r.id)!.usd } : {}) })), leftOut: t.out })) } : {}) } };
    },
};

/** Map an engine row id to a VIDEO_PRICING key for resolution-tiered pricing.
 *  AD-FIX H1 (2026-11-17): no longer called — setVideoEngine prices through enginePrices (its base-tier guess said $0.20
 *  for a $0.40 run). Kept until the owner OKs deleting it ("looks unused" is a label). */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function resolvePricingKey(rowId: string): string | undefined {
    // row id = "manifestId|modelId" — extract modelId and try to match
    const modelId = rowId.includes('|') ? rowId.split('|')[1] : rowId;
    // Try the modelId directly first
    if (modelId in VIDEO_PRICING) return modelId;
    // Extract candidate: second path segment (e.g. bytedance/seedance-2.5/image-to-video → seedance-2.5)
    const parts = modelId.split('/');
    if (parts.length >= 2) {
        const candidate = parts[1];
        if (candidate in VIDEO_PRICING) return candidate;
        // Try dash-prefixed: some modelIds are like "fal-ai/ltx-2-5-fast" with different
        // path structure — try longer suffixes
        if (parts.length >= 3) {
            const candidate2 = parts[1];
            if (candidate2 in VIDEO_PRICING) return candidate2;
        }
    }
    // Fuzzy: check all VIDEO_PRICING keys for substring matches on the name
    for (const key of Object.keys(VIDEO_PRICING)) {
        if (modelId.includes(key) || key.includes(parts[1] ?? '')) return key;
    }
    return undefined;
}

/* AD-F11: engine NAMES as people say them. "Eleven v4 (via fal)" (the voice router's label), "Eleven v4 voice (fal)"
   (the Model menu) and "Eleven v4" are the same engine words; the bracket only hints at the provider. */
const ENGINE_FILLER = new Set(['voice', 'engine', 'model', 'the', 'via', 'using', 'with']);
function engineWords(s: string): { core: string; hint: string[] } {
    const lower = s.toLowerCase().replace(/eleven\s*labs|11\s*labs/g, 'eleven');
    const hint = [...lower.matchAll(/\(([^)]*)\)/g)].flatMap((m) => m[1].split(/[^a-z0-9.]+/)).filter((w) => w && !ENGINE_FILLER.has(w));
    const core = lower.replace(/\([^)]*\)/g, ' ').split(/[^a-z0-9.]+/).filter((w) => w && !ENGINE_FILLER.has(w)).join(' ');
    return { core, hint };
}

/** Pure (tested): the row an engine id/name names. Exact id first; then the same engine words (exact name, or the
 *  name without filler/bracket — a bracket hint narrows, a READY row wins); then a row whose words contain them. */
export function matchEngineRow(rows: readonly EngineRow[], engine: string): EngineRow | undefined {
    const e = engine.trim();
    const byId = rows.find((r) => r.id === e);
    if (byId) return byId;
    const exact = rows.filter((r) => r.name.toLowerCase() === e.toLowerCase());
    const want = engineWords(e);
    if (!want.core) return exact[0];
    const pick = (cands: EngineRow[]) => {
        if (!cands.length) return undefined;
        const hinted = want.hint.length ? cands.filter((r) => want.hint.some((h) => r.id.toLowerCase().includes(h) || r.name.toLowerCase().includes(h))) : [];
        const pool = hinted.length ? hinted : cands;
        return pool.find((r) => r.ready) ?? pool[0];
    };
    // "Eleven v4" names the ElevenLabs row AND "Eleven v4 voice (fal)": the one the director can run wins
    // (live Maya Test: only a fal key) — the exact name only breaks a tie.
    const same = [...exact, ...rows.filter((r) => !exact.includes(r) && engineWords(r.name).core === want.core)];
    return pick(same)
        ?? pick(rows.filter((r) => ` ${engineWords(r.name).core} `.includes(` ${want.core} `)));
}

/** Pure (tested): does this "voice" name a voice ENGINE? (AD-F11: the AD put "Eleven v4 (via fal)" in voiceId and
 *  every engine got it as a voice → fal 422 / OpenAI 400.) Equal to, or contained in, a text-to-speech engine's
 *  name/manifestId — or the words "eleven v3", "eleven v4", "openai". */
export function isVoiceEngineName(voice: string, map: ReadonlyArray<{ manifestId: string; name: string; jobs: ReadonlyArray<{ job: string }> }>): boolean {
    const v = voice.trim().toLowerCase();
    if (!v) return false;
    if (/\beleven\s*(labs\s*)?v[34]\b|\bopenai\b/.test(v)) return true;
    const core = engineWords(v).core;
    return map.some((m) => {
        if (!m.jobs.some((j) => j.job === 'text-to-speech')) return false;
        const name = m.name.toLowerCase(), id = m.manifestId.toLowerCase();
        return name === v || id === v || (v.length >= 3 && (name.includes(v) || id.includes(v))) || (!!core && engineWords(name).core === core);
    });
}

/** Pure (tested): the row a saved/typed pick id names — exact `manifestId|modelId` or one of the row's old
 *  aliases, `gpu:<machine>|` prefix stripped (the same rule as findMenuModel). Never a nearest name. */
export function findEngineRowById(rows: readonly EngineRow[], pick: string): EngineRow | undefined {
    const bare = pick.trim().replace(/^gpu:[^|]*\|/, '');
    return rows.find((r) => r.id === bare || !!r.aliases?.includes(bare));
}

/** Pure (tested): the row setVideoEngine / makeShot / pickShotEngine means. Owner rule — the exact model, never swapped:
 *    1. an id (or old alias, `gpu:<machine>|` prefix or not) from listVideoEngines;
 *    2. picture/video shots (`exactOnly`): THE resolver (engine-names.ts `resolveEngine`, the SAME one the pay card
 *       and the run use) — any name listVideoEngines or the card showed ("LTX-2.5 22B Distilled · Two-Stage · your
 *       GPU", the research name, "<name> via <door>", "<name> — via <door>", old names). Two rows → refused, listing
 *       ≤ 8 of them "name — id" (owner 2026-11-14: never a 40-engine block);
 *    3. sound shots keep AD-F11's engine words after the id ("Eleven v4" → the Eleven v4 row the director can run). */
export function engineRowFor(rows: readonly EngineRow[], engine: string, exactOnly: boolean): { row: EngineRow | undefined } | { refused: string } {
    const e = engine.trim();
    const byId = findEngineRowById(rows, e);
    if (byId) return { row: byId };
    // Sound shots: AD-F11's engine words unchanged — "Eleven v4" means the Eleven v4 the director can RUN
    // (the fal row on a fal-only key), the exact name only breaks a tie. An exact-name-first step here
    // picked the key-less ElevenLabs row and refused the voice.
    if (!exactOnly) return { row: matchEngineRow(rows, e) };
    const hits = resolveEngine(rows, e, rowView);
    // KR4-6: one word for several engines ("Kling 4" = Kling 4.0 and Kling 4.0 Flash) → a plain question with the real names.
    if (hits.length > 1) return { refused: `Which one do you mean by "${e}"? It fits ${hits.length} engines:\n${closestEngines(hits, e, rowView, (r) => r.ready)}\nAsk the director which one (say these names), then call again with that name or its id. Nothing was changed.` };
    return { row: hits[0] };
}

/** GPU TEST 2026-11-14 (owner: "Union Control, Motion Track, Reimagine can't be reached — fix it and lock it"):
 *  a shot holding a source video / sound / pictures sat in Text to Video (its model couldn't take them), and the
 *  engine pick refused every engine that CAN take them because it only listed the CURRENT mode's engines. The
 *  Properties panel's "Models that can…" row already does this right (SegmentSettings `pickModel`): the director's
 *  model pick, THEN the mode re-derives on it (`modeFollowsInputs`). This is that SAME write for the AD door:
 *  for each other mode, is the named engine in that mode's list, ready, and does the shot's inputs put it in that
 *  mode on that engine? Then pick it + re-derive, read back. null = no mode fits → the normal refusal. */
async function pickEngineForInputs(full: import('@/lib/segments').Segment | undefined, engine: string): Promise<ADToolResult | null> {
    if (!full) return null;
    const [{ MODE_JOBS, modeName }, segLib, { modeFollowsInputs }, { useSegmentWired }, { useSegments }] = await Promise.all([
        import('@/lib/shot-mode'), import('@/lib/segments'), import('@/components/vpb/ltx/segment-provider-pick'),
        import('@/stores/segment-wired-store'), import('@/stores/segment-store'),
    ]);
    if (!MODE_JOBS.has(full.job)) return null;
    const wired = useSegmentWired.getState().byId[full.id];
    const lib = { DERIVED_VIDEO_JOBS: segLib.DERIVED_VIDEO_JOBS, jobFromInputs: segLib.jobFromInputs, inputFactsOf: segLib.inputFactsOf, canonicalLength: segLib.canonicalLength };
    for (const j of MODE_JOBS) {
        if (j === full.job) continue;
        const cj = await engineContext({ segmentId: full.id, asJob: j });
        const named = engineRowFor(cj.rows, engine, true);
        const row = 'row' in named ? named.row : undefined;
        if (!row) continue;
        const patch = modeFollowsInputs(full, { modelPick: row.id }, segLib.inputFactsOf(full, wired), lib);
        if (patch.job !== j) continue; // this engine in that mode isn't what the shot's inputs ask for
        if (!row.ready) return { ok: false, message: `${row.name} (${row.id}) isn't ready: ${row.how === 'needs a key' ? 'it needs a key (Settings → Keys)' : row.why ?? row.note ?? 'not available'}.` };
        useSegments.getState().update(full.id, patch);
        const back = useSegments.getState().segments.find((s) => s.id === full.id);
        if (back?.modelPick !== row.id || back?.job !== j) {
            return { ok: false, message: `Tried to put this shot on ${row.name} in ${modeName(j)}, but the shot reads back ${back?.modelPick ?? 'no engine'} in ${back ? modeName(back.job) : '?'} — nothing reliable changed.` };
        }
        const needs = j === 'video-to-video' ? ' It is made from a CLIP, not the shot card: runGpuTool union-control / gpu-reimagine on the source clip (new take on that clip).'
            : j === 'audio-to-video' && !back.inputAudioKey && back.source?.kind !== 'sound' ? ' It still needs sound before it can be made.' : '';
        return { ok: true, message: `This shot will be made with ${row.name} (${row.how}). Its inputs put it in ${modeName(j)} (it was ${modeName(full.job)}).${back.duration !== full.duration ? ` Length is now ${back.duration} s.` : ''}${needs} Checked: the shot holds that engine and mode. Nothing was made yet.`, data: { current: row.id, segmentId: full.id, job: j } };
    }
    return null;
}

/** THE engine pick for a shot — the SAME write as the Model menu in the shot's Properties. Both doors use it:
 *  setVideoEngine and generateVoice's `engine` (AD-F11). Never a copy. */
export async function pickShotEngine(segmentId: string, engineIn: string): Promise<ADToolResult> {
    const engine = String(engineIn ?? '').trim();
    const c = await engineContext({ segmentId });
    if (!c.full) return { ok: false, message: `There is no shot "${c.segId}". Use readTimeline for the shot ids.` };
    const { useSegments, takeLengthNotice } = await import('@/stores/segment-store');
    await import('@/components/vpb/ltx/video-cell'); // registers the LENGTH LOCK rule the store applies on this update
    // KR4-7 (Klotho rerun 4: 1B's result said "Shot A is now 5 s — MiniMax H3 Max makes…"): a notice left from an EARLIER
    // write (the send) is dropped first — the length line is only ever about THIS pick, on the NEW engine.
    takeLengthNotice(c.full.id);
    const who = shotName(c.full.id, useSegments.getState().segments);
    if (engine === 'best' || engine === '') {
        useSegments.getState().update(c.full.id, { modelPick: undefined });
        const best = c.rows.find((r) => r.ready && r.makesThisLength) ?? c.rows.find((r) => r.ready);
        const locked = takeLengthNotice(c.full.id);
        return { ok: true, message: `${who} is back on the best available${best ? ` (${engineLabel(rowView(best))} now)` : ''}.${locked ? ` ${locked}` : ''}`, data: { current: null, segmentId: c.full.id } };
    }
    const named = engineRowFor(c.rows, engine, !isSoundJob(c.job));
    if ('refused' in named) return { ok: false, message: named.refused };
    const row = named.row;
    if (!row && !c.tool) { // a Start from shot keeps its tool: never re-moded to fit another engine
        const viaInputs = await pickEngineForInputs(c.full, engine);
        if (viaInputs) return viaInputs;
    }
    if (!row) return { ok: false, message: await unknownEngineWords(engine, c) };
    if (!row.ready) return { ok: false, message: `${row.name} (${row.id}) isn't ready: ${row.note === NOT_WIRED ? `it is ${NOT_WIRED}` : row.how === 'needs a key' ? 'it needs a key (Settings → Keys)' : row.why ?? row.note ?? 'not available'}.` };
    useSegments.getState().update(c.full.id, { modelPick: row.id });
    const locked = takeLengthNotice(c.full.id);
    // KR4-5: the price is THIS shot's run (enginePrices → videoCell → the manifest's videoCostUsd = Usage), never a base rate.
    const price = row.how === 'your GPU' ? 'no per-clip charge — your GPU time'
        : (await enginePrices({ ...c, full: c.full, rows: [row] }).catch(() => new Map())).get(row.id)?.words ?? money(row.pricePerSec);
    // KR4-6: the exact maker name the card will show — the AD says THIS name, never another tier of it.
    const label = engineLabel(rowView(row));
    return { ok: true, message: `${who} will be made with ${label} (${row.how}; this shot: ${price})${row.makesThisLength || locked ? '' : ' — it can\'t make the whole length in one go; it will need splitting'}.${locked ? ` ${locked}` : ''} Nothing was made yet. Say the engine as "${label}" — that is the one its card shows and the one that runs.`, data: { current: row.id, segmentId: c.full.id, engine: label } };
}

/** KR4-6 (Klotho rerun 4: a refusal read "is not an engine that can make…", the AD then said "Kling 4.0 cannot make
 *  image-to-video" — false): a name not on this shot's list is said TRULY — the engine's OWN job list (its capability
 *  fields) when the app knows it, else "no engine is called that" — never a can't the engine's fields don't say. */
export async function unknownEngineWords(engine: string, c: { job: string; tool?: StartTool; rows: readonly EngineRow[] }): Promise<string> {
    const ready = c.rows.filter((r) => r.ready);
    if (c.tool) { // FIX P1: a Start from shot — the plain tool reason, by the engine's plain name (never "text to video")
        const { noToolWords } = await import('@/components/vpb/ltx/video-cell');
        return `${noToolWords(engine, c.tool, new Set(c.rows.map((r) => r.id)))} Nothing was changed. ${ready.length ? `Ready for Start from ${START_LABEL[c.tool]}:\n${closestEngines(ready, engine, rowView)}` : 'None is ready — add a key in Settings → Keys.'}`;
    }
    const choices = ready.length ? `Ready for ${jobWords(c.job)} shot:\n${closestEngines(ready, engine, rowView)}` : 'None is ready — add a key in Settings → Keys, or turn on the GPU.';
    const { CAPABILITY_MAP } = await import('@/lib/menu-models');
    const known = resolveEngine(CAPABILITY_MAP, engine, (m) => ({ manifestId: m.manifestId, modelId: m.modelId, name: m.name, aliases: m.aliases, keyNeeded: m.keyNeeded, door: m.provider ?? '' }));
    if (known.length === 1) {
        const m = known[0], jobs = m.jobs.map((j) => j.job);
        const what = jobs.includes(c.job as Job)
            ? `${plainModelName(m)} does make ${jobWords(c.job)} shot (its own job list: ${jobsShort(jobs)}), but it is not offered for this shot right now`
            : `${plainModelName(m)} makes ${jobsShort(jobs)} — not ${jobWords(c.job)} shot`;
        return `${what}. Nothing was changed. ${choices}`;
    }
    return `No engine is called "${engine}" — that is a name problem, not something an engine can't do. Nothing was changed. ${choices}`;
}

export const setVideoEngine: ADTool = {
    key: 'setVideoEngine',
    area: 'muybridge',
    label: 'Choose the engine for a shot',
    description:
        'Choose which engine makes a shot — writes the SAME choice as the Model menu in the shot\'s Properties (nothing is ' +
        'made, nothing is spent). Use an id from listVideoEngines, only after the director picked. Pass "best" to go back to ' +
        'the best available. Refuses an engine that can\'t do this shot or isn\'t ready, with the reason. A name that fits ' +
        'several engines comes back as a question listing them — ask the director, never pick one. After it, name the ' +
        'engine exactly as the result says (that is the card\'s engine and the one that runs).',
    classification: 'reversible',
    params: [
        { id: 'segmentId', type: 'string', required: true, description: 'The shot — its id (readTimeline) or its name on the board ("1B").' },
        { id: 'engine', type: 'string', required: true, description: 'The engine as the director said it ("Kling 4.0", "kling 3 pro", "MiniMax Turbo"), an id from listVideoEngines ("manifestId|modelId"), or "best". Two engines fit → a question back, never a guess.' },
    ],
    // KR4-7: "1B" / a Storyboard row → the Muybridge shot linked to it (the same resolver as setSegmentPicture).
    precheck: (args) => linkedShotTarget(args, { byPicture: false }),
    run: (args) => pickShotEngine(typeof args.segmentId === 'string' ? args.segmentId : '', String(args.engine ?? '')),
};

/* ─── setSegmentPicture (Phase 2, 2026-10-19; AD-4 / Hole 2, 2026-10-23): wire a shot's PICTURE by id ───
   ONE ACTION, TWO DOORS: this tool wires nothing itself — it hands the picture to `setShotPicture`, the
   SAME exported function the shot's Properties picture slots call (muybridge-handle). That is the ONE
   place the wiring rules live: the picture goes on and the shot's JOB re-derives from what is plugged
   in, through the shared `jobFromInputs` — 1 picture → Image to Video, first + last → First & Last
   Frame, 3 or more → Keyframes (the canvas rule). A shot still linked to its music keeps
   audio-to-video: the sound wins, exactly as on the canvas. A shot's own storyboard picture lives on
   the project record as shotRows[].media.imageRef (a durable MediaKey), so shotId → key. */

export const setSegmentPicture: ADTool = {
    key: 'setSegmentPicture',
    area: 'muybridge',
    label: "Wire a shot's picture",
    description:
        "Put a picture on a shot (segment) as one of its frames — the SAME wiring the shot's Properties picture " +
        "slots do (nothing is made, nothing is spent). slot='first' (default) wires its first frame, 'last' its " +
        "last frame, 'keyframe' ADDS one more picture to the run — if the shot has no first or last picture WIRED " +
        "yet it fills that empty port instead (add a picture always does something, and never REPLACES a picture " +
        "already wired into a port; occupancy is read from the canvas wires, so it is right on a shot whose panel " +
        "slots are empty, e.g. a music-linked one). The shot's kind follows what is " +
        "plugged in, exactly like the canvas: 1 picture → Image to Video, first + last → First & Last Frame, " +
        "3 or more pictures → Keyframes. A shot still linked to its music keeps audio-to-video (the sound wins): " +
        "the extra pictures are wired and waiting, and the answer says so — un-link the music (unlinkShot " +
        "what:'music') to make the run drive the shot. " +
        "Pass atSeconds with slot='keyframe' to say WHERE that picture sits in the shot. Give either shotId " +
        "(uses that storyboard shot's own picture) or mediaKey (a durable media key directly — listBin lists the " +
        "Bin's pictures with their MediaKeys; readProject lists the storyboard shots). The picture must " +
        "be in the media vault or this refuses loudly — and so does a picture the shot already has, a shot with " +
        "all 10 pictures, or an unknown segmentId. Use readTimeline for the segmentId.",
    classification: 'reversible',
    params: [
        { id: 'segmentId', type: 'string', required: true, description: 'The shot (segment) id from readTimeline.' },
        { id: 'slot', type: 'enum', options: ['first', 'last', 'keyframe'], description: "Which frame the picture is: 'first' (default), 'last', or 'keyframe' (one more picture in the run)." },
        { id: 'atSeconds', type: 'number', description: "With slot='keyframe': where in the shot that picture sits (seconds from its start)." },
        { id: 'shotId', type: 'string', description: "A storyboard shot id (readProject) — its picture (media.imageRef) is used." },
        { id: 'mediaKey', type: 'string', description: 'A durable media key directly (e.g. "shot-img:…"). Overrides shotId.' },
    ],
    // KR3-8: a Storyboard code / row id as segmentId → the Muybridge shot linked to it (never a board letter's shot).
    precheck: (args) => linkedShotTarget(args, { byPicture: false }),
    // KR3-8 (Klotho 2026-11-17: wired onto Shot A with no ask under Manual): wiring a frame changes an existing shot →
    // asked first in Manual and Smart (Off runs, as every reversible change). A Not now changes nothing.
    destroys: (args) => {
        const segs = segmentsNow.getState().segments;
        const seg = segs.find((x) => x.id === String(args.segmentId ?? '').trim());
        if (!seg) return null; // the run refuses an unknown shot by name
        const p = useProjectStore.getState().project;
        const slot = typeof args.slot === 'string' ? args.slot.trim().toLowerCase() : 'first';
        const shot = typeof args.shotId === 'string' && args.shotId.trim() ? storyboardShotName(args.shotId.trim(), p) : null;
        const pic = typeof args.mediaKey === 'string' && args.mediaKey.trim() ? 'that picture' : shot ? `${shot}'s picture` : 'that picture';
        const makes = seg.shotRowId ? ` (it makes ${storyboardShotName(seg.shotRowId, p) ?? 'a Storyboard shot'})` : '';
        return `Wire ${pic} onto ${shotName(seg.id, segs)}${makes} as its ${slot === 'keyframe' ? 'extra keyframe' : `${slot === 'last' ? 'last' : 'first'} frame`}? That changes the shot — its kind follows its pictures. One Ctrl+Z takes it back.`;
    },
    run: async (args) => {
        const segmentId = String(args.segmentId ?? '').trim();
        if (!segmentId) return { ok: false, message: 'Which shot? Give its id (readTimeline lists them).' };
        const slotArg = typeof args.slot === 'string' ? args.slot.trim().toLowerCase() : '';
        if (slotArg && slotArg !== 'first' && slotArg !== 'last' && slotArg !== 'keyframe') {
            return { ok: false, message: `slot must be "first", "last" or "keyframe" — got "${slotArg}".` };
        }
        const slot = (slotArg || 'first') as 'first' | 'last' | 'keyframe';
        const atSeconds = args.atSeconds != null && args.atSeconds !== '' ? Number(args.atSeconds) : undefined;
        if (atSeconds != null && !Number.isFinite(atSeconds)) {
            return { ok: false, message: `atSeconds must be a number of seconds — got "${String(args.atSeconds)}".` };
        }
        const { useSegments } = await import('@/stores/segment-store');
        const seg = useSegments.getState().segments.find((s) => s.id === segmentId);
        if (!seg) return { ok: false, message: `There is no shot "${segmentId}". Use readTimeline for the shot ids.` };

        const key = await resolvePictureKey(args);
        if (!key.ok) return { ok: false, message: key.error };

        // Validate it resolves in the vault — a key that points at nothing is never written (house law: loud errors).
        const { getMedia } = await import('@/lib/media-store');
        let blob: Blob | null;
        try { blob = await getMedia(key.key); } catch { blob = null; }
        if (!blob) {
            return { ok: false, message: `That picture ("${key.key}") isn't in the media vault, so I can't wire it (it may have been deleted).` };
        }
        // ONE ACTION, TWO DOORS: wire through the SAME exported function the Properties picture slots use.
        // AD-5: that door writes a real picture node + edge on the canvas (the canvas is the ONE truth
        // about what is plugged into a shot), so it needs Muybridge MOUNTED — it throws when it isn't,
        // and that refusal is reported here, in the user's words, never swallowed.
        const { setShotPicture, readCanvasShotPictures } = await import('@/components/vpb/ltx/muybridge-handle');
        let res: ReturnType<typeof setShotPicture>;
        try {
            res = setShotPicture(segmentId, slot, key.key, atSeconds);
        } catch (e) {
            return { ok: false, message: e instanceof Error ? e.message : String(e) };
        }
        if (!res) {
            // A full run is a plain answer, not a mystery: the canvas keeps at most 10 pictures
            // (MAX_KEYFRAMES) and the door refuses the 11th loudly rather than dropping it silently.
            if (slot === 'keyframe') {
                return { ok: false, message: `This shot already has 10 pictures — that's the most, so I can't add another one to it.` };
            }
            return { ok: false, message: `Shot ${segmentId} went away before the picture could be wired — re-read the timeline.` };
        }
        if (res.refused === 'full') {
            return { ok: false, message: `This shot already has 10 pictures — that's the most, so I can't add another one to it.` };
        }
        if (res.refused === 'dup') {
            const has = res.slot === 'first' ? 'as its first frame' : res.slot === 'last' ? 'as its last frame' : 'in its picture run';
            return { ok: false, message: `Shot ${segmentId} already has that picture ${has} — nothing changed.` };
        }
        // AD-9 BUG B: a shot still linked to its music renders only its FIRST picture port, so a
        // 'last' / 'keyframe' wire has nowhere to land. Say exactly what to do about it — never a
        // wire that silently disappears.
        if (res.refused === 'no-port') {
            return { ok: false, message: 'This shot is linked to music, so it takes only one picture — unlink the music to add a last picture or keyframes.' };
        }
        // AD-9 BUG B: the canvas VERIFIES every wire; if it didn't stick, say so — never a
        // "it's the last frame now" for an edge that isn't there.
        if (res.refused === 'dropped') {
            return { ok: false, message: `The wire onto shot ${segmentId} didn't stick — the canvas dropped it, so nothing changed. Try again, or wire the picture on the canvas by hand.` };
        }
        // The result must say which slot it landed in — 'keyframe' now fills the first EMPTY slot
        // (no first wire → first, no last wire → last, else the run), exactly like wiring one more
        // picture on the canvas. AD-8: how many pictures the shot now holds and whether the wires
        // are waiting on the music link come from the CANVAS, read AFTER the write.
        const landed = res.slot ?? slot;
        const after = readCanvasShotPictures(segmentId);
        const shotsKind = useSegments.getState().segments.find((s) => s.id === segmentId);
        const onIt = after?.count;
        const countWord = onIt == null ? '' : ` It now has ${onIt} picture${onIt === 1 ? '' : 's'} wired on the canvas.`;
        // AD-10 BUG 1: the new kind must be read from the SAME place the CARD FOOT reads it. The
        // wiring pass re-derives the shot's job a tick LATER than this tool runs, so `res.job`
        // (read before the pass) was undefined even when the kind really changed — the live
        // "First & Last Frame → Keyframes to Video" call said "Its kind is unchanged." Instead,
        // derive the job from the CANVAS WIRES right now, through the SAME shared rule the pass
        // and the card use (`canvasFieldsFromWires` → `jobFromInputs`), and speak the same words
        // the card foot does (`TOOL_NAME ?? JOB_LABEL`).
        const beforeJob = seg.job;   // `seg` is the shot as this call found it (pre-write)
        // AD-10: derive the job from the CANVAS WIRES right now, through the SAME shared rule the
        // wiring pass and the card foot use. (No `chained` any more — the CHAIN was removed,
        // t_2f9dcdbe; a shot's start picture is a WIRED/EXPORTED picture card.)
        const derived = shotsKind ? canvasFieldsFromWires(shotsKind, { ...(after ?? {}) }) : null;
        const nowJob = derived?.job ?? shotsKind?.job;
        // AD-8: a shot still linked to its music stays Audio to Video (the sound wins) — the extra
        // pictures are WIRED and waiting, so say that plainly instead of "its kind is unchanged".
        const musicWaiting = !!shotsKind && isSoundLinked(shotsKind) && (onIt ?? 0) >= 3;
        if (musicWaiting) {
            return {
                ok: true,
                message: `Wired the picture onto shot ${segmentId}${key.fromShot ? ` (from shot ${key.fromShot})` : ''} as its ${landed === 'first' ? 'first frame' : landed === 'last' ? 'last frame' : `keyframe picture${atSeconds != null ? ` at ${atSeconds}s` : ''}`}.` +
                    `${countWord} The shot is still linked to its music, so it stays Audio to Video — the extra pictures are wired and ready but the sound drives it until you un-link it (unlinkShot what:'music').`,
                data: { segmentId, slot: landed, key: key.key, job: nowJob, pictures: onIt, waitingOnMusic: true },
            };
        }
        const where = landed === 'first' ? 'first frame' : landed === 'last' ? 'last frame' : `keyframe picture${atSeconds != null ? ` at ${atSeconds}s` : ''}`;
        const footWord = (j: Job) => TOOL_NAME[j] ?? JOB_LABEL[j];
        const kind = nowJob && nowJob !== beforeJob
            ? ` Its kind is now ${footWord(nowJob)}.`
            : nowJob ? ` Its kind is still ${footWord(nowJob)}.` : ' Its kind is unchanged.';
        return {
            ok: true,
            message: `Wired the picture onto shot ${segmentId}${key.fromShot ? ` (from shot ${key.fromShot})` : ''} — it's the ${where} now.${countWord}${kind}`,
            data: { segmentId, slot: landed, key: key.key, job: nowJob, pictures: onIt },
        };
    },
};

/* ─── setShotInput (owner GO 2026-11-14: "if the user adds a picture/video/audio, the card should just change") ───
   ONE ACTION, TWO DOORS: the shot's Properties input slots (Audio, Source video, reference pictures, start / end frame)
   and this tool call the SAME `setShotInput` (muybridge-handle). The mode follows what is plugged in ON THE SAME MODEL;
   an input the model can't take is kept and said plainly with the models that can. Nothing is made or spent. */
export const setShotInputTool: ADTool = {
    key: 'setShotInput',
    area: 'muybridge',
    label: 'Give a shot an input (sound, source video, reference pictures)',
    description:
        "Give a video shot an input — 'audio' (a sound), 'video' (a source video), 'refs' (reference pictures), or " +
        "'first' / 'last' (start / end frame) — or unplug one (unplug:true). The SAME action as the shot's " +
        "Properties input slots. The shot's MODE follows what is plugged in, on the SAME model: sound → its audio " +
        "mode, a source video or reference pictures → its reference / video mode, a start frame → Image to Video, " +
        "nothing → Text to Video. The model is NEVER changed: if it can't take the input the answer says so " +
        "(\"<Model> can't take sound\") with the models that can — ask the director before switching model " +
        "(setVideoEngine). Give mediaKey (listBin lists MediaKeys; refs may take several, comma-separated). " +
        "Nothing is made, nothing is spent; one Ctrl+Z undoes it.",
    classification: 'reversible',
    params: [
        { id: 'segmentId', type: 'string', required: true, description: 'The shot (segment) id from readTimeline.' },
        { id: 'input', type: 'enum', options: ['audio', 'video', 'refs', 'first', 'last'], required: true, description: 'Which input.' },
        { id: 'mediaKey', type: 'string', description: 'The durable media key (refs: one or more, comma-separated). Omit with unplug:true.' },
        { id: 'unplug', type: 'boolean', description: 'true = unplug this input from the shot (its mode goes back).' },
    ],
    run: async (args) => {
        const segmentId = String(args.segmentId ?? '').trim();
        const input = String(args.input ?? '').trim() as 'audio' | 'video' | 'refs' | 'first' | 'last';
        if (!segmentId) return { ok: false, message: 'Which shot? Give its id (readTimeline lists them).' };
        if (!['audio', 'video', 'refs', 'first', 'last'].includes(input)) return { ok: false, message: `input must be audio, video, refs, first or last — got "${input}".` };
        const remove = args.unplug === true || args.unplug === 'true';
        const keys = remove ? [] : String(args.mediaKey ?? '').split(',').map((k) => k.trim()).filter(Boolean);
        if (!remove && !keys.length) return { ok: false, message: 'Give the mediaKey of what to plug in (listBin lists them), or unplug:true.' };
        if (keys.length) {
            const { getMedia } = await import('@/lib/media-store');
            for (const k of keys) {
                let blob: Blob | null = null;
                try { blob = await getMedia(k); } catch { blob = null; }
                if (!blob) return { ok: false, message: `"${k}" isn't in the media vault, so I can't plug it in — nothing changed.` };
            }
        }
        const { setShotInput } = await import('@/components/vpb/ltx/muybridge-handle');
        const r = setShotInput(segmentId, input, remove ? undefined : input === 'refs' ? keys : keys[0]);
        if (!r.ok) return { ok: false, message: r.reason };
        const notes = r.unused.map((u) => u.why);
        const alt = r.cantTake.flatMap((c) => c.alternatives.slice(0, 4).map((a) => a.name));
        return {
            ok: true,
            message: `${remove ? 'Took the' : 'Gave shot ' + segmentId + ' the'} ${input === 'refs' ? 'reference pictures' : input}${remove ? ` off shot ${segmentId}` : ''}. ` +
                `Its mode is now ${r.mode}${r.model ? ` on ${r.model}` : ''} (the model is unchanged).` +
                (notes.length ? ` Not used: ${notes.join('; ')}.` : '') + (alt.length ? ` Models that can: ${[...new Set(alt)].join(', ')}.` : ''),
            data: { segmentId, input, removed: remove, keys, job: r.job, mode: r.mode, model: r.model, unused: r.unused, cantTake: r.cantTake },
        };
    },
};

/* ─── exportShotFrame (t_2f9dcdbe, 2026-10-25): save a shot's FIRST or LAST frame as a PICTURE ───
   ONE ACTION, TWO DOORS: this tool and the shot card's right-click menu ("Export first frame" /
   "Export last frame") land on the SAME exported function `exportShotFrame` (muybridge-handle),
   which asks the CANVAS to draw the frame, save it to the Bin at full resolution (putMediaToBin +
   a MediaKey — never a blob: URL) and drop a picture card next to the video. Nothing is spent.
   This is the CHAIN's replacement: to build the next shot on this shot's frame, export it and
   wire the picture card in — there is no chain wire any more. */
export const exportShotFrameTool: ADTool = {
    key: 'exportShotFrame',
    area: 'muybridge',
    label: "Export a shot's frame as a picture",
    description:
        "Save a shot's FIRST or LAST frame as a PICTURE (a card in the media vault + a picture card on the canvas, " +
        "next to the video) — the SAME action as the shot card's right-click 'Export first frame' / 'Export last frame'. " +
        "Full resolution. Nothing is made, nothing is spent. USE THIS to build the next shot on this shot's frame: " +
        "export it ('last' for continuity), then wire the returned picture onto the next shot with setSegmentPicture " +
        "(there is NO chain wire any more). The shot must already be MADE (it must have a video on the timeline) — " +
        "use readTimeline for the segmentId and to check a shot is done. Pass which='first' (default), 'middle' or 'last', " +
        "or atSec = any time in the take (seconds from its start, like the editor's playhead grab). To LOOK at a frame " +
        "(judge a take), use lookAtPicture. " +
        "Refuses loudly when the shot has no video yet, or when Muybridge isn't open.",
    classification: 'reversible',
    params: [
        { id: 'segmentId', type: 'string', required: true, description: 'The shot (segment) id from readTimeline.' },
        { id: 'which', type: 'enum', options: ['first', 'middle', 'last'], description: "Which frame to export: 'first' (default), 'middle' (half way) or 'last'." },
        { id: 'atSec', type: 'number', description: 'Instead of which: the frame at this many seconds into the take (past the end = the last frame).' },
    ],
    run: async (args) => {
        const segmentId = String(args.segmentId ?? '').trim();
        if (!segmentId) return { ok: false, message: 'Which shot? Give its id (readTimeline lists them).' };
        const whichArg = typeof args.which === 'string' ? args.which.trim().toLowerCase() : '';
        if (whichArg && whichArg !== 'first' && whichArg !== 'middle' && whichArg !== 'last') {
            return { ok: false, message: `which must be "first", "middle" or "last" (or give atSec) — got "${whichArg}".` };
        }
        const atSec = args.atSec == null || args.atSec === '' ? NaN : Number(args.atSec);
        if (args.atSec != null && args.atSec !== '' && !(atSec >= 0)) return { ok: false, message: `atSec must be a time in seconds (0 or more) — got "${String(args.atSec)}".` };
        const which: import('@/components/vpb/muybridge-frame-export').FrameExportSide = atSec >= 0 ? atSec : (whichArg || 'first') as 'first' | 'middle' | 'last';
        const whichWords = typeof which === 'number' ? `frame at ${which.toFixed(2)} s` : `${which} frame`;
        const { useSegments } = await import('@/stores/segment-store');
        const seg = useSegments.getState().segments.find((s) => s.id === segmentId);
        if (!seg) return { ok: false, message: `There is no shot "${segmentId}". Use readTimeline for the shot ids.` };
        if (!seg.clipId) return { ok: false, message: `Shot ${segmentId} isn't made yet — make the shot first, then its frame can be exported.` };
        // ONE ACTION, TWO DOORS: the SAME door the card's right-click menu calls. It throws when
        // Muybridge isn't mounted — reported here, in the user's words, never swallowed.
        const { exportShotFrame } = await import('@/components/vpb/ltx/muybridge-handle');
        let res: Awaited<ReturnType<typeof exportShotFrame>>;
        try {
            res = await exportShotFrame(segmentId, which);
        } catch (e) {
            // LOUD (house law, t_18f6aaa4): a refused grab (1×1 / one flat colour) must NOT be
            // reported as a success. The throw already carries the exact sentence to repeat.
            return { ok: false, message: e instanceof Error ? e.message : String(e) };
        }
        if (!res) {
            return { ok: false, message: `I couldn't read the ${whichWords} from shot ${segmentId} — it may still be making, or its video isn't available. Try again once it's done.` };
        }
        // State the REAL pixel size of the saved picture (t_18f6aaa4) — never a vague "full resolution".
        const size = res.width && res.height ? `${res.width}x${res.height}` : 'unknown size';
        return {
            ok: true,
            message: `Exported the ${whichWords} of shot ${segmentId} as a ${size} picture (saved in the Bin as ${res.key}, a card placed next to the shot on the canvas). Wire it onto the next shot with setSegmentPicture if you want that shot to start on this frame.`,
            data: { segmentId, which, mediaKey: res.key, image: { mediaKey: res.key }, nodeId: res.nodeId, width: res.width, height: res.height },
        };
    },
};

/** Pure (tested): which MediaKey a setSegmentPicture call targets, from mediaKey / shotId (never guessed silently). */
export function pictureKeyFromArgs(
    args: { shotId?: unknown; mediaKey?: unknown },
    shotImageRef: (shotId: string) => string | undefined,
): { ok: true; key: string; fromShot?: string } | { ok: false; error: string } {
    const mediaKey = typeof args.mediaKey === 'string' ? args.mediaKey.trim() : '';
    // AD-9 (house law, durable media): a blob:/data: URL is a display URL that dies on reload — it
    // is never a picture NAME. Refuse it loudly here so a URL can never reach the canvas.
    if (mediaKey) {
        if (/^(blob:|data:)/.test(mediaKey)) {
            return { ok: false, error: 'That is a display URL, not a picture — pass the durable MediaKey (listBin gives it).' };
        }
        return { ok: true, key: mediaKey };
    }
    const shotId = typeof args.shotId === 'string' ? args.shotId.trim() : '';
    if (!shotId) return { ok: false, error: 'Give a shotId (its picture) or a mediaKey.' };
    const ref = shotImageRef(shotId);
    if (!ref) return { ok: false, error: `Shot "${shotId}" has no picture yet — make its picture first (makeShotPicture), or pass a mediaKey.` };
    if (/^(blob:|data:)/.test(ref)) {
        return { ok: false, error: `Shot "${shotId}"'s picture has no durable key yet (it is a temporary URL) — re-save the picture in the Bin and try again.` };
    }
    return { ok: true, key: ref, fromShot: shotId };
}

/** Resolve a picture key from the tool args, reading a shot's own imageRef off the project record (by id). */
async function resolvePictureKey(args: Record<string, unknown>): Promise<{ ok: true; key: string; fromShot?: string } | { ok: false; error: string }> {
    const { useProjectStore } = await import('@/stores/project-store');
    const project = useProjectStore.getState().project;
    return pictureKeyFromArgs(args, (shotId) => {
        const row = project?.shotRows.find((r) => r.id === shotId);
        return row?.media?.imageRef || undefined;
    });
}

/* ─── Step 5 (2026-10-18): the AD's "make a video / voice / music / sound" = the bar's make, not a copy ───
   The old AD path picked its own engine from a hard-coded list (3 of its 7 ids no longer exist in the bridge),
   always asked 720p, and only filed the result in the Bin. Now it is makeSegment: a shot at the END of the cut,
   made by the shot card's own Make it (same engine choice, Properties settings, film format), and the card is
   shown. Sound lands on a free sound track. */
export async function makeShotAtEnd(job: typeof MAKE_JOBS[number], prompt: string, seconds?: number, aspect?: string, opts: { engine?: string; cell?: string; cellId?: string; resolution?: string; styleLora?: unknown; styleLoraStrength?: unknown } = {}) {
    const opened = await openMuybridgeForRun(); // AD-FIX K1 (KC6-2): an approved make opens Muybridge itself
    const read = getMuybridgeReader();
    if (opened || !read || !getSegmentMaker()) {
        return { ok: false, message: opened ?? `${isSoundJob(job) ? 'Sound for the film is' : 'Videos are'} made on the Muybridge timeline, and Muybridge is not open. Open Muybridge (openSection muybridge) and ask again — it lands at the end of your cut.` };
    }
    const snap = read();
    const sound = isSoundJob(job);
    // ADD, NEVER OVERRIDE: the shot lands at the END of the AD's own kind of material (measured on the
    // director's clips AND the AD's own shots), and — through makeSegment — on a NEW track of that kind.
    // It is never laid over, and never in place of, a clip the director already cut.
    const ends = [
        ...snap.clips.filter((c) => (sound ? c.kind === 'audio' : c.kind !== 'audio')).map((c) => c.end),
        ...snap.segments.filter((x) => isSoundJob(x.job as typeof MAKE_JOBS[number]) === sound).map((x) => x.end),
    ];
    const start = Math.ceil(Math.max(0, ...ends) * 10) / 10;
    const engine = opts.engine?.trim();
    // AD-F11: a named engine is picked with the SAME write as setVideoEngine, BEFORE Make it fires.
    // VIDEO-GRID: a named video engine the pay card priced rides as its exact cell (`cell`) — the new shot is created
    // on that cell and the run must be that cell.
    // SOUND-GRID: a sound shot carries the cell the pay card decided (sound-cell.ts) — written as the shot's own pick,
    // so the card's Make it decides the same cell. Never re-matched by name here.
    const pinned = !sound && engine && opts.cell ? opts.cell : undefined;
    const cellId = sound ? opts.cellId : undefined;
    const r = await placeAndMake({ job, prompt, start, ...(seconds ? { duration: seconds } : {}), ...(aspect ? { aspect } : {}), ...(opts.resolution ? { resolution: opts.resolution } : {}),
        ...(pinned ? { model: pinned } : {}), ...(!sound && opts.cell ? { cell: opts.cell } : {}),
        ...(opts.styleLora != null ? { styleLora: opts.styleLora } : {}), ...(opts.styleLoraStrength != null ? { styleLoraStrength: opts.styleLoraStrength } : {}) },
        cellId ? async (segmentId) => { (await import('@/stores/segment-store')).useSegments.getState().update(segmentId, { modelPick: cellId }); return { ok: true, message: '' }; }
            : engine && !pinned ? (segmentId) => pickShotEngine(segmentId, engine) : undefined);
    const segId = (r.data as { segmentId?: string } | undefined)?.segmentId;
    if (segId) showShotOnCanvas(segId);
    return r;
}

/* ─── Step 6 (2026-10-18): Video to Video — the clip menu's own Restyle / Reimagine ─── */
export const changeClip: ADTool = {
    key: 'changeClip',
    area: 'muybridge',
    label: 'Restyle or reimagine a clip',
    description:
        "PREFER THE CARD: the clip menu's Restyle / Reimagine now land a Change it CARD — addToolCard kind change, then " +
        "setToolCard + makeToolCard (page change-it). This is the older direct run, without the card. " +
        "Video to Video on a clip already on the Muybridge timeline (clipId from readTimeline). how='restyle' keeps the " +
        "shot, the movement, the props and the set and changes the LOOK (e.g. hand-drawn watercolor, 1970s film, night). " +
        "how='reimagine' keeps the movement but changes the world or the person. " +
        "The result lands as a new take on that clip (the original stays one click back). Cloud engines: " +
        "need a key, spend money. On the director's GPU ($0) Union Control and Reimagine are GPU CLIP TOOLS: use runGpuTool " +
        "tool 'union-control' / 'gpu-reimagine' with words — not this tool. Muybridge must be open. COSTLY: ask first.",
    classification: 'costly',
    params: [
        { id: 'clipId', type: 'string', required: true, description: 'The clip id from readTimeline (a video clip).' },
        { id: 'how', type: 'enum', required: true, options: ['restyle', 'reimagine'], description: 'restyle = new look, same shot; reimagine = same movement, new world/person.' },
        { id: 'prompt', type: 'string', required: true, description: 'The look or the new world, in plain words.' },
        { id: 'engine', type: 'string', description: 'The engine the director named (an id from listVideoEngines job video-to-video, or its name with its door, e.g. "MiniMax H3 Max Camera via fal.ai"). Omit ONLY when none was named — the pay card names the best available.' },
        { id: 'cell', type: 'string', description: 'Set by the app\'s pay card (the exact engine it priced). Never set it yourself.' },
        ...TAKE_PARAMS,
    ],
    ask: (args) => `${args.how === 'reimagine' ? 'Reimagine' : 'Restyle'} this clip as “${String(args.prompt ?? '').slice(0, 80)}”? It makes a new take (paid).`,
    run: async (args) => {
        const clipId = String(args.clipId ?? '').trim();
        const prompt = String(args.prompt ?? '').trim();
        const how = args.how === 'reimagine' ? 'reimagine' : 'restyle';
        if (!clipId) return { ok: false, message: 'Which clip? Give me its id (readTimeline lists them).' };
        if (prompt.length < 3) return { ok: false, message: 'Describe the look (or the new world) in a few words.' };
        // GPU test 2026-11-14 (live: the AD sent "LTX-2.5 local Union Control" here 3× → "comfyui can't do video to
        // video"): the GPU's video-to-video engines ARE the GPU clip tools — ONE action, so this door runs the SAME
        // runGpuTool (new take on the clip, read back), never a second copy and never a refusal.
        const eng = String(args.engine ?? args.cell ?? '');
        const gpuTool = /union.?control/i.test(eng) ? 'union-control'
            : /reimagine/i.test(eng) && /(local|gpu|ltx|comfy)/i.test(eng) ? 'gpu-reimagine' : null;
        if (gpuTool) {
            const r = await runGpuTool.run({ tool: gpuTool, clipId, words: prompt });
            return { ...r, message: `(${eng} is a GPU clip tool — ran it as runGpuTool ${gpuTool}.) ${r.message}` };
        }
        const change = getClipChanger();
        if (!change) return { ok: false, message: "Muybridge is not open, so I can't change a clip. Open Muybridge first (openSection muybridge), then ask again." };
        const named = namedTakeKey(args, clipId);
        if ('error' in named) return { ok: false, message: named.error };
        const r = await change({ kind: how, clipId, prompt, ...(args.engine ? { engine: String(args.engine) } : {}), ...(args.cell ? { cell: String(args.cell) } : {}), ...(named.key ? { takeKey: named.key } : {}) });
        if (!r.ok) return { ok: false, message: r.error };
        const { madeSizeWords } = await import('@/components/vpb/ltx/muybridge-handle');
        return { ok: true, message: `${how === 'reimagine' ? 'Reimagined' : 'Restyled'} clip ${r.clipId} with ${r.engine}: take ${r.take} (${r.seconds.toFixed(1)} s, ${madeSizeWords(r)} — say THIS size, never the source's).${r.note ? ` Size: ${r.note} Say this size line as written.` : ''} The original is one click back (Take ◀).`, data: r };
    },
};

/* ─── planMusicCuts (pure, testable): split a music track into per-picture spans ───

   Returns one span per picture with start/end in seconds. Rules:
   - Default secondsPerShot = music length ÷ picture count.
   - Ceiling: 6 s per picture (the "wiggle room" ceiling, owner's words).
   - Floor: 3.5 s of music per shot — the a2v bridge ROUNDS the span up to a whole take
     (Math.round → Seedance's 4 s minimum), so any span ≥ 3.5 produces a valid 4 s take.
     The bleed past the span IS the "wiggle room for the cuts" (owner's words) — the take
     runs a beat past the cut and is trimmed at the edit. Under 3.5 → LOUD error.
   - If an explicit secondsPerShot arg is given, that value is used instead of the auto
     default (still subject to the floor check).
   - The LAST picture gets the music remainder — it may be longer than secondsPerShot. */
export const MIN_A2V_SPAN = 3.5;

export interface MusicCut {
  start: number;
  end: number;
  audioSec: number;  // the span's own slice of the music (end - start)
}

export function planMusicCuts(
  musicSec: number,
  pictureCount: number,
  secondsPerShot?: number,
  startSec = 0,
): { ok: true; cuts: MusicCut[] } | { ok: false; error: string } {
  if (pictureCount < 1) return { ok: false, error: 'There are no pictures to cut music for. Capture at least one picture on the storyboard first (makeShotPicture).' };
  if (musicSec < pictureCount * MIN_A2V_SPAN) {
    const need = pictureCount * MIN_A2V_SPAN;
    const short = need - musicSec;
    return { ok: false, error: `The music is only ${musicSec.toFixed(1)} s — each picture needs at least ${MIN_A2V_SPAN} s of music (Seedance a2v floor: shorter spans can't round up to a 4 s take), and ${pictureCount} picture${pictureCount === 1 ? '' : 's'} × ${MIN_A2V_SPAN} s = ${need.toFixed(1)} s. Add ${short.toFixed(1)} s of music or remove ${Math.ceil(short / MIN_A2V_SPAN)} picture${Math.ceil(short / MIN_A2V_SPAN) === 1 ? '' : 's'}.` };
  }

  // Default: divide evenly.
  const perShot = secondsPerShot != null ? secondsPerShot : musicSec / pictureCount;

  const capped = Math.min(perShot, 6);

  if (capped < MIN_A2V_SPAN) {
    return { ok: false, error: `Each shot would be only ${capped.toFixed(1)} s — the floor is ${MIN_A2V_SPAN} s of music per shot (Seedance a2v takes are whole seconds, min 4 s, so spans under ${MIN_A2V_SPAN} s can't make a valid take). The music needs to be at least ${(pictureCount * MIN_A2V_SPAN).toFixed(1)} s for ${pictureCount} picture${pictureCount === 1 ? '' : 's'}.` };
  }

  const cuts: MusicCut[] = [];
  for (let i = 0; i < pictureCount; i++) {
    const isLast = i === pictureCount - 1;
    const cutStart = startSec + i * capped;
    // Last takes the remainder so nothing is clipped; non-last gets the capped span.
    const cutEnd = isLast ? Math.max(cutStart + MIN_A2V_SPAN, startSec + musicSec) : cutStart + capped;
    cuts.push({ start: r3(cutStart), end: r3(cutEnd), audioSec: r3(cutEnd - cutStart) });
  }
  return { ok: true, cuts };
}

/* ─── setShotFormat — configure resolution, bitrate, and/or duration for a shot ─── */

/** The size SETTINGS a shot can be set to — the engine's INPUT words, never said to the director. */
const RESOLUTIONS = ['480p', '720p', '1080p', '1440p', '4k'] as const;
const BITRATE_MODES = ['standard', 'high'] as const;

/* TOOLS-AD4 (owner law): the director reads a clip's size as the REAL pixels its engine makes for that
   setting at the shot's shape (pixel-table — the ONE size door: maker docs or a measured run), never a
   "480p" / "720p" / "2K" / "4K" label; unknown = "exact size shown after the first take". The setting word itself only
   rides in `data` (the model passes it back as the `resolution` arg). */
type ShotEngine = { manifestId: string; modelId: string } | null | undefined;
/** One setting → "1920×1080" or "exact size shown after the first take". Tries the stored word, its lower case, and the
 *  4k ↔ 2160p spelling (shot-choices stores '4k'; some tables key '2160p'). */
async function settingPixels(engine: ShotEngine, setting: string, aspect: string | undefined): Promise<string> {
    if (!engine) return SIZE_UNKNOWN;
    const { pixelSize } = await import('@/lib/studio-bridge/pixel-table');
    const low = setting.toLowerCase();
    const tries = [setting, low, low === '4k' ? '2160p' : low === '2160p' ? '4k' : ''].filter(Boolean);
    for (const t of tries) {
        const p = pixelSize(engine.manifestId, engine.modelId, t, aspect ?? '16:9');
        if (p) return `${p.w}×${p.h}`;
    }
    return SIZE_UNKNOWN;
}
/** Every setting with its pixels (data for the model) + the words for the director:
 *  "1280×720, 1920×1080 or 3840×2160", "…, plus N more (exact size shown after the first take)", or "exact sizes shown after the first take". */
async function settingsAsPixels(engine: ShotEngine, settings: readonly string[], aspect: string | undefined): Promise<{ sizes: Array<{ setting: string; size: string }>; words: string }> {
    const sizes: Array<{ setting: string; size: string }> = [];
    // `setting` = the size's name as the app's menu shows it (resolutionLabel), never the stored floor value.
    const { resolutionLabel } = await import('@/lib/shot-choices');
    for (const setting of settings) sizes.push({ setting: resolutionLabel(engine?.manifestId, setting, engine?.modelId), size: await settingPixels(engine, setting, aspect) });
    const known = [...new Set(sizes.map((s) => s.size).filter((x) => x !== SIZE_UNKNOWN))];
    const unknown = sizes.filter((s) => s.size === SIZE_UNKNOWN).length;
    const list = known.length > 1 ? `${known.slice(0, -1).join(', ')} or ${known[known.length - 1]}` : known[0] ?? '';
    const words = !known.length ? 'exact sizes shown after the first take'
        : unknown ? `${list}, plus ${unknown} more (exact size shown after the first take)` : list;
    return { sizes, words };
}

export const setShotFormat: ADTool = {
  key: 'setShotFormat',
  area: 'muybridge',
  label: 'Set the picture format for a shot',
  description:
    'Set the KIND and/or the output format of a shot (segment) — writes the SAME fields as the Properties → Format panel ' +
    'and the shot card\'s job menu (nothing is made, nothing is spent). ' +
    'Give the segmentId (from readTimeline) plus any of: job (the shot\'s KIND — change an existing shot to ' +
    'text-to-video / image-to-video / first-last-frame / audio-to-video / keyframes / text-to-speech / text-to-music / ' +
    'text-to-sfx, exactly like picking it from the card\'s job menu; this is what "change shot 1 to audio to video" means), ' +
    'resolution (480p / 720p / 1080p / 1440p / 4k), ' +
    'bitrateMode (standard / high), ' +
    'beatSync (true/false — append beat-driven motion line to the prompt — only on a shot linked to its music), seconds, or aspect (the FRAME SHAPE, e.g. 9:16 vertical — an existing shot CAN change shape; wholeFilm:true changes the film\'s shape like the card\'s Aspect ratio row). ' +
    'A job the shot\'s current model can\'t make is REFUSED with the reason — never silently ignored. Returns the shot\'s full current format. ' +
    'There is no take length: every shot asks the model for exactly its own length.',
  classification: 'reversible',
  params: [
    { id: 'segmentId', type: 'string', required: true, description: 'The shot id from readTimeline.' },
    { id: 'job', type: 'enum', options: ['text-to-video', 'image-to-video', 'first-last-frame', 'audio-to-video', 'keyframes', 'text-to-speech', 'text-to-music', 'text-to-sfx'], description: 'The shot\'s KIND — the same choice the card\'s job menu offers. Changes an existing shot (it does not have to be remade). A kind the shot\'s current model can\'t make is refused with the reason.' },
    { id: 'resolution', type: 'string', description: 'Output resolution, in the app\'s or the maker\'s words (480p / 720p / 768p / 1080p / 1440p / 4K). Refused when the shot\'s model can\'t make it — call setShotSettings with just segmentId to see the sizes it can.' },
    { id: 'bitrateMode', type: 'enum', options: [...BITRATE_MODES], description: 'Bitrate quality preset.' },
    { id: 'beatSync', type: 'boolean', description: 'Append beat-driven motion line to the prompt (default: true; only a shot linked to its music gets it).' },
    { id: 'seconds', type: 'number', description: 'Shot length in seconds.' },
    { id: 'frameRate', type: 'string', description: 'Advanced ▸ Frame rate: one of the model\'s own rates (e.g. 24, 30) or auto. Refused when the model picks its own.' },
    { id: 'aspect', type: 'string', description: 'The FRAME SHAPE (output format): 16:9, 9:16 (vertical), 1:1, 4:3, 3:4, 21:9 … or "film" to follow the film\'s shape. Changes an EXISTING shot — it does not have to be re-placed. Refused with the shapes it can make when the shot\'s model can\'t make it.' },
    { id: 'wholeFilm', type: 'boolean', description: 'true = change the WHOLE FILM\'s shape instead (the shot card\'s "Aspect ratio" row — every shot follows). Only when the director asks for the film / project shape.' },
    // No takeLengthSec (owner, v1.98): every shot asks the model for exactly its own length.
  ],
  run: async (args) => {
    const segmentId = String(args.segmentId ?? '').trim();
    if (!segmentId) return { ok: false, message: 'Which shot? Give its id (readTimeline lists them).' };
    const { useSegments } = await import('@/stores/segment-store');
    await import('@/components/vpb/ltx/video-cell'); // registers the LENGTH LOCK rule (a length / kind change is held to the engine's lengths)
    const seg = useSegments.getState().segments.find((s) => s.id === segmentId);
    if (!seg) return { ok: false, message: `There is no shot "${segmentId}". Use readTimeline for the shot ids.` };

    // The shot's KIND (t_4213c193) — the AD-hole: the card's job menu could change an existing
    // shot's kind, the AD could not. ONE action, THREE doors: this calls the SAME door the card's
    // job menu and the Properties panel's job menu call (`pickShotJobFor` in the Muybridge handle),
    // which writes `{ job, jobPicked: true }` and REFUSES a job the shot's model can't make with the
    // card's own greyed-row sentence. Never an AD-only path.
    let jobDone: string | null = null;
    if (args.job != null) {
      const wanted = String(args.job);
      const { pickShotJobFor } = await import('@/components/vpb/ltx/muybridge-handle');
      const picked = pickShotJobFor(segmentId, wanted as import('@/lib/capability-map').Job);
      if (!picked.ok) return { ok: false, message: picked.reason };
      jobDone = picked.label;
    }

    const patch: Partial<import('@/lib/segments').Segment> = {};
    if (args.resolution != null) {
      // Same sizes the Resolution row offers, in the maker's names (MiniMax "768p") — one source: shot-choices.
      const { shotChoices, resolutionFromWord } = await import('@/lib/shot-choices');
      const { userKeySet } = await import('@/lib/capability-keys');
      const ch = shotChoices(seg, userKeySet());
      const mid = ch.model?.manifestId;
      const r = resolutionFromWord(mid, String(args.resolution), ch.model?.modelId);
      const allowed = ch.resolutions ?? [...RESOLUTIONS];
      if (!(RESOLUTIONS as readonly string[]).includes(r) || !allowed.includes(r)) {
        // TOOLS-AD4: the sizes it CAN make, as pixels; the setting words ride in data for the model.
        const can = await settingsAsPixels(ch.model, allowed, seg.aspect);
        return {
          ok: false,
          message: `${ch.model?.name ?? 'This shot\'s model'} can't make that size — it makes ${can.words}.`,
          data: { asked: String(args.resolution), sizes: can.sizes },
        };
      }
      patch.resolution = r as typeof RESOLUTIONS[number];
    }
    if (typeof args.bitrateMode === 'string' && (BITRATE_MODES as readonly string[]).includes(args.bitrateMode)) {
      patch.bitrateMode = args.bitrateMode as typeof BITRATE_MODES[number];
    } else if (args.bitrateMode != null) {
      return { ok: false, message: `Bitrate mode must be one of: ${BITRATE_MODES.join(', ')}.` };
    }
    // No takeLengthSec (owner, v1.98): a saved value on a segment is simply ignored — the
    // take always asks the model for exactly the shot's own length.
    if (args.beatSync != null) {
      if (typeof args.beatSync !== 'boolean') return { ok: false, message: 'beatSync must be true or false.' };
      patch.beatSync = args.beatSync;
    }
    // shot-lengths: seconds = THE Duration picker's door (setClipLength), run after the rest of the patch below.
    let clipSeconds: number | null = null;
    if (args.seconds != null) {
      const s = Number(args.seconds);
      if (!Number.isFinite(s) || s < 0.1) return { ok: false, message: 'Seconds must be a positive number (at least 0.1 s).' };
      clipSeconds = s;
    }
    // AD-DOOR-1: Advanced ▸ Frame rate — the model's own list (spec.fps), the SAME update the row makes
    // ({ fps: v || undefined }); a model that picks its own refuses in the greyed row's words.
    if (args.frameRate != null) {
      const { shotChoices, greyedRowWhy } = await import('@/lib/shot-choices');
      const { userKeySet } = await import('@/lib/capability-keys');
      const ch = shotChoices(seg, userKeySet());
      const raw = String(args.frameRate).trim().toLowerCase();
      if (!ch.fps) return { ok: false, message: `${greyedRowWhy(ch.plainName || (ch.model?.name ?? 'This shot\'s model')).frameRate}. Nothing changed.` };
      if (raw === 'auto') patch.fps = undefined;
      else {
        const v = Number(raw.replace(/\s*fps$/, ''));
        if (!ch.fps.includes(v)) return { ok: false, message: `${ch.plainName || ch.model?.name}'s frame rates are Auto, ${ch.fps.join(', ')}. Nothing changed.` };
        patch.fps = v;
      }
    }
    // H-RUN-38 (live 2026-11-10): the AD said "an existing shot's frame shape can't change" — there was no shape
    // field here. The shot's own `aspect` is what the runner and the price card send (seg.aspect || film shape);
    // wholeFilm = the card's "Aspect ratio" row (useOutputAspect.setAspect — the project shape every card reads).
    let filmShape: string | null = null;
    if (args.aspect != null) {
      const { useOutputAspect } = await import('@/stores/output-aspect-store');
      const film = useOutputAspect.getState().aspect ?? '16:9';
      const { shapeFromWord } = await import('@/lib/shot-choices');
      const want = shapeFromWord(String(args.aspect));
      if (want && !/^\d+(\.\d+)?:\d+(\.\d+)?$/.test(want)) return { ok: false, message: `"${args.aspect}" is not a frame shape — say it like 16:9, 9:16, 1:1 or 4:3. Nothing changed.` };
      const { shotChoices } = await import('@/lib/shot-choices');
      const { userKeySet } = await import('@/lib/capability-keys');
      const ch = shotChoices(seg, userKeySet());
      const shape = want || film;
      if (ch.aspects && !ch.aspects.includes(shape)) return { ok: false, message: `${ch.plainName || ch.model?.name || 'This shot\'s model'} can't make ${shape} — it makes ${ch.aspects.join(', ')}. Nothing changed.`, data: { aspects: ch.aspects } };
      if (args.wholeFilm === true) {
        if (!want) return { ok: false, message: 'Say which shape the film should be (e.g. 16:9 or 9:16). Nothing changed.' };
        useOutputAspect.getState().setAspect(want);
        filmShape = want;
      } else patch.aspect = want && want !== film ? want : undefined;
    }
    if (Object.keys(patch).length === 0 && jobDone == null && filmShape == null && args.aspect == null && clipSeconds == null) return { ok: false, message: 'Give at least one setting: job (the shot\'s kind), resolution, bitrateMode, beatSync, seconds, frameRate or aspect.' };
    if (Object.keys(patch).length) useSegments.getState().update(segmentId, patch as any);
    let lengthNote: string | null = null;
    if (clipSeconds != null) {
      const { setClipLength } = await import('@/components/coverage/shot-length-actions');
      try { lengthNote = setClipLength(segmentId, clipSeconds).note; } catch (e) { return { ok: false, message: e instanceof Error ? e.message : String(e) }; }
    }

    // Re-read the segment so we report the live state — the size as the REAL pixels (TOOLS-AD4).
    const { shotChoices: chNow, resolutionLabel } = await import('@/lib/shot-choices');
    const { userKeySet: ksNow } = await import('@/lib/capability-keys');
    const updated = useSegments.getState().segments.find((s) => s.id === segmentId);
    const engineNow = chNow(updated ?? seg, ksNow()).model;
    const sizeNow = updated?.resolution ? await settingPixels(engineNow, updated.resolution, updated.aspect ?? seg.aspect) : null;
    const current = {
      job: updated?.job ?? null,
      kind: shotJobLabel(updated ?? seg), // GUARD Q2: THE job word (a Start from's job, never the card's kind)
      // The SIZE NAME as the app's menu shows it (MiniMax "768p", never the stored '720p') — live 2026-11-10 the AD
      // read '720p' here and told the director "768p landed as 720p".
      resolution: updated?.resolution ? resolutionLabel(engineNow?.manifestId, updated.resolution, engineNow?.modelId) : null,
      size: sizeNow,
      bitrate: updated?.bitrateMode ?? null,
      beatSync: updated?.beatSync ?? null,
      length: updated?.duration ?? null,
      frameRate: updated?.fps ?? 'auto',
      aspect: updated?.aspect ?? null,
    };
    const { useOutputAspect: oa } = await import('@/stores/output-aspect-store');
    const shapeNow = updated?.aspect || oa.getState().aspect || '16:9';
    // A kind change is the headline (the AD's job here); report it first and plainly, then the format.
    const lead = jobDone != null ? `Shot ${segmentId} is now ${jobDone}.` : `Format for shot ${segmentId}:`;
    // AD-F15: the director reads "Shot 1"; the model keeps the id.
    const name = shotName(segmentId, useSegments.getState().segments);
    const said = jobDone != null ? `${cap(name)} is now ${jobDone}.` : `Format for ${name}:`;
    const locked = (await import('@/stores/segment-store')).takeLengthNotice(segmentId);
    const tail = `${filmShape ? ` The whole film is now ${filmShape} (every shot that doesn't have its own shape follows).` : ''} frame shape ${shapeNow}${updated?.aspect ? ' (this shot\'s own)' : ' (the film\'s)'}, size ${sizeNow ?? 'auto (the engine\'s own default)'}, ${current.bitrate ?? 'auto'} bitrate, beat sync ${current.beatSync ?? 'auto'}, ${current.length != null ? `${current.length.toFixed(1)} s` : 'auto'} length, frame rate ${current.frameRate}. Every take asks the model for exactly the shot's own length.${locked ? ` ${locked}` : ''}${lengthNote ? ` ${lengthNote}` : ''}`;
    return {
      ok: true,
      message: `${lead}${tail}`,
      say: `${said}${tail}`,
      data: current,
    };
  },
};

/* ─── cutMusicIntoShots — split a music track into one segment per storyboard picture ─── */

export const cutMusicIntoShots: ADTool = {
  key: 'cutMusicIntoShots',
  area: 'sound',
  label: 'Cut the music into one shot per picture',
  description:
      'Split the music on the Muybridge timeline into one shot (segment) per storyboard picture that HAS an ' +
      'image, in story order — cards without a picture are skipped with a warning. Each shot is an ' +
      'audio-to-video job wired to the picture: the music drives the video, the picture gives the look. ' +
      'This is the SAME action as right-clicking the sound clip → "Create shots" (one action, two doors): ' +
      'it locks the sound track, inserts a NEW muted audio track directly under it, lays one music piece per ' +
      'cut on that track, and makes one shot per piece wired to the piece — all in one undo step (Ctrl+Z takes away the new shots, pieces and track; a shot that already ' +
      'existed and got re-linked stays re-linked). ' +
      'Default: one piece per picture (mode "even"). ' +
      'ADD, NEVER OVERRIDE: it puts its pieces on a NEW muted track and never moves, trims or replaces a clip ' +
      'the director already cut — the director\'s own music track is only LOCKED (so it cannot be edited by ' +
      'accident), never changed. Only use it when the director asked to cut the music into shots. ' +
      'REVERSIBLE — nothing is made yet (Muybridge must be open). Writeable: the segments and their ' +
      'picture wiring land on the timeline.',
  classification: 'reversible',
  params: [
    { id: 'mode', type: 'string', description: '"even" (N even pieces, default), "every" (a piece every N seconds), or "markers" (one piece between the timeline In/Out markers).' },
    { id: 'seconds', type: 'number', description: 'For mode "every": seconds per piece (default: secondsPerShot, else the planner default).' },
    { id: 'count', type: 'number', description: 'For mode "even": the number of pieces (default: the picture count).' },
    { id: 'secondsPerShot', type: 'number', description: 'Legacy alias for "seconds" when mode is "every".' },
    { id: 'trackClipId', type: 'string', description: 'One sound clip id from readTimeline to cut (default: the earliest sound clip on the timeline).' },
    { id: 'engine', type: 'string', description: "engine to pin on every shot (e.g. 'fal-seedance-a2v|bytedance/seedance-2.5/reference-to-video'); omit to leave the router to pick." },
    { id: 'beatSync', type: 'boolean', description: 'Beat-sync on every shot (default: true — append beat-driven motion line to the prompt of shots linked to their music).' },
  ],
  run: async (args) => {
    const read = getMuybridgeReader();
    if (!read) return { ok: false, message: 'Muybridge is not open. Open Muybridge first (openSection muybridge), then ask again.' };
    const snap = read();
    if (!snap.timeline) return { ok: false, message: 'The Muybridge timeline has no clips yet.' };

    /* "Cut the segments to the amount of images that we have" (owner, 2026-10-20): only
       storyboard cards that HAVE a picture get a segment. Pictureless cards are skipped
       with a loud warning — an empty-first-frame a2v shot is not a shot. */
    const allCards = snap.pictures ?? [];
    const pictures = allCards.filter((p) => p.pictureKey);
    if (pictures.length === 0) {
      return { ok: false, message: allCards.length > 0
        ? `There are ${allCards.length} storyboard card${allCards.length === 1 ? '' : 's'} but none has a picture yet. Make their pictures first (makeShotPicture), then cut again.`
        : 'There are no pictures on the storyboard. Capture at least one picture first (makeShotPicture, or the storyboard camera button).' };
    }

    // Find the music clip.
    const soundClips = snap.clips.filter((c) => c.kind === 'audio');
    if (soundClips.length === 0) {
      return { ok: false, message: 'There is no sound clip on the timeline. Add a music or audio clip first (importTimeline, or drop one onto the timeline).' };
    }

    const explicitClip = typeof args.trackClipId === 'string' && args.trackClipId.trim().length > 0;
    // Earliest sound clip on the timeline (by position, never array order).
    let soundClip = soundClips.reduce((a, b) => (b.start < a.start ? b : a));
    if (explicitClip) {
      const found = soundClips.find((c) => c.id === args.trackClipId);
      if (!found) return { ok: false, message: `Sound clip \"${args.trackClipId}\" isn't on the timeline. The sound clips are: ${soundClips.map((c) => `${c.id} (${c.name})`).join(', ')}.` };
      soundClip = found;
    }

    /* The music is a TRACK, not one clip: the owner's cut often lands as several clips on one
       sound track (Klotho's A1 = two pieces, 0–58.9 + 58.9–81.3). An explicit trackClipId cuts
       exactly that clip; otherwise the earliest sound clip is the one createShots cuts (its own
       length is the source of truth — same as the right-click menu). */
    const secondsPerShot = typeof args.secondsPerShot === 'number' && Number.isFinite(Number(args.secondsPerShot)) ? Number(args.secondsPerShot) : undefined;

    // Validate engine if provided
    if (typeof args.engine === 'string' && args.engine.trim()) {
      const engine = args.engine.trim();
      const ec = await engineContext({ job: 'audio-to-video', seconds: secondsPerShot ?? 5, segmentId: '' });
      const validRow = ec.rows.find((r) => r.id === engine);
      if (!validRow) return { ok: false, message: `Engine "${engine}" can't make an audio-to-video shot. Options: ${ec.rows.filter((r) => r.ready).map((r) => `${r.name} (${r.id})`).slice(0, 6).join(', ') || 'none ready'}. Use listVideoEngines to see the full list.` };
      if (!validRow.ready) return { ok: false, message: `${validRow.name} isn't ready: ${validRow.how === 'needs a key' ? 'it needs a key (Settings → Keys)' : validRow.note ?? 'not available'}.` };
    }

    // ONE action, two doors (card law): call the SAME createShots the right-click menu uses. It
    // plans (planSoundPieces), locks the sound track, inserts a NEW muted track under it, lays the
    // pieces, and makes a shot per piece wired BY the piece's clip id — all in one undo step.
    // createShots works from the editor's own music-clip length (not our span estimate), so this
    // is the source of truth for the cut. (2026-10-21: rewired from the old bespoke cut loop.)
    const createShots = getCreateShots();
    if (!createShots) return { ok: false, message: 'Muybridge is not open. Open Muybridge first (openSection muybridge), then ask again.' };

    // Modes: the cut planners floor every piece at MIN_A2V_SPAN (3.5 s); 'even'/picture-count alone
    // can't guarantee that, so when the caller names a mode we hand over the length a valid cut
    // needs (even showed a divide-in-the-ground). Default keeps the old "one per picture" cut.
    const requestedMode = typeof args.mode === 'string' ? args.mode.trim() : '';
    const mode = requestedMode === 'every' || requestedMode === 'even' || requestedMode === 'markers'
      ? requestedMode
      : 'even';
    const count = mode === 'even'
      ? (typeof args.count === 'number' && Number.isFinite(Number(args.count)) && Number(args.count) > 0
          ? Math.floor(Number(args.count))
          : Math.ceil(pictures.length * MIN_A2V_SPAN))
      : undefined;
    const seconds = mode === 'even'
      ? undefined
      : (typeof args.seconds === 'number' && Number.isFinite(Number(args.seconds)) && Number(args.seconds) > 0
          ? Number(args.seconds)
          : secondsPerShot);

    const res = createShots(soundClip.id, mode, { seconds, count });
    if (!res.ok) return { ok: false, message: res.error };

    const { useSegments } = await import('@/stores/segment-store');
    const { nameShots } = await import('@/lib/segments');
    const created: Array<{ segmentId: string; name: string; start: number; end: number; pictureLabel: string; soundClipId: string; audioSec: number }> = [];
    const warnings: string[] = [];

    // The shots createShots just made, IN ORDER (it made one per piece). Wire them to the
    // pictures BY ID — never by array position (house law).
    const segIds = res.createdSegmentIds;

    for (let i = 0; i < pictures.length; i++) {
      const p = pictures[i];
      if (p.pictureKey) {
        // Validate the picture is in the media vault before wiring it.
        const { getMedia } = await import('@/lib/media-store');
        let blob: Blob | null;
        try { blob = await getMedia(p.pictureKey); } catch { blob = null; }
        if (!blob) {
          warnings.push(`Picture "${p.label}" (${p.pictureKey}) is not in the media vault — its segment was created but not wired to a picture.`);
        } else {
        }
      } else {
        warnings.push(`Shot "${p.label}" has no picture yet — its segment was created but the first frame is empty. Make its picture (makeShotPicture) then wire it (setSegmentPicture).`);
      }

      const segId = segIds[i];
      if (!segId) {
        warnings.push(`Couldn't place a shot for "${p.label}".`);
        continue;
      }
      const segNow = useSegments.getState().segments.find((sg) => sg.id === segId);
      if (!segNow) {
        warnings.push(`Couldn't place a shot for "${p.label}".`);
        continue;
      }
      // Label the shot from its picture (the look); the music slice is wired by createShots.
      useSegments.getState().update(segId, { prompt: p.action || p.label });

      // Pin the engine if caller asked for one
      if (typeof args.engine === 'string' && args.engine.trim()) {
        useSegments.getState().update(segId, { modelPick: args.engine.trim() });
      }
      // Beat-sync flag for every cut segment
      if (args.beatSync != null) {
        useSegments.getState().update(segId, { beatSync: Boolean(args.beatSync) });
      }

      // Identity by id: report the shot's OWN music clip (the piece under it), never by position.
      const pieceClipId = segNow.source.clipId;
      const pieceClip = pieceClipId ? snap.clips.find((c) => c.id === pieceClipId) : undefined;
      created.push({
        segmentId: segId,
        name: '',
        start: segNow.start,
        end: segNow.start + segNow.duration,
        pictureLabel: p.label,
        soundClipId: pieceClipId ?? soundClip.id,
        audioSec: pieceClip ? r3(pieceClip.duration) : segNow.duration,
      });
    }

    // Name the shots.
    if (created.length > 0) {
      const segments = useSegments.getState().segments;
      const codeOf = (id: string) => {
        const s = segments.find((sg) => sg.id === id);
        if (!s) return undefined;
        return s.start.toFixed(1);
      };
      const names = nameShots(segments, codeOf);
      for (const entry of created) {
        const found = names.get(entry.segmentId);
        if (found) entry.name = found;
      }
      // Rename created segments with the name prefix
      for (const entry of created) {
        if (entry.name) {
          const pic = pictures.find((px) => px.label === entry.pictureLabel);
          useSegments.getState().update(entry.segmentId, { prompt: `${entry.name}: ${pic?.action ?? entry.pictureLabel}`.trim() });
        }
      }
    }

    if (allCards.length > pictures.length) {
      const skippedN = allCards.length - pictures.length;
      const labels = allCards.filter((p) => !p.pictureKey).map((p) => p.label).slice(0, 4).join('; ');
      warnings.push(`${skippedN} storyboard card${skippedN === 1 ? '' : 's'} without a picture were skipped (no image = no shot)${labels ? `: ${labels}${skippedN > 4 ? '…' : ''}` : ''}. Make their pictures (makeShotPicture) and cut again, or wire a picture with setSegmentPicture.`);
    }

    const spanStart = created[0]?.start ?? 0;
    const spanEnd = created[created.length - 1]?.end ?? spanStart;
    const summary = created.length === 0
      ? 'No segments were created.'
      : `${created.length} segment${created.length === 1 ? '' : 's'} placed on the timeline, one per picture, from ${t(spanStart)} to ${t(spanEnd)}. ` +
        (created.length < pictures.length ? `${pictures.length - created.length} were skipped (see warnings). ` : '') +
        'Each shot is audio-to-video: its own slice of the music drives the take. Nothing was made yet — use makeSegment to fire them.';

    return {
      ok: true,
      message: `${summary}${warnings.length ? ` ${warnings.length} warning${warnings.length === 1 ? '' : 's'}.` : ''}`,
      data: {
        plan: created,
        warnings: warnings.length ? warnings : undefined,
      },
    };
  },
};


/* ─── setShotSettings — the shot's Sound / Prompt rewrite / Take, exactly as the Properties panel ───
   Owner rule 2026-10-22: every setting that changes what the model does with our prompt is visible AND
   controllable by the user and the AD. Same choices as the panel (src/lib/shot-choices.ts), same store
   write (useSegments.update), same take switch as the card button. A choice the model can't take is a
   LOUD refusal naming what it can take — never a silent accept. Resolution lives in setShotFormat. */
export const setShotSettings: ADTool = {
  key: 'setShotSettings',
  area: 'muybridge',
  label: 'Set a shot\'s sound, prompt rewrite or take',
  description:
    'Change a shot\'s settings exactly like its Properties panel (nothing is made, nothing is spent). segmentId from ' +
    'readTimeline, plus any of: sound (on/off — "Synced sound"; some models always make sound), promptRewrite (whether ' +
    'the MODEL rewrites our prompt before rendering: off/on, off/balanced/quality or low/high depending on the model — ' +
    'call with just segmentId to see the choices), promptStrength (Kling 3 / LTX only: how strictly it follows the prompt), take (1, 2, 3… — which take the shot shows and plays; its sound follows), ' +
    'cameraMove, enhancePrompt, negativePrompt (Avoid), seed, referencePictures (Bin pictures). A row the model greys out is refused in the panel\'s own words. ' +
    'For resolution or frame rate use setShotFormat. Returns the shot\'s model and every choice it allows.',
  classification: 'reversible',
  params: [
    { id: 'segmentId', type: 'string', required: true, description: 'The shot id from readTimeline.' },
    { id: 'sound', type: 'enum', options: ['on', 'off'], description: 'Synced sound with the picture.' },
    { id: 'promptRewrite', type: 'enum', options: ['off', 'on', 'balanced', 'quality', 'low', 'high'], description: 'How much the model rewrites the prompt (choices depend on the model).' },
    { id: 'promptStrength', type: 'number', description: 'How strictly the model follows the prompt, in the model\'s own units (call with just segmentId to see the range).' },
    { id: 'take', type: 'number', description: 'Which take to use, counting from 1.' },
    // AD-DOOR-1: the rest of the Properties rows — the SAME update(seg.id, patch) each row makes; a greyed row refuses in its own words.
    { id: 'cameraMove', type: 'enum', options: CAMERA_MOVES.map(([v]) => v || 'none'), description: 'Camera ▸ Move (models that take a camera move): none = the model decides.' },
    { id: 'enhancePrompt', type: 'enum', options: ['on', 'off'], description: 'Enhance prompt on/off.' },
    { id: 'negativePrompt', type: 'string', description: 'Advanced ▸ Avoid: what the picture must not have (your-GPU model only). Empty text clears it.' },
    { id: 'seed', type: 'string', description: 'Advanced ▸ Seed: a whole number to repeat a take (your-GPU model only). "none" clears it.' },
    { id: 'referencePictures', type: 'string', description: 'Drive it ▸ References: Bin picture ids (listBin), comma separated — added to the shot\'s references like + Add pictures. "none" clears them.' },
    ...STYLE_LORA_PARAMS,
  ],
  run: async (args) => {
    const segmentId = String(args.segmentId ?? '').trim();
    if (!segmentId) return { ok: false, message: 'Which shot? Give its id (readTimeline lists them).' };
    const { useSegments } = await import('@/stores/segment-store');
    const { shotChoices, greyedRowWhy } = await import('@/lib/shot-choices');
    const { userKeySet } = await import('@/lib/capability-keys');
    const seg = useSegments.getState().segments.find((s) => s.id === segmentId);
    if (!seg) return { ok: false, message: `There is no shot "${segmentId}". Use readTimeline for the shot ids.` };
    const ch = shotChoices(seg, userKeySet());
    const name = ch.model?.name ?? 'this shot\'s model';
    const patch: Partial<import('@/lib/segments').Segment> = {};
    const done: string[] = [];

    if (args.sound != null) {
      const on = args.sound === 'on';
      if (args.sound !== 'on' && args.sound !== 'off') return { ok: false, message: 'sound must be on or off.' };
      if (ch.sound === 'none') return { ok: false, message: `${name} makes no sound with the picture — Synced sound is greyed out for it.` };
      if (ch.sound === 'forced-on' && !on) return { ok: false, message: `${name} always makes sound — there is nothing to turn off.` };
      patch.syncAudio = on; done.push(`Synced sound ${on ? 'On' : 'Off'}`);
    }
    if (args.promptRewrite != null) {
      const v = String(args.promptRewrite);
      const pick = ch.promptRewrite.find(c => c.v === v);
      if (!ch.promptRewrite.length) return { ok: false, message: `${name} doesn't rewrite prompts — it is fed exactly what you wrote.` };
      if (!pick) return { ok: false, message: `${name}'s Prompt rewrite choices are ${ch.promptRewrite.map(c => c.label).join(' / ')}.` };
      patch.promptRewrite = pick.v; done.push(`Prompt rewrite ${pick.label}`);
    }
    if (args.promptStrength != null) {
      const v = Number(args.promptStrength);
      const r = ch.promptStrength;
      if (!r) return { ok: false, message: `${name} has no Prompt strength setting.` };
      if (!Number.isFinite(v) || v < r.min || v > r.max) return { ok: false, message: `${name}'s Prompt strength goes from ${r.min} to ${r.max} (maker default ${r.def}).` };
      patch.promptStrength = v; done.push(`Prompt strength ${v}`);
    }
    // AD-DOOR-1: greyed rows refuse with the panel's own `why=` words (greyedRowWhy, shared with SegmentSettings).
    const why = greyedRowWhy(ch.plainName || (ch.model?.name ?? 'This shot\'s model'));
    if (args.cameraMove != null) {
      const v = String(args.cameraMove).trim();
      const pick = CAMERA_MOVES.find(([k, label]) => (k || 'none') === v || label.toLowerCase() === v.toLowerCase());
      if (!ch.camera) return { ok: false, message: `${why.cameraMove}. Nothing changed.` };
      if (!pick) return { ok: false, message: `The camera moves are ${CAMERA_MOVES.map(([k, l]) => `${l} (${k || 'none'})`).join(', ')}.` };
      patch.cameraMotion = pick[0] || undefined; done.push(`Camera move ${pick[1]}`);
    }
    if (args.enhancePrompt != null) {
      if (args.enhancePrompt !== 'on' && args.enhancePrompt !== 'off' && typeof args.enhancePrompt !== 'boolean') return { ok: false, message: 'enhancePrompt must be on or off.' };
      const on = args.enhancePrompt === 'on' || args.enhancePrompt === true;
      patch.enhancePrompt = on; done.push(`Enhance prompt ${on ? 'On' : 'Off'}`);
    }
    if (args.negativePrompt != null) {
      if (typeof args.negativePrompt !== 'string') return { ok: false, message: 'negativePrompt must be text.' };
      if (!ch.negativePrompt) return { ok: false, message: `${why.negativePrompt}. Nothing changed.` };
      patch.negativePrompt = args.negativePrompt || undefined;
      done.push(args.negativePrompt ? `Avoid “${args.negativePrompt}”` : 'Avoid cleared');
    }
    if (args.seed != null) {
      const raw = String(args.seed).trim();
      if (!ch.seed) return { ok: false, message: `${why.seed}. Nothing changed.` };
      if (raw !== 'none' && raw !== '' && !/^\d+$/.test(raw)) return { ok: false, message: 'A seed is a whole number (or "none" to clear it).' };
      patch.seed = raw === 'none' || raw === '' ? undefined : raw;
      done.push(patch.seed ? `Seed ${patch.seed}` : 'Seed cleared');
    }
    if (args.referencePictures != null) {
      if (!ch.refs) return { ok: false, message: `${why.referencePictures}. Nothing changed.` };
      const said = (Array.isArray(args.referencePictures) ? args.referencePictures.map(String) : String(args.referencePictures).split(/[,\s]+/)).map((s) => s.trim()).filter(Boolean);
      if (said.length === 1 && said[0] === 'none') { patch.refKeys = undefined; done.push('References cleared'); }
      else {
        if (!said.length) return { ok: false, message: 'Which pictures? Give Bin picture ids (listBin), or "none" to clear.' };
        const { useProjectStore } = await import('@/stores/project-store');
        const { binAssetKind } = await import('@/lib/bin-store');   // bin-labels: the FILE's kind (fileKind → key), never type
        const bin = useProjectStore.getState().project?.binAssets ?? [];
        const keys: string[] = [];
        for (const id of said) {
          const a = bin.find((b) => b.id === id);
          if (!a) return { ok: false, message: `There is no Bin item ${id}. Nothing changed.` };
          if (!a.mediaKey || binAssetKind(a) !== 'still') return { ok: false, message: `Bin item “${a.label ?? id}” isn't a saved picture — references are pictures. Nothing changed.` };
          keys.push(a.mediaKey);
        }
        // The SAME append as the row's "+ Add pictures" (refKeys: [...seg.refKeys, ...picked mediaKeys]).
        patch.refKeys = [...(seg.refKeys ?? []), ...keys.filter((k) => !(seg.refKeys ?? []).includes(k))];
        done.push(`References ${patch.refKeys.length} pictures`);
      }
    }
    // LTX-15: the card's Style LoRA slot write (setShotStyleLora), before anything else is written.
    const lora = await applyStyleLoraArgs(segmentId, args, name);
    if (lora && !lora.ok) return { ok: false, message: lora.error };
    if (lora?.ok) done.push(lora.name ? `Style LoRA ${lora.name} at ${lora.strength}${lora.line ? ` (${lora.line})` : ''}` : lora.styleLora === 'none' ? 'Style LoRA: none' : 'Style LoRA back to the project default (none set)');
    if (Object.keys(patch).length) useSegments.getState().update(segmentId, patch);

    if (args.take != null) {
      const n = Number(args.take);
      const clipId = seg.clipId;
      if (!clipId) return { ok: false, message: 'This shot is not made yet, so it has no takes.' };
      const sw = getTakeSwitcher();
      if (!sw) return { ok: false, message: 'Muybridge is not open, so I can\'t switch takes. Open Muybridge first (openSection muybridge).' };
      const r = sw(clipId, n - 1);
      if (!r.ok) return { ok: false, message: r.error };
      done.push(`${r.label ?? `Take ${r.take}`} (of ${r.of})`); // take-label: the same words as the take list
    }

    const now = useSegments.getState().segments.find((s) => s.id === segmentId)!;
    const rw = ch.promptRewrite.find(c => c.v === (now.promptRewrite ?? ch.promptRewriteDefault));
    const state = {
      model: name,
      sound: ch.sound === 'forced-on' ? 'On (always)' : ch.sound === 'none' ? 'none' : now.syncAudio === false ? 'Off' : 'On',
      promptRewrite: rw?.label ?? 'not offered',
      promptRewriteChoices: ch.promptRewrite.map(c => c.v),
      promptStrength: ch.promptStrength ? (now.promptStrength ?? `${ch.promptStrength.def} (maker default)`) : 'not offered',
      promptStrengthRange: ch.promptStrength ? [ch.promptStrength.min, ch.promptStrength.max] : null,
      // TOOLS-AD4: the size as the REAL pixels (never a "720p" label); the settings ride beside them.
      size: now.resolution
        ? await settingPixels(ch.model, now.resolution, now.aspect)
        : await (async () => { const d = ch.model && (await import('@/components/vpb/ltx/video-cell')).makerDefaultSize(ch.model.manifestId, ch.model.modelId); return d ? `maker default (${await settingPixels(ch.model, d, now.aspect)})` : 'maker default'; })(),
      sizesAllowed: ch.resolutions ? (await settingsAsPixels(ch.model, ch.resolutions, now.aspect)).sizes : null,
      // AD-DOOR-1: the other Properties rows, as the panel shows them ('not offered' = the row is greyed).
      cameraMove: ch.camera ? (CAMERA_MOVES.find(([k]) => k === (now.cameraMotion ?? ''))?.[1] ?? String(now.cameraMotion)) : 'not offered',
      enhancePrompt: now.enhancePrompt ? 'On' : 'Off',
      negativePrompt: ch.negativePrompt ? (now.negativePrompt ?? 'none') : 'not offered',
      seed: ch.seed ? (now.seed ?? 'none') : 'not offered',
      referencePictures: ch.refs ? (now.refKeys?.length ?? 0) : 'not offered',
      // the ONE resolver (lib/project-lora shotLora): the Bible name, the project default, or why it can't ride
      styleLora: await (async () => { const pk = (await import('@/components/vpb/ltx/segment-provider-pick')).effectivePick(now);
        const said = shotLoraWords(shotLora(now, useProjectStore.getState().project, pk));
        return said ?? (styleLoraEngineOk(pk) ? 'none' : 'not offered (LTX on your GPU only)'); })(),
    };
    return { ok: true, message: done.length ? `${done.join(', ')} on ${name}.` : `Shot settings for ${name}.`, data: state };
  },
};

/* ─── setTimelineOrder (t_40cabfd0) — GOLD = the timeline, the AD's door ───
   The gold cables on the canvas ARE the timeline's order (same data, both doors).
   Drawing one on the canvas calls `onSequenceChange`; this tool runs the SAME
   function through the handle (`getTimelineOrderSetter` → the panel's
   `applyTimelineOrder` → the pure `applyTimelineRequest` in muybridge-wiring.ts).
   NEVER an AD-only copy of the reorder — the canvas and the AD can never disagree
   about the cut. The panel owns `orderedShots`, so this only asks; if Muybridge
   isn't open the setter is null and we say so loudly.

   `shotIds` are the SHOT IDS from readTimeline (`s3-ab12`), never the 1-based
   numbers the shot list shows — identity by id, never array position. */
/* The play order (gold cables) is a list of STORYBOARD shots. Live bug 2026-10-25: this tool numbered
   the time-placed shots 0,1,2… and handed those numbers to a door that reads them as storyboard shot
   numbers — "the first shot on the timeline" moved storyboard Shot 1. Identity is now the storyboard
   shot's id (shotRowId, else the card id `shot-<n>`), and every name says "Storyboard Shot N". */
type PlayShot = { shotIndex: number; shotRowId?: string; shotLabel: string };
const playId = (p: PlayShot) => p.shotRowId ?? `shot-${p.shotIndex}`;
/** "Storyboard Shot 3" — the storyboard number (shotIndex + 1), plus a short description when the
 *  label is words rather than a number (live 2026-10-25: labels hold the shot's text). */
const playName = (p: PlayShot) => {
  // H-RUN-42: the board's own code ("Storyboard Shot 2C") — one name per thing, never a list number.
  const n = (p.shotRowId && storyboardShotName(p.shotRowId, useProjectStore.getState().project)) || `Storyboard Shot ${p.shotIndex + 1}`;
  const lab = (p.shotLabel ?? '').trim();
  if (!lab || lab === String(p.shotIndex + 1)) return n;
  return `${n} (“${lab.length > 40 ? lab.slice(0, 40).trimEnd() + '…' : lab}”)`;
};
function readPlayOrderNow(): { ok: true; order: PlayShot[] } | { ok: false; message: string } {
  const read = getPlayOrderReader();
  if (!read) return { ok: false, message: "Muybridge is not open, so I can't see the play order. Open Muybridge first (openSection muybridge), then ask again." };
  try { return { ok: true, order: read() }; } catch (e) { return { ok: false, message: `Couldn't read the play order: ${e instanceof Error ? e.message : String(e)}` }; }
}
const listPlay = (order: PlayShot[]) => order.map((p, i) => `${i + 1}. ${playName(p)} [${playId(p)}]`).join('\n');

export const readPlayOrder: ADTool = {
  key: 'readPlayOrder',
  reads: true, // a reading tool: shown on every page (AD-T2)
  area: 'muybridge',
  label: 'Read the play order (the gold cables)',
  description:
      'Look only. Lists the STORYBOARD shots in the order the gold cables play them, each with its id. ' +
      'Use this (not readTimeline) before setTimelineOrder. These are storyboard shots — NOT the shots placed ' +
      'on the timeline tracks by time (readTimeline). If the director says "Shot 1" and it is not clear which ' +
      'kind they mean, ASK before changing anything.',
  classification: 'reversible',
  params: [],
  run: async () => {
    const r = readPlayOrderNow();
    if (!r.ok) return { ok: false, message: r.message };
    if (!r.order.length) return { ok: true, message: 'The play order is empty — no storyboard shots are on it.' };
    return { ok: true, message: `Play order (${r.order.length} storyboard shots):\n${listPlay(r.order)}`, data: { order: r.order.map(playId) } };
  },
};

export const setTimelineOrder: ADTool = {
  key: 'setTimelineOrder',
  area: 'muybridge',
  label: 'Change the play order (the gold cables)',
  description:
      'Change the order the STORYBOARD shots play in — the SAME edit a gold cable drawn on the canvas makes. ' +
      'Modes: `put` (shotId = THE SHOT THAT MOVES; goesRightAfter = the shot it lands right after, which stays put), `off` (take a shot out of the play order — ask the director first), ' +
      '`move` (send a shot to a place, 1 = first). Ids come from readPlayOrder (NOT readTimeline: time-placed ' +
      'shots are a different list). Always name shots to the director as "Storyboard Shot N". If which shot ' +
      'they mean is unclear (storyboard shot or a shot on the timeline), ASK first. Ctrl+Z does NOT undo it — put the order back with this tool. No money.',
  classification: 'reversible',
  menu: { group: 'Direct', label: 'Reorder the timeline', starter: 'Put the shot ', icon: 'listOrdered', order: 4 },
  params: [
    { id: 'mode', type: 'enum', options: ['put', 'off', 'move'], required: true, description: 'put = THIS shot (shotId) moves to play right after another one (goesRightAfter) · off = take a shot out of the play order · move = send a shot to a place.' },
    { id: 'shotId', type: 'string', description: 'THIS shot — the one that MOVES (put/off/move). An id from readPlayOrder. "Put Shot 3 after Shot 1" → shotId = Shot 3.' },
    { id: 'goesRightAfter', type: 'string', description: 'For put only: the shot THIS shot goes right after. It stays where it is. "Put Shot 3 after Shot 1" → goesRightAfter = Shot 1.' },
    { id: 'position', type: 'number', description: 'For move: where it goes, 1 = first.' },
  ],
  run: async (args) => {
    const setOrder = getTimelineOrderSetter();
    const now = readPlayOrderNow();
    if (!setOrder || !now.ok) return { ok: false, message: now.ok ? "Muybridge is not open. Open Muybridge first (openSection muybridge), then ask again." : now.message };
    const order = now.order;
    if (!order.length) return { ok: false, message: 'The play order is empty — there are no storyboard shots to order.' };
    const find = (id: string) => order.find((p) => playId(p) === id || `shot-${p.shotIndex}` === id);
    const unknown = (id: string) => ({ ok: false as const, message: `"${id}" is not a storyboard shot in the play order. The order now:\n${listPlay(order)}` });
    const after = (res: { order: unknown[] }) => (res.order as { shotIndex: number }[]).map((x) => x.shotIndex);
    const nameAt = (idx: number[]) => idx.map((n, i) => { const p = order.find((q) => q.shotIndex === n); return `${i + 1}. ${p ? playName(p) : `shot ${n}`}`; }).join('\n');

    const mode = String(args.mode ?? '');
    const shotId = String(args.shotId ?? '').trim();
    if (mode === 'put') {
      // Live 2026-10-25: the old pair (shotId = "A", afterShotId = "B plays after A") read backwards —
      // the AD's first move landed the wrong way round. The old name is refused, never guessed.
      if (args.afterShotId != null) return { ok: false, message: 'afterShotId is gone (it read backwards). Use shotId = the shot that MOVES, goesRightAfter = the shot it lands right after. Nothing changed.' };
      const anchorId = String(args.goesRightAfter ?? '').trim();
      if (!shotId || !anchorId) return { ok: false, message: 'Give both shots: shotId (the shot that moves) and goesRightAfter (the shot it lands right after). Nothing changed.' };
      const mover = find(shotId), anchor = find(anchorId);
      if (!mover) return unknown(shotId);
      if (!anchor) return unknown(anchorId);
      // The door's vocabulary: a gold cable from → to = "to plays right after from".
      const res = setOrder({ mode: 'putAfter', from: anchor.shotIndex, to: mover.shotIndex });
      if (!res.ok) return { ok: false, message: res.reason ?? 'That change did nothing.' };
      // Change check (AD truth): read the order the door now holds and confirm the move landed
      // exactly as asked — never report success from having asked.
      const check = readPlayOrderNow();
      const idx = check.ok ? check.order.map((p) => p.shotIndex) : after(res);
      const landed = idx[idx.indexOf(anchor.shotIndex) + 1] === mover.shotIndex;
      if (!landed) return { ok: false, message: `I asked for ${playName(mover)} to play right after ${playName(anchor)}, but the order now reads differently. Play order now:\n${nameAt(idx)}`, data: { order: idx } };
      return { ok: true, message: `Moved ${playName(mover)}: it now plays right after ${playName(anchor)} (checked). Play order now:\n${nameAt(idx)}`, data: { order: idx } };
    }
    if (mode === 'off') {
      if (!shotId) return { ok: false, message: 'Which storyboard shot comes out of the play order? Give its id from readPlayOrder.' };
      const p = find(shotId);
      if (!p) return unknown(shotId);
      const res = setOrder({ mode: 'takeOff', shot: p.shotIndex });
      if (!res.ok) return { ok: false, message: res.reason ?? 'That shot could not be taken out.' };
      return { ok: true, message: `${playName(p)} is out of the play order now; the rest close up.`, data: { order: after(res) } };
    }
    if (mode === 'move') {
      if (!shotId) return { ok: false, message: 'Which storyboard shot moves? Give its id from readPlayOrder.' };
      const p = find(shotId);
      if (!p) return unknown(shotId);
      const pos = Number(args.position);
      if (!Number.isFinite(pos)) return { ok: false, message: 'Where does it go? Give position (1 = first).' };
      const fromIndex = order.indexOf(p);
      const toIndex = Math.max(0, Math.min(Math.round(pos) - 1, order.length - 1));
      const res = setOrder({ mode: 'move', fromIndex, toIndex });
      if (!res.ok) return { ok: false, message: res.reason ?? 'That move did nothing.' };
      const idx = after(res);
      return { ok: true, message: `${playName(p)} is now number ${idx.indexOf(p.shotIndex) + 1} of ${idx.length} in the play order.`, data: { order: idx } };
    }
    return { ok: false, message: 'mode must be put, off or move.' };
  },
};

/* ─── connectNodes (t_f326192d, 2026-10-25) — cable two cards, the SAME rule the canvas uses ───
   ONE ACTION, TWO DOORS: this tool and the user's own drag both land on
   `resolveConnectionMeaning` (`components/vpb/muybridge-connect.ts`). The MEANING of a cable
   comes from WHAT is connected, never from which dot was hit:
     · picture → shot = a BLUE picture cable (the shot's next free role is filled in order)
     · sound   → shot = a GREEN sound cable
     · shot    → shot = the GOLD timeline cable (the target now comes right after the source)
     · prompt  → shot = a prompt cable
     · Story Bible card / Coverage camera → shot or Edit card = the entry goes along as an @mention (Job 4,
       canvas-cables planCable — the SAME writer the hand's drag runs; `cameraId` names the camera when several)
     · anything else = REFUSED with a short plain sentence, never a silent drop.
   Both endpoints are CANVAS NODE ids (read them from the canvas, never guess):
   a shot's card is `segment-<segmentId>`; a picture/import card is its own node id. */
export const connectNodes: ADTool = {
  key: 'connectNodes',
  area: 'muybridge',
  label: 'Cable two cards together',
  description:
    'Connect two cards on the Muybridge canvas with a cable — exactly like dragging one onto the other. ' +
    'The meaning is decided by WHAT the two cards are, not by which dot you aim at: a picture card onto a shot ' +
    'becomes a picture (blue) input, a sound card onto a shot becomes its sound (green), a shot onto a shot ' +
    'becomes the timeline order (gold — the target is placed right after the source), a prompt card onto a shot ' +
    'feeds its words, a Story Bible card (bible-…) or a Coverage & Blocking camera onto a shot or an Edit card sends that ' +
    'entry along as an @mention (a camera brings its framing, who it sees and the place; give cameraId when the Coverage card ' +
    'has several cameras). A cable that makes no sense is refused with a short reason. Give both endpoints as the ' +
    'CANVAS node ids: a shot card is "segment-<segmentId>" and a picture/import card is its own node id (read the ' +
    "canvas first to get them). Nothing is made, nothing is spent.",
  classification: 'reversible',
  params: [
    { id: 'sourceNodeId', type: 'string', required: true, description: 'The card the cable starts from (its canvas node id, e.g. segment-<id>).' },
    { id: 'targetNodeId', type: 'string', required: true, description: 'The card the cable lands on (its canvas node id, e.g. segment-<id>).' },
    { id: 'cameraId', type: 'string', required: false, description: 'Coverage & Blocking source only: which camera — its id, name ("Camera 2") or number ("2"). Not needed when the card has one camera.' },
  ],
  run: (args) => {
    const sourceNodeId = String(args.sourceNodeId ?? '').trim();
    const targetNodeId = String(args.targetNodeId ?? '').trim();
    if (!sourceNodeId || !targetNodeId) {
      return { ok: false, message: 'Name both cards: sourceNodeId and targetNodeId (read the canvas for the node ids).' };
    }
    const connect = getCanvasConnector();
    if (!connect) {
      return { ok: false, message: 'Muybridge is not open, so I can’t cable the cards. Open Muybridge first (openSection muybridge), then ask again.' };
    }
    let res;
    const camera = String(args.cameraId ?? '').trim();
    try { res = camera ? connect(sourceNodeId, targetNodeId, { camera }) : connect(sourceNodeId, targetNodeId); } catch (e) {
      return { ok: false, message: `Couldn’t cable those cards: ${e instanceof Error ? e.message : String(e)}` };
    }
    return res.ok
      ? { ok: true, message: res.message, data: { sourceNodeId, targetNodeId, meaning: res.meaning, ...(res.edgeId ? { edgeId: res.edgeId } : {}) } }
      : { ok: false, message: res.message };
  },
};

/* ─── disconnectNodes (2026-10-25) — the SAME cut as the user's Shift/Alt-click on a cable ───
   ONE ACTION, TWO DOORS: `getCanvasDisconnector()` hands the cable to the canvas's own
   handleEdgesChange (muybridge-disconnect.ts). A GOLD cut asks "Take shot B off the timeline?"
   inside that path with StoryTown's own box, so this tool has NO `destroys` of its own (a second,
   guessed question would double-ask). TRAP: ok only when the door re-read the canvas and the cable
   is gone — a "No" or a cut that didn't stick is a fail, never "I cut it". */
export const disconnectNodes: ADTool = {
  key: 'disconnectNodes',
  area: 'muybridge',
  label: 'Cut a cable between two cards',
  description:
    'Cut the cable between two cards on the Muybridge canvas — exactly like Shift/Alt-clicking it. Give both CANVAS ' +
    'node ids (same as connectNodes: a shot card is "segment-<segmentId>"; read the canvas first). A picture or prompt ' +
    'cable just comes off. A green sound cable also un-links that sound from the shot. A GOLD cable takes the shot off ' +
    'the timeline, so the app asks the director first with its own box — never ask in words as well, never answer for ' +
    'them; if they say no, nothing is cut. Ctrl+Z puts a picture or prompt cable back; it does NOT undo a green cut (the cable ' +
    'comes back but the shot stays un-linked — connect it again) or a GOLD cut (put the shot back with setTimelineOrder). Nothing is made or spent.',
  classification: 'reversible',
  params: [
    { id: 'sourceNodeId', type: 'string', required: true, description: 'Canvas node id the cable comes FROM.' },
    { id: 'targetNodeId', type: 'string', required: true, description: 'Canvas node id the cable goes INTO.' },
  ],
  run: async (args) => {
    const a = String(args.sourceNodeId ?? '').trim(), b = String(args.targetNodeId ?? '').trim();
    if (!a || !b) return { ok: false, message: 'Name both cards (sourceNodeId and targetNodeId — read the canvas for the node ids).' };
    const cut = getCanvasDisconnector();
    if (!cut) return { ok: false, message: 'Muybridge is not open, so I can’t cut a cable. Open Muybridge first (openSection muybridge), then ask again.' };
    try {
      const res = await cut(a, b);
      // H-RT-28: a cable into a shot card names that shot — its own slot (first frame) is the asked change; its kind stays (pinned by the cut path).
      const segmentId = b.startsWith('segment-') ? b.slice('segment-'.length) : undefined;
      return res.ok ? { ok: true, message: res.message, data: { meaning: res.meaning, ...(segmentId ? { segmentId } : {}) } } : { ok: false, message: res.message };
    } catch (e) {
      return { ok: false, message: `Couldn’t cut that cable: ${e instanceof Error ? e.message : String(e)}` };
    }
  },
};

/* ─── sendShotsToTimeline (2026-10-25) — the SAME door the shot card menu + canvas button use ───
   ONE ACTION, TWO DOORS: `getShotTimelineSender()` (body in MuybridgeCanvasBridge →
   send-to-timeline-door). This tool never plans or writes clips itself. Overwrite asks inside the
   door with StoryTown's own box and the EXACT cover count ("This will cover N clips (X s)"), so this
   tool has no `destroys` of its own — a second, guessed question would double-ask.
   TRAP: success is the door's {ok:true, placed} — never "I asked it to". An empty `placed` is a fail. */
/** H9 (Klotho 2026-11-17): a Storyboard shot named by its row id ("sr-…", the canvas's "shotrow-…") or its board code
 *  ("1A", "Shot 1A", "Storyboard Shot 1A" — storyboardShotName, the code the board shows). null = not a storyboard shot. */
export function storyboardRowOf(ref: string, p: { scenes: readonly import('@/lib/schema').Scene[]; shotRows: readonly import('@/lib/schema').ShotRow[] } | null | undefined): import('@/lib/schema').ShotRow | null {
  if (!p) return null;
  const id = ref.startsWith('shotrow-') ? ref.slice('shotrow-'.length) : ref;
  const byId = p.shotRows.find((r) => r.id === id);
  if (byId) return byId;
  const code = ref.replace(/^\s*(storyboard\s+)?shot\s+/i, '').trim().toUpperCase();
  if (!/^\d+[A-Z]+$/.test(code)) return null;
  return p.shotRows.find((r) => storyboardShotName(r.id, p) === `Storyboard Shot ${code}`) ?? null;
}

/** H9: the end of the open cut (last clip or shot box), where storyboard shots are placed in order. */
function cutEnd(): number {
  const snap = getMuybridgeReader()?.();
  return Math.max(0, ...(snap?.clips ?? []).map((c) => c.end), ...(snap?.segments ?? []).map((x) => x.end));
}

export const sendShotsToTimeline: ADTool = {
  key: 'sendShotsToTimeline',
  area: 'muybridge',
  label: 'Send shots to the timeline',
  description:
    'Put Muybridge shots onto the timeline as real clips — exactly what the shot card\'s right-click "Send to timeline" ' +
    'and the canvas button do. Each shot lands as its video, or its wired picture if it has no video yet. Give shot ids ' +
    '(segments[].id from readTimeline). mode: "end" (after the last clip, the default — nothing is covered), "insert" ' +
    '(at the playhead, pushes later clips right), "overwrite" (at the playhead, covers what is there — the app asks the ' +
    'director first with the exact clips it would cover; never ask in words as well, never answer for them). If any shot ' +
    'has nothing to send, NOTHING is sent and the reason names it. The whole send is ONE Ctrl+Z. Nothing is made or spent. ' +
    'A STORYBOARD shot that is not on the Muybridge board yet (by its code "1A" or id, or `scene` = all of its shots in board ' +
    'order) is put there first as a Muybridge shot linked to it — its picture as the first frame, or no picture yet — the same ' +
    'as makeSegment with pictureShotId. Send ONLY the shots the director named: never add other shots (addShot) around it.',
  classification: 'reversible',
  params: [
    { id: 'shotIds', type: 'string', required: false, description: 'Comma-separated shots to send, in the order they should play: Muybridge shot ids (readTimeline segments[].id), a storyboard card on the canvas by its card id ("shot-7"), or a Storyboard shot by its id or code ("3B"). Give this or `scene`.' },
    { id: 'scene', type: 'string', required: false, description: 'A scene (number or id): every Storyboard shot of it, in board order.' },
    { id: 'mode', type: 'enum', options: ['end', 'insert', 'overwrite'], required: false, description: 'Where they land. Default "end".' },
  ],
  // leftovers-ad 1 (live 2026-11-26: the AD sent `shots` and was refused): the obvious synonyms are read as shotIds, said back.
  argAliases: { shots: 'shotIds', shot: 'shotIds', shotId: 'shotIds' },
  run: async (args) => {
    // leftovers-ad 1 (owner 2026-10-29: go to the page where the thing lives first): Muybridge closed → the SAME
    // navigator + wait as every make door (openMuybridgeForRun), never "Muybridge is not open" first.
    const opened = await openMuybridgeForRun(() => !!(getShotTimelineSender() || getSegmentAdder()));
    if (opened) return { ok: false, message: opened.replace('Nothing was made or spent', 'Nothing was sent') };
    const raw = (Array.isArray(args.shotIds) ? args.shotIds : String(args.shotIds ?? '').split(',')).map((x) => String(x).trim()).filter(Boolean);
    const { useProjectStore } = await import('@/stores/project-store');
    const project = useProjectStore.getState().project;
    // H9: `scene` = all its Storyboard shots, in board order (by id).
    if (args.scene != null && String(args.scene).trim()) {
      const { sceneIdOf } = await import('./ad-coverage-tools');
      let sid: string;
      try { sid = project?.scenes.some((x) => x.id === String(args.scene)) ? String(args.scene) : await sceneIdOf(args.scene); } catch (e) { return { ok: false, message: e instanceof Error ? e.message : String(e) }; }
      const rows = (project?.shotRows ?? []).filter((r) => r.sceneId === sid).sort((a, b) => a.order - b.order);
      if (!rows.length) return { ok: false, message: `Scene ${String(args.scene)} has no Storyboard shots — nothing sent.` };
      raw.push(...rows.map((r) => r.id));
    }
    // H-RT-9: a storyboard shot code ("3B") names the canvas card that carries it (data.shotCode) — by its card id.
    const cards = getCanvasCardDoors()?.list?.().nodes ?? [];
    const byCode = (x: string) => {
      const hit = cards.filter((n) => typeof n.data?.shotCode === 'string' && String(n.data.shotCode).trim().toUpperCase() === x.toUpperCase());
      return hit.length === 1 ? hit[0].id : x;
    };
    if (!raw.length) return { ok: false, message: 'Name the shots to send (shotIds from readTimeline, a Storyboard shot code like "1A", or a scene).' };
    // H9 (Klotho 2026-11-17): a Storyboard shot that is NOT on the Muybridge board (no shot linked to it, no picture card)
    // was refused "no longer on the canvas" (it never was). It is put on the board FIRST, by the SAME placeNewShot the
    // makeSegment / addShot pictureShotId path uses (linked by shotRowId; its picture as the first frame, or none yet).
    const { storyboardCardToSend } = await import('@/components/vpb/ltx/send-to-timeline-door');
    const { getStoryboardPictures } = await import('@/components/vpb/ltx/muybridge-handle');
    const { useSegments } = await import('@/stores/segment-store');
    const segsNow = useSegments.getState().segments;
    const pictures = getStoryboardPictures()?.pictures ?? [];
    const toSend: string[] = [];
    const toPlace: import('@/lib/schema').ShotRow[] = [];
    const notes: string[] = [];
    const unknown: string[] = [];
    const already: string[] = [];
    const alreadyRows: string[] = []; // model-names-1 C: the read-back checks each is still on the board (by shotRowId)
    const clock = (t: number) => { const s = Math.round(t); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
    const rowName = (id: string) => (storyboardShotName(id, project) ?? 'A Storyboard shot').replace(/^Storyboard /, '');
    // G2 (KR3-6): a Storyboard shot — by its code, row id or "shotrow-" id — is ONE thing: it goes through placeNewShot
    // (picture or not), never a still clip of its picture card dropped on top of the board. Only a canvas CARD id
    // ("shot-7", H-RT-9) still sends that card's picture through the door.
    for (const x of raw) {
      const id = byCode(x);
      if (segsNow.some((sg) => sg.id === id)) { toSend.push(id); continue; }
      const row = storyboardRowOf(x, project) ?? storyboardRowOf(id, project);
      if (!row) {
        if (!storyboardCardToSend(id, pictures, project?.shotRows ?? [])) unknown.push(x);
        toSend.push(id); continue; // a picture card with no Storyboard row sends its picture; an unknown is refused by the door
      }
      if (toPlace.some((r) => r.id === row.id)) continue;
      // ad-lookup-1: THE lookup (every linked shot is named, never just the first one found).
      const linked = resolveTarget('muybridge-shot', row.id, { project, segments: segsNow });
      // Never added twice: a Storyboard shot already linked on the board stays where it is.
      if (linked.status === 'none') toPlace.push(row);
      else {
        // leftovers-fix C: where it already sits, for the all-already-there answer below ("at 0:00–0:05").
        const ids = linked.status === 'one' ? [linked.target.id] : linked.choices.map((c) => c.id);
        const at = segsNow.filter((sg) => ids.includes(sg.id)).map((sg) => `${clock(sg.start)}–${clock(sg.start + sg.duration)}`);
        already.push(`${rowName(row.id)} is already on the timeline${at.length ? ` at ${at.join(' and ')}` : ''} — nothing added.`);
        alreadyRows.push(row.id);
        notes.push(`${rowName(row.id)} is already on the Muybridge board as ${linked.status === 'one' ? linked.target.plainName : linked.choices.map((c) => c.plainName).join(' and ')} — not added twice.`);
      }
    }
    // Nothing is put on the board when the same send names something that is no shot at all.
    if (unknown.length && toPlace.length) return { ok: false, message: `There is no Muybridge shot or Storyboard shot "${unknown[0]}" — nothing sent. readTimeline lists the Muybridge shots, readProject the Storyboard shots.` };
    const m = String(args.mode ?? 'end').trim();
    const mode = (m === 'insert' || m === 'overwrite' ? m : 'end') as 'end' | 'insert' | 'overwrite';
    // Muybridge shots / loose picture cards go through the door FIRST, so the Storyboard shots placed below start after
    // every clip it laid (cutEnd) — the door's 'end' only knows V1's clips, never the shot boxes (KR3-6 overlap).
    let res: Extract<import('@/components/vpb/ltx/send-to-timeline-door').SendShotsResult, { ok: true }> | null = null;
    if (toSend.length) {
      const send = getShotTimelineSender();
      if (!send) return { ok: false, message: 'Muybridge is not open, so I can’t send shots to the timeline. Open Muybridge first (openSection muybridge), then ask again.' };
      let sent;
      try { sent = await send(toSend, mode); } catch (e) {
        return { ok: false, message: `Couldn’t send those shots: ${e instanceof Error ? e.message : String(e)}` };
      }
      if (!sent.ok) return { ok: false, message: notes.length ? `${notes.join(' ')} ${sent.reason}` : sent.reason };
      res = sent;
      if (!res.placed.length) return { ok: false, message: 'The timeline did not take any clip — nothing was sent.' };
    }
    const placedWords: string[] = [];
    const placedShots: Array<{ segmentId: string; rowId: string }> = [];
    let at = toPlace.length ? cutEnd() : 0;
    // KR3-7: one length line for the whole send (a real change only), never one Bell line per shot.
    const { holdLengthNotices } = await import('@/stores/segment-store');
    const release = holdLengthNotices();
    let lengthLine = '';
    try {
    for (const row of toPlace) {
      const hasPic = !!row.media?.imageRef;
      const duration = row.durationSeconds > 0 ? row.durationSeconds : 3;
      const placed = await placeNewShot({ start: at, duration, prompt: row.action ?? '', pictureShotId: row.id, ...(hasPic ? { job: 'image-to-video' } : {}) }, { empty: true }); // VIDEO-J2: no Start from invented
      if (!placed.ok) {
        return { ok: false, message: `${placedWords.length ? `${placedWords.join(' ')} Then ` : ''}${rowName(row.id)} isn't on the Muybridge board and could not be put there: ${placed.message}` };
      }
      const seg = useSegments.getState().segments.find((sg) => sg.id === placed.segmentId);
      if (!seg || seg.shotRowId !== row.id) return { ok: false, message: `${rowName(row.id)} was reported placed, but no Muybridge shot linked to it is there (checked) — nothing more was sent.` };
      placedWords.push(`${rowName(row.id)} isn't on the Muybridge board yet — sent it now: ${shotName(seg.id, useSegments.getState().segments)} at ${seg.start.toFixed(1)}–${(seg.start + seg.duration).toFixed(1)} s, ${placed.firstKey ? 'its picture as the first frame' : 'no picture yet'}.`);
      placedShots.push({ segmentId: seg.id, rowId: row.id });
      at = seg.start + seg.duration;
    }
    } finally { lengthLine = release(); }
    const head = [...placedWords, ...notes, ...(lengthLine ? [`Length: ${lengthLine}`] : [])].join(' ');
    if (!res) {
      if (placedWords.length) return { ok: true, message: `${head} Nothing was made or spent.`, data: { placedShots } };
      // leftovers-fix C (live 2026-11-26: 1A already on the board → a FAILED step + two failure lines under a true reply):
      // every asked shot already sits there and nothing else failed = the job is already done — a no-op success.
      if (already.length) return { ok: true, message: `${already.join(' ')} Nothing was made or spent.`, data: { placedShots: [], alreadyThere: already.length, alreadyRows } };
      return { ok: false, message: head || 'Nothing to send.' };
    }
    const coveredSec = Math.round(res.covered.reduce((a, c) => a + c.seconds, 0) * 10) / 10;
    // H-RT-9 round 2 (live 2026-11-13: 3B placed, then "No card for 3B is on the canvas"): a storyboard card is named
    // from the SAME lookup the send used (storyboardCardToSend over the live canvas list) — it IS on the canvas.
    const segIds = new Set(useSegments.getState().segments.map((s) => s.id));
    const where = (shotId: string): string => {
      if (segIds.has(shotId)) return `shot id ${shotId}`;
      const card = storyboardCardToSend(shotId, getStoryboardPictures()?.pictures ?? [], useProjectStore.getState().project?.shotRows ?? []);
      return card ? `its storyboard card ${card.cardId}, which IS on the canvas — sent as its picture` : `shot id ${shotId}`;
    };
    return {
      ok: true,
      // The REAL times from the planner (never let the model guess a range): "Shot 6 at 6–9 s".
      message: (head ? `${head} ` : '') + `${res.placed.length} clip${res.placed.length === 1 ? '' : 's'} on the timeline (${mode})` + (res.covered.length ? `, covering ${res.covered.length} clip${res.covered.length === 1 ? '' : 's'} (${coveredSec} s)` : '') +
        `: ${res.placed.map((p) => `${p.label || 'shot'} (${where(p.shotId)}) at ${Math.round(p.start * 100) / 100}–${Math.round(p.end * 100) / 100} s`).join(', ')}. One Ctrl+Z takes it back.`,
      data: { mode, placed: res.placed, covered: res.covered, ...(placedShots.length ? { placedShots } : {}) },
    };
  },
};

/* ─── SOUND ON THE CANVAS (owner spec: sound-cards.md, 2026-10-25) ──────────────────────────
   ONE ACTION, MULTIPLE DOORS. The clip menu's "Send to Canvas", the Bin's, and this AD tool all
   end up in the SAME door (`sendSoundClip` / `soundToTimeline` in muybridge-handle), so the
   director and the user's hand can never disagree about what a sound card is. */

export const sendSoundToCanvas: ADTool = {
    key: 'sendSoundToCanvas',
    area: 'sound',
    label: 'Send a sound to the canvas',
    description:
        'Put a sound on the Muybridge canvas as a green SOUND CARD — the SAME thing the timeline ' +
        "clip's right-click \"Send to Canvas\" does. Give a CLIP id from readTimeline (a sound clip, " +
        'or a razor-cut piece): the card points at the SAME media with the SAME in/out (no copy) ' +
        'and remembers the clip BY ID, showing "from timeline · 0:12". Wire the card into a shot to ' +
        'use the sound. Reversible; the card is one undo step. Returns the new card\'s id. ONLY when the director asks for ' +
        'a sound card — never as a step for another tool (lipsync takes any sound by its clip / Bin / card id; H-RUN-94).',
    classification: 'reversible',
    params: [
        { id: 'clipId', type: 'string', required: true, description: 'The sound clip id from readTimeline.' },
    ],
    run: async (args) => {
        const clipId = String(args.clipId ?? '').trim();
        if (!clipId) return { ok: false, message: 'Which sound? Give its clip id (readTimeline lists them).' };
        const { getSoundClipSender } = await import('@/components/vpb/ltx/muybridge-handle');
        const send = getSoundClipSender();
        if (!send) return { ok: false, message: 'Muybridge isn\'t open, so there is no canvas to send the sound to. Open it first (openSection muybridge).' };
        const r = send(clipId);
        if (!r.ok) return { ok: false, message: r.error };
        return { ok: true, message: `Sent that sound to the canvas as a green sound card (card ${r.nodeId}). Wire it into a shot to use it.`, data: { nodeId: r.nodeId } };
    },
};

export const bringSoundToTimeline: ADTool = {
    key: 'bringSoundToTimeline',
    area: 'sound',
    label: 'Bring a sound card back to the timeline',
    description:
        'Take a green sound card from the canvas back to the timeline — the SAME choice the card\'s ' +
        'menu offers. DEFAULT: "add on a new track" — the same start time on a NEW sound track (so ' +
        'you can layer and mix); warning if it runs into a neighbouring clip. Pass action=\'replace\' ' +
        'ONLY when the user explicitly asks to swap the timeline version: then the old clip is ' +
        'replaced (its media stays in the Bin); it takes TWO Ctrl+Z to undo (new sound off, then the old clip back). NEVER replace unless asked. ' +
        'Give the sound card NODE id (the card id on the canvas).',
    classification: 'reversible',
    params: [
        { id: 'nodeId', type: 'string', required: true, description: 'The sound card\'s node id on the canvas.' },
        { id: 'action', type: 'enum', options: ['add-new-track', 'replace'], description: "Default 'add-new-track' (same start, a new sound track). 'replace' only when the user explicitly asks to swap the timeline version." },
    ],
    // Honesty #7 (guard test ad-delete-asks-guard): 'replace' takes the director's clip OFF the timeline → ask first.
    // 'add-new-track' destroys nothing → no ask (null).
    destroys: (args) => (args.action === 'replace'
        ? 'Replace the sound on the timeline with this sound card? The old clip comes off the timeline (it stays in the Bin). Two Ctrl+Z bring it back (the first takes the new sound off, the second puts the old clip back).'
        : null),
    run: async (args) => {
        const nodeId = String(args.nodeId ?? '').trim();
        if (!nodeId) return { ok: false, message: 'Which sound card? Give its node id.' };
        const action = args.action === 'replace' ? 'replace' : 'add-new-track';
        const { getSoundTimelinePlacer } = await import('@/components/vpb/ltx/muybridge-handle');
        const place = getSoundTimelinePlacer();
        if (!place) return { ok: false, message: 'Muybridge has no open timeline right now, so there is nowhere to place the sound. Open the timeline first.' };
        // Read the card's payload from the canvas graph through the reader the canvas exposes.
        const { readSoundCard } = await import('@/components/vpb/ltx/muybridge-handle');
        const payload = readSoundCard(nodeId);
        if (!payload) return { ok: false, message: `There is no sound card "${nodeId}" on the canvas.` };
        const r = place(payload, action);
        if (!r.ok) return { ok: false, message: r.error };
        const line = action === 'replace'
            ? 'Replaced the timeline version with this sound (two Ctrl+Z undo it: the first takes the new sound off, the second puts the old clip back).'
            : `Added "${payload.label}" on a NEW sound track at ${Math.floor((payload.sourceStart ?? 0) / 60)}:${String(Math.floor((payload.sourceStart ?? 0) % 60)).padStart(2, '0')}.`;
        return { ok: true, message: line + (r.warning ? ` ${r.warning}` : ''), data: { clipId: r.clipId } };
    },
};

/* ─── TOOL CARDS: Matte / Merge (TOOLS-D2, 2026-11-07) ─────────────────────────────────────
   ONE ACTION, TWO DOORS. `addToolCard` is the timeline clip's right-click Tools row: it calls
   the SAME `getToolCardAdder()` the menu calls (registered by the canvas, TOOLS-D1). `makeToolCard`
   is the card's own "Make it" button: it calls the SAME `runMatteCard` / `resumeMatteCard` /
   `runMergeCard` the card calls, with the CANVAS's own graph accessors (`getToolCardRunDeps()`,
   registered by the canvas). Never an AD-only copy of either. Matte is PAID (a fal job), so
   makeToolCard is costly → the normal ask-first gate, and its question names the engine + the
   grid's price (`doorTruth` + `doorPriceWords`, the same words listModels uses). A pending job is
   "still being made" — kept on the card, never resubmitted, never "failed". */

/* The canvas door `getToolCardRunDeps` is added to muybridge-handle by muybridgedev (TOOLS-D2 child
   card). Read through the module namespace so this file compiles before it lands; until then the
   tool says plainly that the canvas can't run cards for the AD yet (never a fake run). */
function toolCardRunDeps(): ToolCardRunDeps | null | 'no-door' {
    const get = (muybridgeHandle as unknown as { getToolCardRunDeps?: () => ToolCardRunDeps | null }).getToolCardRunDeps;
    return get ? get() : 'no-door';
}
const NO_CANVAS_CARDS = 'The Muybridge canvas isn\'t open, so there is no tool card to make. Open the canvas first (openSection muybridge), then ask again.';
const NO_RUN_DOOR = 'I can\'t press Make it on a tool card yet — the canvas doesn\'t hand me that button in this version. The card is on the canvas: press its Make it button yourself.';

/** TOOLS-AD3: which of the card's results (its v1, v2… list, by id) holds `mediaKey` — so the model can
 *  name it to sendToolCardToTimeline({resultId}). Read from the card itself, never guessed. */
function cardResultOf(deps: ToolCardRunDeps, cardId: string, mediaKey: string): { id?: string; line: string } {
    const results = (deps.getNodes().find((n) => n.id === cardId)?.data?.versions as Array<{ id: string; mediaKey: string }> | undefined) ?? [];
    const i = results.findIndex((v) => v.mediaKey === mediaKey);
    return i < 0 ? { line: '' } : { id: results[i].id, line: ` It is result v${i + 1} (resultId ${results[i].id}); sendToolCardToTimeline puts it on the timeline.` };
}

/** The PAID-RUN NEXT STEP every card-adding result says (live 2026-12-08 failure a: a reply that told the AD to ask first made
 *  the AD ask "go ahead?" in prose — no Go-ahead card, nothing the director could click). The ask is the APP's card. */
export const runItLine = (cardId: string) => ` When the director wants it made, call makeToolCard (cardId ${cardId}) — the app itself shows the Go-ahead card (engine, size, price) and nothing is spent until the director clicks it. Never ask "go ahead?" in words.`;

/** The shot (and its canvas card) a timeline clip belongs to — by id, {} when it is no shot's clip. */
async function shotOfClip(clipId: string): Promise<{ segmentId?: string; shotCardId?: string }> {
    const { useSegments } = await import('@/stores/segment-store');
    const seg = useSegments.getState().segments.find((x) => x.clipId === clipId);
    return seg ? { segmentId: seg.id, shotCardId: `segment-${seg.id}` } : {};
}

/** addToolCard kind 'change' — the clip menu's Change it row, through THE adder the menu calls (addChangeCardToClip). */
async function addChangeCard(args: Record<string, unknown>): Promise<ADToolResult> {
    const { changeRowFor } = await import('./ad-change-card');
    const row = await changeRowFor(args.row);
    if ('error' in row) return { ok: false, message: `No Change it card added: ${row.error}` };
    const clipId = String(args.clipId ?? '').trim();
    if (!clipId) return { ok: false, message: 'Which clip? Give its clip id (readTimeline lists them) — a Change it card changes a finished clip.' };
    const { addChangeCardToClip } = await import('@/components/vpb/ltx/StoryTownMenuItems');
    const r = addChangeCardToClip(row.tool, clipId);
    if (!r.ok) return { ok: false, message: `No ${row.card} card added: ${r.error}` };
    const deps = toolCardRunDeps();
    const node = deps && deps !== 'no-door' ? deps.getNodes().find((n) => n.id === r.cardId) : undefined;
    const cc = await import('./ad-change-card');
    // change-it-polish-3: + the take the card SENDS (a reused card keeps its wired take — live: Wan sent 1152×704, not Take 1)
    const src = node ? await cc.changeCardSourceLine(node, deps && deps !== 'no-door' ? deps.getEdges : undefined) : null;
    const shown = node ? `${await cc.changeCardShownWords(node)}${src ? ` · ${src}${r.reused ? ' (this card was already wired — setToolCard take re-wires it)' : ''}` : ''}` : `card ${r.cardId} (not read back yet — readToolCards shows it)`;
    return {
        ok: true,
        message: `${r.reused ? 'That clip already had' : 'Added'} a ${row.card} card (card ${r.cardId}) wired to clip ${clipId}${row.tool.preset ? `, opened with the ${row.tool.name} words` : ''}. It shows: ${shown}. Set it with setToolCard (cardId ${r.cardId}).${runItLine(r.cardId)}`,
        say: `${r.reused ? 'That clip already had' : 'Added'} a ${row.card} card on the Canvas, wired to that clip.`,
        // take-shape-fit-2: the shot card the cable comes from (and its shot) is part of placing the card — asked.
        data: { cardId: r.cardId, kind: 'change', card: row.card, clipId, reused: r.reused, ...(await shotOfClip(clipId)) },
    };
}

/** take-reuse (owner GO 2026-12-11): the take row's / Bin item's "↺ Reuse this recipe" — THE take-reuse `reuseTake`. */
export const reuseTakeRecipe: ADTool = {
    key: 'reuseTakeRecipe',
    area: 'muybridge',
    label: 'Reuse a take\'s recipe',
    description:
        '"↺ Reuse this recipe" for a VIDEO take — the SAME as the clip menu take row\'s button and the Bin item\'s: puts back ' +
        'what made that take onto the card that made it (a Change it card: the card, its model, prompt, settings and the take ' +
        'it changed) or onto its shot (a shot: its model, prompt and settings). NOTHING runs, no Go-ahead, nothing is spent — ' +
        'say exactly that; the director presses Make it (or you call makeToolCard / generateVideo after they ask). Give clipId + ' +
        'take (1-based, from readTimeline / listClipVersions), or binAssetId (listBin). A take with no saved recipe is refused in plain words.',
    classification: 'reversible',
    params: [
        { id: 'clipId', type: 'string', required: false, description: 'The clip id from readTimeline.' },
        { id: 'take', type: 'number', required: false, description: 'With clipId: the take number (1-based). Absent = the take the clip shows.' },
        { id: 'binAssetId', type: 'string', required: false, description: 'Instead of clipId: a VIDEO Bin item id from listBin.' },
    ],
    run: async (args) => {
        const clipId = String(args.clipId ?? '').trim() || undefined;
        const binId = String(args.binAssetId ?? '').trim();
        let key: string | undefined;
        if (binId) {
            const { readBinAssets } = await import('@/lib/bin-store');
            key = readBinAssets().find((a) => a.id === binId)?.mediaKey;
            if (!key) return { ok: false, message: `No Bin item ${binId} (listBin lists them).` };
        }
        if (!clipId && !key) return { ok: false, message: 'Which take? Give clipId (+ take) from readTimeline, or binAssetId from listBin.' };
        const take = Number(args.take);
        const { reuseTake } = await import('@/components/vpb/ltx/take-reuse');
        const r = await reuseTake({ ...(clipId ? { clipId } : {}), ...(Number.isFinite(take) && take > 0 ? { take } : {}), ...(key ? { key } : {}) });
        if (!r.ok) return { ok: false, message: `Nothing put back: ${r.error}` };
        return { ok: true, message: `Reuse this recipe: ${r.words} (card ${r.cardId}).`, say: `Done — I ${r.words}`, data: { cardId: r.cardId, put: r.put } };
    },
};

export const addToolCard: ADTool = {
    key: 'addToolCard',
    area: 'muybridge',
    label: 'Add a tool card to a clip',
    description:
        'Put a TOOL card on the Muybridge canvas, already wired to a clip — the SAME thing the timeline clip\'s ' +
        'right-click Tools menu does. kind \'matte\' = a Matte card (lifts the person/subject off the ' +
        'background: a paid video job, picked engine); kind \'merge\' = a Merge card (puts a foreground clip over a ' +
        'background, free, on this computer) with the clip wired as its foreground (its own controls — Mode, Opacity, ' +
        'Edge soften, Edge grow, Position, Scale — are set through makeToolCard settings); kind \'grade\' = a Grade card ' +
        '(colour a clip — an AI look is a paid video job, picked engine; its Exact lift/gamma/LUT colour tool is ' +
        'the card\'s own free button only, never set through this tool); kind \'refine\' = Refine Details ' +
        '(rebuild fine detail in a clip, paid); kind \'upscale\' = Upscale (make the clip a bigger frame, paid); ' +
        'kind \'decompress\' = Decompression (cleans up blocky compression marks, paid). Give a CLIP id from readTimeline, ' +
        'OR cardId = a loose VIDEO card on the canvas (an imported clip that is not a shot — the same as that card\'s + menu), ' +
        'OR unwired = true for a card with no cable yet (canvas right-click → Tools; nearCardId or x,y say where). ' +
        'MERGE OVER (a green-screen shot over a background): kind \'merge\' + matteCardId (a made Matte card) + background ' +
        '(the shot, e.g. "Shot 1J") — the SAME as the Matte card\'s "Merge over…" button: Foreground = the original clip, ' +
        'Matte = the grayscale matte, Background = that shot; then makeToolCard (free) and sendToolCardToTimeline (lands on ' +
        'the background shot as a new version). ' +
        'CHANGE IT: kind \'change\' + row = the clip menu\'s Change it row or the card\'s name (e.g. "Restyle", "Day to Night", ' +
        '"Edit Video", "VFX" — the change-it page lists them all) — the SAME card the menu lands, wired to the clip; then ' +
        'setToolCard (model, words, settings) and makeToolCard. ' +
        'Adds only (one undo step). Returns the new card id; then run it with makeToolCard.',
    classification: 'reversible', addsOnly: true, // ad-approval-loop: a NEW card beside the clip — free, Ctrl+Z, the clip untouched (same line: run map)
    params: [
        { id: 'kind', type: 'enum', options: [...TOOL_CARD_KINDS, 'change'], required: true, description: `One of: ${TOOL_CARD_KINDS.join(', ')}, change (a Change it card — give row).` },
        { id: 'row', type: 'string', required: false, description: 'kind "change": the Change it row (e.g. "Day to Night", "Restyle") or the card\'s name (e.g. "Edit Video", "VFX").' },
        { id: 'clipId', type: 'string', required: false, description: 'The clip id from readTimeline (a shot\'s clip).' },
        { id: 'cardId', type: 'string', required: false, description: 'Instead of clipId: a loose video card id on the canvas.' },
        { id: 'unwired', type: 'boolean', required: false, description: 'true = an unwired card on the canvas (the canvas right-click Tools menu), no clip.' },
        { id: 'matteCardId', type: 'string', required: false, description: 'kind "merge" only — MERGE OVER: a Matte card id; the Merge card is wired Foreground = that Matte card\'s original clip, Matte = its grayscale matte, Background = `background`. Same as the Matte card\'s "Merge over…" button.' },
        { id: 'background', type: 'string', required: false, description: 'With matteCardId: the background shot, e.g. "Shot 1J" — the Merge card\'s Send lands on it as a new version.' },
        { id: 'nearCardId', type: 'string', required: false, description: 'With unwired: put it just right of this card (an id from readCanvas).' },
        { id: 'x', type: 'number', required: false, description: 'With unwired: canvas x (with y).' },
        { id: 'y', type: 'number', required: false, description: 'With unwired: canvas y (with x).' },
        { id: 'engine', type: 'string', required: false, description: 'kind "upscale" with clipId: the engine that upscales (manifestId|modelId from readToolEngines tool "upscale") — the SAME as the clip\'s Upscale… menu pick.' },
        { id: 'size', type: 'string', required: false, description: 'kind "upscale" with clipId: real pixels from the engine\'s own Upscale… list for THIS clip (its measured size, its own shape — e.g. "1920 × 814"). Absent = the engine\'s smallest.' },
        ...TAKE_PARAMS,
    ],
    run: async (args) => {
        if (args.kind === 'change') return addChangeCard(args);
        const kind = TOOL_CARD_KINDS.includes(args.kind as ToolCardKind) ? (args.kind as ToolCardKind) : null;
        if (!kind) {
            // TOOLS-AD1: a job the grid HAS engines for but no card runs (clean plate, colorize, HDR) — say exactly that.
            const asJob = String(args.kind ?? '').trim().toLowerCase().replace(/\s+/g, '-');
            if (hasNoCanvasCard(asJob)) return { ok: false, message: `${noCardYetWords(catalogJobWords(asJob))} Tool cards I can add: ${TOOL_CARD_KINDS.join(', ')}.` };
            return { ok: false, message: `Which tool card? kind must be one of: ${TOOL_CARD_KINDS.join(', ')}.` };
        }
        const matteCardId = String(args.matteCardId ?? '').trim();
        if (matteCardId) {
            // merge-over (owner 2026-11-27): the Matte card's "Merge over…" button's function — never a copy.
            if (kind !== 'merge') return { ok: false, message: 'matteCardId is for kind "merge" (Merge over) only.' };
            const deps = toolCardRunDeps();
            if (deps === 'no-door') return { ok: false, message: NO_RUN_DOOR };
            if (!deps) return { ok: false, message: NO_CANVAS_CARDS };
            const { mergeOverFromMatte, liveMergeOverDeps } = await import('@/components/vpb/ltx/matte-card-run');
            const r = await mergeOverFromMatte(matteCardId, String(args.background ?? ''), await liveMergeOverDeps(deps));
            if (!r.ok) return { ok: false, message: r.error, data: { matteCardId } };
            return {
                ok: true,
                message: `Added a Merge card (card ${r.cardId}): Foreground = the Matte card's original clip, Matte = its grayscale matte (${r.matteKey}), Background = ${r.backgroundName}. Run it with makeToolCard (free), then sendToolCardToTimeline — it lands on ${r.backgroundName} as a new version.`,
                say: `Added a Merge card: the green-screen clip over ${r.backgroundName}.`,
                data: { cardId: r.cardId, kind, matteCardId, backgroundSegmentId: r.backgroundSegmentId, matteKey: r.matteKey, masterKey: r.masterKey },
            };
        }
        const clipId = String(args.clipId ?? '').trim();
        const cardId = String(args.cardId ?? '').trim();
        const word = kind === 'matte' ? 'Matte' : kind === 'merge' ? 'Merge' : kind === 'grade' ? GRADE_CARD.name : FINISHING_CARDS[kind].name;
        if (!clipId && !cardId && (args.unwired === true || args.unwired === 'true')) {
            // The canvas right-click → Tools → <card>: the SAME handler, an unwired card at the spot.
            const doors = getCanvasCardDoors();
            if (!doors?.addToolCardAt) return { ok: false, message: 'The Muybridge canvas isn\'t open, so there is nowhere to put a tool card. Open the canvas first (openSection muybridge), then ask again.' };
            const near = String(args.nearCardId ?? '').trim();
            const hasX = args.x != null && args.y != null;
            const rc = doors.addToolCardAt(kind, { ...(near ? { nearNodeId: near } : {}), ...(hasX ? { x: Number(args.x), y: Number(args.y) } : {}) });
            if (!rc.ok) return { ok: false, message: `No ${word} card added: ${rc.error}` };
            return { ok: true, message: `Added an unwired ${word} card (card ${rc.cardId}). Wire a clip into it (connectNodes) before makeToolCard.`, say: `Added a ${word} card on the canvas.`, data: { cardId: rc.cardId, kind } };
        }
        if (!clipId && cardId) {
            // A4: a loose video card — the SAME adder its own + menu calls.
            const addToCard = getCardToolCardAdder();
            if (!addToCard) return { ok: false, message: 'The Muybridge canvas isn\'t open, so there is nowhere to put a tool card. Open the canvas first (openSection muybridge), then ask again.' };
            const rc = addToCard(kind, cardId);
            if (!rc.ok) return { ok: false, message: `No ${word} card added: ${rc.error}` };
            return { ok: true, message: `Added a ${word} card (card ${rc.cardId}) wired to video card ${cardId}.${runItLine(rc.cardId)}`, say: `Added a ${word} card on the canvas, wired to that video.`, data: { cardId: rc.cardId, kind, sourceCardId: cardId } };
        }
        if (!clipId) return { ok: false, message: 'Which clip? Give its clip id (readTimeline lists them), or cardId for a loose video card on the canvas, or unwired: true for a card with no cable yet.' };
        if (kind === 'upscale' && (args.engine || args.size || args.take || args.takeId)) {
            // FINISH vs UPSCALE (owner GO 2026-12-08): the Upscale… menu's ONE door — engine + size preset, never a run.
            // SOURCE-SIZE TRUTH: no size = the engine's smallest real output from the MEASURED clip; a named take by id.
            const m = String(args.size ?? '').match(/(\d{3,5})\s*[x×*]\s*(\d{3,5})/i);
            const named = namedTakeKey(args, clipId);
            if ('error' in named) return { ok: false, message: `No Upscale card added: ${named.error}` };
            const { addUpscaleCard } = await import('@/components/vpb/ltx/finish-choices');
            const r = addUpscaleCard(clipId, { ...(m ? { w: Number(m[1]), h: Number(m[2]) } : {}), ...(args.engine ? { engine: String(args.engine).trim() } : {}), ...(named.key ? { takeKey: named.key } : {}) });
            if (!r.ok) return { ok: false, message: `No Upscale card added: ${r.error}` };
            return { ok: true, message: `${r.message}${runItLine(r.cardId)}`, say: 'Added an Upscale card wired to that clip.', data: { cardId: r.cardId, kind, clipId, engine: r.engine } };
        }
        const add = getToolCardAdder();
        if (!add) return { ok: false, message: 'The Muybridge canvas isn\'t open, so there is nowhere to put a tool card. Open the canvas first (openSection muybridge), then ask again.' };
        const r = add(kind, clipId);
        if (!r.ok) return { ok: false, message: `No ${word} card added: ${r.error}` };
        // owner 2026-12-08: the SAME landing as the menu rows — the Canvas comes forward, the card framed + flashed.
        const { landCardAndShow } = await import('@/components/vpb/ltx/muybridge-handle');
        landCardAndShow(r.cardId);
        return {
            ok: true,
            message: `Added a ${word} card (card ${r.cardId}) wired to clip ${clipId}.${runItLine(r.cardId)}`,
            say: `Added a ${word} card on the canvas, wired to that clip.`,
            data: { cardId: r.cardId, kind, clipId },
        };
    },
};

/** TOOLS-H10: why a `checkOnly` call has nothing to check, or null when the card keeps a job (resume it).
 *  Merge never keeps a job. The price is the SAME words the paid-run ask uses (`doorPriceWords` via the
 *  engine rows); no priced engine picked → the number is left out, never guessed. */
function nothingToCheck(kind: ToolCardKind, node: { id: string; data?: Record<string, unknown> }): string | null {
    if (kind === 'merge') {
        return `Nothing is being made on the Merge card (card ${node.id}) — Merge runs on this computer at once and never keeps a job, so there is nothing to check. Making it again is free (call makeToolCard without checkOnly).`;
    }
    if (node.data?.pending) return null;
    if (kind === 'grade' && isExactGradePicked(node.data?.engine as { manifestId: string; modelId: string } | undefined)) {
        return `Nothing is being made on the Grade card (card ${node.id}) — its Exact colour runs on this computer at once and never keeps a job, so there is nothing to check. Making it again is free (call makeToolCard without checkOnly).`;
    }
    // F-4: no price in step words (the pay card carries none either; Settings → Usage has it).
    const name = kind === 'matte' ? 'Matte' : kind === 'grade' ? GRADE_CARD.name : FINISHING_CARDS[kind].name;
    return `Nothing is being made on the ${name} card (card ${node.id}) — no job is kept on it, so there is nothing to check. Making a new version is a paid run: call makeToolCard without checkOnly — the app shows the director its Go-ahead card.`;
}

/** AD-CHANGE-IT: the Go-ahead words of a Change it card, read off the card in makeToolCard's (async) precheck for its sync ask. */
const changeAsk = new Map<string, string>();
/** change-it-polish-3: a batch's held-back / mixed-take lines (ad-change-card batchChangeNotes), keyed by its card ids. */
const batchNotes = new Map<string, string[]>();

/** ad-approval-loop-2: makeToolCard `cardIds` — the card ids of a batch (array or comma list), each once. */
export function cardIdsOf(args: Record<string, unknown>): string[] {
    const v = args.cardIds;
    const list = Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : [];
    return [...new Set(list.map((x) => String(x).trim()).filter(Boolean))];
}
/** One card's call out of a batch: the same picks, that card id, no list. */
export function oneCardArgs(args: Record<string, unknown>, cardId: string): Record<string, unknown> {
    const { cardIds: _list, ...rest } = args;
    void _list;
    return { ...rest, cardId };
}

export const makeToolCard: ADTool = {
    key: 'makeToolCard',
    area: 'muybridge',
    label: 'Make a tool card (Matte / Merge / Grade)',
    description:
        'Run a Change it card (Restyle, Reimagine, Replace Character, Relight, Replace Background, Edit Video, VFX — its ' +
        'model / words / settings are set with setToolCard first; the result is a NEW take on the shot, read back by its take id) or a ' +
        'Matte / Merge / Grade / finishing (Refine Details, Upscale, Decompression) TOOL card on the canvas — ' +
        'the SAME as the card\'s "Make it" button. Give the card id (from addToolCard). MATTE/GRADE/finishing are PAID ' +
        'video jobs on the card\'s picked engine: if no engine is picked, pass engine (an id from this tool\'s own ' +
        'engine list in its refusal, or listModels/readToolEngines); the director is asked first with the engine and ' +
        'price. GRADE runs its free Exact colour tool (engine "exact") on this ' +
        'computer at no charge, or an AI look (an id from readToolEngines/listModels for job \'grade\') as a paid job; ' +
        'set Exact\'s lift/gamma/gain/saturation/temperature/tint/lut/lutStrength through settings (or setToolCard). ' +
        'To only SET a card\'s engine/Output/settings without running it, use setToolCard. A job can take ' +
        'minutes: a "still being made" answer means it is kept on the card (already paid) — to CHECK a kept job call ' +
        'makeToolCard with checkOnly:true (never starts a new paid job; without checkOnly and with no kept job this ' +
        'STARTS A NEW PAID JOB). MERGE runs on this computer, no charge. The result lands on the card as ' +
        'a new version. OPTIONAL — set the card\'s OWN controls BEFORE it runs, exactly like clicking them on the card: ' +
        'outputFormat/outputQuality/outputTier are the Output section\'s picks (the card\'s words, e.g. "ProRes 4444", ' +
        'or the maker\'s wire word, e.g. "PRORES4444 (.mov)" — read the offered ones from this tool\'s engine list "outputs:" field, listModels or ' +
        'readToolEngines; a pick the engine does not offer is refused, naming what it DOES offer — never substituted). ' +
        '`settings` is an object of the card\'s OWN knobs (Matte/Decompress: strength; Grade (AI engine): strength, ' +
        'prompt; Grade (Exact): lift, gamma, gain, saturation, temperature, tint -100..100, lut (a Bin .cube by name), lutStrength 0..100; ' +
        'Refine: strength, width, height, prompt; Upscale: width, height; Merge: mode, opacity, edgeSoften, edgeGrow, x, y, scale, despill, despillMix, despillExpand, screenShrink — SAME stored units as ' +
        'the card: opacity 0..1, scale 1 = 100%, edgeGrow whole pixels ±64, edgeSoften 0..100px, mode one of Over, ' +
        'Screen, Multiply, Overlay, Soft light, Lighten, Darken, Color dodge; despill (Remove green spill) auto / green / blue / off, ' +
        'despillMix + despillExpand 0..1 (FFmpeg defaults 0.5 / 0), screenShrink whole pixels 0..3) — an unknown key is refused naming the ' +
        'known ones. Merge has no Output picks (it always writes MP4 H.264 in this browser). All picks are ' +
        'written onto the card BEFORE it runs, so the card shows them even if the run is still pending approval.',
    classification: 'costly',
    // TOOLS-AD5: Merge and Grade's Exact colour run on this computer — priced $0 (no money ask).
    freeCall: makeToolCardIsFree,
    params: [
        { id: 'cardId', type: 'string', required: false, description: 'The tool card id on the canvas (or cardIds for several).' },
        { id: 'cardIds', type: 'string', required: false, description: 'SEVERAL cards at once (comma list of card ids, e.g. the seven addToolCard made): ONE Go-ahead card with every card\'s price and the total; on yes each card runs once, in order. Use it whenever the director asked for more than one card to be made.' },
        { id: 'engine', type: 'string', description: 'Matte/Grade/finishing: the engine id "manifestId|modelId" to pick on the card first; Grade also takes "exact" (its free Exact colour tool).' },
        { id: 'outputFormat', type: 'string', description: 'Output section Format pick — the card\'s words (e.g. "ProRes 4444") or the wire word — refused if that engine does not offer it.' },
        { id: 'outputQuality', type: 'string', description: 'Output section Quality pick — the card\'s words (e.g. "High") or the wire word — refused if not offered.' },
        { id: 'outputTier', type: 'string', description: 'Output section Tier pick, for engines that name tiers — the card\'s words or the wire word — refused if not offered.' },
        { id: 'previewOnly', type: 'boolean', description: 'Matte only: true = make ONLY the card\'s playable preview again from its SAVED result (source clip + matte) — free, nothing is sent to the maker. Use it when a Matte card has a result but its preview failed (e.g. "memory access out of bounds"). Never a re-run.' },
        { id: 'checkOnly', type: 'boolean', description: 'true = only CHECK the job already kept on the card (no charge). Never starts a new paid job: with no kept job it is refused. Use it whenever the director says check / see if it is done.' },
        { id: 'settings', type: 'object', description: 'The card\'s OWN settings, e.g. {"strength": 1.4} or {"width": 3840, "height": 2160}; Merge: e.g. {"mode": "Screen", "opacity": 0.5}. Unknown keys are refused, naming the card\'s real settings.' },
    ],
    ask: (args) => {
        const batch = cardIdsOf(args);
        if (batch.length) return `Make these ${batch.length} cards — one run each, nothing twice? Paid jobs; the price of each is below.${batchNotes.get(batch.join(','))?.map((l) => `\n${l}`).join('') ?? ''}`;
        const cardId = String(args.cardId ?? '').trim();
        const d = toolCardRunDeps();
        const node = d && d !== 'no-door' ? d.getNodes().find((n) => n.id === cardId) : undefined;
        const kind = toolCardKindOf(node);
        if (args.previewOnly === true) return `Make the playable preview of Matte card ${cardId} again from its saved files? Free — nothing is sent to the maker.`;
        // TOOLS-H10: a check has nothing to approve — never the paid-run ask (the precheck refuses a check with
        // no kept job before any ask card; this line only shows if the card changed in between).
        if (args.checkOnly === true) return kind && kind !== 'merge' && node?.data?.pending
            ? `Check the job that is already paid for and being made on tool card ${cardId}? No new charge.`
            : `Check tool card ${cardId}? Nothing new is made and nothing is charged.`;
        if (kind === 'merge') {
            // TOOLS-AD2: name the controls this call sets, in the card's words, so the director approves
            // what will land on the card (a bad value shows raw here; run() refuses it naming the range).
            let picks = '';
            if (args.settings !== undefined) {
                const patch = applyMergeSettingsPatch((node?.data?.settings as Partial<MergeSettings>) ?? {}, args.settings);
                picks = patch.ok
                    ? mergeSettingsWords(patch.settings, new Set(Object.keys(args.settings as Record<string, unknown>)))
                    : describeRequestedPicks(undefined, { settings: args.settings });
            }
            return `Make the Merge card (foreground over background)${picks ? ` with ${picks}` : ''}? It runs on this computer — no charge.`;
        }
        if (!kind) return changeAsk.get(cardId) ?? `Make tool card ${cardId}?`;
        const job: GridJob = kind === 'matte' ? 'video-matte' : kind === 'grade' ? GRADE_CARD.job : FINISHING_CARDS[kind].job;
        const name = kind === 'matte' ? 'Matte' : kind === 'grade' ? GRADE_CARD.name : FINISHING_CARDS[kind].name;
        if (node?.data?.pending) return `Check the ${name} job that is already paid for and being made? No new charge.`;
        if (kind === 'grade' && makeToolCardIsFree(args)) {
            return `Make the Grade card with its Exact colour${args.settings ? ` (${describeRequestedPicks(undefined, { settings: args.settings })})` : ''}? It runs on this computer — no charge.`;
        }
        const want = typeof args.engine === 'string' && args.engine.trim() ? args.engine.trim()
            : node?.data?.engine ? engineId(node.data.engine as { manifestId: string; modelId: string }) : '';
        const rows = kind === 'grade' ? gradeEngines() : jobEngines(job);
        const e = findEngineRow(rows, want);
        const picks = describeRequestedPicks(e ? { manifestId: e.manifestId, modelId: e.modelId, name: e.name } : undefined, args);
        return e
            // H-RUN-95: the price is the pay card's own line (engine · provider · length · W×H · $), added by the gate.
            ? `Run the ${name} card on ${e.name} (${e.door})${picks ? `, ${picks}` : ''}? A paid job.`
            : `Run the ${name} card${picks ? ` (${picks})` : ''}? It is a paid job; no engine is picked yet.`;
    },
    // TOOLS-H10: a CHECK of a card with no kept job is refused BEFORE any ask card (nothing to approve).
    precheck: async (args) => {
        // ad-approval-loop-2: a batch is checked card by card BEFORE its one Go-ahead card — the first refusal names its card.
        const batch = cardIdsOf(args);
        if (batch.length) {
            if (args.cardId) return 'Give cardId (one card) or cardIds (several) — not both. Nothing ran.';
            for (const id of batch) {
                const r = await makeToolCard.precheck!(oneCardArgs(args, id));
                if (r) return `Card ${id}: ${r} Nothing ran — no card of the ${batch.length} was made.`;
            }
            // change-it-polish-3: held-back / mixed-take lines, read now for the sync ask and the run's reply
            const dd = toolCardRunDeps();
            if (dd && dd !== 'no-door') batchNotes.set(batch.join(','), await (await import('./ad-change-card')).batchChangeNotes(batch, dd));
            return null;
        }
        // AD-CHANGE-IT: a Change it card whose own rules block Make it is refused BEFORE the Go-ahead card; its ask words
        // (read off the card) are kept for the sync ask.
        const dc = toolCardRunDeps();
        const cnode = dc && dc !== 'no-door' ? dc.getNodes().find((n) => n.id === String(args.cardId ?? '').trim()) : undefined;
        const change = await import('./ad-change-card');
        if (cnode && await change.changeToolOf(cnode)) {
            if (args.checkOnly === true) return `Nothing is kept on a Change it card (card ${cnode.id}) to check — its result lands as a new take on the shot (readTimeline / listClipVersions).`;
            const blocked = await change.changeCardBlock(cnode);
            if (blocked) return blocked;
            changeAsk.set(cnode.id, await change.changeCardAskWords(cnode));
            return null;
        }
        if (args.checkOnly !== true) return null;
        const d = toolCardRunDeps();
        if (!d || d === 'no-door') return null; // run() says so loudly
        const node = d.getNodes().find((n) => n.id === String(args.cardId ?? '').trim());
        const kind = toolCardKindOf(node);
        return node && kind ? nothingToCheck(kind, node) : null;
    },
    run: async (args, ctx) => {
        // ad-approval-loop-2: the batch's ONE yes → each card's own run, once, in order; every result said, a failure loudly.
        const batch = cardIdsOf(args);
        if (batch.length) {
            const each: Array<{ cardId: string } & ADToolResult> = [];
            for (const id of batch) {
                if (ctx?.signal?.aborted) { each.push({ cardId: id, ok: false, message: 'Stopped before this card ran — nothing spent on it.' }); continue; }
                const r = await Promise.resolve().then(() => makeToolCard.run(oneCardArgs(args, id), ctx)).catch((e: unknown): ADToolResult => ({ ok: false, message: `Card ${id} broke: ${e instanceof Error ? e.message : String(e)}` }));
                each.push({ cardId: id, ...r });
            }
            const bad = each.filter((r) => !r.ok);
            const notes = batchNotes.get(batch.join(',')) ?? [];
            return {
                ok: !bad.length,
                message: `${each.length - bad.length} of ${each.length} cards made.\n${each.map((r) => `${r.ok ? '✓' : '✗'} card ${r.cardId}: ${r.message}`).join('\n')}${notes.length ? `\nSay these to the director in this reply (which card and why):\n${notes.join('\n')}` : ''}`,
                data: { cardIds: batch, each: each.map((r) => ({ cardId: r.cardId, ok: r.ok, ...(r.data && typeof r.data === 'object' ? r.data : {}) })) },
            };
        }
        const cardId = String(args.cardId ?? '').trim();
        if (!cardId) return { ok: false, message: 'Which tool card? Give its card id (addToolCard returns it).' };
        const deps = toolCardRunDeps();
        if (deps === 'no-door') return { ok: false, message: NO_RUN_DOOR };
        if (!deps) return { ok: false, message: NO_CANVAS_CARDS };
        const node = deps.getNodes().find((n) => n.id === cardId);
        if (!node) return { ok: false, message: `There is no card "${cardId}" on the canvas.` };
        const change = await import('./ad-change-card');
        if (await change.changeToolOf(node)) {
            // AD-CHANGE-IT: the card's own Make it. A your-GPU engine = the SAME runner the card's Make it calls (runGpuTool).
            const { gpuToolOfEngine } = await import('@/lib/clip-tools');
            const gpu = gpuToolOfEngine(String((node.data?.toolParams as Record<string, unknown> | undefined)?.preferredProvider ?? ''));
            if (!gpu) return change.runChangeCard(cardId, node, deps);
            const blocked = await change.changeCardBlock(node);
            if (blocked) return { ok: false, message: blocked, data: { cardId } };
            const shot = await change.changeCardShot(cardId, deps);
            if (!shot?.clipId) return { ok: false, message: 'This card is not wired to a shot with a clip on the timeline — a your-GPU engine changes a timeline clip. Nothing was spent.', data: { cardId } };
            const words = String((node.data?.toolParams as Record<string, unknown> | undefined)?.prompt ?? '').trim();
            return runGpuTool.run({ tool: gpu, clipId: shot.clipId, ...(words ? { words } : {}) });
        }
        const kind = toolCardKindOf(node);
        if (!kind) return { ok: false, message: `Card "${cardId}" is not a Change it, Matte, Merge, Grade or finishing tool card.` };
        // TOOLS-H10: checkOnly NEVER starts a new job — every branch (Merge, Grade, finishing, Matte). A kept job
        // falls through to the SAME resume door as today; no kept job → the plain refusal, nothing runs.
        // rehearsal 3 G2: the card's "Make the preview again" — ONE function, free, never a paid re-run.
        if (args.previewOnly === true) {
            if (kind !== 'matte') return { ok: false, message: `previewOnly is for a Matte card; "${cardId}" is a ${kind} card.`, data: { cardId } };
            const { remakeMattePreview } = await import('@/components/vpb/ltx/matte-card-run');
            const r = await remakeMattePreview(cardId, deps);
            if (r.ok === false) return { ok: false, message: r.error, data: { cardId } };
            return { ok: true, message: `Made the playable preview of Matte card ${cardId} again from its saved files (no charge). Checked: the card now shows it.`, say: 'Made the cut-out\'s preview again from its saved files — no charge.', data: { cardId, kind, video: { mediaKey: r.previewKey } } };
        }
        if (args.checkOnly === true) {
            const refusal = nothingToCheck(kind, node);
            if (refusal) return { ok: false, message: refusal, data: { cardId } };
        }
        const pendingBefore = kind !== 'merge' && !!node.data?.pending;
        // TOOLS-AD5: the picks go on the card through the ONE write setToolCard uses (writeToolCardPicks),
        // all checked first, BEFORE the run. A kept (paid) job takes no new picks — refused loudly there.
        const picks = await writeToolCardPicks(kind, node, args, deps);
        if (!picks.ok) return { ok: false, message: picks.message, data: { cardId } };
        await (await import('./ad-tool-card-read')).refreshCardName(cardId, deps); // the engine just picked names the card from here on
        const nodeNow = deps.getNodes().find((n) => n.id === cardId) ?? node;
        const engineNow = nodeNow.data?.engine as { manifestId: string; modelId: string } | undefined;
        const settingsNow = (nodeNow.data?.settings as Record<string, unknown>) ?? {};
        if (kind === 'merge') {
            const { runMergeCard } = await import('@/components/vpb/ltx/merge-card-run');
            const r = await runMergeCard(cardId, deps);
            if (!r.ok) return { ok: false, message: `Merge not made: ${r.error}`, data: { cardId } };
            const mergeNodeNow = deps.getNodes().find((n) => n.id === cardId) ?? node;
            const words = mergeSettingsWords({ ...DEFAULT_MERGE_SETTINGS, ...((mergeNodeNow.data?.settings as Partial<MergeSettings>) ?? {}) });
            const tail = words ? ` (${words})` : '';
            const field = r.kind === 'image' ? 'image' : 'video';
            return { ok: true, message: `Made the Merge card ${cardId}${tail} — the result is on the card and in the Bin.`, say: `Made the Merge card${tail} — the result is on the card and in the Bin.`, data: { cardId, kind, [field]: { mediaKey: r.mediaKey, binAssetId: r.binAssetId } } };
        }
        if (kind === 'grade') {
            // TOOLS-AD5: Exact (free, in this browser) runs ONLY when it is explicitly picked (engine "exact" or the
            // card's pill) — through the SAME runGradeCard as the card's Make it. No pick at all → refused (TOOLS-H2:
            // never a silent Exact run). An AI look runs/resumes its paid job the same way as before.
            const exact = !pendingBefore && isExactGradePicked(engineNow);
            if (!pendingBefore && !engineNow) {
                return { ok: false, message: `Pick a Grade engine first: engine "exact" (${GRADE_EXACT_LABEL} — free, on this computer; set its colour with settings) or an AI look. Grade engines: ${engineList(gradeEngines())}.`, data: { cardId } };
            }
            const gradeRow = engineNow && !exact ? gradeEngines().find((r) => r.manifestId === engineNow.manifestId && r.modelId === engineNow.modelId) : undefined;
            const gradeEngineInfo = engineNow && !exact ? { manifestId: engineNow.manifestId, modelId: engineNow.modelId, name: gradeRow?.name ?? engineNow.manifestId } : undefined;
            const pickWords = exact ? '' : pickedWords('grade', gradeEngineInfo, settingsNow);
            const { runGradeCard } = await import('@/components/vpb/ltx/grade-card-run');
            const { resumeFinishingCard } = await import('@/components/vpb/ltx/finishing-card-run');
            const r = pendingBefore ? await resumeFinishingCard(GRADE_CARD, cardId, deps) : await runGradeCard(cardId, deps);
            if (r.ok === 'pending') {
                const line = `The ${GRADE_CARD.name} job is still being made — the job is kept on the card (already paid; checking it again costs nothing). Ask me to check it in a minute.`;
                return { ok: true, message: `${line} (card ${cardId})`, say: line, data: { cardId, kind, pending: true } };
            }
            if (r.ok === false) {
                const hint = /pick an engine/i.test(r.error) ? ` Grade engines: ${engineList(gradeEngines())}.`
                    : exact && /nothing to change/i.test(r.error) ? ` Set its Exact colour first (settings: ${GRADE_EXACT_SETTING_KEYS.join(', ')}), or pick an AI look engine: ${engineList(gradeEngines())}.` : '';
                return { ok: false, message: `${r.error}${hint}`, data: { cardId } };
            }
            const tail = exact ? ` (${await toolCardShownWords('grade', deps.getNodes().find((n) => n.id === cardId) ?? nodeNow)})` : pickWords ? ` (${pickWords})` : '';
            const res = cardResultOf(deps, cardId, r.mediaKey);
            return { ok: true, message: `Made the Grade card ${cardId}${tail} — the result is on the card as a new version.${res.line}`, say: `Made the Grade${exact ? ' (Exact colour, free)' : tail} — the result is on the card as a new version.`, data: { cardId, kind, video: { mediaKey: r.mediaKey }, resultId: res.id } };
        }
        if (kind !== 'matte') {
            // One of the three finishing cards (TOOLS-D3) — SAME run door as the card's own
            // "Make it" button (runFinishingCard / resumeFinishingCard), with the canvas's deps.
            const spec = FINISHING_CARDS[kind];
            const { runFinishingCard, resumeFinishingCard } = await import('@/components/vpb/ltx/finishing-card-run');
            const pickWords = pickedWords(kind, engineInfoFor(spec.job, engineNow), settingsNow);
            const r = pendingBefore ? await resumeFinishingCard(spec, cardId, deps) : await runFinishingCard(spec, cardId, deps);
            if (r.ok === 'pending') {
                const line = `The ${spec.name} job is still being made — the job is kept on the card (already paid; checking it again costs nothing). Ask me to check it in a minute.`;
                return { ok: true, message: `${line} (card ${cardId})`, say: line, data: { cardId, kind, pending: true } };
            }
            if (r.ok === false) {
                const hint = /pick an engine/i.test(r.error) ? ` ${spec.name} engines: ${engineList(jobEngines(spec.job))}.` : '';
                return { ok: false, message: `${r.error}${hint}`, data: { cardId } };
            }
            // F-2/F-3 (paid live run 2026-11-23): the words say the MADE file's real size (read from the file), never the
            // asked one; a different size is said plainly, and the asked size goes to the landing check as the promise.
            const { sizeMismatch } = await import('@/components/vpb/ltx/made-size');
            const madeTail = r.made ? pickedWords(kind, engineInfoFor(spec.job, engineNow), { ...settingsNow, width: r.made.w, height: r.made.h }) : pickWords;
            const tail = madeTail ? ` (${madeTail})` : '';
            // SOURCE-SIZE TRUTH: the run's own check against what it really asked from the MEASURED clip (±16 px, same shape).
            const off = r.promise ? r.off ?? null : sizeMismatch(settingsNow, r.made, engineInfoFor(spec.job, engineNow)?.name);
            const offLine = off ? ` NOT as asked: ${off} — say that size, never the asked one.` : '';
            const promise = r.promise && !r.promise.sizeAfterRun ? { makes: { width: r.promise.w, height: r.promise.h, exact: false } }
                : !r.promise && typeof settingsNow.width === 'number' && typeof settingsNow.height === 'number' ? { makes: { width: settingsNow.width, height: settingsNow.height, exact: true } } : {};
            const res = cardResultOf(deps, cardId, r.mediaKey);
            return { ok: true, message: `Made the ${spec.name} card ${cardId}${tail} — the result is on the card as a new version.${offLine}${res.line}`, say: `Made the ${spec.name}${tail} — the result is on the card as a new version.${off ? ` Not as asked: ${off}.` : ''}`, data: { cardId, kind, video: { mediaKey: r.mediaKey, ...promise }, resultId: res.id } };
        }
        // MATTE — a card already waiting on a PAID job is only CHECKED (resume), never run again.
        const matte = await import('@/components/vpb/ltx/matte-card-run');
        const mattePickWords = pickedWords('matte', engineInfoFor('video-matte', engineNow), settingsNow);
        const r = pendingBefore ? await matte.resumeMatteCard(cardId, deps) : await matte.runMatteCard(cardId, deps);
        if (r.ok === 'pending') {
            const line = 'The matte is still being made — the job is kept on the card (already paid; checking it again costs nothing). Ask me to check it in a minute.';
            return { ok: true, message: `${line} (card ${cardId})`, say: line, data: { cardId, kind, pending: true } };
        }
        if (r.ok === false) {
            const hint = /pick an engine/i.test(r.error) ? ` Matte engines: ${engineList(matteEngines())}.` : '';
            return { ok: false, message: `Matte not made: ${r.error}${hint}`, data: { cardId } };
        }
        await (await import('./ad-tool-card-read')).refreshCardName(cardId, deps); // now "…Alpha Gen (VEED…, v1)"
        return { ok: true, message: `Made the Matte card ${cardId}${mattePickWords ? ` (${mattePickWords})` : ''} — the cut-out clip is on the card as a new version; to put it over a background use addToolCard kind "merge" with matteCardId + background (Merge over); sendToolCardToTimeline puts it on the track above its shot.`, say: `Made the matte${mattePickWords ? ` (${mattePickWords})` : ''} — the cut-out clip is on the card as a new version.`, data: { cardId, kind, video: { mediaKey: r.mediaKey } } };
    },
};

/** TOOLS-AD5: is THIS makeToolCard call free? Merge and Grade's Exact colour both run on this computer
 *  (ffmpeg in the browser) and spend nothing — so the budget prices them $0 (`ADTool.freeCall`).
 *  Read from the live card plus the engine this call picks; unknown card → not free (the gate asks). */
function makeToolCardIsFree(args: Record<string, unknown>): boolean {
    const batch = cardIdsOf(args);
    if (batch.length) return batch.every((id) => makeToolCardIsFree(oneCardArgs(args, id)));
    const d = toolCardRunDeps();
    if (!d || d === 'no-door') return false;
    const node = d.getNodes().find((n) => n.id === String(args.cardId ?? '').trim());
    const kind = toolCardKindOf(node);
    if (kind === 'merge') return true;
    if (kind === 'matte' && args.previewOnly === true) return true; // G2: a free preview rebuild, never the maker
    if (kind !== 'grade' || node?.data?.pending) return false;
    const want = typeof args.engine === 'string' ? args.engine.trim() : '';
    return want ? isExactGradeWord(want) : isExactGradePicked(node?.data?.engine as { manifestId: string; modelId: string } | undefined);
}

/* ─── TOOLS-AD5: set a tool card's engine/settings WITHOUT running it ─── */
export const setToolCard: ADTool = {
    key: 'setToolCard',
    area: 'muybridge',
    label: 'Set a tool card\'s engine and settings',
    description:
        'Set a Change it card (any card from the clip menu Change it rows: engine, ' +
        'prompt, size, quality, picture — the SAME fields its own controls write) or a ' +
        'Matte / Merge / Grade / finishing (Refine Details, Upscale, Decompression) TOOL card\'s engine, Output ' +
        'and its own controls WITHOUT running it — exactly like clicking them on the card. Nothing is made, nothing is ' +
        'charged. Ctrl+Z does NOT put them back — set them again with this tool. Give the card id (from addToolCard) and any of: engine (an id from ' +
        'readToolEngines/listModels; Grade also takes "exact" = its free Exact colour tool), outputFormat/outputQuality/' +
        'outputTier (the Output section\'s picks — refused if that engine does not offer them), settings (the card\'s OWN ' +
        'knobs, same keys and units as makeToolCard: Matte/Decompress: strength; Refine: strength, width, height, prompt; ' +
        'Upscale: width, height; Grade on an AI look: strength, prompt; Grade on Exact: lift, gamma, gain, saturation, ' +
        'temperature, tint (each -100..100, 0 = untouched), lut (a .cube LUT in the Bin, by name; "none" = no LUT) and ' +
        'lutStrength (0..100 %); Merge: mode, opacity 0..1, edgeSoften, edgeGrow, x, y, scale 1 = 100%, despill auto/green/blue/off, despillMix, despillExpand 0..1, screenShrink 0..3). A bad value is ' +
        'refused naming the real keys/range — nothing is half-set. Replies with what the card now shows, read back from ' +
        'the card. expand open/close opens or closes ANY tool card\'s ⤢ Expand window (the same card, big). Run it later with makeToolCard (only when the director asks to make it).',
    classification: 'reversible',
    params: [
        { id: 'cardId', type: 'string', required: true, description: 'The tool card id on the canvas.' },
        { id: 'engine', type: 'string', description: 'The engine id "manifestId|modelId" to pick on the card; Grade: "exact" picks the free Exact colour tool. Not for Merge.' },
        { id: 'outputFormat', type: 'string', description: 'Output section Format pick — the card\'s words (e.g. "ProRes 4444") or the wire word.' },
        { id: 'outputQuality', type: 'string', description: 'Output section Quality pick — the card\'s words (e.g. "High") or the wire word.' },
        { id: 'outputTier', type: 'string', description: 'Output section Tier pick, for engines that name tiers.' },
        { id: 'settings', type: 'object', description: 'The card\'s OWN controls, e.g. {"strength": 1.4}; Change it cards: the picked engine\'s own settings by the maker\'s key, as the card read-back lists them (e.g. {"keep_audio": false}; pictures = Bin names in a list; null = maker default); Grade Exact: {"lift": 10, "saturation": -20, "lut": "Kodak 2383.cube"}; Merge: {"mode": "Screen", "opacity": 0.7}. Unknown keys are refused, naming the real ones.' },
        { id: 'expand', type: 'enum', options: ['open', 'close'], description: 'Open or close the card\'s ⤢ Expand window (the SAME card, big) — every tool card has it.' },
        { id: 'prompt', type: 'string', description: 'Change it cards (Restyle, Reimagine, Replace Character, Relight, Replace Background, Edit Video, VFX): the card\'s words.' },
        { id: 'size', type: 'string', description: 'Change it cards: one of the sizes the picked engine makes, in pixels as the card says them (e.g. "1472 × 624").' },
        { id: 'quality', type: 'enum', options: ['draft', 'final'], description: 'Change it cards: Draft / Final — only on an engine with the maker\'s own draft.' },
        { id: 'picture', type: 'string', description: 'Change it cards: the extra picture (Character / Style / Background picture) — a Bin picture by its name; only when the picked engine takes one.' },
        { id: 'guideFrames', type: 'string', description: 'Change it cards, GUIDE FRAMES (only an engine that takes them — the read-back says which kind): a JSON list that REPLACES the card\'s pins, each a Bin picture as the new look — pinned engines (Ray3.2 ≤64, LTX 2.5 Shot Edit ≤10): [{"at": 1.2, "picture": "<Bin name>"}] (seconds into the clip, up to the maker\'s max); Start + End engines (LTX-2 19B): [{"at": "start", "picture": "…"}, {"at": "end", "picture": "…"}]; "[]" clears. To grab a SOURCE frame (the window\'s "+ Add") use grabFrameAt.' },
        { id: 'take', type: 'number', description: 'Change it cards: WIRE THE CARD TO THIS TAKE of its wired shot (1 = the original) — the SAME as the card\'s Source pick; Make it then sends exactly that take (by id). This is the ONLY way to say which take a card sends — switching the timeline\'s take (setClipVersion) does NOT change what the card sends. The read-back says "Source: Shot 1A · Take N · W × H".' },
        { id: 'grabFrameAt', type: 'string', description: 'Change it cards, GUIDE FRAMES: the ⤢ window\'s "+ Add" — grab the SOURCE frame at this many seconds ("start" / "end" on a Start + End engine) and pin it (it opens the window). The pin still needs a new look before Make it.' },
        // CHANGE-CARDS-SETTINGS (2026-12-09): `settings` on a Change it card = the picked engine's OWN rows (maker field names).
    ],
    run: async (args) => {
        const cardId = String(args.cardId ?? '').trim();
        if (!cardId) return { ok: false, message: 'Which tool card? Give its card id (addToolCard returns it).' };
        const deps = toolCardRunDeps();
        if (deps === 'no-door') return { ok: false, message: 'I can\'t reach the tool cards on the canvas in this version — set them on the card yourself.' };
        if (!deps) return { ok: false, message: 'The Muybridge canvas isn\'t open, so there is no tool card to set. Open the canvas first (openSection muybridge), then ask again.' };
        const node = deps.getNodes().find((n) => n.id === cardId);
        if (!node) return { ok: false, message: `There is no card "${cardId}" on the canvas.` };
        // CHANGE-CARDS-ONE-FACE (owner GO 2026-12-09): a Change it card is filled through the SAME fields its own controls write.
        const change = await import('./ad-change-card');
        if (await change.changeToolOf(node)) return change.setChangeCard(cardId, node, args, deps);
        const kind = toolCardKindOf(node);
        if (!kind) return { ok: false, message: `Card "${cardId}" is not a Change it, Matte, Merge, Grade or finishing tool card.` };
        const name = toolCardName(kind);
        // ⤢ EXPAND: every tool card's big window opens / closes from the AD too (the card's `expanded`, read back).
        const expand = String(args.expand ?? '').trim().toLowerCase();
        if (expand && expand !== 'open' && expand !== 'close') return { ok: false, message: 'expand is "open" or "close".' };
        if (expand) deps.updateCardData(cardId, { expanded: expand === 'open' });
        if (expand && !hasToolCardPicks(args)) {
            const open = deps.getNodes().find((n) => n.id === cardId)?.data?.expanded === true;
            return { ok: open === (expand === 'open'), message: `The ${name} card's big window (card ${cardId}) is ${open ? 'OPEN' : 'closed'} now (read back from the card).`, data: { cardId, expanded: open } };
        }
        if (!hasToolCardPicks(args)) {
            const shown = await toolCardShownWords(kind, node);
            return { ok: false, message: `Nothing to set — give engine, outputFormat/outputQuality/outputTier or settings. The ${name} card (card ${cardId}) shows: ${shown}.`, data: { cardId } };
        }
        const w = await writeToolCardPicks(kind, node, args, deps);
        if (!w.ok) return { ok: false, message: `${name} card not changed: ${w.message}`, data: { cardId } };
        await (await import('./ad-tool-card-read')).refreshCardName(cardId, deps);
        // Read BACK from the card (never the call's own args).
        const nodeNow = deps.getNodes().find((n) => n.id === cardId);
        if (!nodeNow) return { ok: false, message: `The ${name} card (card ${cardId}) is gone from the canvas after the change — nothing to read back.`, data: { cardId } };
        const shown = await toolCardShownWords(kind, nodeNow);
        const lead = w.changed ? `Set the ${name} card (card ${cardId}) — not run, nothing charged.` : `The ${name} card (card ${cardId}) already had those picks — nothing changed.`;
        return {
            ok: true,
            message: `${lead} It now shows: ${shown}. Run it with makeToolCard only when the director asks.`,
            say: `${w.changed ? `Set the ${name} card` : `The ${name} card already had that`} — ${shown}. Not run yet.`,
            data: { cardId, kind, changed: w.changed, shows: shown, ...(w.engine ? { engine: { manifestId: w.engine.manifestId, modelId: w.engine.modelId } } : {}) },
        };
    },
};

/* ─── TOOLS-H4 (2026-11-08): Send to timeline, switch a clip's version, put a version on the
   track above — ONE ACTION, TWO DOORS for all three, exactly the functions the card's own Send
   button and the number-badge menu call (sendFinishingCardToTimeline, setSegmentVersion,
   putSegmentVersionOnTrackAbove — muybridge-handle.ts / finishing-card-run.ts). Never a copy. */

/** TOOLS-AD3: the director's "version N of M" — N = place in time (oldest = version 1, the Original),
 *  found BY ID (never by array position); M = the number the clip's badge shows. n = 0 when absent. */
function versionNumber(seg: { versions?: Array<{ id: string; at: number }> }, versionId: string): { n: number; of: number } {
    const oldestFirst = [...(seg.versions ?? [])].sort((a, b) => a.at - b.at);
    return { n: oldestFirst.findIndex((v) => v.id === versionId) + 1, of: oldestFirst.length };
}
const versionWords = (vn: { n: number; of: number }, name: string) => (vn.n > 0 ? `version ${vn.n} of ${vn.of} ("${name}")` : `"${name}"`);
/** TOOLS-AD3: an unknown shot id is refused BEFORE any door runs (identity by id, loud). */
const noShot = (segmentId: string) => ({ ok: false as const, message: `There is no shot "${segmentId}" on the timeline — readTimeline lists the shot ids.` });

/** G4 / merge-over: look at the composite program picture in the middle of a timeline clip (paid look, reads only). */
async function lookAtClipMiddle(clipId: string | null | undefined, question: string): Promise<{ ok: boolean; message: string; data?: unknown }> {
    const { getMuybridgeReader } = await import('@/components/vpb/ltx/muybridge-handle');
    const c = clipId ? getMuybridgeReader()?.().clips.find((x) => x.id === clipId) : undefined;
    if (!c) return { ok: false, message: 'the clip is not on the open timeline, so its picture could not be looked at' };
    const { lookAtProgram } = await import('./ad-look-tool');
    return lookAtProgram(c.start + (c.end - c.start) / 2, question);
}
const lookWords = (look: { ok: boolean; message: string }) => look.ok ? `Looked at the timeline's picture: ${look.message}`
    : `⚠ I could NOT look at the timeline's picture (${look.message}) — say it is placed but NOT checked by eye.`;

/** rehearsal 5 G4 + G7: after a send the playhead goes to the middle of the clip that got it (the monitor shows it — read
 *  back), and a clip that is turned OFF is said plainly with its one action (setClipOn) — never a silent send onto a clip
 *  that plays nothing. No open timeline / no clip → no words (the send's own check already said where it landed). */
async function afterSendWords(clipId: string | null | undefined, shot: string): Promise<{ message: string; say: string; off?: string }> {
    const { getTimelineEditDoor } = await import('@/components/vpb/ltx/muybridge-handle');
    const door = getTimelineEditDoor();
    const c = clipId ? door?.read().clips.find((x) => x.id === clipId) : undefined;
    if (!door || !c) return { message: '', say: '' };
    const t = Math.round((c.start + c.duration / 2) * 1000) / 1000;
    door.setPlayhead(t);
    const at = door.read().playhead;
    const moved = Math.abs(at - t) <= 1 / 24 ? ` The playhead is now on ${shot}'s clip (${t.toFixed(1)} s), so the monitor shows it.` : ` (The playhead could not be moved to ${shot}'s clip — it is at ${at.toFixed(1)} s.)`;
    if (c.on) return { message: moved, say: '' };
    const ask = `${shot}'s clip is turned off — turn it on to see it?`;
    return { message: `${moved} ⚠ ${shot}'s clip (${c.id}) is turned OFF on the timeline, so it plays nothing — ask the director exactly: "${ask}" (yes → setClipOn with clipId ${c.id}).`, say: ` ${ask}`, off: c.id };
}
/** G3: a send that LOOKS (a Matte card, a Merge-over card) runs a paid look — so it is a paid call: the same ask / pay card
 *  and Usage line as lookAtTimelineFrame. Sync (paidWhen): the card id (matte-…) or the card's own mergeOverMatteId. */
function sendLooks(args: Record<string, unknown>): boolean {
    const id = String(args.cardId ?? '').trim();
    if (!id) return false;
    if (/^matte-/.test(id)) return true;
    const deps = toolCardRunDeps();
    if (!deps || deps === 'no-door') return /^merge-/.test(id); // can't read the card → a Merge may look: ask (never a free spend)
    return !!deps.getNodes().find((n) => n.id === id)?.data?.mergeOverMatteId;
}

export const sendToolCardToTimeline: ADTool = {
    key: 'sendToolCardToTimeline',
    area: 'muybridge',
    label: 'Send a tool card\'s result to the timeline',
    description:
        "Send a Grade, Merge, or finishing (Refine Details, Upscale, Decompression) tool card's CURRENT result " +
        'back onto the timeline — the SAME as the card\'s own "Send to timeline" button. It lands as a NEW ' +
        "version on the shot the card's clip came from (Merge: the shot wired into its Foreground port, the " +
        'base/A clip; a Merge card made by "Merge over" lands on its BACKGROUND shot) — switch to it with setClipVersion; ' +
        'see its versions with listClipVersions. To put a Matte cut-out over a background, use a Merge card: addToolCard ' +
        'kind "merge" with matteCardId + background (the Merge over door). A Matte card sent here directly goes on its OWN ' +
        'clip on the track ABOVE its shot\'s clip (same start and length; a new track is added if none is free) — the ' +
        'shot\'s own clip is not changed. After a Matte or Merge-over send the app LOOKS at the timeline\'s picture there ' +
        '(lookAtTimelineFrame) and reports what it saw — say only that. Give the card id (from addToolCard). Refused when nothing has ' +
        'been made on the card yet — run makeToolCard first.',
    classification: 'reversible',
    params: [
        { id: 'cardId', type: 'string', description: 'The tool card id on the canvas (or give binAssetId instead).' },
        { id: 'binAssetId', type: 'string', description: 'Instead of a card: a clip-tool result that is only in the Bin (perfTransfer — e.g. Wan Animate Replace) → a NEW version of the shot its source clip came from. The Bin id perfTransfer returned.' },
        { id: 'shotId', type: 'string', description: 'Only with binAssetId, when the Bin item does not record its shot (made before that was kept): the shot/segment id the director names (readTimeline). A shot the item DOES record always wins.' },
        { id: 'resultId', type: 'string', description: "Optional (Grade / finishing cards): which of the card's results to send — a result id from the card's v1, v2… list. Picked on the card exactly like its own v-picker, then sent. Absent = the result the card shows now. A wrong id is refused with the card's real result ids." },
    ],
    paidWhen: sendLooks,
    // G3: a paid send's pay card (the target check puts the card's name in place of its id).
    ask: (args) => /^matte-/.test(String(args.cardId ?? '')) ?
        `Put ${String(args.cardId)}'s see-through cut-out on the track above its shot's clip (same start and length), then look at the timeline's picture there (a small paid look on your AI key)? One Ctrl+Z takes the placing back.`
        : `Send ${String(args.cardId ?? 'this card')}'s result to its background shot as a NEW version, then look at the timeline's picture there (a small paid look on your AI key)? Its older versions stay (setClipVersion goes back).`,
    // leftovers-ad 4 (live 2026-11-26: after a failed place the AD sent the upscale onto Shot 1A as version 3, unasked):
    // a new version CHANGES what the shot plays on the timeline → ask first, always (never a silent swap for a failed step).
    destroys: async (args) => {
        const binId = String(args.binAssetId ?? '').trim();
        if (binId && !String(args.cardId ?? '').trim()) return `Send this Bin clip to the timeline as a NEW version of the shot it was made from? The shot plays the new version from then on; its older versions stay (setClipVersion goes back).`;
        const cardId = String(args.cardId ?? '').trim();
        if (!cardId) return null; // run() refuses loudly
        const { cardName } = await import('./ad-muybridge-doors');
        const n = await cardName(cardId);
        if (/^matte-/.test(cardId)) return `Put ${n === 'this card\'s clip' ? 'this Matte card' : n}'s see-through cut-out on the track above its shot's clip (same start and length)? The shot's own clip is not changed. Then I look at the timeline's picture there (a small paid look on your AI key). One Ctrl+Z takes it back.`;
        return `Send ${n === 'this card\'s clip' ? 'this tool card' : n}'s result to the timeline as a NEW version of its shot? The shot plays the new version from then on; its older versions stay (setClipVersion goes back). One Ctrl+Z takes it back.`;
    },
    run: async (args) => {
        const cardId = String(args.cardId ?? '').trim();
        const resultId = String(args.resultId ?? '').trim();
        const binAssetId = String(args.binAssetId ?? '').trim();
        if (!cardId && binAssetId) {
            const { sendBinResultToShot, liveSendBinResultDeps } = await import('@/components/vpb/ltx/send-result-to-shot');
            const b = await sendBinResultToShot(binAssetId, await liveSendBinResultDeps(), String(args.shotId ?? '').trim() || undefined);
            if (b.ok === false) return { ok: false, message: b.error, data: { binAssetId } };
            const shot = await liveShotName(b.segmentId);
            const { useSegments } = await import('@/stores/segment-store');
            const after = await afterSendWords(useSegments.getState().segments.find((x) => x.id === b.segmentId)?.clipId, shot);
            return { ok: true, message: `Put the Bin clip on ${shot} as a new version (checked: the shot now has it). setClipVersion goes back.${after.message}`, say: `Put it on ${shot} as a new version.${after.say}`, data: { binAssetId, segmentId: b.segmentId, mediaKey: b.mediaKey, video: { mediaKey: b.mediaKey }, ...(after.off ? { clipOff: after.off } : {}) } };
        }
        if (!cardId) return { ok: false, message: 'Which tool card? Give its card id (addToolCard returns it).' };
        const deps = toolCardRunDeps();
        if (deps === 'no-door') return { ok: false, message: NO_RUN_DOOR };
        if (!deps) return { ok: false, message: NO_CANVAS_CARDS };
        const node = deps.getNodes().find((n) => n.id === cardId);
        if (!node) return { ok: false, message: `There is no card "${cardId}" on the canvas.` };
        const kind = toolCardKindOf(node);
        if (!kind) return { ok: false, message: `Card "${cardId}" is not a Matte, Merge or finishing tool card.` };
        if (kind === 'matte') {
            // matte-to-timeline: the card's own Send button's function — a layer above the shot's clip, never a version.
            if (resultId) {
                const results = (node.data?.versions as Array<{ id: string; mediaKey: string }> | undefined) ?? [];
                const picked = results.find((v) => v.id === resultId);
                if (!picked) return { ok: false, message: `Card "${cardId}" has no result "${resultId}". Its results: ${results.map((v, i) => `v${i + 1} = ${v.id}`).join(', ') || 'none yet — run makeToolCard first'}.` };
                if (node.data?.resultMediaKey !== picked.mediaKey) deps.updateCardData(cardId, { resultMediaKey: picked.mediaKey });
            }
            const { sendMatteCardToTimeline, liveSendMatteDeps } = await import('@/components/vpb/ltx/matte-card-run');
            const m = await sendMatteCardToTimeline(cardId, await liveSendMatteDeps(deps));
            if (!m.ok) return { ok: false, message: m.error, data: { cardId } };
            const shot = await liveShotName(m.segmentId);
            const where = m.trackName ? `on ${m.trackName}, above ${shot}` : `on the track above ${shot}`;
            const after = await afterSendWords(m.clipId, `the cut-out on ${m.trackName ?? 'the track above'}`);
            // G4: the send's own check LOOKS at the composite picture (all tracks) in the middle of the cut-out clip.
            const look = await lookAtClipMiddle(m.clipId, 'This clip was keyed (background removed). Does the subject show over a scene, with NO green (or other solid) background left? Answer yes or no first, then what you see.');
            return {
                ok: true,
                message: `Put the Matte card's see-through cut-out ${where} (same start and length, its own clip ${m.clipId ?? ''}). ${shot}'s clip is unchanged. It plays as WebM VP9 with alpha; the Premiere / DaVinci package carries its ProRes 4444 with alpha.${after.message} ${lookWords(look)}`,
                say: `Put the cut-out ${where} — the picture under it shows through.${after.say}`,
                data: { cardId, kind, segmentId: m.segmentId, clipId: m.clipId, track: m.trackName, mediaKey: m.previewKey, masterKey: m.masterKey, look: look.ok ? (look as { data?: unknown }).data : { failed: look.message } },
            };
        }
        if (kind === 'merge' && resultId) {
            return { ok: false, message: `A Merge card keeps one result (no v1, v2… list), so there is no result "${resultId}" to pick — leave resultId out to send the one it shows.` };
        }
        // TOOLS-AD3: a named result is picked with the card's OWN v-picker write (MuybridgeGradeNode /
        // MuybridgeFinishingNode `onPick` → updateNodeData(id, { resultMediaKey })) — then the SAME Send door.
        if (resultId) {
            const results = (node.data?.versions as Array<{ id: string; mediaKey: string }> | undefined) ?? [];
            const picked = results.find((v) => v.id === resultId);
            if (!picked) {
                const list = results.map((v, i) => `v${i + 1} = ${v.id}`).join(', ');
                return { ok: false, message: `Card "${cardId}" has no result "${resultId}". Its results: ${list || 'none yet — run makeToolCard first'}.` };
            }
            if (node.data?.resultMediaKey !== picked.mediaKey) deps.updateCardData(cardId, { resultMediaKey: picked.mediaKey });
        }
        const sentKey = deps.getNodes().find((n) => n.id === cardId)?.data?.resultMediaKey;
        let r: { ok: true; segmentId: string; turnedOffLine?: string; turnedOff?: string[] } | { ok: false; error: string };
        let cardName: string;
        if (kind === 'merge') {
            const { sendMergeResultToTimeline, liveMergeSendExtras } = await import('@/components/vpb/ltx/merge-card-run');
            const { addSegmentVersion } = await import('@/components/vpb/ltx/muybridge-handle');
            r = await sendMergeResultToTimeline(cardId, { ...deps, addSegmentVersion, ...(await liveMergeSendExtras()) });
            cardName = 'Merge';
        } else {
            const spec = kind === 'grade' ? GRADE_CARD : FINISHING_CARDS[kind];
            const { sendFinishingCardToTimeline } = await import('@/components/vpb/ltx/finishing-card-run');
            const { addSegmentVersion } = await import('@/components/vpb/ltx/muybridge-handle');
            r = await sendFinishingCardToTimeline(spec, cardId, { ...deps, addSegmentVersion });
            cardName = spec.name;
        }
        if (!r.ok) return { ok: false, message: r.error, data: { cardId } };
        const { useSegments } = await import('@/stores/segment-store');
        const { segmentVersionsNewestFirst } = await import('@/lib/segments');
        const seg = useSegments.getState().segments.find((s) => s.id === r.segmentId);
        const latest = seg ? segmentVersionsNewestFirst(seg)[0] : undefined;
        const shot = await liveShotName(r.segmentId);
        const tail = latest && seg ? ` — it now shows ${versionWords(versionNumber(seg, latest.id), latest.name)}` : ' as a new version';
        // merge-over: a green-screen Merge is checked by EYE on the composite picture ("Leo over the bedroom, no green left").
        const over = kind === 'merge' && !!node.data?.mergeOverMatteId;
        const off = r.turnedOffLine ? ` ${r.turnedOffLine}` : '';
        const after = await afterSendWords(seg?.clipId, shot);
        const look = over ? await lookAtClipMiddle(seg?.clipId, `This shot should be a keyed subject merged over the ${shot} background. Is the subject over that scene with NO green (or other solid) background left? Answer yes or no first, then what you see.`) : null;
        return {
            ok: true,
            message: `Sent the ${cardName} card's result to ${shot}${tail}.${off}${after.message}${look ? ` ${lookWords(look)}` : ''}`,
            say: `Sent it to ${shot}${tail}.${off}${after.say}`,
            data: { cardId, kind, segmentId: r.segmentId, mediaKey: sentKey, ...(after.off ? { clipOff: after.off } : {}), ...(r.turnedOff ? { turnedOff: r.turnedOff } : {}), version: latest ? { id: latest.id, name: latest.name } : undefined, ...(look ? { look: look.ok ? (look as { data?: unknown }).data : { failed: look.message } } : {}) },
        };
    },
};

export const listClipVersions: ADTool = {
    key: 'listClipVersions',
    area: 'muybridge',
    label: 'List a clip\'s version history',
    reads: true,
    description:
        'List a timeline shot\'s clip version history — the SAME versions its number badge menu shows, newest ' +
        'first: each one\'s id, its name, who/what made it, and whether it is the one currently showing. Give ' +
        'the shot/segment id (from readTimeline). No versions yet (0 or 1) is not an error — it just means no ' +
        'tool has run on this clip. Switch with setClipVersion; copy one to a track above with ' +
        'putClipVersionAbove. Free, changes nothing.',
    classification: 'reversible',
    params: [
        { id: 'segmentId', type: 'string', required: true, description: 'The shot/segment id from readTimeline.' },
    ],
    run: async (args) => {
        const segmentId = String(args.segmentId ?? '').trim();
        if (!segmentId) return { ok: false, message: 'Which shot? Give its segment id (readTimeline lists them).' };
        const { useSegments } = await import('@/stores/segment-store');
        const { segmentVersionsNewestFirst } = await import('@/lib/segments');
        const seg = useSegments.getState().segments.find((s) => s.id === segmentId);
        if (!seg) return noShot(segmentId);
        const versions = segmentVersionsNewestFirst(seg);
        const shot = await liveShotName(segmentId);
        if (!versions.length) return { ok: true, message: `${shot} has no version history yet — no tool has run on its clip.`, say: `${shot} has no version history yet.`, data: { segmentId, versions: [] } };
        const lines = versions.map((v) => `version ${versionNumber(seg, v.id).n} \u00b7 ${v.id}: "${v.name}" \u00b7 made by ${v.madeBy}${seg.currentVersionId === v.id ? ' \u00b7 ACTIVE' : ''}`);
        const active = versions.find((v) => v.id === seg.currentVersionId);
        return {
            ok: true,
            message: `${shot}'s clip has ${versions.length} version${versions.length === 1 ? '' : 's'} (newest first; version 1 = the oldest):\n${lines.join('\n')}`,
            say: `${shot} has ${versions.length} version${versions.length === 1 ? '' : 's'}${active ? `; it shows ${versionWords(versionNumber(seg, active.id), active.name)}` : ''}.`,
            data: { segmentId, versions: versions.map((v) => ({ id: v.id, number: versionNumber(seg, v.id).n, name: v.name, madeBy: v.madeBy, active: seg.currentVersionId === v.id })) },
        };
    },
};

export const setClipVersion: ADTool = {
    key: 'setClipVersion',
    area: 'muybridge',
    label: 'Switch a clip\'s version',
    description:
        'Switch which version a timeline shot\'s clip shows — the SAME as clicking a row in the clip\'s number ' +
        'badge menu. Give the shot/segment id and a version id from listClipVersions. Ctrl+Z switches the clip ' +
        'back but the badge keeps showing the new version — to switch back fully, call this again with the old version id.',
    classification: 'reversible',
    params: [
        { id: 'segmentId', type: 'string', required: true, description: 'The shot/segment id from readTimeline.' },
        { id: 'versionId', type: 'string', required: true, description: 'A version id from listClipVersions.' },
    ],
    run: async (args) => {
        const segmentId = String(args.segmentId ?? '').trim();
        const versionId = String(args.versionId ?? '').trim();
        if (!segmentId) return { ok: false, message: 'Which shot? Give its segment id (readTimeline lists them).' };
        if (!versionId) return { ok: false, message: 'Which version? Give a version id (listClipVersions lists them).' };
        const { useSegments } = await import('@/stores/segment-store');
        const seg = useSegments.getState().segments.find((s) => s.id === segmentId);
        if (!seg) return noShot(segmentId);
        if (!(seg.versions ?? []).some((v) => v.id === versionId)) {
            const ids = (seg.versions ?? []).map((v) => `${v.id} ("${v.name}")`).join(', ');
            return { ok: false, message: `"${versionId}" is not a version of this clip. Its versions: ${ids || 'none — this clip has no version history yet'}.` };
        }
        const { setSegmentVersion } = await import('@/components/vpb/ltx/muybridge-handle');
        const r = setSegmentVersion(segmentId, versionId);
        if (!r.ok) return { ok: false, message: r.error };
        const shot = await liveShotName(segmentId);
        const words = versionWords(versionNumber(seg, r.version.id), r.version.name);
        // card-source-take-2 (live 2026-12-10: "⚠ Not asked for: 1 timeline clip changed" on the director's own "switch to
        // Take 1"): the switch IS a change to the shot's timeline clip + its card — named here (`takeClipId`, never `clipId`:
        // that is the landing check's "a new file is on the clip" claim) so the before/after check counts them as the job.
        return { ok: true, message: `${shot}'s clip now shows ${words}. A Change it card wired to this shot still sends ITS OWN take — wire it with setToolCard take.`, say: `${shot} now shows ${words}.`,
            data: { segmentId, versionId: r.version.id, shotCardId: `segment-${segmentId}`, ...(seg.clipId ? { takeClipId: seg.clipId } : {}) } };
    },
};

export const putClipVersionAbove: ADTool = {
    key: 'putClipVersionAbove',
    area: 'muybridge',
    label: 'Put a clip version on the track above',
    description:
        'Copy one of a timeline shot\'s clip versions onto a NEW clip on a track above — the SAME as "Put this ' +
        'version on a track above" in the clip\'s number badge menu. ADD only: the shot\'s own clip and its ' +
        'current version are never touched. Give the shot/segment id and a version id from listClipVersions.',
    classification: 'reversible',
    params: [
        { id: 'segmentId', type: 'string', required: true, description: 'The shot/segment id from readTimeline.' },
        { id: 'versionId', type: 'string', required: true, description: 'A version id from listClipVersions.' },
    ],
    run: async (args) => {
        const segmentId = String(args.segmentId ?? '').trim();
        const versionId = String(args.versionId ?? '').trim();
        if (!segmentId) return { ok: false, message: 'Which shot? Give its segment id (readTimeline lists them).' };
        if (!versionId) return { ok: false, message: 'Which version? Give a version id (listClipVersions lists them).' };
        const { useSegments } = await import('@/stores/segment-store');
        const seg = useSegments.getState().segments.find((s) => s.id === segmentId);
        if (!seg) return noShot(segmentId);
        const version = (seg.versions ?? []).find((v) => v.id === versionId);
        if (!version) {
            const ids = (seg.versions ?? []).map((v) => `${v.id} ("${v.name}")`).join(', ');
            return { ok: false, message: `"${versionId}" is not a version of this clip. Its versions: ${ids || 'none — this clip has no version history yet'}.` };
        }
        const { putSegmentVersionOnTrackAbove } = await import('@/components/vpb/ltx/muybridge-handle');
        const r = await putSegmentVersionOnTrackAbove(segmentId, versionId);
        if (!r.ok) return { ok: false, message: r.error };
        const shot = await liveShotName(segmentId);
        const name = version.name;
        const words = versionWords(versionNumber(seg, versionId), name);
        return {
            ok: true,
            message: `Put ${words} of ${shot} on a new clip on a track above it (track ${r.trackId}). ${shot}'s own clip is unchanged.`,
            say: `Put ${words} of ${shot} on a new track above it — ${shot}'s own clip is unchanged.`,
            data: { segmentId, versionId, trackId: r.trackId, name },
        };
    },
};

'use client';
/* ═══════════════════════════════════════════════════════════════
   Story Town items inside LTX's right-click menus (2026-10-16).
   Same look as LTX's own items (zinc menu rows) so it reads as one app.
   Every AI item: visible always; greyed WITH the reason when the user's keys
   can't do it (house rule: tools always visible, "needs a <provider> key").
   ═══════════════════════════════════════════════════════════════ */
import { FILE_CHECK, FILE_MAY_BE_WRONG } from './take-file-repair';
import { finishMenu, clipFactsOf, type FinishMenu, type ClipFacts } from './finish-choices';
import { sourceSizeOf } from './source-size';
import { FinishRows, UpscaleRows, type RowLook } from './FinishUpscaleRows';
import { useOutputAspect } from '@/stores/output-aspect-store';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFitToWindow } from '@ltx-editor/views/editor/use-fit-to-window';
import { iconly } from '@/components/icons/iconly-component';
import { CLIP_MENU_TOOLS, CLIP_TOOL_GROUPS, RUNS_BADGE, RUNS_HINT, type ClipTool, type ClipToolId } from '@/lib/clip-tools';
import { gpuTool, gpuToolMakes, gpuMakesText, type GpuOutputSize } from '@/lib/ltx-gpu-tools';
import { useToastStore } from '@/stores/toast-store';
/* StoryTown's own yes/no box — see src/components/ui/confirm-host.tsx (window.confirm is the grey
   browser box and it FREEZES the page; never use it again). */
import { askConfirm } from '@/components/ui/confirm-host';
/* Iconly icons (licensed set) — 2026-10-17. */
const Film = iconly('menuShot'), Wand2 = iconly('imageEdit'), ImagePlus = iconly('saveFrame'), Replace = iconly('replaceFile');
const Mic = iconly('tosound'), ChevronRight = iconly('next'), Trash2 = iconly('trash'), Reuse = iconly('refresh');
const X = iconly('cancelJob'), Upload = iconly('importMedia'), MonitorPlay = iconly('monitor'), Maximize2 = iconly('fullScreen'), ZoomIn = iconly('fitTimeline');
import type { Asset, TimelineClip } from '@ltx-editor/types/project-model';
import { useEditorMenus } from './editor-menus-context';
import { pickVideoProvider } from './clip-ai';
import { videoCell, videoCellLine } from './video-cell';
import { useSegments } from '@/stores/segment-store';
/* The canvas wires each shot is plugged into (rebuilt from the graph every pass). Read here so
   the Unlink door can hand the shot's real inputs to `unlinkShots` — same facts the canvas pass
   uses. The store imports nothing of ours, so this is a plain leaf import (no cycle). */
import { useSegmentWired } from '@/stores/segment-wired-store';
import { modeFollowsInputs } from './segment-provider-pick';
import { DERIVED_VIDEO_JOBS, jobFromInputs, canonicalLength } from '@/lib/segments';
import { DEFAULT_EVEN_COUNT, GREY_MARKERS_REASON, inputFactsOf, keepModelPick, linkedShotsOf, linkShotToSound, soundSourceIn, unlinkShots } from '@/lib/segments';
import type { Job } from '@/lib/capability-map';
/* The ONE unlink door for a single shot's sound — the shot box menu and the AD tool both call it. */
import { cantPlayWords } from './ltx-persist';
import { unlinkShotFromSound as handleUnlinkShotFromSound, getTakeRecipeFiller, getSoundClipSender, getToolCardAdder, getModifierCardForClip, landCardAndShow } from './muybridge-handle';
import { appToast } from '@/hooks/use-app-toast';
/* Re-export so callers that already import it from this module keep working; the local name (used by
   `unlinkShotsOfClip` below) is imported directly — an `export {…} from` does NOT bind it locally. */
import { pickAllowsJob } from '@/lib/segments';
import { FINISHING_CARDS, FINISHING_KINDS } from '@/components/vpb/finishing-cards';
import type { ToolCardKind } from './tool-card-door';
import { openGpuToolWindow } from './GpuToolWindow';
const LinkIcon = iconly('link'), UnlinkIcon = iconly('unlink');

/* The menu rows live in ./menu-rows (STEP 2: the shot list's row menu wears the same rows). */
import { Row, Label, Line, MenuFolder, ToolButton } from './menu-rows';
import { takeLabel, takeRowWords, takeHeaderName, takeNeedsRecipe } from './take-label';
import { REUSE_LABEL, REUSE_HINT } from './take-reuse';
export { Row, Label, Line };


/** Shown in the final design now; connected one by one next (each with a real test). Loud, never silent. */
export function notConnectedYet(t: ClipTool) {
    // A WORKING tool reached from a place that has no runner for it (e.g. Restyle from a shot card)
    // says where it runs — never "not working yet" for a tool that works (M-TOOLS-WIRE 2026-11-08).
    if (t.wired) {
        useToastStore.getState().showToast(`${t.name}: right-click this shot's clip on the timeline — it runs from there.`, 'info');
        return;
    }
    useToastStore.getState().showToast(`${t.name} ${RUNS_HINT[t.runs]} — it's being connected next, not working yet.`, 'info');
}

/** NO DEAD ROWS (owner 2026-12-08): a row's click that fails says so LOUDLY — a red toast, which the Bell's logger
 *  (sonner-logger) also writes to the error log (st:error-log). Never a click that does nothing. */
export function clipRowFailed(name: string, why: string): void {
    appToast.error(`${name}: ${why}`, undefined, 'clip menu');
}

/** M-TOOLS-WIRE (2026-11-08) + CHANGE-IT CARDS (owner GO 2026-12-08): a tool that IS a canvas card adds that card wired
 *  to the clip — from the timeline clip menu, the shot card's right-click and the shot's Properties grid alike — and then
 *  SHOWS it (landCardAndShow: the Canvas comes forward, the card is selected, framed and flashed).
 *  · a "Change it" row (`t.modifier`) → the EXISTING modifier card (Restyle, Performance Reimagination, Relight…), its
 *    words / engine preset (Day to Night = the Relight card with its words and its your-GPU engine);
 *  · a finishing / Matte / Merge / Grade row (`t.card`) → the ONE tool-card adder the AD's addToolCard also calls;
 *  · a your-GPU row → the GPU tool window (the ONE runner).
 *  Returns false when `t` is none of these (the caller handles it). */
/** A "Change it" row → its card wired to the clip, landed and shown. THE one adder: the clip menu (below) and the AD's
 *  addToolCard kind 'change' both call it (one action, two doors). */
export function addChangeCardToClip(t: ClipTool, clipId: string | null | undefined): { ok: true; cardId: string; reused: boolean } | { ok: false; error: string } {
    if (!t.modifier) return { ok: false, error: `${t.name} is not a Change it row.` };
    if (!clipId) return { ok: false, error: 'make the shot first — a tool changes a finished clip.' };
    const door = getModifierCardForClip();
    if (!door) return { ok: false, error: 'the Canvas is not open — open Muybridge, then try again.' };
    const own = gpuTool(t.id);
    const r = door(t.modifier, clipId, { prompt: t.preset, preferredProvider: own?.ready ? `comfyui|${own.recipe}` : t.engine });
    if (!r.ok) return { ok: false, error: r.error };
    landCardAndShow(r.cardId);
    return { ok: true, cardId: r.cardId, reused: !!r.reused };
}

export function addToolCardToClip(t: ClipTool, clipId: string | null | undefined, outputSize?: GpuOutputSize): boolean {
    if (t.modifier) {
        const r = addChangeCardToClip(t, clipId);
        if (!r.ok) { clipRowFailed(t.name, r.error); return true; }
        useToastStore.getState().showToast(r.reused ? `${t.name}: this clip already has that card — it is shown on the Canvas.`
            : `${t.name}: a card wired to this clip is on the Canvas — pick the engine and press Make it there.`, 'success');
        return true;
    }
    // LTX GPU tools (2026-11-11): every clip menu already calls this first, so the ONE runner
    // (use-segment-runner runGpuTool — also the AD's runGpuTool) is reached from every door.
    // outputSize '4K' = the row's 4K choice (SDR to HDR · 4K → its at4k recipe).
    const base = gpuTool(t.id);
    const gpu = outputSize === '4K' && base?.at4k ? base.at4k : base;
    if (gpu) {
        if (!gpu.ready) useToastStore.getState().showToast(`${t.name} isn't available yet: ${gpu.reason ?? 'not tested on the GPU'}.`, 'warning');
        else if (!clipId) clipRowFailed(t.name, 'make the shot first — a tool changes a finished clip.');
        else {
            // The GPU tool window: the Prompt (when the words ARE the tool) + the recipe's maker settings; nothing to
            // choose → it runs at once. Cancel / empty words = nothing runs.
            void openGpuToolWindow({ toolId: t.id, clipId, outputSize }).catch((e) => clipRowFailed(t.name, e instanceof Error ? e.message : String(e)));
        }
        return true;
    }
    if (!t.card) return false;
    const fn = getToolCardAdder();
    const r = !clipId ? { ok: false as const, error: 'Make the shot first — a tool changes a finished clip.' }
        : fn ? fn(t.card, clipId) : { ok: false as const, error: 'Open the canvas first — the tool card lives there.' };
    const card = t.name.replace(/…$/, ''); // "Upscale…" (a row that opens a list) → the card's own name
    if (!r.ok) { clipRowFailed(card, r.error || `couldn’t add the ${card} card.`); return true; }
    landCardAndShow(r.cardId);
    useToastStore.getState().showToast(`Added ${/^[AEIOU]/i.test(card) ? "an" : "a"} ${card} card, wired to this clip — pick its engine and press Make it there.`, 'success');
    return true;
}

/** The change-this-clip tools, grouped, with their Iconly icons. Used by the timeline clip menu
 *  and the shot card's right-click menu so both always show the same tools.
 *  `hide`: tool ids to drop entirely from the list (not grey — gone), e.g. "Make it 4K" on a
 *  non-LTX or unfinished take — it's not a choice there, so it isn't a row there. */
/** HONESTY (the card says the real W×H and length BEFORE the click): a your-GPU row on a clip of known size says
 *  what it makes (gpuToolMakes — the run's own numbers); a grayed GPU row says its real reason.
 *  A row that only ADDS a card (`runs: 'card'` — Relight, Day to Night, Clean Plate, Water…) says only its name: the
 *  engine and size are picked ON the card (owner 2026-12-08). Lock: card-rows-no-size-lock.test.ts. */
export function gpuRowWords(t: ClipTool, source?: { width?: number; height?: number; seconds?: number }, at4k = false): { label: string; hint?: string } {
    if (t.runs === 'card') return { label: t.name };
    const g = at4k ? gpuTool(t.id)?.at4k : gpuTool(t.id);
    const name = !gpuTool(t.id)?.at4k ? t.name : `${t.name} · ${at4k ? '4K' : 'Normal'}`; // a row with a size choice says which
    if (!g) return { label: name };
    if (!g.ready) return { label: name, hint: `${t.what} — not available yet: ${g.reason ?? 'not tested on the GPU'}` };
    if (!source?.width || !source.height) return { label: name };
    const makes = gpuMakesText(gpuToolMakes(g, { width: source.width, height: source.height, seconds: source.seconds }, { outputSize: '4K' }));
    return { label: `${name} · ${makes.replace('makes ', '→ ')}`, hint: `${t.what} — ${makes} from this ${source.width}×${source.height} clip — ${RUNS_HINT[t.runs]}` };
}

/** A row's hover words (owner 2026-12-08: never "runs with your LTX key"): a card row says only what the tool DOES
 *  (owner 2026-12-15: no "adds a tool card… nothing runs until Make it" mechanics); a row not connected yet is greyed
 *  and says so plainly. Lock: menu-hints-no-mechanics-lock.test.ts. */
export function clipRowHint(t: ClipTool): string {
    if (!t.wired) return `${t.what} — not connected yet, so it can't be clicked`;
    return t.runs === 'card' ? t.what : `${t.what} — ${RUNS_HINT[t.runs]}`;
}

/** The timeline menu's own row look for the Finish… / Upscale… submenus (Row + Label + st-menu__note — no new styles). */
const menuLook = (t: ClipTool): RowLook => ({
    item: (p) => <Row key={p.key} icon={iconly(t.icon)} label={p.label} badge={p.side} hint={p.hint} disabled={p.disabled} onClick={p.onClick} />,
    head: (text) => <Label key={`h-${text}`}>{text}</Label>,
    note: (text, key) => <div key={key ?? text} className="st-menu__note">{text}</div>,
});

export function ClipToolRows({ on, busy, close, run, hide, source, finish, segmentId, clipId, aspect, cantSend }: { on: 'video' | 'audio'; busy?: boolean; close: () => void; run: (t: ClipTool, outputSize?: GpuOutputSize) => void; hide?: readonly ClipToolId[];
    /** imported-clip: why this clip's file can't be sent to any tool (ltx-persist `cantPlayWords` — MXF…) — every row greys
     *  with it BEFORE the click, never an error after. */
    cantSend?: string | null;
    /** The clip's own size — GPU rows say the real W×H they make before the click. */
    source?: { width?: number; height?: number; seconds?: number };
    /** FINISH vs UPSCALE (owner GO 2026-12-08): the Finish… submenu of THIS take's model (finish-choices `finishMenu`);
     *  null / absent = that model has no finish → no Finish… row at all. */
    finish?: FinishMenu | null; segmentId?: string; clipId?: string; aspect?: string }) {
    const tools = CLIP_MENU_TOOLS.filter(t => t.on === on && !hide?.includes(t.id) && (t.id !== 'make-it-4k' || (!!finish && !!segmentId)));
    const clip: ClipFacts = { w: source?.width, h: source?.height, seconds: source?.seconds };
    const groups = CLIP_TOOL_GROUPS.filter(g => tools.some(t => t.group === g));
    // 25 tools don't fit a laptop screen as one list (2026-10-18), so each group is a FOLDER that opens to the side on
    // hover (owner GO 2026-12-11; MenuFolder — fixed-position, so the menu's scroll box can't clip it), one at a time.
    // Owner 2026-12-09: EVERY group starts CLOSED each time the menu opens (the menu unmounts on close).
    const [openGroup, setOpenGroup] = React.useState<string>('');
    return (
        <>
            {groups.map(g => {
                const rows = tools.filter(t => t.group === g);
                return (
                    <MenuFolder key={g} title={g} count={rows.length} open={openGroup === g}
                        onOpen={(o) => setOpenGroup(cur => (o ? g : cur === g ? '' : cur))}>
                        {rows.flatMap(t => t.id === 'make-it-4k' && finish && segmentId ? [<FinishRows key={t.id} menu={finish} segmentId={segmentId} disabled={busy} close={close} look={menuLook(t)} hint={t.what} />]
                            : t.id === 'upscale' ? [<UpscaleRows key={t.id} clipId={clipId} clip={clip} aspect={aspect ?? '16:9'} disabled={busy || !!cantSend} close={close} look={menuLook(t)} hint={cantSend ? `${t.what} — ${cantSend}` : t.what} />]
                            : (gpuTool(t.id)?.at4k ? [false, true] : [false]).map((k4) => { const w = gpuRowWords(t, source, k4); return (
                            <Row key={t.id + (k4 ? '-4k' : '')} icon={iconly(t.icon)} label={w.label} disabled={busy || !t.wired || !!cantSend} badge={RUNS_BADGE[t.runs] || undefined}
                                hint={cantSend ? `${t.what} — ${cantSend}` : w.hint ?? clipRowHint(t)}
                                onClick={() => { close(); try { run(t, k4 ? '4K' : undefined); } catch (e) { clipRowFailed(t.name, e instanceof Error ? e.message : String(e)); } }} />
                        ); }))}
                    </MenuFolder>
                );
            })}
        </>
    );
}

const NEEDS_VIDEO_KEY = 'Needs a video key — add Google, fal.ai, LTX, Runway or Kling in Settings → Keys';

/** Replace… — a button in the Edit row (owner GO 2026-12-11), for every clip kind but text / adjustment. */
export function StoryTownReplace({ contextClip, close }: { contextClip: TimelineClip; close: () => void }) {
    const m = useEditorMenus();
    if (!m || contextClip.type === 'text' || contextClip.type === 'adjustment') return null;
    return (
        <ToolButton icon={Replace} label="Replace" testId="replace" tip="Replace… — swap this clip for a file from your computer (linked, not uploaded)"
            onClick={() => { close(); void m.replaceFromDisk(contextClip.id); }} />
    );
}

/** "Use this frame" time (source seconds): the playhead when it is ON the clip, else the frame under the right-click
 *  (owner 2026-12-11: the playhead elsewhere used to clamp to the clip's first frame → "0.00 s"). Lock: clip-menu-short-lock. */
export function frameTimeInClip(clip: Pick<TimelineClip, 'startTime' | 'duration' | 'trimStart' | 'speed'>, playhead: number, clickTime?: number): number {
    const on = (t: number) => t >= clip.startTime && t <= clip.startTime + clip.duration;
    const t = on(playhead) || clickTime === undefined ? playhead : clickTime;
    return Math.max(0, Math.min(clip.duration, t - clip.startTime)) * (clip.speed || 1) + clip.trimStart;
}

/** The AI section of the single-clip menu, by clip kind. */
export function StoryTownClipTools({
    contextClip, liveAsset, close, isRegenerating, handleCancelRegeneration, clickTime,
}: {
    contextClip: TimelineClip; liveAsset: Asset; close: () => void; isRegenerating: boolean;
    handleCancelRegeneration: () => void;
    /** Timeline seconds under the right-click (the menu's opening point). */
    clickTime?: number;
    createVideoFromAudio: () => void;
}) {
    const m = useEditorMenus();
    const [frameOpen, setFrameOpen] = useState(false);
    useEffect(() => { m?.refreshAvailability(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
    if (!m) return null;

    const av = m.availability;
    const isVideo = contextClip.type === 'video';
    const isImage = contextClip.type === 'image';
    const isAudio = contextClip.type === 'audio';
    const video = av ? pickVideoProvider(av, 'image-to-video') : null;
    const checking = !av;
    const why = checking ? 'Checking your keys…' : NEEDS_VIDEO_KEY;
    const busy = m.busyClipId === contextClip.id || isRegenerating;
    const at = frameTimeInClip(contextClip, m.currentTime(), clickTime);
    // SOURCE-SIZE TRUTH: the take this clip SHOWS (its measured pixels) — never liveAsset.width (the asset's first take).
    const shownTake = liveAsset.takes?.length ? liveAsset.takes[Math.max(0, Math.min(contextClip.takeIndex ?? liveAsset.activeTakeIndex ?? 0, liveAsset.takes.length - 1))] : liveAsset;
    const shownSize = sourceSizeOf(shownTake);
    // "Make it 4K" (the owner 2026-10-18; M-4K 2026-11-08): a row on EVERY finished video shot —
    // LTX (local GPU) re-renders in place; any other engine adds an Upscale card instead (same
    // `upscale4k` function, `use-segment-runner.ts`). Hidden entirely on an unfinished/no-shot clip.
    const seg4k = useSegments.getState().segments.find(s => s.clipId === contextClip.id);
    const is4kEligible = !!seg4k && seg4k.status === 'done';

    return (
        <>
            {contextClip.isRegenerating ? (
                <Row icon={X} iconClass="text-red-400" label="Cancel" onClick={() => { handleCancelRegeneration(); close(); }} />
            ) : null}

            {isImage && (
                <>
                    <Row icon={Film} iconClass="text-blue-400" label="Image to Video"
                        disabled={!video || busy} hint={video ? `Make it move with ${video.name}` : why}
                        onClick={() => {
                            close();
                            // VIDEO-GRID: the ask names what the run will use (videoCell) — engine · provider · size · length · price.
                            void videoCell({ job: 'image-to-video', seconds: contextClip.duration }).then((cell) => {
                                if ('error' in cell) { useToastStore.getState().showToast(cell.error, 'warning'); return; }
                                m.ask({ kind: 'animate', clipId: contextClip.id, atSec: 0, title: 'Animate this picture',
                                    hint: 'Describe the movement: what moves, the camera, the mood.', defaultPrompt: '', providerName: videoCellLine(cell) });
                            });
                        }} />
                    <Row icon={Wand2} iconClass="text-violet-400" label="Edit picture…"
                        hint="Open the picture editor (inpaint, expand, relight, upscale…) — the result becomes a new take"
                        onClick={() => { close(); void m.editPicture(contextClip.id); }} />
                </>
            )}

            {isVideo && (
                // ONE list of clip tools (src/lib/clip-tools.ts) — same as a shot card's right-click.
                <ClipToolRows on="video" busy={busy} close={close} source={{ width: shownSize?.w, height: shownSize?.h, seconds: liveAsset.duration }}
                    finish={is4kEligible ? finishMenu({ pick: seg4k.modelPick, takeSettings: liveAsset.takes?.[liveAsset.activeTakeIndex ?? 0]?.settings as Record<string, string> | undefined, aspect: seg4k.aspect || useOutputAspect.getState().aspect || '16:9', clip: clipFactsOf(shownTake, liveAsset.duration) }) : null}
                    segmentId={seg4k?.id} clipId={contextClip.id} aspect={seg4k?.aspect || useOutputAspect.getState().aspect || '16:9'}
                    cantSend={cantPlayWords(liveAsset)}
                    run={(t, size) => {
                    if (addToolCardToClip(t, contextClip.id, size)) return;
                    if (t.id === 'new-take') {
                        if (!video) { useToastStore.getState().showToast(why, 'warning'); return; }
                        void videoCell({ job: 'image-to-video', seconds: contextClip.duration }).then((cell) => {
                            if ('error' in cell) { useToastStore.getState().showToast(cell.error, 'warning'); return; }
                            m.ask({ kind: 'newTake', clipId: contextClip.id, atSec: 0, title: 'New take of this shot',
                                hint: 'Same first frame, new movement. Describe what should happen.', defaultPrompt: liveAsset.generationParams?.prompt ?? '', providerName: videoCellLine(cell) });
                        });
                        return;
                    }
                    // CHANGE-IT CARDS (owner GO 2026-12-08): Restyle / Reimagine land their Canvas card in addToolCardToClip
                    // above — the small text pop-ups are retired from this menu.
                    notConnectedYet(t);
                }} />
            )}

            {(isVideo || isImage) && (
                // A side folder like the tool groups (owner GO 2026-12-11) — fixed-position, so the scroll box can't clip it.
                <MenuFolder title={`Use this frame${isVideo ? ` · ${at.toFixed(2)} s` : ''}`} count={isVideo ? 3 : 2} open={frameOpen} onOpen={setFrameOpen}>
                    <Row icon={Wand2} iconClass="text-violet-400" label="Edit as a picture…"
                        hint="Open this frame in the picture editor; the clip becomes the edited picture (undo brings the video back)"
                        onClick={() => { close(); void m.editPicture(contextClip.id, at); }} />
                    {isVideo && (
                        <Row icon={Film} iconClass="text-blue-400" label="Image to Video (from this frame)"
                            disabled={!video || busy} hint={video ? `New shot from this frame (${video.name})` : why}
                            onClick={() => {
                                close();
                                m.ask({ kind: 'animate', clipId: contextClip.id, atSec: at, title: 'Animate from this frame',
                                    hint: 'The frame under the playhead starts the new shot. Describe the movement.', defaultPrompt: '', providerName: video!.name });
                            }} />
                    )}
                    <Row icon={ImagePlus} iconClass="text-amber-400" label="Save as a picture on the timeline"
                        hint="Puts this frame as a still on a free picture track, at the playhead"
                        onClick={() => { close(); void m.saveFrame(contextClip.id, isImage ? 0 : at); }} />
                </MenuFolder>
            )}

            {isAudio && (
                // Segments (2026-10-16): the sound becomes the source of a new shot, on a video track
                // right above it, for exactly its length (or the In/Out stretch if one is marked inside it).
                <Row icon={Mic} iconClass="text-emerald-400" label="Audio to Video"
                    hint="A segment over this stretch of sound opens in Muybridge — say what should happen, then pick a model"
                    onClick={() => { close(); m.segmentFromSound(contextClip.id); }} />
            )}
            {/* Create shots (2026-10-20): cut the sound into pieces, lock the track, new muted track under it */}
            {isAudio && (
                <CreateShotsMenu contextClip={contextClip} close={close} />
            )}
            {isAudio && <ClipToolRows on="audio" busy={busy} close={close} run={notConnectedYet} />}

            {/* Send this sound (or the razor-cut piece) to the CANVAS as a green sound card — the
                card points at the SAME media + in/out (no copy) and remembers this clip BY ID
                ("from timeline · 0:12"). ONE door: the LTX bridge's sendSoundClip handle. */}
            {isAudio && (
                <Row icon={Mic} iconClass="text-emerald-400" label="Send to Canvas"
                    hint="A green sound card holding exactly this piece — wire it into a shot to use this sound"
                    onClick={() => {
                        close();
                        const send = getSoundClipSender();
                        const r = send ? send(contextClip.id) : { ok: false as const, error: 'Muybridge isn’t open — open the canvas, then try again.' };
                        useToastStore.getState().showToast(
                            r.ok ? 'Sent to the canvas as a sound card — right-click it there to bring it back.' : (r.error || 'That sound couldn’t go to the canvas.'),
                            r.ok ? 'success' : 'warning',
                        );
                    }} />
            )}

        </>
    );
}

/** TAKE (owner 2026-12-11, "the take row jumps"): header "TAKE · <name>" (takeHeaderName: Original / the MODEL /
 *  "<tool> · model not recorded" / "maker not recorded" — the card only in the hover; ellipsis, full words + prompt on hover). Below, a FIXED row that never moves when stepping takes:
 *  [‹] n / N [›] · size · delete — fixed-width number box and size slot, tabular numbers, one line. ‹ and › are the
 *  SAME Iconly chevron (‹ = › mirrored; the set's `prev` is a return arrow). While the menu is open, [ and ] step
 *  takes. Same handlers as before (stepClipTake / delete). Lock: take-row-steady-lock. */
/** take-reuse (owner GO 2026-12-11): the take row's / Bin item's "↺ Reuse this recipe" — THE take-reuse `reuseTake`
 *  (the AD's reuseTakeRecipe calls the same). Says the result loudly either way; nothing runs. */
export async function reuseTakeClicked(which: import('./take-reuse').ReuseWhich): Promise<void> {
    try {
        const { reuseTake, REUSE_LABEL } = await import('./take-reuse');
        const r = await reuseTake(which);
        if (r.ok) appToast.success(`${REUSE_LABEL}: ${r.words}`);
        else clipRowFailed('Reuse this recipe', r.error);
    } catch (e) { clipRowFailed('Reuse this recipe', e instanceof Error ? e.message : String(e)); }
}

export function StoryTownTakeRow({ contextClip, liveAsset, handleClipTakeChange, handleDeleteTake, close }: {
    contextClip: TimelineClip; liveAsset: Asset;
    handleClipTakeChange: (clipId: string, d: 'prev' | 'next') => void;
    handleDeleteTake: (clipId: string) => void;
    close?: () => void;
}) {
    const takes = liveAsset.takes ?? [];
    const many = takes.length > 1;
    useEffect(() => {
        if (!many) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== '[' && e.key !== ']') return;
            const tag = (e.target as HTMLElement | null)?.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA') return;
            e.preventDefault(); e.stopPropagation();
            handleClipTakeChange(contextClip.id, e.key === '[' ? 'prev' : 'next');
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [many, contextClip.id, handleClipTakeChange]);
    const i = Math.max(0, Math.min(contextClip.takeIndex ?? liveAsset.activeTakeIndex ?? takes.length - 1, takes.length - 1));
    const take = takes[i];
    // take-recipe (owner 2026-12-11): a take shown with no size / no maker is measured + recovered ONCE and saved on it.
    const missing = takeNeedsRecipe(take);
    useEffect(() => { if (missing && take) void getTakeRecipeFiller()?.(liveAsset.id, take.path); }, [missing, liveAsset.id, take?.path]); // eslint-disable-line react-hooks/exhaustive-deps
    if (!takes.length) return null;
    const w = takeRowWords(take);
    const prompt = w.prompt || liveAsset.prompt.replace(/^Imported: /, '');
    // The full label (take-label `takeLabel`) + the prompt = the row's hover words (the long grey prompt line is gone).
    // take-file-repair: the one-time repair's word on this take's file (repaired / may be wrong) — hover + a line below.
    const fileCheck = take?.settings?.[FILE_CHECK];
    const tip = [takeLabel(i + 1, take), fileCheck && `File: ${fileCheck}`, prompt].filter(Boolean).join('\n');
    const name = takeHeaderName(i, take);
    const arrow = 'st-menu__take-arrow flex items-center justify-center';
    return (<>
        <div className="px-3 pt-1.5 pb-0.5 text-[9px] text-zinc-500 font-semibold tracking-widest select-none truncate" title={tip} data-take-header="">
            <span className="uppercase">Take</span>{name && <span className="normal-case tracking-normal text-zinc-400" data-take-name=""> · {name}</span>}
        </div>
        <div className="px-2 py-1 flex items-center gap-1.5 text-[11px] tabular-nums" title={tip} data-take-label="">
            <button type="button" className={arrow} disabled={!many || i === 0} title="Previous take  [" aria-label="Previous take"
                onClick={(e) => { e.stopPropagation(); handleClipTakeChange(contextClip.id, 'prev'); }}>
                <span className="inline-flex" style={{ transform: 'scaleX(-1)' }} data-take-icon="prev"><ChevronRight className="h-3.5 w-3.5" /></span></button>
            <span className="w-[42px] shrink-0 text-center text-zinc-300 whitespace-nowrap" data-take-n="">{i + 1} / {takes.length}</span>
            <button type="button" className={arrow} disabled={!many || i === takes.length - 1} title="Next take  ]" aria-label="Next take"
                onClick={(e) => { e.stopPropagation(); handleClipTakeChange(contextClip.id, 'next'); }}>
                <span className="inline-flex" data-take-icon="next"><ChevronRight className="h-3.5 w-3.5" /></span></button>
            <span className="w-[78px] shrink-0 text-zinc-400 whitespace-nowrap" data-take-size="">{w.size}</span>
            <button type="button" className={arrow} title={`${REUSE_LABEL}\n${REUSE_HINT}`} aria-label="Reuse this recipe" data-take-reuse=""
                onClick={(e) => { e.stopPropagation(); close?.(); void reuseTakeClicked({ clipId: contextClip.id, take: i + 1 }); }}>
                <Reuse className="h-3.5 w-3.5" /></button>
            {many && (
                <button onClick={async (e) => {
                    e.stopPropagation();
                    const takeNo = i + 1;
                    // StoryTown's own box (never window.confirm — that grey browser box freezes the page).
                    // Cancel does nothing: the delete runs only after an explicit yes.
                    if (await askConfirm({ message: `Delete take ${takeNo}?`, okLabel: 'Delete', danger: true })) handleDeleteTake(contextClip.id);
                }} className="st-menu__take-arrow ml-auto flex items-center justify-center text-zinc-500 hover:text-red-400" title="Delete this take">
                    <Trash2 className="h-3.5 w-3.5" />
                </button>
            )}
        </div>
        {fileCheck === FILE_MAY_BE_WRONG && <div className="px-3 pb-1 text-[10px] text-amber-400 truncate" title={tip} data-take-file-check="">⚠ This take&apos;s file may be wrong — check it</div>}
    </>);
}

/** Extra rows for the empty-timeline menu. */
export function StoryTownBackgroundTools({ close }: { close: () => void }) {
    const m = useEditorMenus();
    if (!m) return null;
    return (
        <>
            <Row icon={Upload} iconClass="text-sky-400" label="Import media here…" hint="Pictures, video, sound — linked from your computer, nothing uploaded"
                onClick={() => { close(); m.importMedia(); }} />
        </>
    );
}

/** The canvas / monitor menu (spot 5). */
export function StoryTownMonitorMenu({ x, y, close, empty }: { x: number; y: number; close: () => void; empty: boolean }) {
    const m = useEditorMenus();
    const ref = useRef<HTMLDivElement>(null);
    useFitToWindow(ref, x, y);
    if (!m) return null;
    return (
        <div ref={ref} className="fixed bg-zinc-800 border border-zinc-700 rounded-xl shadow-2xl py-1.5 z-[80] min-w-[220px] text-xs"
            style={{ left: x, top: y }} onMouseDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.preventDefault()}>
            <Row icon={Upload} iconClass="text-sky-400" label="Import media…" hint="Linked from your computer, nothing uploaded"
                onClick={() => { close(); m.importMedia(); }} />
            {!empty && (
                <>
                    <Line />
                    <Row icon={MonitorPlay} label="Canvas / Monitor" badge="Tab" onClick={() => { close(); m.toggleMonitor(); }} />
                    <Row icon={Maximize2} label="Full screen" badge="`" onClick={() => { close(); m.toggleFullscreen(); }} />
                    <Row icon={ZoomIn} label="Fit timeline to window" badge="\" onClick={() => { close(); m.fitTimeline(); }} />
                </>
            )}
        </div>
    );
}

/* ─── Shot ↔ sound Link / Unlink (t_67a9f769, 2026-10-21) ─────────────────────────────────
   The owner: "If it's linked and I delete, it deletes both. I can always undo. If they're
   unlinked, it only deletes what is selected. Like in Premiere."

   ONE action, TWO doors: this row is dropped into the clip right-click menu AND the Clip
   menu (buildMenuDefinitions), and the shot-box menu uses the same Segment store helpers.
   A shot is LINKED when its source is a sound clip and it was never un-linked
   (isSoundLinked). Unlink sets `soundUnlinked` (keeps the source memory); Link points the
   shot at a chosen sound clip and re-pairs it. */

/** Un-link every shot made from this sound clip (the clip menu's Unlink).
 *  Card KF-1: un-linking DROPS the sound from the card — the shot's job is re-derived from
 *  what is still plugged in (its panel first/last keys and any canvas wires), so it goes
 *  a2v → first-last-frame / i2v / t2v and the panel offers every other model again. */
export function unlinkShotsOfClip(clipId: string): number {
    const st = useSegments.getState();
    const linked = linkedShotsOf(clipId, st.segments);
    if (!linked.length) return 0;
    // The canvas wires are known here (the wired store), NOT in segments.ts — hand them in.
    // A shot whose pick the new job can't use also drops its pick (never a loud failure later).
    const wiredById = useSegmentWired.getState().byId;
    const facts = new Map(linked.map((s) => [s.id, inputFactsOf(s, wiredById[s.id])]));
    const byId = new Map(unlinkShots(linked, Date.now(), facts).map((s) => [s.id, s]));
    for (const s of st.segments) {
        const next = byId.get(s.id);
        if (!next) continue;
        // owner GO 2026-11-14: the mode follows what is left, on the model the card shows (never a swap).
        st.update(s.id, { ...next, ...modeFollowsInputs(s, { soundUnlinked: true }, facts.get(s.id), { DERIVED_VIDEO_JOBS, jobFromInputs, inputFactsOf, canonicalLength }) });
    }
    return linked.length;
}

/** Can a `manifestId|modelId` pick do this job? The rule lives in `@/lib/segments` now (beside
 *  `keepModelPick`) so the Muybridge handle's unlink door and this menu share ONE copy; re-exported
 *  here for the callers that already import it from this module. */
export { pickAllowsJob } from '@/lib/segments';

/** Un-link ONE shot from its sound (by segment id) — the shot box menu's own action, shared.
 *  ONE action, ONE door: the AD tool `unlinkShot` calls THIS, and this calls the handle's
 *  `unlinkShotFromSound` (which wraps the pure `unlinkShots` + `keepModelPick` recipe).
 *  Returns the shot's new job, or null when there was nothing linked to unlink. */
export function unlinkShotFromSound(segmentId: string): { segmentId: string; job: Job } | null {
    const r = handleUnlinkShotFromSound(segmentId);
    return r ? { segmentId: r.segmentId, job: r.job as Job } : null;
}

/** Link the selected shot box(es) to a sound clip (the Clip menu's Link — by id, never position). */
export function linkShotsToClip(shotIds: readonly string[], clip: { id: string; assetId?: string | null; startTime: number; duration: number; trimStart?: number; speed?: number; type?: string }): number {
    const st = useSegments.getState();
    const sourceIn = soundSourceIn({ id: clip.id, trackIndex: 0, startTime: clip.startTime, duration: clip.duration, type: clip.type ?? 'audio', assetId: clip.assetId ?? null, trimStart: clip.trimStart, speed: clip.speed });
    let n = 0;
    for (const id of shotIds) {
        const seg = st.segments.find((s) => s.id === id);
        if (!seg) continue;
        const next = linkShotToSound(seg, { clipId: clip.id, assetId: clip.assetId ?? undefined, sourceIn });
        st.update(id, { ...next, ...modeFollowsInputs(seg, { source: next.source, soundUnlinked: false }, undefined, { DERIVED_VIDEO_JOBS, jobFromInputs, inputFactsOf, canonicalLength }) });
        n++;
    }
    return n;
}

/** Every LINKED shot box on the timeline (for the clip menu / a "link all" default). */
export function linkedShotIdsFor(clipId: string): string[] {
    return linkedShotsOf(clipId, useSegments.getState().segments).map((s) => s.id);
}

/** The Link / Unlink rows for a SOUND clip's right-click menu (one action, two doors). */
export function StoryTownSoundLink({ clipId, close, clip }: {
    clipId: string; close: () => void;
    /** the clip itself, so Link can wire sourceIn exactly like a freshly made piece. */
    clip: { id: string; assetId?: string | null; startTime: number; duration: number; trimStart?: number; speed?: number; type?: string };
}) {
    // Select the stable array, derive after (a .map() inside the selector is a new array every
    // render → zustand re-renders forever → "Maximum update depth" crash).
    const segments = useSegments((s) => s.segments);
    const ids = useMemo(() => linkedShotsOf(clipId, segments).map((x) => x.id), [clipId, segments]);
    const selected = useSegments((s) => s.selectedIds);
    const isAudio = (clip.type ?? 'audio') === 'audio';
    if (!isAudio) return null;
    const rows: React.ReactNode[] = [];
    if (ids.length) {
        rows.push(
            <Row key="st-unlink" icon={UnlinkIcon} label="Unlink shot" badge={`${ids.length}`} iconClass="text-amber-400"
                hint="The shot stops following this sound piece — deleting the piece leaves the shot"
                onClick={() => { close(); const n = unlinkShotsOfClip(clipId); useToastStore.getState().showToast(n ? `Unlinked ${n} shot${n === 1 ? '' : 's'}.` : 'This sound piece has no linked shot.', n ? 'success' : 'info'); }} />,
        );
    }
    if (selected.length) {
        rows.push(
            <Row key="st-link" icon={LinkIcon} label="Link shot to this sound" badge={`${selected.length}`} iconClass="text-emerald-400"
                hint="The selected shot box now follows this sound piece — deleting either takes both"
                onClick={() => { close(); const n = linkShotsToClip(selected, clip); useToastStore.getState().showToast(n ? `Linked ${n} shot${n === 1 ? '' : 's'} to this sound.` : 'Select a shot box on the timeline first.', n ? 'success' : 'warning'); }} />,
        );
    }
    if (!rows.length) return null;
    return <>{rows}</>;
}

/* ─── Create shots (2026-10-20) — right-click a sound clip → three choices ─── */

const Scissors = iconly('cut');

/** Sub-menu for "Create shots" on an audio clip.
 *  Every number is editable (house rule: text + a number the user can change, never a dead
 *  hard-coded value). "At my markers" is greyed WITH the reason when the clip has no usable
 *  In/Out pair (hasMarkersFor) — visible, never a silent no-op. */
function CreateShotsMenu({ contextClip, close }: { contextClip: TimelineClip; close: () => void }) {
    const m = useEditorMenus();
    const [open, setOpen] = useState(false);
    const [seconds, setSeconds] = useState(5);
    const [count, setCount] = useState(DEFAULT_EVEN_COUNT);
    if (!m) return null;

    // Greyed-with-a-reason (house rule): the row stays visible; only the click is refused.
    const hasMarkers = m.hasMarkersFor(contextClip.id);
    const markerReason = GREY_MARKERS_REASON;

    return (
        <>
            <button type="button" className="st-menu__group" aria-expanded={open}
                onClick={(e) => { e.stopPropagation(); setOpen(!open); }}>
                <span>Create shots</span>
            </button>
            {open && (
                <>
                    <NumberRow icon={Scissors} label="Every" suffix="s" value={seconds}
                        hint="Cut the song every N seconds — change the number"
                        onChange={setSeconds}
                        onRun={() => { close(); m.createShots(contextClip.id, 'every', { seconds }); }} />
                    <NumberRow icon={Scissors} label="Even pieces" suffix="pieces" value={count}
                        hint="Cut the song into N equal pieces — change the number"
                        onChange={setCount}
                        onRun={() => { close(); m.createShots(contextClip.id, 'even', { count }); }} />
                    <Row icon={iconly('markIn')} iconClass="text-amber-400" label="At my markers"
                        disabled={!hasMarkers}
                        hint={hasMarkers
                            ? 'One piece from the In marker to the Out marker'
                            : markerReason}
                        onClick={() => {
                            if (!hasMarkers) { useToastStore.getState().showToast(markerReason, 'warning'); return; }
                            close(); m.createShots(contextClip.id, 'markers');
                        }} />
                </>
            )}
        </>
    );
}

/** A menu row with an editable number: click it to run, or type a new number first.
 *  Same zinc look as Row so it reads as one menu, and the number is always visible. */
function NumberRow({ icon: Icon, iconClass, label, suffix, value, hint, onChange, onRun }: {
    icon: React.ComponentType<{ className?: string }>; iconClass?: string; label: string; suffix: string;
    value: number; hint?: string; onChange: (n: number) => void; onRun: () => void;
}) {
    const commit = (raw: string) => {
        const n = Number(raw);
        if (Number.isFinite(n) && n > 0) onChange(Math.round(n * 100) / 100);
    };
    return (
        <div className="w-full px-3 py-1.5 flex items-center gap-3 text-zinc-300 hover:bg-zinc-700 transition-colors"
            title={hint}>
            <Icon className={`h-3.5 w-3.5 flex-shrink-0 ${iconClass || 'text-zinc-500'}`} />
            <button type="button" className="flex-1 text-left truncate" onClick={onRun}>{label}</button>
            <input type="number" min={1} step={1} value={value}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => commit(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onRun(); } }}
                className="w-14 bg-zinc-900 border border-zinc-600 rounded px-1.5 py-0.5 text-right tabular-nums text-zinc-200 focus:outline-none focus:border-amber-500" />
            <span className="text-[10px] text-zinc-500 flex-shrink-0 w-10">{suffix}</span>
        </div>
    );
}

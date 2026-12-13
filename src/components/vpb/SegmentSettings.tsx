'use client';
/* ═══════════════════════════════════════════════════════════════
   Shot settings in the editor's Properties panel (2026-10-17).

   the owner: "the properties panel is in fact very similar to the info in the card itself, so we
   can offload some common options for all tools into that section, allowing the nodes to be less
   charged of info". So the card stays light (the shot, what happens, Make it) and the full set —
   what the stretch becomes, where it starts from, the model list (only what your keys can use,
   best first, with how the length fits), splitting a long stretch, delete — lives here, for
   whichever shot / sound is open (selected on the canvas or the timeline).
   ═══════════════════════════════════════════════════════════════ */

import React, { useEffect, useMemo, useState } from 'react';
import MuybridgeMotionTrackEditor, { type MotionTrackData } from './MuybridgeMotionTrackEditor';
import MuybridgeInpaintEditor, { type InpaintData } from './MuybridgeInpaintEditor';
import { useSegments, segmentById } from '@/stores/segment-store';
import { useSegmentWired } from '@/stores/segment-wired-store';
import { useShotTakes } from './ltx/use-shot-takes';
import { TakeSettingsList, shownTakeLine } from './TakeSettingsList';
import { DraftFinishLine } from './DraftFinish';
import { MakerSettingsRows, useRecipeManifest } from './MakerSettingsRows';
import { setMakerChoice, shotRecipeId } from '@/lib/maker-choices';
import { useJobFor } from '@/stores/job-status-store';
import { ShotPromptBox } from './shot-words';
import './take-settings.css';
import { JOB_LABEL, JOB_MEDIUM, TOOL_NAME, rankModels, modelsForJob, makesMedium, cantMakeReasonAt, extraSupportFor, promptStrengthFor, takesNegativeAndSeed, chosenModel, isGpuModel, gpuModelName, plainModelName, maxKeyframesOf, LTX_GPU_BASE as LTX_BASE, type Job, type JobSpec, type KeyName, type ModelCapability, type ExtraSupport, type RankedModel } from '@/lib/capability-map';
export { plainModelName, gpuModelName, isGpuModel };
import { CAPABILITY_MAP, NOT_WIRED_NOTE } from '@/lib/menu-models'; // the ONE model list (manifests + research numbers)
import { getProviderById } from '@/lib/studio-bridge/registry';
import { shotLengths, shotSentAspect, videoSizeSetting, modelDoorAspects, doorSizes, doorResolution, takeMadeSize, shotDoorRefusals, makerDefaultSize } from './ltx/video-cell';
import { shotEngineCantWhy, fitFactsOfPlan, type ShotFitFacts } from '@/lib/shot-engine-fit';
import { CardPicker, type PickValue } from './MuybridgePicker';
import { bell } from '@/stores/error-log-store';
import { pixelSize, SIZE_NOT_MEASURED } from '@/lib/studio-bridge/pixel-table';
import { BRIDGE_PROVIDER_ALIASES, modeFollowsInputs } from './ltx/segment-provider-pick';
import { shotOutputView, notOfferedBy, type OutputPick } from './tool-output';
import { gpuVideoPixels, askedVideoPixels, LTX_RECIPE_SIZE } from '@/lib/ltx-gpu-tools';
import { isDfrModel, dfrSize } from '@/lib/dfr-engine';
import { videoLadder } from '@/lib/studio-bridge/upres-ladder';
import { finishMenu, clipFactsOf } from './ltx/finish-choices';
import { FinishRows, UpscaleRows, type RowLook } from './ltx/FinishUpscaleRows';
import { resolutionLabel, promptRewriteChoices, CAMERA_MOVES, cantSayFor, greyedRowWhy } from '@/lib/shot-choices';
import { canonicalLength, splitForModel, isDraft, isSoundJob, isSoundLinked, DERIVED_VIDEO_JOBS, inputFactsOf, jobFromInputs, setKeyframe, MAX_KEYFRAMES, type Segment } from '@/lib/segments';
import { userKeySet } from '@/lib/capability-keys';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { getProviderConfig, getComfyMachines, COMFY_MACHINE_LABEL, type ComfyMachineId } from '@/lib/providerStore';
import { comfyReachableAt, listLoras } from '@/lib/ai/comfyui-client';
import { useToastStore } from '@/stores/toast-store';
import { useProjectStore } from '@/stores/project-store';
import { clipLengthsOf, setClipLength } from '@/components/coverage/shot-length-actions';
import { setShotStyleLora, styleLoraEngineOk, isStyleLoraFile, STYLE_LORA_DEFAULT_STRENGTH, type StyleLoraAsk } from '@/lib/style-lora';
import { GPU_ONLY_HINT, NO_SLOT_LINE, STYLE_LORA_MAX_STRENGTH, installLoraVersion, loraRef, loraSlotOk, projectLoras, shotLora } from '@/lib/project-lora';
import { useOutputAspect } from '@/stores/output-aspect-store';
import { CLIP_MENU_TOOLS, type ClipTool } from '@/lib/clip-tools';
import { notConnectedYet, addToolCardToClip, clipRowHint, clipRowFailed } from './ltx/StoryTownMenuItems';
import { IconlyHoverIcon } from '@/components/icons/IconlyHoverIcon';
import type { IconlyKey } from '@/components/icons/iconly-component';
import { ICONLY_PICKS } from '@/components/icons/iconly-picks-data';
import { PropertyTabs, InputRow, PanelNote, NOT_ON_MODEL, type PropertyTab } from './muybridge-properties-panel';
import { ELEVEN_VOICES, OPENAI_VOICES, VOICE_ACCENT } from '@/lib/house-voices';
import { useShotVideoPlan, ShotVideoPlanRows, startTabState, groupsForTool } from './ShotVideoPlanRows';
import { StSelect } from '@/components/ui/select';
import { setShotInput } from './ltx/muybridge-handle';
import { shotInputsOf, shotModeFor, slotLine, modeLimitProblems, type ShotInput } from '@/lib/shot-mode';
import { menuRowTruth, truthContextOf } from '@/lib/capability-map';
import { startTagsOf, START_FROM_WORDS, shotJobOf, rankShotModels, splitByShape, type StartFrom } from '@/lib/shot-video-plan';
import { startModesOf } from '@/lib/studio-bridge/reference-images';

/** One setting = one line: name on the left, value on the right — plain text, no boxes, no reset hooks
 *  (2026-10-18, the owner: "it's just information … there is no animation", DaVinci's minimal rows).
 *  Greyed with the reason when the chosen model can't use it. Top-level so inputs keep focus.
 *
 *  HELP IS A HOVER OVERLAY, NEVER A LINE (2026-10-24, t_264f7b09). the owner: "ALL explanation lines
 *  baked into the panel go away and become a hover overlay (tooltip on the setting's name) … the panel
 *  shows only names + values." So `note=` (help) and `why=` (why a row is greyed) both ride on the
 *  NAME as `.dv-tip` data — the CSS draws the overlay on hover. NOTHING is written under a row. */
export function Row({ k, children, off, why, note }: { k: string; children: React.ReactNode; off?: boolean; why?: string; note?: string; onReset?: () => void }) {
    // The overlay on the NAME: help first, else the greyed reason. A live row with neither reads plain.
    const tip = note ?? (off ? why : undefined);
    return (
        <div className={`dv-row${off ? ' is-off' : ''}`}>
            <span className={`dv-row__k${tip ? ' dv-tip' : ''}`} data-tip={tip}>{k}</span>
            {/* Unavailable = ONE quiet line (owner 2026-11-13): the row stays, its controls give way to
                "Not on this model"; the reason is the hover tip on the name. */}
            <span className="dv-row__v">{off ? <span className="dv-pending">{NOT_ON_MODEL}</span> : children}</span>
        </div>
    );
}

/** A group title — just text (no bar, no switch). Always open. */
export function Sect({ title, control, children }: { title: string; control?: React.ReactNode; on?: boolean; onSwitch?: () => void; onReset?: () => void; children?: React.ReactNode }) {
    return (
        <div className="dv-sect">
            <div className={`dv-sect__head${control ? ' dv-sect__head--ctl' : ''}`}>
                <span>{title}</span>{control && <span className="dv-sect__ctl">{control}</span>}
            </div>
            {children}
        </div>
    );
}

/** The shot's GPU recipe settings (maker-choices): the choice is saved ON THE SHOT (by id, per recipe) and sent with the run. */
function ShotMakerSettings({ seg, recipe }: { seg: Segment; recipe: string }) {
    const { manifest, error } = useRecipeManifest(recipe);
    return (
        <Sect title="Maker settings">
            {error ? <PanelNote kind="warn">The maker settings could not be read: {error}</PanelNote>
                : !manifest ? <div className="dv-note">Reading the maker settings…</div>
                : <MakerSettingsRows manifest={manifest} choices={seg.makerChoices?.[recipe] ?? {}} seconds={seg.duration}
                    onSet={(key, value) => { setMakerChoice({ shotId: seg.id }, manifest, key, value); }} />}
        </Sect>
    );
}

/** Small choices = one click (DaVinci-style segmented buttons). `off` items are greyed with a reason. */
function Seg<T extends string | number>({ value, options, onPick }: { value: T | undefined; options: Array<{ v: T; label: string; off?: string }>; onPick: (v: T) => void }) {
    return (
        <span className="dv-seg">
            {options.map(o => (
                <button type="button" key={String(o.v)} className={value === o.v ? 'is-on' : ''} disabled={!!o.off} title={o.off} onClick={() => onPick(o.v)}>{o.label}</button>
            ))}
        </span>
    );
}

/** A drop-down in the panel = THE shared drop-down (`StSelect`, owner GO 2026-11-14: one menu look everywhere),
 *  width matching the value column. A grayed option shows its reason (`why`) as a second line. */
function PanelSelect({ value, onPick, options, disabled, 'aria-label': label, data }: {
    value: string; onPick?: (v: string) => void; disabled?: boolean; 'aria-label': string; data?: Record<string, string>;
    options: Array<{ v: string; label: string; off?: boolean; why?: string }>;
}) {
    return (
        <StSelect style={{ width: '100%' }} value={value} disabled={disabled} onChange={e => onPick?.(e.target.value)} aria-label={label} {...data}>
            {options.map(o => <option key={o.v || '__none'} value={o.v} disabled={o.off} title={o.why}>{o.label}</option>)}
        </StSelect>
    );
}

/* The voice lists (ELEVEN_VOICES / OPENAI_VOICES / VOICE_ACCENT) live in lib/house-voices.ts — ONE list with the Story Bible card. */

/* LTX's camera moves live in `@/lib/shot-choices` (CAMERA_MOVES) — the AD's setShotSettings checks the same list. */
import './segment-card.css';
import './SegmentSettings.css';   // the panel's polish layer — AFTER segment-card.css so it wins

/** Jobs the Studio Bridge can run today from a segment (the rest say "not connected yet"). */
// + video-to-video (owner GO 2026-11-14): a shot's reference / video mode sends its source video, pictures and sound.
export const CONNECTED_JOBS: ReadonlySet<Job> = new Set<Job>(['text-to-video', 'image-to-video', 'audio-to-video', 'first-last-frame', 'keyframes', 'video-to-video', 'text-to-speech', 'text-to-music', 'text-to-sfx']);

/* Model list in plain words (2026-10-18, the owner: "so many LTX here that I don't even know which one").
   GPU models run on the machine picked in Settings → Run Locally (Render box or Cloud GPU), so "local" was wrong.
   The test moved to `lib/capability-map` (`isGpuModel`) so the AD's shot list shares it (AD-6). */
const isGpu = isGpuModel;

/** Your GPU's own LoRAs for the Style LoRA slot: trained Looks (`storytown/`) and styles (`LTX/`, the #72 convention).
 *  Lightricks' tool LoRAs (IC-LoRAs, distilled, foley…) are not styles and never listed. Empty while the GPU is off. */
function useStyleLoras(on: boolean): string[] {
    const [list, setList] = useState<string[]>([]);
    useEffect(() => {
        if (!on) return;
        let live = true;
        listLoras().then(l => { if (live) setList(l.filter(isStyleLoraFile)); });
        return () => { live = false; };
    }, [on]);
    return list;
}

/** Both GPU machines, always listed (2026-10-18, the owner: "why are you not showing the cloud version?").
 *  Each = its address state + whether it answers right now (checked once a minute, shared by every panel). */
type GpuState = { id: ComfyMachineId; label: string; hasUrl: boolean; reachable: boolean | null; active: boolean };
const gpuReach: Partial<Record<ComfyMachineId, { at: number; ok: boolean; url: string }>> = {};
function useGpuMachines(): GpuState[] {
    const [, bump] = useState(0);
    const cfg = getProviderConfig();
    const machines = getComfyMachines(cfg);
    const active = cfg.comfyActive ?? 'local';
    useEffect(() => {
        let live = true;
        (['local', 'cloud'] as ComfyMachineId[]).forEach(id => {
            const url = machines[id].url?.trim();
            const c = gpuReach[id];
            if (!url || (c && c.url === url && Date.now() - c.at < 60_000)) return;
            comfyReachableAt(url, 4000, machines[id].token).then(ok => {
                gpuReach[id] = { at: Date.now(), ok, url };
                if (live) bump(n => n + 1);
            }).catch(() => { gpuReach[id] = { at: Date.now(), ok: false, url }; if (live) bump(n => n + 1); });
        });
        return () => { live = false; };
    }); // eslint-disable-line react-hooks/exhaustive-deps
    return (['local', 'cloud'] as ComfyMachineId[]).map(id => {
        const url = machines[id].url?.trim();
        const c = gpuReach[id];
        return { id, label: COMFY_MACHINE_LABEL[id], hasUrl: !!url, reachable: url && c && c.url === url ? c.ok : null, active: active === id };
    });
}
const gpuGroupTitle = (g: GpuState) => `${g.id === 'cloud' ? 'Cloud GPU' : 'Your render box'}${!g.hasUrl ? ' · not set up yet' : g.reachable === false ? ' · not reachable' : g.reachable === null ? ' · checking…' : ''}`;
const isResold = (m: { name: string }) => /\((fal|via [^)]+)\)\s*$/i.test(m.name);

/** Why a row can't be picked, in the panel's own words ("needs a fal key", "makes 5.0 s, trims 0.4 s",
 *  "3 shots"). '' when it is fine — every door shows the same sentence (Card KF-2). */
export function modelWhy(r: RankedModel): string {
    const f = r.fit;
    // The maker offers it, StoryTown has no wire for it yet: shown (never dropped), greyed, with why.
    if (r.model.wired === false) return NOT_WIRED_NOTE;
    // GRID-HONEST: the words come from cellTruth (same as the Models page): "add your fal key to use", "GPU not connected" …
    if (!r.unlocked) return r.truth.label;
    if (!f) return '';
    if (f.kind === 'rounds') return `makes ${f.requestSec} s, trims ${f.trimSec} s`;
    if (f.kind === 'split') return `${f.parts.length} shots`;
    return '';
}
/* Lightricks' own model names and the "· your GPU" spelling live with the capability map now (AD-6,
   2026-10-23): the card face, the model menu AND the AD's `shotModelName` speak the SAME formatter,
   `plainModelName`, so the AD can never name a different model than the card foot shows. The GPU
   name helpers (`isGpu`, `gpuModelName`, `plainModelName`) come from `@/lib/capability-map`. */


/** First / last picture. Three ways in (2026-10-18): wire it on the canvas, CLICK the slot to pick from the Bin,
 *  or DRAG a picture from the Bin onto the slot. A picture set here wins over a wire; × clears it.
 *  Setting one also sets the job (first → Image to Video, last → First & Last Frame). */
function FramesRow({ seg, wired, name, update, notUsed }: { seg: Segment; wired: { wiredStart?: string; wiredEnd?: string }; spec?: unknown; name: string; update: (id: string, p: Partial<Segment>) => void;
    /** AD-FIX K2 (MT-8): Start from is Ingredients — the first frame is NOT used (no wired look, said in words). */
    notUsed?: string }) {
    const [urls, setUrls] = useState<{ first?: string; last?: string }>({});
    const [over, setOverWhich] = useState<'' | 'first' | 'last'>('');
    React.useEffect(() => {
        let dead = false;
        (async () => {
            const { resolveMediaUrl } = await import('@/lib/media-url-cache');
            const [first, last] = await Promise.all([seg.firstKey ? resolveMediaUrl(seg.firstKey) : null, seg.lastKey ? resolveMediaUrl(seg.lastKey) : null]);
            if (!dead) setUrls({ first: first ?? undefined, last: last ?? undefined });
        })();
        return () => { dead = true; };
    }, [seg.firstKey, seg.lastKey]);
    const takesLast = !!CAPABILITY_MAP.find(m => `${m.manifestId}|${m.modelId}` === (seg.modelPick ?? '') || m.name === name)?.jobs.some(j => j.job === 'first-last-frame')
        || seg.job === 'first-last-frame';
    /* Setting a frame is ONE edit; the shot's TYPE is a consequence of it (Card KF-1), so the
       new key and the job it implies go in the same update — no second pass, no flicker.
       `jobFromInputs` is the same pure function the canvas wiring pass uses, so the two
       doors can never disagree. (The canvas wires are already folded into `wired`.) */
    const set = (which: 'first' | 'last', key: string | undefined) => {
        // owner GO 2026-11-14: ONE action for every input door — the mode follows on the SAME model, one Ctrl+Z.
        void update;
        const r = setShotInput(seg.id, which, key);
        if (!r.ok) { bell(r.reason, 'error', undefined, 'Muybridge'); useToastStore.getState().showToast(r.reason, 'warning'); }
    };
    const pick = async (which: 'first' | 'last') => {
        const got = await usePipelineUIStore.getState().requestBinPick({ role: 'image' });
        if (got[0]?.mediaKey) set(which, got[0].mediaKey);
    };
    const Slot = ({ which, label, off }: { which: 'first' | 'last'; label: string; off?: string }) => {
        const own = which === 'first' ? urls.first : urls.last;
        const wire = which === 'first' ? wired.wiredStart : wired.wiredEnd;
        const url = own ?? wire;
        const setOver = (b: boolean) => setOverWhich(b ? which : '');
        return (
            <span className={`dv-frame${url ? '' : ' is-empty'}${off ? ' is-off' : ''}${over === which ? ' is-over' : ''}`}
                title={off ?? (url ? `${label} picture${own ? '' : ' (wired on the canvas)'} — click to change` : `Click to pick from the Bin, or drag a picture here`)}
                role="button" tabIndex={0}
                onClick={() => !off && pick(which)}
                onDragOver={e => { if (!off && e.dataTransfer.types.includes('application/x-bin-asset')) { e.preventDefault(); setOver(true); } }}
                onDragLeave={() => setOver(false)}
                onDrop={e => {
                    setOver(false);
                    const raw = e.dataTransfer.getData('application/x-bin-asset');
                    if (!raw || off) return;
                    e.preventDefault();
                    try { const p = JSON.parse(raw) as { mediaKey?: string }; if (p.mediaKey) set(which, p.mediaKey); } catch { /* not a Bin picture */ }
                }}>
                {url && <img src={url} alt="" />}
                <span>{label}</span>
                {own && <button type="button" className="dv-frame__x" title="Remove" onClick={e => { e.stopPropagation(); set(which, undefined); }}>×</button>}
            </span>
        );
    };
    if (notUsed) return (
        <Row k="Frames">
            <span className="dv-frames" data-frames-not-used="">
                <span className="dv-frame is-empty is-off" title={notUsed}><span>First</span></span>
                <span className="seg-asset__role" data-input-line="">{notUsed}</span>
            </span>
        </Row>
    );
    return (
        <Row k="Frames">
            <span className="dv-frames">
                <Slot which="first" label="First" />
                <Slot which="last" label="Last" off={takesLast ? undefined : `${name || 'This model'} can't take an end frame`} />
            </span>
        </Row>
    );
}


/* ═══ The shot's input slots (owner GO 2026-11-14) ═══
   Reference pictures · Audio · Source video, under the Frames row. Each row: what is plugged in (or "Connect…"),
   the role it plays in THIS mode, or the decider's plain line. A model that can't take it offers the models that can
   (one click picks — the user's own pick; unreachable ones greyed with their unlock line). */
const SLOT_ROWS: ReadonlyArray<{ key: Exclude<ShotInput, 'first' | 'last'>; name: string; icon: IconlyKey; role: 'image' | 'audio' | 'video' }> = [
    { key: 'refs', name: 'References', icon: 'film', role: 'image' },
    { key: 'audio', name: 'Audio', icon: 'audioClean', role: 'audio' },
    { key: 'video', name: 'Source video', icon: 'film', role: 'video' },
];
export function ShotInputRows({ seg, wired, model, refsLine }: { seg: Segment; wired: { wiredStart?: string; wiredEnd?: string; pictureCount?: number }; model?: ModelCapability;
    /** AD-FIX K2 (MT-8): the References row's words from the shot's PLAN (planInputLines) — the picked tool's facts only. */
    refsLine?: string }) {
    const inputs = shotInputsOf(seg, inputFactsOf(seg, wired));
    const mode = shotModeFor(model, inputs, CAPABILITY_MAP);
    const ctx = useMemo(() => truthContextOf(userKeySet()), []);
    const limits = modeLimitProblems(model, seg.job, inputs, isSoundLinked(seg) ? { audio: seg.duration } : {});
    const pickModel = (pick: string) => {
        // The director's OWN model pick, then the mode re-derives on it (the same write as every input door).
        useSegments.getState().update(seg.id, modeFollowsInputs(seg, { modelPick: pick }, inputFactsOf(seg, wired), { DERIVED_VIDEO_JOBS, jobFromInputs, inputFactsOf, canonicalLength }));
    };
    const give = (key: ShotInput, value: string | string[] | undefined) => {
        const r = setShotInput(seg.id, key, value);
        if (!r.ok) { bell(r.reason, 'error', undefined, 'Muybridge'); useToastStore.getState().showToast(r.reason, 'warning'); }
    };
    return (<>
        {SLOT_ROWS.map(def => {
            if (def.key === 'refs' && refsLine) return (
                <div key={def.key} className="seg-asset" data-shot-input={def.key} data-input-state="plan">
                    <span className="seg-asset__name">
                        <span className="seg-asset__icon" aria-hidden="true"><IconlyHoverIcon still gif={ICONLY_PICKS[def.icon].gif} png={ICONLY_PICKS[def.icon].png} size={14} /></span>{def.name}
                    </span>
                    <span className="seg-asset__ctl"><span className="seg-asset__role" data-input-line="">{refsLine}</span></span>
                </div>
            );
            const has = def.key === 'refs' ? (seg.refKeys?.length ?? 0) > 0 : def.key === 'audio' ? !!inputs.audio : !!inputs.video;
            const unused = mode.unused.find(u => u.input === def.key);
            const cant = mode.cantTake.find(c => c.input === def.key);
            const slot = has ? null : slotLine(model, seg.job, inputs, def.key);
            const role = unused ? `Not used — ${unused.why}` : slot ? slot.line
                : def.key === 'refs' ? 'Look reference' : inputRole(seg.job, def.key, true);
            const alts = cant?.alternatives ?? (slot && !slot.can ? modelsThatTakeFor(def.key, model) : []);
            const linked = def.key === 'audio' && isSoundLinked(seg);
            return (
                <div key={def.key} className={`seg-asset${slot && !slot.can ? ' is-off' : ''}`} data-shot-input={def.key} data-input-state={has ? (unused ? 'unused' : 'used') : slot ? (slot.can ? 'switches' : 'cant') : 'open'}>
                    {/* A row the model can't take carries the plain line as the hover overlay on its NAME (t_264f7b09). */}
                    <span className={`seg-asset__name${slot && !slot.can ? ' dv-tip' : ''}`} data-tip={slot && !slot.can ? slot.line : undefined}>
                        <span className="seg-asset__icon" aria-hidden="true"><IconlyHoverIcon still gif={ICONLY_PICKS[def.icon].gif} png={ICONLY_PICKS[def.icon].png} size={14} /></span>{def.name}
                    </span>
                    <span className="seg-asset__ctl">
                        {linked ? <span className="seg-asset__wire">linked · timeline sound</span>
                            : has ? <button className="dv-btn" onClick={() => give(def.key, undefined)}>
                                {def.key === 'refs' ? `${seg.refKeys!.length} picture${seg.refKeys!.length === 1 ? '' : 's'} · remove` : 'Remove'}</button>
                            : (!slot || slot.can) && <button className="dv-btn" onClick={async () => {
                                const got = await usePipelineUIStore.getState().requestBinPick({ role: def.role, multiple: def.key === 'refs' });
                                const keys = got.map(g => g.mediaKey).filter((k): k is string => !!k);
                                if (keys.length) give(def.key, def.key === 'refs' ? [...(seg.refKeys ?? []), ...keys] : keys[0]);
                            }}>{def.key === 'refs' ? '+ Add pictures' : def.key === 'audio' ? 'Connect audio…' : 'Connect video…'}</button>}
                        <span className="seg-asset__role" data-input-line="">{role}</span>
                        {alts.length > 0 && (
                            <StSelect style={{ width: '100%' }} value="" aria-label={`Models that can take ${def.name.toLowerCase()}`} data-input-alternatives=""
                                onChange={e => { if (e.target.value) pickModel(e.target.value); }}>
                                <option value="">Models that can…</option>
                                {alts.map(a => {
                                    const row = CAPABILITY_MAP.find(m => `${m.manifestId}|${m.modelId}` === a.pick);
                                    const t = row ? menuRowTruth(row, ctx) : null;
                                    return <option key={a.pick} value={a.pick} disabled={!t?.usable} title={t?.usable ? undefined : t?.unlock ?? t?.reason}>{a.name}</option>;
                                })}
                            </StSelect>
                        )}
                    </span>
                </div>
            );
        })}
        {limits.map(l => <PanelNote key={l} kind="warn">{l}.</PanelNote>)}
    </>);
}
function modelsThatTakeFor(input: ShotInput, model?: ModelCapability) {
    return shotModeFor(model, { [input]: input === 'refs' ? 1 : true }, CAPABILITY_MAP).cantTake.find(c => c.input === input)?.alternatives ?? [];
}

/** How many pictures a Keyframes shot may carry on the chosen model — its OWN capability entry's
 *  number (`limitsNote`), capped by our shared `MAX_KEYFRAMES`. Never a hard-coded 5 in the panel. */
function keyframeCap(spec: JobSpec | undefined | null): number {
    return maxKeyframesOf(spec, MAX_KEYFRAMES);
}

/* ═══ Keyframes live in INPUTS (owner, t_e40a799e, 2026-10-24) ═══
   the owner: "keyframes belong in INPUTS, not Advanced." A Keyframes shot shows ALL its
   pictures as a NUMBERED list (1, 2, 3 … up to the model's own cap), each with its time in
   the shot. The list IS `seg.keyframes` — the SAME {key, at} the canvas wiring pass derives
   from the wires and the AD reads; there is no second copy.
   Identity is the durable media key (never list position): a time edit goes through the pure
   `setKeyframe` helper, which keeps the picture's place in the film and re-sorts by time.
   A time outside the shot's length is REFUSED out loud — never silently clamped, so the
   number the director typed is never quietly different from the number that is stored. */
export function PicturesRow({ seg, cap, update }: {
    seg: Segment; cap: number; update: (id: string, p: Partial<Segment>) => void;
}) {
    const list = seg.keyframes ?? [];
    const [urls, setUrls] = useState<Record<string, string>>({});
    // Draft text per picture key while typing (so a half-typed "1." doesn't fight the store).
    const [draft, setDraft] = useState<Record<string, string>>({});
    const [err, setErr] = useState<string | null>(null);
    const keys = list.map(k => k.key).join('|');
    React.useEffect(() => {
        let dead = false;
        (async () => {
            const { resolveMediaUrl } = await import('@/lib/media-url-cache');
            const got = await Promise.all(list.map(async k => [k.key, (await resolveMediaUrl(k.key)) ?? ''] as const));
            if (!dead) setUrls(Object.fromEntries(got));
        })();
        return () => { dead = true; };
    }, [keys]);
    // The picture's number is its place in TIME order — the same order the model receives.
    const ordered = [...list].sort((a, b) => a.at - b.at);
    const setTime = (key: string, raw: string) => {
        setDraft(d => ({ ...d, [key]: raw }));
        const n = Number(raw);
        if (raw.trim() === '' || !Number.isFinite(n)) { setErr('Type a time in seconds.'); return; }
        if (n < 0 || n > seg.duration + 1e-3) {
            // Loud refusal (owner rule): a time outside the shot is not silently clamped.
            setErr(`${n} s is outside this shot — it is ${seg.duration.toFixed(1)} s long. Pick a time between 0 and ${seg.duration.toFixed(1)} s.`);
            return;
        }
        setErr(null);
        update(seg.id, { keyframes: setKeyframe(list, key, n, seg.duration) });
    };
    const add = async () => {
        if (list.length >= cap) { setErr(`This model takes ${cap} pictures at most.`); return; }
        setErr(null);
        const got = await usePipelineUIStore.getState().requestBinPick({ role: 'image' });
        const mediaKey = got[0]?.mediaKey;
        if (!mediaKey) return;
        // The canvas is the ONE truth about what is plugged into a shot (AD-5): a picture written
        // straight onto the segment is wiped by the wiring pass, so ADD goes through the canvas's
        // own wire door. It refuses loudly ('dup' / 'full' / 'no-port' / 'dropped').
        try {
            const { setShotPicture } = await import('@/components/vpb/ltx/muybridge-handle');
            const res = setShotPicture(seg.id, 'keyframe', mediaKey);
            if (res && res.refused) {
                setErr(res.refused === 'full' ? `This model takes ${cap} pictures at most.`
                    : res.refused === 'dup' ? 'That picture is already on this shot.'
                    : res.refused === 'no-port' ? 'This shot is linked to music — unlink it to add pictures.'
                    : 'The canvas dropped that picture — try dragging it onto the shot box.');
            }
        } catch (e) {
            setErr(e instanceof Error ? e.message : String(e));
        }
    };
    // Taking ONE picture off a run is the CANVAS's job: the wiring pass rebuilds `keyframes` from
    // the wires, so clearing the field alone would put the picture straight back (the
    // "a picture can only be put on through the canvas's own wire door" rule, AD-5). Say where to
    // do it — never a control that looks like it removed a picture and did not.
    const remove = () => setErr('Take a picture off by cutting its wire on the canvas — the wires decide what the shot travels through.');
    return (
        <div className="kf-row">
            {/* The head is the panel's ONE label/value grid row (owner 2026-11-13). */}
            <div className="seg-asset">
                <span className="seg-asset__name">
                    <span className="seg-asset__icon" aria-hidden="true">
                        <IconlyHoverIcon still gif={ICONLY_PICKS.film.gif} png={ICONLY_PICKS.film.png} size={14} />
                    </span>Pictures
                </span>
                <span className="seg-asset__ctl"><span className="seg-asset__role">{list.length} of {cap}</span></span>
            </div>
            <div className="kf-list">
                {ordered.map((k, i) => (
                    <div className="kf-line" key={k.key}>
                        <span className="kf-line__n">{i + 1}</span>
                        <span className="kf-line__thumb">
                            {urls[k.key] ? <img src={urls[k.key]} alt="" /> : <span className="kf-line__none" />}
                        </span>
                        <input
                            className="kf-line__t dv-input dv-input--num"
                            inputMode="decimal" value={draft[k.key] ?? k.at.toFixed(1)}
                            aria-label={`Picture ${i + 1} time in seconds`}
                            onChange={e => setTime(k.key, e.target.value)}
                            onBlur={() => setDraft(d => { const n = { ...d }; delete n[k.key]; return n; })}
                        />
                        <span className="kf-line__u">s</span>
                        <button type="button" className="dv-btn kf-line__x" title="Take this picture off the shot"
                            onClick={remove}>Remove</button>
                    </div>
                ))}
                {list.length < cap && (
                    <button type="button" className="dv-btn kf-add" onClick={add}>+ Add picture</button>
                )}
            </div>
            {err && <div className="dv-warn" role="alert">{err}</div>}
        </div>
    );
}

/** Plays a voice's sample (made once, kept in /public/voice-samples — no cost per listen). One plays at a time. */
let currentSample: HTMLAudioElement | null = null;
function PlayVoice({ dir, voice }: { dir: 'eleven' | 'openai'; voice: string }) {
    const [playing, setPlaying] = useState(false);
    const toggle = (e: React.MouseEvent) => {
        e.stopPropagation(); e.preventDefault();
        if (playing && currentSample) { currentSample.pause(); currentSample = null; setPlaying(false); return; }
        currentSample?.pause();
        const a = new Audio(`/voice-samples/${dir}/${voice}.mp3`);
        currentSample = a; setPlaying(true);
        a.onended = a.onpause = () => setPlaying(false);
        a.play().catch(() => setPlaying(false));
    };
    return <button type="button" className={`dv-play${playing ? ' is-on' : ''}`} title={playing ? 'Stop' : `Hear ${voice}`} onClick={toggle}>{playing ? '■' : '▶'}</button>;
}

/** Voice list: every voice on one line with ▶ to hear it; click the name to pick it. Stays small (scrolls). */
function VoicePicker({ dir, voices, value, fallback, onPick }: { dir: 'eleven' | 'openai'; voices: string[]; value: string; fallback: string; onPick: (v: string | undefined) => void }) {
    const [open, setOpen] = useState(false);
    const cur = value || fallback;
    return (
        <span className="dv-voices">
            <span className="dv-voices__cur">
                <PlayVoice dir={dir} voice={cur} />
                <button type="button" className="dv-voices__name" onClick={() => setOpen(o => !o)} title="Choose a voice">{cur} <span className="dv-accent">{VOICE_ACCENT[cur] ?? ''}</span> <span className="dv-caret">{open ? '▴' : '▾'}</span></button>
            </span>
            {open && (
                <span className="dv-voices__list">
                    {voices.map(v => (
                        <span key={v} className={`dv-voices__row${v === cur ? ' is-on' : ''}`}>
                            <PlayVoice dir={dir} voice={v} />
                            <button type="button" className="dv-voices__name" onClick={() => { onPick(v === fallback ? undefined : v); setOpen(false); }}>{v} <span className="dv-accent">{VOICE_ACCENT[v] ?? ''}</span></button>
                        </span>
                    ))}
                </span>
            )}
        </span>
    );
}

/** Voice-over settings (2026-10-18). ElevenLabs v3 via fal: the 20 voices + speed + stability.
 *  OpenAI (GPT-4o mini TTS): its voices + speed. Sent on Make it (runner → /api/route-voice). */
function VoiceBlock({ seg, engine, update }: { seg: Segment; engine: string; update: (id: string, p: Partial<Segment>) => void }) {
    const eleven = /eleven/i.test(engine);
    const voices = eleven ? ELEVEN_VOICES : OPENAI_VOICES;
    const voice = seg.voiceId && voices.includes(seg.voiceId) ? seg.voiceId : '';
    const reset = () => update(seg.id, { voiceId: undefined, voiceSpeed: undefined, voiceStability: undefined, voiceQuality: undefined });
    return (
        <Sect title="Voice" onReset={reset} control={
            <VoicePicker dir={eleven ? 'eleven' : 'openai'} voices={voices} value={voice} fallback={eleven ? 'Rachel' : 'alloy'}
                onPick={v => update(seg.id, { voiceId: v })} />}>
            {!eleven && (
                <Row k="Speed" onReset={seg.voiceSpeed != null ? () => update(seg.id, { voiceSpeed: undefined }) : undefined}>
                    <span className="dv-slider"><input type="range" min={0.5} max={2} step={0.05} value={seg.voiceSpeed ?? 1}
                        onChange={e => update(seg.id, { voiceSpeed: Number(e.target.value) })} /><span className="dv-num">{(seg.voiceSpeed ?? 1).toFixed(2)}</span></span>
                </Row>
            )}
            {eleven && (
                <>
                    <Row k="Stability" onReset={seg.voiceStability != null ? () => update(seg.id, { voiceStability: undefined }) : undefined}
                        note="Low = more emotion and variety · high = steady and even.">
                        <span className="dv-slider"><input type="range" min={0} max={1} step={0.05} value={seg.voiceStability ?? 0.5}
                            onChange={e => update(seg.id, { voiceStability: Number(e.target.value) })} /><span className="dv-num">{(seg.voiceStability ?? 0.5).toFixed(2)}</span></span>
                    </Row>
                </>
            )}
            {/* MODEL-NAMES-DOCS (2026-11-24): the old HD / Fast row picked TTS-1 HD / TTS-1 — both deprecated by OpenAI;
                the OpenAI voice door has ONE model now (GPT-4o mini TTS), so there is no quality pick. */}
            <Row k="Clone a voice" off why="Cloning needs an ElevenLabs key of your own — not set up"><span className="dv-pending">needs an ElevenLabs key</span></Row>
        </Sect>
    );
}

export const fmtTime = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

/** One row of the model menu: what to show, the key that identifies it (`value`), and the reason it
 *  can't be picked (null = it can). A group holds rows and the title of the group.
 *  (Card KF-2, 2026-10-22: the owner wants the model list on the CARD FACE too — "you should be able
 *  to click on it, a menu, just like the take menu". ONE builder, TWO doors: the panel's <StSelect>
 *  and the card's menu, so the two can never disagree.) */
export interface ModelOptionGroup { title: string; rows: ModelOption[]; lockedKey?: string }
export interface ModelOption { value: string; label: string; off: boolean; why?: string; tags?: string[] }
/** VIDEO-J2: a video engine's Start from tools as the engine list tags them ("First frame", "Ingredients"). */
const startTags = (m: { manifestId: string; modelId: string; jobs: ModelCapability['jobs'] }) =>
    m.jobs.some(j => /video/.test(j.output)) ? startTagsOf(startModesOf(m.manifestId, m.modelId, m.jobs)) : [];
/** A model the map knows that makes this KIND of thing, but not THIS shot — with why (Card KF-5). */
export interface CantModel { model: ModelCapability; why: string }
/** The last group's title: models this shot leaves out are GREYED with a reason, never hidden. */
export const CANT_MAKE_TITLE = "Can't make this shot";

/** How a picked row is spelled in `modelPick`: `manifestId|modelId`, with the GPU machine in front
 *  (`gpu:local|fal-ltx|ltx-2…`) so one pick also selects the machine — same string the panel writes. */
export const modelPickValue = (manifestId: string, modelId: string, gpuId?: ComfyMachineId) =>
    `${gpuId ? `gpu:${gpuId}|` : ''}${manifestId}|${modelId}`;
const modelPickOf = (r: { model: { manifestId: string; modelId: string } }, gpuId?: ComfyMachineId) =>
    modelPickValue(r.model.manifestId, r.model.modelId, gpuId);

/** A model that can do this shot, ranked — and the models that make the same KIND of thing but
 *  can't take THIS shot, with the map's own reason. (Card KF-5: greyed, never hidden.) */
export interface ModelPlan {
    /** Models that can make the shot, best first (what `rankModels` returned). */
    ranked: RankedModel[];
    /** Same-medium models the map knows, that this shot's job leaves out — greyed, with why. */
    cant: Array<{ model: ModelCapability; why: string }>;
}

/** Split the map into "can make this shot" and "makes the same kind of thing, but not this shot".
 *  Both lists keep the map's own order; identity is `manifestId|modelId`, never a position.
 *  The reason is `cantMakeReasonAt` — read from the map's declared jobs + inputs + lengths. */
export function planModels(job: Job, keys: ReadonlySet<KeyName>, seconds?: number, seg?: Pick<Segment, 'job' | 'startFrom' | 'lastKey' | 'refKeys' | 'inputVideoKey' | 'inputAudioKey'>): ModelPlan {
    const medium = JOB_MEDIUM[job];
    // FIX O1: a Storyboard shot with a Start from = the engines with that tool (rankShotModels), never the card's kind.
    const ranked = seg ? rankShotModels(CAPABILITY_MAP, seg, keys, seconds) : rankModels(CAPABILITY_MAP, job, keys, seconds);
    const can = new Set((seg ? ranked : modelsForJob(CAPABILITY_MAP, job)).map(x => `${x.model.manifestId}|${x.model.modelId}`));
    // ponytail: with a Start from, `ranked` also holds the card kind's other engines (rankShotModels) — the menu filters
    // them out by tool tag (groupsForTool), so they are never offered and never a "Can't" row.
    const cant: Array<{ model: ModelCapability; why: string }> = [];
    for (const m of CAPABILITY_MAP) {
        const id = `${m.manifestId}|${m.modelId}`;
        if (can.has(id)) continue;
        if (!makesMedium(m, medium)) continue;             // a sound model has no place in a picture menu
        cant.push({ model: m, why: cantMakeReasonAt(m, job, seconds) });
    }
    return { ranked, cant };
}

/** The model list, grouped exactly as the panel has always drawn it: "Your keys" (models the user
 *  holds a key for, not resold, not a GPU run), one group per GPU machine, "Same models through
 *  another service" (resold rows), then "Needs a key (Settings → Keys)" (still listed, greyed with
 *  the key it needs — never hidden) — and LAST, every model the map knows that makes this kind of
 *  thing but can't take THIS shot, greyed, in "Can't make this shot" (Card KF-5: greyed, never
 *  hidden — the owner could not find H3 / FLUX 3 on an audio shot). Models that fit the shot's
 *  length and run on the user's own keys come first: `rankModels` already did that ordering.
 *  `takesGpu` / GPU options are for the PANEL only (`withGpu`, with the live reachability of each
 *  machine). The card menu calls the same builder without them: the pick keeps the machine the user
 *  already chose in Settings, because the card has no room to ask and the panel is one click away. */
export function buildModelOptions(ranked: RankedModel[], cant: CantModel[] = []): ModelOptionGroup[] {
    const groups: ModelOptionGroup[] = [];
    const plain = (title: string, list: RankedModel[], lockedKey?: string) => {
        const rows = list.map(r => ({ value: modelPickOf(r), label: plainModelName(r.model), off: !r.unlocked || r.model.wired === false, why: modelWhy(r), tags: startTags(r.model) }));
        if (rows.length) groups.push({ title, rows, lockedKey });
    };
    plain('Your keys', ranked.filter(r => r.unlocked && !isGpu(r.model) && !isResold(r.model)));
    plain('Same models through another service', ranked.filter(r => r.unlocked && !isGpu(r.model) && isResold(r.model)));
    plain('Needs a key (Settings → Keys)', ranked.filter(r => !r.unlocked && !isGpu(r.model)), 'key');
    // The whole point of KF-5: the models this shot leaves out are STILL SHOWN — greyed, with why.
    const rows = cant.filter(c => !isGpu(c.model)).map(c => ({
        value: modelPickValue(c.model.manifestId, c.model.modelId), label: plainModelName(c.model), off: true, why: c.why, tags: startTags(c.model),
    }));
    if (rows.length) groups.push({ title: CANT_MAKE_TITLE, rows, lockedKey: 'cant' });
    return groups;
}

/** The same list, with the GPU machines' rows folded in at the panel's own positions (after the
 *  user's own keys). Kept as the exported door because it needs live machine state. */
export function buildModelOptionsWithGpu(ranked: RankedModel[], gpus: GpuState[], cant: CantModel[] = []): ModelOptionGroup[] {
    const groups: ModelOptionGroup[] = [];
    const plain = (title: string, list: RankedModel[], lockedKey?: string) => {
        const rows = list.map(r => ({ value: modelPickOf(r), label: plainModelName(r.model), off: !r.unlocked || r.model.wired === false, why: modelWhy(r), tags: startTags(r.model) }));
        if (rows.length) groups.push({ title, rows, lockedKey });
    };
    plain('Your keys', ranked.filter(r => r.unlocked && !isGpu(r.model) && !isResold(r.model)));
    for (const g of gpus) {
        const list = ranked.filter(r => isGpu(r.model));
        const gpuOff = !g.hasUrl || g.reachable === false;
        const seen = new Set<string>();
        const rows: ModelOption[] = [];
        for (const r of list) {
            const label = gpuModelName(r.model);
            // Several manifest rows (t2v/i2v, i2v single-stage, …) collapse to the same official name —
            // the group title already says which machine, so show each name once.
            if (seen.has(label)) continue;
            seen.add(label);
            rows.push({
                value: modelPickOf(r, g.id), label, off: gpuOff || !r.unlocked, tags: startTags(r.model),
                why: gpuOff ? (g.hasUrl ? `${g.label} isn't answering — switch it on, then pick again` : `Add the ${g.label} address in Settings → GPU`) : modelWhy(r),
            });
        }
        if (rows.length) groups.push({ title: gpuGroupTitle(g), rows, lockedKey: `gpu-${g.id}` });
    }
    plain('Same models through another service', ranked.filter(r => r.unlocked && !isGpu(r.model) && isResold(r.model)));
    plain('Needs a key (Settings → Keys)', ranked.filter(r => !r.unlocked && !isGpu(r.model)), 'key');
    // Same last group as the card door. The panel is the one door that also shows the GPU machines,
    // so a GPU model that can't take this shot is listed here greyed as well. Several manifest rows
    // collapse to one official name (same rule as the machine groups above).
    const cantRows: ModelOption[] = [];
    const seenCant = new Set<string>();
    for (const c of cant) {
        const label = isGpu(c.model) ? gpuModelName(c.model) : plainModelName(c.model);
        const value = modelPickValue(c.model.manifestId, c.model.modelId);
        if (seenCant.has(value)) continue;
        seenCant.add(value);
        cantRows.push({ value, label, off: true, why: c.why, tags: startTags(c.model) });
    }
    if (cantRows.length) groups.push({ title: CANT_MAKE_TITLE, rows: cantRows, lockedKey: 'cant' });
    return groups;
}

/* ═══════════════════════════════════════════════════════════════
   The SHOT CARD's own pickers (2026-10-24, t_5ddc632c)

   Owner's mockup puts four controls straight on the card BACK: the job (its
   type), the model, the duration and the resolution — plus the project shape.
   The panel already draws all five. Rule: ONE action, TWO doors — both read
   the SAME builders below and write the SAME store fields, so the card and
   the panel can never disagree. Options a model can't do are GREYED with the
   reason (`off` + `why`), never hidden.

   The builders are pure: they read the capability map / the model's own
   manifest and return rows. Nothing here touches a store.
   ═══════════════════════════════════════════════════════════════ */

/** One row of a card picker: the value to write, the word to show, and (when the model
 *  can't do it) the reason it is greyed. `off` without `why` = a plain unselectable row. */
export interface PickChoice<V extends string | number = string> { value: V; label: string; off?: boolean; why?: string; tags?: string[] }

/** Grouped rows, exactly as a menu draws them (a title + its rows). Used by the job picker. */
export interface PickGroup<V extends string | number = string> { title: string; rows: PickChoice<V>[] }

/**
 * The JOB picker — the shot's type. Only the jobs the Studio Bridge can actually run are
 * offered (CONNECTED_JOBS); the rest of the map's jobs are listed GREYED with "not connected
 * yet", so the owner can see the full vocabulary without picking something that can't run.
 * The pane's own door is identical (Properties → the job control reads this set).
 */
export function jobChoices(current: Job): PickChoice<Job>[] {
    return (Object.keys(JOB_LABEL) as Job[]).map(job => ({
        value: job,
        label: TOOL_NAME[job] ?? JOB_LABEL[job],
        off: !CONNECTED_JOBS.has(job),
        why: CONNECTED_JOBS.has(job) ? undefined : `${JOB_LABEL[job]} isn't connected yet`,
    })).sort((a, b) => Number(!!a.off) - Number(!!b.off) || (a.value === current ? -1 : 0) || (b.value === current ? 1 : 0));
}

/**
 * The DURATION picker — the seconds this shot can be, read from the CHOSEN model's own spec
 * (`durationsSec` list, else its min–max range, else nothing = the model picks). A value the
 * model can't do is greyed with why. `lengthFollowsInput` (audio-to-video) = the sound decides,
 * so the row is a single greyed "Follows the sound" entry. Returns [] when the model states no
 * length at all — the caller then shows nothing rather than inventing a number.
 */
export function durationChoices(spec: JobSpec | null | undefined, current: number): PickChoice<number>[] {
    if (!spec) return [];
    if (spec.lengthFollowsInput) return [{ value: current, label: 'Follows the sound', off: true, why: 'This model makes a clip exactly as long as the sound you give it' }];
    if (spec.durationsSec?.length) {
        return [...spec.durationsSec].sort((a, b) => a - b).map(s => ({
            value: s, label: String(s),
            off: !Number.isFinite(s), why: undefined,
        }));
    }
    if (spec.minSec != null || spec.maxSec != null) {
        // A range: offer whole-second steps inside it (never above max, never below min).
        const lo = Math.max(1, Math.ceil(spec.minSec ?? 1));
        const hi = Math.floor(spec.maxSec ?? lo);
        if (hi < lo) return [{ value: current, label: String(current) }];
        const out: PickChoice<number>[] = [];
        for (let s = lo; s <= hi; s++) out.push({ value: s, label: String(s) });
        return out;
    }
    return [];
}

/** The length that will REALLY be made for a shot of `current` s: the first row ≥ it, else the longest
 *  (the door's own rule, `doorSeconds`). No rows (the model picks / follows the sound) = `current`. */
export function madeLength(rows: readonly PickChoice<number>[], current: number): number {
    const on = rows.filter(r => !r.off).map(r => r.value).sort((a, b) => a - b);
    if (!on.length) return current;
    return on.find(v => v >= current - 0.05) ?? on[on.length - 1];
}

/**
 * The RESOLUTION picker — the sizes the chosen model can make (its own `resolutions`), shown
 * under the shared spelling (`4k`, `720p`…), with the maker's own name where it differs
 * (`resolutionLabel`). The list reads as PLAIN NUMBERS — `1080p`, `720p`, … — with NO "Film"
 * word (owner v1.97 final, t_ab28eeb4: "NO 'Film' WORD anywhere in aspect ratio / resolution
 * menus"). The film's own size is the row you get by NOT overriding: it is the `''` (unset)
 * row, it carries the plain value (`1080p`) exactly like the explicit one, and it is GREYED
 * when the model can't make it. There is exactly ONE `1080p` in the list, never two.
 * The local GPU box caps drafts at 1080p (VRAM), exactly as the panel does.
 */
export function resolutionChoices(spec: JobSpec | null | undefined, manifestId: string | undefined, filmRes: string, isGpu: boolean, modelId?: string, aspect = '16:9', dfrSpatial?: 2,
    /** FIX P1 (KC11-2): the shown take's real pixels on THIS engine (video-cell `takeMadeSize`) + the shot's size value
     *  ('' = the film's) — the size the engine really makes for that value says those pixels, and no row repeats
     *  "exact size shown after the first take". */
    made?: { px: string; value: string } | null): PickChoice[] {
    // DFR (Fidelity): the pod's own grid — 64 px (128 on the save-memory path), 4K = 3840×2176 (dfr-engine dfrSize).
    if (isGpu && isDfrModel(modelId)) {
        const rows: PickChoice[] = [];
        for (const r of [...new Set([filmRes, '720p', '1080p', '4k'])]) {
            const raw = askedVideoPixels(r, aspect);
            const px = raw && dfrSize(raw.width, raw.height, dfrSpatial ?? 1);
            if (px && !rows.some(x => x.label === `${px.width}×${px.height}`)) rows.push({ value: r === filmRes ? '' : `${px.width}×${px.height}`, label: `${px.width}×${px.height}` });
        }
        return rows;
    }
    // LTX-1 (owner law: real pixels, never "720p"): your GPU makes the exact W×H — its rows ARE pixels.
    if (isGpu) {
        // GPU smoke 2026-11-15 (item 20): an LTX recipe's OWN size is the first row = the unset one (videoCell sends it);
        // the film's size at the project shape is a pick, said as "fit to project 2.39:1".
        const own = modelId ? LTX_RECIPE_SIZE[modelId] : undefined;
        const rows: PickChoice[] = own ? [{ value: '', label: `${own.width}×${own.height} · LTX's own size` }] : [];
        for (const r of [...new Set([filmRes, '720p', '1080p'])]) {   // the panel's draft sizes + the film's own
            const px = gpuVideoPixels(r, aspect, modelId);
            if (!px) continue;
            const wh = `${px.width}×${px.height}`;
            if (rows.some(x => x.label.split(' · ')[0] === wh)) continue;
            const film = r === filmRes;
            rows.push({ value: film && !own ? '' : wh, label: film && own ? `${wh} · fit to project ${aspect}` : wh });
        }
        return rows;
    }
    // Owner law (live 2026-11-13, "720p" on LTX 2.5 Fast): a row says the REAL W×H the engine makes at this
    // shape (the pixel table videoCell reads, by the same registry id); unmeasured = said so, never just "720p".
    const regId = manifestId && !getProviderById(manifestId) ? BRIDGE_PROVIDER_ALIASES[manifestId] ?? manifestId : manifestId;
    // FIX O1 (KC10-2): the sizes the run REALLY makes = the door's own list (video-cell `doorSizes`, the run's clamp);
    // the capability spec's list only when the door states none — the list and the pay card never disagree.
    const door = regId ? doorSizes(regId, modelId) : [];
    const list = (door.length ? door : spec?.resolutions ?? null)?.map(r => (r.toLowerCase() === '2160p' ? '4k' : r.toLowerCase())) ?? null;
    const lbl = (r: string) => {
        const px = regId ? pixelSize(regId, modelId, r, aspect) ?? (r === '4k' ? pixelSize(regId, modelId, '2160p', aspect) : null) : null;
        return px ? `${px.w}×${px.h}` : `${resolutionLabel(manifestId, r, modelId)} · ${SIZE_NOT_MEASURED}`;
    };
    // FIX P1 (KC11-2): with a take, the setting the current value is REALLY made at says the take's pixels; the others
    // say their word (no "exact size …" on every row)
    const madeSetting = made ? (list ? doorResolution(list, made.value || filmRes) : undefined) ?? (made.value || filmRes) : undefined;
    const short = (r: string) => {
        const px = regId ? pixelSize(regId, modelId, r, aspect) ?? (r === '4k' ? pixelSize(regId, modelId, '2160p', aspect) : null) : null;
        return px ? `${px.w}×${px.h}` : made && r === madeSetting ? made.px : resolutionLabel(manifestId, r, modelId);
    };
    const doorOf = (r: string) => { const d = list ? doorResolution(list, r) : undefined; return d && d !== r ? d : undefined; };
    // an off row says the size the run will REALLY make instead (the run's own clamp) — never a size it won't send
    const madeAt = (r: string) => { const d = doorOf(r); return d ? ` — it will be made at ${made ? short(d) : lbl(d)}` : ''; };
    // The unset row IS the film's size (same plain label as its explicit twin), so the owner reads
    // one `1080p` — ticked when the shot isn't overriding — not a "Film 1080p" AND a "1080p".
    const all: readonly string[] = ['480p', '720p', '1080p', '1440p', '4k'];
    const rows: PickChoice[] = [];
    for (const r of all) {
        if (r !== filmRes && isGpu && r !== '720p' && r !== '1080p') continue;   // the local box's VRAM cap (panel rule)
        const off = list && !list.includes(r) ? `${resolutionLabel(manifestId, r, modelId)} isn't made by this engine${madeAt(r)}` : undefined;
        // FIX P1 (KC11-2): an off row SAYS what it is made at, on the row itself ("1080p · made at 768p"), not hover-only
        const d = off ? doorOf(r) : undefined;
        const label = off && d ? `${resolutionLabel(manifestId, r, modelId)} · made at ${short(d)}` : made ? short(r) : lbl(r);
        rows.push({ value: r === filmRes ? '' : r, label, off: !!off, why: off });
    }
    // UPRES LADDER (owner 2026-12-08, "draft to 8K"): an engine with a MAKER draft (ModelSpec.draft — Seedance 2.5,
    // FLUX 3) opens the list with its Draft row, in real pixels (upres-ladder `videoLadder`, the SAME reader as the
    // Finish row and /observability). A draft is finished later on the maker's own door as a new take.
    const ladder = regId && modelId && getProviderById(regId)?.models.find(m => m.id === modelId)?.draft ? videoLadder(regId, modelId, aspect) : null;
    if (ladder?.draft?.kind === 'maker') {
        const fin = ladder.finish?.sizes.map(z => z.text).join(' or ');
        rows.unshift({ value: MAKER_DRAFT_ROW, label: `Draft · ${ladder.draft.text}`, why: `The maker's own draft — cheap and quick; finish the take you like${fin ? ` at ${fin}` : ''} later.`, tags: ['draft'] });
    }
    return rows;
}

/** UPRES LADDER: the size row that means "the maker's own draft" (seg.makerDraft) — never a size word on the wire. */
export const MAKER_DRAFT_ROW = 'maker-draft';
/** The shot's size VALUE as the picker reads it (a maker draft = its own row). */
export const shotSizeValue = (seg: Pick<Segment, 'makerDraft' | 'size' | 'resolution'>): string => (seg.makerDraft ? MAKER_DRAFT_ROW : seg.size ?? seg.resolution ?? '');

/**
 * The SHAPE picker — the shot's format. Unset = the FILM's own shape (the project aspect),
 * shown as the PLAIN ratio (`16:9`) with NO "Film" word (owner v1.97 final, t_ab28eeb4:
 * "NO 'Film' WORD anywhere in aspect ratio / resolution menus … one '16:9'"), and greyed when
 * the model can't make it. A pick that only re-states the film's shape writes `undefined`
 * (the shot follows the film), exactly like the panel's door.
 */
export function shapeChoices(spec: JobSpec | null | undefined, filmAspect: string, current: string | undefined): PickChoice[] {
    const aspects = spec?.aspects?.filter(a => a !== 'auto') ?? null;
    const off = (a: string) => (aspects && !aspects.includes(a) ? `can't make ${a}` : undefined);
    const rows: PickChoice[] = [{ value: '', label: filmAspect, off: !!off(filmAspect), why: off(filmAspect) }];
    // EVERY ratio the model supports — read from its own `aspects` list, never a fixed pair of
    // presets (owner #5, t_f119c5ed). The standard vocabulary (16:9, 9:16, 1:1, 4:3, 3:4, 21:9,
    // 2:3, 3:2, 5:4, 4:5) is unioned in so the owner sees the whole range of shapes: the model's
    // own ratios are live, and any vocabulary ratio it can't make is GREYED with why, never hidden.
    const VOCAB = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9', '2:3', '3:2', '5:4', '4:5'];
    const seen = new Set<string>();
    // …and the shot's OWN shape is always a row (an AD-set 2.39:1 on a 16:9 film), so the picker never falls back to
    // the film's word while the shot is sent at another shape (owner 2026-11-13, honesty #5).
    for (const a of [...(aspects ?? []), ...VOCAB, ...(current ? [current] : [])]) {
        if (!a || a === 'auto' || seen.has(a)) continue;
        if (a === filmAspect && !current) continue;   // the film's own shape isn't repeated
        seen.add(a);
        const why = off(a);
        rows.push({ value: a, label: a, off: !!why, why });
    }
    return rows;
}

/* ═══════════════════════════════════════════════════════════════
   The Properties panel's TABS + TOOLS (2026-10-24, t_411ec85b)

   the owner's mockup: the panel is a header plus three tabs (Inputs /
   Direction / Sound), then a closed "Advanced" fold, a closed "Delivery &
   timeline" fold and a Tools grid. The VISUAL is the mockup's; WHICH settings
   appear is still read from the chosen model's own spec — never the mockup's
   example models.
   ═══════════════════════════════════════════════════════════════ */

/** The four inputs a shot can take, in the mockup's order. `job` = the job that MAKES this
 *  input the shot's own driver, used to spell the role. The icon is an Iconly pick so the row
 *  matches the rest of the canvas furniture. */
export const INPUT_DEFS: ReadonlyArray<{ key: 'first' | 'last' | 'audio' | 'video'; name: string; icon: IconlyKey }> = [
    { key: 'first', name: 'First frame', icon: 'film' },
    { key: 'last', name: 'Last frame', icon: 'film' },
    { key: 'audio', name: 'Audio', icon: 'audioClean' },
    { key: 'video', name: 'Source video', icon: 'film' },
];

/** Which of the four inputs THIS model takes — read from the model's own `inputs` on the spec
 *  for the shot's job (`inputFactsOf` speaks about what's WIRED; this speaks about what the
 *  MODEL accepts). '' = the model states nothing, so we show it as taken (never hide a row).
 *  `text?` / `image?` spellings in the manifest both count as taken. */
export function modelTakesInput(spec: JobSpec | null | undefined, key: 'first' | 'last' | 'audio' | 'video'): boolean {
    if (!spec) return true;
    const has = (re: RegExp) => spec.inputs.some(i => re.test(i));
    switch (key) {
        case 'first': return has(/^image\??$/i) || has(/first/i) || has(/^text\??$/i) || has(/keyframe/i);
        case 'last': return has(/last/i) || has(/first-last/i) || has(/keyframe/i);
        case 'audio': return has(/audio/i);
        case 'video': return has(/video/i);
    }
}

/** The role line on the right of an input row, in the mockup's voice ("Opening frame",
 *  "Driving track", "Continue from end"…). Derived from what the input DOES for this job —
 *  never a hard-coded per-model table. */
export function inputRole(job: Job, key: 'first' | 'last' | 'audio' | 'video', long: boolean): string {
    if (key === 'first') return long ? 'Opening frame' : 'Opening frame';
    if (key === 'last') return 'Ending frame';
    if (key === 'audio') return 'Driving track';
    // Source video: what the shot does with it depends on the job.
    if (job === 'extend') return 'Continue from end';
    if (job === 'video-to-video' || job === 'retake') return 'Edit source';
    return 'Motion / style reference';
}

/** Everything a shot needs to decide "can it be made, with what" — shared by card + panel. */
/** The card's choice rows for a shot, outside React — the hook below and the AD's Make box fill (lib/make-box/make-fill)
 *  read the SAME rows, so the box, the card and the AD can never offer different engines, sizes or lengths. */
export function shotPlanRows(seg: Segment, ranked: RankedModel[], filmAspect: string, made?: { px: string; value: string } | null) {
    // The default-pick rule is ONE function (`chosenModel`, AD-6) — the same one the AD's shot list
    // calls, so the card foot and the AD can never name different models.
    const chosen = chosenModel(ranked, seg.modelPick);
    // Shape-not-resolution (owner 2026-11-25): there is no film size. The unset ('') size row = the engine's OWN default
    // (video-cell makerDefaultSize — the first size its own menu lists), the same size the run sends for an unset shot.
    const mid = chosen?.model.manifestId;
    const filmRes = makerDefaultSize(mid && !getProviderById(mid) ? BRIDGE_PROVIDER_ALIASES[mid] ?? mid : mid, chosen?.model.modelId) ?? '';
    // LENGTH LOCK (owner 2026-11-13): the rows are ONLY the lengths the engine really makes (`shotLengths` — the run
    // door's own list); the spec's rows only where nothing is locked (the length follows the source / not stated).
    const job = shotJobOf(seg); // FIX O1: the Start from's job
    const locked = chosen ? shotLengths(chosen, job) : [];
    const durationRows: PickChoice<number>[] = locked.length ? locked.map((s) => ({ value: s, label: String(s) })) : durationChoices(chosen?.spec, Math.max(1, Math.round(seg.duration)));
    // What the LENGTH chip / card shows: the seconds really made (the store has already set the shot to one of them).
    const lengthMade = madeLength(durationRows, Math.max(1, Math.round(seg.duration)));
    // Honesty #5 (owner 2026-11-13): the sizes are built at the shape the run REALLY sends (the door's nearest shape —
    // `shotSentAspect`, videoCell's own snap), so the list only offers sizes of that shape.
    const sentAspect = shotSentAspect(chosen, job, seg.aspect || filmAspect);
    const resolutionRows = resolutionChoices(chosen?.spec, chosen?.model.manifestId, filmRes, chosen?.model.manifestId === 'comfyui', chosen?.model.modelId, sentAspect, seg.dfrSpatial, made);
    const shapeRows = shapeChoices(chosen?.spec, filmAspect, seg.aspect);
    return { chosen, durationRows, lengthMade, resolutionRows, shapeRows, filmRes };
}

/** shotPlanRows NOW, from the stores (the user's keys, the film's shape and size) — for code outside React. */
export function shotPlanNow(seg: Segment) {
    const ranked = rankShotModels(CAPABILITY_MAP, seg, userKeySet(), seg.duration);
    return { ranked, ...shotPlanRows(seg, ranked, useOutputAspect.getState().aspect ?? '16:9') };
}

/** HONEST TAKE LABEL (owner 2026-11-14): the take the shot SHOWS (its model from the take's own record) and, when
 *  the newest try failed, that try too — one line for the card back and the panel (TakeSettingsList `shownTakeLine`).
 *  The failed engine = the job list's own words for that run, else the runner's "<engine> failed: " error prefix, else
 *  the shot's picked engine (picked = run). */
export function useShownTake(seg: Segment | undefined, chosen?: { model: ModelCapability } | null) {
    const takes = useShotTakes(seg?.clipId);
    const job = useJobFor(seg?.id);
    if (!seg) return { takes, line: '' };
    const failed = seg.status === 'failed'
        ? { engine: (job?.phase === 'failed' ? job.engine : undefined) ?? seg.error?.match(/^([^:\n]{1,120}?) failed: /)?.[1] ?? (chosen ? plainModelName(chosen.model) : undefined), reason: seg.error }
        : null;
    return { takes, line: shownTakeLine(takes ? { count: takes.count, active: takes.active, model: takes.settings?.Model } : null, failed) };
}

export function useSegmentPlan(seg: Segment | undefined) {
    const wired = useSegmentWired(s => (seg ? s.byId[seg.id] : undefined)) ?? {};
    const keys = useMemo<ReadonlySet<KeyName>>(() => userKeySet(), [seg?.id]); // eslint-disable-line react-hooks/exhaustive-deps
    // The project shape, SUBSCRIBED (not getState): picking a new shape on the card updates every
    // card — the plan must re-derive when it changes, or the media box keeps the old ratio.
    const liveAspect = useOutputAspect(s => s.aspect);
    const ranked = useMemo(() => (seg ? rankShotModels(CAPABILITY_MAP, seg, keys, seg.duration) : []), [seg, keys]);
    // The models this shot leaves out — greyed with the map's own reason, never hidden (Card KF-5).
    const cant = useMemo<CantModel[]>(() => (seg ? planModels(shotJobOf(seg), keys, seg.duration, seg).cant : []), [seg, keys]);
    if (!seg) return null;
    const filmAspect = liveAspect ?? '16:9';
    const { chosen, durationRows, lengthMade, resolutionRows, shapeRows, filmRes } = shotPlanRows(seg, ranked, filmAspect);
    const fit = chosen?.fit ?? null;
    const sound = isSoundJob(seg.job);
    const draft = isDraft(seg);
    const needsStart = seg.job === 'image-to-video' || seg.job === 'first-last-frame';
    const missing = draft ? 'Drag this card onto the timeline to place it'
        : sound ? null
        : needsStart && !seg.firstKey && !wired.wiredStart && !seg.source.assetId ? 'Add a first picture (click First, drag one from the Bin, or wire it)'
        : seg.job === 'first-last-frame' && !seg.lastKey && !wired.wiredEnd ? 'Add a last picture (click Last, drag one from the Bin, or wire it)' : null;
    const hasWords = !!seg.prompt.trim() || !!wired.wiredDirection?.length;
    const connected = CONNECTED_JOBS.has(seg.job);
    const canMake = !!chosen && connected && fit?.kind !== 'split' && hasWords && !missing && seg.status !== 'generating';
    const make = () => window.dispatchEvent(new CustomEvent('storytown:make-segment', {
        detail: { id: seg.id, wired: { startFrame: wired.wiredStart, endFrame: wired.wiredEnd, direction: wired.wiredDirection } },
    }));
    // The ONE verb on the Make it button (t_1545ba5e): the model name sub-line is GONE — the card
    // header already shows the model, so the button is just the verb (one thin full-width bar).
    const makeLabel = !connected ? 'Not connected yet' : seg.status === 'generating' ? 'Making…'
        : (seg.status === 'done' ? 'New take' : 'Make it');
    const extras: ExtraSupport = extraSupportFor(chosen?.spec);
    // The card's own pickers (t_5ddc632c) — read from the SAME builders the panel uses, so the two
    // doors can never disagree. Built on the chosen model's spec + the project's own shape/size.
    const jobRows = jobChoices(seg.job);
    return { wired, ranked, cant, chosen, fit, sound, draft, missing, hasWords, connected, canMake, make, makeLabel, extras,
        filmAspect, filmRes, jobRows, durationRows, lengthMade, resolutionRows, shapeRows };
}

/* ═══════════════════════════════════════════════════════════════
   The shot's FOUR main pickers — Model, Duration, Aspect ratio, Resolution (owner GO 2026-11-13).
   ONE component each, drawn by the card (header + back) AND the Properties panel's Inputs tab: same rows (the plan's
   builders), same setters, same store fields — changing one door changes the other. Every list opens in the
   `CardPicker` portal (never clipped by the card face).
   ═══════════════════════════════════════════════════════════════ */
type ShotPlan = NonNullable<ReturnType<typeof useSegmentPlan>>;
const TIER_ORDER = ['480p', '720p', '1080p', '1440p', '4k'];
const tierOf = (v: string, filmRes: string) => (v === '' ? filmRes : videoSizeSetting(v) ?? v);

/** The size row a shot really has at its shape (honesty #5): its own pick when the list (built at the shape) holds it,
 *  else the row of the SAME tier, else the smallest. The run's `sizeInShape` (video-cell) applies the same rule. */
export function sizeAtShape(rows: readonly PickChoice[], current: string, filmRes: string): string {
    if (rows.some(r => r.value === current)) return current;
    const tier = tierOf(current, filmRes);
    // an explicit row of the tier first: on an LTX GPU recipe the '' row is LTX's own size, not the film's tier
    const same = rows.find(r => r.value !== '' && tierOf(r.value, filmRes) === tier) ?? rows.find(r => tierOf(r.value, filmRes) === tier);
    if (same) return same.value;
    const live = rows.filter(r => !r.off);
    const rank = (r: PickChoice) => TIER_ORDER.indexOf(tierOf(r.value, filmRes));
    return [...(live.length ? live : rows)].sort((a, b) => rank(a) - rank(b))[0]?.value ?? current;
}

/** A size row's value → the two fields it writes (a pixel row = the exact size + its tier; a tier/'' row clears pixels). */
export function sizePatch(v: string, draftResolution?: Segment['resolution']): Pick<Segment, 'resolution' | 'size' | 'makerDraft'> {
    // UPRES LADDER: the Draft row = the maker's draft switch + its one size (the price and the run read the same).
    if (v === MAKER_DRAFT_ROW) return { resolution: draftResolution, size: undefined, makerDraft: true };
    const px = /^\d+×\d+$/.test(v);
    return { resolution: ((px ? videoSizeSetting(v) : v) || undefined) as Segment['resolution'], size: px ? v : undefined, makerDraft: undefined };
}

/** The maker-draft size of the shot's chosen engine (its ModelSpec.draft.resolution), for `sizePatch`. */
export function draftResolutionOf(chosen: { model: ModelCapability } | null | undefined): Segment['resolution'] {
    return chosen ? getProviderById(chosen.model.manifestId)?.models.find(m => m.id === chosen.model.modelId)?.draft?.resolution as Segment['resolution'] : undefined;
}

/** The shape door (card + panel). It sets the PROJECT shape (owner t_5ddc632c: every card reshapes) and the shot then
 *  FOLLOWS it (its own override is cleared — the card shows exactly what is sent); the film row ('') just clears the
 *  override. The size is re-picked at the new shape: same tier, else the smallest. Returns the confirmation words. */
export function pickShotShape(seg: Segment, v: string, plan: Pick<ShotPlan, 'ranked' | 'filmRes'>): string | null {
    let msg: string | null = null;
    if (v) {
        useOutputAspect.getState().setAspect(v);
        msg = `Project format changed to ${v}`;
        bell(msg, 'info', undefined, 'Muybridge');
    }
    const next: Segment = { ...seg, aspect: undefined };
    const { resolutionRows } = shotPlanRows(next, plan.ranked, v || (useOutputAspect.getState().aspect ?? '16:9'));
    const cur = shotSizeValue(seg);
    const size = sizeAtShape(resolutionRows, cur, plan.filmRes);
    useSegments.getState().update(seg.id, { aspect: undefined, ...(size !== cur ? sizePatch(size, seg.resolution) : {}) });
    return msg;
}

/** The Model menu's rows (pure; ModelMenu draws exactly these). FIX O1 / GUARD Q2 (KC12-1): an engine whose shapes are
 *  all off the shot's stays a "Can't" row (its shape reason) — THE shape split (lib/shot-video-plan `splitByShape`), the
 *  same one `shotEngines(…, shape)` gives the AD's "Ready for" list; `guard-q2.test` compares the two. */
export function modelMenuGroups(plan: Pick<ShotPlan, 'ranked' | 'cant'>, tool?: StartFrom, fit?: ShotFitFacts,
    /** The shot — its Start from engines the run door refuses (video-cell `shotDoorRefusals` = `doorTakesJob`) are greyed. */
    seg?: Parameters<typeof shotDoorRefusals>[0]): ModelOptionGroup[] {
    const door = seg ? shotDoorRefusals(seg) : new Map<string, string>();
    const split = splitByShape(plan.ranked, fit);
    const fits = split.fits.filter(r => !door.has(modelPickOf(r)));
    const off = [...split.off, ...split.fits.filter(r => door.has(modelPickOf(r))).map(r => ({ row: r, why: door.get(modelPickOf(r))! }))];
    const cant = [...off.map(o => ({ model: o.row.model, why: o.why })),
        ...(fit ? plan.cant.map(c => ({ ...c, why: shotEngineCantWhy(c.model, fit) })) : plan.cant)];
    const all = buildModelOptions(fits, cant);
    return tool ? groupsForTool(all, tool) : all;
}

/** MODEL — the header's menu (Card KF-2) and the panel's Model row. Rows = `buildModelOptions` (greyed with why, never
 *  hidden); picking writes `seg.modelPick`. Which row is on is compared on the pick key (id), never on position. */
export function ModelMenu({ seg, plan, tool, fit }: { seg: Segment; plan: Pick<ShotPlan, 'ranked' | 'cant' | 'chosen'>;
    /** VIDEO-J3: the Start from tab — the list holds ONLY engines with that tool; the shot's engine is never changed here. */
    tool?: StartFrom;
    /** FIX N1 (KC9-4): a Storyboard shot's plan facts — each "Can't make this shot" row says the REAL reason for THIS
     *  shot (`shotEngineCantWhy`: its tool, picture, sound, shape, length), never the kind's generic one. */
    fit?: ShotFitFacts }) {
    const update = useSegments(s => s.update);
    const groups = modelMenuGroups(plan, tool, fit, seg);
    if (!groups.length) return null;
    const { chosen } = plan;
    const current = chosen ? modelPickValue(chosen.model.manifestId, chosen.model.modelId) : '';
    const inList = groups.some(g => g.rows.some(r => r.value === current));
    // `title` = the FULL model name: in the ONE header line the button may ellipsise it (t_ab28eeb4).
    return <CardPicker value={current} groups={groups} label="no model"
        display={tool && !inList ? `Pick a model for ${START_FROM_WORDS[tool]}` : chosen ? plainModelName(chosen.model) : 'no model'}
        title={chosen ? `Model — ${plainModelName(chosen.model)}` : 'Pick a model'} className="seg-pick seg-pick--model"
        onPick={v => update(seg.id, { modelPick: String(v) })} />;
}

/** DURATION — the shot's own seconds via setClipLength (THE door; the AD's setShotFormat seconds calls it too):
 *  `duration` + `durationAuto:false`. shot-lengths: `LengthsNote` under it says the previs vs clip note. */
export function DurationPicker({ seg, plan }: { seg: Segment; plan: Pick<ShotPlan, 'durationRows' | 'lengthMade'> }) {
    return <CardPicker value={plan.lengthMade} rows={plan.durationRows as PickChoice<PickValue>[]} label={`${plan.lengthMade} s`} className="seg-pick"
        onPick={v => { try { setClipLength(seg.id, Number(v)); } catch (e) { useToastStore.getState().showToast(e instanceof Error ? e.message : String(e), 'error'); } }} />;
}

/** shot-lengths: "Previs is 8 s · clip is 10 s — the model makes up the last 2 s." under Duration (never a block). */
export function LengthsNote({ segId }: { segId: string }) {
    useSegments(s => segmentById(s.segments, segId)?.duration);
    const note = useProjectStore(() => clipLengthsOf(segId)?.note ?? null);
    return note ? <div className="seg-notice" role="status" data-lengths-note="">{note}</div> : null;
}

/** ASPECT RATIO — shows the shape the shot is REALLY asked at (its own override, else the film's); picks via `pickShotShape`. */
export function AspectPicker({ seg, plan, onSaid }: { seg: Segment; plan: Pick<ShotPlan, 'shapeRows' | 'filmAspect' | 'ranked' | 'filmRes'>; onSaid?: (msg: string) => void }) {
    return <CardPicker value={seg.aspect ?? ''} rows={plan.shapeRows} label={seg.aspect || plan.filmAspect} className="seg-pick"
        onPick={v => { const msg = pickShotShape(seg, String(v), plan); if (msg) onSaid?.(msg); }} />;
}

/** FIX N1 (KC9-6, Klotho check 9: "1080p · exact size shown after the first take" filled the 148 px box and pushed its ▾
 *  out of sight): what the Resolution BOX says (the size word, "1080p") and the line UNDER it (the exact pixels sent,
 *  "1584×672 sent", else "exact size shown after the first take"). Your GPU's rows are pixels already: the box = the
 *  pixels, the line = the row's note ("LTX's own size"), if any. Pure (tested). */
export function resolutionBoxWords(rows: readonly PickChoice[], value: string, filmRes: string, chosen?: { model: ModelCapability } | null,
    /** FIX O1 (KC10-1): the shown take's REAL pixels (its record's Resolution — the size the take line shows). */
    made?: string,
    /** The shot's sent shape — the box says the real pixels of the chosen size (owner 2026-12-08: "720p" → "1280 × 720"). */
    aspect?: string): { box: string; under?: string } {
    const row = rows.find(r => r.value === value) ?? rows.find(r => r.value === '');
    const [head, ...rest] = (row?.label ?? filmRes).split(' · ');
    const tail = rest.join(' · ') || undefined;
    const takePx = made && /^\d+×\d+$/.test(made.trim()) ? `${made.trim()} made` : undefined;
    if (chosen && isGpuModel(chosen.model)) return { box: head, ...(takePx ?? tail ? { under: takePx ?? tail } : {}) };
    const isPx = /^\d+×\d+$/.test(head);
    // The BOX = real pixels (owner 2026-12-08): the take's made size, else the exact pixels sent, else the engine's own
    // pixels for the size at this shape; only an unmeasured size keeps its word.
    const pxOf = (t: string) => t.trim().replace(/^(\d+)×(\d+)$/, '$1 × $2');
    const known = takePx ? pxOf(made!) : isPx ? pxOf(head) : chosen && aspect ? pixelSize(chosen.model.manifestId, chosen.model.modelId, value || filmRes, aspect) : null;
    const box = typeof known === 'string' ? known : known ? `${known.w} × ${known.h}` : resolutionLabel(chosen?.model.manifestId, value || filmRes, chosen?.model.modelId);
    // a take → its real pixels; else the row the engine doesn't make says what it WILL be made at; else the pixels sent
    return { box,
        under: takePx ?? (row?.off && row.why ? row.why.replace(/^.*? — it will be (made at )/, '$1') : isPx ? `${head} sent` : tail ?? SIZE_NOT_MEASURED) };
}

/** RESOLUTION — only sizes of the shot's shape (`resolutionRows` are built at the sent shape); a pixel row is the exact size.
 *  The box shows the size word; the exact pixels sent are the line under it (FIX N1). */
export function ResolutionPicker({ seg, plan }: { seg: Segment; plan: Pick<ShotPlan, 'resolutionRows' | 'filmRes' | 'chosen' | 'ranked' | 'filmAspect'> }) {
    const update = useSegments(s => s.update);
    const { takes } = useShownTake(seg, plan.chosen);
    // FIX P1 (KC11-2): the shown take on THIS engine → the rows say its real pixels (the pay card's same function)
    const madePx = plan.chosen ? takeMadeSize(takes?.settings, plainModelName(plan.chosen.model)) : null;
    const rows0 = sizeAtShape(plan.resolutionRows, shotSizeValue(seg), plan.filmRes);
    const rows = madePx ? shotPlanRows(seg, plan.ranked, plan.filmAspect, { px: madePx, value: rows0 }).resolutionRows : plan.resolutionRows;
    const value = sizeAtShape(rows, shotSizeValue(seg), plan.filmRes);
    const words = resolutionBoxWords(rows, value, plan.filmRes, plan.chosen, madePx ?? undefined, seg.aspect || plan.filmAspect); // GUARD Q2: THE made size (takeMadeSize)
    return <>
        <CardPicker value={value} rows={rows} label={rows.find(r => r.value === '')?.label ?? plan.filmRes} className="seg-pick"
            display={words.box} title={`Resolution — ${words.box}${words.under ? ` · ${words.under}` : ''}`}
            onPick={v => update(seg.id, sizePatch(String(v), draftResolutionOf(plan.chosen)))} />
        {words.under && <span className="seg-res-px" data-res-px="">{words.under}</span>}
    </>;
}

/** The Tools tab's own look for the Finish… / Upscale… rows (seg-settings__tool buttons + its head / note — no new styles). */
const toolLook = (t: ClipTool): RowLook => ({
    item: (p) => (
        <button key={p.key} className="seg-settings__tool" disabled={p.disabled} title={p.hint} onClick={p.onClick}>
            <IconlyHoverIcon gif={ICONLY_PICKS[t.icon].gif} png={ICONLY_PICKS[t.icon].png} size={16} />
            <span className="seg-settings__tool-name">{p.label}{p.side ? ` · ${p.side}` : ''}</span>
        </button>
    ),
    head: (text) => <div key={`h-${text}`} className="dv-sect__head">{text}</div>,
    note: (text, key) => <div key={key ?? text} className="dv-note">{text}</div>,
});

export default function SegmentSettings({ segmentId }: { segmentId: string }) {
    const seg = useSegments(s => segmentById(s.segments, segmentId));
    const update = useSegments(s => s.update);
    const replace = useSegments(s => s.replace);
    const plan = useSegmentPlan(seg);
    // The take in the cut and what made it (Card R2) — the same hook the card back uses, so the two
    // surfaces can never disagree. Called above the early return: `seg` is read on the line above, and
    // hooks must run on every render (unlike `plan`, which may be null).
    const { takes, line: takeLine } = useShownTake(seg, plan?.chosen);
    // The two drawing editors the Output node had (motion paths, paint-a-region), back on the Shot's
    // Properties (2026-10-18). They draw on the picture wired into “first”.
    const [editor, setEditor] = useState<null | 'motion' | 'region'>(null);
    useGpuMachines();
    const styleLoras = useStyleLoras(plan?.chosen?.model.manifestId === 'comfyui');
    const project = useProjectStore(s => s.project);
    // The mockup's tabs + folds (t_411ec85b). Inputs is the landing tab — it is where a
    // missing required input is spelled out, so the owner sees the yellow line on open.
    // (t_fee640cf: the Advanced / Delivery folds are gone — both are now the Advanced TAB, plain rows,
    // so the two fold-open flags that used to live here went with them.)
    const [tab, setTab] = useState<PropertyTab>('Inputs');
    // FINISH vs UPSCALE: the footer's Finish… opens the Tools tab's Finish… in place.
    const [finishOpen, setFinishOpen] = useState(false);
    // S25: a Storyboard shot's package on the model shown — Start from + Uses / Skips (the plan the run sends).
    const videoPlan = useShotVideoPlan(seg, seg?.modelPick || (plan?.chosen ? `${plan.chosen.model.manifestId}|${plan.chosen.model.modelId}` : undefined));
    // VIDEO-J3: a Storyboard shot shows its engine's settings only once its tab's tool is on the engine.
    const planReady = !videoPlan || startTabState(videoPlan) === 'ready';
    if (!seg || !plan) return null;
    const { wired, chosen, fit, sound, draft, missing, canMake, make, makeLabel, connected, extras } = plan;
    // FINISH vs UPSCALE (owner GO 2026-12-08): this take's model's Finish… (null = that model has no finish → no row).
    const clipFacts = clipFactsOf(takes, seg.duration); // SOURCE-SIZE TRUTH: the take in use's measured pixels
    const finish = seg.clipId && seg.status === 'done' ? finishMenu({ pick: seg.modelPick, takeSettings: takes?.settings, aspect: seg.aspect || plan.filmAspect, clip: clipFacts }) : null;
    const pickFromBin = (role: 'image' | 'video' | 'audio', multiple?: boolean) =>
        usePipelineUIStore.getState().requestBinPick({ role, multiple });

    /* Everything the panel's body reads, derived ONCE here (the tab/fold JSX below is a thin
       shell). The model's own spec is the single source for what each control can do — no
       second table, exactly as the model list does. */
    const spec = chosen?.spec;
    const name = chosen ? plainModelName(chosen.model) : '';
    const ex = spec?.extras ?? [];
    const hasExtra = (re: RegExp) => ex.some(e => re.test(e));
    const canCamera = hasExtra(/camera/i);
    const canAudioToggle = hasExtra(/audio-toggle/i) || spec?.output === 'video+audio';
    // Some models ALWAYS render a native soundtrack and expose no sound-off field (MiniMax H3 Max
    // family, Veo). The manifest's videoControls.audioMode carries that truth — same source the Output
    // card reads. 'forced-on' ⇒ the panel shows Synced sound pinned On, Off greyed out (owner rule:
    // if a model always makes sound, never show a way to turn it off).
    const audioLocked = chosen ? getProviderById(chosen.model.manifestId)?.videoControls?.audioMode === 'forced-on' : false;
    // Prompt rewrite — ONE row for both kinds of models (owner rule 2026-10-22: we feed the
    // model exactly what we wrote; any model-side rewrite is a visible choice, default OFF).
    //  'off-on'   → the model has a real off switch (Wan 3.0 `enable_prompt_expansion`)  ⇒ Off | On
    //  'low-high' → it always rewrites a little (FLUX 3 Max `reasoning_level`)           ⇒ Low | High
    const rewrite = extras.promptRewrite;   // spec carries `prompt-rewrite:off-on` / `:low-high`
    const rewriteOffOn = rewrite === 'off-on';
    // Where the model has no true off value, the note says so instead of pretending (Seedream Edit
    // `enhance_prompt_mode`, FLUX 3 Max) — manifest annotates the extra with `prompt-rewrite-min`.
    const rewriteMin = extras.promptRewriteMin;
    const rewriteObq = rewrite === 'off-balanced-quality';
    // Same list the AD's setShotSettings checks against (src/lib/shot-choices.ts — one source, two doors).
    const rewriteChoices = rewrite ? promptRewriteChoices(rewrite) : promptRewriteChoices('low-high');
    // LTX-15: the slot's write is setShotStyleLora — the SAME function the AD calls (one action, two doors).
    const lPick = `${chosen?.model.manifestId}|${chosen?.model.modelId}`;
    const loraOn = styleLoraEngineOk(lPick);        // your GPU (LTX, not Fidelity)
    const loraOk = loraOn && loraSlotOk(lPick);      // …and its recipe has the LoRA slot
    const projLoras = projectLoras(project);
    const shotL = shotLora(seg, project, lPick, styleLoras.length ? styleLoras : undefined);
    const loraDefault = shotLora({ ...seg, styleLora: undefined }, project, lPick);
    const ownedFiles = new Set(projLoras.flatMap(e => (e.lora?.versions ?? []).map(v => v.gpuFile).filter(Boolean)));
    const gpuStyles = styleLoras.filter(f => !ownedFiles.has(f));   // a project LoRA's file is listed by its Bible name only
    const strayFile = !!seg.styleLora && seg.styleLora !== 'none' && !seg.styleLora.startsWith('bible:') && !styleLoras.includes(seg.styleLora) ? seg.styleLora : null;
    const setLora = (ask: StyleLoraAsk) => void setShotStyleLora(seg.id, ask, { engineName: name })
        .then(r => { if (!r.ok) useToastStore.getState().showToast(r.error, 'error'); });
    const canNeg = takesNegativeAndSeed(chosen?.model.manifestId);
    const canSeed = takesNegativeAndSeed(chosen?.model.manifestId);   // other fal manifests roll their own random seed
    const canCuts = hasExtra(/multi-shot/i) || chosen?.model.manifestId === 'comfyui';
    const strengthSpec = promptStrengthFor(chosen?.model.manifestId ?? '');
    const fpsList = spec?.fps ?? null;
    const bitrateList = spec?.bitrateModes ?? null;
    /* The sentence a greyed row speaks — `cantSay`, NOT `cant`: `cant` is the destructured
       CantModel[] the model list draws its "Can't make this shot" group from. Never shadow it. */
    const cantSay = cantSayFor(name);   // shared with the AD's refusals (shot-choices.ts)
    const rowWhy = greyedRowWhy(name);
    const cuts = seg.prompt.match(/hard cut transitions to/gi)?.length ?? 0;
    const picOk = !!wired.wiredStart;
    /* NO footer status line any more (t_1545ba5e, the owner: remove the status line from the footer).
       What the shot is waiting for is still spelled out where it matters — the Inputs tab's yellow
       PanelNote (`missing`) and the Make it button's own disabled-with-reason title. */
    /* NO `specLimits` help line any more (t_264f7b09): every explanation line in the panel became a
       hover overlay on its setting's name, and this one had no row to hang off. The chosen model's
       own limits are read where they matter — the model list's `modelWhy` and each row's `why`. */

    /* ═══ What made the take in the cut (Card R2) — the take's OWN record, not the controls below: it keeps
         describing the picture in the edit after these change. Old takes have none and say so in one muted line.
         VIDEO-J4 (owner 2026-11-18): on a Storyboard shot (the Start from tabs) it sits BELOW the tab content, so the
         tool choice is always the first thing; any other shot keeps it at the top. ═══ */
    const takeBlock = takeLine && <Sect title="This take">
        {/* HONEST TAKE LABEL: which take is shown; a failed newest try is named too (useShownTake). */}
        {seg.status === 'failed' ? <PanelNote kind="warn"><span data-take-line="">{takeLine}</span></PanelNote>
            : <div className="take-settings__title" data-take-line="">{takeLine}</div>}
        {takes && <DraftFinishLine clipId={seg.clipId} take={takes.active + 1} settings={takes.settings} />}
        {takes && <TakeSettingsList settings={takes.settings} muted />}
    </Sect>;

    return (
        <div className={`seg-settings ${sound ? 'is-sound' : ''}`} data-panel-for={`segment-${seg.id}`} data-panel-kind="segmentNode">
            {/* Header = the shot's NAME only (t_1545ba5e, the owner: "HEADER = only the shot's NAME …
                REMOVE the job ('KEYFRAMES TO VIDEO') and the time range … the time doesn't belong
                there"). The name is the shot's own label (e.g. "1DT1"), falling back to its letter
                ("E") / draft "D" — the SAME `wired.label ?? wired.number` source the card header reads,
                so the two can never disagree. NO close ×: the panel is a FIXED docked part of the
                layout (the full-height Properties bar, PropertiesBar.tsx), so closing it would leave a hole — it stays open. */}
            <div className="seg-settings__head">
                {/* "Shot T" in the app's panel-header style (owner 2026-11-13: never a lone letter). */}
                <span className="seg-settings__kind">{sound ? 'Sound' : 'Shot'}</span>{' '}
                <span className={`segment-card__num ${draft ? 'is-draft' : ''}`}>{wired.label ?? (draft ? 'D' : wired.number ?? '–')}</span>
            </div>

            {/* PROMPT FIRST (owner GO 2026-11-14): the ONE editable prompt — `seg.prompt`, the field the AD reads and the
                runner sends. A sound shot's box is "Words to speak". The card's back only shows a summary now. */}
            <ShotPromptBox seg={seg} chosen={chosen} />

            <PropertyTabs value={tab} onPick={setTab} />

            <div className="seg-settings__body">
                {/* "This take" (takeBlock above): at the top on any shot but a Storyboard shot's — that one draws it last. */}
                {!videoPlan && takeBlock}

                {/* ═══════════════ INPUTS tab ═══════════════
                    The mockup's four input rows (icon · name · role on the right · a picker of what's
                    connected). What each model TAKES comes from its own spec (`modelTakesInput`); what
                    is CONNECTED comes from the canvas wires + the shot's keys (inputFactsOf). An input
                    this model can't take shows "Not on this model", greyed, NEVER hidden. */}
                {tab === 'Inputs' && (
                    <div className="seg-tabpane">
                        {/* The shot's main pickers FIRST (owner GO 2026-11-13) — the SAME components the card draws
                            (ModelMenu / DurationPicker / AspectPicker / ResolutionPicker): one store value each, so a
                            change in either place shows in both. Same grid rows as the rest of the panel. */}
                        {/* VIDEO-J3 (owner 2026-11-17): a Storyboard shot's settings start with the Start from TABS — First frame |
                            Ingredients — and each tab shows only its own pictures, a Model list of engines with that tool, then
                            that engine's settings (ShotVideoPlanRows). Any other shot keeps today's rows. */}
                        {videoPlan
                            ? <ShotVideoPlanRows seg={seg} plan={videoPlan} model={<Row k="Model"><ModelMenu seg={seg} plan={plan} tool={videoPlan.startFrom} fit={fitFactsOfPlan(videoPlan, { aspect: seg.aspect || plan.filmAspect, job: shotJobOf(seg), aspectsOf: modelDoorAspects })} /></Row>} />
                            : <Row k="Model"><ModelMenu seg={seg} plan={plan} /></Row>}
                        {planReady && <>
                            {/* A spoken line: words (the box above) → voice → length (owner 2026-11-14). */}
                            {seg.job === 'text-to-speech' && <VoiceBlock seg={seg} engine={chosen?.model.manifestId ?? ''} update={update} />}
                            {plan.durationRows.length > 0 && <Row k="Duration"><DurationPicker seg={seg} plan={plan} /></Row>}
                            {plan.durationRows.length > 0 && <LengthsNote segId={seg.id} />}
                            {!sound && <Row k="Aspect ratio"><AspectPicker seg={seg} plan={plan} /></Row>}
                            {!sound && plan.resolutionRows.length > 0 && <Row k="Resolution"><ResolutionPicker seg={seg} plan={plan} /></Row>}
                        </>}
                        {planReady && missing && <PanelNote kind="warn">{missing}.</PanelNote>}
                        {seg.error && seg.status !== 'failed' && <PanelNote kind="warn">{seg.error}</PanelNote>}
                        {seg.unsavedTake && seg.status !== 'generating' && (
                            <PanelNote kind="warn">
                                {seg.unsavedTake.engineName} made this take but it isn{'\u2019'}t saved yet.
                                <button className="dv-btn" onClick={() => window.dispatchEvent(new CustomEvent('storytown:segment-retry-save', { detail: seg.id }))}>
                                    Try saving again
                                </button>
                            </PanelNote>
                        )}
                        {planReady && chosen && fit?.kind === 'split' && (
                            <PanelNote kind="warn">
                                {chosen.model.name} makes at most {Math.max(...fit.parts).toFixed(0)} s at a time.
                                <button className="dv-btn" onClick={() => replace(seg.id, splitForModel(seg, chosen.spec))}>
                                    Split into {fit.parts.length} shots ({fit.parts.map(p => p.toFixed(1)).join(' + ')} s)
                                </button>
                            </PanelNote>
                        )}
                        {/* First / Last frame + Audio + Source video. Frames keep the WHOLE existing FramesRow
                            behaviour (pick from Bin, drop, × clear, job follows) — the row above it just
                            gives it the mockup's frame. */}
                        {/* A Keyframes shot shows ALL its pictures as a NUMBERED list, each with its
                            time in the shot (owner, t_e40a799e) — the SAME `seg.keyframes` the wires
                            derive and the AD reads. A First & Last Frame shot keeps its two slots. */}
                        {videoPlan ? null : !sound && seg.job === 'keyframes'
                            ? <PicturesRow seg={seg} cap={keyframeCap(chosen?.spec)} update={update} />
                            : !sound ? <FramesRow seg={seg} wired={wired} name={chosen ? plainModelName(chosen.model) : ''} update={update} /> : null}
                        {/* owner GO 2026-11-14 — THE SHOT'S MODE FOLLOWS WHAT YOU GIVE IT: every video shot shows ALL its
                            input slots; each says what it does in THIS mode, "Not in this mode — adding one switches to <mode>",
                            or "<Model> can't take <x>" + the models that can (lib/shot-mode, the SAME decider the write uses). */}
                        {!sound && !videoPlan && <ShotInputRows seg={seg} wired={wired} model={chosen?.model} />}
                        {/* NO "Driving text" row (owner 2026-11-14: "Script to speak" with no box) — a sound shot's words
                            are the "Words to speak" box at the top of the panel (ShotPromptBox). */}

                        {/* The old "no field on both card and panel" rule (t_91af2849) is REPLACED by owner GO
                            2026-11-13: both doors draw the SAME picker components above — never a copy. */}
                    </div>
                )}

                {/* ═══════════════ DIRECTION tab ═══════════════
                    The prompt (the ONE place words live) + everything about HOW the shot is directed:
                    camera, motion path, multi-shot, references, union control, region. Every row keeps
                    what it had; only its home changed. */}
                {tab === 'Direction' && (
                    <div className="seg-tabpane">
                        {/* NO Prompt row in a tab: the prompt is the box at the TOP of the panel (owner GO 2026-11-14,
                            ShotPromptBox). `wiredDirection` (what the canvas wiring sends along with the words) stays here. */}
                        {/* PANE STATUS, not row help: what the canvas wiring sends along with the words.
                            `--in` is retired (t_264f7b09 — a row's help is a hover overlay now), so this
                            is a plain `.dv-note`. It has no setting name to hang off, so it stays a line. */}
                        {!!wired.wiredDirection?.length && <div className="dv-note">Also sent (wired in): {wired.wiredDirection.join(' · ').slice(0, 200)}</div>}

                        {/* (t_fee640cf) The old Sound TAB is gone; its single row lives here. A text-to-speech shot's voice
                            moved to the Inputs tab, right under its model (owner 2026-11-14: words → voice → length). */}
                        {chosen && !sound && (
                            <Sect title="Sound" onReset={seg.syncAudio === false ? () => update(seg.id, { syncAudio: undefined }) : undefined}>
                                <Row k="Synced sound" off={!canAudioToggle} why={cantSay('make sound with the picture', 'LTX 2.5 / Veo 3.1')}>
                                    {/* `audioLocked` (audioMode 'forced-on', e.g. MiniMax H3 Max): this model always makes
                                        sound, so the row shows On locked and Off greyed with the reason — the same greyed style
                                        the panel already uses for an unavailable choice (e.g. 480p). No off-switch. */}
                                    <Seg value={audioLocked ? 'on' : seg.syncAudio === false ? 'off' : 'on'}
                                        options={[{ v: 'on', label: 'On' }, { v: 'off', label: 'Off', off: audioLocked ? `${name} always makes sound — nothing to turn off` : undefined }]}
                                        onPick={v => update(seg.id, { syncAudio: v === 'on' })} />
                                </Row>
                            </Sect>
                        )}

                        {chosen && !sound && (
                            <>
                                <Sect title="Camera" onReset={() => update(seg.id, { cameraMotion: undefined, motionTrack: undefined })}>
                                    <Row k="Move" off={!canCamera} why={rowWhy.cameraMove}
                                        onReset={seg.cameraMotion ? () => update(seg.id, { cameraMotion: undefined }) : undefined}>
                                        {canCamera
                                            ? <PanelSelect aria-label="Camera move" value={seg.cameraMotion ?? ''}
                                                onPick={v => update(seg.id, { cameraMotion: v || undefined })}
                                                options={CAMERA_MOVES.map(([v, l]) => ({ v, label: l }))} />
                                            : <span className="dv-pending">{NOT_ON_MODEL}</span>}
                                    </Row>
                                    <Row k="Motion path" off={!extras.motionPath} why={cantSay('follow a drawn path', `${LTX_BASE} · IC-LoRA Motion Track`)}
                                        onReset={seg.motionTrack?.paths?.length ? () => update(seg.id, { motionTrack: undefined }) : undefined}>
                                        <button className="dv-btn" disabled={!extras.motionPath || !picOk}
                                            title={!picOk ? 'Wire a picture into “first” — you draw on it' : 'Opens the first picture full size — draw where things move'}
                                            onClick={() => setEditor('motion')}>{(seg.motionTrack?.paths?.length ?? 0) > 0 ? `Edit ${seg.motionTrack!.paths.length} path${seg.motionTrack!.paths.length === 1 ? '' : 's'}` : 'Draw on the first picture…'}</button>
                                    </Row>
                                    <Row k="Multi-shot" off={!canCuts} why={cantSay('cut inside one take', 'LTX 2.5')}>
                                        <button className="dv-btn" disabled={!canCuts}
                                            title="Several cuts in one take — same actor, set and light. Writes the cut layout into your words."
                                            onClick={() => {
                                                if (cuts) return;
                                                const first = seg.prompt.trim() || 'Wide shot: …';
                                                update(seg.id, { prompt: `${first} A hard cut transitions to a medium shot: … A hard cut transitions to a close-up: …` });
                                            }}>{cuts ? `${cuts + 1} shots in this take` : 'Add cuts'}</button>
                                    </Row>
                                </Sect>

                                <Sect title="Drive it" onReset={() => update(seg.id, { refKeys: undefined, unionMode: '' as Segment['unionMode'], inpaint: undefined })}>
                                    {/* References moved to the Inputs tab (owner GO 2026-11-14): one row, the shot's mode follows it. */}
                                    <Row k="Union control" off={!extras.union} why={cantSay('follow a reference clip', `${LTX_BASE} · IC-LoRA Union Control`)}>
                                        <Seg value={seg.unionMode ?? ''} options={[{ v: '', label: 'Off' }, { v: 'depth', label: 'Depth' }, { v: 'canny', label: 'Edges' }, { v: 'pose', label: 'Pose' }]}
                                            onPick={v => update(seg.id, { unionMode: v as Segment['unionMode'] })} />
                                    </Row>
                                    {extras.union && !!seg.unionMode && (
                                        <Row k="Strength" onReset={() => update(seg.id, { unionStrength: 1 })}>
                                            <span className="dv-slider"><input type="range" min={0} max={1} step={0.05} value={seg.unionStrength ?? 1}
                                                onChange={e => update(seg.id, { unionStrength: Number(e.target.value) })} /><span className="dv-num">{(seg.unionStrength ?? 1).toFixed(2)}</span></span>
                                        </Row>
                                    )}
                                    <Row k="Region" off={!extras.region} why={cantSay('change only a painted area', 'an inpaint model')}
                                        onReset={seg.inpaint?.maskDataUrl ? () => update(seg.id, { inpaint: undefined }) : undefined}>
                                        <button className="dv-btn" disabled={!extras.region || !picOk}
                                            title={!picOk ? 'Wire a picture into “first” — you paint on it' : 'Opens the first picture full size — paint the area to change'}
                                            onClick={() => setEditor('region')}>{seg.inpaint?.maskDataUrl ? 'Edit painted area' : 'Paint on the first picture…'}</button>
                                    </Row>
                                </Sect>

                                <Sect title="Prompt tools">
                                    <Row k="Enhance prompt" onReset={seg.enhancePrompt ? () => update(seg.id, { enhancePrompt: false }) : undefined}>
                                        <Seg value={seg.enhancePrompt ? 'on' : 'off'} options={[{ v: 'on', label: 'On' }, { v: 'off', label: 'Off' }]}
                                            onPick={v => update(seg.id, { enhancePrompt: v === 'on' })} />
                                    </Row>
                                    {/* The model's own rewrite dial — it sits with the words it rewrites. */}
                                    <Row k="Prompt rewrite" off={!rewrite} why={cantSay('rewrite your prompt', 'FLUX 3 Max / Wan 3.0')}
                                        note={rewriteObq
                                            ? 'off sends your words exactly as written; balanced/quality let MiniMax rewrite them before it shoots'
                                            : (rewriteOffOn
                                                ? (rewriteMin
                                                    ? "off means we send your words as written; the model can't be fully off — even Off still reworks them a little"
                                                    : 'off means we send your words exactly as written; on lets the model expand them before it shoots')
                                                : (rewriteMin
                                                    ? "this model always reworks your words a little — low keeps them closest, it can't be fully off"
                                                    : 'how hard the model rewrites your words before it shoots — low keeps them, high expands them'))}
                                        onReset={seg.promptRewrite ? () => update(seg.id, { promptRewrite: undefined }) : undefined}>
                                        <Seg value={seg.promptRewrite ?? (rewriteOffOn || rewriteObq ? 'off' : 'low')} options={rewriteChoices}
                                            onPick={v => update(seg.id, { promptRewrite: v as 'off' | 'on' | 'low' | 'high' | 'balanced' | 'quality' })} />
                                    </Row>
                                    <Row k="Prompt strength" off={!strengthSpec} why={cantSay('set prompt strength', 'Kling 3 / LTX 2.5')}
                                        note="how strictly the model follows your words — higher sticks closer"
                                        onReset={seg.promptStrength != null ? () => update(seg.id, { promptStrength: undefined }) : undefined}>
                                        {strengthSpec && (
                                            <span className="dv-slider"><input type="range" min={strengthSpec.min} max={strengthSpec.max} step={strengthSpec.step} value={seg.promptStrength ?? strengthSpec.def}
                                                onChange={e => update(seg.id, { promptStrength: Number(e.target.value) })} /><span className="dv-num">{(seg.promptStrength ?? strengthSpec.def).toFixed(2)}</span></span>
                                        )}
                                    </Row>
                                </Sect>
                            </>
                        )}

                    </div>
                )}

                {/* ═══════════════ ADVANCED tab ═══════════════ (2026-10-24, t_fee640cf)
                    Everything the closed "Advanced" and "Delivery & timeline" folds used to hold, now
                    PLAIN ROWS in their own tab — no folds inside it. A setting this model doesn't
                    support is a DISABLED field with placeholder "Not available for this model" —
                    never hidden, never invented. */}
                {tab === 'Advanced' && (
                    <div className="seg-tabpane">
                        {/* MAKER SETTINGS (owner rule 2026-11-14): your GPU's recipe — every documented setting at the maker's default. */}
                        {!sound && chosen?.model.manifestId === 'comfyui' && chosen.model.modelId && <ShotMakerSettings seg={seg} recipe={chosen.model.modelId} />}
                        {!sound && chosen && (
                            <Sect title="Advanced" onReset={() => update(seg.id, { fps: undefined, bitrateMode: undefined, beatSync: undefined })}>
                                <Row k="Frame rate" off={!fpsList} why={rowWhy.frameRate}
                                    onReset={seg.fps ? () => update(seg.id, { fps: undefined }) : undefined}>
                                    {fpsList
                                        ? <Seg value={seg.fps ?? 0} onPick={v => update(seg.id, { fps: v || undefined })}
                                            options={[{ v: 0, label: 'Auto' }, ...fpsList.map(f => ({ v: f, label: String(f) }))]} />
                                        : <span className="dv-pending">{NOT_ON_MODEL}</span>}
                                </Row>
                                <Row k="Avoid" off={!canNeg} why={rowWhy.negativePrompt}
                                    onReset={seg.negativePrompt ? () => update(seg.id, { negativePrompt: undefined }) : undefined}>
                                    {canNeg
                                        ? <input className="dv-input" placeholder="static, motionless, distorted"
                                            value={seg.negativePrompt ?? ''} onChange={e => update(seg.id, { negativePrompt: e.target.value || undefined })} />
                                        : <span className="dv-pending">{NOT_ON_MODEL}</span>}
                                </Row>
                                <Row k="Seed" off={!canSeed} why={rowWhy.seed}
                                    onReset={seg.seed ? () => update(seg.id, { seed: undefined }) : undefined}>
                                    {canSeed
                                        ? <input className="dv-input dv-input--num" placeholder="random" inputMode="numeric"
                                            value={seg.seed ?? ''} onChange={e => update(seg.id, { seed: e.target.value.replace(/\D/g, '') || undefined })} />
                                        : <span className="dv-pending">{NOT_ON_MODEL}</span>}
                                </Row>
                                {/* Style LoRA (owner 2026-11-19): the project's LoRAs by their Bible NAME, then the GPU's other style
                                    files; '' = the project default, 'none' = None (beats the default). Read through the ONE
                                    resolver shotLora — the run, the job line and the AD read the same answer. */}
                                <Row k="Style LoRA" off={!loraOk} why={loraOn ? NO_SLOT_LINE : GPU_ONLY_HINT}
                                    onReset={seg.styleLora ? () => setLora({ lora: null }) : undefined}>
                                    <StSelect style={{ width: '100%' }} aria-label="Style LoRA" value={seg.styleLora ?? ''} onChange={e => setLora({ lora: e.target.value || null })}>
                                        <option value="">{loraDefault ? `Project default — ${loraDefault.name}` : 'Project default (none set)'}</option>
                                        <option value="none">None</option>
                                        {projLoras.length > 0 && <optgroup label="This project">
                                            {projLoras.map(e => <option key={e.id} value={loraRef(e.id)}>{e.name}</option>)}
                                        </optgroup>}
                                        {(gpuStyles.length > 0 || strayFile) && <optgroup label="On your GPU">
                                            {strayFile && <option value={seg.styleLora}>{`${seg.styleLora} (not on your GPU now)`}</option>}
                                            {gpuStyles.map(f => <option key={f} value={f}>{f}</option>)}
                                        </optgroup>}
                                    </StSelect>
                                </Row>
                                {loraOk && <Row k="LoRA strength" note={`Lightricks' default is ${STYLE_LORA_DEFAULT_STRENGTH} — lower it when the LoRA overwhelms the prompt`}
                                    onReset={seg.styleLoraStrength != null && seg.styleLoraStrength !== STYLE_LORA_DEFAULT_STRENGTH ? () => setLora({ strength: STYLE_LORA_DEFAULT_STRENGTH }) : undefined}>
                                    <span className="dv-slider"><input type="range" aria-label="Style LoRA strength" min={0} max={STYLE_LORA_MAX_STRENGTH} step={0.05}
                                        disabled={!shotL} value={seg.styleLoraStrength ?? STYLE_LORA_DEFAULT_STRENGTH}
                                        onChange={e => setLora({ strength: Number(e.target.value) })} /><span className="dv-num">{(seg.styleLoraStrength ?? STYLE_LORA_DEFAULT_STRENGTH).toFixed(2)}</span></span>
                                </Row>}
                                {shotL?.line && <div className="dv-row" data-lora-line="">
                                    <span className="dv-pending" role="status">{shotL.line}</span>
                                    {shotL.needs === 'install' && shotL.entryId && <button type="button" className="st-btn" data-lora-install=""
                                        onClick={() => void installLoraVersion(shotL.entryId!).then(r => useToastStore.getState().showToast(r.ok ? `The ${r.entry.name} LoRA is on your GPU.` : r.error, r.ok ? 'success' : 'error'))}>Install it</button>}
                                </div>}
                                {/* Encoding bitrate ONLY when the chosen model's own spec offers encode modes. */}
                                <Row k="Bitrate" off={!bitrateList} why={`${name} picks its own encode quality`}
                                    onReset={seg.bitrateMode ? () => update(seg.id, { bitrateMode: undefined }) : undefined}>
                                    {bitrateList
                                        ? <Seg value={seg.bitrateMode ?? 'high'} onPick={v => update(seg.id, { bitrateMode: v as Segment['bitrateMode'] })}
                                            options={[{ v: 'high', label: 'High' }, { v: 'standard', label: 'Standard' }]} />
                                        : <span className="dv-pending">{NOT_ON_MODEL}</span>}
                                </Row>
                                <Row k="Beat sync" onReset={(seg.beatSync ?? true) !== true ? () => update(seg.id, { beatSync: undefined }) : undefined}
                                    note="Align cut to music beat — the action lands on the beat">
                                    <Seg value={seg.beatSync ?? true ? 'on' : 'off'} onPick={v => update(seg.id, { beatSync: v === 'on' })}
                                        options={[{ v: 'on', label: 'On' }, { v: 'off', label: 'Off' }]} />
                                </Row>
                                {/* NO Keyframes row here any more (owner, t_e40a799e, 2026-10-24):
                                    keyframes are an INPUT, so the numbered picture list with its times
                                    lives on the Inputs tab (`PicturesRow`). The row that used to read
                                    the markers back here was a SECOND door onto the same data. */}
                            </Sect>
                        )}
                        {/* TOOLS-B8: OUTPUT — the same Format / Quality / Size the tool cards show,
                            from the maker's grid output options. Greyed = the maker can't; never hidden.
                            A shot run has no output-pick door yet, so nothing here is pickable (a pick
                            would be silently dropped) — the note says so. */}
                        {!sound && chosen && (() => {
                            const ov = shotOutputView({ manifestId: chosen.model.manifestId, modelId: chosen.model.modelId, name }, seg.resolution ?? plan.filmRes, seg.aspect ?? plan.filmAspect);
                            const list = (picks: OutputPick[]) => [{ v: '', label: 'Maker default' },
                                ...picks.map(p => ({ v: p.id, label: p.offered ? p.label : `${p.label} — ${p.why}`, off: true, why: p.why }))];
                            const offered = [...ov.plan.formats, ...ov.plan.quality].some(p => p.offered);
                            return (
                                <Sect title="Output">
                                    <Row k="Format" off={!ov.plan.formats.some(p => p.offered)} why={notOfferedBy(name)}>
                                        <PanelSelect disabled aria-label="Format" data={{ 'data-shot-output': 'format' }} value="" options={list(ov.plan.formats)} />
                                    </Row>
                                    <Row k="Quality" off={!ov.plan.quality.some(p => p.offered)} why={notOfferedBy(name)}>
                                        <PanelSelect disabled aria-label="Quality" data={{ 'data-shot-output': 'quality' }} value="" options={list(ov.plan.quality)} />
                                    </Row>
                                    <Row k="Size"><span data-shot-output="size">{ov.sizeLabel}</span></Row>
                                    {offered && <div className="dv-note">{name} offers more output choices — a shot can&apos;t send them yet; use an Upscale card for ProRes.</div>}
                                </Sect>
                            );
                        })()}
                        {!sound && !chosen && <div className="dv-note">Pick a model on the Inputs tab — the advanced settings follow it.</div>}
                        {sound && <div className="dv-note">This shot makes sound, not picture — the picture settings do not apply to it.</div>}
                        {/* GPU sound (maker-length-builds 7a): the sound recipe's maker settings, same rows + same saved choices. */}
                        {sound && shotRecipeId(seg) && <ShotMakerSettings seg={seg} recipe={shotRecipeId(seg)!} />}
                    </div>
                )}

                {/* ═══════════════ TOOLS tab ═══════════════ (2026-10-24, t_fee640cf)
                    The SAME tools as the right-click take menu. ONE list (CLIP_TOOLS from
                    src/lib/clip-tools.ts — count with code, never by eye; Voice Changer is `on: 'audio'`
                    so it belongs to a SOUND clip and is deliberately NOT in a shot's grid). Each tool's
                    NAME is written next to its icon — people don't know the icons yet. Greyed until the
                    shot has a video. */}
                {tab === 'Tools' && (
                    <div className="seg-tabpane">
                        {!sound ? (
                            <div className="seg-settings__extras">
                                {/* "Make the shot first" is HELP, so it is a hover overlay on this head
                                    (t_264f7b09), not one more line in the panel. */}
                                <div className="dv-sect__head">
                                    <span className={!seg.clipId ? 'dv-tip' : ''}
                                        data-tip={!seg.clipId ? 'Make the shot first — then these change it' : undefined}>Change this shot</span>
                                </div>
                                <div className="seg-settings__tools">
                                    {CLIP_MENU_TOOLS.filter(t => t.on === 'video' && (t.id !== 'make-it-4k' || !!finish)).flatMap(t => t.id === 'make-it-4k' && finish
                                        // FINISH vs UPSCALE (owner GO 2026-12-08): Finish… / Upscale… open in place (ltx/finish-choices.ts).
                                        ? [<FinishRows key={t.id} menu={finish} segmentId={seg.id} look={toolLook(t)} hint={t.what} open={finishOpen} onOpen={setFinishOpen} />]
                                        : t.id === 'upscale' ? [<UpscaleRows key={t.id} clipId={seg.clipId} clip={clipFacts} aspect={seg.aspect || plan.filmAspect} disabled={!seg.clipId} look={toolLook(t)} hint={t.what} />]
                                        : [t].map(t => (
                                        <button key={t.id} className="seg-settings__tool" disabled={!seg.clipId || !t.wired}
                                            title={`${t.name} — ${clipRowHint(t)}`}
                                            onClick={() => {
                                                try {
                                                    if (t.id === 'new-take') { make(); return; }
                                                    // M-TOOLS-WIRE: tool cards + Make it 4K, the same doors as the clip's right-click.
                                                    if (addToolCardToClip(t, seg.clipId)) return;
                                                    notConnectedYet(t);
                                                } catch (e) { clipRowFailed(t.name, e instanceof Error ? e.message : String(e)); }
                                            }}>
                                            <IconlyHoverIcon gif={ICONLY_PICKS[t.icon].gif} png={ICONLY_PICKS[t.icon].png} size={16} />
                                            <span className="seg-settings__tool-name">{t.name}</span>
                                        </button>
                                    )))}
                                </div>
                            </div>
                        ) : (
                            <div className="dv-note">This shot makes sound, not picture — there is no video for these tools to change.</div>
                        )}
                    </div>
                )}
                {videoPlan && takeBlock}
            </div>

            {/* Footer = ONE row inside the panel padding (owner 2026-11-13): the main action — Make it /
                New take / Making… / Not connected yet, disabled with the reason on hover — in the house
                main-action look, and "Make it 4K" (the owner 2026-10-18; M-4K 2026-11-08) as the secondary
                beside it on a finished video shot. LTX (local GPU) re-renders in place; any other engine adds
                an Upscale card wired to this clip at 3840 × 2160 — nothing runs until that card's own Make it.
                What it does is the button's HOVER TIP (the app's one tooltip), never a paragraph.
                NO status line, NO Delete (t_1545ba5e — deleting stays on the card/timeline). Both also
                exist in the Tools tab (doors). */}
            <div className="seg-settings__foot">
                <button className="segment-card__btn segment-card__btn--go" disabled={!canMake || !!videoPlan?.stop}
                    title={!connected ? 'Not connected yet — the Studio Bridge can’t run this job from a shot yet' : videoPlan?.stop?.message}
                    onClick={make}>
                    <span className="seg-settings__make-verb">{makeLabel}</span>
                </button>
                {!sound && seg.clipId && (seg.status === 'done' || seg.status === 'generating') && finish && (
                    // FINISH vs UPSCALE (owner GO 2026-12-08): only when this take's model has a finish; opens the Tools
                    // tab's Finish… with that model's sizes (never a size picked for the director).
                    <button className="segment-card__btn seg-settings__upscale4k" disabled={seg.status === 'generating'}
                        title={`${finish.header} — ${finish.note} Opens the Tools tab with its sizes.`}
                        onClick={() => { setFinishOpen(true); setTab('Tools'); }}>
                        {seg.status === 'generating' ? 'Finishing…' : 'Finish…'}
                    </button>
                )}
            </div>

            {editor === 'motion' && (
                <MuybridgeMotionTrackEditor
                    imageUrl={wired.wiredStart}
                    value={seg.motionTrack as MotionTrackData | undefined}
                    onSave={(v) => { update(seg.id, { motionTrack: v as Segment['motionTrack'] }); setEditor(null); }}
                    onClose={() => setEditor(null)}
                />
            )}
            {editor === 'region' && (
                <MuybridgeInpaintEditor
                    imageUrl={wired.wiredStart}
                    value={seg.inpaint as InpaintData | undefined}
                    onSave={(v) => { update(seg.id, { inpaint: v as Segment['inpaint'] }); setEditor(null); }}
                    onClose={() => setEditor(null)}
                />
            )}

        </div>
    );
}

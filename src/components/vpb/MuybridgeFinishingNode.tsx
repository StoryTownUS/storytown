'use client';

import { useInCardPanel } from './card/card-active';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { type NodeProps, useReactFlow, useStore } from '@xyflow/react';
import { FINISH_HANDLES } from './muybridge-connect';
import { ToolCardShell, type ToolCardGroup, type ToolCardRow, type ToolCardEngineOption, toolCardLightBox } from './ToolCardShell';
import { withLightBox } from './card/light-box';
import {
    FINISHING_CARDS, FINISHING_STRENGTH_DEFAULT, finishingSpecForNodeType, finishingSizes, sizeId,
    type FinishingCardSpec, type PixelChoice,
} from './finishing-cards';
import {
    runFinishingCard, resumeFinishingCard, sendFinishingCardToTimeline, shouldPollFinishing,
    findFinishingInputKey, clipSourceFacts, defaultClipSourceFacts, isCardRunning, subscribeCardRunning,
    type FinishingRunNode, type FinishingRunEdge, type FinishingEngine, type FinishingVersion, type ClipSourceFacts,
} from './ltx/finishing-card-run';
import { addSegmentVersion, getClipKeyReader } from './ltx/muybridge-handle';
import { clipKeyOfToolInput, wiredInputSignature } from './ltx/tool-card-clip-key';
import { toolEngines, type ToolEngine } from '@/lib/studio-bridge/tool-engines';
import { upscaleOutputs, upscaleRowOf } from '@/lib/studio-bridge/upscale-outputs';
import { SIZE_UNREAD } from './ltx/source-size';
import { currentEngine } from '@/lib/studio-bridge/retired-models';
import { cellBaseFacts } from '@/lib/studio-bridge/cell-facts';
import { cardSettingsFor, cardSizeNote } from '@/lib/studio-bridge/output-options';
import { sliderCentre } from '@/lib/studio-bridge/card-settings';
import { strengthToPos, posToStrength } from '@/lib/picture-settings';
import { browserTruthContext } from '@/lib/studio-bridge/browser-truth';
import type { RunFinishingToolPending } from '@/lib/studio-bridge/finishing-tool';
import { useOutputAspect } from '@/stores/output-aspect-store';
import { useSegments } from '@/stores/segment-store';
import { useProjectStore } from '@/stores/project-store';
import { appToast } from '@/hooks/use-app-toast';
import { outputPlan, stalePicks, engineSwitchPatch } from './tool-output';
import { toolOutputGroup } from './tool-card-output';

import { StSelect } from '@/components/ui/select';
import { MakerSettingsRows, useRecipeManifest, useMakerChoices } from './MakerSettingsRows';
import { cardRecipeId, setMakerChoice, settingRowsFor } from '@/lib/maker-choices';
import { TakeSettingsList } from './TakeSettingsList';
/* ═══════════════════════════════════════════════════════════════
   MuybridgeFinishingNode — TOOLS-B4 (owner, 2026-11-07). ONE component for the
   three finishing tool cards — Refine Details (`refineNode`), Upscale
   (`upscaleNode`), Decompression (`decompressNode`) — drawn by the shared
   `ToolCardShell` exactly like the mockup's REFINE DETAILS card
   (~/StoryTown/internal/design-refs/tools-nodes/template.html):
     head    REFINE DETAILS · TOOL · v1 ▾
     engine  Engine <toolEngines(job) ▾>   ("no engine yet" when the grid has none)
     media   preview (result MediaKey via the vault)
     set     Strength slider (centred on the maker default) / Size (real pixels ▾) / Prompt
     foot    Send to timeline ……… Make it
   Which rows a card draws comes from `FINISHING_CARDS` (finishing-cards.ts).
   Ports: ONE clip in (left, level with the preview), ONE clip out (right). NO gold
   order ports — tool cards never join the shot sequence (owner).
   Engines come ONLY from `toolEngines(job, ctx)`: an engine this browser can't run
   is listed greyed with its reason ("needs your GPU (not connected)") — never hidden,
   never a hand-kept list.
   ═══════════════════════════════════════════════════════════════ */

export interface FinishingNodeData {
    engine?: FinishingEngine;
    settings?: Record<string, unknown>;
    resultMediaKey?: string;
    versions?: FinishingVersion[];
    pending?: RunFinishingToolPending;
    error?: string;
    running?: boolean;
    [key: string]: unknown;
}

export const NO_ENGINE_YET = 'no engine yet';
export const NEEDS_GPU = 'needs your GPU (not connected)';

function engineId(e: { manifestId: string; modelId: string }): string {
    return `${e.manifestId}|${e.modelId}`;
}

/** One engine as an Engine-row option — the grid's own truth decides greyed + why. */
export function engineOption(e: ToolEngine): ToolCardEngineOption {
    const gpu = cellBaseFacts(e.cell).gpu;
    const why = e.truth.status === 'needs-gpu' ? NEEDS_GPU : e.truth.reason;
    return {
        id: engineId(e),
        // Owner 2026-11-08: '· Key' meant nothing — say the door and whether it's proven.
        label: e.truth.usable ? `${e.name} · ${gpu ? 'your GPU' : e.doorName} · ${e.truth.proven ? 'proven' : 'not tested'}` : `${e.name} · ${e.doorName} — ${e.truth.status === 'needs-gpu' ? NEEDS_GPU : (e.truth.unlock ?? e.truth.label)}`,
        disabled: !e.truth.usable,
        title: e.truth.usable ? `${e.name} · ${e.doorName} · ${e.truth.proven ? 'proven' : 'not proven yet'}` : why,
    };
}

function MuybridgeFinishingNodeInner({ id, type, data }: NodeProps) {
    const spec: FinishingCardSpec = finishingSpecForNodeType(type) ?? FINISHING_CARDS.refine;
    const d = (data ?? {}) as FinishingNodeData;
    // The Properties bar draws this same card (CardPanel.tsx): a pending job is resumed by the canvas card only.
    const inPanel = useInCardPanel();
    const { getNodes, getEdges, updateNodeData } = useReactFlow();
    const [localBusy, setBusy] = useState(false);
    // TOOLS-H11: a run started by the AD door (`makeToolCard` → `runFinishingCard` directly,
    // no React state involved) must still flip this card to "Making it…" — subscribe to the
    // shared in-flight registry so a run started outside this component's own click still shows.
    const runningFromRegistry = useSyncExternalStore(subscribeCardRunning, () => isCardRunning(id), () => false);
    const busy = localBusy || runningFromRegistry;
    const aspect = useOutputAspect(s => s.aspect);

    const truthCtx = useMemo(() => browserTruthContext(), []);
    const engines: ToolEngine[] = useMemo(() => toolEngines(spec.job, truthCtx), [spec.job, truthCtx]);
    const noEngine = engines.length === 0;
    // UPRES LADDER: a saved maker-retired engine opens on its named replacement, and the card says the note first.
    const current = d.engine ? currentEngine(d.engine) : undefined;
    const selectedId = current ? engineId(current) : '';
    const selected = engines.find(e => engineId(e) === selectedId);

    const settings = d.settings ?? {};
    const plan = useMemo(() => outputPlan(selected ?? null), [selected]);
    const stale = selected ? stalePicks(plan, settings) : [];
    const writeSetting = useCallback((key: string, value: unknown) => {
        const next = { ...(d.settings ?? {}) };
        if (value === undefined) delete next[key]; else next[key] = value;
        updateNodeData(id, { settings: next });
    }, [id, d.settings, updateNodeData]);


    const deps = useCallback(() => ({
        getNodes: () => getNodes() as unknown as FinishingRunNode[],
        getEdges: () => getEdges() as unknown as FinishingRunEdge[],
        updateCardData: (cardId: string, patch: Record<string, unknown>) => updateNodeData(cardId, patch),
        // The ONE clip resolver (ltx/tool-card-clip-key.ts), SAME deps the Matte card passes.
        clipKeyOfNode: (nodeId: string) => clipKeyOfToolInput(nodeId, getNodes(), {
            segments: useSegments.getState().segments,
            getClipKey: (clipId) => getClipKeyReader()?.(clipId),
            shotRows: useProjectStore.getState().project?.shotRows ?? [],
        }),
    }), [getNodes, getEdges, updateNodeData]);

    // THE price must be for THIS wired clip's real size/length, not an example 5 s at 1280
    // wide (t_052a585f). Resolve the wired key's facts once per key change, never with
    // `useMemo(async`, and never trust a stale key's facts after it's unwired.
    // REVIEW FIX (t_4f6c05db): a `useMemo` over `useReactFlow()`'s getNodes/getEdges NEVER
    // recomputes — those are stable references, so a card wired AFTER mount never re-priced
    // until reload. Subscribe to the live edges via `useStore` (a string selector, no
    // re-render loop) and add it + the live segments reference to the deps so a wire OR a
    // new take on the wired shot both re-price.
    const wireSig = useStore(s => wiredInputSignature(s.edges, id));
    const segmentsList = useSegments(s => s.segments);
    const wiredClipKey = useMemo(
        () => findFinishingInputKey(deps().getNodes(), deps().getEdges(), id, deps().clipKeyOfNode),
        [deps, id, wireSig, segmentsList],
    );
    const [clipFacts, setClipFacts] = useState<ClipSourceFacts>({});
    useEffect(() => {
        let cancelled = false;
        if (!wiredClipKey) { setClipFacts({}); return; }
        clipSourceFacts(wiredClipKey, {})
            .then(f => { if (!cancelled) setClipFacts(f); })
            .catch(() => { if (!cancelled) setClipFacts({}); });
        return () => { cancelled = true; };
    }, [wiredClipKey]);

    // Size — real pixels for the project's shape, biggest first (owner: "3840 × 2160 ▾").
    // G9: the Upscale card reaches down to 720 and defaults to the smallest size bigger than the wired clip.
    const isUpscale = spec.kind === 'upscale';
    // SOURCE-SIZE TRUTH (owner 2026-12-08): the Upscale card lists EVERY size the PICKED engine makes from the wired
    // clip's MEASURED pixels, in the clip's own shape (upscale-outputs — the engine's maker rule), never the project's
    // shape. Clip size unread → no sizes and the plain SIZE_UNREAD line (Make it refuses it too).
    const src = clipFacts.sourceWidth && clipFacts.sourceHeight ? { w: clipFacts.sourceWidth, h: clipFacts.sourceHeight } : null;
    const upRows = useMemo(() => (isUpscale && selectedId && src ? upscaleOutputs(selectedId, src) : []), [isUpscale, selectedId, src?.w, src?.h]); // eslint-disable-line react-hooks/exhaustive-deps
    const sizes = useMemo<Array<PixelChoice & { target?: string; confirmed?: boolean }>>(() => (isUpscale
        ? upRows.map(r => ({ w: r.w, h: r.h, label: `${src ? `${src.w} × ${src.h} → ` : ''}${r.label}`, confirmed: r.confirmed, ...(r.target ? { target: r.target } : {}) }))
        : finishingSizes(aspect)), [aspect, isUpscale, upRows]); // eslint-disable-line react-hooks/exhaustive-deps
    const pickedSize = typeof settings.width === 'number' && typeof settings.height === 'number'
        ? { w: settings.width as number, h: settings.height as number, ...(typeof settings.upscaleTarget === 'string' ? { target: settings.upscaleTarget } : {}) } : null;
    const pickedRow = isUpscale && pickedSize ? upscaleRowOf(upRows, pickedSize) : null;
    const shownSize: (PixelChoice & { target?: string; confirmed?: boolean }) | undefined = isUpscale
        ? (pickedRow ? sizes.find(s => s.w === pickedRow.w && s.h === pickedRow.h && s.target === pickedRow.target) : pickedSize ? { ...pickedSize, label: `${pickedSize.w} × ${pickedSize.h}` } : sizes[0])
        : pickedSize ? { ...pickedSize, label: `${pickedSize.w} × ${pickedSize.h}` } : sizes[0];
    // A saved size this engine can't make from THIS clip is said plainly — never swapped silently (the run refuses it too).
    const overMax = isUpscale && !src && wiredClipKey ? `${spec.name}: ${SIZE_UNREAD}.`
        : isUpscale && src && pickedSize && !pickedRow
        ? `${spec.name}: ${selected?.name ?? 'this engine'} can't make ${pickedSize.w} × ${pickedSize.h} from this ${src.w} × ${src.h} clip. Pick a size from the list or another engine.`
        : undefined;
    // An untouched Size row still SENDS the size it shows — the card never says one thing and sends another.
    const runDefaults = useMemo<Record<string, unknown>>(
        () => (spec.size && shownSize ? { width: shownSize.w, height: shownSize.h, ...(shownSize.target ? { upscaleTarget: shownSize.target } : {}) } : {}),
        [spec.size, shownSize?.w, shownSize?.h, shownSize?.target], // eslint-disable-line react-hooks/exhaustive-deps
    );

    const onMakeIt = useCallback(async () => {
        setBusy(true);
        try {
            // SOURCE-SIZE TRUTH: measured once — the run reads the SAME probe of the wired clip the card shows (other keys,
            // e.g. the made file, are probed fresh).
            const measured = clipFacts.sourceWidth && clipFacts.sourceHeight && wiredClipKey
                ? (k: string) => (k === wiredClipKey ? { width: clipFacts.sourceWidth, height: clipFacts.sourceHeight, duration: clipFacts.durationSec, fps: clipFacts.sourceFps } : defaultClipSourceFacts(k))
                : undefined;
            const res = await runFinishingCard(spec, id, { ...deps(), ...(measured ? { clipFactsOfKey: measured } : {}) }, runDefaults);
            if (res.ok === false) appToast.error(res.error);
        } finally {
            setBusy(false);
        }
    }, [spec, id, deps, runDefaults, clipFacts, wiredClipKey]);

    const onResume = useCallback(async () => {
        setBusy(true);
        try {
            const res = await resumeFinishingCard(spec, id, deps());
            if (res.ok === false) appToast.error(res.error);
        } finally {
            setBusy(false);
        }
    }, [spec, id, deps]);

    const onSend = useCallback(async () => {
        const res = await sendFinishingCardToTimeline(spec, id, { ...deps(), addSegmentVersion });
        if (res.ok === false) appToast.error(res.error);
        else appToast.success(`${spec.name} sent to its shot on the timeline as a new version.`);
    }, [spec, id, deps]);

    // A pending (billed) job resumes once on mount and re-polls every 15 s — never resubmits.
    useEffect(() => {
        if (d.pending && !inPanel) onResume();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id]);
    const dataRef = useRef(d); dataRef.current = d;
    const busyRef = useRef(busy); busyRef.current = busy;
    useEffect(() => {
        if (!d.pending || inPanel) return;
        const timer = setInterval(() => { if (shouldPollFinishing(dataRef.current, busyRef.current)) onResume(); }, 15000);
        return () => clearInterval(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [!!d.pending]);

    const makerRecipe = cardRecipeId(d as Record<string, unknown>);
    const { manifest: makerManifest, error: makerError } = useRecipeManifest(makerRecipe);
    const makerChoices = useMakerChoices(makerRecipe ? { runId: id } : null, makerRecipe);
    const strength = typeof settings.strength === 'number' ? settings.strength as number : FINISHING_STRENGTH_DEFAULT;
    const rows: ToolCardRow[] = [];
    if (spec.strength) {
        rows.push({
            key: 'strength', label: 'Strength', value: strength.toFixed(2),
            wide: (
                <span className="tool-card__cook">
                    <input
                        type="range" className="nodrag" aria-label="Strength"
                        min={0} max={FINISHING_STRENGTH_DEFAULT * 2} step={0.05}
                        value={strength}
                        // Stored only once moved off the maker default — untouched = the maker's own default.
                        onChange={e => { const v = Number(e.target.value); writeSetting('strength', Math.abs(v - FINISHING_STRENGTH_DEFAULT) < 1e-9 ? undefined : v); }}
                    />
                    <span className="tool-card__tick" />
                </span>
            ),
        });
    }
    let sizeRow: ToolCardRow | undefined;
    if (spec.size) {
        const options = pickedSize && !sizes.some(s => sizeId(s) === sizeId(pickedSize))
            ? [...sizes, { ...pickedSize, label: `${pickedSize.w} × ${pickedSize.h}` }] : sizes;
        sizeRow = {
            key: 'size', label: 'Size',
            value: (
                <StSelect variant="text"
                    aria-label="Size"
                    value={shownSize ? sizeId(shownSize) : ''}
                    onChange={e => {
                        const p = options.find(s => sizeId(s) === e.target.value);
                        if (!p) return;
                        const next: Record<string, unknown> = { ...(d.settings ?? {}), width: p.w, height: p.h };
                        delete next.upscaleTarget; delete next.sizeAfterRun;
                        if ((p as { target?: string }).target) next.upscaleTarget = (p as { target?: string }).target;
                        updateNodeData(id, { settings: next });
                    }}
                >
                    {!options.length && <option value="" disabled>{src ? 'nothing bigger' : 'size unknown'}</option>}
                    {options.map(s => <option key={sizeId(s)} value={sizeId(s)}>{s.label}</option>)}
                </StSelect>
            ),
        };
    }
    if (spec.prompt) {
        rows.push({
            key: 'prompt', label: 'Prompt',
            value: (
                <input
                    type="text" className="tool-card__text nodrag" aria-label="Prompt"
                    placeholder="fine film grain, crisp"
                    value={typeof settings.prompt === 'string' ? settings.prompt as string : ''}
                    onChange={e => writeSetting('prompt', e.target.value === '' ? undefined : e.target.value)}
                />
            ),
        });
    }
    // TOPAZ-TRIO: the picked engine's OWN settings (ModelSpec.cardSettings — maker ranges), the same rows the
    // AD sets through setToolCard. Sliders sit centred on the maker's default; untouched = nothing sent.
    for (const f of cardSettingsFor(selected?.manifestId, selected?.modelId)) {
        if (f.kind === 'text') {
            rows.push({
                key: f.key, label: f.label,
                value: (
                    <input
                        type="text" className="tool-card__text nodrag" aria-label={f.label} placeholder={f.placeholder}
                        value={typeof settings[f.key] === 'string' ? settings[f.key] as string : ''}
                        onChange={e => writeSetting(f.key, e.target.value === '' ? undefined : e.target.value)}
                    />
                ),
            });
            continue;
        }
        if (f.kind !== 'slider') continue; // CHANGE-CARDS-SETTINGS kinds live on the Change it cards (no finishing engine declares them)
        const centre = sliderCentre(f);
        const set = typeof settings[f.key] === 'number';
        const v = set ? settings[f.key] as number : centre;
        const s = { min: f.min, max: f.max, step: f.step, def: centre };
        rows.push({
            key: f.key, label: f.label, value: set ? v.toFixed(2) : 'maker default',
            wide: (
                <span className="tool-card__cook">
                    <input
                        type="range" className="nodrag" aria-label={f.label} min={0} max={100} step={1}
                        value={strengthToPos(v, s)}
                        onChange={e => { const nv = posToStrength(Number(e.target.value), s); writeSetting(f.key, f.def !== undefined && Math.abs(nv - f.def) < 1e-9 ? undefined : nv); }}
                    />
                    <span className="tool-card__tick" />
                </span>
            ),
        });
    }
    // TOOLS-B6: folded one-liner — the plain values ("1.00 · fine grain").
    const summaryBits: string[] = [];
    if (spec.strength) summaryBits.push(strength.toFixed(2));
    if (spec.prompt && typeof settings.prompt === 'string' && settings.prompt) summaryBits.push(settings.prompt as string);
    const groups: ToolCardGroup[] = rows.length ? [{ rows, summary: summaryBits.join(' · ') }] : [];
    // MAKER SETTINGS (owner rule 2026-11-14): an engine on your GPU runs its recipe — its full settings, the SAME rows
    // and the SAME saved choices (by card id) the AD's readRecipeSettings / setRecipeSetting (cardId) read and write.
    if (makerManifest?.settings?.length) {
        const changed = settingRowsFor(makerManifest, makerChoices).filter((r) => r.changed).length;
        groups.push({ heading: 'Maker settings', summary: changed ? `${changed} changed` : 'maker defaults', rows: [{
            key: 'maker-settings', label: '', value: '',
            wide: <div className="seg-settings maker-window nodrag"><MakerSettingsRows manifest={makerManifest} choices={makerChoices}
                onSet={(k, v) => { setMakerChoice({ runId: id }, makerManifest, k, v); }} /></div>,
        }] });
    } else if (makerError) groups.push({ heading: 'Maker settings', summary: 'could not be read', rows: [{ key: 'maker-error', label: 'Not read', value: makerError }] });
    // TOOLS-B8: the OUTPUT section — Format / Quality / Tier / Size (real pixels; this card's own
    // Size row lives here) / Bridge price / ProRes note. Picks live in `settings` (sent as-is).
    groups.push(toolOutputGroup({
        plan,
        settings,
        onSettings: (next) => updateNodeData(id, { settings: next }),
        sizeRow,
        size: spec.size ? shownSize ?? null : null,
        sizeText: isUpscale && !src ? 'size unknown' : isUpscale ? 'nothing bigger' : 'same as the clip in',
        // TOPAZ-TRIO: an engine that can't make the exact picked pixels says so before the click.
        sizeNote: selected ? cardSizeNote(selected.manifestId, selected.modelId, { ...runDefaults, ...settings, ...clipFacts }) /* measured clip wins */ : null,
    }));

    const versions = d.versions ?? [];
    const currentVersion = versions.findIndex(v => v.mediaKey === d.resultMediaKey);
    const hasResult = !!d.resultMediaKey;
    // THE result record (one component on every result card): Words sent to the model + Settings used, by version.
    if (hasResult) groups.push({ heading: 'Settings used', summary: 'Words sent to the model · Settings used', rows: [{
        key: 'made', label: '', value: '', wide: <TakeSettingsList settings={versions[currentVersion]?.made} muted />,
    }] });

    const staleError = `${spec.name}: ${plan.engineName} doesn't offer the saved output ${stale.join(', ')} — pick again in Output.`;
    const go = d.pending
        ? { label: busy ? 'Checking…' : 'Check again', onClick: onResume, disabled: busy }
        : noEngine
            ? { label: 'Make it', onClick: () => {}, disabled: true, title: `${spec.name}: ${NO_ENGINE_YET}` }
            : stale.length || overMax
                ? { label: 'Make it', onClick: () => {}, disabled: true, title: overMax ?? staleError }
                : { label: busy ? 'Making it…' : 'Make it', onClick: onMakeIt, disabled: busy };

    return (
        <ToolCardShell
            nodeId={id}
            name={spec.name}
            sourceKey={wiredClipKey ?? undefined}
            className={`finishing-node finishing-node--${spec.kind}`}
            version={versions.length > 0 ? {
                label: `v${currentVersion >= 0 ? currentVersion + 1 : versions.length}`,
                options: versions.map((v, i) => ({ id: v.id, label: `v${i + 1}` })),
                selectedId: versions[currentVersion]?.id,
                onPick: (vid) => { const v = versions.find(x => x.id === vid); if (v) updateNodeData(id, { resultMediaKey: v.mediaKey }); },
            } : { label: 'v1' }}
            engine={{
                options: engines.map(engineOption),
                selectedId,
                // TOOLS-B8: an engine switch clears the Output picks — never send one engine's format to another.
                onPick: (eid) => { const e = engines.find(x => engineId(x) === eid); if (e) updateNodeData(id, engineSwitchPatch(e, d.settings)); },
                emptyText: NO_ENGINE_YET,
            }}
            engineSub={current?.retiredNote ? [current.retiredNote] : undefined}
            warning={overMax}
            preview={{ mediaKey: d.resultMediaKey, kind: 'video', busy: busy || !!d.pending, emptyText: 'not made yet' }}
            groups={groups}
            inPort={{ id: FINISH_HANDLES.clipIn, kind: 'clip' }}
            outPort={{ id: FINISH_HANDLES.clipOut, kind: 'clip' }}
            footer={{
                left: (
                    <button
                        type="button" className="tool-card__btn nodrag"
                        disabled={!hasResult}
                        title={hasResult ? 'Put this result on its shot’s segment as a new version' : 'Nothing made yet'}
                        onClick={onSend}
                    >
                        Send to timeline
                    </button>
                ),
                go,
            }}
            pending={d.pending ? (d.pending.message || 'Still being made…') : undefined}
            error={d.error ?? (selected && !selected.truth.usable ? `${spec.name}: ${engineOption(selected).title}` : stale.length ? staleError : undefined)}
        />
    );
}

const MuybridgeFinishingNode = memo(MuybridgeFinishingNodeInner);
/** LIGHT BOX (light-size round 2): the ONE tool card rule (ToolCardShell `toolCardLightBox`). */
export default withLightBox(MuybridgeFinishingNode, toolCardLightBox({}));

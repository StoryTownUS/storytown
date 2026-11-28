'use client';

import React, { memo, useCallback, useState } from 'react';
import { type NodeProps, useReactFlow, useEdges, useNodes } from '@xyflow/react';
import { MERGE_HANDLES } from './muybridge-connect';
import { runMergeCard, sendMergeResultToTimeline, liveMergeSendExtras, type MergeRunNode, type MergeRunEdge } from './ltx/merge-card-run';
import { ToolCardShell, type ToolCardGroup, toolCardLightBox } from './ToolCardShell';
import { withLightBox } from './card/light-box';
import { toolSourceName } from './tool-card-source-name';
import {
    MERGE_MODES, MERGE_MODE_LABELS, DEFAULT_MERGE_SETTINGS, MAX_EDGE_GROW, MAX_EDGE_SOFTEN,
    DESPILL_TYPES, DESPILL_LABELS, DESPILL_MAKER_DEFAULTS, MAX_SCREEN_SHRINK,
    type MergeMode, type MergeSettings, type DespillType,
} from '@/lib/compose-merge/merge-graph';
import { appToast } from '@/hooks/use-app-toast';
import { useSegments } from '@/stores/segment-store';
import { useProjectStore } from '@/stores/project-store';
import { addSegmentVersion, getClipKeyReader } from './ltx/muybridge-handle';
import { clipKeyOfToolInput } from './ltx/tool-card-clip-key';
import { localOutputPlan, OUTPUT_KEYS } from './tool-output';
import { toolOutputGroup } from './tool-card-output';

import { StSelect } from '@/components/ui/select';
const MERGE_OUTPUT_PLAN = localOutputPlan('FFmpeg (this browser)', 'mp4-h264');
const MERGE_OUTPUT_SETTINGS: Record<string, unknown> = { [OUTPUT_KEYS.format]: 'mp4-h264' };

/* ═══════════════════════════════════════════════════════════════
   MuybridgeMergeNode — the Merge tool card (TOOLS-B1, 2026-11-07).

   Ports: Foreground / Background / Matte (clip, optional) in, one clip out.
   These are REAL per-port handles (not the whole-card hub every other card
   uses) — Merge is Nuke-style and needs to know WHICH input a cable landed
   on; see `resolveMergeConnection` in `muybridge-connect.ts`.

   TOOLS-B3: the card IS the owner's mockup MERGE card, drawn by the shared
   `ToolCardShell` — INPUTS (Foreground / Background / Matte, each showing the
   wired source's name, each with its own handle level with its row) and
   COMPOSITE (Mode, Opacity %, Edge soften px, Edge shrink/grow px, Position
   x·y px, Scale %). Opacity/Scale are stored in the engine's units (0..1, ×1)
   and only SHOWN as %.
   "Make it" calls the ONE pure `runMergeCard`, which reads the wired inputs
   by node id and runs the EXISTING `mergeClips` engine — never a second
   ffmpeg path. Errors render loudly on the card AND as a toast, never a
   silent catch (house law).
   ═══════════════════════════════════════════════════════════════ */

export interface MergeNodeData {
    settings?: Partial<MergeSettings>;
    resultMediaKey?: string;
    resultKind?: 'video' | 'image';
    error?: string;
    running?: boolean;
    [key: string]: unknown;
}

function MuybridgeMergeNodeInner({ id, data }: NodeProps) {
    const d = (data ?? {}) as MergeNodeData;
    const { getNodes, getEdges, updateNodeData } = useReactFlow();
    const [busy, setBusy] = useState(false);
    const settings: MergeSettings = { ...DEFAULT_MERGE_SETTINGS, ...(d.settings ?? {}) };

    const patchSettings = useCallback((p: Partial<MergeSettings>) => {
        updateNodeData(id, { settings: { ...settings, ...p } });
    }, [id, settings, updateNodeData]);

    const onMakeIt = useCallback(async () => {
        setBusy(true);
        updateNodeData(id, { running: true });
        try {
            const res = await runMergeCard(id, {
                getNodes: () => getNodes() as unknown as MergeRunNode[],
                getEdges: () => getEdges() as unknown as MergeRunEdge[],
                updateCardData: (cardId, patch) => updateNodeData(cardId, patch),
                clipKeyOfNode: (nodeId) => clipKeyOfToolInput(nodeId, getNodes(), {
                    segments: useSegments.getState().segments,
                    getClipKey: (clipId) => getClipKeyReader()?.(clipId),
                    shotRows: useProjectStore.getState().project?.shotRows ?? [],
                }),
            });
            if (!res.ok) appToast.error(res.error);
        } catch (err) {
            // House law: loud errors, never a silent catch — if runMergeCard itself throws
            // (vs. returning {ok:false}), still surface it on the card AND as a toast.
            const msg = `Merge: unexpected error — ${err instanceof Error ? err.message : String(err)}`;
            updateNodeData(id, { error: msg });
            appToast.error(msg);
        } finally {
            setBusy(false);
            updateNodeData(id, { running: false });
        }
    }, [id, getNodes, getEdges, updateNodeData]);

    // TOOLS-M1: Send to timeline — the SAME door the AD's sendToolCardToTimeline calls for a
    // Merge card (ad-muybridge-tools.ts). The result lands as a new version on the segment of
    // the shot wired into Foreground (the base/A clip), via the ONE `addSegmentVersion` door.
    const onSend = useCallback(async () => {
        const res = await sendMergeResultToTimeline(id, {
            getNodes: () => getNodes() as unknown as MergeRunNode[],
            getEdges: () => getEdges() as unknown as MergeRunEdge[],
            updateCardData: (cardId, patch) => updateNodeData(cardId, patch),
            clipKeyOfNode: (nodeId) => clipKeyOfToolInput(nodeId, getNodes(), {
                segments: useSegments.getState().segments,
                getClipKey: (clipId) => getClipKeyReader()?.(clipId),
                shotRows: useProjectStore.getState().project?.shotRows ?? [],
            }),
            addSegmentVersion,
            ...(await liveMergeSendExtras()),
        });
        if (res.ok === false) appToast.error(res.error);
        else appToast.success(`Merge sent to its shot on the timeline as a new version.${res.turnedOffLine ? ` ${res.turnedOffLine}` : ''}`);
    }, [id, getNodes, getEdges, updateNodeData]);

    // INPUTS show WHAT is wired into each port (mockup: "Shot 4 · Take 2"), live from the graph.
    const edges = useEdges();
    const nodes = useNodes();
    const wiredName = (handle: string): React.ReactNode => {
        const e = edges.find(x => x.target === id && x.targetHandle === handle);
        if (!e) return <span className="tool-card__none">not connected</span>;
        return toolSourceName(e.source, nodes);
    };
    // TOOLS-B6: folded INPUTS one-liner — "Shot 1 · — · —" (— = nothing wired).
    const wiredText = (handle: string): string => {
        const e = edges.find(x => x.target === id && x.targetHandle === handle);
        return e ? toolSourceName(e.source, nodes) : '—';
    };

    const num = (label: string, value: number, onValue: (v: number) => void, opts: { min: number; max: number; step: number }) => (
        <input
            className="tool-card__num nodrag" type="number" aria-label={label}
            min={opts.min} max={opts.max} step={opts.step}
            value={value}
            onChange={e => { const v = Number(e.target.value); if (Number.isFinite(v)) onValue(v); }}
        />
    );
    const pct = (v: number) => Math.round(v * 100);

    const groups: ToolCardGroup[] = [
        {
            heading: 'Inputs',
            summary: [MERGE_HANDLES.fgIn, MERGE_HANDLES.bgIn, MERGE_HANDLES.matteIn].map(wiredText).join(' · '),
            rows: [
                { key: 'fg', label: 'Foreground', value: wiredName(MERGE_HANDLES.fgIn), port: { id: MERGE_HANDLES.fgIn, kind: 'clip' } },
                { key: 'bg', label: 'Background', value: wiredName(MERGE_HANDLES.bgIn), port: { id: MERGE_HANDLES.bgIn, kind: 'clip' } },
                { key: 'matte', label: 'Matte', value: wiredName(MERGE_HANDLES.matteIn), port: { id: MERGE_HANDLES.matteIn, kind: 'matte' } },
            ],
        },
        {
            heading: 'Composite',
            summary: `${MERGE_MODE_LABELS[settings.mode]} · ${pct(settings.opacity)}%`,
            rows: [
                {
                    key: 'mode', label: 'Mode',
                    value: (
                        <StSelect variant="text"
                            aria-label="Mode"
                            value={settings.mode}
                            onChange={e => patchSettings({ mode: e.target.value as MergeMode })}
                        >
                            {MERGE_MODES.map(m => <option key={m} value={m}>{MERGE_MODE_LABELS[m]}</option>)}
                        </StSelect>
                    ),
                },
                { key: 'opacity', label: 'Opacity', unit: '%', value: num('Opacity', pct(settings.opacity), v => patchSettings({ opacity: v / 100 }), { min: 0, max: 100, step: 1 }) },
                { key: 'soften', label: 'Edge soften', unit: 'px', value: num('Edge soften', settings.edgeSoften, v => patchSettings({ edgeSoften: v }), { min: 0, max: MAX_EDGE_SOFTEN, step: 0.5 }) },
                { key: 'grow', label: 'Edge shrink / grow', unit: 'px', value: num('Edge shrink / grow', settings.edgeGrow, v => patchSettings({ edgeGrow: Math.trunc(v) }), { min: -MAX_EDGE_GROW, max: MAX_EDGE_GROW, step: 1 }) },
                {
                    key: 'position', label: 'Position',
                    value: (
                        <>
                            {num('Position x', settings.x, v => patchSettings({ x: v }), { min: -8192, max: 8192, step: 1 })}<u>x</u>{'\u00a0'}
                            {num('Position y', settings.y, v => patchSettings({ y: v }), { min: -8192, max: 8192, step: 1 })}<u>y</u>
                        </>
                    ),
                },
                { key: 'scale', label: 'Scale', unit: '%', value: num('Scale', pct(settings.scale), v => patchSettings({ scale: v / 100 }), { min: 1, max: 1600, step: 1 }) },
            ],
        },
    ];
    // rehearsal 5: Remove green spill = FFmpeg's own despill (https://ffmpeg.org/ffmpeg-filters.html#despill), sliders
    // centred on FFmpeg's defaults (mix 0.5; expand 0 = its lowest). Auto shows what the last run found.
    const spillOn = settings.despill !== 'off';
    const ranWith = (d.resultRecipe as { settings?: MergeSettings } | undefined)?.settings?.despill;
    const slider = (label: string, value: number, def: number, onValue: (v: number) => void) => (
        <span className="tool-card__cook">
            <input type="range" className="nodrag" aria-label={label} min={0} max={1} step={0.05} value={value}
                disabled={!spillOn} onChange={e => onValue(Number(e.target.value))} />
            <span className="tool-card__tick" />{value === def ? ' maker default' : ` ${value.toFixed(2)}`}
        </span>
    );
    // Inside Composite (one-card rule: every closed card is the same height — no extra section; its folded summary stays).
    groups[1].rows.push(
            {
                key: 'despill', label: 'Remove green spill',
                value: (
                    <>
                        <StSelect variant="text" aria-label="Remove green spill" value={settings.despill}
                            onChange={e => patchSettings({ despill: e.target.value as DespillType })}>
                            {DESPILL_TYPES.map(t => <option key={t} value={t}>{DESPILL_LABELS[t]}</option>)}
                        </StSelect>
                        {settings.despill === 'auto' && ranWith ? <u>{` last run: ${ranWith === 'off' ? 'no screen found' : ranWith}`}</u> : null}
                    </>
                ),
            },
            { key: 'spillMix', label: 'Spill mix', value: (settings.despillMix ?? DESPILL_MAKER_DEFAULTS.mix).toFixed(2), wide: slider('Spill mix', settings.despillMix ?? DESPILL_MAKER_DEFAULTS.mix, DESPILL_MAKER_DEFAULTS.mix, v => patchSettings({ despillMix: v })) },
            { key: 'spillExpand', label: 'Spill expand', value: (settings.despillExpand ?? DESPILL_MAKER_DEFAULTS.expand).toFixed(2), wide: slider('Spill expand', settings.despillExpand ?? DESPILL_MAKER_DEFAULTS.expand, DESPILL_MAKER_DEFAULTS.expand, v => patchSettings({ despillExpand: v })) },
            { key: 'screenShrink', label: 'Screen edge shrink', unit: 'px', value: num('Screen edge shrink', settings.screenShrink ?? 1, v => patchSettings({ screenShrink: Math.max(0, Math.min(MAX_SCREEN_SHRINK, Math.trunc(v))) }), { min: 0, max: MAX_SCREEN_SHRINK, step: 1 }) },
    );
    // TOOLS-B8: OUTPUT — Merge is FFmpeg in this browser: it always writes MP4 H.264 (a still
    // when every input is a still); the other formats are greyed "not offered by", never hidden.
    groups.push(toolOutputGroup({
        plan: MERGE_OUTPUT_PLAN,
        settings: MERGE_OUTPUT_SETTINGS,
        onSettings: () => {},
        size: null, sizeText: 'same as the Background',
    }));

    return (
        <ToolCardShell
            nodeId={id}
            name="Merge"
            className="merge-node"
            engineNote="FFmpeg · this browser"
            version={d.resultMediaKey ? { label: 'v1' } : undefined}
            preview={{ mediaKey: d.resultMediaKey, kind: d.resultKind ?? 'video', busy, emptyText: 'not made yet' }}
            groups={groups}
            outPort={{ id: MERGE_HANDLES.clipOut, kind: 'clip' }}
            footer={{
                // No tool Properties panel exists yet — shown (mockup) but honestly disabled, never a silent no-op.
                left: (
                    <>
                        <button type="button" className="tool-card__btn nodrag" disabled title="Tool properties — not built yet">Properties</button>
                        <button
                            type="button" className="tool-card__btn nodrag"
                            disabled={!d.resultMediaKey}
                            title={d.resultMediaKey ? 'Put this result on its shot’s segment as a new version' : 'Nothing made yet'}
                            onClick={onSend}
                        >
                            Send to timeline
                        </button>
                    </>
                ),
                go: { label: busy ? 'Making it…' : 'Make it', onClick: onMakeIt, disabled: busy },
            }}
            error={d.error}
        />
    );
}

const MuybridgeMergeNode = memo(MuybridgeMergeNodeInner);
/** LIGHT BOX (light-size round 2): the ONE tool card rule (ToolCardShell `toolCardLightBox`). */
export default withLightBox(MuybridgeMergeNode, toolCardLightBox({ pending: false }));

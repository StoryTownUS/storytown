'use client';

import { useInCardPanel } from './card/card-active';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { type NodeProps, useReactFlow } from '@xyflow/react';
import { FINISH_HANDLES } from './muybridge-connect';
import { ToolCardShell, type ToolCardGroup, type ToolCardRow, toolCardLightBox } from './ToolCardShell';
import { withLightBox } from './card/light-box';
import { engineOption, NO_ENGINE_YET } from './MuybridgeFinishingNode';
import { FINISHING_STRENGTH_DEFAULT } from './finishing-cards';
import {
    GRADE_AI_NOTE, GRADE_CARD, GRADE_EXACT_ENGINE, GRADE_EXACT_ID, GRADE_EXACT_LABEL, GRADE_TIP,
    gradeExactWrite, isExactGradeEngine, isLutAsset,
} from './grade-card';
import { runGradeCard, type GradeCardExact } from './ltx/grade-card-run';
import {
    resumeFinishingCard, sendFinishingCardToTimeline, shouldPollFinishing, isCardRunning, subscribeCardRunning,
    type FinishingRunNode, type FinishingRunEdge, type FinishingEngine, type FinishingVersion,
} from './ltx/finishing-card-run';
import { addSegmentVersion, getClipKeyReader } from './ltx/muybridge-handle';
import { clipKeyOfToolInput } from './ltx/tool-card-clip-key';
import {
    GRADE_BIG_MOVE_WARNING, GRADE_COLOUR_KEYS, GRADE_COLOUR_LABELS, gradeSettingsFrom, isBigGradeMove,
    type GradeColourKey,
} from '@/lib/compose-grade/grade-graph';
import { addLutToBin } from '@/lib/compose-grade/grade-clip';
import { toolEngines, type ToolEngine } from '@/lib/studio-bridge/tool-engines';
import { browserTruthContext } from '@/lib/studio-bridge/browser-truth';
import type { RunFinishingToolPending } from '@/lib/studio-bridge/finishing-tool';
import { useBinAssets } from '@/lib/bin-store';
import { useSegments } from '@/stores/segment-store';
import { useProjectStore } from '@/stores/project-store';
import { appToast } from '@/hooks/use-app-toast';
import { localOutputPlan, OUTPUT_KEYS, outputPlan, stalePicks, engineSwitchPatch } from './tool-output';
import { toolOutputGroup } from './tool-card-output';

import { StSelect } from '@/components/ui/select';
const GRADE_EXACT_OUTPUT_PLAN = localOutputPlan('Exact (ffmpeg in this browser)', 'mp4-h264');
const GRADE_EXACT_OUTPUT_SETTINGS: Record<string, unknown> = { [OUTPUT_KEYS.format]: 'mp4-h264' };

/* ═══════════════════════════════════════════════════════════════
   MuybridgeGradeNode — TOOLS-B7 (owner, 2026-11-07). The GRADE tool card on the
   shared ToolCardShell (mockup ~/StoryTown/internal/design-refs/tools-nodes/template.html).
     head    GRADE · TOOL · v1 ▾
     engine  Exact (in your browser · free) ▾  + toolEngines('grade') (AI looks)
             tip "Best results: Decompression → Grade" (Exact) /
             "re-creates the picture — faces and details can change" (AI)
     media   preview (result MediaKey via the vault)
     Exact:  COLOUR ▸ Lift/Gamma/Gain/Saturation/Temperature/Tint (sliders centred on 0)
             LOOK ▸ LUT (.cube from the Bin) / Strength %
     AI:     SETTINGS ▸ Prompt / Strength
     warn    honest big-move warning (8-bit source) — the card still runs
     foot    Send to timeline ……… Make it
   Ports: ONE clip in, ONE clip out (FINISH_HANDLES). No gold ports.
   ═══════════════════════════════════════════════════════════════ */

export interface GradeNodeData {
    engine?: FinishingEngine;
    /** Exact engine settings (lift … tint, lutStrength) + lutKey. */
    grade?: GradeCardExact;
    /** AI engine settings (prompt, strength) — passed to the maker as-is. */
    settings?: Record<string, unknown>;
    resultMediaKey?: string;
    versions?: FinishingVersion[];
    pending?: RunFinishingToolPending;
    error?: string;
    [key: string]: unknown;
}

export const ADD_LUT_OPTION = '__add_lut__';

function engineId(e: { manifestId: string; modelId: string }): string {
    return `${e.manifestId}|${e.modelId}`;
}

const signed = (v: number) => (v > 0 ? `+${v}` : String(v));

function MuybridgeGradeNodeInner({ id, data }: NodeProps) {
    const d = (data ?? {}) as GradeNodeData;
    // The Properties bar draws this same card (CardPanel.tsx): a pending job is resumed by the canvas card only.
    const inPanel = useInCardPanel();
    const { getNodes, getEdges, updateNodeData } = useReactFlow();
    const [localBusy, setBusy] = useState(false);
    // TOOLS-H11: a run started by the AD door (`makeToolCard` → `runGradeCard` directly) must
    // still show "Making it…" here — subscribe to the shared in-flight registry.
    const runningFromRegistry = useSyncExternalStore(subscribeCardRunning, () => isCardRunning(id), () => false);
    const busy = localBusy || runningFromRegistry;
    const fileRef = useRef<HTMLInputElement>(null);

    const truthCtx = useMemo(() => browserTruthContext(), []);
    const engines: ToolEngine[] = useMemo(() => toolEngines(GRADE_CARD.job, truthCtx, { medium: 'video' }), [truthCtx]);
    const exact = isExactGradeEngine(d.engine);
    const selectedId = exact ? GRADE_EXACT_ID : engineId(d.engine!);
    const selectedAi = exact ? undefined : engines.find(e => engineId(e) === selectedId);

    const grade = d.grade ?? {};
    const gs = gradeSettingsFrom(grade);
    const lutKey = typeof grade.lutKey === 'string' && grade.lutKey ? grade.lutKey : undefined;
    const writeGrade = useCallback((key: string, value: unknown) => {
        // TOOLS-AD5: the SAME write the AD's setToolCard uses (grade-card.ts).
        updateNodeData(id, { grade: gradeExactWrite(d.grade, key, value) });
    }, [id, d.grade, updateNodeData]);
    const settings = d.settings ?? {};
    const aiPlan = useMemo(() => outputPlan(selectedAi ?? null), [selectedAi]);
    const writeSetting = useCallback((key: string, value: unknown) => {
        const next = { ...(d.settings ?? {}) };
        if (value === undefined) delete next[key]; else next[key] = value;
        updateNodeData(id, { settings: next });
    }, [id, d.settings, updateNodeData]);

    const binAssets = useBinAssets();
    const luts = useMemo(() => binAssets.filter(isLutAsset), [binAssets]);

    const deps = useCallback(() => ({
        getNodes: () => getNodes() as unknown as FinishingRunNode[],
        getEdges: () => getEdges() as unknown as FinishingRunEdge[],
        updateCardData: (cardId: string, patch: Record<string, unknown>) => updateNodeData(cardId, patch),
        // The ONE clip resolver (ltx/tool-card-clip-key.ts), SAME deps the other tool cards pass.
        clipKeyOfNode: (nodeId: string) => clipKeyOfToolInput(nodeId, getNodes(), {
            segments: useSegments.getState().segments,
            getClipKey: (clipId) => getClipKeyReader()?.(clipId),
            shotRows: useProjectStore.getState().project?.shotRows ?? [],
        }),
    }), [getNodes, getEdges, updateNodeData]);

    const onMakeIt = useCallback(async () => {
        setBusy(true);
        try {
            const res = await runGradeCard(id, deps());
            if (res.ok === false) appToast.error(res.error);
        } finally {
            setBusy(false);
        }
    }, [id, deps]);

    const onResume = useCallback(async () => {
        setBusy(true);
        try {
            const res = await resumeFinishingCard(GRADE_CARD, id, deps());
            if (res.ok === false) appToast.error(res.error);
        } finally {
            setBusy(false);
        }
    }, [id, deps]);

    const onSend = useCallback(async () => {
        const res = await sendFinishingCardToTimeline(GRADE_CARD, id, { ...deps(), addSegmentVersion });
        if (res.ok === false) appToast.error(res.error);
        else appToast.success('Grade sent to its shot on the timeline as a new version.');
    }, [id, deps]);

    const onLutFile = useCallback(async (file: File | undefined) => {
        if (!file) return;
        try {
            const key = await addLutToBin(file);
            updateNodeData(id, { grade: { ...(d.grade ?? {}), lutKey: key }, error: undefined });
        } catch (e) {
            const error = e instanceof Error ? e.message : String(e);
            updateNodeData(id, { error });
            appToast.error(error);
        }
    }, [id, d.grade, updateNodeData]);

    // A pending (billed) AI job resumes once on mount and re-polls every 15 s — never resubmits.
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

    const groups: ToolCardGroup[] = [];
    if (exact) {
        const colourRows: ToolCardRow[] = GRADE_COLOUR_KEYS.map((k: GradeColourKey) => ({
            key: k, label: GRADE_COLOUR_LABELS[k],
            value: (
                <input
                    type="number" className="tool-card__num nodrag" aria-label={GRADE_COLOUR_LABELS[k]}
                    min={-100} max={100} step={1} value={gs[k]}
                    onChange={e => { const v = Math.max(-100, Math.min(100, Math.round(Number(e.target.value) || 0))); writeGrade(k, v === 0 ? undefined : v); }}
                />
            ),
            wide: (
                <span className="tool-card__cook">
                    <input
                        type="range" className="nodrag" aria-label={`${GRADE_COLOUR_LABELS[k]} slider`}
                        min={-100} max={100} step={1} value={gs[k]}
                        // Stored only once moved off 0 — untouched = neutral.
                        onChange={e => { const v = Number(e.target.value); writeGrade(k, v === 0 ? undefined : v); }}
                    />
                    <span className="tool-card__tick" />
                </span>
            ),
        }));
        const moved = GRADE_COLOUR_KEYS.filter(k => gs[k] !== 0).map(k => `${GRADE_COLOUR_LABELS[k]} ${signed(gs[k])}`);
        groups.push({ heading: 'Colour', rows: colourRows, summary: moved.length ? moved.join(' · ') : 'neutral' });

        const lutLabel = luts.find(a => a.mediaKey === lutKey)?.label ?? lutKey;
        const lookRows: ToolCardRow[] = [
            {
                key: 'lut', label: 'LUT',
                value: (
                    <>
                        <StSelect variant="text"
                            aria-label="LUT"
                            value={lutKey ?? ''}
                            onChange={e => {
                                if (e.target.value === ADD_LUT_OPTION) { fileRef.current?.click(); return; }
                                writeGrade('lutKey', e.target.value || undefined);
                            }}
                        >
                            <option value="">none</option>
                            {luts.map(a => <option key={a.mediaKey} value={a.mediaKey}>{a.label ?? a.mediaKey}</option>)}
                            {lutKey && !luts.some(a => a.mediaKey === lutKey) && <option value={lutKey}>{lutKey}</option>}
                            <option value={ADD_LUT_OPTION}>Add a .cube file…</option>
                        </StSelect>
                        <input
                            ref={fileRef} type="file" accept=".cube" hidden aria-label="LUT file"
                            onChange={e => { void onLutFile(e.target.files?.[0]); e.target.value = ''; }}
                        />
                    </>
                ),
            },
            {
                key: 'lutStrength', label: 'Strength', value: `${gs.lutStrength}`, unit: '%',
                wide: (
                    <span className="tool-card__cook">
                        <input
                            type="range" className="nodrag" aria-label="LUT strength"
                            min={0} max={100} step={1} value={gs.lutStrength} disabled={!lutKey}
                            onChange={e => { const v = Number(e.target.value); writeGrade('lutStrength', v === 100 ? undefined : v); }}
                        />
                    </span>
                ),
            },
        ];
        groups.push({ heading: 'Look', rows: lookRows, summary: lutKey ? `${lutLabel} · ${gs.lutStrength}%` : 'no LUT' });
    } else {
        const strength = typeof settings.strength === 'number' ? settings.strength as number : FINISHING_STRENGTH_DEFAULT;
        const prompt = typeof settings.prompt === 'string' ? settings.prompt as string : '';
        groups.push({
            rows: [
                {
                    key: 'prompt', label: 'Prompt',
                    value: (
                        <input
                            type="text" className="tool-card__text nodrag" aria-label="Prompt"
                            placeholder="warm late-afternoon film look"
                            value={prompt}
                            onChange={e => writeSetting('prompt', e.target.value === '' ? undefined : e.target.value)}
                        />
                    ),
                },
                {
                    key: 'strength', label: 'Strength', value: strength.toFixed(2),
                    wide: (
                        <span className="tool-card__cook">
                            <input
                                type="range" className="nodrag" aria-label="Strength"
                                min={0} max={FINISHING_STRENGTH_DEFAULT * 2} step={0.05} value={strength}
                                onChange={e => { const v = Number(e.target.value); writeSetting('strength', Math.abs(v - FINISHING_STRENGTH_DEFAULT) < 1e-9 ? undefined : v); }}
                            />
                            <span className="tool-card__tick" />
                        </span>
                    ),
                },
            ],
            summary: [strength.toFixed(2), prompt].filter(Boolean).join(' · '),
        });
    }

    const versions = d.versions ?? [];
    const currentVersion = versions.findIndex(v => v.mediaKey === d.resultMediaKey);
    const hasResult = !!d.resultMediaKey;
    const warning = exact && isBigGradeMove(gs, !!lutKey) ? GRADE_BIG_MOVE_WARNING : undefined;

    // TOOLS-B8: OUTPUT. Exact = ffmpeg here, always MP4 H.264 (grade-clip.ts); AI = the maker's grid
    // output options, picks in `settings` (sent as-is). Greyed = "not offered by"; never hidden.
    const stale = selectedAi ? stalePicks(aiPlan, settings) : [];
    const staleError = `Grade: ${aiPlan.engineName} doesn't offer the saved output ${stale.join(', ')} — pick again in Output.`;
    groups.push(exact
        ? toolOutputGroup({ plan: GRADE_EXACT_OUTPUT_PLAN, settings: GRADE_EXACT_OUTPUT_SETTINGS, onSettings: () => {}, size: null, sizeText: 'same as the clip in' })
        : toolOutputGroup({
            plan: aiPlan, settings,
            onSettings: (next) => updateNodeData(id, { settings: next }),
            size: null, sizeText: 'same as the clip in',
        }));

    const go = d.pending
        ? { label: busy ? 'Checking…' : 'Check again', onClick: onResume, disabled: busy }
        : stale.length
            ? { label: 'Make it', onClick: () => {}, disabled: true, title: staleError }
            : { label: busy ? 'Making it…' : 'Make it', onClick: onMakeIt, disabled: busy };

    return (
        <ToolCardShell
            nodeId={id}
            name={GRADE_CARD.name}
            className="grade-node"
            version={versions.length > 0 ? {
                label: `v${currentVersion >= 0 ? currentVersion + 1 : versions.length}`,
                options: versions.map((v, i) => ({ id: v.id, label: `v${i + 1}` })),
                selectedId: versions[currentVersion]?.id,
                onPick: (vid) => { const v = versions.find(x => x.id === vid); if (v) updateNodeData(id, { resultMediaKey: v.mediaKey }); },
            } : { label: 'v1' }}
            engine={{
                options: [{ id: GRADE_EXACT_ID, label: GRADE_EXACT_LABEL, title: 'ffmpeg in this browser — exact maths, no maker, no cost' }, ...engines.map(engineOption)],
                selectedId,
                onPick: (eid) => {
                    if (eid === GRADE_EXACT_ID) { updateNodeData(id, engineSwitchPatch(GRADE_EXACT_ENGINE, d.settings)); return; }
                    const e = engines.find(x => engineId(x) === eid);
                    // TOOLS-B8: an engine switch clears the Output picks.
                    if (e) updateNodeData(id, engineSwitchPatch(e, d.settings));
                },
                emptyText: NO_ENGINE_YET,
            }}
            engineSub={[exact ? GRADE_TIP : GRADE_AI_NOTE]}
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
            warning={warning}
            error={d.error ?? (selectedAi && !selectedAi.truth.usable ? `Grade: ${engineOption(selectedAi).title}` : stale.length ? staleError : undefined)}
        />
    );
}

const MuybridgeGradeNode = memo(MuybridgeGradeNodeInner);
/** LIGHT BOX (light-size round 2): the ONE tool card rule (ToolCardShell `toolCardLightBox`). */
export default withLightBox(MuybridgeGradeNode, toolCardLightBox({ subs: 1 }));

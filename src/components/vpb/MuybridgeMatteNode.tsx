'use client';

import { useInCardPanel } from './card/card-active';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { type NodeProps, useReactFlow, useStore } from '@xyflow/react';
import { MATTE_HANDLES } from './muybridge-connect';
import { ToolCardShell, type ToolCardGroup, toolCardLightBox } from './ToolCardShell';
import { withLightBox } from './card/light-box';
import { runMatteCard, resumeMatteCard, shouldPollMatte, findWiredClipKey, type MatteRunNode, type MatteRunEdge, type MatteEngine, type MatteVersion } from './ltx/matte-card-run';
import { clipSourceFacts, isCardRunning, subscribeCardRunning, type ClipSourceFacts } from './ltx/finishing-card-run';
import { toolEngines, type ToolEngine } from '@/lib/studio-bridge/tool-engines';
import { browserTruthContext } from '@/lib/studio-bridge/browser-truth';
import type { RunFinishingToolPending } from '@/lib/studio-bridge/finishing-tool';
import { appToast } from '@/hooks/use-app-toast';
import { useSegments } from '@/stores/segment-store';
import { useProjectStore } from '@/stores/project-store';
import { getClipKeyReader } from './ltx/muybridge-handle';
import { clipKeyOfToolInput, wiredInputSignature } from './ltx/tool-card-clip-key';
import { outputPlan, stalePicks, engineSwitchPatch } from './tool-output';
import { toolOutputGroup } from './tool-card-output';

/* ═══════════════════════════════════════════════════════════════
   MuybridgeMatteNode — the Matte ("Alpha Gen") tool card (TOOLS-B2, 2026-11-07).
   TOOLS-B3: drawn by the shared `ToolCardShell` = the owner's mockup ALPHA GEN card
   (Engine row, preview, Strength slider centred on the maker default, Picks).

   One clip in, one matte out — a REAL per-port handle on each (not the whole-
   card hub), so the matte output keeps its own dedicated dashed-chalk cable
   wherever it lands (`muybridge-connect.ts`, `muybridge-edges.tsx`). Its engine
   list comes straight from the grid — `toolEngines('video-matte', ctx)` — never
   a hand-kept list (house law). "Make it" calls the ONE pure `runMatteCard`,
   which reads the wired clip by node id and runs the EXACT picked engine
   through the ONE Bridge door `runFinishingTool`. Errors render loudly on the
   card AND as a toast, never a silent catch (house law).
   ═══════════════════════════════════════════════════════════════ */

export interface MatteNodeData {
    engine?: MatteEngine;
    settings?: Record<string, unknown>;
    resultMediaKey?: string;
    versions?: MatteVersion[];
    pending?: RunFinishingToolPending;
    error?: string;
    running?: boolean;
    [key: string]: unknown;
}

function canonicalEngineId(manifestId: string, modelId: string): string {
    return `${manifestId}|${modelId}`;
}

/** The maker's default strength — the Strength slider is centred on it (mockup `.cook`). */
const MATTE_STRENGTH_DEFAULT = 1;

function MuybridgeMatteNodeInner({ id, data }: NodeProps) {
    const d = (data ?? {}) as MatteNodeData;
    // The Properties bar draws this same card (CardPanel.tsx): a pending job is resumed by the canvas card only.
    const inPanel = useInCardPanel();
    const { getNodes, getEdges, updateNodeData } = useReactFlow();
    const [localBusy, setBusy] = useState(false);
    // TOOLS-H11: a run started by the AD door (`makeToolCard` → `runMatteCard` directly) must
    // still show "Making it…" here — subscribe to the shared in-flight registry.
    const runningFromRegistry = useSyncExternalStore(subscribeCardRunning, () => isCardRunning(id), () => false);
    const busy = localBusy || runningFromRegistry;

    const truthCtx = React.useMemo(() => browserTruthContext(), []);
    const engines: ToolEngine[] = React.useMemo(() => toolEngines('video-matte', truthCtx), [truthCtx]);

    const selectedId = d.engine ? canonicalEngineId(d.engine.manifestId, d.engine.modelId) : '';

    const pickEngine = useCallback((e: ToolEngine) => {
        // TOOLS-B8: an engine switch clears the Output picks — never send one engine's format to another.
        updateNodeData(id, engineSwitchPatch(e, d.settings));
    }, [id, d.settings, updateNodeData]);

    // The ONE clip resolver (ltx/tool-card-clip-key.ts) — SAME reader `runMatteCard` is handed.
    const clipKeyOfNode = useCallback((nodeId: string) => clipKeyOfToolInput(nodeId, getNodes(), {
        segments: useSegments.getState().segments,
        getClipKey: (clipId) => getClipKeyReader()?.(clipId),
        shotRows: useProjectStore.getState().project?.shotRows ?? [],
    }), [getNodes]);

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
        () => findWiredClipKey(getNodes() as unknown as MatteRunNode[], getEdges() as unknown as MatteRunEdge[], id, clipKeyOfNode),
        [getNodes, getEdges, id, clipKeyOfNode, wireSig, segmentsList],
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

    const onMakeIt = useCallback(async () => {
        setBusy(true);
        updateNodeData(id, { running: true });
        try {
            const res = await runMatteCard(id, {
                getNodes: () => getNodes() as unknown as MatteRunNode[],
                getEdges: () => getEdges() as unknown as MatteRunEdge[],
                updateCardData: (cardId, patch) => updateNodeData(cardId, patch),
                clipKeyOfNode,
            });
            if (res.ok === false) appToast.error(res.error);
        } finally {
            setBusy(false);
            updateNodeData(id, { running: false });
        }
    }, [id, getNodes, getEdges, updateNodeData, clipKeyOfNode]);

    const onResume = useCallback(async () => {
        setBusy(true);
        try {
            const res = await resumeMatteCard(id, {
                getNodes: () => getNodes() as unknown as MatteRunNode[],
                getEdges: () => getEdges() as unknown as MatteRunEdge[],
                updateCardData: (cardId, patch) => updateNodeData(cardId, patch),
            });
            if (res.ok === false) appToast.error(res.error);
        } finally {
            setBusy(false);
        }
    }, [id, getNodes, getEdges, updateNodeData]);

    // Pending job (billed, still being made) → resume ONCE on mount, never resubmit.
    useEffect(() => {
        if (d.pending && !inPanel) { onResume(); }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id]);

    // RE-POLL while pending (house rule: a mount-only poll leaves a still-cooking job stuck
    // until reload). Keyed on `!!d.pending` only — refs carry the latest data/busy so the
    // interval is never torn down/rebuilt on every render, and never fires a second poll
    // while one is already in flight.
    const dataRef = useRef(d);
    dataRef.current = d;
    const busyRef = useRef(busy);
    busyRef.current = busy;
    useEffect(() => {
        if (!d.pending || inPanel) return;
        const timer = setInterval(() => {
            if (shouldPollMatte(dataRef.current, busyRef.current)) onResume();
        }, 15000);
        return () => clearInterval(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [!!d.pending]);

    // Strength — a "cooking" number: slider centred on the maker's default (1.00), tick at the centre.
    // Stored in `settings.strength` ONLY once moved off the default, so an untouched card sends the
    // engine exactly what it sent before TOOLS-B3.
    const strength = typeof d.settings?.strength === 'number' ? d.settings.strength as number : MATTE_STRENGTH_DEFAULT;
    const setStrength = useCallback((v: number) => {
        const next = { ...(d.settings ?? {}) };
        if (Math.abs(v - MATTE_STRENGTH_DEFAULT) < 1e-9) delete next.strength; else next.strength = v;
        updateNodeData(id, { settings: next });
    }, [id, d.settings, updateNodeData]);

    const versions = d.versions ?? [];
    const currentVersion = versions.findIndex(v => v.mediaKey === d.resultMediaKey);

    const groups: ToolCardGroup[] = [{
        rows: [
            {
                key: 'strength', label: 'Strength', value: strength.toFixed(2),
                wide: (
                    <span className="tool-card__cook">
                        <input
                            type="range" className="nodrag" aria-label="Strength"
                            min={0} max={MATTE_STRENGTH_DEFAULT * 2} step={0.05}
                            value={strength}
                            onChange={e => setStrength(Number(e.target.value))}
                        />
                        <span className="tool-card__tick" />
                    </span>
                ),
            },
            { key: 'picks', label: 'Picks', value: 'main subject', unit: 'auto' },
        ],
    }];

    const selected = engines.find(e => canonicalEngineId(e.manifestId, e.modelId) === selectedId);
    // TOOLS-B8: the OUTPUT section (format / quality / size from the engine's grid output options).
    const plan = React.useMemo(() => outputPlan(selected ?? null), [selected]);
    const outSettings = d.settings ?? {};
    const stale = selected ? stalePicks(plan, outSettings) : [];
    const staleError = `Alpha Gen: ${plan.engineName} doesn't offer the saved output ${stale.join(', ')} — pick again in Output.`;
    groups.push(toolOutputGroup({
        plan, settings: outSettings,
        onSettings: (next) => updateNodeData(id, { settings: next }),
        size: null, sizeText: 'same as the clip in',
    }));

    return (
        <ToolCardShell
            nodeId={id}
            name="Alpha Gen"
            className="matte-node"
            version={versions.length > 0 ? {
                label: `v${currentVersion >= 0 ? currentVersion + 1 : versions.length}`,
                options: versions.map((v, i) => ({ id: v.id, label: `v${i + 1}` })),
                selectedId: versions[currentVersion]?.id,
                // Picking a version only changes which made matte the card shows/outputs — no run.
                onPick: (vid) => { const v = versions.find(x => x.id === vid); if (v) updateNodeData(id, { resultMediaKey: v.mediaKey }); },
            } : undefined}
            engine={{
                options: engines.map(e => ({
                    id: canonicalEngineId(e.manifestId, e.modelId),
                    label: e.truth.usable ? e.name : `${e.name} · ${e.doorName} — ${e.truth.unlock ?? e.truth.label ?? e.truth.reason}`,
                    disabled: !e.truth.usable,
                    title: !e.truth.usable ? e.truth.reason : `${e.name} · ${e.truth.proven ? 'proven' : 'not proven yet'}`,
                })),
                selectedId,
                onPick: (eid) => { const e = engines.find(x => canonicalEngineId(x.manifestId, x.modelId) === eid); if (e) pickEngine(e); },
            }}
            preview={{ mediaKey: d.resultMediaKey, kind: 'video', busy: busy || !!d.pending, emptyText: 'not made yet' }}
            groups={groups}
            inPort={{ id: MATTE_HANDLES.clipIn, kind: 'clip' }}
            outPort={{ id: MATTE_HANDLES.matteOut, kind: 'matte' }}
            footer={{
                left: <span className="tool-card__foot-note">{selected ? selected.doorName : 'pick an engine'}</span>,
                // While a job is pending, NEVER call runMatteCard (that would bill a SECOND paid job) —
                // only re-check the SAME job.
                go: d.pending
                    ? { label: busy ? 'Checking…' : 'Check again', onClick: onResume, disabled: busy }
                    : stale.length
                        ? { label: 'Make it', onClick: () => {}, disabled: true, title: staleError }
                        : { label: busy ? 'Making it…' : 'Make it', onClick: onMakeIt, disabled: busy },
            }}
            pending={d.pending ? (d.pending.message || 'Still being made…') : undefined}
            error={d.error ?? (stale.length ? staleError : undefined)}
        />
    );
}

const MuybridgeMatteNode = memo(MuybridgeMatteNodeInner);
/** LIGHT BOX (light-size round 2): the ONE tool card rule (ToolCardShell `toolCardLightBox`). */
export default withLightBox(MuybridgeMatteNode, toolCardLightBox({}));

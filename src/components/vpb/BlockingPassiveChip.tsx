/* ═══════════════════════════════════════════════════════════════
   BlockingPassiveChip.tsx — In-node chip for the 3D Blocking tool.

   Follows the same pattern as EditPassiveChip / PerfReimaginePassiveChip:
   - Compact button in the graph node ("Open 3D Blocking")
   - Portal overlay renders the full BlockingEditor
   - Blocking data persisted on the node via onToolParamsChange
   
   WO-004: "same family as Coverage and Skin — NOT a full-screen modal"
   (it IS a full-screen overlay/portal, but NOT a route/page)
   ═══════════════════════════════════════════════════════════════ */

'use client';

import React, { useState, useCallback, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { BlockingData } from '@/components/blocking-editor/types';
import '@/components/blocking-editor/blocking-editor.css';

/* One-click arming (Directive §5). Modifier node ids are minted as
   `reframe-<Date.now()>` at creation; on project RELOAD those ids are old, so a
   node whose timestamp is within a short window of "now" was just created by the
   user picking the tool. Only that case auto-opens the editor — selecting the
   tool == armed, with no redundant "Open 3D Blocking" second click. */
const FRESH_NODE_MS = 12_000;
function isFreshlyCreatedNode(nodeId: string): boolean {
    const m = /^reframe-(\d{10,})$/.exec(nodeId);
    if (!m) return false;
    const ts = Number(m[1]);
    return Number.isFinite(ts) && Date.now() - ts < FRESH_NODE_MS;
}
/** Fired-once guard, keyed by node id — survives re-render/StrictMode remount. */
const AUTO_OPENED = new Set<string>();

interface BlockingPassiveChipProps {
    nodeId: string;
    data: Record<string, unknown>;
}

export default function BlockingPassiveChip({ nodeId, data }: BlockingPassiveChipProps) {
    const [editorOpen, setEditorOpen] = useState(false);
    const [BlockingEditor, setBlockingEditor] = useState<React.ComponentType<any> | null>(null);

    const onToolParamsChange = data.onToolParamsChange as (
        nodeId: string,
        params: Record<string, unknown>,
    ) => void;

    const onModifierRun = data.onModifierRun as (
        nodeId: string,
    ) => void | undefined;

    // Read existing blocking data from the node
    const blockingData = (data.toolParams as Record<string, unknown>)?.blockingData as BlockingData | undefined;

    const handleOpen = useCallback(async () => {
        // Lazy-load the heavy R3F editor
        if (!BlockingEditor) {
            const mod = await import('@/components/blocking-editor/BlockingEditor');
            setBlockingEditor(() => mod.default);
        }
        setEditorOpen(true);
    }, [BlockingEditor]);

    /* §5 one-click arming: a just-created node opens the editor immediately — no
       intermediate "Open 3D Blocking" button. Fires once per node, and never on
       reload (old node ids fall outside the fresh window). */
    useEffect(() => {
        if (AUTO_OPENED.has(nodeId)) return;
        if (!isFreshlyCreatedNode(nodeId)) return;
        AUTO_OPENED.add(nodeId);
        void handleOpen();
    }, [nodeId, handleOpen]);

    const handleClose = useCallback(() => {
        setEditorOpen(false);
    }, []);

    const handleBlockingDataChange = useCallback((newData: BlockingData) => {
        onToolParamsChange?.(nodeId, {
            ...(data.toolParams as Record<string, unknown> ?? {}),
            blockingData: newData,
        });
    }, [nodeId, data.toolParams, onToolParamsChange]);

    const handleRun = useCallback(async (runData: BlockingData): Promise<{ ok: boolean; error?: string }> => {
        // Save the latest blocking data first
        handleBlockingDataChange(runData);

        // Trigger the modifier run (which calls run-modifier.ts → blocking handler)
        try {
            onModifierRun?.(nodeId);
            return { ok: true };
        } catch (err) {
            return { ok: false, error: err instanceof Error ? err.message : 'Run failed.' };
        }
    }, [handleBlockingDataChange, onModifierRun, nodeId]);

    // Summary for the chip
    const summary = useMemo(() => {
        if (!blockingData) return null;
        const parts: string[] = [];
        if (blockingData.actors.length) parts.push(`${blockingData.actors.length} actor${blockingData.actors.length > 1 ? 's' : ''}`);
        if (blockingData.props.length) parts.push(`${blockingData.props.length} prop${blockingData.props.length > 1 ? 's' : ''}`);
        parts.push(`${blockingData.cameraKeyframes.length} cam keys`);
        return parts.join(' · ');
    }, [blockingData]);

    const portalTarget = typeof document !== 'undefined' ? document.body : null;

    return (
        <>
            <div className="blocking-chip nodrag nowheel">
                <button
                    className="blocking-chip__open"
                    onClick={handleOpen}
                    title="Open 3D Blocking Editor"
                >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 2L2 7l10 5 10-5-10-5z" />
                        <path d="M2 17l10 5 10-5" />
                        <path d="M2 12l10 5 10-5" />
                    </svg>
                    {blockingData ? 'Edit Blocking' : 'Open 3D Blocking'}
                </button>
                {summary && (
                    <span className="blocking-chip__summary">{summary}</span>
                )}
                {!blockingData && (
                    <span className="blocking-chip__hint">Drag actors + set camera path</span>
                )}
            </div>

            {editorOpen && BlockingEditor && portalTarget && createPortal(
                <BlockingEditor
                    initialData={blockingData ?? null}
                    onBlockingDataChange={handleBlockingDataChange}
                    onClose={handleClose}
                    onRun={handleRun}
                    durationSec={(data.clipDuration as number | undefined) ?? 5}
                    aspectRatio={(data.aspectRatio as string | undefined) ?? '16:9'}
                />,
                portalTarget,
            )}
        </>
    );
}

'use client';

import { useCloseWhenCanvasHidden } from './ltx/CanvasHost';
import React, { memo, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Handle, Position, useEdges, type NodeProps } from '@xyflow/react';
import MuybridgeCard from './MuybridgeCard';
import { StCard } from './card/StCard';
import { CardMedia } from './card/CardMedia';
import { withLightBox, CARD_W, HEAD_H, dataStr } from './card/light-box';
import { askedAspect } from './card-media-shape';
import { useProjectStore } from '@/stores/project-store';
import { DEFAULT_MUYBRIDGE_STATE } from '@/lib/imageTypes';
import type { ShotNodeData } from './MuybridgeShotNode';
import { openVideoPopup } from './MuybridgeOutputNode';
import { toolsForCardType } from './tool-manifest';
import { useToastStore } from '@/stores/toast-store';
import { getCardToolCardAdder } from './ltx/muybridge-handle';
import { IconlyHoverIcon } from '@/components/icons/IconlyHoverIcon';
import { ICONLY_PICKS } from '@/components/icons/iconly-picks-data';
import type { IconlyKey } from '@/components/icons/iconly-component';
import { CLIP_TOOLS, type ClipToolId } from '@/lib/clip-tools';
import { notConnectedYet } from './ltx/StoryTownMenuItems';
import { useToolAvailability } from './useToolAvailability';
import {
    SIGNAL_METAL, glowShadow,
    signalKindFromHandle, signalKindFromTargetHandle,
    type SignalKind,
} from './cascade-palette';

/* ═══════════════════════════════════════════════════════════════
   Phase 1 — MuybridgeCardNode
   Universal media holder that replaces both MuybridgeShotNode and
   MuybridgeImportNode. Shows ONLY media, takes strip, status badge,
   and a + button. All control surfaces (pill row, action row, popovers)
   are hidden via the hideControls prop on MuybridgeCard.
   ═══════════════════════════════════════════════════════════════ */

export interface CardNodeData extends ShotNodeData {
    /** When true the card renders as an empty drop zone (replaces importNode) */
    isEmpty?: boolean;
    /** Callback when a file is dropped on the empty card */
    onImportDrop?: (imageDataUrl: string, label?: string) => void;
}

/** Extract a single frame from a video URL at a given time */
function extractFrame(videoUrl: string, seekTime: number): Promise<string> {
    return new Promise((resolve, reject) => {
        const video = document.createElement('video');
        video.crossOrigin = 'anonymous';
        video.muted = true;
        video.preload = 'auto';

        video.onloadedmetadata = () => {
            video.currentTime = Math.min(seekTime, video.duration - 0.05);
        };
        video.onseeked = () => {
            try {
                const canvas = document.createElement('canvas');
                canvas.width = 80;
                canvas.height = 45;
                const ctx = canvas.getContext('2d');
                if (ctx) {
                    ctx.drawImage(video, 0, 0, 80, 45);
                    resolve(canvas.toDataURL('image/jpeg', 0.6));
                } else {
                    reject(new Error('No 2d context'));
                }
            } catch (err) {
                reject(err);
            } finally {
                video.remove();
            }
        };
        video.onerror = () => { video.remove(); reject(new Error('Video load failed')); };
        video.src = videoUrl;
    });
}

/* ═══════════════════════════════════════════════════════════════
   Phase A1: Card Tool Palette — opens on +, shows valid tools.
   ═══════════════════════════════════════════════════════════════ */

/** Pinned above the groups: the two "change the medium" entries. Deliberately unbucketed. */

function CardToolPalette({
    nodeId,
    cardType,
    onAddModifier,
    open,
    setOpen,
}: {
    nodeId: string;
    cardType: 'still' | 'clip';
    onAddModifier?: (nodeId: string, toolKey: string) => void;
    /** Controlled by the card so a right-click anywhere on it can open the palette. */
    open: boolean;
    setOpen: (v: boolean) => void;
}) {
    const paletteRef = useRef<HTMLDivElement>(null);
    const btnRef = useRef<HTMLButtonElement | null>(null);
    /* Screen-pixel anchor for the PORTALED palette. The menu used to live inside the node,
       where it inherited React Flow's zoom scale — zoomed out it rendered tiny next to the
       fixed-position right-click menus it already shares classes and font size with (KF-6).
       Portaled to document.body + position:fixed it renders at the same size as every other
       house menu at any zoom. Width 210px = .muybridge-card-tool-palette. */
    const [anchor, setAnchor] = useState<{ left: number; top: number } | null>(null);
    useEffect(() => {
        if (!open) { setAnchor(null); return; }
        const measure = () => {
            const btn = btnRef.current;
            if (!btn) return;
            const r = btn.getBoundingClientRect();
            // Centre the palette under the + button, clamped inside the viewport.
            const left = Math.min(Math.max(r.left + r.width / 2 - 105, 8), Math.max(window.innerWidth - 218, 8));
            setAnchor({ left, top: r.bottom + 6 });
        };
        measure();
        // Wheel/pinch zoom changes the canvas transform WITHOUT a mousedown (which would
        // otherwise close the menu), so re-measure — the palette stays glued to the +.
        window.addEventListener('wheel', measure, { passive: true });
        window.addEventListener('resize', measure);
        return () => {
            window.removeEventListener('wheel', measure);
            window.removeEventListener('resize', measure);
        };
    }, [open]);
    // The palette used to show every tool as runnable and only grey out 'soon'.
    // It now asks the same availability resolver the modifier dropdown uses, so
    // the two menus can't disagree about the same tool.
    const { getAvailability } = useToolAvailability();
    /** Locked tool → open Settings instead of spawning a node that can't run. */
    const handleNeedsKey = useCallback((e: React.MouseEvent) => {
        e.stopPropagation();
        setOpen(false);
        window.dispatchEvent(new CustomEvent('open-settings', { detail: { tab: 'keys' } }));
    }, []);

    useCloseWhenCanvasHidden(open, useCallback(() => setOpen(false), []));
    // Close on click-outside (anywhere on the canvas) OR Escape.
    // Capture phase: ReactFlow's pane swallows native mousedown for panning, so a
    // bubble-phase listener never fires on a canvas click — capture beats it to the event.
    useEffect(() => {
        if (!open) return;
        const close = () => setOpen(false);
        const handleClick = (e: MouseEvent) => {
            const t = e.target as Node;
            // Outside BOTH the portaled palette and the + button that owns it.
            if (paletteRef.current?.contains(t) || btnRef.current?.contains(t)) return;
            close();
        };
        const handleKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') { e.stopPropagation(); close(); }
        };
        document.addEventListener('mousedown', handleClick, true);
        document.addEventListener('keydown', handleKey, true);
        return () => {
            document.removeEventListener('mousedown', handleClick, true);
            document.removeEventListener('keydown', handleKey, true);
        };
    }, [open]);

    const tools = toolsForCardType(cardType);
    const byKey = (k: string) => tools.find(t => t.key === k);

    /* 2026-10-17 consolidation (the owner: "finish the tool consolidation"): the 36-tool dropdown is
       retired. A picture offers the two doors that matter — Image to Video and the full Image editor
       (every picture tool lives there). A clip offers the SAME change-this-clip list as the timeline
       and shot-card menus (src/lib/clip-tools.ts). Tools already connected on the canvas keep working. */
    const CLIP_TO_LEGACY: Partial<Record<ClipToolId, string>> = {
        reimagine: 'performance-reimagine', restyle: 'restyle', 'replace-character': 'replace-char', upscale: 'upscale-video',
    };
    type Entry = { key: string; label: string; what: string; icon: IconlyKey; group?: string; legacy?: string };
    const entries: Entry[] = cardType === 'still'
        ? [
            { key: 'to-video', label: 'Image to Video', what: 'Make this picture move — opens a shot card wired to it', icon: 'animate', legacy: 'to-video' },
            { key: 'edit', label: 'Edit picture…', what: 'The full Image editor: change, relight, expand, upscale, remove background…', icon: 'imageEdit', legacy: 'edit' },
            ...(byKey('step-inside') ? [{ key: 'step-inside', label: 'Step Inside', what: 'New camera angles from inside this picture', icon: 'stepInside' as IconlyKey, legacy: 'step-inside' }] : []),
        ]
        : CLIP_TOOLS.filter(t => t.on === 'video').map(t => ({ key: t.id, label: t.name, what: t.what, icon: t.icon, group: t.group, legacy: CLIP_TO_LEGACY[t.id] }));

    const pick = (e: React.MouseEvent, en: Entry) => {
        e.stopPropagation();
        // A4 (2026-11-08): a finishing/compositing tool (Upscale, Matte, Merge, Grade, Refine Details,
        // Fix Compression) adds the SAME tool card the shot menus and the AD add, wired to THIS video
        // card — never the old Upscale Video modifier, never "right-click the shot's clip" (there is none).
        const cardTool = cardType === 'clip' ? CLIP_TOOLS.find(x => x.id === en.key && x.card) : undefined;
        if (cardTool?.card) {
            setOpen(false);
            const add = getCardToolCardAdder();
            const r = add ? add(cardTool.card, nodeId) : { ok: false as const, error: 'Open the canvas first — the tool card lives there.' };
            useToastStore.getState().showToast(
                r.ok ? `Added ${/^[AEIOU]/i.test(cardTool.name) ? 'an' : 'a'} ${cardTool.name} card, wired to this video — pick its engine and press Make it there.` : (r.error || `Couldn’t add the ${cardTool.name} card.`),
                r.ok ? 'success' : 'warning',
            );
            return;
        }
        const legacy = en.legacy ? byKey(en.legacy) : undefined;
        if (legacy) {
            const avail = getAvailability(legacy);
            if (avail === 'needs-key') { handleNeedsKey(e); return; }
            if (avail !== 'soon') { setOpen(false); onAddModifier?.(nodeId, legacy.key); return; }
        }
        setOpen(false);
        const t = CLIP_TOOLS.find(x => x.id === en.key);
        if (t) notConnectedYet(t);
    };

    let lastGroup: string | undefined;
    return (
        <div className="muybridge-card-add-wrap">
            <button
                ref={btnRef}
                className={`muybridge-card-add-btn nodrag${open ? ' muybridge-card-add-btn--open' : ''}`}
                title={cardType === 'still' ? 'Picture tools' : 'Change this clip'}
                onClick={(e) => { e.stopPropagation(); setOpen(!open); }}
            >
                +
            </button>
            {/* PORTALED (KF-6): same classes as the right-click menus, same 12px type, and now
               rendered at document.body so canvas zoom can't scale it down like the node was. */}
            {open && anchor && createPortal(
                <div
                    ref={paletteRef}
                    className="muybridge-card-tool-palette muybridge-context-menu"
                    style={{ position: 'fixed', left: anchor.left, top: anchor.top, zIndex: 9999 }}
                    onPointerDown={e => e.stopPropagation()}
                >
                    {entries.map(en => {
                        const header = en.group && en.group !== lastGroup ? en.group : null;
                        lastGroup = en.group;
                        return (
                            <React.Fragment key={en.key}>
                                {header && <div className="muybridge-context-menu__header">{header}</div>}
                                <button className="muybridge-context-menu__item" title={en.what} onClick={(e) => pick(e, en)}>
                                    <IconlyHoverIcon gif={ICONLY_PICKS[en.icon].gif} png={ICONLY_PICKS[en.icon].png} size={15} />
                                    {en.label}
                                </button>
                            </React.Fragment>
                        );
                    })}
                </div>,
                document.body,
            )}
        </div>
    );
}


/* ── Command Dial Hub ── the "+" tool launcher at a node's bottom edge.
   ponytail: the milled camera wheel (40 SVG ridges + hover rotation) was decoration
   only — deleted. This is now a positioning wrapper so shot cards and import nodes
   keep the one call site. */
export function CommandDialHub({
    nodeId,
    cardType,
    onAddModifier,
    open,
    setOpen,
}: {
    nodeId: string;
    cardType: 'still' | 'clip';
    onAddModifier?: (nodeId: string, toolKey: string) => void;
    open: boolean;
    setOpen: (v: boolean) => void;
}) {
    return (
        <>
            {/* The hub stays exactly where it is — it's the wire origin. The tool palette
                moved OUT of it so its + can sit at the card's top-right, clear of the cables. */}
            <div className="muybridge-dial-hub nodrag" />
            <CardToolPalette nodeId={nodeId} cardType={cardType} onAddModifier={onAddModifier} open={open} setOpen={setOpen} />
        </>
    );
}

/* ONE image-output dot. DRAG it to pull a cable to a target (standard wire). On a clip,
   CLICK it to choose which frame it sends — First / Mid / Last / Custom, each with a
   thumbnail. A still has just the image, so its dot only drags. */
/* FrameOutPort removed — replaced by single image-out Handle in the card body.
   Frame choice now lives on edge.data.frame (set via double-click on wire). */

const MuybridgeCardNode = memo(function MuybridgeCardNode({ id, data, type, selected }: NodeProps) {
    const d = data as CardNodeData;

    /* ── Empty state (import card) ── */
    if (d.isEmpty) {
        return <EmptyCardNode kind={type ?? 'cardNode'} onImportDrop={d.onImportDrop} />;
    }

    /* WO-VIDEO-CARDS: clip cards spawned by Output nodes (and extras restored from
       persisted wiring) carry NO shot callbacks and no motionState — only
       { label, videoUrl, mediaKey }. Every d.on* below must survive that, and the
       clip's video must surface through the synthesized motionState. */
    const dx = d as CardNodeData & { videoUrl?: string; label?: string };
    const motionState = d.motionState ?? {
        ...DEFAULT_MUYBRIDGE_STATE,
        shotIndex: d.shotIndex,
        ...(dx.videoUrl ? { status: 'done' as const, videoUrl: dx.videoUrl } : {}),
    };

    // Frame thumbnail extraction — also lifts frames to node data (M3.2k)
    const [frames, setFrames] = useState<{ first?: string; mid?: string; last?: string }>({});
    useEffect(() => {
        if (motionState.status !== 'done' || !motionState.videoUrl) {
            setFrames({});
            return;
        }
        const url = motionState.videoUrl;
        (async () => {
            try {
                const video = document.createElement('video');
                video.muted = true;
                video.preload = 'metadata';
                video.src = url;
                await new Promise<void>((res, rej) => { video.onloadedmetadata = () => res(); video.onerror = () => rej(); });
                const dur = video.duration;
                video.remove();

                const [first, mid, last] = await Promise.allSettled([
                    extractFrame(url, 0.05),
                    extractFrame(url, dur / 2),
                    extractFrame(url, Math.max(dur - 0.1, 0)),
                ]);
                const extracted = {
                    first: first.status === 'fulfilled' ? first.value : undefined,
                    mid: mid.status === 'fulfilled' ? mid.value : undefined,
                    last: last.status === 'fulfilled' ? last.value : undefined,
                };
                setFrames(extracted);
                d.onFramesExtracted?.(id, extracted);
            } catch { /* ignore extraction failures */ }
        })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [motionState.status, motionState.videoUrl]);

    // M3.2k: Grab-frame
    const [grabTime, setGrabTime] = useState(0);
    const [videoDuration, setVideoDuration] = useState(0);
    const [grabPreview, setGrabPreview] = useState<string | null>(null);
    const [isGrabbing, setIsGrabbing] = useState(false);

    useEffect(() => {
        if (motionState.status !== 'done' || !motionState.videoUrl) {
            setVideoDuration(0);
            setGrabTime(0);
            setGrabPreview(null);
            return;
        }
        const v = document.createElement('video');
        v.muted = true;
        v.preload = 'metadata';
        v.src = motionState.videoUrl;
        v.onloadedmetadata = () => { setVideoDuration(v.duration); v.remove(); };
        v.onerror = () => v.remove();
    }, [motionState.status, motionState.videoUrl]);

    const handleGrab = useCallback(async () => {
        if (!motionState.videoUrl || isGrabbing) return;
        setIsGrabbing(true);
        try {
            const frame = await extractFrame(motionState.videoUrl, grabTime);
            setGrabPreview(frame);
            d.onGrabFrame?.(id, frame);
        } catch { /* ignore */ }
        setIsGrabbing(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [motionState.videoUrl, grabTime, isGrabbing, id]);

    // Step 3: Edge-driven ghost/full — reads live edges to determine which handles are connected.
    const allEdges = useEdges();
    const connectedHandles = useMemo(() => {
        const set = new Set<string>();
        for (const e of allEdges) {
            if (e.source === id && e.sourceHandle) set.add(e.sourceHandle);
            if (e.target === id && e.targetHandle) set.add(e.targetHandle);
        }
        return set;
    }, [allEdges, id]);

    /** Helper: returns the ghost class when the handle has no edge */
    const ghostCls = (handleId: string) =>
        connectedHandles.has(handleId) ? '' : ' muybridge-rf-handle--ghost';

    // Step 4: Type-glow aura — soft outer glow in the color(s) of connected signals.
    const auraShadow = useMemo(() => {
        const kinds = new Set<SignalKind>();
        for (const e of allEdges) {
            if (e.source === id && e.sourceHandle) kinds.add(signalKindFromHandle(e.sourceHandle));
            if (e.target === id && e.targetHandle) kinds.add(signalKindFromTargetHandle(e.targetHandle));
        }
        if (kinds.size === 0) return undefined;
        // Compose a subtle multi-color glow from each signal kind
        const shadows: string[] = [];
        for (const kind of kinds) {
            shadows.push(glowShadow(SIGNAL_METAL[kind], 0.18));
        }
        return shadows.join(', ');
    }, [allEdges, id]);

    const cardType: 'still' | 'clip' = motionState.videoUrl ? 'clip' : 'still';
    // Lifted so a right-click anywhere on the card can open the tool palette.
    const [toolsOpen, setToolsOpen] = useState(false);

    return (
        <StCard
            kind={type ?? 'cardNode'}
            selected={selected}
            busy={motionState.status === 'generating'}
            failed={motionState.status === 'error'}
            className={`muybridge-card-node ${motionState.status === 'generating' ? 'muybridge-rf-node--generating' : ''} ${motionState.status === 'done' ? 'muybridge-rf-node--done' : ''}`}
            style={auraShadow ? { boxShadow: auraShadow } : undefined}
            onContextMenu={(e) => {
                // Right-click the card = the same tool palette as the +.
                // stopPropagation is REQUIRED: without it this bubbles to React Flow's
                // onNodeContextMenu and the graph's own context menu opens too.
                e.preventDefault();
                e.stopPropagation();
                setToolsOpen(true);
            }}
        >
            {/* ═══ t_f326192d — THE WHOLE CARD IS THE TARGET ═══
                Drop a cable ANYWHERE on this card: the MEANING is read from what is on each
                end (muybridge-connect.resolveConnectionMeaning). The per-role dots below are
                CSS-hidden; these two hub handles are the drop zone and the one grab spot. */}
            {/* t_b69416f6: the long tooltips are retired — the one-word zone overlay over
                the picture (rendered by MuybridgeCard's `.mv2-poster`) is the whole
                affordance now. No `title` here on purpose. */}
            <Handle type="target" position={Position.Top} id="in"
                className="muybridge-rf-handle-hub muybridge-rf-handle-hub--in nodrag" />
            <Handle type="source" position={Position.Bottom} id="out"
                className="muybridge-rf-handle-hub muybridge-rf-handle-hub--out nodrag" />

            {/* ── LEFT EDGE — Gold sequence input (owner rule t_b6b33bef) ── */}

            {/* Sequence In — GOLD, LEFT edge, vertically centred. SIDE = "what comes
                next" = STORY ORDER; the wire lands straight across from the
                previous card's Sequence Out on its right edge. */}
            <Handle
                type="target"
                position={Position.Left}
                id="sequence-in"
                title="Sequence In — connect from previous shot's Sequence Out"
                style={{ top: '50%' }}
                className={`muybridge-rf-handle muybridge-rf-handle--input${ghostCls('sequence-in')}`}
            />

            {/* ── Hub handles — invisible anchors at top-center (cables drop in from above) ── */}
            <Handle type="target" position={Position.Top} id="prompt-in"
                style={{ top: 0, left: '50%', opacity: 0, width: 0, height: 0, pointerEvents: 'none' }} />
            <Handle type="target" position={Position.Top} id="frame-in"
                style={{ top: 0, left: '50%', opacity: 0, width: 0, height: 0, pointerEvents: 'none' }} />

            {/* ── CARD (with controls hidden) ── */}
            <MuybridgeCard
                shotIndex={d.shotIndex}
                shotLabel={d.shotLabel ?? dx.label ?? 'Clip'}
                shotCode={d.shotCode}
                approvedImageUrl={d.approvedImageUrl ?? frames.first ?? ''}
                versionLetter={d.versionLetter}
                cssAspect={d.cssAspect}
                state={motionState}
                onChange={(updates) => d.onChange?.(d.shotIndex, updates)}
                onGenerate={() => d.onGenerate?.(d.shotIndex)}
                onRetake={(note) => d.onRetake?.(d.shotIndex, note)}
                onGenerateVoice={() => d.onGenerateVoice?.(d.shotIndex)}
                onGenerateSfx={() => d.onGenerateSfx?.(d.shotIndex)}
                onGenerateTalkingHead={() => d.onGenerateTalkingHead?.(d.shotIndex)}
                onFocus={
                    d.onFocus ? () => d.onFocus(d.shotIndex)
                    : motionState.videoUrl ? () => openVideoPopup(motionState.videoUrl!, d.shotLabel ?? dx.label ?? 'Clip')
                    : undefined
                }
                transferMode={d.transferMode}
                isTransferSource={d.isTransferSource}
                onStartTransfer={() => d.onStartTransfer?.(d.shotIndex)}
                onApplyTransfer={() => d.onApplyTransfer?.(d.shotIndex)}
                onApplyTransferAll={d.onApplyTransferAll}
                onDuplicate={d.onDuplicate ? () => d.onDuplicate(d.shotIndex) : undefined}
                onRemove={d.onRemove ? () => d.onRemove(d.shotIndex) : undefined}
                shot={d.shot}
                performanceVideo={d.performanceVideo}
                onPerformanceUpload={(file) => d.onPerformanceUpload?.(d.shotIndex, file)}
                onPerformanceRemove={() => d.onPerformanceRemove?.(d.shotIndex)}
                onGeneratePerfTransfer={() => d.onGeneratePerfTransfer?.(d.shotIndex)}
                isGeneratingPerfTransfer={d.isGeneratingPerfTransfer}
                isChainBroken={d.isChainBroken}
                onToggleChainBreak={d.onToggleChainBreak ? () => d.onToggleChainBreak!(d.shotIndex) : undefined}
                shotRowId={d.shotRowId}
                availableDurations={d.availableDurations}
                hideControls
            />

            {/* ── Command Dial Hub (bottom-center) — shared with import nodes ── */}
            <CommandDialHub
                nodeId={id}
                cardType={cardType}
                onAddModifier={d.onAddModifier as ((nodeId: string, toolKey: string) => void) | undefined}
                open={toolsOpen}
                setOpen={setToolsOpen}
            />

            {/* ── Status indicators ── */}
            {motionState.status === 'generating' && (
                <div className="muybridge-rf-progress">
                    <div className="muybridge-rf-progress-bar" />
                    <span className="muybridge-rf-progress-label">Generating...</span>
                </div>
            )}
            {/* "Done" badge removed (owner) — it sat behind the dial + and duplicated the
                green done-dot in the card header. Error still surfaces below. */}
            {motionState.status === 'error' && (
                <div className="muybridge-rf-status-badge muybridge-rf-status-badge--error">Error</div>
            )}

            {/* ── Audio Status ── */}
            <div className="muybridge-rf-audio-pills">
                {motionState.audioUrl && <span className="muybridge-rf-audio-pill" title="Voice generated">Voice</span>}
                {motionState.sfxUrl && <span className="muybridge-rf-audio-pill" title="SFX generated">SFX</span>}
                {motionState.dialogue && !motionState.audioUrl && <span className="muybridge-rf-audio-pill muybridge-rf-audio-pill--pending" title="Has dialogue, voice not yet generated">TTS</span>}
            </div>

            {/* ── Audio Waveform ── */}
            {(motionState.audioUrl || motionState.sfxUrl) && (
                <div className="muybridge-rf-waveform" title="Audio generated">
                    {[1, 2, 3, 4, 5].map(i => (
                        <div key={i} className="muybridge-rf-waveform-bar" style={{ animationDelay: `${i * 0.1}s` }} />
                    ))}
                </div>
            )}

            {/* ── BOTTOM EDGE — Gold only (§ Command Dial: outputs leave from the bottom) ── */}

            {/* Sequence Out — GOLD, on the RIGHT EDGE, vertically centred.
                SIDE wires = "what comes next" = STORY ORDER (owner rule, t_b6b33bef).
                Sequence In lives on the LEFT edge; the gold wire runs straight across. */}
            <Handle
                type="source"
                position={Position.Right}
                id="sequence-out"
                title="Sequence Out — connect to next shot's Sequence In"
                style={{ top: '50%' }}
                className={`muybridge-rf-handle muybridge-rf-handle--output${ghostCls('sequence-out')}`}
            />

            {/* ── Hub handles — invisible anchors at bottom-center (cables drop from the dial) ── */}
            <Handle type="source" position={Position.Bottom} id="audio-out"
                style={{ bottom: 0, left: '50%', opacity: 0, width: 0, height: 0, pointerEvents: 'none' }} />
            {/* The ONE visible wire origin. It used to be invisible because the `+` button
                sat here and doubled as the drag affordance; the + moved to the top, so this
                dot has to carry it now. Blue = image, matching the frame ports it feeds. */}
            <Handle type="source" position={Position.Bottom} id="image-out"
                className="muybridge-card-imageout nodrag"
                title="Drag to wire this image into another node" />

            {/* Grab-frame strip */}
            {motionState.status === 'done' && motionState.videoUrl && videoDuration > 0 && (
                <div className="muybridge-grab-strip">
                    <div className="muybridge-grab-strip-row">
                        <input
                            type="range"
                            className="muybridge-grab-scrubber"
                            min={0}
                            max={videoDuration}
                            step={0.05}
                            value={grabTime}
                            onChange={(e) => setGrabTime(Number(e.target.value))}
                            title={`Scrub: ${grabTime.toFixed(1)}s`}
                        />
                        <span className="muybridge-grab-time">{grabTime.toFixed(1)}s</span>
                        <button
                            className={`muybridge-grab-btn${isGrabbing ? ' muybridge-grab-btn--busy' : ''}`}
                            onClick={handleGrab}
                            disabled={isGrabbing}
                            title="Grab this frame"
                        >
                            {isGrabbing ? '⏳' : '📌 Grab'}
                        </button>
                    </div>
                    {grabPreview && (
                        <CardMedia kind="image" src={grabPreview} alt="Grabbed" className="muybridge-grab-frame" mediaClassName="muybridge-grab-preview" />
                    )}
                </div>
            )}
        </StCard>
    );
}, (prev, next) => {
    const pd = prev.data as CardNodeData;
    const nd = next.data as CardNodeData;
    return (
        pd.shotIndex === nd.shotIndex &&
        pd.approvedImageUrl === nd.approvedImageUrl &&
        pd.motionState === nd.motionState &&
        pd.cssAspect === nd.cssAspect &&
        pd.transferMode === nd.transferMode &&
        pd.isTransferSource === nd.isTransferSource &&
        pd.isChainBroken === nd.isChainBroken &&
        pd.performanceVideo === nd.performanceVideo &&
        pd.isGeneratingPerfTransfer === nd.isGeneratingPerfTransfer &&
        pd.shotLabel === nd.shotLabel &&
        pd.shotCode === nd.shotCode &&
        pd.extractedFrames === nd.extractedFrames &&
        pd.grabbedFrame === nd.grabbedFrame &&
        pd.isEmpty === nd.isEmpty &&
        prev.selected === next.selected &&
        // WO-VIDEO-CARDS: clip cards have no motionState — their video lives on data.videoUrl
        (pd as { videoUrl?: string }).videoUrl === (nd as { videoUrl?: string }).videoUrl
    );
});

/* ── Empty Card (drop zone) ── */
function EmptyCardNode({ kind, onImportDrop }: { kind: string; onImportDrop?: (imageDataUrl: string, label?: string) => void }) {
    const [isDragOver, setIsDragOver] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);

    const handleFile = useCallback((file: File) => {
        if (!file.type.startsWith('image/')) return;
        const reader = new FileReader();
        reader.onload = () => {
            if (typeof reader.result === 'string') {
                onImportDrop?.(reader.result, file.name.replace(/\.[^.]+$/, ''));
            }
        };
        reader.readAsDataURL(file);
    }, [onImportDrop]);

    const handleDrop = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragOver(false);
        const file = e.dataTransfer.files?.[0];
        if (file) handleFile(file);
    }, [handleFile]);

    const handleDragOver = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragOver(true);
    }, []);

    return (
        <StCard
            kind={kind}
            className={`muybridge-card-empty ${isDragOver ? 'muybridge-card-empty--dragover' : ''}`}
            onDrop={handleDrop}
            onDragOver={handleDragOver}
            onDragLeave={() => setIsDragOver(false)}
            onClick={() => inputRef.current?.click()}
        >
            <span className="muybridge-card-empty__icon">📥</span>
            <span className="muybridge-card-empty__label">Drop image to import</span>
            <span className="muybridge-card-empty__hint">or click to browse</span>
            <input
                ref={inputRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }}
            />
        </StCard>
    );
}

/** LIGHT BOX (light-size round 2): a storyboard frame = header + the frame (its picture's W×H on the record by the shot
 *  row's image key — MuybridgeCard passes the same key — else its asked `cssAspect`); the empty import card = the shared
 *  width × `--card-h` (`.muybridge-card-empty`). A clip with a finished video grows a grab strip under the frame (its
 *  scrubber + the grabbed frame) → not a fixed box → measured fallback. */
export default withLightBox(MuybridgeCardNode, ({ data }) => {
    if (data.isEmpty) return { w: CARD_W, rows: 0, h: { css: 'var(--card-h, 158px)', px: h => h } };
    const ms = data.motionState as { status?: string; videoUrl?: string } | undefined;
    if ((ms?.status === 'done' && ms.videoUrl) || (!ms && dataStr(data.videoUrl))) return null;
    const rowId = dataStr(data.shotRowId);
    const key = rowId ? useProjectStore.getState().project?.shotRows.find(r => r.id === rowId)?.media?.imageRef : undefined;
    return { w: CARD_W, rows: HEAD_H, frame: { url: dataStr(data.approvedImageUrl), key: key || undefined, asked: askedAspect(dataStr(data.cssAspect)) } };
});

'use client';

import { finishMenu, clipFactsOf, type FinishMenu } from './ltx/finish-choices';
import { FinishRows, UpscaleRows, type RowLook } from './ltx/FinishUpscaleRows';
import { useOutputAspect } from '@/stores/output-aspect-store';
import { useCloseWhenCanvasHidden } from './ltx/CanvasHost';
import React from 'react';
import { createPortal } from 'react-dom';
import { IconlyHoverIcon } from '@/components/icons/IconlyHoverIcon';
import { ICONLY_PICKS } from '@/components/icons/iconly-picks-data';
import { CLIP_MENU_TOOLS, CLIP_TOOL_GROUPS, RUNS_BADGE, type ClipTool } from '@/lib/clip-tools';
import { notConnectedYet, addToolCardToClip, clipRowHint, clipRowFailed } from './ltx/StoryTownMenuItems';
import { useSegments } from '@/stores/segment-store';
import { announceMenuOpen, onOtherMenuOpen } from '@/lib/menu-bus';
import { FINISHING_CARDS, FINISHING_KINDS, type FinishingKind } from './finishing-cards';
import { GRADE_CARD } from './grade-card';
import { getMuybridgeReader, relinkShotClip, getClipKeyReader } from './ltx/muybridge-handle';
import { useToastStore } from '@/stores/toast-store';
import { shotName } from '@/lib/assistant-director/ad-plain-names';

/* One icon family app-wide: the licensed Iconly set (still at rest, plays once on hover). */
type IK = keyof typeof ICONLY_PICKS;
// MENU icons are STILL — never swap to the GIF (house rule); only page/toolbar icons animate.
const mi = (k: IK, key?: string) => <IconlyHoverIcon key={key} gif={ICONLY_PICKS[k].gif} png={ICONLY_PICKS[k].png} size={15} still />;

/* Change-this-clip tools, grouped; each group opens in place, one at a time (25 tools don't fit one list). */
const cardLook = (t: ClipTool): RowLook => ({
    item: (p) => (
        <button key={p.key} className="muybridge-context-menu__item" disabled={p.disabled} title={p.hint} onClick={() => { if (!p.disabled) p.onClick(); }}>
            {mi(t.icon as IK)} {p.label}
            {p.side && <span className="st-menu__badge">{p.side}</span>}
        </button>
    ),
    head: (text) => <div key={`h-${text}`} className="st-menu__note">{text.toUpperCase()}</div>,
    note: (text, key) => <div key={key ?? text} className="st-menu__note">{text}</div>,
});

function ClipToolGroups({ onPick, disabled, finish, segmentId, clipId, clip, aspect, onClose }: { onPick: (t: ClipTool) => void; disabled?: boolean;
    /** FINISH vs UPSCALE (owner GO 2026-12-08): this take's model's Finish… submenu; null = no Finish… row. */
    finish?: FinishMenu | null; segmentId: string; clipId?: string | null; clip?: { w?: number; h?: number; seconds?: number }; aspect: string; onClose: () => void }) {
    const tools = CLIP_MENU_TOOLS.filter(t => t.on === 'video' && (t.id !== 'make-it-4k' || !!finish));
    const groups = CLIP_TOOL_GROUPS.filter(g => tools.some(t => t.group === g));
    // Owner 2026-12-09: EVERY group starts CLOSED (same as the timeline clip menu).
    const [openGroup, setOpenGroup] = React.useState<string>('');
    return (
        <>
            {groups.map(g => {
                const rows = tools.filter(t => t.group === g);
                const isOpen = openGroup === g;
                return (
                    <div key={g} className="muybridge-context-menu__group">
                        <button type="button" className="st-menu__group" aria-expanded={isOpen}
                            onClick={(e) => { e.stopPropagation(); setOpenGroup(isOpen ? '' : g); }}>
                            <span>{g}</span><span className="st-menu__group-count">{rows.length}</span>
                        </button>
                        {isOpen && rows.flatMap(t => t.id === 'make-it-4k' && finish ? [<FinishRows key={t.id} menu={finish} segmentId={segmentId} disabled={disabled} close={onClose} look={cardLook(t)} hint={t.what} />]
                            : t.id === 'upscale' ? [<UpscaleRows key={t.id} clipId={clipId} clip={clip} aspect={aspect} disabled={disabled} close={onClose} look={cardLook(t)} hint={t.what} />]
                            : [
                            <button key={t.id} className="muybridge-context-menu__item" disabled={disabled || !t.wired}
                                title={disabled ? 'Make the shot first — these change a finished video' : clipRowHint(t)}
                                onClick={() => { if (disabled || !t.wired) return; try { onPick(t); } catch (e) { clipRowFailed(t.name, e instanceof Error ? e.message : String(e)); } }}>
                                {mi(t.icon as IK)} {t.name}
                                {RUNS_BADGE[t.runs] && <span className="st-menu__badge">{RUNS_BADGE[t.runs]}</span>}
                            </button>,
                        ])}
                    </div>
                );
            })}
        </>
    );
}

/* clip-relink (2026-11-10): "Give this shot a clip…" on a "not made" shot card. Opens in place to a short list of
   the open timeline's VIDEO clips (name + time, and which card holds each); a click calls `relinkShotClip` — the
   SAME function the AD's relinkShotClip tool calls. A refusal is a loud toast in plain words. A list, not "click a
   clip on the timeline": the timeline may be hidden or scrolled away, and a list names every candidate. */
function RelinkClipList({ segId, onDone }: { segId: string; onDone: () => void }) {
    const [open, setOpen] = React.useState(false);
    const rows = React.useMemo(() => {
        if (!open) return [];
        const snap = getMuybridgeReader()?.();
        if (!snap) return null;
        const segs = useSegments.getState().segments;
        return snap.clips.filter((c) => c.kind === 'video').map((c) => {
            const holder = segs.find((x) => x.clipId === c.id);
            return { id: c.id, name: c.name, time: `${c.start.toFixed(1)}–${c.end.toFixed(1)} s`, held: holder ? shotName(holder.id, segs) : null };
        });
    }, [open]);
    const toast = useToastStore.getState().showToast;
    return (
        <div className="muybridge-context-menu__group">
            <button type="button" className="muybridge-context-menu__item" aria-expanded={open}
                title="This shot lost its clip. Pick the video clip that is really this shot."
                onClick={(e) => { e.stopPropagation(); setOpen(!open); }}>
                {mi('link')} Give this shot a clip…
            </button>
            {open && rows === null && <div className="st-menu__note">Open the timeline first — the clips live there</div>}
            {open && rows && rows.length === 0 && <div className="st-menu__note">There are no video clips on the open timeline</div>}
            {open && rows?.map((r) => (
                <button key={r.id} type="button" className="muybridge-context-menu__item"
                    title={r.held ? `${r.held} holds this clip now — it is removed only if it is an empty duplicate` : 'No card holds this clip'}
                    onClick={() => {
                        const res = relinkShotClip(segId, r.id);
                        if (res.ok) toast(res.droppedId ? 'The shot has its clip back. The empty duplicate card was removed — the clip stayed. Ctrl+Z undoes it.' : 'The shot has its clip back. Ctrl+Z undoes it.', 'success');
                        else toast(res.error, 'error');
                        onDone();
                    }}>
                    {mi('film')} {r.name} · {r.time}{r.held && <span className="st-menu__badge">{r.held}</span>}
                </button>
            ))}
        </div>
    );
}

/* ─── Keep the menu inside the window ───
   Pure: where a w×h menu opened at the click (x, y) goes so it is fully on screen. Too low → it
   opens UPWARD from the click; too far right → it opens to the LEFT; still off → pinned to the
   edge. Taller than the window → capped (maxHeight) and it scrolls inside. */
const EDGE = 8;
export function fitMenuInWindow(x: number, y: number, w: number, h: number, vw: number, vh: number): { left: number; top: number; maxHeight?: number } {
    const capH = Math.max(0, vh - EDGE * 2);
    const hh = Math.min(h, capH);
    const left = x + w <= vw - EDGE ? x : Math.max(EDGE, Math.min(x - w, vw - EDGE - w));
    const top = y + hh <= vh - EDGE ? y : Math.max(EDGE, Math.min(y - hh, vh - EDGE - hh));
    return h > capH ? { left, top, maxHeight: capH } : { left, top };
}

/** Measures the menu after render (and again when it grows, e.g. a tool group opens) and places it with fitMenuInWindow. */
function useInWindow(x: number, y: number, key: string | undefined) {
    const ref = React.useRef<HTMLDivElement>(null);
    const [style, setStyle] = React.useState<React.CSSProperties>({ left: x, top: y });
    React.useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return;
        const fit = () => {
            const border = el.offsetHeight - el.clientHeight;
            const next = fitMenuInWindow(x, y, el.offsetWidth, el.scrollHeight + border, window.innerWidth, window.innerHeight);
            setStyle(s => (s.left === next.left && s.top === next.top && s.maxHeight === next.maxHeight ? s : next));
        };
        fit();
        if (typeof ResizeObserver === 'undefined') return;
        const ro = new ResizeObserver(fit);
        for (const c of Array.from(el.children)) ro.observe(c);   // children: the menu's own box is capped, its rows are not
        window.addEventListener('resize', fit);
        return () => { ro.disconnect(); window.removeEventListener('resize', fit); };
    }, [x, y, key]);
    return { ref, style };
}

/* ─── Context Menu Types ─── */
export interface ContextMenuState {
    x: number;
    y: number;
    flowX: number;
    flowY: number;
    // M3.2h: Node-specific context menu
    nodeId?: string;
    nodeType?: string;
    // Story Town: node carries a playable video/audio URL → show "Add to timeline".
    hasMedia?: boolean;
    // Phase 3: node ids selected at the instant the menu opened (read live from
    // the ReactFlow store so marquee selection — which lags React state — counts).
    selectedIds?: string[];
}

/* ─── Context Menu Component ─── */
export default function GraphContextMenu({ menu, onAddShot, onNewPicture, onNewBibleCard, onNewCoverageCard, onAddPrompt, onAddMerge, onAddMatte, onAddFinishing, onAddGrade, onAddSticky, onAddEmotion, onAddFx, onAddTransition, onDeleteNode, onDuplicateNode, onResetNode, onGroupSelected, onUngroup, onAddToTimeline, onExportFrame, onExportAudio, onSendToTimeline, segHasSound = false, selectedCount = 0, onClose }: {
    menu: ContextMenuState;
    onAddOutput: (flowX: number, flowY: number) => void;
    /** Shot card (segment) as a draft — the ONE way to make a shot (Output node merged into it, t_eb29cc5d) */
    onAddShot?: (flowX: number, flowY: number) => void;
    /** "New picture": the Image tool opened empty on Generate; the result lands at this spot (new-picture.ts). */
    onNewPicture?: (flowX: number, flowY: number) => void;
    /** "New character / location / prop": a Story Bible card at this spot that asks for the name, then makes a REAL Bible entry (bible-canvas.ts). */
    onNewBibleCard?: (kind: 'character' | 'location' | 'object', flowX: number, flowY: number) => void;
    onNewCoverageCard?: (flowX: number, flowY: number) => void;
    onAddPrompt: (flowX: number, flowY: number) => void;
    /** Merge tool card — compositing (TOOLS-B1 review fix, hole 2). */
    onAddMerge?: (flowX: number, flowY: number) => void;
    /** Matte ("Alpha Gen") tool card — alpha generation (TOOLS-B2). */
    onAddMatte?: (flowX: number, flowY: number) => void;
    /** TOOLS-B4: a finishing tool card (Refine Details / Upscale / Decompression). */
    onAddFinishing?: (kind: FinishingKind, flowX: number, flowY: number) => void;
    onAddGrade?: (flowX: number, flowY: number) => void;
    onAddSticky: (flowX: number, flowY: number) => void;
    onAddEmotion: (flowX: number, flowY: number) => void;
    onAddFx: (flowX: number, flowY: number) => void;
    onAddTransition: (flowX: number, flowY: number) => void;
    onAddReframe?: (flowX: number, flowY: number) => void;
    onDeleteNode?: (nodeId: string) => void;
    onDuplicateNode?: (nodeId: string) => void;
    onResetNode?: (nodeId: string) => void;
    onAddToTimeline?: (nodeId: string) => void;
    onGroupSelected?: () => void;
    onUngroup?: (groupId: string) => void;
    /** ONE ACTION, TWO DOORS (t_2f9dcdbe): "Export first/last frame" on a shot card's menu lands
     *  on the SAME door the AD's `exportShotFrame` tool calls — it saves the frame to the Bin and
     *  drops a picture card next to the video. `which` = 'first' | 'last'. */
    onExportFrame?: (nodeId: string, which: 'first' | 'last') => void;
    /** ONE ACTION, multiple doors (spec: sound-cards.md): "Export audio" on a shot card saves the
     *  shot's SOUND as a green sound card beside the video (putMediaToBin + MediaKey). */
    onExportAudio?: (nodeId: string) => void;
    /** ONE ACTION, three doors (t_ef5e877f): "Send to timeline" on a shot card turns that shot
     *  into a real timeline clip (mode 'end' — after the last V1 clip; nothing moves, nothing is
     *  covered). The SAME door the canvas toolbar's selection button and the AD's tool call
     *  (`getShotTimelineSender()` → `sendShotsToTimeline`), so the hand and the director can never
     *  disagree. One undo step. */
    onSendToTimeline?: (nodeId: string) => void;
    /** True when the shot has sound to export (it is linked to a music piece). */
    segHasSound?: boolean;
    selectedCount?: number;
    onClose: () => void;
}) {
    const canGroupSelection = !!onGroupSelected && selectedCount >= 2;
    const box = useInWindow(menu.x, menu.y, `${menu.nodeId ?? ''}|${menu.nodeType ?? ''}`);

    useCloseWhenCanvasHidden(true, onClose);   // Preview hides the canvas → the menu goes too
    // One-menu-at-a-time: tell everyone else to close; close if another opens.
    React.useEffect(() => {
        announceMenuOpen('canvas-context');
        return onOtherMenuOpen('canvas-context', onClose);
    }, [onClose]);

    // Dismiss on Escape, anywhere — backstop for the click-backdrop below.
    // Eat the Escape so it doesn't ALSO deselect clips / trigger other behaviour.
    React.useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [onClose]);

    // Full-viewport backdrop — ANY click (or right-click) outside the menu closes it.
    // Without this, right-clicking a node left the menu stuck (onPaneClick only fires
    // on the empty canvas, not over nodes).
    const backdrop = (
        <div
            className="muybridge-context-menu__backdrop"
            onClick={onClose}
            onContextMenu={(e) => { e.preventDefault(); onClose(); }}
        />
    );

    // M3.2h: Node-specific context menu
    if (menu.nodeId) {
        // Group node: special-case with Ungroup
        if (menu.nodeType === 'groupNode' && onUngroup) {
            return createPortal(
                <>
                    {backdrop}
                    <div className="muybridge-context-menu" ref={box.ref} style={box.style}>
                        <div className="muybridge-context-menu__title">Group</div>
                        <button className="muybridge-context-menu__item" onClick={() => { onUngroup(menu.nodeId!); onClose(); }}>
                            {mi('menuUngroup')} Ungroup
                        </button>
                    </div>
                </>,
                document.body,
            );
        }

        const isShotCard = menu.nodeId.startsWith('shot-');
        const isOutputNode = menu.nodeType === 'output';
        const isSegment = menu.nodeType === 'segmentNode';
        const isBible = menu.nodeType === 'bibleNode';
        const isCoverage = menu.nodeType === 'coverageNode';
        const segHasClip = isSegment && !!menu.hasMedia;

        return createPortal(
            <>
            {backdrop}
            <div className="muybridge-context-menu" ref={box.ref} style={box.style}>
                <div className="muybridge-context-menu__title">
                    {isOutputNode ? 'Output Node' : isSegment ? 'Shot' : isShotCard ? 'Picture' : isBible ? 'Story Bible card' : isCoverage ? 'Coverage & Blocking' : 'Node'}
                </div>

                {/* Story Town: Add to timeline — primary action on a finished clip; top of the menu */}
                {menu.hasMedia && onAddToTimeline && (
                    <>
                        <button className="muybridge-context-menu__item" onClick={() => { onAddToTimeline(menu.nodeId!); onClose(); }}>
                            {mi('menuAddTimeline')} Add to timeline
                        </button>
                        <div className="muybridge-context-menu__divider" />
                    </>
                )}

                {/* Group Selected — shown for ANY node type when 2+ nodes are selected */}
                {canGroupSelection && (
                    <>
                        <button className="muybridge-context-menu__item" onClick={() => { onGroupSelected!(); onClose(); }}>
                            {mi('menuGroup')} Group Selected ({selectedCount})
                        </button>
                        <div className="muybridge-context-menu__divider" />
                    </>
                )}

                {/* Job 4: a Coverage & Blocking card → its own "Attach to scene" picker (CoverageCardNode AttachStep) */}
                {isCoverage && (
                    <>
                        <button className="muybridge-context-menu__item" title="Move this blocking and its shots into a screenplay scene (Ctrl+Z undoes it)"
                            onClick={() => { window.dispatchEvent(new CustomEvent('storytown:coverage-attach', { detail: menu.nodeId })); onClose(); }}>
                            {mi('menuAddTimeline')} Attach to scene
                        </button>
                        <div className="muybridge-context-menu__divider" />
                    </>
                )}

                {/* Duplicate */}
                {onDuplicateNode && !isShotCard && (
                    <button className="muybridge-context-menu__item" onClick={() => { onDuplicateNode(menu.nodeId!); onClose(); }}>
                        {mi('menuDuplicate')} Duplicate
                    </button>
                )}

                {/* Reset — Output nodes only */}
                {isOutputNode && onResetNode && (
                    <button className="muybridge-context-menu__item" onClick={() => { onResetNode(menu.nodeId!); onClose(); }}>
                        {mi('menuReset')} Reset
                    </button>
                )}

                {/* Delete — NOT for shot cards */}
                {!isShotCard && onDeleteNode && (
                    <>
                        <div className="muybridge-context-menu__divider" />
                        <button className="muybridge-context-menu__item muybridge-context-menu__item--danger" onClick={() => { onDeleteNode(menu.nodeId!); onClose(); }}
                            title={isBible ? 'Takes the card off the canvas. The Story Bible keeps the entry (delete it on the Bible page).' : isCoverage ? 'Takes the card off the canvas. The blocking is kept.' : undefined}>
                            {mi('menuDelete')} {isBible || isCoverage ? 'Remove from canvas' : 'Delete'}
                        </button>
                    </>
                )}

                {/* Shot card: minimal menu */}
                {isShotCard && (
                    <div className="muybridge-context-menu__hint">
                        Shot cards are managed from the storyboard
                    </div>
                )}

                {/* A made shot (segment card with a clip): the SAME change-this-clip tools as the
                    timeline clip's right-click — one list (src/lib/clip-tools.ts), one look. */}
                {isSegment && (
                    <>
                        <div className="muybridge-context-menu__divider" />
                        {/* SEND TO TIMELINE (t_ef5e877f): turn this shot into a real clip at the END
                            of the cut (mode 'end' — nothing moves, nothing is covered, one undo
                            step). A storyboard shot with no media is refused LOUDLY by the door
                            itself (a toast naming the shot) — never a silent no-op. The SAME door
                            the canvas toolbar's selection button and the AD's tool call. */}
                        {onSendToTimeline && (
                            <button className="muybridge-context-menu__item"
                                title="Put this shot on the timeline, after the last clip. One undo step."
                                onClick={() => { onSendToTimeline(menu.nodeId!); onClose(); }}>
                                {mi('menuAddTimeline')} Send to timeline
                            </button>
                        )}
                        {/* EXPORT A FRAME (t_2f9dcdbe): the CHAIN is gone — to build on a frame you
                            EXPORT it. Saves the shot's own frame to the Bin at full resolution and
                            drops a picture card next to the video. The SAME door the AD calls. */}
                        {onExportFrame && (
                            <>
                                <button className="muybridge-context-menu__item" disabled={!segHasClip}
                                    title={segHasClip ? 'Save this shot’s FIRST frame as a picture card, next to the video' : 'Make the shot first — then a frame can be exported'}
                                    onClick={() => { if (segHasClip) { onExportFrame(menu.nodeId!, 'first'); onClose(); } }}>
                                    {mi('saveFrame')} Export first frame
                                </button>
                                <button className="muybridge-context-menu__item" disabled={!segHasClip}
                                    title={segHasClip ? 'Save this shot’s LAST frame as a picture card, next to the video' : 'Make the shot first — then a frame can be exported'}
                                    onClick={() => { if (segHasClip) { onExportFrame(menu.nodeId!, 'last'); onClose(); } }}>
                                    {mi('saveFrame')} Export last frame
                                </button>
                            </>
                        )}
                        {/* EXPORT AUDIO (spec: sound-cards.md): the shot's sound becomes a green sound
                            card beside the video — same media (putMediaToBin + MediaKey), ready to wire
                            into another shot. Only on a shot that HAS sound (its linked music piece). */}
                        {onExportAudio && (
                            <button className="muybridge-context-menu__item" disabled={!segHasSound}
                                title={segHasSound ? 'Save this shot’s sound as a green sound card, next to the video' : 'This shot has no sound linked — link a music piece first'}
                                onClick={() => { if (segHasSound) { onExportAudio(menu.nodeId!); onClose(); } }}>
                                {mi('tosound')} Export audio
                            </button>
                        )}
                        {/* clip-relink: an EMPTY ("not made") shot card can be given back the clip it lost */}
                        {!useSegments.getState().segments.find(s => s.id === (menu.nodeId ?? '').replace(/^segment-/, ''))?.clipId && (
                            <RelinkClipList segId={(menu.nodeId ?? '').replace(/^segment-/, '')} onDone={onClose} />
                        )}
                        {(onExportFrame || onExportAudio) && <div className="muybridge-context-menu__divider" />}
                        {!segHasClip && <div className="st-menu__note">Make the shot first — then these change it</div>}
                        {(() => { const sId = (menu.nodeId ?? '').replace(/^segment-/, ''); const sg = useSegments.getState().segments.find(s => s.id === sId);
                            const rec = sg?.clipId ? getClipKeyReader()?.(sg.clipId) : undefined;
                            const take = rec?.takes?.find(t => t.active);
                            const clip = clipFactsOf(take, sg?.duration); // SOURCE-SIZE TRUTH: the shown take's measured pixels
                            const aspect = sg?.aspect || useOutputAspect.getState().aspect || '16:9';
                            return <ClipToolGroups disabled={!segHasClip} segmentId={sId} clipId={sg?.clipId} clip={clip} aspect={aspect} onClose={onClose}
                            finish={sg?.clipId && sg.status === 'done' ? finishMenu({ pick: sg.modelPick, takeSettings: take?.settings, aspect, clip }) : null}
                            onPick={(t) => {
                            onClose();
                            if (t.id === 'new-take') { window.dispatchEvent(new CustomEvent('storytown:segment-new-take', { detail: { nodeId: menu.nodeId } })); return; }
                            // M-TOOLS-WIRE: tool cards and Make it 4K work from the shot card too (same doors as the timeline).
                            const segId = (menu.nodeId ?? '').replace(/^segment-/, '');
                            if (addToolCardToClip(t, useSegments.getState().segments.find(s => s.id === segId)?.clipId)) return;
                            notConnectedYet(t);
                        }} />; })()}
                    </>
                )}
            </div>
            </>,
            document.body,
        );
    }

    // Default: Add-Node menu — grouped by what the node DOES, not by when it was built.
    /* 2026-10-17 (the owner: "I'm confused how my own app works"): three kinds of things on the canvas —
       PICTURES (imported / storyboard), SHOTS, and DIRECTION that feeds shots. Crop + Variation cards are gone:
       the Image editor does both (right-click a picture → Edit picture…). Each row says what it is for. */
    type Row = [React.ReactNode, string, string, () => void];
    const addGroups: Array<[string, Row[]]> = [
        ['Make', [
            ...(onNewPicture ? [[mi('generate', 'np'), 'New picture', 'Make a picture from words (the Image tool\'s Generate). It lands here as a card and in the Bin.', () => onNewPicture(menu.flowX, menu.flowY)] as Row] : []),
            ...(onAddShot ? [[mi('menuShot', 'sh'), 'Shot', 'One clip on the timeline. Wire a picture into first / last.', () => onAddShot(menu.flowX, menu.flowY)] as Row] : []),
            // Output removed from Add-node (2026-10-18, the owner's final design): LTX's "second step"
            // is now the take's own "Make it 4K" button (Properties + right-click), not a separate node.
            // Existing Output nodes in old projects are left alone — only new Add-node no longer offers one.
        ]],
        ...(onNewBibleCard ? [['Story Bible', [
            [mi('characters', 'bc'), 'New character', 'A new person in the Story Bible — name it on the card. The same entry shows on the Bible page.', () => onNewBibleCard('character', menu.flowX, menu.flowY)] as Row,
            [mi('locations', 'bl'), 'New location', 'A new place in the Story Bible — name it on the card.', () => onNewBibleCard('location', menu.flowX, menu.flowY)] as Row,
            [mi('props', 'bp'), 'New prop', 'A new story prop in the Story Bible — name it on the card.', () => onNewBibleCard('object', menu.flowX, menu.flowY)] as Row,
            ...(onNewCoverageCard ? [[mi('blocking', 'cb'), 'Coverage & Blocking', 'Place the people and the cameras in a location before you make a picture.', () => onNewCoverageCard(menu.flowX, menu.flowY)] as Row] : []),
        ]] as [string, Row[]]] : []),
        ['Direction — wire into a shot', [
            [mi('menuPrompt', 'p'), 'Prompt', 'Words shared by many shots (weather, style, mood). Edit once, every wired shot follows.', () => onAddPrompt(menu.flowX, menu.flowY)],
            [mi('menuEmotion', 'e'), 'Emotion', 'Pick a feeling + strength; it writes the acting note for the shot.', () => onAddEmotion(menu.flowX, menu.flowY)],
            [mi('menuFx', 'f'), 'FX', 'A visual look for the shot: grain, fog, lens, light.', () => onAddFx(menu.flowX, menu.flowY)],
        ]],
        ['Between shots', [
            [mi('menuTransition', 't'), 'Transition', 'How one shot hands over to the next (cut, dissolve…).', () => onAddTransition(menu.flowX, menu.flowY)],
        ]],
        ...(onAddMerge ? [['Tools', [
            [mi('merge', 'mg'), 'Merge', 'Composite two clips (Foreground over Background, optional Matte).', () => onAddMerge(menu.flowX, menu.flowY)] as Row,
            ...(onAddMatte ? [[mi('merge', 'mt'), 'Matte', 'Make an alpha matte from a clip — wire its result into Merge\'s Matte port.', () => onAddMatte(menu.flowX, menu.flowY)] as Row] : []),
            // TOOLS-B4: Refine Details / Upscale / Decompression — names + lines from FINISHING_CARDS.
            ...(onAddFinishing ? FINISHING_KINDS.map(k => [mi('merge', `fin-${k}`), FINISHING_CARDS[k].name, FINISHING_CARDS[k].blurb, () => onAddFinishing(k, menu.flowX, menu.flowY)] as Row) : []),
            // TOOLS-B7: Grade (Exact in the browser + AI looks).
            ...(onAddGrade ? [[mi('merge', 'grade'), GRADE_CARD.name, GRADE_CARD.blurb, () => onAddGrade(menu.flowX, menu.flowY)] as Row] : []),
        ]] as [string, Row[]]] : []),
        ['Organize', [
            ...(canGroupSelection ? [[mi('menuGroup', 'gs'), `Group Selected (${selectedCount})`, 'Box the selected cards together.', () => onGroupSelected!()] as Row] : []),
            [mi('menuSticky', 's'), 'Sticky Note', 'A note to yourself. Never sent to the AI.', () => onAddSticky(menu.flowX, menu.flowY)],
        ]],
    ];

    return createPortal(
        <>
        {backdrop}
        <div className="muybridge-context-menu" ref={box.ref} style={box.style}>
            <div className="muybridge-context-menu__title">Add Node</div>
            {addGroups.map(([group, items]) => (
                <div key={group} className="muybridge-context-menu__group">
                    <div className="muybridge-context-menu__header">{group}</div>
                    {items.map(([icon, label, what, run]) => (
                        <button key={label} className="muybridge-context-menu__item" title={what} onClick={() => { run(); onClose(); }}>
                            {icon} {label}
                        </button>
                    ))}
                </div>
            ))}
            {/* SFX / Music / Voice are bottom-bar tools now (sound tracks); no greyed "soon" rows here. */}
        </div>
        </>,
        document.body,
    );
}

/* ═══════════════════════════════════════════════════════════════
   BinContextMenu — Finder-style right-click context menu for Bin assets.

   Phase 7b: Modeled after GalleryContextMenu in ProjectGallery.tsx.

   Menu items:
   - Quick Look       (spacebar-style preview)
   - Send to Canvas   (promotes asset to timeline)
   - Download         (save asset locally)
   - Get Info         (metadata panel)
   - ─────────────── (separator)
   - Move to…         (folder picker — existing behavior, preserved)
   - ─────────────── (separator)
   - Delete           (danger zone — remove from bin)
   ═══════════════════════════════════════════════════════════════ */

'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { BinAsset, BinFolder } from '@/lib/schema';
import { binAssetKind } from '@/lib/bin-store';
import { getCachedMimeType } from '@/lib/media-url-cache';
import { useTimelineSinkStore } from './ltx/timeline-sink';
import { announceMenuOpen, onOtherMenuOpen } from '@/lib/menu-bus';
import { useSegments } from '@/stores/segment-store';
import { shotName } from '@/lib/assistant-director/ad-plain-names';
import { appToast } from '@/hooks/use-app-toast';
import { Rotate3d } from 'lucide-react';
import { useNavigation } from '@/hooks/use-navigation';
import { showBinSetInBible } from './use-bin-item-actions';
import { iconly } from '@/components/icons/iconly-component';
import { REUSE_LABEL, REUSE_HINT } from './ltx/take-reuse';
const ReuseIcon = iconly('refresh');

/** rehearsal 4: the Bin's "Send to shot…" — the SAME function as the AD's sendToolCardToTimeline({binAssetId, shotId}). */
async function sendToShot(asset: BinAsset, shotId: string): Promise<void> {
    const { sendBinResultToShot, liveSendBinResultDeps } = await import('./ltx/send-result-to-shot');
    const r = await sendBinResultToShot(asset.id, await liveSendBinResultDeps(), shotId);
    const shot = shotName(r.ok ? r.segmentId : shotId, useSegments.getState().segments);
    if (r.ok === false) appToast.error("Couldn't send it to the shot", r.error, 'Bin');
    else appToast.success(`Sent to ${shot} as a new version (checked: the shot has it).`);
}

/* ─── Icons (inline SVGs matching the Gallery aesthetic) ─── */

const sz = { width: 12, height: 12, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };

const EyeIcon = () => <svg {...sz}><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></svg>;
const CanvasIcon = () => <svg {...sz}><rect x="3" y="3" width="18" height="18" rx="2" /><line x1="3" y1="9" x2="21" y2="9" /><line x1="9" y1="21" x2="9" y2="9" /></svg>;
const DownloadIcon = () => <svg {...sz}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>;
const InfoIcon = () => <svg {...sz}><circle cx="12" cy="12" r="10" /><line x1="12" y1="16" x2="12" y2="12" /><line x1="12" y1="8" x2="12.01" y2="8" /></svg>;
const FolderIcon = () => <svg {...sz}><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" /></svg>;
const TrashIcon = () => <svg {...sz}><polyline points="3 6 5 6 21 6" /><path d="M19 6l-2 14H7L5 6" /><path d="M10 11v6" /><path d="M14 11v6" /><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" /></svg>;
const TimelineIcon = () => <svg {...sz}><rect x="2" y="7" width="20" height="5" rx="1" /><rect x="2" y="15" width="13" height="4" rx="1" /><line x1="7" y1="3" x2="7" y2="21" /></svg>;
const PencilIcon = () => <svg {...sz}><path d="M17 3a2.83 2.83 0 0 1 4 4L7.5 20.5 2 22l1.5-5.5Z" /><path d="m15 5 4 4" /></svg>;
const RenameIcon = () => <svg {...sz}><path d="M4 7V4h16v3" /><line x1="12" y1="4" x2="12" y2="20" /><line x1="9" y1="20" x2="15" y2="20" /></svg>;

/** bin-3d-sets: "Show in Story Bible" — its own small item so only a 3D set's menu needs the page router. */
function ShowInBibleItem({ asset, onClose }: { asset: BinAsset; onClose: () => void }) {
    const { navigateTo } = useNavigation();
    return (
        <button className="bin-ctx-menu__item" onClick={() => { showBinSetInBible(asset, () => navigateTo('story-bible')); onClose(); }}>
            <EyeIcon /> Show in Story Bible
        </button>
    );
}

export interface BinContextMenuProps {
    x: number;
    y: number;
    /** null = the empty-grid menu: only "New picture". */
    asset: BinAsset | null;
    /** "New picture": the Image tool opened empty on Generate (NewPictureTool → landNewPicture). */
    onNewPicture?: () => void;
    /** Resolved blob URL for this asset */
    resolvedUrl?: string;
    onClose: () => void;
    onQuickLook: (asset: BinAsset) => void;
    onSendToCanvas: (asset: BinAsset) => void;
    onDownload: (asset: BinAsset) => void;
    onGetInfo: (asset: BinAsset) => void;
    onDelete: (asset: BinAsset) => void;
    /** Rename this item — the drawer starts the inline name box (→ bin-store renameBinAsset). */
    onRename?: (asset: BinAsset) => void;
    /** Opens the unified ImageEditor for this asset (DIRECTIVE_UNIFY_IMAGE_EDITOR Lane B) */
    onEdit?: (asset: BinAsset) => void;
    /** Story Town: drop this clip on the LTX timeline (only shown while an editor is mounted) */
    onAddToTimeline?: (asset: BinAsset) => void;
    /** bin-3d-sets: a 3D set card — "Open the set" (openLocationSetViewer, the AD's openLocationSet door). */
    onOpenSet?: (asset: BinAsset) => void;
    /** Folder list for "Move to…" sub-menu */
    folders: BinFolder[];
    onMoveToFolder: (assetId: string, folderId: string | undefined) => void;
}

export default function BinContextMenu({
    x, y, asset, resolvedUrl,
    onClose, onQuickLook, onSendToCanvas, onDownload, onGetInfo, onDelete, onRename, onEdit, onAddToTimeline,
    folders, onMoveToFolder, onNewPicture, onOpenSet,
}: BinContextMenuProps) {
    const ref = useRef<HTMLDivElement>(null);

    // Close on click outside + ESC
    useEffect(() => {
        const clickHandler = (e: MouseEvent) => {
            if (ref.current && !ref.current.contains(e.target as globalThis.Node)) onClose();
        };
        const escHandler = (e: KeyboardEvent) => {
            if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
        };
        // Small delay to avoid the triggering right-click from immediately closing
        setTimeout(() => document.addEventListener('mousedown', clickHandler), 10);
        document.addEventListener('keydown', escHandler, true);
        return () => {
            document.removeEventListener('mousedown', clickHandler);
            document.removeEventListener('keydown', escHandler, true);
        };
    }, [onClose]);

    // One-menu-at-a-time: tell everyone else to close; close if another opens.
    useEffect(() => {
        announceMenuOpen('bin-asset');
        return onOtherMenuOpen('bin-asset', onClose);
    }, [onClose]);

    // Clamp position using the menu's ACTUAL measured size (a fixed-height guess
    // let the menu spill off-screen near the right/bottom edge — which read as
    // "the menu isn't firing"). Measure before paint, flip in if it overflows.
    const [pos, setPos] = useState<{ left: number; top: number }>({ left: x, top: y });
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return;
        const m = 8; // viewport margin
        const { width, height } = el.getBoundingClientRect();
        let left = x, top = y;
        if (left + width > window.innerWidth - m) left = window.innerWidth - width - m;
        if (top + height > window.innerHeight - m) top = window.innerHeight - height - m;
        setPos({ left: Math.max(m, left), top: Math.max(m, top) });
    }, [x, y]);
    const menuStyle: React.CSSProperties = { top: pos.top, left: pos.left };

    // Empty-grid right-click: start a picture from nothing.
    if (!asset) {
        const empty = (
            <div ref={ref} className="bin-ctx-menu" style={menuStyle}>
                {onNewPicture && (
                    <button className="bin-ctx-menu__item" onClick={() => { onNewPicture(); onClose(); }}>
                        <PencilIcon /> New picture
                    </button>
                )}
            </div>
        );
        return typeof document !== 'undefined' ? createPortal(empty, document.body) : null;
    }

    const sendShots = useSegments.getState().segments.filter((sg) => !!sg.clipId).map((sg) => ({ id: sg.id, name: shotName(sg.id, useSegments.getState().segments) }));
    // bin-3d-sets: a 3D set is not a loose picture — no Quick Look / Edit / Send to Canvas; its own Open + Download files.
    const isSet = asset.type === 'set3d';
    const hasMedia = !isSet && !!(resolvedUrl || asset.mediaKey);
    // bin-labels: the FILE's kind (binAssetKind) — never the type or the key prefix (an Upscale MP4 is a clip).
    const fileKind = binAssetKind(asset, getCachedMimeType);
    const isImage = !isSet && fileKind === 'still';
    // Only playable media, and only while an LTX timeline is actually mounted.
    const canTimeline = !!onAddToTimeline && fileKind !== 'still'
        && useTimelineSinkStore.getState().addToTimeline != null;

    // Portal to <body> so the menu escapes the Bin drawer's CSS transform — a
    // position:fixed child of a transformed ancestor is offset by it, which threw
    // the menu far off-screen (it "didn't fire"). At body level, fixed = viewport.
    const menu = (
        <div ref={ref} className="bin-ctx-menu" style={menuStyle}>
            {isSet && onOpenSet && (
                <button className="bin-ctx-menu__item" onClick={() => { onOpenSet(asset); onClose(); }}>
                    <Rotate3d size={12} aria-hidden /> Open the set
                </button>
            )}
            {isSet && (
                <button className="bin-ctx-menu__item" onClick={() => { onDownload(asset); onClose(); }}>
                    <DownloadIcon /> Download files
                </button>
            )}
            {isSet && <ShowInBibleItem asset={asset} onClose={onClose} />}

            {/* Quick Look */}
            {hasMedia && (
                <button className="bin-ctx-menu__item" onClick={() => { onQuickLook(asset); onClose(); }}>
                    <EyeIcon /> Quick Look
                </button>
            )}

            {/* Add to Timeline — clips & audio only, mirrors the canvas node menu */}
            {canTimeline && (
                <button className="bin-ctx-menu__item" onClick={() => { onAddToTimeline!(asset); onClose(); }}>
                    <TimelineIcon /> Add to Timeline
                </button>
            )}

            {/* Edit (opens unified ImageEditor — DIRECTIVE_UNIFY_IMAGE_EDITOR Lane B) */}
            {isImage && resolvedUrl && onEdit && (
                <button className="bin-ctx-menu__item" onClick={() => { onEdit(asset); onClose(); }}>
                    <PencilIcon /> Edit
                </button>
            )}

            {/* Send to Canvas (images only) */}
            {isImage && resolvedUrl && (
                <button className="bin-ctx-menu__item" onClick={() => { onSendToCanvas(asset); onClose(); }}>
                    <CanvasIcon /> Send to Canvas
                </button>
            )}

            {/* Download */}
            {!isSet && resolvedUrl && (
                <button className="bin-ctx-menu__item" onClick={() => { onDownload(asset); onClose(); }}>
                    <DownloadIcon /> Download
                </button>
            )}

            {/* Rename — same door as double-clicking the card name */}
            {onRename && (
                <button className="bin-ctx-menu__item" onClick={() => { onRename(asset); onClose(); }}>
                    <RenameIcon /> Rename
                </button>
            )}

            {/* take-reuse (owner GO 2026-12-11): a video's recipe back on its card / shot — THE take-reuse `reuseTake`
                (the clip menu's take row + the AD's reuseTakeRecipe call the same). Nothing runs. */}
            {fileKind === 'video' && (
                <button className="bin-ctx-menu__item" title={REUSE_HINT} data-bin-reuse=""
                    onClick={() => { onClose(); void import('./ltx/StoryTownMenuItems').then(m => m.reuseTakeClicked({ key: asset.mediaKey })); }}>
                    <ReuseIcon className="h-3 w-3" /> {REUSE_LABEL.replace(/^↺ /, '')}
                </button>
            )}

            {/* Get Info */}
            <button className="bin-ctx-menu__item" onClick={() => { onGetInfo(asset); onClose(); }}>
                <InfoIcon /> Get Info
            </button>

            {/* rehearsal 4: Send to shot… — a clip as a NEW version of the shot the director picks (the AD's
                sendToolCardToTimeline({binAssetId, shotId}) = the SAME sendBinResultToShot). Video only. */}
            {fileKind === 'video' && sendShots.length > 0 && (<>
                <div className="bin-ctx-menu__sep" />
                <div className="bin-ctx-menu__section-label">Send to shot…</div>
                {sendShots.map((sh) => (
                    <button key={sh.id} className="bin-ctx-menu__item bin-ctx-menu__item--indent" onClick={() => { void sendToShot(asset, sh.id); onClose(); }}>
                        <TimelineIcon /> {sh.name}
                    </button>
                ))}
            </>)}

            <div className="bin-ctx-menu__sep" />

            {/* Move to… folder picker */}
            <div className="bin-ctx-menu__section-label">Move to…</div>
            <button
                className={`bin-ctx-menu__item bin-ctx-menu__item--indent ${!asset.folderId ? 'bin-ctx-menu__item--current' : ''}`}
                onClick={() => { onMoveToFolder(asset.id, undefined); onClose(); }}
            >
                <CanvasIcon /> Root
                {!asset.folderId && <span className="bin-ctx-menu__check">✓</span>}
            </button>
            {folders.map(f => (
                <button
                    key={f.id}
                    className={`bin-ctx-menu__item bin-ctx-menu__item--indent ${asset.folderId === f.id ? 'bin-ctx-menu__item--current' : ''}`}
                    onClick={() => { onMoveToFolder(asset.id, f.id); onClose(); }}
                >
                    <FolderIcon /> {f.label}
                    {asset.folderId === f.id && <span className="bin-ctx-menu__check">✓</span>}
                </button>
            ))}

            <div className="bin-ctx-menu__sep" />

            {/* Remove from Bin — drops the index entry only; never deletes the shared blob (SPEC §9b safety) */}
            <button className="bin-ctx-menu__item bin-ctx-menu__item--danger" onClick={() => { onDelete(asset); onClose(); }}>
                <TrashIcon /> {isSet ? 'Remove 3D set…' : 'Remove from Bin'}
            </button>
        </div>
    );
    return typeof document !== 'undefined' ? createPortal(menu, document.body) : null;
}

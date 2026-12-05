/* ═══════════════════════════════════════════════════════════════
   BinInfoPanel — "Get Info" metadata panel for Bin assets.

   Phase 7b: Modeled after GalleryInfoPanel in ProjectGallery.tsx.
   Portal-mounted to document.body.

   Shows: name, type, mediaKey, folder, createdAt, preview thumbnail.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import ReactDOM from 'react-dom';
import type { BinAsset } from '@/lib/schema';
import { useEffect, useState } from 'react';
import { getCachedMimeType } from '@/lib/media-url-cache';
import { useProjectStore } from '@/stores/project-store';
import { formatMB, set3dPartsOf, setPartOf, SET_PART_WORDS } from '@/lib/bin-set3d';
import { set3dEngineWord } from './BinAssetCard';

/** bin-3d-sets: a 3D set's files (same build) with their real sizes, read from the media vault. */
function Set3dParts({ asset }: { asset: BinAsset }) {
    const parts = useProjectStore((s) => s.project?.binAssets ?? []);
    const list = set3dPartsOf(parts, asset);
    const sig = list.map((p) => p.mediaKey).join('|');
    const [sizes, setSizes] = useState<Record<string, number | null>>({});
    useEffect(() => {
        let live = true;
        void import('@/lib/media-store').then(async ({ getMedia }) => {
            const out: Record<string, number | null> = {};
            for (const k of sig.split('|').filter(Boolean)) out[k] = (await getMedia(k).catch(() => null))?.size ?? null;
            if (live) setSizes(out);
        });
        return () => { live = false; };
    }, [sig]);
    return (
        <ul className="bin-info-panel__parts">
            {list.map((p) => (
                <li key={p.id}>{SET_PART_WORDS[setPartOf(p.mediaKey)!]} — {sizes[p.mediaKey] == null ? (p.mediaKey in sizes ? 'missing from the media vault' : '…') : formatMB(sizes[p.mediaKey]!)}</li>
            ))}
        </ul>
    );
}

/* ─── Type display labels ─── */
const TYPE_LABELS: Record<string, string> = {
    shot: 'Shot', angle: 'Angle', pov: 'POV', expand: 'Expand',
    upscale: 'Upscale', edit: 'Edit', reframe: 'Canvas tool', gen: 'Generation',  // 'reframe' = ANY canvas tool card's result, not a crop
    transition: 'Transition', audio: 'Audio', bible: 'Bible', import: 'Import', set3d: '3D set (360° + walk-in)',
};

export interface BinInfoPanelProps {
    asset: BinAsset;
    resolvedUrl?: string;
    folderLabel?: string;
    onClose: () => void;
}

export default function BinInfoPanel({ asset, resolvedUrl, folderLabel, onClose }: BinInfoPanelProps) {
    const createdDate = asset.createdAt
        ? new Date(asset.createdAt).toLocaleString()
        : '—';

    return ReactDOM.createPortal(
        <div className="bin-info-overlay" onClick={onClose}>
            <div className="bin-info-panel" onClick={(e) => e.stopPropagation()}>
                <div className="bin-info-panel__header">
                    <span className="bin-info-panel__title">Get Info</span>
                    <button className="bin-info-panel__close" onClick={onClose}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                            <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                        </svg>
                    </button>
                </div>

                <table className="bin-info-panel__table">
                    <tbody>
                        <tr><td>Name</td><td>{asset.label || '—'}</td></tr>
                        <tr><td>Type</td><td>{TYPE_LABELS[asset.type] || asset.type}</td></tr>
                        <tr><td>Media Key</td><td className="bin-info-panel__mono">{asset.mediaKey}</td></tr>
                        {asset.type === 'set3d' && <tr><td>Engine</td><td>{set3dEngineWord(useProjectStore.getState().project?.bibleEntities.find((e) => e.id === asset.entityId)?.set3d?.model) || '—'}</td></tr>}
                        {asset.type === 'set3d' && <tr><td>Files</td><td><Set3dParts asset={asset} /></td></tr>}
                        {folderLabel && <tr><td>Folder</td><td>{folderLabel}</td></tr>}
                        <tr><td>Created</td><td>{createdDate}</td></tr>
                        {asset.lineage?.sourceAssetId && (
                            <tr><td>Parent</td><td className="bin-info-panel__mono">{asset.lineage.sourceAssetId}</td></tr>
                        )}
                        {asset.lineage?.modifier && (
                            <tr><td>Modifier</td><td>{asset.lineage.modifier}</td></tr>
                        )}
                    </tbody>
                </table>

                {/* Preview thumbnail */}
                {resolvedUrl && asset.type !== 'audio' && (
                    <div className="bin-info-panel__preview">
                        {/* resolvedUrl is now usually a poster THUMB (JPEG), even for clips —
                            render as <img>; only a raw clip URL still mounts a <video>. */}
                        {asset.type === 'transition' && !(getCachedMimeType(`thumb:${asset.mediaKey}`) || '').startsWith('image/') ? (
                            <video src={resolvedUrl} muted playsInline loop autoPlay className="bin-info-panel__preview-media" />
                        ) : (
                            <img src={resolvedUrl} alt={asset.label || ''} className="bin-info-panel__preview-media" />
                        )}
                    </div>
                )}
            </div>
        </div>,
        document.body
    );
}

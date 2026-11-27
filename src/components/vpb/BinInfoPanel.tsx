/* ═══════════════════════════════════════════════════════════════
   BinInfoPanel — "Get Info" metadata panel for Bin assets.

   Phase 7b: Modeled after GalleryInfoPanel in ProjectGallery.tsx.
   Portal-mounted to document.body.

   Shows: name, type, mediaKey, folder, createdAt, preview thumbnail.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import ReactDOM from 'react-dom';
import type { BinAsset } from '@/lib/schema';
import { getCachedMimeType } from '@/lib/media-url-cache';

/* ─── Type display labels ─── */
const TYPE_LABELS: Record<string, string> = {
    shot: 'Shot', angle: 'Angle', pov: 'POV', expand: 'Expand',
    upscale: 'Upscale', edit: 'Edit', reframe: 'Canvas tool', gen: 'Generation',  // 'reframe' = ANY canvas tool card's result, not a crop
    transition: 'Transition', audio: 'Audio', bible: 'Bible', import: 'Import',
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

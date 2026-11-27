'use client';

import { createPortal } from 'react-dom';

interface VpbLightboxProps {
    lightboxUrl: string;
    conceptTitle: string;
    shotIndex: number;
    onClose: () => void;
    onDownload: (dataUrl: string, filename: string) => void;
}

export default function VpbLightbox({ lightboxUrl, conceptTitle, shotIndex, onClose, onDownload }: VpbLightboxProps) {
    // Use a portal so the lightbox renders at <body> level,
    // escaping any parent CSS transforms (carousel) that break position:fixed.
    return createPortal(
        <div
            className="vpb-lightbox-overlay"
            onClick={onClose}
            onKeyDown={(e) => e.key === 'Escape' && onClose()}
            role="dialog"
            tabIndex={0}
        >
            <img
                src={lightboxUrl}
                alt="Full size preview"
                className="vpb-lightbox-image"
                onClick={(e) => e.stopPropagation()}
            />
            <button className="vpb-lightbox-close" onClick={onClose}>✕</button>
            <button
                className="vpb-lightbox-download"
                onClick={(e) => {
                    e.stopPropagation();
                    const slug = conceptTitle.replace(/\s+/g, '_').toLowerCase();
                    const ext = lightboxUrl.includes('image/png') ? 'png' : 'jpg';
                    onDownload(lightboxUrl, `${slug}_shot_${shotIndex + 1}.${ext}`);
                }}
            >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
                Download
            </button>
        </div>,
        document.body
    );
}

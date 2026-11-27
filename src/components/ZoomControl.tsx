'use client';

import { IconlyHoverIcon } from '@/components/icons/IconlyHoverIcon';
import { ICONLY_PICKS } from '@/components/icons/iconly-picks-data';

interface ZoomControlProps {
    /** Current zoom level index (0-based) */
    level: number;
    /** Callback when zoom changes */
    onChange: (newLevel: number) => void;
    /** Minimum level index (default 0) */
    min?: number;
    /** Maximum level index (default 4) */
    max?: number;
    /** Labels for each zoom level */
    labels?: string[];
    /** Optional className for the container */
    className?: string;
}

/* Same magnifier pair as the timeline zoom (Iconly, hover-to-play). No % number — the owner
   2026-10-17: "we don't need to see that number"; the level stays in the hover label. */
const ZoomOutIcon = () => <IconlyHoverIcon gif={ICONLY_PICKS.zoomOut.gif} png={ICONLY_PICKS.zoomOut.png} size={15} />;
const ZoomInIcon = () => <IconlyHoverIcon gif={ICONLY_PICKS.zoomIn.gif} png={ICONLY_PICKS.zoomIn.png} size={15} />;

const DEFAULT_LABELS = ['50%', '75%', '100%', '125%', '150%'];

/**
 * Reusable zoom control matching the Story Town gold design system.
 * Uses SVG magnifying glass icons with gold theming.
 */
export default function ZoomControl({
    level,
    onChange,
    min = 0,
    max = 4,
    labels = DEFAULT_LABELS,
    className,
}: ZoomControlProps) {
    return (
        <div className={`review-zoom-controls ${className || ''}`}>
            <button
                className="review-zoom-btn"
                onClick={() => onChange(Math.max(min, level - 1))}
                disabled={level <= min}
                title={`Zoom out (${labels[level] || level})`}
            >
                <ZoomOutIcon />
            </button>
            <button
                className="review-zoom-btn"
                onClick={() => onChange(Math.min(max, level + 1))}
                disabled={level >= max}
                title={`Zoom in (${labels[level] || level})`}
            >
                <ZoomInIcon />
            </button>
        </div>
    );
}

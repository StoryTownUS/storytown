/* ═══════════════════════════════════════════════════════════════
   CapabilityCoverage — At-a-glance capability status bar
   
   Shows which capability categories (image, video, audio, etc.)
   are covered by the user's configured provider keys.
   
   Data source: computeCoverage() from studio-bridge/registry
   ═══════════════════════════════════════════════════════════════ */

'use client';

import React from 'react';
import type { CapabilityCoverage as CoverageData, CapabilityCategory } from '@/lib/studio-bridge/types';

// ─── Category Icons (SVG, no emojis) ───

const CATEGORY_ICONS: Record<CapabilityCategory, React.ReactNode> = {
    image: (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
            <circle cx="8.5" cy="8.5" r="1.5" />
            <polyline points="21 15 16 10 5 21" />
        </svg>
    ),
    video: (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polygon points="23 7 16 12 23 17 23 7" />
            <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
        </svg>
    ),
    audio: (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 18V5l12-2v13" />
            <circle cx="6" cy="18" r="3" />
            <circle cx="18" cy="16" r="3" />
        </svg>
    ),
    lipsync: (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
            <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
            <line x1="12" y1="19" x2="12" y2="23" />
            <line x1="8" y1="23" x2="16" y2="23" />
        </svg>
    ),
    '3d': (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 2L2 7l10 5 10-5-10-5z" />
            <path d="M2 17l10 5 10-5" />
            <path d="M2 12l10 5 10-5" />
        </svg>
    ),
    llm: (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
    ),
    reference: (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
            <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
        </svg>
    ),
};

// ─── Short category labels for the bar ───
const CATEGORY_SHORT_LABELS: Record<CapabilityCategory, string> = {
    image: 'Image',
    video: 'Video',
    audio: 'Audio',
    lipsync: 'Lip-Sync',
    '3d': '3D World',
    llm: 'LLM',
    reference: 'Reference',
};

interface CapabilityCoverageProps {
    coverage: CoverageData[];
    onCategoryClick?: (category: CapabilityCategory) => void;
    /** Number of active provider keys (for contextual messaging) */
    activeKeyCount: number;
}

export default function CapabilityCoverage({
    coverage,
    onCategoryClick,
}: CapabilityCoverageProps) {

    return (
        <div className="capability-coverage-bar">
            <div className="capability-coverage-categories">
                {coverage.map(c => (
                    <button
                        key={c.category}
                        className={`capability-coverage-item ${c.available ? 'available' : 'unavailable'}`}
                        onClick={() => onCategoryClick?.(c.category)}
                        title={c.available
                            ? `${c.providers.length} provider${c.providers.length !== 1 ? 's' : ''} active`
                            : c.recommendation || `No providers for ${c.label}`
                        }
                    >
                        <span className={`capability-coverage-dot ${c.available ? 'active' : ''}`} />
                        <span className="capability-coverage-icon">
                            {CATEGORY_ICONS[c.category]}
                        </span>
                        <span className="capability-coverage-label">
                            {CATEGORY_SHORT_LABELS[c.category]}
                        </span>
                        {c.available && c.providers.length > 0 && (
                            <span className="capability-coverage-count">
                                ({c.providers.length})
                            </span>
                        )}
                        {/* Directive #68: local provider (e.g. ComfyUI) covers this category */}
                        {c.available && c.localProviders && c.localProviders.length > 0 && (
                            <span className="settings-provider-badge preferred">LOCAL</span>
                        )}
                    </button>
                ))}
            </div>

            {/* Studio Bridge branding */}
            <div className="capability-coverage-branding">
                Powered by Studio Bridge — works with any AI provider
            </div>
        </div>
    );
}

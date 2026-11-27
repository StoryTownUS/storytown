'use client';

import React from 'react';

/**
 * Illustration variants for empty states throughout the app.
 * Each SVG is designed to feel premium with gradients &amp; soft shapes.
 */
type EmptyVariant = 'document' | 'concept' | 'history' | 'image' | 'video' | 'generic';

interface EmptyStateProps {
    /** Which pre-built illustration to show */
    variant?: EmptyVariant;
    /** Main title */
    title: string;
    /** Subtitle / description */
    description?: React.ReactNode;
    /** Optional CTA button */
    action?: {
        label: string;
        onClick: () => void;
    };
    /** Optional keyboard hint (e.g. ⌘+S) */
    hint?: React.ReactNode;
    /** Additional children below description */
    children?: React.ReactNode;
    /** Extra className on root */
    className?: string;
}

const gradientId = (v: string) => `es-grad-${v}`;

function Illustration({ variant }: { variant: EmptyVariant }) {
    const gid = gradientId(variant);
    const common = { width: 80, height: 80, viewBox: '0 0 80 80', fill: 'none', 'aria-hidden': true as const };

    switch (variant) {
        case 'document':
            return (
                <svg {...common}>
                    <defs>
                        <linearGradient id={gid} x1="0" y1="0" x2="80" y2="80" gradientUnits="userSpaceOnUse">
                            <stop stopColor="var(--accent-teal, #06b6d4)" stopOpacity="0.3" />
                            <stop offset="1" stopColor="var(--accent-amber, #f59e0b)" stopOpacity="0.15" />
                        </linearGradient>
                    </defs>
                    <rect x="16" y="8" width="48" height="64" rx="6" fill={`url(#${gid})`} />
                    <rect x="16" y="8" width="48" height="64" rx="6" stroke="var(--border-subtle, #444)" strokeWidth="1.5" />
                    <line x1="28" y1="24" x2="52" y2="24" stroke="var(--text-muted, #888)" strokeWidth="2" strokeLinecap="round" opacity="0.5" />
                    <line x1="28" y1="34" x2="48" y2="34" stroke="var(--text-muted, #888)" strokeWidth="2" strokeLinecap="round" opacity="0.4" />
                    <line x1="28" y1="44" x2="50" y2="44" stroke="var(--text-muted, #888)" strokeWidth="2" strokeLinecap="round" opacity="0.3" />
                    <circle cx="60" cy="60" r="14" fill="var(--accent-teal, #06b6d4)" opacity="0.15" />
                    <path d="M55 60h10M60 55v10" stroke="var(--accent-teal, #06b6d4)" strokeWidth="2" strokeLinecap="round" opacity="0.6" />
                </svg>
            );

        case 'concept':
            return (
                <svg {...common}>
                    <defs>
                        <linearGradient id={gid} x1="0" y1="0" x2="80" y2="80" gradientUnits="userSpaceOnUse">
                            <stop stopColor="var(--accent-amber, #f59e0b)" stopOpacity="0.25" />
                            <stop offset="1" stopColor="var(--accent-teal, #06b6d4)" stopOpacity="0.1" />
                        </linearGradient>
                    </defs>
                    <rect x="8" y="14" width="28" height="52" rx="4" fill={`url(#${gid})`} stroke="var(--border-subtle, #444)" strokeWidth="1.2" />
                    <rect x="44" y="14" width="28" height="52" rx="4" fill={`url(#${gid})`} stroke="var(--border-subtle, #444)" strokeWidth="1.2" />
                    <circle cx="22" cy="32" r="8" fill="var(--accent-amber, #f59e0b)" opacity="0.2" />
                    <circle cx="58" cy="32" r="8" fill="var(--accent-teal, #06b6d4)" opacity="0.2" />
                    <line x1="14" y1="48" x2="30" y2="48" stroke="var(--text-muted, #888)" strokeWidth="1.5" strokeLinecap="round" opacity="0.4" />
                    <line x1="50" y1="48" x2="66" y2="48" stroke="var(--text-muted, #888)" strokeWidth="1.5" strokeLinecap="round" opacity="0.4" />
                    <line x1="14" y1="54" x2="26" y2="54" stroke="var(--text-muted, #888)" strokeWidth="1.5" strokeLinecap="round" opacity="0.3" />
                    <line x1="50" y1="54" x2="62" y2="54" stroke="var(--text-muted, #888)" strokeWidth="1.5" strokeLinecap="round" opacity="0.3" />
                </svg>
            );

        case 'history':
            return (
                <svg {...common}>
                    <defs>
                        <linearGradient id={gid} x1="0" y1="0" x2="80" y2="80" gradientUnits="userSpaceOnUse">
                            <stop stopColor="var(--accent-teal, #06b6d4)" stopOpacity="0.2" />
                            <stop offset="1" stopColor="var(--accent-purple, #8b5cf6)" stopOpacity="0.15" />
                        </linearGradient>
                    </defs>
                    <circle cx="40" cy="40" r="30" fill={`url(#${gid})`} stroke="var(--border-subtle, #444)" strokeWidth="1.5" />
                    <line x1="40" y1="22" x2="40" y2="40" stroke="var(--text-muted, #888)" strokeWidth="2.5" strokeLinecap="round" />
                    <line x1="40" y1="40" x2="54" y2="48" stroke="var(--text-muted, #888)" strokeWidth="2.5" strokeLinecap="round" />
                    <circle cx="40" cy="40" r="3" fill="var(--accent-teal, #06b6d4)" opacity="0.6" />
                    {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => (
                        <circle
                            key={deg}
                            cx={40 + 26 * Math.cos((deg * Math.PI) / 180)}
                            cy={40 + 26 * Math.sin((deg * Math.PI) / 180)}
                            r={deg % 90 === 0 ? 2 : 1}
                            fill="var(--text-muted, #888)"
                            opacity={deg % 90 === 0 ? 0.5 : 0.25}
                        />
                    ))}
                </svg>
            );

        case 'image':
            return (
                <svg {...common}>
                    <defs>
                        <linearGradient id={gid} x1="0" y1="0" x2="80" y2="80" gradientUnits="userSpaceOnUse">
                            <stop stopColor="var(--accent-green, #22c55e)" stopOpacity="0.2" />
                            <stop offset="1" stopColor="var(--accent-teal, #06b6d4)" stopOpacity="0.1" />
                        </linearGradient>
                    </defs>
                    <rect x="10" y="14" width="60" height="52" rx="6" fill={`url(#${gid})`} stroke="var(--border-subtle, #444)" strokeWidth="1.5" />
                    <circle cx="28" cy="30" r="7" fill="var(--accent-amber, #f59e0b)" opacity="0.3" />
                    <path d="M10 52l18-16 12 10 10-8 20 14" stroke="var(--accent-teal, #06b6d4)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" opacity="0.4" fill="none" />
                </svg>
            );

        case 'video':
            return (
                <svg {...common}>
                    <defs>
                        <linearGradient id={gid} x1="0" y1="0" x2="80" y2="80" gradientUnits="userSpaceOnUse">
                            <stop stopColor="var(--accent-teal, #06b6d4)" stopOpacity="0.25" />
                            <stop offset="1" stopColor="var(--accent-red, #ef4444)" stopOpacity="0.1" />
                        </linearGradient>
                    </defs>
                    <rect x="8" y="16" width="64" height="48" rx="6" fill={`url(#${gid})`} stroke="var(--border-subtle, #444)" strokeWidth="1.5" />
                    <path d="M34 32v16l14-8z" fill="var(--accent-teal, #06b6d4)" opacity="0.5" />
                    <circle cx="40" cy="40" r="18" stroke="var(--text-muted, #888)" strokeWidth="1.2" opacity="0.2" fill="none" />
                </svg>
            );

        default:
            return (
                <svg {...common}>
                    <defs>
                        <linearGradient id={gid} x1="0" y1="0" x2="80" y2="80" gradientUnits="userSpaceOnUse">
                            <stop stopColor="var(--text-muted, #888)" stopOpacity="0.15" />
                            <stop offset="1" stopColor="var(--text-muted, #888)" stopOpacity="0.05" />
                        </linearGradient>
                    </defs>
                    <rect x="12" y="12" width="56" height="56" rx="12" fill={`url(#${gid})`} stroke="var(--border-subtle, #444)" strokeWidth="1.2" />
                    <path d="M35 35h10M40 30v10" stroke="var(--text-muted, #888)" strokeWidth="2" strokeLinecap="round" opacity="0.4" />
                </svg>
            );
    }
}

export default function EmptyState({
    variant = 'generic',
    title,
    description,
    action,
    hint,
    children,
    className,
}: EmptyStateProps) {
    return (
        <div className={`empty-state ${className || ''}`}>
            <div className="empty-state-illustration">
                <Illustration variant={variant} />
            </div>
            <h3 className="empty-state-title">{title}</h3>
            {description && <p className="empty-state-desc">{description}</p>}
            {children}
            {action && (
                <button className="empty-state-cta" onClick={action.onClick}>
                    {action.label}
                </button>
            )}
            {hint && <div className="empty-state-hint">{hint}</div>}
        </div>
    );
}

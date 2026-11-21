'use client';

import React from 'react';

/**
 * Shimmer-animated skeleton loading placeholders.
 * Extends the base Skeleton with pre-composed layouts.
 */

type SkeletonVariant = 'text' | 'title' | 'card' | 'image' | 'circle';

interface ShimmerProps {
    variant?: SkeletonVariant;
    width?: string;
    height?: string;
    count?: number;
    className?: string;
    gap?: number;
}

const VARIANT_STYLES: Record<SkeletonVariant, React.CSSProperties> = {
    text: { height: '14px', borderRadius: '6px' },
    title: { height: '22px', borderRadius: '8px', width: '60%' },
    card: { height: '80px', borderRadius: '12px' },
    image: { height: '160px', borderRadius: '12px', aspectRatio: '16/9' },
    circle: { height: '40px', width: '40px', borderRadius: '50%' },
};

export function Shimmer({
    variant = 'text',
    width,
    height,
    count = 1,
    className = '',
    gap = 10,
}: ShimmerProps) {
    const base = VARIANT_STYLES[variant];
    const style: React.CSSProperties = {
        ...base,
        ...(width ? { width } : {}),
        ...(height ? { height } : {}),
    };

    return (
        <div className={`skeleton-group ${className}`} style={{ display: 'flex', flexDirection: 'column', gap: `${gap}px` }}>
            {Array.from({ length: count }).map((_, i) => (
                <div key={i} className="skeleton-shimmer" style={style} />
            ))}
        </div>
    );
}

/* ─── Pre-composed skeleton layouts ─── */

/** Skeleton for the OutputDisplay loading state */
export function OutputSkeleton() {
    return (
        <div className="skeleton-output" style={{ padding: '32px 24px' }}>
            <Shimmer variant="title" width="45%" />
            <Shimmer variant="text" width="80%" />
            <Shimmer variant="text" width="70%" />
            <div style={{ marginTop: '16px' }} />
            <Shimmer variant="card" count={3} gap={12} />
        </div>
    );
}

/** Skeleton for HistoryPanel cards */
export function HistorySkeleton() {
    return (
        <div className="skeleton-history">
            {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="skeleton-history-card" style={{ padding: '12px', marginBottom: '8px' }}>
                    <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                        <Shimmer variant="circle" width="32px" height="32px" />
                        <div style={{ flex: 1 }}>
                            <Shimmer variant="text" width="70%" height="13px" />
                            <Shimmer variant="text" width="40%" height="10px" />
                        </div>
                    </div>
                    <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
                        <Shimmer variant="text" width="60px" height="20px" />
                        <Shimmer variant="text" width="50px" height="20px" />
                    </div>
                </div>
            ))}
        </div>
    );
}

/** Skeleton for the VPB loading state */
export function VpbSkeleton() {
    return (
        <div className="skeleton-vpb" style={{ padding: '20px' }}>
            <Shimmer variant="title" width="55%" />
            <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
                <Shimmer variant="text" width="120px" height="32px" />
                <Shimmer variant="text" width="100px" height="32px" />
            </div>
            <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
                gap: '16px',
                marginTop: '20px',
            }}>
                {Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        <Shimmer variant="text" width="40%" height="12px" />
                        <Shimmer variant="image" height="140px" />
                        <Shimmer variant="text" width="90%" />
                        <Shimmer variant="text" width="60%" />
                    </div>
                ))}
            </div>
        </div>
    );
}

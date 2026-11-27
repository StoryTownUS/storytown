'use client';

/* ─── Story Town — Multi-Platform Export ─── */
/* Toggle-driven: once images are approved, re-generate at different aspect ratios */
/* Same prompt + grammar lock → different size parameter → natively composed per platform */

import { useState } from 'react';
import { downloadImage } from '@/hooks/vpb-export';

export type PlatformTarget = 'instagram' | 'youtube' | 'facebook' | 'twitter';

interface PlatformSpec {
    id: PlatformTarget;
    label: string;
    icon: string;
    aspectRatio: string;
    dimensions: string;
    size: string;              // ImageGenConfig.size value
}

export const PLATFORM_SPECS: PlatformSpec[] = [
    { id: 'instagram', label: 'Instagram Reels', icon: '📱', aspectRatio: '9:16', dimensions: '1080×1920', size: '576x1024' },
    { id: 'youtube', label: 'YouTube', icon: '▶️', aspectRatio: '16:9', dimensions: '1920×1080', size: '1024x576' },
    { id: 'facebook', label: 'Facebook', icon: '📘', aspectRatio: '1:1', dimensions: '1080×1080', size: '1024x1024' },
    { id: 'twitter', label: 'X / Twitter', icon: '🐦', aspectRatio: '16:9', dimensions: '1280×720', size: '1024x576' },
];

interface PlatformImage {
    platformId: PlatformTarget;
    shotIndex: number;
    url: string;
    promptUsed: string;
}

type ExportStatus = 'idle' | 'generating' | 'done' | 'error';

interface MultiPlatformExportProps {
    currentPlatform: 'vertical' | 'landscape';
    hasImages: boolean;
    approvedShotCount: number;
    totalShotCount: number;
    onGenerateForPlatform: (platformSize: string, shotIndex: number) => Promise<{ url: string; promptUsed: string } | null>;
    onToast?: (message: string, type: 'success' | 'info' | 'warning' | 'error') => void;
}

export default function MultiPlatformExport({
    currentPlatform,
    hasImages,
    totalShotCount,
    onGenerateForPlatform,
    onToast,
}: MultiPlatformExportProps) {
    const [selectedPlatforms, setSelectedPlatforms] = useState<Set<PlatformTarget>>(new Set());
    const [isExpanded, setIsExpanded] = useState(false);
    const [status, setStatus] = useState<ExportStatus>('idle');
    const [progress, setProgress] = useState({ current: 0, total: 0 });
    const [results, setResults] = useState<PlatformImage[]>([]);

    const togglePlatform = (id: PlatformTarget) => {
        setSelectedPlatforms((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const sourceAspect = currentPlatform === 'vertical' ? '9:16' : '16:9';

    // Filter out platforms that match the source (no need to re-gen the same format)
    const targetPlatforms = PLATFORM_SPECS.filter(
        (spec) => selectedPlatforms.has(spec.id) && spec.aspectRatio !== sourceAspect
    );

    const handleExport = async () => {
        if (targetPlatforms.length === 0) {
            onToast?.('Select platforms with a different aspect ratio from your source', 'warning');
            return;
        }

        setStatus('generating');
        const totalImages = targetPlatforms.length * totalShotCount;
        setProgress({ current: 0, total: totalImages });
        const newResults: PlatformImage[] = [];

        try {
            for (const platform of targetPlatforms) {
                for (let shotIdx = 0; shotIdx < totalShotCount; shotIdx++) {
                    const result = await onGenerateForPlatform(platform.size, shotIdx);
                    if (result) {
                        newResults.push({
                            platformId: platform.id,
                            shotIndex: shotIdx,
                            url: result.url,
                            promptUsed: result.promptUsed,
                        });
                    }
                    setProgress((prev) => ({ ...prev, current: prev.current + 1 }));
                }
            }

            setResults(newResults);
            setStatus('done');
            onToast?.(`🌐 Generated ${newResults.length} images across ${targetPlatforms.length} platform(s)`, 'success');
        } catch (err) {
            setStatus('error');
            onToast?.(`Export error: ${err instanceof Error ? err.message : 'Unknown error'}`, 'error');
        }
    };

    const downloadAll = () => {
        results.forEach((img, i) => {
            const spec = PLATFORM_SPECS.find((s) => s.id === img.platformId);
            const filename = `${img.platformId}_shot_${img.shotIndex + 1}_${spec?.aspectRatio.replace(':', 'x')}.png`;
            // Stagger downloads to avoid browser throttling
            setTimeout(() => downloadImage(img.url, filename), i * 200);
        });
    };

    return (
        <div className="mpe-container">
            <button className="mpe-toggle" onClick={() => setIsExpanded(!isExpanded)}>
                <span className="mpe-toggle-icon">🌐</span>
                <span>Multi-Platform Export</span>
                {results.length > 0 && <span className="mpe-result-badge">{results.length} images</span>}
                <span className="mpe-toggle-arrow">{isExpanded ? '▾' : '▸'}</span>
            </button>

            {isExpanded && (
                <div className="mpe-panel">
                    <p className="mpe-description">
                        Re-generate your approved shots at different aspect ratios. Same prompt, same cinematic grammar — natively composed for each platform.
                    </p>

                    <div className="mpe-platform-grid">
                        {PLATFORM_SPECS.map((spec) => {
                            const isSource = spec.aspectRatio === sourceAspect;
                            const isSelected = selectedPlatforms.has(spec.id);
                            const platformResults = results.filter((r) => r.platformId === spec.id);

                            return (
                                <button
                                    key={spec.id}
                                    className={`mpe-platform-card ${isSelected ? 'selected' : ''} ${isSource ? 'source' : ''}`}
                                    onClick={() => !isSource && togglePlatform(spec.id)}
                                    disabled={isSource || status === 'generating'}
                                >
                                    <span className="mpe-platform-icon">{spec.icon}</span>
                                    <span className="mpe-platform-label">{spec.label}</span>
                                    <span className="mpe-platform-ratio">{spec.aspectRatio}</span>
                                    <span className="mpe-platform-dims">{spec.dimensions}</span>
                                    {isSource && <span className="mpe-source-badge">SOURCE</span>}
                                    {isSelected && !isSource && <span className="mpe-check">✓</span>}
                                    {platformResults.length > 0 && (
                                        <span className="mpe-done-badge">✓ {platformResults.length} shots</span>
                                    )}
                                </button>
                            );
                        })}
                    </div>

                    {/* Progress indicator */}
                    {status === 'generating' && (
                        <div className="mpe-progress">
                            <div className="mpe-progress-bar">
                                <div
                                    className="mpe-progress-fill"
                                    style={{ width: `${(progress.current / progress.total) * 100}%` }}
                                />
                            </div>
                            <span className="mpe-progress-text">
                                Generating {progress.current}/{progress.total}...
                            </span>
                        </div>
                    )}

                    {/* Action buttons */}
                    <div className="mpe-actions">
                        <button
                            className="vpb-btn vpb-btn-generate"
                            disabled={targetPlatforms.length === 0 || status === 'generating' || !hasImages}
                            onClick={handleExport}
                            style={{ flex: 1 }}
                        >
                            {status === 'generating'
                                ? `⏳ Generating (${progress.current}/${progress.total})...`
                                : `🌐 Generate for ${targetPlatforms.length} Platform${targetPlatforms.length !== 1 ? 's' : ''}`
                            }
                        </button>

                        {results.length > 0 && (
                            <button
                                className="vpb-btn vpb-btn-approve"
                                onClick={downloadAll}
                            >
                                ⬇ Download All ({results.length})
                            </button>
                        )}
                    </div>

                    {!hasImages && (
                        <p className="mpe-hint">Generate and approve images first to enable multi-platform export.</p>
                    )}

                    {/* Results preview */}
                    {results.length > 0 && (
                        <div className="mpe-results">
                            {PLATFORM_SPECS.filter(s => results.some(r => r.platformId === s.id)).map((spec) => {
                                const platformResults = results.filter((r) => r.platformId === spec.id);
                                return (
                                    <div key={spec.id} className="mpe-result-group">
                                        <h4 className="mpe-result-platform">
                                            {spec.icon} {spec.label} ({spec.aspectRatio})
                                        </h4>
                                        <div className="mpe-result-images">
                                            {platformResults.map((img, i) => (
                                                <img
                                                    key={i}
                                                    src={img.url}
                                                    alt={`${spec.label} Shot ${img.shotIndex + 1}`}
                                                    className="mpe-result-thumb"
                                                />
                                            ))}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

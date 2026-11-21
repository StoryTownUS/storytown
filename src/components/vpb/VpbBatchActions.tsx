'use client';

import { useI18n } from '@/lib/i18n';
import { PLATFORM_SPECS, PlatformTarget } from '../MultiPlatformExport';
import { askConfirm } from '@/components/ui/confirm-host';

interface VpbBatchActionsProps {
    generatingAll: boolean;
    generatingAllVideos: boolean;
    generatedCount: number;
    videoGeneratedCount: number;
    totalShots: number;
    hasActiveProvider: boolean;
    hasAnyImages: boolean;
    hasConcept: boolean;
    videoClipCount: number;
    exportingPackage: boolean;
    stitchStatus: 'idle' | 'stitching' | 'done' | 'error';
    showMultiPlatform: boolean;
    currentPlatform: 'vertical' | 'landscape';
    selectedPlatforms: Set<PlatformTarget>;
    multiPlatformStatus: 'idle' | 'generating' | 'done' | 'error';
    exportingStorytownZip: boolean;
    // Assets button
    assetBrowserOpen: boolean;
    onToggleAssets: () => void;
    // Cinematographer
    isCinematographing?: boolean;
    cinematographyApplied?: boolean;
    onRunCinematographer?: () => void;
    // Rebuild storyboard (conditional)
    shotsNeedRebuild: boolean;
    onRebuildStoryboard?: () => void;
    onGenerateAll: () => void;
    onExportPdf: () => void;
    onDownloadAll: () => void;
    onGenerateAllVideos: () => void;
    onExportEverything: () => void;
    onToggleMultiPlatform: () => void;
    onTogglePlatformTarget: (id: PlatformTarget) => void;
    onGenerateMultiPlatform: () => void;
    onStitchVideo: () => void;
    onExportStorytownZip: () => void;
    onClearAllImages?: () => void;
}

export default function VpbBatchActions({
    generatingAll, generatedCount,
    totalShots, hasAnyImages, hasConcept, videoClipCount,
    exportingPackage, stitchStatus, showMultiPlatform, currentPlatform,
    selectedPlatforms, multiPlatformStatus, exportingStorytownZip,
    assetBrowserOpen, onToggleAssets,
    isCinematographing, cinematographyApplied, onRunCinematographer,
    shotsNeedRebuild, onRebuildStoryboard,
    onGenerateAll, onExportPdf, onDownloadAll,
    onExportEverything, onToggleMultiPlatform, onTogglePlatformTarget,
    onGenerateMultiPlatform, onStitchVideo, onExportStorytownZip,
    onClearAllImages,
}: VpbBatchActionsProps) {
    const { t } = useI18n();
    const sourceAspect = currentPlatform === 'vertical' ? '9:16' : '16:9';

    return (
        <div className="vpb-batch-actions" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            {/* Assets button — first item */}
            <button
                className={`vpb-btn${assetBrowserOpen ? ' vpb-btn-active' : ''}`}
                onClick={onToggleAssets}
                title="Bible Assets"
            >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" />
                    <rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" />
                </svg>
                Assets
            </button>

            {/* Cinematographer — suggest camera framing/angles for all shots */}
            {onRunCinematographer && (
                <button
                    className={`vpb-btn${cinematographyApplied ? ' vpb-btn-active' : ''}`}
                    onClick={onRunCinematographer}
                    disabled={isCinematographing}
                    title="Run cinematographer AI to suggest framing, angles and movement for all shots"
                >
                    {isCinematographing ? (
                        <><div className="vpb-spinner-sm" /> Analyzing...</>
                    ) : cinematographyApplied ? (
                        <>🎬 Re-analyze</>
                    ) : (
                        <>🎬 Cinematographer</>
                    )}
                </button>
            )}

            {/* Rebuild Storyboard — only when stale */}
            {shotsNeedRebuild && onRebuildStoryboard && (
                <button
                    className="vpb-btn vpb-btn-rebuild"
                    onClick={onRebuildStoryboard}
                    title="Storyboard is out of date with the screenplay — click to rebuild"
                    style={{
                        background: 'rgba(245, 158, 11, 0.12)',
                        borderColor: 'rgba(245, 158, 11, 0.35)',
                        color: '#f59e0b',
                    }}
                >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="23 4 23 10 17 10" /><polyline points="1 20 1 14 7 14" />
                        <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
                    </svg>
                    Rebuild Storyboard
                </button>
            )}

            <button
                className="vpb-btn"
                onClick={onGenerateAll}
                disabled={generatingAll}
            >
                {generatingAll ? (
                    <>
                        <div className="vpb-spinner-sm" />
                        {t('vpb.generatingCount')} {generatedCount}/{totalShots}...
                    </>
                ) : (
                    <>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
                        </svg>
                        {t('vpb.generateAllShots')}
                    </>
                )}
            </button>
            {hasAnyImages && onClearAllImages && (
                <button
                    className="vpb-btn"
                    onClick={async () => {
                        if (await askConfirm({ message: 'Clear all storyboard images? Story Bible data will be kept.', okLabel: 'Clear', danger: true })) {
                            onClearAllImages();
                        }
                    }}
                    disabled={generatingAll}
                    title="Clear all generated storyboard images (keeps Story Bible)"
                    style={{ opacity: 0.7 }}
                >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>
                    Clear All
                </button>
            )}
            {hasAnyImages && (
                <>
                    <button className="vpb-btn" onClick={onExportPdf} title={t('vpb.exportPdf')}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 6 2 18 2 18 9" /><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /><rect x="6" y="14" width="12" height="8" /></svg>
                        {t('vpb.exportPdf')}
                    </button>
                    <button className="vpb-btn" onClick={onDownloadAll} title={t('vpb.downloadImages')}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
                        {t('vpb.downloadImages')}
                    </button>


                    {/* ─── Multi-Platform: button + inline platform chips ─── */}
                    <div className="vpb-btn-separator" />
                    <button
                        className={`vpb-btn${showMultiPlatform ? ' vpb-btn-active' : ''}`}
                        onClick={onToggleMultiPlatform}
                        title={t('vpb.multiPlatform')}
                    >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="3" width="20" height="14" rx="2" /><line x1="8" y1="21" x2="16" y2="21" /><line x1="12" y1="17" x2="12" y2="21" /></svg>
                        {t('vpb.multiPlatform')}
                    </button>

                    {showMultiPlatform && (
                        <>
                            {PLATFORM_SPECS.map((spec) => {
                                const isSource = spec.aspectRatio === sourceAspect;
                                const isSelected = selectedPlatforms.has(spec.id);
                                return (
                                    <button
                                        key={spec.id}
                                        className={`vpb-btn vpb-platform-chip${isSelected ? ' vpb-platform-chip-selected' : ''}${isSource ? ' vpb-platform-chip-source' : ''}`}
                                        onClick={() => !isSource && onTogglePlatformTarget(spec.id)}
                                        disabled={isSource || multiPlatformStatus === 'generating'}
                                        title={`${spec.label} — ${spec.aspectRatio} (${spec.dimensions})`}
                                    >
                                        {spec.icon} {spec.label.split(' ')[0]}
                                        {isSource && <span className="vpb-chip-badge">SRC</span>}
                                        {isSelected && !isSource && <span className="vpb-chip-check">✓</span>}
                                    </button>
                                );
                            })}
                            {selectedPlatforms.size > 0 && (
                                <button
                                    className="vpb-btn vpb-btn-go"
                                    onClick={onGenerateMultiPlatform}
                                    disabled={multiPlatformStatus === 'generating'}
                                >
                                    {multiPlatformStatus === 'generating' ? (
                                        <><div className="vpb-spinner-sm" /> Generating...</>
                                    ) : (
                                        <><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><line x1="2" y1="12" x2="22" y2="12" /><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" /></svg> Go</>
                                    )}
                                </button>
                            )}
                        </>
                    )}

                    <div className="vpb-btn-separator" />

                    {hasConcept && (
                        <button
                            className="vpb-btn"
                            onClick={onExportEverything}
                            disabled={exportingPackage}
                            title={t('vpb.exportEverything')}
                        >
                            {exportingPackage ? (
                                <><div className="vpb-spinner-sm" /> {t('vpb.exporting')}</>
                            ) : (
                                <><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" /><polyline points="3.27 6.96 12 12.01 20.73 6.96" /><line x1="12" y1="22.08" x2="12" y2="12" /></svg> {t('vpb.exportEverything')}</>
                            )}
                        </button>
                    )}
                    {videoClipCount >= 2 && (
                        <button
                            className="vpb-btn"
                            onClick={onStitchVideo}
                            disabled={stitchStatus === 'stitching'}
                            title="Stitch all video clips into one final MP4"
                        >
                            {stitchStatus === 'stitching' ? (
                                <><div className="vpb-spinner-sm" /> {t('vpb.stitching')}</>
                            ) : (
                                <><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="3" width="15" height="13" rx="2" /><polygon points="23 7 16 12 23 17 23 7" /></svg> {t('vpb.stitchVideo')}</>
                            )}
                        </button>
                    )}

                    {/* ─── .storytown portable export ─── */}
                    <div className="vpb-btn-separator" />
                    <button
                        className="vpb-btn vpb-btn-gold"
                        onClick={onExportStorytownZip}
                        disabled={exportingStorytownZip}
                        title="Export project as a portable .storytown file"
                    >
                        {exportingStorytownZip ? (
                            <><div className="vpb-spinner-sm" /> Exporting...</>
                        ) : (
                            <><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg> Export</>
                        )}
                    </button>
                </>
            )}
        </div>
    );
}

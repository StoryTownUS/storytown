'use client';

import React from 'react';
import { ShotImageState, ShotVideoState, DEFAULT_VISUAL_STYLE } from '@/lib/imageTypes';
import { Shot, GeneratedConcept } from '@/lib/types';
import { ImageProviderConfig } from '@/lib/imageTypes';
import { UserProviderConfig } from '@/lib/providerStore';
import MultiPlatformExport from '../MultiPlatformExport';
import { exportPackage } from '@/lib/exportPackage';
import { recordUsageFromResponse } from '@/lib/fetchAI';
import { getAuthHeaders } from '@/lib/getAuthHeaders';

interface VpbStitchSectionProps {
    shotList: Shot[];
    shotStates: ShotImageState[];
    videoStates: ShotVideoState[];
    conceptTitle: string;
    concept?: GeneratedConcept;
    platform: string;
    municipalityName?: string;
    messageType?: string;
    activeProvider?: ImageProviderConfig;
    userConfig: UserProviderConfig;
    exportProgress: { percent: number; label: string } | null;
    stitchStatus: 'idle' | 'stitching' | 'done' | 'error';
    stitchedVideoUrl: string | null;
    onToast?: (message: string, type: 'success' | 'info' | 'warning' | 'error') => void;
    setExportProgress: React.Dispatch<React.SetStateAction<{ percent: number; label: string } | null>>;
    setStitchStatus: React.Dispatch<React.SetStateAction<'idle' | 'stitching' | 'done' | 'error'>>;
    setStitchedVideoUrl: React.Dispatch<React.SetStateAction<string | null>>;
}

export default function VpbStitchSection({
    shotList, shotStates, videoStates, conceptTitle, concept, platform,
    municipalityName, messageType, activeProvider, userConfig,
    exportProgress, stitchStatus, stitchedVideoUrl,
    onToast,
    setExportProgress, setStitchStatus, setStitchedVideoUrl,
}: VpbStitchSectionProps) {
    const hasAnyImages = shotStates.some(s => s.image?.url);
    const videoClipCount = videoStates.filter(v => v?.videoUrl).length;

    return (
        <>
            {/* Multi-Platform Export */}
            {hasAnyImages && (
                <MultiPlatformExport
                    currentPlatform={platform as 'vertical' | 'landscape'}
                    hasImages={hasAnyImages}
                    approvedShotCount={shotStates.filter(s => s.status === 'approved').length}
                    totalShotCount={shotList.length}
                    onToast={onToast}
                    onGenerateForPlatform={async (platformSize: string, shotIndex: number) => {
                        const state = shotStates[shotIndex];
                        if (!state?.image?.promptUsed || !activeProvider) return null;

                        const userApiKey = activeProvider.id === 'openai' ? userConfig.openaiKey
                            : activeProvider.id === 'siliconflow' ? userConfig.siliconflowKey
                                : activeProvider.id === 'google' ? userConfig.googleKey
                                    : undefined;
                        const model = activeProvider.models[0];

                        try {
                            const res = await fetch('/api/generate-image', {
                                method: 'POST',
                                headers: await getAuthHeaders(),
                                body: JSON.stringify({
                                    shotPrompt: state.image.promptUsed,
                                    visualStyle: DEFAULT_VISUAL_STYLE,
                                    config: {
                                        provider: activeProvider.id,
                                        model: model?.id || '',
                                        size: platformSize,
                                    },
                                    userApiKey,
                                    bflKey: userConfig.bflKey,
                                    falKey: userConfig.falKey,
                                    openaiKey: userConfig.openaiKey,
                                    replicateKey: userConfig.replicateKey,
                                    stabilityKey: userConfig.stabilityKey,
                                    siliconflowKey: userConfig.siliconflowKey,
                                    klingKey: userConfig.klingKey,
                                }),
                            });
                            const data = await res.json();
                            // ── Usage tracking ──
                            recordUsageFromResponse(data);
                            if (!res.ok) throw new Error(data.error);
                            return { url: data.url, promptUsed: data.promptUsed };
                        } catch {
                            return null;
                        }
                    }}
                />
            )}

            {/* Export Everything */}
            {hasAnyImages && concept && (
                <div className="vpb-export-everything">
                    <button
                        className="vpb-btn-export-all"
                        disabled={!!exportProgress}
                        onClick={async () => {
                            setExportProgress({ percent: 0, label: 'Starting...' });
                            try {
                                await exportPackage({
                                    conceptTitle, concept: concept!,
                                    shotList, shotStates, videoStates,
                                    platform, municipalityName, messageType,
                                }, (percent, label) => {
                                    setExportProgress({ percent, label });
                                });
                                onToast?.('📦 Package exported successfully!', 'success');
                            } catch (err) {
                                onToast?.(`Export error: ${err instanceof Error ? err.message : 'Unknown'}`, 'error');
                            } finally {
                                setTimeout(() => setExportProgress(null), 2000);
                            }
                        }}
                    >
                        {exportProgress
                            ? `📦 ${exportProgress.label} (${exportProgress.percent}%)`
                            : '📦 Export Everything'
                        }
                    </button>
                    {exportProgress && (
                        <div className="vpb-export-progress">
                            <div className="vpb-export-progress-fill" style={{ width: `${exportProgress.percent}%` }} />
                        </div>
                    )}
                    <p className="vpb-export-hint">Downloads ZIP with images, videos, script, captions, shot list, and metadata</p>
                </div>
            )}

            {/* Stitch Final Video */}
            {videoClipCount >= 2 && (
                <div className="vpb-stitch-section">
                    <button
                        className="vpb-btn-stitch"
                        disabled={stitchStatus === 'stitching'}
                        onClick={async () => {
                            setStitchStatus('stitching');
                            setStitchedVideoUrl(null);
                            try {
                                const clips = videoStates
                                    .map((v, i) => ({
                                        url: v?.videoUrl || '',
                                        shotIndex: i,
                                        duration: shotList[i]?.durationSeconds || 3,
                                    }))
                                    .filter(c => c.url);

                                const res = await fetch('/api/stitch-video', {
                                    method: 'POST',
                                    headers: await getAuthHeaders(),
                                    body: JSON.stringify({ clips, projectName: conceptTitle }),
                                });

                                const data = await res.json();
                                if (!res.ok) {
                                    if (data.ffmpegMissing) {
                                        onToast?.('FFmpeg not found. Install with: brew install ffmpeg', 'error');
                                    } else {
                                        onToast?.(`Stitch error: ${data.error}`, 'error');
                                    }
                                    setStitchStatus('error');
                                    return;
                                }

                                setStitchedVideoUrl(data.videoUrl);
                                setStitchStatus('done');
                                onToast?.(`🎬 Final video stitched! ${data.clipCount} clips assembled`, 'success');
                            } catch (err) {
                                onToast?.(`Stitch error: ${err instanceof Error ? err.message : 'Unknown'}`, 'error');
                                setStitchStatus('error');
                            }
                        }}
                    >
                        {stitchStatus === 'stitching' ? '⏳ Stitching clips...' : '🎬 Stitch Final Video'}
                    </button>

                    <p className="vpb-stitch-info">
                        {videoClipCount} clips ready · Assembles into one continuous MP4
                    </p>



                    {stitchStatus === 'stitching' && (
                        <div className="vpb-stitch-progress">
                            <div className="vpb-stitch-progress-fill" />
                        </div>
                    )}

                    {stitchedVideoUrl && (
                        <div className="vpb-stitch-result">
                            <video src={stitchedVideoUrl} controls controlsList="nodownload" className="vpb-stitch-video" />
                            <button
                                className="vpb-btn vpb-btn-approve"
                                onClick={() => {
                                    const a = document.createElement('a');
                                    a.href = stitchedVideoUrl;
                                    const slug = conceptTitle.replace(/\s+/g, '_').toLowerCase();
                                    a.download = `${slug}_final.mp4`;
                                    document.body.appendChild(a);
                                    a.click();
                                    document.body.removeChild(a);
                                }}
                            >
                                ⬇ Download Final Video
                            </button>
                        </div>
                    )}
                </div>
            )}
        </>
    );
}

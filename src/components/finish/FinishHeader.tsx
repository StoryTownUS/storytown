'use client';

import { useCallback, useState } from 'react';
import { useNavigation } from '@/hooks/use-navigation';
import { useProjectStore } from '@/stores/project-store';
import type { FinishSequence } from '@/lib/finish/sequence-engine';
import { formatTimeCompact } from '@/lib/finish/sequence-utils';
import { savePackage, packageClipsFromFinish } from '@/components/vpb/ltx/edit-package';
import { appToast } from '@/hooks/use-app-toast';

interface FinishHeaderProps {
    sequence: FinishSequence;
    currentTime: number;
    isPlaying: boolean;
    onPlay: () => void;
    onPause: () => void;
    onStop: () => void;
    showOverlays: boolean;
    onToggleOverlays: () => void;
}

export function FinishHeader({
    sequence,
    currentTime,
    isPlaying,
    onPlay,
    onPause,
    onStop,
    showOverlays,
    onToggleOverlays,
}: FinishHeaderProps) {
    const { navigateTo } = useNavigation();
    const projectName = useProjectStore((s) => s.project?.name ?? 'Story Town');
    const [showExportMenu, setShowExportMenu] = useState(false);

    const handleBack = useCallback(() => {
        navigateTo('muybridge');
    }, [navigateTo]);

    const handlePlayPause = useCallback(() => {
        if (isPlaying) {
            onPause();
        } else {
            onPlay();
        }
    }, [isPlaying, onPlay, onPause]);

    const handleExportFcpxml = useCallback(() => {
        if (sequence.clips.length === 0) return;
        setShowExportMenu(false);
        // H-RUN-52: THE Premiere / DaVinci package (edit-package.ts) — real files + names, frames at the sequence rate.
        savePackage({ projectName, timelineName: 'Finish', fps: sequence.fps || 30, width: 1920, height: 1080, clips: packageClipsFromFinish(sequence) })
            .then((r) => appToast.success('Package exported', `${r.fileName} → the browser's Downloads folder. Unzip it, then open the .xml in Premiere or DaVinci.`, 'Export'))
            .catch((e: unknown) => appToast.error('Package export failed', e instanceof Error ? e.message : String(e), 'Export'));
    }, [sequence, projectName]);

    const hasClips = sequence.clips.length > 0;

    return (
        <div className="finish-header">
            <div className="finish-header__left">
                <button 
                    className="finish-header__back"
                    onClick={handleBack}
                    title="Back to Muybridge"
                >
                    ← Back
                </button>
            </div>

            <div className="finish-header__center">
                {/* Transport Controls */}
                <div className="finish-transport">
                    <button
                        className="finish-transport__btn"
                        onClick={onStop}
                        title="Stop (go to start)"
                    >
                        ⏹
                    </button>
                    <button
                        className="finish-transport__btn finish-transport__btn--play"
                        onClick={handlePlayPause}
                        title={isPlaying ? 'Pause' : 'Play'}
                    >
                        {isPlaying ? '⏸' : '▶'}
                    </button>
                </div>

                {/* Time Display */}
                <div className="finish-time">
                    <span className="finish-time__current">
                        {formatTimeCompact(currentTime)}
                    </span>
                    <span className="finish-time__separator">/</span>
                    <span>{formatTimeCompact(sequence.totalDurationSec)}</span>
                </div>
            </div>

            <div className="finish-header__right">
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    {sequence.clips.length} clip{sequence.clips.length !== 1 ? 's' : ''}
                </span>

                {/* Overlay Toggle */}
                <button
                    className={`finish-overlay-toggle ${showOverlays ? 'finish-overlay-toggle--active' : ''}`}
                    onClick={onToggleOverlays}
                    title={showOverlays ? 'Hide overlays' : 'Show overlays'}
                >
                    🏷 {showOverlays ? 'ON' : 'OFF'}
                </button>

                {/* Export Dropdown */}
                {hasClips && (
                    <div className="finish-export" style={{ position: 'relative' }}>
                        <button
                            className="finish-header__back"
                            onClick={() => setShowExportMenu((prev) => !prev)}
                            title="Export"
                            style={{ gap: '4px' }}
                        >
                            📥 Export
                        </button>

                        {showExportMenu && (
                            <div className="finish-export__menu">
                                <button
                                    className="finish-export__item"
                                    onClick={handleExportFcpxml}
                                >
                                    <span className="finish-export__item-icon">📋</span>
                                    <div>
                                        <div className="finish-export__item-label">Premiere / DaVinci package (zip)</div>
                                        <div className="finish-export__item-desc">
                                            XML + FCPXML + every clip, real file names
                                        </div>
                                    </div>
                                </button>
                                <button
                                    className="finish-export__item finish-export__item--disabled"
                                    disabled
                                >
                                    <span className="finish-export__item-icon">🎬</span>
                                    <div>
                                        <div className="finish-export__item-label">MP4 Video</div>
                                        <div className="finish-export__item-desc">
                                            Coming soon — requires render server
                                        </div>
                                    </div>
                                </button>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}

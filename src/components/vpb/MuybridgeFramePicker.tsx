'use client';

import React from 'react';
import ReactDOM from 'react-dom';

/* ═══════════════════════════════════════════════════════════════════════
   Step 5: CustomFramePickerOverlay — grab-scrubber overlay for exact frame.
   Reuses the same video-canvas extraction pattern as the card grab strip.
   ═══════════════════════════════════════════════════════════════════════ */
export default function CustomFramePickerOverlay({ videoUrl, onConfirm, onCancel }: {
    videoUrl: string;
    onConfirm: (frameDataUrl: string) => void;
    onCancel: () => void;
}) {
    const videoRef = React.useRef<HTMLVideoElement>(null);
    const [duration, setDuration] = React.useState(0);
    const [seekTime, setSeekTime] = React.useState(0);
    const [preview, setPreview] = React.useState<string | null>(null);
    const [grabbing, setGrabbing] = React.useState(false);

    // Update preview when seek changes
    React.useEffect(() => {
        if (!videoRef.current || duration <= 0) return;
        videoRef.current.currentTime = Math.min(seekTime, duration - 0.05);
    }, [seekTime, duration]);

    const handleGrab = React.useCallback(() => {
        const video = videoRef.current;
        if (!video || grabbing) return;
        setGrabbing(true);
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth || 640;
        canvas.height = video.videoHeight || 360;
        const ctx = canvas.getContext('2d');
        if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
            setPreview(dataUrl);
        }
        setGrabbing(false);
    }, [grabbing]);

    // ESC to cancel
    React.useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onCancel]);

    return ReactDOM.createPortal(
        <div className="muybridge-custom-frame-overlay" onClick={onCancel}>
            <div
                className="muybridge-custom-frame-overlay__content"
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
            >
                <div className="muybridge-custom-frame-overlay__header">
                    <span className="muybridge-custom-frame-overlay__title">Pick a frame</span>
                    <button className="muybridge-custom-frame-overlay__cancel" onClick={onCancel}>Cancel</button>
                </div>

                <div className="muybridge-custom-frame-overlay__video-wrap">
                    <video
                        ref={videoRef}
                        src={videoUrl}
                        crossOrigin="anonymous"
                        muted
                        preload="auto"
                        className="muybridge-custom-frame-overlay__video"
                        onLoadedMetadata={() => { if (videoRef.current) setDuration(videoRef.current.duration); }}
                        onSeeked={handleGrab}
                    />
                </div>

                {duration > 0 && (
                    <div className="muybridge-custom-frame-overlay__controls">
                        <input
                            type="range"
                            className="muybridge-custom-frame-overlay__scrubber"
                            min={0}
                            max={duration}
                            step={0.02}
                            value={seekTime}
                            onChange={(e) => setSeekTime(Number(e.target.value))}
                        />
                        <span className="muybridge-custom-frame-overlay__time">{seekTime.toFixed(2)}s / {duration.toFixed(2)}s</span>
                    </div>
                )}

                {preview && (
                    <div className="muybridge-custom-frame-overlay__preview-row">
                        <img src={preview} alt="Preview" className="muybridge-custom-frame-overlay__preview" />
                    </div>
                )}

                <div className="muybridge-custom-frame-overlay__actions">
                    <button
                        className="muybridge-custom-frame-overlay__ok"
                        disabled={!preview}
                        onClick={() => { if (preview) onConfirm(preview); }}
                    >
                        Use this frame
                    </button>
                </div>
            </div>
        </div>,
        document.fullscreenElement ?? document.body,
    );
}

'use client';

import { useRef, useState, useCallback } from 'react';
import { UploadedPhoto, PhotoAnalysis } from '@/lib/types';
import { getAuthHeaders } from '@/lib/getAuthHeaders';

interface PhotoUploadProps {
    photos: UploadedPhoto[];
    onPhotosChanged: (photos: UploadedPhoto[]) => void;
    onSummaryReady?: (summary: string, topic?: string, keywords?: string[], tone?: string) => void;
    maxPhotos?: number;
}

/** Story moment labels for display */
const MOMENT_LABELS: Record<string, { icon: string; label: string }> = {
    arrival: { icon: '🚶', label: 'Arrival' },
    action: { icon: '⚡', label: 'Action' },
    ceremony: { icon: '🎤', label: 'Ceremony' },
    result: { icon: '🏆', label: 'Result' },
    celebration: { icon: '🎉', label: 'Celebration' },
    detail: { icon: '🔍', label: 'Detail' },
    environment: { icon: '🌳', label: 'Environment' },
};

export default function PhotoUpload({
    photos,
    onPhotosChanged,
    onSummaryReady,
    maxPhotos = 30,
}: PhotoUploadProps) {
    const [isDragging, setIsDragging] = useState(false);
    const [isAnalyzing, setIsAnalyzing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    /** Convert a File to a base64 data URL (resized thumbnail) */
    const fileToDataUrl = useCallback((file: File): Promise<string> => {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
                // Resize to max 512px on longest side for the API
                const img = new Image();
                img.onload = () => {
                    const canvas = document.createElement('canvas');
                    const maxDim = 512;
                    let w = img.width;
                    let h = img.height;
                    if (w > maxDim || h > maxDim) {
                        if (w > h) { h = (h / w) * maxDim; w = maxDim; }
                        else { w = (w / h) * maxDim; h = maxDim; }
                    }
                    canvas.width = w;
                    canvas.height = h;
                    const ctx = canvas.getContext('2d');
                    ctx?.drawImage(img, 0, 0, w, h);
                    resolve(canvas.toDataURL('image/jpeg', 0.7));
                };
                img.onerror = reject;
                img.src = reader.result as string;
            };
            reader.onerror = reject;
            reader.readAsDataURL(file);
        });
    }, []);

    /** Process uploaded files */
    const handleFiles = useCallback(async (files: FileList | File[]) => {
        const fileArray = Array.from(files).filter(f => f.type.startsWith('image/'));
        const remaining = maxPhotos - photos.length;

        if (fileArray.length === 0) {
            setError('No valid image files found.');
            return;
        }

        const toProcess = fileArray.slice(0, remaining);
        if (fileArray.length > remaining) {
            setError(`Only ${remaining} more photos can be added (max ${maxPhotos}).`);
        } else {
            setError(null);
        }

        // Create UploadedPhoto entries with thumbnails
        const newPhotos: UploadedPhoto[] = [];
        for (const file of toProcess) {
            const dataUrl = await fileToDataUrl(file);
            newPhotos.push({
                id: `photo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                fileName: file.name,
                dataUrl,
            });
        }

        const allPhotos = [...photos, ...newPhotos];
        onPhotosChanged(allPhotos);

        // Auto-analyze if we have photos
        if (allPhotos.length > 0 && newPhotos.length > 0) {
            await analyzePhotos(allPhotos);
        }
    }, [photos, maxPhotos, fileToDataUrl, onPhotosChanged]);

    /** Send photos to the analyze-photos API */
    const analyzePhotos = async (photosToAnalyze: UploadedPhoto[]) => {
        setIsAnalyzing(true);
        try {
            const photoInputs = photosToAnalyze.map(p => ({
                id: p.id,
                base64: p.dataUrl,
                mimeType: 'image/jpeg',
            }));

            const res = await fetch('/api/analyze-photos', {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify({ photos: photoInputs }),
            });

            if (!res.ok) {
                const data = await res.json();
                throw new Error(data.error || 'Analysis failed');
            }

            const result = await res.json();

            // Merge analysis results into photos
            const updatedPhotos = photosToAnalyze.map(photo => {
                const analysis = result.photos?.find((a: PhotoAnalysis & { id: string }) => a.id === photo.id);
                return analysis ? { ...photo, analysis } : photo;
            });

            onPhotosChanged(updatedPhotos);

            // Send summary to parent
            if (onSummaryReady && result.summary) {
                onSummaryReady(
                    result.summary,
                    result.suggestedTopic,
                    result.suggestedKeywords,
                    result.suggestedTone,
                );
            }
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Photo analysis failed';
            setError(msg);
        } finally {
            setIsAnalyzing(false);
        }
    };

    /** Remove a photo */
    const removePhoto = (photoId: string) => {
        onPhotosChanged(photos.filter(p => p.id !== photoId));
    };

    // Group photos by story moment
    const momentGroups: Record<string, UploadedPhoto[]> = {};
    photos.forEach(p => {
        const moment = p.analysis?.storyMoment || 'unanalyzed';
        if (!momentGroups[moment]) momentGroups[moment] = [];
        momentGroups[moment].push(p);
    });

    const analyzedCount = photos.filter(p => p.analysis).length;

    return (
        <div className="form-group">
            <label className="form-label">
                Event Photos
                <span className="form-hint">
                    {photos.length === 0
                        ? 'Drop photos from your event'
                        : `${photos.length} photo${photos.length !== 1 ? 's' : ''} uploaded${analyzedCount > 0 ? ` · ${analyzedCount} analyzed` : ''}`}
                </span>
            </label>

            {/* Drop zone */}
            <div
                onDrop={(e) => { e.preventDefault(); setIsDragging(false); handleFiles(e.dataTransfer.files); }}
                onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                onDragLeave={() => setIsDragging(false)}
                onClick={() => fileInputRef.current?.click()}
                style={{
                    border: `2px dashed ${isDragging ? 'var(--accent-orange)' : 'var(--border-default)'}`,
                    borderRadius: '12px',
                    padding: photos.length > 0 ? '12px' : '28px',
                    textAlign: 'center',
                    cursor: 'pointer',
                    background: isDragging
                        ? 'rgba(var(--accent-orange-rgb, 255,140,50), 0.08)'
                        : 'var(--bg-input)',
                    transition: 'all 0.2s ease',
                    minHeight: photos.length > 0 ? undefined : '120px',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                }}
            >
                <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={(e) => e.target.files && handleFiles(e.target.files)}
                    style={{ display: 'none' }}
                />

                {photos.length === 0 ? (
                    <>
                        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="var(--text-secondary)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                            <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                            <circle cx="8.5" cy="8.5" r="1.5" />
                            <polyline points="21 15 16 10 5 21" />
                        </svg>
                        <span style={{ fontSize: '0.85rem', color: 'var(--text-primary)', fontWeight: 500 }}>
                            Drop event photos here
                        </span>
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                            Up to {maxPhotos} photos · JPG, PNG, WebP
                        </span>
                    </>
                ) : (
                    /* Thumbnail grid */
                    <div
                        onClick={(e) => e.stopPropagation()}
                        style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fill, minmax(72px, 1fr))',
                            gap: '6px',
                            width: '100%',
                        }}
                    >
                        {photos.map((photo) => (
                            <div
                                key={photo.id}
                                style={{
                                    position: 'relative',
                                    aspectRatio: '1',
                                    borderRadius: '8px',
                                    overflow: 'hidden',
                                    border: '1px solid var(--border-default)',
                                }}
                            >
                                <img
                                    src={photo.dataUrl}
                                    alt={photo.fileName}
                                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                                />

                                {/* Analysis badge */}
                                {photo.analysis && (
                                    <div style={{
                                        position: 'absolute',
                                        bottom: '2px',
                                        left: '2px',
                                        fontSize: '0.6rem',
                                        background: 'rgba(0,0,0,0.7)',
                                        color: '#fff',
                                        padding: '1px 4px',
                                        borderRadius: '4px',
                                        whiteSpace: 'nowrap',
                                    }}>
                                        {MOMENT_LABELS[photo.analysis.storyMoment]?.icon || '📷'}{' '}
                                        {MOMENT_LABELS[photo.analysis.storyMoment]?.label || photo.analysis.storyMoment}
                                    </div>
                                )}

                                {/* Remove button */}
                                <button
                                    type="button"
                                    onClick={(e) => { e.stopPropagation(); removePhoto(photo.id); }}
                                    style={{
                                        position: 'absolute',
                                        top: '2px',
                                        right: '2px',
                                        width: '18px',
                                        height: '18px',
                                        borderRadius: '50%',
                                        border: 'none',
                                        background: 'rgba(0,0,0,0.6)',
                                        color: '#fff',
                                        fontSize: '0.65rem',
                                        cursor: 'pointer',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        lineHeight: 1,
                                    }}
                                >
                                    ✕
                                </button>
                            </div>
                        ))}

                        {/* Add more placeholder */}
                        {photos.length < maxPhotos && (
                            <div
                                onClick={() => fileInputRef.current?.click()}
                                style={{
                                    aspectRatio: '1',
                                    borderRadius: '8px',
                                    border: '1px dashed var(--border-default)',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    cursor: 'pointer',
                                    fontSize: '1.2rem',
                                    color: 'var(--text-secondary)',
                                }}
                            >
                                +
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Analyzing spinner */}
            {isAnalyzing && (
                <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    marginTop: '8px',
                    fontSize: '0.82rem',
                    color: 'var(--text-secondary)',
                }}>
                    <span style={{
                        width: '14px', height: '14px',
                        border: '2px solid var(--border-default)',
                        borderTopColor: 'var(--accent-orange)',
                        borderRadius: '50%',
                        animation: 'spin 0.8s linear infinite',
                        display: 'inline-block',
                    }} />
                    Analyzing {photos.length} photos with AI...
                </div>
            )}

            {/* Detected moments summary */}
            {analyzedCount > 0 && !isAnalyzing && (
                <div style={{
                    marginTop: '10px',
                    padding: '10px 12px',
                    background: 'var(--bg-input)',
                    borderRadius: '10px',
                    border: '1px solid var(--border-default)',
                }}>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: '6px', fontWeight: 500 }}>
                        🏷️ Detected Moments
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                        {Object.entries(MOMENT_LABELS).map(([key, { icon, label }]) => {
                            const count = momentGroups[key]?.length || 0;
                            return (
                                <span
                                    key={key}
                                    style={{
                                        fontSize: '0.72rem',
                                        padding: '3px 8px',
                                        borderRadius: '12px',
                                        background: count > 0
                                            ? 'rgba(var(--accent-orange-rgb, 255,140,50), 0.12)'
                                            : 'var(--bg-card)',
                                        color: count > 0 ? 'var(--text-primary)' : 'var(--text-secondary)',
                                        border: `1px solid ${count > 0 ? 'var(--accent-orange)' : 'var(--border-default)'}`,
                                        opacity: count > 0 ? 1 : 0.5,
                                    }}
                                >
                                    {icon} {label} {count > 0 && `(${count})`}
                                </span>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Error message */}
            {error && (
                <div style={{ marginTop: '6px', fontSize: '0.8rem', color: 'var(--accent-red)' }}>
                    {error}
                </div>
            )}
        </div>
    );
}

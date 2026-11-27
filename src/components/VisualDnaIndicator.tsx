'use client';

/* ═══════════════════════════════════════════════════════════════
   VISUAL DNA INDICATOR — Global style status badge
   ═══════════════════════════════════════════════════════════════
   Shows when a trained style is active. Appears in the header.
   Provides quick access to adjust strength or disable.
   ═══════════════════════════════════════════════════════════════ */

import React, { useState, useEffect, useCallback } from 'react';

// Visual DNA state persisted in localStorage (mirrors ProjectManifest.visualDna)
const STORAGE_KEY = 'st_visual_dna';

export interface VisualDnaState {
    loraUrl: string;
    triggerWord: string;
    loraStrength: number;
    trainedAt: string;
    referenceCount: number;
    previewImages: string[];
    enabled: boolean; // user can disable without deleting
}

export function getVisualDna(): VisualDnaState | null {
    if (typeof window === 'undefined') return null;
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw ? JSON.parse(raw) : null;
    } catch { return null; }
}

export function saveVisualDna(dna: VisualDnaState): void {
    if (typeof window === 'undefined') return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(dna));
    window.dispatchEvent(new Event('visual-dna-changed'));
}

export function clearVisualDna(): void {
    if (typeof window === 'undefined') return;
    localStorage.removeItem(STORAGE_KEY);
    window.dispatchEvent(new Event('visual-dna-changed'));
}

/* ─── Indicator Component ─── */

export function VisualDnaIndicator() {
    const [dna, setDna] = useState<VisualDnaState | null>(null);
    const [showPopover, setShowPopover] = useState(false);
    const popoverRef = React.useRef<HTMLDivElement>(null);

    // Load and listen for changes
    useEffect(() => {
        setDna(getVisualDna());
        const handler = () => setDna(getVisualDna());
        window.addEventListener('visual-dna-changed', handler);
        window.addEventListener('storage', handler);
        return () => {
            window.removeEventListener('visual-dna-changed', handler);
            window.removeEventListener('storage', handler);
        };
    }, []);

    // Close popover on outside click
    useEffect(() => {
        if (!showPopover) return;
        const handler = (e: MouseEvent) => {
            if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
                setShowPopover(false);
            }
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [showPopover]);

    const toggleEnabled = useCallback(() => {
        if (!dna) return;
        const updated = { ...dna, enabled: !dna.enabled };
        saveVisualDna(updated);
    }, [dna]);

    const adjustStrength = useCallback((value: number) => {
        if (!dna) return;
        const updated = { ...dna, loraStrength: Math.round(value * 100) / 100 };
        saveVisualDna(updated);
    }, [dna]);

    if (!dna) return null;

    return (
        <div ref={popoverRef} style={{ position: 'relative' }}>
            <button
                onClick={() => setShowPopover(!showPopover)}
                title={`Visual DNA: ${dna.triggerWord} (${dna.enabled ? 'active' : 'disabled'})`}
                style={{
                    display: 'flex', alignItems: 'center', gap: '6px',
                    padding: '4px 10px', borderRadius: '12px',
                    border: '1px solid',
                    borderColor: dna.enabled ? '#7c3aed44' : '#334155',
                    background: dna.enabled
                        ? 'linear-gradient(135deg, rgba(124,58,237,0.15), rgba(59,130,246,0.10))'
                        : '#1e293b',
                    color: dna.enabled ? '#c4b5fd' : '#64748b',
                    fontSize: '10px', fontWeight: 600,
                    cursor: 'pointer',
                    fontFamily: "'JetBrains Mono', monospace",
                    transition: 'all 0.2s ease',
                }}
            >
                {/* DNA helix icon */}
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none"
                    stroke={dna.enabled ? '#a78bfa' : '#64748b'}
                    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                >
                    <path d="M2 15c6.667-6 13.333 0 20-6" />
                    <path d="M9 22c1.798-1.998 2.518-3.995 2.807-5.993" />
                    <path d="M15 2c-1.798 1.998-2.518 3.995-2.807 5.993" />
                    <path d="M17 6l-2.5 2.5" />
                    <path d="M14 8l-1 1" />
                    <path d="M7 18l2.5-2.5" />
                    <path d="M10 16l1-1" />
                </svg>
                <span>{dna.triggerWord}</span>
                {dna.enabled && (
                    <span style={{ opacity: 0.6 }}>
                        {Math.round(dna.loraStrength * 100)}%
                    </span>
                )}
            </button>

            {/* Popover */}
            {showPopover && (
                <div style={{
                    position: 'absolute', top: '100%', right: 0, marginTop: '6px',
                    background: '#0f172a', border: '1px solid #1e293b',
                    borderRadius: '10px', padding: '12px', minWidth: '220px',
                    boxShadow: '0 8px 32px rgba(0,0,0,0.5)', zIndex: 9999,
                }}>
                    {/* Preview thumbnails */}
                    {dna.previewImages.length > 0 && (
                        <div style={{
                            display: 'flex', gap: '4px', marginBottom: '10px',
                            borderRadius: '6px', overflow: 'hidden',
                        }}>
                            {dna.previewImages.slice(0, 4).map((img, i) => (
                                <img
                                    key={i} src={img} alt={`Preview ${i + 1}`}
                                    style={{
                                        width: '48px', height: '48px',
                                        objectFit: 'cover', flex: 1,
                                    }}
                                />
                            ))}
                        </div>
                    )}

                    <div style={{
                        fontSize: '11px', color: '#94a3b8', marginBottom: '8px',
                    }}>
                        <strong style={{ color: '#e2e8f0' }}>{dna.triggerWord}</strong>
                        <br />
                        {dna.referenceCount} references • Trained {new Date(dna.trainedAt).toLocaleDateString()}
                    </div>

                    {/* Strength slider */}
                    <label style={{
                        display: 'flex', alignItems: 'center', gap: '8px',
                        fontSize: '10px', color: '#94a3b8', marginBottom: '8px',
                    }}>
                        <span>Strength</span>
                        <input
                            type="range" min="0" max="1" step="0.05"
                            value={dna.loraStrength}
                            onChange={e => adjustStrength(parseFloat(e.target.value))}
                            style={{ flex: 1, accentColor: '#7c3aed' }}
                        />
                        <span style={{ fontFamily: "'JetBrains Mono', monospace", minWidth: '28px' }}>
                            {Math.round(dna.loraStrength * 100)}%
                        </span>
                    </label>

                    {/* Toggle */}
                    <button
                        onClick={toggleEnabled}
                        style={{
                            width: '100%', padding: '6px',
                            background: dna.enabled ? '#1e293b' : 'linear-gradient(135deg, #7c3aed, #3b82f6)',
                            color: dna.enabled ? '#94a3b8' : 'white',
                            border: '1px solid #334155', borderRadius: '6px',
                            fontSize: '11px', fontWeight: 600, cursor: 'pointer',
                        }}
                    >
                        {dna.enabled ? 'Disable Style' : 'Enable Style'}
                    </button>
                </div>
            )}
        </div>
    );
}

'use client';

import React from 'react';
import { ImageProviderConfig } from '@/lib/imageTypes';
import type { AspectRatioOption, ResolutionOption } from '@/hooks/useFormatOptions';
import ImageEngineSelect from './ImageEngineSelect';
import { FilmSettingsButton } from './RenderSettings';

interface VpbHeaderProps {
    isLocal: boolean;
    activeProviderName: string;
    aspectRatio: string;
    conceptTitle: string;
    approvedCount: number;
    totalShots: number;
    /** t_4f2f05b1: shots in orphan scenes (leftovers no longer in the script) — shown
     *  separately so the main "N shots" count always matches the shot list's in-script count. */
    orphanShots?: number;
    // Legacy per-call model override (no longer drives the picker — kept so older
    // callers don't break; the ONE model choice now lives in useImageEngine,
    // read/written by <ImageEngineSelect>, shared with the image editor).
    providers?: ImageProviderConfig[];
    providerOverrideId?: string | null;
    modelOverrideId?: string;
    onProviderOverride?: (providerId: string | null, modelId?: string) => void;
    // Legacy manifest-driven format options — superseded by the shared ASPECTS list
    // (src/lib/aspect-options.ts) + useOutputAspect (no film resolution since 2026-11-25), same as the
    // image editor. Kept optional so older callers don't break.
    availableAspectRatios?: AspectRatioOption[];
    availableResolutions?: ResolutionOption[];
    currentResolution?: string;
    onAspectChange?: (aspect: string) => void;
    onResolutionChange?: (resolution: string) => void;
    /** Cards/List switch — sits first on the SAME row (2026-10-17, "that could be just one line"). */
    viewSwitch?: React.ReactNode;
}

export default function VpbHeader({
    isLocal, conceptTitle, approvedCount, totalShots, orphanShots, viewSwitch,
}: VpbHeaderProps) {
    /* Directive #76: switching the engine must say what it costs. Never silently drop
       the look and render something that isn't the film — the render itself refuses
       too (planLook), but the filmmaker hears it here, before they click Generate.
       ImageEngineSelect writes useImageEngine directly; this listens for that via a
       wrapping onValueChange is not available here, so the look warning now fires from
       the picker's own onChange path inside ImageEngineSelect's consumer (VpbShotCard /
       generation hook) — the actual spend-time refusal in planLook() is the backstop. */

    return (
        <>
            <div className="vpb-header vpb-header--one-line">
                {viewSwitch}
                <h3 className="vpb-title">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="M21 15l-5-5L5 21" />
                    </svg>
                    Storyboard
                </h3>
                <div className="vpb-status-row">
                    <span style={{ fontSize: '11px', color: 'rgba(255,255,255,0.35)', marginRight: '8px' }}>
                        {conceptTitle} · {approvedCount}/{totalShots} kept
                        {!!orphanShots && (
                            <span title="Shots in scenes that are no longer in the script" style={{ marginLeft: 6, opacity: 0.7 }}>
                                · {orphanShots} not in script
                            </span>
                        )}
                    </span>

                    {/* Model — Studio-Bridge, BYOK-verified, SAME list + SAME choice as the image editor */}
                    <ImageEngineSelect capability="text-to-image" />

                    {isLocal && <span className="vpb-local-badge">LOCAL</span>}

                    {/* Resolution · Aspect · Look — ONE Film button, the same one Muybridge uses (RenderSettings.tsx) */}
                    <FilmSettingsButton />

                </div>
            </div>
        </>
    );
}

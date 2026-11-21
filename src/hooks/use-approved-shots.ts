/* ═══════════════════════════════════════════════════════════════
   useApprovedShots — Derives approved/playable shot lists from vpbShotStates
   
   Pure derivation hook — no side effects, just computed values.
   
   #53: Falls back to project-store canonical media when vpbShotStates
   hasn't hydrated a shot's image. This prevents shots from vanishing
   when their session state doesn't re-hydrate (IDB key mismatch,
   timing race, or early-exit in the hydration effect).
   ═══════════════════════════════════════════════════════════════ */

import { useMemo, useEffect, useRef, useState } from 'react';
import type { Shot } from '@/lib/types';
import type { ShotImageState } from '@/lib/imageTypes';
import { useProjectStore } from '@/stores/project-store';

// #55: Debug flag — gate verbose logging
const DEBUG_MUYBRIDGE = typeof window !== 'undefined' && localStorage.getItem('DEBUG_MUYBRIDGE') === '1';

export interface ApprovedShotEntry {
    shotIndex: number;
    shotLabel: string;
    approvedImageUrl: string;
    /** Original public CDN URL (e.g. fal.media) — for providers that need a publicly-accessible URL */
    cdnUrl?: string;
    versionLetter: string;
    /** Stable id of the canonical ShotRow — enables identity-based persist in downstream handlers */
    shotRowId?: string;
}

interface UseApprovedShotsOptions {
    vpbShotStates: ShotImageState[];
    shots: Shot[];
}

interface UseApprovedShotsResult {
    approvedShots: ApprovedShotEntry[];
    playableShots: ApprovedShotEntry[];
    allApproved: boolean;
    allHaveImages: boolean;
}

export function useApprovedShots({
    vpbShotStates,
    shots,
}: UseApprovedShotsOptions): UseApprovedShotsResult {

    // #53: Track async-resolved URLs from IDB for shots that the vpb state missed.
    // This state map is keyed by shotRowId → resolved blob URL.
    const [resolvedFallbacks, setResolvedFallbacks] = useState<Record<string, string>>({});
    const resolvingRef = useRef<Set<string>>(new Set());

    // #53: Detect shots with canonical media but no vpb image, resolve from IDB
    const project = useProjectStore((s) => s.project);
    useEffect(() => {
        if (!project?.shotRows?.length || !vpbShotStates.length) return;
        let cancelled = false;

        const missing: Array<{ shotRowId: string; imageRef: string }> = [];
        for (const s of vpbShotStates) {
            if (s.image?.url) continue; // vpb already has image
            if (!s.shotRowId) continue;
            if (resolvingRef.current.has(s.shotRowId)) continue; // already resolving
            if (resolvedFallbacks[s.shotRowId]) continue; // already resolved

            const row = project.shotRows.find(r => r.id === s.shotRowId);
            const imageRef = row?.media?.imageRef;
            if (imageRef) {
                missing.push({ shotRowId: s.shotRowId, imageRef });
            }
        }

        if (missing.length === 0) return;

        // Mark as resolving to prevent duplicate async calls
        for (const m of missing) resolvingRef.current.add(m.shotRowId);

        (async () => {
            try {
                const { resolveMediaUrl } = await import('@/lib/media-url-cache');
                const resolved: Record<string, string> = {};
                for (const { shotRowId, imageRef } of missing) {
                    if (cancelled) break;
                    try {
                        const url = await resolveMediaUrl(imageRef);
                        if (url) {
                            resolved[shotRowId] = url;
                            DEBUG_MUYBRIDGE && console.log(`[#53] Resolved fallback for ${shotRowId}: ${url.slice(0, 60)}`);
                        }
                    } catch {
                        console.warn(`[#53] Failed to resolve ${imageRef} for ${shotRowId}`);
                    }
                }
                if (!cancelled && Object.keys(resolved).length > 0) {
                    setResolvedFallbacks(prev => ({ ...prev, ...resolved }));
                }
            } catch (e) {
                console.warn('[#53] Fallback resolution failed:', e);
            }
        })();

        return () => { cancelled = true; };
    }, [vpbShotStates, project?.shotRows, resolvedFallbacks]);

    const approvedShots = useMemo((): ApprovedShotEntry[] => {
        return computeFromVpb(vpbShotStates, shots, 'approved', resolvedFallbacks);
    }, [vpbShotStates, shots, resolvedFallbacks]);

    const playableShots = useMemo((): ApprovedShotEntry[] => {
        return computeFromVpb(vpbShotStates, shots, 'any', resolvedFallbacks);
    }, [vpbShotStates, shots, resolvedFallbacks]);

    const allApproved = useMemo(() => {
        if (vpbShotStates.length === 0) return false;
        return vpbShotStates.every((s) => {
            const shotDef = shots[s.shotIndex];
            const hasSequence = shotDef?.sequence && shotDef.sequence.length > 0;
            if (hasSequence) {
                return shotDef.sequence!.every((sub) => sub.imageStatus === 'approved');
            }
            return s.status === 'approved';
        });
    }, [vpbShotStates, shots]);

    const allHaveImages = useMemo(() => {
        if (vpbShotStates.length === 0) return false;
        return vpbShotStates.every((s) => {
            const shotDef = shots[s.shotIndex];
            const hasSequence = shotDef?.sequence && shotDef.sequence.length > 0;
            if (hasSequence) {
                return shotDef.sequence!.every((sub) => sub.imageUrl);
            }
            // #53: check fallback too
            return !!s.image?.url || !!(s.shotRowId && resolvedFallbacks[s.shotRowId]);
        });
    }, [vpbShotStates, shots, resolvedFallbacks]);

    return { approvedShots, playableShots, allApproved, allHaveImages };
}

/* ─── Helpers ─── */

function computeFromVpb(
    vpbShotStates: ShotImageState[],
    shots: Shot[],
    mode: 'approved' | 'any',
    resolvedFallbacks: Record<string, string>,
): ApprovedShotEntry[] {
    const result: ApprovedShotEntry[] = [];

    vpbShotStates.forEach((s) => {
        const shotDef = shots[s.shotIndex];
        const hasSequence = shotDef?.sequence && shotDef.sequence.length > 0;

        const hasVpbImage = !!s.image?.url;
        const include = mode === 'any'
            ? hasVpbImage
            : (s.status === 'approved' || s.status === 'generated') && hasVpbImage;

        if (include) {
            const versionIdx = s.activeVersion >= 0 ? s.activeVersion : Math.max(0, (s.imageHistory?.length ?? 1) - 1);
            const versionLetter = String.fromCharCode(65 + Math.max(0, versionIdx));
            result.push({
                shotIndex: s.shotIndex,
                shotLabel: shotDef?.beatLabel || `Shot ${s.shotIndex + 1}`,
                approvedImageUrl: s.image!.url,
                cdnUrl: s.image!.cdnUrl,
                versionLetter,
                shotRowId: s.shotRowId,
            });
        }

        // #53 FALLBACK: if vpb has no image, check async-resolved canonical media
        if (!hasVpbImage && s.shotRowId && resolvedFallbacks[s.shotRowId]) {
            const fallbackUrl = resolvedFallbacks[s.shotRowId];
            // In 'approved' mode, treat canonical media as at least 'generated'
            const fallbackInclude = mode === 'any' || s.status === 'approved' || s.status === 'generated' || s.status === 'idle';
            if (fallbackInclude) {
                DEBUG_MUYBRIDGE && console.log(`[#53] Including shot ${s.shotIndex} (${s.shotRowId}) via canonical fallback`);
                result.push({
                    shotIndex: s.shotIndex,
                    shotLabel: shotDef?.beatLabel || `Shot ${s.shotIndex + 1}`,
                    approvedImageUrl: fallbackUrl,
                    versionLetter: 'A',
                    shotRowId: s.shotRowId,
                });
            }
        }

        // #53 DIAGNOSTIC: log excluded shots (before fallback resolves)
        if (!include && !hasVpbImage && s.shotRowId && !resolvedFallbacks[s.shotRowId]) {
            DEBUG_MUYBRIDGE && console.log(`[#53 EXCLUDED] Shot ${s.shotIndex} (${s.shotRowId}): status=${s.status}, hasImage=${hasVpbImage} — awaiting canonical fallback`);
        }

        if (hasSequence) {
            shotDef.sequence!.forEach((sub, si) => {
                const subInclude = mode === 'any' ? !!sub.imageUrl : sub.imageStatus === 'approved' && !!sub.imageUrl;
                if (subInclude) {
                    const letter = String.fromCharCode(97 + si);
                    result.push({
                        shotIndex: s.shotIndex * 100 + si,
                        shotLabel: `${shotDef.beatLabel || `Shot ${s.shotIndex + 1}`} (${shotDef.shotNumber}${letter})`,
                        approvedImageUrl: sub.imageUrl!,
                        versionLetter: letter.toUpperCase(),
                    });
                }
            });
        }
    });

    return result;
}

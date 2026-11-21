'use client';

import { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import type { ShotImageState, ShotImageStatus } from '@/lib/imageTypes';
import { useProjectStore } from '@/stores/project-store';

/**
 * useShotPictureStates — standalone hook for deriving shot picture states from the project store.
 * 
 * This is the ONE source of truth for "what pictures exist for these shots" — it reads
 * project.shotRows + media-url-cache and returns ShotImageState[] with durable media URLs.
 * 
 * Two doors:
 *   1. use-vpb-generation.ts uses this for its initial hydration (no copy — same function)
 *   2. Muybridge (or any consumer) uses this directly — no hidden Storyboard mount needed
 * 
 * Rules:
 *   - Identity by shotRowId (stable UUID), never array index
 *   - Durable media via MediaKey/media-url-cache only — no blob: URLs saved as durable
 *   - Read-only: reads project store + media-url-cache, writes nothing to the project
 *   - Loud errors on resolution failure, never silent
 * 
 * @param projectId - The project ID to read shotRows from
 * @param shotRowIds - Optional: specific shot IDs to resolve (default: all shotRows in project)
 */
/** EVERY picture ever made for a shot, oldest first: the shot's own take list (imageVersions, plus the
 *  deprecated `versions`) joined with every Bin picture filed under that shot (older saves only wrote the
 *  Bin). Owner's rule: a place keeps all the versions made in it, and only the clicked one is the shot's
 *  current picture. Identity by media key, never by position. */
export function allTakeRefsForShot(
    row: { id: string; media?: { imageRef?: string; imageVersions?: string[]; versions?: string[] } },
    binAssets: ReadonlyArray<{ mediaKey: string; type: string; shotRowId?: string; createdAt?: number }> | undefined,
): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    const add = (ref?: string) => { if (ref && !seen.has(ref)) { seen.add(ref); out.push(ref); } };
    const binForShot = (binAssets ?? [])
        .filter(a => a.shotRowId === row.id && (a.type === 'shot' || a.type === 'image') && a.mediaKey.startsWith('shot-img:'))
        .sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
    const own = [...(row.media?.versions ?? []), ...(row.media?.imageVersions ?? [])];
    // Bin entries first for anything the shot's own list doesn't know, keeping the shot's own order for the rest
    for (const a of binForShot) if (!own.includes(a.mediaKey)) add(a.mediaKey);
    for (const ref of own) add(ref);
    add(row.media?.imageRef);
    return out;
}

export function useShotPictureStates(projectId: string | undefined, shotRowIds?: string[]) {
    const [shotStates, setShotStates] = useState<ShotImageState[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    
    const projectShotRows = useProjectStore((s) => s.project?.shotRows);
    const binAssets = useProjectStore((s) => s.project?.binAssets);
    const cancelledRef = useRef(false);

    // Build the list of shot IDs to resolve
    const targetShotIds = shotRowIds ?? (projectShotRows?.map(r => r.id) ?? []);
    // Re-resolve when the ids OR any picture changes (a new take keeps the shot count the same)
    const idsSig = targetShotIds.join('|');
    const refsSig = useMemo(
        () => (projectShotRows ?? [])
            .map(r => `${r.id}:${r.media?.imageRef ?? ''}:${(r.media?.imageVersions ?? []).join(',')}`)
            .join('|') + '#' + (binAssets ?? []).length,
        [projectShotRows, binAssets],
    );

    useEffect(() => {
        if (!projectId || targetShotIds.length === 0) {
            setShotStates([]);
            return;
        }

        cancelledRef.current = false;
        setIsLoading(true);
        setError(null);

        (async () => {
            try {
                const { resolveMediaUrls } = await import('@/lib/media-url-cache');
                const { getMediaUrl, listKeys } = await import('@/lib/media-store');
                const project = useProjectStore.getState().project;
                
                if (!project || project.id !== projectId) {
                    setIsLoading(false);
                    return;
                }

                // Build lookup: shotRowId → MediaKey (imageRef or latest from imageVersions)
                const refsFromProject: Array<{ rowId: string; ref: string }> = [];
                const shotRowsById = new Map<string, import('@/lib/schema').ShotRow>();
                
                for (const row of project.shotRows ?? []) {
                    shotRowsById.set(row.id, row);
                    // EVERY saved take is resolved (the card's version row and the editor's Versions strip
                    // are rebuilt from the project after a reload — takes are never "in memory only").
                    for (const ref of allTakeRefsForShot(row, project.binAssets)) refsFromProject.push({ rowId: row.id, ref });
                }

                // ── Phase 1: Try imageRef pointers (fast path) ──
                let hydratedCount = 0;
                const urlMap = refsFromProject.length > 0 
                    ? await resolveMediaUrls(refsFromProject.map(r => r.ref))
                    : new Map<string, string>();
                
                if (refsFromProject.length > 0) {
                    hydratedCount = urlMap.size;
                }

                if (cancelledRef.current) {
                    setIsLoading(false);
                    return;
                }

                // ── Phase 2: IDB scan fallback (when pointers are missing) ──
                const idbScanUrls = new Map<string, string>(); // rowId → url
                if (hydratedCount === 0 && project?.shotRows?.length) {
                    const prefix = `shot-img:${projectId}:`;
                    const allKeys = await listKeys(prefix);
                    
                    if (allKeys.length > 0) {
                        // Match keys to shotRows by ID pattern
                        // Keys are shot-img:{pid}:{sid} or shot-img:{pid}:{sid}:{takeId}
                        const keyToRowId = new Map<string, string>();
                        for (const row of project.shotRows) {
                            const rowPrefix = `shot-img:${projectId}:${row.id}`;
                            const matchingKey = allKeys.find(k => k === rowPrefix || k.startsWith(rowPrefix + ':'));
                            if (matchingKey) {
                                keyToRowId.set(matchingKey, row.id);
                            }
                        }
                        
                        // Resolve URLs for matched keys
                        for (const [key, rowId] of keyToRowId) {
                            const url = await getMediaUrl(key);
                            if (url) {
                                idbScanUrls.set(rowId, url);
                            }
                        }
                    }
                }

                // Build ShotImageState[] — identity by shotRowId
                const states: ShotImageState[] = targetShotIds.map((shotRowId, index) => {
                    const row = shotRowsById.get(shotRowId);
                    let url: string | undefined;
                    // Earlier takes (oldest first) — the card's version row; `image` is the NEWEST take.
                    const history: ShotImageState['imageHistory'] = [];
                    let activeVersion = -1;
                    
                    // Prefer Phase 1 (imageRef/imageVersions), fall back to Phase 2 (IDB scan)
                    if (refsFromProject.length > 0) {
                        const versions = (row ? allTakeRefsForShot(row, project.binAssets) : []).filter(ref => urlMap.has(ref));
                        const current = row?.media?.imageRef;
                        if (versions.length > 0) {
                            const newest = versions[versions.length - 1];
                            url = urlMap.get(newest);
                            for (const ref of versions.slice(0, -1)) {
                                history.push({ url: urlMap.get(ref)!, provider: 'media-store', model: '', promptUsed: '', timestamp: Date.now() });
                            }
                            // The shot's current take (imageRef) may be an EARLIER one: select it, identity by ref.
                            if (current && current !== newest) {
                                const idx = versions.indexOf(current);
                                if (idx >= 0) activeVersion = idx;
                            }
                        } else if (current) {
                            url = urlMap.get(current);
                        }
                    } else {
                        // Phase 2: use IDB scan result
                        url = idbScanUrls.get(shotRowId);
                    }

                    return {
                        shotIndex: index,
                        shotRowId,
                        status: url ? ('generated' as ShotImageStatus) : ('idle' as ShotImageStatus),
                        image: url 
                            ? { 
                                  url, 
                                  provider: 'media-store', 
                                  model: '', 
                                  promptUsed: '', 
                                  timestamp: Date.now() 
                              }
                            : null,
                        error: null,
                        imageHistory: history,
                        activeVersion,
                        framing: 50 as const, // default mid-point
                        angle: 50 as const,   // default mid-point
                    };
                });

                setShotStates(states);
                setIsLoading(false);
                
            } catch (e) {
                console.warn('[useShotPictureStates] Resolution failed:', e);
                setError(e instanceof Error ? e.message : 'Failed to resolve shot pictures');
                setIsLoading(false);
            }
        })();

        return () => {
            cancelledRef.current = true;
        };
    }, [projectId, idsSig, refsSig]); // eslint-disable-line react-hooks/exhaustive-deps

    // O(1) lookup map by shotRowId
    const shotStateById = useCallback(() => {
        const map = new Map<string, ShotImageState>();
        for (const s of shotStates) {
            if (s.shotRowId) map.set(s.shotRowId, s);
        }
        return map;
    }, [shotStates]);

    // Read a single shot's image URL by ID (sync, from current state)
    const readShotImageUrl = useCallback((shotRowId: string): string | undefined => {
        const state = shotStates.find(s => s.shotRowId === shotRowId);
        return state?.image?.url;
    }, [shotStates]);

    return {
        shotStates,
        shotStateById,
        readShotImageUrl,
        isLoading,
        error,
        hasImages: shotStates.some(s => s.image?.url),
        count: shotStates.length,
        generatedCount: shotStates.filter(s => s.image?.url).length,
    };
}

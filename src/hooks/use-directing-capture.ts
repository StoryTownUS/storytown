/* ═══════════════════════════════════════════════════════════════
   useDirectingCapture — writes the creator's authorship record

   Subscribes to the project-store event bus and turns the creator's
   decisions (before/after state) into DirectingSignals — the record
   of how they directed the film (see lib/directing-signals.ts for who
   can see it). NOT MOUNTED anywhere since the Studio (its only host)
   was deleted 2026-11-08; kept for a live room to mount. No UI of its own.

   The record is the creator's: RLS keeps it author-only. Sharing it
   with research is opt-in, off by default (Settings → Plan); turning
   that off deletes contributed copies.

   Capture points:
     shot_updated  → check if prompt/params changed (override)
     shot_status_changed → accept/reject transitions
     bible_updated → captures the ripple effect on downstream shots

   Timing is tracked per-shot: when did the shot enter the
   "stale" state? How long until the user acted on it?
   ═══════════════════════════════════════════════════════════════ */

'use client';

import { useEffect, useRef } from 'react';
import { useProjectStore } from '@/stores/project-store';
import type { ProjectEvent } from '@/stores/project-store';
import {
    createSignal,
    captureSignal,
    initSignalCapture,
} from '@/lib/directing-signals';
import type { ShotRow } from '@/lib/schema';

/** Timing tracker — when did each shot enter a state? */
interface ShotTimingEntry {
    /** When the shot was last presented or became stale */
    presentedAt: number;
    /** When it became stale (null if fresh) */
    staleAt: number | null;
    /** How many times the user has revised this shot */
    revisionCount: number;
    /** Previous snapshot for override detection */
    previousPrompt: string | null;
    previousFraming: string | null;
}

/**
 * Mount once (no host since the Studio was deleted 2026-11-08). Records the creator's directing decisions
 * from store events into their own authorship record. No UI of its own.
 */
export function useDirectingCapture() {
    const subscribe = useProjectStore(s => s.subscribe);
    const timingMap = useRef<Map<string, ShotTimingEntry>>(new Map());
    const initialized = useRef(false);

    // Initialize signal capture (page unload handlers)
    useEffect(() => {
        if (!initialized.current) {
            initSignalCapture();
            initialized.current = true;
        }
    }, []);

    // Subscribe to store events
    useEffect(() => {
        const unsubscribe = subscribe((event: ProjectEvent) => {
            const store = useProjectStore.getState();
            const project = store.project;
            if (!project) return;

            switch (event.type) {
                case 'shot_status_changed': {
                    const shot = project.shotRows.find(s => s.id === event.shotId);
                    if (!shot) return;

                    const timing = getOrCreateTiming(timingMap.current, shot);

                    // Accept: user approved the shot for production
                    if (event.to === 'approved') {
                        const signal = createSignal({
                            projectId: project.id,
                            sceneId: shot.sceneId,
                            shotId: shot.id,
                            intent: 'accept',
                            shot,
                            timing: {
                                decisionDurationMs: Date.now() - timing.presentedAt,
                                staleDurationMs: timing.staleAt ? Date.now() - timing.staleAt : null,
                                revisionCount: timing.revisionCount,
                            },
                        });
                        captureSignal(signal);
                        // Reset timing after accept
                        timing.presentedAt = Date.now();
                        timing.staleAt = null;
                    }

                    // Track when shots move to draft (potential stale/revision)
                    if (event.from === 'done' && event.to === 'draft') {
                        timing.staleAt = Date.now();
                    }

                    break;
                }

                case 'shot_updated': {
                    const shot = project.shotRows.find(s => s.id === event.shotId);
                    if (!shot) return;

                    const timing = getOrCreateTiming(timingMap.current, shot);

                    // Detect override: prompt or framing changed
                    if (timing.previousPrompt !== null && timing.previousPrompt !== (shot.prompt || '')) {
                        const signal = createSignal({
                            projectId: project.id,
                            sceneId: shot.sceneId,
                            shotId: shot.id,
                            intent: 'override',
                            shot,
                            timing: {
                                decisionDurationMs: Date.now() - timing.presentedAt,
                                staleDurationMs: timing.staleAt ? Date.now() - timing.staleAt : null,
                                revisionCount: timing.revisionCount,
                            },
                            delta: {
                                field: 'prompt',
                                before: timing.previousPrompt,
                                after: shot.prompt || '',
                            },
                        });
                        captureSignal(signal);
                        timing.revisionCount++;
                    }

                    if (timing.previousFraming !== null && timing.previousFraming !== (shot.shotFraming || '')) {
                        const signal = createSignal({
                            projectId: project.id,
                            sceneId: shot.sceneId,
                            shotId: shot.id,
                            intent: 'override',
                            shot,
                            timing: {
                                decisionDurationMs: Date.now() - timing.presentedAt,
                                staleDurationMs: null,
                                revisionCount: timing.revisionCount,
                            },
                            delta: {
                                field: 'shotFraming',
                                before: timing.previousFraming,
                                after: shot.shotFraming || '',
                            },
                        });
                        captureSignal(signal);
                    }

                    // Update snapshot
                    timing.previousPrompt = shot.prompt || '';
                    timing.previousFraming = shot.shotFraming || '';
                    timing.presentedAt = Date.now();
                    break;
                }

                case 'shots_flagged_for_review': {
                    // Mark all affected shots as stale (for timing)
                    const now = Date.now();
                    for (const shotId of event.shotIds) {
                        const shot = project.shotRows.find(s => s.id === shotId);
                        if (!shot) continue;
                        const timing = getOrCreateTiming(timingMap.current, shot);
                        timing.staleAt = now;
                    }
                    break;
                }

                // Other events — not recorded
                default:
                    break;
            }
        });

        return unsubscribe;
    }, [subscribe]);
}

/* ─── Helpers ─── */

function getOrCreateTiming(
    map: Map<string, ShotTimingEntry>,
    shot: ShotRow,
): ShotTimingEntry {
    let entry = map.get(shot.id);
    if (!entry) {
        entry = {
            presentedAt: Date.now(),
            staleAt: null,
            revisionCount: 0,
            previousPrompt: shot.prompt || '',
            previousFraming: shot.shotFraming || '',
        };
        map.set(shot.id, entry);
    }
    return entry;
}

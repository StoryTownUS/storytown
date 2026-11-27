/* ═══════════════════════════════════════════════════════════════
   useProjectEvents — Subscribe to project-store mutation events
   
   The project-store emits events (shot_added, scene_updated, etc.)
   but nothing listens. This hook provides a clean React API for
   any component to subscribe to specific event types.
   
   Usage:
     useProjectEvents('shot_updated', (event) => {
         console.log(`Shot ${event.shotId} was updated!`);
     });
     
     // Subscribe to multiple events:
     useProjectEvents(['shot_added', 'shot_deleted'], (event) => {
         console.log('Shot list changed:', event.type);
     });
   
   Foundation for MiroFish integration — agents will subscribe
   to these events to react in real-time.
   ═══════════════════════════════════════════════════════════════ */

import { useEffect, useRef } from 'react';
import { useProjectStore, type ProjectEvent } from '@/stores/project-store';

type ProjectEventType = ProjectEvent['type'];

/**
 * Subscribe to one or more project-store event types.
 * Handles subscribe/unsubscribe lifecycle automatically.
 * The callback is stable (doesn't cause re-subscriptions on re-render).
 */
export function useProjectEvents(
    eventTypes: ProjectEventType | ProjectEventType[],
    callback: (event: ProjectEvent) => void,
): void {
    const callbackRef = useRef(callback);
    callbackRef.current = callback;

    const subscribe = useProjectStore((s) => s.subscribe);

    useEffect(() => {
        const types = Array.isArray(eventTypes) ? eventTypes : [eventTypes];
        const typeSet = new Set(types);

        const unsubscribe = subscribe((event: ProjectEvent) => {
            if (typeSet.has(event.type)) {
                callbackRef.current(event);
            }
        });

        return unsubscribe;
    // Stringify allows stable dependency — re-subscribe only when types change
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [subscribe, JSON.stringify(eventTypes)]);
}

/**
 * Subscribe to ALL project-store events.
 * Useful for logging, debugging, or MiroFish agent bridges.
 */
export function useProjectEventStream(
    callback: (event: ProjectEvent) => void,
): void {
    const callbackRef = useRef(callback);
    callbackRef.current = callback;

    const subscribe = useProjectStore((s) => s.subscribe);

    useEffect(() => {
        const unsubscribe = subscribe((event: ProjectEvent) => {
            callbackRef.current(event);
        });
        return unsubscribe;
    }, [subscribe]);
}

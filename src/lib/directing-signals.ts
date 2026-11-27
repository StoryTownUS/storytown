/* ═══════════════════════════════════════════════════════════════
   Directing Signals — the creator's authorship record

   Each meaningful creative decision in Story Town (keep, try another,
   prompt change, take switch, a stale shot left alone) is written down
   as a structured signal. It is YOUR record of how you directed the
   film: proof of authorship, and the history the Assistant Director
   reads to follow your intent.

   Who sees it:
     - The record belongs to its creator. Row-level security on
       `directing_signals` lets a user read/write ONLY their own rows
       (supabase/migrations/010_research_consent.sql).
     - Research is a separate, opt-in choice, OFF by default:
       Settings → Plan → "Contribute my directing decisions to research
       (anonymized)" (user_tiers.research_consent). Only while it is on
       is a copy contributed to `research_signals`; exports read the
       anonymized view (no user/project/shot ids). Turning it off
       deletes every contributed copy. Your own record stays.

   Signal types:
     accept     — "Keep This" (you kept the take)
     reject     — "Try Another" (you sent it back)
     override   — prompt edit + regenerate (what you changed)
     comparison — switched from Take A → Take C (which take you picked)
     defer      — left a stale shot alone for 5+ min

   Privacy (Authorship Phase 1): the server keeps a signal's CONTENT (snapshot,
   delta, alternatives) only while research consent is on; otherwise just the
   kind of decision, ids and timing. The creator's proof is the authorship
   record (src/lib/authorship/, salted fingerprints on their own device).
   NOTE: this capture is mounted only on the retired Studio page; the live app
   records decisions through hooks/use-authorship-capture.ts.

   Storage: append-only, Supabase `directing_signals` (author-only RLS).
   One row per signal. No mutations. Ever.
   ═══════════════════════════════════════════════════════════════ */

/* ─── Signal Types ─── */

export type SignalIntent =
    | 'accept'      // "Keep This" — the take you chose
    | 'reject'      // "Try Another" — flags what doesn't work
    | 'override'    // prompt edit → what you changed
    | 'comparison'  // Take A → Take C — which take you picked
    | 'defer';      // stale shot left alone 5+ min

export interface DirectingSignal {
    id: string;
    projectId: string;
    sceneId: string;
    shotId: string;

    /** The creative decision */
    intent: SignalIntent;

    /** Full shot state at decision time — what you were looking at when you decided */
    snapshot: ShotSnapshot;

    /** What changed — only for 'override' signals */
    delta?: OverrideDelta;

    /** For 'comparison' — which alternatives were available */
    alternatives?: ComparisonData;

    /** Time signal — not secondary, this IS the confidence score */
    timing: TimingData;

    /** When this happened */
    createdAt: number;
}

/** Full ShotRow state at the moment of decision.
 *  Includes prompt, bible refs, cinematography, media ref.
 *  Not a diff: the record keeps the complete context of the decision. */
export interface ShotSnapshot {
    prompt: string;
    action: string;
    characterIds: string[];
    locationId: string | null;
    shotFraming: string | null;
    movement: string | null;
    emotion: string | null;
    beatType: string;
    hasVideo: boolean;
    hasAudio: boolean;
    /** Generation hash at decision time */
    generationHash: string | null;
    /** Voiceover hash at decision time */
    voiceoverHash: string | null;
}

/** What the user changed before regenerating */
export interface OverrideDelta {
    field: string;          // 'prompt' | 'shotFraming' | 'characterIds' etc.
    before: string;
    after: string;
}

/** When user switches between takes/versions */
export interface ComparisonData {
    rejectedTakeCount: number;   // how many were seen before choosing
    selectedIndex: number;       // which one was picked (0-indexed)
    totalAvailable: number;      // how many alternatives existed
}

/** How long the decision took — part of the record of how the shot was directed. */
export interface TimingData {
    /** ms from when the shot was presented to when user decided */
    decisionDurationMs: number;
    /** ms the stale badge was visible before action (defer detection) */
    staleDurationMs: number | null;
    /** Was this the first decision or a revision? */
    revisionCount: number;
}

/* ─── Signal Builder ─── */

import type { ShotRow } from '@/lib/schema';
import { isPersonalMode } from '@/lib/personal-mode';

/**
 * Build a ShotSnapshot from current ShotRow state.
 * Captures the full context at the moment of decision.
 */
export function snapshotFromShot(shot: ShotRow): ShotSnapshot {
    return {
        prompt: shot.prompt || '',
        action: shot.action || '',
        characterIds: shot.characterIds || [],
        locationId: shot.locationId || null,
        shotFraming: shot.shotFraming || null,
        movement: shot.movement || null,
        emotion: shot.emotion || null,
        beatType: shot.beatType || 'standard',
        hasVideo: !!shot.media?.videoRef,
        hasAudio: !!shot.media?.audioRef,
        generationHash: shot.generationHash || null,
        voiceoverHash: shot.voiceoverHash || null,
    };
}

/**
 * Create a DirectingSignal.
 * 
 * This is the core capture function. Every decision in the Studio
 * passes through here. The signal is immediately added to the buffer
 * for batched persistence.
 */
export function createSignal(params: {
    projectId: string;
    sceneId: string;
    shotId: string;
    intent: SignalIntent;
    shot: ShotRow;
    timing: TimingData;
    delta?: OverrideDelta;
    alternatives?: ComparisonData;
}): DirectingSignal {
    return {
        id: crypto.randomUUID(),
        projectId: params.projectId,
        sceneId: params.sceneId,
        shotId: params.shotId,
        intent: params.intent,
        snapshot: snapshotFromShot(params.shot),
        delta: params.delta,
        alternatives: params.alternatives,
        timing: params.timing,
        createdAt: Date.now(),
    };
}

/* ─── Signal Buffer (batched persistence) ─── */

const BUFFER: DirectingSignal[] = [];
const FLUSH_INTERVAL_MS = 30_000;  // flush every 30s
let _flushTimer: ReturnType<typeof setInterval> | null = null;

/**
 * Add a signal to the buffer.
 * Signals are batched and flushed to Supabase periodically
 * or on page unload for data safety.
 */
export function captureSignal(signal: DirectingSignal): void {
    // Personal mode: directing signals go to our research service only — nothing is kept or sent from here.
    if (isPersonalMode()) return;
    BUFFER.push(signal);
    console.log(`[directing] Captured: ${signal.intent} on shot ${signal.shotId.slice(0, 8)} (${signal.timing.decisionDurationMs}ms)`);

    // Start flush timer if not running
    if (!_flushTimer) {
        _flushTimer = setInterval(flushSignals, FLUSH_INTERVAL_MS);
    }
}

/**
 * Flush all buffered signals to Supabase.
 * Called periodically and on page unload.
 * Idempotent — safe to retry.
 */
export async function flushSignals(): Promise<void> {
    if (BUFFER.length === 0) return;

    const batch = BUFFER.splice(0, BUFFER.length);

    try {
        const { getSupabase } = await import('@/lib/supabase');
        const supabase = getSupabase();
        const { data: { session } } = await supabase.auth.getSession();

        if (!session?.user) {
            // No auth — store locally for later sync
            console.warn(`[directing] No auth — ${batch.length} signals held locally`);
            BUFFER.unshift(...batch);  // put them back
            return;
        }

        const rows = batch.map(s => ({
            id: s.id,
            project_id: s.projectId,
            user_id: session.user.id,
            scene_id: s.sceneId,
            shot_id: s.shotId,
            intent: s.intent,
            snapshot: s.snapshot,
            delta: s.delta || null,
            alternatives: s.alternatives || null,
            timing: s.timing,
            created_at: new Date(s.createdAt).toISOString(),
        }));

        const { error } = await supabase
            .from('directing_signals')
            .upsert(rows, { onConflict: 'id', ignoreDuplicates: true });

        if (error) {
            console.error(`[directing] Flush failed:`, error.message);
            BUFFER.unshift(...batch);  // retry next cycle
        } else {
            console.log(`[directing] Flushed ${batch.length} signals`);
        }
    } catch (err) {
        console.error('[directing] Flush error:', err);
        BUFFER.unshift(...batch);
    }
}

/**
 * Register page unload handler to flush remaining signals.
 * Call once on app mount.
 */
export function initSignalCapture(): void {
    if (typeof window === 'undefined') return;

    // Flush on page close/navigate
    window.addEventListener('beforeunload', async () => {
        if (BUFFER.length > 0) {
            // sendBeacon can't set custom headers — embed the access token
            // in the body so the server route can verify the session.
            let accessToken: string | null = null;
            try {
                const { getSupabase } = await import('@/lib/supabase');
                const supabase = getSupabase();
                const { data: { session } } = await supabase.auth.getSession();
                accessToken = session?.access_token || null;
            } catch { /* best-effort */ }

            if (!accessToken) return;  // can't auth → don't send

            const payload = JSON.stringify({ signals: BUFFER, accessToken });
            navigator.sendBeacon?.('/api/directing-signals', payload);
        }
    });

    // Flush on visibility change (tab switch)
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden' && BUFFER.length > 0) {
            flushSignals();
        }
    });

    console.log('[directing] Signal capture initialized');
}

/* ═══════════════════════════════════════════════════════════════
   Story Town — the ONE "being made" look on a card (owner decision 2026-11-13: honest job progress).

   Reads the job list (src/stores/job-status-store.ts) by the card's target id and shows the SAME
   words the top bar and the AD read (src/lib/job-status/job-status.ts phaseLine):
     In line · 2nd → Making · 47% (real steps only) | Making · 1:12 + "usually about 2 min (your last 6 runs)"
     → "taking longer than usual" → Saving and checking → Didn't work (red, reason + billed?).
   A % shows ONLY when the engine reported real steps. No invented ramp — the old `simulatedPercent`
   (95 % in 60 s whatever the job did, "stuck at 99 %") is gone. With no job in the list (a runner that
   doesn't report yet) it shows time only: "Making · 1:12". Time always moves.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import React, { useEffect, useRef, useState } from 'react';
import { appToast } from '@/hooks/use-app-toast';
import { useJobFor } from '@/stores/job-status-store';
import { clock, phaseLine, type Job, type PhaseLine } from '@/lib/job-status/job-status';
import '@/styles/generation-progress.css';

export type GenerationStatus = 'idle' | 'queued' | 'running' | 'success' | 'failed';

export interface GenerationProgressProps {
    /** The card's own status (used when the job list has nothing for `targetId`). */
    status: GenerationStatus;
    /** The thing being made, by id (shot / storyboard shot / Bible entry / card) — its job in the list wins. */
    targetId?: string;
    /** A REAL percent from the engine (0–100). Never pass an invented one. */
    percentComplete?: number;
    /** Plain words for the fallback (no job listed). */
    statusText?: string;
    /** When the run started (Date.now()) — the fallback's clock. */
    startedAt?: number;
    /** Error message for failed state */
    error?: string;
    /** Retry callback for failed state */
    onRetry?: () => void;
    /** Kept for old call sites; the look is one now (the theme's accent). */
    accentColor?: string;
    size?: 'compact' | 'default';
}

/** Re-render every second while something is running — time never freezes. */
function useNow(on: boolean): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!on) return;
        setNow(Date.now());
        const t = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(t);
    }, [on]);
    return now;
}

/** Pure: what to show when the list has no job for this card (time only — never a guessed %). */
export function fallbackLine(p: Pick<GenerationProgressProps, 'status' | 'percentComplete' | 'statusText' | 'startedAt' | 'error'>, now: number): PhaseLine | null {
    if (p.status === 'idle' || p.status === 'success') return null;
    if (p.status === 'failed') return { title: 'Didn’t work', sub: p.error || p.statusText || 'the engine gave no reason', bar: { kind: 'none' } };
    if (p.status === 'queued') return { title: 'In line', sub: p.statusText || 'waits for the one before it', bar: { kind: 'sweep' } };
    if (p.percentComplete != null) {
        const pct = Math.max(0, Math.min(100, Math.round(p.percentComplete)));
        return { title: `Making · ${pct}%`, sub: p.statusText ?? '', bar: { kind: 'real', pct } };
    }
    return { title: p.startedAt ? `Making · ${clock((now - p.startedAt) / 1000)}` : 'Making', sub: p.statusText ?? '', bar: { kind: 'sweep' } };
}

export function ProgressBody({ line, size = 'default', onRetry }: { line: PhaseLine; size?: 'compact' | 'default'; onRetry?: () => void }) {
    const failed = line.bar.kind === 'none' && /Didn/.test(line.title);
    return (
        <div className={`gen-progress-overlay${failed ? ' gen-progress-overlay--failed' : ''}${size === 'compact' ? ' gen-progress-overlay--compact' : ''}`} role="status" aria-live="polite">
            <div className="gen-progress-title">{line.title}</div>
            {line.sub && <div className="gen-progress-sub">{line.sub}</div>}
            {line.bar.kind !== 'none' && (
                <div className={`gen-progress-bar gen-progress-bar--${line.bar.kind}`}>
                    <i style={line.bar.kind === 'real' || line.bar.kind === 'estimate' ? { width: `${Math.min(100, line.bar.pct ?? 0)}%` } : undefined} />
                </div>
            )}
            {failed && onRetry && <button className="gen-progress-retry-btn" onClick={onRetry}>Try again</button>}
        </div>
    );
}

export default function GenerationProgress(props: GenerationProgressProps) {
    const job: Job | undefined = useJobFor(props.targetId);
    const running = job ? job.phase !== 'failed' : props.status === 'running' || props.status === 'queued';
    const now = useNow(running);
    const line = job ? phaseLine(job, now) : fallbackLine(props, now);

    // Toast once on the transition into failed (loud).
    const failed = job ? job.phase === 'failed' : props.status === 'failed';
    const was = useRef(failed);
    useEffect(() => {
        if (failed && !was.current) appToast.error(line?.sub || props.error || 'It didn’t work');
        was.current = failed;
    }, [failed]); // eslint-disable-line react-hooks/exhaustive-deps

    if (!line) return null;
    // A card that already shows its own result (status success/idle) doesn't keep an old red job on top.
    if (job && job.phase === 'failed' && props.status !== 'failed') return null;
    return <ProgressBody line={line} size={props.size} onRetry={props.onRetry} />;
}

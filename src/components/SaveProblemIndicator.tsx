'use client';
/* Top bar: "Not saved" — shown ONLY while the film's last save to this computer failed (BIG SAVE 2026-11-13).
   The words are the real cause (project-data-store `saveFailureWords`); the Bell has the same line. Click = the Bell. */
import { useSaveProblem } from '@/lib/project-data-store';
import { useErrorLogStore } from '@/stores/error-log-store';

export function SaveProblemIndicator() {
    const problem = useSaveProblem();
    if (!problem) return null;
    return (
        <button className="app-header-icon-btn" data-save-problem title={problem} aria-label={`Not saved: ${problem}`}
            onClick={() => useErrorLogStore.getState().setOpen(true)}
            style={{ color: 'var(--destructive, #e5484d)', fontSize: 12, fontWeight: 600, padding: '0 8px', width: 'auto' }}>
            Not saved
        </button>
    );
}

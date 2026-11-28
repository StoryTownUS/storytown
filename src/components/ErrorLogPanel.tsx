'use client';

import { useRef, useEffect, useState } from 'react';
import { useErrorLogStore, kindOf, bellLook, bellFor, BELL_FLASH_MS, APP_WIDE, type ErrorLogEntry } from '@/stores/error-log-store';
import { useProjectStore } from '@/stores/project-store';
import { IconlyHoverIcon } from '@/components/icons/IconlyHoverIcon';
import { ICONLY_PICKS } from '@/components/icons/iconly-picks-data';
import { FREE_ICONS, FREE_ICON_PICKS } from '@/components/icons/free-icon-picks';
import { useJobStatus } from '@/stores/job-status-store';
import { Button } from '@/components/ui/button';
import { SETTINGS_TABS } from '@/lib/settings-tabs';

/** A Bell line about a GPU job ("Seems stuck — …") carries its job id: Cancel this job while it still runs
 *  (the ONE door lib/job-status/gpu-cancel.ts askCancelGpuJob — asks first). Gone/ended → no button. */
function CancelJobButton({ jobId }: { jobId: string }) {
    const live = useJobStatus((s) => { const j = s.jobs[jobId]; return !!j?.comfyUrl && (j.phase === 'making' || j.phase === 'waiting'); });
    if (!live) return null;
    return <Button variant="destructive-foreground" size="sm" className="error-log-entry-cancel"
        onClick={() => void import('@/lib/job-status/gpu-cancel').then((m) => m.askCancelGpuJob(jobId))}>Cancel this job</Button>;
}

/**
 * Error Log Panel — slide-out panel showing past errors/warnings.
 * Triggered from the header bell icon.
 */
export default function ErrorLogPanel() {
    const { entries: all, isOpen, setOpen, clearAll } = useErrorLogStore();
    // H10/KF-17: only the open project's lines (+ app-wide); old lines with no project once under "Earlier".
    const pid = useProjectStore((s) => (s.project?.id ? String(s.project.id) : APP_WIDE));
    const { mine: entries, earlier } = bellFor(all, pid);
    // KR-3: re-check the fixable lines against the live project whenever the Bell opens.
    useEffect(() => {
        if (isOpen) void import('@/lib/bell-recheck').then((m) => m.recheckBell()).catch((e) => console.error('[bell] re-check failed', e));
    }, [isOpen]);
    const panelRef = useRef<HTMLDivElement>(null);

    // Close on outside click
    useEffect(() => {
        if (!isOpen) return;
        const handler = (e: MouseEvent) => {
            if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
                // Don't close if clicking the trigger button
                const trigger = document.getElementById('error-log-trigger');
                if (trigger?.contains(e.target as Node)) return;
                setOpen(false);
            }
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [isOpen, setOpen]);

    // Close on Escape
    useEffect(() => {
        if (!isOpen) return;
        const handler = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setOpen(false);
        };
        document.addEventListener('keydown', handler);
        return () => document.removeEventListener('keydown', handler);
    }, [isOpen, setOpen]);

    if (!isOpen) return null;

    const formatTime = (ts: number) => {
        const d = new Date(ts);
        return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    };

    const formatRelative = (ts: number) => {
        const diff = Date.now() - ts;
        if (diff < 60_000) return 'just now';
        if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
        return `${Math.floor(diff / 3_600_000)}h ago`;
    };

    const row = (entry: ErrorLogEntry) => (
                        <div key={entry.id} className={`error-log-entry ${kindOf(entry)}${entry.resolved ? ' resolved' : ''}`}>
                            <div className="error-log-entry-header">
                                <span className="error-log-entry-icon">
                                    {kindOf(entry) === 'success' ? (
                                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><polyline points="20 6 9 17 4 12" /></svg>
                                    ) : kindOf(entry) === 'info' ? (
                                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><circle cx="12" cy="12" r="10" /><line x1="12" y1="16" x2="12" y2="12" /><line x1="12" y1="8" x2="12.01" y2="8" /></svg>
                                    ) : kindOf(entry) === 'warning' ? (
                                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                                            <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                                            <line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" />
                                        </svg>
                                    ) : (
                                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                                            <circle cx="12" cy="12" r="10" /><line x1="15" y1="9" x2="9" y2="15" /><line x1="9" y1="9" x2="15" y2="15" />
                                        </svg>
                                    )}
                                </span>
                                <span className="error-log-entry-message">{entry.message}{entry.count && entry.count > 1 ? ` ×${entry.count}` : ''}{entry.resolved ? ' · fixed now' : ''}</span>
                                <span className="error-log-entry-time" title={formatTime(entry.timestamp)}>
                                    {formatRelative(entry.timestamp)}
                                </span>
                            </div>
                            {entry.detail && (isRawLog(entry.detail) ? (
                                <details className="error-log-entry-detail"><summary>Details</summary><pre>{entry.detail}</pre></details>
                            ) : (
                                <div className="error-log-entry-detail">{entry.detail}</div>
                            ))}
                            {entry.jobId && <CancelJobButton jobId={entry.jobId} />}
                            {entry.opens && <Button variant="outline" size="sm" className="error-log-entry-cancel" data-testid="bell-opens-settings"
                                onClick={() => { setOpen(false); void import('@/components/assistant-director/ADPersonaMenu').then((m) => m.openSettingsOn(entry.opens!)); }}>
                                Open Settings → {SETTINGS_TABS.find((t) => t.id === entry.opens)?.label ?? 'Settings'}</Button>}
                            {entry.source && entry.source !== 'warning' && entry.source !== 'error' && (
                                <span className="error-log-entry-source">{entry.source}</span>
                            )}
                        </div>);

    return (
        <div className="error-log-panel" ref={panelRef}>
            <div className="error-log-header">
                <div className="error-log-title">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                        <line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" />
                    </svg>
                    <span>Notifications</span>
                    <span className="error-log-count">{entries.length}</span>
                </div>
                <div className="error-log-actions">
                    {entries.length + earlier.length > 0 && (
                        <button className="error-log-clear" onClick={clearAll} title="Clear all">
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                            </svg>
                            Clear
                        </button>
                    )}
                    <button className="error-log-close" onClick={() => setOpen(false)}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                        </svg>
                    </button>
                </div>
            </div>

            <div className="error-log-body">
                {entries.length + earlier.length === 0 ? (
                    <div className="error-log-empty">
                        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ opacity: 0.3 }}>
                            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                            <polyline points="22 4 12 14.01 9 11.01" />
                        </svg>
                        <span>Nothing yet</span>
                    </div>
                ) : (
                    <>
                        {entries.map(row)}
                        {earlier.length > 0 && <div className="error-log-earlier">Earlier (other projects)</div>}
                        {earlier.map(row)}
                    </>
                )}
            </div>
        </div>
    );
}

// ponytail: "raw log" = several lines or long; such a detail (a GPU setup log) starts collapsed under "Details".
const isRawLog = (d: string) => d.includes('\n') || d.length > 200;

/**
 * Trigger button for the Bell — the ICON is the signal (owner 2026-11-14, `bellLook`):
 * red + unread-error count · amber (stays) · green/blue ~2 s flash · nothing. Opening marks all read.
 */
export function ErrorLogTrigger() {
    const { entries: all, flash, isOpen, setOpen } = useErrorLogStore();
    const pid = useProjectStore((s) => (s.project?.id ? String(s.project.id) : APP_WIDE));
    const entries = bellFor(all, pid).mine.filter((e) => !e.resolved); // the icon = this project's open lines only
    const [now, setNow] = useState(() => Date.now());
    // re-read the look when a flash ends, so the tone class leaves with it
    useEffect(() => {
        if (!flash) return;
        const t = setTimeout(() => setNow(Date.now()), BELL_FLASH_MS + 50);
        return () => clearTimeout(t);
    }, [flash]);
    const look = bellLook(entries, flash, Math.max(now, flash?.at ?? 0));

    return (
        <button
            id="error-log-trigger"
            className={`app-header-icon-btn error-log-trigger${look.tone ? ` tone-${look.tone}` : ''}`}
            onClick={() => setOpen(!isOpen)}
            title={look.label}
            aria-label={look.label}
            data-bell-tone={look.tone ?? 'none'}
        >
            <IconlyHoverIcon gif={ICONLY_PICKS.notifications.gif} png={ICONLY_PICKS.notifications.png} size={15} alt="" />
            {look.tone && <span key={look.tone === 'success' || look.tone === 'info' ? flash?.at : look.tone} className={FREE_ICONS ? 'error-log-tone error-log-tone--free' : 'error-log-tone'} aria-hidden="true">{FREE_ICONS && <FREE_ICON_PICKS.notifications size={15} strokeWidth={1.75} />}</span>}
            {look.errors > 0 && (
                <span className="error-log-badge" aria-hidden="true">{look.errors > 9 ? '9+' : look.errors}</span>
            )}
        </button>
    );
}

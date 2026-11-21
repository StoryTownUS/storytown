'use client';
/* ═══════════════════════════════════════════════════════════════
   Top bar: "2 making · 1 waiting" (honest job progress, owner 2026-11-13). Every page, every engine.
   Hidden when nothing runs. Click = a small list (what it's for · engine · its phase line, the SAME
   words the card and the AD read). A row goes to the page where the thing lives (the same
   beginPageSwitch + router.push every nav door uses) and opens the shot card for a Muybridge shot.
   READ-ONLY on the job list — except the once-per-app rehydrate (resumable shots back in the list,
   cut-off shots said plainly), which lives in segment-jobs.ts — and Cancel (GPU ACTIVITY, owner GO 2026-11-15):
   a running/waiting GPU job's row has "Cancel" → the ONE door lib/job-status/gpu-cancel.ts askCancelGpuJob (asks
   first). Its row also shows what went in (SentThumb: the picture / clip's first frame + the words on hover).
   ═══════════════════════════════════════════════════════════════ */

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { beginPageSwitch } from '@/components/ui/page-loader';
import { useJobStatus, dismissJob } from '@/stores/job-status-store';
import { jobsSummary, phaseLine, isActive, shownJobs, type GpuSent, type Job } from '@/lib/job-status/job-status';
import { withComfyAccessTokenParam } from '@/lib/studio-bridge/comfy-auth';
import { useCloudGpuStore } from '@/lib/cloud-gpu/cloud-gpu';
import { Button } from '@/components/ui/button';
import { ROUTES } from '@/lib/routes';
import './jobs-indicator.css';

function useTick(on: boolean): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!on) return;
        const t = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(t);
    }, [on]);
    return now;
}

/** A GPU job the director can cancel from a row (running / waiting on the GPU). */
export const cancellable = (j: Job) => !!j.comfyUrl && (j.phase === 'making' || j.phase === 'waiting');

/** What went in: the picture / clip's first frame the pod holds (ComfyUI /view, input folder), the words on hover.
 *  The token goes only into the /view link (the GET-only shape comfy-auth allows), from the rental state; never stored. */
export function SentThumb({ sent, url }: { sent?: GpuSent; url?: string }) {
    const rental = useCloudGpuStore((s) => s.rental);
    if (!sent || !url || (!sent.file && !sent.words)) return null;
    const words = sent.words ? `Words sent: ${sent.words}` : 'No words were sent';
    if (!sent.file) return <span className="jobs-indicator__sent-words" title={words}>“{sent.words!.slice(0, 40)}{sent.words!.length > 40 ? '…' : ''}”</span>;
    const q = new URLSearchParams({ filename: sent.file.filename, type: sent.file.type, ...(sent.file.subfolder ? { subfolder: sent.file.subfolder } : {}) });
    const token = rental?.url?.replace(/\/+$/, '') === url ? rental.token : undefined;
    const src = withComfyAccessTokenParam(`${url}/view?${q}`, token);
    const label = `${sent.file.media === 'clip' ? 'The clip' : 'The picture'} sent to the GPU. ${words}`;
    return sent.file.media === 'clip'
        ? <video className="jobs-indicator__thumb" src={`${src}#t=0.1`} muted preload="metadata" title={label} aria-label={label} />
        : <img className="jobs-indicator__thumb" src={src} alt={label} title={label} />; // eslint-disable-line @next/next/no-img-element
}

export function JobsIndicator() {
    const router = useRouter();
    const jobsById = useJobStatus((s) => s.jobs);
    const [open, setOpen] = useState(false);
    useEffect(() => {
        let stop = () => {};
        void import('@/lib/job-status/segment-jobs').then((m) => { stop = m.rehydrateShotJobs(); });
        return () => stop();
    }, []);
    const all = useMemo(() => Object.values(jobsById), [jobsById]);
    const active = all.filter(isActive);
    const now = useTick(active.length > 0 || open);
    const shown = shownJobs(all, now);
    const summary = jobsSummary(active);
    if (!summary && !open) return null;

    const go = (j: Job) => {
        setOpen(false);
        const href = j.target.page ? ROUTES[j.target.page] : null;
        if (href && window.location.pathname !== href) { beginPageSwitch(href); router.push(href); }
        if (j.target.kind === 'shot') void import('@/stores/segment-store').then((m) => m.useSegments.getState().open(j.target.id));
    };

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <button className="app-header-icon-btn jobs-indicator" title="What is being made right now" aria-label={summary || 'Jobs'}>
                    <span className="jobs-indicator__dot" aria-hidden />
                    <span className="jobs-indicator__text">{summary || 'nothing making'}</span>
                </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="st-ctx jobs-indicator__list">
                {shown.length === 0 && <div className="jobs-indicator__empty">Nothing is being made right now.</div>}
                {shown.map((j) => {
                    const p = phaseLine(j, now);
                    const tone = j.phase === 'failed' && !j.cancelled ? ' jobs-indicator__row--failed' : p.title.startsWith('Seems stuck') ? ' jobs-indicator__row--stuck' : '';
                    return (
                        <div key={j.id} className={`jobs-indicator__row${tone}`}>
                            <SentThumb sent={j.sent} url={j.comfyUrl} />
                            <button className="jobs-indicator__go" onClick={() => go(j)} disabled={!j.target.page}
                                title={j.target.page ? 'Go to it' : undefined}>
                                <span className="jobs-indicator__what">{j.what} <span className="jobs-indicator__engine">· {j.engine}</span></span>
                                <span className="jobs-indicator__phase">{p.title} — {p.sub}</span>
                            </button>
                            {cancellable(j) && (
                                <Button variant="destructive-foreground" size="sm" className="jobs-indicator__cancel" title="Cancel this job (asks first)"
                                    onClick={() => void import('@/lib/job-status/gpu-cancel').then((m) => m.askCancelGpuJob(j.id))}>Cancel</Button>
                            )}
                            {j.phase === 'failed' && (
                                <button className="jobs-indicator__x" onClick={() => dismissJob(j.id)} aria-label="Dismiss" title="Dismiss">×</button>
                            )}
                        </div>
                    );
                })}
            </PopoverContent>
        </Popover>
    );
}

export default JobsIndicator;

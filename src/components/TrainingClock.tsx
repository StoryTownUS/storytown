'use client';
/* The top-bar TRAINING LINE (owner 2026-11-19) — next to the GPU clock, LEFT with the page items, never in the fixed
   icon row; the clock's own quiet look (cloud-gpu-clock.css). "● Training 1:12 · step 800 of 2000 · about 1 h 40 left"
   — the SAME words the AD reads (lib/training/training-time.ts trainingLine, one reader). Shows only while a training
   runs. It is also the watcher: every 30 s it reads the run (training-store refresh — saved versions + the newest resume
   set leave the GPU, the "GPU stops soon" warning, the end said ONCE via Bell + AD chat), on any page. Click → the shared
   drop-down: progress, the newest preview, loss, Open the studio, Stop (askConfirm). No prices. Lock: train-safe-lock. */
import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { connectedPod, useTrainingStore } from '@/stores/training-store';
import { trainingLine } from '@/lib/training/training-time';
import { appToast } from '@/hooks/use-app-toast';
import { askConfirm } from '@/components/ui/confirm-host';
import { DropdownMenu, DropdownMenuContent, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import './cloud-gpu-clock.css';
import { goToPage } from '@/components/ui/page-loader';

const TICK_MS = 30_000;

export default function TrainingClock() {
  const job = useTrainingStore((s) => s.job);
  const target = useTrainingStore((s) => s.target);
  const [, force] = useState(0);
  const [readErr, setReadErr] = useState<string | null>(null);
  const router = useRouter();
  const line = trainingLine(job);
  const running = line !== null;

  useEffect(() => {
    if (!running) return;
    let alive = true;
    const tick = () => useTrainingStore.getState().refresh()
      .then(() => { if (alive) setReadErr(null); })
      .catch((e) => { if (alive) setReadErr((e as Error).message); }) // shown in the menu; the run keeps going on the GPU
      .finally(() => { if (alive) force((x) => x + 1); });
    void tick();
    const t = setInterval(tick, TICK_MS);
    return () => { alive = false; clearInterval(t); };
  }, [running, job?.jobId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!line || !job) return null;
  const s = job.status;
  const pct = s?.total ? Math.round((100 * s.step) / s.total) : 0;
  const loss = typeof s?.metrics.loss === 'number' ? s.metrics.loss : null;
  const newest = s?.previews.filter((p) => /\.(mp4|png)$/.test(p.url)).at(-1);
  let src = '';
  try { const pod = connectedPod(); if (newest) src = `${pod.url.replace(/\/+$/, '')}${newest.url}&access_token=${encodeURIComponent(pod.token)}`; } catch { /* no GPU → no preview; the read error says why */ }
  const stop = async () => {
    const yes = await askConfirm({ title: 'Stop training?', message: 'Every version saved so far is kept, and you can continue from the newest saved step later.', okLabel: 'Stop training', danger: true });
    if (yes) useTrainingStore.getState().stop().then(() => appToast.success('Stopping — saved versions are kept')).catch((e) => appToast.error((e as Error).message));
  };

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button type="button" className="app-header-icon-btn cloud-gpu-clock" data-testid="training-clock" aria-label={line}>
          <span aria-hidden="true" className={`cloud-gpu-clock__dot cloud-gpu-clock__dot--${readErr ? 'warn' : 'ready'}`} />
          {line}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-80" aria-label="Training">
        <div className="cloud-gpu-menu__gpu" data-section="training">
          <div className="cloud-gpu-menu__title"><span>{target?.name ?? 'Training'}{job.continuedFrom ? ` · continued from step ${job.continuedFrom}` : ''}</span></div>
          <div className="cloud-gpu-menu__fact" data-testid="training-progress">{s?.total ? `Step ${s.step} of ${s.total} · ${pct}%` : line}</div>
          <div className="cloud-gpu-menu__fact">{loss !== null ? `Loss ${loss.toFixed(3)}` : 'Loss not reported yet'}</div>
          {job.resume && <div className="cloud-gpu-menu__fact">Can continue from step {job.resume.step} (saved in your storage)</div>}
          {job.resumeError && <div className="cloud-gpu-menu__fact cloud-gpu-menu__fact--bad">Resume copy not saved: {job.resumeError}</div>}
          {readErr && <div className="cloud-gpu-menu__fact cloud-gpu-menu__fact--bad">Can&apos;t read the GPU right now: {readErr}</div>}
          {src && (newest!.url.includes('.mp4')
            ? <video className="cloud-gpu-menu__preview" src={src} muted playsInline preload="metadata" aria-label={`Preview at step ${newest!.step}`} />
            : <img className="cloud-gpu-menu__preview" src={src} alt={`Preview at step ${newest!.step}`} />)}
        </div>
        <DropdownMenuSeparator />
        <div className="cloud-gpu-menu__actions" data-section="actions">
          <Button size="sm" variant="outline" onClick={() => goToPage(router, target ? `/training?entity=${encodeURIComponent(target.entityId)}&kind=${target.kind}` : '/training')}>Open the studio</Button>
          <Button size="sm" variant="destructive-foreground" className="cloud-gpu-menu__stop" onClick={() => void stop()}>Stop</Button>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

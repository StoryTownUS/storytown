'use client';
/* The top-bar GPU clock — LEFT, with the page items (owner 2026-11-14), never in the fixed icon row. Shows only while a
   cloud GPU exists. QUIET at rest (owner 2026-11-14): just "● GPU 0:03" — a status dot + the running time, no outline, no
   fill; the dot breathes while working (blue setting up, green ready), steady amber on the idle warning, steady red on a
   failure (cloud-gpu-clock.css). Hover (~250 ms), click OR right-click opens ONE shared drop-down menu (ui/dropdown-menu,
   the ONE MENU LOOK): the status lines as read-only rows, Add 2 hours, Keep it, Cloud GPU settings…, Stop (askConfirm) at
   the bottom. "On your GPU" (owner 2026-11-14): Now · Waiting · Done (last 3) + Show all — the SAME line the AD reads
   (lib/job-status/gpu-line.ts readGpuLine), no prices. GPU ACTIVITY (owner GO 2026-11-15): the Now row carries the pod's
   own progress ("Step 12 of 30 · Sampler (stage 2) · 3 of 9 nodes done"), stuck / loading words, a small picture of
   what went in (JobsIndicator SentThumb); every running / waiting GPU row has "Cancel this job" (gpu-cancel.ts, asks
   first); "Other engines" lists the SAME job list's fal / cloud jobs (jobLine — what the provider said, no %). The time re-renders every minute so it never looks frozen. It is ALSO the watcher: on app open it asks RunPod + the pod (a GPU still running is shown
   loudly), then every 30 s. Idle 20 min (the pod's own "busy" answer) → a reminder (a notice, not an error); 40 min → stop, read back gone.
   A failed setup is stopped at once (it bills). Every end is said ONCE by cloud-gpu `announceGpuEnd` (Bell + AD chat).
   Same actions as Settings and the AD (lib/cloud-gpu/cloud-gpu.ts).
   MENU DESIGN (owner 2026-11-15, item 14) — three clearly different kinds, in this order: A. THE GPU (a compact block: one
   title line "A100 SXM · RunPod" + a status pill, soft-grey facts, "Billing since 12:34" with the long words on hover; no
   pod id on screen — hover only) · B. "On your GPU" (rows: a status dot, the shot + tool in plain words, the time on the
   right; Now shows the progress / the overrun check; Done rows one line each; "Show all" a small text link) · C. ACTIONS
   as real buttons (ui/button): Add 2 hours · Keep it · Settings, and Stop the GPU set apart as a red-outline danger
   button. The label and every row mirror the REAL pod (item 19: the aria label reads the gate's live answer, never a
   menu read from minutes ago; opening the menu asks the pod at once). Lock: gpu-clock-menu-lock.
   GPU SPLIT (owner 2026-11-20): ONE clock per GPU — `role="shots"` (the default) and `role="training"`, side by side,
   each its own watcher / idle rule / Stop. Two at once → "Shots GPU 0:03" · "Training GPU 0:12"; one alone keeps its look. */
import React, { useEffect, useRef, useState } from 'react';
import {
  announceGpuEnd, gpuEndLine, BILLING_STARTED, billingLine, cloudGpuStatus, extendCloudGpu, gpuLabel, idleDecision, keepGpu, stopCloudGpu,
  useCloudGpuStore, IDLE_STOP_MIN, IDLE_WARN_MIN, type GpuEnd, ROLE_NAME, rentalOf, type GpuRole,
} from '@/lib/cloud-gpu/cloud-gpu';
import { appToast } from '@/hooks/use-app-toast';
import { askConfirm } from '@/components/ui/confirm-host';
import { openSettingsOn } from '@/components/assistant-director/ADPersonaMenu';
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { readGpuLine, nowWords, nowTime, nowDetail, waitingWords, doneWords, type GpuLine } from '@/lib/job-status/gpu-line';
import { Button } from '@/components/ui/button';
import { settingUpLine, setupStepWords, setupLongLine, setupStuckLine, VIDEO_READY_WORDS } from '@/lib/cloud-gpu/cloud-gpu';
import { useJobStatus } from '@/stores/job-status-store';
import { gpuHoldsUnsaved } from '@/stores/training-store';
import { jobLine, shownJobs, ordinal } from '@/lib/job-status/job-status';
import { SentThumb, cancellable } from '@/components/JobsIndicator';
import './cloud-gpu-clock.css';

const TICK_MS = 30_000;
const HOVER_OPEN_MS = 250;
const HOVER_CLOSE_MS = 300;
const LINE_MS = 5_000; // the "On your GPU" read while the menu is open

/** The clock's "On your GPU" rows (the SAME line the AD reads — gpu-line.ts): Now · Waiting · Done (last 3 unless all). */
export function gpuLineRows(l: GpuLine, now: number, all: boolean): string[] {
  const w = all ? l.waiting : l.waiting.slice(0, 3);
  const d = all ? l.done : l.done.slice(0, 3);
  return [
    `Now · ${l.now ? nowWords(l.now) : 'nothing running'}`,
    ...(l.waiting.length ? w.map((x) => `Waiting · ${waitingWords(x)}`) : ['Waiting · nothing']),
    ...(!all && l.waiting.length > w.length ? [`Waiting · +${l.waiting.length - w.length} more`] : []),
    ...d.map((x) => `Done · ${doneWords(x, now)}`),
  ];
}

/** B. "On your GPU" as rows (item 14): a dot, the plain shot + tool, the time on the right; Now carries a detail line. */
export interface GpuJobRow { key: string; id?: string; dot: 'run' | 'wait' | 'ok' | 'bad' | 'idle'; text: string; time: string; detail?: string; title?: string }
export function gpuJobRows(l: GpuLine, now: number, all: boolean): GpuJobRow[] {
  const w = all ? l.waiting : l.waiting.slice(0, 3);
  const d = all ? l.done : l.done.slice(0, 3);
  const n = l.now;
  const bad = n && (n.stuck?.kind === 'stuck' || (n.overrun && n.overrun.verdict !== 'working'));
  return [
    n ? { key: `now:${n.id}`, id: n.id, dot: bad ? 'bad' : 'run', text: `Now · ${n.what}`, time: nowTime(n), detail: nowDetail(n) || undefined }
      : { key: 'now', dot: 'idle', text: 'Now · nothing running', time: '' },
    ...w.map((x): GpuJobRow => ({ key: `w:${x.id}`, id: x.id, dot: 'wait', text: `${ordinal(x.place)} · ${x.what}`, time: x.where === 'gpu' ? 'in line on the GPU' : 'held by the app', title: waitingWords(x) })),
    ...(!all && l.waiting.length > w.length ? [{ key: 'w:more', dot: 'wait' as const, text: `+${l.waiting.length - w.length} more waiting`, time: '' }] : []),
    ...d.map((x): GpuJobRow => ({ key: `d:${x.id}:${x.endedAt}`, dot: x.ok ? 'ok' : 'bad', text: `${x.ok ? 'Landed' : 'Failed'} · ${x.what}${x.ok ? '' : ` — ${x.reason ?? 'no reason was recorded'}`}`,
      time: doneWords(x, now).split(' · ')[2]?.split(' — ')[0] ?? '', title: doneWords(x, now) })),
  ];
}

/** A. The GPU's status pill: green Ready · amber Setting up / Stopping · red Problem. */
export function gpuPill(r: { phase: string; detail: string; kitInstalling?: boolean }): { kind: 'ok' | 'warn' | 'bad'; word: string } {
  if (r.phase === 'failed' || /STILL RUNNING|not answering/i.test(r.detail)) return { kind: 'bad', word: 'Problem' };
  if (r.phase === 'ready') return { kind: 'ok', word: r.kitInstalling ? 'Ready for video' : 'Ready' };
  return { kind: 'warn', word: r.phase === 'stopping' ? 'Stopping' : 'Setting up' };
}
const hm = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`);

/** The dot's look per state: breathing = working fine, steady = look at me. */
export function clockDot(r: { phase: string }, idle: 'none' | 'warn' | 'stop'): 'setup' | 'ready' | 'warn' | 'failed' {
  if (r.phase === 'failed') return 'failed';
  if (idle !== 'none') return 'warn';
  return r.phase === 'ready' ? 'ready' : 'setup';
}

/** Settings → Access → Run your own server (where the Cloud GPU panel lives), scrolled into view. */
function openCloudGpuSettings() {
  openSettingsOn('access');
  setTimeout(() => document.querySelector('[data-testid="access-server"]')?.scrollIntoView({ block: 'start' }), 150);
}

const askCancel = (id: string) => void import('@/lib/job-status/gpu-cancel').then((m) => m.askCancelGpuJob(id));

export default function CloudGpuClock({ role = 'shots' }: { role?: GpuRole } = {}) {
  const rental = useCloudGpuStore((s) => (role === 'training' ? s.training : s.rental));
  const both = useCloudGpuStore((s) => !!s.rental && !!s.training);
  const shots = role === 'shots';
  const word = shots ? (both ? ROLE_NAME.shots : 'GPU') : ROLE_NAME.training; // the button's word
  const named = shots ? 'cloud GPU' : 'training GPU';
  const jobsById = useJobStatus((s) => s.jobs);
  const [open, setOpen] = useState(false);
  const [, force] = useState(0);
  const [line, setLine] = useState<{ line: GpuLine; note?: string } | null>(null);
  const [lineErr, setLineErr] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const stopping = useRef(false);
  const announced = useRef(false);
  const byHover = useRef(false); // opened by hover → closes when the pointer leaves; a click pins it open
  const hoverT = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hoverOpen = () => { clearTimeout(hoverT.current); if (!open) hoverT.current = setTimeout(() => { byHover.current = true; setOpen(true); }, HOVER_OPEN_MS); };
  const hoverLeave = () => { clearTimeout(hoverT.current); if (byHover.current) hoverT.current = setTimeout(() => { byHover.current = false; setOpen(false); }, HOVER_CLOSE_MS); };
  const onOpenChange = (o: boolean) => { clearTimeout(hoverT.current); byHover.current = false; setOpen(o); };
  useEffect(() => { // item 19: the menu mirrors the REAL pod — a closed menu forgets its read; opening asks the pod at once
    if (!open) { setLine(null); return; }
    void cloudGpuStatus(role).then(() => force((n) => n + 1)).catch(() => { /* the 30-s watcher says a failure loudly */ });
  }, [open]);

  useEffect(() => { // the clock moves every minute even if a status call hangs
    if (!rental) return;
    const t = setInterval(() => force((n) => n + 1), 60_000);
    return () => { clearInterval(t); clearTimeout(hoverT.current); };
  }, [rental?.podId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { // "On your GPU": read while the menu is open (read-only — never submits, never holds the GPU)
    if (!open || !rental || !shots) return; // the training GPU has no ComfyUI queue (its run = the Training line)
    let alive = true;
    const read = () => readGpuLine().then((r) => { if (alive) { setLine(r); setLineErr(null); } })
      .catch((e) => { if (alive) setLineErr(`Could not read your GPU's line: ${(e as Error).message}`); });
    void read();
    const t = setInterval(read, LINE_MS);
    return () => { alive = false; clearInterval(t); };
  }, [open, rental?.podId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!rental) return;
    let alive = true;
    const tick = async () => {
      try {
        const r = await cloudGpuStatus(role);
        if (!alive || !r) return;
        if (!announced.current) { // app open: a GPU that is still running (and billing) is never a quiet surprise
          announced.current = true;
          appToast.warning(`A ${named} is ${r.phase === 'ready' ? 'running' : 'still setting up'}: ${gpuLabel(r.gpu, r.gpuName)} on RunPod — ${billingLine(r.rentedAt)}. ${BILLING_STARTED}`);
        }
        const stopNow = async (end: GpuEnd) => {
          if (stopping.current) return;
          stopping.current = true;
          const before = rentalOf(role) ?? r; // its failStep / log / rate, kept for the line
          try { await stopCloudGpu(role, gpuEndLine(end, before)); announceGpuEnd(end, before); } // Usage row = the same end line
          catch (e) { announceGpuEnd(end, before, (e as Error).message); } // still running → red, loud, said in the AD chat too
          finally { stopping.current = false; }
        };
        if (r.phase === 'failed') return void stopNow('setup-failed'); // a failed setup is an ERROR notice (gpuEndKind), never green
        // a training GPU holding a saved version that is not in storage yet is never idle-stopped (that deletes it)
        if (!shots && gpuHoldsUnsaved(r.url)) return;
        const d = idleDecision(r);
        if (d === 'stop') return void stopNow('idle');
        if (d === 'warn' && !r.idleWarned) {
          useCloudGpuStore.getState().set({ idleWarned: true }, role);
          // A NOTICE (the Bell's info line), never an error-log entry (owner 2026-11-14); the 40-min stop stays loud.
          if (shots) appToast.info(`The cloud GPU has been idle ${IDLE_WARN_MIN} min — it stops in ${IDLE_STOP_MIN - IDLE_WARN_MIN} min unless you keep it (GPU clock ▾ → Keep it).`);
          else appToast.info(`The training GPU has been idle ${IDLE_WARN_MIN} min — it stops in ${IDLE_STOP_MIN - IDLE_WARN_MIN} min unless you keep it (Training GPU clock ▾ → Keep it).`);
          setOpen(true);
        }
      } catch (e) {
        // a vanished pod was already said by cloudGpuStatus (announceGpuEnd) and the rental cleared — say anything else
        if (alive && rentalOf(role)) appToast.error(`${shots ? 'Cloud GPU' : ROLE_NAME.training}: ${(e as Error).message}`);
      }
      force((n) => n + 1);
    };
    void tick();
    const t = setInterval(tick, TICK_MS);
    return () => { alive = false; clearInterval(t); };
  }, [rental?.podId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!rental) return null;
  const mins = Math.floor((Date.now() - Date.parse(rental.rentedAt)) / 60_000);
  const idleMin = rental.idleSince ? Math.round((Date.now() - rental.idleSince) / 60_000) : 0;
  const state = rental.phase === 'ready'
    ? (rental.busyWith.length ? `Busy · ${rental.busyWith[0]}` : rental.kitInstalling ? VIDEO_READY_WORDS : `Idle ${idleMin} min`)
    : rental.phase === 'failed' ? 'Setup failed' : rental.phase === 'stopping' ? 'Stopping…' : 'Setting up';
  const idle = idleDecision(rental);
  const dot = clockDot(rental, idle);
  const time = `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}`;
  const act = (p: Promise<unknown>, ok: string) => p.then(() => appToast.success(ok)).catch((e) => appToast.error((e as Error).message));
  const stop = async () => {
    const yes = await askConfirm({ title: `Stop the ${named}?`, message: 'Anything not saved to your project is lost with it.', okLabel: 'Stop the GPU', danger: true });
    if (yes) void act(stopCloudGpu(role), `${shots ? 'Cloud GPU' : ROLE_NAME.training} stopped — checked: it is gone`);
  };
  const pill = gpuPill(rental);
  const since = new Date(rental.rentedAt);
  const sinceHm = `${String(since.getHours()).padStart(2, '0')}:${String(since.getMinutes()).padStart(2, '0')}`;
  // A. THE GPU — facts only, soft grey; the long billing words + the pod id on hover (never on screen).
  const facts: { text: string; title?: string; tone?: 'warn' | 'bad' }[] = [
    rental.phase === 'ready' || rental.phase === 'stopping'
      ? { text: `Running ${hm(mins)}${rental.minutesLeft !== null ? ` · stops itself in ${hm(rental.minutesLeft)}` : ''}` }
      : rental.phase === 'failed' ? { text: `Setup failed: ${setupStepWords(rental.failStep)}`, title: rental.detail, tone: 'bad' }
      : { text: `${settingUpLine(rental)}${rental.minutesLeft !== null ? ` · stops itself in ${hm(rental.minutesLeft)}` : ''}` },
    ...(rental.phase === 'ready' && rental.kitInstalling ? [{ text: VIDEO_READY_WORDS }] : []),
    ...(setupLongLine(rental) ? [{ text: setupLongLine(rental)!, tone: 'warn' as const }] : []),
    ...(setupStuckLine(rental) ? [{ text: setupStuckLine(rental)!, title: rental.logTail, tone: 'warn' as const }] : []),
    ...(rental.phase === 'ready' && /not answering/i.test(rental.detail) ? [{ text: 'The GPU software is not answering (it may be restarting) — renders can’t start', tone: 'bad' as const }] : []),
    ...(/STILL RUNNING/.test(rental.detail) ? [{ text: rental.detail, tone: 'bad' as const }] : []),
    ...(rental.freeGb !== undefined ? [{ text: `${rental.freeGb} GB free` }] : []),
    { text: `Billing since ${sinceHm}`, title: `${billingLine(rental.rentedAt).replace(/^b/, 'B')}. ${BILLING_STARTED}` },
    ...(idle === 'warn' ? [{ text: `Idle ${idleMin} min — it stops in ${Math.max(0, IDLE_STOP_MIN - idleMin)} min unless you keep it`, tone: 'warn' as const }] : []),
  ];
  const liveLabel = rental.phase === 'ready' ? rental.detail.replace(/^ready · /, '') : state; // the gate's LIVE answer (item 19)
  const rows = line ? gpuJobRows(line.line, Date.now(), showAll) : [];

  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange} modal={false}>
      <DropdownMenuTrigger asChild>
        <button type="button" className="app-header-icon-btn cloud-gpu-clock" data-testid={shots ? 'cloud-gpu-clock' : 'training-gpu-clock'} data-dot={dot}
          onPointerEnter={hoverOpen} onPointerLeave={hoverLeave}
          onPointerDown={(e) => { if (open && byHover.current) { e.preventDefault(); byHover.current = false; } }} // a click on a hover-open menu pins it
          onContextMenu={(e) => { e.preventDefault(); onOpenChange(true); }}
          aria-label={`${shots ? 'Cloud GPU' : ROLE_NAME.training} ${gpuLabel(rental.gpu, rental.gpuName)}, ${state}, ${liveLabel}, running ${mins} minutes, ${billingLine(rental.rentedAt)}`}>
          <span aria-hidden="true" className={`cloud-gpu-clock__dot cloud-gpu-clock__dot--${dot}`} />
          {word} {time}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-88" aria-label={shots ? 'Cloud GPU' : ROLE_NAME.training}
        onPointerEnter={() => clearTimeout(hoverT.current)} onPointerLeave={hoverLeave}>
        <div className="cloud-gpu-menu__gpu" data-section="gpu">
          <div className="cloud-gpu-menu__title" title={`RunPod pod ${rental.podId}`}>
            <span>{gpuLabel(rental.gpu, rental.gpuName)} · RunPod</span>
            <span className={`cloud-gpu-menu__pill cloud-gpu-menu__pill--${pill.kind}`} data-testid="gpu-pill">{pill.word}</span>
          </div>
          {facts.map((f) => <div key={f.text} className={`cloud-gpu-menu__fact${f.tone ? ` cloud-gpu-menu__fact--${f.tone}` : ''}`} title={f.title}>{f.text}</div>)}
        </div>
        {shots && <><DropdownMenuSeparator />
        <div data-section="jobs">
          <DropdownMenuLabel data-testid="gpu-line">On your GPU</DropdownMenuLabel>
          {lineErr ? <div className="cloud-gpu-menu__fact cloud-gpu-menu__fact--bad">{lineErr}</div>
            : !line ? <div className="cloud-gpu-menu__fact">Reading…</div>
            : <>
              {rows.map((r) => {
                const job = r.id ? jobsById[r.id] : undefined;
                return (
                  <div key={r.key} className="cloud-gpu-menu__job" title={r.title}>
                    <div className="cloud-gpu-menu__jobline">
                      <span aria-hidden="true" className={`cloud-gpu-menu__dot cloud-gpu-menu__dot--${r.dot}`} />
                      {job && <SentThumb sent={job.sent} url={job.comfyUrl} />}
                      <span className="cloud-gpu-menu__jobtext">{r.text}</span>
                      {r.time && <span className="cloud-gpu-menu__time">{r.time}</span>}
                    </div>
                    {(r.detail || (job && cancellable(job))) && (
                      <div className={`cloud-gpu-menu__detail${r.dot === 'bad' ? ' cloud-gpu-menu__fact--bad' : ''}`}>
                        {r.detail && <span>{r.detail}</span>}
                        {job && cancellable(job) && <Button size="text" variant="link" className="cloud-gpu-menu__cancel" onClick={() => askCancel(job.id)}>Cancel this job</Button>}
                      </div>)}
                  </div>
                );
              })}
              {line.note && <div className="cloud-gpu-menu__fact">{line.note}</div>}
              {(line.line.waiting.length > 3 || line.line.done.length > 3) && (
                <Button size="text" variant="link" className="cloud-gpu-menu__link" onClick={() => setShowAll((a) => !a)}>{showAll ? 'Show less' : 'Show all'}</Button>)}
            </>}
          {(() => { // the SAME job list the "N making" button reads: fal / cloud jobs, with what the provider said (no %)
            const other = shownJobs(Object.values(jobsById)).filter((j) => !j.comfyUrl);
            return other.length ? <>
              <DropdownMenuLabel>Other engines</DropdownMenuLabel>
              {other.map((j) => <div key={j.id} className="cloud-gpu-menu__job"><div className="cloud-gpu-menu__jobline"><span className="cloud-gpu-menu__jobtext">{jobLine(j)}</span></div></div>)}
            </> : null;
          })()}
        </div></>}
        <DropdownMenuSeparator />
        <div className="cloud-gpu-menu__actions" data-section="actions">
          {rental.phase === 'ready' && <Button size="sm" variant="outline" onClick={() => void act(extendCloudGpu(2, role), '2 hours added')}>Add 2 hours</Button>}
          {idle === 'warn' && <Button size="sm" variant="outline" onClick={() => keepGpu(role)}>Keep it</Button>}
          <Button size="sm" variant="outline" onClick={() => { onOpenChange(false); openCloudGpuSettings(); }}>Settings</Button>
          <Button size="sm" variant="destructive-foreground" className="cloud-gpu-menu__stop" onClick={() => { onOpenChange(false); void stop(); }}>Stop the GPU</Button>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

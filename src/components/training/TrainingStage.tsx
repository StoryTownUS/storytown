'use client';
/** Training: live progress read from the GPU (never guessed), previews, add time, stop. Each saved version is
 *  copied to the user's storage as soon as it exists (owner item 1) — the store's refresh() does it and reads it back. */
import { useEffect, useRef, useState } from 'react';
import { canContinue, connectedPod, useTrainingStore } from '@/stores/training-store';
import { TrainError } from '@/lib/training/training-gate';
import { minutesToFinish, n } from '@/lib/training/training-time';
import { appToast } from '@/hooks/use-app-toast';
import { askConfirm } from '@/components/ui/confirm-host';
import { Help } from './Help';
import { lastActivityLine, previewRows, trainStepLines, trainStuckLine, type PreviewRow } from '@/lib/training/training-live';
import { clipPreviewUrl } from '@/lib/training/training-storage';

const PHASES = [['downloading', 'Downloading clips'], ['configuring', 'Setting up'], ['preprocessing', 'Preparing'], ['training', 'Training'], ['done', 'Done']] as const;
const ORDER = ['queued', 'downloading', 'configuring', 'preprocessing', 'training', 'done'];
const POLL_MS = 15_000;

/** Train / Continue with the hours check: a run that would not fit the GPU's time left offers "Add N hours" (the GPU
 *  clock's own extend) and then tries again — never starts a run the lifetime would kill. */
export async function withHours(run: () => Promise<unknown>): Promise<boolean> {
  try {
    await run();
    return true;
  } catch (e) {
    if (!(e instanceof TrainError && e.kind === 'too-long' && e.addHours)) throw e;
    const h = e.addHours;
    const yes = await askConfirm({ title: 'Not enough GPU time', message: e.message, okLabel: `Add ${h} hour${h === 1 ? '' : 's'} and start` });
    if (!yes) return false;
    await useTrainingStore.getState().extend(h);
    await run();
    return true;
  }
}

export function TrainingStage({ onDone }: { onDone: () => void }) {
  const job = useTrainingStore((s) => s.job);
  const refresh = useTrainingStore((s) => s.refresh);
  const stop = useTrainingStore((s) => s.stop);
  const extend = useTrainingStore((s) => s.extend);
  const [readError, setReadError] = useState<string | null>(null);
  const [lossHistory, setLossHistory] = useState<number[]>([]);
  const status = job?.status;
  const ended = !!job?.ended || (!!status && ['done', 'failed', 'stopped'].includes(status.phase));

  useEffect(() => {
    if (!job || ended) return;
    let alive = true;
    const tick = async () => {
      try {
        const s = await refresh();
        if (!alive) return;
        setReadError(null);
        if (typeof s.metrics.loss === 'number') setLossHistory((h) => [...h.slice(-199), s.metrics.loss as number]);
      } catch (e) {
        if (alive) setReadError((e as Error).message); // loud: never a frozen bar that looks alive
      }
    };
    void tick();
    const t = setInterval(tick, POLL_MS);
    return () => { alive = false; clearInterval(t); };
  }, [job?.jobId, ended, refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!job) return <div className="trs-panel"><p className="trs-hint" style={{ margin: 0 }}>No training run yet — finish Setup and press Train.</p></div>;
  const pct = status?.total ? Math.round((100 * status.step) / status.total) : 0;
  const toFinish = status ? minutesToFinish(status, Date.now() / 1000) : null;
  const left = toFinish === null ? null : Math.round(toFinish);
  const resumable = canContinue(job);
  const elapsed = Math.round((Date.now() - job.startedAt) / 60000);
  const at = status ? ORDER.indexOf(status.phase) : 0;
  let pod: { url: string; token: string } | null = null;
  try { pod = connectedPod(); } catch { /* shown below as the read error */ }
  const fileUrl = (rel: string) => (pod ? `${pod.url.replace(/\/+$/, '')}${rel}&access_token=${encodeURIComponent(pod.token)}` : '');
  const loss = typeof status?.metrics.loss === 'number' ? status.metrics.loss : null;
  const max = Math.max(...lossHistory, 0.0001);
  const points = lossHistory.map((v, i) => `${(i / Math.max(lossHistory.length - 1, 1)) * 120},${28 - (v / max) * 26}`).join(' ');
  const askStop = async () => {
    if (await askConfirm({ message: 'Stop training? Every version saved so far is kept.', okLabel: 'Stop training', danger: true })) stop().then(() => appToast.success('Stopping — saved versions are kept')).catch((e) => appToast.error(e.message));
  };
  const stopButton = <button className="trs-btn trs-btn--danger" disabled={ended} onClick={askStop}>Stop · keep versions</button>;
  const stepLines = status?.steps?.length ? trainStepLines(status) : null;
  const activity = status ? lastActivityLine(status) : null;
  const stuck = status ? trainStuckLine(status) : null;
  const rows = status ? previewRows(status, job.choices, job.tests) : [];

  return (
    <div className="trs-col" style={{ gap: 16 }}>
      <div className="trs-panel trs-col" style={{ gap: 12 }}>
        <div className="trs-row" style={{ justifyContent: 'space-between' }}>
          <h2 className="trs-h">Training · run {job.jobId}</h2>
          <div className="trs-row">
            <button className="trs-btn" disabled={ended} onClick={() => extend(2).then((m) => appToast.success(`GPU time added — ${m} minutes left`)).catch((e) => appToast.error(e.message))}>Add 2 hours</button>
            {stopButton}
            {resumable && <button className="trs-btn trs-btn--primary" data-testid="continue-training" onClick={() => withHours(() => useTrainingStore.getState().continueTraining())
              .then((ok) => ok && appToast.success(`Continuing from step ${n(job.resume!.step)}`)).catch((e) => appToast.error(e.message))}>Continue from step {n(job.resume!.step)}</button>}
            {ended && <button className="trs-btn trs-btn--primary" onClick={onDone}>Pick a version</button>}
          </div>
        </div>
        {readError && <p className="trs-err" style={{ margin: 0, fontSize: 12 }}>Can&apos;t read the GPU right now: {readError}. Training keeps running there; this page retries every 15 s.</p>}
        {job.ended === 'paused' && <p className="trs-warn" style={{ margin: 0, fontSize: 12 }}>The GPU stopped before the training finished.{resumable ? ` Continue from step ${n(job.resume!.step)} — on the connected GPU, with the same settings.` : ' No resumable step was saved.'}</p>}
        {job.resumeError && <p className="trs-err" style={{ margin: 0, fontSize: 12 }}>The resume copy was not saved ({job.resumeError}) — if the GPU stops now, the run continues from the last one that was.</p>}
        {status?.phase === 'failed' && <p className="trs-err" style={{ margin: 0, fontSize: 12 }}>Training failed: {status.error ?? 'no reason given by the trainer'}. Saved versions (if any) are below.</p>}
        {stepLines ? (
          // the pod's own steps (train_api.py `_live`, from Lightricks' hooks) — same look as the GPU setup list
          <ol data-testid="train-steps" className="trs-mono" style={{ listStyle: 'none', margin: 0, padding: 0, fontSize: 12, fontVariantNumeric: 'tabular-nums', display: 'grid', gap: 2 }}>
            {stepLines.map((l, i) => <li key={status!.steps![i].id} className={l.startsWith('✗') ? 'trs-err' : l.startsWith('■') ? 'trs-warn' : l.startsWith('✓') ? 'trs-ok' : undefined}
              style={{ opacity: l.startsWith('○') ? 0.55 : 1 }}>{l}</li>)}
          </ol>
        ) : <div className="trs-row" style={{ gap: 6, fontSize: 11 }}>
          {PHASES.map(([id, label], i) => {
            const n = ORDER.indexOf(id);
            const state = status?.phase === id ? 'now' : n < at ? 'done' : 'next';
            return <span key={id} style={{ padding: '2px 8px', borderRadius: 3, border: `1px solid ${state === 'now' ? 'var(--trs-char)' : 'var(--trs-line2)'}`,
              color: state === 'now' ? 'var(--trs-chartx)' : state === 'done' ? 'var(--trs-ok)' : 'var(--trs-dim2)' }} data-i={i}>{state === 'done' ? '✓ ' : ''}{label}</span>;
          })}
          {status?.phase === 'stopped' && <span className="trs-warn">Stopped</span>}
        </div>}
        {!ended && activity && <p className="trs-hint" style={{ margin: 0 }} data-testid="train-last-activity">{activity}</p>}
        {!ended && stuck && (
          <div role="alert" data-testid="train-stuck" className="trs-warn trs-col" style={{ gap: 6, fontSize: 12 }}>
            <div><strong>{stuck}</strong> — the GPU is still billing. Look at the details; stop it if nothing moves.</div>
            <div className="trs-row">{stopButton}</div>
            {status?.log_tail && <details><summary>Details</summary><pre className="trs-mono" style={{ whiteSpace: 'pre-wrap', fontSize: 11, margin: 0 }}>{status.log_tail}</pre></details>}
          </div>
        )}
        {status?.phase === 'failed' && status.log_tail && <details className="trs-hint" style={{ fontSize: 12 }}><summary>Details (the trainer&apos;s last lines)</summary>
          <pre className="trs-mono" style={{ whiteSpace: 'pre-wrap', fontSize: 11, margin: 0 }}>{status.log_tail}</pre></details>}
        <div className="trs-bar" style={{ height: 6 }}><div style={{ width: `${pct}%`, background: 'var(--trs-char)' }} /></div>
        <div className="trs-stats">
          <div className="trs-stat"><div className="trs-hint">Step</div><div className="trs-mono" style={{ fontSize: 16, marginTop: 4 }}>{status ? `${status.step} / ${status.total ?? '…'}` : 'asking the GPU…'}</div></div>
          <div className="trs-stat"><div className="trs-hint" style={{ display: 'flex', alignItems: 'center' }}>Loss · from the trainer<Help id="loss" /></div>
            {loss !== null ? <><div className="trs-mono" style={{ fontSize: 16, marginTop: 4 }}>{loss.toFixed(3)}</div>
              {lossHistory.length > 1 && <svg width="100%" height="28" viewBox="0 0 120 28" preserveAspectRatio="none" aria-hidden="true"><polyline points={points} fill="none" stroke="var(--trs-char)" strokeWidth="1.5" /></svg>}</>
              : <div className="trs-hint" style={{ marginTop: 4 }}>not reported yet</div>}
          </div>
          <div className="trs-stat"><div className="trs-hint">Time left · measured</div><div className="trs-mono" style={{ fontSize: 16, marginTop: 4 }}>{left === null ? 'after the first steps' : `about ${left} min`}</div></div>
          <div className="trs-stat"><div className="trs-hint">Running for</div><div className="trs-mono" style={{ fontSize: 16, marginTop: 4 }}>{elapsed} min</div></div>
        </div>
        <p className="trs-hint" style={{ margin: 0 }}>Close this page whenever you like — training runs on the GPU. Come back here to see where it is.</p>
      </div>

      <div className="trs-panel">
        <h3 className="trs-h" style={{ marginBottom: 12 }}>Saved versions · copied to your storage as they appear</h3>
        {!status?.checkpoints.length && <p className="trs-hint" style={{ margin: 0 }}>The first version is saved after {useTrainingStore.getState().choices.preview_every ?? 'a few hundred'} steps.</p>}
        <div className="trs-row">
          {status?.checkpoints.map((s) => (
            <span key={s} className="trs-rail trs-mono" style={{ fontSize: 11 }}>
              step {s} · {job.published[s] ? <span className="trs-ok">in your storage ({Math.round(job.published[s].bytes / 1024 ** 2)} MB)</span>
                : job.publishErrors[s] ? <span className="trs-err">not saved: {job.publishErrors[s]}</span> : <span className="trs-hint">copying…</span>}
            </span>
          ))}
        </div>
      </div>

      <div className="trs-panel">
        <h3 className="trs-h" style={{ marginBottom: 12 }}>Previews — one row per test, left to right as it learns</h3>
        {!rows.length && <p className="trs-hint" style={{ margin: 0 }}>No previews: no test clips set aside for this run.</p>}
        <div className="trs-col" style={{ gap: 12 }}>
          {rows.map((r) => <Filmstrip key={r.index} row={r} fileUrl={fileUrl} />)}
        </div>
      </div>
    </div>
  );
}

const CELL = { flex: '0 0 200px', width: 200 } as const;

/** One test: the original (the stored clip it was made from, else the prompt) then step 0 → 250 → 500 …, newest scrolled in. */
function Filmstrip({ row, fileUrl }: { row: PreviewRow; fileUrl: (rel: string) => string }) {
  const strip = useRef<HTMLDivElement>(null);
  const newest = row.cells.at(-1)?.step;
  useEffect(() => { strip.current?.scrollTo({ left: strip.current.scrollWidth, behavior: 'smooth' }); }, [newest, row.making]);
  return (
    <div className="trs-col" style={{ gap: 4 }} data-testid={`filmstrip-${row.index}`}>
      <div className="trs-hint" style={{ fontSize: 11 }}>Test {row.index}{row.prompt ? ` · “${row.prompt.length > 120 ? `${row.prompt.slice(0, 120)}…` : row.prompt}”` : ''}</div>
      <div ref={strip} className="trs-row" style={{ gap: 8, overflowX: 'auto', flexWrap: 'nowrap', paddingBottom: 4 }}>
        <Original row={row} />
        {row.cells.map((c) => (
          <div key={c.step} className="trs-card" style={CELL}>
            <div className="trs-thumb"><video src={fileUrl(c.url)} controls preload="metadata" playsInline /></div>
            <div className="trs-mono trs-hint" style={{ padding: '6px 8px' }}>step {c.step}</div>
          </div>
        ))}
        {row.making !== null && (
          <div className="trs-card" style={CELL}>
            <div className="trs-thumb">making…</div>
            <div className="trs-mono trs-hint" style={{ padding: '6px 8px' }}>step {row.making}</div>
          </div>
        )}
      </div>
    </div>
  );
}

/** The first cell: the stored clip (a signed viewing link, never saved), or the prompt it was asked for. Loud if the link fails. */
function Original({ row }: { row: PreviewRow }) {
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!row.clipPath) return;
    let alive = true;
    clipPreviewUrl(row.clipPath).then((u) => alive && setUrl(u)).catch((e) => alive && setErr((e as Error).message));
    return () => { alive = false; };
  }, [row.clipPath]);
  return (
    <div className="trs-card" style={CELL}>
      <div className="trs-thumb">
        {row.clipPath ? (url ? <video src={url} controls preload="metadata" playsInline /> : err ? <span className="trs-err" style={{ padding: 8 }}>{err}</span> : 'loading…')
          : <span style={{ padding: 8, fontSize: 11, overflow: 'hidden' }}>{row.prompt ?? 'no prompt recorded for this test'}</span>}
      </div>
      <div className="trs-mono trs-hint" style={{ padding: '6px 8px' }}>{row.clipPath ? 'the original' : 'the prompt · no clip'}</div>
    </div>
  );
}

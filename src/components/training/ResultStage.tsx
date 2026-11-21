'use client';
/** Result: pick a saved version, try it on the GPU, name it, keep it (attached to the Story Bible entry by id).
 *  "Kept" only after the version is read back from the user's storage with the same size (HONESTY step 2). */
import { useState } from 'react';
import { useTrainingStore } from '@/stores/training-store';
import { useCloudGpuStore } from '@/lib/cloud-gpu/cloud-gpu';
import { appToast } from '@/hooks/use-app-toast';

export function ResultStage() {
  const st = useTrainingStore();
  const job = st.job;
  const steps = job?.status?.checkpoints ?? [];
  const [pick, setPick] = useState<number | null>(st.chosenStep ?? steps[Math.floor((steps.length - 1) * 0.75)] ?? null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [lora, setLora] = useState<string | null>(null);
  const shots = useCloudGpuStore((g) => g.rental); // "Put on my GPU" = the SHOTS GPU (from storage) — the training GPU has no ComfyUI
  const kept = st.target ? st.kept[st.target.entityId] ?? [] : [];

  if (!job || !steps.length) return <div className="trs-panel"><p className="trs-hint" style={{ margin: 0 }}>No saved versions yet — they appear while training runs.</p></div>;
  const run = async (what: () => Promise<void>) => { setBusy(true); try { await what(); } catch (e) { appToast.error((e as Error).message); } finally { setBusy(false); } };

  return (
    <div className="trs-col" style={{ gap: 16 }}>
      <div className="trs-panel trs-col" style={{ gap: 12 }}>
        <h2 className="trs-h">Pick a version</h2>
        <p style={{ margin: 0, color: 'var(--trs-dim)' }}>Every saved step is a candidate. Later is not always better — pick the one that looks most like the actor without copying your clips. The 3 held-back clips are the fair test.</p>
        <div className="trs-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))' }}>
          {steps.map((s) => (
            <button key={s} aria-pressed={pick === s} className={`trs-preset ${pick === s ? 'trs-preset--on' : ''}`} onClick={() => setPick(s)}>
              <span className="trs-mono" style={{ display: 'block' }}>step {s}</span>
              <span className={job.published[s] ? 'trs-ok' : 'trs-warn'} style={{ fontSize: 11 }}>{job.published[s] ? 'in your storage' : 'not in your storage yet'}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="trs-split">
        <div className="trs-panel trs-col" style={{ flex: '1 1 420px', minWidth: 0 }}>
          <h3 className="trs-h">Try it before you keep it</h3>
          <p className="trs-hint" style={{ margin: 0 }}>Puts this version (from your storage) on your shots GPU so any LTX card in Muybridge can use it (its LoRA menu). Write the trigger word <span className="trs-mono">{st.choices.trigger}</span> in the prompt.</p>
          {!shots ? <p className="trs-warn" data-testid="put-needs-shots" style={{ margin: 0 }}>Rent a shots GPU to use it (Settings → Cloud GPU).</p>
            : <button className="trs-btn" disabled={pick === null || busy || shots.phase !== 'ready' || !job.published[pick]} onClick={() => run(async () => { const n = await st.tryVersion(pick!); setLora(n); appToast.success(`On your shots GPU as ${n}`); })}>
              {shots.phase !== 'ready' ? `Shots GPU ${shots.phase === 'failed' ? 'failed — rent it again' : 'not ready yet'}` : pick !== null && !job.published[pick] ? `Step ${pick} is not in your storage yet` : `Put step ${pick} on my shots GPU`}</button>}
          {lora && <span className="trs-ok" style={{ fontSize: 12 }}>Ready on the GPU: <span className="trs-mono">{lora}</span></span>}
        </div>
        <div className="trs-panel trs-col" style={{ flex: '1 1 320px', minWidth: 0, gap: 12 }}>
          <h3 className="trs-h">Keep it</h3>
          <label className="trs-col" style={{ gap: 4 }}><span className="trs-hint">Name this version</span>
            <input className="trs-input" value={name} placeholder={`${st.target?.name ?? ''} v${kept.length + 1}`} onChange={(e) => setName(e.target.value)} />
          </label>
          <button className="trs-btn trs-btn--primary" disabled={pick === null || busy || !job.published[pick]}
            onClick={() => run(async () => { const k = await st.keepVersion(pick!, name); appToast.success(`Kept "${k.name}" for ${st.target?.name} (checked in your storage)`); })}>Use this one</button>
          <span className="trs-hint">Kept with {st.target?.name}. Earlier versions stay in the history below.</span>
          {kept.length > 0 && (
            <div className="trs-col" style={{ gap: 4 }}>
              {kept.slice().reverse().map((k) => <span key={k.path + k.keptAt} className="trs-mono" style={{ fontSize: 11 }}>{k.name} · step {k.step} · {Math.round(k.bytes / 1024 ** 2)} MB</span>)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

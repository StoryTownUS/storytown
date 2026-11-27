'use client';
/* Settings → Run your own server → Cloud GPU → "Rent a cloud GPU" (Stage 2). Calls the SAME actions as the AD's
   tools (src/lib/cloud-gpu/cloud-gpu.ts). The card says what will happen BEFORE the click — GPU · RunPod · hours ·
   setup time — never a price (owner's no-prices rule). Pro only. On ready, the Cloud GPU machine above fills itself.
   The RunPod key's ONE home is the top of this panel (owner 2026-11-13: "a different kind" of key, not in Access → Keys):
   same KeyLines row, same key bag field, same Check. No Working key → no GPU list read, picker + Rent grayed.
   GPU SPLIT (owner 2026-11-20): two GPUs, separate, at the same time. Settings rents the SHOTS GPU (no "For" choice —
   "both" is gone); the TRAINING GPU is rented from the Training Studio with the SAME `RentForm` (role="training") and
   shown with the SAME `RentalCard` — both listed here, each with its own Stop. */
import React, { useEffect, useMemo, useState } from 'react';
import { getProviderConfig, type UserProviderConfig } from '@/lib/providerStore';
import {
  canRentGpu, DEFAULT_GPU_ID, extendCloudGpu, gpuLabel, listGpus, rentCardLine, rentCloudGpu, stopCloudGpu, useCloudGpuStore, type GpuOffer,
  setupWords, ROLE_NAME, type GpuRole, setupStepLines, lastActivityLine, setupStuckLine,
} from '@/lib/cloud-gpu/cloud-gpu';
import { CLOUD_GPU_PROVIDERS, DEFAULT_HF_SECRET_NAME, MAX_POD_DISK_GB, MIN_POD_DISK_GB, checkCloudGpuKey, diskForProfile, diskRefusal } from '@/lib/cloud-gpu/providers';
import KeyLines from '@/components/settings/KeyLines';
import type { OrgGroup } from '@/components/settings/OrgCard';
import { keyStatus, keyTail, loadKeyChecks, type KeyChecks } from '@/lib/settings-ui';
import { appToast } from '@/hooks/use-app-toast';

import { StSelect } from '@/components/ui/select';
import { DEFAULT_STUCK_MIN, LOADING_STUCK_MIN } from '@/lib/job-status/job-status';
import { isPersonalMode, PERSONAL_GPU_LINE } from '@/lib/personal-mode';
const HOURS = [1, 2, 3, 4, 6, 8, 12];

const GPU_PROVIDER = CLOUD_GPU_PROVIDERS[0]; // RunPod — the one rented-GPU provider today

export default function RentGpuPanel({ config, onChange }: { config: UserProviderConfig; onChange: (next: UserProviderConfig) => void }) {
  const field = GPU_PROVIDER.keyField;
  const key = config[field]?.trim() || undefined;
  const [checks, setChecks] = useState<KeyChecks>(() => loadKeyChecks());
  const keyWorks = keyStatus(key, checks[field]).kind === 'working';
  const group = useMemo<OrgGroup>(() => ({
    organization: GPU_PROVIDER.name, manifests: [], envVar: GPU_PROVIDER.envVar, signupUrl: GPU_PROVIDER.signupUrl,
    aggregator: false, comingSoon: false, blurb: GPU_PROVIDER.blurb,
    check: () => { const cfg = getProviderConfig(); return checkCloudGpuKey(GPU_PROVIDER.id, cfg, cfg.runpodHfSecret); },
  }), []);

  const rental = useCloudGpuStore((s) => s.rental);
  const training = useCloudGpuStore((s) => s.training);
  const paid = canRentGpu();
  // The actions save the GPU's address/token straight to settings; keep this open panel's copy in step with it.
  useEffect(() => { onChange(getProviderConfig()); }, [rental?.phase, rental === null]); // eslint-disable-line react-hooks/exhaustive-deps

  const keyBlock = (
    <>
      <KeyLines
        groups={[group]}
        keyFor={() => key}
        fieldFor={() => field}
        onSaveKey={(_g, k) => { onChange({ ...config, [field]: k?.trim() || undefined }); return true; }}
        onChecked={(f, k, ok) => setChecks((c) => ({ ...c, [f]: { ok, tail: keyTail(k), at: Date.now() } }))}
      />
      <div className="stw-kr" data-testid="runpod-hf-secret">
        <span className="p">RunPod Secret name<small>holds your Hugging Face token</small></span>
        <span className="stw-fld">
          <input
            type="text"
            aria-label="RunPod Secret name for your Hugging Face token"
            spellCheck={false}
            autoComplete="off"
            placeholder={DEFAULT_HF_SECRET_NAME}
            value={config.runpodHfSecret ?? ''}
            onChange={(e) => onChange({ ...config, runpodHfSecret: e.target.value.trim() || undefined })}
          />
        </span>
        <span />
        <small style={{ gridColumn: '1 / -1', color: 'var(--stw-tx3)', fontSize: 11 }}>
          Create it once at runpod.io → Secrets. StoryTown never sees your Hugging Face token.
        </small>
      </div>
    </>
  );

  if (isPersonalMode()) {
    return <>{keyBlock}<p className="stw-err" style={{ opacity: 0.75 }} data-testid="rent-gpu-personal">{PERSONAL_GPU_LINE}</p></>;
  }
  if (!paid) {
    return <>{keyBlock}<p className="stw-err" style={{ opacity: 0.75 }}>Rent a cloud GPU · <strong>Pro</strong> — part of the Pro plan (Settings → Plan).</p></>;
  }
  return (
    <div className="stw-fld" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
      {keyBlock}
      <strong data-testid="gpu-role-shots">{ROLE_NAME.shots}</strong>
      {rental ? <RentalCard role="shots" config={config} onChange={onChange} /> : <>
        {!keyWorks && <p className="stw-err" style={{ margin: 0 }} data-testid="rent-needs-key">{key ? 'Check your RunPod key above (it must say Working) to rent.' : 'Add your RunPod key above to rent.'}</p>}
        <RentForm role="shots" config={config} onChange={onChange} keyWorks={keyWorks} />
      </>}
      <strong data-testid="gpu-role-training">{ROLE_NAME.training}</strong>
      {training ? <RentalCard role="training" config={config} onChange={onChange} />
        : <p style={{ margin: 0, opacity: 0.8 }}>Not rented — rent it from the Training Studio (Ready to train?). It runs at the same time as the shots GPU and stops itself when training ends.</p>}
    </div>
  );
}

/** ONE GPU's rent form (GPU list at RunPod's live rates, most hours, your $/h limit, disk, the card line, Rent) — Settings
 *  (shots) and the Training Studio (training) use this same one. */
export function RentForm({ role, config, onChange, keyWorks }: { role: GpuRole; config: UserProviderConfig; onChange: (next: UserProviderConfig) => void; keyWorks: boolean }) {
  const lastError = useCloudGpuStore((s) => (role === 'training' ? s.trainingLastError : s.lastError));
  const [hours, setHours] = useState(3);
  const [cap, setCap] = useState('2.5');
  const [busy, setBusy] = useState(false);
  const [gpus, setGpus] = useState<GpuOffer[] | null>(null);
  const [gpusError, setGpusError] = useState<string | null>(null);
  const [gpuId, setGpuId] = useState(DEFAULT_GPU_ID);
  const profile = role === 'training' ? 'train' : 'render';
  const diskGb = diskForProfile(profile, config); // shots: ONE setting (the AD's rent reads the same); training: what training needs
  const diskBad = diskRefusal(diskGb, profile);
  // RunPod's live market (owner 2026-11-13: "offer current market rates, not only the A100") — read when the form opens.
  const loadGpus = () => { setGpusError(null); listGpus().then(setGpus).catch((e) => setGpusError((e as Error).message)); };
  useEffect(() => { if (keyWorks) loadGpus(); }, [keyWorks]); // eslint-disable-line react-hooks/exhaustive-deps
  const picked = gpus?.find((g) => g.id === gpuId);
  // the limit follows the GPU picked (its rate now + 20%) until the user types their own
  const [capTouched, setCapTouched] = useState(false);
  useEffect(() => { if (picked && !capTouched) setCap(String(Math.ceil(picked.pricePerHour * 1.2 * 10) / 10)); }, [picked?.id, picked?.pricePerHour]); // eslint-disable-line react-hooks/exhaustive-deps
  const rent = async () => {
    setBusy(true);
    try {
      await rentCloudGpu({ maxHours: hours, maxPricePerHour: Number(cap), role, gpu: gpuId, diskGb });
      appToast.success(`${ROLE_NAME[role]} rented — setting up (${setupWords(gpuId, role === 'training' ? 'boot-train' : 'boot')})`);
    } catch (e) { appToast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
      <fieldset disabled={!keyWorks} style={{ border: 0, padding: 0, margin: 0, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8, opacity: keyWorks ? 1 : 0.5 }}>
      <p style={{ margin: 0 }}>No address to paste: the app rents a GPU on <strong>your</strong> RunPod account, sets it up and connects it {role === 'training' ? 'to the Training Studio (the trainer only — your shots GPU is not touched)' : 'here'}.</p>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span>GPU — RunPod&apos;s rates right now{gpus ? '' : gpusError ? '' : ' (loading…)'}</span>
        <StSelect value={gpuId} onChange={(e) => setGpuId(e.target.value)} aria-label="Which GPU" disabled={!gpus}>
          {([['proven', 'Run live with Storytown'], ['untested', 'Should work — not tested with Storytown yet'], ['too-small', 'Too small for the full LTX pack (needs 80 GB)']] as const).map(([fit, title]) => (
            <optgroup key={fit} label={title}>
              {(gpus ?? []).filter((g) => g.fit === fit).map((g) => (
                <option key={g.id} value={g.id} disabled={fit === 'too-small'}>{g.name} · {g.memoryGb} GB · ${g.pricePerHour.toFixed(2)}/h</option>
              ))}
            </optgroup>
          ))}
        </StSelect>
      </label>
      {gpusError && <p className="stw-err" style={{ margin: 0 }}>Couldn&apos;t read RunPod&apos;s GPU list: {gpusError} <button type="button" className="stw-link" onClick={loadGpus}>Try again</button></p>}
      {picked?.fit === 'untested' && <p style={{ margin: 0, color: '#f59e0b' }}>{picked.name} has never run Storytown&apos;s pod. It should work ({picked.memoryGb} GB, NVIDIA); if setup fails, the app stops it and says why.</p>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <label>Run for at most{' '}
          <StSelect value={hours} onChange={(e) => setHours(Number(e.target.value))} aria-label="Most hours">
            {HOURS.map((h) => <option key={h} value={h}>{h} h</option>)}
          </StSelect>
        </label>
        <label>Never more than{' '}
          $<input type="number" min="0.1" step="0.1" value={cap} onChange={(e) => { setCap(e.target.value); setCapTouched(true); }} aria-label="Your limit per hour" style={{ width: 70 }} /> per hour (your limit — renting refuses above it)
        </label>
        {role === 'shots' && <label>Disk space{' '}
          <input type="number" min={MIN_POD_DISK_GB} max={MAX_POD_DISK_GB} step="10" value={diskGb} aria-label="Disk space in GB" style={{ width: 70 }}
            onChange={(e) => onChange({ ...config, runpodDiskGb: e.target.value === '' ? undefined : Number(e.target.value) })} /> GB
        </label>}
      </div>
      {diskBad && <p className="stw-err" style={{ margin: 0 }} data-testid="rent-disk-too-small">{diskBad}</p>}
      <p style={{ margin: 0, opacity: 0.8 }}>{rentCardLine({ gpu: gpuId, gpuName: picked?.name, maxHours: hours, diskGb, role })}. It stops itself after {hours} h{role === 'training' ? ' or when training ends and every saved version is in your storage' : ''}; idle 20 min → a reminder, 40 min → it stops.</p>
      {lastError && <p style={{ margin: 0, opacity: 0.7 }}>Last GPU: {lastError}</p>}
      <button type="button" className="stw-btn" disabled={busy || !!diskBad || !picked || picked.fit === 'too-small' || picked.fit === 'not-supported'} onClick={() => void rent()}>
        {busy ? 'Renting…' : role === 'training' ? 'Rent a training GPU' : 'Rent a cloud GPU'}
      </button>
      </fieldset>
  );
}

/** ONE GPU's rental: GPU · phase · time · stops itself in · the setup display · Add 2 hours · Stop (this GPU only). */
export function RentalCard({ role, config, onChange }: { role: GpuRole; config: UserProviderConfig; onChange: (next: UserProviderConfig) => void }) {
  const rental = useCloudGpuStore((s) => (role === 'training' ? s.training : s.rental));
  const [busy, setBusy] = useState(false);
  const run = async (what: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try { await what(); if (ok) appToast.success(ok); } catch (e) { appToast.error((e as Error).message); } finally { setBusy(false); }
  };
  if (!rental) return null;
    const mins = Math.round((Date.now() - Date.parse(rental.rentedAt)) / 60_000);
    return (
      <div className="stw-fld" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
        <p style={{ margin: 0 }}>
          <strong>{gpuLabel(rental.gpu, rental.gpuName)}</strong> on RunPod · {rental.phase === 'ready' ? 'ready' : rental.phase === 'failed' ? 'FAILED' : 'setting up'} ·
          running {Math.floor(mins / 60)} h {mins % 60} min{rental.minutesLeft !== null ? ` · stops itself in ${rental.minutesLeft} min` : ''}
        </p>
        {rental.phase === 'booting' && rental.steps?.length ? (
          // the pod's own setup steps (gpu-pod/progress.sh, per PROFILE) — plain text + numbers; an old pod keeps the one line below
          <ol data-testid="gpu-setup-steps" style={{ listStyle: 'none', margin: 0, padding: 0, fontVariantNumeric: 'tabular-nums' }}>
            {setupStepLines(rental).map((l, i) => <li key={rental.steps![i].id} style={{ opacity: l.startsWith('○') ? 0.55 : l.startsWith('✗') ? 1 : 0.85 }} className={l.startsWith('✗') ? 'stw-err' : undefined}>{l}</li>)}
          </ol>
        ) : <p className={rental.phase === 'failed' ? 'stw-err' : undefined} style={{ margin: 0, opacity: 0.8 }}>{rental.detail}</p>}
        {rental.phase === 'booting' && lastActivityLine(rental) && <p style={{ margin: 0, opacity: 0.7 }} data-testid="gpu-last-activity">{lastActivityLine(rental)}</p>}
        {setupStuckLine(rental) && (
          <div role="alert" data-testid="gpu-setup-stuck" style={{ color: '#f59e0b' }}>
            <strong>{setupStuckLine(rental)}</strong> — it is still billing. Stop it below if it doesn&apos;t move.
            {rental.logTail && <details><summary>Details</summary><pre style={{ whiteSpace: 'pre-wrap', fontSize: 11, margin: 0, opacity: 0.85 }}>{rental.logTail}</pre></details>}
          </div>
        )}
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="stw-btn" disabled={busy || rental.phase !== 'ready'} onClick={() => void run(() => extendCloudGpu(2, role), '2 hours added')}>Add 2 hours</button>
          <button type="button" className="stw-btn bad" disabled={busy} onClick={() => void run(() => stopCloudGpu(role), `${ROLE_NAME[role]} stopped — checked: it is gone`)}>Stop the {role === 'training' ? 'training ' : ''}GPU</button>
        </div>
        {role === 'shots' && <label style={{ margin: 0, opacity: 0.8 }}>Say &quot;seems stuck&quot; after{' '}
          <input type="number" min="1" max="120" step="1" value={config.gpuStuckMin ?? DEFAULT_STUCK_MIN} aria-label="Minutes with no progress before it says seems stuck" style={{ width: 56 }}
            onChange={(e) => onChange({ ...config, gpuStuckMin: e.target.value === '' ? undefined : Number(e.target.value) })} />{' '}
          min with no progress from the GPU (loading a model gets {LOADING_STUCK_MIN} min)
        </label>}
      </div>
    );
}

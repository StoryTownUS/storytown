'use client';
/* "Ready to train?" → the TRAINING GPU line (gpu split, owner 2026-11-20): "Training GPU: not rented — [Rent a training
   GPU]" opens the SAME rent form Settings uses (RentGpuPanel `RentForm`, role "training" → PROFILE=train: the trainer +
   its 4 model files only). Rented → the SAME rental card (setup display, Add 2 hours, Stop). The top-bar training GPU
   clock is its watcher (status every 30 s, idle rule); Train turns on when it is ready (training-store connectedPod). */
import { useState } from 'react';
import { getProviderConfig, saveProviderConfig, type UserProviderConfig } from '@/lib/providerStore';
import { useCloudGpuStore } from '@/lib/cloud-gpu/cloud-gpu';
import { CLOUD_GPU_PROVIDERS } from '@/lib/cloud-gpu/providers';
import { keyStatus, loadKeyChecks } from '@/lib/settings-ui';
import { RentForm, RentalCard } from '@/components/settings/RentGpuPanel';

export function TrainingGpu() {
  const training = useCloudGpuStore((s) => s.training);
  const oldBoth = useCloudGpuStore((s) => (s.rental?.profile === 'both' && s.rental.phase === 'ready' ? s.rental : null));
  const [config, setConfig] = useState<UserProviderConfig>(() => getProviderConfig());
  const [open, setOpen] = useState(false);
  const onChange = (next: UserProviderConfig) => { setConfig(next); saveProviderConfig(next); };
  if (training) return <div data-testid="training-gpu"><strong>Training GPU</strong><RentalCard role="training" config={config} onChange={onChange} /></div>;
  if (oldBoth) return <span data-testid="training-gpu">Training GPU: your shots + training GPU (rented before the split) — it trains until it ends.</span>;
  const field = CLOUD_GPU_PROVIDERS[0].keyField; // the RunPod key, read the same way the Settings panel reads it
  const keyWorks = keyStatus(config[field]?.trim() || undefined, loadKeyChecks()[field]).kind === 'working';
  return (
    <div data-testid="training-gpu" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span>Training GPU: not rented — {!open && <button type="button" className="trs-btn" onClick={() => setOpen(true)}>Rent a training GPU</button>}</span>
      {open && !keyWorks && <span className="trs-warn">Your RunPod key must say Working first: Settings → Run your own server → Cloud GPU.</span>}
      {open && <RentForm role="training" config={config} onChange={onChange} keyWorks={keyWorks} />}
    </div>
  );
}

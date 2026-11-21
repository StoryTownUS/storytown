'use client';
/** Advanced: every value is a button — click it and its choices open right there (owner 2026-11-12).
 *  Only values from training-choices lists (the pod's own) can be picked. */
import { useState } from 'react';
import { useTrainingStore } from '@/stores/training-store';
import {
  ACCUMULATIONS, autoLengths, BATCHES, bucketsOf, defaultBucket, FRAME_CHOICES, LEARNING_RATES, RANK, RANKS, RESOLUTIONS, seconds, STEPS, type TrainChoices,
} from '@/lib/training/training-choices';
import { trainingClips } from '@/lib/training/training-readiness';
import { appToast } from '@/hooks/use-app-toast';
import { Help } from './Help';

interface Row { id: string; label: string; help: string; value: string; opts: { label: string; on: boolean; patch: Partial<TrainChoices> }[] }

export function AdvancedSettings() {
  const st = useTrainingStore();
  const c = st.choices;
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const sizes = bucketsOf(c);
  const [w, h] = sizes[0];
  const lens = sizes.map((b) => b[2]).sort((a, b) => a - b);
  const f = lens[lens.length - 1];
  // One length = `bucket`; several = `buckets` (same picture size, different frames). Batch must then be 1 (checkChoices says so).
  const withLengths = (ls: number[]): Partial<TrainChoices> => (ls.length === 1
    ? { bucket: [w, h, ls[0]], buckets: undefined }
    : { bucket: undefined, buckets: [...ls].sort((a, b) => a - b).map((n) => [w, h, n] as [number, number, number]) });
  const auto = autoLengths(trainingClips(st.clips), Math.max(f, defaultBucket(c.preset)[2])); // never shorter than the preset's recommended length, never heavier than the longest picked
  const steps = c.steps ?? STEPS[c.length ?? 'normal'];
  const rank = c.rank ?? RANK[c.strength ?? 'normal'];
  const alpha = c.alpha ?? rank;
  const every = c.preview_every ?? Math.max(50, Math.round(steps / 8 / 50) * 50);
  const rec = (on: boolean) => (on ? ' · recommended' : '');
  const rows: Row[] = [
    { id: 'learning_rate', label: 'Learning rate', help: 'learning_rate', value: String(c.learning_rate ?? 1e-4),
      opts: LEARNING_RATES.map((v) => ({ label: `${v}${rec(v === 1e-4)}`, on: (c.learning_rate ?? 1e-4) === v, patch: { learning_rate: v } })) },
    { id: 'steps', label: 'Steps (exact)', help: 'steps', value: String(steps),
      opts: [1000, 2000, 3000, 4000, 6000].map((v) => ({ label: `${v}${rec(v === 2000)}`, on: steps === v, patch: { steps: v } })) },
    { id: 'rank', label: 'LoRA rank / alpha', help: 'rank', value: `${rank} / ${alpha}`,
      opts: ([[16, 16], [32, 32], [64, 32], [64, 64], [128, 64]] as const).filter(([r, a]) => (RANKS as readonly number[]).includes(r) && (RANKS as readonly number[]).includes(a))
        .map(([r, a]) => ({ label: `${r} / ${a}${rec(r === 32 && a === 32)}`, on: rank === r && alpha === a, patch: { rank: r, alpha: a } })) },
    { id: 'layers', label: 'Layers trained', help: 'layers', value: c.layers === 'attention+ff' ? 'attention + feed-forward' : 'attention',
      opts: [{ label: 'attention · recommended', on: c.layers !== 'attention+ff', patch: { layers: 'attention' } },
        { label: 'attention + feed-forward', on: c.layers === 'attention+ff', patch: { layers: 'attention+ff' } }] },
    { id: 'bucket', label: 'Clip resolution', help: 'bucket', value: `${w}×${h}`,
      opts: RESOLUTIONS.map((r) => ({ label: `${r.w}×${r.h} · ${r.shape}`, on: r.w === w && r.h === h,
        patch: c.buckets ? { buckets: c.buckets.map((b) => [r.w, r.h, b[2]] as [number, number, number]) } : { bucket: [r.w, r.h, f] } })) },
    { id: 'frames', label: 'Frames per clip', help: 'frames', value: `${f} · ${seconds(f)} s`,
      opts: FRAME_CHOICES.map((n) => ({ label: `${n} · ${seconds(n)} s`, on: lens.length === 1 && n === f, patch: withLengths([n]) })) },
    { id: 'lengths', label: 'Clip lengths', help: 'lengths', value: lens.length === 1 ? 'one length' : lens.map((n) => `${seconds(n)} s`).join(' + '),
      opts: [
        { label: 'one length · recommended', on: lens.length === 1, patch: withLengths([f]) },
        { label: `Auto (fit my clips): ${auto.map((n) => `${seconds(n)} s`).join(' + ')}`, on: lens.join() === auto.join(), patch: withLengths(auto) },
        ...FRAME_CHOICES.map((n) => {
          const on = lens.includes(n);
          const next = on ? lens.filter((x) => x !== n) : [...lens, n];
          return { label: `${on ? '✓' : '+'} ${n} · ${seconds(n)} s`, on, patch: next.length ? withLengths(next) : {} };
        }),
      ] },
  ];
  if (c.preset === 'actor')
    rows.push({ id: 'voice', label: 'Learn the voice', help: 'voice', value: c.voice === false ? 'off' : 'on',
      opts: [{ label: 'on · recommended', on: c.voice !== false, patch: { voice: undefined } }, { label: 'off', on: c.voice === false, patch: { voice: false } }] });
  if (c.preset !== 'performance')
    rows.push({ id: 'start_frame', label: 'Start-frame training', help: 'start_frame', value: c.start_frame ? 'on' : 'off',
      opts: [{ label: 'off', on: !c.start_frame, patch: { start_frame: undefined } }, { label: 'on', on: !!c.start_frame, patch: { start_frame: true } }] });
  rows.push(
    { id: 'batch', label: 'Batch × accumulation', help: 'batch', value: `${c.batch ?? 1} × ${c.accumulation ?? 1}`,
      opts: BATCHES.flatMap((b) => ACCUMULATIONS.filter((a) => b * a <= 8).map((a) => ({ label: `${b} × ${a}${rec(b === 1 && a === 1)}`,
        on: (c.batch ?? 1) === b && (c.accumulation ?? 1) === a, patch: { batch: b, accumulation: a } as Partial<TrainChoices> }))) },
    { id: 'preview_every', label: 'Save a version every', help: 'preview_every', value: `${every} steps`,
      opts: [100, 250, 500, 1000].filter((n) => n <= steps).map((n) => ({ label: `${n} steps`, on: every === n, patch: { preview_every: n } })) },
    { id: 'preview_steps', label: 'Preview steps / guidance', help: 'preview_steps', value: `${c.preview_steps ?? 30} / ${(c.guidance ?? 3).toFixed(1)}`,
      opts: ([[20, 3], [30, 3], [40, 3], [30, 5]] as const).map(([s, g]) => ({ label: `${s} / ${g.toFixed(1)}${rec(s === 30 && g === 3)}`,
        on: (c.preview_steps ?? 30) === s && (c.guidance ?? 3) === g, patch: { preview_steps: s, guidance: g } })) },
    { id: 'seed', label: 'Seed', help: 'seed', value: String(c.seed ?? 42),
      opts: [42, 7, 1234].map((s) => ({ label: String(s), on: (c.seed ?? 42) === s, patch: { seed: s } as Partial<TrainChoices> }))
        .concat([{ label: 'new random', on: false, patch: { seed: Math.floor(Math.random() * 2147483647) } }]) },
  );
  rows.push({ id: 'vram', label: 'GPU memory', help: 'vram', value: c.vram === 'low' ? '32–48 GB · low VRAM' : '80 GB · full quality',
    opts: [{ label: '80 GB · full quality · recommended', on: c.vram !== 'low', patch: { vram: undefined } },
      { label: '32–48 GB · low VRAM', on: c.vram === 'low', patch: { vram: 'low' } }] });
  const pick = (patch: Partial<TrainChoices>) => {
    try {
      st.setChoices(patch);
      setEditing(null);
    } catch (e) {
      appToast.error((e as Error).message);
    }
  };
  return (
    <div className="trs-col">
      <button className="trs-btn" aria-expanded={open} onClick={() => setOpen(!open)} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        Advanced <span className="trs-hint">{open ? 'hide' : `${rows.length} settings`}</span>
      </button>
      {open && (
        <div className="trs-rail trs-col" style={{ gap: 6 }}>
          {rows.map((r) => (
            <div key={r.id} className="trs-row" style={{ justifyContent: 'space-between', gap: '6px 8px', fontSize: 12 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--trs-dim)' }}>{r.label}<Help id={r.help} /></span>
              <button className="trs-btn trs-btn--sm trs-mono" aria-expanded={editing === r.id} title="Click to change"
                onClick={() => setEditing(editing === r.id ? null : r.id)} style={editing === r.id ? { borderColor: 'var(--trs-blue)' } : undefined}>{r.value} ▾</button>
              {editing === r.id && (
                <div className="trs-row" style={{ flex: '1 1 100%', gap: 4, padding: 6, borderRadius: 4, border: '1px solid var(--trs-line)', background: 'var(--trs-panel2)' }}>
                  {r.opts.map((o) => <button key={o.label} aria-pressed={o.on} className={`trs-btn trs-btn--sm ${o.on ? 'trs-btn--hi' : ''}`} onClick={() => pick(o.patch)}>{o.label}</button>)}
                </div>
              )}
            </div>
          ))}
          <button className="trs-btn trs-btn--sm" onClick={() => pick({ learning_rate: undefined, steps: undefined, rank: undefined, alpha: undefined, layers: undefined,
            bucket: undefined, buckets: undefined, voice: undefined, start_frame: undefined, batch: undefined, accumulation: undefined, preview_every: undefined,
            preview_steps: undefined, guidance: undefined, seed: undefined, vram: undefined })}>Reset to recommended</button>
        </div>
      )}
    </div>
  );
}

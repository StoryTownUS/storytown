/**
 * The Training Studio in plain lines — what the AD reads (state report + readTrainingStudio tool). Pure: built only
 * from the store's state, the same state the page shows. Never claims more than the GPU / storage said.
 */
import { checksOf, clipFlag, isReady, readiness, trainingClips, type DatasetClip } from './training-readiness';
import { bucketsOf, presetLabel, type TrainChoices } from './training-choices';
import type { TrainStatus } from './training-gate';
import { n, trainingLine } from './training-time';

export interface TrainingReportInput {
  target: { kind: string; entityId: string; name: string; person?: boolean } | null;
  clips: (DatasetClip & { uploadError?: string; captionError?: string })[];
  choices: TrainChoices;
  consent: boolean;
  podReady: boolean;
  paid: boolean;
  job: { jobId: string; startedAt: number; status?: TrainStatus; published: Record<number, { bytes: number }>; publishErrors: Record<number, string>;
    resume?: { step: number }; resumeError?: string; ended?: string; continuedFrom?: number } | null;
  /** canContinue(job) — "Continue from step N" is offered (training-store) */
  canContinue?: boolean;
  kept: { name: string; step: number; bytes: number }[];
}

export function trainingLines(i: TrainingReportInput): string[] {
  if (!i.paid) return ['Training Studio: not on this plan (Pro only) — say so plainly if asked; nothing can be trained.'];
  if (!i.target) return ['Training Studio: nothing set up — it opens from a Story Bible LoRA entry (Train) or a character ("Train this actor").'];
  const out = [`Training Studio: training ${i.target.name} (${i.target.kind}, Story Bible id ${i.target.entityId}) · trigger word ${i.choices.trigger}`];
  const used = trainingClips(i.clips);
  const uploading = i.clips.filter((c) => !c.uploaded && !c.uploadError).length;
  const failed = i.clips.filter((c) => c.uploadError).length;
  out.push(`  Clips: ${i.clips.length} added · ${used.length} to train on · ${i.clips.filter((c) => c.reviewed).length} approved by a person · ${uploading} uploading${failed ? ` · ${failed} refused or failed` : ''}`);
  const s = i.choices;
  const bk = bucketsOf(s);
  // the SAME flags the clip cards show (clipFlag — one reader); person flags only for a real person
  const checks = checksOf(s, i.target.person);
  const flagged = i.clips.filter((c) => !c.leftOut).map((c) => [c.name, clipFlag(c, checks, bk.map((b) => b[2]))]).filter(([, f]) => f);
  if (flagged.length) out.push(`  Flagged: ${flagged.slice(0, 8).map(([n, f]) => `${n} (${f})`).join(', ')}${flagged.length > 8 ? ` +${flagged.length - 8} more` : ''}`);
  out.push(`  Settings: what to train ${presetLabel(s.preset)}, ${s.length ?? 'normal'} length, ${s.strength ?? 'normal'} strength, ${bk[0][0]}×${bk[0][1]} · ${bk.map((b) => b[2]).join(' / ')} frames${s.learning_rate ? `, learning rate ${s.learning_rate}` : ''}`);
  const job = i.job;
  if (!job) {
    const lines = readiness(i.clips, { ...checks, consent: i.consent, podReady: i.podReady, lengths: bk.map((b) => b[2]) });
    out.push(isReady(lines) ? '  Ready to train (startTraining asks the director first).'
      : `  Not ready to train: ${lines.filter((l) => !l.ok).map((l) => l.text).join('; ')}.`);
  } else if (!job.status) {
    out.push(`  Training run ${job.jobId}: started; the GPU has not been read yet (readTrainingStudio reads it).`);
  } else {
    const t = job.status;
    out.push(`  Training run ${job.jobId}: ${t.phase}${t.total ? ` · step ${t.step} of ${t.total}` : ''}${typeof t.metrics.loss === 'number' ? ` · loss ${t.metrics.loss.toFixed(3)}` : ''}${t.error && t.phase === 'failed' ? ` · error: ${t.error}` : ''}`);
    const line = trainingLine(job); // THE training line — the same words as the top bar (one reader)
    if (line) out.push(`  Top bar: ● ${line}`);
    if (job.continuedFrom) out.push(`  Continued from step ${n(job.continuedFrom)}.`);
    if (job.ended === 'paused') out.push('  The GPU stopped before the training finished — the run is paused.');
    const saved = t.checkpoints.map((k) => `step ${k} ${job.published[k] ? 'in storage' : job.publishErrors[k] ? `NOT saved (${job.publishErrors[k]})` : 'copying'}`);
    if (saved.length) out.push(`  Saved versions: ${saved.join(', ')}`);
  }
  if (job?.resume) out.push(`  Resume copy in storage: step ${n(job.resume.step)}${i.canContinue ? ` — continueTraining continues from step ${n(job.resume.step)} (asks the director first)` : ''}`);
  if (job?.resumeError) out.push(`  Resume copy NOT saved: ${job.resumeError}`);
  if (i.kept.length) out.push(`  Kept for ${i.target.name}: ${i.kept.map((k) => `"${k.name}" (step ${k.step})`).join(', ')}`);
  return out;
}

/**
 * AD tools for the cloud GPU (Stage 4) — the SAME actions as Settings → "Rent a cloud GPU" and the top-bar clock
 * (src/lib/cloud-gpu/cloud-gpu.ts). Read-backs: ad-read-backs-cloud-gpu.ts (RunPod / the pod asked again, by id).
 * rentCloudGpu + extendCloudGpu spend → ask first. The card is the rent's own (owner 2026-11-14): `gpuAskEstimate` runs
 * the SAME pick the rent runs (cloud-gpu `pickGpu`) × RunPod's live rate × hours — GPU · RunPod · rate · most · setup.
 * Market unreadable / no such GPU → a refusal (no card, nothing rented).
 * cloudGpuStatus reads only. stopCloudGpu's read-back is "pod GONE", never "asked to stop".
 */
import type { ADTool, ADToolResult } from './ad-types';
import type { ADErrorKind } from './ad-errors';
import { getProviderConfig } from '@/lib/providerStore';
import { diskForProfile } from '@/lib/cloud-gpu/providers';
import { useJobStatus } from '@/stores/job-status-store';
import { setupCardWords } from '@/lib/job-status/gpu-runs';
import { A100_ID } from '@/lib/job-status/gpu-benchmarks';

const KIND: Record<string, ADErrorKind> = {
  'not-paid': 'permission-denied', 'no-key': 'permission-denied', 'gate-auth': 'permission-denied', 'bad-input': 'bad-params',
  'over-cap': 'tool-unavailable', busy: 'tool-unavailable', provider: 'network', timeout: 'network', 'boot-failed': 'tool-failed',
  'not-gone': 'verification-failed', 'app-bug': 'tool-failed', refused: 'tool-failed', 'kit-missing': 'tool-unavailable',
};
/* ONE TRY (owner 2026-11-14, after the AD called a 413 "a network hiccup" and rented twice more): a rent that failed for
   a reason a retry can't fix is never tried again in the same director message; a network failure (provider/timeout)
   may be retried ONCE. Enforced here (precheck, before any ask card), not left to the model. */
const RETRY_ONCE = new Set(['provider', 'timeout']);
let rentFails: { move: number | null; why: string | null; network: number } = { move: null, why: null, network: 0 };
const moveNow = async () => (await import('@/lib/undo/ad-step-undo')).currentADMove();
async function noteRentFail(e: unknown) {
  const move = await moveNow();
  if (move === null) return;
  if (rentFails.move !== move) rentFails = { move, why: null, network: 0 };
  if (RETRY_ONCE.has((e as { kind?: string })?.kind ?? '')) rentFails.network++;
  else rentFails.why = e instanceof Error ? e.message : String(e);
}
async function rentRetryRefusal(): Promise<string | null> {
  const move = await moveNow();
  if (move === null || rentFails.move !== move) return null;
  if (rentFails.why) return `Not renting again — it already failed once this turn and trying again won't help: ${rentFails.why} Nothing was rented; $0 spent.`;
  if (rentFails.network >= 2) return 'Not renting again — RunPod did not answer twice this turn. Nothing was rented; $0 spent. Try again later.';
  return null;
}
const gpu = () => import('@/lib/cloud-gpu/cloud-gpu');
const fail = (e: unknown): ADToolResult => ({
  ok: false, message: e instanceof Error ? e.message : String(e),
  errorKind: KIND[(e as { kind?: string })?.kind ?? ''] ?? 'tool-failed',
});
/** GPU split (owner 2026-11-20): which GPU — the shots GPU (default) or the training GPU; each its own rental. */
const roleArg = (args: Record<string, unknown>): 'shots' | 'training' => (args.for === 'training' ? 'training' : 'shots');
const FOR_PARAM = { id: 'for', type: 'enum' as const, required: false, options: ['shots', 'training'], description: 'Which GPU: shots (default — makes shots) or training (the Training Studio’s own GPU). Each is its own rental; one never touches the other.' };
const hoursOf = (args: Record<string, unknown>) => Math.min(12, Math.max(1, Math.round(Number(args.hours ?? 3)) || 3));

/** The cost gate's estimate for rentCloudGpu / extendCloudGpu (ad-budget estimateADJobAsync): usd = rate × hours, the
 *  rent card (`card`), engine "RunPod · <GPU>". Unreadable market / no such GPU → `refusal`: no card, $0, no rent. */
export async function gpuAskEstimate(key: string, args: Record<string, unknown>): Promise<{ usd: number | null; quote: null; engine?: string; cellId?: string; card?: string; refusal?: string }> {
  const g = await gpu();
  const h = hoursOf(args);
  if (key === 'extendCloudGpu') {
    const r = g.rentalOf(roleArg(args));
    if (!r) return { usd: null, quote: null, refusal: `No ${g.ROLE_WORD[roleArg(args)]} is running to give more time. Nothing was spent.` };
    const name = g.gpuLabel(r.gpu, r.gpuName);
    return { usd: r.costPerHr * h, quote: null, engine: `RunPod · ${name}`, card: g.rentPriceCard({ name, pricePerHour: r.costPerHr }, h, true) };
  }
  let offers;
  try {
    offers = await g.listGpus();
  } catch (e) {
    return { usd: null, quote: null, refusal: `I couldn't read RunPod's GPU prices right now (${e instanceof Error ? e.message : String(e)}), so I didn't rent anything. Nothing was spent.` };
  }
  const o = g.pickGpu(offers, String(args.gpu ?? ''));
  if ('error' in o) return { usd: null, quote: null, refusal: `${o.error} Nothing was spent.` };
  return { usd: o.pricePerHour * h, quote: null, engine: `RunPod · ${o.name}`, cellId: o.id, card: g.rentPriceCard(o, h) };
}

export const rentCloudGpuTool: ADTool = {
  key: 'rentCloudGpu',
  area: 'cloudgpu',
  label: 'Rent a cloud GPU',
  description: "Rent ONE cloud GPU (default A100 80GB; any 80 GB+ NVIDIA GPU on RunPod's live market — cloudGpuStatus lists them with rates) on the director's own RunPod account, the same as Settings → Rent a cloud GPU. It sets itself up (the usual time from real rentals of that GPU — the ask card and cloudGpuStatus say it; billed from the moment it is rented, setup included) and then every GPU tool uses it; readTimeline/cloudGpuStatus show progress. hours = how long at most (1–12; it stops itself after), for = shots (default; Settings' GPU — every GPU tool uses it) or training (the Training Studio's own GPU — trainer only, sets up faster; it stops itself once a run ends and its versions are in storage), capPerHour = the director's own price limit per hour (ask for it if unknown; never invent one). Pro only. COSTLY: ask-first.",
  classification: 'costly',
  params: [
    { id: 'hours', type: 'number', required: true, description: 'Most hours it may run (1–12).' },
    { id: 'capPerHour', type: 'number', required: true, description: "The director's own limit per hour, in USD." },
    FOR_PARAM,
    { id: 'gpu', type: 'string', required: false, description: 'Which GPU, by its name or id from cloudGpuStatus’s market list (e.g. "H100 SXM", "RTX PRO 6000"). Default: A100 SXM (the one proven with Storytown).' },
  ],
  precheck: async (args) => {
    const g = await gpu();
    if (!g.canRentGpu()) return 'Renting a cloud GPU is part of the Pro plan — Settings → Plan.';
    const r = g.rentalOf(roleArg(args));
    if (r && r.phase !== 'failed') return `A ${g.ROLE_WORD[roleArg(args)]} is already ${r.phase === 'ready' ? 'running' : 'setting up'} (pod ${r.podId}).`;
    return rentRetryRefusal();
  },
  ask: (args) => `Rent a ${roleArg(args) === 'training' ? 'training' : 'cloud'} GPU: ${String(args.gpu ?? '').trim() || 'A100 SXM'} · RunPod · up to ${hoursOf(args)} h · ${diskForProfile(roleArg(args) === 'training' ? 'train' : 'render', getProviderConfig())} GB disk · ${setupCardWords(String(args.gpu ?? '').trim() || A100_ID, roleArg(args) === 'training' ? 'boot-train' : 'boot')}, billed too? It runs on your own RunPod account until it stops itself, goes idle, or you stop it.`,
  run: async (args) => {
    try {
      const g = await gpu();
      // THE pick (cloud-gpu pickGpu) on RunPod's live list — the same one the ask card priced; never a guessed id.
      const hit = g.pickGpu(await g.listGpus(), String(args.gpu ?? ''));
      if ('error' in hit) return { ok: false, message: hit.error, errorKind: 'bad-params' };
      const r = await g.rentCloudGpu({ maxHours: hoursOf(args), maxPricePerHour: Number(args.capPerHour), role: roleArg(args), gpu: hit.id });
      return { ok: true, message: `Rented ${g.gpuLabel(r.gpu, r.gpuName)} (pod ${r.podId}). ${g.BILLING_STARTED} It is setting up — ${g.setupWords(r.gpu)}; the top-bar GPU clock shows progress.`, data: { podId: r.podId, billingSince: r.rentedAt } };
    } catch (e) {
      await noteRentFail(e);
      return fail(e);
    }
  },
};

/** The GPU's line (lib/job-status/gpu-line.ts — the SAME read the clock's "On your GPU" shows). No GPU set = nothing. */
async function gpuLine(): Promise<string[]> {
  try {
    const r = await (await import('@/lib/job-status/gpu-line')).readGpuLine();
    return r ? r.words : [];
  } catch (e) {
    return [`Could not read your GPU's line (what runs / waits / failed): ${e instanceof Error ? e.message : String(e)} — do not guess it.`];
  }
}

export const cloudGpuStatusTool: ADTool = {
  key: 'cloudGpuStatus',
  area: 'cloudgpu',
  reads: true,
  label: 'Read the cloud GPU',
  description: 'Read the rented cloud GPU, asked live (none rented: RunPod’s live GPU market with rates): setting up / ready / failed, how long it has run, when it stops itself, and what it is busy with (or how long it has been idle). Also answers "what is running / what is waiting / why did it fail" on your GPU: the ONE line the GPU clock shows — Now (which tool on which shot, minutes running, usually ~N min, longer than usual), Waiting in order with places, Done recently with the GPU’s real failure reason. Say only what it lists; never guess. Changes nothing. Free.',
  classification: 'reversible',
  params: [],
  run: async () => {
    try {
      const g = await gpu();
      const line = await gpuLine();
      // the TRAINING GPU is its own rental (gpu split): read it too, asked live; its failure is said, never hidden
      const t = g.rentalOf('training');
      const trainLines = t ? await g.cloudGpuStatus('training').then((r) => g.cloudGpuLines(r, undefined, undefined, 'training'), (e) => [`Training GPU: ${e instanceof Error ? e.message : String(e)}`])
        : g.cloudGpuLines(null, undefined, undefined, 'training');
      line.unshift(...trainLines);
      if (!g.useCloudGpuStore.getState().rental) { // none rented: RunPod's live market (asked now), so the AD can offer a choice
        const offers = await g.listGpus().catch(() => null);
        const fit = (offers ?? []).filter((o) => o.fit === 'proven' || o.fit === 'untested');
        return { ok: true, message: [...g.cloudGpuLines(null), offers
          ? `GPUs that can run the Storytown pod, RunPod's rate now: ${fit.map((o) => `${o.name} ${o.memoryGb} GB $${o.pricePerHour.toFixed(2)}/h${o.fit === 'proven' ? ' (proven)' : ' (not tested yet)'}`).join('; ')}. A rental costs its rate × the hours it runs (at most rate × the hours asked) on the director's own RunPod account — when the director asks what a GPU costs, say these live rates; the rent card shows the same.`
          : 'Could not read RunPod’s GPU list right now.', ...line].join('\n') };
      }
      const r = await g.cloudGpuStatus();
      return { ok: true, message: [...g.cloudGpuLines(r), ...(r ? [`Its RunPod rate: $${r.costPerHr.toFixed(2)}/h (billed for all the time since it was rented, setup included) — say this when the director asks what it costs.`] : []), ...line].join('\n'),
        ...(r ? { data: { podId: r.podId, billingSince: r.rentedAt } } : {}) };
    } catch (e) {
      return fail(e);
    }
  },
};

export const stopCloudGpuTool: ADTool = {
  key: 'stopCloudGpu',
  area: 'cloudgpu',
  label: 'Stop the cloud GPU',
  description: 'Stop ONE rented GPU now (the same as the clock’s Stop): for = shots (default) or training. The other GPU keeps running. The app checks with RunPod that it is really gone before saying so. Anything only on the GPU (not saved to the project) goes with it. Ends its billing.',
  classification: 'reversible',
  params: [FOR_PARAM],
  run: async (args) => {
    try {
      const g = await gpu();
      const { podId } = await g.stopCloudGpu(roleArg(args));
      return { ok: true, message: `Stopped the ${g.ROLE_WORD[roleArg(args)]} (pod ${podId}).`, data: { podId } };
    } catch (e) {
      return fail(e);
    }
  },
};

export const extendCloudGpuTool: ADTool = {
  key: 'extendCloudGpu',
  area: 'cloudgpu',
  label: 'Give the cloud GPU more time',
  description: 'Add hours (1–12) to the rented cloud GPU before it stops itself (the same as the clock’s "Add 2 hours"). COSTLY: ask-first (it keeps billing).',
  classification: 'costly',
  params: [{ id: 'hours', type: 'number', required: true, description: 'Hours to add (1–12).' }, FOR_PARAM],
  ask: (args) => `Keep the ${roleArg(args) === 'training' ? 'training' : 'cloud'} GPU ${hoursOf(args)} more hours? It keeps billing on your RunPod account.`,
  run: async (args) => {
    try {
      const g = await gpu();
      const left = await g.extendCloudGpu(hoursOf(args), roleArg(args));
      return { ok: true, message: `Added ${hoursOf(args)} h — the GPU now stops itself in ${left} min.`, data: { minutesLeft: left } };
    } catch (e) {
      return fail(e);
    }
  },
};

/** GPU ACTIVITY (owner GO 2026-11-15): cancel ONE job on the director's GPU — the SAME function as the Cancel button in
 *  the GPU clock menu, the "N making" list and the Bell's "Seems stuck" line (lib/job-status/gpu-cancel.ts). Asks first
 *  (`destroys` → the red approval card). Read-back: ad-read-backs-cloud-gpu (the job list + the pod's queue, by id). */
const jobOf = (args: Record<string, unknown>) => {
  const want = String(args.job ?? '').trim();
  const jobs = useJobStatus.getState().jobs;
  return jobs[want] ?? Object.values(jobs).find((j) => j.target.id === want && j.comfyUrl);
};
export const cancelGpuJobTool: ADTool = {
  key: 'cancelGpuJob',
  area: 'cloudgpu',
  label: 'Cancel a job on your GPU',
  description: 'Cancel ONE job running or waiting on the director’s GPU (the same as the Cancel this job button in the GPU clock menu / the jobs list / a "Seems stuck" Bell line). Pass the job id, or the shot / clip id the jobs list shows in brackets. Running → stopped on the GPU (what it made so far is lost); waiting → taken out of the GPU’s queue. The app asks the director first with a red button; never ask in words as well. A job the app still holds (not on the GPU yet), one being saved, or a fal / cloud job cannot be cancelled — say so. Say "cancelled" only after the result says it was checked.',
  classification: 'reversible',
  params: [{ id: 'job', type: 'string', required: true, description: 'The job id (e.g. shot:<segment id>, gpu:<clip id>) or the shot / clip id from the jobs list.' }],
  destroys: (args) => {
    const j = jobOf(args);
    return j ? `Cancel ${j.what} on your GPU? ${j.phase === 'making' ? 'It stops now; what it made so far is lost.' : 'It leaves the GPU’s queue.'}` : null; // unknown → run() refuses loudly
  },
  run: async (args) => {
    const j = jobOf(args);
    if (!j) return { ok: false, message: `There is no job "${String(args.job ?? '')}" in the jobs list — nothing was cancelled. Read WHAT'S HAPPENING NOW for the running jobs.`, errorKind: 'bad-params' };
    try {
      const { cancelGpuJob } = await import('@/lib/job-status/gpu-cancel');
      const r = await cancelGpuJob(j.id);
      return { ok: true, message: r.words, data: { jobId: r.jobId, promptId: j.promptId, comfyUrl: j.comfyUrl, how: r.how } };
    } catch (e) {
      return { ok: false, message: (e as Error).message, errorKind: 'tool-failed' };
    }
  },
};

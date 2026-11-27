/**
 * AD tools for the Training Studio (/training, Pro). Each calls the SAME training-store action the page's button
 * calls (one action, two doors). Read-backs: ad-read-backs-training.ts (the GPU is asked again, by run id).
 * Honesty buckets: readTrainingStudio + explainTrainingSetting are look-only; startTraining / stopTraining are
 * change-checked. startTraining is costly: it asks first (GPU time on the director's own account).
 */
import type { ADTool, ADToolResult } from './ad-types';
import type { ADErrorKind } from './ad-errors';
import { HELP } from '@/lib/training/training-choices';
import { trainingLines } from '@/lib/training/training-report';
import { TrainError } from '@/lib/training/training-gate';

const ok = (message: string, data?: Record<string, unknown>): ADToolResult => ({ ok: true, message, data });
const KIND: Record<string, ADErrorKind> = { 'too-long': 'bad-params', 'settings-changed': 'bad-params', 'bad-input': 'bad-params', 'gate-auth': 'permission-denied', 'not-paid': 'permission-denied',
  'no-gpu': 'tool-unavailable', network: 'network', 'not-found': 'wrong-target', busy: 'tool-failed', 'pod-refused': 'tool-failed' };
const fail = (e: unknown): ADToolResult => ({
  ok: false,
  message: e instanceof Error ? e.message : String(e),
  errorKind: e instanceof TrainError ? KIND[e.kind] : 'tool-failed',
});

async function store() {
  const m = await import('@/stores/training-store');
  return m;
}

/** The lines the AD reads — the same state the page shows. */
export async function readTrainingNow(): Promise<string[]> {
  const { useTrainingStore, podConnected, hasTrainingStudio, canContinue } = await store();
  const s = useTrainingStore.getState();
  return trainingLines({ target: s.target, clips: s.clips, choices: s.choices, consent: s.consent, podReady: podConnected(),
    paid: hasTrainingStudio(), job: s.job, canContinue: canContinue(s.job), kept: s.target ? s.kept[s.target.entityId] ?? [] : [] });
}

export const readTrainingStudioTool: ADTool = {
  key: 'readTrainingStudio',
  area: 'training',
  reads: true,
  label: 'Read the Training Studio',
  description: 'Read the Training Studio: who is being trained, clips, settings, whether it is ready, and the live training run read from the GPU (step, loss, saved versions). Changes nothing. Free.',
  classification: 'reversible',
  params: [],
  run: async () => {
    try {
      const { useTrainingStore, podConnected } = await store();
      const s = useTrainingStore.getState();
      if (s.job && podConnected()) {
        try {
          await s.refresh();
        } catch (e) {
          return ok([...(await readTrainingNow()), `  (Could not read the GPU just now: ${(e as Error).message})`].join('\n'));
        }
      }
      return ok((await readTrainingNow()).join('\n'));
    } catch (e) {
      return fail(e);
    }
  },
};

export const explainTrainingSettingTool: ADTool = {
  key: 'explainTrainingSetting',
  area: 'training',
  label: 'Explain a training setting',
  description: 'Explain a Training Studio setting in plain words (the same text as its "?" on the page). Changes nothing. Free.',
  classification: 'reversible',
  params: [{ id: 'setting', type: 'enum', required: true, options: Object.keys(HELP), description: 'Which setting.' }],
  run: async (args) => {
    const t = HELP[String(args.setting ?? '')];
    return t ? ok(t) : { ok: false, message: `No setting called "${String(args.setting)}". Known: ${Object.keys(HELP).join(', ')}`, errorKind: 'bad-params' };
  },
};

export const startTrainingTool: ADTool = {
  key: 'startTraining',
  area: 'training',
  label: 'Start training',
  description: 'Start the training run set up in the Training Studio on the director\'s connected cloud GPU. Refuses (with the reason) unless the "Ready to train?" checklist is all done — the director approves captions and consent on the page, never the AD. COSTLY: ask-first (GPU time on the director\'s own account).',
  classification: 'costly',
  params: [],
  precheck: async () => {
    const lines = await readTrainingNow();
    const bad = lines.find((l) => l.includes('Not ready to train') || l.includes('not on this plan') || l.includes('nothing set up'));
    return bad ? bad.trim() : null;
  },
  ask: () => 'Start training on your cloud GPU now? It runs on your own RunPod account until it finishes or you stop it.',
  run: async () => {
    try {
      const { useTrainingStore } = await store();
      const jobId = await useTrainingStore.getState().start();
      return ok(`Training run ${jobId} sent to the GPU.`, { jobId });
    } catch (e) {
      return fail(e);
    }
  },
};

export const stopTrainingTool: ADTool = {
  key: 'stopTraining',
  area: 'training',
  label: 'Stop training',
  description: 'Stop the running training on the GPU. Every version saved so far is kept. Changes nothing else.',
  classification: 'reversible',
  params: [],
  run: async () => {
    try {
      const { useTrainingStore } = await store();
      const s = useTrainingStore.getState();
      await s.stop();
      return ok(`Asked the GPU to stop run ${s.job?.jobId}.`, { jobId: s.job?.jobId });
    } catch (e) {
      return fail(e);
    }
  },
};

export const captionTrainingClipsTool: ADTool = {
  key: 'captionTrainingClips',
  area: 'training',
  label: 'Caption all clips (AI)',
  description: 'Caption all (AI) in the Training Studio — the page\'s own button, Lightricks\' own captioner (Gemini 3.6 Flash watches each clip that has no caption yet, with its sound, one at a time, and writes a DRAFT caption). It captions three first and shows them to the director in full in a box on the page; the rest run only if the director says yes there. Never touches a caption a person wrote or approved; AI drafts still need the director\'s approval before training. One clip failing does not stop the others. Uses the director\'s own Google AI key: ask first.',
  classification: 'costly',
  params: [],
  precheck: async () => {
    const [{ useTrainingStore, hasTrainingStudio, PAID_ONLY }, { needsCaption }] = await Promise.all([store(), import('@/lib/training/training-captions')]);
    const s = useTrainingStore.getState();
    if (!hasTrainingStudio()) return PAID_ONLY;
    if (!s.target) return 'Nothing is set up in the Training Studio — open it from a Story Bible card first.';
    if (s.captioning) return `Captioning is already running (${s.captioning.at} of ${s.captioning.total}).`;
    return s.clips.some(needsCaption) ? null : 'Every clip in training already has a caption — nothing to caption.';
  },
  ask: () => 'Caption the clips that have no caption yet with Lightricks\' captioner (Gemini 3.6 Flash) on your own Google AI key? Three come first for you to read. You still approve each caption.',
  run: async () => {
    try {
      const [{ useTrainingStore }, { captionSummaryLine }] = await Promise.all([store(), import('@/lib/training/training-captions')]);
      const s = await useTrainingStore.getState().captionAll();
      const failures = s.errors.map((e) => `  ${e.name}: ${e.error}`);
      return ok([captionSummaryLine(s), ...failures].join('\n'), { captioned: s.captioned, failed: s.failed, total: s.total, stopped: s.stopped });
    } catch (e) {
      return fail(e);
    }
  },
};

/** "Continue from step N" — the studio's own button (training-store continueTraining, Lightricks' load_checkpoint). */
export const continueTrainingTool: ADTool = {
  key: 'continueTraining',
  area: 'training',
  label: 'Continue training',
  description: 'Continue a training run that ended early (the GPU stopped, it was stopped, or it failed) from its newest saved step, on the connected cloud GPU, with the SAME settings and clips — the studio\'s "Continue from step N" button. Steps total stays the run\'s own. Refuses plainly if the settings changed, if there is no saved step, or if the GPU\'s time left is too short (then it says how many hours to add — extendCloudGpu). COSTLY: ask-first (GPU time on the director\'s own account).',
  classification: 'costly',
  params: [],
  precheck: async () => {
    const { useTrainingStore, hasTrainingStudio, PAID_ONLY, canContinue } = await store();
    if (!hasTrainingStudio()) return PAID_ONLY;
    const job = useTrainingStore.getState().job;
    return canContinue(job) ? null : job?.resume ? 'This training run did not end early — nothing to continue.' : 'No saved step to continue from (readTrainingStudio says where the run is).';
  },
  ask: () => 'Continue the training from its newest saved step on your cloud GPU? It runs on your own RunPod account until it finishes or you stop it.',
  run: async () => {
    try {
      const { useTrainingStore } = await store();
      const jobId = await useTrainingStore.getState().continueTraining();
      return ok(`Training run ${jobId} sent to the GPU — continuing from step ${useTrainingStore.getState().job?.continuedFrom}.`, { jobId, fromStep: useTrainingStore.getState().job?.continuedFrom });
    } catch (e) {
      return fail(e);
    }
  },
};

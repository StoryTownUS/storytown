/**
 * Read-backs (CONFIRMS) for the Training Studio tools — see ad-read-back-kit.ts and docs/ad/truth-checks.md.
 * Each one asks the GPU AGAIN, by run id, through the training door — never the tool's own words.
 */
import { type Confirm, yes, no, data, str } from './ad-read-back-kit';

async function podStatus(jobId: string) {
  const [{ connectedPod }, { trainingStatus }] = await Promise.all([import('@/stores/training-store'), import('@/lib/training/training-gate')]);
  return trainingStatus(connectedPod(), jobId);
}

export const TRAINING_READ_BACKS: Readonly<Record<string, Confirm>> = {
  startTraining: async (_args, r) => {
    const jobId = str(data(r).jobId);
    if (!jobId) return no('the tool gave no run id, so the run cannot be found on the GPU');
    const s = await podStatus(jobId);
    if (s.phase === 'failed') return no(`the GPU has the run but it failed: ${s.error ?? 'no reason given'}`);
    return yes(`the GPU holds run ${jobId}, now "${s.phase}"`);
  },
  // Caption all: count the clips the STUDIO now holds with an AI draft (never the tool's own count).
  captionTrainingClips: async (_args, r) => {
    const { useTrainingStore } = await import('@/stores/training-store');
    const clips = useTrainingStore.getState().clips;
    const drafts = clips.filter((c) => c.captionBy === 'ai' && c.caption.trim() && !c.reviewed).length;
    const failedNow = clips.filter((c) => c.captionError).length;
    const said = Number(data(r).captioned) || 0;
    if (drafts < said) return no(`the tool said ${said} captioned, but the studio holds only ${drafts} AI drafts`);
    const line = `the studio holds ${drafts} AI draft caption${drafts === 1 ? '' : 's'} waiting for the director's approval`;
    return failedNow ? yes(line, `${failedNow} clip${failedNow === 1 ? '' : 's'} show a caption failure — Caption all again retries them`) : yes(line);
  },
  // Continue: the GPU holds the NEW run (asked again, by id) and the studio's run record says which step it continues from.
  continueTraining: async (_args, r) => {
    const jobId = str(data(r).jobId);
    if (!jobId) return no('the tool gave no run id, so the run cannot be found on the GPU');
    const s = await podStatus(jobId);
    if (s.phase === 'failed') return no(`the GPU has the run but it failed: ${s.error ?? 'no reason given'}`);
    const { useTrainingStore } = await import('@/stores/training-store');
    const j = useTrainingStore.getState().job;
    if (j?.jobId !== jobId || !j.continuedFrom) return no('the studio does not hold this run as a continued one');
    return yes(`the GPU holds run ${jobId}, now "${s.phase}", continuing from step ${j.continuedFrom}`,
      s.resumed_from == null ? 'the trainer reports the step it continued from once training starts — readTrainingStudio shows it' : undefined);
  },
  stopTraining: async (_args, r) => {
    const jobId = str(data(r).jobId);
    if (!jobId) return no('no run id to check');
    // the trainer needs a moment to stop: look a few times
    for (let i = 0; i < 6; i++) {
      const s = await podStatus(jobId);
      if (['stopped', 'done', 'failed'].includes(s.phase)) return yes(`run ${jobId} is "${s.phase}" on the GPU; saved versions: ${s.checkpoints.join(', ') || 'none yet'}`);
      await new Promise((res) => setTimeout(res, 1000));
    }
    return yes(`the GPU took the stop for run ${jobId}`, 'it is still winding down — readTrainingStudio in a moment shows when it has stopped');
  },
};

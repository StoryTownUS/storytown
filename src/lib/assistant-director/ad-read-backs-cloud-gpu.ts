/**
 * Read-backs (CONFIRMS) for the cloud-GPU tools — RunPod and the pod are asked AGAIN, by pod id; never the tool's words.
 */
import { type Confirm, yes, no, data, str } from './ad-read-back-kit';

export const CLOUD_GPU_READ_BACKS: Readonly<Record<string, Confirm>> = {
  rentCloudGpu: async (_args, r) => {
    const podId = str(data(r).podId);
    if (!podId) return no('the tool gave no pod id, so RunPod cannot be asked');
    const { podExists } = await import('@/lib/cloud-gpu/cloud-gpu');
    return (await podExists(podId)) ? yes(`RunPod lists pod ${podId}; it is setting up (not ready yet — say so) and billing since it was rented (setup is billed too — never say it is free yet)`) : no(`RunPod does not list pod ${podId}`);
  },
  stopCloudGpu: async (_args, r) => {
    const podId = str(data(r).podId);
    if (!podId) return no('no pod id to check');
    const { podExists } = await import('@/lib/cloud-gpu/cloud-gpu');
    return (await podExists(podId)) ? no(`RunPod STILL lists pod ${podId} — it is not stopped`) : yes(`RunPod no longer lists pod ${podId}: it is gone`);
  },
  cancelGpuJob: async (_args, r) => { // the job list says "Cancelled by you" AND the pod's own queue no longer holds the prompt
    const d = data(r), jobId = str(d.jobId), pid = str(d.promptId), url = str(d.comfyUrl);
    if (!jobId || !pid || !url) return no('the tool gave no job / prompt id, so the GPU cannot be asked');
    const { useJobStatus } = await import('@/stores/job-status-store');
    if (!useJobStatus.getState().jobs[jobId]?.cancelled) return no(`the jobs list does not say job ${jobId} was cancelled`);
    const [{ fetchComfyQueue }, { tokenFor }] = await Promise.all([import('@/lib/job-status/comfy-watch'), import('@/lib/job-status/gpu-cancel')]);
    const q = await fetchComfyQueue(url, await tokenFor(url)).catch(() => null);
    if (!q) return no('the GPU did not answer its queue, so the cancel could not be checked');
    return q.running.includes(pid) || q.pending.includes(pid) ? no(`the GPU STILL holds prompt ${pid}`) : yes('the GPU’s own queue no longer holds it; the jobs list says "Cancelled by you"');
  },
  extendCloudGpu: async (args, r) => {
    const said = Number(data(r).minutesLeft);
    const { cloudGpuStatus } = await import('@/lib/cloud-gpu/cloud-gpu');
    const now = (await cloudGpuStatus(args.for === 'training' ? 'training' : 'shots'))?.minutesLeft;
    if (typeof now !== 'number') return no('the GPU did not report its time left');
    return Math.abs(now - said) <= 3 ? yes(`the GPU itself says it stops in ${now} min`) : no(`the GPU says ${now} min left, not ${said}`);
  },
};

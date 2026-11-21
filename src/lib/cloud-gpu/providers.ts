/* Rented-GPU providers — THE one list (owner plan 2026-11-11: provider-neutral).
   Browser-safe (no server imports). Adding Prime Intellect later = one more entry here
   + its key field in key-bag.ts CLIENT_KEY_TO_ENV + providerStore UserProviderConfig. */

export interface CloudGpuProvider {
    id: 'runpod';
    name: string;
    /** Plain words for the Settings key line. */
    blurb: string;
    /** UserProviderConfig field holding the user's key (BYOK). */
    keyField: 'runpodKey';
    /** KeyBag name (CLIENT_KEY_TO_ENV value). */
    envVar: 'RUNPOD_API_KEY';
    signupUrl: string;
}

export const CLOUD_GPU_PROVIDERS: CloudGpuProvider[] = [
    {
        id: 'runpod',
        name: 'RunPod',
        blurb: 'rent a cloud GPU for LTX',
        keyField: 'runpodKey',
        envVar: 'RUNPOD_API_KEY',
        signupUrl: 'https://www.runpod.io/console/user/settings',
    },
];

/** Default name of the RunPod Secret holding the user's Hugging Face token (the pod reads
 *  `{{ RUNPOD_SECRET_<name> }}`; StoryTown never sees the token itself). */
export const DEFAULT_HF_SECRET_NAME = 'hf_token';

/** Settings → Run your own server → Cloud GPU "Check" for a rented-GPU key: through the server door (/api/cloud-gpu/key-check) with the
 *  user's whole key bag — the same way every route gets keys. Read-only; a bad key comes back with the real reason. */
export async function checkCloudGpuKey(
    provider: CloudGpuProvider['id'],
    providerKeys: object,
    hfSecretName: string | undefined,
): Promise<{ ok: boolean; reason?: string }> {
    const res = await fetch('/api/cloud-gpu/key-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, providerKeys, hfSecretName }),
    });
    const j = await res.json().catch(() => null) as { ok?: unknown; reason?: unknown; error?: unknown } | null;
    if (!j || typeof j.ok !== 'boolean') {
        return { ok: false, reason: typeof j?.error === 'string' ? j.error : `The key check didn't answer (HTTP ${res.status}).` };
    }
    return { ok: j.ok, reason: typeof j.reason === 'string' ? j.reason : undefined };
}

/** Disk space for a rented pod (owner 2026-11-14: a setting, verified). The full LTX pack is ≈250 GB; 250 GB of disk
 *  overflowed live, 350 GB worked. ONE setting (`runpodDiskGb`) behind Settings and the AD's rent. */
export const DEFAULT_POD_DISK_GB = 350;
export const MIN_POD_DISK_GB = 320; // the pod needs 300 GB FREE (pick-root.sh); the image + filesystem take ~15–20 GB of the rented disk
export const MAX_POD_DISK_GB = 2000;
export const DISK_TOO_SMALL = `The full LTX pack needs at least ${MIN_POD_DISK_GB} GB (300 GB free after the system)`;
export const podDiskGb = (cfg: { runpodDiskGb?: number }) => cfg.runpodDiskGb ?? DEFAULT_POD_DISK_GB;
/** A TRAINING-only pod (boot.sh PROFILE=train) needs far less than the full pack (owner job gpu-split-merge 2026-11-20):
 *  the 4 model files boot.sh keeps for train (sizes = Hugging Face's, gpu-pod/DEPLOY-files.md rows 5/52/54/55:
 *  42.0 + 26.3 + 1.5 + 0.4 GB) + the trainer (LTX-2 repo + uv's .venv + cache, ~20 GB est.) + clips, prepared latents and
 *  previews (~10 GB est.) + saved versions and the resume set (~10 GB est., default every = steps/8) ≈ 110 GB → ×2 headroom
 *  = 220 GB FREE (boot.sh exports NEED_GB=220 for pick-root.sh); +20 GB for the image/filesystem, as for MIN_POD_DISK_GB.
 *  ponytail: the trainer/clips/versions shares are estimates, not yet measured on a live train pod — re-measure on one
 *  (`df` after a run) and lower this if the real use is smaller. */
export const TRAIN_MODELS_GB = 42.0 + 26.3 + 1.5 + 0.4;
export const TRAIN_NEED_FREE_GB = 220;
export const TRAIN_POD_DISK_GB = TRAIN_NEED_FREE_GB + 20;
/** The disk a role rents: the shots GPU = the Settings "Disk space"; the training GPU = what training needs (fixed). */
export const diskForProfile = (profile: 'render' | 'train', cfg: { runpodDiskGb?: number }) => (profile === 'train' ? TRAIN_POD_DISK_GB : podDiskGb(cfg));
/** null = fine; else the plain refusal (before any call). */
export function diskRefusal(gb: number, profile: 'render' | 'train' = 'render'): string | null {
    if (profile === 'train' && !(gb >= TRAIN_POD_DISK_GB)) return `Training needs at least ${TRAIN_POD_DISK_GB} GB of disk space (you set ${Number.isFinite(gb) ? gb : 'none'}). Not renting.`;
    if (profile !== 'train' && !(gb >= MIN_POD_DISK_GB)) return `${DISK_TOO_SMALL} of disk space (you set ${Number.isFinite(gb) ? gb : 'none'}). Not renting.`;
    if (gb > MAX_POD_DISK_GB) return `Disk space can be at most ${MAX_POD_DISK_GB} GB. Not renting.`;
    return null;
}

/* Rent / read / stop a Storytown GPU pod on the user's own RunPod account — SERVER ONLY (the key never reaches the
   browser). Ported from the lab runner proven live (origin/lab/ltx gpu-pod/run/gpu-run.ts: up · status · stop).
   REST v2 only (v1 + GraphQL retire 2026-11-15). BYOK: the caller passes the key from the request's key bag.
   Every failure has a kind (honesty step 12). Steps are short (Vercel): rent = preflight + create, the browser polls. */
import { randomBytes } from 'node:crypto';
import { RUNPOD_REST } from './runpod-key-check';
import { GPU_KIT_FETCH_SH } from './gpu-kit.generated';
import { kitForPod } from './kit-store';
import { DEFAULT_POD_DISK_GB, diskRefusal } from './providers';
import { isPersonalMode, PERSONAL_GPU_LINE } from '@/lib/personal-mode';

export const POD_IMAGE = 'runpod/pytorch:2.1.0-cu1281-torch280-ubuntu2404';
export const DEFAULT_GPU = 'NVIDIA A100-SXM4-80GB';
export const POD_DISK_GB = DEFAULT_POD_DISK_GB; // the default of the Settings "Disk space"; 250 GB overflowed (gpu-pod/MAP.md)
/** RunPod refuses a request body over 102400 bytes (413, docs.runpod.io/api-reference-v2/pods/create-a-pod). Ours stays
 *  far under it, checked before sending. */
export const MAX_POD_BODY_BYTES = 90_000;
export const MAX_HOURS = 12;
/** render = the shots GPU, train = the training GPU (gpu split 2026-11-20). boot.sh still runs an old 'both' pod; the app never asks for one. */
export type GpuProfile = 'render' | 'train';

/** provider = network/timeout/5xx (may retry once) · app-bug = OUR request was wrong (413) · refused = RunPod said no
 *  (other 4xx, or it gave less disk than asked) · kit-missing = the setup package isn't in our storage. */
export type RentFailKind = 'no-key' | 'bad-input' | 'over-cap' | 'provider' | 'not-gone' | 'app-bug' | 'refused' | 'kit-missing';
export const TOO_LARGE_LINE = "Story Town's setup package is too large for RunPod — this is our bug; nothing was rented or charged.";
export class RentFail extends Error {
  readonly kind: RentFailKind; // declared field (no parameter properties: strip-only TS can't run them)
  constructor(message: string, kind: RentFailKind) {
    super(message);
    this.kind = kind;
  }
}

async function rest(key: string, method: string, path: string, body?: unknown) {
  let r: Response;
  try {
    r = await fetch(RUNPOD_REST + path, {
      method, headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    throw new RentFail(`Could not reach RunPod: ${(e as Error).message}`, 'provider');
  }
  const text = await r.text();
  if (r.status === 404) return { __notFound: true };
  if (!r.ok) {
    if (r.status === 413) throw new RentFail(TOO_LARGE_LINE, 'app-bug');
    let why = text.slice(0, 300); // RunPod's own words — never the key (it is only in the header)
    try { const j = JSON.parse(text); why = String(j.error ?? j.message ?? why).slice(0, 300); } catch { /* plain text */ }
    if (r.status === 401 || r.status === 403) throw new RentFail(`RunPod refused the key (${r.status}): ${why}`, 'no-key');
    if (r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429) {
      throw new RentFail(`RunPod refused it: ${why.replace(/[.\s]+$/, '')}. Nothing was rented.`, 'refused');
    }
    throw new RentFail(`RunPod ${method} ${path.split('?')[0]} → ${r.status}: ${why}`, 'provider');
  }
  return text ? JSON.parse(text) : {};
}

/** Which GPUs can run the full Storytown pod (LTX pack + ComfyUI + trainer): NVIDIA (the image is CUDA), ≥ 80 GB.
 *  "proven" = run live end to end; "untested" = should work, never run yet — the picker SAYS which. */
export const PROVEN_GPUS: ReadonlySet<string> = new Set(['NVIDIA A100-SXM4-80GB']); // live 2026-11-11/12
export const MIN_VRAM_GB = 80;
export type GpuFit = 'proven' | 'untested' | 'too-small' | 'not-supported';
export function gpuFit(g: { id: string; manufacturer?: string; memoryGb: number }): GpuFit {
  if (!/nvidia/i.test(g.manufacturer ?? g.id) || / MIG /.test(g.id)) return 'not-supported';
  if (g.memoryGb < MIN_VRAM_GB) return 'too-small';
  return PROVEN_GPUS.has(g.id) ? 'proven' : 'untested';
}
export interface CatalogGpu { id: string; name: string; memoryGb: number; pricePerHour: number; fit: GpuFit }

/** RunPod's live market: every secure-cloud GPU on offer now, its memory and on-demand rate. Cheapest first. */
export async function gpuCatalog(key: string): Promise<CatalogGpu[]> {
  const d = await rest(key, 'GET', '/catalog/gpus');
  type Raw = { id: string; name?: string; manufacturer?: string; memory?: number; secure?: boolean; price?: { secure?: number } };
  return ((d.gpus ?? []) as Raw[])
    .filter((g) => g.secure && (g.price?.secure ?? 0) > 0)
    .map((g) => {
      const base = { id: g.id, name: g.name ?? g.id, memoryGb: Number(g.memory ?? 0), pricePerHour: Number(g.price!.secure) };
      return { ...base, fit: gpuFit({ ...base, manufacturer: g.manufacturer }) };
    })
    .sort((a, b) => a.pricePerHour - b.pricePerHour);
}

export interface RentRequest { maxPricePerHour: number; maxHours: number; gpu: string; profile: GpuProfile; hfSecretName: string; origins: string[]; diskGb: number }
export interface Rented { podId: string; url: string; token: string; gpu: string; gpuName: string; costPerHr: number; maxHours: number; profile: GpuProfile; rentedAt: string; diskGb: number }

/** The pod's env: the kit's signed link + sha256 (never the kit bytes — RunPod caps the body at 100 KB), token, HF
 *  secret reference, lifetime. */
export function podEnv(token: string, r: RentRequest, kit: { url: string; sha256: string }): Record<string, string> {
  return {
    STORYTOWN_GPU_TOKEN: token, HF_TOKEN: `{{ RUNPOD_SECRET_${r.hfSecretName} }}`,
    GATE_ALLOWED_ORIGINS: r.origins.join(','), MAX_HOURS: String(r.maxHours), PROFILE: r.profile,
    KIT_URL: kit.url, KIT_SHA256: kit.sha256,
  };
}
/** gpu-pod/fetch-kit.sh: fetch KIT_URL, refuse unless sha256 = KIT_SHA256, then run boot.sh. */
export const ENTRYPOINT = ['bash', '-c', GPU_KIT_FETCH_SH];

/** The POST /pods body — one place, so the size guard measures exactly what is sent.
 *  NO `mounts` on purpose: v2 `disk` is "Container disk in GB (ephemeral, wiped on restart)" — the Settings disk space —
 *  and `mounts.persistent` is a separate host volume ("Deprecated: prefer NetworkMount", the reply example shows 20 GB at
 *  /workspace; docs.runpod.io/api-reference-v2/pods/create-a-pod). We ask for none, so the space lands on the container
 *  disk; if RunPod adds a small /workspace anyway, boot's pick-root.sh installs by real free space, never by existence. */
export function podBody(token: string, r: RentRequest, kit: { url: string; sha256: string }) {
  return {
    name: `storytown-${Date.now().toString(36)}`, image: POD_IMAGE, gpu: { id: r.gpu, count: 1 }, cloud: 'SECURE',
    disk: r.diskGb, ports: ['8888/http'], entrypoint: ENTRYPOINT, env: podEnv(token, r, kit),
  };
}

/** Refusals BEFORE any spend: cap, hours, profile, GPU under the cap, the HF secret present. Then ONE named GPU. */
export async function rentPod(key: string, r: RentRequest): Promise<Rented> {
  if (!key?.trim()) throw new RentFail('Add your RunPod key first (Settings → Run your own server → Cloud GPU).', 'no-key');
  if (isPersonalMode()) throw new RentFail(PERSONAL_GPU_LINE, 'kit-missing'); // before ANY RunPod call: $0
  if (!(r.maxPricePerHour > 0)) throw new RentFail('Set a price cap per hour: renting never runs without one.', 'bad-input');
  if (!(r.maxHours > 0 && r.maxHours <= MAX_HOURS)) throw new RentFail(`Hours must be between 0 and ${MAX_HOURS}: the pod stops itself after them.`, 'bad-input');
  if (r.profile !== 'render' && r.profile !== 'train') throw new RentFail('Profile must be "render" (shots) or "train" (training).', 'bad-input');
  if (!r.origins.length || r.origins.some((o) => !/^https?:\/\/[^/]+$/.test(o))) throw new RentFail('The app address the GPU must accept is missing.', 'bad-input');
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(r.hfSecretName)) throw new RentFail('The RunPod Secret name has odd characters.', 'bad-input');
  const disk = diskRefusal(r.diskGb, r.profile === 'train' ? 'train' : 'render');
  if (disk) throw new RentFail(disk, 'bad-input');
  const offer = (await gpuCatalog(key)).find((g) => g.id === r.gpu);
  if (!offer) throw new RentFail(`RunPod has no ${r.gpu} on offer right now.`, 'over-cap');
  if (offer.fit === 'not-supported') throw new RentFail(`${offer.name} can't run the Storytown pod (it needs an NVIDIA GPU).`, 'bad-input');
  if (offer.fit === 'too-small') throw new RentFail(`${offer.name} has ${offer.memoryGb} GB — the full LTX pack needs ${MIN_VRAM_GB} GB or more.`, 'bad-input');
  const price = offer.pricePerHour;
  if (price > r.maxPricePerHour) throw new RentFail(`${offer.name} is $${price}/h right now — over your limit of $${r.maxPricePerHour}/h. Not renting.`, 'over-cap');
  const secrets = ((await rest(key, 'GET', '/account/secrets')).secrets ?? []).map((s: { name: string }) => s.name);
  if (!secrets.includes(r.hfSecretName)) {
    throw new RentFail(`There is no RunPod Secret named "${r.hfSecretName}" — create it once at runpod.io → Secrets (your Hugging Face token).`, 'no-key');
  }
  const kit = await kitForPod(); // the exact kit in OUR storage (signed link) — refuses with $0 if it isn't there
  const token = randomBytes(32).toString('hex'); // the pod's password: made here, never shown, never logged
  const body = podBody(token, r, kit);
  const bytes = Buffer.byteLength(JSON.stringify(body));
  if (bytes > MAX_POD_BODY_BYTES) throw new RentFail(`${TOO_LARGE_LINE} (${Math.round(bytes / 1024)} KB)`, 'app-bug');
  const pod = await rest(key, 'POST', '/pods', body);
  if (!pod?.id) throw new RentFail('RunPod did not create a pod.', 'provider');
  const rented: Rented = { podId: pod.id, url: `https://${pod.id}-8888.proxy.runpod.net`, token, gpu: pod.gpu?.id ?? r.gpu, gpuName: offer.name,
    costPerHr: Number(pod.cost ?? price), maxHours: r.maxHours, profile: r.profile, rentedAt: new Date().toISOString(), diskGb: r.diskGb };
  if (!(rented.costPerHr <= r.maxPricePerHour) || rented.gpu !== r.gpu) { // picked = run, or it doesn't stay
    await terminatePod(key, rented.podId).catch(() => {});
    throw new RentFail(`RunPod gave ${rented.gpu} at a different price than asked — stopped it at once.`, 'over-cap');
  }
  // Read back the disk RunPod really gave (GET /v2/pods/{id} → disk, GB). Less than asked = the install would overflow.
  let gaveGb: number;
  try {
    gaveGb = Number((await rest(key, 'GET', `/pods/${pod.id}`)).disk);
  } catch (e) {
    const { gone } = await terminatePod(key, rented.podId).catch(() => ({ gone: false }));
    throw new RentFail(`Could not read back pod ${pod.id}'s disk space (${(e as Error).message}) — ${gone ? 'stopped it at once; you pay only for the seconds it ran' : 'tried to stop it; check runpod.io → Pods'}.`, 'provider');
  }
  if (!(gaveGb >= r.diskGb)) {
    const { gone } = await terminatePod(key, rented.podId).catch(() => ({ gone: false }));
    throw new RentFail(`RunPod gave this pod ${Number.isFinite(gaveGb) ? `only ${gaveGb} GB` : 'an unknown amount'} of disk space, not the ${r.diskGb} GB asked — the full LTX pack would not fit. `
      + (gone ? 'Stopped it at once (checked: gone); you pay only for the seconds it ran.' : 'Tried to stop it but RunPod still lists it — check runpod.io → Pods.'), 'refused');
  }
  return rented;
}

export interface PodState { exists: boolean; status: string; costPerHr?: number; gpu?: string }
export async function podState(key: string, podId: string): Promise<PodState> {
  if (!/^[a-z0-9]{6,40}$/.test(podId)) throw new RentFail('Not a pod id.', 'bad-input');
  const p = await rest(key, 'GET', `/pods/${podId}`);
  if (p.__notFound || p.status === 'TERMINATED') return { exists: false, status: 'TERMINATED' };
  return { exists: true, status: String(p.status ?? p.desiredStatus ?? 'UNKNOWN'), costPerHr: p.cost, gpu: p.gpu?.id };
}

/** Terminate, then READ BACK that it is gone (never "asked to stop" = stopped). Short enough for one request. */
export async function terminatePod(key: string, podId: string, tries = 8): Promise<{ gone: boolean }> {
  if (!/^[a-z0-9]{6,40}$/.test(podId)) throw new RentFail('Not a pod id.', 'bad-input');
  await rest(key, 'DELETE', `/pods/${podId}`);
  for (let i = 0; i < tries; i++) {
    if (!(await podState(key, podId)).exists) return { gone: true };
    await new Promise((r) => setTimeout(r, 2500));
  }
  return { gone: false };
}

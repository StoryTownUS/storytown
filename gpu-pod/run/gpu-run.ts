#!/usr/bin/env node
/**
 * gpu-run.ts — rent an LTX GPU pod on RunPod, let it set itself up, use it over HTTPS, stop it. No SSH, no agent judgment:
 * every step checks itself and stops loudly. Once a pod exists, ANY failure terminates it (unless the step that
 * failed is the pod's own boot and --keep-failed was given, for debugging).
 *
 *   node gpu-pod/run/gpu-run.ts prices                       GPU prices (read-only)
 *   node gpu-pod/run/gpu-run.ts up     --max-price 2.6 --max-hours 3 [--profile render|train|both] [--gpus a,b] [--origins ...]
 *                                                          rent → boot → ready; leaves it running for the app
 *   node gpu-pod/run/gpu-run.ts status <run-id>              pod + boot phase (read-only)
 *   node gpu-pod/run/gpu-run.ts check  <run-id>              every app LTX recipe vs the live pod, THROUGH the gate
 *   node gpu-pod/run/gpu-run.ts render <run-id> --prompt "…" [--seconds 4] [--size 1280x704] [--recipe text-image-to-video]
 *                                                          one shot via the APP's own submit/poll code + result check (ffprobe)
 *   node gpu-pod/run/gpu-run.ts train-smoke <run-id>         ('both' pod) render clips → train 50 steps → preview → install → render with it
 *   node gpu-pod/run/gpu-run.ts dfr    <run-id> [--width 1024 --height 576 --frames 121 --temporal 0|1|2 --spatial 1|2 --prompt "…"]
 *                                                           Lightricks DFR (fidelity render) through the gate → download → measured
 *   node gpu-pod/run/gpu-run.ts extend <run-id> --hours 2    add hours to the pod's lifetime (gate-owned, hard cap 24 h)
 *   node gpu-pod/run/gpu-run.ts stop   <run-id>              terminate + verify gone + write the receipt
 *   node gpu-pod/run/gpu-run.ts run    --max-price .. --max-hours ..   up → check → stop (the full loop)
 *
 * Env: RUNPOD_API_KEY (in the cloud chat: any placeholder; the proxy injects the real key),
 *      STATE_DIR (default ~/.storytown-gpu-runs; holds the per-pod gate token, mode 0600 — never commit it).
 * The user's Hugging Face token never passes through here: the pod reads it from the RunPod secret named by
 * --hf-secret (default hf_token) via RunPod's {{ RUNPOD_SECRET_<name> }} substitution.
 * RunPod REST API v2 only (v1 + GraphQL are deprecated; v1 retires 2026-11-15). The key needs Pods R/W, Catalog R,
 * Secrets R (names only), Billing R. Behind an HTTPS proxy run with NODE_USE_ENV_PROXY=1.
 * Test hooks (used by test-gpu-run.ts only): RUNPOD_REST, POD_URL_TEMPLATE, POLL_MS.
 */
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { register } from 'node:module';

register('./app-alias.mjs', import.meta.url); // so render() can import the app's own ComfyUI code

const REST = process.env.RUNPOD_REST ?? 'https://api.runpod.io/v2';
const POD_URL = process.env.POD_URL_TEMPLATE ?? 'https://{id}-8888.proxy.runpod.net';
const POLL_MS = Number(process.env.POLL_MS ?? 15000);
const STATE_DIR = process.env.STATE_DIR ?? join(homedir(), '.storytown-gpu-runs');
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const IMAGE = 'runpod/pytorch:2.1.0-cu1281-torch280-ubuntu2404';
// Money rule (docs/ad/money-doors.md): the GPU picked = the GPU that runs. Default = ONE named GPU, never a silent swap.
// A fallback list runs only when the caller passes one (--gpus a,b), and the receipt names which one ran.
const DEFAULT_GPUS = ['NVIDIA A100-SXM4-80GB'];
// Setup stop = activity, not a clock (owner 2026-11-21; same rule as the app's cloud-gpu setupStopRule): no new setup output
// for 30 min (gate quiet_s), or past the 180 min safety cap. The old fixed 90 min killed a working trainer install.
const SETUP_QUIET_STOP_MIN = 30;
const SETUP_CAP_MIN = 180;

type Step = { name: string; ok: boolean; at: string; detail: string };
type Run = {
  id: string; createdAt: string; podId?: string; token?: string; url?: string; gpu?: string; costPerHr?: number;
  maxPrice: number; maxHours: number; rentedAt?: string; stoppedAt?: string; steps: Step[];
};

// ---------- small helpers ----------
/** Honesty step 12: every failure has a type, so the caller (and later the AD) reacts to the real reason. */
export type FailKind = 'no-key' | 'bad-input' | 'over-cap' | 'provider' | 'boot-failed' | 'timeout' | 'gate-auth'
  | 'check-failed' | 'not-gone' | 'stopped' | 'render-failed' | 'result-check';
export class Fail extends Error {
  kind: FailKind; // (no parameter properties: Node's type stripping can't run them)
  constructor(message: string, kind: FailKind = 'bad-input') { super(message); this.kind = kind; }
}
const now = () => new Date().toISOString();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const key = () => {
  const k = process.env.RUNPOD_API_KEY;
  if (!k) throw new Fail('RUNPOD_API_KEY is not set (in the cloud chat any placeholder works: the proxy injects the key).', 'no-key');
  return k;
};

/** Honesty step 11: Ctrl+C / kill while a pod exists → terminate it (verified) before exiting. */
let unguard = () => {};
function guard(run: Run) {
  const onSignal = async (sig: string) => {
    console.error(`\n${sig}: stopping pod ${run.podId} before exit…`);
    step(run, 'interrupted', false, `[stopped] ${sig} received`);
    try { await stop(run); } finally { process.exit(130); }
  };
  const a = () => void onSignal('SIGINT'); const b = () => void onSignal('SIGTERM');
  process.once('SIGINT', a); process.once('SIGTERM', b);
  unguard = () => { process.off('SIGINT', a); process.off('SIGTERM', b); };
}

async function rest(method: string, path: string, body?: unknown) {
  const r = await fetch(REST + path, {
    method, headers: { Authorization: `Bearer ${key()}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  if (!r.ok) throw new Fail(`RunPod ${method} ${path} → HTTP ${r.status}: ${text.slice(0, 400)}`, r.status === 401 || r.status === 403 ? 'no-key' : 'provider');
  return text ? JSON.parse(text) : null;
}

/** Secure-cloud on-demand $/h per GPU id, from the v2 catalog. */
async function gpuPrices(): Promise<Record<string, number>> {
  const d = await rest('GET', '/catalog/gpus');
  return Object.fromEntries((d.gpus ?? []).filter((g: any) => g.secure && g.price?.secure).map((g: any) => [g.id, g.price.secure]));
}

async function secretNames(): Promise<string[]> {
  return ((await rest('GET', '/account/secrets')).secrets ?? []).map((s: any) => s.name);
}

/** The pod's own container log (v2 /logs, an event stream) — read a few seconds, never hang. For honest failure reports. */
export async function podLogs(podId: string, tail = 60): Promise<string> {
  try {
    const r = await fetch(`${REST}/pods/${podId}/logs?tail=${tail}`, { headers: { Authorization: `Bearer ${key()}` }, signal: AbortSignal.timeout(8000) });
    if (!r.ok || !r.body) return `(logs HTTP ${r.status})`;
    let text = '';
    const reader = r.body.getReader();
    const until = Date.now() + 6000;
    while (Date.now() < until) {
      const { value, done } = await reader.read();
      if (done) break;
      text += new TextDecoder().decode(value);
    }
    reader.cancel().catch(() => {});
    return text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n').slice(-3000) || text.slice(-3000);
  } catch (e) { return `(logs unavailable: ${(e as Error).message.slice(0, 80)})`; }
}

async function gate(run: Run, path: string, init: RequestInit = {}) {
  return fetch(run.url + path, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${run.token}` } });
}

// ---------- state + receipt ----------
const statePath = (id: string) => join(STATE_DIR, `${id}.json`);
function save(run: Run) {
  mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
  writeFileSync(statePath(run.id), JSON.stringify(run, null, 2));
  chmodSync(statePath(run.id), 0o600);
}
function load(id: string): Run {
  if (!existsSync(statePath(id))) throw new Fail(`No run ${id} in ${STATE_DIR}`);
  return JSON.parse(readFileSync(statePath(id), 'utf8'));
}
function step(run: Run, name: string, ok: boolean, detail: string) {
  run.steps.push({ name, ok, at: now(), detail });
  save(run);
  console.log(`${ok ? '✅' : '❌'} ${name} — ${detail}`);
}
/** The receipt says only what the steps proved. Cost = price × billed time from rent to verified stop. */
export function receipt(run: Run) {
  const hours = run.rentedAt ? ((Date.parse(run.stoppedAt ?? now()) - Date.parse(run.rentedAt)) / 3.6e6) : 0;
  const lines = [
    `# GPU run ${run.id}`, '',
    `Pod: ${run.podId ?? '(never rented)'} · GPU: ${run.gpu ?? '—'} · $${run.costPerHr ?? 0}/h · cap $${run.maxPrice}/h`,
    `Rented: ${run.rentedAt ?? '—'} · Stopped: ${run.stoppedAt ?? 'STILL RUNNING'} · ≈ ${hours.toFixed(2)} h · ≈ $${(hours * (run.costPerHr ?? 0)).toFixed(2)}`,
    '', '| Step | Result | At | Detail |', '|---|---|---|---|',
    ...run.steps.map((s) => `| ${s.name} | ${s.ok ? '✅' : '❌'} | ${s.at} | ${s.detail.replace(/\n/g, ' ').replace(/\|/g, '/').slice(0, 300)} |`),
  ];
  const out = join(STATE_DIR, `${run.id}.receipt.md`);
  writeFileSync(out, lines.join('\n') + '\n');
  return out;
}

// ---------- the kit the pod boots from (repo is private: it travels in the pod's env, ~55 KB) ----------
export function buildKit(): string {
  const ltx = execFileSync('bash', ['-c', `grep -l '"LTX\\|LTXV\\|ltx-2' workflows/*/workflow.json | xargs -n1 dirname`], { cwd: REPO })
    .toString().trim().split('\n').filter((d) => d && !d.includes('_archive'));
  const files = ['gpu-pod/boot.sh', 'gpu-pod/progress.sh', 'gpu-pod/pick-root.sh', 'gpu-pod/setup-pod.sh', 'gpu-pod/install-ltx-package.sh', 'gpu-pod/ltx-package.tsv',
    'gpu-pod/pod-lock.txt', 'gpu-pod/patches/ltxvideo-stg-attention-container.patch', 'gpu-pod/pod-check.sh', 'gpu-pod/recipe-check.py', 'gpu-pod/gate/gate.py',
    'gpu-pod/setup-trainer.sh', 'gpu-pod/train-check.sh', 'gpu-pod/train/make_config.py', 'gpu-pod/train/run_train.py',
    'gpu-pod/gate/train_api.py',
    'gpu-pod/gate/dfr_api.py',
    ...ltx.flatMap((d) => [`${d}/workflow.json`, `${d}/manifest.json`])];
  return execFileSync('tar', ['czf', '-', ...files], { cwd: REPO }).toString('base64');
}

/** Linux caps ONE env var at 128 KB (MAX_ARG_STRLEN): the kit travels as STORYTOWN_KIT, _2.._4; boot.sh joins them. */
export const KIT_PART = 100_000;
export function kitParts(kit: string): Record<string, string> {
  if (kit.length > 4 * KIT_PART) throw new Fail(`the kit is ${kit.length} bytes — over 4 env parts`, 'bad-input');
  const out: Record<string, string> = {};
  for (let i = 0; i * KIT_PART < kit.length; i++) out[i ? `STORYTOWN_KIT_${i + 1}` : 'STORYTOWN_KIT'] = kit.slice(i * KIT_PART, (i + 1) * KIT_PART);
  return out;
}

// ---------- steps ----------
export async function up(opts: { maxPrice: number; maxHours: number; gpus: string[]; origins: string; hfSecret: string; disk: number; keepFailed?: boolean; profile?: 'render' | 'train' | 'both' }) {
  if (!(opts.maxPrice > 0)) throw new Fail('--max-price (USD/hour) is required: the run refuses to rent without a price cap.');
  if (!(opts.maxHours > 0 && opts.maxHours <= 12)) throw new Fail('--max-hours (0–12) is required: the pod deletes itself after it.');
  if (!['render', 'train', 'both'].includes(opts.profile ?? 'render')) throw new Fail('--profile must be render, train or both');
  const run: Run = { id: `run-${Date.now().toString(36)}`, createdAt: now(), maxPrice: opts.maxPrice, maxHours: opts.maxHours, steps: [] };
  save(run);

  // 1. preflight: key works, some allowed GPU is under the cap
  const prices = await gpuPrices();
  const affordable = opts.gpus.filter((g) => prices[g] !== undefined && prices[g] <= opts.maxPrice);
  if (!affordable.length) {
    step(run, 'preflight', false, `no GPU under $${opts.maxPrice}/h among ${opts.gpus.map((g) => `${g}=$${prices[g] ?? '?'}`).join(', ')}`);
    throw new Fail('Nothing affordable — not renting.', 'over-cap');
  }
  // the pod reads the HF token from this RunPod secret; without it every gated download fails ~10 min in (paid)
  if (!(await secretNames()).includes(opts.hfSecret)) {
    step(run, 'preflight', false, `RunPod secret "${opts.hfSecret}" not found — create it at runpod.io → Secrets (value: your Hugging Face read token)`);
    throw new Fail(`RunPod secret "${opts.hfSecret}" is missing — not renting.`, 'no-key');
  }
  step(run, 'preflight', true, `secret "${opts.hfSecret}" present · candidates: ${affordable.map((g) => `${g} $${prices[g]}`).join(', ')}`);

  // 2. rent
  run.token = randomBytes(32).toString('hex');
  const kit = buildKit();
  // v2: one GPU type per pod. The default list IS one GPU; a caller's explicit list is tried in order (named on the receipt).
  let pod: any; const refused: string[] = [];
  for (const gpuId of affordable) {
    try {
      pod = await rest('POST', '/pods', {
        name: `storytown-ltx-${run.id}`, image: IMAGE, gpu: { id: gpuId, count: 1 }, cloud: 'SECURE',
        disk: opts.disk, ports: ['8888/http'],
        entrypoint: ['bash', '-c', 'mkdir -p /root/kit-boot && printf %s "$STORYTOWN_KIT${STORYTOWN_KIT_2:-}${STORYTOWN_KIT_3:-}${STORYTOWN_KIT_4:-}" | base64 -d | tar xz -C /root/kit-boot gpu-pod/boot.sh && exec bash /root/kit-boot/gpu-pod/boot.sh'],
        env: {
          ...kitParts(kit), STORYTOWN_GPU_TOKEN: run.token, HF_TOKEN: `{{ RUNPOD_SECRET_${opts.hfSecret} }}`,
          GATE_ALLOWED_ORIGINS: opts.origins, MAX_HOURS: String(opts.maxHours), PROFILE: opts.profile ?? 'render',
        },
      });
      break;
    } catch (e) {
      if (e instanceof Fail && e.kind === 'no-key') throw e; // a permission problem won't change with another GPU
      refused.push(`${gpuId}: ${(e as Error).message.slice(0, 160)}`);
    }
  }
  if (!pod) { step(run, 'rent', false, `RunPod refused every GPU asked — ${refused.join(' | ')}`); throw new Fail('no pod created', 'provider'); }
  run.podId = pod.id; run.rentedAt = now(); run.url = POD_URL.replace('{id}', pod.id);
  run.costPerHr = pod.cost; run.gpu = pod.gpu?.id ?? '?';
  save(run);
  guard(run);
  try {
    if (!(Number(run.costPerHr) <= opts.maxPrice)) throw new Fail(`pod price $${run.costPerHr}/h is over the cap $${opts.maxPrice}/h`, 'over-cap');
    step(run, 'rent', true, `pod ${pod.id} · ${run.gpu} · $${run.costPerHr}/h · kit ${Math.round(kit.length / 1024)} KB`);
    await waitReady(run);
  } catch (e) {
    step(run, 'up', false, `[${e instanceof Fail ? e.kind : 'provider'}] ${(e as Error).message}`);
    if (opts.keepFailed && e instanceof Fail && e.kind === 'boot-failed') {
      // only on request, only for a boot failure: the pod stays up (and bills) to be inspected; MAX_HOURS still applies
      step(run, 'kept', true, `pod ${run.podId} KEPT RUNNING at $${run.costPerHr}/h (--keep-failed); self-deletes after ${run.maxHours} h — stop: gpu-run.ts stop ${run.id}`);
      unguard();
      throw e;
    }
    await stop(run);
    unguard();
    throw e;
  }
  return run;
}

async function waitReady(run: Run) {
  const t0 = Date.now();
  let last = '';
  let lastOut = t0; // newest pod output we saw (gate quiet_s); never answered = quiet since rent
  let snap = ''; // the pod's last word, kept for the stop message (its log dies with the pod)
  for (;;) {
    const quietMin = (Date.now() - lastOut) / 60_000;
    if (quietMin >= SETUP_QUIET_STOP_MIN || Date.now() - t0 >= SETUP_CAP_MIN * 60_000) {
      const rule = quietMin >= SETUP_QUIET_STOP_MIN ? `no new setup output for ${SETUP_QUIET_STOP_MIN} min` : `past the ${SETUP_CAP_MIN} min safety cap`;
      throw new Fail(`boot stopped: ${rule} (last: ${last}; last activity ${Math.round(quietMin)} min ago)${snap}`, 'timeout');
    }
    const pod = await rest('GET', `/pods/${run.podId}`);
    if (['EXITED', 'ERROR', 'TERMINATED'].includes(pod.status)) {
      throw new Fail(`pod status ${pod.status} — container log:\n${await podLogs(run.podId!)}`, 'boot-failed');
    }
    let phase = 'pod not reachable yet';
    try {
      const r = await gate(run, '/gate/status');
      if (r.ok) {
        const s: any = await r.json();
        phase = s.phase;
        if (typeof s.quiet_s === 'number') lastOut = Date.now() - s.quiet_s * 1000;
        if (s.log_tail || s.steps) snap = `\nnow: ${s.now ?? '-'}\nsteps: ${JSON.stringify(s.steps ?? [])}\nlast lines:\n${s.log_tail ?? ''}`;
        if (s.phase === 'ready' && s.ok) { step(run, 'boot', true, 'pod-check: every row ✅'); return; }
        if (String(s.phase).startsWith('failed')) throw new Fail(`boot ${s.phase}: ${String(s.detail).slice(-1500)}\ncontainer log:\n${await podLogs(run.podId!)}`, 'boot-failed');
      } else if (r.status === 401) throw new Fail('gate refused our token (401) — token mismatch', 'gate-auth');
      else phase = `gate HTTP ${r.status}`;
    } catch (e) {
      if (e instanceof Fail) throw e;
      phase = `unreachable (${(e as Error).message.slice(0, 80)})`;
    }
    if (phase !== last) { console.log(`… ${phase}`); last = phase; }
    await sleep(POLL_MS);
  }
}

/** Every app LTX recipe vs the live ComfyUI — run through the gate, the same door the app uses. */
export async function check(run: Run) {
  const ok = (await gate(run, '/system_stats')).ok;
  if (!ok) { step(run, 'check', false, 'system_stats through the gate failed'); throw new Fail('gate/ComfyUI not answering', 'check-failed'); }
  let out = ''; let pass = true;
  try { // async: a sync child would freeze this process (status polls, and the test's in-process fake pod)
    out = (await promisify(execFile)('python3', [join(REPO, 'gpu-pod/recipe-check.py'), join(REPO, 'workflows'), run.url!],
      { env: { ...process.env, COMFY_TOKEN: run.token! } })).stdout;
  } catch (e: any) { out = String(e.stdout || e.message); pass = false; }
  step(run, 'check', pass, out.trim().split('\n').slice(-1)[0] ?? '');
  if (!pass) throw new Fail(out, 'check-failed');
}

/**
 * Render one shot through the gate with the APP's own code (submitWorkflowGraph + pollForCompletion from
 * src/lib/ai/comfyui-run.ts — the browser path's functions), then honesty step 3, the RESULT CHECK: the file
 * downloads, ffprobe opens it, and it has the asked width × height, the asked length (±0.5 s; LTX makes 8n+1 frames)
 * and an audio track. The receipt holds what ffprobe measured, never what was asked.
 */
export async function render(run: Run, o: { recipe: string; prompt: string; seconds: number; width: number; height: number; fps: number; seed: number; lora?: string; loraStrength?: number }) {
  if (o.width % 32 || o.height % 32) throw new Fail(`size ${o.width}×${o.height}: LTX needs multiples of 32`, 'bad-input');
  if (!(o.seconds > 0 && o.seconds <= 20)) throw new Fail('--seconds must be 0–20', 'bad-input');
  const dir = join(REPO, 'workflows', o.recipe);
  if (!existsSync(join(dir, 'manifest.json'))) throw new Fail(`no recipe workflows/${o.recipe}`, 'bad-input');
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const workflow = JSON.parse(readFileSync(join(dir, 'workflow.json'), 'utf8'));
  const app = await import(pathToFileURL(join(REPO, 'src/lib/ai/comfyui-run.ts')).href);

  const t0 = Date.now();
  let files: { type: string; url: string }[];
  try {
    const { promptId } = await app.submitWorkflowGraph(run.url, manifest, workflow,
      { prompt: o.prompt, duration: o.seconds, width: o.width, height: o.height, fps: o.fps, seed: o.seed,
        ...(o.lora ? { style_lora: o.lora, lora_strength: o.loraStrength ?? 1 } : {}) }, undefined, run.token);
    files = await app.pollForCompletion(run.url, promptId, manifest.outputs ?? [], 45 * 60_000, Math.min(POLL_MS, 5000), undefined, run.token);
  } catch (e) {
    step(run, 'render', false, `[render-failed] ${(e as Error).message.slice(0, 500)}`);
    throw new Fail(`render failed: ${(e as Error).message}`, 'render-failed');
  }
  const video = files.find((f) => f.type === 'video');
  if (!video) { step(run, 'render', false, '[render-failed] finished with no video output'); throw new Fail('no video output', 'render-failed'); }

  // download (the /view link carries the token — it is never printed or saved)
  const out = join(STATE_DIR, run.id, `${o.recipe}_${o.width}x${o.height}_${o.seconds}s_seed${o.seed}.mp4`);
  mkdirSync(dirname(out), { recursive: true });
  const r = await fetch(video.url);
  const bytes = Buffer.from(await r.arrayBuffer());
  if (!r.ok || bytes.length === 0) { step(run, 'result', false, `[result-check] download HTTP ${r.status}, ${bytes.length} bytes`); throw new Fail('download failed', 'result-check'); }
  writeFileSync(out, bytes);

  // RESULT CHECK — measured, not assumed
  let probe: any;
  try {
    probe = JSON.parse((await promisify(execFile)('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', out])).stdout);
  } catch (e) {
    step(run, 'result', false, `[result-check] ffprobe could not open the file: ${(e as Error).message.slice(0, 200)}`);
    throw new Fail('file does not open', 'result-check');
  }
  const v = probe.streams?.find((s: any) => s.codec_type === 'video');
  const a = probe.streams?.find((s: any) => s.codec_type === 'audio');
  const dur = Number(probe.format?.duration ?? v?.duration ?? 0);
  const got = `${v?.width}×${v?.height} · ${dur.toFixed(2)} s · ${a ? 'audio ' + a.codec_name : 'NO audio'} · ${(bytes.length / 1e6).toFixed(1)} MB · ${Math.round((Date.now() - t0) / 1000)} s render`;
  const problems = [
    !v && 'no video stream',
    v && (v.width !== o.width || v.height !== o.height) && `size ${v.width}×${v.height}, asked ${o.width}×${o.height}`,
    Math.abs(dur - o.seconds) > 0.5 && `length ${dur.toFixed(2)} s, asked ${o.seconds} s`,
    !a && 'no audio track',
  ].filter(Boolean);
  step(run, 'result', problems.length === 0, problems.length ? `[result-check] ${problems.join('; ')} — measured: ${got}` : `measured: ${got} → ${out}`);
  if (problems.length) throw new Fail(`result check: ${problems.join('; ')}`, 'result-check');
  return { file: out, viewUrl: video.url };
}

/**
 * Training smoke test on a "both" pod, no owner footage: the pod renders N short clips of one subject (LTX, through the
 * app's own code), trains a 50-step LoRA on them through the gate's training door (the Studio's path), checks a preview
 * clip, installs the newest version into the same pod's ComfyUI, and renders with it. Every step reads back.
 */
export async function trainSmoke(run: Run, n = 6) {
  const subject = 'a small red rubber ball';
  const prompts = [
    `${subject} bouncing on a wooden floor, side view, soft daylight`,
    `${subject} rolling across a white table, close-up, studio light`,
    `${subject} resting on green grass, slow push-in, overcast`,
    `${subject} dropped onto a concrete step, low angle, evening light`,
    `${subject} spinning on a kitchen counter, top view, warm light`,
    `${subject} rolling down a ramp, wide shot, morning sun`,
  ].slice(0, n);
  // 1. clips: 3 s each (≥ the 49-frame bucket; shorter clips are skipped by the trainer)
  const clips = [];
  for (const [i, prompt] of prompts.entries()) {
    const r = await render(run, { recipe: 'text-image-to-video', prompt, seconds: 3, width: 512, height: 512, fps: 24, seed: 100 + i });
    clips.push({ name: `smoke${i + 1}.mp4`, url: r.viewUrl, caption: prompt });
  }
  step(run, 'smoke-clips', true, `${clips.length} clips rendered on the pod (512×512, 3 s)`);

  // 2. train through the door the Training Studio will use
  const body = { choices: { preset: 'smoke', trigger: 'SMOKE_T', bucket: [512, 512, 49], previews: [prompts[0]] }, clips };
  const start = await gate(run, '/gate/train', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const sj: any = await start.json().catch(() => ({}));
  if (start.status !== 201) { step(run, 'smoke-train', false, `[check-failed] start refused: HTTP ${start.status} ${JSON.stringify(sj).slice(0, 300)}`); throw new Fail('training start refused', 'check-failed'); }
  const t0 = Date.now(); let s: any = {}; let last = '';
  while (Date.now() - t0 < 60 * 60_000) {
    s = await (await gate(run, `/gate/train/${sj.jobId}`)).json();
    const line = `${s.phase} ${s.step}/${s.total ?? '?'}${s.metrics?.['train/loss'] !== undefined ? ` loss ${s.metrics['train/loss'].toFixed(4)}` : ''}`;
    if (line !== last) { console.log(`… training ${line}`); last = line; }
    if (['done', 'failed', 'stopped'].includes(s.phase)) break;
    await sleep(Math.min(POLL_MS, 15_000));
  }
  const mins = ((Date.now() - t0) / 60_000).toFixed(1);
  if (s.phase !== 'done') { step(run, 'smoke-train', false, `[check-failed] phase ${s.phase} after ${mins} min: ${String(s.error).slice(0, 800)}`); throw new Fail(`training ${s.phase}`, 'check-failed'); }
  step(run, 'smoke-train', true, `done in ${mins} min · ${s.step}/${s.total} steps · ${s.s_per_step} s/step (measured) · loss ${s.metrics?.['train/loss']} · versions ${JSON.stringify(s.checkpoints)} · previews ${s.previews.length}`);

  // 3. a preview clip really opens
  const pv = s.previews.at(-1);
  const pr = pv ? await gate(run, pv.url) : null;
  const pbytes = pr && pr.ok ? Buffer.from(await pr.arrayBuffer()) : Buffer.alloc(0);
  const pfile = join(STATE_DIR, run.id, `smoke-preview-step${pv?.step}.mp4`);
  mkdirSync(dirname(pfile), { recursive: true }); writeFileSync(pfile, pbytes);
  let probe: any = null;
  try { probe = JSON.parse((await promisify(execFile)('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', pfile])).stdout); } catch { /* reported below */ }
  const vs = probe?.streams?.find((x: any) => x.codec_type === 'video');
  step(run, 'smoke-preview', !!vs, vs ? `preview step ${pv.step}: ${vs.width}×${vs.height} → ${pfile}` : `[result-check] preview missing or unreadable (${pbytes.length} bytes)`);
  if (!vs) throw new Fail('preview clip unreadable', 'result-check');

  // 4. the newest version into this pod's ComfyUI, then a render WITH it (does a trainer LoRA load in the app's recipe?)
  const newest = Math.max(...s.checkpoints);
  const ins = await gate(run, `/gate/train/${sj.jobId}/install`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ step: newest }) });
  const ij: any = await ins.json().catch(() => ({}));
  if (!ins.ok) { step(run, 'smoke-install', false, `[check-failed] install HTTP ${ins.status} ${JSON.stringify(ij)}`); throw new Fail('install failed', 'check-failed'); }
  step(run, 'smoke-install', true, `${ij.lora_name} (${(ij.bytes / 1e6).toFixed(1)} MB)`);
  const lr = await render(run, { recipe: 'text-image-to-video', prompt: `SMOKE_T, ${prompts[0]}`, seconds: 3, width: 512, height: 512, fps: 24, seed: 7, lora: ij.lora_name, loraStrength: 1 });
  step(run, 'smoke-lora-render', true, `rendered with the trained LoRA → ${lr.file}`);
  return { jobId: sj.jobId, lora: ij.lora_name };
}

/**
 * DFR (Lightricks' Diffusion Fidelity Rendering) through the gate's DFR door: render, download, and MEASURE the result —
 * size, length, frame rate (temporal rounds double it) and wall time. Nothing is assumed: the receipt says what ffprobe saw.
 */
export async function dfr(run: Run, o: { prompt: string; width: number; height: number; frames: number; temporal: number; spatial: number; seed: number }) {
  const body = { prompt: o.prompt, width: o.width, height: o.height, frames: o.frames, temporal: o.temporal, spatial: o.spatial, seed: o.seed };
  const start = await gate(run, '/gate/dfr', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const sj: any = await start.json().catch(() => ({}));
  if (start.status !== 201) { step(run, 'dfr', false, `[render-failed] start refused: HTTP ${start.status} ${JSON.stringify(sj).slice(0, 300)}`); throw new Fail(`DFR start refused: ${sj.error ?? start.status}`, 'render-failed'); }
  const t0 = Date.now(); let s: any = {}; let last = '';
  while (Date.now() - t0 < 120 * 60_000) {
    s = await (await gate(run, `/gate/dfr/${sj.jobId}`)).json();
    const line = `${s.phase} · ${s.elapsed_s} s`;
    if (s.phase !== last.split(' ')[0]) console.log(`… dfr ${line}`);
    last = line;
    if (['done', 'failed', 'stopped'].includes(s.phase)) break;
    await sleep(Math.min(POLL_MS, 15_000));
  }
  if (s.phase !== 'done') { step(run, 'dfr', false, `[render-failed] ${s.phase} after ${s.elapsed_s} s: ${s.error} · ${String(s.log).slice(-600)}`); throw new Fail(`DFR ${s.phase}`, 'render-failed'); }
  const out = join(STATE_DIR, run.id, `dfr_${o.width}x${o.height}_${o.frames}f_t${o.temporal}_s${o.spatial}_seed${o.seed}.mp4`);
  mkdirSync(dirname(out), { recursive: true });
  const r = await gate(run, s.file);
  const bytes = Buffer.from(await r.arrayBuffer());
  if (!r.ok || !bytes.length) { step(run, 'dfr-result', false, `[result-check] download HTTP ${r.status}`); throw new Fail('download failed', 'result-check'); }
  writeFileSync(out, bytes);
  let probe: any;
  try { probe = JSON.parse((await promisify(execFile)('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', out])).stdout); }
  catch (e) { step(run, 'dfr-result', false, `[result-check] ffprobe: ${(e as Error).message.slice(0, 200)}`); throw new Fail('file does not open', 'result-check'); }
  const v = probe.streams?.find((x: any) => x.codec_type === 'video');
  const a = probe.streams?.find((x: any) => x.codec_type === 'audio');
  const frames = Number(v?.nb_read_frames ?? v?.nb_frames ?? 0);
  const wantFrames = (o.frames - 1) * 2 ** o.temporal + 1; // Lightricks' docs: (num_frames - 1) * 2**rounds + 1
  const [fn, fd] = String(v?.r_frame_rate ?? '0/1').split('/').map(Number);
  const got = `${v?.width}×${v?.height} · ${frames} frames · ${(fn / (fd || 1)).toFixed(2)} fps · ${Number(probe.format?.duration ?? 0).toFixed(2)} s · ${a ? 'audio ' + a.codec_name : 'NO audio'} · ${(bytes.length / 1e6).toFixed(1)} MB · ${s.elapsed_s} s on the GPU`;
  const problems = [
    !v && 'no video stream',
    v && (v.width !== o.width || v.height !== o.height) && `size ${v.width}×${v.height}, asked ${o.width}×${o.height}`,
    frames && Math.abs(frames - wantFrames) > 1 && `${frames} frames, expected ${wantFrames}`,
  ].filter(Boolean);
  step(run, 'dfr-result', problems.length === 0, problems.length ? `[result-check] ${problems.join('; ')} — measured: ${got}` : `measured: ${got} → ${out}`);
  if (problems.length) throw new Fail(`result check: ${problems.join('; ')}`, 'result-check');
  return { file: out, measured: got };
}

/** Add hours to the pod's lifetime (the gate owns the deadline; hard cap 24 h after boot). Read back = the gate's answer. */
export async function extend(run: Run, hours: number) {
  if (!(hours > 0 && hours <= 12)) throw new Fail('--hours must be > 0 and <= 12', 'bad-input');
  const r = await gate(run, `/gate/extend?hours=${hours}`, { method: 'POST' });
  const j: any = await r.json().catch(() => ({}));
  if (r.status === 401) throw new Fail('gate refused our token', 'gate-auth');
  if (!r.ok) throw new Fail(`extend refused: HTTP ${r.status} ${JSON.stringify(j)}`, 'bad-input');
  const until = new Date(j.deadline * 1000).toISOString();
  step(run, 'extend', true, `+${hours} h → self-deletes at ${until} (${j.minutes_left} min left)${j.capped ? ' — CAPPED at the 24 h limit' : ''}`);
  return j;
}

export async function stop(run: Run) {
  if (!run.podId) { step(run, 'stop', true, 'nothing was rented'); return receipt(run); }
  try { await rest('DELETE', `/pods/${run.podId}`); } catch (e) { if (!String(e).includes('404')) throw e; }
  // verify: the pod must be gone, not just "asked to stop"
  let gone = false;
  for (let i = 0; i < 10 && !gone; i++) {
    try { const p = await rest('GET', `/pods/${run.podId}`); gone = !p || p.status === 'TERMINATED'; }
    catch (e) { gone = String(e).includes('404'); }
    if (!gone) await sleep(Math.min(POLL_MS, 3000));
  }
  run.stoppedAt = now();
  step(run, 'stop', gone, gone ? `pod ${run.podId} terminated (verified)` : `pod ${run.podId} STILL EXISTS — terminate it in the RunPod console`);
  const r = receipt(run);
  if (!gone) throw new Fail(`pod ${run.podId} did not terminate`, 'not-gone');
  return r;
}

// ---------- CLI ----------
function flag(name: string, def?: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
}

function renderOpts() {
  const [width, height] = (flag('size', '1280x704')!).split('x').map(Number);
  const prompt = flag('prompt');
  if (!prompt) throw new Fail('--prompt is required for a render', 'bad-input');
  return { recipe: flag('recipe', 'text-image-to-video')!, prompt, seconds: Number(flag('seconds', '4')),
    width, height, fps: Number(flag('fps', '24')), seed: Number(flag('seed', '42')) };
}

async function main() {
  const [cmd, arg] = process.argv.slice(2);
  const opts = {
    maxPrice: Number(flag('max-price')), maxHours: Number(flag('max-hours')),
    gpus: (flag('gpus') ?? DEFAULT_GPUS.join(',')).split(',').map((s) => s.trim()),
    origins: flag('origins', 'http://localhost:3000,https://storytown.us')!, hfSecret: flag('hf-secret', 'hf_token')!,
    disk: Number(flag('disk', '350')), keepFailed: process.argv.includes('--keep-failed'),
    profile: flag('profile', 'render') as 'render' | 'train' | 'both',
  };
  if (cmd === 'prices') {
    const p = await gpuPrices();
    for (const g of opts.gpus) console.log(`${g.padEnd(48)} ${p[g] !== undefined ? `$${p[g]}/h` : 'not offered'}`);
  } else if (cmd === 'up') {
    const run = await up(opts);
    unguard(); // ready and meant to keep running for the app; MAX_HOURS self-delete still applies
    console.log(`\nREADY. Run ${run.id}\n  StoryTown → Settings → Cloud GPU: ${run.url}\n  token: in ${statePath(run.id)}\n  Stop: node gpu-pod/run/gpu-run.ts stop ${run.id}`);
  } else if (cmd === 'run') {
    const run = await up(opts);
    try {
      await check(run);
      if (flag('prompt')) console.log(`result: ${(await render(run, renderOpts())).file}`);
    } finally { console.log(`receipt: ${await stop(run)}`); unguard(); }
  } else if (cmd === 'render') {
    console.log(`result: ${(await render(load(arg), renderOpts())).file}`);
  } else if (cmd === 'status') {
    const run = load(arg);
    const pod = run.podId ? await rest('GET', `/pods/${run.podId}`).catch((e) => ({ error: String(e) })) : null;
    const s = run.url ? await gate(run, '/gate/status').then((r) => r.json()).catch((e) => ({ error: String(e) })) : null;
    console.log(JSON.stringify({ run: { ...run, token: '(hidden)' }, pod: pod && { status: pod.status, costPerHr: pod.cost }, boot: s }, null, 2));
  } else if (cmd === 'check') {
    await check(load(arg));
  } else if (cmd === 'train-smoke') {
    console.log(JSON.stringify(await trainSmoke(load(arg))));
  } else if (cmd === 'dfr') {
    console.log(JSON.stringify(await dfr(load(arg), { prompt: flag('prompt', 'a woman waits by a rainy window at night, close-up, she turns toward the door')!,
      width: Number(flag('width', '1024')), height: Number(flag('height', '576')), frames: Number(flag('frames', '121')),
      temporal: Number(flag('temporal', '0')), spatial: Number(flag('spatial', '1')), seed: Number(flag('seed', '7')) })));
  } else if (cmd === 'extend') {
    await extend(load(arg), Number(flag('hours')));
  } else if (cmd === 'stop') {
    console.log(`receipt: ${await stop(load(arg))}`);
  } else {
    throw new Fail('usage: prices | up | run | status <id> | check <id> | render <id> --prompt .. | stop <id>   (see the header of gpu-run.ts)');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(`\n❌ ${e instanceof Fail ? `[${e.kind}] ${e.message}` : e?.stack ?? e}`); process.exit(1); });
}

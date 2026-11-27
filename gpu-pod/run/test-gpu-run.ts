#!/usr/bin/env node
/**
 * THE RUNNER LOCK. Run: node gpu-pod/run/test-gpu-run.ts   (CI: .github/workflows/lab-lock.yml)
 * A fake RunPod (REST + GraphQL) and a fake pod gate prove the promises gpu-run.ts makes:
 * no cap → no rent; over cap → no rent; any failure after renting → pod terminated AND verified gone;
 * the receipt never contains the gate token; the HF token is only ever a RunPod-secret reference.
 */
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// A fake of RunPod REST API v2 (shapes from https://api.runpod.io/v2/openapi.json, read 2026-11-11).
type Pod = { id: string; status: string; cost: number; gpu: { id: string; count: number } };
const world = {
  prices: { 'NVIDIA A100-SXM4-80GB': 1.79, 'NVIDIA H200': 5.29, 'NVIDIA A100 80GB PCIe': 1.79 } as Record<string, number>,
  pods: new Map<string, Pod>(), created: [] as any[], deletes: 0, refuseGpu: '' as string, podStatus: 'RUNNING',
  bootPhases: [] as string[], podCost: 1.79, deleteWorks: true, stuck: false,
  prompts: [] as any[], historyError: false, viewFile: '', secrets: ['hf_token'], deadline: 2_000_000_000,
  trainBody: null as any, installed: null as any, dfrBody: null as any, dfrFail: false, dfrRefuse: false,
};
let gateToken = '';

const srv = createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  const send = (code: number, j: unknown) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
  const u = new URL(req.url!, 'http://x');
  if (u.pathname === '/v2/catalog/gpus') {
    return send(200, { gpus: Object.entries(world.prices).map(([id, p]) => ({ id, secure: true, price: { secure: p, community: p - 0.4 }, memory: 80 })) });
  }
  if (u.pathname === '/v2/account/secrets') return send(200, { secrets: world.secrets.map((name, i) => ({ id: `s${i}`, name, createdAt: 'x' })) });
  if (u.pathname === '/v2/pods' && req.method === 'POST') {
    const b = JSON.parse(body);
    if (b.gpu?.id === world.refuseGpu) return send(400, { title: 'no capacity', detail: `no ${b.gpu.id} available` });
    world.created.push(b); gateToken = b.env.STORYTOWN_GPU_TOKEN;
    const pod = { id: `pod${world.created.length}`, status: world.podStatus, cost: world.podCost, gpu: { id: b.gpu.id, count: b.gpu.count } };
    world.pods.set(pod.id, pod); return send(201, pod);
  }
  const lg = u.pathname.match(/^\/v2\/pods\/(\w+)\/logs$/);
  if (lg) { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); return res.end('data: setup-pod.sh: ERROR: Download failed: Lightricks/LTX-2.5\n\n'); }
  const m = u.pathname.match(/^\/v2\/pods\/(\w+)$/);
  if (m) {
    const pod = world.pods.get(m[1]);
    if (req.method === 'DELETE') { world.deletes++; if (world.deleteWorks) world.pods.delete(m[1]); res.writeHead(204); return res.end(); }
    return pod ? send(200, pod) : send(404, { title: 'not found' });
  }
  // fake pod gate: /pod/<id>/gate/status
  const g = u.pathname.match(/^\/pod\/(\w+)(\/.*)$/);
  if (g) {
    if (req.headers.authorization !== `Bearer ${gateToken}` && u.searchParams.get('access_token') !== gateToken) return send(401, { error: 'unauthorized' });
    if (g[2] === '/queue') return send(200, { queue_running: [], queue_pending: [] });
    if (g[2] === '/prompt') { world.prompts.push(JSON.parse(body).prompt); return send(200, { prompt_id: 'p1' }); }
    if (g[2] === '/history/p1') {
      return send(200, { p1: world.historyError ? { status: { error: 'CUDA out of memory' } }
        : { status: { completed: true }, outputs: { 4852: { videos: [{ filename: 'out.mp4', subfolder: '', type: 'output' }] } } } });
    }
    if (g[2] === '/view') { res.writeHead(200, { 'Content-Type': 'video/mp4' }); return res.end(readFileSync(world.viewFile)); }
    if (g[2] === '/gate/status') {
      const phase = world.stuck ? 'setup' : (world.bootPhases.shift() ?? 'ready');
      return send(200, { phase, ok: !phase.startsWith('failed'), detail: phase.startsWith('failed') ? 'boom' : '' });
    }
    if (g[2] === '/gate/train' && req.method === 'POST') { world.trainBody = JSON.parse(body); return send(201, { jobId: 'j1' }); }
    if (g[2] === '/gate/train/j1') {
      return send(200, { phase: 'done', step: 50, total: 50, metrics: { 'train/loss': 0.123 }, s_per_step: 1.7, checkpoints: [25, 50],
        previews: [{ step: 50, index: 1, url: '/gate/train/j1/file?path=samples/step_000050_1.mp4' }] });
    }
    if (g[2] === '/gate/train/j1/file') { res.writeHead(200, { 'Content-Type': 'video/mp4' }); return res.end(readFileSync(world.viewFile)); }
    if (g[2] === '/gate/dfr' && req.method === 'POST') { world.dfrBody = JSON.parse(body); return world.dfrRefuse ? send(503, { error: 'this pod has no LTX-2 pipelines' }) : send(201, { jobId: 'd1' }); }
    if (g[2] === '/gate/dfr/d1') return send(200, world.dfrFail ? { phase: 'failed', elapsed_s: 30, error: 'DFR ended with code 1', log: 'CUDA out of memory' }
      : { phase: 'done', elapsed_s: 412, file: '/gate/dfr/d1/file' });
    if (g[2] === '/gate/dfr/d1/file') { res.writeHead(200, { 'Content-Type': 'video/mp4' }); return res.end(readFileSync(world.viewFile)); }
    if (g[2] === '/gate/train/j1/install') { world.installed = JSON.parse(body); return send(200, { lora_name: 'storytown/train-j1-step50.safetensors', bytes: 123456 }); }
    if (g[2] === '/gate/extend') {
      const h = Number(u.searchParams.get('hours'));
      if (!(h > 0 && h <= 12)) return send(400, { error: 'hours' });
      world.deadline += h * 3600; return send(200, { deadline: world.deadline, minutes_left: 999, capped: false });
    }
    if (g[2] === '/system_stats') return send(200, { system: {} });
    if (g[2] === '/object_info') return send(200, {}); // no nodes → every LTX recipe must FAIL the check
  }
  send(404, { error: `fake: no route ${req.method} ${u.pathname}` });
});
await new Promise<void>((r) => srv.listen(0, r));
const base = `http://127.0.0.1:${(srv.address() as any).port}`;
Object.assign(process.env, {
  RUNPOD_REST: `${base}/v2`, POD_URL_TEMPLATE: `${base}/pod/{id}`,
  POLL_MS: '5', RUNPOD_API_KEY: 'test', STATE_DIR: mkdtempSync(join(tmpdir(), 'gpurun-')),
});
const G = await import('./gpu-run.ts');

const fails: string[] = [];
const check = (name: string, cond: boolean) => { console.log(`${cond ? '✅' : '❌'} ${name}`); if (!cond) fails.push(name); };
const opts = { maxPrice: 2, maxHours: 2, gpus: ['NVIDIA A100-SXM4-80GB', 'NVIDIA H200'], origins: 'https://storytown.us', hfSecret: 'hf_token', disk: 350 };
const reset = () => { world.pods.clear(); world.created = []; world.deletes = 0; world.bootPhases = []; world.podCost = 1.79; world.deleteWorks = true; world.stuck = false; world.refuseGpu = ''; world.podStatus = 'RUNNING'; };
async function throws(fn: () => Promise<unknown>) { try { await fn(); return false; } catch { return true; } }
async function kindOf(fn: () => Promise<unknown>) { try { await fn(); return 'none'; } catch (e: any) { return e?.kind ?? 'untyped'; } }

// a) refuses without a cap / hour limit — before any API call
reset();
check('no --max-price → refuses', await throws(() => G.up({ ...opts, maxPrice: NaN })));
check('no --max-hours → refuses', await throws(() => G.up({ ...opts, maxHours: NaN })));
check('--max-hours over 12 → refuses', await throws(() => G.up({ ...opts, maxHours: 24 })));
check('…and nothing was rented', world.created.length === 0);

// b) nothing under the cap → never rents
reset();
check('all GPUs over cap → refuses', await throws(() => G.up({ ...opts, maxPrice: 1 })));
check('…and nothing was rented', world.created.length === 0);

// b2) the HF secret is missing on RunPod → never rents (it would fail ~10 min in, paid)
reset(); world.secrets = [];
check('missing RunPod secret → no-key', (await kindOf(() => G.up(opts))) === 'no-key');
check('…and nothing was rented', world.created.length === 0);
world.secrets = ['hf_token'];

// c) happy path: only affordable GPUs requested, secret by reference, ready, then stop verified
reset(); world.bootPhases = ['starting', 'setup', 'package', 'check', 'ready'];
const run = await G.up(opts);
const body = world.created[0];
check('one pod, one GPU type, under the cap (v2 body)', world.created.length === 1 && body.gpu?.id === 'NVIDIA A100-SXM4-80GB' && body.gpu?.count === 1 && body.image && body.cloud === 'SECURE');
check('the pod boots our kit (entrypoint runs boot.sh)', Array.isArray(body.entrypoint) && body.entrypoint.join(' ').includes('gpu-pod/boot.sh'));
check('the kit travels in env parts (each < 128 KB) and the entrypoint joins them back',
  Object.entries(body.env).filter(([k]) => k.startsWith('STORYTOWN_KIT')).every(([, v]) => (v as string).length < 131072)
  && body.entrypoint.join(' ').includes('$STORYTOWN_KIT${STORYTOWN_KIT_2:-}'));
check('HF token is a RunPod-secret reference, never a value', body.env.HF_TOKEN === '{{ RUNPOD_SECRET_hf_token }}');
check('gate token is 64 hex chars', /^[0-9a-f]{64}$/.test(body.env.STORYTOWN_GPU_TOKEN));
check('only the gate port is exposed', JSON.stringify(body.ports) === '["8888/http"]');
check('max-hours travels to the pod (dead-man switch)', body.env.MAX_HOURS === '2');
check('boot reached ready', run.steps.some((s: any) => s.name === 'boot' && s.ok));
const rec = await G.stop(run);
check('stop terminated and verified', !world.pods.has(run.podId!) && run.steps.at(-1)?.name === 'stop' && run.steps.at(-1)?.ok === true);
const recText = readFileSync(rec, 'utf8');
check('receipt never contains the gate token', !recText.includes(run.token!));
check('receipt has the cost line', /≈ \$\d+\.\d\d/.test(recText));

// d) boot fails → pod terminated
reset(); world.bootPhases = ['setup', 'failed:package'];
check('boot failure → up throws', await throws(() => G.up(opts)));
check('…and the pod was terminated', world.deletes === 1 && world.pods.size === 0);

// e) RunPod charges more than the cap → terminated immediately
reset(); world.podCost = 9.99;
check('pod over cap → up throws', await throws(() => G.up(opts)));
check('…and the pod was terminated', world.deletes === 1 && world.pods.size === 0);

// f) recipe check fails (empty object_info) → check throws; a run's finally still stops
reset();
const r2 = await G.up(opts);
check('recipe check fails against a pod without the nodes', await throws(() => G.check(r2)));
await G.stop(r2);
check('…and stop still terminates', world.pods.size === 0);

// g) delete silently ignored by the provider → stop reports it LOUDLY, never "ok"
reset(); world.deleteWorks = false;
const r3 = await G.up(opts);
check('pod that will not die → stop throws', await throws(() => G.stop(r3)));
check('…and the receipt says STILL EXISTS', r3.steps.at(-1)?.ok === false && /STILL EXISTS/.test(r3.steps.at(-1)!.detail));

// i) honesty step 12 — every failure is typed
reset(); check('error type: no cap → bad-input', (await kindOf(() => G.up({ ...opts, maxPrice: NaN }))) === 'bad-input');
reset(); check('error type: nothing affordable → over-cap', (await kindOf(() => G.up({ ...opts, maxPrice: 1 }))) === 'over-cap');
reset(); world.podCost = 9.99; check('error type: pod over cap → over-cap', (await kindOf(() => G.up(opts))) === 'over-cap');
reset(); world.bootPhases = ['failed:setup']; check('error type: boot failed → boot-failed', (await kindOf(() => G.up(opts))) === 'boot-failed');
reset(); world.deleteWorks = false; const r4 = await G.up(opts);
check('error type: pod not gone → not-gone', (await kindOf(() => G.stop(r4))) === 'not-gone');

// i2) a boot failure carries the pod's own container log (v2 /logs) — the real reason, not a guess
reset(); world.bootPhases = ['failed:package'];
let bootMsg = ''; try { await G.up(opts); } catch (e: any) { bootMsg = e.message; }
check('boot failure includes the container log', bootMsg.includes('Download failed: Lightricks/LTX-2.5'));
reset(); world.podStatus = 'EXITED';
check('pod EXITED → boot-failed and terminated', (await kindOf(() => G.up(opts))) === 'boot-failed' && world.pods.size === 0);

// i2b) --keep-failed: a BOOT failure keeps the pod only when asked; any other failure still terminates
reset(); world.bootPhases = ['failed:check'];
check('keepFailed + boot failure → pod kept (still throws)', (await kindOf(() => G.up({ ...opts, keepFailed: true }))) === 'boot-failed' && world.pods.size === 1 && world.deletes === 0);
reset(); world.podCost = 9.99;
check('keepFailed + over-cap → still terminated', (await kindOf(() => G.up({ ...opts, keepFailed: true }))) === 'over-cap' && world.pods.size === 0);
reset(); world.bootPhases = ['failed:check'];
check('no keepFailed + boot failure → terminated (default)', (await kindOf(() => G.up(opts))) === 'boot-failed' && world.pods.size === 0);

// i3) explicit fallback list: first GPU refused → the next one, and the receipt names what ran
reset(); world.refuseGpu = 'NVIDIA A100-SXM4-80GB';
const r6 = await G.up({ ...opts, gpus: ['NVIDIA A100-SXM4-80GB', 'NVIDIA A100 80GB PCIe'] });
check('explicit fallback: next GPU rented, named in the run', r6.gpu === 'NVIDIA A100 80GB PCIe' && world.created.length === 1);
await G.stop(r6);
reset(); world.refuseGpu = 'NVIDIA A100-SXM4-80GB';
check('default (one GPU) refused → provider error, nothing else tried', (await kindOf(() => G.up({ ...opts, gpus: ['NVIDIA A100-SXM4-80GB'] }))) === 'provider' && world.created.length === 0);

// i4) extend: the gate's answer is the read-back; bad hours refused before any call
reset(); const r7 = await G.up(opts); const d0 = world.deadline;
await G.extend(r7, 2);
check('extend +2 h → the gate moved the deadline, step recorded', world.deadline === d0 + 7200 && r7.steps.at(-1)?.name === 'extend' && r7.steps.at(-1)?.ok === true);
check('extend 0 h → bad-input, no call', (await kindOf(() => G.extend(r7, 0))) === 'bad-input' && world.deadline === d0 + 7200);
await G.stop(r7);

// j) money rule — default is ONE named GPU (no silent swap)
const src = readFileSync(new URL('./gpu-run.ts', import.meta.url), 'utf8');
check('default GPU list is exactly one GPU', /const DEFAULT_GPUS = \['[^']+'\];/.test(src));

// k) honesty step 11 — Ctrl+C while booting terminates the pod (real CLI process, real signal)
reset(); world.stuck = true;
const { spawn } = await import('node:child_process');
const child = spawn(process.execPath, ['--no-warnings', new URL('./gpu-run.ts', import.meta.url).pathname,
  'up', '--max-price', '2', '--max-hours', '1'], { env: process.env, stdio: 'ignore' });
for (let i = 0; i < 400 && world.created.length === 0; i++) await new Promise((r) => setTimeout(r, 25));
await new Promise((r) => setTimeout(r, 300));
child.kill('SIGINT');
const code = await new Promise<number | null>((r) => child.on('exit', (c) => r(c)));
check('Ctrl+C during boot → pod terminated', world.created.length === 1 && world.deletes >= 1 && world.pods.size === 0);
check('…and the process exits 130 (interrupted, not success)', code === 130);

// l) honesty step 3 — the RESULT CHECK on a render, through the APP's own submit/poll code
const tmp = mkdtempSync(join(tmpdir(), 'clips-'));
const mk = (name: string, size: string, audio: boolean, secs = 4) => {
  const f = join(tmp, name);
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `color=c=gray:s=${size}:r=24:d=${secs}`,
    ...(audio ? ['-f', 'lavfi', '-i', `sine=d=${secs}`, '-c:a', 'aac'] : []), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-shortest', f]);
  return f;
};
const good = mk('good.mp4', '1280x704', true), wrongSize = mk('wrong.mp4', '1280x720', true), mute = mk('mute.mp4', '1280x704', false);
const ro = { recipe: 'text-image-to-video', prompt: 'A woman waits by a rainy window', seconds: 4, width: 1280, height: 704, fps: 24, seed: 42 };
reset(); const r5 = await G.up(opts);
world.viewFile = good;
const outFile = await G.render(r5, ro).catch((e: any) => `ERR ${e.message}`);
check('render: a correct clip passes the result check', !String(outFile).startsWith('ERR') && r5.steps.at(-1)?.name === 'result' && r5.steps.at(-1)?.ok === true);
check('render: the receipt line is MEASURED (ffprobe), not asked', /measured: 1280×704 · 4\.\d\d s · audio aac/.test(r5.steps.at(-1)!.detail));
const sent = world.prompts.at(-1) ?? {};
check('render used the app code: prompt injected into the recipe', sent['5508']?.inputs?.value === ro.prompt);
check("render used the app code: the unused picture branch was cut (omitWhenMissing)", !('2004' in sent));
world.viewFile = wrongSize; check('wrong size → result-check', (await kindOf(() => G.render(r5, ro))) === 'result-check');
world.viewFile = mute; check('no audio track → result-check', (await kindOf(() => G.render(r5, ro))) === 'result-check');
world.viewFile = good; world.historyError = true;
check('ComfyUI error → render-failed', (await kindOf(() => G.render(r5, ro))) === 'render-failed');
world.historyError = false;
check('size not a multiple of 32 → bad-input before anything is sent', (await kindOf(async () => { const n = world.prompts.length; await G.render(r5, { ...ro, width: 1000 }); return n; })) === 'bad-input');
check('no step ever records the token (view links carry it)', r5.steps.every((s: any) => !s.detail.includes(r5.token!)));
await G.stop(r5);

// n) training smoke test end to end (fake pod): clips via the app's render code → train → preview → install → LoRA render
const s512 = mk('s512.mp4', '512x512', true, 3);
reset(); world.viewFile = s512; const r10 = await G.up({ ...opts, profile: 'both' });
const smoke = await G.trainSmoke(r10, 3).catch((e: any) => ({ error: e.message }));
check('smoke: finished without error', !(smoke as any).error);
check('smoke: 3 clips sent, each a pod /view link + its prompt as caption',
  world.trainBody?.clips?.length === 3 && world.trainBody.clips.every((c: any) => c.url.includes('/view?') && c.caption.includes('red rubber ball')));
check('smoke: smoke preset, 512×512×49 bucket', world.trainBody?.choices?.preset === 'smoke' && JSON.stringify(world.trainBody.choices.bucket) === '[512,512,49]');
check('smoke: newest version (50) installed', world.installed?.step === 50);
check('smoke: the LoRA render sent that LoRA into the recipe', world.prompts.at(-1)?.['9500']?.inputs?.lora_name === 'storytown/train-j1-step50.safetensors');
check('smoke: receipt holds measured s/step + loss', r10.steps.some((x: any) => x.name === 'smoke-train' && /1\.7 s\/step/.test(x.detail) && /loss 0\.123/.test(x.detail)));
check('smoke: no step records the token', r10.steps.every((x: any) => !x.detail.includes(r10.token!)));
await G.stop(r10);

// o) DFR (Lightricks' fidelity render) through the gate's DFR door: measured, never assumed
const mkFrames = (name: string, size: string, fps: number, n: number) => {  // exact frame count + rate, like DFR's output
  const f = join(tmp, name);
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `color=c=gray:s=${size}:r=${fps}`, '-f', 'lavfi', '-i', 'sine=d=10',
    '-frames:v', String(n), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', f]);
  return f;
};
const d49 = mkFrames('d49.mp4', '1024x576', 24, 49), d97 = mkFrames('d97.mp4', '1024x576', 48, 97);
reset(); const r11 = await G.up({ ...opts, profile: 'both' });
const dfrOpts = { prompt: 'a woman waits by a rainy window', width: 1024, height: 576, frames: 49, temporal: 0, spatial: 1, seed: 7 };
world.viewFile = d49;
const d1 = await G.dfr(r11, dfrOpts).catch((e: any) => ({ error: e.message }));
check('dfr: a clip at the asked size and frame count passes', !(d1 as any).error && r11.steps.at(-1)?.name === 'dfr-result' && r11.steps.at(-1)?.ok === true);
check('dfr: the receipt is measured (size, frames, fps, GPU time)', /measured: 1024×576 · 49 frames · 24\.00 fps .* 412 s on the GPU/.test(r11.steps.at(-1)!.detail));
check('dfr: the request carries exactly the asked settings', JSON.stringify(world.dfrBody) === JSON.stringify(dfrOpts));
world.viewFile = d97;
check('dfr: temporal 1 expects (49-1)*2+1 = 97 frames — and passes when it gets them', !((await G.dfr(r11, { ...dfrOpts, temporal: 1 }).catch((e: any) => ({ error: e.message }))) as any).error);
world.viewFile = d49;
check('dfr: temporal 1 but only 49 frames came back → result-check', (await kindOf(() => G.dfr(r11, { ...dfrOpts, temporal: 1 }))) === 'result-check');
check('dfr: wrong size → result-check', (await kindOf(() => G.dfr(r11, { ...dfrOpts, width: 1280, height: 704 }))) === 'result-check');
world.dfrFail = true;
check('dfr: a failed render is render-failed, with the pipeline\'s last words on the receipt',
  (await kindOf(() => G.dfr(r11, dfrOpts))) === 'render-failed' && /CUDA out of memory/.test(r11.steps.at(-1)!.detail));
world.dfrFail = false; world.dfrRefuse = true;
check('dfr: a pod without the pipelines → render-failed with the reason', (await kindOf(() => G.dfr(r11, dfrOpts))) === 'render-failed' && /no LTX-2 pipelines/.test(r11.steps.at(-1)!.detail));
world.dfrRefuse = false;
await G.stop(r11);

// h) the kit the pod boots from
const kit = Buffer.from(G.buildKit(), 'base64');
const list = execFileSync('tar', ['tzf', '-'], { input: kit }).toString();
const parts = G.kitParts(G.buildKit());
check(`kit travels in env parts each under Linux's 128 KB cap (${Object.keys(parts).length} parts, ${Math.round(Object.values(parts).join('').length / 1024)} KB)`,
  Object.values(parts).every((v) => v.length < 131072) && Object.values(parts).join('') === G.buildKit());

check('kit has boot.sh, gate.py, setup, package list', ['gpu-pod/boot.sh', 'gpu-pod/gate/gate.py', 'gpu-pod/setup-pod.sh', 'gpu-pod/ltx-package.tsv'].every((f) => list.includes(f)));
check('kit carries the app LTX recipes (≥10)', (list.match(/workflows\/[^/]+\/workflow\.json/g) ?? []).length >= 10);
check('kit has no _archive recipes', !list.includes('_archive'));
check('kit carries the trainer (setup, check, config builder, launcher, training door)',
  ['gpu-pod/setup-trainer.sh', 'gpu-pod/train-check.sh', 'gpu-pod/train/make_config.py', 'gpu-pod/train/run_train.py', 'gpu-pod/gate/train_api.py', 'gpu-pod/gate/dfr_api.py']
    .every((f) => list.includes(f)));

// m) profiles: render by default, train/both on request, anything else refused before renting
reset(); const r8 = await G.up(opts);
check('profile defaults to render', world.created[0].env.PROFILE === 'render');
await G.stop(r8);
reset(); const r9 = await G.up({ ...opts, profile: 'train' });
check('profile train travels to the pod', world.created[0].env.PROFILE === 'train');
await G.stop(r9);
reset(); check('unknown profile → refused, nothing rented', (await kindOf(() => G.up({ ...opts, profile: 'mine' as any }))) === 'bad-input' && world.created.length === 0);

srv.close();
console.log(`\n${fails.length ? `RUNNER LOCK FAILED: ${fails.length}` : 'RUNNER LOCK OK'}`);
process.exit(fails.length ? 1 : 0);

#!/usr/bin/env node
/**
 * Smoke-render one LTX GPU recipe through the APP's own ComfyUI code (submitWorkflowGraph + pollForCompletion from
 * src/lib/ai/comfyui-run.ts — the browser path's functions), download every output through /view, ffprobe it and
 * append the measured facts to workflows/<id>/SMOKE.md. Token: STORYTOWN_GPU_TOKEN env only, never printed
 * (the /view links carry it, so links are never printed either).
 *
 *   node --import ./scripts/alias-loader.mjs scripts/ltx-recipes/smoke.ts <recipe-id> <clip.mp4> [role=value ...]
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pollForCompletion, submitWorkflowGraph } from '@/lib/ai/comfyui-run';

const [id, clip, ...kv] = process.argv.slice(2);
const url = process.env.STORYTOWN_GPU_URL!, token = process.env.STORYTOWN_GPU_TOKEN!;
if (!id || !clip || !url || !token) throw new Error('usage: smoke.ts <recipe-id> <clip.mp4> [role=value ...] (+ STORYTOWN_GPU_URL/TOKEN env)');
const dir = resolve('workflows', id);
const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
const workflow = JSON.parse(readFileSync(join(dir, 'workflow.json'), 'utf8'));
const inputs: Record<string, string | number | boolean> = {
  source_video: `data:video/mp4;base64,${readFileSync(clip).toString('base64')}`,
};
for (const p of kv) {
  const i = p.indexOf('='), k = p.slice(0, i), v = p.slice(i + 1);
  // role=@file → that file as a data: URI (a still for source_image / reference_image)
  inputs[k] = v.startsWith('@') ? `data:${v.endsWith('.png') ? 'image/png' : v.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg'};base64,${readFileSync(v.slice(1)).toString('base64')}`
    : /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v === 'true' ? true : v === 'false' ? false : v;
}

// bridge=1: the inputs are what the APP sends — the comfyui manifest's own requestTransformer (+ the submit's
// two-stage base), from a video request (prompt / width / height / duration / source_image / use_image / model).
if (inputs.bridge) {
  const { comfyUIManifest } = await import('@/lib/studio-bridge/manifests/comfyui');
  const { GPU_SIZE_SCALE, gpuWireSize } = await import('@/lib/ltx-gpu-tools');
  const img = inputs.source_image as string | undefined;
  // reference pictures (Ingredients): reference_image[_2|_3]=@file + labels=Name|Name|Place → req.referenceImages
  const labels = String(inputs.labels ?? '').split('|');
  const refs = ['reference_image', 'reference_image_2', 'reference_image_3'].filter((k) => inputs[k])
    .map((k, i) => ({ url: String(inputs[k]), label: labels[i] || `picture ${i + 1}`, entityId: `smoke-${i + 1}`, role: 'picture' }));
  const req = { type: 'video', capability: img ? 'image-to-video' : 'text-to-video', prompt: String(inputs.prompt ?? ''), aspectRatio: '16:9',
    resolution: '720p', duration: Number(inputs.duration ?? 1), ...(img ? { firstFrame: img } : {}), ...(refs.length ? { referenceImages: refs } : {}),
    providerOptions: { model: manifest.id, ...(inputs.width ? { width: inputs.width, height: inputs.height } : {}), ...(typeof inputs.seed === 'number' ? { seed: inputs.seed } : {}) } };
  const built = { ...(comfyUIManifest.requestTransformer(req as never).body as { __comfyInputs: Record<string, string | number | boolean> }).__comfyInputs };
  if (typeof built.width === 'number' && typeof built.height === 'number' && GPU_SIZE_SCALE[manifest.id]) Object.assign(built, gpuWireSize(manifest.id, built.width, built.height));
  for (const k of Object.keys(inputs)) delete inputs[k];
  Object.assign(inputs, built);
}

const gate = await (await fetch(`${url}/gate/status`, { headers: { Authorization: `Bearer ${token}` } })).json();
// 'trainer' (both profiles): ComfyUI is up while the training kit installs — video can run (gpu-fixes-3 item 3).
const videoEarly = gate.phase === 'trainer' && gate.live?.comfy === 'answering' && gate.live?.models === 'ready'; // models may still be downloading otherwise
if (gate.phase !== 'ready' && gate.phase !== 'package' && !videoEarly) throw new Error(`pod not ready: ${gate.phase}${gate.phase === 'trainer' ? ' (ComfyUI is not answering yet)' : ''}`);
if (videoEarly) console.log('note: the training kit is still installing on the pod — ComfyUI answers, so the video smoke runs now');

const t0 = Date.now();
const outDir = join(process.env.SMOKE_OUT ?? '/tmp/ltx-smoke', id);
mkdirSync(outDir, { recursive: true });
let files: { type: string; url: string }[] = [], error = '';
try {
  const { promptId } = await submitWorkflowGraph(url, manifest, workflow, inputs, undefined, token);
  console.log('queued', promptId);
  files = await pollForCompletion(url, promptId, manifest.outputs, Number(process.env.SMOKE_TIMEOUT_MIN ?? 60) * 60_000, 5000,
    (ms) => { if (ms % 60000 < 5000) console.log(`  … ${Math.round(ms / 1000)} s`); }, token);
} catch (e) { error = (e as Error).message.replace(/access_token=[^&"\s]+/g, 'access_token=…').slice(0, 1500); }
const secs = Math.round((Date.now() - t0) / 1000);

const facts: string[] = [];
for (const [i, f] of files.entries()) {
  const name = decodeURIComponent(new URL(f.url).searchParams.get('filename') ?? `out${i}`);
  const r = await fetch(f.url);
  const buf = Buffer.from(await r.arrayBuffer());
  const local = join(outDir, name.replace(/[^\w.-]/g, '_'));
  writeFileSync(local, buf);
  let probe = '';
  try {
    probe = execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries',
      'stream=codec_type,codec_name,profile,pix_fmt,width,height,nb_read_frames,r_frame_rate,color_transfer,color_primaries:format=duration',
      '-of', 'compact=p=0:nk=0', local]).toString().trim().replace(/\n/g, ' · ');
  } catch (e) { probe = `ffprobe FAILED: ${(e as Error).message.slice(0, 120)}`; }
  facts.push(`\`${name}\` (${(buf.length / 1e6).toFixed(2)} MB, HTTP ${r.status}): ${probe}`);
}
// SDR to HDR: LTXVHDRDecodePostprocess writes EXR frames but reports no output — fetch frame_00000.exr … by name from
// the run's own folder (exr_dir) via /view (the preview link's address + token), zip them the way the app does, and
// read the zip back with the app's own check (exrZipFacts). `exrheader` reads frame 0 independently.
let exrOk = true;
if (inputs.exr_dir && files[0]) {
  const JSZip = (await import('jszip')).default;
  const { exrZipFacts } = await import('@/lib/ltx-gpu-tools');
  const zip = new JSZip();
  const exrLocal = join(outDir, 'exr'); mkdirSync(exrLocal, { recursive: true });
  let n = 0, bytes = 0;
  for (; n < 2000; n++) {
    const u = new URL(files[0].url);
    u.searchParams.set('filename', `frame_${String(n).padStart(5, '0')}.exr`); u.searchParams.set('subfolder', String(inputs.exr_dir)); u.searchParams.set('type', 'output');
    const r = await fetch(u);
    if (r.status === 404) break;
    if (!r.ok) { exrOk = false; facts.push(`EXR frame ${n}: HTTP ${r.status}`); break; }
    const b = Buffer.from(await r.arrayBuffer()); bytes += b.length;
    zip.file(`frame_${String(n).padStart(5, '0')}.exr`, b);
    if (n === 0) writeFileSync(join(exrLocal, 'frame_00000.exr'), b);
  }
  const z = await zip.generateAsync({ type: 'uint8array' });
  writeFileSync(join(outDir, 'hdr_exr.zip'), z);
  const f = await exrZipFacts(z);
  let hdr = '';
  try { hdr = execFileSync('exrheader', [join(exrLocal, 'frame_00000.exr')]).toString().split('\n').filter((l) => /^(channels|dataWindow|compression|chromaticities)|floating-point|^\s+[RGBA],/.test(l)).map((l) => l.trim()).join(' | '); } catch (e) { hdr = `exrheader FAILED ${(e as Error).message.slice(0, 80)}`; }
  facts.push(`EXR zip \`hdr_exr.zip\` (${n} frames, ${(bytes / 1e6).toFixed(2)} MB of EXR, zip ${(z.length / 1e6).toFixed(2)} MB): app read-back ${JSON.stringify({ frames: f.frames, width: f.width, height: f.height, half: f.half, channels: f.channels, broken: f.broken.length })} · exrheader frame 0: ${hdr}`);
  if (!n || !f.half || f.broken.length) exrOk = false;
}
const ok = !error && files.length > 0 && exrOk;
const src = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height,nb_frames:format=duration', '-of', 'compact=p=0', clip]).toString().trim().replace(/\n/g, ' · ');
const shown = Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, typeof v === 'string' && v.startsWith('data:') ? '(file)' : v]));
const md = [`\n## ${new Date().toISOString()} — ${ok ? 'PASS' : 'FAIL'} in ${secs} s`, '',
  `- GPU: A100 80GB (RunPod), ComfyUI 0.41 behind the token gate; app path submitWorkflowGraph + pollForCompletion`,
  `- Source: ${clip.split('/').pop()} — ${src}`, `- Inputs: \`${JSON.stringify(shown)}\``,
  ...(error ? [`- ERROR: ${error}`] : []), ...facts.map((f) => f.startsWith('EXR') ? `- ${f}` : `- Output ${f}`), ''].join('\n');
if (!existsSync(join(dir, 'SMOKE.md'))) writeFileSync(join(dir, 'SMOKE.md'), `# ${id} — smoke renders (measured, not assumed)\n`);
appendFileSync(join(dir, 'SMOKE.md'), md);
console.log(md);
// RUN-TIME MEMORY (owner 2026-11-15, item 17): a PASS appends its measured time to the benchmark table, so every rental
// refreshes "typical on an A100". GPU type: STORYTOWN_GPU_TYPE (RunPod's id), default the A100 SXM 80GB.
if (ok) {
  const { benchmarkLine, appendBenchmark } = await import('./smoke-benchmark');
  const firstVideo = facts.find((f) => /width=\d+/.test(f)) ?? '';
  const num = (k: string) => Number(new RegExp(`${k}=([\\d.]+)`).exec(firstVideo)?.[1]) || undefined;
  const line = benchmarkLine({ recipe: String(manifest.id), gpu: process.env.STORYTOWN_GPU_TYPE || 'NVIDIA A100-SXM4-80GB',
    width: num('width'), height: num('height'), seconds: num('duration'), wallS: secs, at: new Date().toISOString().slice(0, 10) });
  appendBenchmark(resolve('src/lib/job-status/gpu-benchmarks.ts'), line);
  console.log(`benchmark: ${line.trim()}`);
}
// Item 13: a node script can't reach the project open in your browser (it lives in the browser's own storage) —
// bring a result in with Muybridge → File → Import Media… from this folder.
console.log(`outputs: ${outDir} (to put one in the project: Muybridge → File → Import Media…)`);
process.exit(ok ? 0 : 1);

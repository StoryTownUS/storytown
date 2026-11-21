#!/usr/bin/env node
/**
 * fetch-browser-models.mjs — puts the in-browser AI files on OUR host (Job 43+).
 *
 *   node scripts/local-ai/fetch-browser-models.mjs            # → public/local-ai/{models,ort}/ (served by our site)
 *   node scripts/local-ai/fetch-browser-models.mjs --out DIR  # → DIR/{models,ort}/ (then upload DIR to our storage
 *                                                             #   and set NEXT_PUBLIC_LOCAL_AI_MODELS_URL=<that>/models/)
 *
 * Downloads each model file ONCE at build / deploy time from its pinned Hugging Face revision, checks the exact
 * byte size + SHA-256 written in the app's source (MODEL_SOURCES below), and copies onnxruntime-web's .wasm from
 * node_modules. The browser then loads only from our host.
 * Licences: SAM 2.1 (Meta) Apache-2.0 · ONNX export by onnx-community, Apache-2.0 · LaMa (big-lama) Apache-2.0,
 * ONNX export by Carve, Apache-2.0 · Depth Anything V2 SMALL Apache-2.0 (never Base / Large: non-commercial), ONNX
 * export by onnx-community, Apache-2.0 · onnxruntime-web MIT.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const outArg = process.argv.indexOf('--out');
const out = outArg > 0 ? resolve(process.argv[outArg + 1]) : join(root, 'public/local-ai');

/** Every in-browser tool's pinned model list lives in its own lib file (Job 43 Object selection, Job 44 Remove, Job 45 Cut out, Job 46 Depth). */
const MODEL_SOURCES = ['src/lib/object-select.ts', 'src/lib/remove-fill.ts', 'src/lib/cut-out-free.ts', 'src/lib/depth.ts'];

// Read the pinned lists straight from the app's source so the two can never disagree.
const models = MODEL_SOURCES.map(rel => {
    const src = readFileSync(join(root, rel), 'utf8');
    const id = /id: '([^']+)'/.exec(src)?.[1];
    const revision = /revision: '([0-9a-f]{40})'/.exec(src)?.[1];
    const files = [...src.matchAll(/\{ path: '([^']+)', bytes: (\d+), sha256: '([0-9a-f]{64})' \}/g)]
        .map(m => ({ path: m[1], bytes: Number(m[2]), sha256: m[3] }));
    if (!id || !revision || !files.length) throw new Error(`No pinned model (id / revision / files) found in ${rel}`);
    return { id, revision, files };
});

const sha = file => new Promise((res, rej) => {
    const h = createHash('sha256');
    createReadStream(file).on('data', d => h.update(d)).on('end', () => res(h.digest('hex'))).on('error', rej);
});

for (const { id, revision, files } of models) {
    let total = 0;
    for (const f of files) {
        const dest = join(out, 'models', id, f.path);
        mkdirSync(dirname(dest), { recursive: true });
        if (existsSync(dest) && statSync(dest).size === f.bytes && (await sha(dest)) === f.sha256) {
            console.log(`ok    ${id}/${f.path}`);
            total += f.bytes;
            continue;
        }
        const url = `https://huggingface.co/${id}/resolve/${revision}/${f.path}`;
        process.stdout.write(`get   ${id}/${f.path} (${(f.bytes / 1e6).toFixed(1)} MB)… `);
        const res = await fetch(url);
        if (!res.ok || !res.body) throw new Error(`${url} → HTTP ${res.status}`);
        const tmp = `${dest}.part`;
        await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp));
        const size = statSync(tmp).size;
        const got = await sha(tmp);
        if (size !== f.bytes || got !== f.sha256) throw new Error(`${f.path}: got ${size} B sha256 ${got}, expected ${f.bytes} B ${f.sha256}`);
        renameSync(tmp, dest);
        total += f.bytes;
        console.log('done');
    }
    console.log(`${files.length} file(s) (${(total / 1e6).toFixed(1)} MB) in ${join(out, 'models', id)} — ${id}@${revision.slice(0, 8)}\n`);
}

// onnxruntime-web runtime (the exact build transformers.js was made with; Remove imports the same version) —
// also from our host, never a CDN.
const ortSrc = join(root, 'node_modules/@huggingface/transformers/dist');
mkdirSync(join(out, 'ort'), { recursive: true });
for (const f of ['ort-wasm-simd-threaded.jsep.wasm', 'ort-wasm-simd-threaded.jsep.mjs']) {
    copyFileSync(join(ortSrc, f), join(out, 'ort', f));
    console.log(`copy  ort/${f}`);
}

/* ─── Story Town — API Route: /api/look/train (Directive #73 Tier 3) ─── */
/* Train a style LoRA from the images collected in the Look Space.
 *   POST → upload the dataset images to the render box (ComfyUI /upload/image,
 *          subfolder storytown_datasets/<name>), inject the FluxTrainer graph
 *          (dataset_path + trigger + name + steps), submit to /prompt.
 *   GET ?job=<promptId> → poll /history for completion (LONG: ~15-60 min).
 *
 * EXCLUSIVE GPU JOB: ComfyUI runs one prompt at a time, so a training run
 * naturally blocks renders until it finishes. On completion the LoRA lands at
 * models/loras/<output_name>.safetensors, usable in any lora_name knob.
 */

import { NextRequest, NextResponse } from 'next/server';
import { promises as fs } from 'fs';
import path from 'path';
import { keyBagFromRequest, resolveKey } from '@/lib/ai/key-bag';
import { assertFetchableUrl, BlockedUrlError } from '@/lib/net-guard';
import { resolveKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { COMFY_KEY_HEADER, ComfyUnauthorizedPublicHostError, assertComfyAuthorized, comfyAuthHeaders, parseComfyKey } from '@/lib/studio-bridge/comfy-auth';
import { submitSerial } from '@/lib/comfy-serial';

// Box-absolute dataset root (confirmed by the render machine). Overridable per box.
const DATASET_DIR = process.env.COMFYUI_DATASET_DIR
    || 'E:\\ComfyUI_windows_portable\\ComfyUI\\input\\storytown_datasets';

type Box = { url: string; token?: string };

/** GPU-APP-FIXES: the key-bag value is "url#x-storytown-token=…" — unpack it (it was used whole, so a
 *  token made "https://host#x-storytown-token=…/upload/image"), refuse a public address with no token,
 *  and never the live site's private network. */
async function checkedBox(key: string | null | undefined): Promise<Box | null> {
    if (!key) return null;
    const { baseUrl, token } = parseComfyKey(key);
    if (!baseUrl) return null;
    assertComfyAuthorized(baseUrl, token);
    await assertFetchableUrl(baseUrl);
    return { url: baseUrl, token };
}

async function comfyBox(req: NextRequest, body: Record<string, unknown>): Promise<Box | null> {
    const keyBag = await resolveKeyBag(req, keyBagFromRequest(body));
    return checkedBox(resolveKey(keyBag, 'COMFYUI_URL') || process.env.COMFYUI_URL);
}

/** Upload one dataset image to ComfyUI input/<subfolder>/ over Tailscale. */
async function uploadDatasetImage({ url, token }: Box, dataUri: string, subfolder: string, filename: string): Promise<void> {
    const m = dataUri.match(/^data:(image\/\w+);base64,(.+)$/);
    if (!m) throw new Error('Reference is not a data-URI image');
    const buf = Buffer.from(m[2], 'base64');
    const boundary = `----stTrain${Date.now()}${Math.random().toString(36).slice(2, 8)}`;
    const field = (name: string, value: string) =>
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
    const fileHead = `--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="${filename}"\r\nContent-Type: ${m[1]}\r\n\r\n`;
    const body = Buffer.concat([
        Buffer.from(field('type', 'input') + field('subfolder', subfolder) + field('overwrite', 'true') + fileHead, 'utf-8'),
        buf,
        Buffer.from(`\r\n--${boundary}--\r\n`, 'utf-8'),
    ]);
    const res = await fetch(`${url}/upload/image`, {
        method: 'POST',
        headers: comfyAuthHeaders(token, { 'Content-Type': `multipart/form-data; boundary=${boundary}` }),
        body,
    });
    if (!res.ok) throw new Error(`Dataset upload failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
}

export async function POST(request: NextRequest) {
    try {
        const body = await request.json() as {
            datasetName?: string; triggerWord?: string; steps?: number;
            networkDim?: number; learningRate?: number; images?: string[];
            providerKeys?: Record<string, string>;
        };
        const box = await comfyBox(request, body);
        if (!box) return NextResponse.json({ error: 'ComfyUI not connected. Enable Run Local / set the server URL in Settings.' }, { status: 400 });

        const name = (body.datasetName || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
        if (!name) return NextResponse.json({ error: 'Name this look before training.' }, { status: 400 });
        const trigger = (body.triggerWord || '').trim() || name;
        const images = (body.images || []).filter(u => typeof u === 'string' && u.startsWith('data:'));
        if (images.length < 1) return NextResponse.json({ error: 'No image references to train on.' }, { status: 400 });

        // 1. Stage the dataset on the box.
        const subfolder = `storytown_datasets/${name}`;
        for (let i = 0; i < images.length; i++) {
            await uploadDatasetImage(box, images[i], subfolder, `img_${String(i).padStart(3, '0')}.jpg`);
        }

        // 2. Load the FluxTrainer graph + inject (node IDs per the manifest).
        const wfPath = path.join(process.cwd(), 'workflows', 'lora-training', 'workflow.json');
        const wf = JSON.parse(await fs.readFile(wfPath, 'utf-8')) as Record<string, any>;
        wf['2'].inputs.dataset_path = `${DATASET_DIR}\\${name}`;
        wf['2'].inputs.class_tokens = trigger;
        wf['5'].inputs.output_name = name;
        wf['6'].inputs.steps = Math.max(20, Math.min(4000, Number(body.steps) || 1000));
        if (body.networkDim) wf['5'].inputs.network_dim = Number(body.networkDim);
        if (body.learningRate) wf['5'].inputs.learning_rate = Number(body.learningRate);

        // 3. Submit to ComfyUI — through the ONE serial queue (one GPU job at a time), with the token.
        const res = await submitSerial(box.url, () => fetch(`${box.url}/prompt`, {
            method: 'POST',
            headers: comfyAuthHeaders(box.token, { 'Content-Type': 'application/json' }),
            body: JSON.stringify({ prompt: wf }),
        }), comfyAuthHeaders(box.token));
        const data = await res.json();
        if (!res.ok || data.error) {
            const detail = data?.error?.message || data?.error || `HTTP ${res.status}`;
            throw new Error(`ComfyUI rejected the training graph: ${JSON.stringify(detail).slice(0, 300)}`);
        }
        return NextResponse.json({ promptId: data.prompt_id, outputName: `${name}.safetensors`, staged: images.length, trigger });
    } catch (error) {
        const guestResp = guestErrorResponse(error);
        if (guestResp) return guestResp;
        if (error instanceof BlockedUrlError) return NextResponse.json({ error: error.message }, { status: 400 });
        return NextResponse.json({ error: error instanceof Error ? error.message : 'Training failed to start' }, { status: 500 });
    }
}

/** After training, FluxTrainer writes
 *    models/loras/flux_trainer/<name>_rank<dim>_bf16-step<NNNNN>.safetensors
 *  The exact suffix isn't ours to guess (kohya may append _lora; dim/steps vary), so ask
 *  ComfyUI for the real dropdown name and prefix-match. Windows boxes report the subfolder
 *  with a backslash separator. Returns the exact lora_name to feed a LoraLoader knob. */
async function resolveLoraName({ url, token }: Box, name: string): Promise<string | null> {
    const key = name.trim().toLowerCase();
    if (!key) return null;
    for (const node of ['LoraLoaderModelOnly', 'LoraLoader']) {
        try {
            const r = await fetch(`${url}/object_info/${node}`, { headers: comfyAuthHeaders(token), signal: AbortSignal.timeout(6000) });
            if (!r.ok) continue;
            const j = await r.json() as Record<string, any>;
            const list = j?.[node]?.input?.required?.lora_name?.[0];
            if (!Array.isArray(list)) continue;
            const matches = (list as unknown[]).filter((x): x is string =>
                typeof x === 'string'
                && x.replace(/\\/g, '/').toLowerCase().startsWith(`flux_trainer/${key}`));
            if (matches.length) return matches.sort()[matches.length - 1];  // highest -step wins
        } catch { /* try the next loader node type */ }
    }
    return null;
}

export async function GET(request: NextRequest) {
    const job = request.nextUrl.searchParams.get('job');
    if (!job) return NextResponse.json({ error: 'Missing job id' }, { status: 400 });
    const name = request.nextUrl.searchParams.get('name') || '';
    try {
        // GPU-APP-FIXES: the user's machine + token from the header (was the server env first, no token).
        const box = await checkedBox(request.headers.get(COMFY_KEY_HEADER) || process.env.COMFYUI_URL);
        if (!box) return NextResponse.json({ error: 'ComfyUI not configured' }, { status: 400 });
        const url = box.url;
        const r = await fetch(`${url}/history/${encodeURIComponent(job)}`, { headers: comfyAuthHeaders(box.token), signal: AbortSignal.timeout(8000) });
        if (r.status === 401 || r.status === 403) {
            return NextResponse.json({ error: `Your GPU refused the check (HTTP ${r.status}) — check its access token in Settings → Run Locally.` }, { status: 401 });
        }
        if (!r.ok) return NextResponse.json({ status: 'running' });
        const h = await r.json() as Record<string, any>;
        const entry = h[job];
        if (!entry) return NextResponse.json({ status: 'running' });  // still queued/executing
        const st = entry.status?.status_str || (entry.status?.completed ? 'success' : 'running');
        if (st === 'error') return NextResponse.json({ status: 'failed', error: 'Training run errored on the box.' });
        if (entry.status?.completed || st === 'success') {
            // Resolve the real filename so the app can wire it into lora_name knobs.
            const loraName = name ? await resolveLoraName(box, name) : null;
            return NextResponse.json({ status: 'completed', loraName });
        }
        return NextResponse.json({ status: 'running' });
    } catch (err) {
        if (err instanceof BlockedUrlError || err instanceof ComfyUnauthorizedPublicHostError) return NextResponse.json({ error: err.message }, { status: 400 });
        return NextResponse.json({ status: 'running' });  // transient — keep polling
    }
}

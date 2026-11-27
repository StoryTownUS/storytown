import { applyMakerSettings, type MakerChoices, type MakerSettingKey } from '@/lib/maker-settings';
/* ═══════════════════════════════════════════════════════════════
  Story Town — ComfyUI runner, isomorphic on purpose.

  ComfyUI lives on the user's own machine, reachable at a Tailscale
  address. A Vercel serverless function is NOT on that tailnet, so a
  render driven from the server can never connect in production — and
  even where it could, Hobby caps a function at 300s while a two-stage
  LTX render takes ~17 min. The browser, however, IS on the tailnet:
  it's running on the same machine. So the browser drives the render.

  This file therefore has no `fs`, no `process.env` and no Buffer —
  nothing that pins it to Node. comfyui-loader.ts (server) reads the
  graph off disk and calls in here; comfyui-client.ts (browser) fetches
  the graph over HTTP and calls the same function.

  ComfyUI must be started with --enable-cors-header for the browser
  path to be allowed to talk to it.
  ═══════════════════════════════════════════════════════════════ */
import { submitSerial } from '@/lib/comfy-serial';
import { comfyAuthHeaders, withComfyAccessTokenParam } from '@/lib/studio-bridge/comfy-auth';
import { ProviderJobFailedError } from '@/lib/studio-bridge/provider-job-failed';
import type { OmitWhenMissing, WorkflowManifest, WorkflowOutput } from './comfyui-loader';

export type ComfyOutput = { type: string; url: string };

/** Fetch anything (data: URI, http(s) URL, bare base64) into a Blob.
 *  null = the caller already handed us a ComfyUI filename; pass it through.
 *  ponytail: fetch() reads data: URLs in both browsers and Node 18+, so this
 *  replaces the hand-rolled base64 → Buffer → manual multipart body it used to
 *  build. FormData does the multipart. */
async function asBlob(data: string): Promise<Blob | null> {
    if (data.startsWith('data:')) return (await fetch(data)).blob();
    if (data.startsWith('http://') || data.startsWith('https://')) {
        const res = await fetch(data);
        if (!res.ok) throw new Error(`Failed to fetch media from ${data}: ${res.status}`);
        return res.blob();
    }
    // Long, slash-free string → raw base64 without the data: prefix.
    if (data.length > 200 && !data.includes('/') && !data.includes('\\')) {
        return (await fetch(`data:application/octet-stream;base64,${data}`)).blob();
    }
    return null;
}

const EXT_BY_MIME: Array<[string, string]> = [
    ['mp4', 'mp4'], ['webm', 'webm'], ['quicktime', 'mov'], ['mov', 'mov'],
    ['jpeg', 'jpg'], ['jpg', 'jpg'], ['webp', 'webp'],
    // sound (LoadAudio lists audio + video files in input/): mpeg = mp3; m4a/aac; wav; ogg; flac
    ['mpeg', 'mp3'], ['mp3', 'mp3'], ['wav', 'wav'], ['x-m4a', 'm4a'], ['aac', 'm4a'], ['ogg', 'ogg'], ['flac', 'flac'],
];

/** Upload media to ComfyUI's /upload/image (which also accepts mp4) and return
 *  the filename a LoadImage / LoadVideo node can reference. */
export async function uploadToComfyUI(
    comfyUrl: string,
    data: string,
    fieldName: string,
    now: number,
    token?: string,
): Promise<string> {
    const blob = await asBlob(data);
    if (!blob) return data;   // already a filename

    const mime = blob.type || 'image/png';
    const ext = EXT_BY_MIME.find(([needle]) => mime.includes(needle))?.[1] ?? 'png';
    const filename = `storytown_${fieldName}_${now}.${ext}`;

    const form = new FormData();
    form.append('image', blob, filename);
    form.append('overwrite', 'true');

    const res = await fetch(`${comfyUrl}/upload/image`, { method: 'POST', headers: comfyAuthHeaders(token), body: form });
    if (!res.ok) {
        throw new Error(`ComfyUI upload failed (${res.status}): ${await res.text()}`);
    }
    return (await res.json()).name || filename;
}

/**
 * Poll /history/{promptId} until the job finishes.
 *
 * Returns DIRECT ComfyUI /view URLs. They used to be wrapped in
 * /api/comfyui-proxy, which only ever allowed localhost — so with a Tailscale
 * COMFYUI_URL every finished render 403'd on the way back. Direct is also the
 * only thing that works from the deployed site, where nothing server-side can
 * reach the box at all.
 */
export async function pollForCompletion(
    comfyUrl: string,
    promptId: string,
    expectedOutputs: WorkflowOutput[],
    maxWaitMs = 1_800_000,   // 30 min — two-stage LTX runs ~17
    pollIntervalMs = 3000,
    onTick?: (elapsedMs: number) => void,
    token?: string,
): Promise<ComfyOutput[]> {
    const startTime = Date.now();
    const wait = () => new Promise(r => setTimeout(r, pollIntervalMs));

    while (Date.now() - startTime < maxWaitMs) {
        onTick?.(Date.now() - startTime);
        const res = await fetch(`${comfyUrl}/history/${promptId}`, { headers: comfyAuthHeaders(token) });
        if (!res.ok) { await wait(); continue; }

        const jobHistory = (await res.json())[promptId];
        if (!jobHistory) { await wait(); continue; }

        throwIfJobFailed(jobHistory);

        if (jobHistory.status?.completed) {
            const outputs: ComfyOutput[] = [];
            for (const outputDef of expectedOutputs) {
                const nodeOutput = jobHistory.outputs?.[outputDef.nodeId];
                if (!nodeOutput) continue;
                const files = nodeOutput.images || nodeOutput.videos || nodeOutput.gifs || nodeOutput.audio || []; // gifs = VHS_VideoCombine (ProRes 4444 masters)
                for (const file of files) {
                    outputs.push({
                        type: outputDef.type,
                        url: withComfyAccessTokenParam(`${comfyUrl}/view?filename=${encodeURIComponent(file.filename)}`
                            + `&subfolder=${encodeURIComponent(file.subfolder || '')}`
                            + `&type=${file.type || 'output'}`, token),
                    });
                }
            }
            return outputs;
        }

        await wait();
    }
    throw new Error(`ComfyUI workflow timed out after ${maxWaitMs / 1000}s`);
}

/**
 * Reattach to an already-submitted job by promptId. Read-only polling.
 * Does NOT re-submit or touch submitSerial.
 */
export async function reattachToJob(
    comfyUrl: string,
    promptId: string,
    expectedOutputs: WorkflowOutput[],
    maxWaitMs = 1_800_000,
    pollIntervalMs = 3000,
    onTick?: (elapsedMs: number) => void,
    token?: string,
): Promise<ComfyOutput[]> {
    const startTime = Date.now();
    const wait = () => new Promise(r => setTimeout(r, pollIntervalMs));

    while (Date.now() - startTime < maxWaitMs) {
        onTick?.(Date.now() - startTime);
        const res = await fetch(`${comfyUrl}/history/${promptId}`, { headers: comfyAuthHeaders(token) });
        if (!res.ok) { await wait(); continue; }

        const history = await res.json();
        const jobHistory = history[promptId];
        if (!jobHistory) {
            // If we've waited long enough and still no entry, the job is gone/expired.
            if (Date.now() - startTime > 60_000) {
                throw new Error(`job not found in history (expired?) for prompt_id ${promptId}`);
            }
            await wait();
            continue;
        }

        throwIfJobFailed(jobHistory);

        if (jobHistory.status?.completed) {
            const outputs: ComfyOutput[] = [];
            for (const outputDef of expectedOutputs) {
                const nodeOutput = jobHistory.outputs?.[outputDef.nodeId];
                if (!nodeOutput) continue;
                const files = nodeOutput.images || nodeOutput.videos || nodeOutput.gifs || nodeOutput.audio || []; // gifs = VHS_VideoCombine (ProRes 4444 masters)
                for (const file of files) {
                    outputs.push({
                        type: outputDef.type,
                        url: withComfyAccessTokenParam(`${comfyUrl}/view?filename=${encodeURIComponent(file.filename)}`
                            + `&subfolder=${encodeURIComponent(file.subfolder || '')}`
                            + `&type=${file.type || 'output'}`, token),
                    });
                }
            }
            return outputs;
        }

        await wait();
    }
    throw new Error(`reattach timed out after ${maxWaitMs / 1000}s for prompt_id ${promptId}`);
}

/** No value at all — an empty string counts, it can't name a file. */
function isMissing(value: unknown): boolean {
    return value === undefined || value === null || value === '';
}

/**
 * For every OPTIONAL input the caller left empty that declares `omitWhenMissing`,
 * cut its loader (and the nodes that only feed on it) out of the graph and repoint the
 * links around them. Without this the loader keeps whatever file the graph was saved
 * with — ComfyUI's stock example.png became frame 0 of every IC-LoRA clip (t_e6f186ca).
 * Loud: any link still pointing at a removed node throws instead of submitting a
 * graph ComfyUI would reject (or worse, half-run).
 */
export function applyOmitWhenMissing(
    manifest: WorkflowManifest,
    workflow: Record<string, any>,
    inputs: Record<string, string | number | boolean>,
): string[] {
    const removed = new Set<string>();
    const rewire = new Map<string, [string, number]>();
    const sets: NonNullable<OmitWhenMissing['set']> = [];
    const unsets: NonNullable<OmitWhenMissing['unset']> = [];
    for (const def of manifest.inputs) {
        const omit = def.omitWhenMissing;
        if (!omit || def.required) continue;
        const value = (def.role !== undefined && inputs[def.role] !== undefined) ? inputs[def.role] : inputs[def.fieldName];
        if (!isMissing(value)) continue;
        omit.remove.forEach((id) => removed.add(id));
        omit.rewire?.forEach(({ from, to }) => rewire.set(`${from[0]}#${from[1]}`, to));
        if (omit.set) sets.push(...omit.set);
        if (omit.unset) unsets.push(...omit.unset);
    }
    if (removed.size === 0) return [];

    for (const id of removed) delete workflow[id];
    for (const u of unsets) {
        if (!workflow[u.nodeId]?.inputs) throw new Error(`Recipe ${manifest.id}: omitWhenMissing.unset targets missing node ${u.nodeId}`);
        delete workflow[u.nodeId].inputs[u.fieldName];
    }
    for (const [id, node] of Object.entries(workflow)) {
        if (!node || typeof node !== 'object' || !node.inputs) continue;
        for (const [field, v] of Object.entries(node.inputs as Record<string, unknown>)) {
            if (!Array.isArray(v) || v.length !== 2 || typeof v[0] !== 'string') continue;
            const to = rewire.get(`${v[0]}#${v[1]}`);
            if (to) node.inputs[field] = [to[0], to[1]];
            else if (removed.has(v[0])) {
                throw new Error(`Recipe ${manifest.id}: node ${id}.${field} still links to removed node ${v[0]} — fix omitWhenMissing in its manifest.json`);
            }
        }
    }
    for (const s of sets) {
        if (!workflow[s.nodeId]) throw new Error(`Recipe ${manifest.id}: omitWhenMissing.set targets missing node ${s.nodeId}`);
        workflow[s.nodeId].inputs[s.fieldName] = s.value;
    }
    return [...removed];
}

/**
 * Inject the manifest's declared inputs into an already-parsed graph and submit it
 * (ONE 3090, one job at a time — comfy-serial). Does NOT poll — callers that need the
 * finished output call pollForCompletion/checkWorkflowHistoryOnce separately. Split out
 * of runWorkflowGraph (t_07f05153) so the Studio Bridge's asyncLifecycle.submit can fire
 * the job and return a promptId immediately, with poll() as its own short step.
 */
export async function submitWorkflowGraph(
    comfyUrl: string,
    manifest: WorkflowManifest,
    workflow: Record<string, any>,
    inputs: Record<string, string | number | boolean>,
    transformWorkflow?: (workflow: Record<string, unknown>) => void,
    token?: string,
): Promise<{ promptId: string }> {
    const stamp = Date.now();

    for (const inputDef of manifest.inputs) {
        // Prefer the semantic `role` when the caller supplied one — lets one manifest
        // map several nodes sharing a fieldName to independent values.
        const value = (inputDef.role !== undefined && inputs[inputDef.role] !== undefined)
            ? inputs[inputDef.role]
            : inputs[inputDef.fieldName];

        if (inputDef.required && (value === undefined || value === null)) {
            throw new Error(`Missing required input: ${inputDef.fieldName} (${inputDef.description})`);
        }
        if (value === undefined || !workflow[inputDef.nodeId]) continue;

        workflow[inputDef.nodeId].inputs ??= {};

        // A sound (type 'audio', LoadAudio) uploads the same way: /upload/image stores any file in input/ (A2V shot / lip-sync).
        if ((inputDef.type === 'image' || inputDef.type === 'video' || inputDef.type === 'audio') && typeof value === 'string') {
            workflow[inputDef.nodeId].inputs[inputDef.fieldName] =
                // Named by ROLE: several LoadImage nodes share fieldName 'image' (first+last frame, the Ingredients sheet
                // panels) — one name per job made the later upload overwrite the earlier one (overwrite: true).
                await uploadToComfyUI(comfyUrl, value, inputDef.role ?? inputDef.fieldName, stamp, token);
        } else if (inputDef.type === 'lora' && typeof value === 'string') {
            // No value → the node keeps its default.
            if (value.endsWith('.safetensors')) {
                workflow[inputDef.nodeId].inputs[inputDef.fieldName] = value;
            }
        } else {
            workflow[inputDef.nodeId].inputs[inputDef.fieldName] = value;
        }
    }

    // After injection (so its `set` values win over e.g. a caller's use_image=true):
    // an omitted optional image must not reach the graph at all.
    applyOmitWhenMissing(manifest, workflow, inputs);

    // Maker settings (owner rule 2026-11-14): every documented setting runs at the user's choice or the MAKER default.
    // Choices arrive as inputs['setting:<key>'] (string/number/boolean), so every caller uses the same inputs bag.
    const choices: MakerChoices = {};
    for (const [k, v] of Object.entries(inputs)) if (k.startsWith('setting:')) choices[k.slice(8) as MakerSettingKey] = v;
    applyMakerSettings(manifest, workflow, choices);

    transformWorkflow?.(workflow);

    // One 3090, one job (#72 A2) — comfy-serial is itself isomorphic.
    const response = await submitSerial(comfyUrl, () => fetch(`${comfyUrl}/prompt`, {
        method: 'POST',
        headers: comfyAuthHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ prompt: workflow, ...(submitClientId ? { client_id: submitClientId } : {}) }),
    }), comfyAuthHeaders(token));
    if (!response.ok) {
        throw new Error(`ComfyUI execution failed: ${response.status} ${await response.text()}`);
    }

    const { prompt_id: promptId } = await response.json();
    return { promptId };
}

/** P2 (GPU smoke 2026-11-15): the browser's live-progress socket id (job-status/comfy-watch WATCH_CLIENT_ID). ComfyUI sends a
 *  prompt's executing / executed / cached events only to the client id it was submitted with — none = never sent, and
 *  the node count stayed "0 of 76". Set by comfyui-client before a browser submit; the server never sets it. */
let submitClientId: string | undefined;
export function setComfyClientId(id: string | undefined): void { submitClientId = id; }

/** ComfyUI's /history entry for one prompt (only what the failure read needs). */
export interface ComfyHistoryEntry { status?: { error?: unknown; status_str?: string; completed?: boolean; messages?: unknown[] } }

/** The REAL reason a GPU run failed, in plain words, from its /history entry — null = it did not fail (yet).
 *  ComfyUI marks a failure `status_str: 'error'` with an `execution_error` message (node_type + exception_message) or an
 *  `execution_interrupted` one (stopped on the GPU); it never sets `status.error` (Foley smoke, 2026-11-12). Never "no
 *  message" when the entry carries anything readable (live A100 run, 2026-11-14). */
export function comfyFailureReason(entry: ComfyHistoryEntry | undefined): string | null {
    const st = entry?.status;
    if (!st) return null;
    if (st.error) return `the GPU said: ${typeof st.error === 'string' ? st.error : JSON.stringify(st.error)}`;
    if (st.status_str !== 'error') return null;
    const msgs = (st.messages ?? []).filter((x): x is [string, Record<string, unknown>] => Array.isArray(x) && typeof x[0] === 'string');
    const err = msgs.find((x) => x[0] === 'execution_error')?.[1];
    if (err) {
        const tb = Array.isArray(err.traceback) ? String(err.traceback.at(-1) ?? '').trim() : '';
        const why = String(err.exception_message ?? '').trim() || String(err.exception_type ?? '').trim() || tb || 'it sent no exception text';
        return `it stopped at ${String(err.node_type ?? 'unknown')} (node ${String(err.node_id ?? '?')}): ${why}`;
    }
    const cut = msgs.find((x) => x[0] === 'execution_interrupted')?.[1];
    if (cut) return `it was stopped on the GPU (interrupted) at ${String(cut.node_type ?? 'unknown')} (node ${String(cut.node_id ?? '?')})`;
    return `the GPU marked it failed and sent no reason (its last report: ${msgs.at(-1)?.[0] ?? 'none'})`;
}

/** A failed job, loud (every poller calls this) — the message carries comfyFailureReason (node type + exception).
 *  GPU TEST H3: the MAKER-failed error (ProviderJobFailedError), so the Bridge stops checking it and writes its failed
 *  Usage row — a plain Error read as "still pending" and the dead job was re-checked forever, with no row. */
export function throwIfJobFailed(jobHistory: ComfyHistoryEntry): void {
    const why = comfyFailureReason(jobHistory);
    if (why) throw new ProviderJobFailedError(`ComfyUI workflow failed — ${why}`);
}

/**
 * Single-shot history check, generic across image/video/audio outputs (unlike
 * checkComfyHistoryOnce in providers/comfyui.ts, which only looks at `images`).
 * Poll law (#67v2): error status → throw (terminal); completed with no declared
 * output → throw (terminal); output found → done; anything else → not done.
 */
export async function checkWorkflowHistoryOnce(
    comfyUrl: string,
    promptId: string,
    expectedOutputs: WorkflowOutput[],
    token?: string,
): Promise<{ done: boolean; outputs?: ComfyOutput[] }> {
    const res = await fetch(`${comfyUrl}/history/${promptId}`, { headers: comfyAuthHeaders(token) });
    if (!res.ok) return { done: false };

    const history = await res.json();
    const jobHistory = history[promptId];
    if (!jobHistory) return { done: false };

    throwIfJobFailed(jobHistory);

    if (jobHistory.status?.completed) {
        const outputs: ComfyOutput[] = [];
        for (const outputDef of expectedOutputs) {
            const nodeOutput = jobHistory.outputs?.[outputDef.nodeId];
            if (!nodeOutput) continue;
            const files = nodeOutput.images || nodeOutput.videos || nodeOutput.gifs || nodeOutput.audio || []; // gifs = VHS_VideoCombine (ProRes 4444 masters)
            for (const file of files) {
                outputs.push({
                    type: outputDef.type,
                    url: withComfyAccessTokenParam(`${comfyUrl}/view?filename=${encodeURIComponent(file.filename)}`
                        + `&subfolder=${encodeURIComponent(file.subfolder || '')}`
                        + `&type=${file.type || 'output'}`, token),
                });
            }
        }
        if (outputs.length === 0) {
            throw new ProviderJobFailedError(`ComfyUI job ${promptId} completed but produced no declared output (checked nodes: ${expectedOutputs.map(o => o.nodeId).join(', ')}).`);
        }
        return { done: true, outputs };
    }

    return { done: false };
}

/**
 * Inject the manifest's declared inputs into an already-parsed graph, submit it,
 * and wait for the outputs. The app only sets manifest-declared values — it
 * never edits the graph beyond the optional transform.
 */
export async function runWorkflowGraph(
    comfyUrl: string,
    manifest: WorkflowManifest,
    workflow: Record<string, any>,
    inputs: Record<string, string | number | boolean>,
    transformWorkflow?: (workflow: Record<string, unknown>) => void,
    onTick?: (elapsedMs: number) => void,
    onSubmit?: (promptId: string) => void,
    token?: string,
): Promise<{ promptId: string; outputs: ComfyOutput[] }> {
    const { promptId } = await submitWorkflowGraph(comfyUrl, manifest, workflow, inputs, transformWorkflow, token);
    onSubmit?.(promptId);
    return { promptId, outputs: await pollForCompletion(comfyUrl, promptId, manifest.outputs, undefined, undefined, onTick, token) };
}
